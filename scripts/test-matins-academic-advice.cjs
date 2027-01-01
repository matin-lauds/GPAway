'use strict'
const {test,mock,after}=require('node:test')
const assert=require('node:assert/strict')
const {grades}=require('../api/_lib/study-public.json')
const planner=require('../assets/term-planner-store')
const catalog=require('../api/_lib/keanwise-catalog')
const {facts,item}=require('./support/test-kw-requisites.cjs')
const auth={user:{id:'academic-fixture'},env:{}}
const fall='0-秋季',spring='0-春季'
const record=(grade,extra={})=>({grade,status:grade?2:1,confirmed:true,credit:0,minutes:0,visits:0,notes:'',requirement:'',...extra})
function student(courses=[],done={'ACCT 2200':'A','ECON 1021':'A-'}) {
  return {version:1,major:'accounting',enrollmentYear:2028,currentTerm:fall,
    registrations:{[fall]:Object.keys(done),[spring]:courses},
    US:{rules:grades.US,records:Object.fromEntries(Object.entries(done).map(([code,g])=>[code,record(g)]))},
    China:{records:{critical:record('C')},rules:grades.China}}
}
let state,reads
mock.method(require('../api/_lib/supabase'),'supabaseRest',async(env,path,options)=>{
  assert.equal(env,auth.env)
  assert.match(path,/^\/rest\/v1\/gpaway_account_state\?.*user_id=eq\.academic-fixture&/)
  assert.equal(options.method,undefined)
  reads++
  return {ok:true,json:async()=>state?[{state,revision:1}]:[]}
})
mock.method(global,'fetch',async()=>assert.fail('Unexpected external request'))
after(()=>mock.restoreAll())
const {executeTool,getRawAccountState,lookupCourseInfo}=require('../api/_lib/ai-tools')
const {kind,answer}=require('../api/_lib/matins-academic-advice')
async function ask(question,account,options={}) {
  reads=0
  state=structuredClone(account)
  const result=await answer({question,auth,lang:'en',executeTool,getRawAccountState,lookupCourseInfo,...options})
  assert.equal(reads,1,question)
  assert.deepEqual(state,account)
  assert.ok(result.reply,question)
  if(!options.lang)assert.doesNotMatch(result.reply,/\p{Script=Han}/u)
  return result
}

test('advising is distinct from planning, admissions and public queries',async()=>{
  for(const [type,samples] of Object.entries({
    progress:['Review my degree progress, completed credits and GPA. Which requirements are outstanding?',
      'How close am I to finishing my degree? Include my GPA and earned credits.',
      'How far along am I toward my degree? Which required courses do I still owe?',
      '请按我的记录分析学业进度、已修学分和毕业要求。','我還差哪些畢業要求？'],
    eligibility:['Do I qualify for ACCT 2210 next term?', 'Can I take BIO 2400 in Spring 2029? Check my prerequisites.',
      '我可以選 CPS*2231*W02 嗎？','我还差哪些先修课才能上 FIN 3310？'],
    load:['Could I add an extra 4-credit class in Summer 2029, or would that exceed my credit limit?',
      '下学期我还能加一门三学分的课吗？','我可以多修 2 學分嗎？'],
    target:['What marks would I need to keep my cumulative GPA at 3.75 in Fall 2029?',
      'My goal GPA is 3.64. Can you give me a grade mix for next term?','我的目標績點是 3.8，要拿哪些成績？',
      '要把累计 GPA 提高到 3.8，我下学期要拿什么成绩？','我下學期要拿多少分才能維持 3.7 的 GPA？']
  }))for(const q of samples)assert.equal(kind(q),type,q)
  for(const question of ['What are the prerequisites for ACCT 2210?', 'What is the credit cap in spring?',
    'Which university has a minimum GPA of 3.2?', 'Who teaches my CHEM 1083 lab?',
    'Add a 4-credit elective to my plan.', 'How can I optimize my schedule without changing total credits?',
    'How do I calculate cumulative GPA?', 'What would my GPA be if I earned a B in a 3-credit course?',
    'Please extract the grades on my transcript.', '不要查我的记录，只讲毕业要求。','帮我排下学期的课表。',
    '查我上学期的 MATH 1010 成绩','如果我重修 ECON 1020 能拿 A- 会怎样？','我上周换 ART 1110 成功了吗？',
    '帮我选 ENG 1430 的下午班，避开周二','Can I switch my MATH 1010 section?']){
    assert.equal(kind(question),'',question)
    assert.equal(await answer({question,auth,getRawAccountState:()=>assert.fail('Unexpected account read')}),null)
  }
})

