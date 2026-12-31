'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {readFileSync} = require('node:fs')
const {createClient} = require('@supabase/supabase-js')
const release = require('../api/_lib/consent-release.json')
const code = readFileSync('assets/cloud-account-entry.js','utf8').replace(/^import .*;$/gm,'')
const origin = 'https://gpaway.cn'
const key = 'sb-mock-auth-token'
const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url')

class Store {
  getItem(k) { return this[k] ?? null }
  setItem(k,value) { this[k] = value }
  removeItem(k) { delete this[k] }
}

function session(id,sid=id+'-login') {
  const exp = Math.floor(Date.now()/1000)+3600
  const user = {id,email:id+'@example.invalid',identities:[{provider:'email'}]}
  const token = encode({typ:'JWT',alg:'none'})+'.'+encode({session_id:sid,sub:id,exp})+'.bW9jaw'
  return {user,access_token:token,expires_at:exp,expires_in:3600,token_type:'bearer',refresh_token:'test-'+sid}
}

// 运行实际浏览器入口和 SDK。所有网络操作都由本地响应完成，仅记录操作名和模拟账号。
async function start(t,opts={}) {
  const calls=[],clients=[],events={},localStorage=new Store(),sessionStorage=new Store()
  const result={calls,localStorage,sessionStorage,opts,errors:[]}
  const location = {href:origin+'/app',origin,hostname:'gpaway.cn',protocol:'https:',pathname:'/app',search:'',reload(){result.reload=true}}
  const window = {location,sessionStorage,addEventListener(type,handler){(events[type]??=[]).push(handler)},
    __gpawayEnterCloud(account){window.__gpawayActiveAccount=account},
    __gpawayShowAuthError(message){result.errors.push(message)},
    GPAwaySessionRequests:{
      withSessionLock:send=>opts.lock?opts.lock(send):send(),remembered:()=>opts.remembered??true,
      takeInitial:()=>opts.initial ? Promise.resolve(opts.initial) : null,
      sharedSession:async (ticket,owner,bootstrap,signal)=>{
        calls.push({action:ticket,owner})
        if(opts.shared)return opts.shared(signal)
        return new Response(null,{status:401})
      }
    }}
  const send = async (url,options={})=>{
    const path=new URL(url,origin), body=JSON.parse(options.body||'{}')
    const headers=new Headers(options.headers)
    const token=headers.get('Authorization')?.split('.')[1]
    const owner=token ? JSON.parse(Buffer.from(token,'base64url')).sub : body.email?.split('@')[0]
    const action=body.ticket || body.eventType || path.searchParams.get('action') || path.pathname
    calls.push({action,owner})
    opts.onRequest?.(action,options.method)
    if(action==='/api/cloud-config')return Response.json({url:'https://mock.invalid',key:'test'})
    if(action==='auth-attempt' && opts.wait)await opts.wait
    if(action==='/auth/v1/token'||action==='/auth/v1/verify')return Response.json(session(owner,opts.credentialSid))
    if(action==='/auth/v1/logout' && opts.waitLogout)await opts.waitLogout
    if(action==='/auth/v1/logout' && opts.failRevoke && path.searchParams.get('scope')==='others')return Response.json({}, {status:400})
    if(action==='issue'){
      assert.equal(headers.get('X-GPAway-Account'),owner)
      if(opts.bootstrapOutage && body.callbackProvider)return new Response(null,{status:503})
      if(opts.bootstrapOutage){
        opts.retryStarted?.()
        await opts.waitRetry
        opts.remembered=true
      }
      if(opts.waitIssue)await opts.waitIssue
      if(opts.blockIssue)return new Response(null,{status:403})
      return Response.json({ok:true,userId:owner,issued:true,initial:{...release,cloud:opts.noState?null:opts.cloud||{state:{owner},revision:1}}})
    }
    if(action==='status')return opts.failTotp?new Response(null,{status:503}):Response.json({ok:true,enabled:!!opts.challenge,verified:!opts.challenge})
    if(opts.bootstrapOutage && action==='/rest/v1/rpc/gpaway_is_suspended')return Response.json(false)
    if(opts.bootstrapOutage && action==='/rest/v1/gpaway_agreement_consents')return Response.json([{user_id:owner}])
    if(opts.bootstrapOutage && action==='/rest/v1/gpaway_account_state')return Response.json([{user_id:owner,revision:1,state:{owner}}])
    if(action==='/auth/v1/user' && opts.failAdopt && options.method==='GET' && calls.some(call=>call.action==='password-changed'))return Response.json({}, {status:400})
    if(action==='/auth/v1/user')return Response.json(session(owner).user)
    if(action==='/rest/v1/rpc/gpaway_prepare_credential')return Response.json('test-permit')
    if(['auth-attempt','password-changed','/auth/v1/logout','login','clear','mail-locale'].includes(action))return Response.json({ok:true})
    throw Error('Unexpected mock operation '+action)
  }
  t.mock.method(global,'fetch',send)
  const document={cookie:'',addEventListener:window.addEventListener,getElementById(id){
    if(id==='auth-page')return {addEventListener(type,handler){events['form-'+type]=[handler]}}
  }}
  const env = {release,window,location,localStorage,AbortController,document,
    setTimeout:opts.timer||setTimeout,clearTimeout,URL,URLSearchParams,crypto:require('node:crypto').webcrypto,atob,Request,Response,AbortSignal,fetch:send,
    navigator:{onLine:true},createClient(...args){const client=createClient(...args);clients.push(client);return client}}
  t.after(async()=>{for(const client of clients)await client.auth.stopAutoRefresh()})
  vm.runInNewContext(code,env)
  assert.equal(await window.__gpawayCloudReady,true)
  return {...result,window,cloud:window.__gpawayCloud,events,action:name=>calls.filter(c=>c.action===name)}
}

