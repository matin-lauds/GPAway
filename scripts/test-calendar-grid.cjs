'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const planner = require('../assets/term-planner-store')
const script = fs.readFileSync(require.resolve('../assets/calendar-planner.js'), 'utf8')
const term = '2027SPW'

// Run the actual calendar renderer. Only the browser's measurements, observer
// and the surrounding page are simulated here.
function calendar() {
  const data = {currentTerm:'0-春季', enrollmentYear:2026, US:{records:{}}, registrations:{}}
  function add(number, days, termCode = term) {
    planner.registerSection(data, {termCode, sectionId:'section'+number, courseCode:'DEMO '+number,
      sectionNumber:'W01', title:'Test course', faculty:['Demo teacher'], credits:1,
      meetings:[{days, startMin:540, endMin:615, room:'Hall 1'}]})
  }
  add(1001, [1,2,3,0])
  add(1002, [1,2,3])
  add(1003, [2,3])
  add(1004, [3])
  add(1005, [5], '2026FAW')
  const nodes = {}, observers = new Set()
  const node = () => ({
    classList:{add(){}, remove(){}, toggle(){}}, addEventListener(){}, replaceChildren(){}, remove(){},
    querySelector:selector => nodes[selector.slice(1)], getBoundingClientRect:() => ({width:297, height:180})
  })
  for (const id of ['calendar-page','cal-toolbar','cal-alerts','cal-grid-card','cal-print-sheet']) nodes[id] = node()
  const container = nodes['cal-grid-card']
  let lane = 150, clock = 56, scroll, html, counts
  container.querySelector = selector => selector === '.cal-grid-scroll' ? scroll : null
  function setGrid(value) {
    html = value
    counts = [...html.matchAll(/minmax\(0, (\d+)fr\)/g)].map(m => Number(m[1]))
  }
  Object.defineProperty(container, 'innerHTML', {set(value) {
    setGrid(value)
    scroll = container.firstElementChild = {
      dataset:{term:html.match(/data-term="([^"]+)"/)[1]}, firstElementChild:{}, offsetWidth:356,
      scrollLeft:0, scrollTop:0, setAttribute(){},
      set innerHTML(grid) { setGrid(grid) },
      scrollTo(x, y) { this.scrollLeft = x; this.scrollTop = y },
      querySelectorAll(selector) {
        assert.equal(selector, '.cal-day-col')
        let start = clock
        return counts.map(n => {
          const day = {offsetLeft:start, offsetWidth:n * lane}
          start += day.offsetWidth
          return day
        })
      }
    }
  }})
  const document = {documentElement:{lang:'zh-CN'}, getElementById:id => nodes[id]}
  const window = {
    GPAwayTermPlanner:planner, GPAwayPlannerBridge:{getData:() => data},
    ResizeObserver:class {
      constructor(callback) { this.callback = callback }
      observe() { observers.add(this) }
      disconnect() { observers.delete(this) }
    }
  }
  vm.runInNewContext(script, {window, document, AbortController, setTimeout, clearTimeout})
  const api = window.GPAwayCalendarPlanner
  api.selectTerm(term)
  api.render(false)
  return {api, data, observers, get html() { return html }, get counts() { return counts }, get scroll() { return scroll },
    resize(width, axis) {
      lane = width
      clock = axis
      for (const observer of observers) observer.callback()
    }}
}

test('weekday tracks follow the largest simultaneous group and retain section identifiers', () => {
  const view = calendar()
  assert.deepEqual(view.counts, [2,3,4,1,1,1,1])
  assert.match(view.html, /--cal-lanes:13;--cal-columns:var\(--cal-clock\)/)
  assert.match(view.html, /aria-label="DEMO\*1001\*W01.*Hall 1/)
  assert.match(view.html, /DEMO<wbr>\*1001<wbr>\*W01/)
  assert.equal(view.html.match(/data-cal-detail=/g).length, 10)
  assert.doesNotMatch(view.html, /data-cal-remove=/)
  view.data.currentTerm='0-秋季'
  view.api.render(false)
  assert.deepEqual(view.counts, [2,3,4,1,1,1,1])
  assert.equal(view.html.match(/data-cal-remove=/g).length, 10)
})

test('rotation and a deletion keep the visible weekday, relative position and time', () => {
  const view = calendar()
  const original = view.scroll
  // Looking a quarter of the way through Wednesday, after 2 + 3 other lanes.
  view.scroll.scrollTo(6 * 150, 175)
  view.resize(121, 44)
  assert.equal(view.scroll.scrollLeft, 6 * 121)
  view.resize(150, 56)
  assert.equal(view.scroll.scrollLeft, 6 * 150)
  planner.removeScheduledSection(view.data, term, 'section1002')
  view.api.render(false)
  assert.equal(view.scroll, original)
  assert.deepEqual(view.counts, [1,2,3,1,1,1,1])
  assert.equal(view.scroll.scrollLeft, (1 + 2 + 3 / 4) * 150)
  assert.equal(view.scroll.scrollTop, 175)
  assert.equal(view.observers.size, 1)
  view.api.selectTerm('2026FAW')
  view.api.render(false)
  assert.notEqual(view.scroll, original)
  assert.equal(view.scroll.scrollLeft, 0)
  assert.equal(view.scroll.scrollTop, 0)
  view.api.reset()
  assert.equal(view.observers.size, 0)
})
