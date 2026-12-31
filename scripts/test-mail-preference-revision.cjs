'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {PGlite}=require('@electric-sql/pglite')
const {migration}=require('./support/test-db.cjs')

test('an older portal or agreement cannot renew a withdrawn subscription',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,
      deleted_at timestamptz,banned_until timestamptz,is_anonymous boolean,
      raw_user_meta_data jsonb,raw_app_meta_data jsonb);
    create table public.gpaway_admins(id uuid primary key);
    create table public.gpaway_account_suspensions(user_id uuid,released_at timestamptz);
    ${migration('email_campaigns')}
    ${migration('mail_preference_revision')}
  `)
  const id=randomUUID(),address='student@example.invalid'
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,address])
  const preference=async (choice=null,source=null,email=address)=>(await db.query(
    'select public.gpaway_mail_preference($1,$2,$3,$4) as pref',[id,email,choice,source])).rows[0].pref
  const grant=async ()=>(await db.query('select grant_id from public.gpaway_mail_preferences where user_id=$1',[id])).rows[0].grant_id
  async function checkAudience(updates) {
    const {rows:[{recipients}]}=await db.query('select public.gpaway_mail_audience() as recipients')
    assert.equal(recipients.updates.count,updates)
    assert.equal(recipients.service.count,1)
  }
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role)
    await assert.rejects(preference(true,'portal-r1:new'),{code:'42501'})
    await db.exec('reset role')
  }
  await db.exec('set role service_role')
  assert.deepEqual(await preference(),{decided:false,subscribed:false})
  assert.deepEqual(await preference(true,'portal-r1:new','other@example.invalid'),{error:'unverified'})
  assert.deepEqual(await preference(true,'portal'),{stale:true})
  const first=await preference(true,'agreement-r1:new')
  assert.equal(first.source,'agreement')
  assert.equal(first.subscribed,true)
  const oldGrant=await grant()
  await checkAudience(1)

  // An opt-in that was still in flight when another device withdrew consent.
  const off=await preference(false,'portal')
  assert.equal(off.subscribed,false)
  assert.equal(off.source,'portal')
  assert.equal(off.grantedAt,first.grantedAt)
  for(const old of ['portal-r1:new','agreement-r1:new','portal-r1:'+first.changedAt,'agreement-r1:'+first.changedAt,'portal'])
    assert.deepEqual(await preference(true,old),{stale:true})
  assert.deepEqual(await preference(true,'agreement'),off)
  await checkAudience(0)

  // The portal may explicitly resubscribe only against its own current observation.
  const observed='portal-r1:'+off.changedAt
  const renewed=await preference(true,observed)
  assert.equal(renewed.subscribed,true)
  assert.equal(renewed.source,'portal')
  const newGrant=await grant()
  await checkAudience(1)
  assert.notEqual(newGrant,oldGrant)
  const revoke=grant=>db.query('select public.gpaway_mail_unsubscribe($1)',[grant])
  await revoke(oldGrant)
  assert.deepEqual(await preference(),renewed)
  await revoke(newGrant)
  assert.deepEqual(await preference(true,observed),{stale:true})
  assert.deepEqual(await preference(true,'agreement-r1:'+off.changedAt),{stale:true})
  await checkAudience(0)
  const revoked=await preference()
  assert.equal(revoked.source,'unsubscribe')
  assert.equal(revoked.subscribed,false)
  assert.equal((await preference(true,'agreement-r1:'+revoked.changedAt)).source,'agreement')
})
