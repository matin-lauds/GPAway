'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')

const pages = [
  'README.md', 'AGENTS.md', 'SECURITY.md', 'docs/README.en.md', 'docs/architecture.md',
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
