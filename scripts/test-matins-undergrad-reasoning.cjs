'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const planner=require('../assets/term-planner-store')
const {grades}=require('../api/_lib/study-public.json')
const {open}=require('./support/matins-advising.cjs')

function observe(t){
  const academic=require('../api/_lib/matins-academic-advice')
  const answer=academic.answer
  let result
  t.mock.method(academic,'answer',async args=>(result=await answer(args)))
  return ()=>{
    assert.ok(result?.evidence)
    assert.equal(result.card?.evidence,undefined)
    assert.doesNotMatch(JSON.stringify(result.evidence),/KeanWISE|20\d\d(?:WI|FA|SP|SU)W?\b|\bW[A-Z]*\d{2}\b/)
    assert.doesNotMatch(JSON.stringify(result.evidence),/fixture-private-note|example\.invalid|https?:|"(?:id|name|notes|gradeParts|sectionId|reply|userId)"/i)
    return result.evidence
  }
}

test('a conversational check-in leads into a credit and prerequisite decision in the same term',async t=>{
  const evidence=observe(t)
  const {ask,publicQueries}=await open(t)
  const audit=await ask('How am I doing academically so far?')
  assert.equal(audit.cards[0].type,'graduation_audit')
  assert.match(audit.text,/3\.95.*39 graded credits.*45 credits/)
  assert.match(audit.text,/minimum.*2\.30|2\.30.*minimum/)
  assert.match(audit.text,/Fall 2026/)
  assert.equal(evidence().US.gradedCredits,39)
  assert.equal(evidence().US.remainingCredits,85)
  assert.ok(evidence().remainingCourses.includes('FIN 3311'))
  assert.equal(evidence().recentTerms.at(-1).gpa,3.94)
  assert.equal(evidence().recentTerms.at(-1).term,'Fall 2026')
  assert.equal(audit.evidence,undefined)
  const load=await ask('Can I take one more 3-credit class in Spring 2027 without exceeding my credit limit?')
  assert.match(load.text,/Yes.*16.*19 credits.*limit/)
  assert.equal(evidence().afterAdding,19)
  assert.equal(evidence().term,'Spring 2027')
  const next=await ask('Am I eligible to take FIN 3311? If not, what do I need to take first?')
  assert.match(next.text,/FIN 3310.*Spring 2027.*pass.*FIN 3311.*same term/)
  assert.match(next.text,/ACCT 2200 \(A-\)/)
  assert.deepEqual(evidence().prerequisites,['ACCT 2200','FIN 3310'])
  assert.equal(evidence().term,'Spring 2027')
  assert.doesNotMatch(JSON.stringify([next.steps,next.sources,next.text]),/W03|KeanWISE|2027SPW|\p{Script=Han}/iu)
  assert.deepEqual(evidence().courses.map(c=>c.status),['passed','sameTerm'])
  assert.ok(publicQueries.some(q=>q.course==='FIN 3311'&&q.term==='2027SPW'&&q.sectionNumber==='W03'))
  assert.doesNotMatch(next.text,/Fall 2026/)
  const unrelated=await ask('How is my academic performance so far?')
  assert.equal(unrelated.cards[0].type,'graduation_audit')
  const standalone=await ask('Do I qualify for FIN 3310?')
  assert.match(standalone.text,/ACCT 2200 \(A-\)/)
  assert.doesNotMatch(standalone.text,/Spring 2027|no Fall 2026 section/)
})

