'use strict'

const planner=require('../../assets/term-planner-store')
const {canonicalCourse,classify}=require('./keanwise-requisites')
const {calendar,priorCourses}=require('./plan-rules')

// A single deadline also bounds time spent waiting on shared catalog lookups.
// The catalog accepts fetchImpl; preserve its own per-request abort signal.
async function priorityFacts(targets,signal){
  if(!targets.length||signal?.aborted)return []
  const catalog=require('./keanwise-catalog')
  const timer=new AbortController()
  const deadline=setTimeout(()=>timer.abort(),6000)
  const stop=signal?AbortSignal.any([signal,timer.signal]):timer.signal
  const expired=new Promise(resolve=>stop.addEventListener('abort',()=>resolve(null),{once:true}))
  const fetchImpl=(url,opts={})=>fetch(url,{...opts,signal:opts.signal?AbortSignal.any([stop,opts.signal]):stop})
  try{
    return await Promise.all(targets.map(async target=>{
      const lookup=catalog.getRequisites(target,{signal:stop,fetchImpl}).catch(()=>null)
      return {target,facts:await Promise.race([lookup,expired])}
    }))
  }finally{clearTimeout(deadline)}
}

// Use only registered later courses. Resolve saved sections individually so
// an empty override or an unavailable section never inherits a generic rule.
async function termPriority(db,term,L,sources,signal){
  const rows=db.studyRows().filter(r=>r.side==='美方'&&canonicalCourse(r.code))
  const audit=new Map(db.Core.courseViews(db.data,'US').map(c=>[canonicalCourse(c.courseCode||c.code),c]))
  const current=rows.filter(r=>r.term===term.key)
  const active=current.filter(r=>r.status===1||r.status===3)
  const grade=code=>audit.get(code)?.requirement?.match(/^(?:≥|>=)\s*([A-D][+-]?)$/)?.[1]
  const passed=priorCourses(db.data,term.key).passed
  const candidates=new Set(active.filter(r=>!passed.has(r.code)&&!db.data.US.records?.[r.id]?.retakes?.length).map(r=>r.code))
  const later=rows.filter(r=>r.status!==2&&calendar.indexOf(r.term)>calendar.indexOf(term.key))
    .sort((a,b)=>calendar.indexOf(a.term)-calendar.indexOf(b.term)).slice(0,6)
  const targets=[]
  for(const next of later){
    if(!candidates.size||signal?.aborted)break
    const course=canonicalCourse(next.code)
    const sections=planner.scheduledFor(db.data,next.term).flatMap(p=>p.sections.filter(s=>s.courseCode===course))
    if(sections.length>1)continue
    const [s]=sections
    const target={course}
    if(s){
      if(!/^[A-Z0-9][A-Z0-9-]{0,15}$/.test(s.sectionNumber||''))continue
      Object.assign(target,{term:s.termCode,sectionNumber:s.sectionNumber})
      if(/^\d{1,16}$/.test(s.sectionId))target.sectionId=String(s.sectionId)
    }
    targets.push(target)
  }
  for(const {target,facts} of await priorityFacts(targets,signal)){
    const {course,sectionNumber}=target
    const rule=classify(facts)
    if(!rule.verified||rule.review.length||facts.courseCode!==course)continue
    if(sectionNumber?facts.scope!=='section'||facts.termCode!==target.term||facts.sectionNumber!==sectionNumber||
      !facts.sectionId||target.sectionId&&facts.sectionId!==target.sectionId:
      facts.scope!=='course'||facts.termCode||facts.sectionNumber||facts.sectionId)continue
    // Only unconditional, prior-only dependencies establish a bottleneck.
    const code=rule.prior.find(c=>c!==course&&candidates.has(c)&&!rule.concurrent.includes(c)&&!rule.either.includes(c))
    if(!code)continue
    const name=course+(sectionNumber&&facts.overridesCourse?' '+sectionNumber:'')
    const minimum=grade(code)
    const note=minimum?L(`（专业最低成绩 ${minimum}）`,` (your major requires ${minimum} or better)`):''
    return {reply:L(`优先盯住 **${code}**${note}，你要先通过它才能修后面安排的 ${name}。`,
      `Prioritize **${code}**${note} because it’s a prerequisite for ${name} in your plan.`),
      sources:[...sources,{type:'catalog',title:L('先修要求','Prerequisites')+' · '+name}]}
  }
  const redo=current.find(r=>audit.get(r.code)?.needsRetake)
  if(redo)return {reply:L(`优先看 **${redo.code}**，毕业审核显示这门课需要重修${grade(redo.code)?'，专业最低成绩是 '+grade(redo.code):''}。`,
    `I’d prioritize **${redo.code}**. Your audit flags it for a retake${grade(redo.code)?' with a minimum grade of '+grade(redo.code):''}.`),sources}
  const repeat=active.find(r=>db.registrationCourse(r.id,term.key)?.retakeTerm===term.key)
  if(repeat)return {reply:L(`我会先盯住 **${repeat.code}**，这是你 ${term.label}安排的重修课。`,
    `I’d focus on **${repeat.code}**, the course you’re retaking in ${term.label}.`),sources}
  if(!current.length)return {reply:L(`我还没看到 ${term.label}登记的课程。`,
    `I don’t see any courses registered for ${term.label} yet.`),sources}
  if(current.every(r=>r.status===2&&r.grade))return {reply:L(`${term.label}登记的 ${current.length} 门课都已出分，毕业审核没有提示哪门需要重修。`,
    `Your ${term.label} grades are in, and your degree audit doesn’t flag any of those courses for a retake.`),sources}
  const points=new Map(db.Core.parseRules(db.data.US.rules).map(r=>[r.key,r.point]))
  const minimum=active.filter(r=>grade(r.code)).sort((a,b)=>points.get(grade(b.code))-points.get(grade(a.code)))[0]
  if(minimum)return {reply:L(`先盯住 **${minimum.code}**，你的专业要求这门课至少拿到 **${grade(minimum.code)}**。`,
    `Focus on **${minimum.code}**. Your major requires **${grade(minimum.code)}** or better in that course.`),sources}
  return {reply:L(`从 ${term.label}的课程记录和后续安排来看，暂时没有足够依据把某一门列为最优先。`,
    `Your ${term.label} record and later course plans don’t point to one class to prioritize.`),sources}
}