test('US and China progress distinguish earned credits from a grade below the major minimum',async()=>{
  const account=student(['ACCT 2210'],{'ACCT 2200':'C+','MATH 1010':'A','ENG 1300':'P'})
  const {card,reply}=await ask('Review my academic progress, GPA and credits left for my degree.',account)
  assert.equal(card.type,'graduation_audit')
  for(const text of ['3.15','12 credits','120','2.00','ACCT 2210'])assert.ok(reply.includes(text),reply)
  assert.match(reply,/ACCT 2200.*B-/)
  assert.match(reply,/Humanities/)
  assert.match(reply,/Social Science/)
  assert.match(reply,/Laboratory Science/)
  const zh=await ask('按照我的档案分析毕业进度、绩点和学分。',account,{lang:'zh'})
  assert.match(zh.reply,/美方.*3\.15/)
  assert.match(zh.reply,/中方.*2\.00/)
  const empty=await ask('Check my degree progress, GPA and remaining requirements.',null)
  assert.doesNotMatch(empty.reply,/0\.00|120 credits/)
})

test('a degree audit keeps current, scheduled and planned work separate and prioritizes a failed requirement',async()=>{
  const account=student(['ACCT 2210'],{'ACCT 2200':'F','ENG 1300':''})
  account.China.records={}
  planner.registerSection(account,{termCode:'2029SPW',courseCode:'MGS 2030',sectionId:'333',
    sectionNumber:'W01',credits:3,faculty:['TBA'],meetings:[]})
  const {reply}=await ask('What does my degree audit say about my progress?',account)
  assert.match(reply,/taking ENG 1300/i)
  assert.match(reply,/Spring 2029 schedule.*3 credits.*MGS 2030/i)
  assert.match(reply,/planned ACCT 2210.*without choosing sections/i)
  assert.match(reply,/retaking.*ACCT 2200/i)
  assert.doesNotMatch(reply,/ESL 0|Chinese GPA/)
})

test('ESL uses registration capacity but does not increase degree credits or either GPA denominator',async()=>{
  const account=student(['CPS 1032','ECON 1021','ENG 1430','ESL 0403','ESL 0405'],
    {'ENG 1300':'P','ESL 0303':'P','ESL 0305':'P','GE 1000':'A','MATH 2400':'A'})
  account.enrollmentYear=2026
  account.major='finance'
  const {reply}=await ask('Can I add another 3-credit course to my Spring 2027 schedule? Check my credit limit and advise me on what to do.',account)
  assert.match(reply,/18 to \*\*21 credits.*2 credits over.*19.*approval.*6 ESL credits/)
  const audit=await ask('Review my academic progress, GPA and credits left for my degree.',account)
  assert.deepEqual([audit.card.usSummary.completed,audit.card.gradedCredits.US,audit.card.usSummary.gpa],[10,4,4])
  const {card}=await ask('What grades do I need in Spring 2027 to maintain a cumulative GPA of at least 3.9?',account)
  assert.deepEqual([card.gradedCredits,card.plannedCredits],[4,12])
  const {loads}=require('../api/_lib/matins-graduate-profile').profile(account,lookupCourseInfo,'en')
  assert.deepEqual([loads.get(fall),loads.get(spring)],[16,18])
  const code='HIST 1062'
  planner.registerSection(account,{termCode:'2027SPW',sectionId:'history',courseCode:code,
    sectionNumber:'WHS01',title:'History',credits:3,pluginRegistered:false,meetings:[]})
  account.US.records[code]=record('',{status:0,syncTerm:spring})
  const selected=await ask('Can I add HIST 1062 as a 3-credit class in Spring 2027? Check my credit limit.',account)
  assert.match(selected.reply,/18 to \*\*21 credits.*already planned/)
  assert.doesNotMatch(selected.reply,/24 credits/)
})

