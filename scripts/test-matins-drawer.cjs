'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const source = fs.readFileSync('assets/ai-workspace.js', 'utf8')
const drawer = source.slice(source.indexOf('const drawer=window.matchMedia('), source.indexOf('drawer.addEventListener('))

// Run the production drawer handlers with just the workspace, an outside dialog and the live notice.
function fixture() {
  const media = {matches: true}
  const host = {hidden: false}
  const state = {sidebarOpen: false}
  const document = {querySelector: () => document.undo}
  const button = name => ({
    name, tabIndex: 0, matches: () => name === 'app-nav',
    getClientRects() { return this.hidden ? [] : [{}] },
    focus() { document.activeElement = this }
  })
  document.body = button('body')
  const toggle = button('toggle')
  toggle.setAttribute = (name, value) => { toggle[name] = value }
  const first = button('chat'), history = button('history'), last = button('usage')
  const controls = [first, history, last, {...button('upgrade'), hidden:true}]
  const side = {
    contains: el => controls.includes(el),
    querySelectorAll: () => controls.slice(),
    querySelector: selector => selector === '[data-nav-chat]' ? first : state.quotaPopOpen ? last : history,
    setAttribute(name, value) { this[name] = value },
    removeAttribute(name) { delete this[name] }
  }
  const main = {querySelector: () => toggle}
  const overlay = {}
  const root = {
    classList: {toggle(name, value) { root[name] = value }},
    contains: el => side.contains(el) || el === toggle,
    querySelector: sel => ({'.gp-ai-sidebar':side, '.gp-ai-main':main, '.gp-ai-sidebar-backdrop':overlay})[sel]
  }
  const context = {
    host, root, document, window:{matchMedia:() => media}, state, scheduleAutosize() {},
    closeAllPopovers() { state.openHistMenuId = null; state.quotaPopOpen = false }
  }
  const {setSidebarOpen, handleDrawerKey, syncDrawer} = vm.runInNewContext(drawer + '\n;({setSidebarOpen,handleDrawerKey,syncDrawer})',context)
  function key(key, overrides = {}) {
    const event = {key, target:document.activeElement, preventDefault(){this.defaultPrevented = true}, ...overrides}
    handleDrawerKey(event)
    return Boolean(event.defaultPrevented)
  }
  toggle.focus()
  setSidebarOpen(true)
  return {media,host,document,button,toggle,first,history,last,side,main,overlay,state,key,syncDrawer}
}

test('narrow Matins sidebar receives focus, cycles in both directions and restores its opener', () => {
  const {document, toggle, first, history, last, side, main, overlay, key} = fixture()
  assert.equal(document.activeElement, first)
  assert.equal(side['aria-modal'], 'true')
  assert.equal(toggle['aria-expanded'], 'true')
  assert.ok(main.inert && !side.inert && !overlay.hidden)
  assert.ok(key('Tab', {shiftKey:true}))
  assert.equal(document.activeElement, last)
  assert.ok(key('Tab'))
  assert.equal(document.activeElement, first)
  history.focus()
  assert.equal(key('Tab'), false)
  assert.equal(key('Escape', {isComposing:true}), false)
  assert.ok(key('Escape'))
  assert.equal(document.activeElement, toggle)
  assert.ok(!main.inert && side.inert && overlay.hidden)
  assert.equal(toggle['aria-expanded'], 'false')
  assert.equal(side['aria-modal'], undefined)
})

test('nested menu, quota and undo actions are reachable without trapping another dialog or page', () => {
  const {state,document,button,host,first,history,last,key,main} = fixture()
  state.openHistMenuId = 'fixture'
  assert.ok(key('Escape'))
  assert.equal(document.activeElement, history)
  state.quotaPopOpen = true
  assert.ok(key('Escape'))
  assert.equal(document.activeElement, last)
  assert.equal(main.inert, true)
  document.undo = button('undo')
  document.body.focus()
  assert.ok(key('Tab'))
  assert.equal(document.activeElement, document.undo)
  assert.ok(key('Tab'))
  assert.equal(document.activeElement, first)
  button('confirm').focus()
  assert.equal(key('Tab'), false)
  assert.equal(key('Escape'), false)
  host.hidden = true
  document.body.focus()
  assert.equal(key('Tab'), false)
  assert.equal(key('Escape'), false)
})

test('return and rotation restore focus only while the drawer covers the main view', () => {
  const {document,media,button,first,history,main,side,key,syncDrawer} = fixture()
  button('app-nav').focus()
  syncDrawer()
  assert.equal(document.activeElement, first)
  history.focus()
  syncDrawer()
  assert.equal(document.activeElement, history)
  media.matches = false
  syncDrawer({type:'change'})
  assert.equal(key('Escape'), false)
  assert.ok(!main.inert && !side.inert)
  assert.equal(side.role, undefined)
  const dialog = button('confirm')
  dialog.focus()
  media.matches = true
  syncDrawer({type:'change'})
  assert.equal(document.activeElement, dialog)
})
