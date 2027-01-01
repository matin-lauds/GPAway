'use strict'

// Keep structured evidence intact. A clipped JSON string can hide the
// requested grade, the latest retake, or the unmet part of a degree audit.
const limit=12000
const courseFields=['code','term','side','status','grade','credits','countsCredits','countsGpa']
const canonical=value=>String(value||'').normalize('NFKC').toUpperCase().replace(/[\s*-]/g,'')
const namedCodes=q=>new Set(Array.from(String(q).normalize('NFKC').matchAll(/\b([a-z]{2,8})[ *-]*(\d{4}[a-z]?)\b/gi),
  m=>canonical(m[1]+m[2])))
const termPattern=/((?:spring|summer|autumn|fall|winter)\s*20\d\d|20\d\d\s*年?\s*[春夏秋冬]季?)/gi
const season=s=>canonical(s).replace(/年|季/g,'').replace('AUTUMN','FALL')
  .replace(/(20\d\d)([春夏秋冬])/g,(_,y,key)=>({春:'SPRING',夏:'SUMMER',秋:'FALL',冬:'WINTER'})[key]+y)

function compactProfile(profile,question){
  const {courses,retakeChecks,...summary}=profile
  const wanted=namedCodes(question)
  const terms=new Set((question.match(termPattern)||[]).map(season))
  if(/本学期|本學期|这学期|這學期|\b(?:this|current) (?:semester|term)\b/i.test(question))terms.add(season(profile.currentTerm))
  const rank=c=>2*Number(wanted.has(canonical(c.code)))+Number(terms.has(season(c.term)))
  // The profile tool supplies chronological rows. A stable sort keeps the
  // newest attempts first within each relevance group.
  const rows=courses.slice().reverse().sort((a,b)=>rank(b)-rank(a))
  const data={...summary,courseColumns:courseFields,courses:[],omittedCourses:rows.length}
  if(Array.isArray(retakeChecks)&&retakeChecks.length)data.retakeChecks=retakeChecks.slice(0,8)
  if(JSON.stringify(data).length>4000)delete data.retakeChecks
  let remaining=limit-JSON.stringify(data).length
  for(const row of rows){
    const values=courseFields.map(k=>row[k]??null)
    const size=JSON.stringify(values).length+1
    if(size>remaining)continue
    remaining-=size
    data.courses.push(values)
    data.omittedCourses--
  }
  return data
}

function compactAudit(result,question){
  const {unmet=[],inProgress=[],met=[],...summary}=result
  const wanted=namedCodes(question)
  const data={...summary,unmet:[],inProgress:[],met:[],partial:true}
  let remaining=limit-JSON.stringify(data).length
  const groups={unmet,inProgress,met}
  for(const match of [true,false])for(const [name,rows] of Object.entries(groups)){
    for(const row of rows){
      if(wanted.has(canonical(row.code))!==match)continue
      const size=JSON.stringify(row).length+1
      if(size>remaining)continue
      remaining-=size
      data[name].push(row)
    }
  }
  return data
}

function toolContent(name,result,question=''){
  const raw=JSON.stringify(result??{})
  if(raw.length<=limit)return raw
  const structured=name==='get_student_academic_profile'&&Array.isArray(result.courses)?compactProfile(result,question):
    name==='run_graduation_audit'&&Array.isArray(result.unmet)?compactAudit(result,question):null
  if(structured){
    const json=JSON.stringify(structured)
    if(json.length<=limit)return json
  }
  return JSON.stringify({partial:true,summary:raw.slice(0,11200)})
}
module.exports={toolContent}
