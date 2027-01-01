'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const planner=require('../assets/term-planner-store')
const dashboard=require('../api/_lib/dashboard.cjs')
const {grades}=require('../api/_lib/study-public.json')
const {creditHours}=require('../api/_lib/plan-rules')
const {plan}=require('../api/_lib/matins-schedule')

const fall='0-秋季', spring='0-春季', code='XYZ 3100'
const blank=()=>({version:1,major:'finance',enrollmentYear:2026,currentTerm:fall,registrations:{},
  US:{records:{},rules:grades.US},China:{records:{},rules:grades.China}})
const mark=(grade,syncTerm)=>({status:2,grade,credit:0,confirmed:true,visits:0,minutes:0,
  requirement:'',notes:'保留备注',syncTerm})
const section=(termCode,sectionNumber,credits,title,courseCode=code)=>({
  termCode,courseCode,sectionNumber,sectionId:termCode+'-'+sectionNumber,credits,title,meetings:[]
})
const first=section('2026FAW','W01',1,'Studio')
const second=section('2027SPW','W02',4,'Laboratory')
function retake(grade=''){
  const state=blank()
  planner.registerSection(state,first)
  state.US.records[code]={...mark('F',fall),retakes:[{term:spring,grade,credit:0,...(grade?{syncTerm:spring}:{})}]}
  state.registrations[spring]=[code]
  planner.registerSection(state,second)
  for(const [term,id,termCode] of [[fall,'ALT 1001',first.termCode],[spring,'ALT 1002',second.termCode]]){
    planner.registerSection(state,section(termCode,'W03',3,'Seminar',id))
    state.US.records[id]=mark('A',term)
  }
  return state
}

test('已注册未开课和计划中均可移除，按校区开课日保护在修，不能用旧状态清除',()=>{
  for (const [termCode,midnight] of [['2027SPW','2027-02-14T16:00Z'],['2027SP','2027-02-15T05:00Z']]) {
    const state=blank()
    state.currentTerm=1
    const {section:sec}=planner.registerSection(state,{...second,termCode,pluginRegistered:true,
      meetings:[{startDate:'2027-02-15',days:[1],startMin:720,endMin:780}]})
    const rec=state.US.records[code]={status:0,confirmed:true,syncTerm:spring}
    const opening=new Date(midnight),prior=new Date(+opening-1)
    assert.equal(planner.canRemovePlannedSection(state,sec,undefined,prior),true)
    assert.equal(planner.canRemovePlannedSection(state,sec,undefined,opening),false)
    sec.pluginRegistered=false
    assert.equal(planner.canRemovePlannedSection(state,sec,undefined,opening),true)
    sec.pluginRegistered=true
    sec.meetings=[]
    assert.equal(planner.canRemovePlannedSection(state,sec),false)
    sec.pluginNotStarted=true
    assert.equal(planner.canRemovePlannedSection(state,planner.sanitizeSection(sec)),true)
    rec.status=1
    assert.equal(planner.removePlannedSection(state,termCode,sec.sectionId),null)
    assert.equal(planner.getActivePlan(state,termCode).sections.length,1)
  }
})

test('清除尚未开始的重修只移除将来的那一次，已出分的原修和重修不可清除',()=>{
  for(const grade of ['','P']){
    const state=retake(grade)
    assert.equal(planner.removePlannedSection(state,first.termCode,first.sectionId),null)
    assert.equal(Boolean(planner.removePlannedSection(state,second.termCode,second.sectionId)),!grade)
    assert.equal(state.registrations[spring].includes(code),!!grade)
    assert.ok(state.registrations[fall].includes(code))
    assert.equal(state.US.records[code].grade,'F')
    assert.equal(state.US.records[code].retakes?.length||0,grade?1:0)
  }
})

test('同号多班只使用在册班级的元数据，跨校区移除和换班撤销保持一致',()=>{
  for(const campus of ['2027SPW','2027SP']){
    const state=blank(), remaining=section('2027SPW','W01',1,'Studio')
    const other=section(campus,'W02',4,'Lab')
    planner.registerSection(state,remaining)
    planner.registerSection(state,other)
    planner.removeScheduledSection(state,campus,other.sectionId)
    assert.deepEqual(state.registrations[spring],[code])
    assert.deepEqual(state.kwCourseMeta[code],planner.courseMetadata(code,remaining))
    planner.registerSection(state,second,{mode:'replace'})
    state.US.records[code]=mark('P',spring)
    const before=structuredClone(state)
    const removed=planner.detachCourse(state,spring,code)
    assert.deepEqual(removed.map(r=>r.section.sectionNumber),['W02'])
    planner.restoreSections(state,removed)
    assert.deepEqual(state,before)
  }
})

test('日历移除最后一个班级保留零分、P/F/W 和插件已同步成绩',()=>{
  for(const grade of ['0','P','F','W']){
    const state=blank()
    planner.registerSection(state,first)
    state.US.records[code]={...mark(grade,fall),...(grade==='0'?{gradeMode:'score',score:'0',letterGrade:'F'}:{})}
    const original=structuredClone(state)
    planner.removeScheduledSection(state,first.termCode,first.sectionId)
    assert.deepEqual(state.US,original.US)
    assert.deepEqual(state.registrations,original.registrations)
    assert.deepEqual(state.kwCourseMeta,original.kwCourseMeta)
    assert.equal(dashboard(state).registrationCourse(code,fall).credits,1)
  }
})

