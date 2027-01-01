'use strict'

// Compare proposed explanations with the student's verified result. The ranker
// only selects language. It never computes a grade or authorizes a lookup.
function terms(value){
  const tokens=new Set()
  for(const word of value.toLowerCase().match(/[a-z]{4,}|\p{Script=Han}+/gu)||[]){
    if(/^[a-z]/.test(word)){
      if(!/^(?:your|with|through|their|about|them|there|have|will|that|from|this|should|would|could|they|based|which|already|before|after|what|when|make|more|than|into|while|only)$/.test(word))tokens.add(word)
    }else for(let i=1;i<word.length;i++)tokens.add(word.slice(i-1,i+1))
  }
  return tokens
}
function features(context,reply){
  const known=terms(context),words=terms(reply)
  let shared=0
  for(const token of words)if(known.has(token))shared++
  const lines=reply.toLowerCase().split(/[.!?。！？\n]+/u).map(s=>s.trim()).filter(Boolean)
  return {
    overlap:Math.min(3,shared)/3,
    action:/\b(?:apply|write|use|reuse|build|test|choose|save|check|compare|turn|move|keep|map|ask|take|practice|edit|document|record|identify|calculate|revise|explain|draft|plot|track|request|measure|try|pair|start|focus|prepare|prioritize|finish|set|plan|complete|review|show)\b|先|把|整[理合]|再|改成|保留|安排|核[对對]/i.test(reply),
    purpose:/\b(?:to|if|when|because|before|until|since|so|after|how|where|why|once|then|without|between|instead|ahead)\b|如果|再|就|先|才能|之前|以便|等|利用|[为為]了|避免/i.test(reply),
    boilerplate:/\b(?:as (?:a|an)|i cannot|i am unable|guarantee|good luck|good work|study hard|in general|in summary|to summarize|various ways|based on the information|best of luck|consult (?:your|the)|pros and cons|well.rounded|all details)\b|建[议議]|綜合考慮|全面|因人而[异異]|努力|无法保证|提升自己|具体情况|具體情況/i.test(reply),
    duplicate:lines.length>new Set(lines).size||context.toLowerCase().includes(reply.toLowerCase()),
    newDetail:Math.min(1,(words.size-shared)/7),
    course:/\b[A-Z]{2,6}[ *]\d{4}\b/.test(reply)
  }
}
function quality(context,reply,weights=require('./matins-advice-weights.json')){
  const x=features(context,reply)
  return Object.entries(x).reduce((sum,[k,v])=>sum+v*weights[k],0)
}
module.exports={features,quality,terms}
