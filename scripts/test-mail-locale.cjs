const test = require('node:test');
const assert = require('node:assert/strict');
const { requestLang, recipientLang, remember } = require('../api/_lib/mail-locale');
const { localized, messages } = require('../api/_lib/mail-copy');
const { config } = require('./auth-mail.cjs');

test('manual setting wins, otherwise use weighted browser preferences', () => {
  for (const [header, cookie, expected] of [
    ['en-US', 'foo=a; gpaway_lang=zh-Hant', 'zh-Hant'], ['zh-HK', 'gpaway_lang=zh', 'zh'],
    ['zh-CN', 'gpaway_lang=en', 'en'], ['en;q=0.2, zh-TW;q=0.8', '', 'zh-Hant'],
    ['zh-MO', '', 'zh-Hant'], ['zh-Hant-HK', '', 'zh-Hant'], ['zh-SG', '', 'zh'],
    ['zh-Hans-CN', '', 'zh'], ['zh;q=0,en-GB', 'gpaway_lang=bad', 'en'], ['fr', '', 'en'], ['', '', 'zh']
  ]) assert.equal(requestLang({ headers: { cookie, 'accept-language': header } }), expected);
});

test('background lookup is keyed to recipient without storing clear email', async t => {
  const env = { url: 'https://example.invalid' };
  let row;
  t.mock.method(global, 'fetch', async (url, opts) => {
    if (opts.method === 'POST') {
      row = JSON.parse(opts.body);
      assert.equal(row.user_id, 'synthetic');
      assert.ok(!opts.body.includes('@'));
      return Response.json([]);
    }
    assert.ok(!url.href.includes('example.org'));
    return Response.json(url.searchParams.get('recipient_hash') === 'eq.' + row.recipient_hash ? [row] : []);
  });
  assert.ok(await remember(env, { id: 'synthetic', email: 'Example@example.org' }, 'en'));
  assert.equal(await recipientLang(env, 'example@example.org'), 'en');
  assert.equal(await recipientLang(env, 'other@example.org'), 'zh');
});

test('all 40 business templates have full parity in zh-Hant and en with zero dashes or CJK leaks', () => {
  assert.equal(Object.keys(messages).length, 40);
  for (const kind of Object.keys(messages)) {
    assert.deepEqual(localized(kind, 'zh'), {});
    for (const locale of ['zh-Hant', 'en']) {
      const { subject, html } = localized(kind, locale, {
        email: '<script>',
        code: kind.endsWith('Code') ? '654321' : '',
        ai_reason: '原因',
        risk: 'ai_input_risk',
        time: '2026/12/22 00:00:00',
        suspended_at: '2026/12/22 00:00:00',
        restored_at: '2026/12/22 00:00:00',
        appeal_id: 'ap-1',
        submitted_at: '2026/12/22 00:00:00',
        reviewed_at: '2026/12/22 00:00:00',
        export_id: 'ex-1',
        expires_at: '2026/12/29 00:00:00',
        failed_at: '2026/12/22 00:00:00',
        deleted_at: '2026/12/22 00:00:00',
        effective_date: '2027-01-01',
        consented_at: '2026/12/25 16:00:00',
        withdrawn_at: '2026/12/25 16:10:00',
        summary: locale === 'en' ? 'Updated terms summary.' : '更新摘要。',
        label: 'Okta Verify'
      });
      assert.ok(html.includes('lang="' + locale + '"'), `${kind} ${locale} missing lang`);
      assert.ok(html.includes('&lt;script&gt;') || kind === 'terms_updated', `${kind} ${locale} missing escaped email`);
      assert.doesNotMatch(html, /<script>|\{\{/, `${kind} ${locale} leaked tag or template marker`);
      if (kind.endsWith('Code')) assert.match(html, /654321/);
      if (locale === 'en') {
        assert.doesNotMatch(subject + html, /[\u4e00-\u9fff]/, `${kind} en leaked CJK`);
        assert.doesNotMatch(subject + html, /[\u2013\u2014]/, `${kind} en contains em/en dash`);
      } else {
        assert.match(html, /團隊/);
      }
      if (['account_suspended_manual', 'account_suspended_major_change', 'account_suspended_ai', 'account_restored_manual', 'export_completed', 'terms_updated', 'ai_consent_granted', 'ai_consent_withdrawn'].includes(kind)) {
        assert.match(html, /gp-cta-btn/, `${kind} ${locale} missing bulletproof button`);
        assert.match(html, /text-decoration:none/, `${kind} ${locale} missing text-decoration:none`);
      }
    }
  }
  const manualEn = localized('account_suspended_manual', 'en', { email: 'u@example.invalid', suspended_at: '2026/12/22' });
  // Delivery and data retention notices do not describe the suspension decision.
  const decision = manualEn.html.replace('This automated email', '').replace('will not be automatically deleted', '');
  assert.doesNotMatch(decision, /automated|automatic/i);
  assert.match(manualEn.html, /manual review/i);
});

test('auth subject and body templates use the same locale selector', () => {
  assert.equal(Object.keys(config).length, 10);
  for (const [key, value] of Object.entries(config)) {
    for (const lang of ['zh', 'zh-Hant', 'en']) assert.ok(value.includes('/app?lang=' + lang));
    assert.ok(value.includes('.Data.gpaway_lang'));
    if (key.includes('templates')) assert.equal(value.split('{{ .Token }}').length, 2);
  }
});