'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const source = fs.readFileSync('assets/calendar-subscription.js', 'utf8')
const tick = () => new Promise(resolve => setImmediate(resolve))

// Exercise the actual subscription renderer. Inert and detached controls lose focus just as in Chrome.
async function fixture() {
  const document = {body:{}, documentElement:{dataset:{lang:'en'}}}
  function node(tag) {
    const item = {
      tag, dataset:{}, children:[],
      all() { return [this, ...this.children.flatMap(child => child.all())] },
      append(...items) { this.children.push(...items) },
      replaceChildren(...items) {
        if (this !== document.activeElement && this.all().includes(document.activeElement)) document.activeElement = document.body
        this.children = items
      },
      set textContent(value) { this.replaceChildren(); this.text = value },
      get textContent() { return this.text },
      get isConnected() { return modal.all().includes(this) },
      set inert(value) {
        if (value && this.all().includes(document.activeElement)) document.activeElement = document.body
        this.busy = value
      },
      focus() { if (this.isConnected && !(content.busy && content.all().includes(this))) document.activeElement = this },
      select() { this.selected = true },
      setAttribute(key,value) { this[key] = value }, removeAttribute(key) { delete this[key] }, addEventListener() {},
      classList:{add:cls => { item.termRow = cls === 'cal-sub-term' }}
    }
    return item
  }
  const modal = node('dialog'), close = node('button'), content = node('div'), message = node('p')
  modal.append(close, content, message)
  modal.close = () => { modal.open = false }
  modal.querySelector = () => close
  content.querySelectorAll = () => content.all().filter(el => el.termRow).flatMap(row => row.all().filter(el => el.dataset.subTerm))
  content.querySelector = selector => content.all().find(el => selector.includes('summary') ? el.tag === 'summary' : ['copy','open'].includes(el.dataset.subAction))
  document.createElement = document.createTextNode = node
  document.getElementById = id => ({'cal-subscription':modal,'cal-sub-title':node('h2'),'cal-sub-content':content,'cal-sub-message':message})[id]
  const requests = []
  const window = {
    __gpawayActiveAccount:{keyId:'cloud-synthetic'},
    __gpawayOpenDialog() { modal.open = true; close.focus() },
    __gpawayGetAccessToken:async () => 'local',
    __gpawayCloud:{flushNow:async () => ({synced:true,revision:1})},
    GPAwayTermPlanner:{canonicalTerm:t => t},
    addEventListener() {}, confirm:() => true
  }
  const response = {
    ok:true, path:'/api/calendar/feed?key='+'1'.repeat(36)+'.'+'x'.repeat(43), issuedTier:'plus', years:2,
    terms:['2027SPW','2027FAW'].map(code => ({code,label:code,allowed:true,enabled:true}))
  }
  const clipboard = {writeText:async () => {}}
  const fetch = async (_,options) => {
    requests.push(JSON.parse(options.body))
    if (response.delay) await response.delay
    return {ok:true,json:async () => structuredClone({...response,delay:undefined})}
  }
  vm.runInNewContext(source,{window,document,fetch,navigator:{clipboard},location:{origin:'https://example.invalid'},
    AbortController,setTimeout:() => 0,clearTimeout() {}})
  const find = (action,code) => modal.all().find(el => el.dataset.subAction === action && (!code || el.dataset.subTerm === code))
  const press = (action,code) => {
    const control = find(action,code)
    assert.ok(control,action+' control exists')
    control.focus()
    return control.onclick()
  }
  window.GPAwayCalendarSubscription.open('2027SPW')
  await tick()
  return {document,window,clipboard,requests,response,content,close,find,press,message}
}