test('load counts registrations once, including unassigned courses, and compares the new total to recorded approval',async()=>{
  const account=student(['CPS 1231','ACCT 2210','ENG 1300','MATH 1010','MATH 1010'])
  const q='Can I add an extra 4-credit course in Spring 2029? Check the credit cap.'
  const {reply}=await ask(q,account,{browsingTerm:'2028FAW'})
  for(const n of ['Spring 2029','16','19','20'])assert.ok(reply.includes(n),reply)
  assert.match(reply,/approval/i)
  assert.match(reply,/at most 3 credits/)
  account.advisorApprovals={'2029SPW':20}
  assert.match((await ask(q,account)).reply,/marked|recorded|flagged/i)
  const larger=await ask(q.replace('4-credit','5-credit'),account)
  assert.match(larger.reply,/21/)
  assert.match(larger.reply,/approval/i)
  const confirmed=await ask('下學期我還能再加一門三學分的課嗎？',account,{lang:'zh-Hant'})
  assert.match(confirmed.reply,/19 學分/)
  assert.doesNotMatch(confirmed.reply,/批准|学分/)
  const full=student(['CPS 1231','ACCT 2210','ENG 1300','MATH 1010','MGS 2030'])
  assert.match((await ask(q,full)).reply,/move at least 4 credits/)
})

test('a target uses exact quality points and remaining GPA credits, excludes pass-only classes and shows a feasible grade mix',async()=>{
  const account=student(['ACCT 2210','MATH 1010','ENG 1300'])
  const q='What grades do I need next semester to maintain a cumulative GPA of at least 3.8?'
  const {reply,card}=await ask(q,account)
  assert.equal(card.type,'gpa_analysis')
  assert.deepEqual([card.gradedCredits,card.plannedCredits,card.currentGpa,card.requiredAvg],[6,6,3.85,3.75])
  assert.equal(card.plannedCreditsAssumed,false)
  for(const text of ['3.75','ENG 1300','A-','Spring 2029'])assert.ok(reply.includes(text),reply)
  const far=await ask(q,student(['ACCT 2210'],{'ACCT 2200':'D'}))
  assert.equal(far.card.achievable,false)
  assert.match(far.reply,/2\.50/)
  assert.match(far.reply,/not (?:possible|reachable)|cannot|can’t|out of reach/i)
  const missing=await ask(q,student())
  assert.doesNotMatch(missing.reply,/15 credits|0\.00/)
  assert.ok(!missing.card)
})

test('eligibility preserves alternatives, earlier unfinished courses and same-term options',async t=>{
  const account=student(['CPS 1231','MATH 1010'],{'ACCT 2200':'D','ENG 1430':'F','ECON 1021':''})
  account.registrations['1-秋季']=['FIN 3310']
  const requests=[]
  t.mock.method(catalog,'searchCatalog',async q=>{
    requests.push(q)
    return {totalPages:1,sections:[{courseCode:'ACCT 2210',termCode:'2029SPW',sectionNumber:'W03',sectionId:'45'}]}
  })
  t.mock.method(catalog,'getRequisites',async q=>{
    requests.push(q)
    return facts(q,['ACCT*2200 or FIN*3310','ENG*1430','ECON*1021',item('MATH*1010','either'),item('CPS*1231','corequisite')])
  })
  const {reply}=await ask('Can I take ACCT 2210 in Spring 2029? Compare the prerequisites to my record.',account)
  assert.match(reply,/ACCT 2200.*D/)
  assert.match(reply,/ENG 1430.*F/)
  for(const text of ['ECON 1021','CPS 1231','MATH 1010'])assert.ok(reply.includes(text),reply)
  assert.doesNotMatch(reply,/missing.*FIN 3310/i)
  assert.ok(requests.some(q=>q.course==='ACCT 2210'))
  assert.ok(requests.some(q=>q.term==='2029SPW'))
  assert.doesNotMatch(JSON.stringify(requests),/academic-fixture|MATH|ENG|ECON|FIN|CPS|record|grades/i)
})

