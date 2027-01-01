'use strict'
const {topics,localized,adjacent}=require('./matins-graduate-subjects')
const {practicalCourses}=require('./graduate-guidance')
const {brief}=require('./ai-research')

const intersects=(a,b)=>[...a].some(term=>b.has(term))
const codeOf=c=>String(c.courseCode||c.code||c.id||'').trim().toUpperCase()
  .replace(/^([A-Z]{2,8})[ *-]?(\d{4}[A-Z]?)$/,'$1 $2')
function profile(state,lookup,lang){
  const view=require('./dashboard.cjs')(state)
  const {data,Core,registrationCourse,minorPlans}=view
  const rules=Core.parseRules(data.US.rules),courses=new Map(),loads=new Map()
  const summary=view.snapshot().find(s=>s.system==='US')
  const major=Object.hasOwn(require('./study-public.json').majors,state.major)?state.major:''
  const majorEn=require('../../assets/i18n-catalog-en').MAJOR_EN[major]||''
  const majorZh=major?Core.getMajor(major).name:''
  // registrationCourse without a term resolves the effective retake just as the
  // dashboard does. Count each course once, including standalone grade entries.
  const registered=new Set(Object.values(data.registrations||{}).flat())
  const ids=new Set([...Object.keys(data.US.records),...registered])
  for(const id of ids){
    const c=registrationCourse(id)
    if(!c||![1,2,3].includes(c.status))continue
    const code=codeOf(c),info=lookup(code)
    if(!info||!/^([A-Z]{2,8}) \d{4}[A-Z]?$/.test(code))continue
    const grade=String(c.letterGrade||c.grade||'').trim().toUpperCase()
    const passed=Core.courseResult(c,rules,c).earnsCredit
    const status=passed?'passed':c.status===1?'active':c.status===3?'planned':'review'
    const eligible=minimum=>passed&&Core.courseResult(c,rules,{...c,minimum}).requirementMet
    const safeGrade=/^(?:[A-F][+-]?|P|NP|I|W|100|\d{1,2}(?:\.\d+)?)$/.test(grade)?grade:''
    const row={code,credits:c.credits,status,scheduled:registered.has(id),grade:safeGrade,eligible,title:lang==='en'?info.en:info.cn,
      areas:topics(info.en+' '+info.cn)}
    if(!courses.has(code)||passed)courses.set(code,row)
  }
  for(const [key,ids] of Object.entries(data.registrations||{})){
    let total=0
    for(const id of new Set(ids)){
      const c=registrationCourse(id,key)
      if(!c){total=NaN;break}
      if(view.courseFlags(c).countsCredits!==false)total+=Number.isFinite(c.credits)?c.credits:NaN
    }
    loads.set(key,total)
  }
  // Restrict comparisons to coursework preceding that exact term. Retakes
  // and planned registrations are not evidence of a completed prerequisite.
  function forTerm(key){
    const {calendar,priorCourses,courseCode}=require('./plan-rules')
    const planner=require('../../assets/term-planner-store')
    if(!calendar.includes(key))return null
    const prior=priorCourses(data,key)
    for(const code of prior.passed)if(courses.get(code)?.status!=='passed')prior.passed.delete(code)
    const same=new Set((data.registrations?.[key]||[]).filter(id=>registrationCourse(id,key)?.status!==2)
      .map(id=>courseCode(data,id)))
    return {...prior,same,sections:planner.scheduledFor(data,key).flatMap(p=>p.sections)}
  }
  return {courses,loads,minorPlans,summary,majorEn,majorZh,forTerm,major:lang==='en'?majorEn:majorZh,
    college:major?Core.getMajor(major).college:'',
    current:Core.currentTermKey(data),year:data.enrollmentYear}
}

