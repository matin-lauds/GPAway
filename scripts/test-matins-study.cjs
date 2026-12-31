'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const advisor=require('../api/_lib/advisor-intent')
const study=require('../api/_lib/matins-study')
const {executeTool,lookupCourseInfo}=require('../api/_lib/ai-tools')
const {validate}=require('../api/_lib/plan-rules')
const {item,courseResolver}=require('./support/test-kw-requisites.cjs')
const catalog=require('../api/_lib/keanwise-catalog')
const {fixture}=require('./support/test-db.cjs')
const {prepare}=require('./support/test-matins.cjs')
const {connect}=require('./support/test-routes.cjs')

const audit='想看看毕业审核，告诉我还缺哪些，不要生成计划'
const draft='给我排个两学期的学习计划'
const discard='取消这个方案'
const tool='generate_study_plan_draft'
const profile=()=>({
  version:1,major:'finance',currentTerm:'0-秋季',enrollmentYear:2026,
  US:{rules:'B+ | 3.3 | 是',records:{
    'ENG 1430':{status:2,grade:'B+',requirement:'',notes:'',credit:1,confirmed:true,visits:0,minutes:0}
  }},
  China:{records:{},rules:''},registrations:{'0-秋季':['ENG 1430'],'0-春季':['MATH 1010']}
})

test('study requests distinguish audit, draft, withdrawal, section choice and other study tasks',()=>{
  for(const question of [audit,'不要做學習計畫，只看畢業審核','Check graduation requirements, do not generate a plan.']){
    assert.equal(advisor.allowTool(tool,question),false,question)
    assert.ok(advisor.allowTool('run_graduation_audit',question),question)
  }
  for(const [question,expected] of [
    [draft,{termCount:2}],
    [draft+'，先别保存',{termCount:2}],
    ['請幫我做三學期的學習計畫，每學期最多15學分',{termCount:3,maxCreditsPerTerm:15}],
    ['Draft a two-semester study plan',{termCount:2}],
    ['Make me an academic plan for the next three terms with at most 12 credits each',{termCount:3,maxCreditsPerTerm:12}],
    ['Plan my next 2 semesters',{termCount:2}]
  ]){
    assert.deepEqual(study.request(question),{mode:'draft',args:expected},question)
    assert.equal(advisor.route(question),'study',question)
    assert.equal(advisor.allowTool('plan_keanwise_schedule',question),false,question)
    const prior=[{role:'user',content:question}]
    for(const q of [discard,'取消這份草案','Discard that draft','Cancel this plan']){
      assert.equal(advisor.route(q,prior),'study',q)
      assert.equal(study.request(q,prior)?.mode,'discard',q)
      assert.equal(advisor.allowTool(tool,q,prior),false,q)
    }
  }
  const schedule='帮我选 MATH 1010 的下午班，避开周五'
  assert.equal(advisor.route(schedule,[{role:'user',content:draft}]),'schedule')
  assert.equal(study.request(discard,[{role:'user',content:schedule}]),null)
  assert.equal(study.request(discard)?.mode,'ambiguous')
  for(const q of [schedule,'先别取消这个方案','取消我的日历订阅','取消注册的 MATH 1010','怎么制定学业计划',
    'Please draft an exam study plan','Make a study plan without ECON 1020','帮我制定明年春季的学业计划，先修 ACCT 2200',
    'Draft a plan for two terms including summer','Can you explain my study plan?']){
    assert.equal(study.request(q,[{role:'user',content:draft}]),null,q)
  }
})

