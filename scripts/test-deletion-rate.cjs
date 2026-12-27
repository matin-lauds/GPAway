'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const mail=require('../api/_lib/email')
const owner=randomUUID()
const host='privacy.gpaway.cn'
Object.assign(process.env,{GPAWAY_KEY_ROOT:'fixture',GPAWAY_SUPABASE_URL:'https://storage.invalid',
  GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'fixture',GPAWAY_SUPABASE_PUBLISHABLE_KEY:'fixture'})

// 真实处理器配合内存中的 Auth、Rest 及邮件适配器，不向外部发送任何请求。
test('account deletion challenge is issued once per accepted write and fails closed',async t=>{
  let sent=0,mode='',writes=[],issuedAt
  const invalidations=[]
  // 测试内启用虚拟邮件适配器。
  t.mock.method(mail,'mailConfigured',()=>true)
  // 先计入每次发送尝试，区分服务商明确拒绝、超时及受理。
  t.mock.method(mail,'sendRawTransactionalEmail',async()=>{
    sent++
    if(mode==='first-rejected')throw Object.assign(new Error('fixture rejection'),{code:'InvalidSendMail.Spam',rejected:true,status:400})
    if(mode==='resend-timeout')throw new DOMException('fixture timeout','TimeoutError')
    return {id:'accepted'}
  })
  const handle=require('../api/delete-account')
  const prior=new Date(Date.now()-120000).toISOString()
  const row={issued_at:prior,window_start:prior,sent_count:1}
  // 只在内存记录签发和作废的查询条件，核对作废请求不会改动限流计数。
  t.mock.method(global,'fetch',async (url,options)=>{
    const {pathname,searchParams}=new URL(url)
    if(pathname==='/auth/v1/user')return Response.json({id:owner,email:'test@example.invalid'})
    if(pathname.endsWith('/gpaway_session_allowed'))return Response.json(true)
    if(pathname.endsWith('/gpaway_agreement_consents'))return Response.json([{user_id:owner}])
    if(!pathname.endsWith('/gpaway_deletion_codes'))return Response.json([])
    if(options.method==='GET'){
      if(mode==='unavailable')return new Response(null,{status:503})
      if(mode==='malformed')return Response.json([{}])
      if(mode==='recent')return Response.json([{...row,issued_at:new Date().toISOString()}])
      if(mode==='cap')return Response.json([{...row,sent_count:5}])
      return Response.json(mode.startsWith('first')?[]:[row])
    }
    const body=JSON.parse(options.body)
    if(body.consumed===true){
      invalidations.push([options.method,searchParams.get('user_id'),searchParams.get('issued_at'),searchParams.get('consumed'),body])
      return Response.json([{user_id:owner}])
    }
    issuedAt=body.issued_at
    writes.push([options.method,options.headers.Prefer,searchParams.get('user_id'),searchParams.get('issued_at'),body.sent_count])
    return Response.json(mode.endsWith('conflict')?[]:[{user_id:mode==='wrong-owner'?randomUUID():owner}])
  })
  // 封装一次请求，检查实际发信次数及公开错误信息。
  async function requestCode(key,expected,attempts){
    mode=key
    issuedAt=undefined
    const res={code:200,
      /* 忽略测试头。 */ setHeader(){},
      /* 收集响应状态。 */ status(value){this.code=value;return this},
      /* 仅保存返回结果供当前请求断言。 */ json(value){this.payload=value;return this}}
    const before=sent
    await handle({method:'POST',headers:{host,origin:'https://'+host,authorization:'Bearer fixture'},body:{step:'send-code'}},res)
    assert.equal(res.code,expected,key)
    assert.equal(sent-before,attempts,key)
    return res.payload
  }
  for(const [key,expected] of [['unavailable',503],['malformed',503],['recent',429],['cap',429],['first-conflict',429],['resend-conflict',429],['wrong-owner',503],['first',200],['resend',200]]){
    await requestCode(key,expected,expected===200?1:0)
  }
  assert.equal(writes.length,5)
  assert.deepEqual(writes.at(-2),['POST','resolution=ignore-duplicates,return=representation',null,null,1])
  assert.deepEqual(writes.at(-1),['PATCH','return=representation','eq.'+owner,'eq.'+prior,2])
  assert.equal(invalidations.length,0)
  for(const [key,count] of [['first-rejected',1],['resend-timeout',2]]){
    const before=writes.length
    const result=await requestCode(key,503,1)
    assert.notEqual(result.ok,true)
    assert.ok(typeof result.error==='string'&&result.error.length>0)
    assert.doesNotMatch(JSON.stringify(result),/InvalidSendMail|Spam|fixture|TimeoutError/i)
    assert.equal(writes.length,before+1)
    assert.equal(writes.at(-1).at(-1),count)
    assert.ok(Number.isFinite(Date.parse(issuedAt))&&issuedAt!==prior)
    assert.deepEqual(invalidations,[['PATCH','eq.'+owner,'eq.'+issuedAt,'eq.false',{consumed:true}]])
    invalidations.length=0
  }
})
