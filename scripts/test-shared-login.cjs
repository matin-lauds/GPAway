'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const handler=require('../api/account-status')
const ticket=require('../api/_lib/ticket')
const {getAuthenticatedUser}=require('../api/_lib/supabase')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
Object.assign(process.env,{GPAWAY_KEY_ROOT:'synthetic',GPAWAY_SUPABASE_URL:'https://db.invalid',
  GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'service-fixture',GPAWAY_SUPABASE_PUBLISHABLE_KEY:'public-fixture'})
const id='test-user',exp=Math.floor(Date.now()/1000)+3000
// 模拟由上游认证服务接受的临时会话。
function token(session_id,expires=exp) {
  return 'fixture.'+Buffer.from(JSON.stringify({session_id,sub:id,exp:expires})).toString('base64url')+'.fixture'
}
const access=token('one'),host='gpaway.cn',portal='privacy.gpaway.cn'
// 验证原始 API，外部服务只返回受控夹具，记录请求路径与用户上下文。
function upstream(t) {
  const calls=[],control={calls}
  t.mock.method(global,'fetch',async (url,opts)=>{
    const path=new URL(url).pathname+new URL(url).search
    calls.push([path,opts.headers.Authorization])
    if(path==='/auth/v1/token?grant_type=refresh_token') {
      control.refreshRequest=JSON.parse(opts.body)
      control.redirect=opts.redirect
      if(control.refreshError) return new Response(null,{status:control.refreshError})
      return Response.json({access_token:token(control.session || 'one'),user:{id:control.user || id},refresh_token:'new-fixture'})
    }
    if(path.startsWith('/rest/v1/gpaway_agreement_consents?') || path.startsWith('/rest/v1/gpaway_account_state?')) {
      control.reads ||= []
      control.reads.push({path,headers:opts.headers})
      if(control.unavailable) return new Response(null,{status:503})
      if(path.includes('consents?')) return Response.json(control.consent===false ||
        (control.renewal===false && path.includes(require('../api/_lib/consent-release.json').confirmation))?[]:[{user_id:id}])
      return Response.json([{user_id:control.stateId||id,state:{courses:[]},revision:3}])
    }
    if(path==='/auth/v1/user') return control.revoked?new Response(null,{status:401}):Response.json({id,email:'fixture@example.invalid',identities:[{provider:control.provider||'azure',identity_data:{secret:'private'}}]})
    if(path.endsWith('/gpaway_session_allowed')) return control.outage?new Response(null,{status:503}):Response.json(!control.pending)
    if(path.startsWith('/rest/v1/gpaway_account_suspensions?')) return Response.json(control.suspended?[{id:'x'}]:[])
    if(path==='/auth/v1/logout?scope=local') return new Response(null,{status:204})
    throw Error('unexpected service')
  })
  return control
}
// 在内存中模拟站点请求和 Vercel 响应。
async function call(action,cookie='',headers={},extra={}) {
  const h={host,origin:'https://'+host,'x-gpaway-session':'1',cookie,...headers}
  const res={code:200,headers:{},
    // 捕获缓存和 Cookie 属性。
    setHeader(k,v){this.headers[k]=v},
    // 保存响应状态。
    status(status){this.code=status;return this},
    // 记录返回的 JSON。
    json(data){this.data=data}}
  await handler({headers:h,body:{ticket:action,...extra},query:{},method:'POST'},res)
  return res
}
test('shared identity wins over an older host cookie, anonymous tabs cannot clear or mint it', async t=>{
  const control=upstream(t)
  const res=await call('issue','',{authorization:'Bearer '+access})
  const cookie=res.headers['Set-Cookie'].find(v=>v.startsWith('gpaway_sso='))
  assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/)
  const shared=cookie.split(';')[0],old='__Host-gpaway='+ticket.issue(token('old'),portal)
  const auth=await getAuthenticatedUser({method:'GET',headers:{host:portal,cookie:old+'; '+shared}})
  assert.equal(auth.bearer,'Bearer '+access)
  assert.equal((await getAuthenticatedUser({method:'GET',headers:{host:portal,cookie:old}})).status,401)
  const probe=await call('probe',shared)
  assert.deepEqual(probe.data,{ok:true})
  const restored=await call('resume',shared)
  assert.equal(restored.data.access_token,access)
  assert.equal(restored.data.expires_at,exp)
  assert.equal(restored.data.refresh_token,undefined)
  assert.deepEqual(restored.data.user.identities,[{provider:'azure'}])
  assert.equal(restored.headers['Cache-Control'],'no-store')
  assert.equal(restored.headers['Set-Cookie'],undefined)
  for(const headers of [{host:portal,origin:'https://'+portal},{origin:'https://admin.gpaway.cn'},{'x-gpaway-session':''},{authorization:'Bearer '+access},{'sec-fetch-site':'cross-site'}]) {
    const result=await call('resume',shared,headers)
    assert.equal(result.code,403)
    assert.equal(result.data.access_token,undefined)
  }
  for(const bad of ['',shared+'x','gpaway_sso='+ticket.issueSso(token('expired',0))]) {
    const result=await call('resume',bad)
    assert.equal(result.code,401)
    assert.equal(result.headers['Set-Cookie'],undefined)
  }
  for(const [condition,status] of [['outage',503],['pending',403],['revoked',401],['suspended',403]]) {
    control[condition]=true
    const result=await call('resume',shared)
    assert.equal(result.code,status)
    assert.equal(result.data.access_token,undefined)
    control[condition]=false
  }
})
test('explicit portal logout revokes only the matching session before clearing the cookie',async t=>{
  const control=upstream(t)
  const cookie='gpaway_sso='+ticket.issueSso(access)
  const headers={host:portal,origin:'https://'+portal,'x-gpaway-account':'other'}
  const stale=await call('clear',cookie,headers,{forgetOAuth:true})
  assert.equal(stale.code,409)
  assert.equal(stale.headers['Set-Cookie'],undefined)
  headers['x-gpaway-account']=id
  const result=await call('clear',cookie,headers,{forgetOAuth:true})
  assert.deepEqual(control.calls.at(-1),['/auth/v1/logout?scope=local','Bearer '+access])
  assert.ok(result.headers['Set-Cookie'].some(c=>c.startsWith('gpaway_sso=;')&&c.endsWith('Max-Age=0')))
})
// 运行真实入口中的同源会话请求逻辑，保持加载阶段与主程序使用相同上下文。
function sessionRequests(context) {
  const page=readFileSync('index.html','utf8')
  const start=page.indexOf('window.GPAwaySessionRequests =')
  const end=page.indexOf('\n})();',start)
  assert.ok(start>0 && end>start)
  vm.runInNewContext(page.slice(start,end+6),context)
  return context.window.GPAwaySessionRequests
}

