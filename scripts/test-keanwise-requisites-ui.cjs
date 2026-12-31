'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const planner = require('../assets/term-planner-store')
const {toTraditional} = require('../assets/i18n-zh-hant')
const script = fs.readFileSync('assets/keanwise-catalog.js','utf8')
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
  const field = () => ({ textContent:'', links:[],
    append(...parts) {
      for (const part of parts) {
        if (typeof part !== 'string') this.links.push(part)
        this.textContent += part.textContent ?? part
      }
    }
  })
  function slot() {
    const retry = {}
    const comparison = {open:false, querySelector:()=>comparison.host}
    return { isConnected:true, innerHTML:'', retry, comparison, focus(){ this.focused=true },
      caption: field(),
      setAttribute(key,value) { this[key]=value },
      querySelectorAll(selector) {
        assert.equal(selector,'li')
        this.rows=Array.from(this.innerHTML.matchAll(/<li>/g),()=>({
          value:field(),note:field(),append(panel){ this.panel=panel },
          querySelector(name) { return name==='.kw-req-value' ? this.value : this.note }
        }))
        return this.rows
      },
      querySelector(selector) {
        if (selector==='.kw-req-source') return this.caption
        if (selector==='button' && this.innerHTML.includes('<button')) return retry
        if (selector==='details' && this.innerHTML.includes('<details>')) {
          comparison.host = slot()
          return comparison
        }
        return null
      }
    }
  }
  const host = slot()
  const document = {createElement(tag) {
    if(tag==='div') return slot()
    return { closest:()=>host, setAttribute(key,value){this[key]=value},focus(){this.focused=true},
      append(title,close,content){Object.assign(this,{title,close,content})},
      remove(){this.content.isConnected=false}
    }
  }}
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
  ['zh', ['先修与同修','必须满足','同修','先修或同修','非必需','标为无效','上次缓存']],
  ['zh-Hant', ['先修與同修','必須滿足','同修','先修或同修','非必需','標為無效','上次快取']],
  ['en', ['Prerequisites and corequisites','Required','Corequisite','Prerequisite or corequisite',
    'Optional','Marked invalid','Cached result']]
]) {
  test(lang+' keeps the official conditions, notes, status and symbols in course details', async () => {
    const {host,requests,render} = fixture(lang)
    const items = [rule,{...rule,kind:'corequisite',text:'LAB 1111'},
      {...rule,kind:'either',text:'BIO 1111',required:false},
      {...rule,kind:'other',text:'<b>Grade & "approval"</b>',required:null,invalid:true}]
    await render({...normal,pre:'legacy',co:'legacy',review:'未列先修'},
      {...course,items,stale:true,cachedAt:'2027-02-01T12:05:00Z'})
    assert.deepEqual(requests[0].params,{mode:'requisites',course:course.courseCode,campus:'w'})
    const html = host.innerHTML
    for(const text of labels) assert.ok(html.includes(text),text)
    assert.deepEqual(host.rows.map(r=>r.value.textContent),items.map(v=>v.text))
    assert.deepEqual(host.rows.map(r=>r.note.textContent),items.map(v=>v.note))
    assert.doesNotMatch(html,/<b>|legacy|未列先修/)
    assert.equal(host.querySelector('button'),null)
    assert.equal(host.querySelector('details'),null)
    await render({...normal,campus:'u'},course)
    assert.equal(requests[1].params.campus,'u')
    assert.ok(!host.innerHTML.includes(labels.at(-1)))
  })
}

