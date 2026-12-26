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
  let sent=0,mode='',writes=[]
  t.mock.method(mail,'mailConfigured',()=>true)
  t.mock.method(mail,'sendRawTransactionalEmail',async()=>{sent++})
  const handle=require('../api/delete-account')
  const prior=new Date(Date.now()-120000).toISOString()
  const row={issued_at:prior,window_start:prior,sent_count:1}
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
    writes.push([options.method,options.headers.Prefer,searchParams.get('user_id'),searchParams.get('issued_at'),JSON.parse(options.body).sent_count])
    return Response.json(mode.endsWith('conflict')?[]:[{user_id:mode==='wrong-owner'?randomUUID():owner}])
  })
  for(const [key,expected] of [['unavailable',503],['malformed',503],['recent',429],['cap',429],['first-conflict',429],['resend-conflict',429],['wrong-owner',503],['first',200],['resend',200]]){
    mode=key
    const res={code:200,
      /* 忽略测试头。 */ setHeader(){},
      /* 收集响应状态。 */ status(value){this.code=value;return this},
      /* 仅验证结果，不记录验证码。 */ json(){return this}}
    const before=sent
    await handle({method:'POST',headers:{host,origin:'https://'+host,authorization:'Bearer fixture'},body:{step:'send-code'}},res)
    assert.equal(res.code,expected,key)
    assert.equal(sent-before,expected===200?1:0,key)
  }
  assert.equal(writes.length,5)
  assert.deepEqual(writes.at(-2),['POST','resolution=ignore-duplicates,return=representation',null,null,1])
  assert.deepEqual(writes.at(-1),['PATCH','return=representation','eq.'+owner,'eq.'+prior,2])
})
