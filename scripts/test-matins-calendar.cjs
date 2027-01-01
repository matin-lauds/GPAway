'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {questionAboutCalendar,calendarAnswer}=require('../api/_lib/matins-calendar')
const {courseStatus,plan}=require('../api/_lib/matins-schedule')
const {reconcile}=require('../api/_lib/matins-constraints')
const {creditReply}=require('../api/_lib/matins-facts')
const {displayTerm}=require('../api/_lib/ai-tools')
const planner=require('../assets/term-planner-store')
const {fixture}=require('./support/test-db.cjs')
const {connect}=require('./support/test-routes.cjs')
const {prepare}=require('./support/test-matins.cjs')

function state(){
  return {version:1,currentTerm:'0-秋季',enrollmentYear:2026,major:'finance',US:{records:{}},registrations:{}}
}
function register(data,termCode,courseCode,sectionNumber,changes={}){
  const termLabel=planner.catalogTermLabel(termCode)
  const sectionId=termCode+':'+courseCode.replace(' ','*')+'*'+sectionNumber
  const dates=termCode.includes('FA')?['2026-09-01','2026-12-18']:['2027-02-01','2027-06-30']
  planner.registerSection(data,{termCode,termLabel,courseCode,sectionNumber,sectionId,credits:3,
    startDate:dates[0],endDate:dates[1],faculty:['TBA'],meetings:[{days:[0,6],startMin:600,endMin:675}],...changes})
}
function pending(data,termCode,courseCode){
  const key=planner.resolveTermKey(data,termCode)
  const ids=data.registrations[key]||=[]
  ids.push(courseCode)
  data.US.records[courseCode]={status:0,confirmed:true,syncTerm:key,scheduleLookup:planner.pluginScheduleHint({termCode,courseCode})}
}
async function ask(data,question,lang='zh',browsingTerm='2026FAW'){
  const original=structuredClone(data)
  const query=questionAboutCalendar(question)
  assert.ok(query,question)
  const result=await calendarAnswer(query,{},browsingTerm,lang,{displayTerm,getRawAccountState:async()=>({state:data})})
  assert.deepEqual(data,original)
  return result
}

test('a past grade without a section goes to course history, not a current registration or class change',async()=>{
  const data=state()
  register(data,'2026FA','CPS 2244','01')
  data.US.records['CPS 2244']={grade:'A',status:2}
  planner.getActivePlan(data,'2026FA').sections=[]
  const a=await ask(data,'Why is CPS 2244 missing from my Union campus calendar for Fall 2026?','en')
  assert.match(a.reply,/completed.*Timeline/i)
  assert.doesNotMatch(a.reply,/Select section|time TBA|Wenzhou/i)
  assert.deepEqual(a.card,{type:'site_navigation',target:'calendar',term:'2026FA'})
})

test('a code-only import retains its non-Wenzhou campus and points to the section picker',async()=>{
  const data=state()
  pending(data,'2027SP','ENG 1420')
  register(data,'2027SPW','MUS 1750','W09')
  const a=await ask(data,'Why is ENG 1420 missing from my Union campus calendar for Spring 2027?','en','2027SPW')
  assert.match(a.reply,/Spring 2027 · ENG 1420 .*Select section/)
  assert.doesNotMatch(a.reply,/Wenzhou|Enter course code/)
  assert.deepEqual(a.card,{type:'site_navigation',target:'calendar',term:'2027SP'})
  const elsewhere=await ask(data,'2027 年春季溫州校區的課表上找不到 ENG 1420。','zh-Hant')
  assert.match(elsewhere.reply,/沒有找到 ENG 1420/)
  assert.equal(elsewhere.card.target,'registered')
  assert.deepEqual(courseStatus(data,'ENG 1420','2027SPW'),[])
})

