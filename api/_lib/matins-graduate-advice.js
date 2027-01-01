'use strict'
const {normalize}=require('./matins-features')

const degree=/申研|读研|硕士|碩士|大学|博士|研究生|留学|申请|招生|录取|\b(?:graduate (?:school|program\w*|studies)|postgraduate|university|college|admissions?|applications?|masters?|msc|(?:ms|ma) in|mba|phd|llm|mphil|mfin\w*)\b/
const fit=/[适適]合申[请請]|(?:背景|课程|修的课|学业|成绩).{0,30}(?:[适適]合|匹配|合[适適]|符合)|(?:申请|读研|硕士).{0,16}(?:重点准备|该准备)|\b(?:background|courses?|classes|coursework|record|profile|qualifications?)\b.{0,30}\b(?:fit|match)\b|\b(?:what should i focus on|how should i prepare|am i a (?:good|strong) (?:match|fit))\b/
const gaps=/差距|差在哪|差什么|差哪些|欠缺|缺口|缺什么|缺哪些|短板|薄弱|不足|补什么|补哪些|还缺|还差|背景.{0,12}(?:符合|匹配|评估)|\b(?:gaps?|weakness\w*|shortcomings?|shortfalls?|missing|lack(?:ing)?|fall short|need to (?:improve|strengthen|work on))\b/
const roadmap=/路线|路径|规[划劃]|規[划劃]|计划|\b(?:road ?map|academic plan|study plan|semester.by.semester)\b/
const comparison=/还是|還是|或者|哪[个個种種門]|比[较較]|[对對]比|怎么选|怎么挑|这[两兩][个個]|[与與].{1,15}[辅輔]修|\b(?:or|vs|versus|compare|between|which)\b/
const personal=/我|本人|个人|个性化|根据.{0,8}(?:成绩|档案|记录)|\b(?:i|my|mine|me|personali[sz]ed)\b/
const excluded=/不用.{0,5}个人|(?:不要|别|无需|不用).{0,8}(?:成绩|档案|记录)|翻译|改写|同学的|朋友的|\b(?:translate|rewrite|in general|my (?:friend|classmate|roommate)['’]s|(?:do not|don['’]?t|without) (?:use|using|access|read|check) (?:my|personal))\b/
const minor=/[辅輔]修|\bminors?\b/
const direction=/方向.{0,6}(?:对吗|對嗎|合适|合適)|(?:准备|準備).{0,6}(?:够吗|夠嗎|如何)|\b(?:on (?:the )?(?:right |correct )?(?:track|path)|well (?:positioned|prepared)|heading in the right direction)\b/
const qualifications=/偏好|优先条件|優先條件|入学(?:条件|要求)|申请(?:条件|要求)|\b(?:preferred qualifications?|(?:entry|admissions?|application) (?:criteria|requirements?|standards?))\b/
const abbreviation=value=>/\b[A-Z]{2,8}\b/.test(String(value).replace(/\b(?:GPA|GRE|GMAT|IELTS|SAT|TOEFL|ID|WKU|US|ESL)\b|\b[A-Z]{2,8}[ *-]?\d{4}/g,''))
const when=/^(?:(?:what if (?:we|i) |can we |please |instead )?(?:start(?:ing)?|begin(?:ning)?) (?:in |from )?|(?:改成|改为|改為|那)?从|(?:改成|改為|那)?從)(?:(?:spring|summer|fall|autumn|winter)\s*20\d\d|20\d\d年?[春夏秋冬暑](?:季|假)?)(?:开始|開始| instead)?[呢吗嗎?？。!. ]*$/i
const again=/\b(?:those|these|the same|both|same) (?:two )?(?:minors?|options?|ones?)\b|\bwhich (?:one|of the two)\b|(?:这|那|原来|刚才|之前)[两兩][个個](?:辅修|方向)?/
const swap=/\b(?:swap|replace)\s+([a-z ]{2,50}?)\s+(?:for|with)\s+([a-z ]{2,50}?)(?= and keep| instead|[.?!]|$)|(?:把|将)([\u3400-\u9fff]{2,12}?)(?:换成|改成)([\u3400-\u9fff]{2,12}?)(?=，|。|,|$)/i
function revision(question,history){
  const q=normalize(question)
  if(excluded.test(q)||!when.test(question.trim())&&!again.test(q)&&!swap.test(q))return null
  const turns=[question]
  for(const m of history.slice(-12).reverse()){
    if(m?.role!=='user'||typeof m.content!=='string')continue
    const before=normalize(m.content)
    if(excluded.test(before))return null
    if(when.test(m.content.trim())||again.test(before)||swap.test(before)){
      turns.push(m.content)
      continue
    }
    if(!minor.test(before)||!personal.test(before)||!comparison.test(before))return null
    let plan=m.content
    for(const update of [...turns].reverse()){
      const edit=normalize(update).match(swap)
      if(!edit)continue
      const names=require('./matins-graduate-roadmap').minorClause(plan)
      const from=edit[1]||edit[3],to=edit[2]||edit[4]
      const start=names.toLowerCase().indexOf(from)
      if(start<0)return null
      plan=plan.replace(names,names.slice(0,start)+to+names.slice(start+from.length))
    }
    return {plan,turns}
  }
  return null
}
function priorGoal(history){
  for(const msg of history.slice(-12).reverse()){
    if(msg?.role!=='user'||typeof msg.content!=='string')continue
    const q=normalize(msg.content)
    if(excluded.test(q))break
    if(when.test(msg.content.trim())||swap.test(q))continue
    if(again.test(q)&&!degree.test(q)&&!abbreviation(msg.content))continue
    if((degree.test(q)||abbreviation(msg.content))&&(!minor.test(q)||again.test(q)))return msg.content
    if(!minor.test(q)&&!roadmap.test(q)&&!gaps.test(q))break
  }
  return ''
}
function checkAgain(question,history){
  if(!/^(?:(?:(?:can|could|would) you )?(?:please )?(?:look at|check|visit|review) (?:the |its |their )?official (?:website|site|page)|(?:请|請)?(?:再)?(?:查|看|去|核对|核對)(?:一下|看)?官[网網])[.?!？。！]*$/i.test(question.trim()))return false
  const last=history.findLast(m=>m?.role==='user')?.content
  if(typeof last!=='string'||!priorGoal(history))return false
  const q=normalize(last)
  return personal.test(q)&&(gaps.test(q)||fit.test(q)||direction.test(q)||qualifications.test(q)&&/\bmy\b|我的/.test(q))
}
function kind(question,history=[]){
  if(checkAgain(question,history))return 'admissions'
  const q=normalize(question)
  if(revision(question,history))return 'roadmap'
  if(excluded.test(q))return ''
  if(!personal.test(q)){
    const last=history.findLast(m=>m?.role==='user')?.content
    if(typeof last==='string'&&personal.test(normalize(last))&&gaps.test(normalize(last))&&priorGoal(history)&&
      /^(?:how about|what about|instead|换成|改成|那)/i.test(q)&&degree.test(q))return 'admissions'
    return ''
  }
  const goal=degree.test(q)||abbreviation(question)&&(gaps.test(q)||/学业|academic/.test(q))||Boolean(priorGoal(history))
  if(minor.test(q)&&(comparison.test(q)||roadmap.test(q))||goal&&roadmap.test(q))return 'roadmap'
  if(direction.test(q)&&(/毕业后|畢業後|申研|读研|硕士|研究生|申请|\b(?:after (?:i graduate|graduation)|graduate (?:study|school)|postgraduate|masters?|msc|mba|phd|application|admissions?)\b/.test(q)||
    priorGoal(history)&&!/课表|毕业要求|\b(?:to graduate|schedule|my degree|graduation requirements?)\b/.test(q)))return 'admissions'
  if(goal&&qualifications.test(q)&&/我的?(?:学业|背景|成绩|课程|修过)|\bmy (?:academic |educational |undergraduate |current )?(?:background|record|profile|coursework|courses?|grades?|qualifications?)\b/.test(q))return 'admissions'
  if(!(gaps.test(q)||degree.test(q)&&fit.test(q))||/课表|课间|空档|班级|毕业要求|\b(?:between (?:my )?classes|schedule|remaining degree requirements|to graduate(?! school))\b/.test(q))return ''
  if(!degree.test(q)&&/\b(?:take|enroll|prerequisites?)\b|先修|选课/.test(q))return ''
  return goal||/学术背景|学业背景|\bacademic background\b/.test(q)?'admissions':''
}

