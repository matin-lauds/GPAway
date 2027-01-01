const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const html = fs.readFileSync('admin.html', 'utf8')

test('admin uses the shared language preference and its own UI dictionary', () => {
  const assets = ['i18n-core.js', 'i18n-zh-hant.js', 'admin-i18n-en.js', 'admin-i18n.js']
  let previous = -1
  for (const name of assets) {
    const index = html.indexOf('/assets/' + name + '?v=')
    assert.ok(index > previous, name)
    previous = index
  }
  assert.match(html, /\/assets\/i18n-en\.css\?v=[a-f0-9]{12}/)
  assert.doesNotMatch(html, /\/assets\/(?:site-i18n|i18n-dict-en|i18n-legal-en)\.js/)
  assert.match(html, /class="auth-topbar"[\s\S]*?data-admin-language[\s\S]*?<\/header>/)
  assert.match(html, /class="ad-sidebar"[\s\S]*?data-admin-language[\s\S]*?<\/aside>/)
})

const messages = require('../assets/admin-i18n-en')
const { createTranslator } = require('../assets/admin-i18n')
const core = require('../assets/i18n-core')
const translate = createTranslator(messages, { ...core, ...require('../assets/i18n-zh-hant') })

test('admin copy switches with the main site locale, including late status messages and accessible labels', () => {
  core.setLang('en')
  assert.equal(translate('管理员后台 · GPAway'), 'Admin Console · GPAway')
  assert.equal(translate('使用通行密钥登录'), 'Sign in with a passkey')
  assert.equal(translate('6 位动态验证码'), '6-digit authenticator code')
  assert.equal(translate('恢复码无效或已使用。'), 'Recovery code invalid or already used.')
  assert.equal(translate('账号 3 · 付费会员 1 · 暂停中 0'), 'Accounts 3 · Paid members 1 · Suspended 0')
  assert.equal(translate('已选 2 人'), 'Selected: 2')
  assert.equal(translate('当前显示 繁體中文'), 'Showing Traditional Chinese')
  assert.equal(translate('思考关闭 · 联网 · 工具×2'), 'Reasoning off · Web · Tools × 2')
  assert.equal(translate('确定从收件箱删除「删除」及其回复记录？'), 'Delete “删除” and its replies from the inbox?')
  assert.equal(translate('自定义课程名称'), '自定义课程名称')
  assert.equal(translate('  账号管理\n'), '  Accounts\n')
  core.setLang('zh-TW')
  assert.equal(translate('使用通行密钥登录'), '使用通行密鑰登入')
  assert.equal(translate('管理员后台'), '管理員後台')
  assert.equal(translate('已绑定 1 / 2'), '已綁定 1 / 2')
  assert.equal(translate('确定从收件箱删除「课程反馈」及其回复记录？'), '確定從收件箱刪除「课程反馈」及其回覆紀錄？')
  core.setLang('zh')
  assert.equal(translate('管理员后台'), '管理员后台')
})

test('admin dashboard covers all navigation labels and templates without shadowing shorter messages', () => {
  core.setLang('en')
  const tabs = [...html.matchAll(/data-dash-tab="([^"]+)"[^>]*>\s*<svg[\s\S]*?<\/svg>\s*<span>([^<]+)<\/span>/g)]
  assert.equal(tabs.length, 14)
  for (const [, id, label] of tabs) assert.doesNotMatch(translate(label), /\p{Script=Han}/u, id)
  for (const [key, value] of Object.entries(messages.templates)) {
    const example = s => s.replace(/\{(\d+)\}/g, (_, n) => String(42 + Number(n)))
    assert.equal(translate(example(key)), example(value), key)
  }
  core.setLang('zh')
})

test('the admin switcher fails closed to the original language if a script is unavailable', () => {
  const vm = require('node:vm')
  const source = fs.readFileSync('assets/admin-i18n.js', 'utf8')
  for (const [i18n, dict] of [[undefined, messages], [require('../assets/i18n-zh-hant'), messages], [core, messages], [core, undefined]]) {
    const root = { lang: 'en', dataset: { lang: 'en' } }
    const window = { GPAwayI18n: i18n, GPAwayAdminMessages: dict }
    vm.runInNewContext(source, { window, document: { documentElement: root } })
    assert.equal(root.lang, 'zh-CN')
    assert.equal(root.dataset.lang, 'zh')
    assert.equal(window.GPAwayAdminTranslate, undefined)
  }
})