test('new tab restores without copying refresh credentials and keeps the original tab refresh owner',async()=>{
  const source=readFileSync('assets/cloud-account-entry.js','utf8')
  const storage=new Map(),key='sb-synthetic-auth-token'
  const context={atob,AbortSignal,window:{},sessionStorage:{
    // 按标签读取。
    getItem:k=>storage.get(k),
    // 按标签写入。
    setItem:(k,v)=>storage.set(k,v),
    // 删除失效临时记录。
    removeItem:k=>storage.delete(k)
  },
  // 只模拟同源恢复。
  fetch:async(path,options)=>{
    assert.equal(path,'/api/account-status')
    assert.equal(options.credentials,'same-origin')
    assert.equal(options.redirect,'error')
    assert.equal(JSON.parse(options.body).ticket,'resume')
    return Response.json({access_token:access,expires_at:exp,user:{id}})
  }}
  sessionRequests(context)
  const restore=vm.runInNewContext(source.slice(source.indexOf('function sessionClaims('),source.indexOf('/** 初始化主站云端账号模块'))+';restoreSharedSession',context)
  await restore(key)
  assert.equal(JSON.parse(storage.get(key)).refresh_token,'')
  const original=JSON.stringify({user:{id},access_token:access,refresh_token:'original'})
  storage.set(key,original)
  await restore(key)
  assert.equal(storage.get(key),original)
  storage.set(key,JSON.stringify({user:{id},access_token:token('other'),refresh_token:'wrong'}))
  await restore(key)
  assert.equal(JSON.parse(storage.get(key)).access_token,access)
  context.fetch=async()=>new Response(null,{status:401})
  await restore(key)
  assert.equal(storage.has(key),false)
})