test('a section override with no listed rules offers the separate course only on demand', async () => {
  const {host,requests,queue,render} = fixture()
  await render(section,{...selected,status:'none',items:[],overridesCourse:true})
  assert.deepEqual(requests.map(r=>r.params),[{mode:'requisites',course:course.courseCode,term:'2027SPW',sectionId:'987',sectionNumber:'W01'}])
  assert.match(host.innerHTML,/take precedence/)
  assert.match(host.innerHTML,/lists no prerequisites or corequisites for this section/)
  assert.match(host.innerHTML,/does not confirm eligibility/)
  assert.ok(!host.innerHTML.includes(rule.text))
  const toggle = host.comparison
  queue.push(course)
  toggle.open = true
  toggle.ontoggle()
  await tick()
  assert.deepEqual(requests[1].params,{mode:'requisites',course:course.courseCode})
  assert.equal(toggle.host.rows[0].value.textContent,rule.text)
  assert.equal(toggle.ontoggle,null)
  assert.ok(!host.innerHTML.includes(rule.text))
})

test('only exact mandatory boilerplate with matching rule type can be folded',async()=>{
  const {host,render}=fixture('zh')
  const standard = [
    rule,
    {...rule,kind:'corequisite',note:'Must be taken at the same time as this course.'},
    {...rule,kind:'either',note:'Must be taken either prior to or at the same time as this course.'}
  ]
  const extra = [
    {...rule,note:rule.note+' Minimum grade C+.'},
    {...rule,note:rule.note+' Permission is required.'},
    {...rule,required:false},{...rule,required:null},{...rule,kind:'either'},
    {...rule,invalid:true},{...rule,text:''}
  ]
  const items = [...standard,...extra]
  await render(section,{...selected,items})
  assert.deepEqual(host.rows.map(r=>r.note.textContent),items.map(item=>item.note))
  const hidden = () => host.rows.filter(row=>row.note.hidden)
  assert.deepEqual(hidden(),host.rows.slice(0,3))
  assert.equal(host.caption.links.length,1)
  const [button]=host.caption.links
  assert.equal(button.textContent,'查看原文')
  button.onclick()
  assert.equal(button['aria-expanded'],'true')
  assert.equal(hidden().length,0)
  button.onclick()
  assert.deepEqual(hidden(),host.rows.slice(0,3))
})

test('related codes keep the exact text, open just one level on demand and return keyboard focus',async()=>{
  const {host,queue,requests,render} = fixture()
  const text = '(ACCT*2200 or ECON 1020) AND 1021, GPA 3.0, DEMO*2345'
  await render(section,{...selected,items:[{...rule,text},{...rule,invalid:true},{...rule,kind:'other'}]})
  const [row,invalid,other]=host.rows
  assert.equal(row.value.textContent,text)
  assert.deepEqual(row.value.links.map(button=>button.textContent),['ACCT*2200','ECON 1020'])
  assert.equal(invalid.value.links.length+other.value.links.length,0)
  assert.equal(requests.length,1)
  const [acct,econ]=row.value.links
  let finish
  queue.push(new Promise(resolve=>{finish=resolve}))
  acct.onclick()
  const prior=row.panel.content
  assert.equal(acct['aria-expanded'],'true')
  queue.push({...course,courseCode:'ECON 1020'})
  econ.onclick()
  finish({...course,courseCode:'ACCT 2200'})
  await tick()
  assert.equal(requests.length,3)
  assert.deepEqual(requests.at(-1).params,{mode:'requisites',course:'ECON 1020',campus:'w'})
  assert.equal(acct['aria-expanded'],'false')
  assert.equal(requests[1].signal.aborted,true)
  assert.equal(prior.isConnected,false)
  assert.equal(row.panel.content.rows[0].value.links.length,0)
  assert.equal(row.panel.content.rows[0].value.textContent,rule.text)
  row.panel.onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}})
  assert.ok(econ.focused)
  assert.equal(econ['aria-expanded'],'false')
  assert.equal(row.panel.content.isConnected,false)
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
  assert.ok(host.focused && host.rows[0].value.textContent===rule.text)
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
    assert.ok(!host.rows)
    if (action!=='switch') assert.equal(requests[0].signal.aborted,true)
    if (action==='replace') assert.match(host.innerHTML,/lists no prerequisites or corequisites for this course/)
  }
})
