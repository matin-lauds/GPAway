'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')

const pages = [
  'README.md', 'docs/zh-CN.md', 'AGENTS.md', 'SECURITY.md', 'docs/README.en.md', 'docs/README.zh-CN.md', 'docs/architecture.md',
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

function desktopSize(file) {
  const image = fs.readFileSync(path.join(root, file))
  if (file.endsWith('.png')) {
    assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', file)
    return [image.readUInt32BE(16), image.readUInt32BE(20)]
  }
  // Lossless WebP stores two 14-bit dimensions minus one, directly after 0x2f.
  assert.equal(image.toString('ascii', 0, 4), 'RIFF', file)
  assert.equal(image.readUInt32LE(4) + 8, image.length, file)
  if (image.toString('ascii', 8, 16) === 'WEBPVP8 ') {
    assert.equal(image.readUIntLE(23, 3), 0x2a019d, file)
    return [image.readUInt16LE(26) & 0x3fff, image.readUInt16LE(28) & 0x3fff]
  }
  assert.equal(image.toString('ascii', 8, 16), 'WEBPVP8L', file)
  assert.equal(image[20], 0x2f, file)
  const size = image.readUInt32LE(21)
  return [(size & 16383) + 1, ((size >>> 14) & 16383) + 1]
}

test('the README embeds every desktop screenshot once and limits rows to two images', () => {
  const page = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  const images = [...page.matchAll(/\[!\[([^\]]+)\]\((docs\/previews\/[^)\s]+)\)\]\((docs\/screenshots\/[^)\s]+)\)/g)]
  const shipped = fs.readdirSync(path.join(root, 'docs/screenshots'), { recursive: true })
    .filter(f => /\.(png|webp)$/i.test(f)).map(f => 'docs/screenshots/' + f.replaceAll('\\', '/')).sort()
  for (const row of page.split('\n')) {
    assert.ok((row.match(/!\[/g) || []).length <= 2, 'Limit screenshot rows to two columns')
  }
  assert.deepEqual(images.map(([, , , file]) => file).sort(), shipped)
  const previews = fs.readdirSync(path.join(root, 'docs/previews'), { recursive: true })
    .filter(f => f.endsWith('.webp')).map(f => 'docs/previews/' + f.replaceAll('\\', '/')).sort()
  assert.deepEqual(images.map(([, , preview]) => preview).sort(), previews)
  for (const [, alt, preview, file] of images) {
    assert.match(alt.trim(), /[A-Za-z]{3,}/, file)
    const [width, height] = desktopSize(file)
    assert.equal(preview, file.replace('screenshots/', 'previews/').replace(/\.png$/, '.webp'))
    const [w, h] = desktopSize(preview)
    assert.ok(w <= width && w >= Math.min(800, width), preview)
    assert.ok(Math.abs(h - height * w / width) <= 1, preview)
    assert.ok(fs.statSync(path.join(root, preview)).size < fs.statSync(path.join(root, file)).size, preview)
    if (/\/extension\/plugin-(?:schedule|grades|core|grades-receipt)\.webp$/.test(file)) {
      assert.ok(width >= 340 && height >= 230, file)
    } else {
      // Staff workspace excerpts can be shorter than a complete browser view.
      const minimum = file.includes('/staff/') ? 200 : 600
      assert.ok(width >= 1024 && width > height && height >= minimum, file)
    }
  }
  for (const feature of ['calendar.png', 'catalog.png', 'matins.png', 'extension/plugin-schedule.webp',
    'records/us-registration.webp', 'keanwise/kw-single.webp', 'keanwise/kw-retry.webp', 'subscriptions/sub-manage.webp',
    'calendar/calendar-print.webp', 'grading/china-records.webp', 'matins/transcript-review.webp',
    'settings/settings-backup.webp', 'privacy/privacy-delete.webp', 'overview/membership.webp']) {
    assert.ok(shipped.includes('docs/screenshots/' + feature), feature)
  }
})

