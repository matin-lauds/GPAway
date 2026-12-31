'use strict'
const test=require('node:test'), assert=require('node:assert/strict')
const {readFileSync}=require('node:fs'), {resolve,dirname}=require('node:path')
const vm=require('node:vm')
const root=resolve(__dirname,'..')
const uid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sid='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const main='gpaway.cn', portal='privacy.gpaway.cn'
const token='fixture.'+Buffer.from(JSON.stringify({sub:uid,session_id:sid,exp:Math.floor(Date.now()/1000)+1800})).toString('base64url')+'.fixture'
Object.assign(process.env,{GPAWAY_SUPABASE_URL:'https://db.invalid',GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'fixture-service',GPAWAY_SUPABASE_PUBLISHABLE_KEY:'fixture-public'})
// All network/storage/mail calls are synthetic. Actual entry handlers, ticket encryption,
// authentication, privacy verification, routing and cookie decisions run unmodified.
const cache=new Map(), stubs={
  'api/_lib/keys':()=>Buffer.alloc(32,7),
  'api/_lib/consent-release.json':{version:'fixture-terms'},
  'api/_lib/uuid':/^[0-9a-f-]{36}$/i,
  'api/_lib/analysis-safety':{reasons:{}},
  'api/_lib/email':{mailConfigured:()=>true},
  'api/_lib/qa-account':{inlineChallenge:()=>true},
  'api/_lib/account-activity':{formatActivityEntry:x=>x,recordAccountActivity:async()=>{}},
  'api/_lib/mail-locale':{requestLang:()=> 'zh'},
  'api/_lib/ai-consent':{handleConsent:(_q,r)=>r.json({ok:true})},
  'api/_lib/google-grant':{}, 'api/_lib/google-erasure':{},
  'api/_lib/login-attempts':{}, 'api/_lib/webauthn-common':{}, 'api/_lib/totp':{},
  'api/_lib/user-totp-email':{}, 'api/_lib/user-passkey-email':{}, 'api/_lib/user-passkey':{}
}
function load(rel){
  rel=rel.replaceAll('\\','/').replace(/\.js$/,'')
  if(Object.hasOwn(stubs,rel)) return stubs[rel]
  if(cache.has(rel))return cache.get(rel).exports
  const path=resolve(root,rel+'.js'),mod={exports:{}}
  cache.set(rel,mod)
  const req=name=>{
    if(name.startsWith('node:'))return require(name)
    if(name==='qrcode')return {}
    if(name.startsWith('.'))return load(resolve(dirname(path),name).slice(root.length+1))
    throw Error('Unexpected dependency: '+name)
  }
  vm.runInThisContext('(function(module,exports,require,__dirname,__filename){'+readFileSync(path,'utf8')+'\n})',{filename:path})(mod,mod.exports,req,dirname(path),path)
  return mod.exports
}
const account=load('api/account-status'), totp=load('api/user-totp'), tickets=load('api/_lib/ticket')
const exportData=load('api/export-data'), deleteAccount=load('api/delete-account'), log=load('api/account-login-log')
const auth=load('api/_lib/supabase').getAuthenticatedUser
function upstream(t){
  let state={suspended:true,live:true,verified:true,totp:false,proof:false,consent:false,calls:[]}
  t.mock.method(global,'fetch',async(url,opts)=>{
    const u=new URL(url)
    assert.equal(u.origin,'https://db.invalid','never contact production')
    const p=u.pathname; state.calls.push({path:p,query:u.search,body:opts.body?JSON.parse(opts.body):null,method:opts.method||'GET'})
    if(p==='/auth/v1/user')return state.revoked?new Response(null,{status:401}):Response.json({id:uid,email:'fixture@example.invalid',...(state.deleted?{deleted_at:'2026-01-01'}:{}),...(state.anonymous?{is_anonymous:true}:{})})
    if(p.endsWith('/gpaway_session_allowed'))return Response.json(state.verified&&state.live)
    if(p.endsWith('/gpaway_session_live'))return Response.json(state.live)
    if(p.endsWith('/gpaway_account_suspensions'))return Response.json(state.suspended?[{id:uid,suspended_at:'2026-01-01',reason:'manual_admin'}]:[])
    if(p.endsWith('/gpaway_agreement_consents'))return Response.json(state.consent?[{user_id:uid}]:[])
    if(p.endsWith('/gpaway_user_totp'))return Response.json(state.totp?[{enabled:true}]:[])
    if(p.endsWith('/gpaway_session_proofs'))return Response.json(state.proof?[{user_id:uid,session_id:sid,proof_kind:'totp',verified_at:new Date().toISOString()}]:[])
    if(p.endsWith('/gpaway_mail_preference'))return Response.json({subscribed:JSON.parse(opts.body).p_choice??false})
    if(p.endsWith('/gpaway_user_totp_codes'))return opts.method==='POST'?new Response(null,{status:201}):Response.json([])
    if(p==='/auth/v1/logout')return new Response(null,{status:204})
    if(p.endsWith('/gpaway_export_requests') || p.endsWith('/gpaway_appeals') || /gpaway_(?:account_activity_logs|login_logs|ai_consent_audit)$/.test(p))return Response.json([])
    throw Error('Unexpected upstream: '+p)
  })
  return state
}
function response(){
  return {code:200,headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(data){this.data=data;return this},end(){return this}}
}
async function call(handler,{host=portal,method='GET',cookie='',headers={},query={},body={}}={}){
  const res=response()
  const h={host,cookie,'x-gpaway-account':uid,'sec-fetch-site':'same-origin',...(method==='POST'?{origin:'https://'+host}:{}),...headers}
  await handler({method,headers:h,body,query},res)
  return res
}
const sharedToken=r=>r.headers['Set-Cookie'].find(v=>v.startsWith('gpaway_sso=')).split(';')[0]
const secureCookie=c=>'gpaway_sso='+tickets.issueSso(c)
test('suspended login sets verified shared HttpOnly cookie, privacy portal opens; app stays suspended',async t=>{
  const s=upstream(t)
  const r=await call(account,{host:main,method:'POST',headers:{authorization:'Bearer '+token},body:{ticket:'issue',refresh:'never-retain-suspended'}})
  assert.equal(r.code,200)
  const header=r.headers['Set-Cookie'].find(v=>v.startsWith('gpaway_sso='))
  assert.match(header,/Domain=\.gpaway\.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=3600$/)
  assert(!JSON.stringify(r.data).includes(token))
  assert(r.headers['Set-Cookie'].some(v=>v.startsWith('__Secure-gpaway-renew=;')&&v.endsWith('Max-Age=0')))
  const cookie=sharedToken(r)
  const entry=await call(totp,{cookie,query:{action:'privacy-status'}})
  assert.equal(entry.code,200); assert.equal(entry.data.required,false); assert.equal(entry.data.user.suspended,true)
  assert.equal(entry.data.user.id,uid)
  for(const ticket of ['resume','probe']) {
    const denied=await call(account,{host:main,method:'POST',cookie,headers:{'x-gpaway-session':'1'},body:{ticket}})
    assert.equal(denied.code,403); assert.equal(denied.data.access_token,undefined)
  }
  const renew=await call(account,{method:'POST',cookie,headers:{'x-gpaway-session':'1'},body:{ticket:'portal-renew'}})
  assert.deepEqual(renew.data,{ok:true}); assert.equal(renew.headers['Set-Cookie'],undefined)
  assert.equal((await auth({method:'GET',headers:{host:main,cookie}})).status,403)
  assert.equal((await call(account,{cookie,query:{action:'course-notes'},headers:{authorization:'Bearer '+token}})).code,403)
  const status=await call(account,{cookie})
  assert.equal(status.data.suspension.suspended,true)
  s.suspended=false;s.consent=true
  assert.equal((await call(totp,{cookie,query:{action:'privacy-status'}})).data.user.suspended,false)
})
test('existing suspended page can upgrade host ticket only with same owner, origin and live proof',async t=>{
  const s=upstream(t)
  const hostCookie='__Host-gpaway='+tickets.issue(token,main)
  const body={ticket:'privacy-handoff'}
  const request={host:main,method:'POST',cookie:hostCookie,body,headers:{'x-gpaway-session':'1'}}
  const ok=await call(account,request)
  assert.equal(ok.code,200)
  assert.equal((await call(totp,{cookie:sharedToken(ok),query:{action:'privacy-status'}})).code,200)
  for(const bad of [{origin:'https://privacy.gpaway.cn'},{origin:undefined},{'sec-fetch-site':'cross-site'},{'x-gpaway-session':'0'},{'x-gpaway-account':'other'}]){
    const r=await call(account,{...request,headers:{...request.headers,...bad}})
    assert(r.code>=400);assert.equal(r.headers['Set-Cookie'],undefined)
  }
  for(const flag of ['revoked','deleted','anonymous']){
    s[flag]=true; const r=await call(account,request);assert.equal(r.code,401);assert.equal(r.headers['Set-Cookie'],undefined);delete s[flag]
  }
  s.live=false
  const invalid=await call(account,request);assert(invalid.code>=400);assert.equal(invalid.headers['Set-Cookie'],undefined)
})
test('only a reviewed portal decision can opt in and the server selects its source',async t=>{
  const s=upstream(t),cookie=secureCookie(token)
  const optIn=body=>call(account,{cookie,method:'POST',query:{action:'mail-preference'},body})
  const writes=()=>s.calls.filter(c=>c.path.endsWith('/gpaway_mail_preference')).map(c=>c.body.p_source)
  assert.equal((await optIn({subscribed:true})).code,409)
  assert.equal((await optIn({subscribed:true,observed:'new'})).code,400)
  assert.equal((await optIn({subscribed:true,observed:null,source:'agreement'})).code,400)
  assert.deepEqual(writes(),[])
  const at='2026-12-31T01:02:03.123456+00:00'
  for(const observed of [null,at])assert.equal((await optIn({subscribed:true,observed})).code,200)
  assert.deepEqual(writes(),['portal-r1:new','portal-r1:'+at])
})
test('privacy allowlist and ownership, existing MFA, data history and export code, opt-out only in the expected context',async t=>{
  const s=upstream(t),cookie=secureCookie(token)
  assert.equal((await call(exportData,{cookie})).code,200)
  for(const h of [{host:main},{headers:{'x-gpaway-account':'other'}},{headers:{'x-gpaway-account':undefined}},{headers:{origin:'https://gpaway.cn'}},{headers:{'sec-fetch-site':'same-site'}}]){
    const r=await call(exportData,{cookie,...h});assert(r.code>=400)
  }
  const pref={cookie,query:{action:'mail-preference'},method:'POST',body:{subscribed:false}}
  assert.equal((await call(account,pref)).data.subscribed,false)
  assert.equal((await call(account,{...pref,headers:{origin:undefined}})).code,403)
  assert.equal((await call(account,{...pref,headers:{'x-gpaway-account':'other'}})).code,409)
  const ai={cookie,query:{action:'ai-consent'},method:'POST'}
  assert.equal((await call(account,{...ai,body:{op:'withdraw'}})).code,200)
  assert.equal((await call(account,{...ai,body:{op:'grant',accepted:true}})).code,403)
  assert.equal((await call(account,{...ai,body:{op:'update-privacy',allowVisionRawImage:true}})).code,403)
  assert.equal((await call(account,{...ai,body:{op:'update-privacy',allowVisionRawImage:false}})).code,200)
  assert.equal((await call(log,{cookie,method:'POST'})).code,200)
  const deleteStep=await call(deleteAccount,{cookie,method:'POST',body:{step:'invalid'}})
  assert.equal(deleteStep.code,400)
  const code={cookie,method:'POST',body:{action:'send-code',purpose:'export'}}
  assert.equal((await call(totp,code)).code,200)
  assert.equal((await call(totp,{...code,body:{action:'send-code',purpose:'bind'}})).code,403)
  assert.equal((await call(totp,{...code,host:main})).code,403)
  assert.equal((await call(totp,{...code,headers:{'x-gpaway-account':'other'}})).code,409)
  s.totp=true
  const gated=await call(totp,{cookie,query:{action:'privacy-status'}})
  assert.equal(gated.data.required,true)
  assert.equal((await call(exportData,{cookie})).data.code,'totp_required')
  assert.equal((await call(deleteAccount,{cookie,method:'POST',body:{step:'send-code'}})).data.code,'totp_required')
  assert.equal((await call(account,pref)).data.code,'totp_required')
  assert.equal((await call(totp,code)).data.code,'totp_required')
  s.proof=true
  assert.equal((await call(totp,{cookie,query:{action:'privacy-status'}})).data.required,false)
  assert.equal((await call(exportData,{cookie})).code,200)
  s.live=false;s.verified=false
  assert.equal((await call(totp,{cookie,query:{action:'privacy-status'}})).code,401)
  assert((await call(exportData,{cookie})).code>=400)
  assert.equal(s.calls.some(x=>x.method==='DELETE'),false,'no destructive operation')
})
test('portal rejects missing/tampered cookies, anonymous, deleted, revoked, unrelated host-only tickets',async t=>{
  const s=upstream(t)
  for(const cookie of ['',secureCookie(token)+'bad','__Host-gpaway='+tickets.issue(token,portal),'gpaway_sso='+tickets.issueSso(token,undefined,Date.now()-3600001)]){
    const result=await call(totp,{cookie,query:{action:'privacy-status'}})
    assert.equal(result.code,401)
  }
  const cookie=secureCookie(token)
  for(const flag of ['deleted','anonymous','revoked']) {
    s[flag]=true;assert.equal((await call(totp,{cookie,query:{action:'privacy-status'}})).code,401);delete s[flag]
  }
  const stale=await call(account,{cookie,method:'POST',body:{ticket:'clear',forgetOAuth:true},headers:{'x-gpaway-account':'other'}})
  assert.equal(stale.code,409)
  const logout=await call(account,{cookie,method:'POST',body:{ticket:'clear',forgetOAuth:true}})
  assert.equal(logout.code,200);assert(logout.headers['Set-Cookie'].some(c=>c.startsWith('gpaway_sso=;')&&c.endsWith('Max-Age=0')))
})
test('actual suspended page prepares same-origin handoff before exposing unchanged privacy links',async t=>{
  // 仍须安装隔离的请求桩。本例只检查页面交接行为，无需读取桩返回的状态。
  upstream(t)
  const hostCookie='__Host-gpaway='+tickets.issue(token,main)
  const page=readFileSync(resolve(root,'suspended.html'),'utf8')
  const src=[...page.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].find(m=>m[1].includes('suspended-boot'))[1]
  assert.match(page,/href="https:\/\/privacy\.gpaway\.cn\/portal\/export"/)
  assert.match(page,/href="https:\/\/privacy\.gpaway\.cn\/portal\/delete"/)
  const elements=new Map();let ready,finalCookie
  const el=id=>{if(!elements.has(id))elements.set(id,{hidden:true,addEventListener(){},querySelector(){return {textContent:''}}});return elements.get(id)}
  vm.runInNewContext(src,{window:{addEventListener:(_e,fn)=>ready=fn},document:{getElementById:el},
    sessionStorage:{getItem:()=>null},location:{replace:()=>assert.fail('unexpected redirect')},AbortSignal,Date,
    fetch:async(path,opts)=>{
      const u=new URL(path,'https://'+main); let h={}
      for(const [k,v] of Object.entries(opts.headers||{}))h[k.toLowerCase()]=v
      const r=await call(account,{host:main,method:opts.method||'GET',cookie:hostCookie,query:Object.fromEntries(u.searchParams),headers:h,body:opts.body?JSON.parse(opts.body):{}})
      if(opts.method==='POST')finalCookie=sharedToken(r)
      return {ok:r.code===200,status:r.code,json:async()=>r.data}
    }})
  await ready()
  assert.equal(el('subpage-content-wrap').hidden,false)
  assert.equal((await call(totp,{cookie:finalCookie,query:{action:'privacy-status'}})).data.user.suspended,true)
})
