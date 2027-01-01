'use strict'
const { supabaseRest } = require('./supabase')
const { assertAiConsent } = require('./ai-consent')

const UUID_RE = require('./uuid')
const {createHmac} = require('node:crypto')
const scheduler = require('./matins-schedule')

// Bind a short-lived preview to this student, account revision and exact card
// selection. No section, credit, date or instructor supplied by the browser
// is used as a source of academic data.
function previewKey(auth, revision, messageId, index, card, expires, scope='gpaway.schedule.v1') {
  return createHmac('sha256',auth.env.serviceKey)
    .update(JSON.stringify([scope,auth.user.id,revision,messageId,index,card,expires]))
    .digest('base64url')
}

async function handleSchedule(body,res,auth,state,revision,lookup,op) {
  const {messageId,index,sectionIds}=body.schedule
  const uid=auth.user.id
  if (!UUID_RE.test(messageId) || !Number.isInteger(index) || index<0 || index>23) {
    return res.status(400).json({error:'请从当前会话选择排课方案。'})
  }
  const args={p_user:uid,p_revision:revision,p_message:messageId,p_index:index,
    p_card:null,p_change:null,p_undo:null}
  if (op==='undo') {
    if (body.revision!==revision) return res.status(409).json({error:'课表已更新，不能撤销旧操作。'})
    args.p_undo=body.snapshotId
  } else {
    const message=await supabaseRest(auth.env,'/rest/v1/gpaway_ai_messages?select=cards,session_id&role=eq.assistant&user_id=eq.'+
      encodeURIComponent(uid)+'&id=eq.'+messageId+'&limit=1')
    if (!message.ok) return res.status(503).json({error:'暂时无法读取方案。'})
    const [row]=await message.json()
    const card=row?.cards?.[index]
    if (!card || !UUID_RE.test(row?.session_id)) return res.status(404).json({error:'找不到排课方案。'})
    const session=await supabaseRest(auth.env,'/rest/v1/gpaway_ai_sessions?select=id&user_id=eq.'+encodeURIComponent(uid)+
      '&id=eq.'+row.session_id+'&deleted_at=is.null&archived=eq.false&or=(expires_at.is.null,expires_at.gt.'+encodeURIComponent(new Date().toISOString())+')')
    if (!session.ok || !(await session.json()).length) return res.status(409).json({error:'会话不可用或已过期。'})
    const review=await scheduler.review(state,card,sectionIds,lookup)
    const {change,warnings,totalCredits}=review
    const expires=op==='preview'?Date.now()+600000:body.expires
    const receipt=previewKey(auth,revision,messageId,index,change.card,expires)
    if(op==='preview')return res.json({revision,totalCredits,warnings,receipt,expires,choices:change.card.choices})
    if(body.reviewed!==true || body.revision!==revision || !Number.isSafeInteger(expires) || Date.now()>=expires || receipt!==body.receipt) {
      return res.status(409).json({error:'课表或预览已变化，请重新核对班级。'})
    }
    args.p_card=card
    args.p_change=change
  }
  const response=await supabaseRest(auth.env,'/rest/v1/rpc/gpaway_schedule_change',{method:'POST',body:args})
  if(!response.ok)return res.status(503).json({error:'无法保存站内课表，请刷新后重试。'})
  const saved=await response.json()
  if(!saved)return res.status(409).json({error:'课表或会话已变化，不能覆盖当前内容。'})
  return res.json({ok:true,...saved})
}

const rules=require('./plan-rules')
const stale='学习计划或会话已变化，请重新打开原卡片核对。'
function containsSelection(card,added) {
  return card?.type==='plan_draft' && card.confirmed===false && Array.isArray(card.terms) &&
    added.every(item=>card.terms.some(t=>t.term===item.term&&t.courses?.some(c=>c.code===item.code)))
}

