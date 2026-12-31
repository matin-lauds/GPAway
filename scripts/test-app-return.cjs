'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const vm = require('node:vm')

// 用独立页面运行真实路由代码，模拟 OAuth 回调清理参数和应用显现的顺序。
function page(path) {
  const location = new URL(path, 'https://gpaway.cn')
  const shell = { hidden: true }
  const events = {}, observers = [], clicks = [], workspace = {}
  const history = {
    // 仅更新当前文档，保证回跳没有触发第二次页面加载。
    replaceState(state, title, next) {
      this.state = state
      location.href = new URL(next, location).href
    }
  }
  const window = {
    // 记录页面监听器。
    addEventListener(name, fn) { events[name] = fn },
    // 测试中只记录按钮点击。
    __gpawayOpenDialog() {}
  }
  // 模拟应用容器及打开设置、订阅的控件。
  function find(id) {
    if (id === 'app-shell') return shell
    return {
      /* 记录导航。 */ click() { clicks.push(id) },
      /* 无需滚动。 */ scrollIntoView() {}
    }
  }
  const document = {
    getElementById: id => id === 'app-shell' ? shell : id === 'analysis-page' ? {firstElementChild:workspace} : null,
    querySelector: s => s.startsWith('.') ? null : find(s),
    querySelectorAll: () => [],
    /* 略过无关的文档事件。 */ addEventListener() {}
  }
  // 记录监听应用显示的回调。
  function MutationObserver(fn) {
    this.observe = () => observers.push(fn)
  }
  const sandbox = { document, history, location, window, URLSearchParams, MutationObserver, $: find }
  const notice = readFileSync('assets/subscription.js', 'utf8')
  vm.runInNewContext('(()=>{' + notice.slice(notice.indexOf("const shell=$('app-shell')")), sandbox)
  vm.runInNewContext(readFileSync('assets/compliance-auth-patch.js', 'utf8'), sandbox)
  return { window, location, history, events, shell, clicks, workspace, noticeReady: observers[0] }
}

// 仅记录目的地，登录过程中的地址参数不进入下一次授权请求。
test('app navigation keeps a course or settings deep link through an authenticated callback', () => {
  for (const path of ['/app/courses/us/planned', '/app/courses/china/guide', '/app/settings/profile', '/app/settings/backup', '/app/dashboard', '/app/ai/memory']) {
    const { window, location } = page(path + '?lang=en')
    const saved = window.__gpawayCurrentAppDestination()
    assert.equal(saved, path)
    location.href = 'https://gpaway.cn/app'
    window.__gpawayRestoreAppDestination(saved)
    assert.equal(location.pathname, '/app')
    window.__gpawayActiveAccount = { cloud: true }
    window.__gpawayRestoreAppDestination(saved)
    assert.equal(location.pathname, path)
  }
})

// 恢复期间只允许站内已知导航，不能消费或覆盖尚未处理的授权参数。
test('app return refuses unknown destinations, unfinished OAuth and existing deep links', () => {
  const { window, location } = page('/app')
  window.__gpawayActiveAccount = { cloud: true }
  for (const path of ['//example.invalid', 'https://example.invalid', '/app/%2f', '/app/../admin', '/app/settings/unknown', '/app?code=x', '/app#login', '/app#subscription?code=x', '1']) {
    window.__gpawayRestoreAppDestination(path)
    assert.equal(location.href, 'https://gpaway.cn/app')
  }
  for (const path of ['/app?code=x', '/app?%73tate=x', '/app#error=x', '/app#access_token=x', '/app/settings/profile']) {
    location.href = 'https://gpaway.cn' + path
    window.__gpawayRestoreAppDestination('/app#subscription')
    assert.equal(location.href, 'https://gpaway.cn' + path)
  }
})

// 邮件从移动登录页或第三方回调返回时，应用可见后只自动打开一次订阅窗口。
test('subscription email survives the mobile login hash and late OAuth return', () => {
  const { window, location, history, events, shell, clicks, noticeReady } = page('/app#login')
  history.state = { gpawayAuth: true, gpawaySubscription: true }
  const saved = window.__gpawayCurrentAppDestination()
  assert.equal(saved, '/app#subscription')
  location.href = 'https://gpaway.cn/app'
  events.load()
  window.__gpawayActiveAccount = { cloud: true }
  window.__gpawayRestoreAppDestination(saved)
  noticeReady()
  assert.deepEqual(clicks, [])
  shell.hidden = false
  noticeReady()
  events.hashchange()
  assert.deepEqual(clicks, ['nav [data-page="settings"]', 'plan-open'])
  assert.equal(location.hash, '')
})

test('back and forward restore the workspace view without creating a conversation', () => {
  const { shell, workspace, events, location, clicks } = page('/app')
  shell.hidden = false
  const applied = []
  workspace.__applyAppPath = path => applied.push(path)
  for (const path of ['/app/dashboard', '/app/ai/memory', '/app']) {
    location.pathname = path
    events.popstate()
    assert.equal(applied.at(-1), path)
  }
  assert.deepEqual(clicks, Array(3).fill('[data-page="analysis"]'))
})
