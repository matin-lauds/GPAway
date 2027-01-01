'use strict'

// Continue a short correction only from the immediately preceding student
// turn. Never infer a grade or a credit count from an assistant's example.
function previous(history,read){
  const recent=history.slice(-12)
  const index=recent.findLastIndex(t=>t?.role==='user')
  if(index<0||typeof recent[index].content!=='string')return
  return read(recent[index].content,recent.slice(0,index))
}

const retake=/重修|重[读讀]|重[考補补]|再修一次|\b(?:retak(?:e|es|ing)|retook|repeat(?:ed|ing)?)\b/i
function creditCount(raw){
  return Number(raw)||'零一二三四五六七八九'.indexOf(raw.replace(/[两兩]/,'二'))
}
function projectionChange(q){
  const t=q.replace(/[。!?,]+$/,'').trim()
  const hours=t.match(/^(?:那|假[设設]|如果|改[成為为]|[换換]成|是){0,4}\s*([1-9一二两兩三四五六七八九])\s*[学學]分(?:呢|的[话話]呢?)?$/)||
    t.match(/^(?:what about|how about|make it|what if it(?:'s| were))\s+([1-9])[- ]?credits?(?: instead)?$/i)
  if(hours)return {credits:creditCount(hours[1])}
  const match=t.match(/^(?:那|如果|要是|假[設设如]|改[成為为]|[换換]成|是|拿到?|考|成[绩績]){0,4}\s*([A-DF][+-]?|NP|[PWI])\s*(?:[呢嗎吗]|的[話话]呢?)?$/i)||
    t.match(/^(?:(?:what|how) about|what if|if|assuming|suppose|try|make it)\s+(?:(?:i (?:get|got|earn|earned)|it(?:'s| is| was| were))\s+)?(?:(?:an?|the)\s+)?([A-DF][+-]?|NP|[PWI])(?: instead)?$/i)
  if(match)return {grade:match[1].toUpperCase()}
}

// Relative semesters follow the same Fall/Spring convention as registration.
// A missing term never falls back to the student's entire transcript.
function selectTerm(request,current,year){
  const {calendar}=require('./plan-rules')
  const start=calendar.indexOf(current)
  const regular=k=>/秋季|春季/.test(k)
  if(request==='current')return start>=0?current:null
  if(request==='next'||request==='last'){
    if(start<0)return null
    return (request==='next'?calendar.slice(start+1):calendar.slice(0,start).reverse()).find(regular)||null
  }
  if(!Number.isInteger(year))return null
  return calendar.find(k=>String(year+Number(k[0])+(k.endsWith('秋季')?0:1))+k.slice(2)===request)||null
}
function termScope(q){
  const relative=q.match(/(?:本|[这這][个個]?|[上下]一?[个個]?)[学學]期|(?:this|current|last|previous|next)(?:semester|term)/g)
  const absolute=q.match(/20\d\d年?[春夏秋冬]季?|(?:fall|autumn|winter|spring|summer)20\d\d/g)
  if((relative?.length||0)+(absolute?.length||0)!==1)return
  if(relative){
    const key=relative[0]
    return [key,/^(?:下|next)/.test(key)?'next':/^(?:上|last|previous)/.test(key)?'last':'current']
  }
  const key=absolute[0],season=key.match(/[春夏秋冬]/)?.[0]||
    ({fall:'秋',autumn:'秋',winter:'冬',spring:'春',summer:'夏'})[key.slice(0,-4)]
  return [key,key.match(/20\d\d/)[0]+season+'季']
}

// Match a full request after removing exactly one recognized semester. This
// also prevents "Fall 2026" itself from being interpreted as a course code.
function courseRequest(q,termText,raw){
  if(!/\d{3}/.test(q))return
  // Identify the code before removing word boundaries. An adjacent name or
  // possessive cannot become part of the course subject.
  const codes=[...raw.matchAll(/(?<![a-z\d])([a-z]{2,10})(?:\s*[*-])?\s*(\d{3,4}[a-z]?)(?![a-z\d])/g)]
    .filter(([,subject,number])=>subject+number!==termText)
  if(codes.length!==1)return
  const [token,subject,number]=codes[0]
  q=q.replace(token.replace(/\s/g,''),'@')
  if(termText){
    const [before,after]=q.split(termText)
    if(after===undefined)return
    const tail=after.replace(/^(?:[学學]期|semester|term|s(?=grade|score|@))/,'')
    q=(tail.startsWith('@')?before:before.replace(/(?:for|in|during|from)(?:the)?$/,''))+tail
  }
  q=q.replace(/^(?:(?:can|could|would)you)?(?:please)?/,'')
  // A question about posting status needs the same single-course lookup.
  // Keep the grammar anchored so a statement, a peer or an additional task
  // cannot silently become a lookup of the signed-in student's grade.
  const posted=/^(?:has|is)(?:my|the)?(?:@(?:grade|mark|score)|(?:grade|mark|score)(?:for|in|on)@)(?:been)?(?:posted|released|published|out|in)(?:yet|already)?$/.test(q)||
    /^(?:[请請]|[帮幫替]我|[查看]一?下|查看|看看|我的?|[这這那][门門][课課]?){0,6}@的?(?:已[经經]?)?(?:出(?:分|成[绩績])|(?:成[绩績]|分[数數])(?:出[来來]?|公布))(?:了?[吗嗎]|了?[没沒]有?)$/.test(q)
  if(posted||/^(?:what(?:grade)?didi(?:get|earn|score|receive)|(?:what(?:was|is|s|about)|show(?:me)?|check|tellme)my(?:grade|score))(?:in|for|on)(?:my)?@(?:please)?$/.test(q)||
    /^(?:what(?:was|is|s)|show(?:me)?|check|tellme)my@(?:grade|score)(?:please)?$/.test(q)||
    termText&&/^my(?:grade|score)(?:in|for|on)@$/.test(q)||
    /^(?:只|那|[请請]|[帮幫替]我|[给給]我|[查看]一?下|查看|查[询詢]?|看看?|我想?|我?自己|本人|的){0,6}@的?(?:成[绩績]|分[数數]|考了(?:多少|[几幾])分)(?:是?(?:多少|[几幾])分?|呢|[吗嗎])?$/.test(q))
    return (subject+' '+number).toUpperCase()
}

function previousLookup(history,read){
  return previous(history,(raw,earlier)=>{
    const direct=read(raw,earlier)
    if(direct)return direct
    // A confirmation is stored as typed ("Yes"), not the resolved request.
    // Reuse the account resolver. Never extract a course or result from a reply.
    const {self,text}=require('./account-question').resolveQuestion(raw,{},earlier)
    if(self&&text&&text!==raw){
      const resolved=read(text,[])
      if(resolved?.course)return resolved
    }
  })
}

function lookup(q,history,read,raw=q){
  if(!q||q.length>110)return ''
  const [termText,term]=termScope(q)||[]
  const course=courseRequest(q,termText,raw)
  if(course)return term?{course,term}:{course}
  const side=q.match(/美方|中方|chinese(?:side)?|usside|us(?=gpa|grade)/)?.[0]
  const track=side?(/^(?:中|chinese)/.test(side)?'中方':'美方'):null
  let rest=q.replace(side||'','').replace(termText||'','')
  if(term)rest=rest.replace(/(?:for|in|during)(?:the)?$/,'')
  if((track||term)&&/^(?:那|那么|那麼|[呢嗎吗]|[沒没]有|whatabout|howabout|the|and){0,4}$/.test(rest)){
    const prior=term&&!track?previousLookup(history,read):previous(history,read)
    if(prior?.course&&term&&!track)return {course:prior.course,term}
    if(!prior||prior.course||!['grades','gpa','pending','posted','status'].includes(prior.mode||prior))return ''
    return {mode:prior.mode||prior,term:term||prior.term,side:track||prior.side}
  }
  // Restrict shortcuts to short record requests. Questions about rules,
  // comparisons, admissions and grade changes still use the advisor.
  const body=rest.replace(/^(?:算了)?(?:不用|不要|不再|[别別]|停止|取消)(?:[预預][测測]|[试試]算|假[设設]|模[拟擬])了?|^(?:nevermind|forget(?:the|that)forecast|(?:stop|dont)(?:predict|project)(?:ing)?)/,'')
    .replace(/^(?:我想|我的?|的|[请請]|[帮幫]我|那|再|[查说說看]一?下|查|看|只|就|列出|[显顯]示|[现現]在|目前|[实實][际際]的?|真[实實正]的?|[试試]算前的?|[还還]有|[还還]|有){0,7}/,'')
    .replace(/^(?:so|just|please|whats?|which|are|is|was|were|show|tell|me|list|check|my|the|actual|real|current|overall|recorded){0,8}/,'')
    .replace(/without(?:the|that|any)?(?:projection|forecast)$/,'')
    .replace(/(?:是多少|多少|[吗嗎呢了]|有哪些|就好|即可|[吧啊]|please|rightnow){0,3}$/,'')
  if(!body)return ''
  let mode
  if(/^(?:[绩績][点點]|gpa|累[计計]gpa|cumulativegpa)$/.test(body))mode='gpa'
  if(/^(?:(?:拿[过過]|已[录錄]入|已[经經]?拿到)的?成[绩績]|成[绩績]|修完的[课課]程?|已修的?[课課]程?|grades?|marks?|transcript|courses(?:ive|ihave|i)completed)$/.test(body))mode='grades'
  const status=body.replace(/^(?:哪些|哪?[几幾])?[门門]?[课課]?程?/,'').replace(/的?[课課]程?$/,'')
    .replace(/(?:出|拿到)了?(?:[几幾][门門])?成[绩績]/,'出分')
  if(/^(?:[还還]?(?:未|[没沒]有?|待|尚未)出分|(?:howmany|any)?(?:ofmy|my)?(?:grades?|courses?|classes)(?:are|is)?(?:still)?(?:pending|missing|awaitinggrades|(?:haventbeen|havenotbeen|not(?:yet)?)posted(?:yet)?|outstanding)|pendinggrades?)$/.test(status))mode='pending'
  if(/^(?:(?:已[经經]?)?出分|(?:howmany)?(?:ofmy|my)?grades?(?:are|havebeen)?(?:already)?(?:posted|out|in)|postedgrades?)$/.test(status))mode='posted'
  if(/^(?:出分情[况況]|成[绩績]出[来來]|已出分?(?:和|及|[与與])待出分(?:情[况況])?|gradestatus)$/.test(body))mode='status'
  if(!term&&/^(?:(?:需要|要|[该該])重修|重修清[单單]|(?:howmany)?(?:courses|classes)(?:doi|i)(?:needto|haveto|should)retake|doineedtoretake(?:any(?:classes|courses))?)$/.test(status))mode='retakes'
  if(!mode)return ''
  if(!track&&!term&&['gpa','grades'].includes(mode))return mode
  return {mode,side:track,term:term||(['posted','pending','status'].includes(mode)?'current':undefined)}
}

const safe=s=>String(s||'').replace(/[^\p{L}\d .+-]/gu,'').slice(0,42)
function answer(profile,kind,lang,plain){
  const {term,mode,side,course}=kind
  const say=(zh,tw,en)=>lang==='en'?en:lang==='zh-Hant'?tw:zh
  const track=side==='美方'?say('美方','美方','US'):side==='中方'?say('中方','中方','Chinese'):''
  const title=[profile.gradeTerm,track].filter(Boolean).join(' · ')
  const prefix=title?title+' · ':''
  if(term&&!profile.gradeTerm)return say('无法匹配该学期，请核对学期设置。','無法匹配該學期，請核對學期設定。','I couldn’t match that semester. Check your term settings.')
  if(term&&side==='中方')return say('中方记录没有按学期归档，可查询中方累计成绩。','中方紀錄沒有按學期歸檔，可查詢中方累計成績。','Chinese-side grades are not grouped by term. You can ask for the overall record.')
  if(mode==='gpa'){
    const gpa=term?profile.termGpas?.[profile.gradeTerm]:side==='中方'?profile.cnSummary?.gpa:profile.usSummary?.gpa
    return prefix+(term&&!track?say('美方 ','美方 ','US '):'')+(Number.isFinite(gpa)?'GPA **'+gpa.toFixed(2)+'**':
      say('暂无计入 GPA 的成绩。','暫無計入 GPA 的成績。','No recorded grades count toward GPA.'))
  }
  if(mode==='retakes'){
    const checks=(profile.retakeChecks||[]).filter(c=>!side||c.side===side)
    const retry=checks.filter(c=>c.retry||c.pending)
    if(!checks.length)return prefix+say('没有可核对的已出分记录。','沒有可核對的已出分紀錄。','No posted grades are available to check.')
    if(!retry.length)return prefix+say('按当前生效成绩，没有需要核对重修的课程。','按目前生效成績，沒有需要核對重修的課程。','No retakes are flagged by your current grades.')
    return prefix+retry.map(c=>[safe(c.code),safe(c.grade),c.pending?say('已安排重修，尚未出分','已安排重修，尚未出分','Retake scheduled, no new grade yet'):
      c.met?say('已达要求，可选重修','已達要求，可選重修','Requirement met, retake optional'):
      say('未达课程要求，请核对重修安排','未達課程要求，請核對重修安排','Requirement not met, check retake options')].join(' · ')).join('\n')
  }
  const rows=profile.courses.filter(c=>(!side||c.side===side)&&(!term||c.term===profile.gradeTerm)&&
    (!course||String(c.code).toUpperCase().replace(/[\s*-]+/g,'')===course.replace(' ','')))
  const posted=rows.filter(c=>c.status==='已修'&&c.grade!=null&&c.grade!=='')
  if(course){
    if(posted.length)return plain({...profile,courses:posted},'grades',lang)
    const pending=rows.find(c=>c.status==='在修')||rows.find(c=>c.status==='计划')
    if(pending){
      const status=pending.status==='在修'?say('在修，尚未出分。','在修，尚未出分。','In progress, awaiting a grade.'):
        say('计划课程，尚无成绩。','計畫課程，尚無成績。','Planned course, no grade yet.')
      return [title||safe(pending.term),course,status].filter(Boolean).join(' · ')
    }
    if(!term)return say('还没有 '+course+' 的成绩。','還沒有 '+course+' 的成績。','No grade is recorded for '+course+'.')
    return prefix+course+' · '+say('该学期没有这门课的成绩。','該學期沒有這門課的成績。','No grade recorded for this semester.')
  }
  if(mode==='grades')return prefix+(posted.length?plain({...profile,courses:posted},'grades',lang):
    say('暂无已录入的成绩。','暫無已錄入的成績。','No grades recorded.'))
  const waiting=rows.filter(c=>c.status==='在修')
  const other=rows.filter(c=>!posted.includes(c)&&!waiting.includes(c))
  const codes=items=>items.length?' · '+items.map(c=>safe(c.code)).join(', '):''
  const lines=[]
  if(mode!=='pending')lines.push(say('已出分 ','已出分 ','Posted grades ')+posted.length+(posted.length?'\n'+plain({...profile,courses:posted},'grades',lang):''))
  if(mode!=='posted')lines.push(say('在修待出分 ','在修待出分 ','In progress, awaiting grades ')+waiting.length+codes(waiting))
  if(other.length)lines.push((profile.futureTerm?say('计划课程，未计入待出分 ','計畫課程，未計入待出分 ','Planned, excluded from pending grades '):
    say('未录入成绩 ','未錄入成績 ','No grade recorded '))+other.length+codes(other))
  return prefix+lines.join('\n')
}

module.exports={previous,retake,projectionChange,creditCount,selectTerm,lookup,answer}