async function remembered() {
  const result=await call('issue','',{authorization:'Bearer '+access},{refresh:'original-fixture'})
  assert.equal(result.code,200)
  const cookies=result.headers['Set-Cookie']
  const renewal=cookies.find(value=>value.startsWith('__Secure-gpaway-renew='))
  assert.match(renewal,/; Path=\/api\/account-status; Domain=\.gpaway\.cn; HttpOnly; Secure; SameSite=Strict; Max-Age=34560000$/)
  assert.ok(!renewal.includes('original-fixture'))
  const hint=cookies.find(value=>value.startsWith('gpaway_seen='))
  assert.match(hint,/^gpaway_seen=1; Path=\/; Domain=\.gpaway\.cn; Secure; SameSite=Lax;/)
  const short=cookies.find(value=>value.startsWith('gpaway_sso=')).split(';')[0]
  const long=[renewal,hint].map(v=>v.split(';')[0]).join('; ')
  return {short,long,all:short+'; '+long}
}

test('late main-tab logout and background renewal cannot displace another shared identity or session',async t=>{
  upstream(t)
  const {short,long,all}=await remembered()
  for(const cookie of [short,long,all]){
    for(const [owner,sid] of [['previous','one'],[id,'old-session']]){
      const stale=await call('clear',cookie,{'x-gpaway-account':owner},{expectedSession:sid,forgetOAuth:true})
      assert.equal(stale.code,409)
      assert.equal(stale.headers['Set-Cookie'],undefined)
    }
    const ok=await call('clear',cookie,{'x-gpaway-account':id},{expectedSession:'one',forgetOAuth:true})
    assert.equal(ok.code,200)
    assert.ok(ok.headers['Set-Cookie'].every(value=>value.endsWith('Max-Age=0')))
  }
  const refresh=(cookie,token)=>call('issue',cookie,{'x-gpaway-account':id,authorization:'Bearer '+token},
    {refresh:'mock-refresh',refreshOnly:true})
  for(const [cookie,credential] of [['',access],[short,token('previous')],[long,token('previous')]]){
    const result=await refresh(cookie,credential)
    assert.equal(result.code,409)
    assert.equal(result.headers['Set-Cookie'],undefined)
  }
  assert.equal((await refresh(all,access)).code,200)
})

test('a slow restore cannot revive a signed-out tab or replace a newer local session',async()=>{
  const source=readFileSync('assets/cloud-account-entry.js','utf8')
  const key='sb-synthetic-auth-token',cache=new Map()
  const env={atob,AbortSignal,window:{GPAwaySessionRequests:{}},sessionStorage:{
    getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)
  }}
  const restore=vm.runInNewContext(source.slice(source.indexOf('function sessionClaims('),source.indexOf('/** 初始化主站云端账号模块'))+';restoreSharedSession',env)
  const response=extra=>Response.json({user:{id},access_token:access,expires_at:exp,renewable:true,...extra})
  const before=JSON.stringify({user:{id},access_token:access,refresh_token:'gpaway:'+id+':one'})
  const after=JSON.stringify({user:{id:'next'},access_token:'next-token',refresh_token:'new'})
  for(const replacement of [after,undefined]){
    for(const reply of [response(),new Response(null,{status:401})]){
      cache.set(key,before)
      const waiting=restore(key,Promise.resolve(reply))
      if(replacement)cache.set(key,replacement)
      else cache.delete(key)
      assert.equal(await waiting,undefined)
      assert.equal(cache.get(key),replacement)
    }
  }
  for(const malformed of [{user:{id:'other'}},{access_token:token('one',0),expires_at:0},{expires_at:exp+3600}]){
    cache.set(key,before)
    await assert.rejects(restore(key,Promise.resolve(response(malformed))))
    assert.equal(cache.get(key),before)
  }
})

