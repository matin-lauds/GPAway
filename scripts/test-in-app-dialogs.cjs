'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const planner = require('../assets/term-planner-store')

function favoritesPage() {
  const list = Object.assign(new EventTarget(), { dataset: {}, children: [], replaceChildren() { this.children=[] },
    append(child) { this.children.push(child) } })
  const title = {}
  const nodes = { 'course-stars': { querySelector: () => title }, 'favorites-title': {}, 'favorites-page': {} }
  const document = {
    getElementById: id => nodes[id],
    querySelector: selector => selector === '[data-stars-list]' ? list : null,
    createElement: () => ({ children: [], append(child) { this.children.push(child) } })
  }
  const data = { enrollmentYear:2027, registrations:{}, kwStarredSections:[] }
  const notices = []
  const window = Object.assign(new EventTarget(), {
    GPAwayTermPlanner: planner,
    GPAwayPlannerBridge: {
      getData: () => data,
      updateData(change) { change(data); return true },
      showToast: text => notices.push(text)
    },
    alert: () => assert.fail('Favorites should display feedback inline')
  })
  const context = vm.createContext({window, document, alert: window.alert})
  const load = file => vm.runInContext(fs.readFileSync(file, 'utf8'), context)
  load('assets/guide.js')
  return {window, list, title, data, notices, load}
}

test('favorites use the current account’s saved sections and handle removal inline', async () => {
  const {window, list, data, notices, load} = favoritesPage()
  load('assets/keanwise-catalog.js')
  data.kwStarredSections = planner.sanitizeFavorites([{termCode:'2027FAW',sectionId:'demo',sectionNumber:'W03',
    courseCode:'DEMO 1234',title:'Fixture studio',credits:3,faculty:[],meetings:[]}])
  await window.renderCourseFavorites()
  assert.match(list.innerHTML, /data-kw-star-sec="demo" aria-pressed="true"/)
  assert.match(list.innerHTML, /DEMO\*1234\*W03/)
  await window.renderCourseFavorites()
  const row = {dataset: {kwDetail:'demo', kwTerm:'2027FAW', kwCourse:'DEMO 1234', kwNumber:'W03'}}
  const target = {closest: selector => selector === 'tr[data-kw-detail]' ? row : selector === '[data-kw-star-sec]' && target}
  const click = new Event('click')
  Object.defineProperty(click, 'target', {value:target})
  list.dispatchEvent(click)
  assert.equal(data.kwStarredSections.length, 0)
  assert.equal(notices.length, 1)
  await window.renderCourseFavorites()
  assert.match(list.innerHTML, /还没有收藏的课程/)
  assert.doesNotMatch(list.innerHTML, /DEMO/)
})

test('guide keeps the course-level bridge and localized empty state when catalog is absent', async () => {
  const {window, list, title} = favoritesPage()
  assert.equal(window.GPAwayFavorites.has('DEMO 1234'), false)
  await assert.rejects(window.GPAwayFavorites.toggle('DEMO 1234'), /membership/)
  await window.renderCourseFavorites()
  assert.match(list.children[0].children.at(-1).textContent, /还没有收藏的课程/)
  window.GPAwayI18n = {isEn: () => true}
  window.dispatchEvent(new Event('gpaway:langchange'))
  assert.equal(title.textContent, 'Course favorites')
  assert.match(list.children[0].children.at(-1).textContent, /No favorites yet/)
})

