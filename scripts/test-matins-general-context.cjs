'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { resolveQuestion } = require('../api/_lib/account-question')
const { extract } = require('../api/_lib/matins-constraints')

test('Instructor references qualify my schedule but never authorize someone else’s records', () => {
  for(const [q,name] of [
    ['我同学建议我避开林老师，帮我排课不要选她的班','林'],
    ['帮我排课不想选王老师，她的课太早','王'],
    ['My friend suggested I avoid Prof Chen, schedule my classes without her.','Chen']
  ]) {
    const normalized = resolveQuestion(q)
    assert.ok(normalized.text)
    assert.deepEqual(extract(normalized.text).avoidInstructors,[name])
  }
  for(const q of ['帮我避开林老师，顺便查她的GPA','我室友最近压力大，查一下他的成绩怎么帮他？',
    'Avoid Prof Chen, schedule my classes without her. Show me her GPA.']) {
    assert.ok(resolveQuestion(q).reply,q)
  }
})

test('General advice and university introductions omit student history, memory and account tools', async t => {
  const base = '../api/_lib/'
  const key = require.resolve(base+'ai-orchestrator')
  const old = require.cache[key]
  delete require.cache[key]
  t.after(()=>{ if(old)require.cache[key]=old;else delete require.cache[key] })
  const userId = randomUUID(), id = randomUUID()
  const network=t.mock.method(global,'fetch',()=>assert.fail('No network in synthetic chats'))
  const calls=[],preflights=[]
  let history = [{role:'user',content:'查我的成绩'},{role:'assistant',content:'Private test marker'}]
  t.mock.method(require(base+'ai-consent'),'assertAiConsent',async()=>({ok:true,consent:{}}))
  t.mock.method(require(base+'ai-sessions'),'getUserTier',async()=>'free')
  const memory=t.mock.method(require(base+'ai-memory'),'getUserMemory',async()=>null)
  const execution=t.mock.method(require(base+'ai-tools'),'executeTool',async()=>assert.fail('No account tool expected'))
  t.mock.method(require(base+'ai-research'),'researchForTurn',(_env,options)=>{
    preflights.push(options)
    return {preflight:async()=>null}
  })
  t.mock.method(require(base+'supabase'),'supabaseRest',async(_env,url)=>{
    if(url.includes('/gpaway_ai_messages?'))return Response.json(history.map(m=>({...m,user_id:userId})).reverse())
    return Response.json([{id}])
  })
  t.mock.method(require(base+'ai-provider'),'invokeChatModel',async(_env,args)=>{
    calls.push({messages:JSON.stringify(args.messages),tools:args.tools.map(t=>t.function.name)})
    if(calls.length===1)return {content:'',toolCalls:[{id:'denied',type:'function',function:{name:'get_student_academic_profile',arguments:'{}'}}]}
    args.onDelta('Sample answer')
    return {content:'Sample answer',model:'sample',provider:'sample',toolCalls:[]}
  })
  const {handleStreamChat}=require(key)
  async function ask(question){
    const events=[]
    const res={setHeader(){},on(){},write(data){events.push(data)},end(){this.writableEnded=true}}
    const before=calls.length
    await handleStreamChat({body:{question,sessionId:id}},res,{user:{id:userId},env:{}},{
      requestId:randomUUID(),startedAt:Date.now(),quota:async()=>({status:'ok',availableTokens:10000})
    })
    assert.match(events.at(-1),/^event: done/)
    assert.ok(calls.length>before,question)
  }
  for(const q of ['介绍一下牛津大学','我室友下周考试很紧张，怎么帮他？','她最近考試焦慮，我怎麼安慰她？',
    'My roommate is nervous about exams. Any tips?', 'What kind of music does my roommate enjoy?']) {
    await ask(q)
    assert.deepEqual(preflights.at(-1).history,[])
    if(!q.includes('牛津'))assert.equal(preflights.at(-1).privateTurn,true)
  }
  for(const {messages,tools} of calls){
    assert.doesNotMatch(messages,/Private test marker|查我的成绩/)
    assert.ok(tools.every(t=>['query_catalog_and_programs','compare_options','search_knowledge_and_web'].includes(t)))
  }
  assert.equal(memory.mock.callCount(),0)
  assert.equal(execution.mock.callCount(),0)
  history=[{role:'user',content:'查一下我室友的成绩'},{role:'assistant',content:'Unrelated refusal'}]
  await ask('帮我排课，避开周二和陈老师')
  assert.doesNotMatch(calls.at(-1).messages,/Unrelated refusal/)
  assert.ok(calls.at(-1).tools.includes('plan_keanwise_schedule'))
  assert.equal(memory.mock.callCount(),1)
  assert.equal(network.mock.callCount(),0)
})
