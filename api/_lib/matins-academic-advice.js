'use strict'

const {activeRequest,official}=require('./matins-turn')
const {normalize}=require('./matins-features')
const {extract}=require('./matins-constraints')
const {creditCount,selectTerm}=require('./matins-grade-context')
const planner=require('../../assets/term-planner-store')
const {canonicalCourse}=require('./keanwise-requisites')
const {progress,creditComparison,termPriority}=require('./matins-academic-progress')

const standing=q=>/学业(?:表现|情况|状况)|(?:学习|学业|功课).{0,5}(?:如何|怎样|怎么样)|\bmy (?:overall |current )?academic (?:performance|standing|record review)\b|\b(?:doing|performing|faring)\b.{0,20}\bacademically\b|\bacademically\b.{0,25}\b(?:doing|performing|faring)\b/.test(q)&&
  !/同学|室友|申请|别人|朋友|\b(?:friend|classmate|roommate|her|his|their|another student|admission|applying|eligibility)\b/.test(q)

// A request to protect one course this term is narrower than a degree audit.
const asksPriority=q=>/学期|[春夏秋冬]季|\b(?:term|semester|spring|fall|summer|winter|autumn)\b/.test(q)&&
  /哪一?门|\b(?:which|what) (?:one |single )?(?:class|course)\b/.test(q)&&
  /盯|优先|重点|最该|先保|最重要|\b(?:prioriti[sz]e|focus on|pay (?:most )?attention to|most important)\b/.test(q)&&
  /毕业|先修|后[面续].{0,5}课|\b(?:graduat\w*|degree|prerequisites?|future courses?|later courses?)\b/.test(q)&&
  !/成绩单|选哪|退哪|老师|同学|室友|\b(?:drop|enrol\w*|register|professor|roommate|friend)\b/.test(q)

const compareCredits=q=>!/毕业|学业进度|degree (?:audit|check|progress|requirements)|graduation/.test(q)&&
  /已(?:获|得|修)|拿到.{0,5}学分|\b(?:earned|completed)\s+(?:credits?|hours?)\b|\bcredits? .{0,18}(?:earned|completed)\b/.test(q)&&
  /(?:绩点|gpa)\s*(?:计算|所用|计入|的)?\s*学分|[没未不].{0,2}计入\s*(?:绩点|gpa)|\b(?:gpa|graded) (?:credits?|hours?)\b/.test(q)&&
  /不一样|不同|差|为何|为什么|哪几?[门些]|为啥|\b(?:why|which|differ\w*|gap|more|fewer|less|unequal)\b/.test(q)

