'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const dashboard=require('../api/_lib/dashboard.cjs')
const planner=require('../assets/term-planner-store')
const {majors,grades}=require('../api/_lib/study-public.json')
const fall='0-秋季',spring='0-春季'
const blank=(major='accounting')=>({version:1,major,enrollmentYear:2026,currentTerm:fall,registrations:{},
  US:{records:{},rules:grades.US},China:{records:{},rules:grades.China}})
const record=(grade,extra={})=>({status:grade?2:0,grade,credit:0,confirmed:true,visits:0,minutes:0,
  requirement:'',notes:'',...extra})
function add(state,id,grade,term=fall,extra={}){
  ;(state.registrations[term]||=[]).push(id)
  state.US.records[id]=record(grade,{syncTerm:term,...extra})
}

test('各主修之间往返保留不同年级同号课、选修、同步来源与中方重修',()=>{
  const programs=Object.keys(majors)
  const terms=[fall,'0-冬季',spring,'0-夏季','1-冬季','2-春季','3-夏季']
  for(const major of programs){
    const state=blank(major)
    for(const [index,c] of dashboard(state).Core.plan.US.entries()){
      add(state,c.id,index%3?'A':'B',terms[index%terms.length],{notes:'Course '+index,
        ...(c.geGroup?{courseCode:'TST '+(1000+index),courseName:'Choice '+index,courseCredits:c.credits}:{})})
    }
    state.China.records.critical=record('B',{retakes:[{term:'2-冬季',grade:'A',credit:0}]})
    const {data,Core}=dashboard(state)
    const original=structuredClone(data)
    for(const other of programs){
      if(other===major)continue
      const next=Core.forMajor(data,other,'one')
      assert.equal(Object.keys(next.US.records).length,Object.keys(data.US.records).length)
      assert.deepEqual(Core.decode(JSON.stringify(next)),next)
      const third=programs.find(m=>m!==other&&m!==major)
      const back=Core.forMajor(Core.forMajor(next,third,'two'),major,'three')
      assert.deepEqual(back,{...original,majorChange:'three'})
    }
    assert.deepEqual(data,original)
  }
})

test('跨专业保留未关联成绩、选修草稿、备注、班级关联与重修，转回后恢复培养计划学分',()=>{
  const state=blank('finance'),slot='GE Humanities Elective'
  add(state,slot,'A',fall,{courseCode:'AH 1700',courseName:'Art',courseCredits:3})
  add(state,'ACCT 2200','C',fall,{retakes:[{term:spring,grade:'A',credit:0,syncTerm:spring}]})
  state.registrations[spring]=['ACCT 2200']
  state.US.records['FIN 3310']=record('',{notes:'Archived',unlinkedGrade:{grade:'D',credit:0}})
  state.US.records['Free Electives']=record('',{courseCode:'TST 1100',courseName:'Draft'})
  state.US.records['FIN 3311']=record('B',{standaloneGrade:true})
  planner.registerSection(state,{termCode:'2026FAW',courseCode:'AH 1700',sectionId:'H',credits:3,
    sectionNumber:'W01',title:'Art',meetings:[]},{course:{id:slot,system:'US'}})
  const before=dashboard(state)
  const changed=before.Core.forMajor(before.data,'accounting','one')
  assert.equal(planner.getActivePlan(changed,'2026FAW').sections[0].registrationId,'retained:finance:'+slot)
  assert.equal(changed.US.records['FIN 3310'].unlinkedGrade.grade,'D')
  const back=before.Core.forMajor(changed,'finance','two')
  assert.deepEqual(back,{...before.data,majorChange:'two'})
  assert.deepEqual(dashboard(back).snapshot(),before.snapshot())
})

test('旧备份中同一选修位置已有新旧选择，不论课号是否相同都不会覆盖历史',()=>{
  const slot='GE Humanities Elective'
  for(const previousCode of ['AH 1700','AH 1701']){
    const state=blank('finance')
    add(state,slot,'A',spring,{courseCode:'AH 1701',notes:'Current'})
    add(state,'retained:finance:'+slot,'B',fall,{courseCode:previousCode,notes:'Previous'})
    add(state,'retained:finance~1:'+slot,'C','1-秋季',{courseCode:'TST 1001',notes:'Older'})
    const {data,Core}=dashboard(state)
    assert.equal(data.US.records[slot].notes,'Current')
    assert.deepEqual(Object.values(data.US.records).map(r=>r.notes).sort(),['Current','Older','Previous'])
    const next=Core.forMajor(state,'accounting','one')
    const back=Core.forMajor(Core.decode(JSON.stringify(next)),'finance','two')
    assert.deepEqual(back,{...data,majorChange:'two'})
    assert.equal(back.US.records[back.registrations[fall][0]].grade,'B')
  }
})

test('同一位置的历史组合通识课不挤掉现有选修，三门成绩均保留在累计绩点中',()=>{
  const state=blank('finance'),slot='GE Humanities Elective'
  add(state,slot,'A',spring,{courseCode:'AH 1700',courseName:'Art'})
  for(const id of ['FREN 1101','FREN 1102'])add(state,'retained:finance:'+slot+'::'+id,'B')
  const view=dashboard(state)
  const current=view.Core.courseViews(view.data,'US').find(c=>c.id===slot)
  assert.equal(current.courseCode,'AH 1700')
  assert.deepEqual([view.snapshot()[0].completed,view.snapshot()[0].gpa],[9,3.33])
  const next=view.Core.forMajor(state,'accounting','one')
  const back=view.Core.forMajor(next,'finance','two')
  assert.deepEqual(back,{...view.data,majorChange:'two'})
})

