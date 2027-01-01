'use strict'
const {caps}=require('./study-public.json')
const {classify}=require('./keanwise-requisites')
const {scheduledCredits,termCourseDetails,validCredits,canonicalTerm,registrationIds}=require('../../assets/term-planner-store')
// The degree plan still accepts only known course IDs. Neither its catalog
// descriptions nor the browser's selected rows provide enrollment rules.
const planCourseIds=new Set(require('../../assets/course-data.json').map(c=>c.id))
const calendar=[0,1,2,3].flatMap(y=>Object.keys(caps).map(s=>y+'-'+s))
function standing(r){
  if(!r||r.status===0)return 'empty'
  if(r.status===1)return 'active'
  if(r.status===3)return 'planned'
  const g=String(r.grade||'').trim().toUpperCase()
  if(r.status!==2)return 'unknown'
  if(/^(F|NP)$/.test(g))return 'failed'
  return /^(A[-+]?|[BCD][-+]?|P)$/.test(g)?'passed':'unknown'
}
// Eligibility is separate from GPA replacement. An earlier registration is
// provisional only until graded. A pass followed by a failed repeat needs
// confirmation rather than an assumption about the school's repeat policy.
function priorCourses(state,term,registrations=state.registrations||{}){
  const first=new Map(), records=state.US?.records||{}
  const before=calendar.slice(0,calendar.indexOf(term))
  for(const key of calendar){
    for(const id of registrations[key]||[])if(!first.has(id))first.set(id,key)
  }
  const passed=new Set(),earlier=new Set(),disputed=new Set()
  for(const id of new Set([...first.keys(),...Object.keys(records)])){
    if(first.has(id)&&!before.includes(first.get(id)))continue
    const code=courseCode(state,id),record=records[id]
    const original=standing(record)
    let pass=original==='passed',pending=first.has(id)&&original!=='failed',check=false
    for(const attempt of Array.isArray(record?.retakes)?record.retakes:[]){
      if(!before.includes(attempt?.term))continue
      if(record.detachedTerms?.includes(attempt.term)&&!String(attempt.grade||'').trim())continue
      const result=standing({status:2,grade:attempt.grade})
      pending=result==='unknown'
      if(result==='passed'){pass=true;check=false}
      if(result==='failed'&&pass)check=true
    }
    if(check)disputed.add(code)
    else if(pass)passed.add(code)
    else if(pending)earlier.add(code)
  }
  return {passed,earlier,disputed}
}
function matchingRequisites(facts,code,section){
  if(facts?.courseCode!==code)return false
  // Section overrides can explicitly remove a general requirement. A
  // missing section answer never authorizes a course-level fallback.
  if(!section)return facts.scope==='course'&&!facts.termCode&&!facts.sectionId&&!facts.sectionNumber
  return facts.scope==='section'&&canonicalTerm(facts.termCode)===canonicalTerm(section.termCode)&&
    String(facts.sectionId)===section.sectionId&&(!facts.sectionNumber||facts.sectionNumber===section.sectionNumber)
}
function constraints(code,passed,earlier,same,facts,section,disputed){
  const unknown={blocking:[],review:['先修要求待核实']}
  if(!matchingRequisites(facts,code,section))return unknown
  const rule=classify(facts)
  if(!rule.verified)return unknown
  const blocking=[],review=rule.review.map(text=>'KeanWISE · '+text)
  // Every line is a separate requirement. Only one course on an explicit
  // alternative line is needed. Planned work is not proof of completion.
  function group(kind,codes){
    const prior=kind!=='corequisite',concurrent=kind!=='prerequisite'
    if(codes.some(id=>(prior&&passed.has(id))||(concurrent&&same.has(id))))return
    const label=codes.join(' 或 ')
    if(prior&&codes.some(id=>disputed?.has(id)))review.push('重修后的先修资格待核实 '+label)
    else if(prior&&codes.some(id=>earlier.has(id)))review.push('须先通过 '+label)
    else blocking.push((!prior?'需同修 ':concurrent?'须先修或同修 ':'缺少先修 ')+label)
  }
  for(const id of rule.prior)group('prerequisite',[id])
  for(const id of rule.concurrent)group('corequisite',[id])
  for(const id of rule.either)group('either',[id])
  for(const {kind,codes} of rule.alternatives)group(kind,codes)
  return {blocking,review}
}
function courseCode(state,id){
  const raw=state.US?.records?.[id]?.courseCode || id.split('::').at(-1)
  return String(raw).trim().toUpperCase().replace(/[\s*-]+/g,' ').replace(/^([A-Z]+)(\d{4}[A-Z]?)$/,'$1 $2')
}
// record.credit is the grade-credit mode. It never represents credit hours.
function creditHours(state,id,lookup,term,proposed){
  const code=courseCode(state,id)
  // 与站内 courseFlags 保持一致。ESL 班级有标称学时，但不计入注册学分上限。
  if(/^ESL \d/.test(code))return 0
  const record=state.US?.records?.[id]
  const key=term || record?.retakeTerm || calendar.find(t=>state.registrations?.[t]?.includes(id))
  let value=record?.courseCredits ?? proposed ?? scheduledCredits(state,code,key)
  if(value==null){
    const info=lookup(code)
    if(info?.creditRange)return NaN
    const details=termCourseDetails(state,code,key)
    value=info?.credit ?? (details?.creditsPending ? NaN : details?.credits)
  }
  return validCredits(value) ? value : NaN
}
function validate(state,terms,lookup){
  const records=state.US?.records||{}, registrations=structuredClone(state.registrations||{})
  const seen=new Set(Object.values(registrations).flat().map(id=>courseCode(state,id))), added=[], warnings=[], errors=[]
  const requisites=new Map()
  if(!Array.isArray(terms)||terms.length>16)throw Error('学期无效')
  for(const t of terms){
    if(!calendar.includes(t?.term)||calendar.indexOf(t.term)<calendar.indexOf(state.currentTerm)||!Array.isArray(t.courses)||t.courses.length>20)throw Error('请核对学期及课程数量')
    for(const c of t.courses){
      const id=String(c?.code||'').toUpperCase().trim()
      const status=standing(records[id])
      const info=planCourseIds.has(id)&&lookup(id)
      if(!info?.credit)throw Error('课程或学分待核实 '+id.slice(0,24))
      requisites.set(id,info.requisites)
      if(seen.has(id)||status!=='empty')errors.push(id+' '+status+'：已有记录，重复或重修请在课程页核实')
      seen.add(id)
      ;(registrations[t.term]||=[]).push(id)
      added.push({code:id,term:t.term})
    }
  }
  if(!added.length)throw Error('计划内容为空')
  for(const term of calendar){
    const ids=new Set(registrationIds({...state,registrations},term))
    const same=new Set([...ids].map(id=>courseCode(state,id)))
    const fresh=added.filter(c=>c.term===term)
    if(fresh.length){
      const {passed,earlier,disputed}=priorCourses(state,term,registrations)
      const total=[...ids].reduce((n,id)=>n+creditHours(state,id,lookup,term),0)
      if(!Number.isFinite(total)||total>caps[term.slice(2)])errors.push(term+' 学分未知或超过上限 '+caps[term.slice(2)])
      for(const {code} of fresh){
        const {blocking,review}=constraints(code,passed,earlier,same,requisites.get(code),null,disputed)
        errors.push(...blocking.map(x=>code+' '+x))
        warnings.push(...review.map(x=>code+' '+x))
      }
    }
  }
  return {added,registrations,warnings,errors}
}
module.exports={validate,standing,calendar,caps,constraints,courseCode,creditHours,priorCourses}
