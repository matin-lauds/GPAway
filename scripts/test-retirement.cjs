'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PGlite } = require('@electric-sql/pglite')
const { migration } = require('./support/test-db.cjs')

test('retirement is atomic on new data, SQL dependencies and PL/pgSQL references', async () => {
  const db = new PGlite()
  const sql = migration('retire_unused_account_objects')
  const present = async () => (await db.query(
    "select to_regclass('gpaway_admin_setup_codes') is not null as t, to_regprocedure('gpaway_delete_own_account()') is not null as f"
  )).rows[0]
  try {
    await db.exec("create table gpaway_admin_setup_codes(id int);create table gpaway_support_requests(id int);create function gpaway_delete_own_account() returns integer language sql as $$select 1$$;insert into gpaway_support_requests values(1)")
    await assert.rejects(db.exec(sql), /contains data/)
    assert.deepEqual(await present(), {t:true,f:true})
    assert.equal((await db.query('select id from gpaway_support_requests')).rows[0].id, 1)
    await db.exec("delete from gpaway_support_requests;create view new_dependency as select id from gpaway_support_requests")
    await assert.rejects(db.exec(sql), /depend/)
    assert.deepEqual(await present(), {t:true,f:true})
    await db.exec("drop view new_dependency;create function active() returns bigint language plpgsql as $$begin return (select count(*) from public.gpaway_support_requests);end$$")
    await assert.rejects(db.exec(sql), /in use/)
    await db.exec('drop function active()')
    await db.exec(sql)
    await db.exec(sql)
    assert.deepEqual(await present(), {t:false,f:false})
  } finally {
    await db.close()
  }
})
