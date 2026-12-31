'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { fixture } = require('./support/test-db.cjs')
const { handle } = require('../api/_lib/subscriptions')

test('plan catalog follows live allowances, without granting access for a waitlist entry', async t => {
  const f = await fixture()
  t.after(f.close)
  const args = {p_user:f.uid,p_action:'join',p_tier:'plus',p_language:'zh'}
  const call = (overrides,role) => f.rpc('gpaway_subscription_state',{...args,...overrides},role)
  for (const role of ['anon','authenticated']) {
    await assert.rejects(call({},role),/permission denied/)
    await assert.rejects(f.rpc('gpaway_plan_allowances',{},role),/permission denied/)
  }
  await f.db.exec('update gpaway_token_limits set free=10,plus=70,pro=210,monthly_free=25,monthly_plus=175,monthly_pro=525')
  const initial = await call()
  assert.equal(initial.current,'free')
  assert.equal(initial.waitlist.status,'waiting')
  assert.deepEqual(initial.allowances,{
    free:{multiple:1,years:0},
    plus:{multiple:7,years:2},
    pro:{multiple:21,years:4}
  })
  await f.tier('plus')
  assert.equal((await call()).error,'already_included')
  assert.equal((await call({p_action:'cancel'})).error,'waitlist_changed')
  assert.equal((await call({p_action:'cancel',p_expected_joined_at:initial.waitlist.joined_at})).waitlist.status,'cancelled')
  assert.equal((await call({p_tier:'pro'})).current,'plus')
  await f.tier('pro')
  assert.equal((await call()).error,'already_included')
  await f.db.exec('update gpaway_token_limits set monthly_plus=170; update gpaway_subscriptions set expires_at=now()')
  const current = await call({p_action:'status'})
  assert.equal(current.current,'free')
  assert.equal(current.allowances.plus.multiple,null)
  await f.db.exec('update gpaway_token_limits set free=0')
  assert.equal((await call({p_action:'status'})).allowances.pro.multiple,null)
})

test('two devices cannot replace or cancel a newer waitlist entry, including a second registration in the same tier',async t=>{
  const f=await fixture()
  t.after(f.close)
  const auth={user:{id:f.uid,email:'fixture@example.invalid'}}
  const headers={authorization:'Bearer synthetic','x-gpaway-account':f.uid}
  const request=(operation,tier,expectedJoinedAt)=>{
    const res={setHeader(){},status(code){this.code=code;return this},json(body){return {code:this.code||200,...body}}}
    return handle({headers,body:{operation,tier,language:'zh',expectedJoinedAt}},res,auth,
      async(_,path,{body})=>Response.json(await f.rpc(path.split('/').at(-1),body)))
  }
  const stale=async(...args)=>{
    const result=await request(...args)
    assert.equal(result.code,409)
    assert.equal(result.error,'waitlist_changed')
    assert.match(result.message,/刷新/)
  }
  const joined=await request('join','plus')
  const first=joined.waitlist.joined_at
  assert.equal(joined.current,'free')
  assert.equal((await request('join','plus')).waitlist.joined_at,first)
  await stale('cancel')
  await stale('join','pro')
  const replacement=await request('join','pro',first)
  const second=replacement.waitlist.joined_at
  assert.notEqual(second,first)
  await stale('cancel','plus',first)
  await stale('cancel','plus',second)
  await stale('join','plus',first)
  assert.deepEqual((await request('status')).waitlist,replacement.waitlist)
  const cancelled=await request('cancel','pro',second)
  assert.deepEqual(cancelled.waitlist,{...replacement.waitlist,status:'cancelled'})
  await stale('join','plus',second)
  const renewed=await request('join','pro')
  assert.notEqual(renewed.waitlist.joined_at,second)
  await stale('cancel','pro',second)
  assert.deepEqual((await request('status')).waitlist,renewed.waitlist)
  await f.tier('pro')
  const paid=await request('cancel','pro',renewed.waitlist.joined_at)
  assert.equal(paid.waitlist.status,'cancelled')
  assert.equal(paid.current,'pro')
  assert.equal((await request('status')).current,'pro')
})

test('waitlist changes preserve microsecond precision and notification history without extending membership',async t=>{
  const f=await fixture()
  t.after(f.close)
  const args={p_user:f.uid,p_action:'join',p_tier:'plus',p_language:'en'}
  const call=overrides=>f.rpc('gpaway_subscription_state',{...args,...overrides})
  await call()
  await f.db.query("update gpaway_subscription_waitlist set joined_at='2026-03-21T01:02:03.123456Z' where user_id=$1",[f.uid])
  const raw=(await call({p_action:'status'})).waitlist.joined_at
  assert.match(raw,/\.123456/)
  const cancel={p_action:'cancel',p_expected_joined_at:raw}
  for(const role of ['anon','authenticated']){
    await assert.rejects(f.rpc('gpaway_subscription_state',{...args,...cancel},role),/permission denied/)
  }
  const rounded=new Date(raw).toISOString()
  assert.equal((await call({...cancel,p_expected_joined_at:rounded})).error,'waitlist_changed')
  assert.equal((await call(cancel)).waitlist.status,'cancelled')
  const next=await call({})
  await f.db.query("update gpaway_subscription_waitlist set status='notified' where user_id=$1",[f.uid])
  assert.equal((await call({...cancel,p_expected_joined_at:next.waitlist.joined_at})).error,'waitlist_changed')
  const status=await call({p_action:'status'})
  assert.equal(status.waitlist.status,'notified')
  assert.equal(status.current,'free')
})