test('email OTP is pending until finish, which verifies and issues once and binds the stored user',async t=>{
  const app=await start(t)
  const {cloud,window,sessionStorage,localStorage}=app
  await cloud.verifyEmailCode('alpha@example.invalid','123456')
  assert.equal(await window.__gpawayGetAccessToken(),'')
  assert.equal(app.action('issue').length,0)
  await assert.rejects(cloud.setVerifiedPassword('test-input'))
  await assert.rejects(cloud.passwordLogin('beta@example.invalid','test-input'))
  await cloud.finishEmailLogin()
  assert.equal(app.action('issue').length,1)
  assert.equal(app.action('status').length,1)
  assert.equal(window.__gpawayActiveAccount.keyId,'cloud-alpha')
  assert.equal(JSON.parse(sessionStorage.getItem(key)).refresh_token,'gpaway:alpha:alpha-login')
  assert.equal(JSON.parse(localStorage.getItem('gpaway.v1:cloud-alpha')).owner,'alpha')
  assert.equal(localStorage.getItem('gpaway.v1:cloud-beta'),null)
  assert.ok(await window.__gpawayGetAccessToken())
})

test('reset, cancellation and failed sensitive checks cannot touch a different shared session',async t=>{
  const app=await start(t)
  const {cloud,window,sessionStorage}=app
  await cloud.verifyEmailCode('alpha@example.invalid','123456','recovery')
  await assert.rejects(cloud.finishEmailLogin())
  await cloud.setVerifiedPassword('test-input')
  await cloud.discardPending()
  assert.equal(app.action('password-changed').length,1)
  assert.equal(sessionStorage.getItem(key),null)
  assert.equal(app.action('clear').length,0)
  assert.equal(app.action('issue').length,0)
  await cloud.passwordLogin('beta@example.invalid','test-input')
  const saved=sessionStorage.getItem(key)
  app.opts.failTotp=true
  await assert.rejects(cloud.changePassword('old-input','new-input'),{code:'totp_status'})
  assert.equal(sessionStorage.getItem(key),saved)
  assert.equal(app.action('clear').length,0)
  assert.equal(window.__gpawayActiveAccount.keyId,'cloud-beta')
  await cloud.discardPending()
  assert.equal(sessionStorage.getItem(key),saved)
})

