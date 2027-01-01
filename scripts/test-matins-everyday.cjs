'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const {lookupKind,gradeReply,creditQuestion,eslCreditRule}=require('../api/_lib/matins-facts')
const {reconcile}=require('../api/_lib/matins-constraints')
const study=require('../api/_lib/matins-study')
const {toTraditional}=require('../assets/i18n-zh-hant')

test('a grade lookup without a date distinguishes a course in progress, a planned class and an absent record',()=>{
  const profile={courses:[
    {code:'ENG 1430',term:'Spring 2027',status:'在修'},
    {code:'ART 1020',term:'Fall 2027',status:'计划'},
    {code:'BIO 1010',term:'Fall 2026',status:'已修',grade:'A'}
  ]}
  const lookup=q=>gradeReply(profile,lookupKind(q),'en')
  const enrolled=lookup('What is my ENG 1430 grade?')
  assert.match(enrolled,/Spring 2027.*ENG 1430.*In progress.*awaiting/)
  assert.doesNotMatch(enrolled,/account|ART|BIO/)
  assert.match(lookup('Show me my grade in ART 1020'),/Fall 2027.*ART 1020.*Planned/)
  assert.match(lookup('Show my grade in HIST 1030'),/No grade.*HIST 1030/)
  assert.match(lookup('Show my grade in BIO 1010'),/BIO 1010.*\*\*A\*\*.*Fall 2026/)
  assert.match(gradeReply(profile,lookupKind('查我的 ENG 1430 成绩'),'zh'),/在修，尚未出分/)
  assert.match(gradeReply(profile,lookupKind('查看我的 ART 1020 成績'),'zh-Hant'),/計畫課程，尚無成績/)
  for(const q of ['Is my grade for ENG 1430 out yet?','Has my ENG 1430 score been released?',
    '我的 ENG 1430 成绩出来了吗','那門 ENG 1430 出分了沒','幫我查一下 ENG-1430 的成績公布了嗎']){
    assert.deepEqual(lookupKind(q),{course:'ENG 1430'},q)
  }
  for(const q of ['Has my roommate’s ENG 1430 grade been posted?', 'If my ENG 1430 grade is out, calculate my GPA.',
    '我的 ENG 1430 已经出分了','同学的 ENG 1430 成绩出来了吗','我 ENG 1430 和 ART 1020 的成绩出了吗？']){
    assert.equal(lookupKind(q),'',q)
  }
})

test('registered credit totals accept one explicit semester and preserve it through the planner',()=>{
  for(const [q,term] of [
    ['How many credits am I registered for in Spring 2027?','2027SPW'],
    ['What is my Fall 2026 Wenzhou credit load?','2026FAW'],
    ['我2027年春季注册了多少学分？','2027SPW'],
    ['我在 2027 年夏季登記了幾學分？','2027SUW'],
    ['我2027SPW一共选了几学分？','2027SPW']
  ]){
    assert.equal(creditQuestion(q),true,q)
    assert.equal(reconcile({mode:'view'},q,[],'2028FAW').term,term,q)
  }
  for(const q of ['How many credits does MATH 1010 count for in Spring 2027?',
    'How many credits am I registered for in Spring 2027 and Fall 2027?',
    'How many credits am I registered for this term and Fall 2027?',
    'How many credits will I need to graduate in Spring 2027?',
    'Can I add a 3-credit class in Spring 2027?','我 2027 年春季还差多少学分毕业？',
    '我 2027 年春季每门课多少学分？','我 2027 年春季学分怎么算 GPA？','我 2027 年春季的学分学费多少？'])
    assert.equal(creditQuestion(q),false,q)
})

test('the ESL rule leaves personal calculations, other courses and admissions to their own tools',()=>{
  for(const question of ['算上 ESL 我还能加一门 3 学分的课吗？','我这学期算上 ESL 一共多少学分？',
    'How many credits am I registered for, including ESL?', 'Do ESL and ENG 1300 count toward GPA?',
    'Does ESL count toward the language requirements for admission?']){
    assert.equal(eslCreditRule(question,'en'),undefined,question)
  }
})

