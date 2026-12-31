'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const models=require('../api/_lib/ai-models')
const budget=require('../api/_lib/ai-budget')
const health=require('../api/_lib/model-health')
function model(id,provider='scnet',caps={}){
  return {model_id:id,slug:provider+':'+id,provider,family:id.split('-')[0],effective_enabled:true,
    display_name:id,capabilities:{type:'chat',tools:true,streaming:true,...caps}}
}
const ok=()=>Response.json({choices:[{message:{content:'done'},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:2,total_tokens:7}})
// 用本地响应替代模型注册表、服务预算和网络请求。
function fixture(t,entries,respond,reserve){
  const calls=[]
  t.mock.method(models,'getModelRegistry',async()=>({_rawModels:entries,defaults:{chat:entries[0].slug}}))
  t.mock.method(models,'resolveCredentials',()=>({baseUrl:'https://example.invalid',apiKey:'fixture'}))
  const fx={rate:7,source:'test'}
  t.mock.method(budget,'reserveScnetBudget',reserve||asyncDefaultBudget)
  // 默认场景可正常预留预算。
  async function asyncDefaultBudget(){return {allowed:true,fx}}
  t.mock.method(budget,'releaseScnetBudget',async()=>({ok:true}))
  t.mock.method(budget,'settleScnetBudget',async()=>({ok:true}))
  t.mock.method(budget,'getFxRateCnyPerUsd',async()=>fx)
  t.mock.method(global,'fetch',async(_,opts)=>{
    const body=JSON.parse(opts.body)
    calls.push(body)
    return respond(body,calls.length)
  })
  delete require.cache[require.resolve('../api/_lib/ai-provider')]
  const {invokeChatModel}=require('../api/_lib/ai-provider')
  return {calls,run:(extra={})=>invokeChatModel({},{
    messages:[{role:'user',content:'test'}],requestedSlug:entries[0].slug,stream:true,
    tools:[{type:'function',function:{name:'catalog'}}],...extra
  })}
}
for(const [from,to] of [['GLM-5.4','GLM-5.2'],['Kimi-K3.1-Pro','Kimi-K3']]){
  test(from+' 401 cools down and uses compatible sibling',async t=>{
    const {calls,run}=fixture(t,[model(from),model(to)],(_,n)=>n===1?new Response('',{status:401}):ok())
    const result=await run()
    assert.equal(result.model,to)
    assert.equal(result.fallbackInfo.fromModel,from)
    assert.deepEqual(calls.map(c=>c.model),[from,to])
    assert.ok((await health.unavailableModels({})).has('scnet:'+from))
  })
}
test('unsupported stream_options retries without losing tools',async t=>{
  const {calls,run}=fixture(t,[model('X')],(_,n)=>n===1?new Response('unsupported stream_options',{status:422}):ok())
  assert.equal((await run()).content,'done')
  assert.equal(calls[1].stream_options,undefined)
  assert.equal(calls[1].stream,true)
  assert.deepEqual(calls[0].tools,calls[1].tools)
})
test('disabled, unauthorized and non-vision fallbacks excluded',async t=>{
  const {calls,run}=fixture(t,[model('X-1','scnet',{vision:true}),model('X-2'),{...model('X-3','scnet',{vision:true}),effective_enabled:false},model('DeepSeek','deepseek',{vision:true})],()=>new Response('',{status:503}))
  await assert.rejects(run({requireVision:true,authorizedProviders:['scnet']}),/兼容模型/)
  assert.equal(calls.length,1)
})
test('content refusal and abort never retry',async t=>{
  const {calls,run}=fixture(t,[model('A-1'),model('A-2')],()=>new Response('content_policy_violation',{status:403}))
  await assert.rejects(run(),/filtered/)
  await assert.rejects(run({signal:AbortSignal.abort()}),{name:'AbortError'})
  assert.equal(calls.length,1)
})
test('empty result hands usage to quota collector before fallback',async t=>{
  const {run}=fixture(t,[model('B-1'),model('B-2')],(_,n)=>n===1?Response.json({choices:[{message:{content:''}}],usage:{total_tokens:6}}):ok())
  let tokens=0
  const result=await run({onEmptyUsage:u=>{tokens+=u.total_tokens}})
  assert.equal(result.content,'done')
  assert.equal(tokens+result.usage.total_tokens,13)
})

// 检验跨事件的推理块、未闭合标记，以及流末没有多余换行的普通正文。
test('SSE and stored replies omit reasoning across every delta boundary',async t=>{
  const raw='先看<think>内部记录</think>学分<THINK>内部记录</THINK>与绩点。'
  let chunks=[]
  const {run}=fixture(t,[model('privacy')],()=>{
    // 构造内存事件流，不访问真实供应商。
    const events=chunks.map(content=>'data: '+JSON.stringify({choices:[{delta:{content,reasoning_content:'private'}}]}))
    return new Response(events.join('\n\n'),{headers:{'Content-Type':'text/event-stream'}})
  })
  for(const [text,expected] of [[raw,'先看学分与绩点。'],['保留正文<think>内部记录','保留正文'],['1 < 2，A > B','1 < 2，A > B']]){
    const {stripThinkingTags}=require('../api/_lib/ai-provider')
    assert.equal(stripThinkingTags(text),expected)
    for(let i=0;i<text.length;i++){
      chunks=i?[text.slice(0,i),text.slice(i)]:Array.from(text)
      let streamed=''
      const result=await run({onDelta:piece=>{streamed+=piece}})
      assert.equal(streamed,expected)
      assert.equal(result.content,expected)
    }
  }
})

// 明确用尽预算后正常结束事件流，且只取消本次未实际使用的额度预留。
test('confirmed budget exhaustion ends chat with a local answer and releases the slot',async t=>{
  const {randomUUID}=require('node:crypto')
  const uid=randomUUID(), sessionId=randomUUID()
  const {calls}=fixture(t,[model('B-1'),model('B-2')],ok,async()=>({allowed:false,reason:'budget_limit_reached'}))
  const provider=global.fetch
  t.mock.method(global,'fetch',async (url,opts)=>{
    if(url.hostname!=='db.invalid')return provider(url,opts)
    if(url.pathname.endsWith('/gpaway_ai_consents'))return Response.json([{user_id:uid,consent_version:require('../api/_lib/ai-consent').CURRENT_AI_CONSENT_VERSION,status:'granted'}])
    if(url.pathname.endsWith('/gpaway_ai_sessions'))return Response.json([{id:sessionId}])
    return Response.json([])
  })
  delete require.cache[require.resolve('../api/_lib/ai-orchestrator')]
  const {handleStreamChat}=require('../api/_lib/ai-orchestrator')
  const events=[],actions=[]
  const res={
    /* 接收模拟响应头和事件注册。 */ setHeader(){}, /* 接收 close 监听。 */ on(){},
    /* 保存流事件。 */ write(s){events.push(s)},
    /* 标记结束。 */ end(){this.writableEnded=true}
  }
  // 模拟只需发放一次的学生会话额度。
  async function quota(action){
    actions.push(action)
    return {status:'ok',availableTokens:100000,meter:{remainingPercent:100}}
  }
  await handleStreamChat({body:{question:'课程学分如何计算？',sessionId}},res,
    {env:{url:'https://db.invalid',serviceKey:'fixture'},user:{id:uid}},
    {quota,requestId:randomUUID(),startedAt:Date.now()})
  assert.deepEqual(actions,['reserve','cancel'])
  assert.equal(calls.length,0)
  assert.equal(res.writableEnded,true)
  assert.match(events.join(''),/event: delta/)
  assert.match(events.at(-1),/event: done[^]*"degraded":true/)
  assert.doesNotMatch(events.join(''),/event: error/)
})

// 预算服务异常、无效响应和模型故障不能改写成用户额度耗尽。
test('unconfirmed budget checks fail closed and mixed errors remain service failures',async t=>{
  let budgetResult
  const {calls,run}=fixture(t,[model('B-1'),model('DeepSeek','deepseek')],ok,async()=>budgetResult)
  for(budgetResult of [null,{}, {allowed:'false'}, {allowed:true,reason:'no_db_env'}, {allowed:false,reason:'budget_check_unavailable'}]){
    await assert.rejects(run(),{status:503})
  }
  assert.equal(calls.length,0)
  budgetResult={allowed:false,reason:'voucher_exhausted'}
  await assert.rejects(run({authorizedProviders:['scnet']}),{status:402,code:'quota'})
  assert.equal((await run()).provider,'deepseek')
  assert.equal(calls.length,1)
})

// 非预算故障仍需提示服务不可用。
test('a model failure alongside a quota denial does not count as pure exhaustion',async t=>{
  const {run}=fixture(t,[model('B-1'),model('DeepSeek','deepseek')],()=>new Response('',{status:503}),
    async()=>({allowed:false,reason:'budget_limit_reached'}))
  await assert.rejects(run(),{status:503,code:'models_unavailable'})
})

// 相同视觉块用量估算与图像的 Base64 字符数无关，优先使用模型回报的真实用量。
test('missing vision usage is consistent with token reservation regardless of encoded length',async t=>{
  const {allowedOutput}=require('../api/_lib/ai-guard')
  let usage
  const {run}=fixture(t,[model('vision','scnet',{vision:true})],()=>Response.json({choices:[{message:{content:'ok'}}],usage}))
  // 仅变更图像编码长度，保持文字和模型输入结构相同。
  const image=n=>[{role:'user',content:[{type:'image_url',image_url:{url:'x'.repeat(n)}}]}]
  const totals=[]
  for(const size of [200,120000]){
    const messages=image(size)
    const capacity=allowedOutput({availableTokens:10000},0,messages,null,2200)
    const result=await run({requireVision:true,messages,tools:null,tokenCap:()=>capacity})
    assert.equal(result.usage.prompt_tokens+capacity+512,10000)
    totals.push(result.usage.total_tokens)
    usage={}
  }
  assert.equal(totals[0],totals[1])
  usage={prompt_tokens:99,completion_tokens:1,total_tokens:100}
  assert.equal((await run({requireVision:true,messages:image(120000)})).usage.total_tokens,100)
})
