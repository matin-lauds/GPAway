'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const {processAccountDeletion,eraseAccountStores}=require('../assets/account-cleanup')
const owner=randomUUID(),other=randomUUID()

// 构造独立可枚举的站点存储。
function storage(id){
  return {
    ['gpaway.v1:cloud-'+owner]:'synthetic',
    ['gpaway.v1:cloud-'+other]:'keep',
    'gpaway.totp-cache.v1':JSON.stringify({uid:'cloud-'+id}),
    /* 查询单条数据。 */ getItem(key){return this[key]},
    /* 清理单条数据。 */ removeItem(key){delete this[key]}
  }
}

// 验证回执不能清空另一账号的动态验证状态。
test('an erasure receipt only clears the matching authenticator cache',()=>{
  const mine=storage(owner),theirs=storage(other)
  eraseAccountStores(owner,[mine,theirs])
  assert.equal(mine['gpaway.totp-cache.v1'],undefined)
  assert.equal(JSON.parse(theirs['gpaway.totp-cache.v1']).uid,'cloud-'+other)
  assert.equal(theirs['gpaway.v1:cloud-'+other],'keep')
})

// 模拟浏览器禁用本地存储或 Cache Storage，当前账号仍必须退出。
test('erasure releases the active session despite unavailable browser storage',async t=>{
  const session=storage(owner),events=[]
  const globals={
    window:{
      __gpawayActiveAccount:{keyId:'cloud-'+owner},sessionStorage:session,
      /* 模拟禁用持久化存储。 */ get localStorage(){throw Error('blocked')},
      /* 记录云端同步取消事件。 */ dispatchEvent(e){events.push(e.detail)}
    },
    document:{cookie:'gpaway_cleanup=1'},
    location:{hostname:'gpaway.cn', /* 模拟页面退出。 */ replace(path){events.push(path)}},
    caches:{ /* 模拟本机缓存故障。 */ async keys(){throw Error('no storage')}}
  }
  for(const [name,value] of Object.entries(globals)){
    const before=Object.getOwnPropertyDescriptor(global,name)
    Object.defineProperty(global,name,{value,configurable:true})
    t.after(()=>{if(before)Object.defineProperty(global,name,before);else delete global[name]})
  }
  let id='invalid'
  t.mock.method(global,'fetch',async()=>Response.json({id}))
  await processAccountDeletion()
  assert.deepEqual(events,[])
  id=other
  await processAccountDeletion()
  assert.equal(window.__gpawayActiveAccount.keyId,'cloud-'+owner)
  id=owner
  await processAccountDeletion()
  assert.equal(window.__gpawayActiveAccount,null)
  assert.equal(session['gpaway.v1:cloud-'+owner],undefined)
  assert.deepEqual(events,[other,owner,'/app'])
})

test('a failed receipt retries online and cannot remove the next signed-in account',async()=>{
  const localStorage=storage(owner), sessionStorage=storage(other)
  sessionStorage['sb-test-auth-token']=JSON.stringify({user:{id:other}})
  sessionStorage['gpaway.ai.boot.v1:cloud-'+owner]='old'
  sessionStorage['gpaway.ai.boot.v1:cloud-'+other]='current'
  const window=Object.assign(new EventTarget(),{localStorage,sessionStorage})
  const document=Object.assign(new EventTarget(),{cookie:'gpaway_cleanup=1'})
  const location={hostname:'gpaway.cn',replace(){assert.fail('A different account is open')}}
  const gate=Promise.withResolvers()
  let requests=0
  const fetch=async(_url,options)=>{
    if(++requests===1)throw Error('offline')
    assert.ok(options.signal instanceof AbortSignal)
    return gate.promise
  }
  vm.runInNewContext(readFileSync('assets/account-cleanup.js','utf8'),{window,document,location,fetch,AbortSignal,CustomEvent})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(localStorage['gpaway.v1:cloud-'+owner],'synthetic')
  window.dispatchEvent(new Event('online'))
  assert.equal(requests,2)
  window.__gpawayActiveAccount={keyId:'cloud-'+other}
  gate.resolve(Response.json({id:owner}))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(window.__gpawayActiveAccount.keyId,'cloud-'+other)
  assert.ok(window.GPAwayAccountErased(owner))
  assert.ok(!window.GPAwayAccountErased(other))
  assert.equal(localStorage['gpaway.v1:cloud-'+owner],undefined)
  assert.equal(localStorage['gpaway.v1:cloud-'+other],'keep')
  assert.equal(sessionStorage['gpaway.ai.boot.v1:cloud-'+owner],undefined)
  assert.equal(sessionStorage['gpaway.ai.boot.v1:cloud-'+other],'current')
  assert.equal(JSON.parse(sessionStorage['sb-test-auth-token']).user.id,other)
})
