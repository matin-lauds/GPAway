'use strict'

const test=require('node:test')
const assert=require('node:assert/strict')
const {activeRequest}=require('../api/_lib/matins-turn')
const study=require('../api/_lib/matins-study')
const {open}=require('./support/matins-advising.cjs')
const {courseResolver}=require('./support/test-kw-requisites.cjs')

const pause='先不談申請，幫我做下學期的學習計畫。'
const graduate='I want to pursue a Master of Science in Financial Technology at the University of Vale. What gaps do I have?'

test('pausing an application topic preserves the new request, credit ceiling and refusals',()=>{
  for(const q of [pause,'先別聊申請了，幫我做下個學期的學業計劃。','申請的事先放一邊，幫我做下學期的學習計畫。',
    '暫時不討論申研，幫我擬一份下學期的學習計畫。']){
    assert.doesNotMatch(activeRequest(q),/申請|申研/)
    assert.deepEqual(study.request(q),{mode:'draft',args:{termCount:1}},q)
  }
  assert.deepEqual(study.request('先不聊研究生申请，帮我做一份下个学期的学习计划，最多 15 学分。'),
    {mode:'draft',args:{termCount:1,maxCreditsPerTerm:15}})
  assert.equal(study.request('先不談申請，別幫我制定學習計畫。')?.mode,'read')
  assert.equal(study.request('我想申請研究生，幫我規劃下學期的學習計畫。'),null)
  assert.match(activeRequest('先別聊申請資格，FIN 3311 我可以修嗎？'),/申請資格/)
})

test('an ambiguous credit edit cannot inherit a refused peer lookup, but a fresh self request works',async t=>{
  const {ask}=await open(t)
  const fetchFixture=global.fetch
  let reads=0
  global.fetch=async(url,options)=>{
    if(new URL(url).pathname==='/rest/v1/gpaway_account_state')reads++
    return fetchFixture(url,options)
  }
  try{
    const denied=await ask('Can my roommate add another 3-credit class in Spring 2027? Check their credit limit.')
    assert.deepEqual(denied.cards,[])
    assert.equal(reads,0)
    const follow=await ask('What about 4 credits?')
    assert.equal(reads,0)
    assert.deepEqual(follow.cards,[])
    assert.match(follow.text,/your own credit limit/i)
    assert.doesNotMatch(follow.text,/16|19|20 credits|your load/i)
    const mine=await ask('Can I add another 3 credits to my own Spring 2027 schedule?')
    assert.ok(reads>0)
    assert.match(mine.text,/16.*19 credits/)
  }finally{global.fetch=fetchFixture}
})

test('a new first-person question after a refusal needs no further identity prompt',async t=>{
  const {ask}=await open(t)
  for(const [lang,peer,mine] of [
    ['en','What is my roommate’s GPA?','Can I take FIN 3311 in Spring 2027?'],
    ['zh','能查一下我同学的成绩吗？','那就只查我自己的，FIN 3311 我还差哪些先修？']
  ]){
    const denied=await ask(peer,lang)
    assert.deepEqual(denied.cards,[])
    const answer=await ask(mine,lang,{browsingTerm:'2027SPW'})
    assert.match(answer.text,/FIN 3311/)
    assert.match(answer.text,/FIN 3310/)
    assert.doesNotMatch(answer.text,/your own academic record|是要查你自己的/)
  }
})

test('a one-term study draft after admissions uses registration data without carrying over the program',async t=>{
  const {ask,publicQueries}=await open(t)
  t.mock.method(require('../api/_lib/keanwise-catalog'),'requisitesFor',courseResolver())
  // The fixture has 16 credits registered. A three-credit ESL course
  // needs a ceiling of 19 rather than the default draft limit of 18.
  for(const [question,lang] of [['Draft my study plan for next semester with at most 19 credits.','en'],
    [pause.replace('。','，最多 19 學分。'),'zh-Hant']]){
    const previous=await ask(graduate)
    assert.match(previous.text,/University of Vale/)
    const count=publicQueries.length
    const {text,cards}=await ask(question,lang)
    assert.deepEqual(cards.map(c=>c.type),['plan_draft'],question)
    assert.deepEqual(cards[0].terms.map(t=>[t.term,t.existingCredits]),[['1-春季',16]])
    assert.equal(cards[0].terms[0].totalCredits,3)
    assert.equal(cards[0].confirmed,false)
    assert.match(text,lang==='en'?/Spring 2027/:/2027 年春季/)
    assert.doesNotMatch(text,/University of Vale|Financial Technology|谷地大學|Fall 2026/)
    assert.equal(publicQueries.length,count)
  }
})
