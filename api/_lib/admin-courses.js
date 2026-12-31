'use strict'
const {read,rpc,sections}=require('./course-feedback')
const uuid=require('./uuid')
const {displayFields}=require('../../assets/course-corrections')
const {catalog,cleanChanges,normalize}=require('./course-catalog')
const feedback='gpaway_course_feedback'
const corrections='gpaway_course_corrections'
const validId=id=>typeof id==='string' && uuid.test(id)
const failure=(res,code,error)=>res.status(code).json({error})

// Only the authenticated account attached to a committed reward can receive this message.
// Mail delivery can be retried without calling the membership RPC again.
async function notify(env,id) {
  const path=feedback+'?id=eq.'+id+'&status=eq.approved&reward_slot=not.is.null'
  let status='failed'
  try {
    const [row]=await read(env,path+'&select=user_id,language,reward_slot,reward_tier,mail_status')
    if (!row || !row.reward_slot || !['plus','pro'].includes(row.reward_tier)) return 'none'
    if (row.mail_status==='sent') return 'sent'
    const eventKey='course_feedback_reward:'+id
    if (row.mail_status!=='unknown') {
      const response=await fetch(new URL('/auth/v1/admin/users/'+encodeURIComponent(row.user_id),env.url),{
        headers:{apikey:env.serviceKey,Authorization:'Bearer '+env.serviceKey},
        redirect:'error',signal:AbortSignal.timeout(8000)
      })
      if (!response.ok) throw Error()
      const account=await response.json()
      if (account.id!==row.user_id || !account.email || account.deleted_at || !account.email_confirmed_at) throw Error()
      const result=await require('./email').sendAutomatedEmail(env,{
        eventKey,eventType:'course_feedback_reward',lang:row.language,to:account.email,
        variables:{email:account.email,reward_tier:row.reward_tier==='pro'?'Pro':'Plus',reward_number:row.reward_slot}
      })
      if (result.sent) status='sent'
    }
    if (status!=='sent') {
      status='unknown'
      const [event]=await read(env,'gpaway_email_events?select=status&event_key=eq.'+encodeURIComponent(eventKey))
      if (event?.status==='sent') status='sent'
      else if (!event || event.status==='failed') status='failed'
      else if (event.status==='sending') status='pending'
    }
  } catch { /* The review remains committed even if the provider is unavailable. */ }
  try {
    await read(env,path+'&mail_status=neq.sent&select=id',{
      method:'PATCH',headers:{Prefer:'return=representation'},body:{mail_status:status}
    })
  } catch { /* The event key still protects a later status refresh against repeat delivery. */ }
  return status
}

async function list(env,q,res) {
  const status=q.status||'pending', offset=Number(q.offset||0)
  if (!['pending','approved','rejected'].includes(status) || !Number.isSafeInteger(offset) || offset<0 || offset>1e6)
    return failure(res,400,'筛选条件无效')
  const columns='id,user_id,section,context,course_code,message,status,submitted_at,reviewed_at,review_note,reward_tier,reward_slot,reward_until,mail_status'
  const rows=await read(env,feedback+'?select='+columns+'&status=eq.'+status+'&order='+
    (status==='pending'?'submitted_at':'reviewed_at')+'.desc,id.asc&limit=16&offset='+offset)
  return res.json({items:rows.slice(0,15),more:rows.length>15})
}
async function review(env,admin,body,res) {
  const {id,decision,note=''}=body
  if (!validId(id) || !['approved','rejected'].includes(decision) || typeof note!=='string' || note.length>300 ||
    Object.keys(body).some(k=>!['id','decision','note'].includes(k))) return failure(res,400,'审核参数无效')
  const result=await rpc(env,'review_course_feedback',{p_id:id,p_admin:admin,p_decision:decision,p_note:note.trim()})
  if (result.error==='missing') return failure(res,404,'反馈不存在')
  if (result.error==='already_reviewed') return failure(res,409,'此反馈已处理，请刷新列表')
  if (result.error || result.status!==decision) throw Error()
  const mail_status=result.reward_slot ? await notify(env,id) : 'none'
  return res.json({...result,mail_status})
}

