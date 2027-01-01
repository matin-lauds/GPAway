'use strict'

const test=require('node:test')
const assert=require('node:assert/strict')
const planner=require('../assets/term-planner-store')
const {open}=require('./support/matins-advising.cjs')

test('the chat endpoint uses registered ESL credits for both term totals and add-course advice',async t=>{
  const spring='0-春季'
  const {grades}=require('../api/_lib/study-public.json')
  const state={version:1,major:'finance',enrollmentYear:2026,currentTerm:'0-秋季',
    US:{records:{},rules:grades.US},China:{records:{},rules:grades.China},registrations:{}}
  const sections=['CPS 1032','ECON 1021','ENG 1430','ESL 0403','ESL 0405','HIST 1062'].map((courseCode,i)=>({
    termCode:'2027SPW',courseCode,credits:i===2?6:3,sectionId:String(i+1),sectionNumber:'W01',
    pluginRegistered:i!==5,meetings:[],title:'Test course'
  }))
  for(const section of sections){
    planner.registerSection(state,section)
    state.US.records[section.courseCode]={status:0,confirmed:true,grade:'',syncTerm:spring,
      credit:0,requirement:'',notes:'',minutes:0,visits:0}
  }
  const {ask}=await open(t,{student:{state,sections}})
  const total=await ask('我2027年春季注册了多少学分？','zh')
  assert.match(total.text,/18 学分.*计划中.*3 学分.*21 学分.*19 学分.*ESL.*6 学分/)
  const add=await ask('Can I add HIST 1062 as a 3-credit course in Spring 2027? Check my credit limit.')
  assert.match(add.text,/18 to \*\*21 credits.*2 credits over.*19.*approval.*6 ESL credits/)
  assert.doesNotMatch(add.text,/24 credits/)
  const audit=await ask('Review my academic progress, GPA and credits left for my degree in Spring 2027.')
  assert.match(audit.text,/18 credits.*6 ESL credits.*degree credits or GPA.*HIST 1062.*planned/)
})

const admissionsQuestion="I want to pursue a Master of Science in Financial Technology at the University of Vale after graduation. Check the official website and identify gaps in my academic background."
test('a terminal failure is localized, releases the reservation and has no success event',async t=>{
  const {stream,charges}=await open(t)
  t.mock.method(require('../api/_lib/matins-graduate-target'),'resolve',async()=>{throw Error('fixture error')})
  for(const [lang,expected] of [['en',/couldn’t finish the analysis/],['zh',/暂时无法完成分析/],['zh-Hant',/暫時無法完成分析/]]){
    const events=await stream(admissionsQuestion,lang)
    assert.match(events.at(-1),/^event: error/)
    assert.match(events.at(-1),expected)
    assert.match(events.join(' '),/"status":"failed"/)
    assert.doesNotMatch(events.join(' '),/fixture error|event: done|"status":"done"/)
    assert.deepEqual(charges.slice(-2).map(c=>c.p_action),['reserve','cancel'])
  }
})

test('a missing verifier still gives the student a catalog comparison without internal timestamps',async t=>{
  const {ask,verifyRequests}=await open(t)
  const loader=require('node:module')
  const load=loader._load
  t.mock.method(loader,'_load',function(name,...rest){
    if(name==='./matins-official-evidence')throw Object.assign(Error('verifier unavailable'),{code:'ERR_REQUIRE_ESM'})
    return load.call(this,name,...rest)
  })
  const {text,sources}=await ask(admissionsQuestion)
  assert.equal(verifyRequests.length,0)
  assert.match(text,/University of Vale/)
  assert.match(text,/MATH 2415/)
  assert.match(text,/couldn’t verify/)
  assert.doesNotMatch(text,/2026-11-01/)
  assert.doesNotMatch(text,/verifier unavailable|3\.2|ERR_REQUIRE_ESM/)
  assert.deepEqual(sources,[])
})

