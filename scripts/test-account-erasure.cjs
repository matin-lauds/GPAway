'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID, createHmac } = require('node:crypto')
const { fixture, migration } = require('./support/test-db.cjs')
const { connect } = require('./support/test-routes.cjs')
const mail = require('../api/_lib/email')
const calendar = require('../api/export-data')
const { version } = require('../api/_lib/consent-release.json')
process.env.GPAWAY_KEY_ROOT = randomUUID()
process.env.GPAWAY_DELETE_ACCOUNT_KEY = randomUUID()
process.env.GPAWAY_DELETION_RECEIPT_KEY = randomUUID()

// Use the application migrations. Only Auth's two standard tables and the storage buckets are simulated.
async function prepare(f) {
  const account = migration('compliance_subdomains_and_admin')
  const workspace = migration('ai_consent_and_workspace')
  const sessions = migration('session_proof')
  const passkeys = migration('user_passkeys_and_recovery')
  const activity = migration('account_activity_logs_and_passkey_delete')
  const totp = migration('authenticator_baseline')
  await f.db.exec(`
    alter table auth.users add column email text unique;
    create table auth.sessions(id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade);
    ${sessions.slice(0,sessions.indexOf('create or replace function'))}
    ${totp.slice(0,totp.indexOf('alter table public.gpaway_admins'))}
    ${passkeys.slice(0,passkeys.indexOf('create or replace function'))}
    ${workspace.slice(0,workspace.indexOf('-- 6. Private Storage'))}
    ${account.slice(account.indexOf('-- 1. Agreement consent'),account.indexOf('create or replace function'))}
    ${account.slice(account.indexOf('-- 5. Account deletion codes'),account.indexOf('-- 6. Automated email'))}
    ${activity.slice(activity.indexOf('CREATE TABLE IF NOT EXISTS public.gpaway_account_activity_logs'))}
  `)
}

