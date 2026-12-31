'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')

test('New Matins titles hide identifying details before truncation and preserve ordinary topics', () => {
  const { cleanGeneratedTitle: title } = require('../api/_lib/ai-orchestrator')
  assert.equal(title('学 号：Ａ０４２１，我有问题'), '学业记录')
  assert.equal(title('聯絡方式是同學的微信', false, 'zh-Hant'), '學業紀錄')
  assert.equal(title('student-id: C2049', false, 'en'), 'Academic records')
  assert.equal(title('Reach me at +1 (202) 555-0198', false, 'en'), 'Academic records')
  assert.equal(title('Update my contact at test＠example.invalid'), '学业记录')
  assert.equal(title('A'.repeat(34) + 'demo@example.invalid'), '学业记录')
  assert.equal(title('我的 GPA 是 3.71'), '学业记录')
  assert.equal(title('MATH 1010 B+\nENG 1430 A-'), '学业记录')
  assert.equal(title('See this', true, 'en'), 'Academic records')
  assert.equal(title('“My studio \n on mobile!”', false, 'en'), 'My studio on mobile')
  assert.equal(title('《MATH 1010 与 ENG 1430》'), 'MATH 1010 与 ENG 1430')
  assert.equal(title('A'.repeat(35) + '🧪x'), 'A'.repeat(35) + '🧪')
  assert.equal(title('可选课 <think>中间内容'), '可选课')
  assert.equal(title('<think>notes</think>', false, 'en'), 'New chat')
})

test('Local and streamed replies send the same protected title as the saved session without extra calls', async t => {
  const base = '../api/_lib/'
  const key = require.resolve(base + 'ai-orchestrator')
  const old = require.cache[key]
  delete require.cache[key]
  t.after(() => { if (old) require.cache[key] = old; else delete require.cache[key] })
  const userId = randomUUID(), id = randomUUID()
  const titles = [], calls = []
  let rejectRename = false
  const network = t.mock.method(global, 'fetch', () => assert.fail('External requests are not expected'))
  t.mock.method(require(base + 'ai-consent'), 'assertAiConsent', async () => ({ok:true, consent:{}}))
  t.mock.method(require(base + 'ai-sessions'), 'getUserTier', async () => 'free')
  t.mock.method(require(base + 'ai-memory'), 'getUserMemory', async () => null)
  t.mock.method(require(base + 'ai-research'), 'researchForTurn', () => ({preflight:async()=>null}))
  t.mock.method(require(base + 'supabase'), 'supabaseRest', async (_env, url, options={}) => {
    if (rejectRename && options.method === 'PATCH' && options.body?.title) return new Response(null,{status:503})
    if (url.startsWith('/rest/v1/gpaway_ai_sessions') && options.body?.title) titles.push(options.body.title)
    return Response.json(url.includes('/gpaway_ai_messages?') ? [] : [{id}])
  })
  t.mock.method(require(base + 'ai-provider'), 'invokeChatModel', async (_env, args) => {
    calls.push(args.taskType)
    args.onDelta('A sample response.')
    return {content:'A sample response.', model:'sample', provider:'sample', toolCalls:[]}
  })
  const { handleStreamChat } = require(key)
  async function chat(body) {
    const events = []
    const res = { setHeader(){}, on(){}, write(data){events.push(data)}, end(){this.writableEnded=true} }
    await handleStreamChat({body}, res, {user:{id:userId},env:{}}, {
      requestId:randomUUID(), startedAt:Date.now(), quota:async()=>({status:'ok',availableTokens:10000})
    })
    assert.match(events.at(-1), /^event: done/)
    return JSON.parse(events.at(-1).split('\n')[1].slice(6)).sessionTitle
  }
  assert.equal(await chat({question:'Please import my final grades.',lang:'en'}), 'Academic records')
  assert.equal(await chat({question:'匯入成績單\nMATH 1010 B+',lang:'zh-Hant'}), '核對成績單')
  assert.equal(await chat({question:'我的手机号是 00000000000，如何更改头像？'}), '学业记录')
  assert.equal(await chat({question:'“How do I switch themes?”',lang:'en'}), 'How do I switch themes')
  assert.equal(await chat({question:'How about dark mode?',sessionId:id,lang:'en'}), null)
  assert.deepEqual(titles, ['Academic records','學業紀錄','核對成績單','学业记录','How do I switch themes'])
  rejectRename = true
  assert.equal(await chat({question:'匯入成績單\nMATH 1010 B+',lang:'zh-Hant'}), '學業紀錄')
  assert.equal(titles.at(-1), '學業紀錄')
  assert.deepEqual(calls, ['student_chat','student_chat','student_chat'])
  assert.equal(network.mock.callCount(), 0)
})