function student(registeredWinter=true){
  const currentTerm='0-秋季'
  const state={version:1,major:'finance',enrollmentYear:2026,currentTerm,US:{rules:grades.US,records:{}},
    China:{rules:grades.China,records:{}},registrations:{[currentTerm]:['MATH 2400','GE 1000','ENG 1300']}}
  for(const code of state.registrations[currentTerm]){
    state.US.records[code]={status:2,confirmed:true,grade:code==='ENG 1300'?'P':'A',credit:0,requirement:'',notes:'',minutes:0,visits:0}
  }
  const sections=[]
  function add(courseCode,credits,termCode,registered=true){
    const section={termCode,sectionId:String(800+sections.length),courseCode,sectionNumber:'W02',credits,pluginRegistered:registered,meetings:[]}
    planner.registerSection(state,section)
    state.US.records[courseCode]={status:0,confirmed:true,grade:'',syncTerm:planner.resolveTermKey(state,termCode),
      credit:0,requirement:'',notes:'',minutes:0,visits:0}
    sections.push(section)
  }
  add('MATH 2415',4,'2027WIW',registeredWinter)
  for(const code of ['CPS 1032','ECON 1021','ENG 1430','ESL 0403','ESL 0405','HIST 1062'])add(code,code==='ENG 1430'?6:3,'2027SPW',code!=='HIST 1062')
  return {state,sections}
}
test('a pending winter grade changes the required spring average without counting an unregistered plan',async t=>{
  const evidence=observe(t)
  const {ask}=await open(t,{student:student()})
  const {cards:[goal],text}=await ask('What grades would keep my cumulative GPA at 3.9 or above in Spring 2027?')
  assert.deepEqual([goal.gradedCredits,goal.plannedCredits,goal.requiredAvg],[4,16,3.875])
  assert.match(text,/MATH 2415.*4 credits in Winter 2027/)
  assert.match(text,/A.*3\.834/)
  assert.match(text,/A-.*3\.934/)
  assert.match(text,/ESL 0403.*ESL 0405/)
  assert.match(text,/HIST 1062.*planned|planned.*HIST 1062/i)
  assert.match(text,/CPS 1032/)
  assert.equal(evidence().targetTermCredits,12)
  assert.equal(evidence().term,'Spring 2027')
  assert.equal(evidence().pointsNeeded,62)
  assert.equal(evidence().scenarios[0].requiredAvg,3.834)
  assert.equal(evidence().example.projectedGpa,3.91)
  assert.deepEqual(evidence().plannedOnly,['HIST 1062'])
  const load=await ask('Could I take one additional 3-credit elective in Spring 2027 without going over my cap?')
  assert.match(load.text,/18 to \*\*21 credits.*2 credits over.*19.*approval.*6 ESL credits/)
  assert.match(load.text,/HIST 1062/)
  assert.match(load.text,/at most 1 credit/)
  const facts=evidence()
  assert.deepEqual([facts.registeredCredits,facts.eslCredits,facts.plannedCredits,facts.cap,facts.afterAdding],[18,6,3,19,21])
  assert.deepEqual(facts.plannedOnly,['HIST 1062'])
  assert.ok(facts.registered.includes('ESL 0405'))
})

test('a planned but unregistered winter section and pass-only courses cannot alter the needed average',async t=>{
  const {ask}=await open(t,{student:student(false)})
  const {cards:[goal],text}=await ask('I need a cumulative GPA of at least 3.9. What should I aim for in Spring 2027?')
  assert.deepEqual([goal.gradedCredits,goal.plannedCredits,goal.requiredAvg],[4,12,3.867])
  assert.match(text,/46\.4.*12|12.*46\.4/)
  assert.doesNotMatch(text,/MATH 2415/)
})

test('a sequencing question checks a missing course’s own prerequisites without borrowing a section or a stale rule',async t=>{
  const {ask}=await open(t,{student:student()})
  const {facts}=require('./support/test-kw-requisites.cjs')
  const queries=[]
  let stale=false
  t.mock.method(require('../api/_lib/keanwise-catalog'),'getRequisites',async query=>{
    queries.push(query)
    if(query.course==='MGS 3520')return facts(query,['MGS*2150'])
    if(query.course==='MGS 2150')return facts(query,['MATH*2400','ECON*1020'],{stale})
    return facts(query)
  })
  const question='Am I eligible for MGS 3520? Which course should I take first?'
  const first=await ask(question)
  assert.match(first.text,/ECON 1020.*before.*MGS 2150/)
  assert.doesNotMatch(first.text,/MATH 2400/)
  assert.deepEqual(queries,[{course:'MGS 3520'},{course:'MGS 2150'}])
  stale=true
  const second=await ask(question)
  assert.match(second.text,/MGS 2150/)
  assert.doesNotMatch(second.text,/ECON 1020/)
})

test('the source appears only when requested and a conditional note cannot leak another language',async t=>{
  const {ask}=await open(t)
  const {facts}=require('./support/test-kw-requisites.cjs')
  const catalog=require('../api/_lib/keanwise-catalog')
  const query='Can I take MGS 3520 in Spring 2027?'
  t.mock.method(catalog,'getRequisites',async q=>facts(q,['MGS*2150 或获得学院批准']))
  const {text}=await ask(query)
  assert.match(text,/MGS 2150.*A/)
  assert.match(text,/advisor/i)
  assert.doesNotMatch(text,/\p{Script=Han}|KeanWISE|you qualify|you meet/iu)
  const source=await ask(query+' Cite the official source.')
  assert.match(source.text,/KeanWISE/)
})