function preparation(program,evidence,student){
  const rows=[...student.courses.values()]
  const status=new Map(rows.map(c=>[c.code.replaceAll(' ',''),c.status]))
  const mapped=practicalCourses(program,{status,limit:24,sanitize:brief})
  const byCode=new Set((program?.candidates||[]).filter(c=>!/(?:未核实课号|未收录课号|待核实课号|unmatched|unresolved)/i.test(c.status))
    .map(c=>c.code))
  const groups=(evidence.courseGroups||[]).flatMap(({groups,list})=>groups.map((keys,i)=>{
    // Match all of the named subjects in a combined field without implying
    // that two separate introductory courses form one approved equivalent.
    const matches=keys.map(k=>rows.find(c=>c.status==='passed'&&c.areas.has(k))||
      rows.find(c=>['active','planned'].includes(c.status)&&c.areas.has(k)))
    return {label:list[i],courses:[...new Set(matches.filter(Boolean))],matched:keys.filter((_,j)=>matches[j]),
      missing:keys.filter((_,j)=>!matches[j]),pending:matches.some(c=>c&&c.status!=='passed')}
  }))
  const missingAreas=new Set(groups.flatMap(g=>g.missing))
  // A list of acceptable degree fields is not a list of prerequisite courses.
  const training=evidence.required.filter(s=>!/degree|honours?|学位|学士|专业背景|Relevant backgrounds/i.test(s)||/coursework|大量/.test(s))
  const priorities=topics([...training,...evidence.preferred].join(' '))
  const focus=topics([program?.name,...evidence.curriculum].join(' '))
  const related=adjacent(focus)
  const covered=new Set(rows.filter(c=>c.status!=='review').flatMap(c=>[...c.areas]))
  const relevance=(code,areas)=>{
    const newAreas=new Set([...areas].filter(t=>!covered.has(t)))
    if(intersects(missingAreas,newAreas))return 6
    if(intersects(priorities,newAreas))return 5
    if(intersects(focus,newAreas))return 4
    if(intersects(related,newAreas))return 3
    if(byCode.has(code))return areas.size&&!newAreas.size?1:2
    if(intersects(priorities,areas)||intersects(focus,areas)||intersects(related,areas))return 1
    return 0
  }
  const strength=c=>Number(byCode.has(c.code))*8+Number(intersects(priorities,c.areas))*4+
    Number(intersects(focus,c.areas))*2+Number(intersects(related,c.areas))
  const recorded=rows.filter(c=>relevance(c.code,c.areas)).sort((a,b)=>a.status==='passed'&&b.status==='passed'?
    strength(b)-strength(a):Number(b.status==='passed')-Number(a.status==='passed'))
  const next=mapped.filter(r=>!status.has(r.wkuCode.replaceAll(' ','')))
    .map(r=>({...r,areas:topics(r.wkuEn+' '+r.wkuCn)}))
    .map(r=>({...r,score:relevance(r.wkuCode,r.areas)})).sort((a,b)=>b.score-a.score)
  // A broad list of mappings alone cannot establish a deficiency. Anchor
  // the suggested skill to a requirement, curriculum or the target subject.
  const first=next[0]
  const missing=first&&[missingAreas,priorities,focus,related].flatMap(set=>
    [...first.areas].filter(t=>set.has(t)&&!covered.has(t)))[0]
  const gap=missing?{en:missing,zh:localized(missing)||first.wkuCn}:null
  return {recorded,next,groups,relevance,gap,focus}
}

// These are project suggestions, not claims about a program’s curriculum.
function project(prep,L,planning=false){
  const has=(...keys)=>keys.some(k=>prep.focus.has(k))
  if(planning&&has('finance','financial technology','accounting'))return L(
    '先用一份公开财报练习读入数据、处理缺失值和画图，再试着让程序自动更新下一季度的图表。',
    'Practice loading a public financial statement, handling missing data and plotting cash flows. Then automate the chart for the next quarter.')
  if(has('finance','financial technology','accounting'))return L(
    '试着写一段程序，从公开财报中提取净利润和经营现金流，算出两者的差额，再对照报表核验结果。',
    'Write a short program to extract net income and operating cash flow from public annual reports. Calculate the difference and check it against the original statements.')
  if(has('marketing','business analytics'))return L(
    '用公开销售数据比较两组顾客的复购率，说明样本量和促销活动怎样影响结论。',
    'Compare repeat purchases in two customer groups using public sales data. Explain how sample size and discounts affect your findings.')
  if(has('teaching','English','linguistics'))return L(
    '选一篇短文，为两种英语水平的学生各设计一节阅读课，说明如何检验理解程度。',
    'Design two lessons around the same short text, one for beginners and one for advanced readers. Show how you would assess comprehension.')
  if(has('urban planning','architecture','design'))return L(
    '选一个公共空间，画出改造前后的行人路线，说明如何改善通行和无障碍设施。',
    'Map the walking routes through a public space, then sketch a redesign and explain how it improves accessibility.')
  if(has('history'))return L(
    '选同一事件的两篇同期报道，标注不同之处，并用档案材料核对原因。',
    'Compare two contemporary accounts of an event and use archival material to explain where they disagree.')
  if(has('economics','business','management'))return L(
    '用公开数据比较两个城市的物价和工资涨幅，画出趋势，解释一个异常年份。',
    'Compare wage and price growth in two cities using public data. Chart the trends and explain one unusual year.')
  if(has('artificial intelligence','data science','machine learning','statistics','mathematics','data analytics'))return L(
    '用公开天气数据预测次日气温，将误差和直接沿用当天气温的结果比较。',
    'Predict tomorrow’s temperature from public weather data. Compare the error with simply using today’s temperature.')
  if(has('computer science','software engineering','programming'))return L(
    '用公开公交时刻表写一个换乘查询工具，再用末班车和跨天换乘测试它。',
    'Build a trip planner from public transit timetables. Test whether it handles the last bus and overnight transfers.')
  if(has('psychology','education','sociology'))return L(
    '选两篇对同一问题结论不同的研究。比较取样和测量方法，写出你会怎样改进研究设计。',
    'Pick two studies that disagree. Compare their samples and measures, then explain how you’d improve the design.')
  return L('选一个课程项目，换一组材料重做分析，写一页说明哪些结论改变了以及原因。',
    'Repeat a course project with a new set of sources and write one page on which conclusions changed and why.')
}
module.exports={profile,preparation,topics,project}
