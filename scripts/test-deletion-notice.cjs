'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { deletionNotice, localized } = require('../api/_lib/mail-copy');
const { DEFAULT_TEMPLATES, renderTemplateString } = require('../api/_lib/email');
const google = 'https://myaccount.google.com/connections';
const microsoft = 'https://account.live.com/consent/Manage';

// 按实际邮件路径渲染三种语言，仅检查模板结果，不调用发信接口。
function render(lang, notice) {
  const vars = { google_revoke_note: notice };
  return localized('account_deleted', lang, vars).html ||
    renderTemplateString(DEFAULT_TEMPLATES.account_deleted.html_body, vars);
}

// 验证每种语言的注销通知只包含本账号绑定的提供商，保留个人账号入口。
test('deletion emails describe local consent and only the linked providers in each locale', () => {
  for (const [lang, consent] of [['zh', /重新征得您的同意/], ['zh-Hant', /重新徵得您的同意/], ['en', /ask for your consent again/]]) {
    for (const googleLinked of [true, false]) {
      for (const microsoftLinked of [true, false]) {
        const notice = deletionNotice({ googleLinked, microsoftLinked, googleStatus: 'revoked' }, lang);
        const html = render(lang, notice);
        assert.match(notice, consent);
        assert.ok(html.includes(notice));
        assert.equal(html.includes(google), googleLinked);
        assert.equal(html.includes(microsoft), microsoftLinked);
        assert.equal(html.includes('Google'), googleLinked);
        assert.equal(html.includes('Microsoft'), microsoftLinked);
        assert.doesNotMatch(html, /myapplications\.microsoft|\{\{/);
        if (lang === 'en') assert.doesNotMatch(html, /[\u4e00-\u9fff]/);
      }
    }
  }
});

// 只有 Google 已受理才能显示成功文案，不回显调用方提供的任意状态。
test('provider results distinguish accepted, pending and unconfirmed without echoing errors', () => {
  for (const lang of ['zh', 'zh-Hant', 'en']) {
    for (const googleStatus of ['revoked', 'pending_main', 'not_held_or_expired', 'failed', 'not_applicable', '<secret>']) {
      const text = deletionNotice({ googleLinked: true, googleStatus }, lang);
      assert.equal(/已受理|has accepted/.test(text), googleStatus === 'revoked');
      assert.equal(/仍在|may still/.test(text), googleStatus === 'pending_main');
      assert.equal(/未能|could not confirm/.test(text), !['revoked', 'pending_main'].includes(googleStatus));
      assert.doesNotMatch(text, /[<>]/);
    }
    assert.ok(render(lang, '<unsafe>').includes('&lt;unsafe&gt;'));
  }
});