// Reconcile two different dashboard totals. A passed non-GPA course adds
// earned hours; a failed graded attempt can produce the opposite difference.
function creditComparison(db,text,L) {
  const system=/中方|中国|中國|\b(?:chinese|china|cn)\b/i.test(text)?'China':'US'
  const side=system==='US'?L('美方','US'):L('中方','Chinese')
  const totals={}
  const {completed,unmatched}=db.snapshot(totals).find(s=>s.system===system)
  const graded=totals[system].gradedCredits
  const lines=[L(`${side}已获 **${completed} 学分**，有 **${graded} 学分**计入 GPA。`,
    `You’ve earned **${completed} ${side} credits**. Your GPA is based on **${graded} graded credits**.`)]
  const seen=new Set(),earnedOnly=[],gradedOnly=[]
  function inspect(c){
    const code=canonicalCourse(c.courseCode||c.code)
    if(!code||c.status!==2||c.unmatched||seen.has(code))return
    seen.add(code)
    const credits=c.countsCredits===false?0:c.countedCredits??c.credits
    if(!Number.isFinite(credits)||credits<=0)return
    const grade=Number.isFinite(c.point)
    if(Boolean(c.earnsCredit)===grade)return
    const label=code+L(`（${credits} 学分）`,` (${credits} credit${credits===1?'':'s'})`)
    if(grade)gradedOnly.push(label)
    else earnedOnly.push(label)
  }
  for(const c of db.Core.courseViews(db.data,system)){
    for(const part of c.gradeParts||[c])inspect(part)
  }
  if(system==='US'){
    const rules=db.Core.parseRules(db.data.US.rules)
    for(const row of db.studyRows()){
      if(row.side!=='美方'||row.status!==2||seen.has(row.code))continue
      const c=db.registrationCourse(row.id)
      if(c)inspect({...c,...db.Core.courseResult(c,rules,c)})
    }
  }
  const list=items=>L(items.join('、'),new Intl.ListFormat('en').format(items))
  if(earnedOnly.length)lines.push(L(`${list(earnedOnly)} 计入已修学分，不计入 GPA。`,
    `${list(earnedOnly)} ${earnedOnly.length===1?'counts':'count'} toward earned credits only.`))
  if(gradedOnly.length)lines.push(L(`${list(gradedOnly)} 已计入 GPA，尚未获得学分。`,
    `Your GPA includes ${list(gradedOnly)}, for which you haven’t earned credit.`))
  if(unmatched)lines.push(L(`还有 ${unmatched} 条成绩或学分待核对。`,`There are ${unmatched} unmatched grade or credit entries.`))
  return lines.join(' ')
}

