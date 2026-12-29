'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readdirSync, readFileSync } = require('node:fs')
const { parseDocument, DomUtils } = require('htmlparser2')
const { routes } = require('../vercel.json')

test('repository instructions and maintenance notes stay out of the public site', () => {
  const filesystem = routes.findIndex(r => r.handle === 'filesystem')
  assert.ok(filesystem > 0)
  for (const path of ['/AGENTS.md', '/README.md', '/docs/operations.md']) {
    const route = routes.slice(0, filesystem).find(r =>
      !r.has && !r.continue && r.src && new RegExp(r.src).test(path)
    )
    assert.equal(route?.status, 404, path)
  }
})

// 按指令分组，避免把其他指令中的摘要误认成当前策略的一部分。
function directives(value) {
  const rules = new Map()
  for (const item of value.split(';')) {
    if (!item.trim()) continue
    const [name, ...tokens] = item.trim().split(/\s+/)
    assert.ok(!rules.has(name), '重复的 CSP 指令 ' + name)
    rules.set(name, new Set(tokens))
  }
  return rules
}

// 对 HTML 解析器读到的实际脚本或事件内容计算摘要。
function digest(text) {
  return "'sha256-" + createHash('sha256').update(text).digest('base64') + "'"
}

// 独立于构建脚本的正则，校验事件属性解码后的内容和完整的脚本白名单。
test('each HTML policy precedes scripts and matches exactly the inline scripts and handlers', () => {
  for (const file of readdirSync('.')) {
    if (!file.endsWith('.html')) continue
    const doc = parseDocument(readFileSync(file, 'utf8').replace(/\r\n?/g, '\n'))
    const scripts = new Set(["'self'"])
    const events = new Set()
    let policy
    for (const node of DomUtils.getElementsByTagName('*', doc.children)) {
      const attrs = node.attribs
      if (node.name === 'meta' && attrs.id === 'gp-script-policy') {
        assert.ok(!policy && node.parent.name === 'head', file)
        assert.equal(attrs['http-equiv'].toLowerCase(), 'content-security-policy', file)
        policy = directives(attrs.content)
      }
      if (node.name === 'script') {
        assert.ok(policy, file + ' 脚本先于 CSP')
        if (!Object.hasOwn(attrs, 'src')) scripts.add(digest(DomUtils.textContent(node)))
      }
      for (const [name, value] of Object.entries(attrs)) {
        if (/^on\w+$/.test(name)) events.add(digest(value))
      }
    }
    events.add(events.size ? "'unsafe-hashes'" : "'none'")
    assert.deepEqual(policy?.get('script-src'), scripts, file)
    assert.deepEqual(policy?.get('script-src-attr'), events, file)
    assert.ok(!policy.has('script-src-elem'), file + ' 不应覆盖已验证的 script-src')
  }
})

// 只核对无主机条件的公共响应头，单独取出强制执行的策略，避免仅报告模式误通过。
function pageHeaders(path) {
  const headers = {}
  for (const r of routes) {
    if (!r.src || r.has || !new RegExp(r.src).test(path)) continue
    if (r.headers?.['Content-Security-Policy']) assert.ok(!headers['Content-Security-Policy'], path)
    Object.assign(headers, r.headers)
    if (!r.continue) break
  }
  assert.equal(headers['X-Content-Type-Options'], 'nosniff', path)
  assert.equal(headers['Referrer-Policy'], 'no-referrer', path)
  assert.equal(headers['Strict-Transport-Security'], 'max-age=31536000; includeSubDomains', path)
  assert.equal(headers['Permissions-Policy'], 'camera=(), microphone=(), geolocation=()', path)
  assert.ok(headers['Content-Security-Policy'], path)
  return { headers, policy: directives(headers['Content-Security-Policy']) }
}

