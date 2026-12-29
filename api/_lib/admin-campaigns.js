'use strict'
const uuid=require('./uuid')
const {rpc,read}=require('./mail-preferences')
const {sendViaAliyunDirectMail,FROM_NO_REPLY,mailConfigured}=require('./email')
const {normalize,render,languages}=require('../../assets/admin-mail-template')
const {recipientLang}=require('./mail-locale')
const idOK=id=>typeof id==='string' && uuid.test(id)
const fail=(res,code,error)=>res.status(code).json({error})
const exact=(body,keys)=>body && typeof body==='object' && !Array.isArray(body) &&
  Object.keys(body).length===keys.length && keys.every(k=>Object.hasOwn(body,k))
const fields='id,revision,created_at,updated_at,started_at,stopped_at,audience_size,selected_only,pending,sending,accepted,skipped,rejected,uncertain'
const changed='草稿或收件范围已变更，请刷新并重新核对。'
const approver=()=>process.env.GPAWAY_ADMIN_APPROVER_EMAIL?.trim()
const testReady=()=>/^[^\s@,;<>]+@[^\s@,;<>]+[.][^\s@,;<>]+$/.test(approver()||'')
const root=(admin,id)=>'admin_id=eq.'+admin+'&id=eq.'+id
const mutate=(env,filter,values)=>read(env,'gpaway_mail_campaigns?'+filter+'&select=id',{
  method:values?'PATCH':'DELETE',headers:{Prefer:'return=representation'},...(values?{body:values}:{})
})
const pageOK=offset=>Number.isSafeInteger(offset)&&offset>=0&&offset<=1000000
const selectedOK=ids=>ids===null || (Array.isArray(ids)&&ids.length<=200&&ids.every(idOK)&&new Set(ids).size===ids.length)
async function getJob(env,admin,id) {
  const rows=await read(env,'gpaway_mail_overview?select='+fields+',content,selected_ids&'+root(admin,id)+'&limit=1')
  return rows[0]
}
async function detail(env,job) {
  if (job.started_at) return {job}
  const selected=job.selected_only ? job.selected_ids : null
  if (job.selected_only && !Array.isArray(selected)) throw Error('Missing audience')
  const [audience,members]=await Promise.all([
    rpc(env,'audience',{p_selected:selected}),
    selected?.length ? rpc(env,'directory',{p_query:'',p_offset:0,p_selected:selected}) : []
  ])
  return {job,members,audience:audience[job.content.kind]}
}

function content(input,draft=false) {
  const value=normalize(input,draft)
  for (const lang of languages) {
    const sample=render(value,{preview:true,lang})
    if (Buffer.byteLength(sample.html)>75000 || Buffer.byteLength(sample.text)>75000)
      throw Error('邮件语言版本内容过长，请减少段落或缩短正文。')
  }
  return value
}
async function sendOne(m,to,grant,test=false,lang='zh') {
  const message=render(m,{grant,test,lang})
  return sendViaAliyunDirectMail({campaign:true,from:FROM_NO_REPLY,to,subject:message.subject,html:message.html,
    text:message.text,unsubscribeGrant:!test && m.kind==='updates' ? grant : undefined})
}

// Never retry an ambiguous handoff, even if the browser goes away before a response arrives.
async function drain(env,admin,id,m) {
  const end=Date.now()+45000
  let errors=0
  for (let i=0;i<15 && Date.now()<end && errors<3;i++) {
    const claim=await rpc(env,'claim',{p_admin:admin,p_id:id})
    if (!claim?.attempt) break
    if (!idOK(claim.user) || !idOK(claim.attempt) || !claim.to) throw Error('Invalid mail claim')
    let result
    try {
      const lang=m.translations ? await recipientLang(env,claim.to,claim.user) : 'zh'
      const accepted=await sendOne(m,claim.to,claim.grant,false,lang)
      result={state:'accepted',provider_id:accepted.id}
      errors=0
    } catch (error) {
      errors++
      const code=typeof error.code==='string' && /^[a-zA-Z0-9_.-]{1,80}$/.test(error.code) ? error.code : 'unconfirmed'
      result={state:error.rejected?'rejected':'unknown',error_code:code}
    }
    const written=await read(env,'gpaway_mail_recipients?campaign_id=eq.'+id+'&user_id=eq.'+claim.user+
      '&attempt_id=eq.'+claim.attempt+'&state=eq.sending&select=state',{
      method:'PATCH',headers:{Prefer:'return=representation'},body:{...result,updated_at:new Date().toISOString()}
    })
    if (written.length!==1) throw Error('Mail claim has changed')
  }
  return {job:await getJob(env,admin,id),paused:errors>=3}
}

