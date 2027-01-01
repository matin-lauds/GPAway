'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const GPAwayI18n = require('../assets/i18n-zh-hant.js')
const read = name => fs.readFileSync('assets/' + name, 'utf8')
const popup = read('plugin-ui/popup.js')

test('the embedded popup loads the script version shipped with the manifest',()=>{
  const manifest = JSON.parse(read('plugin/manifest.json'))
  const version = read('plugin-ui/popup.html').match(/src="\/assets\/plugin-ui\/popup\.js\?v=(\d+\.\d+\.\d+)-\d+"/)?.[1]
  assert.equal(version,manifest.version)
  assert.match(read('plugin/popup.js'),/frame\.src = uiOrigin \+ '\/assets\/plugin-ui\/popup\.html#'/)
})

const locales = [
  ['zh-CN', 'zh', 'zh_CN', '2026 秋季学期'],
  ['zh-TW', 'zh-Hant', 'zh_TW', '2026 秋季學期'],
  ['en-US', 'en', 'en', '2026 Fall']
]

test('extension, frame and early update notice use the installed locale before sign-in', () => {
  for (const [language, lang, locale] of locales) {
    const title = JSON.parse(read('plugin/_locales/' + locale + '/messages.json')).extensionName.message
    const frame = {}
    const document = { documentElement: {}, body: {}, getElementById: () => frame }
    vm.runInNewContext(read('plugin/popup.js'), {
      document, chrome: { i18n: { getUILanguage: () => language } },
      window: { addEventListener() {} }, location: { origin: 'chrome-extension://fixture' }
    })
    assert.equal(document.title, title)
    assert.equal(frame.title, title)
    assert.equal(document.documentElement.lang, lang)

    // 没有有效扩展来源时，弹窗会在账号查询前结束。更新提示也应使用浏览器语言。
    const notice = { documentElement: {}, body: {} }
    vm.runInNewContext(popup, { document: notice, window: { GPAwayI18n }, navigator: { language }, location: { hash: '' } })
    assert.equal(notice.title, title)
    assert.equal(notice.documentElement.lang, lang)
    assert.match(notice.body.textContent, lang === 'en' ? /Download/ : lang === 'zh' ? /重新下载/ : /重新下載/)
  }
})

test('course headings follow the site language without changing the sync term or course identifier', () => {
  // 只加载真实弹窗的语言函数，避免测试发起跨窗口的账号与课程请求。
  const end = popup.indexOf('let extensionOrigin')
  assert.ok(end > 0)
  const labels = vm.runInNewContext(popup.slice(0, end) + 'return { tr, termLabel, keanwiseTermLabel, applyLanguage } })()', {
    document: { documentElement: {} }, window: { GPAwayI18n }, navigator: { language: 'en' }
  })
  const course = Object.freeze({ code:'CPS 1032', term:'2026 Fall' })
  for (const [,lang,,heading] of locales) {
    labels.applyLanguage(lang)
    assert.equal(labels.termLabel(course.term), heading)
    assert.equal(labels.keanwiseTermLabel({...course,termCode:'2026FAW'}),'Fall 2026 Wenzhou')
    assert.equal(labels.keanwiseTermLabel({...course,termLabel:'Fall 2026 – Wenzhou'}),'Fall 2026 Wenzhou')
    assert.equal(labels.keanwiseTermLabel({...course,termLabel:'Spring 2027 Wenzhou'}),'Fall 2026')
    assert.equal(labels.keanwiseTermLabel({...course,termCode:'2026FA',section:'W01'}),'Fall 2026')
    assert.equal(labels.keanwiseTermLabel({...course,termCode:'UNKNOWNW',title:'Wenzhou'}),'Fall 2026')
    assert.equal(labels.termLabel('2026 Special'), '2026 Special')
    assert.equal(course.term, '2026 Fall')
    assert.equal(labels.tr(course.code), course.code)
    const issue=labels.tr('同学期有多条同课号登记，请先在 GPAway 注册课程中核对。')
    assert.match(issue,lang==='en'?/Multiple registrations/:lang==='zh-Hant'?/多條同課號登記/:/多条同课号登记/)
  }
  assert.equal(labels.tr('导入完成 · 已实时同步 1 门课程至云端'), 'Synced 1 course to the cloud.')
  assert.equal(labels.tr('导入完成 · 已实时同步 2 门课程至云端'), 'Synced 2 courses to the cloud.')
  assert.match(labels.tr('当前页面的 1 门课程均已是最新状态，暂无新增或变更。'), /course .* up to date/)
})