test('both the campus and section must match, including quoted KeanWISE terms and old term codes',async()=>{
  const data=state()
  register(data,'2026FA','CPS 2244','01')
  register(data,'2026FAW','CPS 2244','W07',{meetings:[]})
  const plain=await ask(data,'Why is CPS*2244*01 missing from my “Fall 2026” schedule?','en')
  assert.match(plain.reply,/Fall 2026 · CPS\*2244\*01 · Meeting times/)
  assert.doesNotMatch(plain.reply,/Wenzhou|W07/)
  const local=await ask(data,'日历里找不到 26/FAWZ 的 CPS*2244*W07。')
  assert.match(local.reply,/温州.*W07.*时间待定/)
  assert.equal(local.card.term,'2026FAW')
  const wrong=await ask(data,'為什麼美國校區的日曆看不到 CPS*2244*W07？','zh-Hant')
  assert.match(wrong.reply,/沒有 CPS\*2244\*W07.*CPS\*2244\*01/)
  assert.equal(wrong.card.term,'2026FA')
  assert.doesNotMatch(wrong.reply,/溫州|時間待定/)
})

test('an exact section request reports the actual class rather than treating a sibling as a match',async()=>{
  const data=state()
  register(data,'2027SPW','FIN 3224','W03')
  const a=await ask(data,'在課表找不到 FIN*3224*W08，已經排進去了嗎？','zh-Hant')
  assert.match(a.reply,/沒有 FIN\*3224\*W08.*FIN\*3224\*W03/)
  assert.equal(a.card.term,'2027SPW')
  assert.doesNotMatch(a.reply,/已有上課時間|輸入課號/)
})

test('the grid and Matins agree on TBA faculty, weekend dates and partial meeting availability',async()=>{
  const data=state()
  const sunday={days:[0],startMin:640,endMin:720}
  const noSunday={...sunday,startDate:'2027-03-06',endDate:'2027-03-06'}
  register(data,'2027SPW','ART 2120','W02')
  register(data,'2027SPW','ART 2121','W03',{meetings:[noSunday]})
  register(data,'2027SPW','ART 2122','W04',{meetings:[noSunday,sunday]})
  register(data,'2027SPW','ART 2123','W05',{endDate:''})
  register(data,'2027SPW','ART 2124','W06',{meetings:[],faculty:['Demo Lecturer']})
  const statuses=[2120,2121,2122,2123,2124].map(n=>courseStatus(data,'ART '+n,'2027SPW')[0].status)
  assert.deepEqual(statuses,['scheduled','time','partial','dates','time'])
  const a=await ask(data,'Why is ART 2120 missing from my calendar if the professor is TBA?','en')
  assert.match(a.reply,/ART\*2120\*W02 · Meeting times/)
  assert.doesNotMatch(a.reply,/time TBA/)
})

test('manual code entry only applies to exact pending titles, never to recognized course numbers',async()=>{
  const data=state()
  data.kwPendingCourses=[{termCode:'2027SP',title:'Experimental Design Lab',state:'REGISTERED_NOT_STARTED'}]
  pending(data,'2027SP','ART 1320')
  const a=await ask(data,'Why is Experimental Design Lab missing from my calendar?','en')
  assert.match(a.reply,/Enter course code/)
  assert.equal(a.card.term,'2027SP')
  const zh=await ask(data,'我的日历怎么没看到「Experimental Design Lab」？')
  assert.match(zh.reply,/手动输入课号/)
  assert.equal(await ask(data,'Why is Experimental Design missing from the calendar?','en'),null)
  assert.equal(await ask(data,'Why is Experimental Design Lab missing from my Wenzhou calendar?','en'),null)
  const b=await ask(data,'日历上找不到 ART 1320「Experimental Design Lab」。')
  assert.match(b.reply,/选择班级/)
  assert.doesNotMatch(b.reply,/手动输入课号/)
})

test('calendar diagnostics yield to changes, credit checks and prerequisite questions',()=>{
  for(const q of [
    '我的课表没有 FIN 3110，这学期能修吗？','课表上看不到 FIN 3310，是我先修没通过吗？',
    '課表沒有 MATH 2310，可以幫我挑一個下午的班嗎？','我想优化课表，FIN 3300 的教授待定也可以。',
    '课表里没有 BIO 2780，是超过学分上限了吗？','My timetable is missing FIN 3310. Am I eligible?',
    'My schedule is missing FIN 3310, can I still take it?', 'My calendar is missing FIN 3310. Add it to my schedule.',
    'My TBA professor teaching MGT 3010 is on the schedule. Find me a later section.',
    'CPS 2010 is missing from my calendar. Can you check my credits?',
    'Why is my phone calendar missing classes after I subscribed?',
    'Optimize my schedule and switch the TBA section of BIO 2160.',
    'The calendar is empty.', 'Why is my calendar blank?'
  ])assert.equal(questionAboutCalendar(q),null,q)
})

