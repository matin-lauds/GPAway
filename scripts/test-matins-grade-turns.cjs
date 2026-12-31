'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const facts=require('../api/_lib/matins-facts')
const dashboard=require('../api/_lib/dashboard.cjs')
const {grades}=require('../api/_lib/study-public.json')
const {executeTool}=require('../api/_lib/ai-tools')
const {fixture}=require('./support/test-db.cjs')
const {prepare}=require('./support/test-matins.cjs')
const {connect}=require('./support/test-routes.cjs')

const record=grade=>({status:2,grade,requirement:'',notes:'',credit:1,confirmed:true,visits:0,minutes:0})
const student=()=>({
  version:1,currentTerm:'0-秋季',enrollmentYear:2026,major:'finance',
  US:{records:{'ENG 1430':record('B+')},rules:'B+ | 3.3 | 是'},
  China:{records:{},rules:''},
  registrations:{'0-秋季':['ENG 1430'],'0-春季':['MATH 1010']}
})

async function chat(t,state){
  const db=await fixture(state,['matins_schedule'])
  t.after(db.close)
  const matins=await prepare(db)
  const api=connect(db,matins.rest)
  t.after(api.restore)
  const provider=t.mock.method(require('../api/_lib/ai-provider'),'invokeChatModel',async()=>assert.fail('Unexpected model request'))
  const account=require('../api/account-status')
  async function turn(question,lang='zh'){
    const r=await api.request(account,{query:{action:'analysis'},body:{stream:true,question,lang,sessionId:matins.session}})
    assert.equal(provider.mock.callCount(),0,question)
    assert.equal(r.code,200,question)
    const events=r.body.trim().split('\n\n')
    assert.match(events.at(-1),/^event: done/,question)
    const data=events.map(d=>JSON.parse(d.split('\ndata: ')[1]))
    return {...data.at(-1),text:data.map(d=>d.text).join('')}
  }
  async function unchanged(){
    assert.ok(matins.charges.every(c=>['reserve','cancel'].includes(c.p_action)))
    assert.deepEqual((await db.db.query('select state,revision from gpaway_account_state where user_id=$1',[db.uid])).rows,[{state,revision:1}])
  }
  const auth={env:require('../api/_lib/supabase').getSupabaseEnv(),user:{id:db.uid},bearer:'Bearer test-token'}
  return {turn,unchanged,auth}
}

test('A missing from the grade scale → short correction → actual grades → term status stays local',async t=>{
  const {turn,unchanged}=await chat(t,student())
  const missing=await turn('如果再拿一门 3 学分 A，我美方 GPA 变多少？')
  assert.match(missing.text,/没有 A 的换算值/)
  assert.deepEqual(missing.cards,[])
  const corrected=await turn('假设是 B+ 呢？')
  assert.match(corrected.text,/3 学分.*B\+.*3\.30/)
  assert.deepEqual(corrected.cards[0].comparisons,[{label:'B+',extraCredits:3,projectedGpa:3.3,delta:0}])
  assert.equal(corrected.cards[0].gradedCredits,6)
  assert.equal(corrected.cards[0].plannedCredits,3)
  const actual=await turn('算了，不用预测了，列出我拿过的成绩就好。')
  assert.match(actual.text,/ENG 1430.*B\+/)
  assert.doesNotMatch(actual.text,/MATH|预计|3 学分/)
  assert.deepEqual(actual.cards,[])
  assert.match((await turn('这个学期我还有几门没出分？')).text,/2026 年秋季.*待出分 0/)
  assert.match((await turn('那下学期呢？')).text,/2027 年春季.*待出分 0\n计划课程.*1.*MATH 1010/)
  assert.match((await turn('我修完的课有哪些？')).text,/ENG 1430/)
  assert.match((await turn('中方没有吗')).text,/中方.*暂无/)
  assert.match((await turn('What is my actual GPA?','en')).text,/US GPA \*\*3\.30/)
  await unchanged()
})

test('short grade edits respect the last explicit scenario and stop at a topic switch',()=>{
  const history=(...q)=>q.flatMap(content=>[{role:'user',content},{role:'assistant',content:'Try an A in a 9-credit course.'}])
  const seed='What would my GPA be if I got an A in a 4-credit course?'
  assert.deepEqual(facts.singleProjection('What about a B+?',history(seed)),{grade:'B+',credits:4})
  assert.deepEqual(facts.singleProjection('那改成 C- 呢？',history(seed,'What about a B+?')),{grade:'C-',credits:4})
  assert.deepEqual(facts.singleProjection('What about 2 credits?',history(seed,'那改成 C- 呢？')),{grade:'C-',credits:2})
  assert.deepEqual(facts.singleProjection('改成三學分呢？',history('如果再拿一門 2 學分 B+，我的中方 GPA 呢？')),
    {system:'China',grade:'B+',credits:3})
  for(const q of ['这学期哪些课还没出成绩？','本學期我還有幾門課沒出分？','Which grades have not been posted yet?']){
    assert.equal(facts.lookupKind(q).mode,'pending',q)
  }
  assert.equal(facts.lookupKind('我这学期的成绩出来了吗？').mode,'status')
  assert.equal(facts.singleProjection('改成三學分呢？',history('如果 ENG 1430 重修拿 B+，GPA 呢？')),undefined)
  for(const stop of ['我的真实 GPA','把下学期课表给我看一下','如果我修两门 3 学分拿 A 或 B，GPA 呢？','不试算了']){
    assert.equal(facts.singleProjection('假設是 B+ 呢？',history(seed,stop)),undefined)
  }
  assert.equal(facts.singleProjection('B+?', [{role:'assistant',content:seed}]),undefined)
  for(const q of ['试算前 GPA 多少','真正的 GPA','我的实际绩点','Show my actual grades']){
    assert.equal(facts.singleProjection(q,history(seed)),undefined)
    assert.ok(facts.lookupKind(q,history(seed)),q)
  }
  for(const q of ['那下学期呢？','对比上学期和这学期的成绩','How can I improve my GPA?','How is a retake calculated?']){
    assert.equal(facts.lookupKind(q,history(seed)),'',q)
  }
})

