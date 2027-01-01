'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const planner = require('../assets/term-planner-store.js')
const { DICT_EN } = require('../assets/i18n-dict-en.js')
const { toTraditional } = require('../assets/i18n-zh-hant.js')
const read = file => fs.readFileSync('assets/' + file + '.js', 'utf8')
const tick = () => new Promise(resolve => setImmediate(resolve))
const spring = {
  termCode: '2027SPW', termLabel: 'Spring 2027', sectionId: 'demo-1',
  subject: 'DEMO', number: '2830', courseCode: 'DEMO 2830', sectionNumber: 'W03',
  sectionName: 'DEMO*2830*W03', credits: 3, available: 2, capacity: 16,
  title: '课程简介', description: '加入课表', faculty: ['教师'], comments: '标题'
}
const fall = { ...spring, termCode: '2026FAW', termLabel: 'Fall 2026', sectionId: 'demo-2', description: '' }

// 只模拟目录使用的容器、事件与请求。目录渲染、收藏、课表与翻译都运行正式代码。
function fixture(lang, sections = [spring, fall], respond) {
  const nodes = new Map()
  const el = id => {
    if (!nodes.has(id)) nodes.set(id, element(id))
    return nodes.get(id)
  }
  function element(id) {
    return {
      id, value: '', dataset: {}, events: {}, innerHTML: '',
      querySelector: selector => el(selector.slice(1)),
      addEventListener(name, handler) { this.events[name] = handler },
      removeEventListener(name) { delete this.events[name] },
      replaceChildren() { this.innerHTML = '' },
      scrollIntoView() { this.scrolled = true },
      showModal() { this.open = true }, close() { this.open = false }
    }
  }
  const document = {
    readyState: 'loading', addEventListener() {},
    createElement: tag => ({...element(''), tagName:tag, append(child) { this.child = child }}),
    body: { append: dialog => nodes.set(dialog.id, dialog) },
    getElementById: id => id.endsWith('-dialog') ? nodes.get(id) : el(id),
    querySelector: selector => selector === '#favorites-page [data-stars-list]' ? el('stars') : null
  }
  const i18n = { DICT_EN, toTraditional, isEn: () => lang === 'en', getLang: () => lang }
  let data = { enrollmentYear: 2026, registrations: {}, US: { records: {} } }
  const window = { GPAwayTermPlanner: planner, GPAwayI18n: i18n, GPAwayPlannerBridge: {
    getData: () => data,
    updateData(change) {
      const next = structuredClone(data)
      change(next)
      data = next
      window.GPAwayKeanwiseCatalog.syncPlannedButtons()
      return true
    },
    showToast(text) { window.notice = i18n.translateText(text) }
  } }
  const fetch = async url => {
    const q = new URL(url, 'https://example.invalid').searchParams
    const terms = [spring, fall].map(s => ({code: s.termCode, label: s.termLabel}))
    const rows = sections.filter(s => s.termCode === q.get('term'))
    const payload = q.get('mode') === 'meta' ? {terms, defaultTerm: spring.termCode}
      : {sections: rows, totalItems: rows.length, totalPages: 2}
    const result = respond ? respond(q, payload) : payload
    return {ok: result.ok !== false, json: async () => ({ok: true, ...result})}
  }
  const context = vm.createContext({window, document, fetch, AbortSignal, AbortController, URLSearchParams, clearTimeout, setTimeout})
  vm.runInContext(read('site-i18n').replace('window.GPAwayI18n.translateText = translateText;',
    '$& window.GPAwayI18n.visit = translateTextNode; window.GPAwayI18n.attrs = translateAttrs;'), context)
  vm.runInContext(read('keanwise-catalog'), context)
  function label(scope, text, attrs = {}, external = false) {
    const control = {
      nodeType: 1, tagName: 'SPAN', matches: () => false,
      closest: selectors => selectors.split(/,\s*/).includes('#' + scope) || (external && selectors === '[data-i18n-skip]') ? control : null,
      getAttribute: key => attrs[key], setAttribute: (key, value) => { attrs[key] = value }
    }
    const node = {nodeType: 3, nodeValue: text, parentElement: control}
    i18n.visit(node)
    i18n.attrs(control)
    return node.nodeValue
  }
  function click(id, key, value, index = 0) {
    const selector = '[data-kw-' + key + ']'
    const prop = ('kw-' + key).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())
    const dataset = {[prop]: value}
    const isRow = id === 'kw-results' || id === 'stars'
    if (isRow || key === 'detail-add') {
      const html = el(isRow ? id : 'kw-detail-actions').innerHTML
      const tags = html.match(isRow ? /<tr [^>]*>/g : /<button [^>]*>/g) || []
      const attr = isRow ? 'data-kw-detail' : 'data-kw-detail-add'
      const tag = tags.filter(t => t.includes(attr + '="' + value + '"'))[index]
      assert.ok(tag, id + ' contains ' + value)
      for (const [,name,raw] of tag.matchAll(/data-kw-(\w+)="([^"]*)"/g)) {
        dataset['kw' + name[0].toUpperCase() + name.slice(1)] = raw
      }
    }
    const target = {dataset, closest: s => s === selector || (isRow && s === 'tr[data-kw-detail]') ? target : null}
    el(id).events.click({target, preventDefault() {}, stopPropagation() {}})
  }
  return {catalog: window.GPAwayKeanwiseCatalog, el, label, click, window, data: () => data}
}

