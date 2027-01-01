'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {open}=require('./support/matins-advising.cjs')
const {grades}=require('../api/_lib/study-public.json')

const priority='Using my degree requirements, which courses should I prioritize in Summer and Fall 2027?'
const longPlan='Turn these recommendations into my roadmap from now until graduation. Include coursework, technical skills, internships and preparation for my application.'

test('a two-term priority question uses degree gaps, both terms and the previous eligibility target',async t=>{
  const {ask,publicQueries}=await open(t)
  await ask('Am I eligible to take FIN 3311? If not, what should I take first?')
  const priorities=require('../api/_lib/matins-degree-priorities')
  const answer=priorities.answer
  let plan
  t.mock.method(priorities,'answer',async options=>{
    const result=await answer(options)
    plan=result?.evidence?.academicPlan
    return result
  })
  const {text}=await ask(priority)
  assert.equal(plan.target.course,'FIN 3311')
  assert.equal(plan.target.plannedEarlier,'FIN 3310')
  assert.deepEqual(plan.target.requiredBefore,[{code:'ACCT 2200',status:'passed'}])
  assert.deepEqual(plan.terms.map(x=>x.cap),[7,19])
  assert.ok(plan.terms.every(t=>t.projectedCredits<=t.cap&&t.alternatives.length))
  assert.doesNotMatch(JSON.stringify(plan),/fixture|private|notes|section|session|user|token|email|identifier/i)
  assert.match(text,/Summer 2027[\s\S]+Fall 2027/)
  assert.match(text,/FIN 3310.*FIN 3311/)
  assert.match(text,/Finance/)
  assert.match(text,/7.credit|7 credits/)
  assert.match(text,/19.credit|19 credits/)
  assert.doesNotMatch(text,/opening|[一-龥]|fixture-private-note|have to take FIN 3310 again/)
  const lookups=publicQueries
  assert.ok(lookups.length&&lookups.every(x=>x.course==='FIN 3311'&&!x.sectionNumber))
  assert.doesNotMatch(JSON.stringify(lookups),/student|grade|user_id|private|GPA|history|degree requirements/i)
})

test('a full short term gets no add and a retake outranks new classes in a different major',async t=>{
  const row=(grade)=>({grade,status:2,confirmed:true,credit:0,requirement:'',notes:'',minutes:0,visits:0})
  const state={version:1,enrollmentYear:2026,currentTerm:'0-春季',major:'computer-science',
    registrations:{'0-秋季':['CPS 1231','GE 1000'],'0-夏季':['MATH 2415','COMM 1402']},
    China:{records:{},rules:grades.China},US:{records:{'CPS 1231':row('F'),'GE 1000':row('A')},rules:grades.US}}
  const {ask,publicQueries}=await open(t,{student:{state,sections:[]}})
  const {text}=await ask('Which classes should I prioritize for my degree in Summer 2027 and Fall 2027?')
  assert.match(text,/Computer Science/)
  assert.match(text,/Summer 2027.*7.*(?:limit|full|cap)/i)
  assert.match(text,/Fall 2027.*(?:retak|repeat).*CPS 1231/i)
  assert.doesNotMatch(text,/GE 1000|FIN 3311/)
  assert.equal(publicQueries.some(q=>q.term==='2027SUW'),false)
})

test('application planning spans the signed-in student’s remaining terms and retains the program goal',async t=>{
  const {ask}=await open(t)
  await ask('Check the official website and identify gaps in my background for the Master of Science in Financial Technology at the University of Vale.')
  await ask('Would a Mathematics or Computer Science minor better prepare me for UOV? Compare their requirements and additional credits.')
  const {text}=await ask(longPlan)
  assert.match(text,/University of Vale/)
  assert.match(text,/Spring 2027[\s\S]*Spring 2029/)
  assert.match(text,/FIN 3310/)
  assert.match(text,/Computer Science.*24 credits.*at most 20 credits.*CPS 1231.*CPS 2231/)
  assert.match(text,/113 credits against 109 available.*4 credits over/)
  assert.match(text,/cap of 19.*over[\s\S]*advisor approval/i)
  assert.match(text,/MATH 2415 can count before adding MATH 2400/)
  assert.doesNotMatch(text,/Fall 2026|section|instructor/i)
  for(const [,season,hours] of text.matchAll(/(Summer|Winter|Fall|Spring) \d{4} · (\d+) credits/g))
    assert.ok(Number(hours)<=({Summer:7,Winter:4,Fall:19,Spring:19})[season])
  assert.match(text,/internship/i)
  assert.match(text,/Python|SQL/)
  assert.match(text,/transcript|references/i)
  assert.doesNotMatch(text,/fixture-private-note|guaranteed admission|[一-龥]/i)
})

