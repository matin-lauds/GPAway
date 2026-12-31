'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { PGlite } = require('@electric-sql/pglite')

// The production SQL runs in an isolated in-memory Postgres. Only dependencies
// of these RPCs are provisioned here. No network, auth users or project secrets.
function migration(name) {
  const dir = path.join(__dirname, '../../supabase/migrations')
  const files = fs.readdirSync(dir).filter(file => file.endsWith('_' + name + '.sql'))
  if (files.length !== 1) throw Error('Ambiguous or missing migration ' + name)
  return fs.readFileSync(path.join(dir, files[0]), 'utf8')
}

async function fixture(state = {}, migrations = []) {
  const db = new PGlite()
  const uid = randomUUID()
  const preview = migration('subscription_preview')
  const limits = migration('daily_token_quota')
  const rolling = migration('rolling_month')
  const workspace = migration('ai_consent_and_workspace')
  const ai = migrations.includes('matins_schedule') ? [
    workspace.slice(0,workspace.indexOf('-- 4. Private student')),
    workspace.slice(workspace.indexOf('CREATE TABLE IF NOT EXISTS public.gpaway_ai_plan_snapshots'),workspace.indexOf('-- 6. Private Storage')),
    'grant select,insert,update,delete on gpaway_ai_plan_snapshots,gpaway_ai_sessions,gpaway_ai_messages to service_role;',
    migration('chat_archive')
  ].join('\n') : ''
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select null::uuid; $$;
    create table gpaway_account_suspensions(user_id uuid primary key, released_at timestamptz);
    ${migration('create_account_state')}
    grant select,update(state) on gpaway_account_state to service_role;
    grant select on gpaway_account_suspensions to service_role;
    ${preview.slice(0,preview.indexOf('alter table public.gpaway_analysis_logs'))}
    ${limits.slice(0,limits.indexOf('create table public.gpaway_token_charges'))}
    ${rolling.slice(0,rolling.indexOf('create or replace function'))}
    ${migration('student_plan_limits')}
    ${migration('waitlist_consistency')}
    ${ai}
    ${migrations.map(migration).join('\n')}
    ${migrations.includes('calendar_subscriptions') ? migration('calendar_management_version') : ''}
  `)
  async function insert(id, data) {
    await db.query('insert into auth.users values ($1)', [id])
    await db.query('insert into gpaway_account_state(user_id,state) values ($1,$2)', [id,JSON.stringify(data)])
  }
  await insert(uid, state)
  async function tier(value, id = uid) {
    if (value === 'free') return db.query('delete from gpaway_subscriptions where user_id=$1',[id])
    await db.query(`insert into gpaway_subscriptions values ($1,$2,now()+interval '30 days')
      on conflict(user_id) do update set tier=excluded.tier,expires_at=excluded.expires_at`,[id,value])
  }
  async function rpc(name, args, role = 'service_role') {
    if (!/^gpaway_[a-z_]+$/.test(name) || !Object.keys(args).every(k => /^p_[a-z_]+$/.test(k)) ||
        !['service_role','anon','authenticated'].includes(role)) throw Error('Invalid test call')
    return db.transaction(async tx => {
      await tx.exec('set local role ' + role)
      const sql = 'select ' + name + '(' + Object.keys(args).map((key,i) => key + '=>$' + (i+1)).join(',') + ') as result'
      const values = Object.values(args).map(v => v && typeof v === 'object' ? JSON.stringify(v) : v)
      return (await tx.query(sql,values)).rows[0].result
    })
  }
  return { db, uid, rpc, insert, tier, close: () => db.close() }
}

module.exports = { fixture, migration }