function gpaComparison(student,facts,L){
  const gpa=student.summary?.gpa
  if(!Number.isFinite(gpa)||student.summary.unmatched)return ''
  // Only compare an explicit minimum on the same scale. Degree classifications
  // and ranges cannot be interpreted as a universal admissions cutoff.
  for(const item of facts.required){
    if(!/4\.0+\s*(?:scale|制)|(?:out of|\/)\s*4(?:\.0+)?\b|四分制/i.test(item)||/\bor\b|如果|或者|豁免|\b(?:if|unless|waiver)\b/i.test(item))continue
    const match=item.match(/(?:(?:minimum|最低)\s*(?:c?gpa)\s*(?:of|为|為)?|(?:c?gpa)\s*(?:>=|≥|at least|不低于|至少))\s*([0-3](?:\.\d+)?|4(?:\.0+)?)(?![\d.])/i)
    if(!match)continue
    const diff=Number(match[1])-gpa
    return diff>0?L('你的美方 GPA 是 '+gpa.toFixed(2)+'，还差 '+diff.toFixed(2)+' 才达到列明的门槛。','Your US GPA of '+gpa.toFixed(2)+' is '+diff.toFixed(2)+' below the listed minimum.'):
      L('当前 GPA '+gpa.toFixed(2)+' 已达到列明的数值门槛。','Your GPA of '+gpa.toFixed(2)+' meets the listed minimum.')
  }
  return ''
}
const finish=s=>s&&/[.!?。！？]$/.test(s)?s:s+'.'
const join=(xs,L)=>L(xs.join('、'),new Intl.ListFormat('en').format(xs))
const areaName=(group,keys,L)=>group.matched.length&&group.missing.length?
  require('./matins-graduate-subjects').labels(keys,L):group.label