test('roadmap evidence projects only plan facts and uses program mappings to break course ties',async t=>{
  const {state}=await open(t)
  const {profile,preparation}=require('../api/_lib/matins-graduate-profile')
  const {lookupCourseInfo:lookup}=require('../api/_lib/ai-tools')
  const student=profile(state,lookup,'en')
  const candidates=['CPS 1231','CPS 2231','FIN 3311'].map(code=>{
    const {cn,en,credit}=lookup(code)
    return {code,cn,en,credits:credit,status:'published'}
  })
  const prep=preparation({name:'Financial Technology',candidates},{required:[],preferred:[],curriculum:[]},student)
  const evidence={}
  await require('../api/_lib/matins-graduate-roadmap').roadmap({
    question:longPlan,history:[{role:'user',content:'Which minor fits me better, Mathematics or Computer Science?'}],
    student,state,prep,lookup,lang:'en',L:(zh,en)=>en,offline:true,evidence
  })
  const plan=evidence.academicPlan
  assert.equal(plan.minor.subject,'Computer Science')
  const load=plan.workload
  assert.equal(load.minorIntent,'optional')
  assert.equal(load.savedCredits,16)
  assert.equal(load.bookedDegreeCredits,12)
  assert.equal(load.degreeCreditsToPlace,73)
  assert.equal(load.fullCredits,113)
  assert.equal(load.shortfall,4)
  assert.equal(load.shortfallWithExtraTerms,0)
  assert.ok(load.overloads.length)
  for(const item of load.overloads){
    assert.equal(item.excess,item.projectedCredits-item.cap)
    assert.ok(item.advisorApprovalRequired)
  }
  assert.ok(plan.minor.mappedCore.includes('CPS 1231'))
  assert.ok(plan.requirements.some(r=>r.code==='FIN 3311'&&r.mapped))
  assert.ok(plan.terms.some(term=>term.extra?.code==='CPS 1231'))
  assert.ok(plan.terms.every(term=>term.projectedCredits<=term.cap))
  assert.doesNotMatch(JSON.stringify(plan),/fixture|private|notes|session|email|user_id|sectionId|Which minor/)
  const {priorities}=require('../api/_lib/matins-degree-priorities')
  const term={key:'2-秋季',room:3,codes:[]}
  const rows=['A','B'].map((name,i)=>({code:'TEST '+(2000+i),credits:3,due:term.key,mapping:i}))
  assert.equal(priorities(rows,term,new Set())[0].code,'TEST 2001')
  rows[0].retake=true
  assert.equal(priorities(rows,term,new Set())[0].code,'TEST 2000')
})