test('a browser with a valid ticket restores once with user-scoped optional bootstrap data',async t=>{
  const c=upstream(t)
  const {all}=await remembered()
  const r=await call('resume',all,{},{bootstrap:true})
  assert.equal(r.code,200)
  assert.equal(r.data.renewable,true)
  assert.equal(c.refreshRequest,undefined)
  assert.equal(r.headers['Set-Cookie'],undefined)
  assert.equal(r.headers['Cache-Control'],'no-store')
  assert.deepEqual(r.data.initial.cloud,{state:{courses:[]},revision:3})
  assert.equal(c.reads.length,2)
  for (const {path,headers} of c.reads) {
    assert.equal(headers.apikey,'public-fixture')
    assert.equal(headers.Authorization,'Bearer '+access)
    assert.ok(path.includes('user_id=eq.'+id+'&'))
  }
  assert.ok(!JSON.stringify(r.data).includes('original-fixture'))
  for (const opt of [{stateId:'other'},{stateId:id,consent:false},{consent:true,unavailable:true}]) {
    Object.assign(c,opt)
    const fallback=await call('resume',all,{},{bootstrap:true})
    assert.equal(fallback.code,200)
    assert.equal(fallback.data.initial,opt.consent===false?null:undefined)
  }
})

test('expired browser ticket rotates only through same-origin resume and never returns the refresh token',async t=>{
  const c=upstream(t)
  const {long}=await remembered()
  for (const headers of [{host:portal,origin:'https://'+portal},{'sec-fetch-site':'cross-site'},{'x-gpaway-session':''}])
    assert.equal((await call('resume',long,headers)).code,403)
  assert.equal((await call('resume',long,{'x-gpaway-account':'other'})).code,409)
  assert.equal((await call('resume','gpaway_seen=1',{}, {refresh:'original-fixture'})).code,401)
  assert.equal(c.refreshRequest,undefined)
  const r=await call('resume',long,{'x-gpaway-account':id})
  assert.equal(r.code,200)
  assert.deepEqual(c.refreshRequest,{refresh_token:'original-fixture'})
  assert.equal(c.redirect,'error')
  assert.equal(r.data.renewable,true)
  assert.equal(r.data.user.id,id)
  assert.equal(r.data.refresh_token,undefined)
  assert.ok(!JSON.stringify(r).includes('new-fixture'))
  assert.ok(r.headers['Set-Cookie'].some(v=>v.startsWith('__Secure-gpaway-renew=')&&v.includes('HttpOnly')))
  assert.ok(r.headers['Set-Cookie'].some(v=>v.startsWith('gpaway_sso=')&&v.includes('HttpOnly')))
  const cleared=await call('clear',long,{},{forgetOAuth:true})
  for(const name of ['gpaway_sso','gpaway_seen','__Secure-gpaway-renew']) {
    assert.ok(cleared.headers['Set-Cookie'].some(v=>v.startsWith(name+'=;')&&v.endsWith('Max-Age=0')))
  }
})

test('renewal checks the user, session, live verification and suspension, preserving cookies during outages',async t=>{
  const c=upstream(t)
  const {long}=await remembered()
  for(const [key,value,status] of [
    ['session','different',401],['user','different',401],['pending',true,403],['revoked',true,401],
    ['suspended',true,403],['outage',true,503],['refreshError',429,503],['refreshError',500,503],['refreshError',400,401]
  ]) {
    c[key]=value
    const r=await call('resume',long,{},{bootstrap:true})
    assert.equal(r.code,status,key)
    assert.deepEqual(r.data,{ok:false})
    assert.equal(c.reads,undefined)
    if(status===503) assert.equal(r.headers['Set-Cookie'],undefined)
    if(status===401) assert.ok(r.headers['Set-Cookie'].every(v=>v.endsWith('Max-Age=0')))
    delete c[key]
  }
})

