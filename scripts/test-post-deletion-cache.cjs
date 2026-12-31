'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const cloud = fs.readFileSync('assets/cloud-account-entry.js', 'utf8')
const ai = fs.readFileSync('assets/ai-workspace.js', 'utf8')
const key = 'sb-example-auth-token'
const pkce = key + '-code-verifier'

// 使用与 Storage 相同的键枚举行为，支持现有按账号清理的代码。
class Store {
  // 读取浏览器原始值。
  getItem(k) { return this[k] ?? null }
  // 保存测试值。
  setItem(k, value) { this[k] = value }
  // 清除单个键。
  removeItem(k) { delete this[k] }
}

// 创建两个完全独立的模拟登录身份，区分上游令牌和站点令牌。
function session(id) {
  return {user:{id, identities:[{provider:'azure',id}]}, access_token:'site-'+id, refresh_token:'site-refresh-'+id}
}

// 运行实际会话存储和票据函数。测试不调用远程服务。
function client(window, fetch) {
  const start = cloud.indexOf('function sessionValue(')
  const end = cloud.indexOf('function recordLoginEvent(')
  const cleanup = cloud.slice(cloud.indexOf('function clearLocalAccount('),cloud.indexOf('function resolveConflict('))
  window.GPAwaySessionRequests={withSessionLock:send=>send()}
  const shared = cloud.slice(cloud.indexOf('function sessionClaims('),cloud.indexOf('/** 初始化主站云端账号模块'))
  return vm.runInNewContext(cloud.slice(start,end)+shared+cleanup+';({sessionStorage,syncSessionCookie,clearLocalAccount})',
    {window,fetch,AbortSignal,atob,crypto:require('node:crypto').webcrypto,localStorage:new Store()})
}

test('SDK channels differ across tabs while a reload retains only its own sanitized session and PKCE verifier',()=>{
  const disk=new Store()
  const a=client({sessionStorage:disk}).sessionStorage
  const b=client({sessionStorage:new Store()}).sessionStorage
  const first=a.isolate(key),second=b.isolate(key)
  assert.notEqual(first,second)
  a.setItem(first,JSON.stringify({...session('a'),provider_token:'external'}))
  a.setItem(first+'-code-verifier','pkce-fixture')
  assert.equal(b.getItem(second),null)
  assert.equal(disk.getItem(first),null)
  assert.deepEqual(JSON.parse(disk.getItem(key)),session('a'))
  const restored=client({sessionStorage:disk}).sessionStorage
  const next=restored.isolate(key)
  assert.notEqual(next,first)
  assert.equal(restored.getItem(next+'-code-verifier'),'pkce-fixture')
  assert.deepEqual(JSON.parse(restored.getItem(next)),session('a'))
  restored.removeItem(next)
  assert.equal(disk.getItem(key),null)
})

// 模拟首次 OAuth 回调和旧版缓存读取。
test('Supabase sessions drop both provider tokens without modifying site login or PKCE', () => {
  const disk = new Store()
  const {sessionStorage:store} = client({sessionStorage:disk})
  assert.match(cloud,/storage: sessionStorage,/)
  const raw = JSON.stringify({...session('a'),provider_token:'external',provider_refresh_token:'external-refresh'})
  disk.setItem(key,raw)
  assert.deepEqual(JSON.parse(store.getItem(key)),session('a'))
  assert.deepEqual(JSON.parse(disk.getItem(key)),session('a'))
  store.removeItem(key)
  store.setItem(key,raw)
  assert.deepEqual(JSON.parse(disk.getItem(key)),session('a'))
  store.setItem(pkce,'"test-pkce"')
  assert.equal(store.getItem(pkce),'"test-pkce"')
  disk.setItem(key,'{invalid-json')
  assert.equal(store.getItem(key),null)
  assert.equal(disk.getItem(key),null)
})

// 浏览器限制存储时不保留旧提供商令牌，也不影响其他登录键。
test('denied storage and quota failures preserve only a sanitized in-page session', () => {
  const disk = new Store()
  // 模拟存储配额耗尽。
  disk.setItem = () => { throw Error('blocked') }
  for (const window of [{sessionStorage:disk},{/* 模拟完全禁止存储。 */ get sessionStorage(){throw Error('blocked')}}]) {
    const {sessionStorage:store} = client(window)
    store.setItem(key,JSON.stringify({...session('a'),provider_token:'external'}))
    store.setItem(pkce,'code')
    assert.deepEqual(JSON.parse(store.getItem(key)),session('a'))
    store.removeItem(key)
    assert.equal(store.getItem(key),null)
    assert.equal(store.getItem(pkce),'code')
  }
})