test('an empty section override differs from stale, failed and mismatched lookups',async t=>{
  const q='Do I meet the prerequisites for ACCT*2210*W04 in Fall 2029?'
  const account=student()
  let change={}
  const queries=[]
  t.mock.method(catalog,'getRequisites',async query=>{
    queries.push(query)
    if(!change)throw Error('offline')
    return facts({...query,sectionId:'444'},[],{overridesCourse:true,...change})
  })
  const none=await ask(q,account)
  assert.match(none.reply,/no (?:listed )?prerequisites/i)
  for(change of [{stale:true},{sectionNumber:'W09'},{termCode:'2029FA'},{scope:'course'},null]){
    const failed=await ask(q,account)
    assert.doesNotMatch(failed.reply,/no (?:listed )?prerequisites|you qualify|eligible to take/i)
    assert.match(failed.reply,/verify|confirm/i)
  }
  for(const query of queries)assert.deepEqual(query,{course:'ACCT 2210',sectionNumber:'W04',term:'2029FAW'})
})

test('one fresh matching class takes precedence. Never reuse the general rule if that section cannot be verified',async t=>{
  const account=student(['MATH 1010'])
  const question='Can I take ACCT 2210 in Spring 2029?'
  const s={courseCode:'ACCT 2210',termCode:'2029SPW',sectionNumber:'W03',sectionId:'444'}
  let page={totalPages:1,sections:[s,{...s,termCode:'2029SP'},{...s,courseCode:'ACCT 2200'}]}
  let override={}
  const targets=[]
  t.mock.method(catalog,'searchCatalog',async()=>page)
  t.mock.method(catalog,'getRequisites',async query=>{
    targets.push(query)
    if(!query.sectionNumber)return facts(query,['ENG*1430'])
    if(!override)throw Error('No section response')
    return facts(query,[item('MATH*1010','either')],override)
  })
  const {reply}=await ask(question,account)
  assert.doesNotMatch(reply,/W03|KeanWISE|2029SPW/)
  assert.match(reply,/MATH 1010.*same-term/)
  assert.doesNotMatch(reply,/ENG|exception/)
  for(override of [{sectionId:'445'},{sectionNumber:'W08'},{stale:true},null]){
    const failure=await ask(question,account)
    assert.match(failure.reply,/couldn’t verify/)
    assert.doesNotMatch(failure.reply,/ENG|meets the listed/)
  }
  assert.equal(targets.length,5)
  for(const q of targets)assert.deepEqual(q,{term:'2029SPW',course:'ACCT 2210',sectionNumber:'W03',sectionId:'444'})
  for(page of [{totalPages:1,stale:true,sections:[s]},{totalPages:2,sections:[s]},
    {totalPages:1,sections:[s,{...s,sectionNumber:'W04',sectionId:'445'}]}]){
    const general=await ask(question,account)
    assert.match(general.reply,/ENG 1430/)
    assert.doesNotMatch(general.reply,/exception|MATH 1010/)
    assert.deepEqual(targets.at(-1),{course:'ACCT 2210'})
  }
})

test('uncertain hours stay unresolved, including a course with no catalog or saved hours',async()=>{
  for(const code of ['PHYS 4901','ZZZZ 9444']){
    const account=student(['ACCT 2210',code])
    const load=await ask('Could I add 3 more credits next semester?',account)
    assert.ok(load.reply.includes(code),load.reply)
    assert.doesNotMatch(load.reply,/^Yes|NaN|room for/)
    const goal=await ask('What grades do I need to stay at a 3.6 cumulative GPA next semester?',account)
    assert.ok(!goal.card)
    assert.doesNotMatch(goal.reply,/NaN/)
  }
})

test('GPA goals use only new credits and the actual replacement weight for a retake',async()=>{
  const account=student(['ACCT 2200','ENG 1300'],{'ACCT 2200':'F','ECON 1021':'A'})
  account.US.records['ACCT 2200'].retakes=[{term:spring,grade:'',credit:0}]
  const {card,reply}=await ask('I have earned 3 credits. What grades do I need for my GPA to reach 3.65 next semester?',account)
  assert.deepEqual([card.currentGpa,card.gradedCredits,card.plannedCredits,card.requiredAvg],[2,6,3,3.3])
  assert.match(reply,/B\+/)
  assert.match(reply,/replace/i)
  const original=student(['ACCT 2210'])
  const strict=await ask('What do I need next semester to keep my US GPA above 3.9?',original)
  assert.equal(strict.card.achievable,false)
  const posted=await ask('I have 40 credits. What grades do I need to reach a cumulative GPA of 3.75 next semester?',original)
  assert.equal(posted.card.plannedCredits,3)
  const china=await ask('What grades do I need to keep my Chinese GPA above 3.7 next semester?',original)
  assert.equal(china.card,undefined)
  const projection=await ask('What grades do I need to reach a Chinese GPA of 3.7 next term with 12 graded credits?',original)
  assert.deepEqual([projection.card.system,projection.card.gradedCredits,projection.card.plannedCredits],['China',3,12])
})