// 普通页面拒绝嵌入，仅两个专用页面可以由指定来源嵌入。
test('enforced headers isolate ordinary pages, extension UI and deletion iframe', () => {
  for (const path of ['/', '/app', '/login', '/portal/export', '/account/appeal', '/account/suspended', '/legal/terms', '/api/account-status']) {
    const { headers, policy } = pageHeaders(path)
    assert.equal(headers['X-Frame-Options'], 'DENY', path)
    for (const name of ['object-src', 'frame-ancestors']) assert.deepEqual(policy.get(name), new Set(["'none'"]), path)
    for (const name of ['default-src', 'base-uri', 'form-action']) assert.deepEqual(policy.get(name), new Set(["'self'"]), path)
    assert.deepEqual(policy.get('frame-src'), new Set(["'self'", 'https://gpaway.cn']), path)
    assert.ok(policy.get('script-src')?.has("'self'") && !policy.get('script-src').has("'unsafe-eval'"), path)
    assert.ok(policy.has('upgrade-insecure-requests'), path)
  }
  for (const [path, ancestors] of [
    ['/assets/plugin-ui/popup.html', ['chrome-extension://*', 'moz-extension://*', 'https://gpaway.cn']],
    ['/assets/account-cleanup.html', ['https://privacy.gpaway.cn']]
  ]) {
    const { headers, policy } = pageHeaders(path)
    assert.equal(headers['X-Frame-Options'], undefined, path)
    assert.match(headers['Cache-Control'], /\bno-store\b/, path)
    assert.deepEqual(policy.get('frame-ancestors'), new Set(ancestors), path)
    assert.deepEqual(policy.get('script-src'), new Set(["'self'"]), path)
    if (path.includes('account-cleanup')) {
      assert.deepEqual(policy.get('default-src'), new Set(["'none'"]))
      assert.deepEqual(policy.get('connect-src'), new Set(["'self'"]))
    } else {
      assert.deepEqual(policy.get('object-src'), new Set(["'none'"]))
      assert.deepEqual(policy.get('base-uri'), new Set(["'self'"]))
    }
  }
})

// 只有网址包含构建产物摘要的静态文件可长期复用，应用页面与会话接口仍独立处理。
test('immutable cache matches fingerprinted static code only and every app asset carries its content digest',()=>{
  const rule=routes.find(r=>r.has?.some(h=>h.type==='query' && h.key==='v') && r.headers?.['Cache-Control']?.includes('immutable'))
  assert.ok(rule?.continue)
  const key=rule.has.find(h=>h.type==='query' && h.key==='v')
  const cacheable=href=>{
    const url=new URL(href,'https://gpaway.cn')
    return new RegExp(rule.src).test(url.pathname) && new RegExp(key.value).test(url.searchParams.get(key.key)||'')
  }
  for(const href of ['/','/app','/index.html','/api/account-status','/api/cloud-config','/assets/plugin-ui/popup.js','/assets/admin-ai.js','/assets/cloud-account-entry.js','/assets/core-app.js','/assets/account-cleanup.html'])
    assert.equal(cacheable(href+'?v=0123456789ab'),false,href)
  for(const suffix of ['', '?v=latest','?v=1234567890xyz','?v=0123456789abc'])
    assert.equal(cacheable('/assets/cloud-account.js'+suffix),false)
  const files=new Set()
  const page=readFileSync('index.html','utf8')
  for(const [,href] of page.matchAll(/(?:src|href)="(\/assets\/[\w-]+\.(?:js|css)(?:\?[^"]*)?)"/g)){
    const url=new URL(href,'https://gpaway.cn')
    const hash=createHash('sha256').update(readFileSync('.'+url.pathname)).digest('hex').slice(0,12)
    assert.equal(url.searchParams.get('v'),hash,href)
    assert.ok(cacheable(href),href)
    files.add(url.pathname)
  }
  for(const path of ['/assets/cloud-account.js','/assets/core-bundle.js','/assets/styles.css'])
    assert.ok(files.has(path),path)
})