// 注销回执和令牌自动刷新交错时，另一账号不会被覆盖或误删。
test('erased identity cannot repopulate session, AI boot state or a queued SSO ticket',async () => {
  const erased = new Set()
  const disk = new Store()
  const window = {sessionStorage:disk, GPAwayAccountErased:erased.has.bind(erased)}
  const requests = []
  // 只记录实际发出票据的模拟账号。
  const fetch = async (_,opts) => { requests.push(opts.headers.Authorization); return {ok:true} }
  const {sessionStorage:store,syncSessionCookie,clearLocalAccount} = client(window,fetch)
  store.setItem(key,JSON.stringify(session('a')))
  const pending = syncSessionCookie(session('a'))
  erased.add('a')
  assert.equal(await pending,false)
  assert.equal(store.getItem(key),null)
  store.setItem(key,JSON.stringify(session('b')))
  store.setItem(key,JSON.stringify(session('a')))
  assert.deepEqual(JSON.parse(store.getItem(key)),session('b'))
  assert.equal(await syncSessionCookie(session('b')),true)
  assert.deepEqual(requests,['Bearer site-b'])
  const state = {consentVersion:require('../api/_lib/ai-consent').CURRENT_AI_CONSENT_VERSION,consentValid:true,sessions:[{title:'example'}]}
  // 每个工作区仅能清理自己的缓存。
  function cache(owner,connected=true,active=true) {
    const src = ai.slice(ai.indexOf('const bootCacheKey ='),ai.indexOf('const cached = readBootCache()'))
    return vm.runInNewContext(src+';({readBootCache,writeBootCache})',{owner,window,sessionStorage:disk,state,root:{isConnected:connected},bridge:{getUserId:()=>active?owner.slice(6):''}})
  }
  const a = cache('cloud-a'), b = cache('cloud-b')
  cache('cloud-b',false).writeBootCache()
  cache('cloud-b',true,false).writeBootCache()
  assert.equal(disk.getItem('gpaway.ai.boot.v1:cloud-b'),null)
  b.writeBootCache()
  disk.setItem('gpaway.ai.boot.v1:cloud-a', disk.getItem('gpaway.ai.boot.v1:cloud-b'))
  assert.equal(a.readBootCache(),null)
  a.writeBootCache()
  assert.equal(disk.getItem('gpaway.ai.boot.v1:cloud-a'),null)
  assert.equal(b.readBootCache().consentValid,true)
  const saved=JSON.parse(disk.getItem('gpaway.ai.boot.v1:cloud-b'))
  for(const changed of [{owner:'cloud-c'},{consentVersion:'ai-v0.9'},{at:'bad'},{at:Date.now()+30000}]) {
    disk.setItem('gpaway.ai.boot.v1:cloud-b',JSON.stringify({...saved,...changed}))
    assert.equal(b.readBootCache(),null)
    assert.equal(disk.getItem('gpaway.ai.boot.v1:cloud-b'),null)
  }
  b.writeBootCache()
  store.setItem('gpaway.profile.v1:cloud-a','profile')
  clearLocalAccount({id:'a'})
  assert.equal(disk.getItem('gpaway.profile.v1:cloud-a'),null)
  assert.equal(b.readBootCache().consentValid,true)
})

// 审核状态响应晚于注销回执时，不能落地资料、发放票据或记录新的同意。
test('late account checks cannot restore an erased profile or consent',async () => {
  let erased = false
  const writes = []
  const localStorage = new Store()
  const user = {id:'a',user_metadata:{gpaway_display_name:'profile'}}
  const source = cloud.slice(cloud.indexOf('async function attach('),cloud.indexOf('\n}',cloud.indexOf('async function attach('))+2)
  const attach = vm.runInNewContext('('+source+')',{
    active:null, localStorage, agreementVersion:'test', privacyVersion:'test', AbortSignal,
    // 延迟用户状态查询期间触发注销回执。
    client:{
      // 模拟尚未确认协议的用户。
      from(){return this},
      // 选择模拟的协议列。
      select(){return this},
      // 保持按用户过滤的查询链。
      eq(){return this},
      // 返回空的协议记录。
      async limit(){return {data:[]}},
      // 准备模拟暂停查询。
      rpc(){return this},
      // 模拟暂停查询返回时账号已被注销。
      async abortSignal(){erased=true;return {data:false}}
    },
    // 站点校验在用户注销之前已完成。
    async enforceTotpIfEnabled(){return true},
    // 记录本不应发生的会话和同意操作。
    syncSessionCookie(){writes.push('ticket')},
    // 记录可能被错误发起的协议写入。
    async recordServerConsent(){writes.push('consent')},
    window:{/* 读取测试中的注销状态。 */ GPAwayAccountErased(){return erased}}
  })
  await assert.rejects(attach(user,session('a'),true,'microsoft'),/已注销/)
  assert.deepEqual(writes,[])
  assert.equal(localStorage.getItem('gpaway.profile.v1:cloud-a'),null)
})
