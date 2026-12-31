'use strict'
// 已生效的历史记录仍需在账号状态页解释原因。
const reasons={
  ai_input_risk:'智能学业分析中，你提交的消息在单独复核时仍触发 DeepSeek 输入内容安全拦截。',
  ai_attachment_risk:'智能学业分析中，你提交的消息和附件在单独复核时仍触发 DeepSeek 输入内容安全拦截。',
  ai_image_risk:'智能学业分析中，你上传的图片被 DeepSeek 图片安全检查拦截。'
}
// 判定内容风险。
const risk=async res=>res.status===400&&/^Content Exists Risk[.!]?$/i.test((await res.json()).error?.message?.trim()||'')
// 提供商拒绝时只结束该次回答。不要再次发送学生的问题或用拒绝结果处理账号。
async function review(res,meta=null) {
  const blocked=()=>{throw Error('filtered')}
  if(!res.ok){
    if(await risk(res)) blocked()
    throw Object.assign(Error('Provider unavailable'),{status:res.status})
  }
  const payload=await res.json()
  if(meta && payload?.usage) meta.usage=payload.usage
  const choice=payload?.choices?.[0]
  if(choice?.finish_reason==='content_filter'||choice?.message?.refusal) blocked()
  return choice
}

module.exports={review,reasons}
