'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { handleMemory } = require('../api/_lib/ai-memory')
const { CURRENT_AI_CONSENT_VERSION } = require('../api/_lib/ai-consent')

const auth = { user: { id: 'student-a' }, env: { url: 'https://db.invalid', serviceKey: 'fixture' } }
const firstVersion = '2026-10-26T08:12:30.123456+00:00'
const old = { user_id: auth.user.id, updated_at: firstVersion, enabled: true, summary: 'Only afternoons' }

function memory(t, rest) {
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const u = new URL(url)
    if (u.pathname.endsWith('gpaway_ai_consents')) return Response.json([{
      user_id: auth.user.id, consent_version: CURRENT_AI_CONSENT_VERSION, status: 'granted'
    }])
    if (u.pathname.endsWith('gpaway_ai_memories')) return rest(u,opts)
    return Response.json([])
  })
  return async body => {
    const res = {
      code: 200, status(code) { this.code=code; return this },
      json(value) { this.value = value }, setHeader() {}
    }
    await handleMemory({ method: body?'POST':'GET', headers:{host:'gpaway.cn'}, body }, res, auth)
    return res
  }
}

test('an unavailable or malformed memory is not reported as empty and cannot be overwritten',async t=>{
  let source = null
  const api = memory(t,async (_url,opts)=>{
    assert.equal(opts.method,'GET')
    return Response.json(source)
  })
  for (source of [null,{},[{}],[old,old],[{...old,updated_at:null}],[{...old,summary:null}]]) {
    assert.equal((await api()).code,503)
    assert.equal((await api({summary:'Different'})).code,503)
  }
})

test('a toggle or clear from an older tab cannot replace a newer memory',async t=>{
  let writes=0
  const api=memory(t,async (u,opts)=>{
    if (opts.method==='GET') return Response.json([old])
    writes++
    assert.equal(opts.method,'PATCH')
    assert.equal(u.searchParams.get('user_id'),'eq.'+auth.user.id)
    assert.equal(u.searchParams.get('updated_at'),'eq.'+firstVersion)
    return Response.json([])
  })
  for (const change of [{enabled:false},{op:'clear'},{summary:'No Fridays'}]) {
    const res=await api({...change,expectedUpdatedAt:'2025-10-15T00:00:00Z'})
    assert.equal(res.code,409)
    assert.equal(res.value.code,'memory_changed')
    assert.equal(JSON.stringify(res.value).includes(old.summary),false)
  }
  assert.equal(writes,0)
  const before = (await api()).value
  assert.equal((await api({enabled:false,expectedUpdatedAt:before.updatedAt})).code,409)
  assert.equal(writes,1)
})

test('insert has no merge fallback, PATCH preserves other fields and validates the write receipt',async t=>{
  let current=[], conflict=true, receipt=true
  const api=memory(t,async (u,opts)=>{
    if (opts.method==='GET') return Response.json(current)
    assert.equal(opts.headers.Prefer,'return=representation')
    if(opts.method==='POST'){
      assert.equal(u.search,'')
      if(conflict) return Response.json({}, {status:409})
    }else{
      assert.equal(opts.method,'PATCH')
      assert.equal(u.searchParams.get('updated_at'),'eq.'+current[0].updated_at)
    }
    current=[JSON.parse(opts.body)]
    return Response.json(receipt?current:[{...current[0],user_id:'student-b'}])
  })
  const draft={summary:'Only afternoons',expectedUpdatedAt:null}
  assert.equal((await api(draft)).code,409)
  conflict=false
  const a=await api(draft)
  assert.equal(a.code,200)
  const b=await api({expectedUpdatedAt:a.value.updatedAt,enabled:true})
  assert.equal(b.code,200)
  assert.equal(b.value.enabled,true)
  assert.equal(b.value.summary,draft.summary)
  assert.ok(Date.parse(b.value.updatedAt)>Date.parse(a.value.updatedAt))
  receipt=false
  assert.equal((await api({op:'clear',expectedUpdatedAt:b.value.updatedAt})).code,503)
})