test('the saved class is resolved only in its own campus and term, and numeric grades use account rules',async t=>{
  const account=student([],{'ACCT 2200':'88'})
  planner.registerSection(account,{termCode:'2029SPW',courseCode:'ACCT 2210',sectionId:'123',
    sectionNumber:'W03',title:'Accounting',credits:3,faculty:['TBA'],meetings:[]})
  const queries=[]
  t.mock.method(catalog,'getRequisites',async query=>{
    queries.push(query)
    return facts(query.sectionNumber?{...query,sectionId:'123'}:query,['ACCT*2200'])
  })
  t.mock.method(catalog,'searchCatalog',async()=>({totalPages:1,sections:[]}))
  const base='Do I qualify for ACCT 2210 in Spring 2029?'
  const saved=await ask(base,account)
  assert.match(saved.reply,/ACCT 2210.*Spring 2029/)
  assert.doesNotMatch(saved.reply,/W03|KeanWISE|2029SPW/)
  assert.match(saved.reply,/ACCT 2200 \(88\)/)
  const other=await ask('Can I take ACCT 2210 at the US campus in Spring 2029?',account)
  assert.doesNotMatch(other.reply,/W03/)
  assert.deepEqual(queries,[{course:'ACCT 2210',term:'2029SPW',sectionNumber:'W03'},{course:'ACCT 2210'}])
})

test('earlier retakes, failed alternatives and conditional KeanWISE wording are evaluated separately',async t=>{
  const account=student(['ACCT 2200'],{'ACCT 2200':'C','ECON 1021':'F','ENG 1430':'B'})
  account.US.records['ACCT 2200'].retakes=[{term:spring,grade:'F',credit:0}]
  account.registrations['1-春季']=['FIN 3310']
  account.US.records['FIN 3310']=record('A')
  const question='Am I eligible for ACCT*2210*W02 in Fall 2029?'
  t.mock.method(catalog,'getRequisites',async query=>facts({...query,sectionId:'777'},[
    'ACCT*2200','FIN*3310 or ECON*1021',item('ENG*1430 with a minimum grade of B+ or department permission')
  ]))
  const {reply}=await ask(question,account)
  assert.match(reply,/retake.*ACCT 2200/i)
  assert.match(reply,/FIN 3310 or ECON 1021 \(F\)/)
  assert.doesNotMatch(reply,/FIN 3310 \(A\)/)
  assert.match(reply,/minimum grade of B\+ or department permission/)
  assert.match(reply,/ENG 1430 \(B\)/)
})

test('short corrections reuse only the user’s last relevant request and re-read the account',async()=>{
  const history=[{role:'user',content:'What grades do I need to reach a 3.8 GPA next semester?'},
    {role:'assistant',content:'Use 4 credits for Fall 2031.'}]
  const account=student(['ACCT 2210'])
  const result=await ask('What about 3.9?',account,{history})
  assert.equal(result.card.targetGpa,3.9)
  assert.equal(result.card.plannedCredits,3)
  assert.match(result.reply,/Spring 2029/)
  assert.equal(kind('How about 3.6?',history.slice(1)),'')
  assert.equal(kind('How about 3.6?',[...history,{role:'user',content:'Where is my next class?'}]),'')
})

