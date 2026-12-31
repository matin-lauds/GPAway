'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const planner = require('../assets/term-planner-store')
const {toTraditional} = require('../assets/i18n-zh-hant')
const script = ['keanwise-prerequisites','keanwise-catalog']
  .map(file => fs.readFileSync('assets/'+file+'.js','utf8')).join('\n')
const tick = () => new Promise(resolve => setImmediate(resolve))
const normal = {courseCode:'DEMO 2345', campus:'w'}
const section = {courseCode:'DEMO*2345', termCode:'27/SPWZ', sectionId:'987', sectionNumber:'W01'}
const rule = {kind:'prerequisite', text:'(DEMO*1234 or DEMO*1222) AND ENG*1030, minimum grade C+',
  note:'Must be completed prior to taking this course.', required:true, invalid:false}
const course = {ok:true, source:'KeanWISE', scope:'course', courseCode:'DEMO 2345',
  status:'listed', items:[rule], termCode:'', stale:false}
const selected = {...course, scope:'section', termCode:'2027SPW', sectionId:'987', sectionNumber:'W01'}

// Exercise the same markup and the same asynchronous callbacks as the catalog, favorites and calendar.
function fixture(lang='en') {
  const requests = []
  const window = { GPAwayTermPlanner:planner, __gpawayActiveAccount:{keyId:'synthetic-a'},
    GPAwayI18n:{getLang:()=>lang,isEn:()=>lang==='en',toTraditional} }
  const dialog = Object.assign(new EventTarget(),{open:true})
  const host = { isConnected:true, innerHTML:'', retry:{}, focus(){ this.focused=true },
    querySelector(selector) {
      assert.equal(selector,'button')
      return this.innerHTML.includes('<button') ? this.retry : null
    }
  }
  const document = {}
  const queue = []
  const fetch = async (path,opts) => {
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.cache,'no-store')
    assert.equal(opts.headers,undefined)
    const url = new URL(path,'https://example.invalid')
    assert.equal(url.pathname,'/api/keanwise-catalog')
    requests.push({params:Object.fromEntries(url.searchParams),signal:opts.signal})
    const reply = await queue.shift()
    return {ok:!!reply,json:async()=>reply}
  }
  vm.runInNewContext(script,{window,document,fetch,URLSearchParams,AbortController,setTimeout,clearTimeout})
  const render = (source,reply) => {
    queue.push(reply)
    return window.GPAwayKeanwiseCatalog.renderRequisites(host,source,dialog)
  }
  return {render,requests,host,queue,dialog,window}
}

for (const [lang, labels] of [
  ['zh', ['先修要求','可同修','非必需','需核实','上次缓存']],
  ['zh-Hant', ['先修要求','可同修','非必需','需核實','上次快取']],
  ['en', ['Prerequisites','May be taken concurrently','Optional','Check with the university','Cached result']]
]) {
  test(lang+' shows plain prerequisites and keeps grades, permissions and alternatives intact', async () => {
    const {host,requests,render} = fixture(lang)
    const items = [rule,{...rule,kind:'corequisite',text:'LAB 1111'},
      {...rule,kind:'either',text:'BIO 1111',required:false,note:'Must be taken either prior to or at the same time as this course.'},
      {...rule,kind:'other',text:'<b>Grade & "approval"</b>',note:'Instructor permission',required:null,invalid:true}]
    await render({...normal,pre:'legacy',co:'legacy',review:'未列先修'},
      {...course,items,stale:true,cachedAt:'2027-02-01T12:05:00Z'})
    assert.deepEqual(requests[0].params,{mode:'requisites',course:course.courseCode,campus:'w'})
    const html = host.innerHTML
    for (const text of [...labels,rule.text,'Instructor permission','&lt;b&gt;Grade &amp;']) assert.ok(html.includes(text),text)
    assert.doesNotMatch(html,/<b>|legacy|未列先修|LAB 1111|Must be|<button|<a |<details|KeanWISE|查看原文|Show original/)
    await render({...normal,campus:'u'},course)
    assert.equal(requests[1].params.campus,'u')
    assert.ok(!host.innerHTML.includes(labels.at(-1)))
  })
}

test('loading uses only an accessible spinner, then a non-interactive prerequisite', async () => {
  const {host,requests,render} = fixture('zh')
  let finish
  const loading=render(section,new Promise(resolve=>{finish=resolve}))
  assert.match(host.innerHTML,/class="kw-spinner" role="status" aria-label="正在加载先修要求"/)
  assert.equal(host.innerHTML.replace(/<[^>]*>/g,''),'')
  finish({...selected,overridesCourse:true,items:[{...rule,text:'ACCT*2200'}]})
  await loading
  assert.equal(host.innerHTML,'<h3>先修要求</h3><ul><li>ACCT*2200</li></ul>')
  assert.deepEqual(requests.map(r=>r.params),[{mode:'requisites',course:course.courseCode,term:'2027SPW',sectionId:'987',sectionNumber:'W01'}])
})