test('confirmed deletion retires calendar links, waitlist, login devices, AI data and files before a same-email return', async t => {
  const year = new Date().getUTCFullYear()+1, code = year+'SPW'
  const section = {termCode:code,sectionId:'demo',courseCode:'DEMO 1010',sectionNumber:'W01',credits:3,title:'Course',
    startDate:year+'-02-10',endDate:year+'-06-06',meetings:[{days:[1,3],startMin:600,endMin:675,room:'Demo'}]}
  const data = {termPlans:{[code]:{termCode:code,activePlanId:'main',plans:[{id:'main',sections:[section]}]}},grades:'prior record'}
  const f = await fixture(data,['calendar_subscriptions','ai_memories'])
  t.after(f.close)
  await prepare(f)
  const uid=f.uid, other=randomUUID(), email='qa@example.invalid'
  const rows = async (sql,...args) => (await f.db.query(sql,args)).rows
  const files = new Map([['gpaway-ai-attachments',new Set()],['gpaway-exports',new Set()]])
  await rows('update auth.users set email=$1 where id=$2',email,uid)
  await f.insert(other,{grades:'separate'})
  for (const id of [uid,other]) {
    await f.tier('plus',id)
    await f.rpc('gpaway_subscription_state',{p_user:id,p_action:'join',p_tier:'pro',p_language:'zh'})
    await rows('insert into auth.sessions(user_id) values ($1),($1)',id)
    await rows('insert into gpaway_session_proofs(session_id,user_id) select id,user_id from auth.sessions where user_id=$1',id)
    await rows('insert into gpaway_user_totp(user_id) values($1)',id)
    await rows('insert into gpaway_agreement_consents(user_id,terms_version,privacy_version) values($1,$2,$2)',id,version)
    await rows("insert into gpaway_user_passkeys(user_id,credential_id,public_key_spki,algorithm) values($1,$2,'local',-7)",id,randomUUID())
    await rows("insert into gpaway_user_recovery_codes(user_id,code_hash) values($1,'local')",id)
    await rows("insert into gpaway_account_activity_logs(user_id,category,action) values($1,'login','email')",id)
    await rows("insert into gpaway_ai_consents(user_id,consent_version,status) values($1,'fixture','granted')",id)
    await rows("insert into gpaway_ai_memories(user_id,summary) values($1,'sample memory')",id)
    const [chat] = await rows('insert into gpaway_ai_sessions(user_id) values($1) returning id',id)
    await rows("insert into gpaway_ai_messages(user_id,session_id,role,content) values($1,$2,'user','sample')",id,chat.id)
    await rows("insert into gpaway_ai_plan_snapshots(user_id,session_id,previous_state,applied_patch) values($1,$2,'{}','{}')",id,chat.id)
    const attachment = randomUUID(), storagePath=id+'/'+attachment
    files.get('gpaway-ai-attachments').add(storagePath)
    files.get('gpaway-exports').add(id+'/backup.zip')
    await rows(`insert into gpaway_ai_attachments(user_id,id,session_id,kind,file_name,mime_type,file_size,storage_path)
      values($1,$2,$3,'file','note.txt','text/plain',4,$4)`,id,attachment,chat.id,storagePath)
  }
  // No mail, external database or external file storage.
  t.mock.method(mail,'mailConfigured',()=>true)
  t.mock.method(mail,'sendAutomatedEmail',async()=>({sent:false}))
  let lookup
  const api=connect(f,async (url,opts) => {
    const p=url.pathname, filter=k=>url.searchParams.get(k)?.slice(3)
    const body=opts.body && JSON.parse(opts.body)
    if(p==='/rest/v1/gpaway_agreement_consents')return Response.json(await rows(
      'select user_id from gpaway_agreement_consents where user_id=$1 and terms_version=$2 and privacy_version=$3',
      filter('user_id'),filter('terms_version'),filter('privacy_version')))
    if(p==='/rest/v1/gpaway_user_totp')return Response.json(await rows('select enabled from gpaway_user_totp where user_id=$1',filter('user_id')))
    if(p==='/rest/v1/gpaway_deletion_codes'){
      if(opts.method==='GET'&&lookup)return lookup
      if(opts.method==='GET')return Response.json(await rows('select * from gpaway_deletion_codes where user_id=$1',filter('user_id')))
      return Response.json(await rows(`update gpaway_deletion_codes
        set consumed=coalesce($1,consumed),attempts=coalesce($2,attempts)
        where user_id=$3 and issued_at=$4 and attempts=$5 and not consumed returning user_id`,
      body.consumed??null,body.attempts??null,filter('user_id'),filter('issued_at'),filter('attempts')))
    }
    if(p==='/rest/v1/gpaway_ai_attachments'){
      const id=filter('user_id')
      if(opts.method==='GET')return Response.json(await rows('select * from gpaway_ai_attachments where user_id=$1',id))
      const ids=url.searchParams.get('id').slice(4,-1).split(',')
      return Response.json(await rows('delete from gpaway_ai_attachments where user_id=$1 and id=any($2::uuid[])',id,ids))
    }
    if(p==='/storage/v1/object/list/gpaway-exports')
      return Response.json([...files.get('gpaway-exports')].filter(path=>path.startsWith(body.prefix)).map(path=>({name:path.slice(body.prefix.length)})))
    if(p.startsWith('/storage/v1/object/')&&opts.method==='DELETE'){
      for(const path of body.prefixes)files.get(p.split('/').at(-1)).delete(path)
      return Response.json([])
    }
    if(p==='/auth/v1/admin/users/'+uid&&opts.method==='DELETE'){
      await rows('delete from auth.users where id=$1',uid)
      return Response.json({})
    }
    if(p==='/rest/v1/gpaway_deletion_audit'){
      await rows('insert into gpaway_deletion_audit select * from jsonb_populate_record(null::gpaway_deletion_audit,$1)',
        JSON.stringify({id:randomUUID(),...body}))
      return Response.json([])
    }
  })
  t.after(api.restore)
  const manage=async body=>{
    const r=await api.request(calendar,{query:{action:'calendar'},body})
    assert.equal(r.code,200)
    return r.body
  }
  const feed=(link,tag)=>api.request(calendar,{method:'GET',headers:{authorization:'','x-gpaway-account':'',
    ...(tag?{'if-none-match':tag}:{})},query:{action:'calendar-feed',key:new URL(link.path,'https://example.invalid').searchParams.get('key')}})
  const old=await manage({op:'open',term:code,revision:1})
  assert.equal((await feed(old)).code,200)
  const current=await manage({op:'rotate',id:old.id})
  const before=await feed(current)
  assert.equal(before.code,200)
  assert.equal((await feed(old)).code,404)
  const proof='000001'
  const digest=createHmac('sha256',require('../api/_lib/keys')('DELETE_ACCOUNT'))
    .update(JSON.stringify(['delete-account',uid,email,proof])).digest('hex')
  await rows(`insert into gpaway_deletion_codes(user_id,email,digest,issued_at,window_start)
    values($1,$2,$3,date_trunc('milliseconds',now()),now())`,uid,email,digest)
  const remove=(confirmed,code=proof)=>api.request(require('../api/delete-account'),{
    headers:{host:'privacy.gpaway.cn',origin:'https://privacy.gpaway.cn'},body:{step:'confirm',code,confirmed}})
  assert.equal((await remove(false)).code,400)
  const [record]=await rows('select * from gpaway_deletion_codes')
  for(const result of [[],[{...record,consumed:true}],[{...record,attempts:5}],[{...record,issued_at:new Date(Date.now()-600000)}]]){
    lookup=Response.json(result)
    assert.equal((await remove(true)).code,400)
  }
  for(lookup of [Response.json({},{status:503}),Response.json({}),Response.json([{}])]){
    const failure=await remove(true)
    assert.equal(failure.code,503)
    assert.doesNotMatch(failure.body.error,/验证码无效|已过期/)
  }
  lookup=null
  assert.deepEqual(await rows('select attempts,consumed from gpaway_deletion_codes'),[{attempts:0,consumed:false}])
  assert.equal((await remove(true,'000002')).code,400)
  assert.deepEqual(await rows('select attempts,consumed from gpaway_deletion_codes'),[{attempts:1,consumed:false}])
  assert.equal((await feed(current)).code,200)
  const erased=await remove(true)
  assert.equal(erased.code,200)
  assert.equal(erased.body.ok,true)
  const cookies=erased.headers['set-cookie']
  for(const name of ['__Secure-gpaway-renew','gpaway_seen','gpaway_sso']){
    assert.ok(cookies.some(cookie=>cookie.startsWith(name+'=;')&&cookie.includes('Max-Age=0')))
  }
  const receipt=cookies.find(cookie=>cookie.startsWith('__Secure-gpaway-deleted='))
  assert.match(receipt,/HttpOnly/)
  const verified=await api.request(require('../api/account-status'),{method:'GET',query:{action:'deletion-receipt'},
    headers:{authorization:'','x-gpaway-account':'',cookie:receipt.split(';')[0]}})
  assert.equal(verified.code,200)
  assert.deepEqual(verified.body,{id:uid})
  for(const link of [old,current])assert.equal((await feed(link,before.headers.etag)).code,404)
  assert.deepEqual(await rows('select id from gpaway_calendar_subscriptions where user_id=$1',uid),[])
  for(const bucket of files.values())assert.deepEqual([...bucket].map(x=>x.split('/')[0]),[other])
  for(const table of ['auth.sessions','gpaway_session_proofs','gpaway_account_state','gpaway_user_passkeys','gpaway_user_recovery_codes',
    'gpaway_account_activity_logs','gpaway_user_totp','gpaway_agreement_consents','gpaway_ai_memories',
    'gpaway_ai_consents','gpaway_ai_sessions','gpaway_ai_messages','gpaway_ai_plan_snapshots',
    'gpaway_ai_attachments','gpaway_subscription_waitlist','gpaway_subscriptions']){
    const kept=await rows('select user_id from '+table)
    assert.equal(kept.length,['auth.sessions','gpaway_session_proofs'].includes(table)?2:1,table)
    assert.ok(kept.every(row=>row.user_id===other),table)
  }
  assert.deepEqual(await rows('select * from gpaway_deletion_codes'),[])
  const audit=await rows('select * from gpaway_deletion_audit')
  assert.equal(audit.length,1)
  assert.ok(!JSON.stringify(audit).includes(uid)&&!JSON.stringify(audit).includes(email))
  const next=randomUUID()
  await f.insert(next,{})
  await rows('update auth.users set email=$1 where id=$2',email,next)
  api.select(next)
  assert.deepEqual(await rows('select state from gpaway_account_state where user_id=$1',next),[{state:{}}])
  assert.ok(!(await manage({op:'list'})).path)
  const status=await f.rpc('gpaway_subscription_state',{p_user:next,p_action:'status',p_tier:null,p_language:null})
  assert.equal(status.current,'free')
  assert.equal(status.waitlist,null)
  assert.equal((await feed(current)).code,404)
})