// Rank actual gaps in the audit. The published order within a subject is a
// planning aid, not evidence that one course is a prerequisite for another.
function priorities(rows,courses,L) {
  const groups=new Map()
  const sequence=[]
  const failed=[]
  for(const row of rows){
    const code=canonicalCourse(row.code)
    const course=courses.get(code)
    if(!code||row.note||row.isElectiveSlot||row.planned||course?.countsCredits===false||/^ESL /.test(code))continue
    if(course?.needsRetake){failed.push(code);continue}
    sequence.push(code)
    const subject=code.split(' ')[0]
    if(!groups.has(subject))groups.set(subject,[])
    groups.get(subject).push(code)
  }
  const lines=[]
  const join=items=>L(items.join('、'),new Intl.ListFormat('en').format(items))
  if(failed.length)lines.push(L(`先安排重修 **${join(failed)}**。`,`Prioritize retaking **${join(failed)}**.`))
  const [subject,group]=[...groups].sort((a,b)=>b[1].length-a[1].length)[0]||[]
  if(group?.length>=3)lines.push(L(
    `还有 **${group.length} 门 ${subject} 课程**没排进课表。按培养方案的顺序，接下来优先看 ${join(sequence.slice(0,2))}。`,
    `You still have **${group.length} ${subject} courses** to schedule. The next outstanding courses in your degree plan are ${join(sequence.slice(0,2))}.`))
  else if(group)lines.push(L(`接下来优先看还没安排的 ${join(sequence.slice(0,3))}。`,
    `Next, make room for ${join(sequence.slice(0,3))} in your plan.`))
  return lines
}

// Semester averages use the attempts in that semester. A later retake may
// replace an overall grade but must not rewrite the earlier semester.
function recentPerformance(db,L,evidence) {
  const rules=db.Core.parseRules(db.data.US.rules)
  const terms=new Map()
  for(const row of db.studyRows()){
    if(row.side!=='美方'||row.status!==2||!row.countsGpa||!row.countsCredits||!calendar.includes(row.term))continue
    const course=db.registrationCourse(row.id,row.term)
    const code=canonicalCourse(row.code)
    if(!course||!code||!Number.isFinite(row.credits)||row.credits<=0)continue
    const {point}=db.Core.courseResult(course,rules,course)
    if(!Number.isFinite(point))continue
    const term=terms.get(row.term)||{codes:new Set(),points:0,credits:0}
    if(term.codes.has(code))continue
    term.codes.add(code)
    term.credits+=row.credits
    term.points+=point*row.credits
    terms.set(row.term,term)
  }
  const recent=calendar.filter(k=>terms.has(k)).slice(-2).flatMap(key=>{
    const term=terms.get(key)
    const code=planner.registeredTermCode(key,db.data.enrollmentYear)
    if(!code)return []
    const label=L(code.slice(0,4)+' 年'+key.slice(2),planner.catalogTermLabel(code).replace(/ Wenzhou$/,''))
    return [{...term,code,label,gpa:(term.points/term.credits).toFixed(2)}]
  })
  evidence.recentTerms=recent.map(t=>({term:t.label,gpa:Number(t.gpa),gradedCredits:t.credits,gradedCourses:[...t.codes]}))
  const last=recent.at(-1)
  if(!last)return ''
  if(recent.length===2){
    const first=recent[0]
    return L(`按已出成绩算，${first.label}的学期 GPA 为 ${first.gpa}，${last.label}为 ${last.gpa}。`,
      `Your semester GPA was ${first.gpa} in ${first.label} and ${last.gpa} in ${last.label}, based on posted grades.`)
  }
  if(last.codes.size<=3){
    const codes=[...last.codes]
    return L(`${last.label}只有 ${codes.join('、')} 计入 GPA。`,
      `Only ${new Intl.ListFormat('en').format(codes)} ${codes.length===1?'counts':'count'} toward your GPA for ${last.label}.`)
  }
  return ''
}