test('from Calendar, an unavailable term cannot show or search another semester until explicitly switched',async()=>{
  const requests=[]
  const {catalog,el,window}=fixture('en',[spring,fall],(q,payload)=>{
    if(q.get('mode')==='search')requests.push(q.get('term'))
    return payload
  })
  let term='2027SPW'
  window.__gpawayPlanningTerm=()=>term
  window.__gpawaySelectPlanningTerm=code=>{term=code}
  await catalog.render()
  assert.match(el('kw-results').innerHTML,/demo-1/)
  term='2026FA'
  await catalog.render()
  assert.doesNotMatch(el('kw-results').innerHTML,/demo-1|demo-2/)
  assert.equal(displayedOption(el('kw-term-select')).value,'2026FA')
  assert.match(el('kw-status-bar').innerHTML,/公开目录中暂时没有该学期/)
  await catalog.render()
  assert.deepEqual(requests,['2027SPW'])
  const select=el('kw-term-select')
  select.value='2026FAW'
  select.events.change()
  await tick()
  assert.equal(term,'2026FAW')
  assert.deepEqual(requests,['2027SPW','2026FAW'])
  assert.match(el('kw-results').innerHTML,/demo-2/)
})

const optionsOf = select => Array.from(select.innerHTML.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/g),
  ([, attrs, text]) => ({attrs, text, value:attrs.match(/value="([^"]*)"/)[1]}))
function displayedOption(select) {
  const options = optionsOf(select)
  return options.find(o => /\bselected\b/.test(o.attrs)) || options[0]
}

test('课号和班级初始及禁用时留空，三语读屏保留字段名称', async()=>{
  for(const [lang, course, section] of [['zh','课程编号','班级'],['zh-Hant','課程編號','班級'],['en','Course no.','Section']]){
    const {catalog, el, label}=fixture(lang)
    const ready=catalog.render()
    assert.match(el('kw-term-select').innerHTML,/加载中/)
    assert.match(el('kw-status-bar').innerHTML,/kw-spinner/)
    for(const [key,name] of [['course',course],['section',section]]){
      const id='kw-'+key+'-select'
      const select=el(id)
      assert.equal(select.disabled,true)
      assert.equal(displayedOption(select).text,'')
      const tag=el('keanwise-page').innerHTML.match(/<select\b[^>]*>/g).find(t=>t.includes('id="'+id+'"'))
      const field=tag.match(/aria-label="([^"]+)"/)[1]
      const attrs={'aria-label':field}
      label('keanwise-page','',attrs)
      assert.equal(attrs['aria-label'],name)
    }
    await ready
    for (const key of ['course','section']) assert.equal(displayedOption(el('kw-'+key+'-select')).text,'')
  }
})