test('an empty study plan cites specific verified blockers before a generic capacity issue',()=>{
  for(const q of ['Give me a study plan for next semester with no more than 9 credits.',
    '给我一个下个学期的学业计划，至多9学分','幫我制定下學期的學習計畫，不超過 9 學分']){
    assert.deepEqual(study.request(q),{mode:'draft',args:{termCount:1,maxCreditsPerTerm:9}},q)
    assert.equal(creditQuestion(q),false,q)
  }
  assert.equal(study.request('自学英语时怎么制定下学期的学习计划？'),null)
  assert.equal(study.request('Draft my next semester exam study plan.'),null)
  const card={terms:[],deferred:[
    {code:'SCI 1000',reasons:['本期容量不足或学期待核实']},
    {code:'BIO 2100',reasons:['BIO 2100 缺少先修 BIO 1100 或 BIO 1101']},
    {code:'ART 2100',reasons:['ART 2100 须先修或同修 ART 1100']},
    {code:'DEMO 1234',reasons:['DEMO 1234 未知错误 <script>']}
  ]}
  const en=study.reply('draft',card,'en')
  assert.match(en,/BIO 2100.*BIO 1100 or BIO 1101/)
  assert.match(en,/ART 2100.*ART 1100.*same term/)
  assert.doesNotMatch(en,/SCI|DEMO|script|check your major|records were changed|\p{Script=Han}/ui)
  assert.match(study.reply('draft',card,'zh'),/BIO 2100.*BIO 1100 或 BIO 1101/)
  assert.match(study.reply('draft',card,'zh-Hant'),/ART 2100.*ART 1100/)
  assert.match(study.reply('draft',{terms:[],deferred:card.deferred.slice(0,1)},'en'),/SCI 1000/)
  // A group can be blocked by a linked course distinct from the requested one.
  const linked=study.reply('draft',{terms:[],deferred:[{code:'ART 2200',reasons:[
    'ART 1101 passed：已有记录，重复或重修请在课程页核实','课程或学分待核实 ART 1102'
  ]}]},'en')
  assert.match(linked,/ART 1101.*already on your record/)
  assert.match(linked,/ART 1102.*credit check/)
  assert.doesNotMatch(linked,/ART 2200/)
  const one={...card,emptyTerm:{existingCredits:11,limit:12}}
  const limited=study.reply('draft',one,'en')
  assert.match(limited,/11 credits.*12.credit.*1 more credit\.[\s\S]*BIO 2100.*BIO 1100/)
  assert.match(study.reply('draft',one,'zh'),/11 学分.*12 学分.*1 学分/)
  assert.match(study.reply('draft',one,'zh-Hant'),/11 學分.*12 學分.*1 學分/)
  const full=study.reply('draft',{...card,emptyTerm:{existingCredits:12,limit:12}},'en')
  assert.match(full,/12 credits.*limit/)
  assert.doesNotMatch(full,/BIO 2100|verify|approval/)
  const variable=study.reply('draft',{terms:[],deferred:[{code:'ART 4020',reasons:['学分待选定']}]},'en')
  assert.match(variable,/ART 4020.*credits.*KeanWISE Courses/)
})

async function studyFixture(t,limit=6){
  const data={version:1,major:'finance',currentTerm:'0-秋季',enrollmentYear:2026,
    US:{records:{},rules:''},China:{records:{},rules:''},registrations:{'0-春季':['CPS 1032','COMM 1402']}}
  for(const code of ['ESL 0303','ESL 0305','ESL 0403'])data.US.records[code]={status:2,grade:'P'}
  for(const code of ['GE 1000','MATH 2400'])data.US.records[code]={status:2,grade:'A'}
  const f=await require('./support/test-db.cjs').fixture(data,['matins_schedule','study_plan_receipts'])
  t.after(f.close)
  const chat=await require('./support/test-matins.cjs').prepare(f)
  const api=require('./support/test-routes.cjs').connect(f,chat.rest)
  t.after(api.restore)
  t.mock.method(require('../api/_lib/keanwise-catalog'),'requisitesFor',require('./support/test-kw-requisites.cjs').courseResolver())
  const model=t.mock.method(require('../api/_lib/ai-provider'),'invokeChatModel',async()=>assert.fail('Unexpected model request'))
  const account=require('../api/account-status')
  const body={stream:true,question:`Draft a study plan for next term with at most ${limit} credits.`,lang:'en',sessionId:chat.session}
  const r=await api.request(account,{query:{action:'analysis'},body})
  assert.equal(r.code,200)
  const events=r.body.trim().split('\n\n')
  assert.match(events.at(-1),/^event: done/)
  const chunks=events.map(e=>JSON.parse(e.split('\ndata: ')[1]))
  assert.equal(model.mock.callCount(),0)
  assert.deepEqual((await f.db.query('select state,revision from gpaway_account_state where user_id=$1',[f.uid])).rows,[{state:data,revision:1}])
  return {f,chat,api,account,data,cards:chunks.at(-1).cards,reply:chunks.map(c=>c.text).join('')}
}

test('a single-term plan at the student’s chosen limit explains the load without an empty save card',async t=>{
  const {cards,reply}=await studyFixture(t)
  assert.deepEqual(cards,[])
  assert.match(reply,/6 credits.*limit/)
})