function entry(item,latest) {
  const {target,section,context,base,controls,name}=item
  return {target,section,context,base,controls,name,revision:latest?.revision||0,fields:displayFields(latest?.fields),updated:latest?.updated_at||null}
}

async function search(env,q,res) {
  const table=catalog()
  if (q.target) {
    const item=table.get(q.target)
    if (!item) return failure(res,404,'未找到对应的课程资料')
    const [latest]=await read(env,corrections+'?select=fields,revision,updated_at&target=eq.'+encodeURIComponent(item.target))
    return res.json(entry(item,latest))
  }
  const {section='guide',q:query='',changed='0'}=q
  const offset=Number(q.offset||0)
  if (!sections.includes(section) || typeof query!=='string' || query.length>180 || !Number.isSafeInteger(offset) || offset<0 ||
      offset>table.size || !['0','1'].includes(changed)) return failure(res,400,'检索条件无效')
  const changes=new Map()
  for (let skip=0;skip<table.size;skip+=250) {
    const chunk=await read(env,corrections+'?select=target,fields&target=like.'+section+'%7C*&fields=neq.%7B%7D&order=target.asc&limit=250&offset='+skip)
    for (const row of chunk) {
      const fields=displayFields(row.fields)
      if (Object.keys(fields).length) changes.set(row.target,fields)
    }
    if (chunk.length<250) break
  }
  const needle=normalize(query)
  const result=[]
  for (const item of table.values()) {
    if (item.section!==section) continue
    const fields=changes.get(item.target)
    if (changed==='1' && !fields) continue
    if (needle && !item.search.includes(needle) && !(fields && normalize(Object.values(fields).join(' ')).includes(needle))) continue
    result.push({target:item.target,context:item.context,name:fields?.title||fields?.cn||fields?.name||fields?.en||item.name||'名称待补充',
      code:fields?.code??item.base.code,changed:!!fields})
  }
  return res.json({items:result.slice(offset,offset+20),total:result.length})
}

async function save(env,admin,body,res) {
  const {target,fields,revision}=body
  const item=catalog().get(target)
  if (!item) return failure(res,404,'资料条目已更新，请重新检索')
  const patch=cleanChanges(item,fields)
  if (!patch || !Number.isSafeInteger(revision) || revision<0 || revision>2147483646)
    return failure(res,400,'请检查内容、学分、必填项与字段长度，暂不支持 HTML 格式')
  const result=await rpc(env,'save_course_correction',{p_target:target,p_fields:patch,p_expected:revision,p_admin:admin})
  if (result.error==='conflict') return failure(res,409,'资料已有更新，请重新载入后核对修改')
  if (!Number.isInteger(result.revision)) throw Error()
  return res.json(result)
}
async function handle(req,res,env,session,action) {
  res.setHeader('Cache-Control','private, no-store')
  if (!validId(session?.admin_id)) return failure(res,401,'请重新登录')
  const {query={},body={}}=req
  try {
    if (req.method==='GET') {
      if (action==='course-feedback-list') return await list(env,query,res)
      if (action==='course-catalog') return await search(env,query,res)
      if (action==='course-catalog-history') {
        if (!catalog().has(query.target)) return failure(res,404,'资料不存在')
        const rows=await read(env,'gpaway_course_correction_history?select=revision,fields,updated_at&target=eq.'+encodeURIComponent(query.target)+'&order=revision.desc&limit=20')
        return res.json({items:rows})
      }
    }
    if (req.method==='POST') {
      if (action==='course-feedback-review') return await review(env,session.admin_id,body,res)
      if (action==='course-feedback-mail') {
        if (!validId(body.id)) return failure(res,400,'请指定一条已发奖的反馈')
        return res.json({mail_status:await notify(env,body.id)})
      }
      if (action==='course-catalog-save') return await save(env,session.admin_id,body,res)
    }
    return failure(res,405,'请求方法无效')
  } catch {
    return failure(res,503,'处理暂时不可用，请刷新确认最新状态')
  }
}
module.exports={handle}