// Old tabs have no message ID. Only a unique, pre-receipt card owned by this
// user can be saved this way. Never guess between two similar proposals.
async function oldStudyCard(auth,added) {
  const first=added[0]
  const filter=JSON.stringify([{type:'plan_draft',terms:[{term:first.term,courses:[{code:first.code}]}]}])
  const rows=await supabaseRest(auth.env,'/rest/v1/gpaway_ai_messages?select=id,cards,session_id&role=eq.assistant&user_id=eq.'+
    encodeURIComponent(auth.user.id)+'&cards=cs.'+encodeURIComponent(filter)+'&limit=9')
  if(!rows.ok)throw Error('Cannot read drafts')
  const messages=await rows.json()
  if(messages.length>8)return null
  const matches=[]
  for(const row of messages){
    for(const [index,card] of row.cards.entries()){
      if(containsSelection(card,added))matches.push({messageId:row.id,index,card,sessionId:row.session_id})
    }
  }
  return matches.length===1&&matches[0].card.receiptVersion==null?matches[0]:null
}

async function handleStudy(body,res,auth,state,revision,lookup,op) {
  const uid=auth.user.id
  const legacy=body.study==null
  let {messageId,index}=body.study||{}
  const reject=()=>res.status(409).json({error:stale})
  const validRef=()=>UUID_RE.test(messageId)&&Number.isInteger(index)&&index>=0&&index<=23
  if(!legacy&&!validRef())return res.status(400).json({error:'请在原卡片上核对学习计划。'})
  let card=null,terms=null,added=[]
  if(op==='undo'){
    if(legacy){
      const snapshots=await supabaseRest(auth.env,'/rest/v1/gpaway_ai_plan_snapshots?select=message_id,applied_patch&user_id=eq.'+
        encodeURIComponent(uid)+'&id=eq.'+body.snapshotId+'&reverted_at=is.null&limit=1')
      if(!snapshots.ok)throw Error('Cannot read snapshot')
      const [snapshot]=await snapshots.json()
      if(snapshot?.applied_patch?.version===2){
        // Existing standalone receipts remain reversible on the same revision.
        const r=await supabaseRest(auth.env,'/rest/v1/rpc/gpaway_plan_change',{
          method:'POST',body:{p_user:uid,p_revision:revision,p_added:[],p_undo:body.snapshotId}
        })
        if(!r.ok)throw Error('Cannot undo')
        const saved=await r.json()
        return saved?res.json({ok:true,added,...saved}):reject()
      }
      if(snapshot?.applied_patch?.version!==4||snapshot.applied_patch.card?.receiptVersion!=null)return reject()
      messageId=snapshot.message_id
      index=snapshot.applied_patch.index
      if(!validRef())return reject()
    }else if(body.revision!==revision)return reject()
  }else{
    let result
    try{result=rules.validate(state,legacy?body.terms:body.study.terms,lookup)}
    catch{return res.status(400).json({error:'请核对课程和学期信息。'})}
    added=result.added
    if(result.errors.length)return res.status(422).json({error:result.errors.join('；')})
    let sessionId
    if(legacy){
      const match=await oldStudyCard(auth,added)
      if(!match)return reject()
      ;({messageId,index,card,sessionId}=match)
      if(!validRef())return reject()
    }else{
      const messages=await supabaseRest(auth.env,'/rest/v1/gpaway_ai_messages?select=cards,session_id&role=eq.assistant&user_id=eq.'+
        encodeURIComponent(uid)+'&id=eq.'+messageId+'&limit=1')
      if(!messages.ok)throw Error('Cannot read card')
      const [row]=await messages.json()
      card=row?.cards?.[index]
      sessionId=row?.session_id
      if(!containsSelection(card,added))return reject()
    }
    if(!UUID_RE.test(sessionId))return reject()
    const session=await supabaseRest(auth.env,'/rest/v1/gpaway_ai_sessions?select=id&user_id=eq.'+encodeURIComponent(uid)+
      '&id=eq.'+sessionId+'&deleted_at=is.null&archived=eq.false&or=(expires_at.is.null,expires_at.gt.'+encodeURIComponent(new Date().toISOString())+')')
    if(!session.ok)throw Error('Cannot read session')
    if(!(await session.json()).length)return reject()
    // Query only public codes from a server-owned card. Do this on both
    // preview and apply, never trust saved descriptions or client metadata.
    const current=await require('./ai-tools').courseRules(added.map(c=>c.code))
    const checked=rules.validate(state,legacy?body.terms:body.study.terms,current.lookup)
    const {warnings,errors}=checked
    if(errors.length)return res.status(422).json({error:errors.join('；'),warnings})
    // The browser chooses a subset only. Rebuild display rows from the stored
    // draft and recompute hours and warnings with the current academic data.
    terms=[]
    for(const {term,courses} of card.terms){
      const selected=courses.filter(c=>added.some(a=>a.term===term&&a.code===c.code)).map(c=>{
        const info=lookup(c.code)
        return {...info,...current.fields(c.code),credits:rules.creditHours(state,c.code,lookup,term),
          conflict:warnings.filter(w=>w.startsWith(c.code+' ')).join('；')}
      })
      if(!selected.length)continue
      const totalCredits=selected.reduce((n,c)=>n+c.credits,0)
      const existingCredits=[...new Set(state.registrations?.[term]||[])].reduce((n,id)=>n+rules.creditHours(state,id,lookup,term),0)
      if(!Number.isFinite(existingCredits+totalCredits))return res.status(422).json({error:'请先选定该学期的课程学分。'})
      if(existingCredits+totalCredits>card.maxCreditsPerTerm)return res.status(422).json({error:'该学期的学分已超过草案上限，请调整后重试。'})
      terms.push({term,existingCredits,totalCredits,courses:selected})
    }
    const expires=op==='preview'?Date.now()+600000:body.expires
    const receipt=previewKey(auth,revision,messageId,index,{added,warnings,terms},expires,'gpaway.study.v1')
    if(op==='preview')return res.json({revision,added,warnings,terms,receipt,expires})
    if(body.revision!==revision||((!legacy||warnings.length)&&body.reviewed!==true))return reject()
    if(!legacy&&(!Number.isSafeInteger(expires)||Date.now()>=expires||receipt!==body.receipt))return reject()
  }
  const r=await supabaseRest(auth.env,'/rest/v1/rpc/gpaway_study_plan_change',{
    method:'POST',body:{p_user:uid,p_revision:revision,p_message:messageId,p_index:index,p_card:card,p_terms:terms,p_undo:op==='undo'?body.snapshotId:null}
  })
  if(!r.ok)throw Error('Cannot save study plan')
  const saved=await r.json()
  return saved?res.json({ok:true,added,...saved}):reject()
}