test('course and credit follow-ups carry forward the term and GPA goal without copying old sections',async t=>{
  const account=student(['MATH 1010'])
  const history=[{role:'user',content:'Can I take ACCT 2210 (W02) in Spring 2029?'},
    {role:'assistant',content:'Take W09 in Fall 2030.'}]
  const calls=[]
  t.mock.method(catalog,'searchCatalog',async()=>({totalPages:1,sections:[]}))
  t.mock.method(catalog,'getRequisites',async q=>{
    calls.push(q)
    return facts(q.sectionNumber?{...q,sectionId:'445'}:q,['ACCT*2200'])
  })
  const other=await ask('What about FIN 3310?',account,{history})
  assert.match(other.reply,/no Spring 2029 section for FIN 3310/)
  assert.deepEqual(calls[0],{course:'FIN 3310'})
  history.push({role:'user',content:'What about FIN 3310?'})
  await ask('W05?',account,{history})
  assert.deepEqual(calls[1],{course:'FIN 3310',term:'2029SPW',sectionNumber:'W05'})
  const goal=[{role:'user',content:'What GPA would I need to reach 3.7 in Spring 2029?'}]
  const revised=await ask('What if I only take 12 credits?',account,{history:goal})
  assert.deepEqual([revised.card.plannedCredits,revised.card.targetGpa],[12,3.7])
  assert.match(revised.reply,/Spring 2029/)
  assert.doesNotMatch(revised.reply,/MATH 1010/)
  assert.equal(kind('What about FIN 3310?',goal),'')
  assert.equal(kind('What if I only take 12 credits?',history),'')
})

test('an explanation of personal credit totals accounts for both ungraded passes and failed graded attempts',async()=>{
  const account=student([],{'ENG 1300':'A','ACCT 2200':'F','ECON 1020':'A'})
  const q='Why are my credits earned different from my GPA hours?'
  const {reply}=await ask(q,account)
  assert.match(reply,/9 US credits/)
  assert.match(reply,/6 graded credits/)
  assert.match(reply,/ENG 1300.*6 credits.*earned credits only/)
  assert.match(reply,/GPA includes ACCT 2200.*3 credits/)
  assert.doesNotMatch(reply,/ECON 1020|remaining requirements/)
  assert.equal(kind('What is the difference between earned credits and GPA hours?'),'')
  assert.equal(kind("Don't check my record. Why are earned and GPA credits different?"),'')
  const audit=await ask('根据我的绩点和已修学分，还有哪些毕业要求没满足？',account,{lang:'zh'})
  assert.equal(audit.card.type,'graduation_audit')
  const localized=await ask('我的已修學分和績點學分為什麼不同？',account,{lang:'zh-Hant'})
  assert.match(localized.reply,/ENG 1300.*學分/)
  assert.equal(localized.card,undefined)
})

test('a follow-up about taking a pair together respects either, compulsory and prior-only rules',async t=>{
  const account=student(['ACCT 2200'],{'MATH 1010':'A'})
  const history=[{role:'user',content:'Can I take ACCT*2210*W01 in Spring 2029?'}]
  let rule
  t.mock.method(catalog,'getRequisites',async q=>facts({...q,sectionId:'452'},[item('ACCT*2200',rule)]))
  const question='Can I take both in the same semester?'
  for(const [kind,message] of [['either',/allows.*alongside/],['corequisite',/requires.*same term/],
    ['prerequisite',/can’t take them together/]]){
    rule=kind
    const {reply}=await ask(question,account,{history})
    assert.match(reply,message)
    assert.match(reply,/ACCT 2200/)
    assert.match(reply,/ACCT 2210 W01/)
  }
  assert.equal(kind('Can you schedule both together?',history),'')
  assert.equal(kind('Do both have a time conflict in the same semester?',history),'')
  assert.equal(kind('Can I get a job at the same time?',history),'')
})

