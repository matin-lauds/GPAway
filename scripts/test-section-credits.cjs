'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const planner=require('../assets/term-planner-store')
const dashboard=require('../api/_lib/dashboard.cjs')
const {grades}=require('../api/_lib/study-public.json')
const {lookupCourseInfo:lookup}=require('../api/_lib/ai-tools')
const {creditHours}=require('../api/_lib/plan-rules')
const {plan,review}=require('../api/_lib/matins-schedule')
const {creditReply,scheduleProblem}=require('../api/_lib/matins-facts')

const fall='0-秋季',spring='0-春季',ped='PED 3000',phys='PHYS 4901'
const initial=['MATH 1010','MATH 1016','MATH 2110','MATH 2415','MATH 2416']
const blank=(registrations={})=>({version:1,major:'finance',enrollmentYear:2026,currentTerm:spring,registrations,
  US:{records:{},rules:grades.US},China:{records:{},rules:grades.China}})
const record=(grade,extra={})=>({status:grade?2:0,grade,credit:0,confirmed:true,visits:0,minutes:0,requirement:'',notes:'',...extra})
const known=code=>({id:code,code,system:'US',name:code,credits:lookup(code)?.credit})
const section=(courseCode,credits,extra={})=>({
  termCode:'2027SP',sectionId:'one',sectionNumber:'01',courseCode,title:courseCode,credits,
  available:10,meetings:[{days:[2],startMin:600,endMin:675}],...extra
})
const add=(data,sec,mode='keep')=>planner.registerSection(data,sec,{mode,course:known(sec.courseCode)})
const view=async(data,term=spring)=>(await plan(data,{mode:'view',term},lookup)).result
const search=rows=>async()=>({stale:false,totalPages:1,sections:rows})

test('a fixed class has one value in registration, the calendar and Matins even if the general catalog has a range',async()=>{
  const data=blank({[spring]:[...initial]})
  for(const code of [ped,phys]){
    assert.deepEqual(lookup(code).creditRange,{min:1,max:3})
    assert.equal(lookup(code).credit,null)
    assert.ok(!Number.isFinite(creditHours(data,code,lookup,spring)))
  }
  const sec=section(ped,3,{maxCredits:0})
  assert.equal(planner.creditRange(sec),null)
  add(data,sec)
  for(const state of [data,dashboard(data).data]){
    assert.equal(creditHours(state,ped,lookup,spring),3)
    assert.equal(dashboard(state).registrationCourse(ped,spring).credits,3)
    const result=await view(state)
    assert.equal(result.existing[0].credits,3)
    assert.deepEqual(result.workload,{credits:20,cap:19,needsApproval:true,markedApproved:false})
  }
})

test('the term limit includes ESL, ENG 1300 and the selected variable credit value',async()=>{
  const data=blank({[spring]:[...initial,'ESL 0303','ESL 0305']})
  add(data,section(phys,2))
  assert.equal(creditHours(data,'ESL 0303',lookup,spring),3)
  assert.equal(creditHours(data,'ENG 1300',lookup,spring),lookup('ENG 1300').credit)
  assert.deepEqual((await view(data)).workload,{credits:25,cap:19,needsApproval:true,markedApproved:false})
  const pending=blank({[spring]:[...initial]})
  const propose=()=>plan(pending,{mode:'plan',term:'2027SP',courses:['ESL 0303']},lookup,search([section('ESL 0303',3)]))
  await assert.rejects(propose,/20 学分.*19 学分.*Advisor/)
  pending.advisorApprovals={'2027SPW':20}
  const {card}=await propose()
  assert.equal(card.totalCredits,20)
})

test('an enrolled ESL section counts once and an optional Timeline plan is separate from enrollment',async()=>{
  const data=blank({[spring]:['CPS 1032','ECON 1021','ENG 1430','ESL 0403','ESL 0405']})
  add(data,section('ESL 0403',3,{pluginRegistered:true}))
  data.US.records['ESL 0403']=record('',{syncTerm:spring})
  const enrolled=await view(data)
  assert.equal(enrolled.workload.credits,18)
  assert.match(creditReply(enrolled,'en'),/18 credits.*1 more credit.*6 ESL credits/)
  add(data,section('HIST 1062',3,{sectionId:'history',pluginRegistered:false}))
  data.US.records['HIST 1062']=record('',{syncTerm:spring})
  const combined=await view(data)
  assert.equal(combined.workload.credits,21)
  assert.equal(combined.workload.needsApproval,true)
  assert.match(creditReply(combined,'zh'),/已登记 18 学分.*计划中.*3 学分.*21 学分.*19 学分/)
  assert.match(creditReply(combined,'en'),/18 registered credits.*3 planned credits.*21 credits.*19/)
})