test('ESL uses the remaining three credits through study preview, save and undo',async t=>{
  const {f,chat,api,account,data,cards}=await studyFixture(t,9)
  const term='0-春季'
  assert.deepEqual(cards[0].terms[0].courses.map(c=>[c.code,c.credits]),[['ESL 0405',3]])
  const {id:messageId}=(await f.db.query("select id from gpaway_ai_messages where session_id=$1 and role='assistant'",[chat.session])).rows[0]
  const ref={messageId,index:0}
  const post=async(op,extra={})=>{
    const study=op==='undo'?ref:{...ref,terms:[{term,courses:[{code:'ESL 0405'}]}]}
    const r=await api.request(account,{query:{action:'ai-plan-apply'},body:{op,study,...extra}})
    assert.equal(r.code,200,JSON.stringify(r.body))
    return r.body
  }
  const preview=await post('preview')
  assert.equal(preview.terms[0].existingCredits,6)
  assert.equal(preview.terms[0].totalCredits,3)
  const {receipt,expires}=preview
  const saved=await post('apply',{receipt,expires,revision:preview.revision,confirmed:true,reviewed:true})
  assert.equal(saved.card.terms[0].totalCredits,3)
  assert.deepEqual(saved.state.registrations[term],[...data.registrations[term],'ESL 0405'])
  const undo=await post('undo',{revision:saved.revision,snapshotId:saved.snapshotId})
  assert.deepEqual(undo.state,data)
})

// Exercise the actual browser renderer, including grouped warnings, term
// labels and removal indexes. Keep this test independent of a desktop browser.
function render(card,lang){
  const src=fs.readFileSync(require.resolve('../assets/ai-workspace.js'),'utf8')
  const part=(from,to)=>src.slice(src.indexOf(from),src.indexOf(to,src.indexOf(from)))
  const script=[part('  function esc(s)','  function safeUrl('),part('  function tr(en)','  function renderInline('),
    part('    function archiveText(','    function renderHistoryListHtml('),
    part('    function transcriptTerm(','    function transcriptCard('),
    part('    function scheduleCard(','    function renderFeedbackBoxHtml('),
    'renderCard(card,0,0,tr(isEn()))'].join('\n')
  return vm.runInNewContext(script,{card,window:{GPAwayI18n:{getLang:()=>lang,toTraditional}},
    document:{documentElement:{lang,dataset:{lang}}},isEn:()=>lang==='en',ICONS:{close:''},state:{messages:[{id:'fixture'}]}})
}

test('shared offering evidence appears once per semester with exceptions and removal buttons intact',()=>{
  const history={credits:3,offeringStatus:'historical_record',offeringLabel:'历史开课（当期未确认）'}
  const courses=[{...history,code:'SCI 1200'},{...history,code:'ART 1200',conflict:'ART 1200 KeanWISE · ART 1100'},
    {code:'BIO 1200',credits:2,offeringStatus:'unconfirmed',offeringLabel:'当期开课待确认'}]
  const card={type:'plan_draft',note:'Review before saving',termLabels:{'0-春季':'Spring 2027','1-秋季':'Fall 2027'},
    terms:[{term:'0-春季',existingCredits:3,totalCredits:8,courses},
      {term:'1-秋季',existingCredits:0,totalCredits:6,courses:[{...history,code:'ENG 2100'},{...history,code:'GEN 2100'}]}]}
  const en=render(card,'en')
  assert.equal(en.match(/Previously offered/g)?.length,2)
  assert.equal(en.match(/Offering unconfirmed for this term/g)?.length,1)
  assert.equal(en.match(/ART 1100/g)?.length,1)
  assert.doesNotMatch(en,/KeanWISE|\p{Script=Han}/u)
  assert.equal(en.match(/gp-ai-plan-check/g)?.length,1)
  assert.equal(render({type:'grad_admissions',prereqMappings:[{wkuCode:'ART 1200',wkuPrerequisite:'ART 1100'}]},'en'),'')
  assert.doesNotMatch(render({...card,title:'课表',note:'计划草稿',termLabels:{'0-春季':'大一春季'}},'en'),/\p{Script=Han}/u)
  assert.equal(en.match(/data-remove-plan-course/g)?.length,5)
  assert.match(en,/data-remove-plan-course="0:0:1:1"/)
  assert.equal(render(card,'zh').match(/历史开课/g)?.length,2)
  assert.equal(render(card,'zh-Hant').match(/歷史開課/g)?.length,2)
  const reply=study.reply('draft',card,'en')
  assert.match(reply,/Spring 2027.*8 new credits.*11 including registrations/)
  assert.doesNotMatch(reply,/confirm|save|review offerings/i)
  const saved=render({...card,confirmed:true,snapshotId:'s'},'en')
  assert.match(saved,/data-undo-plan/)
  assert.doesNotMatch(saved,/data-remove-plan-course|data-apply-plan/)
})