test('calendar views count visible sections and conflicts locally but keep the full academic credit limit',async()=>{
  const data=state()
  register(data,'2027SP','BIO 2440','02')
  register(data,'2027SPW','ART 2200','W02')
  register(data,'2027SPW','MUS 2200','W03')
  pending(data,'2027SP','FIN 2950')
  pending(data,'2027SPW','FIN 2910')
  const view=async(q,tab)=> (await plan(data,reconcile({mode:'view'},q,[],tab),()=>({credit:3}))).result
  const union=await view('Show my Union campus schedule next term.','2027SPW')
  assert.deepEqual(union.existing.map(s=>s.code),['BIO 2440'])
  assert.deepEqual(union.unassigned,['FIN 2950'])
  assert.equal(union.conflictCount,0)
  assert.equal(union.workload.credits,15)
  assert.equal(union.workload.cap,19)
  assert.match(creditReply(union,'en'),/15 credits.*4 more credits[\s\S]*Spring 2027 shows 1 section\..*all campuses/)
  assert.match(creditReply(union,'zh-Hant'),/已登記 15 學分[\s\S]*顯示 1 個班.*各校區合計/)
  for(const [q,tab] of [['给我看 2027SPW 的课表','2027SP'],['Show my calendar.','2027SPW']]){
    const local=await view(q,tab)
    assert.deepEqual(local.existing.map(s=>s.code),['ART 2200','MUS 2200'])
    assert.deepEqual(local.unassigned,['FIN 2910'])
    assert.equal(local.conflictCount,1)
    assert.equal(local.workload.credits,15)
    assert.match(creditReply(local,'zh'),/显示 2 个班.*各校区合计/)
  }
  const full=await view('What is on my Spring 2027 schedule?','2026FAW')
  assert.equal(full.existing.length,3)
  assert.equal(full.calendarScope,undefined)
})

test('the analysis handler directs Summer II to its own calendar before graduate program advice',async t=>{
  const data=state()
  register(data,'2027S1W','ART 2210','W07')
  pending(data,'2027S2W','ART 2220')
  for(const q of ['Why is ART 2220 missing on my Summer II 2027 Wenzhou calendar?',
      'Why is my 2027S2W timetable missing ART 2220?','2027年夏季二的课表上没看到 ART 2220。']){
    const result=await ask(data,q,'en','2027S1W')
    assert.equal(result.card.term,'2027S2W')
    assert.match(result.reply,/Summer II 2027 Wenzhou.*Select section/)
  }
  const wrong=await ask(data,'Summer II 的日历为什么没有 ART 2210？','zh','2027S2W')
  assert.match(wrong.reply,/没有找到/)
  assert.equal(wrong.card.term,'2027S2W')
  const f=await fixture(data,['matins_schedule'])
  t.after(f.close)
  const matins=await prepare(f)
  const api=connect(f,matins.rest)
  t.after(api.restore)
  const provider=t.mock.method(require('../api/_lib/ai-provider'),'invokeChatModel',async()=>assert.fail('unexpected provider'))
  const response=await api.request(require('../api/account-status'),{query:{action:'analysis'},body:{
    stream:true,question:'Why is ART 2220 missing from my Summer II calendar?',lang:'en',
    sessionId:matins.session,browsingTerm:'2027S1W'
  }})
  assert.equal(response.code,200)
  assert.equal(provider.mock.callCount(),0)
  const events=response.body.trim().split('\n\n').map(line=>JSON.parse(line.split('\ndata: ')[1]))
  assert.match(events.map(e=>e.text).join(''),/Summer II 2027 Wenzhou.*Select section/)
  assert.deepEqual(events.at(-1).cards,[{type:'site_navigation',target:'calendar',term:'2027S2W'}])
  assert.deepEqual((await f.db.query('select state from gpaway_account_state where user_id=$1',[f.uid])).rows,[{state:data}])
})