test('subscription waits for outstanding section lookups before flushing and does not follow an account switch',async()=>{
  for(const action of ['finish','switch','close']){
    const {window,requests,content,message}=await fixture()
    let flushes=0
    const done=Promise.withResolvers(),owner=window.__gpawayActiveAccount
    window.GPAwayCalendarPlanner={waitForSync(account){assert.equal(account,owner);return done.promise}}
    window.__gpawayCloud.flushNow=async()=>{flushes++;return {synced:true,revision:2}}
    window.GPAwayCalendarSubscription.open('2027SPW')
    await tick()
    assert.equal(flushes,0)
    assert.equal(requests.length,1)
    assert.match(message.textContent,/Syncing your schedule/)
    assert.equal(content['aria-busy'],'true')
    if(action==='switch')window.__gpawayActiveAccount={keyId:'cloud-next'}
    if(action==='close')window.GPAwayCalendarSubscription.reset()
    done.resolve()
    await tick()
    assert.equal(flushes,action==='finish'?1:0)
    assert.equal(requests.length,1+flushes)
    if(action==='finish')assert.equal(message.textContent,'')
  }
})

test('matching term names keep the right campus on subscription buttons, confirmation and requests', async () => {
  const {window, response, find, press, requests} = await fixture()
  vm.runInNewContext(fs.readFileSync('assets/calendar-planner.js','utf8'),{window})
  response.terms = ['2027SP','2027SPW'].map(code => ({code,label:'2027 Spring',allowed:true,enabled:true}))
  window.GPAwayCalendarSubscription.open('2027SPW')
  await tick()
  for (const {code} of response.terms) {
    assert.equal(find('remove',code)['aria-label'],'Remove 2027 Spring · '+code)
  }
  let confirmation
  window.confirm = text => { confirmation = text; return false }
  await press('remove','2027SPW')
  assert.match(confirmation,/Remove 2027 Spring · 2027SPW from this subscription/)
  window.confirm = () => true
  await press('pause','2027SP')
  assert.equal(requests.at(-1).term,'2027SP')
  assert.equal(response.terms[0].label,'2027 Spring')
})

test('pause, resume, remove and re-add keep the selected semester after the list is replaced', async () => {
  const {document, response, content, close, find, press} = await fixture()
  assert.equal(document.activeElement,close)
  const term = response.terms[1]
  term.enabled = false
  await press('pause',term.code)
  assert.equal(document.activeElement,find('auto',term.code))
  term.enabled = true
  await press('auto',term.code)
  assert.equal(document.activeElement,find('pause',term.code))
  term.removed = true
  await press('remove',term.code)
  assert.equal(document.activeElement,content.querySelector('summary'))
  term.removed = false
  await press('auto',term.code)
  assert.equal(document.activeElement,find('pause',term.code))
})

test('cancel preserves the trigger, copy fallback selects the link and revoke leaves reactivation reachable', async () => {
  const {document, window, response, clipboard, requests, find, press} = await fixture()
  window.confirm = () => false
  for (const op of ['rotate','remove','revoke']) {
    await press(op)
    assert.equal(document.activeElement,find(op))
  }
  assert.equal(requests.length,1)
  window.confirm = () => true
  await press('rotate')
  assert.equal(document.activeElement,find('copy'))
  await press('copy')
  assert.equal(document.activeElement,find('copy'))
  clipboard.writeText = async () => { throw Error('clipboard unavailable') }
  await press('copy')
  assert.equal(document.activeElement.id,'cal-sub-url')
  assert.equal(document.activeElement.selected,true)
  response.path = ''
  await press('revoke')
  assert.equal(document.activeElement,find('open'))
})

test('errors focus refresh, and retry reloads the list without repeating a mutation', async () => {
  const {document, response, requests, find, press} = await fixture()
  const term = response.terms[1]
  response.ok = false
  response.error = 'conflict'
  await press('pause',term.code)
  assert.equal(document.activeElement,find('list'))
  response.ok = true
  await press('list')
  assert.equal(document.activeElement,find('pause',term.code))
  assert.deepEqual(requests.map(item => item.op),['list','pause','list'])
  assert.equal(requests[2].term,undefined)
})

test('late responses respect the close button, a closed modal and an account change', async () => {
  for (const change of ['move','close','switch']) {
    const {document, window, response, close, press} = await fixture()
    let unblock
    response.delay = new Promise(resolve => {unblock = resolve})
    const task = press('pause')
    await tick()
    close.focus()
    if (change === 'close') window.GPAwayCalendarSubscription.reset()
    if (change === 'switch') window.__gpawayActiveAccount = {keyId:'cloud-second'}
    unblock()
    await task
    assert.equal(document.activeElement,close,change)
  }
})
