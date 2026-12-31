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