// Run a single conversation so intervening drafts, saved history and changes of
// topic exercise the same routing and account boundary as the student client.
test('Undergraduate advising through the streaming analysis endpoint',async t=>{
  const {ask,state,charges,publicQueries,verifyRequests}=await open(t)
  await t.test('Checking a newly attached transcript without saving leaves no persistent grade card',async()=>{
    const how=await ask('我還沒上傳成績單，可以先告訴我怎樣匯入成績並核對學期嗎？','zh-Hant')
    assert.match(how.text,/每行.*學期/)
    const review=await ask('這是剛補上的檔案，幫我看看課號和成績對不對，先不要存。','zh-Hant',{transcript:true})
    assert.equal(review.cards[0].reviewOnly,true)
    assert.equal(review.cards[0].rows.length,2)
    assert.match(review.text,/未變更/)
  })
  await t.test('Degree progress distinguishes earned, graded and remaining credits',async()=>{
    const {cards,text}=await ask('Please review my degree progress. What is my current GPA, how many credits have I earned and which requirements remain?')
    const [audit]=cards
    assert.equal(audit.type,'graduation_audit')
    assert.equal(audit.usSummary.gpa,3.95)
    assert.equal(audit.usSummary.completed,45)
    assert.equal(audit.gradedCredits.US,39)
    assert.equal(audit.usSummary.remaining,85)
    assert.equal(audit.gradedCredits.China,0)
    assert.match(text,/Finance/)
    assert.match(text,/3\.95/)
    assert.match(text,/ACCT 2210/)
    assert.match(text,/elective/i)
    assert.match(text,/7 FIN courses.*CPS 1032.*MATH 2400/)
    assert.doesNotMatch(text,/FIN 3311.*FIN 3380.*first/)
    assert.doesNotMatch(text,/ESL 0|Chinese GPA|earned 0 credits/)
  })

  await t.test('Move the early section, keeping all five courses including TBA faculty',async()=>{
    const {cards,text}=await ask('Optimize my Spring 2027 timetable by switching sections. Avoid early mornings and reduce the breaks between my classes while keeping my credits unchanged.')
    const [draft]=cards
    const current=planner.scheduledFor(state,'1-春季').flatMap(p=>p.sections)
    assert.equal(current.length,5)
    assert.deepEqual(current.filter(s=>s.faculty.includes('TBA')).map(s=>s.courseCode),['MATH 2416'])
    assert.equal(draft.type,'schedule_draft')
    assert.equal(draft.termCode,'2027SPW')
    assert.equal(draft.confirmed,false)
    assert.equal(draft.totalCredits,16)
    assert.deepEqual(draft.roster.map(c=>c[0]).sort(),state.registrations['1-春季'].slice().sort())
    assert.deepEqual(draft.choices.map(c=>[c.previous.name,c.name]),[['ACCT*2210*W01','ACCT*2210*W02']])
    assert.equal(draft.choices[0].meetings[0].startMin,600)
    assert.match(text,/MATH 2416/)
    assert.match(text,/5 hours 30 min.*1 hour 30 min/)
    assert.match(text,/09:30/)
  })

  await t.test('An earlier pass counts, a course planned in the same term does not',async()=>{
    const {text,sources}=await ask('Do I qualify for FIN 3311 in Spring 2027? Which prerequisites am I still missing?')
    assert.match(text,/FIN 3311/)
    assert.match(text,/FIN 3310.*Spring 2027.*pass.*FIN 3311/i)
    assert.match(text,/same term/)
    assert.match(text,/ACCT 2200.*A-/)
    assert.doesNotMatch(text,/W03|KeanWISE|2027SPW/)
    assert.ok(sources.some(s=>s.type==='catalog'&&/FIN 3311/.test(s.title)))
    assert.deepEqual(publicQueries.filter(q=>q.course==='FIN 3311'),
      [{course:'FIN 3311',term:'2027SPW',sectionNumber:'W03',sectionId:'107'}])
  })

  await t.test('Check the named university’s program and distinguish its preference from a requirement',async()=>{
    const {text,sources}=await ask('I plan to apply for the Master of Science in Financial Technology at the University of Vale. Consult the official website and check my background for gaps.')
    assert.equal(verifyRequests.length,1)
    assert.equal(verifyRequests[0].program.name,'Master of Science in Financial Technology')
    assert.deepEqual(verifyRequests[0].school.domains,['vale.example'])
    assert.ok(sources.some(s=>s.type==='web'&&s.url==='https://vale.example/program/fintech'))
    assert.match(text,/3\.2/)
    assert.match(text,/3\.95/)
    assert.match(text,/programming.*preferred|preferred.*programming/i)
    assert.match(text,/MATH 2415/)
    assert.match(text,/CPS (?:1231|2231)/)
  })

  await t.test('Carry the degree goal forward and start the minor roadmap at the requested term',async()=>{
    const {text}=await ask('Which minor would help me more there, Mathematics or Computer Science? Make me a semester-by-semester roadmap starting in Summer 2027.')
    assert.match(text,/University of Vale/)
    assert.match(text,/Computer Science.*24 credits/)
    assert.match(text,/Mathematics.*20 credits/)
    assert.match(text,/MATH 2415/)
    assert.match(text,/Summer 2027[\s\S]*Fall 2027[\s\S]*Spring 2028/)
    assert.match(text,/CPS 1231[\s\S]*CPS 2231/)
    assert.match(text,/flexible until offerings are confirmed/i)
    assert.doesNotMatch(text,/KeanWISE|\*W\d+/)
  })

  await t.test('A three-credit addition fits exactly at the regular limit',async()=>{
    const {text,cards}=await ask('Would adding a 3-credit elective to my Spring 2027 classes exceed my credit limit?')
    assert.match(text,/16.*19 credits/)
    assert.match(text,/limit/i)
    assert.doesNotMatch(text,/approval (?:is )?required|requires? advisor approval/i)
    assert.deepEqual(cards,[])
  })

  await t.test('Use exact quality points and the registered term load for the minimum average',async()=>{
    const {text,cards}=await ask('What grades would I need to keep my cumulative GPA at or above 3.90 after Spring 2027?')
    const [result]=cards
    assert.equal(result.type,'gpa_analysis')
    assert.equal(result.gradedCredits,39)
    assert.equal(result.plannedCredits,16)
    assert.equal(result.plannedCreditsAssumed,false)
    assert.equal(result.targetGpa,3.9)
    const required=(3.9*(39+16)-154.2)/16
    assert.equal(result.requiredAvg,Math.ceil(required*1000)/1000)
    assert.equal(result.achievable,true)
    assert.match(text,/3\.769/)
    assert.match(text,/at or above.*3\.90/)
    assert.match(text,/\n- \*\*A\*\* in .*ECON 3020.*\n- \*\*A-\*\* in .*MATH 2416/)
  })

  await t.test('Request the missing transcript, then preview the attached grades without importing',async()=>{
    const question='Read my transcript and prepare a grade import preview for GPAway.'
    const missing=await ask(question)
    assert.match(missing.text,/attach|paste/i)
    assert.match(missing.text,/KeanWISE.*Grades.*extension/i)
    assert.deepEqual(missing.cards,[{type:'site_navigation',target:'settings',section:'sync'}])
    const {cards,text}=await ask(question,'en',{transcript:true})
    assert.equal(cards.length,1)
    assert.equal(cards[0].type,'transcript_draft')
    assert.deepEqual(cards[0].rows,[
      {code:'ACCT 2200',grade:'A-',term:'2026FAW'},
      {code:'MGS 2150',grade:'A',term:'2026FAW'}
    ])
    assert.match(text,/review/i)
    assert.doesNotMatch(text,/fixture-grades|Test transcript/)
  })

  assert.equal(charges.length,22) // 11 student turns, each reserved and released locally
  await t.test('Grade sync goes straight to Course Sync, without reading or writing school records',async()=>{
    const before=publicQueries.length
    for(const [lang,q,words] of [
      ['zh','我想把 KeanWISE 的成绩同步到 GPAway，怎么弄？',/Grades.*插件.*确认导入/],
      ['zh-Hant','怎麼用擴充功能同步我的成績？',/Grades.*擴充功能.*確認匯入/],
      ['zh','我成绩在学校网页上都有，想一次带到这里，能不能不发成绩单？',/Grades.*插件.*确认导入/],
      ['en','Can I sync my grades without uploading a transcript?',/Grades.*extension.*Import selected/i]
    ]){
      const result=await ask(q,lang)
      assert.match(result.text,words)
      assert.doesNotMatch(result.text,/upload a file|上[传傳]成[绩績][单單]|Plus|Pro\b/)
      assert.deepEqual(result.cards,[{type:'site_navigation',target:'settings',section:'sync'}])
    }
    assert.equal(publicQueries.length,before)
  })
  await t.test('Follow-ups use only the relevant course, semester, credit load or target',async()=>{
    await ask('Could I take FIN*3311*W03 in Spring 2027?')
    const other=await ask('How about FIN 3310?')
    assert.match(other.text,/FIN 3310.*Spring 2027/)
    assert.doesNotMatch(other.text,/W01|W03|FIN 3311|KeanWISE|2027SPW/)
    await ask('Which grades would I need to keep a GPA of 3.7 during Spring 2027?')
    const lighter=await ask('What if I only take 12 credits?')
    assert.equal(lighter.cards[0].plannedCredits,12)
    assert.equal(lighter.cards[0].targetGpa,3.7)
    assert.match(lighter.text,/Spring 2027/)
    const simplified=await ask('我下学期想再加一门两学分的选修，行不行？','zh')
    assert.match(simplified.text,/16 学分.*18 学分/)
    const traditional=await ask('我下學期還能多選三個學分嗎？','zh-Hant')
    assert.match(traditional.text,/16 學分.*19 學分/)
  })
  await t.test('ESL credit questions distinguish registration from degree credit and GPA',async()=>{
    assert.match((await ask('ESL 0403 算在注册学分上限、毕业总学分和 GPA 里吗？','zh')).text,/注册学分.*上限.*不计入毕业.*GPA/)
    assert.match((await ask('Do ESL courses count towards my credit limit?')).text,/registration.*limit.*degree credits.*GPA/)
    assert.match((await ask('ESL 算入學分上限嗎？','zh-Hant')).text,/註冊學分.*上限.*不計入畢業.*GPA/)
  })
  assert.doesNotMatch(JSON.stringify({publicQueries,verifyRequests}),
    /fixture-private-note|fixture-grades|test-token|@example|3\.95|academic record|my transcript|my background|my classes/i)
  for(const query of publicQueries)for(const key of Object.keys(query))
    assert.ok(['term','subject','course','courseNumber','keyword','sectionId','sectionNumber','page','pageSize','p_parts','p_bundle'].includes(key),key)
})
