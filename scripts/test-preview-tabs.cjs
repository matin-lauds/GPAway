'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const vm = require('node:vm')

test('首页课程同步和 Matins 预览分别选中，缩放和字体就绪后仍对齐', async () => {
  const html = readFileSync('welcome.html', 'utf8')
  const start = html.indexOf('/* ===== 课程同步与 Matins 场景预览')
  const end = html.indexOf('/* ===== Minor Ring Interactive Focus', start)
  assert.ok(start > 0 && end > start)

  const elements = {}
  const frames = []
  const resizes = []
  let completeFonts
  const fonts = { ready: new Promise(resolve => { completeFonts = resolve }) }
  function tabs(key, values) {
    elements['#' + key + '-thumb'] = { style: { transition: 'transform 200ms' }, offsetHeight: 5 }
    return values.map((value, index) => {
      elements['#' + key + '-' + value] = { hidden: index > 0 }
      const attributes = { 'aria-selected': String(index === 0) }
      return { dataset: { [key]: value }, offsetLeft: index * 90, offsetWidth: 70 + index,
        getAttribute: name => attributes[name], setAttribute(name, val) { attributes[name] = val } }
    })
  }
  const sync = tabs('sync', ['us', 'china'])
  const ai = tabs('ai', ['progress', 'minor', 'grad'])
  elements['.sync-tab'] = sync
  elements['.ai-tab'] = ai
  elements['#sync-status'] = { dataset: {} }
  const get = selector => elements[selector]
  vm.runInNewContext(html.slice(start, end), {
    document: { fonts, querySelector: get, querySelectorAll: get },
    requestAnimationFrame: fn => frames.push(fn),
    addEventListener(name, fn) { if (name === 'resize') resizes.push(fn) }
  })

  function verify(key, buttons, current) {
    const style = elements['#' + key + '-thumb'].style
    assert.equal(style.transition, 'transform 200ms')
    assert.equal(style.width, current.offsetWidth + 'px')
    assert.equal(style.transform, 'translate3d(' + current.offsetLeft + 'px,0,0)')
    for (const btn of buttons) {
      assert.equal(btn.getAttribute('aria-selected'), String(btn === current))
      assert.equal(elements['#' + key + '-' + btn.dataset[key]].hidden, btn !== current)
    }
  }
  frames.forEach(fn => fn())
  verify('sync', sync, sync[0])
  verify('ai', ai, ai[0])
  sync[1].onclick()
  ai[2].onclick()
  assert.equal(elements['#sync-status'].dataset.demoSource, '插件已识别 3 门中方课')
  verify('sync', sync, sync[1])
  verify('ai', ai, ai[2])

  // 模拟两次不同的尺寸变化，防止回调捕获旧宽度或回到第一项。
  sync[1].offsetWidth += 20
  ai[2].offsetLeft -= 8
  resizes.forEach(fn => fn())
  verify('sync', sync, sync[1])
  verify('ai', ai, ai[2])
  ai[1].onclick()
  ai[1].offsetWidth += 11
  sync[1].offsetLeft += 2
  completeFonts()
  await fonts.ready
  verify('sync', sync, sync[1])
  verify('ai', ai, ai[1])
  sync[0].onclick()
  assert.equal(elements['#sync-status'].dataset.demoSource, '插件已识别 3 项状态')
  verify('ai', ai, ai[1])
})
