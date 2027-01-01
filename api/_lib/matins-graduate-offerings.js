'use strict'
const catalog=require('./keanwise-catalog')
const {classify}=require('./keanwise-requisites')
const {canonicalTerm,findSectionConflicts,TERM_CAPS}=require('../../assets/term-planner-store')

function conditions(rule,prior,L){
  if(!prior||!rule.verified||rule.review.length)return {status:'unknown'}
  const missing=[]
  function group(kind,codes){
    if(kind!=='corequisite'&&codes.some(c=>prior.passed.has(c)))return
    if(kind!=='prerequisite'&&codes.some(c=>prior.same.has(c)))return
    if(codes.some(c=>prior.disputed.has(c)))return missing.push('')
    const label=codes.join(L(' 或 ',' or '))
    missing.push(kind==='corequisite'?L('和 '+label+' 同修','take '+label+' alongside it'):
      kind==='either'?L('提前或同学期修 '+label,'complete '+label+' before or alongside it'):
        L('先通过 '+label,'pass '+label+' first'))
  }
  for(const c of rule.prior)group('prerequisite',[c])
  for(const c of rule.concurrent)group('corequisite',[c])
  for(const c of rule.either)group('either',[c])
  for(const {kind,codes} of rule.alternatives)group(kind,codes)
  if(missing.includes(''))return {status:'unknown'}
  return missing.length?{status:'conditional',condition:missing.join(L('，并',' and '))}:{status:'listed'}
}

// Send only a catalog course key and the requested term/campus. All load,
// prior course and timetable comparisons happen locally in the current turn.
async function check({student,campus,course,when,L,offline,signal}){
  if(!course||!when)return {status:'unknown'}
  const {year,season}=when
  const key=year-student.year-Number(season!=='秋季')+'-'+season
  const cap=TERM_CAPS[season],load=student.loads.get(key)??0
  if(Number.isFinite(load)&&Number.isFinite(course.credits)&&load+course.credits>cap)return {status:'full',load,cap}
  if(offline||signal.aborted)return {status:'unknown'}
  const prior=student.forTerm(key)
  const term=year+({秋季:'FA',冬季:'WI',春季:'SP',夏季:'SU'})[season]+(campus==='Kean'?'':'W')
  const [subject,courseNumber]=course.code.split(' ')
  const options={fetchImpl:(url,init={})=>fetch(url,{...init,signal:init.signal?AbortSignal.any([init.signal,signal]):signal})}
  const page=await catalog.searchCatalog({term,subject,courseNumber,keyword:subject+'*'+courseNumber,pageSize:100},options)
  if(page?.stale||signal.aborted||!Array.isArray(page?.sections))return {status:'unknown'}
  const eligible=page.sections.filter(s=>s.courseCode===course.code&&canonicalTerm(s.termCode)===term&&
    /^[A-Z0-9][A-Z0-9-]{0,15}$/.test(s.sectionNumber)&&/^\d{1,16}$/.test(s.sectionId)&&
    !s.isHonors&&Number.isFinite(s.available)&&s.available>0&&!(s.waitlisted>0)&&
    !/cancel|closed|waitlist|unavailable|restricted/i.test(s.availabilityStatus||'')&&
    (!Number.isFinite(s.credits)||!Number.isFinite(course.credits)||s.credits===course.credits))
  if(!eligible.length)return {status:'unlisted'}
  const section=eligible.find(s=>!prior?.sections.some(saved=>findSectionConflicts(saved,s).length))
  if(!section)return {status:'conflict'}
  const {sectionId,sectionNumber}=section
  const row=await catalog.getRequisites({course:course.code,term,sectionId,sectionNumber},options)
  if(signal.aborted||row?.scope!=='section'||row.courseCode!==course.code||canonicalTerm(row.termCode)!==term||
    row.sectionNumber!==sectionNumber||row.sectionId!==sectionId)return {status:'unknown'}
  const result=conditions(classify(row),prior,L)
  if(!Number.isFinite(load))return {status:'unknown'}
  return {...result,sectionNumber}
}

// Limit a comparison to two actual course/term proposals. A slow future
// catalog must not hold up the advice or turn an estimate into a promise.
async function offerings(params,proposals){
  const limit=AbortSignal.timeout(5000)
  const signal=params.signal?AbortSignal.any([limit,params.signal]):limit
  const unknown=()=>proposals.map(()=>({status:'unknown'}))
  if(signal.aborted)return unknown()
  let cancel
  const aborted=new Promise(resolve=>{
    cancel=()=>resolve(unknown())
    signal.addEventListener('abort',cancel,{once:true})
  })
  try{
    return await Promise.race([aborted,Promise.all(proposals.map(([when,course])=>
      check({...params,when,course,signal}).catch(()=>({status:'unknown'}))))])
  }finally{signal.removeEventListener('abort',cancel)}
}
module.exports={offerings}