function featureOverview(text, language) {
  const sections = []
  const visible = text.replace(/<details>\n<summary>([^<]+)<\/summary>\n\n([\s\S]+?)\n\n<\/details>/g,
    (panel, title, body, offset) => {
      assert.doesNotMatch(body, /<details\b/, 'Each screenshot group should open in one click')
      const description = text.slice(0, offset).trimEnd().split('\n').at(-1)
      assert.match(description, /^\*\*[^*]+\*\*.+[.。]$/, 'Show a feature description above its screenshots')
      if (language === 'zh') assert.match(description, /\p{Script=Han}/u)
      const files = [...body.matchAll(/\]\((?:docs\/)?screenshots\/([^)]+)\)/g)].map(m => m[1])
      assert.ok(files.length > 0, title)
      assert.equal(title, language === 'zh' ? files.length + ' 张截图' : files.length + ' screenshots')
      sections.push(files)
      return ''
    })
  assert.doesNotMatch(visible, /<\/?(details|summary)\b/i)
  assert.ok(sections.length > 0)
  assert.equal((visible.match(/^### /gm) || []).length, 6)
  assert.ok(visible.split('## ')[0].length < 1500, 'Keep the introduction brief')
  return { visible, sections }
}

test('the concise English and Chinese overviews present the same features, images and destinations', () => {
  const page = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  const zh = fs.readFileSync(path.join(root, 'docs/zh-CN.md'), 'utf8')
  assert.ok(page.includes('[简体中文](docs/zh-CN.md)'))
  assert.ok(zh.includes('[English](../README.md)'))
  assert.doesNotMatch(page.replace('[简体中文]', ''), /\p{Script=Han}/u)
  assert.match(zh,/温州肯恩大学/)
  const links = (text,base) => [...text.matchAll(/\]\(([^)]+)\)/g)]
    .map(([,href]) => new URL(href,'https://example.invalid/'+base).href)
    .filter(href => !/\/(?:README|zh-CN)\.md$/.test(href))
    .map(href => href.replace(/\/docs\/README\.(en|zh-CN)\.md(#.*)?$/, (_, lang, hash) =>
      '/docs/guide' + (hash ? '#development' : '')))
  assert.deepEqual(links(page,''),links(zh,'docs/'))
  assert.equal(fs.existsSync(path.join(root, 'docs/gallery.md')), false)
  assert.ok(page.includes('[User guide](docs/README.en.md)'))
  assert.ok(zh.includes('[使用指南](README.zh-CN.md)'))
  const english = featureOverview(page.replaceAll('\r\n', '\n'), 'en')
  const chinese = featureOverview(zh.replaceAll('\r\n', '\n'), 'zh')
  assert.deepEqual(english.sections, chinese.sections)
  for (const text of [page, zh]) {
    assert.doesNotMatch(text, /gallery\.md|Feature gallery|功能图集/i)
    for (const [, alt] of text.matchAll(/!\[([^\]]*)\]/g)) {
      assert.ok(alt.trim().length > 0)
      if (text === zh) assert.match(alt, /\p{Script=Han}/u)
    }
  }
  for (const { visible } of [english, chinese]) {
    for (const item of ['KeanWISE', 'Course Sync', 'Matins', 'LICENSE', 'SECURITY.md', 'Amireux (@matin-lauds)',
      'ci.yml/badge.svg?branch=main', 'Node.js 24', 'Manifest V3', 'architecture.md', 'operations.md',
      'template=bug.yml', 'template=curriculum.yml', 'mailto:privacy@gpaway.cn', 'mailto:support@gpaway.cn',
      'https://gpaway.cn/legal/privacy', 'https://gpaway.cn/legal/terms']) {
      assert.ok(visible.includes(item), item)
    }
    assert.deepEqual([...visible.matchAll(/\]\((?:docs\/)?screenshots\/(.*?)\)/g)].map(m => m[1]),
      ['calendar.png', 'catalog.png', 'matins.png'])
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
    if (name==='welcome.html') assert.match(html,/<span data-site-creator data-i18n-skip translate="no"><\/span>/)
    assert.match(html,/src="\/assets\/site-credit\.js\?v=[a-f0-9]{12}"/)
  }
})
