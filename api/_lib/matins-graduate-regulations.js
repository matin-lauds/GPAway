'use strict'
const entries=require('./graduate-regulations.json')

// Curated documents carry a separate review date and never enter the fetch
// queue. "through" is the last intake reviewed, not a promised end date.
function match({school,program,year},rows=entries){
  if(!school||!program||program.schoolEn!==school.en||program.school!==school.name)return
  const intake=String(program.intake||'').match(/\b20\d{2}\b/)?.[0]
  if(!intake||year&&String(year)!==intake)return
  const allowed=url=>{
    try{
      const u=new URL(url)
      return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&u.href===url&&
        [program,school].every(p=>Array.isArray(p.domains)&&p.domains.includes(u.hostname))
    }catch{return false}
  }
  return rows.find(row=>row.school===school.en&&row.program===program.name&&row.degree===program.degree&&
    row.from<=+intake&&row.through>=+intake&&/^20\d\d-\d\d-\d\d$/.test(row.reviewed)&&
    allowed(row.url)&&allowed(row.catalogUrl)&&program.references?.some(r=>r.role==='program'&&r.url===row.catalogUrl))
}
const fields={
  'computer science':'计算机科学',engineering:'工程学',mathematics:'数学',physics:'物理学',statistics:'统计学',
  'science and technology':'科学与技术'
}
function explain(row,L){
  const result=[]
  if(row.qualification==='honours-or-accepted-equivalent')result.push(L('项目规章要求本校荣誉学士学位或校方认可的同等资格。',
    'The regulations call for an honours bachelor’s degree from the university or a qualification it accepts as equivalent.'))
  if(row.conditionalExam)result.push(L('校方可视情况要求参加资格考试。','The university may also request a qualifying exam.'))
  if(row.preferredFields?.length){
    const subjects=row.preferredFields
    result.push(L('项目偏好具备'+subjects.map(s=>fields[s]||s).join('、')+'等任一方向的背景。',
      'Preferred backgrounds include '+new Intl.ListFormat('en',{type:'disjunction'}).format(subjects)+'.'))
  }
  return result.join(L('',' '))
}
// Supporting subjects are alternatives. Their absence does not create
// mandatory prerequisites or imply that a particular minor is required.
function supportingFields(row,course){
  if(!row)return []
  const subjects=course.areas
  return row.preferredFields.filter(field=>{
    if(field==='mathematics')return ['mathematics','calculus','linear algebra','probability'].some(s=>subjects.has(s))
    if(field==='computer science')return subjects.has('data structures')||subjects.has('programming')||
      /computer science|fundamentals of cs|计算机科学/i.test(course.title)
    return subjects.has(field)
  })
}
function examples(matches,L){
  const subjects=new Map()
  for(const {course,areas} of matches){
    if(course.status!=='passed')continue
    const field=areas.find(k=>!subjects.has(k))
    if(field)subjects.set(field,course.code)
  }
  const items=[...subjects].slice(0,3).map(([key,code])=>L(code+'（'+(fields[key]||key)+'）',code+' in '+key))
  if(!items.length)return ''
  return L('已修的 '+items.join('、')+' 可以作为相关背景的证明。',
    'You can point to '+new Intl.ListFormat('en').format(items)+' as evidence of that preparation.')
}
module.exports={match,explain,supportingFields,examples}