test('welcome routing makes no network check, keeps guest, sign-in callback and subscription destinations separate',()=>{
  const html=readFileSync('welcome.html','utf8')
  const source=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].find(m=>m[1].includes('gpaway_seen'))[1]
  assert.equal((html.match(/href="\/app#start"/g)||[]).length,4)
  function navigate(cookie='',hash='',search='',data={}) {
    let to
    const sessionStorage={...data,getItem:key=>data[key]||null}
    vm.runInNewContext(source,{document:{cookie},location:{hash,search,replace:v=>{to=v}},sessionStorage})
    return to
  }
  assert.equal(navigate(),undefined)
  assert.equal(navigate('gpaway_seen=1'),'/app')
  assert.equal(navigate('gpaway_seen=10'),undefined)
  assert.equal(navigate('','','',{'sb-db-auth-token':JSON.stringify({refresh_token:'fixture'})}),'/app')
  for (const value of ['', 'gpaway:old:tab'])
    assert.equal(navigate('','','',{'sb-db-auth-token':JSON.stringify({refresh_token:value})}),undefined)
  assert.equal(navigate('gpaway_seen=1','','',{'gpaway.pending-2fa':'1'}),undefined)
  assert.equal(navigate('','#subscription'),'/app#subscription')
  assert.equal(navigate('gpaway_seen=1','','?code=test&state=fixture'),'/app?code=test&state=fixture')
})

test('root serves only an app shell for a returning browser, with no shared page caching',()=>{
  const {routes}=require('../vercel.json')
  function route(host,cookies={},query={}) {
    const headers={}
    for (const r of routes) {
      if (!r.src || !new RegExp(r.src).test('/')) continue
      if (r.has && !r.has.every(h=>h.type==='host'?host===h.value:h.type==='query'?h.key in query:
        h.type==='cookie' && h.key in cookies && (!h.value||cookies[h.key]===h.value))) continue
      Object.assign(headers,r.headers)
      if (!r.continue) return {dest:r.dest,cache:headers['Cache-Control']}
    }
  }
  assert.deepEqual(route(host),{dest:'/welcome.html',cache:'private, no-store'})
  for (const key of ['code','error']) {
    assert.deepEqual(route(host,{},{[key]:'test'}),{dest:'/index.html',cache:'private, no-store'})
    assert.equal(route(portal,{},{[key]:'test'}).dest,'/privacy.html')
  }
  for (const cookies of [{gpaway_sso:'legacy'},{gpaway_seen:'1'}]) {
    assert.deepEqual(route(host,cookies),{dest:'/index.html',cache:'private, no-store'})
    assert.equal(route('privacy.gpaway.cn',cookies).dest,'/privacy.html')
    assert.equal(route('admin.gpaway.cn',cookies).dest,'/admin.html')
  }
})

test('remembered sessions start before the app, reuse one response and never race authentication callbacks',async()=>{
  function start({cookie='gpaway_seen=1',query='',hash='',pending='',origin='https://gpaway.cn',direct=false}={}) {
    const calls=[]
    const context={window:{__gpawayDirectLogin:direct},location:{origin,search:query,hash},document:{cookie},
      sessionStorage:{getItem:key=>key===pending?'1':null},AbortSignal,
      fetch:async (path,options)=>{
        calls.push({path,...JSON.parse(options.body)})
        return Response.json({ok:true})
      }}
    return {transport:sessionRequests(context),calls,context}
  }
  const early=start()
  assert.deepEqual(early.calls,[{path:'/api/account-status',ticket:'resume',bootstrap:true}])
  assert.equal((await early.transport.takeInitial()).ok,true)
  assert.equal(early.calls.length,1)
  const closed=start()
  closed.context.document.cookie=''
  assert.equal(await closed.transport.takeInitial(),null)
  for(const params of [{cookie:'',direct:true},{origin:'https://privacy.gpaway.cn'},
     {query:'?code=fixture'},{hash:'#access_token=fixture'},{query:'?state=fixture'},
     ...['gpaway.pending-2fa','gpaway.microsoft-oauth','gpaway.pending-email-verification'].map(pending=>({pending}))]){
    const {calls,transport}=start(params)
    assert.equal(await transport.takeInitial(),null)
    assert.equal(calls.length,0)
  }
  const legacy=start({cookie:''})
  assert.equal(legacy.calls.length,0)
  assert.ok((await legacy.transport.takeInitial()).ok)
  assert.equal(legacy.calls.length,1)
})