test('cancelling a password challenge signs out only the temporary session before any update',async t=>{
  const app=await start(t)
  await app.cloud.passwordLogin('alpha@example.invalid','test-input')
  const saved=app.sessionStorage.getItem(key)
  Object.assign(app.opts,{challenge:true,credentialSid:'temporary'})
  let allowed
  app.window.__gpawayPromptTotpChallenge=async (_email,_token,cancel)=>{allowed=cancel;return false}
  await assert.rejects(app.cloud.changePassword('old-input','new-input'),{code:'totp_cancelled'})
  assert.equal(allowed,true)
  assert.equal(app.action('/rest/v1/rpc/gpaway_prepare_credential').length,0)
  assert.equal(app.action('/auth/v1/logout').length,1)
  assert.equal(app.action('password-changed').length,0)
  assert.equal(app.action('issue').length,1)
  assert.equal(app.action('clear').length,0)
  assert.equal(app.sessionStorage.getItem(key),saved)
})

for(const gate of ['status','/rest/v1/rpc/gpaway_prepare_credential','PUT']){
  test('closing a password form while waiting for '+gate+' respects the write boundary',async t=>{
    const app=await start(t)
    await app.cloud.passwordLogin('alpha@example.invalid','test-input')
    let open=true,writes=0,challenges=0
    app.opts.credentialSid='temporary'
    app.opts.challenge=gate==='status'
    app.window.__gpawayPromptTotpChallenge=async()=>{challenges++;return true}
    app.opts.onRequest=(action,method)=>{
      if(action==='/auth/v1/user' && method==='PUT')writes++
      if(action===gate || (gate==='PUT' && writes))open=false
    }
    const request=app.cloud.changePassword('old-input','new-input',()=>open)
    if(gate==='PUT')await request
    else await assert.rejects(request)
    assert.equal(open,false)
    assert.equal(challenges,0)
    assert.equal(writes,gate==='PUT'?1:0)
    assert.equal(app.action('password-changed').length,writes)
    assert.equal(app.action('issue').length,1+writes)
    assert.equal(app.action('clear').length,0)
    assert.equal(app.window.__gpawayActiveAccount.keyId,'cloud-alpha')
  })
}

for(const failure of ['failRevoke','failAdopt']){
  test('confirmed password change sends one notice and reports a session warning on '+failure,async t=>{
    const app=await start(t)
    await app.cloud.passwordLogin('alpha@example.invalid','test-input')
    Object.assign(app.opts,{[failure]:true,credentialSid:'temporary'})
    const warning=await app.cloud.changePassword('old-input','new-input')
    assert.equal(warning,failure==='failRevoke'?'sessions':'signIn')
    assert.deepEqual(app.action('password-changed'),[{action:'password-changed',owner:'alpha'}])
    assert.equal(app.action('/rest/v1/rpc/gpaway_prepare_credential').length,1)
    assert.equal(app.action('issue').length,failure==='failRevoke'?2:1)
  })
}

test('a confirmed recovery warns about incomplete sign-out and never signs the browser in',async t=>{
  const app=await start(t,{failRevoke:true})
  await app.cloud.verifyEmailCode('alpha@example.invalid','123456','recovery')
  assert.equal(await app.cloud.setVerifiedPassword('new-input'),'sessions')
  await app.cloud.discardPending()
  assert.equal(app.action('password-changed').length,1)
  assert.equal(app.action('issue').length,0)
  assert.equal(app.sessionStorage.getItem(key),null)
})

