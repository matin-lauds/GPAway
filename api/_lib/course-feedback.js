'use strict'
const {supabaseRest} = require('./supabase')
const {displayFields} = require('../../assets/course-corrections')
const sections = ['guide','plan','minor']

async function read(env,path,options) {
  const response = await supabaseRest(env,'/rest/v1/'+path,options)
  if (!response.ok) throw Error('Course data unavailable')
  return response.json()
}
function rpc(env,action,body) {
  return read(env,'rpc/gpaway_'+action,{method:'POST',body})
}

function feedback(body) {
  if (!body || typeof body!=='object' || Array.isArray(body) ||
      Object.keys(body).some(k=>!['section','context','code','message','language'].includes(k))) return null
  const {section,context,code='',message,language}=body
  if (!sections.includes(section) || !['zh','zh-Hant','en'].includes(language)) return null
  if (![context,code,message].every(x=>typeof x==='string') ||
      !context.trim() || context.length>180 || code.length>64 || message.length>1500 ||
      Array.from(message.trim()).length<5 || /[\u0000-\u001f\u007f]/u.test(context+code) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(message)) return null
  return {p_section:section,p_context:context.trim(),p_code:code.trim(),
    p_message:message.trim().replace(/\r\n?/g,'\n'),p_language:language}
}

async function handle(req,res,{env,user}) {
  res.setHeader('Cache-Control','private, no-store')
  if (req.headers.origin && req.headers.origin!=='https://'+req.headers.host)
    return res.status(403).json({error:'origin'})
  try {
    if (req.query.action==='course-corrections') {
      if (req.method!=='GET') return res.status(405).end()
      const offset=Number(req.query.offset||0)
      if (!Number.isSafeInteger(offset) || offset<0 || offset>50000) return res.status(400).json({error:'invalid'})
      // Only published display fields. No reviews, admin/user IDs, submission details or edit history.
      const rows=await read(env,'gpaway_course_corrections?select=target,fields&fields=neq.%7B%7D&order=target.asc&limit=101&offset='+offset)
      return res.json({items:rows.slice(0,100).map(({target,fields})=>({target,fields:displayFields(fields)})),more:rows.length>100})
    }
    if (req.method==='GET') return res.json(await rpc(env,'course_reward_info',{p_user:user.id}))
    if (req.method!=='POST') return res.status(405).end()
    const fields=feedback(req.body)
    if (!fields) return res.status(400).json({error:'invalid'})
    const result=await rpc(env,'submit_course_feedback',{p_user:user.id,...fields})
    if (result.error==='rate_limited') return res.status(429).json({error:'rate_limited'})
    if (!result.id) throw Error()
    return res.json({ok:true,id:result.id,duplicate:!!result.duplicate})
  } catch {
    return res.status(503).json({error:'retry'})
  }
}
// Export only the account's own feedback and outcome, never internal notes or reviewer IDs.
async function archive(env,userId) {
  const items=[]
  const fields=['id','section','context','course_code','message','submitted_at','status','reviewed_at','reward_tier','reward_until']
  for (;;) {
    const rows=await read(env,'gpaway_course_feedback?select=user_id,'+fields.join(',')+
      '&user_id=eq.'+encodeURIComponent(userId)+'&order=submitted_at.asc,id.asc&limit=200&offset='+items.length)
    if (!Array.isArray(rows)) throw Error('Invalid course feedback export')
    for (const row of rows) {
      if (row.user_id!==userId) throw Error('Invalid course feedback owner')
      items.push(Object.fromEntries(fields.map(k=>[k,row[k]])))
    }
    if (rows.length<200) return items
  }
}
module.exports = {handle,read,rpc,feedback,sections,archive}