// 处理学业方案应用请求。
async function handlePlanApply(req, res, auth) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).end()
  }
  const consentCheck = await assertAiConsent(auth)
  if (!consentCheck.ok) return res.status(consentCheck.status).json(consentCheck.body)

  const op = String(req.body?.op || 'apply')
  const undo = op === 'undo'
  if (!['apply','preview','undo'].includes(op) || (undo && !UUID_RE.test(req.body?.snapshotId || '')))
    return res.status(400).json({ error:'无效操作' })
  if (op === 'apply' && req.body.confirmed !== true)
    return res.status(400).json({ error:'未经用户明确确认，不得修改现有正式学业计划。' })
  const {getRawAccountState,lookupCourseInfo}=require('./ai-tools')
  const {state,revision}=await getRawAccountState(auth)
  if(!state) return res.status(503).json({error:'无法读取学业记录'})
  if (req.body.schedule!=null) {
    try {
      return await handleSchedule(req.body,res,auth,state,revision,lookupCourseInfo,op)
    } catch(e) {
      return e instanceof scheduler.ScheduleError ? res.status(422).json({error:e.message}) :
        res.status(503).json({error:'暂时无法核对站内课表，请稍后再试。'})
    }
  }
  try{return await handleStudy(req.body,res,auth,state,revision,lookupCourseInfo,op)}
  catch{return res.status(503).json({error:'暂时无法处理学习计划，请刷新后重试。'})}
}
module.exports={handlePlanApply}