test('concurrent login methods never replace an in-progress login or use pending credentials',async t=>{
  let release
  const app=await start(t,{wait:new Promise(resolve=>{release=resolve})})
  const first=app.cloud.passwordLogin('alpha@example.invalid','test-input')
  await assert.rejects(app.cloud.verifyEmailCode('beta@example.invalid','123456'))
  assert.equal(await app.window.__gpawayGetAccessToken(),'')
  release()
  await first
  assert.equal(app.action('/auth/v1/verify').length,0)
  assert.equal(app.window.__gpawayActiveAccount.keyId,'cloud-alpha')
  await app.cloud.logout()
  await app.cloud.passwordLogin('beta@example.invalid','test-input')
  assert.equal(app.window.__gpawayActiveAccount.keyId,'cloud-beta')
  assert.equal(app.localStorage.getItem('gpaway.v1:cloud-alpha'),null)
})

test('network restoration reuses the renewed handle and never issues an empty refresh credential',async t=>{
  const {user,access_token,expires_at}=session('alpha')
  const shared=()=>Response.json({user,access_token,expires_at,renewable:true,initial:{version:release.version,cloud:null}})
  const app=await start(t,{initial:new Response(null,{status:503}),shared})
  assert.equal(app.window.__gpawayActiveAccount,undefined)
  for(const listener of app.events.online)await listener()
  assert.equal(app.window.__gpawayActiveAccount.keyId,'cloud-alpha')
  assert.equal(app.action('issue').length,0)
  assert.equal(app.action('resume').length,1)
  assert.equal(JSON.parse(app.sessionStorage.getItem(key)).refresh_token,'gpaway:alpha:alpha-login')
})

test('temporary service failure explains the issue and retries once even without an online event',async t=>{
  let retry
  const {user,access_token,expires_at}=session('alpha')
  const app=await start(t,{initial:new Response(null,{status:503}),timer:fn=>{retry=fn},
    shared:()=>Response.json({user,access_token,expires_at,renewable:true,initial:{version:release.version,cloud:null}})})
  assert.match(app.errors[0],/暂时无法恢复登录/)
  await retry()
  await retry()
  assert.equal(app.action('resume').length,1)
  assert.equal(app.window.__gpawayActiveAccount.keyId,'cloud-alpha')
  for(const status of [401,403,409,429]){
    const stopped=await start(t,{initial:new Response(null,{status}),timer:()=>assert.fail('should not retry')})
    for(const handler of stopped.events.online)await handler()
    assert.equal(stopped.action('resume').length,0)
  }
})

test('typing or signing in manually takes priority over a slow retry, including visibility and history events',async t=>{
  for(const mode of ['typing','sign-in']){
    const gate=Promise.withResolvers()
    let signal
    const app=await start(t,{initial:new Response(null,{status:503}),shared:s=>{signal=s;return gate.promise}})
    if(mode==='typing')app.events['form-input'][0]()
    const pending=Promise.all(['online','visibilitychange','pageshow'].flatMap(event=>
      app.events[event].map(handler=>handler({persisted:true}))))
    assert.equal(app.action('resume').length,mode==='typing'?0:1)
    await app.cloud.passwordLogin('beta@example.invalid','test-input')
    if(mode==='sign-in')assert.equal(signal.aborted,true)
    const {user,access_token,expires_at}=session('alpha')
    gate.resolve(Response.json({user,access_token,expires_at,renewable:true,initial:{version:release.version,cloud:null}}))
    await pending
    assert.equal(app.window.__gpawayActiveAccount.keyId,'cloud-beta')
    assert.equal(JSON.parse(app.sessionStorage.getItem(key)).user.id,'beta')
    assert.equal(app.localStorage.getItem('gpaway.v1:cloud-alpha'),null)
  }
})

