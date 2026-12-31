'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const source=require('node:fs').readFileSync('assets/cloud-account-entry.js','utf8')
const part=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)+1))
function setup() {
  const storage=new Map([['local',JSON.stringify({a:2,b:[3]})]])
  const account={id:'fixture',storageKey:'local',syncKey:'ack',revisionKey:'revision',pendingWriteKey:'pending',revision:1,synced:'{"a":1}'}
  let revision=1, remote={a:1}, attempts=0
  const timer=[], notices=[], writes=[]
  const query={
    update({state}){writes.push(state);return this},
    eq(key,value){if(key==='user_id')assert.equal(value,'fixture');else this.expected=value;return this},
    select(){return this},
    async maybeSingle() {
      attempts++
      if(this.expected!==revision)return {data:null}
      remote=writes.at(-1)
      revision++
      if(attempts===1)throw Error('lost acknowledgement')
      return {data:{user_id:account.id,revision}}
    }
  }
  const ctx={client:{from:()=>query},table:'records',active:account,saveInFlight:null,pushTimer:null,
    readState:async id=>{assert.equal(id,account.id);return {revision,state:remote}},
    localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
    setTimeout(fn,ms){timer.push({fn,ms})},clearTimeout(){},navigator:{onLine:true},notify(text){notices.push(text)}}
  const save=vm.runInNewContext([part('function markSynced','/** 提交原生'),part('function sameState(','\n}')+'\n}',
    part('async function flushSave()','/** 调用服务端 RPC'),'flushSave'].join('\n'),ctx)
  return {save,account,ctx,timer,notices,storage,writes,query,change(){remote={a:99};revision++}}
}

test('a lost reply is reconciled by content before retrying newer edits',async()=>{
  for(const mode of ['identical','newer','undo','changed','switched','offline']){
    const f=setup()
    if(mode==='offline')f.ctx.navigator.onLine=false
    await f.save()
    assert.equal(f.notices.length,1)
    assert.equal(f.storage.get('pending'),'2')
    assert.equal(f.timer.length,mode==='offline'?0:1)
    if(mode==='newer')f.storage.set('local','{"a":3}')
    if(mode==='undo')f.storage.set('local',f.account.synced)
    if(mode==='changed')f.change()
    if(mode==='switched'){
      f.ctx.active={id:'other'}
      await f.timer[0].fn()
      assert.equal(f.writes.length,1)
      assert.ok(!f.storage.has('ack'))
      continue
    }
    await f.save()
    if(mode==='changed'){
      assert.equal(f.account.conflict,true)
      assert.ok(!f.storage.has('ack'))
    }else{
      assert.equal(f.account.revision,['newer','undo'].includes(mode)?3:2)
      assert.equal(f.storage.get('revision'),String(f.account.revision))
      assert.equal(f.writes.length,f.account.revision-1)
      assert.equal(f.account.synced,f.storage.get('local'))
      assert.equal(f.storage.get('ack'),f.account.synced)
      assert.equal(f.storage.has('pending'),false)
      assert.ok(!f.account.conflict)
    }
  }
})

test('a failed send, lost response and later edits are reconciled in sequence',async()=>{
  const f=setup()
  const submit=f.query.maybeSingle
  f.query.maybeSingle=async()=>{throw Error('disconnected before sending')}
  await f.save()
  f.storage.set('local','{"a":4}')
  f.query.maybeSingle=submit
  await f.save()
  assert.equal(f.account.pending,'{"a":4}')
  f.storage.set('local','{"a":5}')
  await f.save()
  assert.equal(f.account.revision,3)
  assert.equal(f.account.synced,'{"a":5}')
  assert.equal(f.account.pending,null)
})

test('a newer pending revision survives an old receipt and storage pressure does not block an upload',async()=>{
  const f=setup()
  await f.save()
  f.storage.set('pending','3')
  await f.save()
  assert.equal(f.account.revision,2)
  assert.equal(f.storage.get('pending'),'3')
  const limited=setup()
  limited.storage.set('ack',limited.account.synced)
  const set=limited.ctx.localStorage.setItem
  limited.ctx.localStorage.setItem=(key,value)=>{
    if(key==='pending')throw Error('no space')
    set(key,value)
  }
  await limited.save()
  assert.equal(limited.writes.length,1)
  assert.equal(limited.storage.has('ack'),false)
  await limited.save()
  assert.equal(limited.storage.get('ack'),limited.storage.get('local'))
})

test('stale and malformed receipts cannot overwrite newer local confirmations',async()=>{
  for (const receipt of [{user_id:'other',revision:2},{user_id:'fixture',revision:0},{user_id:'fixture',revision:9},{}]){
    const f=setup()
    f.query.maybeSingle=async()=>({data:receipt})
    await f.save()
    assert.equal(f.account.revision,1)
    assert.equal(f.storage.has('ack'),false)
    assert.equal(f.account.pending,f.storage.get('local'))
  }
  const f=setup()
  await f.save()
  f.storage.set('revision','4')
  f.storage.set('ack','{"a":8}')
  await f.save()
  assert.equal(f.storage.get('revision'),'4')
  assert.equal(f.storage.get('ack'),'{"a":8}')
})

test('read fallback rejects unrelated users, malformed state and invalid revisions',async()=>{
  const row={user_id:'fixture',revision:7,state:{a:1}}
  let data
  const q={select(){return this},eq(k,id){assert.equal(k,'user_id');assert.equal(id,'fixture');return this},maybeSingle:async()=>({data})}
  const read=vm.runInNewContext(part('async function readState','function markSynced')+';readState',{table:'test',client:{from:()=>q}})
  for(const changes of [{user_id:'other'},{revision:null},{revision:0},{state:null},{state:[]},{state:'invalid'}]){
    data={...row,...changes}
    await assert.rejects(read('fixture'))
  }
  data=row
  assert.equal(await read('fixture'),row)
  data=null
  assert.equal(await read('fixture'),null)
})

test('waiting for an old account to finish never acknowledges or saves the next account',async()=>{
  const f=setup()
  f.ctx.saveInFlight=Promise.resolve().then(()=>{f.ctx.active={id:'other'}})
  const flush=vm.runInNewContext('({'+part('async flushNow()', '// 发送转专业验证码')+'}).flushNow',f.ctx)
  const result=await flush()
  assert.equal(result.synced,false)
  assert.equal(result.error,'account_changed')
  assert.equal(f.writes.length,0)
})
