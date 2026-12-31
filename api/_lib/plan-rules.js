'use strict'
const {check,guide}=require('./study-joint')
const {caps}=require('./study-public.json')
const {scheduledCredits,termCourseDetails,validCredits}=require('../../assets/term-planner-store')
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
function constraints(code,passed,earlier,same){
  const row=guide.get(code)
  const result=check(code,passed,true)
  const blocking=[],review=[]
  const permission=code==='FIN 4300' && /^FIN 3311 或.*许可$/.test(row?.pre)
  const required=permission?['FIN 3311']:result.required
  if(!required)review.push(row?.pre||'先修要求待核实')
  for(const id of required||[]){
    if(passed.has(id))continue
    if(earlier.has(id))review.push('须先通过 '+id)
    else if(permission)review.push('须通过 FIN 3311 或取得许可，许可尚未核实')
    else blocking.push('缺少先修 '+id)
  }
  if(row?.co){
    const ids=row.co.split(/\s*(?:和|、|以及)\s*/)
    if(ids.every(id=>guide.has(id))){
      for(const id of ids)if(!same.has(id)&&!passed.has(id))blocking.push('需同修 '+id)
    }else review.push('同修待核实 '+row.co)
  }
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
  const passed=new Set(Object.keys(records).filter(k=>standing(records[k])==='passed').map(id=>courseCode(state,id)))
  const seen=new Set(Object.values(registrations).flat().map(id=>courseCode(state,id))), added=[], warnings=[], errors=[]
  if(!Array.isArray(terms)||terms.length>16)throw Error('学期无效')
  for(const t of terms){
    if(!calendar.includes(t?.term)||calendar.indexOf(t.term)<calendar.indexOf(state.currentTerm)||!Array.isArray(t.courses)||t.courses.length>20)throw Error('请核对学期及课程数量')
    for(const c of t.courses){
      const id=String(c?.code||'').toUpperCase().trim()
      const status=standing(records[id])
      if(!guide.has(id)||!lookup(id)?.credit)throw Error('课程或学分待核实 '+id.slice(0,24))
      if(seen.has(id)||status!=='empty')errors.push(id+' '+status+'：已有记录，重复或重修请在课程页核实')
      seen.add(id)
      ;(registrations[t.term]||=[]).push(id)
      added.push({code:id,term:t.term})
    }
  }
  if(!added.length)throw Error('计划内容为空')
  const earlier=new Set()
  for(const term of calendar){
    const ids=new Set(registrations[term]||[])
    const same=new Set([...ids].map(id=>courseCode(state,id)))
    const fresh=added.filter(c=>c.term===term)
    if(fresh.length){
      const total=[...ids].reduce((n,id)=>n+creditHours(state,id,lookup,term),0)
      if(!Number.isFinite(total)||total>caps[term.slice(2)])errors.push(term+' 学分未知或超过上限 '+caps[term.slice(2)])
      for(const {code} of fresh){
        const {blocking,review}=constraints(code,passed,earlier,same)
        errors.push(...blocking.map(x=>code+' '+x))
        warnings.push(...review.map(x=>code+' '+x))
      }
    }
    for(const id of same)earlier.add(id)
  }
  return {added,registrations,warnings,errors}
}
module.exports={validate,standing,calendar,caps,constraints,courseCode,creditHours}