test('reload after an unacknowledged write preserves a local undo and recognizes confirmed or unsent changes',async t=>{
  const before={year:2025},sent={year:2024}
  for(const mode of ['undo','received','unsent','other user','already confirmed']){
    const cloud=mode==='unsent'?{state:before,revision:1}:{state:sent,revision:2}
    const app=await start(t,{cloud})
    const store=app.localStorage, local=mode==='received'?sent:before
    const owner=mode==='other user'?'beta':'alpha'
    const key='gpaway.pending-write.v1:cloud-'+owner
    store.setItem('gpaway.v1:cloud-alpha',JSON.stringify(local))
    store.setItem('gpaway.synced.v1:cloud-alpha',JSON.stringify(before))
    store.setItem('gpaway.revision.v1:cloud-alpha','1')
    store.setItem(key,mode==='already confirmed'?'1':'2')
    let conflicts=0
    app.window.__gpawayDialog={confirm:async()=>{conflicts++;return false}}
    await app.cloud.passwordLogin('alpha@example.invalid','test-input')
    assert.equal(conflicts,mode==='undo'?1:0,mode)
    assert.deepEqual(JSON.parse(store.getItem('gpaway.v1:cloud-alpha')),mode==='undo'?before:cloud.state,mode)
    assert.equal(store.getItem(key),['undo','other user'].includes(mode)?'2':null,mode)
    if(mode==='undo')assert.equal((await app.cloud.flushNow()).error,'conflict')
  }
})

test('reconnect checks a delayed account switch before attempting to push the old draft',async t=>{
  const gate=Promise.withResolvers()
  const app=await start(t,{shared:()=>gate.promise})
  await app.cloud.passwordLogin('alpha@example.invalid','test-input')
  app.localStorage.setItem('gpaway.v1:cloud-alpha','{"year":2023}')
  app.cloud.save()
  const pending=Promise.all(app.events.online.map(handler=>handler()))
  app.cloud.save()
  await new Promise(resolve=>setTimeout(resolve,460))
  assert.equal(app.action('/rest/v1/gpaway_account_state').length,0)
  gate.resolve(new Response(null,{status:409}))
  await pending
  assert.equal(app.window.__gpawayActiveAccount,null)
  assert.equal(app.localStorage.getItem('gpaway.v1:cloud-alpha'),'{"year":2023}')
  assert.equal(app.action('clear').length,0)
})

test('closing an email flow waits for its own cleanup and preserves another session that arrived late',async t=>{
  let resume
  const app=await start(t,{waitLogout:new Promise(resolve=>{resume=resolve})})
  const {cloud,sessionStorage}=app
  await cloud.verifyEmailCode('alpha@example.invalid','123456')
  const closing=cloud.discardPending()
  await assert.rejects(cloud.passwordLogin('beta@example.invalid','test-input'))
  resume()
  await closing
  assert.equal(sessionStorage.getItem(key),null)
  await cloud.verifyEmailCode('alpha@example.invalid','123456')
  const newer=JSON.stringify(session('beta'))
  sessionStorage.setItem(key,newer)
  await assert.rejects(cloud.finishEmailLogin())
  await cloud.discardPending()
  assert.equal(sessionStorage.getItem(key),newer)
  assert.equal(app.action('/auth/v1/logout').length,1)
  assert.equal(app.action('issue').length,0)
  assert.equal(app.action('clear').length,0)
})

test('temporary verification outage blocks access and permits a clean retry under a different identity',async t=>{
  const app=await start(t,{blockIssue:true,failTotp:true})
  await assert.rejects(app.cloud.passwordLogin('alpha@example.invalid','test-input'))
  assert.equal(app.window.__gpawayActiveAccount,undefined)
  assert.equal(await app.window.__gpawayGetAccessToken(),'')
  assert.equal(app.action('clear').length,0)
  app.opts.blockIssue=false
  app.opts.failTotp=false
  await app.cloud.passwordLogin('beta@example.invalid','test-input')
  assert.equal(app.window.__gpawayActiveAccount.keyId,'cloud-beta')
  const saved=app.sessionStorage.getItem(key)
  await assert.rejects(app.cloud.verifyEmailChange('alpha@example.invalid','123456'))
  assert.equal(app.sessionStorage.getItem(key),saved)
  assert.equal(app.action('issue').length,2)
})