function recordSummary(student,prep,L,includeGpa,compare){
  const summary=student.summary
  const taken=prep.recorded.filter(c=>c.status==='passed').slice(0,compare?3:2)
  const described=c=>[c.code,!compare&&c.title].filter(Boolean).join(' ')+(c.grade?' ('+c.grade+')':'')
  const list=rows=>join(rows.map(c=>c.code).sort(),L)
  const active=prep.recorded.filter(c=>c.status==='active').slice(0,2)
  const scheduled=prep.recorded.filter(c=>c.status==='planned'&&c.scheduled).slice(0,2)
  const planned=prep.recorded.filter(c=>c.status==='planned'&&!c.scheduled).slice(0,2)
  const graded=prep.recorded.filter(c=>c.status==='review'&&c.grade).slice(0,1)
  const parts=[]
  if(includeGpa&&Number.isFinite(summary?.gpa)&&!summary.unmatched){
    const gpa=summary.gpa.toFixed(2)
    parts.push(L('你的美方 GPA 是 '+gpa+'。','Your US GPA is '+gpa+'.'))
  }
  if(prep.groups.length){
    const evidence=prep.groups.filter(g=>g.courses.length).map(g=>{
      const codes=g.courses.map(c=>c.code+(c.status==='passed'?c.grade?' ('+c.grade+')':'':c.status==='active'?L('（在修）',' (in progress)'):
        c.scheduled?L('（已登记）',' (scheduled)'):L('（计划中）',' (planned)')))
      const area=areaName(g,g.matched,L)
      return L(area+'对应 '+join(codes,L),join(codes,L)+' for '+area)
    })
    if(evidence.length)parts.push(L('成绩记录中，'+evidence.join('，')+'。','I found '+join(evidence,L)+' on your record.'))
    return parts.join(L('',' '))
  }
  if(taken.length){
    const examples=join(taken.map(described),L)
    parts.push(compare?L('申请时可用 '+examples+' 的成绩展示相关基础。','You can document your preparation with '+examples+'.'):
      L('你已修完 '+examples+'。','You’ve completed '+examples+'.'))
  }
  if(active.length)parts.push(L(list(active)+' 正在修读。',list(active)+(active.length===1?' is':' are')+' in progress.'))
  if(scheduled.length)parts.push(compare?L(list(scheduled)+' 已排课，尚未修完。','You still have '+list(scheduled)+' on your schedule.'):
    L(list(scheduled)+' 已排进课表。',list(scheduled)+(scheduled.length===1?' is':' are')+' already on your schedule.'))
  if(planned.length)parts.push(L('你还计划修 '+list(planned)+'。','You also plan to take '+list(planned)+'.'))
  if(graded.length)parts.push(L(graded[0].code+' 的记录为 '+graded[0].grade+'。','Your grade for '+graded[0].code+' was '+graded[0].grade+'.'))
  return parts.join(L('',' '))
}