test('课号与班级启用后能清除筛选，重置后禁用留空，加载失败和重试保留原选项',async()=>{
  const requests=[]
  let fail=true
  const {catalog,el}=fixture('en',[spring],(q,payload)=>{
    if(q.get('mode')==='meta')return {...payload,subjects:[{code:'DEMO',name:'Example'}]}
    requests.push(Object.fromEntries(q))
    if(q.get('courseNumber')==='2830' && q.get('sectionNumber')==='W03' && fail){
      fail=false
      return {ok:false,error:'Catalog temporarily unavailable'}
    }
    return {...payload,cascade:{courses:[{number:'2830'},{number:'2940'}],sections:['W03','W05'],
      sectionsByCourse:{2830:['W03'],2940:['W05']}}}
  })
  const subject=el('kw-subject-select'), number=el('kw-course-select'), section=el('kw-section-select')
  const select=(control,value)=>{control.value=value;control.events.change()}
  const selected=()=>[number,section].map(s=>displayedOption(s).value)
  const captions=()=>[number,section].map(s=>displayedOption(s).text)
  await catalog.render()
  select(subject,'DEMO')
  assert.deepEqual(selected(),['',''])
  await tick()
  assert.deepEqual(selected(),['',''])
  assert.deepEqual(captions(),['全部编号','全部班级'])
  assert.deepEqual(optionsOf(number).map(o=>o.value),['','2830','2940'])
  assert.deepEqual(optionsOf(section).map(o=>o.value),['','W03','W05'])
  for(const control of [number,section]){
    assert.equal(control.disabled,false)
    const blank=optionsOf(control)[0]
    assert.doesNotMatch(blank.attrs,/disabled|hidden/)
  }
  select(section,'W05')
  await tick()
  assert.deepEqual(selected(),['','W05'])
  assert.equal(requests.at(-1).courseNumber,undefined)
  select(number,'2830')
  await tick()
  assert.deepEqual(selected(),['2830',''])
  assert.deepEqual(optionsOf(section).map(o=>o.value),['','W03'])
  select(section,'W03')
  assert.match(el('kw-status-bar').innerHTML,/kw-spinner/)
  await tick()
  assert.match(el('kw-status-bar').innerHTML,/role="alert".*Catalog temporarily unavailable/)
  assert.match(el('kw-results').innerHTML,/重试/)
  assert.deepEqual(captions(),['2830','W03'])
  el('kw-filter-form').events.submit({preventDefault(){}})
  await tick()
  assert.deepEqual(requests.at(-1),requests.at(-2))
  assert.deepEqual(captions(),['2830','W03'])
  assert.doesNotMatch(el('kw-status-bar').innerHTML,/alert|kw-spinner/)
  select(section,'')
  await tick()
  assert.deepEqual(selected(),['2830',''])
  assert.equal(requests.at(-1).courseNumber,'2830')
  assert.equal(requests.at(-1).sectionNumber,undefined)
  select(number,'')
  await tick()
  assert.deepEqual(selected(),['',''])
  assert.deepEqual(captions(),['全部编号','全部班级'])
  assert.equal(requests.at(-1).subject,'DEMO')
  assert.equal(requests.at(-1).courseNumber,undefined)
  select(number,'2830')
  await tick()
  el('kw-reset-filters').events.click()
  assert.deepEqual(captions(),['',''])
  assert.ok(number.disabled && section.disabled)
  await tick()
  assert.deepEqual(captions(),['',''])
  assert.equal(requests.at(-1).sectionNumber,undefined)
  assert.equal(requests.at(-1).courseNumber,undefined)
  select(subject,'DEMO')
  await tick()
  select(number,'2940')
  await tick()
  catalog.reset()
  assert.deepEqual(captions(),['',''])
  assert.ok(number.disabled && section.disabled)
})

test('目录只在支持 selectedcontent 时收起长文本，保留原生选项和外部名称', async () => {
  const {catalog, window, el} = fixture('en')
  const controls = ['term', 'subject', 'course', 'section', 'instructor', 'seat'].map(key => el('kw-' + key + '-select'))
  for (const select of controls) {
    select.selectedOptions = [{hasAttribute: attr => attr === 'data-i18n-skip' && select === controls[0]}]
    select.prepend = button => {
      assert.ok(!select.button, 'must not append duplicate buttons')
      select.button = button
    }
    select.querySelector = tag => tag === 'selectedcontent' && select.button?.child
  }
  window.CSS = {supports: (prop, value) => prop === 'appearance' && value === 'base-select'}
  await catalog.render()
  assert.ok(controls.every(select => !select.button))
  const options = controls.map(select => select.innerHTML)
  window.HTMLSelectedContentElement = class {}
  await catalog.render()
  assert.deepEqual(controls.map(select => select.innerHTML), options)
  for (const select of controls) {
    assert.equal(select.button.tagName, 'button')
    assert.equal(select.button.type, 'button')
    assert.equal(select.button.child.tagName, 'selectedcontent')
    assert.equal('i18nSkip' in select.button.dataset, select === controls[0])
  }
})