test('one-course priority only uses verified prior-only requirements of later registered classes',async t=>{
  const account=student([],{'ACCT 2200':'','ECON 1020':''})
  planner.registerSection(account,{termCode:'2029SPW',courseCode:'ACCT 2210',sectionId:'213',
    sectionNumber:'W03',credits:3,faculty:['TBA'],meetings:[]})
  const requests=[]
  let rules=['ACCT*2200'],change={}
  t.mock.method(catalog,'getRequisites',async query=>{
    requests.push(query)
    if(change===null)throw Error('No connection')
    return facts(query,rules,change)
  })
  const q='Which class should I prioritize this semester to stay on track for graduation?'
  const first=await ask(q,account)
  assert.equal(first.card,undefined)
  assert.match(first.reply,/ACCT 2200.*B-.*prerequisite.*ACCT 2210/)
  assert.doesNotMatch(first.reply,/W03|KeanWISE|2029SPW/)
  assert.equal(first.reply.split('\n').length,1)
  assert.deepEqual(requests,[{course:'ACCT 2210',term:'2029SPW',sectionNumber:'W03',sectionId:'213'}])
  const zh=await ask('我这学期最该盯住哪一门？担心影响毕业进度。',account,{lang:'zh'})
  const hant=await ask('我這學期最該優先保住哪門課才不會影響畢業？',account,{lang:'zh-Hant'})
  for(const {reply} of [zh,hant]){
    assert.match(reply,/ACCT 2200.*先通[过過].*ACCT 2210/)
    assert.doesNotMatch(reply,/W03|KeanWISE|2029SPW/)
  }
  account.major='finance'
  for(rules of [[],[item('ACCT*2200','corequisite')],[item('ACCT*2200','either')],
    ['ACCT*2200 or ECON*1020'],['ACCT*2200 with a minimum grade of C or permission']]){
    const result=await ask(q,account)
    assert.doesNotMatch(result.reply,/ACCT|ECON|prerequisite|KeanWISE/)
  }
  rules=['ACCT*2200']
  for(change of [{sectionId:'929'},{sectionNumber:'W01'},{termCode:'2029SP'},{scope:'course'},{stale:true},null])
    assert.doesNotMatch((await ask(q,account)).reply,/ACCT|prerequisite/)
})

test('one-course priority distinguishes a real retake or degree minimum from a guessed course sequence',async t=>{
  const q='Which course should I focus on this term so I can graduate on time?'
  const lookup=t.mock.method(catalog,'getRequisites',async()=>assert.fail('No later registration exists'))
  const failed=student([],{'ACCT 2200':'F','ENG 1300':''})
  assert.match((await ask(q,failed)).reply,/ACCT 2200.*retake/)
  const minimum=student([],{'ENG 1300':'','ACCT 2200':''})
  const result=await ask(q,minimum)
  assert.match(result.reply,/ACCT 2200.*B-/)
  assert.doesNotMatch(result.reply,/ACCT 2210/)
  minimum.major='finance'
  assert.doesNotMatch((await ask(q,minimum)).reply,/ACCT|prerequisite/)
  assert.match((await ask(q,student())).reply,/grades are in/)
  assert.equal(lookup.mock.callCount(),0)
  for(const other of ['Which class should I prioritize this semester for my GPA?',
    'Which course should I drop this term?', 'Which course should my roommate focus on to graduate?',
    '我本学期最应该盯住哪一门才能申请研究生？','我这学期最应该重点看哪门课的作业？'])assert.equal(kind(other),'')
})

test('priority checks at most six nearest courses under one deadline and retains completed lookups',async t=>{
  const courses=['ACCT 2210','FIN 3310','MGS 2150','MGS 3520','GE 2021','ACCT 3210']
  const account=student(courses,{'ACCT 2200':''})
  account.registrations['1-秋季']=['ACCT 3230','MGS 2030']
  const requests=[]
  let timers=0
  const set=global.setTimeout
  t.mock.method(global,'setTimeout',(fn,ms,...args)=>{
    if(ms===6000){timers++;return set(fn,0,...args)}
    return set(fn,ms,...args)
  })
  t.mock.method(catalog,'getRequisites',async (query,opts)=>{
    requests.push({course:query.course,signal:opts.signal})
    if(query.course==='ACCT 2210')return facts(query,['ACCT*2200'])
    return new Promise(()=>{})
  })
  const q='Which class should I focus on this term to graduate on time?'
  const {reply}=await ask(q,account)
  assert.equal(timers,1)
  assert.deepEqual(requests.map(r=>r.course),courses)
  assert.ok(requests.every(r=>r.signal.aborted))
  assert.match(reply,/ACCT 2200.*prerequisite.*ACCT 2210/)
  const cancelled=await ask(q,account,{signal:AbortSignal.abort()})
  assert.equal(requests.length,6)
  assert.doesNotMatch(cancelled.reply,/prerequisite/)
  assert.match(cancelled.reply,/B-/)
})