test('the existing planning rules validate all selected terms, registered credits and co-requisite groups',async t=>{
  t.mock.method(catalog,'requisitesFor',courseResolver({'ENG 1300':[item('ESL*0305','either')]}))
  const state=profile()
  const auth={user:{id:'local'},env:{url:'https://db.example.invalid'}}
  t.mock.method(global,'fetch',async url=>{
    assert.equal(url.hostname,'db.example.invalid')
    assert.equal(url.pathname,'/rest/v1/gpaway_account_state')
    return Response.json([{state,revision:1}])
  })
  const make=async(args={},question=draft,lang='zh')=>(await executeTool(tool,args,{auth,question,lang})).card
  const plan=await make()
  assert.deepEqual(plan.terms.map(t=>t.term),['0-春季','1-秋季'])
  assert.equal(plan.terms[0].existingCredits,3)
  assert.ok(plan.terms.every(t=>t.existingCredits+t.totalCredits<=18))
  assert.deepEqual(validate(state,plan.terms,lookupCourseInfo).errors,[])
  const codes=t=>t.courses.map(c=>c.code)
  assert.ok(!plan.terms.flatMap(codes).some(code=>['ENG 1430','MATH 1010'].includes(code)))
  assert.ok(plan.terms.some(t=>codes(t).includes('ENG 1300')&&codes(t).includes('ESL 0305')))
  const smaller=await make({targetTerms:['2027SPW','2027FAW'],maxCreditsPerTerm:17},draft+'，每学期最多 12 学分')
  assert.deepEqual(smaller.terms.map(t=>t.term),['0-春季','1-秋季'])
  assert.ok(smaller.terms.every(t=>t.existingCredits+t.totalCredits<=12))
  const explicit=await make({targetTerms:['Spring 2028']},'Plan for spring 2028','en')
  assert.deepEqual(explicit.terms.map(t=>t.term),['1-春季'])
  assert.deepEqual((await make({targetTerms:['2025FAW']})).terms,[])
  state.currentTerm='3-春季'
  assert.deepEqual((await make()).terms,[])
})

test('audit → two-semester draft → discard works with no provider for the last two turns and no enrollment changes',async t=>{
  const state=profile()
  t.mock.method(catalog,'requisitesFor',courseResolver())
  const f=await fixture(state,['matins_schedule'])
  t.after(f.close)
  const matins=await prepare(f)
  const api=connect(f,matins.rest)
  t.after(api.restore)
  let calls=0
  t.mock.method(require('../api/_lib/ai-provider'),'invokeChatModel',async(env,{tools,messages})=>{
    assert.ok(++calls<=2,'Only the audit needs the synthetic provider')
    assert.ok(tools.some(t=>t.function.name==='run_graduation_audit'))
    assert.ok(!tools.some(t=>t.function.name===tool))
    return messages.at(-1).role==='tool'?{content:'当前学分未满。'}:
      {toolCalls:[{id:'audit',type:'function',function:{name:'run_graduation_audit',arguments:'{}'}}]}
  })
  const account=require('../api/account-status')
  async function turn(question,lang='zh'){
    const r=await api.request(account,{query:{action:'analysis'},body:{stream:true,question,lang,sessionId:matins.session}})
    assert.equal(r.code,200)
    const events=r.body.trim().split('\n\n')
    assert.match(events.at(-1),/^event: done/)
    const data=events.map(d=>JSON.parse(d.split('\ndata: ')[1]))
    return {...data.at(-1),text:data.map(d=>d.text).join('')}
  }
  assert.equal((await turn(audit)).cards[0].type,'graduation_audit')
  const proposal=await turn(draft)
  assert.deepEqual(proposal.cards.map(c=>c.type),['plan_draft'])
  assert.deepEqual(proposal.cards[0].terms.map(t=>t.term),['0-春季','1-秋季'])
  assert.match(proposal.text,/2027 年春季.*含已登记共/)
  assert.doesNotMatch(proposal.text,/0-春季|1-秋季/)
  const abandon=await turn(discard)
  assert.deepEqual(abandon.cards,[])
  assert.match(abandon.text,/不保存即可/)
  assert.doesNotMatch(abandon.text,/注册课程|移除|删除/)
  assert.deepEqual(matins.charges.map(c=>c.p_action),['reserve','finish','reserve','cancel','reserve','cancel'])
  assert.match((await turn('Draft a two-semester study plan','en')).text,/Spring 2027/)
  assert.match((await turn('Cancel this plan','en')).text,/Undo save/)
  assert.match((await turn('給我一份兩學期的學習計畫','zh-Hant')).text,/學習計[劃畫]/)
  assert.match((await turn('取消這個方案','zh-Hant')).text,/撤銷儲存/)
  assert.equal(calls,2)
  const current=(await f.db.query('select state,revision from gpaway_account_state where user_id=$1',[f.uid])).rows[0]
  assert.deepEqual(current,{state,revision:1})
})
