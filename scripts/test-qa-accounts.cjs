'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { isQaAccount, inlineChallenge } = require('../api/_lib/qa-account')
const id = randomUUID()
const email = 'test-fixture@gpaway.cn'
const user = {id, email, email_confirmed_at: new Date().toISOString(),
  app_metadata: {gpaway_qa_id:id, gpaway_qa_email:email}}
const auth = {verified:true, suspended:false, user}

test('QA entitlement requires server metadata bound to this verified user and email', () => {
  assert.equal(inlineChallenge(auth),true)
  for (const changed of [
    {id:randomUUID()}, {email:'test-other@gpaway.cn'}, {email_confirmed_at:null},
    {deleted_at:'deleted'}, {app_metadata:{}}, {app_metadata:null,user_metadata:user.app_metadata},
    {email:'person@example.org',app_metadata:{gpaway_qa_id:id,gpaway_qa_email:'person@example.org'}}
  ]) assert.equal(isQaAccount({...user,...changed}),false)
  assert.equal(inlineChallenge({...auth,verified:false}),false)
  assert.equal(inlineChallenge({...auth,suspended:true}),false)
  assert.equal(inlineChallenge(null),false)
})

test('only authenticated QA requests receive one-time challenges without mail', async t => {
  Object.assign(process.env,{GPAWAY_ADMIN_APPROVER_EMAIL:'qa@example.invalid',GPAWAY_KEY_ROOT:'fixture',GPAWAY_SUPABASE_URL:'https://db.invalid',
    GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'fixture',GPAWAY_SUPABASE_PUBLISHABLE_KEY:'fixture'})
  const mail = require('../api/_lib/email')
  let current = user, issued = true, sent = 0
  t.mock.method(mail,'mailConfigured',()=>true)
  t.mock.method(mail,'sendRawTransactionalEmail',async()=>{sent++;return {id:'accepted'}})
  const major = require('../api/major-change')
  const totp = require('../api/user-totp')
  const remove = require('../api/delete-account')
  const writes = []
  t.mock.method(global,'fetch',async (url,options) => {
    const path = new URL(url).pathname.split('/').pop()
    if (path==='user') return Response.json(current)
    if (path==='gpaway_session_allowed') return Response.json(true)
    if (path==='gpaway_agreement_consents') return Response.json([{user_id:id}])
    if (options.method==='GET') return Response.json([])
    const body = JSON.parse(options.body)
    writes.push(body)
    if (path==='gpaway_issue_major_change_code') return Response.json(issued)
    if (path==='gpaway_deletion_codes') return Response.json([{user_id:id}])
    if (path==='gpaway_user_totp_codes') return Response.json([])
    throw Error('Unexpected write '+path)
  })
  async function request(handler,body,host='gpaway.cn') {
    const res={code:200,setHeader(){},status(code){this.code=code;return this},json(data){this.data=data;return this}}
    await handler({method:'POST',headers:{host,origin:'https://'+host,authorization:'Bearer fixture'},body},res)
    return res
  }
  const change = {step:'code',major:'biology'}
  for (const [handler,body,host] of [
    [major,change], [remove,{step:'send-code'},'privacy.gpaway.cn'],
    ...['export','bind','disable','passkey_bind','passkey_disable','passkey_delete'].map(purpose=>[totp,{action:'send-code',purpose}])
  ]) {
    const before = writes.length
    const res = await request(handler,body,host)
    assert.equal(res.code,200,JSON.stringify(body))
    assert.match(res.data.inlineCode,/^\d{6}$/)
    assert.equal(writes.length,before+1)
    assert.match(writes.at(-1).digest || writes.at(-1).proof,/^[a-f0-9]{64}$/)
  }
  assert.equal(sent,0)
  issued=false
  assert.equal((await request(major,change)).code,429)
  assert.equal((await request(totp,{action:'send-code',purpose:'login_fallback'})).code,403)
  issued=true
  current={...user,app_metadata:{},user_metadata:user.app_metadata}
  const normal = await request(major,{...change,app_metadata:user.app_metadata})
  assert.deepEqual(normal.data,{ok:true})
  assert.equal(sent,1)
})

test('REST service credentials stay on the configured REST origin with redirects disabled', async t => {
  const {supabaseRest}=require('../api/_lib/supabase')
  const env={url:'https://db.invalid',serviceKey:'fixture'}
  let calls=0
  t.mock.method(global,'fetch',async (url,opt)=>{
    assert.equal(url.origin,env.url)
    assert.equal(opt.redirect,'error')
    calls++
    return Response.json([])
  })
  await supabaseRest(env,'/rest/v1/accounts')
  for(const path of ['https://other.invalid/rest/v1/foo','/auth/v1/user','/rest/v1/../../other'])
    await assert.rejects(supabaseRest(env,path),/Invalid Supabase REST target/)
  assert.equal(calls,1)
})

test('model credentials are scoped to their provider and saved endpoint', async t=>{
  const {resolveCredentials,testModelConfig}=require('../api/_lib/ai-models')
  const {validateCustomBaseUrl}=require('../api/_lib/ai-crypto')
  const {handleAdminAi}=require('../api/_lib/admin-ai')
  process.env.SCNET_API_KEY='fixture'
  process.env.DEEPSEEK_API_KEY='fixture'
  const other='https://new.invalid'
  const calls=[]
  t.mock.method(global,'fetch',async (url,opts)=>{
    calls.push([url.origin,opts.method,url.searchParams.get('slug')])
    return Response.json([{provider:'custom',slug:'override:example',base_url:'https://old.invalid',api_key_enc:'fixture'}])
  })
  for(const provider of ['scnet','deepseek']){
    assert.equal(resolveCredentials({provider,base_url:other}),null)
    assert.equal((await testModelConfig({provider,baseUrl:other})).ok,false)
    assert.ok(resolveCredentials({provider}))
  }
  for(const url of ['https://[::1]','https://[::ffff:127.0.0.1]','https://localhost.'])
    assert.equal(validateCustomBaseUrl(url).ok,false)
  const res={status(code){this.code=code;return this},json(data){this.data=data}}
  await handleAdminAi({method:'POST',body:{modelId:'example',displayName:'test',provider:'custom',
    baseUrl:other,overrideOf:'example',skipTest:true}},res,{url:'https://db.invalid',serviceKey:'fixture'},{},'ai-model-save')
  assert.equal(res.code,400)
  assert.deepEqual(calls,[['https://db.invalid','GET','eq.override:example']])
})
