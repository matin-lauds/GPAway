'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const esbuild = require('esbuild')

test('browser and extension stylesheets parse without CSS syntax errors', () => {
  const assets = path.join(__dirname, '..', 'assets')
  const files = fs.readdirSync(assets, {recursive: true}).filter(name => name.endsWith('.css'))
  assert.ok(files.length)
  for (const file of files) {
    const css = fs.readFileSync(path.join(assets, file), 'utf8')
    // esbuild recovers from a dangling selector by dropping the rule and issuing a warning.
    const {warnings} = esbuild.transformSync(css, {loader: 'css', sourcefile: file, logLevel: 'silent'})
    const errors = warnings.filter(warning => warning.id === 'css-syntax-error')
    assert.equal(errors.length, 0, esbuild.formatMessagesSync(errors, {kind: 'error'}).join('\n'))
  }
})
