'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {PGlite}=require('@electric-sql/pglite')
const {migration}=require('./support/test-db.cjs')
const release=require('../api/_lib/consent-release.json')

test('agreement renewal logs affirmative choices once and cannot downgrade a newer tab',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  const customer=randomUUID()
  const other=randomUUID()
  const sql=migration('publish_agreement_25')
  assert.ok(sql.includes(release.sha256))
  await db.exec(`
    create schema auth;
    create schema gpaway_internal;
    create role authenticated;
    create role anon;
    create role service_role;
    create table auth.users(id uuid primary key,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql as $$ select current_setting('test.subject')::uuid $$;
    create function public.gpaway_session_allowed() returns boolean language sql as $$ select current_setting('test.allowed')::boolean $$;
    create function public.gpaway_is_suspended() returns boolean language sql as $$ select current_setting('test.suspended')::boolean $$;
    create table public.gpaway_agreement_consents(
      user_id uuid references auth.users, terms_version text, privacy_version text, accepted_at timestamptz,
      user_agent text, unique(user_id,terms_version,privacy_version)
    );
    insert into auth.users values('${customer}','{"name":"Fixture"}'),('${other}','{}');
    insert into gpaway_agreement_consents(user_id,terms_version,privacy_version,accepted_at)
       values('${customer}','v2.4','v2.4',now()-interval '1 day');
    set test.subject='${customer}';
    set test.suspended=false;
    set test.allowed=true;
    ${sql}
    create trigger guard before insert or update on gpaway_agreement_consents
      for each row execute function public.gpaway_check_consent();
  `)
  const sign=(label=release.confirmation,privacy=label,ua='test')=>db.query(
    'select gpaway_internal.record_agreement_consent($1,$2,$3) as receipt',[label,privacy,ua])
  const records=async()=> (await db.query('select * from gpaway_agreement_consents order by terms_version')).rows
  for(const bad of ['v2.0','not-valid',release.version,null])await assert.rejects(sign(bad),/versions/)
  await assert.rejects(sign(release.confirmation,'v2.4'),/versions/)
  assert.equal((await records()).length,1)
  const response=await sign()
  assert.equal(response.rows[0].receipt.termsVersion,release.version)
  const rows=await records()
  assert.equal(rows.length,3)
  assert.equal(rows[0].cloud_transfer_accepted_at,null)
  assert.deepEqual(rows.slice(1).map(r=>r.terms_version),[release.version,release.confirmation])
  assert.ok(rows.slice(1).every(r=>r.cloud_transfer_accepted_at.getTime()===r.accepted_at.getTime() && r.user_id===customer))
  await sign(release.confirmation,release.confirmation,'retry')
  assert.deepEqual(await records(),rows)
  await sign('v2.4-r1')
  const profile=await db.query('select raw_user_meta_data as data from auth.users where id=$1',[customer])
  assert.equal(profile.rows[0].data.gpaway_agreement,release.version)
  assert.equal(profile.rows[0].data.name,'Fixture')
  await db.exec('set test.allowed=false')
  await assert.rejects(sign(),/Authentication/)
  await db.exec('set test.allowed=true; set test.suspended=true')
  await assert.rejects(sign(),/Authentication/)
  assert.ok((await records()).every(row=>row.user_id===customer))
})