test('a repeated ticket request is optional only after all account checks and when no existing cookie must be replaced',async t=>{
  for(const remembered of [false,true]){
    const retry=Promise.withResolvers(),started=Promise.withResolvers()
    const app=await start(t,{bootstrapOutage:true,remembered,waitRetry:retry.promise,retryStarted:started.resolve})
    let entered=false
    const login=app.cloud.passwordLogin('alpha@example.invalid','test-input').then(()=>{entered=true})
    await started.promise
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(entered,!remembered)
    assert.equal(app.action('status').length,1)
    assert.equal(app.action('/rest/v1/rpc/gpaway_is_suspended').length,1)
    assert.equal(app.action('/rest/v1/gpaway_agreement_consents').length,2)
    assert.equal(app.action('/rest/v1/gpaway_account_state').length,1)
    retry.resolve()
    await login
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(app.window.__gpawayActiveAccount.keyId,'cloud-alpha')
    assert.equal(JSON.parse(app.sessionStorage.getItem(key)).refresh_token,'gpaway:alpha:alpha-login')
  }
  const blocked=await start(t,{bootstrapOutage:true,remembered:false,failTotp:true})
  await assert.rejects(blocked.cloud.passwordLogin('alpha@example.invalid','test-input'))
  assert.equal(blocked.window.__gpawayActiveAccount,undefined)
  assert.equal(blocked.action('issue').length,1)
  assert.equal(blocked.action('/rest/v1/gpaway_account_state').length,0)
})

test('a deferred login ticket cannot replace another cookie acquired while waiting for the session lock',async t=>{
  let queued=0
  const opts={bootstrapOutage:true,remembered:false,lock(send){
    if(++queued===2)opts.remembered=true
    return send()
  }}
  const app=await start(t,opts)
  await app.cloud.passwordLogin('alpha@example.invalid','test-input')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(queued,2)
  assert.equal(app.action('issue').length,1)
  assert.equal(app.window.__gpawayActiveAccount.keyId,'cloud-alpha')
})

test('first login is scoped to a verified account with no cloud or local profile, including after a closed tab',async t=>{
  const app=await start(t,{noState:true})
  await app.cloud.passwordLogin('alpha@example.invalid','test-input')
  assert.equal(app.window.__gpawayActiveAccount.needsSetup,true)
})

test('existing students do not enter setup after renewing consent or switching accounts',async t=>{
  const app=await start(t)
  app.sessionStorage.setItem('gpaway.justRegistered','1')
  await app.cloud.passwordLogin('alpha@example.invalid','test-input')
  assert.equal(app.window.__gpawayActiveAccount.needsSetup,false)
})

test('UI-only previews cannot start a partial sign-in with live account configuration',()=>{
  const config=require('../api/cloud-config')
  const env={VERCEL_ENV:'preview',GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'',GPAWAY_SUPABASE_URL:'https://mock.invalid',GPAWAY_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'}
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]))
  try{
    Object.assign(process.env,env)
    const headers={}
    const response={setHeader(k,v){headers[k]=v},json:r=>r}
    const req={headers:{host:'preview.vercel.app'},method:'GET'}
    assert.deepEqual(config(req,response),{previewOnly:true})
    assert.match(headers['Cache-Control'],/no-store/)
    process.env.GPAWAY_SUPABASE_SERVICE_ROLE_KEY='synthetic'
    const full=config(req,response)
    assert.equal(full.previewOnly,undefined)
    assert.equal(full.url,'https://mock.invalid')
    assert.equal(JSON.stringify(full).includes('synthetic'),false)
  }finally{
    for(const [k,v] of Object.entries(previous))if(v==null)delete process.env[k];else process.env[k]=v
  }
})