async function handle(req,res,env,session,action) {
  const admin=session?.admin_id
  if (!idOK(admin)) return fail(res,401,'请先登录管理后台。')
  res.setHeader('Cache-Control','private, no-store')
  const body=req.body || {}
  const q=req.query || {}
  try {
    if (req.method==='GET' && action==='campaign-list') {
      const offset=Number(q.offset||0)
      if (!pageOK(offset)) return fail(res,400,'分页参数无效。')
      const [audience,items]=await Promise.all([
        rpc(env,'audience',{p_selected:null}),
        read(env,'gpaway_mail_overview?admin_id=eq.'+admin+'&select='+fields+
          ',subject:content->>subject,kind:content->>kind&order=updated_at.desc,id.desc&limit=13&offset='+offset)
      ])
      return res.json({items:items.slice(0,12),more:items.length>12,ready:mailConfigured('campaign'),canTest:testReady(),
        counts:{service:audience.service.count,updates:audience.updates.count}})
    }
    if (req.method==='GET' && action==='campaign-detail' && idOK(q.id)) {
      const job=await getJob(env,admin,q.id)
      if (!job) return fail(res,404,'未找到邮件。')
      return res.json(await detail(env,job))
    }
    if (req.method!=='POST') return fail(res,405,'请求方式不支持。')
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) return fail(res,415,'请求格式无效。')
    if (action==='campaign-contacts') {
      if (!exact(body,['query','offset']) || typeof body.query!=='string' || body.query.length>160 || !pageOK(body.offset))
        return fail(res,400,'搜索条件无效。')
      const rows=await rpc(env,'directory',{p_query:body.query.trim(),p_offset:body.offset,p_selected:null})
      return res.json({items:rows.slice(0,20),more:rows.length>20})
    }
    const {id,revision}=body
    if (!idOK(id) || !Number.isSafeInteger(revision) || revision<0) return fail(res,400,'邮件编号或版本无效。')
    if (action==='campaign-save') {
      if (!exact(body,['id','revision','content','selection']) || !selectedOK(body.selection)) return fail(res,400,'请核对收件人。')
      let draft
      try { draft=content(body.content,true) } catch (e) { return fail(res,400,e.message) }
      const result=await rpc(env,'save',{p_admin:admin,p_id:id,p_revision:revision,p_content:draft,p_selected:body.selection})
      if (result.error==='audience_changed') return fail(res,409,'部分用户已不符合接收条件，请重新选择。')
      if (!result.revision) return fail(res,409,changed)
      return res.json(await detail(env,await getJob(env,admin,id)))
    }
    const job=await getJob(env,admin,id)
    if (!job || job.revision!==revision) return fail(res,409,changed)
    const testLang=action==='campaign-test' && Object.hasOwn(body,'lang') ? body.lang : 'zh'
    if (action==='campaign-test' && !languages.includes(testLang)) return fail(res,400,'邮件语言无效。')
    if (action!=='campaign-start' && !(action==='campaign-test' && exact(body,['id','revision','lang'])) &&
        !exact(body,['id','revision'])) return fail(res,400,'参数无效。')
    const filter=root(admin,id)+'&revision=eq.'+revision
    if (action==='campaign-delete') {
      if (job.started_at) return fail(res,409,'已经发送的邮件不能删除。')
      if (!(await mutate(env,filter+'&started_at=is.null')).length) return fail(res,409,changed)
      return res.json({ok:true})
    }
    if (action==='campaign-stop') {
      if (!job.started_at || job.stopped_at || !job.pending) return fail(res,409,'没有等待发送的邮件。')
      const now=new Date().toISOString()
      if (!(await mutate(env,filter+'&stopped_at=is.null&started_at=not.is.null',{stopped_at:now,updated_at:now,revision:revision+1})).length)
        return fail(res,409,changed)
      return res.json({job:await getJob(env,admin,id)})
    }
    if (!mailConfigured('campaign')) return fail(res,503,'阿里云邮件推送尚未配置。')
    let mail
    try { mail=content(job.content) } catch (e) { return fail(res,400,e.message) }
    if (action==='campaign-test') {
      if (job.started_at) return fail(res,409,changed)
      if (!testReady()) return fail(res,503,'管理员验证邮箱未配置。')
      const cutoff=new Date(Date.now()-60000).toISOString()
      const reserved=await mutate(env,filter+'&started_at=is.null&or=(test_at.is.null,test_at.lt.'+cutoff+')',{test_at:new Date().toISOString()})
      if (!reserved.length) return fail(res,429,'同一封邮件请间隔一分钟再测试。')
      try {
        await sendOne(mail,approver(),null,true,testLang)
        return res.json({ok:true})
      } catch { return fail(res,502,'测试邮件未确认受理，请先检查管理员邮箱。') }
    }
    if (action==='campaign-start') {
      if (!exact(body,['id','revision','kind','selectedOnly','count','fingerprint','confirm','serviceOnly']) ||
        job.started_at || body.confirm!==true || body.kind!==mail.kind || body.selectedOnly!==job.selected_only ||
        body.serviceOnly!==(mail.kind==='service') || !Number.isSafeInteger(body.count) || body.count<=0 ||
        typeof body.fingerprint!=='string' || !/^[a-f0-9]{64}$/.test(body.fingerprint))
        return fail(res,400,'请重新确认内容和发送范围。')
      const {audience}=await detail(env,job)
      if (body.count!==audience.count || body.fingerprint!==audience.fingerprint) return fail(res,409,changed)
      const started=await rpc(env,'start',{p_id:id,p_admin:admin,p_revision:revision,p_kind:mail.kind,p_fingerprint:body.fingerprint})
      if (!started.size) return fail(res,409,changed)
    } else if (action==='campaign-continue') {
      if (!job.started_at || job.stopped_at) return fail(res,409,changed)
    } else return fail(res,400,'未知操作。')
    return res.json(await drain(env,admin,id,mail))
  } catch {
    return fail(res,503,'暂时无法确认操作结果，请刷新邮件记录核对。')
  }
}
module.exports={handle}
