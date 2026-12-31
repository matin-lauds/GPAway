'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

// WebKit may not dispatch a tap on a div to a listener on document alone.
// Exercise the delegated handlers with rows replaced between renders.
function fixture() {
  const nodes = {}, phoneLayout = {matches:true}, clicks = []
  const $ = id => nodes[id] ||= {
    addEventListener(type, handler) { this[type] = handler }
  }
  let active = true
  const src = fs.readFileSync(require.resolve('../assets/core-app.js'), 'utf8')
  const code = src.slice(src.indexOf('let pendingCourseActions'), src.indexOf('function group('))
  vm.runInNewContext(code, {$, phoneLayout, escape:String,
    openDialog(dialog) { dialog.open = true },
    async closeForCurrentAccount(dialog) { dialog.open = false; return active }
  })
  function tap(id, {trusted = true, planned = false} = {}) {
    const row = {
      matches: () => false, classList:{contains:cls => cls==='planned-course' && planned},
      querySelector(selector) {
        if (selector === '.course-mobile-code') return {textContent:id}
        if (selector === 'button.edit-label[data-course]') return {click:() => clicks.push('edit '+id)}
        if (selector === 'button[data-unregister]') return {click:() => clicks.push('remove '+id)}
        return null
      }
    }
    let handled = false
    $('course-list').click({isTrusted:trusted, target:{closest:() => row},
      preventDefault() { handled = true }, stopPropagation() {}})
    return handled
  }
  const choose = index => $('course-action-list').click({target:{closest:() => ({dataset:{courseAction:index}})}})
  return {$, clicks, tap, choose, phoneLayout, switchAccount() { active = false }}
}

test('phone course actions use the current row, preserve desktop clicks and ignore synthetic clicks', async () => {
  const {$, tap, choose, clicks, phoneLayout} = fixture()
  phoneLayout.matches = false
  assert.equal(tap('A'), false)
  phoneLayout.matches = true
  assert.equal(tap('A', {planned:true}), false)
  assert.equal(tap('A', {trusted:false}), false)
  assert.equal(tap('A'), true)
  assert.match($('course-action-list').innerHTML, /编辑课程.*删除课程/)
  assert.deepEqual(clicks, [])
  await choose(0)
  assert.equal(tap('B'), true)
  assert.equal($('course-action-title').textContent, 'B')
  await choose(1)
  await choose(1)
  assert.deepEqual(clicks, ['edit A', 'remove B'])
})

test('a course action cannot carry over to another account', async () => {
  const f = fixture()
  f.tap('A')
  f.switchAccount()
  await f.choose(1)
  assert.deepEqual(f.clicks, [])
})