test('manual sign-in in another tab cancels a pending first restore and ignores late results',async()=>{
  let signal,listener
  const gate=Promise.withResolvers()
  const ctx={window:{},location:{origin:'https://gpaway.cn',search:'',hash:''},document:{cookie:'gpaway_seen=1'},
    sessionStorage:{getItem:()=>null},AbortController,AbortSignal,
    BroadcastChannel:class{
      addEventListener(type,cb){listener=cb}
      removeEventListener(type,cb){assert.equal(cb,listener);listener=null}
    },
    fetch:async (path,options)=>{signal=options.signal;return gate.promise}}
  const transport=sessionRequests(ctx)
  const first=transport.takeInitial()
  listener({data:'check'})
  assert.equal(signal.aborted,false)
  listener({data:'signin'})
  assert.equal(signal.aborted,true)
  gate.resolve(Response.json({user:{id},access_token:access,expires_at:exp}))
  assert.equal((await first).cancelled,true)
  assert.equal(listener,null)
})

test('password and Google login each check the authenticator once and stop on a cancelled challenge',async()=>{
  const source=readFileSync('assets/cloud-account-entry.js','utf8')
  const attach=source.slice(source.indexOf('async function attach('),source.indexOf('function sameState('))
  const method=source.slice(source.indexOf('async passwordLogin('),source.indexOf('saveProfile(profile) {'))
  for(const channel of ['password','google']) {
    let checks=0,issued=0
    const data={user:{id},session:{access_token:access,user:{id}}}
    const env={window:{},pending2faKey:'pending',sessionStorage:{setItem(){}},
      reserveAttempt:async()=>{},client:{auth:{signInWithPassword:async()=>({data})}},
      enforceTotpIfEnabled:async()=>{checks++;return false},
      syncSessionCookie:()=>{issued++}}
    const code=attach+';({attach,'+method+'})'
    const login=vm.runInNewContext(code,env)
    if(channel==='password')await login.passwordLogin('fixture@example.invalid','fixture')
    else assert.equal(await login.attach(data.user,data.session,false,'google','google'),false)
    assert.equal(checks,1)
    assert.equal(issued,0)
  }
})

test('callback issues exactly once after fresh identity, gate and consent, with a scoped bootstrap',async t=>{
  const u=upstream(t)
  const headers={authorization:'Bearer '+access,'x-gpaway-account':id}
  const body={callbackProvider:'azure',refresh:'callback-fixture'}
  const issue=(extra={},provider={})=>call('issue','',{...headers,...extra},{...body,...provider})
  const r=await issue()
  assert.equal(r.code,200)
  assert.equal(r.data.userId,id)
  assert.equal(r.data.issued,true)
  assert.equal(r.data.initial.cloud.revision,3)
  assert(!JSON.stringify(r.data).includes('callback-fixture'))
  assert.equal(r.headers['Set-Cookie'].filter(v=>v.startsWith('gpaway_sso=')).length,1)
  assert.ok(u.reads.every(v=>v.headers.Authorization===headers.authorization))
  for (const args of [[{'x-gpaway-account':'someone-else'}],[{host:portal,origin:'https://'+portal}],[{},{callbackProvider:'google'}]]) {
    const bad=await issue(...args)
    assert.equal(bad.code,args[0]['x-gpaway-account']?409:403)
    assert.equal(bad.headers['Set-Cookie'],undefined)
  }
  for (const control of [{pending:true},{suspended:true},{outage:true},{revoked:true}]) {
    Object.assign(u,control)
    const denied=await issue()
    assert(denied.code>=400)
    assert.equal(denied.headers['Set-Cookie'],undefined)
    delete u[Object.keys(control)[0]]
  }
  for(const control of [{consent:false},{unavailable:true},{stateId:'other'}]){
    Object.assign(u,control)
    const none=await issue()
    assert.equal(none.data.issued,false)
    assert.equal(none.data.initial,control.consent===false?null:undefined)
    assert.equal(none.headers['Set-Cookie'],undefined)
    delete u[Object.keys(control)[0]]
  }
})

