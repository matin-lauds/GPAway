'use strict'

const catalog=require('./keanwise-catalog')
const {canonicalCourse,classify}=require('./keanwise-requisites')
const {calendar,priorCourses,courseCode}=require('./plan-rules')
const planner=require('../../assets/term-planner-store')

// Keep the planning engine's chronology, alternative handling and disputed
// retakes. Resolve numeric marks on this account's scale before checking a
// pass. A major's grade minimum is independent of a KeanWISE prerequisite.
function evidence(db,key) {
  const {data,Core}=db
  const rules=Core.parseRules(data.US.rules)
  const marks=new Map(),records={}
  const before=calendar.slice(0,calendar.indexOf(key))
  for(const [id,record] of Object.entries(data.US.records)){
    const code=courseCode(data,id)
    const term=calendar.find(t=>data.registrations?.[t]?.includes(id))||record.syncTerm
    if(term&&!before.includes(term))continue
    function attempt(row) {
      const raw=String(row.grade||'').toUpperCase().trim()
      if(!raw||row.status!==undefined&&row.status!==2)return row
      if(/^(?:[A-F][+-]?|P|NP|I|W|\d{1,3}(?:\.\d{1,2})?)$/.test(raw))marks.set(code,raw)
      if(!/^\d/.test(raw))return row
      const result=Core.courseResult({...row,status:2},rules,{code})
      return {...row,grade:result.unmatched?'':result.earnsCredit?'P':'F'}
    }
    records[id]={...attempt(record),retakes:(record.retakes||[]).filter(a=>before.includes(a.term)).map(attempt)}
  }
  const status=priorCourses({...data,US:{records}},key)
  const same=new Set((data.registrations?.[key]||[]).filter(id=>{
    const course=db.registrationCourse(id,key)
    return course&&course.status!==2
  }).map(id=>courseCode(data,id)))
  return {...status,marks,same}
}

// A question about taking two courses together only calls for the rule
// connecting them. Never turn alternatives or conditional notes into a ban.
function pairReply(rule,record,query,L,title,term){
  const all=[...rule.prior,...rule.either,...rule.concurrent]
  const scheduled=all.filter(c=>record.same.has(c))
  const other=query.companion||(scheduled.length===1?scheduled[0]:'')
  if(!other||rule.review.length||all.filter(c=>c===other).length!==1)return
  if(rule.prior.includes(other)){
    if(record.passed.has(other))return L(`你已经通过 ${other}，满足了 ${title} 的这项先修要求。`,
      `You’ve already passed ${other}, so you meet that prerequisite for ${title}.`)
    return L(`不能同修。KeanWISE 把 **${other}** 列为 ${title} 的先修课，必须先通过。`,
      `You can’t take them together. KeanWISE requires you to pass **${other}** before ${title}.`)
  }
  if(rule.concurrent.includes(other))return L(`需要同修。KeanWISE 要求 ${title} 和 **${other}** 安排在同一学期。`,
    `KeanWISE requires you to take ${title} and **${other}** in the same term.`)
  return L(`可以同修。KeanWISE 允许你提前修完 ${other}，或在 ${term}与 ${title} 一起修。`,
    `KeanWISE allows you to finish ${other} first or take it alongside ${title} in ${term}.`)
}

