'use strict'

const {activeRequest,official}=require('./matins-turn')
const {canonicalCourse,classify}=require('./keanwise-requisites')
const {calendar,creditHours}=require('./plan-rules')
const planner=require('../../assets/term-planner-store')
const {allowTool}=require('./advisor-intent')

const seasonNames={秋季:'Fall',冬季:'Winter',春季:'Spring',夏季:'Summer'}
const seasons={fall:'秋季',autumn:'秋季',winter:'冬季',spring:'春季',summer:'夏季'}
const list=(items,L)=>L(items.join('、'),new Intl.ListFormat('en').format(items))
function label(key,year,L){
  const season=key.slice(2),n=Number(key[0])
  if(!Number.isInteger(year))return L('大'+'一二三四'[n]+season,seasonNames[season]+' of year '+(n+1))
  const y=year+n+Number(season!=='秋季')
  return L(y+' 年'+season,seasonNames[season]+' '+y)
}

// A shared year can follow both seasons in English or precede both in Chinese.
function requestedTerms(question){
  const q=activeRequest(question).toLowerCase()
  if(official(question)||!/(?:我|本人|\b(?:i|my|me)\b)/.test(q)||
    !/毕[业業]|畢業|培[养養]方案|[专專][业業]要求|\b(?:graduation|degree|major|graduate on time)\b/.test(q)||
    !/优先|優先|先[修选選上]|[课課]程[顺順]序|\b(?:prioriti[sz]e|priorities|focus on|take first)\b/.test(q)||
    !/[课課]|\b(?:classes|courses|subjects)\b/.test(q)||
    /哪一?[门門]|申[请請]|[辅輔]修|[换換]班|[别別]人|同[学學]|朋友|(?:不用|不要|[别別]|无需|無需).{0,10}(?:查|看|[读讀]|用)|\b(?:minor|admission|application|drop|swap|register me|enroll me|translate|rewrite|friend|classmate|roommate|without|do not|don't|don’t)\b/.test(q))return []
  const tokens=[...q.replace(/暑[期假]/g,'夏季').replace(/寒假/g,'冬季')
    .matchAll(/(?:\b(summer|fall|autumn|spring|winter)\b\s*(20\d\d)?|(?:(20\d\d)\s*年?\s*)?([春夏秋冬])(?:季)?)/g)]
  if(tokens.length<1||tokens.length>2)return []
  const dates=tokens.map(([,name,y1,y2,season])=>({year:y1||y2,season:season?season+'季':seasons[name]}))
  const common=dates.find(t=>t.year)?.year
  return common?dates.map(t=>({...t,year:Number(t.year||common)})):[]
}

// Older plans store a regular-term index. Newer ones store the registration key.
function degreeRows(db,lookup,lang){
  const regular=calendar.filter(key=>/[春秋]季$/.test(key))
  const rows=[],electives=[],seen=new Set()
  for(const c of db.Core.courseViews(db.data,'US')){
    if(c.requirementMet||c.countsCredits===false||c.status===1||c.status===3||c.unmatched)continue
    const due=typeof c.term==='number'?regular[c.term]:c.term
    if(!calendar.includes(due))continue
    const code=canonicalCourse(c.courseCode||c.code)
    if(!code||c.geGroup||c.plannedElective||c.alternatives?.length){
      if(!c.courseCode&&!c.courseCodes?.length)electives.push({due,credits:c.credits})
      continue
    }
    if(seen.has(code)||/^ESL /.test(code))continue
    seen.add(code)
    const info=lookup(code)
    const credits=info?.creditRange?null:c.credits
    const minimum=c.requirement?.match(/^(?:≥|>=)\s*([A-D][+-]?)$/)?.[1]
    rows.push({code,due,credits,minimum,retake:c.needsRetake,title:lang==='en'?info?.en:info?.cn||c.name})
  }
  return {rows,electives}
}
function termInfo(db,key,lookup){
  const registrations=(db.data.registrations?.[key]||[]).map(id=>{
    const row=db.registrationCourse(id,key)
    return {id,code:canonicalCourse(row?.courseCode||row?.code||id),credits:creditHours(db.data,id,lookup,key)}
  })
  const sections=planner.scheduledFor(db.data,key).flatMap(p=>p.sections)
  const {credits,cap,pending,creditBreakdown,approvalKey}=planner.termWorkload(db.data,key,registrations,sections)
  const codes=[...new Set([...registrations,...sections].map(c=>canonicalCourse(c.code||c.courseCode)).filter(Boolean))]
  const approved=db.data.advisorApprovals?.[approvalKey]
  const plannedOnly=creditBreakdown?.plannedCredits?codes.filter(code=>{
    const matches=sections.filter(s=>canonicalCourse(s.courseCode)===code)
    return matches.length&&matches.every(s=>planner.pluginPlan(s,db.data.US.records[s.registrationId||s.courseCode],key))
  }):[]
  return {key,credits,cap,codes,plannedOnly,creditBreakdown,eslCredits:creditBreakdown?.eslCredits||0,approved:Number.isFinite(approved)?approved:0,
    room:pending?.length?null:Math.max(0,cap-credits)}
}

// A prior user turn can nominate a goal, never the rules for taking it.
// Read the general course rule afresh only for an unassigned degree course.
async function nextGoal(history,rows,signal,offline){
  const prev=history.findLast(x=>x?.role==='user')?.content
  if(offline||!prev||signal?.aborted||require('./matins-academic-advice').kind(prev)!=='eligibility')return
  const codes=require('./matins-constraints').extract(prev).courses
  const course=codes?.length===1&&codes[0]
  if(!course||!rows.some(c=>c.code===course))return
  const timeout=AbortSignal.timeout(2400)
  const stop=signal?AbortSignal.any([timeout,signal]):timeout
  const fetchImpl=(url,init={})=>fetch(url,{...init,signal:init.signal?AbortSignal.any([stop,init.signal]):stop})
  try{
    const facts=await Promise.race([require('./keanwise-catalog').getRequisites({course},{fetchImpl,signal:stop}),
      new Promise(resolve=>stop.addEventListener('abort',()=>resolve(null),{once:true}))])
    if(facts?.courseCode!==course||facts.scope!=='course'||facts.termCode||facts.sectionNumber||facts.sectionId)return
    const rule=classify(facts)
    if(rule.verified&&!rule.review.length&&rule.prior.length)return {course,prior:rule.prior}
  }catch{}
}

function priorities(rows,term,used,goal,limit=3,alternatives=[]){
  if(!term.room)return []
  const index=calendar.indexOf(term.key)
  const short=/[冬夏]季/.test(term.key)
  const cut=index+Number(short)
  const options=rows.filter(c=>(goal?.course!==c.code||goal.allowed&&!short)&&!used.has(c.code)&&!term.codes.includes(c.code)&&c.credits>0&&
    (c.retake||goal?.prior.includes(c.code)||calendar.indexOf(c.due)<=cut))
  const weight=c=>c.retake?0:goal?.prior.includes(c.code)?1:goal?.course===c.code?2:3
  // Preparation for a target program breaks a tie between requirements in
  // the same term. Never promote an elective over a retake or prerequisite.
  options.sort((a,b)=>weight(a)-weight(b)||calendar.indexOf(a.due)-calendar.indexOf(b.due)||(b.mapping||0)-(a.mapping||0))
  const picks=[]
  let balance=term.room
  for(const c of options){
    if(balance<c.credits)continue
    picks.push(c)
    balance-=c.credits
    used.add(c.code)
    if(picks.length===(short?1:limit))break
  }
  alternatives.push(...options.filter(c=>!used.has(c.code)&&c.credits<=term.room).slice(0,3))
  return picks
}

// Project public degree entries and course codes only. Saved rows carry
// student notes, section identifiers and display names, none of which
// belong in advising evidence. Alternatives replace a pick, never stack.
function planEvidence({student,terms,rows,electives,goal,L}){
  const date=key=>label(key,student.year,L)
  const codeList=items=>items.map(canonicalCourse).filter(Boolean)
  const course=c=>({code:canonicalCourse(c.code),credits:c.credits})
  const targets=new Set(terms.flatMap(t=>[...t.picks,...t.alternatives].map(c=>c.code)))
  const through=Math.max(...terms.map(t=>calendar.indexOf(t.key)+Number(/[冬夏]季/.test(t.key))))
  const relevant=c=>calendar.indexOf(c.due)<=through||targets.has(c.code)||c.retake||c.code===goal?.course||goal?.prior.includes(c.code)
  const plan={
    degree:student.major,remainingCredits:student.summary.remaining,
    requirements:rows.filter(relevant).map(c=>({...course(c),recommendedTerm:date(c.due),
      ...(c.minimum?{minimum:c.minimum}:{}),...(c.retake?{retake:true}:{}),...(c.mapping?{mapped:true}:{})})),
    electives:electives.filter(c=>calendar.indexOf(c.due)<=through).map(c=>({credits:c.credits,recommendedTerm:date(c.due)})),
    terms:terms.map(t=>({
      term:date(t.key),cap:t.cap,savedCredits:t.room==null?null:t.credits,savedCourses:codeList(t.codes),
      ...(t.creditBreakdown&&t.room!=null?{...t.creditBreakdown,plannedOnly:codeList(t.plannedOnly)}:{}),
      degreeChoices:t.picks.map(course),alternatives:t.alternatives.map(course),
      ...(t.extra?{extra:course(t.extra)}:{}),...(t.electiveCredits?{electiveCredits:t.electiveCredits}:{}),
      projectedCredits:t.room==null?null:t.credits+t.picks.reduce((n,c)=>n+c.credits,0)+(t.extra?.credits||0)+(t.electiveCredits||0)
    }))
  }
  if(goal)plan.target={course:goal.course,requiredBefore:goal.prior.map(code=>({code,status:student.courses.get(code)?.status||'unrecorded'})),
    ...(canonicalCourse(goal.preceding)?{plannedEarlier:canonicalCourse(goal.preceding)}:{})}
  return plan
}

function courseLabel(c,L){
  const name='**'+c.code+'**'+(c.title?' '+c.title:'')
  const minimum=c.minimum?L('，至少 '+c.minimum,', minimum '+c.minimum):''
  return name+L('（'+c.credits+' 学分'+minimum+'）',' ('+c.credits+' credits'+minimum+')')
}
function termAdvice(term,year,L){
  const {key,credits,cap,codes,picks}=term
  const [first,...others]=picks
  const parts=['**'+label(key,year,L)+'**']
  if(codes.length)parts.push(L('计划中有 '+list(codes,L)+'，共 '+credits+' 学分。','Your plan has '+credits+' credits across '+list(codes,L)+'.'))
  if(term.room==null)parts.push(L('先确定可变学分，再决定是否加课。','Confirm the variable credits before adding another course.'))
  else if(credits>cap)parts.push(L('超过 '+cap+' 学分上限 '+(credits-cap)+' 学分。','You’re '+(credits-cap)+' credits over the '+cap+'-credit limit.'),
    term.approved>=credits?L('已标记为导师批准。','You’ve marked this load as approved by your advisor.'):
    L('先把课程挪到较轻的学期，否则需导师批准。','Move a course to a lighter term or get advisor approval for this load.'))
  else if(!first)parts.push(!term.room?L('已达到 '+cap+' 学分上限，优先保留必修课。',
    'You’ve reached the '+cap+'-credit limit. Protect your required courses first.'):
    L('这部分培养方案中没有其他适合在本学期补修的指定课程。','No other fixed requirement from this part of your degree plan fits here.'))
  else{
    const short=/[冬夏]季/.test(key)
    const rank=first.retake?L('优先重修 ','Retake '):short?L('先修 ','Use the shorter term for '):L('优先安排 ','Start with ')
    const why=first.retake?L('先补足未满足的专业要求。','That addresses a requirement your audit still marks for a retake.'):
      short?L('这样下个常规学期可以少排一门课。','It frees up room the following term.'):
      calendar.indexOf(first.due)<calendar.indexOf(key)?L('这是培养方案前期还未完成的课程。','This closes a gap from earlier in your degree.'):
        L('这门课正好在该学期的培养方案里。','Your major places it in this part of the program.')
    parts.push(rank+courseLabel(first,L)+L('。','.'),why)
    if(others.length)parts.push(L('再安排 '+list(others.map(c=>courseLabel(c,L)),L)+'。','Then add '+list(others.map(c=>courseLabel(c,L)),L)+'.'))
    const total=credits+picks.reduce((n,c)=>n+c.credits,0)
    parts.push(short?L('共 '+total+' 学分，上限 '+cap+' 学分。','You’d use '+total+' of the '+cap+' credits allowed.'):
      L('以上共 '+total+' 学分，距 '+cap+' 学分上限还差 '+(cap-total)+' 学分。',
        'This puts you at '+total+' credits, leaving '+(cap-total)+' of the '+cap+' credits available.'))
  }
  return parts.join(L('',' '))
}

function goalAdvice(goal,student,terms,L){
  if(!goal)return ''
  const missing=goal.prior.filter(code=>student.courses.get(code)?.status!=='passed')
  if(missing.length)return L('先通过 '+list(missing,L)+'，再修 '+goal.course+'。',
    'Pass '+list(missing,L)+' before taking '+goal.course+'.')
  const slot=terms.find(t=>t.picks.some(c=>c.code===goal.course))
  if(slot&&goal.preceding)return L(
    '先完成已安排的 '+goal.preceding+'，再把 '+goal.course+' 放在'+label(slot.key,student.year,L)+'。',
    'Finish '+goal.preceding+' as planned, then aim for '+goal.course+' in '+label(slot.key,student.year,L)+'.')
  return ''
}

function calculusCheck(rows,used,student,L){
  const lower=rows.find(c=>used.has(c.code)&&!c.retake&&/微积分|\bcalc(?:ulus)?\b/i.test(c.title))
  const previous=lower&&[...student.courses.values()].find(r=>r.status==='passed'&&r.areas.has('calculus')&&
    r.code.split(' ')[0]===lower.code.split(' ')[0]&&Number(r.code.split(' ')[1])>Number(lower.code.split(' ')[1]))
  return previous?L('虽然你已通过 '+previous.code+'，毕业审核仍列出 '+lower.code+'。先确认能否替代，再决定是否选这门课。',
    'Your audit still lists '+lower.code+' despite your pass in '+previous.code+'. Check whether '+previous.code+' can count before adding '+lower.code+'.'):''
}

async function answer({question,history=[],auth,lang,executeTool,emitStep,lookupCourseInfo:lookup,signal}){
  const dates=requestedTerms(question)
  if(!dates.length||!auth?.user?.id||!allowTool('run_graduation_audit',question,history))return null
  const L=(zh,en)=>lang==='en'?en:lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(zh):zh
  let db
  const {card,sources}=await executeTool('run_graduation_audit',{},{auth,question,history,lang,emitStep,onAudit:view=>{db=view}})
  if(!db||!card)return {reply:L('先同步专业、课程和成绩，我才能按毕业要求确定优先顺序。','Sync your major, courses and grades so I can prioritize the requirements you still need.')}
  const student=require('./matins-graduate-profile').profile(db.data,lookup,lang)
  const {year,major,current}=student
  const keys=dates.map(({year:y,season})=>y-year-Number(season!=='秋季')+'-'+season)
  if(!major||!Number.isInteger(year)||keys.some(key=>!calendar.includes(key)||calendar.indexOf(key)<calendar.indexOf(current)))
    return {reply:L('请核对专业、入学年份和目标学期，这些学期与当前培养计划不一致。',
      'Check your major, enrollment year and requested terms. I couldn’t match them to the remaining semesters in your plan.')}
  const {rows,electives}=degreeRows(db,lookup,lang)
  const offline=require('./matins-graduate-target').offline.test(question)
  const goal=await nextGoal(history,rows,signal,offline)
  const used=new Set()
  const terms=[...new Set(keys)].sort((a,b)=>calendar.indexOf(a)-calendar.indexOf(b)).map(key=>{
    const term=termInfo(db,key,lookup)
    if(goal){
      const before=student.forTerm(key)
      goal.allowed=goal.prior.every(c=>used.has(c)||before?.passed.has(c)||before?.earlier.has(c))
      if(goal.allowed&&!goal.preceding&&before)goal.preceding=[...before.earlier].find(c=>c.split(' ')[0]===goal.course.split(' ')[0])
    }
    const alternatives=[]
    return {...term,picks:priorities(rows,term,used,goal,3,alternatives),alternatives}
  })
  const remaining=card.usSummary.remaining
  const lines=[L('你的'+major+'培养方案还差 **'+remaining+' 学分**。','You have **'+remaining+' credits left** in '+major+'.')]
  const focus=goalAdvice(goal,student,terms,L)
  if(focus)lines.push(focus)
  for(const term of terms)lines.push(termAdvice(term,year,L))
  const check=calculusCheck(rows,used,student,L)
  if(check)lines.push(check)
  const short=terms.find(t=>t.picks.length&&/[冬夏]季/.test(t.key))
  const slot=short&&electives.find(c=>c.credits>0&&short.room>=c.credits)
  if(slot)lines.push(L('若'+label(short.key,year,L)+'不开 '+short.picks[0].code+'，可改选一门符合未完成选修要求的 '+slot.credits+' 学分课程。',
    'If '+short.picks[0].code+' isn’t offered in '+label(short.key,year,L)+', use that slot for a '+slot.credits+'-credit elective that meets an outstanding requirement.'))
  return {reply:lines.join('\n\n'),sources,evidence:{academicPlan:planEvidence({student,terms,rows,electives,goal,L})}}
}
module.exports={answer,degreeRows,termInfo,label,priorities,calculusCheck,nextGoal,requestedTerms,planEvidence}
