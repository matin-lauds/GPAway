'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')

const pages = [
  'README.md', 'AGENTS.md', 'SECURITY.md', 'docs/README.en.md', 'docs/README.zh-CN.md', 'docs/architecture.md',
  'docs/operations.md', 'docs/lauds-beta-audit.md', 'scripts/ai-eval.md'
]

function headings(markdown) {
  const lines = markdown.split(/\r?\n/).filter(s => /^#{1,6} /.test(s))
  return lines.map(s => s.replace(/^#+ /, '').trim().toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-'))
}

test('local links and heading anchors resolve in student and maintainer guides', () => {
  const failures = []
  for (const file of pages) {
    const from = path.join(root, file)
    const source = fs.readFileSync(from, 'utf8')
    for (const [, href] of source.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:https:|mailto:)/.test(href)) continue
      const [name, hash] = decodeURIComponent(href).split('#')
      const target = name ? path.resolve(path.dirname(from), name) : from
      if (!target.startsWith(root + path.sep) || !fs.existsSync(target)) failures.push(file + ' → ' + href)
      else if (hash && !headings(fs.readFileSync(target, 'utf8')).includes(hash)) failures.push(file + ' → ' + href)
    }
  }
  assert.deepEqual(failures, [])
})

test('public examples contain no calendar access links', () => {
  for (const file of pages) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    assert.doesNotMatch(source, /\/api\/calendar\/feed\?|webcal:\/\/|[?&]access_token=/i, file)
  }
})

test('project overview shows the documented English interface and links to both guides', () => {
  const page = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  for (const file of ['docs/README.en.md', 'docs/README.zh-CN.md', 'LICENSE']) {
    assert.ok(page.includes('](' + file + ')'), file)
  }
  const images = [...page.matchAll(/!\[[^\]]+\]\((docs\/screenshots\/[a-z-]+\.png)\)/g)]
  assert.deepEqual(images.map(([, file]) => path.basename(file)), ['calendar.png', 'catalog.png', 'matins.png'])
  for (const [, file] of images) {
    const png = fs.readFileSync(path.join(root, file))
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
    assert.ok(width >= 1024 && width > height && height >= 600, file)
  }
  for (const name of ['README.md', 'LICENSE']) {
    const body = fs.readFileSync(path.join(root, name), 'utf8')
    assert.match(body, /Amireux \(@matin-lauds\)/)
  }
})

test('public license and security policy stay English and preserve reporting and training restrictions',()=>{
  const license=fs.readFileSync(path.join(root,'LICENSE'),'utf8')
  const policy=fs.readFileSync(path.join(root,'SECURITY.md'),'utf8')
  for(const text of [license,policy])assert.doesNotMatch(text,/\p{Script=Han}/u)
  assert.match(license,/prior express written permission/)
  assert.match(license,/No AI or machine learning training/)
  assert.match(license,/every model and provider/)
  assert.match(policy,/mailto:privacy@gpaway\.cn/)
  assert.match(policy,/mailto:support@gpaway\.cn/)
})

test('the generated site credit matches the server configuration and appears on both public surfaces',()=>{
  const vm=require('node:vm')
  const {siteCreator,creatorReply}=require('../api/_lib/site-attribution')
  const footer={textContent:''}
  const ctx={document:{querySelector:selector=>selector==='[data-site-creator]'?footer:null}}
  const file=path.join(root,'assets/site-credit.js')
  vm.runInNewContext(fs.readFileSync(file,'utf8'),ctx)
  assert.ok(footer.textContent===(siteCreator()?' · '+siteCreator():''))
  for(const q of ['Who developed GPAway?', 'Who made Matins?']){
    assert.ok(ctx.GPAwayCreator.creatorReply(q,'en')===creatorReply(q,'en'))
  }
  for(const name of ['index.html','welcome.html']){
    const html=fs.readFileSync(path.join(root,name),'utf8')
    assert.match(html,/src="\/assets\/site-credit\.js\?v=[a-f0-9]{12}"/)
  }
})
