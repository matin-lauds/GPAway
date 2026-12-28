const assert = require('node:assert/strict');
const test = require('node:test');
const mail = require('../api/_lib/email');
const totp = require('../api/_lib/user-totp-email');
const passkey = require('../api/_lib/user-passkey-email');
const { config } = require('./auth-mail.cjs');
const env = { url: 'https://example.invalid', serviceKey: 'dummy' };
const message = { eventType: 'account_deleted', eventKey: 'demo', to: 'demo@example.invalid',
  variables: { email: 'demo@example.invalid' } };
process.env.GPAWAY_ALIYUN_DM_ACCESS_KEY_ID = 'dummy';
process.env.GPAWAY_ALIYUN_DM_ACCESS_KEY_SECRET = 'dummy';
// 此套件单独模拟阿里云的拒绝、重试与去重，不读取部署环境中的 Resend 配置。
delete process.env.GPAWAY_RESEND_API_KEY;
delete process.env.GPAWAY_RESEND_INBOX_API_KEY;

test('all 40 split business and 5 auth layouts use brand chrome and bulletproof no-underline buttons', () => {
  const bodies = Object.values(mail.DEFAULT_TEMPLATES).map(t => t.html_body);
  for (const [name, render] of Object.entries({ ...mail, ...totp, ...passkey })) {
    if (/^render.*Email$/.test(name)) {
      const body = render(message.to, '123456', 'time');
      if (name.includes('Code')) assert.match(body, /123456/);
      bodies.push(body);
    }
  }
  assert.equal(bodies.length, 40);
  assert.doesNotMatch(mail.DEFAULT_TEMPLATES.account_suspended_manual.html_body, /自动化/);
  assert.match(mail.DEFAULT_TEMPLATES.account_suspended_manual.html_body, /人工核查/);
  assert.match(mail.DEFAULT_TEMPLATES.account_suspended_manual.html_body, /gp-cta-btn/);
  assert.match(mail.DEFAULT_TEMPLATES.account_suspended_manual.html_body, /text-decoration:none/);
  assert.match(mail.DEFAULT_TEMPLATES.account_restored_manual.html_body, /人工恢复/);
  assert.match(mail.DEFAULT_TEMPLATES.account_suspended_major_change.html_body, /更换了专业 3 次/);
  assert.match(mail.DEFAULT_TEMPLATES.account_suspended_ai.html_body, /AI 内容安全/);
  assert.match(mail.DEFAULT_TEMPLATES.ai_consent_granted.html_body, /gp-cta-btn/);
  assert.match(mail.DEFAULT_TEMPLATES.ai_consent_withdrawn.html_body, /gp-cta-btn/);
  for (const fn of [
    totp.renderAdminTotpRemovedNoticeEmail,
    totp.renderAdminTotpDisabledNoticeEmail,
    passkey.renderAdminPasskeyRemovedNoticeEmail,
    passkey.renderAdminPasskeyDisabledNoticeEmail
  ]) {
    assert.match(fn(message.to, '2026/12/22 01:00:00', '人工核实'), /人工处理/);
  }
  for (const [key, html] of Object.entries(config)) {
    if (!key.endsWith('_content')) continue;
    assert.equal(html.split('{{ .Token }}').length, 2);
    assert.match(html, /gpaway-email-wordmark\.png/);
    assert.doesNotMatch(html, /GPAway 登录验证码|重置 GPAway 密码|确认注册 GPAway/);
    bodies.push(html);
  }
  assert.equal(bodies.length, 45);
  for (const html of bodies) {
    assert.match(html, /#fcf9f2/);
    assert.match(html, /no-reply@gpaway\.cn/);
  }
});

test('explicit rejection can be retried, duplicate and ambiguous delivery cannot', async t => {
  let state, count = 0;
  t.mock.method(global, 'fetch', async (url, opts) => {
    if (new URL(url).hostname === 'dm.aliyuncs.com') {
      count++;
      const params = new URLSearchParams(opts.body);
      assert.equal(params.get('ReplyToAddress'), 'false');
      if (count === 1) return Response.json({ Code: 'Forbidden' }, { status: 403 });
      if (count === 2) return Response.json({ Code: 'ServiceUnavailable' }, { status: 503 });
      if (count === 3) return Response.json({ RequestId: 'ok' });
      throw Error('timeout');
    }
    assert.equal(new URL(url).hostname, 'example.invalid');
    if (opts.method === 'GET') return Response.json([]);
    if (opts.method === 'POST' && state) return Response.json([]);
    if (opts.method === 'PATCH' && new URL(url).searchParams.get('status') !== 'eq.' + state) return Response.json([]);
    assert.ok(['PATCH', 'POST'].includes(opts.method));
    state = JSON.parse(opts.body).status;
    return Response.json([{}]);
  });
  // 发送响应。
  const send = () => mail.sendAutomatedEmail(env, message);
  await send();
  assert.equal(state, 'failed');
  const pair = await Promise.all([send(), send()]);
  assert.equal(pair.filter(x => x.sent).length, 1);
  assert.equal(state, 'sent');
  assert.ok((await send()).skipped);
  state = undefined;
  await send();
  assert.equal(state, 'unknown');
  assert.ok((await send()).skipped);
  assert.equal(count, 4);
});