test('相同课号以当前培养计划的最低等第为准，切回后仍能读取备份里的旧要求',()=>{
  const state=blank('finance')
  add(state,'ACCT 2200','C',fall,{requirement:'≥D'})
  const finance=dashboard(state)
  const accounting=dashboard(finance.Core.forMajor(finance.data,'accounting','one'))
  const view=accounting.Core.courseViews(accounting.data,'US').find(c=>c.id==='ACCT 2200')
  assert.equal(view.requirement,'≥B-')
  assert.equal(view.requirementMet,false)
  assert.equal(accounting.registrationCourse('ACCT 2200',fall).requirement,view.requirement)
  assert.equal(accounting.data.US.records['ACCT 2200'].requirement,'≥D')
  const back=dashboard(accounting.Core.forMajor(accounting.data,'finance','two'))
  assert.equal(back.registrationCourse('ACCT 2200',fall).requirement,'≥D')
})

test('毕业审核与课程页共享一份记录，区分获得学分、达到最低等第和计入绩点',async t=>{
  let state, reads=0
  t.mock.method(require('../api/_lib/supabase'),'supabaseRest',async()=>{
    reads++
    return {ok:true,json:async()=>[{state,revision:1}]}
  })
  const {executeTool}=require('../api/_lib/ai-tools')
  const auth={env:{},user:{id:'student-fixture'}}
  async function audit(){
    reads=0
    const {card}=await executeTool('run_graduation_audit',{},{auth,question:'请核对我的专业毕业进度和课程要求'})
    assert.equal(reads,1)
    assert.deepEqual([card.usSummary,card.cnSummary],dashboard(state).snapshot())
    for(const key of ['met','inProgress','unmet'])assert.equal(card[key].length,card[key+'Count'])
    return card
  }
  const empty=await executeTool('run_graduation_audit',{},{auth,question:'核对我的毕业进度'})
  assert.equal(empty.card,null)
  assert.match(empty.result.error,/学业记录/)
  for(const [major,definition] of Object.entries(majors)){
    state=blank(major)
    const courses=dashboard(state).Core.plan.US
    const required=courses.find(c=>c.code===c.id&&/^≥[BC]/.test(c.requirement))
    if(required)add(state,required.id,'D')
    const card=await audit()
    assert.equal(card.major,definition.name)
    assert.equal(card.usSummary.minimum,definition.minimum??null)
    assert.equal(card.metCount+card.inProgressCount+card.unmetCount,courses.length)
    if(required)assert.equal(card.metCount,0)
  }
  for(const grade of ['B-','C+','P','F','W','0']){
    state=blank()
    add(state,'ACCT 2200',grade)
    const view=dashboard(state)
    const course=view.registrationCourse('ACCT 2200',fall)
    assert.equal(course.requirement,'≥B-')
    const card=await audit()
    assert.equal(card.metCount,grade==='B-'?1:0)
    assert.equal(card.usSummary.completed,['B-','C+','P'].includes(grade)?3:0)
    assert.equal(card.usSummary.remaining,grade==='B-'?117:120)
    if(['C+','P'].includes(grade)){
      assert.match(card.unmet.find(c=>c.code==='ACCT 2200').note,/≥B-/)
      assert.equal(view.Core.courseResult(course,view.Core.parseRules(state.US.rules),course).needsRetake,true)
    }
  }
  state=blank()
  add(state,'ESL 0303','P')
  const esl=await audit()
  assert.deepEqual([esl.metCount,esl.usSummary.completed,esl.usSummary.gpa],[1,0,null])
  state=blank('finance')
  state.US.rules+='\nTR | - | 是'
  add(state,'ACCT 2200','TR')
  add(state,'ACCT 2210','P')
  const transfer=await audit()
  assert.deepEqual([transfer.metCount,transfer.usSummary.completed,transfer.usSummary.gpa],[2,6,null])
  state=blank()
  add(state,'major:1-春季:5::FREN 1101','P')
  add(state,'major:1-春季:5::FREN 1102','A')
  const pair=await audit()
  const unmet=pair.unmet.find(c=>c.code==='FREN 1101 / FREN 1102')
  assert.equal(unmet.selectionStatus,'pending')
  assert.match(unmet.note,/≥D/)
  assert.equal(pair.metCount,0)
  assert.equal(pair.usSummary.completed,6)
  assert.equal(pair.usSummary.gpa,4)
  for(const [first,second,term,status,hours] of [
    ['','',spring,'计划中',0],['','',fall,'在修',6],['A','',fall,'在修',3],
    ['A','F',spring,'未满足',0],['A','B',spring,'已修',0]
  ]){
    state=blank('finance')
    const slot='GE Humanities Elective'
    add(state,slot+'::FREN 1101',first,term)
    add(state,slot+'::FREN 1102',second,term)
    const view=dashboard(state)
    assert.equal(view.Core.courseViews(view.data,'US').find(c=>c.id===slot).statusText,status)
    const card=await audit()
    assert.equal(card.usSummary.inProgress,hours)
    assert.equal(card.inProgressCount,status==='在修'?1:0)
    if(status==='计划中')assert.equal(card.unmet.find(c=>c.code.includes('FREN 1101')).planned,true)
  }
  state=blank()
  state.China.records.critical=record('A')
  for(const [visits,minutes,completed,gpa] of [[11,1350,3,4],[12,1349,3,4],[12,1350,5,3.6]]){
    state.China.records.policy=record('B',{visits,minutes})
    const {cnSummary}=await audit()
    assert.deepEqual([cnSummary.completed,cnSummary.gpa],[completed,gpa])
  }
  state.China.records.society=record('F',{score:'0',letterGrade:'F',gradeMode:'score',
    retakes:[{term:spring,grade:'A',credit:0}]})
  const china=await audit()
  assert.deepEqual([china.cnSummary.gpa,china.cnSummary.completed,china.cnSummary.remaining],[3.75,8,16])
})
