'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')
const {readdirSync,readFileSync} = require('node:fs')
const {join} = require('node:path')
const {PGlite} = require('@electric-sql/pglite')
const {pg_trgm} = require('@electric-sql/pglite/contrib/pg_trgm')
const {vector} = require('@electric-sql/pglite-pgvector')

// Only the Supabase platform interfaces referenced by the SQL are modeled here.
// GPAway objects come exclusively from the unmodified migration files. No hosted
// Auth, Storage API, PostgREST, CLI history or external connection is involved.
const platform = `
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema storage;
create schema extensions;
grant usage on schema auth,extensions to anon,authenticated,service_role;
create table auth.users (
  id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb,
  raw_app_meta_data jsonb, created_at timestamptz default now(), updated_at timestamptz,
  last_sign_in_at timestamptz, deleted_at timestamptz, banned_until timestamptz,
  is_anonymous boolean default false, encrypted_password text, email_change text
);
create table auth.sessions (
  id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz default now(), updated_at timestamptz, user_agent text, ip inet, not_after timestamptz
);
create table auth.identities (
  provider_id text, user_id uuid not null references auth.users(id) on delete cascade, identity_data jsonb,
  provider text, created_at timestamptz, updated_at timestamptz, primary key(provider_id,provider)
);
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims',true),'')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select (auth.jwt()->>'sub')::uuid
$$;
create table storage.buckets (
  id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (id uuid primary key, bucket_id text, name text, metadata jsonb);
`

async function executeFile(db, dir, file) {
  const sql = readFileSync(join(dir,file),'utf8')
  try {
    return await db.exec(sql)
  } catch (error) {
    const line = error.position ? ' line '+sql.slice(0,Number(error.position)-1).split('\n').length : ''
    throw new Error(file+line+' ('+error.code+') '+error.message)
  }
}

test('fresh database can apply the entire migration directory in version order', async t => {
  const db = new PGlite({extensions:{pg_trgm,vector}})
  t.after(()=>db.close())
  await db.exec(platform)
  const dir = join(__dirname,'..','supabase','migrations')
  const files = readdirSync(dir).filter(file=>file.endsWith('.sql')).sort()
  assert.ok(files.length)
  for (const file of files) await executeFile(db,dir,file)
  t.diagnostic('Applied '+files.length+' migrations through '+files.at(-1))

  for (const script of ['verify-release-security.sql','verify-account-erasure.sql']) {
    await t.test(script+' passes and rolls back its synthetic accounts', async () => {
      const output = await executeFile(db,__dirname,script)
      const checks = output.flatMap(result=>result.rows.flatMap(row=>Object.values(row)))
      assert.ok(checks.length && checks.every(value=>value===true))
      assert.deepEqual((await db.query('select id from auth.users')).rows,[])
    })
  }

  await t.test('private buckets, retired objects and extension-backed search are ready', async () => {
    const buckets = await db.query("select id from storage.buckets where public=false")
    for (const id of ['gpaway-exports','gpaway-ai-attachments','gpaway-ai-kb']) {
      assert.ok(buckets.rows.some(row=>row.id===id),id)
    }
    const retired = await db.query("select to_regprocedure('public.gpaway_archive_search(uuid,text,integer)') as old_search")
    assert.equal(retired.rows[0].old_search,null)
    const document = randomUUID()
    await db.query("insert into gpaway_kb_documents(id,title,review_status) values($1,'Fixture','published')",[document])
    await db.query(`insert into gpaway_kb_chunks(document_id,chunk_index,content,embedding,embedding_model,embedding_dim,published)
      values($1,0,'Fixture','[1,0]','test',2,true)`,[document])
    await db.transaction(async tx => {
      await tx.exec('set local role service_role')
      const result = await tx.query(`select match_mode from gpaway_kb_hybrid_search('Fixture','[1,0]','test',2)
        where document_id=$1`,[document])
      assert.deepEqual(result.rows,[{match_mode:'hybrid'}])
    })
  })

  await t.test('plan revisions, archive writes, downgrade limits and roles still work after all migrations', async () => {
    const user = randomUUID(), chat = randomUUID()
    await db.query('insert into auth.users(id) values($1)',[user])
    await db.query("insert into gpaway_account_state(user_id,state) values($1,'{}')",[user])
    await db.query("insert into gpaway_subscriptions(user_id,tier,expires_at) values($1,'pro',now()+interval '1 day')",[user])
    await db.query('insert into gpaway_ai_sessions(user_id,id) values($1,$2)',[user,chat])
    const change = async (revision,undo=null) => {
      const args = [user,revision,JSON.stringify([{term:'2-春季',code:'FIN 3311'}]),undo]
      return (await db.query('select gpaway_plan_change($1,$2,$3,$4) as result',args)).rows[0].result
    }
    const send = () => db.query("insert into gpaway_ai_messages(user_id,session_id,role,content) values($1,$2,'user','Next')",[user,chat])
    const shortcut = () => db.query("insert into gpaway_ai_shortcuts(user_id,title,prompt) values($1,'test','prompt')",[user])
    try {
      await db.exec('set role service_role')
      const saved = await change(1)
      assert.equal(saved.revision,2)
      assert.deepEqual(saved.state.registrations['2-春季'],['FIN 3311'])
      assert.equal(await change(1),null)
      assert.deepEqual((await change(2,saved.snapshotId)).state,{})
      assert.equal(await change(3,saved.snapshotId),null)

      await send()
      await db.query('update gpaway_ai_sessions set archived=true where id=$1',[chat])
      await assert.rejects(send(),/session unavailable/)
      await db.query('update gpaway_ai_sessions set archived=false where id=$1',[chat])
      await send()
      const cooldowns = await db.query('select slug from gpaway_ai_model_cooldowns where retry_at>now()')
      assert.equal(cooldowns.rows.length,2)
      await db.query("insert into gpaway_ai_prompt_presets(user_id,position,title,prompt) values($1,1,'test','prompt')",[user])

      await db.exec('reset role')
      await db.query("update gpaway_subscriptions set tier='plus' where user_id=$1",[user])
      await db.exec('set role service_role')
      const status = await db.query(`select gpaway_subscription_state($1,'status',null,null,null) as plan,
        gpaway_manage_calendar($1,'list') as calendar`,[user])
      const {plan,calendar} = status.rows[0]
      assert.equal(plan.current,'plus')
      assert.equal(calendar.tier,plan.current)
      assert.equal(calendar.years,2)
      assert.ok(Object.hasOwn(calendar,'editVersion'))
      // Both live plan APIs must see the account and reject a missing conversation card.
      const result = await db.query(`select
        gpaway_schedule_change($1,3,$2,0,'{}','{}',null) as schedule,
        gpaway_study_plan_change($1,3,$2,0,'{}','[]',null) as study`,[user,randomUUID()])
      assert.deepEqual(result.rows,[{schedule:null,study:null}])

      for (let i=0;i<10;i++) await shortcut()
      await assert.rejects(shortcut(),/shortcut limit/)

      await db.exec('set role authenticated')
      await assert.rejects(change(3),/permission denied/)
      await assert.rejects(shortcut(),/permission denied/)
    } finally {
      await db.exec('reset role')
    }
  })
})