test('verified empty sections, courses and concurrent-only listings omit the entire block',async()=>{
  const {host,requests,render} = fixture()
  for(const data of [selected,course]){
    const source=data===course?normal:section
    await render(source,{...data,status:'none',items:[],overridesCourse:true})
    assert.equal(host.innerHTML,'')
    await render(source,{...data,items:[{...rule,kind:'corequisite',text:'LAB*1111'}]})
    assert.equal(host.innerHTML,'')
  }
  assert.equal(requests.length,4)
  await render(section,{...selected,status:'none',items:[],stale:true})
  assert.match(host.innerHTML,/Unable to verify/)
})

test('omit stock timing notes without dropping extra conditions or exposing raw markup',async()=>{
  const {host,render} = fixture('zh')
  const items=[rule,{...rule,note:rule.note+' Minimum grade C+.'},
    {...rule,note:'Placement test or <em>permission</em>.'},
    {...rule,kind:'either',note:'Must be completed prior to or at the same time as this course.'}]
  await render(section,{...selected,items})
  assert.doesNotMatch(host.innerHTML,/Must be|<em>|<button|<details/)
  assert.match(host.innerHTML,/Minimum grade C\+\./)
  assert.match(host.innerHTML,/Placement test or &lt;em&gt;permission&lt;\/em&gt;\./)
  assert.match(host.innerHTML,/可同修/)
})

test('unverified, malformed and mismatched listings never claim there is no prerequisite', async () => {
  const {host,requests,render,queue} = fixture()
  const local = {...section,sectionId:'2027SPW:DEMO*2345*W01',pre:'legacy'}
  for(const reply of [null,course,{...selected,status:'unavailable'},{...selected,status:'none'},
    {...selected,items:[]},{...selected,items:[{}]},{...selected,source:'other'},
    {...selected,termCode:'2027SP'},{...selected,courseCode:'DEMO 1111'},{...selected,sectionNumber:'W02'}]) {
    await render(local,reply)
    assert.match(host.innerHTML,/Unable to verify/)
    assert.doesNotMatch(host.innerHTML,/lists no|legacy|DEMO\*1234/)
  }
  assert.deepEqual(requests[0].params,{mode:'requisites',course:course.courseCode,term:'2027SPW',sectionNumber:'W01'})
  await render(section,{...selected,sectionId:'988'})
  assert.match(host.innerHTML,/Unable to verify/)
  queue.push(selected)
  host.retry.onclick()
  await tick()
  assert.ok(host.focused && host.innerHTML.includes(rule.text))
  await render(normal,{...course,termCode:'2027SP'})
  assert.match(host.innerHTML,/Unable to verify/)
})

test('late responses cannot replace a newer class or follow a closed dialog or switched account',async()=>{
  for(const action of ['replace','close','switch']) {
    const {window,dialog,host,render,requests} = fixture()
    let finish
    const pending = render(section,new Promise(resolve=>{finish=resolve}))
    if (action==='replace') await render(normal,{...course,status:'none',items:[]})
    if (action==='close') { dialog.open=false;dialog.dispatchEvent(new Event('close')) }
    if (action==='switch') window.__gpawayActiveAccount={keyId:'synthetic-b'}
    finish(selected)
    await pending
    assert.doesNotMatch(host.innerHTML,/DEMO\*1234/)
    if (action!=='switch') assert.equal(requests[0].signal.aborted,true)
    if (action==='replace') assert.equal(host.innerHTML,'')
  }
})

test('the homepage ships its verified course examples without a catalog request', () => {
  const html = fs.readFileSync('welcome.html', 'utf8')
  const i18n = fs.readFileSync('assets/welcome-i18n.js', 'utf8')
  const rows = [...html.matchAll(/<details name="finance"( open)?>([\s\S]*?)<\/details>/g)]
  const examples = rows.map(([, open, body]) => {
    const code = body.match(/class="course-code">([^<]+)</)?.[1]
    const text = body.match(/<p data-i18n-skip translate="no">(.+?)<\/p>/)?.[1]
    return [code, Boolean(open), text?.split('<br>')]
  })
  assert.deepEqual(examples, [
    ['FIN 3310', false, ['ACCT*2200', 'ECON*1020 or ECON*1021', 'MATH*1044 or MATH*1054']],
    ['FIN 3311', true, ['FIN*3310']],
    ['FIN 4300', false, ['FIN*3311 or ACCT*3210']],
    ['FIN 4310', false, ['FIN*3310']]
  ])
  for (const source of [html, i18n]) {
    assert.doesNotMatch(source, /keanwise-prerequisites\.js|\/api\/keanwise-catalog|GPAwayPrerequisiteLines|courseSpin/)
  }
})

test('the signed-in catalog still loads its prerequisite formatter before the entry point', () => {
  const html = fs.readFileSync('index.html', 'utf8')
  const order = [...html.matchAll(/<script\b[^>]*\bsrc="\/assets\/([\w-]+)\.js\?v=[a-f0-9]{12}"[^>]*\bdefer\b[^>]*>/g)]
    .map(m => m[1])
  const helper = order.indexOf('keanwise-prerequisites')
  assert.ok(helper >= 0 && helper < order.indexOf('keanwise-catalog'))
  assert.match(fs.readFileSync('assets/keanwise-catalog.js', 'utf8'), /window\.GPAwayPrerequisiteLines\(/)
})
