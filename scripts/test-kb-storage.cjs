'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

// Run the real handlers and parser. Only storage, REST and embeddings are local fixtures.
const embedding = require('../api/_lib/kb-embedding')
const original = embedding.generateEmbeddings
embedding.generateEmbeddings = async () => ({ vectors: [] })
const { handleAdminAiDb } = require('../api/_lib/admin-ai-db')
embedding.generateEmbeddings = original

function fixture(t) {
  const env = { url: 'https://storage.invalid', serviceKey: 'fixture' }
  const files = new Map()
  const versions = []
  const doc = {}
  const prefix = '/storage/v1/object/gpaway-ai-kb/'
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input)
    assert.equal(url.origin, env.url)
    const method = options.method || 'GET'
    if (url.pathname.startsWith(prefix)) {
      const key = decodeURIComponent(url.pathname.slice(prefix.length))
      if (method === 'GET') return new Response(files.get(key), { status: files.has(key) ? 200 : 404 })
      assert.equal(method, 'POST')
      if (!/^[a-zA-Z0-9_./-]+$/.test(key)) return Response.json({ code: 'InvalidKey' }, { status: 400 })
      files.set(key, options.body)
      return Response.json({})
    }
    const body = options.body && JSON.parse(options.body)
    switch (url.pathname) {
      case '/rest/v1/gpaway_kb_documents':
        if (url.searchParams.has('title')) return Response.json([])
        if (body) Object.assign(doc, body)
        return Response.json([doc])
      case '/rest/v1/gpaway_kb_rules':
        return Response.json([{ auto_archive: false, auto_publish_low_risk: false }])
      case '/rest/v1/gpaway_kb_versions':
        versions.push(body)
        return Response.json([])
      case '/rest/v1/gpaway_kb_jobs':
      case '/rest/v1/gpaway_kb_chunks':
      case '/rest/v1/gpaway_kb_structured_records':
        return Response.json([])
      default:
        throw Error('Unexpected request ' + url.pathname)
    }
  })
  const res = { setHeader() {}, status(code) { throw Error('Unexpected status ' + code) }, json: value => value }
  const call = (action, body) => handleAdminAiDb({ method: 'POST', body }, res, env, {}, action)
  return { call, doc, files, versions }
}

test('KB upload and replacement preserve Chinese file names outside storage keys', async t => {
  const { call, doc, files, versions } = fixture(t)
  for (const [index, fileName] of ['课程 简介.txt', '選課 指南.md'].entries()) {
    const text = 'Synthetic course notes for semester ' + (index + 1)
    const base64 = Buffer.from(text).toString('base64')
    const result = await call(index ? 'ai-db-replace' : 'ai-db-upload', { id: doc.id, fileName, base64 })
    assert.equal(result.ok, true)
    assert.equal(doc.file_name, fileName)
    assert.equal(doc.current_version, index + 1)
    assert.equal(doc.review_status, 'pending_review')
    assert.ok(doc.storage_path.startsWith('docs/' + doc.id + '/v' + (index + 1) + '-'))
    assert.equal(versions[index].storage_path, doc.storage_path)
    assert.equal(versions[index].raw_text, text)
    assert.equal(files.get(doc.storage_path).toString(), text)
  }
  assert.equal(files.size, 2)
  assert.ok(files.has(versions[0].storage_path))
})

test('KB retry reads the saved path from before the filename change', async t => {
  const { call, doc, files, versions } = fixture(t)
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const storage_path = 'docs/' + id + '/v1-legacy notes.txt'
  Object.assign(doc, { id, storage_path, file_name: 'legacy notes.txt', title: 'Legacy', current_version: 1, status: 'failed' })
  files.set(storage_path, Buffer.from('Existing course notes'))
  assert.equal((await call('ai-db-retry', { id })).ok, true)
  assert.equal(versions[0].raw_text, 'Existing course notes')
  assert.equal(doc.storage_path, storage_path)
  assert.equal(files.size, 1)
})