function compare(rule,record,L,title,term,general) {
  const passed=[],concurrent=[],missing=[],waiting=[],together=[],either=[],review=[],blocked=[]
  const format=c=>record.marks.has(c)?c+' ('+record.marks.get(c)+')':c
  function group(kind,codes) {
    const prior=kind!=='corequisite'
    const completed=prior&&codes.find(c=>record.passed.has(c))
    const same=kind!=='prerequisite'&&codes.find(c=>record.same.has(c))
    if(completed)return passed.push(format(completed))
    if(same)return concurrent.push(same)
    const choices=codes.map(format).join(L(' 或 ',' or '))
    if(!prior)return together.push(choices)
    if(codes.some(c=>record.disputed.has(c)))return review.push(L('核对重修后的资格 · ','Check eligibility after the retake of ')+choices)
    if(kind==='either')return either.push(choices)
    if(codes.some(c=>record.earlier.has(c)))return waiting.push(choices)
    const scheduled=codes.filter(c=>record.same.has(c))
    if(scheduled.length)return blocked.push({scheduled,choices})
    missing.push(choices)
  }
  for(const c of rule.prior)group('prerequisite',[c])
  for(const c of rule.concurrent)group('corequisite',[c])
  for(const c of rule.either)group('either',[c])
  for(const {kind,codes} of rule.alternatives)group(kind,codes)
  for(const raw of rule.review){
    // Preserve conditional prose (including grades and equivalencies) as-is.
    // Show matching marks without inferring an official exception or waiver.
    const codes=[...new Set([...raw.matchAll(/\b[A-Z]{2,10}[\s*-]?\d{3,4}[A-Z]?\b/gi)].map(m=>canonicalCourse(m[0])))]
    const known=codes.filter(c=>record.marks.has(c)).map(format)
    review.push(raw+(known.length?L('。你的记录为 ','. On your record · ')+known.join(', '):''))
  }
  const join=items=>L(items.join('、'),new Intl.ListFormat('en').format(items))
  const lines=[]
  if(blocked.length){
    const scheduled=join([...new Set(blocked.flatMap(b=>b.scheduled))])
    const required=join(blocked.map(b=>b.choices))
    if(scheduled===required&&blocked.length===1)lines.push(L(
      `你的 ${term}课表里已有 **${scheduled}**。KeanWISE 要求先通过这门课才能修 **${title}**，两门不能同学期修。`,
      `Keep **${scheduled}** on your ${term} schedule. KeanWISE requires you to pass it before taking **${title}**, so you can’t take both in the same term.`))
    else lines.push(L(
      `${term}你已经安排了 ${scheduled}。KeanWISE 要求先通过 **${required}** 才能修 ${title}，同学期修读不能满足这项先修要求。`,
      `Your ${term} schedule includes ${scheduled}. KeanWISE requires you to pass **${required}** before ${title}, so taking them in the same term won’t count.`))
  }
  if(missing.length)lines.push(L(`要在 ${term}修 ${title}，你还需要先通过 **${join(missing)}**。`,
    `To take ${title} in ${term}, you still need to pass **${join(missing)}** first.`))
  if(waiting.length)lines.push(L(`你已经登记了 ${join(waiting)}，要在 ${title} 开课前通过。`,
    `You’ve scheduled ${join(waiting)}. You’ll need to pass before ${title} starts${lines.length?'':' in '+term}.`))
  if(together.length)lines.push(L(`${title} 需要和 **${join(together)}** 同学期修。`,
    `Take **${join(together)}** alongside ${title}${lines.length?'':' in '+term}.`))
  if(either.length)lines.push(L(`**${join(either)}** 可以提前修完，也可以和 ${title} 同学期修。`,
    `Complete **${join(either)}** before ${title} or take them together${lines.length?'':' in '+term}.`))
  if(!lines.length&&!review.length)lines.push(general?
    L(`你已满足 ${title} 的课程通用要求。`,`You meet the general course requirements for ${title}.`):
    L(`按目前记录，你满足 ${term} ${title} 列出的课程条件。`,
      `Your record meets the listed course requirements for ${title} in ${term}.`))
  if(passed.length)lines.push(L(`你已通过 ${join(passed)}。`,`You’ve already passed ${join(passed)}.`))
  if(concurrent.length)lines.push(L(`${join(concurrent)} 已排在同一学期，符合 ${title} 的同修条件。`,
    `Your ${term} schedule includes ${join(concurrent)}, which meets the same-term condition for ${title}.`))
  if(review.length)lines.push(L(`${title} 还有以下条件需要和 Advisor 核对。`,`Check these conditions for ${title} with your advisor.`)+
    '\n'+review.map(r=>'- '+r).join('\n'))
  return lines
}