test('KeanWISE headings and cross-campus rows keep the school term spelling in all three languages',()=>{
  const base={code:'MATH 2400',term:'2026 Fall',state:'REGISTERED_NOT_STARTED'}
  const courses=[
    {...base,termCode:'26/FAWZ',section:'W03'},
    {...base,termCode:'2026FA',section:'01'},
    {...base,code:'TEST 1100',term:'Fall 2026 Wenzhou'},
    {...base,code:'TEST 1101',term:'2026 Fall',section:'W01'},
    {...base,code:'TEST 1102',term:'2027 Summer',termCode:'2027S2W'}
  ].map(Object.freeze)
  const render=popup.slice(0,popup.indexOf('async function scanCurrentPage('))+
    'renderChecklist({mode:"US",courses});return extractedCourses})()'
  for(const [language] of locales){
    const headings=[],labels=[]
    const element=tag=>({tag,dataset:{},classList:{toggle(){}},addEventListener(){},querySelectorAll:()=>[],
      appendChild(child){
        if(child.className==='term-group-head')headings.push(child.textContent)
        if(child.tag==='strong')labels.push(child.textContent)
      }})
    const results=vm.runInNewContext(render,{
      courses,navigator:{language},window:{GPAwayI18n},location:{hash:'#chrome-extension://fixture'},
      document:{documentElement:{},getElementById:element,createElement:element},requestAnimationFrame(){}
    })
    assert.deepEqual(headings,['Fall 2026 Wenzhou','Fall 2026','Summer II 2027 Wenzhou'],language)
    assert.ok(labels.includes('MATH*2400*W03 · Fall 2026 Wenzhou'))
    assert.ok(labels.includes('MATH*2400*01 · Fall 2026'))
    assert.deepEqual(Array.from(results.filter(c=>c.code===base.code),c=>[c.term,c.termCode]),[
      ['2026 Fall','26/FAWZ'],['2026 Fall','2026FA']
    ])
  }
})

test('graded Timeline rows show grades and start checked while planned rows stay unchecked',()=>{
  const course={term:'2026 Fall',termCode:'2026FAW',section:'W01',state:'COMPLETED',source:'timeline'}
  const courses=[{...course,code:'TEST 2020',grade:'A'},{...course,code:'TEST 2021',grade:'B-'},
    {...course,code:'TEST 2022',grade:'',state:'PLANNED'}]
  // The first registration was cleared. The second was imported from Grades without a section.
  const previous={byTerm:{'2026 Fall|TEST 2021':{grade:'B-',status:2,hasSchedule:false,schedules:[]}}}
  const render=popup.slice(0,popup.indexOf('async function scanCurrentPage('))+
    'existingSummary=previous;renderChecklist({mode:"US",courses})})()'
  for(const [language,lang] of locales){
    const boxes=[],pills=[]
    const element=()=>({dataset:{},classList:{toggle(){}},addEventListener(){},querySelectorAll:()=>boxes,
      appendChild(child){
        if(child.type==='checkbox')boxes.push(child)
        if(child.className?.startsWith('state-pill '))pills.push(child.textContent)
      }})
    vm.runInNewContext(render,{
      courses,previous,navigator:{language},window:{GPAwayI18n},location:{hash:'#chrome-extension://fixture'},
      document:{documentElement:{},getElementById:element,createElement:element},requestAnimationFrame(){}
    })
    assert.deepEqual(boxes.map(box=>box.checked),[true,true,false],language)
    assert.deepEqual(pills,lang==='en'?['Grade A','Update · Grade B-','Planned']:
      lang==='zh-Hant'?['成績 A','更新 · 成績 B-','計劃中']:['成绩 A','更新 · 成绩 B-','计划中'])
  }
})
