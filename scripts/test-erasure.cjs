'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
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