test('旧备份、跨学期清空、删除重修与撤销均保留原修和重修各自的学分',()=>{
  for(const grade of ['','W','B']){
    const source=retake(grade)
    delete source.kwCourseMeta[code].byTerm
    const state=dashboard(source).data
    for(const removed of [null,second,first]){
      if(removed) planner.removeScheduledSection(state,removed.termCode,removed.sectionId)
      const view=dashboard(state)
      assert.equal(view.registrationCourse(code,fall).name,'Studio')
      assert.equal(view.registrationCourse(code,fall).credits,1)
      assert.equal(view.registrationCourse(code,spring).credits,4)
      assert.equal(view.registrationCourse(code).credits,grade==='B'?4:1)
      assert.equal(view.snapshot()[0].gpa,grade==='B'?3.6:3.43)
    }
    const before=structuredClone(state)
    const removed=planner.detachCourse(state,spring,code)
    state.registrations[spring].shift()
    const attempt=state.US.records[code].retakes.pop()
    delete state.US.records[code].retakes
    assert.equal(dashboard(state).snapshot()[0].gpa,3.43)
    assert.equal(state.kwCourseMeta[code].credits,1)
    assert.equal(state.US.records[code].syncTerm,fall)
    const next=structuredClone(state)
    next.registrations[spring].unshift(code)
    planner.restoreSections(next,removed)
    next.US.records[code].retakes=[attempt]
    assert.deepEqual(next,before)
  }
})

test('撤销不覆盖删除后产生的新元数据，手填学分优先',()=>{
  const state=retake()
  const removed=planner.detachCourse(state,spring,code)
  state.kwCourseMeta[code].name='New title'
  planner.restoreSections(state,removed)
  assert.equal(state.kwCourseMeta[code].name,'New title')
  state.US.records[code].courseCredits=5
  assert.equal(creditHours(state,code,()=>null,spring),5)
})

test('重修预设选用新学分，清空预设后仍按原成绩和原学分计算',()=>{
  const view=dashboard(retake())
  const forecast=view.estimate('US',new Map())
  const row=forecast.rows.find(r=>r.course.id===code)
  assert.equal(row.course.grade,'F')
  assert.equal(row.course.credits,4)
  assert.equal(forecast.value,'3.43')
  const trial=view.estimate('US',new Map([[row.key,'B']]))
  assert.equal(trial.value,'3.60')
  assert.equal(Number(trial.value),dashboard(retake('B')).snapshot()[0].gpa)
  assert.equal(view.estimate('US',new Map()).value,'3.43')
})

test('多次重修按实际计绩的学期取学分，备份只保留有效的分学期元数据',()=>{
  const state=retake('B')
  const summer='0-夏季'
  const third=section('2027SUW','W05',2,'Workshop')
  state.registrations[summer]=[code]
  state.US.records[code].retakes.push({term:summer,grade:'W',credit:0,syncTerm:summer})
  planner.registerSection(state,third)
  for(const item of [first,second,third]) planner.removeScheduledSection(state,item.termCode,item.sectionId)
  const terms=state.kwCourseMeta[code].byTerm
  terms.invalid={name:'Unknown',credits:1}
  terms['1-秋季']={name:'Bad credits',credits:-1}
  terms[summer].notes='Only save name and credits'
  const view=dashboard(state)
  assert.deepEqual(Object.keys(view.data.kwCourseMeta[code].byTerm).sort(),[fall,spring,summer].sort())
  assert.deepEqual(view.data.kwCourseMeta[code].byTerm[summer],{name:'Workshop',credits:2})
  assert.equal(view.registrationCourse(code).credits,4)
  assert.equal(view.registrationCourse(code,summer).credits,2)
  assert.equal(view.snapshot()[0].gpa,3.6)
})

test('Matins 按学期核对课表，按概览选中的一次修读计算累计 GPA，不暴露内部统计',async t=>{
  const state=retake('B')
  t.mock.method(require('../api/_lib/supabase'),'supabaseRest',async()=>({ok:true,json:async()=>[{state}]}))
  const {executeTool,lookupCourseInfo}=require('../api/_lib/ai-tools')
  const context={auth:{env:{},user:{id:'fixture'}},question:'分析我自己的 GPA'}
  for(const [grade,gpa,credits] of [['B',3.6,10],['W',3.43,7],['',3.43,7]]){
    state.US.records[code].retakes[0].grade=grade
    const {result}=await executeTool('get_student_academic_profile',{},context)
    assert.deepEqual([result.usSummary.gpa,result.usSummary.gradedCredits],[gpa,credits])
    assert.equal(result.termGpas['2026 年秋季'],3)
    const {card}=await executeTool('calculate_gpa_scenarios',{},context)
    assert.deepEqual([card.currentGpa,card.gradedCredits],[gpa,credits])
    assert.doesNotMatch(JSON.stringify({result,card}),/gradeTotals|qualityPoints|byTerm/)
  }
  state.US.records[code].retakes[0].grade='B'
  state.US.rules=state.US.rules.replace('B | 3 | 是','B | 2.5 | 是')
  const scenario={scenarios:[{courses:[{grade:'A',credits:3}]},{courses:[{grade:'B',credits:3}]}]}
  const trial=await executeTool('calculate_gpa_scenarios',scenario,context)
  assert.equal(trial.card.currentGpa,3.4)
  assert.equal(trial.card.comparisons[0].projectedGpa,3.538)
  assert.equal(trial.card.comparisons[1].projectedGpa,3.192)
  assert.doesNotMatch(JSON.stringify(trial),/letters|qualityPoints|gradeTotals/)
  const extra={...section('2026FAW','W04',3,'Math','MATH 1010'),available:5,location:'Wenzhou',faculty:['Example'],
    meetings:[{days:[1],startMin:510,endMin:575,room:'A 102'}]}
  const {card}=await plan(state,{mode:'plan',term:'2026FAW',courses:[extra.courseCode]},lookupCourseInfo,
    async()=>({stale:false,totalPages:1,sections:[extra]}))
  assert.equal(card.totalCredits,7)
})