test('a roadmap follows only the preceding positive comparison choice and rebuilds costs from the account',async t=>{
  const {state}=await open(t)
  const {profile,preparation}=require('../api/_lib/matins-graduate-profile')
  const {lookupCourseInfo:lookup}=require('../api/_lib/ai-tools')
  const {roadmap}=require('../api/_lib/matins-graduate-roadmap')
  const student=profile(state,lookup,'en')
  const prep=preparation({name:'Financial Technology',candidates:[]},{required:[],preferred:[],curriculum:[]},student)
  const comparison={role:'user',content:'Would a Mathematics or Computer Science minor better prepare me for my application? Compare their requirements and additional credits.'}
  const reply={role:'assistant',content:"**I'd choose Mathematics and add a programming course.** Private-example: you need 999 credits. Choose Computer Science if you want to develop software."}
  async function plan(question=longPlan,history=[comparison,reply]){
    const evidence={}
    const text=await roadmap({question,history,state,student,prep,lookup,lang:'en',L:(zh,en)=>en,offline:true,evidence})
    assert.doesNotMatch(text+JSON.stringify(evidence),/Private-example|develop software|999 credits/)
    assert.doesNotMatch(text,/[一-龥]/)
    return {...evidence.academicPlan,text}
  }
  const {minor,workload,text}=await plan()
  assert.equal(minor.subject,'Mathematics')
  assert.equal(minor.remainingToday,16)
  assert.equal(minor.additionalCredits,12)
  assert.deepEqual(minor.pendingCourses,['MATH 2416'])
  assert.equal(minor.ifOverlapApproved,9)
  assert.deepEqual(minor.overlapCourses,['MATH 2400'])
  assert.equal(workload.fullCredits,101)
  assert.equal(workload.minorIntent,'optional')
  assert.match(text,/16 credits.*MATH 2416.*12 credits/)
  assert.match(text,/MATH 2400.*9 credits/)
  assert.equal(workload.unassignedCredits,0)
  assert.equal(workload.overloads.length,0)
  const electives=workload.moves.filter(m=>m.course.startsWith('MATH '))
  assert.equal(electives.length,4)
  assert.ok(electives.every(m=>m.term!=='Spring 2027'&&m.projectedCredits<=({Summer:7,Spring:19,Fall:19})[m.term.split(' ')[0]]))
  assert.ok(electives.slice(-2).every(m=>/^MATH [3-9]/.test(m.course)))
  const overridden=await plan(longPlan+' Use Computer Science instead.')
  assert.equal(overridden.minor.subject,'Computer Science')
  assert.equal(overridden.workload.minorIntent,'requested')
  assert.equal((await plan(longPlan+' Include the recommended minor.')).workload.minorIntent,'requested')
  assert.equal((await plan(longPlan+' Do not choose Computer Science.')).minor.subject,'Mathematics')
  assert.equal((await plan(longPlan+' Skip the minor.')).minor,undefined)
  assert.equal((await plan(longPlan,[comparison,{role:'assistant',content:'I would not recommend Mathematics. Computer Science is another option.'}])).minor.subject,'Computer Science')
  assert.equal((await plan(longPlan,[comparison,{role:'assistant',content:'I recommend Economics.'}])).minor.subject,'Computer Science')
  assert.equal((await plan(longPlan,[comparison,{role:'assistant',content:'**Choose Mathematics and learn Python.** I would choose Computer Science instead if you want software.'}])).minor.subject,'Mathematics')
  assert.equal((await plan(longPlan,[comparison,{role:'assistant',content:'我建议辅修 **数学**。'}])).minor.subject,'Mathematics')
})

test('the full four-year load counts ESL once, fills a lighter term before requesting an overload and records existing approval',()=>{
  const {workload}=require('../api/_lib/matins-graduate-roadmap')
  const options={terms:[
    {key:'3-秋季',cap:19,credits:16,eslCredits:3,picks:[],approved:0},
    {key:'3-春季',cap:19,credits:17,picks:[],approved:0}
  ],extraTerms:[],year:2025,booked:30,needs:0,choice:{cost:6,slotSize:3},requested:true,
    additions:[{code:'TEST 3001',credits:3},{code:'TEST 4001',credits:3}],remaining:[],slots:[],additional:0,L:(zh,en)=>en}
  const load=workload(options)
  assert.equal(load.minorIntent,'requested')
  assert.equal(load.eslCredits,3)
  assert.equal(load.fullCredits,39)
  assert.equal(load.shortfall,1)
  assert.equal(load.shortfallWithExtraTerms,1)
  assert.deepEqual(load.moves,[{term:'Fall 2028',course:'TEST 3001',credits:3,projectedCredits:19}])
  assert.deepEqual(load.overloads,[{term:'Spring 2029',course:'TEST 4001',projectedCredits:20,cap:19,excess:1,advisorApprovalRequired:true}])
  options.terms[1].approved=20
  assert.equal(workload(options).overloads[0].advisorApprovalRequired,false)
})
