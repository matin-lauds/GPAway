'use strict'
const {guardStream}=require('./ai-guard')

// Some providers serialize a failed tool call as plain text. Tool arguments
// are never display text or instructions. Stop at the first protocol marker,
// even if the stream fragmented the opening tag across several deltas.
const toolMarkup=/<[ \t]*\/?[ \t]*(?:[|｜][ \t]*(?:DSML|tool[ _▁]calls?|function[ _▁]calls?)|(?:tool_calls?|function_call|invoke|parameter)(?:\s+name\s*=|[ \t]*>))/i
function visibleReply(text) {
  const at=text.search(toolMarkup)
  return at<0?text:text.slice(0,at)
}

// A citation can span multiple model deltas. Keep the open line until it is safe
// to release. Ordinary prose can be sent at a sentence boundary before a newline.
const heading=/^\s*(?:[>*#_\x60-]+\s*)*(?:参考(?:资料|文献|来源|链接)|參考(?:資料|文獻|來源|連結)|引用(?:来源|资料)?|(?:数据|资料|資訊|信息)?来源|出[处處]|sources?|references?|citations?|bibliography)\s*(?:[*_#\x60]*\s*)(?:[：:]|$)/i
// Remove process-only narration, not substantive academic facts or courses named Database Systems.
const auditHeading=/^\s*(?:#{1,6}\s*)?(?:\|\s*)?(?:检索(?:项|结果|步骤|情况)|檢索(?:項|結果|步驟|情況)|retrieval(?: results| process)?|search (?:item|results?|steps?))\s*(?:\||[:：]|$)/i
const auditOnly=/^\s*(?:[-*#>\s]|\|)*(?:(?:站内|站內|内部|內部|共享|GPAway)\s*(?:共享)?(?:知识库|知識庫|数据库|資料庫)|(?:本轮|本輪|本次)?(?:联网|聯網|在线|線上)?(?:检索|檢索|搜索|搜尋)(?:结果|結果|命中|过程|過程|步骤|步驟)?|(?:internal|shared|site) (?:knowledge base|database)|(?:online|web) (?:search|retrieval) (?:results?|query))[^。！？\n]*(?:收录|收錄|未收|未命中|命中|空白|空结果|零条|\d+\s*条|\d+\s*筆|未返回|没有.{0,5}结果|沒有.{0,5}結果|暂无|暫無|no (?:results|match)|not found|\d+\s*(?:results|records))[^。！？\n]*[。！？]?\s*$/i
const auditSeparator=/^\s*\|?[ :-]+(?:\|[ :-]+)+\|?\s*$/
function stripAudit(text){
  if(auditHeading.test(text)||auditOnly.test(text))return ''
  return text.replace(/^(\s*(?:[-*>]\s*)?)(?:从|從|根据|根據|依据|依據|基于|基於|参考|參考)(?:本轮|本輪|这一轮|這一輪|本次)?[^，。！？\n]{0,36}(?:检索|檢索|数据库|資料庫|知识库|知識庫)(?:到的|得到的|中的|的)?[^，。！？\n]{0,25}(?:来看|來看)?[，,:：]\s*/i,'$1')
    .replace(/^(\s*)Based on (?:the |our )?(?:current |internal |shared )?(?:search results|knowledge base|database|retrieval results)[,:]\s*/i,'$1')
}
function cleanLine(text){
  return stripAudit(text)
    .replace(/!?\[([^\]\n]*)\]\(\s*<?https?:\/\/[^\n)]*\)/gi,'$1')
    .replace(/(?:[（(]\s*(?:(?:参考资料|资料来源|来源|出处|source|ref)\s*[:：])[^()（）\n]+[)）])/gi,'')
    .replace(/\s*(?:\[(?:\^?\d{1,3})(?:\s*[,，–-]\s*\d{1,3})*\]|【(?:来源|参考|引文|[0-9]{1,3}†)[^】]*】|【\d{1,3}】)/g,'')
    .replace(/<?https?:\/\/[^\s<>，。；！？）]+>?/gi,'')
    .replace(/\b[a-f0-9]{32,}\b/gi,'')
    .replace(/[（(]\s*[)）]/g,'')
}
function replyStream(system,emit,lang){
  let sent=false
  function write(text){
    if(text)sent=true
    emit(text)
  }
  let pending='',inReferences=false,inAuditTable=false,protocol=false
  function flush(line,ending){
    if(auditHeading.test(line)){inAuditTable=line.includes('|');return}
    if(inAuditTable){
      if(auditSeparator.test(line)||auditOnly.test(line)||/^\s*\|/.test(line))return
      inAuditTable=false
    }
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
    if(protocol)return
    pending+=chunk
    const visible=visibleReply(pending)
    if(visible.length<pending.length){
      protocol=true
      pending=visible
    }
    let end
    while((end=pending.indexOf('\n'))!==-1){
      flush(pending.slice(0,end),'\n')
      pending=pending.slice(end+1)
    }
    if(inReferences||inAuditTable||heading.test(pending)||auditHeading.test(pending))return
    const cut=Math.max(pending.lastIndexOf('。'),pending.lastIndexOf('！'),pending.lastIndexOf('？'),pending.lastIndexOf('. '))
    if(cut>0 && !/[[【（(]|https?:\/\//i.test(pending.slice(0,cut+1))){
      write(cleanLine(pending.slice(0,cut+1)))
      pending=pending.slice(cut+1)
    }
  },{lang,onBlocked(message){
    // A partial word may still be waiting for the next complete sentence.
    // Discard it before showing the notice, even if it arrived in an earlier delta.
    pending=''
    if(!protocol)write((sent?'\n\n':'')+message)
  }})
  return {push:guard.push,finish(){
    guard.finish()
    if(pending)flush(pending,'')
    pending=''
  }}
}
function cleanReply(value){
  let references=false,audit=false
  const lines=[]
  for(const line of visibleReply(String(value||'')).split('\n')){
    if(auditHeading.test(line)){audit=line.includes('|');continue}
    if(audit){if(auditSeparator.test(line)||auditOnly.test(line)||/^\s*\|/.test(line))continue;audit=false}
    if(heading.test(line)){references=!/[：:]\s*[^*_\s]/u.test(line);continue}
    if(references){if(!/^\s*#{1,6}\s/.test(line))continue;references=false}
    const clean=cleanLine(line);if(clean||!line.trim())lines.push(clean)
  }
  return lines.join('\n').trimEnd()
}

module.exports={replyStream,cleanReply}