test('cloud sync, subpages, settings notice, and i18n route alerts and confirms to in-app dialogs', () => {
  const cloudJs = fs.readFileSync('assets/cloud-account-entry.js', 'utf8')
  const subpageJs = fs.readFileSync('assets/subpage-auth.js', 'utf8')
  const noticeJs = fs.readFileSync('assets/settings-notice.js', 'utf8')
  const i18nJs = fs.readFileSync('assets/site-i18n.js', 'utf8')
  const subCss = fs.readFileSync('assets/subpages.css', 'utf8')
  assert.ok(fs.readFileSync('assets/guide.css', 'utf8').includes('dialog.gp-app-dialog'))

  assert.equal(/(?:^|[^\w.$])(window\.)?(alert|confirm|prompt)\s*\(/.test(cloudJs), false, 'cloud-account-entry.js must not call native dialogs')
  assert.equal(/(?:^|[^\w.$])(window\.)?(alert|confirm|prompt)\s*\(/.test(subpageJs), false, 'subpage-auth.js must not call native dialogs')
  assert.ok(cloudJs.includes('function confirmInApp('))
  assert.ok(subpageJs.includes('function showSubpageAlert('))
  assert.ok(subCss.includes('dialog.subpage-dialog'))
  assert.ok(noticeJs.includes('window.__gpawayDialog = {'))
  assert.ok(noticeJs.includes('normalizeAlertOptions'))
  assert.ok(i18nJs.includes('showFallbackInAppAlert'))
})

test('subscription dialog discards stale account responses and targets the displayed waitlist entry', async () => {
  function element() {
    return Object.assign(new EventTarget(), {
      dataset:{}, children:[], after(){}, setAttribute(){},
      replaceChildren(...items){ this.children=items },
      append(...items){ this.children.push(...items) },
      prepend(...items){ this.children.unshift(...items) },
      querySelector:()=>({}), querySelectorAll:()=>[]
    })
  }
  const nodes = {}, find = id => nodes[id] ??= element()
  find('settings-page').hidden = true
  const document = Object.assign(new EventTarget(), {
    getElementById:find, documentElement:element(), createElement:element, createElementNS:element, createTextNode:text=>text
  })
  const window = Object.assign(new EventTarget(), {
    __gpawayGetAccessToken:async()=>'synthetic', __gpawayOpenDialog:()=>{}, matchMedia:element
  })
  const pending = []
  const fetch = (_,req) => new Promise(reply => pending.push({req,reply}))
  const tick = () => new Promise(resolve=>setImmediate(resolve))
  vm.runInNewContext(fs.readFileSync('assets/subscription.js','utf8'), {
    window,document,fetch,AbortSignal,MutationObserver:class { observe(){} }
  })
  const {plans,periods} = require('../api/_lib/subscriptions')
  const reply = async (i,current,waitlist) => {
    pending[i].reply(Response.json({plans,periods,current,waitlist,email:'synthetic@example.invalid'}))
    await tick()
  }
  const open = async keyId => {
    window.__gpawayActiveAccount = {keyId}
    find('settings-page').hidden = false
    find('plan-open').onclick()
    assert.equal(find('plan-cards').children.length,0)
    await tick()
  }
  await open('cloud-first')
  await reply(0,'pro')
  assert.equal(find('plan-current').textContent,'Pro')
  document.dispatchEvent(new Event('visibilitychange'))
  await tick()
  await open('cloud-second')
  const joined_at = '2026-03-21T01:02:03.123456+00:00'
  await reply(2,'plus',{tier:'plus',status:'waiting',joined_at})
  await reply(1,'pro')
  assert.equal(find('plan-current').textContent,'Plus')
  const cancel = find('plan-cards').children[1].children.at(-1).children.at(-1)
  assert.equal(cancel.disabled,false)
  assert.equal(cancel.textContent,'取消等待名单')
  const sent = cancel.onclick()
  await tick()
  const {req,reply:conflict} = pending[3]
  assert.equal(req.headers['X-GPAway-Account'],'second')
  assert.deepEqual(JSON.parse(req.body),{ticket:'subscription',operation:'cancel',tier:'plus',language:'zh',expectedJoinedAt:joined_at})
  conflict(Response.json({error:'waitlist_changed'},{status:409}))
  await sent
  assert.equal(find('plan-cards').children.length,0)
  const [message,refresh] = find('plan-feedback').children
  assert.match(message.textContent,/请刷新/)
  refresh.onclick()
  await tick()
  await reply(4,'free')
  assert.equal(find('plan-current').textContent,'免费计划')
})