function criteriaText(facts,stamp,student,L,compare){
  const {material}=require('./matins-graduate-facts')
  const edit=items=>items.filter(s=>!material.test(s))
  const archived=facts.archived
  const previous=archived?[...edit(archived.required),...archived.fit,...archived.preferred]:[]
  const extra=s=>previous.includes(s)
  const now=edit(facts.required).filter(s=>!extra(s))
  const prefs=facts.preferred.filter(s=>!extra(s)&&!/可选|optional|\b(?:GRE|GMAT)\b/i.test(s))
  const fit=(facts.fit||[]).filter(s=>!extra(s))
  const major=student.major.split(/ \(|（/)[0]
  const sentences=(items)=>items.map(s=>L(s.replace(/。$/,'')+'。',finish(s))).join(L('',' '))
  const lower=s=>s.replace(/^Bachelor/,'a bachelor').replace(/^(A|An|Minimum|At) /,s=>s.toLowerCase())
  const chunks=[]
  if(!facts.correctYear)return L('现有项目资料覆盖的是另一入学年份，不能据此判断你的入学条件。',
    'The published criteria cover a different intake, so they don’t establish your entry requirements.')
  const degreeOnly=now.length===1&&/^(?:(?:a )?(?:recogni[sz]ed )?bachelor.s degree(?: or equivalent)?|(?:认可的)?学士学位(?:或同等资格)?)[.。]?$/i.test(now[0])
  // More specific, separately cited degree standards supersede a generic listing.
  if(now.length&&!(degreeOnly&&facts.regulations?.qualification)){
    const academic=sentences(now)
    if(previous.length){
      const date=/^20\d\d-\d\d-\d\d$/.test(facts.asOf)?facts.asOf:''
      chunks.push(L((date?date+' ':'')+'官网列出'+academic,'The official page'+(date?' checked on '+date:'')+' lists '+lower(academic)))
    }else if(degreeOnly&&!compare&&student.courses.size&&major&&student.summary?.remaining>0){
      chunks.push(L('项目的学历要求是'+academic+'你目前在读'+major+'本科。','The listed requirement is '+lower(academic)+' You’re already working toward a degree in '+major+'.'))
    }else chunks.push(L('项目列出的条件包括'+academic,'The program lists '+lower(academic)))
  }
  if(facts.regulations)chunks.push(require('./matins-graduate-regulations').explain(facts.regulations,L))
  if(fit.length)chunks.push(sentences(fit))
  for(const pref of prefs.slice(0,3)){
    chunks.push(/preferred|recommended|preference|优先|偏好/i.test(pref)?sentences([pref]):
      L('项目偏好'+pref+'方面的背景。','The program values '+finish(new Intl.ListFormat('en',{type:/projects|experience/i.test(pref)?'conjunction':'disjunction'}).format(pref.split(/, /)))))
  }
  if(previous.length){
    const detail=[...edit(archived.required),...archived.fit]
    if(archived.preferred.length)detail.push(L('偏好'+archived.preferred.join('、'),'Preferred preparation includes '+archived.preferred.join(', ')))
    chunks.push(L((stamp?stamp+' ':'')+'站内记录还列出以下官网暂未核实的细节。'+sentences(detail),
      'The '+(stamp?stamp+' ':'')+'listing also mentions '+lower(sentences(detail))+' I couldn’t verify that detail on the live page.'))
  }
  return chunks.join(L('',' '))
}
function preferenceReview(program,facts,prep,stamp,L){
  const {supplementary,material}=require('./matins-graduate-facts')
  const {topics,localized}=require('./matins-graduate-subjects')
  const {helpful,language}=supplementary(program)
  const details=[]
  const matches=require('./matins-graduate-regulations').examples(prep.preferredMatches,L)
  if(matches)details.push(matches)
  const preferences=topics(facts.preferred.join(' '))
  const missing=[...preferences].filter(k=>!prep.covered.has(k)&&localized(k)&&
    !facts.regulations?.preferredFields?.includes(k)).slice(0,3)
  if(missing.length){
    const subjects=L(missing.map(localized).join('、'),join(missing,L))
    details.push(L('课程记录里还没看到'+subjects+'方面的训练。可用一份带方法和结果的作业或项目展示这项能力。',
      'I don’t see '+subjects+' in your course record. If you have experience outside class, show what you built and how you tested it.'))
  }else if(preferences.size){
    const evidence=prep.recorded.find(c=>c.status==='passed'&&[...c.areas].some(k=>preferences.has(k)))
    if(evidence)details.push(L('可以用 '+evidence.code+' 的课程成果说明你符合这项偏好。',
      'Use an assignment from '+evidence.code+' as evidence of this preparation.'))
  }else if(!facts.preferred.length&&!facts.regulations?.preferredFields?.length){
    details.push(L('现有资料不足以核实院系偏好的学科背景。','The available sources don’t establish which academic backgrounds the department prefers.'))
  }
  const exams=[...facts.required,...facts.preferred].join(' ')
  const date=facts.verified&&stamp?stamp+' ':''
  const listing=L(date+'站内资料','The '+date+'listing')
  if(helpful.length&&!/\b(?:GRE|GMAT)\b/i.test(exams)){
    details.push(L(listing+'将 '+helpful.join(' 或 ')+' 列为可选加分项。',
      listing+' says a strong '+helpful.join(' or ')+' score can help, but it’s optional.'))
  }
  const materials=facts.required.filter(s=>material.test(s))
  if(language&&!facts.verified&&!materials.some(s=>/授课|English/.test(s)))details.push(L(
    '若本科授课或考试语言并非英语，核对是否需要提交英语能力证明。',
    'If your classes or exams are conducted in a language other than English, check whether you need proof of English proficiency.'))
  details.push(...materials.map(s=>L(s.replace(/。$/,'')+'。',finish(s))))
  return details.join(L('',' '))
}
function admissions({student,prep,program,programLabel,facts,stamp,L,question}){
  const {project}=require('./matins-graduate-profile')
  const {matchingField,majorMatch}=require('./matins-graduate-facts')
  const required=facts.required.join(' ')
  const score=gpaComparison(student,facts,L)
  const work=facts.required.find(s=>/工作经验|(?:work|industry|professional) experience/i.test(s))
  const years=work?.match(/\d+(?:\.\d+)?\s*(?:年|years? of)\s*(?:IT )?(?:工作经验|work experience)/i)?.[0]
  const field=work&&matchingField(student,work,L)
  // A separate direct-entry route for the same subject may waive the
  // experience required on another route. Preserve both in that case.
  const direct=field&&facts.required.some(s=>{
    const first=s.split(/,\s*or\s*(?=\d+\s*years? of)|，或(?=以下任一学历加)/i)[0]
    return !/工作经验|(?:work|industry|professional) experience/i.test(first)&&matchingField(student,first,L)===field
  })
  const subject=/大量|一等荣誉|substantial|first.class honours/i.test(required)
  const outside=majorMatch(student,facts.required)===false
  const missing=prep.groups.filter(g=>g.missing.length)
  const pending=prep.groups.filter(g=>g.pending)
  const conversion=(facts.fit||[]).some(s=>/面向.*计算机|little or no formal computing/i.test(s))
  const computing=/计算机|computer science|computing/i.test(student.major)
  const next=prep.next[0]
  const major=student.major.split(/ \(|（/)[0]
  const course=next?.score>=3&&'**'+next.wkuCode+' '+L(next.wkuCn,next.wkuEn)+'**'
  const gap=prep.gap&&L(prep.gap.zh,prep.gap.en)
  const lead=L('针对'+programLabel+'，','For '+programLabel+', ')
  const q=normalize(question)
  const checkPreferences=facts.correctYear&&qualifications.test(q)
  const onTrack=direction.test(q)
  const foundation=prep.recorded.some(c=>c.status==='passed')
  let opening,explanation=''
  if(!student.courses.size)opening=lead+L('还没有可对照的课程成绩。','I couldn’t find any coursework in your profile to compare.')
  else if(score)opening=lead+score.replace(/^You/,'you')
  else if(conversion&&computing)opening=lead+L('你读的是'+major+'，需要先确认这个项目是否适合有计算机背景的同学。',
    'your '+major+' major may put you outside the intended applicant group.')
  else if(missing.length){
    const areas=join(missing.map(g=>areaName(g,g.missing,L)),L)
    opening=lead+L('我会优先补齐**'+areas+'**的课程记录。','the missing coursework to prioritize is **'+areas+'**.')
  }else if(pending.length)opening=lead+L('各组都有对应课程，'+join(pending.map(g=>g.label),L)+'还没修完。',
    'your plan covers each area. You still have coursework to complete in '+join(pending.map(g=>g.label),L)+'.')
  else if(prep.groups.length)opening=lead+L('你的成绩单已能展示每组对应课程。','your transcript shows coursework in each listed area.')
  else if(outside&&!work)opening=lead+L('你的'+major+'专业不在列出的方向中。优先确认跨专业申请路径。',
    'your '+major+' major falls outside the named fields. The first question is whether your coursework supports entry from another discipline.')
  else if(work&&years&&field&&!direct){
    opening=lead+L('你需要留意的是**'+years+'**。','the key question is whether you’ll have **'+years+'**.')
    explanation=L('如果按'+field+'背景申请，这项经验有单独要求。成绩单只能体现修课情况。',
      'That condition applies to the '+field+' degree route. Your transcript alone can’t establish work experience.')
  }else if(work)opening=lead+L('工作经历会影响你能走哪条申请路径。','your work experience affects which entry route fits.')
  else if(subject)opening=lead+L('最需要对照的是本科课程深度和学位等级。','the key issue is the depth of your coursework and your degree classification.')
  else if(onTrack&&foundation){
    opening=L('从已修课程看，你的准备方向和'+programLabel+'相符。','Yes, your coursework is taking you in the right direction for '+programLabel+'.')
    if(gap)opening+=L('下一步建议重点补强**'+gap+'**。',' I’d focus next on **'+gap+'**.')
  }else if(checkPreferences&&major&&student.summary?.remaining>0&&/本科|学士|bachelor/i.test(required))
    opening=lead+L('你还需完成'+major+'本科学位，按当前培养方案还差 '+student.summary.remaining+' 学分。',
      'the degree requirement is still in progress. You have '+student.summary.remaining+' credits left in your '+major+' degree plan.')
  else if(gap)opening=lead+L('我建议优先补强**'+gap+'**，目前课程记录中还没看到这方面的训练。','I’d prioritize **'+gap+'**. I don’t see that training in your coursework yet.')
  else if(next||prep.recorded.length)opening=lead+L('我建议用一个项目展示你能怎样运用所学。','I’d show how you apply your coursework in a project.')
  else opening=lead+L('目前还看不出明确需要补修的课程。','I can’t identify a specific missing course from your record.')

  if(!explanation||facts.archived?.required?.length)explanation=criteriaText(facts,stamp,student,L,checkPreferences)
  else if(facts.preferred.length)explanation+=L('项目偏好'+facts.preferred[0]+'。',' The program values '+finish(facts.preferred[0]))
  const record=recordSummary(student,prep,L,!score,checkPreferences)
  const preferences=checkPreferences?preferenceReview(program,facts,prep,stamp,L):''
  let advice=''
  if(student.courses.size&&(next||prep.recorded.length)){
    const base=prep.recorded.find(c=>c.status==='passed')
    advice=!course?'':base&&[...base.areas].some(area=>next.areas.has(area))?L('可以从 '+base.code+' 学过的内容出发，用 '+course+' 深入练习。','To build on '+base.code+', consider '+course+'. '):
      L('可以考虑 '+course+'。','One course to consider is '+course+'. ')
    const second=prep.next.find(c=>c!==next&&c.score>=3&&[...c.areas].some(k=>!next.areas.has(k)&&prep.related.has(k)))
    if(checkPreferences&&gap&&course&&!facts.preferred.length&&!prep.groups.length)
      advice=L('准备方面，课程记录里目前缺少**'+gap+'**方面的实践。','The practical gap I see in your coursework is **'+gap+'**. ')+advice
    if(checkPreferences&&course&&second){
      const title=second.wkuCode+' '+L(second.wkuCn,second.wkuEn)
      advice+=L('还可以结合 '+title+' 的内容，把两门课的作业整理成一个可复现的项目。',
        'Pair it with '+title+' and build a project that shows how you apply both skills.')
    }else advice+=project(prep,L)
  }
  return [opening,onTrack?record:explanation,onTrack?explanation:record,preferences,advice].filter(Boolean).join('\n\n')
}

async function answer({question,history=[],browsingTerm,lang,auth,emitStep,getRawAccountState,lookupCourseInfo,signal}){
  const mode=kind(question,history)
  if(!mode||!auth?.user?.id||!require('./advisor-intent').allowTool('get_student_academic_profile',question,history))return null
  const {resolve,evidence:checkEvidence,text,offline}=require('./matins-graduate-target')
  const {profile,preparation}=require('./matins-graduate-profile')
  const {roadmap:plan}=require('./matins-graduate-roadmap')
  const L=(zh,en)=>lang==='en'?en:zh
  const display=value=>lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(value):value
  const step=(status,label)=>emitStep?.({stage:'admissions',status,label:display(label)})
  step('running',L('正在核对目标项目和已修课程','Checking the program and your coursework'))
  try{
    const old=revision(question,history)
    const request=old?.plan||question
    const latest=old?.turns.find(s=>degree.test(normalize(s))||abbreviation(s))
    const target=await resolve(auth.env,latest||request,priorGoal(history))
    signal?.throwIfAborted()
    const {school,program,choices}=target
    const schoolLabel=school&&text(lang==='en'?school.en:school.name)
    const clarify=choices.length>1?L('请确认你要申请哪个项目。','Which program are you targeting? ')+choices.join(' / '):
      schoolLabel?L('还需要 '+schoolLabel+' 的项目全名，才能准确核对申请条件。',
        'I need the exact program at '+schoolLabel+' to check its requirements.'):
        L('我还无法定位目标项目。请提供学校和项目的正式名称。','I couldn’t identify the target program. Please give the official school and program names.')
    if(!program&&mode==='admissions'){
      step('done',L('需要确认申请项目','Program clarification needed'))
      return {reply:display(clarify)}
    }
    const facts=program?await checkEvidence(target,question,signal,lang):{required:[],preferred:[],curriculum:[],sources:[]}
    signal?.throwIfAborted()
    let student,state
    try{
      state=(await getRawAccountState(auth)).state
      if(state)student=profile(state,lookupCourseInfo,lang)
    }catch{}
    if(!student){
      step('failed',L('未能读取学业记录','Academic record unavailable'))
      return {reply:display(L('暂时无法读取当前账号的学业记录，请检查档案后重试。','I couldn’t read your current GPAway profile. Check your academic record and try again.'))}
    }
    const prep=preparation(program,facts,student)
    const stamp=program&&text(program.checked).match(/^20\d\d-\d\d-\d\d$/)?.[0]
    const programLabel=program?L(schoolLabel+'的 '+text(program.name),text(program.name).replace(/^Master /,'the Master ')+' at '+schoolLabel.replace(/^The /,'the ').replace(/^(University of |National University of )/,'the $1')):schoolLabel
    const evidence=require('./matins-graduate-profile').academicEvidence(program,facts,student,prep,lang)
    let reply
    if(mode==='roadmap'){
      const args={question:request,termQuestion:old?[...old.turns,request].join(' '):request,student,programLabel,prep,
        state,history,evidence,lookup:lookupCourseInfo,lang,browsingTerm,L,signal,offline:offline.test(question)}
      if(minor.test(request)&&!old&&!roadmap.test(normalize(request))&&/学分|學分|要求|必修|选修|選修|\b(?:credits?|workload|requirements?|core courses?)\b/i.test(request))
        reply=require('./matins-graduate-comparison').compare(args)
      if(!reply)reply=await plan(args)
    }else reply=admissions({student,prep,program,programLabel,facts,stamp,L,question})
    const sources=facts.sources.map(s=>({type:'web',title:display(s.role==='admission'?L('入学要求','Admissions'):
      L('项目官网','Official program page')),url:s.url}))
    const links=sources.slice(0,2).map(s=>'['+s.title+']('+s.url.replace(/\)/g,'%29')+')').join(' · ')
    const intake=facts.correctYear&&qualifications.test(normalize(question))&&text(program?.intake).match(/\b20\d{2}\b/)?.[0]
    const source=!facts.verified&&facts.check&&facts.correctYear?L('官网暂时无法核实，本次采用'+(stamp?' '+stamp+' 保存的':'站内')+(intake?intake+' 年入学的':'')+(links||'项目资料')+'。',
      'I couldn’t verify the live requirements, so I used the '+(links||'program listing')+(stamp?' dated '+stamp:'')+(intake?' for the '+intake+' intake':'')+'.'):links
    const citations=[source]
    if(facts.check&&facts.regulations){
      const r=facts.regulations
      const title=L('项目规章','Program regulations')+' · '+r.reference
      const note=r.provisional?.includes(Number(intake))?L('，'+intake+' 年条款可能调整',', subject to revision for '+intake):''
      citations.push('['+title+']('+r.url+')'+L('（核对日期 '+r.reviewed+note+'）',' (reviewed '+r.reviewed+note+')'))
      sources.push({type:'web',title:display(title),url:r.url})
    }
    const footer=citations.filter(Boolean).join('\n')
    const sourceNote=display(footer)
    const response={reply:display(reply)+(sourceNote?'\n\n'+sourceNote:''),sources,sourceNote,verified:Boolean(facts.verified),evidence}
    signal?.throwIfAborted()
    step('done',L('申请准备分析完成','Application review complete'))
    return response
  }catch(err){
    if(signal?.aborted)step('stopped',L('已停止','Stopped'))
    else step('failed',L('未能完成申请分析','Application review failed'))
    throw err
  }
}
module.exports={kind,answer}