test('portal renews cookies after the short ticket expires without disclosing credentials or cloud data',async t=>{
  const c=upstream(t)
  const {long,all}=await remembered()
  const h={host:portal,origin:'https://'+portal,'sec-fetch-site':'same-origin','x-gpaway-account':id}
  const valid=await call('portal-renew',all,h)
  assert.deepEqual(valid.data,{ok:true})
  assert.equal(valid.headers['Set-Cookie'],undefined)
  for(const changes of [{host},{origin:'https://'+host},{'x-gpaway-session':''},{'sec-fetch-site':'cross-site'},{authorization:'Bearer '+access}]){
    assert.equal((await call('portal-renew',long,{...h,...changes})).code,403)
  }
  assert.equal((await call('portal-renew',long,h,{bootstrap:true})).code,403)
  assert.equal((await call('portal-renew',long,{...h,'x-gpaway-account':'someone-else'})).code,409)
  assert.equal(c.refreshRequest,undefined)
  const r=await call('portal-renew',long,h)
  assert.deepEqual(r.data,{ok:true})
  assert.ok(r.headers['Set-Cookie'].some(s=>s.startsWith('gpaway_sso=') && s.includes('HttpOnly')))
  assert.equal(c.reads,undefined)
  c.revoked=true
  assert.equal((await call('portal-renew',long,h)).code,401)
  assert.equal((await call('portal-renew','',h)).code,401)
})

test('agreement gate distinguishes a confirmed missing record from a failed or unrelated lookup',async t=>{
  const {checkAgreement}=require('../api/_lib/portal-user')
  const auth={user:{id},env:{url:'https://db.invalid',serviceKey:'fixture'}}
  const release=require('../api/_lib/consent-release.json')
  let answer=[]
  t.mock.method(global,'fetch', async url=>{
    const query=new URL(url).searchParams
    assert.equal(query.get('user_id'),'eq.'+id)
    assert.equal(query.get('terms_version'),'eq.'+release.version)
    assert.equal(query.get('privacy_version'),'eq.'+release.version)
    return answer===null?new Response(null,{status:503}):Response.json(answer)
  })
  assert.equal((await checkAgreement(auth)).code,'agreement_required')
  for (answer of [null,{},[{user_id:'someone-else'}]]) {
    assert.equal((await checkAgreement(auth)).code,'agreement_unavailable')
  }
  answer=[{user_id:id}]
  assert.equal(await checkAgreement(auth),auth)
  assert.deepEqual(await checkAgreement({status:401,error:'no login'}),{status:401,error:'no login'})
})

test('email bootstrap binds auth, consent round and academic data to the signed-in identity',async t=>{
  const u=upstream(t)
  const issue=()=>call('issue','',{authorization:'Bearer '+access,'x-gpaway-account':id},{callbackProvider:'email',refresh:'fixture'})
  assert.equal((await issue()).code,403)
  u.provider='email'
  for (const key of ['pending','suspended','outage','revoked']){
    u[key]=true
    const denied=await issue()
    assert.ok(denied.code>=400)
    assert.equal(denied.headers['Set-Cookie'],undefined)
    delete u[key]
  }
  u.renewal=false
  const first=await issue()
  assert.equal(first.data.initial,null)
  assert.equal(first.data.issued,false)
  assert.equal(first.headers['Set-Cookie'],undefined)
  u.renewal=true
  const ok=await issue()
  assert.equal(ok.data.initial.confirmation,require('../api/_lib/consent-release.json').confirmation)
  assert.equal(ok.data.initial.cloud.revision,3)
  assert.equal(ok.data.issued,true)
  assert.ok(u.reads.every(row=>row.headers.Authorization==='Bearer '+access))
})