// Only public catalog keys leave this module. A saved section, like an
// explicitly requested section, must never fall back to generic requirements.
module.exports=async function eligibility({db,term,parsed,query,L,emitStep,sources,lookup}) {
  if(parsed.courses?.length!==1)return {reply:L('请指定要核对先修资格的那门课的课号。',
    'Which course should I check for eligibility? Send its course code.')}
  const [code,num,section]=parsed.courses[0].split('*')
  const course=canonicalCourse(num?code+' '+num:code)
  if(!course||lookup(course)?.code!==course)return {reply:L('课程目录里没有匹配到这个课号，请核对后再试。',
    'I couldn’t match that course code in the catalog. Check the subject and course number.')}
  const exact=planner.scheduledFor(db.data,term.key).flatMap(p=>p.sections)
    .filter(s=>planner.canonicalTerm(s.termCode)===term.code&&s.courseCode===course&&s.sectionNumber)
  let sectionNumber=query.section||section||(!query.course&&query.text.match(/\((W[A-Z]{0,3}\d{1,3}[A-Z]?)\)/i)?.[1]?.toUpperCase())||
    (exact.length===1?exact[0].sectionNumber:'')
  if(sectionNumber&&!term.code)return {reply:L('请提供这个班的学期和校区。','Which term and campus is this section in?')}
  const [subject,courseNumber]=course.split(' ')
  emitStep?.({stage:'requisites',status:'running',label:L('正在核对 KeanWISE 先修要求','Checking KeanWISE requirements')})
  // An exact class may replace or remove the course-level prerequisites.
  // Only choose one automatically from a complete, fresh page for this term.
  let sections,sectionId
  if(term.code&&!sectionNumber){
    const page=await catalog.searchCatalog({term:term.code,subject,courseNumber,keyword:subject+'*'+courseNumber,pageSize:100}).catch(()=>null)
    if(Array.isArray(page?.sections)&&!page.stale&&page.totalPages<=1){
      sections=page.sections.filter(s=>s.courseCode===course&&s.termCode===term.code)
      if(sections.length===1&&/^[A-Z0-9][A-Z0-9-]{0,15}$/.test(sections[0].sectionNumber||'')){
        sectionNumber=sections[0].sectionNumber
        if(/^\d{1,16}$/.test(sections[0].sectionId))sectionId=String(sections[0].sectionId)
      }
    }
  }
  const target=sectionNumber?{course,term:term.code,sectionNumber,...(sectionId?{sectionId}:{})}:{course}
  const title=course+(sectionNumber?' '+sectionNumber:'')
  const row=await catalog.getRequisites(target).catch(()=>null)
  const rule=classify(row)
  const verified=rule.verified&&row.courseCode===course&&(sectionNumber?
    row.scope==='section'&&row.termCode===term.code&&row.sectionNumber===sectionNumber&&row.sectionId&&(!sectionId||row.sectionId===sectionId):
    row.scope==='course'&&!row.termCode&&!row.sectionNumber&&!row.sectionId)
  emitStep?.({stage:'requisites',status:'done',label:verified?L('已核对 KeanWISE 要求','Checked KeanWISE requirements'):
    L('KeanWISE 要求暂未核实','KeanWISE requirements unavailable')})
  if(!verified)return {reply:L(`暂时无法从 KeanWISE 核实${term.label} ${title} 的先修要求。请稍后重试，或打开站内课程详情核对。`,
    `I couldn’t verify the KeanWISE requirements for ${title} in ${term.label}. Retry later or check the course details in GPAway.`)}
  const record=evidence(db,term.key)
  const lines=[]
  const pair=query.pair&&pairReply(rule,record,query,L,title,term.label)
  if(record.passed.has(course))lines.push(L(`你已经通过 ${course}，再次修读前请确认重修资格。`,
    `You’ve already passed ${course}. Check whether you can repeat it before registering.`))
  if(pair)lines.push(pair)
  else if(!row.items.length)lines.push(sectionNumber?
    L(`KeanWISE 未列出 ${term.label} ${title} 的先修或同修要求。`,
      `KeanWISE lists no prerequisites or corequisites for ${title} in ${term.label}.`):
    L(`KeanWISE 的 ${course} 课程通用要求中没有列出先修或同修课。`,
      `The general catalog lists no prerequisites or corequisites for ${course}.`))
  else lines.push(...compare(rule,record,L,title,term.label,!sectionNumber))
  if(!sectionNumber&&term.code){
    if(!sections)lines.push(L(
      `以上按通用要求核对。暂时无法确认${term.label}的开班情况。`,
      `These are the general requirements. I couldn’t confirm the ${term.label} sections.`))
    else{
      const numbers=[...new Set(sections.map(s=>s.sectionNumber).filter(n=>/^[A-Z0-9-]{1,16}$/.test(n)))].slice(0,6)
      if(!sections.length)lines.unshift(L(`KeanWISE 暂时没有列出 ${term.label}的 ${course} 班级。`,
        `KeanWISE currently lists no ${term.label} section for ${course}.`))
      else if(numbers.length)lines.push(L(`这是课程通用要求。${term.label}开设 ${numbers.join('、')} 班。`,
        `These are the course-level rules. KeanWISE lists ${new Intl.ListFormat('en').format(numbers)} for ${term.label}.`))
    }
  }
  return {reply:lines.join('\n\n'),sources:[...sources,{type:'catalog',title:'KeanWISE · '+title+' · '+term.label}]}
}
