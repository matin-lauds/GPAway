'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { privacyVerificationRequired } = require('../api/_lib/privacy-verification');
const user = '11111111-1111-4111-8111-111111111111';
const session = '22222222-2222-4222-8222-222222222222';
const request = { headers: { host: 'privacy.gpaway.cn' } };
const now = Date.parse('2026-12-26T09:00:00Z');

// 模拟服务端已经核验过的身份，测试不接触真实用户或网络。
function auth(sub = user, session_id = session) {
  const payload = Buffer.from(JSON.stringify({ sub, session_id })).toString('base64url');
  return { verified: true, user: { id: user }, bearer: 'Bearer test.' + payload + '.test',
    env: { url: 'https://db.invalid', serviceKey: 'test' } };
}

// 固定验证时钟，限制数据库读取范围并禁止写入。
function fixture(t) {
  const state = { enabled: true, proofs: [{ user_id: user, session_id: session,
    proof_kind: 'totp', verified_at: new Date(now - 599999).toISOString() }], reads: 0 };
  t.mock.method(Date, 'now', () => now);
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(url.searchParams.get('user_id'), 'eq.' + user);
    if (url.pathname === '/rest/v1/gpaway_user_totp') return Response.json([{ enabled: state.enabled }]);
    assert.equal(url.pathname, '/rest/v1/gpaway_session_proofs');
    assert.equal(url.searchParams.get('session_id'), 'eq.' + session);
    assert.equal(url.searchParams.get('proof_kind'), 'eq.totp');
    state.reads++;
    return Response.json(state.proofs, { status: state.status || 200 });
  });
  return state;
}

// 过期边界严格使用实际验证时间，不因多次访问门户续期。
test('portal reuses a verified TOTP within its original ten minutes only', async t => {
  const state = fixture(t);
  assert.equal(await privacyVerificationRequired(request, auth()), false);
  for (const time of [new Date(now - 600000).toISOString(), new Date(now + 1).toISOString(), 'invalid', null]) {
    state.proofs[0].verified_at = time;
    assert.equal(await privacyVerificationRequired(request, auth()), true);
  }
  assert.equal(state.reads, 5);
});

// 其他会话、账号、恢复码及未知凭证均须重新验证。
test('portal refuses unrelated sessions, users and non-TOTP proofs', async t => {
  const state = fixture(t);
  const row = state.proofs[0];
  for (const change of [{ user_id: session }, { session_id: user }, { proof_kind: 'recovery' }, { proof_kind: 'legacy' }]) {
    state.proofs = [{ ...row, ...change }];
    assert.equal(await privacyVerificationRequired(request, auth()), true);
  }
  state.proofs = [];
  assert.equal(await privacyVerificationRequired(request, auth()), true);
});

// 未认证会话、非门户请求与未启用验证器的账号不读取共享验证记录。
test('only the verified portal session can request the original proof', async t => {
  const state = fixture(t);
  for (const identity of [auth(session), auth(user, ''), { ...auth(), bearer: 'invalid' },
    { ...auth(), verified: false }]) {
    assert.equal(await privacyVerificationRequired(request, identity), true);
  }
  assert.equal(await privacyVerificationRequired({ headers: { host: 'admin.gpaway.cn' } }, auth()), true);
  state.enabled = false;
  assert.equal(await privacyVerificationRequired(request, auth()), false);
  assert.equal(state.reads, 0);
  // A freshly authenticated, suspended session may use its own existing TOTP proof;
  // the session gate has already rejected sessions issued before suspension.
  state.enabled = true;
  assert.equal(await privacyVerificationRequired(request, {...auth(),suspended:true}),false);
  assert.equal(state.reads,1);
});

// 查询失败或数据畸形时禁止放行。
test('recent verification lookup fails closed', async t => {
  const state = fixture(t);
  state.status = 503;
  await assert.rejects(privacyVerificationRequired(request, auth()), /Unable to check/);
  state.status = 200;
  state.proofs = {};
  await assert.rejects(privacyVerificationRequired(request, auth()), /Invalid verification/);
});

// 直接调用业务处理器，确保复用动态验证不会跳过专用邮箱验证码。
test('export, download and deletion still require separate email verification', async t => {
  const state = fixture(t);
  const portal = require.resolve('../api/_lib/portal-user');
  const keys = require.resolve('../api/_lib/keys');
  require.cache[require.resolve('../api/_lib/admin-auth')] = { loaded: true, exports: {} };
  require.cache[portal] = { exports: {privacyUser: async () => auth()} };
  require.cache[keys] = { exports: () => 'test' };
  t.mock.method(require('../api/_lib/email'), 'mailConfigured', () => true);
  const submit = require('../api/export-data');
  const remove = require('../api/delete-account');
  for (const [handler, query, body] of [[submit, {}, {}], [submit, { action: 'download' }, {}],
    [remove, {}, { step: 'confirm', confirmed: true }]]) {
    const res = {
      // 测试响应忽略通用 HTTP 头。
      setHeader() {},
      // 保存业务状态码。
      status(code) { this.code = code; return this; },
      // 保存错误提示。
      json(data) { this.data = data; }
    };
    await handler({ ...request, method: 'POST', query, body }, res);
    assert.equal(res.code, 400);
    assert.match(res.data.error, /邮箱验证码/);
  }
  assert.equal(state.reads, 3);
});