function repeating(grade=''){
  const state=student()
  state.currentTerm='0-春季'
  state.US.rules=grades.US
  state.US.records['ENG 1430']={...record('C'),retakes:[{term:'0-春季',grade,credit:0}]}
  state.registrations['0-春季'].push('ENG 1430')
  state.China={rules:'C | 2 | 是\nB+ | 3.1 | 是',records:{critical:{...record('C'),retakes:[{term:'0-春季',grade:'',credit:0}]}}}
  return state
}

test('a scheduled retake uses the dashboard replacement forecast even if the grade drops',async t=>{
  const state=repeating()
  const {turn,auth,unchanged}=await chat(t,state)
  const before=dashboard(state)
  const expected=(system,grade)=>{
    const row=before.estimate(system,new Map()).rows.find(r=>r.retryTerm)
    return before.estimate(system,new Map([[row.key,grade]])).value
  }
  const retake=await turn('What would my US GPA be if I retook ENG 1430 and got a B+?','en')
  assert.ok(retake.text.includes(expected('US','B+')))
  assert.match(retake.text,/replaces/)
  assert.deepEqual(retake.cards,[])
  const failing=await turn('那改成 F 呢？')
  assert.ok(failing.text.includes(expected('US','F')))
  assert.match(failing.text,/0\.00/)
  assert.match((await turn('假設是 W 呢？','zh-Hant')).text,/不計入 GPA/)
  assert.match((await turn('若我重修 CNCC 2501 拿 B+，中方 GPA 會是多少？','zh-Hant')).text,/中方累計 GPA.*3\.10/)
  assert.equal(expected('China','B+'),'3.10')
  const extra=await turn('如果再拿一门 3 学分 B+，中方 GPA 是多少？')
  assert.match(extra.text,/中方累计 GPA.*2\.55/)
  assert.equal(extra.cards[0].system,'China')
  assert.match((await turn('What is my actual US GPA?','en')).text,/US.*2\.00/)
  assert.match((await turn('本學期我還有幾門課沒出分？','zh-Hant')).text,/待出分 2.*MATH 1010.*ENG 1430/)
  assert.match((await turn('Which courses do I need to retake?','en')).text,/ENG 1430.*Retake scheduled/)
  const args={scenarios:[{courses:[{code:'ENG 1430',credits:6,grade:'B+'}]}]}
  for(const q of ['帮我预测重修的 GPA','如果我重修 MATH 1010 拿 B+，GPA 呢？','算一门 6 学分 B+ 对 GPA 的影响']){
    const result=await executeTool('calculate_gpa_scenarios',args,{auth,question:q})
    assert.equal(result.result.reason,'retake',q)
    assert.equal(result.card,null)
  }
  await unchanged()
})

test('completed retakes still show both terms but the old failure no longer triggers a retry',async t=>{
  const state=repeating('B+')
  state.US.records['ENG 1430'].grade='F'
  state.China.records={}
  const {turn,auth,unchanged}=await chat(t,state)
  assert.match((await turn('Show my grades for Fall 2026','en')).text,/ENG 1430.*\*\*F\*\*/)
  assert.match((await turn('What about this semester?','en')).text,/ENG 1430.*B\+/)
  assert.match((await turn('我這學期已出分的課有哪些？','zh-Hant')).text,/已出分 1\nENG 1430.*B\+/)
  assert.match((await turn('What was my last semester GPA?','en')).text,/Fall 2026.*0\.00/)
  assert.match((await turn('本学期 GPA 是多少？')).text,/2027 年春季.*3\.30/)
  assert.match((await turn('我哪些课需要重修？')).text,/没有需要核对重修的课程/)
  const {result}=await executeTool('get_student_academic_profile',{},{auth,question:'Do I need to retake any classes?'})
  assert.deepEqual(result.retakeChecks.map(r=>[r.code,r.grade,r.retry]),[['ENG 1430','B+',false]])
  assert.deepEqual(result.courses.filter(c=>c.code==='ENG 1430').map(c=>c.grade),['F','B+'])
  assert.doesNotMatch(JSON.stringify(result),/retakeEstimate|scenarioPoint|qualityPoints|gradeTotals|0-春季|originalCredits/)
  assert.equal(result.usSummary.gpa,dashboard(state).snapshot()[0].gpa)
  await unchanged()
})