function progress(card,L,db,term,rows=[],evidence={}) {
  const {usSummary:us,cnSummary:cn,unmet,inProgress}=card
  const lines=[]
  const title=card.title.split(' · ')[1]
  const major=L(title,/\p{Script=Han}/u.test(title)?'your major':title)
  const {MAJOR_EN}=require('../../assets/i18n-catalog-en')
  if(db&&Object.hasOwn(MAJOR_EN,db.data.major))evidence.major=db.data.major
  for(const [label,s] of [[L('美方','US'),us],[L('中方','Chinese'),cn]]){
    if(!Number.isFinite(s?.remaining))continue
    if(s===cn&&!Number.isFinite(s.gpa)&&!s.completed&&!s.inProgress&&!s.unmatched)continue
    const graded=card.gradedCredits?.[s.system]
    evidence[s===us?'US':'China']={gpa:s.gpa,minimumGpa:s.minimum,gradedCredits:graded,
      earnedCredits:s.completed,remainingCredits:s.remaining,inProgressCredits:s.inProgress,unmatched:s.unmatched}
    const gpa=Number.isFinite(s.gpa)?'**'+s.gpa.toFixed(2)+'**':null
    const weight=gpa&&Number.isFinite(graded)&&graded!==s.completed?L(`（计入绩点的有 ${graded} 学分）`,` across ${graded} graded credits`):''
    const running=s.inProgress?L(`，其中 ${s.inProgress} 学分在修`,` including ${s.inProgress} in progress`):''
    const plan=s===us?major||L('专业课程','your major'):L('中方课程','your Chinese coursework')
    const intro=gpa?L(`${label}累计 GPA 为 ${gpa}${weight}`,`Your ${label} GPA is ${gpa}${weight}`):
      L(`${label}暂时没有 GPA`,`You don’t have a ${label} GPA yet`)
    lines.push(L(`${intro}，已获 ${s.completed} 学分。${plan}还差 **${s.remaining} 学分**${running}。`,
      `${intro}. You’ve earned ${s.completed} credits and have **${s.remaining}** left for ${plan}${running}.`))
    if(s===us&&gpa&&!s.unmatched&&db){
      const minimum=Number.isFinite(s.minimum)&&s.gpa>=s.minimum?L(
        `你的 GPA 已达到专业最低要求 ${s.minimum.toFixed(2)}。`,
        `You meet your major’s minimum GPA of ${s.minimum.toFixed(2)}.`):''
      const recent=recentPerformance(db,L,evidence)
      if(minimum||recent)lines.push([minimum,recent].filter(Boolean).join(L('',' ')))
    }
    if(s.unmatched)lines.push(L(`${label}有 ${s.unmatched} 项成绩或学分待核对，以上结果可能变化。`,
      `Check the ${s.unmatched} unmatched grade or credit entries on your ${label} record before relying on these figures.`))
  }
  const list=names=>L(names.join('、'),new Intl.ListFormat('en').format(names))
  const join=rows=>list(rows.map(r=>canonicalCourse(r.code)).filter(Boolean))
  const below=unmet.flatMap(r=>{
    const minimum=r.note?.match(/(?:≥|>=)\s*([A-D][+-]?)/)?.[1]
    return minimum&&canonicalCourse(r.code)?[r.code+' (≥'+minimum+')']:[]
  })
  if(below.length)lines.push(L(`你已拿到学分，但还没满足以下专业最低成绩要求。优先核对 ${list(below)}。`,
    `Start with ${list(below)}. You earned credit, but your record doesn’t yet meet these minimum grades for your major.`))
  if(Number.isFinite(us?.gpa)&&Number.isFinite(us.minimum)&&us.gpa<us.minimum)lines.push(L(
    `美方累计 GPA 还需提高到专业要求的 ${us.minimum.toFixed(2)}。`,`Your major also requires a US GPA of ${us.minimum.toFixed(2)}.`))
  const courses=new Map((db?.Core.courseViews(db.data,'US')||[]).map(c=>[canonicalCourse(c.courseCode||c.code),c]))
  // Send only codes and measured outcomes. Free-text account fields and
  // human-readable audit notes do not belong in a model input.
  evidence.remainingCourses=unmet.filter(c=>!c.isElectiveSlot&&!c.planned&&!c.note)
    .map(c=>canonicalCourse(c.code)).filter(c=>c&&courses.get(c)?.countsCredits!==false)
  evidence.retakeCourses=evidence.remainingCourses.filter(c=>courses.get(c)?.needsRetake)
  evidence.minimumGradeGaps=unmet.flatMap(c=>{
    const code=canonicalCourse(c.code),minimum=c.note?.match(/(?:≥|>=)\s*([A-D][+-]?)/)?.[1]
    return code&&minimum?[{code,minimum}]:[]
  })
  evidence.unselectedElectives=card.unselectedElectiveCount
  evidence.inProgress=inProgress.map(c=>canonicalCourse(c.code)).filter(Boolean)
  // A saved GPAway section establishes a schedule, while an unassigned
  // planned course alone does not establish enrollment at the university.
  const assigned=new Set(),plannedOnly=new Set()
  const pending=term?rows.filter(r=>r.course?.status===3):
    (db?.studyRows()||[]).filter(r=>r.side==='美方'&&r.status===3)
  for(const r of pending){
    const key=term?.key||r.term
    const sections=planner.scheduledFor(db.data,key).flatMap(p=>p.sections).filter(s=>s.courseCode===r.code)
    if(!sections.length)continue
    if(sections.every(s=>planner.pluginPlan(s,db.data.US.records[s.registrationId||s.courseCode],key)))plannedOnly.add(r.code)
    else assigned.add(r.code)
  }
  const active=join(inProgress)
  const enrolled=join(pending.filter(c=>assigned.has(c.code)))
  const planned=join(db?pending.filter(c=>!assigned.has(c.code)&&!plannedOnly.has(c.code)):unmet.filter(c=>c.planned))
  const timeline=join(pending.filter(c=>plannedOnly.has(c.code)))
  const scheduled=[]
  if(active)scheduled.push(L(`你正在修 ${active}。`,`You’re taking ${active}.`))
  const registered=pending.filter(c=>assigned.has(c.code))
  evidence.upcoming=pending.flatMap(r=>{
    const code=canonicalCourse(r.code)
    const key=term?.key||r.term
    const period=planner.registeredTermCode(key,db.data.enrollmentYear)
    const semester=period?L(period.slice(0,4)+' 年'+key.slice(2),planner.catalogTermLabel(period).replace(/ Wenzhou$/,'')):undefined
    return code?[{code,term:semester,
      credits:Number.isFinite(r.credits)?r.credits:null,
      status:assigned.has(r.code)?'registered':plannedOnly.has(r.code)?'plannedOnly':'unassigned'}]:[]
  })
  if(term&&enrolled&&registered.every(c=>Number.isFinite(c.credits))){
    const {credits,creditBreakdown}=planner.termWorkload(db.data,term.key,registered)
    evidence.registeredTerm={term:term.label,credits,eslCredits:creditBreakdown?.eslCredits||0}
    scheduled.push(L(`${term.label}课表里有 **${credits} 学分**，包括 ${enrolled}。`,
      `Your ${term.label} schedule includes **${credits} credit${credits===1?'':'s'}** across ${enrolled}.`)+
      (require('./matins-facts').eslLoadNote(creditBreakdown,L)||L('这些学分还没计入已修学分。',' Those credits are still pending.')))
  }else if(enrolled)scheduled.push(L(`${enrolled} 已在 GPAway 登记班级，尚未计入已修学分。`,
    `You’ve registered for ${enrolled} in GPAway. These courses haven’t added to your earned credits.`))
  if(timeline)scheduled.push(L(`${timeline} 还在计划中，尚未注册。`,`${timeline} ${plannedOnly.size===1?'is':'are'} still planned and pending registration.`))
  if(planned)scheduled.push(L(`${planned} 已列入计划${db?'，还没选班':''}。`,
    `You’ve planned ${planned}${db?' without choosing sections yet':''}.`))
  if(scheduled.length)lines.push(scheduled.join(L('',' ')))
  lines.push(...priorities(unmet,courses,L))
  const n=card.unselectedElectiveCount
  if(n){
    const {PLACEHOLDER_EN}=require('../../assets/i18n-catalog-en')
    const slots=unmet.filter(c=>c.selectionStatus==='unselected').map(c=>{
      const level=c.code.match(/^自由选修[（(]([\d/]+)级[）)]$/)
      const title=Object.hasOwn(PLACEHOLDER_EN,c.code)?PLACEHOLDER_EN[c.code].replace(/^General Education (.+) Elective$/,'$1'):''
      return L(c.code,level?'a '+level[1]+'-level free elective':title)
    })
    const names=list([...new Set(slots.filter(Boolean))].slice(0,5))
    lines.push(L(`另有 ${n} 门选修课待选${names?'，包括'+names:''}。`,
      `You still need ${n} elective${n===1?'':'s'}${names?' ('+names+')':''}.`))
  }
  return lines.join('\n\n')
}

module.exports={progress,creditComparison,termPriority,priorityFacts}
