'use strict'
const { supabaseRest } = require('./supabase')
const { assertAiConsent } = require('./ai-consent')

const UUID_RE = require('./uuid')

/**
 * Apply a user-confirmed academic plan draft into gpaway_account_state.
 * Stores an immutable snapshot so the student can undo immediately.
 */
// 处理学业方案应用请求。
async function handlePlanApply(req, res, auth) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).end()
  }
  const consentCheck = await assertAiConsent(auth)
  if (!consentCheck.ok) return res.status(consentCheck.status).json(consentCheck.body)

  const uid = auth.user.id
  const op = String(req.body?.op || 'apply')


  const undo = op === 'undo'
  if (!['apply','preview','undo'].includes(op) || (undo && !UUID_RE.test(req.body?.snapshotId || '')))
    return res.status(400).json({ error:'无效操作' })
  if (op === 'apply' && req.body.confirmed !== true)
    return res.status(400).json({ error:'未经用户明确确认，不得修改现有正式学业计划。' })
  const {getRawAccountState,lookupCourseInfo}=require('./ai-tools')
  const {state,revision}=await getRawAccountState(auth)
  if(!state) return res.status(503).json({error:'无法读取学业记录'})
  let added=[]
  if(!undo){
    let result
    try { result=require('./plan-rules').validate(state,req.body.terms,lookupCourseInfo) }
    catch(e){ return res.status(400).json({error:'请核对课程和学期信息。'}) }
    const {warnings,errors}=result
    added=result.added
    if(errors.length)return res.status(422).json({error:errors.join('；'),warnings})
    if(op==='preview')return res.json({revision,added,warnings})
    if(req.body.revision!==revision || (warnings.length && req.body.reviewed!==true))
      return res.status(409).json({error:'请重新预览并核实选课条件'})
  }
  const r=await supabaseRest(auth.env,'/rest/v1/rpc/gpaway_plan_change',{
    method:'POST',body:{p_user:uid,p_revision:revision,p_added:added,p_undo:undo?req.body.snapshotId:null}
  })
  if(!r.ok)return res.status(503).json({error:'保存失败，请稍后重试'})
  const saved=await r.json()
  if(!saved)return res.status(409).json({error:'档案已变更，无法覆盖，请刷新'})
  return res.json({ok:true,added,...saved})
}
module.exports={handlePlanApply}