// These are read-only requests for the signed-in student's records. The
// orchestrator checks account scope, attachments and consent before answer().
function direct(text) {
  const q=normalize(text)
  if(!/我|本人|还能(?:再)?[选加修]|离毕业还差|\b(?:my|mine|me|i)\b/.test(q) ||
    /(?:不用|不要|别|勿|无需).{0,6}(?:看|读|查|用|分析|算).{0,5}(?:我|成绩|记录|档案)|导入|录入|申请|研究生|硕士|留学|辅修|转专业|排课|换班|翻译|\b(?:without (?:my|using)|don['’]t (?:use|check|read)|do not (?:use|check|read)|admissions?|postgraduate|master['’]?s|apply|minor|import|translate|optimi[sz]e|reschedule|switch sections?)\b/.test(q))return ''
  if(/绩点|\bc?gpa\b/.test(q) && /保持|维持|維持|达到|提高到|目标|保住|至少|不低于|提高|升到|\b(?:maintain|keep|stay|reach|achieve|target|goal|raise|aim for|at least|need (?:for|to get)|get my|bring my)\b/.test(q) &&
    goal(text) && !/重修|及格|课程要求|毕业门槛|\b(?:retake|minimum for|admission|scholarship|requirements?|compare)\b/.test(q))return 'target'
  if(compareCredits(q)||asksPriority(q))return 'progress'
  if(/学分|超限|\bcredits?\b/.test(q) && /能|可以|会不会|是否|上限|行不行|行吗|可不可以|\b(?:(?:can|could|may|would|should) i|would (?:it|that|adding)|credit (?:limit|cap)|room for)\b/.test(q) &&
    /加|多修|再[修选上]|多[选上]|\b(?:add|adding|extra|additional|another|one more|more (?:#[- ]?)?credits?)\b/.test(q) &&
    !/毕业|绩点|换算|转入|转系|抵扣|\b(?:degree|graduate|transfer|gpa)\b/.test(q))return 'load'
  // "我上周查过…" and "帮我选…" describe a past event and a scheduling
  // request. Eligibility needs a prerequisite cue or an explicit question.
  if(q.includes('@') && /先修(?!顺序)|同修|前置课|(?:能否|能不能|可不可以|可以|可否|能|有资格)(?:直接|提前|再|在.{1,12})?(?:[选修上报]|注册)(?:修|读|上)?\s*@|@.{0,10}(?:能选|能修|能上|可以选|可以修|可以上)|\b(?:am i eligible|do i qualify|(?:can|could|may) i (?:take|enro[l]+|register|sign up)|(?:pre|co)[- ]?req(?:uisite)?s?)\b/.test(q) &&
    !/成绩单|课程表|冲突|学分上限|一起上|同时上|早八|避开|老师|几点|第.节|课程顺序|\b(?:clash|conflict|schedule|instead|at the same time|instructor|professor)\b/.test(q))return 'eligibility'
  if((standing(q)||/学业进度|毕业进度|毕业审核|毕业要求|(?:还差|还缺|剩余).{0,10}毕业|毕业.{0,8}(?:还差|还缺|剩余)|\b(?:(?:academic|degree|graduation) progress|degree (?:audit|check)|how (?:far (?:along|through)|close) .{0,40}(?:degree|graduat\w*)|courses? i (?:still )?owe for (?:my|the) degree|(?:degree|graduation) requirements|(?:credits?|requirements?) (?:left|remaining|do i (?:still )?need) (?:for|to|before) (?:my degree|graduate|graduation))\b/.test(q)) &&
    !/规划|制定|安排|学期计划|如果|假设|转系|转去|先修顺序|\b(?:what if|if i switch|changing departments|plan my|make a plan|roadmap|semester.by.semester|by term)\b/.test(q))return 'progress'
  return ''
}

// Only inherit the subject of a short correction from the previous user
// request. Never read a grade, a requirement or a course from an assistant turn.
function request(question,history=[],depth=0) {
  const text=activeRequest(question)
  if(!text||text.length>900||official(question))return
  const type=direct(text)
  const standalone=type?{type,text}:undefined
  if(depth>=3||text.length>100||!Array.isArray(history)||!history.length)return standalone
  // A same-term question can name the prerequisite instead of the original
  // target. Only use the previous student's question to identify the latter.
  const q=normalize(text)
  const pair=/(?:同一?学期.{0,5}[选修上]|一起[选修上]|同修|同时[选修上])|\b(?:same (?:term|semester)|(?:take|enrol\w*) .{0,32}together|concurrently|at the same time)\b/.test(q)&&
    /(?:两|兩|这两|這兩)门|能否|可以|能不能|行吗|\b(?:can|could|may|both|them|these)\b/.test(q)&&
    !/冲突|课表|排课|重叠|帮我选|不要|不用|\b(?:clash|conflict|schedule|overlap|without|do not|don['’]t)\b/.test(q)
  if(type&&type!=='eligibility')return standalone
  if(type==='eligibility'&&!pair&&(/\b(?:fall|spring|summer|winter|autumn|campus|wenzhou)\b|[春夏秋冬]季|校区|温州/.test(q)||extract(text).term))return standalone
  const fragment=text.replace(/^(?:那|如果是|改成|what about |how about |and )\s*/i,'')
    .replace(/[\s呢吗嗎?？。.！!]+$/,'').replace(/ (?:instead|this time)$/i,'')
  const index=history.findLastIndex(m=>m?.role==='user')
  if(index<0)return standalone
  const previous=request(history[index].content,history.slice(0,index),depth+1)
  if(!previous)return standalone
  const prior=previous.type
  // A term can carry over from a credit-load or GPA check, but never copy a
  // class, a grade or an assistant's proposed term into the official lookup.
  if(type==='eligibility'&&!pair&&['target','load','eligibility'].includes(prior)){
    const term=previous.term||extract(previous.text).term
    if(term)return {...standalone,term}
  }
  if(pair&&prior==='eligibility'){
    const target=previous.course||extract(previous.text).courses?.[0]
    const mentioned=extract(text)
    if(!target||mentioned.term)return standalone
    const code=c=>canonicalCourse(c.split('*').slice(0,2).join(' '))
    const companions=(mentioned.courses||[]).map(code).filter(c=>c!==code(target))
    if(companions.length===1||!companions.length&&/(?:两|兩)门|同修|一起[选修上]|\b(?:both|them|these)\b/.test(q))
      return {...previous,pair:true,companion:companions[0]}
  }
  if(standalone)return standalone
  if(prior==='target'&&/^[0-4](?:\.\d{1,4})?$/.test(fragment))return {...previous,target:Number(fragment)}
  if(['load','target'].includes(prior)){
    const amount=prior==='target'?fragment.replace(/^(?:what if i (?:only |just )?(?:take|enrol{1,2} in|register for)(?: only| just)?|(?:如果|假[设設])?(?:[那这這][个個]?[学學]期)?我?(?:只|改[为為])?[修选選])\s*/i,'')
      .replace(/\s+(?:that|this) (?:term|semester)$/i,''):fragment
    const count=amount.match(/^(\d{1,2}(?:\.\d{1,2})?|[一二两兩三四五六七八九十])\s*(?:[- ]?credits?|[个個]?[学學]分)$/i)
    if(count)return {...previous,credits:count[1]==='十'?10:creditCount(count[1])}
  }
  if(prior==='eligibility'){
    if(/^W[A-Z]{0,3}\d{1,3}[A-Z]?$/i.test(fragment))return {...previous,section:fragment.toUpperCase()}
    if(/^[A-Z]{2,10}[ *-]*\d{3,4}[A-Z]?(?:[ *-]+W[A-Z]{0,3}\d{1,3}[A-Z]?)?$/i.test(fragment)){
      const course=extract(fragment).courses?.[0]
      if(course)return {...previous,course,section:undefined,pair:false,companion:undefined}
    }
  }
  if(['eligibility','load','target'].includes(prior)&&/^(?:(?:spring|fall|summer|winter|autumn)\s*20\d\d(?: wenzhou)?|20\d\d\s*年?\s*[春夏秋冬](?:季)?(?:[学學]期)?|20\d\d(?:FA|WI|SP|SU)W?|下[学學]期|next (?:term|semester))$/i.test(fragment)){
    const term=extract(fragment).term
    if(!term)return
    if(prior!=='eligibility')return {...previous,term}
    const [course]=previous.course?[previous.course]:extract(previous.text).courses||[]
    if(course)return {...previous,term,course:course.split('*').slice(0,2).join(' '),section:undefined,pair:false,companion:undefined}
  }
}
const kind=(question,history)=>request(question,history)?.type||''

function goal(text) {
  // A year, a course number or the credit load is never the GPA target.
  const candidates=[...text.matchAll(/(?<![\d.])([0-4](?:\.\d{1,4})?)(?!\d|\.\d|\s*[- ]?(?:credits?|[学學]分|courses?|classes))/gi)]
  for(const m of candidates.reverse()){
    const left=text.slice(0,m.index).trimEnd(),right=text.slice(m.index+m[0].length)
    if(!/(?:\b(?:(?:c?gpa|target|goal)(?: is)?|above|least|maintain|reach|to|of|at|for|a|keep)|(?:[绩績][点點]|目[标標])是?|[维維]持|保[持住]|至少|不低[于於]|[在到为為]|高[于於]|[≥>]=?)$/i.test(left)&&
      !/^\s*(?:的\s*)?(?:cumulative |overall )?(?:c?gpa|[绩績][点點])/i.test(right))continue
    return {value:Number(m[1]),strict:/(?:\babove|高[于於]|>)$/i.test(left)&&!/\bat or above$/i.test(left)}
  }
}
function hours(text,type) {
  const matches=[...text.matchAll(/(?<![\d.一二两兩三四五六七八九十])(\d{1,2}(?:\.\d{1,2})?|[一二两兩三四五六七八九十]|\bone|two|three|four|five|six)\s*[-–—]?\s*(?:(?:more|extra|additional|graded|gpa-bearing)\s+)?(?:credits?\b|[个個]?[学學]分)/gi)]
  const requested=matches.filter(m=>{
    const left=text.slice(0,m.index).trimEnd()
    if(type==='load')return /(?:加|再修|多修|再[选選]|多[选選]|\b(?:add|another|additional|extra|adding|room for|one more)).{0,14}$/i.test(normalize(left))||/\bmore credits/i.test(m[0])
    return /(?:[选選修]|[按以共]|假[设設]|[学學]期|\b(?:with|assuming|assume|taking|take|plan for|expect|semester|term)).{0,8}$/i.test(left)&&
      !/(?:已|[过過]去|earned|completed|already|previous).{0,15}$/i.test(left)
  })
  if(requested.length!==1)return
  const raw=requested[0][1].toLowerCase()
  return raw==='十'?10:Math.max(creditCount(raw),['','one','two','three','four','five','six'].indexOf(raw))
}
function resolveTerm(db,input,browsingTerm,text,L) {
  const data=db.data
  const current=db.Core.currentTermKey(data)
  const tab=planner.canonicalTerm(browsingTerm)
  const season=text.match(/\b(spring|summer|fall|autumn|winter)\b|([春夏秋冬])季/i)
  const seasonName=season&&(season[2]||({spring:'春',summer:'夏',fall:'秋',autumn:'秋',winter:'冬'})[season[1].toLowerCase()])+'季'
  let requested=input||tab||'current'
  if(!input&&seasonName){
    const {calendar}=require('./plan-rules')
    const start=calendar.indexOf(current)
    if(start<0)return
    const next=calendar.slice(start+Number(/\bnext\b|下个|下個/i.test(text))).find(k=>k.endsWith(seasonName))
    if(!next)return
    requested=planner.registeredTermCode(next,data.enrollmentYear)
  }
  if(tab&&tab.slice(0,6)===requested.slice(0,6)&&!/20\d\d(?:FA|WI|SP|SU)|温州|溫州|美[国國方]|wenzhou|new jersey|us campus|union campus/i.test(text))requested=tab
  const relative=['current','next'].includes(requested)
  const key=relative?selectTerm(requested,current,data.enrollmentYear):planner.resolveTermKey(data,requested)
  if(!key)return
  const code=relative?planner.registeredTermCode(key,data.enrollmentYear):planner.canonicalTerm(requested)
  const label=code?L(code.slice(0,4)+' 年'+key.slice(2),planner.catalogTermLabel(code).replace(/ Wenzhou$/,'')):
    L('大'+'一二三四'[key[0]]+key.slice(2),({春:'Spring',夏:'Summer',秋:'Fall',冬:'Winter'})[key[2]]+' of year '+(+key[0]+1))
  return {key,code,label,current}
}
function termCourses(db,term,state,lookup) {
  const {creditHours}=require('./plan-rules')
  const rows=[]
  const sections=planner.scheduledFor(db.data,term.key).flatMap(p=>p.sections)
  for(const id of new Set(db.data.registrations?.[term.key]||[])){
    const course=db.registrationCourse(id,term.key)
    const code=canonicalCourse(course?.courseCode||course?.code||id)
    const flags=course&&db.courseFlags(course)
    // Decoding legacy records may assign a default display value to a
    // course outside the catalog. Only persisted hours or a known course
    // can establish the credit load and the weight of a new grade.
    const credits=creditHours(state,id,lookup,term.key)
    const matches=sections.filter(s=>s.courseCode===code)
    const planOnly=matches.length>0&&matches.every(s=>planner.pluginPlan(s,db.data.US.records[s.registrationId||s.courseCode],term.key))
    rows.push({id,code,course,credits,planOnly,term:term.key,graded:flags?.countsGpa!==false&&flags?.countsCredits!==false})
  }
  return rows
}
function load(db,term,registrations,extra,L,strict,codes,evidence) {
  const sections=planner.scheduledFor(db.data,term.key).flatMap(plan=>plan.sections)
  const workload=planner.termWorkload(db.data,term.key,registrations,sections)
  const {cap,credits,approvalKey,pending,creditBreakdown}=workload
  const approved=db.data.advisorApprovals?.[approvalKey]
  if(pending?.length||registrations.some(r=>!r.code||!Number.isFinite(r.credits))){
    const names=(pending||[]).map(canonicalCourse).filter(Boolean).join(', ')
    return L(`${term.label}已确认 ${credits} 学分，上限 ${cap} 学分。先确认${names||'待定课程'}的学分，才能判断能否再加课。`,
      `You have ${credits} confirmed credits for ${term.label} against a limit of ${cap}. Confirm the credits for ${names||'the remaining courses'} before adding another class.`)
  }
  const current=creditBreakdown?.registeredCredits??credits
  const planned=creditBreakdown?.plannedCredits||0
  const remaining=Math.max(0,Number((cap-current).toFixed(2)))
  if(registrations.length||sections.length){
    Object.assign(evidence,{term:term.label,cap,registeredCredits:current,plannedCredits:planned,
      eslCredits:creditBreakdown?.eslCredits||0,room:remaining,strictlyBelowCap:strict,
      registered:registrations.filter(r=>!r.planOnly).map(r=>r.code),
      plannedOnly:registrations.filter(r=>r.planOnly).map(r=>r.code),
      recordedAdvisorApproval:Number.isFinite(approved)?approved:undefined})
    if(extra>0){
      const afterAdding=Number((current+extra).toFixed(2))
      Object.assign(evidence,{extra,afterAdding,overBy:Math.max(0,Number((afterAdding-cap).toFixed(2))),
        withinRegularCap:strict?afterAdding<cap:afterAdding<=cap})
    }
  }
  const note=require('./matins-facts').eslLoadNote(creditBreakdown,L)
  if(!(extra>0))return L(`${term.label}已登记 ${current} 学分，常规上限 ${cap} 学分，剩余 ${remaining} 学分。`,
    `You have ${current} credits in GPAway for ${term.label}. The regular limit is ${cap}. That leaves room for ${remaining} more credit${remaining===1?'':'s'}.`)+
    (planned?L(`另有 ${planned} 学分在计划中，全部选上共 ${credits} 学分。`,` Including the ${planned} planned credits would bring you to ${credits} credits.`):'')+note
  if(!registrations.length&&!sections.length&&extra<=cap)return L(`${term.label}在 GPAway 还没登记课程。常规上限是 ${cap} 学分，现有课程不超过 ${cap-extra} 学分就能再加 ${extra} 学分。请先同步该学期的课表。`,
    `I don’t see a ${term.label} schedule in GPAway yet. With a limit of ${cap} credits, you can add ${extra} if your current load is ${cap-extra} or less. Sync that term to check your total.`)
  const answer=addition(term.label,current,extra,cap,approved,L,strict)
  if(!planned)return answer+note
  const inPlan=sections.some(s=>codes?.includes(s.courseCode)&&
    planner.pluginPlan(s,db.data.US.records[s.registrationId||s.courseCode],term.key))
  const combined=Number((credits+(inPlan?0:extra)).toFixed(2))
  evidence.additionAlreadyPlanned=inPlan
  evidence.totalWithAllPlans=combined
  const plans=registrations.filter(c=>c.planOnly&&c.code).map(c=>c.code)
  if(inPlan){
    const message=planned===extra?L('这门课已在计划中，只计算一次。',' This class is already planned, so I counted it once.'):
      L(`这门课已在计划中，全部计划选上共 ${combined} 学分。`,
        ` This class is already planned. Taking the full plan would total ${combined} credits.`)
    return answer+message+note
  }
  const which=plans.length?' ('+plans.join(', ')+')':''
  return answer+note+'\n\n'+L(`计划中的 ${planned} 学分${which}尚未注册。若这门课是计划外加选，连同计划共 ${combined} 学分。`,
    `The ${planned} planned credit${planned===1?'':'s'}${which} ${planned===1?'isn’t':'aren’t'} registered. If this class is in addition to those, the full load would be ${combined} credits.`)
}
function addition(label,credits,extra,cap,approved,L,strict) {
  const remaining=Math.max(0,Number((cap-credits).toFixed(2)))
  const total=Number((credits+extra).toFixed(2))
  const result=L(`加上这 ${extra} 学分，${label}就从 ${credits} 学分增至 **${total} 学分**`,
    `Adding ${extra} credit${extra===1?'':'s'} would bring your ${label} load from ${credits} to **${total} credits**`)
  if(total===cap)return strict?L(`${result}，刚好达到常规上限。想留出余量，需要选少于 ${remaining} 学分的课。`,
    `${result}, exactly the regular limit. To stay below it, choose a course worth less than ${remaining} credits.`):
    L(`可以。${result}，刚好达到常规上限。`,`Yes. ${result}, exactly the regular limit.`)
  if(total<cap){
    const left=Number((cap-total).toFixed(2))
    return L(`可以。${result}，离 ${cap} 学分的常规上限还差 ${left} 学分。`,
      `Yes. ${result}, leaving ${left} credit${left===1?'':'s'} below the regular limit of ${cap}.`)
  }
  const over=Number((total-cap).toFixed(2))
  const decision=Number.isFinite(approved)&&approved>=total
  if(decision)return L(`${result}，超过常规上限 ${cap} 学分，但在你标记的 Advisor 已批准额度（${approved} 学分）内。`,
    `${result}, above the usual ${cap} but within the ${approved} credits you’ve marked as approved by your advisor in GPAway.`)
  const advice=strict&&remaining>0?L(`要低于上限，改选少于 ${remaining} 学分的课。`,
    `To stay below the limit, choose a course worth less than ${remaining} credits.`):
    remaining>0?L(`想控制在上限内，可以改选不超过 ${remaining} 学分的课程。`,
    `To stay within the limit, choose a course worth at most ${remaining} credit${remaining===1?'':'s'}.`):
    L(`想控制在上限内，需要把至少 ${over} 学分移到其他学期。`,
      `To stay within the limit, move at least ${over} credit${over===1?'':'s'} to a different term.`)
  return L(`不能直接加。${result}，比常规上限 ${cap} 学分多 ${over} 学分。加课前需要 Advisor 批准 ${total} 学分的安排。${advice}`,
    `No. ${result}, ${over} credit${over===1?'':'s'} over the regular limit of ${cap}. You’d need advisor approval for ${total} credits. ${advice}`)
}

async function answer(options) {
  const {question,history,auth,lang,emitStep,executeTool,getRawAccountState,browsingTerm}=options
  const query=request(question,history)
  if(!query||!auth?.user?.id)return null
  const L=(zh,en)=>lang==='en'?en:lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(zh):zh
  const unavailable={reply:L('暂时没读到你的学业记录。请确认课程和成绩已同步到 GPAway，再试一次。',
    'I couldn’t read your academic record. Check that your courses and grades have synced to GPAway and try again.')}
  const detail=query.type==='progress'&&compareCredits(normalize(query.text))
  const priority=query.type==='progress'&&asksPriority(normalize(query.text))
  if(query.type==='progress'&&!detail&&!priority){
    let audit
    const {card,sources}=await executeTool('run_graduation_audit',{},{auth,question,history,lang,emitStep,onAudit:db=>{audit=db}})
    if(!card)return unavailable
    let requested=extract(query.text).term
    if(!requested&&audit){
      const pending=new Set(audit.studyRows().filter(r=>r.side==='美方'&&r.status===3).map(r=>r.term))
      if(pending.size===1)requested=planner.registeredTermCode([...pending][0],audit.data.enrollmentYear)
    }
    const term=audit&&requested&&resolveTerm(audit,requested,browsingTerm,query.text,L)
    const rows=term?termCourses(audit,term,audit.data,options.lookupCourseInfo):[]
    const evidence={}
    const reply=progress(card,L,audit,term,rows,evidence)
    return {card,sources,reply,evidence}
  }
  const stage=query.type==='target'?'gpa_calc':'academic_profile'
  emitStep?.({stage,status:'running',label:L('正在核对课程记录','Checking your course records')})
  let db,state
  try {
    state=(await getRawAccountState(auth)).state
    if(state)db=require('./dashboard.cjs')(state)
  }catch{}
  emitStep?.({stage,status:db?'done':'failed',label:db?L('已读取课程记录','Read your course records'):L('暂未读到课程记录','Course records unavailable')})
  if(!db)return unavailable
  const sources=[{type:'internal',title:L('GPAway 课程记录','GPAway course records')}]
  if(detail)return {reply:creditComparison(db,query.text,L),sources}
  const parsed=extract(query.text)
  if(query.course)parsed.courses=[query.course]
  const term=resolveTerm(db,query.term||parsed.term,browsingTerm,query.text,L)
  if(!term)return {reply:L('这个学期与档案中的入学年份或当前学期不匹配。请在学期设置里核对后再试。',
    'I couldn’t match that term to your record. Check the enrollment year and current term in Semester Settings.')}
  if(priority)return termPriority(db,term,L,sources,options.signal)
  if(query.type==='load'||query.type==='target'){
    const credits=query.credits??hours(query.text,query.type)
    const rows=termCourses(db,term,state,options.lookupCourseInfo)
    if(query.type==='load'){
      const below=/(?:低于|低於|不到).{0,6}上限|\b(?:stay|remain|keep .{0,12}) (?:strictly )?below\b/i.test(query.text)
      const evidence={}
      const reply=load(db,term,rows,credits,L,below,parsed.courses,evidence)
      return {reply,sources,evidence:evidence.cap?evidence:undefined}
    }
    const {value,strict}=goal(query.text)
    const {calendar}=require('./plan-rules')
    const earlier=calendar.slice(0,calendar.indexOf(term.key)).flatMap(key=>
      db.data.registrations?.[key]?.length?termCourses(db,{key},state,options.lookupCourseInfo):[])
    return {sources,...require('./matins-academic-target')({
      db,term,rows,earlier,L,text:query.text,target:query.target??value,strict,credits})}
  }
  term.unspecified=!query.term&&!parsed.term&&!browsingTerm&&!/\b(?:spring|summer|fall|autumn|winter)\b|[春夏秋冬]季/i.test(query.text)
  return require('./matins-academic-eligibility')({db,term,parsed,query,L,emitStep,sources,lookup:options.lookupCourseInfo,signal:options.signal})
}

module.exports={kind,answer}
