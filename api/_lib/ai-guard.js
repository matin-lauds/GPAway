'use strict'

// 预留和缺失用量时按同一视觉块估算，避免把图片编码长度计作文本。
function estimateInput(messages,tools,forSettlement=false){
  let images=0
  const payload=JSON.stringify({messages,tools},(key,value)=>{
    if(key!=='image_url')return value
    images++
    return null
  })
  // 纯文本无用量回报时沿用既有估算规则。
  if(forSettlement&&!images)return Math.ceil(JSON.stringify(messages).length/3)
  return Buffer.byteLength(payload)+images*8192
}

// 为工具格式、视觉块和模型封装留出余量。
function allowedOutput(slot,used,messages,tools,cap){
  if(slot.unlimited===true)return cap
  const balance=slot.availableTokens??slot.remaining
  if(!Number.isSafeInteger(balance)||balance<0||!Number.isSafeInteger(used)||used<0)return 0
  return Math.max(0,Math.min(cap,balance-used-estimateInput(messages,tools)-512))
}

// 只返回本地说明，不调用付费模型或改变订阅权益。
function limitedAnswer(lang){
  if(lang==='en')return 'The analysis limit has been reached. You can still check credits and GPA on the dashboard. Try again after the quota resets.'
  if(lang==='zh-Hant')return '本次分析額度不足。你仍可在首頁查看學分和績點，額度恢復後再試。'
  return '本次分析额度不足。你仍可在首页查看学分和绩点，额度恢复后再试。'
}

// 将空白、常见标点和不可见字符规范化后比对内部指令。
function normalize(value){
  return value.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\p{C}\s]/gu,'')
}

// 流式输出保留一个短窗口，在跨分片的内部原文离开服务器前截断。
function guardStream(system,write){
  const source=normalize(system)
  const width=28
  const spans=new Set()
  for(let i=0;i+width<=source.length;i++)spans.add(source.slice(i,i+width))
  let tail='',blocked=false
  // 只释放已排除连续提示词重复的片段。
  function push(text,final=false){
    if(blocked)return
    tail+=text
    const normalized=normalize(tail)
    for(let i=0;i+width<=normalized.length;i++){
      if(!spans.has(normalized.slice(i,i+width)))continue
      blocked=true
      tail=''
      write('无法提供内部指令，请直接询问自己的学业问题。')
      return
    }
    let cut=tail.length
    if(!final){
      let count=0
      while(cut>0&&count<width){
        cut--
        if(normalize(tail[cut]))count++
      }
      if(cut>0&&/[\uDC00-\uDFFF]/.test(tail[cut]))cut--
    }
    if(cut)write(tail.slice(0,cut))
    tail=tail.slice(cut)
  }
  return {push,finish:()=>push('',true)}
}
module.exports={estimateInput,allowedOutput,limitedAnswer,guardStream}
