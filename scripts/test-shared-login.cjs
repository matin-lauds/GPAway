'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const handler=require('../api/account-status')
const ticket=require('../api/_lib/ticket')
const {getAuthenticatedUser}=require('../api/_lib/supabase')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
Object.assign(process.env,{GPAWAY_KEY_ROOT:'synthetic',GPAWAY_SUPABASE_URL:'https://db.invalid',
  GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'fixture',GPAWAY_SUPABASE_PUBLISHABLE_KEY:'fixture'})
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
    if(path==='/auth/v1/user') return control.revoked?new Response(null,{status:401}):Response.json({id,email:'fixture@example.invalid',identities:[{provider:'azure',identity_data:{secret:'private'}}]})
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
  const restore=vm.runInNewContext(source.slice(source.indexOf('function sessionId('),source.indexOf('/** 初始化主站云端账号模块'))+';restoreSharedSession',context)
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
