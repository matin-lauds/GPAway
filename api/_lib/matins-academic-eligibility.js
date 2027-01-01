'use strict'

const catalog=require('./keanwise-catalog')
const {canonicalCourse,classify}=require('./keanwise-requisites')
const {calendar,priorCourses,courseCode}=require('./plan-rules')
const planner=require('../../assets/term-planner-store')
const {priorityFacts}=require('./matins-academic-progress')

// Keep the planning engine's chronology, alternative handling and disputed
// retakes. Resolve numeric marks on this account's scale before checking a
// pass. A major's grade minimum is independent of a KeanWISE prerequisite.
function evidence(db,key,asOfNow=false) {
  const {data,Core}=db
  const rules=Core.parseRules(data.US.rules)
  const marks=new Map(),records={}
  const before=calendar.slice(0,calendar.indexOf(key)+Number(asOfNow))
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
  // No requested semester means "do I qualify now?" A grade already
  // posted this term is evidence, while planned coursework is not.
  if(asOfNow){
    for(const id of data.registrations?.[key]||[]){
      const course=db.registrationCourse(id,key)
      if(!course)continue
      const code=courseCode(data,id)
      if(course.status!==2){
        if(course.status===1)status.earlier.add(code)
        continue
      }
      status.earlier.delete(code)
      const result=Core.courseResult(course,rules,course)
      if(result.earnsCredit){
        status.passed.add(code)
        status.disputed.delete(code)
      }else if(status.passed.delete(code))status.disputed.add(code)
    }
    return {...status,marks,same:new Set()}
  }
  const sections=planner.scheduledFor(data,key).flatMap(plan=>plan.sections)
  const same=new Set((data.registrations?.[key]||[]).filter(id=>{
    const course=db.registrationCourse(id,key)
    if(!course||course.status===2)return false
    const matching=sections.filter(s=>s.courseCode===courseCode(data,id))
    return !matching.length||matching.some(s=>!planner.pluginPlan(s,data.US.records[id],key))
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
    return L(`不能同修。你需要先通过 **${other}** 才能修 ${title}。`,
      `You can’t take them together. You need to pass **${other}** before taking ${title}.`)
  }
  if(rule.concurrent.includes(other))return L(`需要同修。${title} 和 **${other}** 必须安排在同一学期。`,
    `The corequisite requires you to take ${title} and **${other}** in the same term.`)
  return L(`可以同修。你可以提前修完 ${other}，或在 ${term}与 ${title} 一起修。`,
    `This requirement allows you to finish ${other} first or take it alongside ${title} in ${term}.`)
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
    // A conditional entry must not turn into an unconditional requirement
    // when its wording is unavailable in the student's language.
    const english=/\p{Script=Han}/u.test(raw)?
      `Confirm the additional condition${codes.length?' involving '+new Intl.ListFormat('en').format(codes):''} in the course description.`:raw
    review.push(L(raw,english)+(known.length?L('。你的记录为 ',' Your record shows ')+known.join(', '):''))
  }
  const join=items=>L(items.join('、'),new Intl.ListFormat('en').format(items))
  const lines=[]
  if(blocked.length){
    const scheduled=join([...new Set(blocked.flatMap(b=>b.scheduled))])
    const required=join(blocked.map(b=>b.choices))
    if(scheduled===required&&blocked.length===1)lines.push(L(
      `你的 ${term}课表里已有 **${scheduled}**。你需要先通过这门课才能修 **${title}**，两门不能同学期修。`,
      `Keep **${scheduled}** on your ${term} schedule. You need to pass it before taking **${title}**, so you can’t take both in the same term.`))
    else lines.push(L(
      `${term}你已经安排了 ${scheduled}。你需要先通过 **${required}** 才能修 ${title}，同学期修读不能满足这项先修要求。`,
      `Your ${term} schedule includes ${scheduled}. You need to pass **${required}** before ${title}, so taking them in the same term won’t count.`))
  }
  if(missing.length)lines.push(L(`要${term&&!general?'在 '+term:''}修 ${title}，你还需要先通过 **${join(missing)}**。`,
    `You still need to pass **${join(missing)}** before you can take ${title}${term&&!general?' in '+term:''}.`))
  if(waiting.length)lines.push(L(`你已经登记了 ${join(waiting)}，要在 ${title} 开课前通过。`,
    `You’ve scheduled ${join(waiting)}. You’ll need to pass before ${title} starts${lines.length||!term?'':' in '+term}.`))
  if(together.length)lines.push(L(`${title} 需要和 **${join(together)}** 同学期修。`,
    `Take **${join(together)}** alongside ${title}${lines.length||!term?'':' in '+term}.`))
  if(either.length)lines.push(L(`**${join(either)}** 可以提前修完，也可以和 ${title} 同学期修。`,
    `Complete **${join(either)}** before ${title} or take them together${lines.length||!term?'':' in '+term}.`))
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

// If the student asks where to start, go one level deeper for missing,
// unconditional prerequisites. Never replace a saved section with a generic rule.
async function firstSteps(db,course,rule,record,signal,L,sources,dependencies){
  const saved=new Set(calendar.flatMap(key=>planner.scheduledFor(db.data,key)
    .flatMap(plan=>plan.sections.map(s=>s.courseCode))))
  const targets=rule.prior.filter(c=>c!==course&&!record.passed.has(c)&&!record.disputed.has(c)&&
    !record.earlier.has(c)&&!record.same.has(c)&&!saved.has(c)).slice(0,3).map(course=>({course}))
  const steps=[]
  for(const {target,facts} of await priorityFacts(targets,signal)){
    const nested=classify(facts)
    if(!nested.verified||nested.review.length||facts.courseCode!==target.course||facts.scope!=='course'||
      facts.sectionId||facts.termCode||facts.sectionNumber||nested.prior.includes(course))continue
    const outstanding=nested.prior.filter(c=>c!==target.course&&!record.passed.has(c)&&!record.disputed.has(c))
    if(!outstanding.length)continue
    dependencies.push({course:target.course,passFirst:outstanding})
    sources.push({type:'catalog',title:L('先修要求','Prerequisites')+' · '+target.course})
    steps.push(L(`先通过 **${outstanding.join('、')}** 才能修 ${target.course}。`,
      `Start by passing **${new Intl.ListFormat('en').format(outstanding)}** before taking ${target.course}.`))
  }
  return steps
}

// Only public catalog keys leave this module. A saved section, like an
// explicitly requested section, must never fall back to generic requirements.
module.exports=async function eligibility({db,term,parsed,query,L,emitStep,sources,lookup,signal}) {
  if(parsed.courses?.length!==1)return {reply:L('请指定要核对先修资格的那门课的课号。',
    'Which course should I check for eligibility? Send its course code.')}
  const [code,num,section]=parsed.courses[0].split('*')
  const course=canonicalCourse(num?code+' '+num:code)
  if(!course||lookup(course)?.code!==course)return {reply:L('课程目录里没有匹配到这个课号，请核对后再试。',
    'I couldn’t match that course code in the catalog. Check the subject and course number.')}
  const exact=planner.scheduledFor(db.data,term.key).flatMap(p=>p.sections)
    .filter(s=>planner.canonicalTerm(s.termCode)===term.code&&s.courseCode===course&&s.sectionNumber)
  const requested=query.section||section||(!query.course&&query.text.match(/\((W[A-Z]{0,3}\d{1,3}[A-Z]?)\)/i)?.[1]?.toUpperCase())
  const cite=require('./advisor-intent').wantsSources(query.text)
  const askSection=Boolean(requested||/\b(?:which|specific|my|this|each) sections?\b|班[号號級级]|哪[个個]班/i.test(query.text))
  let sectionNumber=requested||(exact.length===1?exact[0].sectionNumber:'')
  if(sectionNumber&&!term.code)return {reply:L('请提供这个班的学期和校区。','Which term and campus is this section in?')}
  const asOfNow=term.unspecified&&!sectionNumber
  const [subject,courseNumber]=course.split(' ')
  emitStep?.({stage:'requisites',status:'running',label:L('正在核对先修要求','Checking prerequisites')})
  // An exact class may replace or remove the course-level prerequisites.
  // Only choose one automatically from a complete, fresh page for this term.
  let sections,sectionId
  if(term.code&&!sectionNumber&&!asOfNow){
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
  const row=await catalog.getRequisites(target).catch(()=>null)
  const rule=classify(row)
  const verified=rule.verified&&row.courseCode===course&&(sectionNumber?
    row.scope==='section'&&row.termCode===term.code&&row.sectionNumber===sectionNumber&&row.sectionId&&(!sectionId||row.sectionId===sectionId):
    row.scope==='course'&&!row.termCode&&!row.sectionNumber&&!row.sectionId)
  // Use the exact section for verification. Its number matters to the
  // student only when explicitly requested or the section overrides a rule.
  const visibleSection=(askSection||verified&&row.overridesCourse===true)&&/^[A-Z0-9][A-Z0-9-]{0,15}$/.test(sectionNumber)?sectionNumber:undefined
  const title=course+(visibleSection?' '+visibleSection:'')
  if(!verified)emitStep?.({stage:'requisites',status:'failed',label:L('先修要求暂未核实','Prerequisites unavailable')})
  if(!verified)return {reply:L(`暂时无法核实${asOfNow?'':term.label} ${title} 的先修要求。请稍后重试，或打开站内课程详情核对。`,
    `I couldn’t verify the prerequisites for ${title}${asOfNow?'':' in '+term.label}. Retry later or check the course details in GPAway.`)}
  const record=evidence(db,term.key,asOfNow)
  const lines=[]
  const dependencies=[]
  const references=[...sources,{type:'catalog',title:(cite?'KeanWISE':L('先修要求','Prerequisites'))+' · '+title+(asOfNow?'':' · '+term.label)}]
  const pair=query.pair&&pairReply(rule,record,query,L,title,term.label)
  if(record.passed.has(course))lines.push(L(`你已经通过 ${course}，再次修读前请确认重修资格。`,
    `You’ve already passed ${course}. Check whether you can repeat it before registering.`))
  if(pair)lines.push(pair)
  else if(!row.items.length)lines.push(sectionNumber?
    L(`${term.label} ${title} 没有列出先修或同修要求。`,
      `There are no listed prerequisites or corequisites for ${title} in ${term.label}.`):
    L(`${course} 课程通用要求中没有列出先修或同修课。`,
      `The general catalog lists no prerequisites or corequisites for ${course}.`))
  else{
    lines.push(...compare(rule,record,L,title,asOfNow?'':term.label,!sectionNumber))
    if(!rule.review.length&&/先(?:[修选選上]|学|學).{0,4}(?:哪|[什甚]么|什麼)|[顺順]序|\b(?:(?:take|pass|complete|do|study|start with)\b.{0,18}\bfirst|in what order|where (?:do|should) i start)\b/i.test(query.text))
      lines.push(...await firstSteps(db,course,rule,record,signal,L,references,dependencies))
  }
  if(!sectionNumber&&term.code&&!asOfNow){
    if(!sections)lines.push(L(
      `以上按通用要求核对。暂时无法确认${term.label}的开班情况。`,
      `These are the general requirements. I couldn’t confirm the ${term.label} sections.`))
    else{
      const numbers=[...new Set(sections.map(s=>s.sectionNumber).filter(n=>/^[A-Z0-9-]{1,16}$/.test(n)))].slice(0,6)
      if(!sections.length)lines.unshift(L(`${term.label}暂时没有列出 ${course} 班级。`,
        `The catalog lists no ${term.label} section for ${course}.`))
      else if(askSection&&numbers.length)lines.push(L(`这是课程通用要求。${term.label}开设 ${numbers.join('、')} 班。`,
        `These are the course-level rules. The catalog lists ${new Intl.ListFormat('en').format(numbers)} for ${term.label}.`))
    }
  }
  if(cite)lines.push(L('先修要求来自 KeanWISE 课程目录。','I checked the requirements in the KeanWISE course catalog.'))
  emitStep?.({stage:'requisites',status:'done',label:L('已核对先修要求','Checked prerequisites')})
  // Conditional prose and ambiguous equivalencies stay in the verified
  // local reply. The model can reason from fully structured rules only.
  const codes=new Set([...rule.prior,...rule.concurrent,...rule.either,...rule.alternatives.flatMap(x=>x.codes)])
  const courses=[...codes].map(code=>({code,grade:record.marks.get(code),
    status:record.disputed.has(code)?'disputed':record.passed.has(code)?'passed':
      record.same.has(code)?'sameTerm':record.earlier.has(code)?'earlierPending':'unmet'}))
  const facts=rule.review.length||query.pair?undefined:{course,verified:true,scope:row.scope,
    term:asOfNow?undefined:term.label,section:visibleSection,citeSource:cite?'KeanWISE':undefined,
    offered:sections?.length===0?false:undefined,alreadyPassed:record.passed.has(course),
    prerequisites:rule.prior,corequisites:rule.concurrent,priorOrConcurrent:rule.either,
    alternatives:rule.alternatives,courses,dependencies}
  return {reply:lines.join('\n\n'),sources:references,evidence:facts}
}
