'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_TEMPLATES, resolveTemplate, renderEmailButton } = require('../api/_lib/email');
const { localized, renderBody } = require('../api/_lib/mail-copy');
const env = { url: 'https://example.invalid' };
const vars = {
  email: 'student@example.invalid',
  appeal_url: 'https://gpaway.cn/account/appeal#token=sample.signature',
  download_url: 'https://example.invalid/signed?token=old',
  portal_url: 'https://gpaway.cn/login',
  export_url: 'https://gpaway.cn/account/export'
};

// 提取实际可点击的链接，不把图片或 CSS 中的地址当作按钮。
function actions(html) {
  return Array.from(html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gi), match => match[1]);
}

// 各语言沿用同一受保护落点，只有申诉保留用途受限的专用链接。
test('notification links use protected destinations in all languages', () => {
  for (const [kind, url] of Object.entries({
    export_completed: 'https://privacy.gpaway.cn/portal/history',
    export_failed: 'https://privacy.gpaway.cn/portal/export',
    ai_consent_granted: 'https://privacy.gpaway.cn/portal/ai',
    ai_consent_withdrawn: 'https://gpaway.cn/app',
    account_restored: 'https://gpaway.cn/app',
    account_restored_manual: 'https://gpaway.cn/app',
    account_suspended_manual: vars.appeal_url,
    account_suspended_major_change: vars.appeal_url,
    account_suspended: vars.appeal_url,
    account_suspended_ai: vars.appeal_url,
    appeal_rejected: null
  })) {
    for (const lang of ['zh', 'zh-Hant', 'en']) {
      const html = localized(kind, lang, vars).html || renderBody(kind, DEFAULT_TEMPLATES[kind].html_body, vars, lang);
      assert.deepEqual(actions(html), url ? [url] : [], kind + ' ' + lang);
      if (kind === 'appeal_rejected') {
        assert.doesNotMatch(html, /隐私门户|隱私門戶|Privacy Portal/);
        assert.match(html, /support@gpaway\.cn/);
      }
    }
  }
});

// 模拟自定义模板覆盖，禁止缺按钮、过期下载直链和旧登录入口。
test('legacy overrides keep valid content and resolve obsolete or missing buttons', async t => {
  let body;
  t.mock.method(global, 'fetch', async () => Response.json([{ subject: '自定义主题', html_body: body }]));
  for (const [kind, url] of Object.entries({
    export_completed: 'https://privacy.gpaway.cn/portal/history',
    export_failed: 'https://privacy.gpaway.cn/portal/export',
    account_restored: 'https://gpaway.cn/app',
    ai_consent_granted: 'https://privacy.gpaway.cn/portal/ai'
  })) {
    for (const missing of [true, false]) {
      body = '<p>自定义正文</p>' + (missing ? '' : renderEmailButton('https://gpaway.cn/login', '打开'));
      if (kind === 'export_completed') body += '<p>请在下方下载导出文件：下载链接将于 {{expires_at}} 失效。</p>';
      const tpl = await resolveTemplate(env, kind);
      assert.equal(tpl.subject, '自定义主题');
      const html = renderBody(kind, tpl.html_body, vars, 'zh');
      if (!missing) assert.match(html, /自定义正文/);
      assert.doesNotMatch(html, /下载链接将于|请在下方下载导出文件/);
      assert.deepEqual(actions(html), [url]);
    }
  }
  body = '<p>您仍可前往隐私门户</p>' + renderEmailButton('https://privacy.gpaway.cn/', '打开');
  const rejected = await resolveTemplate(env, 'appeal_rejected');
  assert.doesNotMatch(rejected.html_body, /隐私门户|privacy\.gpaway\.cn/);
  body = renderEmailButton('{{appeal_url}}', '申诉');
  const suspended = await resolveTemplate(env, 'account_suspended');
  assert.deepEqual(actions(renderBody('account_suspended', suspended.html_body, vars, 'zh')), [vars.appeal_url]);
});

// 线上旧版两个模板没有按钮，补入入口后保留自定义邮件正文。
test('legacy Chinese instructions receive one button without losing the message', async t => {
  let body;
  t.mock.method(global, 'fetch', async () => Response.json([{ html_body: body }]));
  for (const [kind, instruction, target] of [
    ['account_restored', '您现在可以重新登录并继续使用 GPAway。', 'https://gpaway.cn/app'],
    ['export_failed', '请稍后回到 GPAway，在「设置」中重新申请导出。', 'https://privacy.gpaway.cn/portal/export']
  ]) {
    body = '<table><tr><td>自定义内容</td></tr><tr><td>' + instruction + '</td></tr></table>';
    const tpl = await resolveTemplate(env, kind);
    assert.match(tpl.html_body, /自定义内容/);
    assert.deepEqual(actions(tpl.html_body), [target]);
  }
});
