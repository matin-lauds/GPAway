'use strict'
const {guardStream}=require('./ai-guard')

// A citation can span multiple model deltas. Keep the open line until it is safe
// to release. Ordinary prose can be sent at a sentence boundary before a newline.
const heading=/^\s*(?:[>*#_\x60-]+\s*)*(?:参考(?:资料|文献|来源|链接)|參考(?:資料|文獻|來源|連結)|引用(?:来源|资料)?|(?:数据|资料|資訊|信息)?来源|出[处處]|sources?|references?|citations?|bibliography)\s*(?:[*_#\x60]*\s*)(?:[：:]|$)/i
function cleanLine(text){
  return text
    .replace(/!?\[([^\]\n]*)\]\(\s*<?https?:\/\/[^\n)]*\)/gi,'$1')
    .replace(/(?:[（(]\s*(?:(?:参考资料|资料来源|来源|出处|source|ref)\s*[:：])[^()（）\n]+[)）])/gi,'')
    .replace(/\s*(?:\[(?:\^?\d{1,3})(?:\s*[,，–-]\s*\d{1,3})*\]|【(?:来源|参考|引文|[0-9]{1,3}†)[^】]*】|【\d{1,3}】)/g,'')
    .replace(/<?https?:\/\/[^\s<>，。；！？）]+>?/gi,'')
    .replace(/\b[a-f0-9]{32,}\b/gi,'')
    .replace(/[（(]\s*[)）]/g,'')
}
function replyStream(system,write){
  let pending='',inReferences=false
  function flush(line,ending){
    if(heading.test(line)){
      // A one-line source note should not hide the answer that follows.
      inReferences=!/[：:]\s*[^*_\s]/u.test(line)
      return
    }
    if(inReferences){
      if(!/^\s*#{1,6}\s/.test(line))return
      inReferences=false
    }
    const safe=cleanLine(line)
    if(safe || !line.trim())write(safe+ending)
  }
  const guard=guardStream(system,chunk=>{
    pending+=chunk
    let end
    while((end=pending.indexOf('\n'))!==-1){
      flush(pending.slice(0,end),'\n')
      pending=pending.slice(end+1)
    }
    if(inReferences||heading.test(pending))return
    const cut=Math.max(pending.lastIndexOf('。'),pending.lastIndexOf('！'),pending.lastIndexOf('？'),pending.lastIndexOf('. '))
    if(cut>0 && !/[[【（(]|https?:\/\//i.test(pending.slice(0,cut+1))){
      write(cleanLine(pending.slice(0,cut+1)))
      pending=pending.slice(cut+1)
    }
  })
  return {push:guard.push,finish(){
    guard.finish()
    if(pending)flush(pending,'')
    pending=''
  }}
}
function cleanReply(value){
  const lines=String(value||'').split('\n')
  const at=lines.findIndex(line=>heading.test(line))
  return (at===-1?lines:lines.slice(0,at)).map(cleanLine).join('\n').trimEnd()
}

module.exports={replyStream,cleanReply}