for (const [lang, add, unstar, teacher, page, closeLabel, heading, noDescription] of [
  ['zh', '加入课表', '取消收藏', '教师', '第 2 / 2 页', '关闭课程详情', '课程简介', '暂无课程简介。'],
  ['zh-Hant', '加入課表', '取消收藏', '教師', '第 2 / 2 頁', '關閉課程詳情', '課程簡介', '目前沒有課程簡介。'],
  ['en', 'Add to schedule', 'Remove from favorites', 'Instructor', 'Page 2 of 2', 'Close course details', 'Course description', 'No course description available.']
]) {
  test(lang + ' 目录翻页、切换学期、从收藏回到详情和取消收藏时保留外部原文与控件含义', async () => {
    const {catalog, label, click, el, data} = fixture(lang)
    const dialog = 'kw-section-detail-dialog'
    const html = id => el(id).innerHTML
    const detail = raw => label(dialog, raw)
    await catalog.render()
    assert.match(html('kw-results'), /class="kw-group-title" data-i18n-skip>课程简介</)
    assert.match(html('kw-results'), /data-label="教师"[^>]*><span data-i18n-skip>教师</)
    assert.equal(label('keanwise-page', spring.faculty[0], {}, true), '教师')
    click('kw-results', 'star-sec', spring.sectionId)
    assert.equal(data().kwStarredSections.length, 1)
    click('kw-pagination', 'page', '2')
    assert.ok(el('keanwise-page').scrolled)
    await tick()
    assert.equal(label('keanwise-page', html('kw-pagination').match(/class="kw-page-info">([^<]+)/)[1]), page)
    await catalog.render(fall.termCode)
    await tick()
    click('kw-results', 'detail', fall.sectionId)
    assert.match(html('kw-detail-body'),/<section class="kw-requisites" data-i18n-skip aria-live="polite"><\/section>/)
    assert.equal(detail(html('kw-detail-body').match(/class="kw-detail-desc">([^<]+)/)[1]), noDescription)
    click(dialog, 'detail-close', '')
    catalog.renderFavoritesInto(el('stars'))
    const attrs = {'aria-label': html('stars').match(/aria-label="([^"]+)"/)[1], 'data-label': '教师'}
    label('favorites-page', '', attrs)
    assert.deepEqual(attrs, {'aria-label': unstar, 'data-label': teacher})
    click('stars', 'detail', spring.sectionId)
    assert.match(html(dialog), /id="kw-detail-title" data-i18n-skip/)
    assert.equal(el('kw-detail-title').textContent, spring.title)
    assert.equal(detail(html('kw-detail-actions').match(/data-kw-detail-add="[^"]+">([^<]+)/)[1]), add)
    assert.equal(detail(html('kw-detail-body').match(/<h3>([^<]+)/)[1]), heading)
    assert.match(html('kw-detail-body'), /class="kw-detail-desc" data-i18n-skip>加入课表</)
    assert.equal(label(dialog, spring.description, {}, true), spring.description)
    const close = {'aria-label': html(dialog).match(/aria-label="([^"]+)"/)[1]}
    label(dialog, '', close)
    assert.equal(close['aria-label'], closeLabel)
    click(dialog, 'detail-close', '')
    click('stars', 'star-sec', spring.sectionId)
    assert.equal(data().kwStarredSections.length, 0)
    assert.match(html('stars'), /kw-empty/)
    await catalog.render(spring.termCode)
    await tick()
    assert.match(html('kw-results'), /aria-pressed="false"/)
  })
}

test('目录用词不覆盖其他页面，英文确认及缓存提示保留班级、学分和重试时间', () => {
  const {label, window} = fixture('en')
  assert.equal(label('keanwise-page', '课程'), 'Course')
  assert.equal(label('courses-page', '课程'), 'Courses')
  assert.equal(label('other-page', '加入'), '加入')
  assert.equal(label('kw-plan-confirm-dialog', '已选择 DEMO 2830 的其他班级'), 'You already selected another section of DEMO 2830')
  assert.equal(label('kw-plan-confirm-dialog', '（超过 19 学分上限），需要 Advisor 批准。'), ', above the 19-credit limit. Advisor approval is required.')
  assert.match(label('keanwise-page', 'KeanWISE 正在冷却退避中，请约 18 秒后再试，已回退显示上次缓存结果。'), /18 s.*cached/)
  assert.equal(window.GPAwayI18n.translateText('已取消收藏 DEMO*2830*W03'), 'Removed DEMO*2830*W03 from favorites')
  for (const text of ['已加入（点击移出）', '已注册，关联此班级', '选择此班级', '加载中', '共 2 条',
    '缓存数据 · 更新于 03-02 18:30', '已满 / 候补', '仅看有空位', '关键词、标题、课程',
    '当前筛选条件下没有匹配的课程，可点击「重置」查看全部。']) {
    assert.doesNotMatch(label('keanwise-page', text), /[\u3400-\u9fff]/, text)
  }
})

test('加课失败按真实档案提示范围，只有空档案建议用本学期的插件数据推算', async () => {
  for (const [lang, range, missing, settings] of [
    ['zh', /2027 年秋季至 2031 年夏季/, /缺少入学年份/, /设置 → 学期设置/],
    ['zh-Hant', /2027 年秋季至 2031 年夏季/, /缺少入學年份/, /設定 → 學期設定/],
    ['en', /Fall 2027 through Summer 2031/, /entry year/, /Settings → Semester Settings/]
  ]) {
    const {catalog, click, data, window} = fixture(lang)
    await catalog.render()
    function rejected() {
      const before = structuredClone(data())
      window.notice = ''
      click('kw-results', 'add', spring.sectionId)
      const message = planner.termResolutionMessage(data(), spring.termCode)
      assert.throws(() => planner.registerSection(data(), spring), {message})
      assert.equal(window.notice, window.GPAwayI18n.translateText(message))
      assert.deepEqual(data(), before)
      return window.notice
    }
    data().enrollmentYear = 2027
    assert.match(rejected(), range)
    data().currentTerm = '1-春季'
    assert.match(rejected(), range)
    data().enrollmentYear = 0
    assert.doesNotMatch(rejected(), /KeanWISE|Settings|设置|設定|0 年秋季/)
    delete data().enrollmentYear
    const empty = rejected()
    assert.match(empty, settings)
    assert.match(empty, /KeanWISE/)
    for (const history of [
      {registrations:{'0-秋季':['MATH 1010']}}, {US:{records:{eng:{grade:'A'}}}},
      {China:{records:{pe1:{grade:'B'}}}}, {termPlans:{'2026FAW':{termCode:'2026FAW',gpawayTermKey:'0-秋季'}}}
    ]) {
      Object.assign(data(), history)
      const notice = rejected()
      assert.match(notice, missing)
      assert.doesNotMatch(notice, /KeanWISE|Settings|设置|設定/)
      delete data()[Object.keys(history)[0]]
    }
  }
})

test('The Matins grade import shortcut opens Course Sync for the same active account only',()=>{
  const src=read('core-app')
  const body=src.slice(src.indexOf('function openMatinsDestination('),src.indexOf('function registrationTermLabel('))
  const window={__gpawayActiveAccount:{keyId:'demo'}},log=[]
  const open=vm.runInNewContext(body+'\nopenMatinsDestination',{
    window,page:'analysis',openPage:p=>log.push(p),
    document:{querySelector:s=>({click:()=>log.push(s)})}
  })
  const card={type:'site_navigation',target:'settings',section:'sync'}
  open(card,'stale')
  assert.deepEqual(log,[])
  open(card,'demo')
  assert.deepEqual(log,['settings','[data-settings-open="sync"]'])
  log.length=0
  open({...card,section:'another'},'demo')
  assert.deepEqual(log,['settings'])
})

test('Matins links only direct users to Semester Settings when a relative request needs a current semester', () => {
  const src = read('core-app')
  const body = src.slice(src.indexOf('function openMatinsDestination('), src.indexOf('function registrationTermLabel('))
  const {window, data} = fixture('en')
  window.__gpawayActiveAccount = {keyId:'demo'}
  const selected = []
  const open = vm.runInNewContext(body + '\nopenMatinsDestination', {
    window, data:data(), page:'analysis', browsingTerm:'', Core:{currentTermKey:d=>d.currentTerm},
    Retakes:{terms:['0-秋季','0-冬季','0-春季','3-春季','3-夏季']},
    announce:window.GPAwayPlannerBridge.showToast, selectPlanningTerm:key=>selected.push(key), openPage(){}
  })
  const go = term => open({type:'site_navigation',target:'calendar',term},'demo')
  for (const term of ['current','next']) {
    window.notice = ''
    go(term)
    assert.match(window.notice, /Settings → Semester Settings/)
  }
  go('2026SPW')
  assert.match(window.notice, /Fall 2026 through Summer 2030/)
  data().currentTerm = '3-春季'
  go('next')
  assert.match(window.notice, /Fall 2026 through Summer 2030/)
  delete data().enrollmentYear
  go('next')
  assert.match(window.notice, /no later spring or fall semester/)
  go('unknown')
  assert.match(window.notice, /Unrecognized semester/)
  assert.deepEqual(selected, [])
  data().currentTerm = '0-秋季'
  go('next')
  assert.deepEqual(selected, ['0-春季'])
})

test('两个学期复用上游 ID 时，收藏详情、加课、移除与取消收藏都只作用于目标行', async () => {
  const autumn = {...fall, sectionId: spring.sectionId, courseCode: 'DEMO 3930', number: '3930', sectionName: 'DEMO*3930*W03'}
  const {catalog, click, el, data} = fixture('en', [spring, autumn])
  // Both semesters are still planned in this fixture.
  Object.assign(data(),{enrollmentYear:2025,currentTerm:'0-春季'})
  const plan = term => planner.getActivePlan(data(), term)?.sections.map(s => s.courseCode) || []
  await catalog.render()
  click('kw-results', 'star-sec', spring.sectionId)
  await catalog.render(autumn.termCode)
  await tick()
  click('kw-results', 'star-sec', autumn.sectionId)
  click('kw-results', 'add', autumn.sectionId)
  catalog.renderFavoritesInto(el('stars'))
  assert.deepEqual(data().kwStarredSections.map(s => s.termCode), [autumn.termCode, spring.termCode])
  click('stars', 'detail', spring.sectionId, 1)
  assert.equal(el('kw-detail-kicker').textContent, 'DEMO*2830*W03 · Spring 2027')
  click('kw-section-detail-dialog', 'detail-add', spring.sectionId)
  assert.deepEqual(plan(spring.termCode), [spring.courseCode])
  assert.deepEqual(plan(autumn.termCode), [autumn.courseCode])
  click('stars', 'add', spring.sectionId, 1)
  assert.deepEqual(plan(spring.termCode), [])
  assert.deepEqual(plan(autumn.termCode), [autumn.courseCode])
  assert.deepEqual(data().registrations['1-秋季'], [autumn.courseCode])
  click('stars', 'star-sec', spring.sectionId, 1)
  assert.deepEqual(data().kwStarredSections.map(s => s.termCode), [autumn.termCode])
  click('kw-results', 'add', autumn.sectionId)
  assert.deepEqual(plan(autumn.termCode), [])
})

test('跨学期复用同一课号、班号和 ID 时只根据点击学期打开与取消收藏', async () => {
  const autumn = {...fall, sectionId: spring.sectionId}
  const {catalog, click, el, data} = fixture('zh', [spring, autumn])
  await catalog.render()
  click('kw-results', 'star-sec', spring.sectionId)
  await catalog.render(autumn.termCode)
  await tick()
  click('kw-results', 'star-sec', autumn.sectionId)
  catalog.renderFavoritesInto(el('stars'))
  click('stars', 'detail', spring.sectionId, 1)
  assert.equal(el('kw-detail-kicker').textContent, 'DEMO*2830*W03 · Spring 2027')
  click('kw-section-detail-dialog', 'detail-close', '')
  click('stars', 'star-sec', spring.sectionId, 1)
  assert.deepEqual(data().kwStarredSections.map(s => s.termCode), [autumn.termCode])
})

test('同名课程和同课不同班独立收藏，移除一个班级不误删其他班级的登记', async () => {
  const other = {...spring, sectionId:'demo-3', sectionNumber:'W04', sectionName:'DEMO*2830*W04'}
  const namesake = {...spring, sectionId:'demo-4', number:'2940', courseCode:'DEMO 2940', sectionName:'DEMO*2940*W03'}
  const {catalog, click, el, data} = fixture('zh-Hant', [spring, other, namesake])
  data().currentTerm='0-秋季'
  const plan = () => planner.getActivePlan(data(), spring.termCode).sections.map(s => s.sectionName)
  await catalog.render()
  for (const s of [spring, other, namesake]) click('kw-results', 'star-sec', s.sectionId)
  click('kw-results', 'add', spring.sectionId)
  click('kw-results', 'add', other.sectionId)
  assert.equal(el('kw-plan-confirm-dialog').open, true)
  click('kw-plan-confirm-dialog', 'choice', 'keep')
  await tick()
  click('stars', 'add', namesake.sectionId)
  assert.deepEqual(plan(), [spring.sectionName, other.sectionName, namesake.sectionName])
  click('stars', 'star-sec', other.sectionId)
  assert.deepEqual(data().kwStarredSections.map(s => s.sectionName), [namesake.sectionName, spring.sectionName])
  click('kw-results', 'add', other.sectionId)
  assert.deepEqual(plan(), [spring.sectionName, namesake.sectionName])
  assert.deepEqual(data().registrations['0-春季'], [spring.courseCode, namesake.courseCode])
  click('stars', 'add', spring.sectionId)
  assert.deepEqual(plan(), [namesake.sectionName])
  assert.deepEqual(data().registrations['0-春季'], [namesake.courseCode])
})

const alternative = {...spring, sectionId:'demo-4', sectionNumber:'W04', sectionName:'DEMO*2830*W04'}
const springKey = '0-春季'

test('课程分组标题不重复已选计数，折叠后仍保留班级高亮和操作', async () => {
  const {catalog, click, el, data, label} = fixture('en', [spring, alternative])
  data().currentTerm = '0-秋季'
  const results = el('kw-results')
  await catalog.render()
  click('kw-results', 'add', spring.sectionId)
  const html = results.innerHTML
  assert.equal(html.match(/<details\b/g).length, 1)
  const summary = html.match(/<summary\b[^>]*>([\s\S]+?)<\/summary>/)[1]
  assert.match(summary, /DEMO 2830[\s\S]*课程简介/)
  assert.doesNotMatch(summary, /kw-tag-planned|已选\s*\d+|\d+\s+selected/i)
  assert.equal(html.match(/kw-row-clickable is-planned/g).length, 1)
  assert.match(html, /is-planned" data-kw-detail="demo-1"/)
  const added = html.match(/is-added kw-add-btn" data-kw-add="demo-1" data-kw-status="planned">\s*([^<]+)</)[1]
  assert.equal(label('keanwise-page', added.trim()), 'Added')
  assert.match(html, /data-kw-add="demo-4" data-kw-status="alternate"/)
  const group = {parentElement: {dataset: {courseCode: spring.courseCode}, open: false}}
  results.events.click({target: {closest: s => s === '.kw-course-group > summary' ? group : null}})
  await new Promise(resolve => setTimeout(resolve, 0))
  catalog.syncPlannedButtons()
  assert.doesNotMatch(results.innerHTML.match(/<details\b[^>]*>/)[0], /\bopen\b/)
  assert.match(results.innerHTML, /is-planned" data-kw-detail="demo-1"/)
  assert.deepEqual(data().registrations[springKey], [spring.courseCode])
})

for (const [lang, label] of [['zh','注册课程'],['zh-Hant','註冊課程'],['en','Registered Courses']]) {
  test(lang + ' 在读、已修班级不能从目录、收藏或详情中移除或替换',async()=>{
    for (const record of [{status:1},{status:2,grade:'A'}]) {
      const {catalog,click,el,data,window}=fixture(lang,[spring,alternative])
      data().currentTerm=springKey
      planner.registerSection(data(),{...spring,sectionId:'imported-id',pluginRegistered:true})
      data().US.records[spring.courseCode]={...record,syncTerm:springKey}
      await catalog.render()
      for (const sec of [spring,alternative]) click('kw-results','star-sec',sec.sectionId)
      catalog.renderFavoritesInto(el('stars'))
      const before=structuredClone(data())
      const visits=[]
      window.__gpawaySelectPlanningTerm=term=>visits.push(term)
      window.__gpawayNavigateCourses=(system,view)=>visits.push(system,view)
      for(const list of ['kw-results','stars']){
        const html=el(list).innerHTML
        assert.doesNotMatch(html,/data-kw-add=/)
        assert.ok(html.includes(label))
        for(const sec of [spring,alternative]){
          // A stale add button may still send an event after the status changed.
          click(list,'add',sec.sectionId)
          assert.ok(window.notice.includes(label))
          assert.ok(!el('kw-plan-confirm-dialog').open)
          click(list,'detail',sec.sectionId)
          const actions=el('kw-detail-actions').innerHTML
          assert.doesNotMatch(actions,/data-kw-detail-add=/)
          assert.ok(actions.includes(label))
          const term=actions.match(/data-kw-manage-term="([^"]+)"/)[1]
          click('kw-section-detail-dialog','manage-term',term)
          assert.deepEqual(visits.splice(0),[spring.termCode,'US','registered'])
          assert.equal(el('kw-section-detail-dialog').open,false)
        }
      }
      await catalog.chooseSection(alternative)
      assert.deepEqual(data(),before)
    }
  })
}

test('已打开的详情与换班确认不能删除刚开始修读或已出分的班级',async()=>{
  const {catalog,click,el,data}=fixture('zh',[spring,alternative])
  data().currentTerm='0-秋季'
  planner.registerSection(data(),spring)
  await catalog.render()
  click('kw-results','detail',spring.sectionId)
  data().currentTerm=springKey
  data().US.records[spring.courseCode]={status:1}
  click('kw-section-detail-dialog','detail-add',spring.sectionId)
  assert.equal(planner.getActivePlan(data(),spring.termCode).sections.length,1)
  data().currentTerm='0-秋季'
  delete data().US.records[spring.courseCode]
  click('kw-results','add',alternative.sectionId)
  assert.equal(el('kw-plan-confirm-dialog').open,true)
  data().US.records[spring.courseCode]={status:2,grade:'B+'}
  const before=structuredClone(data())
  click('kw-plan-confirm-dialog','choice','replace')
  await tick()
  assert.deepEqual(data(),before)
})

test('计划中仍可替换和移出，已有登记可补班且不改成绩',async()=>{
  const {catalog,click,el,data}=fixture('zh',[spring,alternative])
  data().currentTerm='0-秋季'
  await catalog.render()
  click('kw-results','add',spring.sectionId)
  click('kw-results','add',alternative.sectionId)
  click('kw-plan-confirm-dialog','choice','replace')
  await tick()
  const sections=()=>planner.getActivePlan(data(),spring.termCode).sections
  assert.deepEqual(sections().map(s=>s.sectionNumber),['W04'])
  click('kw-results','detail',alternative.sectionId)
  click('kw-section-detail-dialog','detail-add',alternative.sectionId)
  assert.equal(sections().length,0)
  data().registrations[springKey]=[spring.courseCode]
  data().US.records[spring.courseCode]={status:2,grade:'A'}
  catalog.syncPlannedButtons()
  assert.match(el('kw-results').innerHTML,/data-kw-add="demo-1"/)
  click('kw-results','add',spring.sectionId)
  assert.deepEqual(sections().map(s=>s.sectionNumber),['W03'])
  assert.equal(data().US.records[spring.courseCode].grade,'A')
  assert.deepEqual(data().registrations[springKey],[spring.courseCode])
})

test('换班和保留两个班都不会让当前学期的 Timeline 计划变成在读',async()=>{
  for(const choice of ['keep','replace']){
    const {catalog,click,data}=fixture('zh',[spring,alternative])
    data().currentTerm=springKey
    planner.registerSection(data(),{...spring,pluginRegistered:false})
    data().US.records[spring.courseCode]={status:0,syncTerm:springKey}
    await catalog.render()
    click('kw-results','add',alternative.sectionId)
    click('kw-plan-confirm-dialog','choice',choice)
    await tick()
    const sections=planner.getActivePlan(data(),spring.termCode).sections
    assert.equal(sections.length,choice==='keep'?2:1)
    assert.ok(sections.every(s=>planner.canRemovePlannedSection(data(),s)))
    click('kw-results','add',alternative.sectionId)
    assert.equal(planner.getActivePlan(data(),spring.termCode).sections.length,sections.length-1)
  }
})

test('同课有在读班时，保留同校区或另一校区的原班和登记',async()=>{
  const third={...spring,sectionId:'demo-5',sectionNumber:'W05',sectionName:'DEMO*2830*W05'}
  for(const campus of ['2027SPW','2027SP']){
    const {catalog,click,el,data}=fixture('zh',[spring,alternative,third])
    data().currentTerm=springKey
    data().US.records[spring.courseCode]={status:0,syncTerm:springKey}
    planner.registerSection(data(),{...spring,pluginRegistered:false})
    planner.registerSection(data(),{...alternative,pluginRegistered:true,termCode:campus})
    await catalog.render()
    const before=structuredClone(data())
    assert.doesNotMatch(el('kw-results').innerHTML,/data-kw-add=/)
    for(const sec of [spring,alternative,third]) click('kw-results','add',sec.sectionId)
    assert.ok(!el('kw-plan-confirm-dialog').open)
    assert.deepEqual(data(),before)
  }
})

test('写入时重新核对移除与换班权限，不提示移除成功',async()=>{
  for(const action of ['remove','replace']){
    const {catalog,click,window,data}=fixture('en',[spring,alternative])
    data().currentTerm='0-秋季'
    planner.registerSection(data(),spring)
    await catalog.render()
    const bridge=window.GPAwayPlannerBridge
    const update=bridge.updateData
    bridge.updateData=change=>update(next=>{
      next.currentTerm=springKey
      change(next)
    })
    if(action==='remove')click('kw-results','add',spring.sectionId)
    else{
      click('kw-results','add',alternative.sectionId)
      click('kw-plan-confirm-dialog','choice','replace')
      await tick()
    }
    assert.match(window.notice,/Registered Courses/)
    assert.deepEqual(planner.getActivePlan(data(),spring.termCode).sections.map(s=>s.sectionId),[spring.sectionId])
  }
})

test('同一学期 ID 与班号互相矛盾时不覆盖收藏或登记，重置账号时关闭旧详情', async () => {
  const changed = {...spring, sectionNumber:'W05', sectionName:'DEMO*2830*W05'}
  const {catalog, click, el, data, window} = fixture('en', [spring, changed])
  await catalog.render()
  click('kw-results', 'star-sec', spring.sectionId)
  click('kw-results', 'add', spring.sectionId)
  const original = data()
  click('kw-results', 'star-sec', changed.sectionId, 1)
  assert.equal(window.notice, 'Check the course and section details.')
  click('kw-results', 'add', changed.sectionId, 1)
  assert.equal(data(), original)
  click('stars', 'detail', spring.sectionId)
  assert.equal(el('kw-section-detail-dialog').open, true)
  catalog.reset()
  assert.equal(el('kw-section-detail-dialog').open, false)
})

test('a section description stays separate from pending or failed prerequisite checks and renders as text',async()=>{
  const external = 'First topic <strong>and</strong> second topic & analysis'
  const {catalog, click, el} = fixture('en',[{...spring,description:external}])
  await catalog.render()
  click('kw-results','detail',spring.sectionId)
  const body=el('kw-detail-body').innerHTML
  assert.match(body,/<section class="kw-requisites"[^>]*><\/section>\s*<div class="kw-detail-only-desc">/)
  assert.match(body,/data-i18n-skip>First topic &lt;strong&gt;and&lt;\/strong&gt; second topic &amp; analysis<\/p>/)
  await tick()
  assert.equal(el('kw-detail-body').innerHTML,body)
})