test('the selected number is required, credit bounds survive favorite storage and a pending value is never counted',async()=>{
  const data=blank({[spring]:[...initial]})
  for(const [min,max] of [[1,3],[0.5,18],[0,0.75]]){
    const ranged=section(phys,min,{maxCredits:max})
    const saved=planner.sanitizeFavorites([ranged])[0]
    assert.deepEqual(planner.creditRange(saved),{min,max})
    assert.throws(()=>add(data,saved),/确认.*学分/)
    assert.deepEqual(data.registrations[spring],initial)
  }
  add(data,section(phys,undefined,{creditsPending:true}))
  const restored=dashboard(data)
  assert.ok(!Number.isFinite(restored.registrationCourse(phys,spring).credits))
  assert.ok(!Number.isFinite(creditHours(restored.data,phys,lookup,spring)))
  const result=await view(restored.data)
  assert.equal(result.existing[0].credits,null)
  assert.deepEqual(result.workload.pending,[phys])
  assert.equal(result.workload.credits,17)
  for(const lang of ['zh','zh-Hant','en']){
    const reply=creditReply(result,lang)
    assert.match(reply,/PHYS 4901/)
    assert.doesNotMatch(reply,/room for|还可以|還可以|NaN/)
  }
})

test('changing sections recomputes the credit cap, and earlier approval covers only the marked amount',async()=>{
  const data=blank({[spring]:[...initial]})
  add(data,section(phys,2.5))
  data.advisorApprovals={'2027SPW':19.5}
  assert.equal((await view(data)).workload.markedApproved,true)
  const next=section(phys,3.25,{sectionId:'two',sectionNumber:'02'})
  add(data,next,'replace')
  assert.deepEqual((await view(data)).workload,{credits:20.25,cap:19,needsApproval:true,markedApproved:false})
  assert.equal(dashboard(data).registrationCourse(phys,spring).credits,3.25)
  add(data,section(phys,2),'replace')
  assert.deepEqual((await view(data)).workload,{credits:19,cap:19,needsApproval:false,markedApproved:false})
  assert.equal(planner.scheduledCredits(data,phys,fall),undefined)
  planner.removeScheduledSection(data,'2027SP','one')
  assert.equal(planner.scheduledCredits(data,phys,spring),undefined)
  data.registrations[spring].push(phys)
  assert.ok(!Number.isFinite(dashboard(data).registrationCourse(phys,spring).credits))
})

test('graded attempts keep their own hours across terms, reload and clearing the calendar',async()=>{
  const state=blank()
  const first=section(phys,1.5,{termCode:'2026FA'})
  const retry=section(phys,2.75)
  add(state,first)
  state.US.records[phys]=record('F',{syncTerm:fall,retakes:[{term:spring,grade:'B',credit:0,syncTerm:spring}]})
  state.registrations[spring]=[phys]
  add(state,retry)
  for(const removed of [null,retry,first]){
    if(removed)planner.removeScheduledSection(state,removed.termCode,removed.sectionId)
    const details=dashboard(structuredClone(state))
    for(const [term,hours] of [[fall,1.5],[spring,2.75]]){
      assert.equal(details.registrationCourse(phys,term).credits,hours)
      assert.equal(creditHours(details.data,phys,lookup,term),hours)
      assert.equal((await view(details.data,term)).workload.credits,hours)
    }
    assert.equal(details.registrationCourse(phys).credits,2.75)
  }
})

test('a manually edited elective keeps its own credits when a class is attached',async()=>{
  const id='GE Humanities Elective'
  const state=blank({[spring]:[id]})
  state.US.records[id]=record('',{courseCode:phys,courseName:'Choice',courseCredits:2.5})
  add(state,section(phys,1.5))
  const restored=dashboard(state)
  assert.deepEqual(restored.data.registrations[spring],[id])
  assert.equal(restored.registrationCourse(id,spring).credits,2.5)
  assert.equal(creditHours(restored.data,id,lookup,spring),2.5)
  assert.equal((await view(restored.data)).workload.credits,2.5)
})

test('Matins previews use the proposed fixed class and send variable classes to the course picker',async()=>{
  const state=blank({[spring]:[ped]})
  const request={mode:'plan',term:'2027SP',courses:[ped]}
  const current=section(ped,3)
  const {card}=await plan(state,request,lookup,search([current]))
  assert.equal(card.totalCredits,3)
  const {change}=await review(state,card,['one'],lookup,search([current]))
  assert.equal(change.card.totalCredits,3)
  const variable=section(phys,1,{maxCredits:3})
  await assert.rejects(plan(state,{...request,courses:[phys]},lookup,search([variable])),error=>{
    for(const lang of ['zh','zh-Hant','en']){
      const reply=scheduleProblem({error:error.message},lang)
      assert.match(reply,/PHYS 4901/)
      assert.match(reply,/KeanWISE/)
      assert.doesNotMatch(reply,/余位|餘位|no confirmed seats/)
    }
    return true
  })
  assert.equal(state.termPlans,undefined)
})
