'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')

test('retirement follows the last use of the original tables on fresh installations', () => {
  const dir = join(__dirname, '..', 'supabase', 'migrations')
  const files = readdirSync(dir).filter(file => file.endsWith('.sql')).sort()
  const versions = new Set()
  for (const file of files) {
    const version = file.split('_')[0]
    assert.match(version, /^\d{14}$/, file)
    assert.ok(!versions.has(version), 'Duplicate migration version in ' + file)
    versions.add(version)
    assert.doesNotMatch(readFileSync(join(dir, file), 'utf8'), /^--\s*Optional maintenance only/im, file)
  }
  // 在空库中提前移除这张表会导致后续外键索引创建失败。
  assert.ok(files.includes('20261205120100_suspended_account_requests.sql'))
  assert.ok(files.includes('20261228011743_index_account_relations.sql'))
  assert.ok(!versions.has('20261218000600'))
  assert.ok(files.find(f=>f.endsWith('_retire_unused_account_objects.sql')) > '20261228011743_index_account_relations.sql')
})
