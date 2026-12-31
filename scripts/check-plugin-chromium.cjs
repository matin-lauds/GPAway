'use strict'

// After npm run build: CHROME_BIN=/path/to/chrome node scripts/check-plugin-chromium.cjs
// Standalone because the normal build must not install or launch a browser.
const assert = require('node:assert/strict')
const {spawn, spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {setTimeout: delay} = require('node:timers/promises')

const root = path.resolve(__dirname, '..')
const zip = path.join(root, 'assets/GPAway-course-sync-plugin.zip')
const app = 'https://gpaway.cn/app'
const help = 'Set CHROME_BIN to the full path of a current Chrome or Chromium executable with ' +
  'CDP Extensions.loadUnpacked and Extensions.triggerAction support. No browser is downloaded.'
const school = 'https://fixture.kean.edu/synthetic-plan'
const term = '2027SPW'
const fixture = '<ol id="plan-list-2027SPW">' + ['ENG*1300*W02','MATH*1010*W01'].map((code, i) =>
  '<li class="schedule-listitem"><span id="status-banner-' + i + '">Registered</span>' +
  '<div class="schedule-listitem-header-title">' + code + ': Fixture</div>' +
  '<p>3 Credits</p><p>Mon 10:00 AM - 11:15 AM</p><p>02/15/2027 - 06/02/2027</p></li>'
).join('') + '</ol>'

function unpack(dir) {
  assert.ok(fs.existsSync(zip), 'Missing extension ZIP. Run npm run build first.')
  const stamp = createHash('sha256').update(fs.readFileSync(zip)).digest('hex').slice(0,12)
  const index = fs.readFileSync(path.join(root,'index.html'),'utf8')
  assert.ok(index.includes('/assets/GPAway-course-sync-plugin.zip?v=' + stamp),
    'Rebuild the site and ZIP together with npm run build.')
  fs.mkdirSync(dir)
  const windows = process.platform === 'win32'
  const tool = windows ? 'tar.exe' : 'unzip'
  const result = spawnSync(tool, windows ? ['-xf',zip,'-C',dir] : ['-q',zip,'-d',dir],
    {encoding:'utf8', windowsHide:true})
  if (result.error) throw Error('Cannot unpack plugin ZIP using ' + tool + ': ' + result.error.message)
  assert.equal(result.status,0,result.stderr)
  const version = JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')).version
  assert.equal(version,require('../assets/plugin/manifest.json').version,'Outdated ZIP')
  return version
}

// No HTTP server, external DNS, user profile or debugging port. Fulfil only local assets and the two synthetic pages.
function response(request) {
  const url = new URL(request.url)
  const reply = (type, body) => ({responseCode:200, responseHeaders:[{name:'Content-Type',value:type}],
    body:Buffer.from(body).toString('base64')})
  if (request.url === school) return reply('text/html; charset=utf-8',fixture)
  if (url.origin === new URL(app).origin) {
    if (url.pathname.startsWith('/api/')) return reply('application/json','{"ok":false,"loggedIn":false}')
    if (request.url === app) return reply('text/html; charset=utf-8',fs.readFileSync(path.join(root,'index.html')))
    const match = url.pathname.match(/^\/assets\/(?:fonts\/)?[\w.-]+\.(js|css|json|woff2|svg|png)$/)
    if (match) {
      const type = {js:'text/javascript',css:'text/css',json:'application/json',woff2:'font/woff2',svg:'image/svg+xml',png:'image/png'}
      const file = path.join(root,url.pathname)
      if (fs.existsSync(file)) return reply(type[match[1]],fs.readFileSync(file))
    }
  }
  return {responseCode:404}
}

async function until(label, read) {
  const deadline = Date.now() + 10000
  do {
    const value = await read()
    if (value) return value
    await delay(60)
  } while (Date.now() < deadline)
  throw Error('Timed out waiting for ' + label)
}

// Chromium's private pipe carries NUL-terminated CDP messages on descriptors 3 and 4.
function launch(binary, dir) {
  const proc = spawn(binary, [
    '--headless=new','--remote-debugging-pipe','--enable-unsafe-extension-debugging',
    '--user-data-dir=' + path.join(dir,'profile'),'--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--disable-sync','--disable-component-update','--disable-default-apps',
    '--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://blocked.invalid:1','about:blank'
  ], {windowsHide:true,stdio:['ignore','ignore','ignore','pipe','pipe']})
  const waiting = new Map()
  let sequence = 0, buffer = '', stopped = false
  const timeout = setTimeout(() => proc.kill(),45000)
  const closed = new Promise(resolve => proc.once('close',() => {
    stopped = true
    clearTimeout(timeout)
    for (const task of waiting.values()) task.reject(Error('Chromium closed during ' + task.method))
    resolve()
  }))
  proc.on('error',error => console.error(error.message))
  proc.stdio[3].on('error',()=>proc.kill())
  function send(method,params={},sessionId) {
    if (stopped || proc.exitCode != null || proc.signalCode) return Promise.reject(Error('Chromium stopped'))
    return new Promise((resolve,reject)=>{
      const id = ++sequence
      waiting.set(id,{method,resolve,reject})
      proc.stdio[3].write(JSON.stringify({id,method,params,sessionId}) + '\0')
    })
  }
  proc.stdio[4].setEncoding('utf8').on('data',chunk=>{
    const messages = (buffer + chunk).split('\0')
    buffer = messages.pop()
    for (const line of messages) {
      const msg = JSON.parse(line)
      const task = waiting.get(msg.id)
      if (task) {
        waiting.delete(msg.id)
        if (msg.error) task.reject(Error(task.method + ': ' + msg.error.message))
        else task.resolve(msg.result)
      } else if (msg.method === 'Fetch.requestPaused') {
        send('Fetch.fulfillRequest',{requestId:msg.params.requestId,...response(msg.params.request)},msg.sessionId)
          .catch(() => {}) // A page may close with a request outstanding.
      }
    }
  })
  async function attach(targetId) {
    const {sessionId} = await send('Target.attachToTarget',{targetId,flatten:true})
    const call = (method,params) => send(method,params,sessionId)
    async function evaluate(expression) {
      const {result,exceptionDetails} = await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
      if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text)
      return result.value
    }
    return {call,evaluate}
  }
  async function page(url) {
    const {targetId} = await send('Target.createTarget',{url:'about:blank'})
    const tab = await attach(targetId)
    await tab.call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
    await tab.call('Fetch.enable',{patterns:[{urlPattern:'http*'}]})
    assert.equal(await tab.evaluate('navigator.onLine'),false,'Chromium offline mode is required')
    await tab.call('Page.navigate',{url})
    await until(url,()=>tab.evaluate('location.href===' + JSON.stringify(url) + ' && document.readyState==="complete"'))
    return tab
  }
  async function close() {
    await send('Browser.close').catch(()=>{})
    await closed
  }
  return {send,attach,page,close}
}

// Exercise the action itself: opening popup.html in a normal tab would not grant activeTab.
async function popup(browser, id) {
  const {targetInfos} = await browser.send('Target.getTargets',{filter:[{type:'tab'}]})
  const tab = targetInfos.find(t=>t.url===school)
  assert.ok(tab,'Missing course fixture tab')
  await browser.send('Extensions.triggerAction',{id,targetId:tab.targetId})
  const target = await until('extension popup', async()=> (await browser.send('Target.getTargets')).targetInfos
    .find(t=>t.url==='chrome-extension://' + id + '/popup.html'))
  const panel = await browser.attach(target.targetId)
  const frame = 'document.getElementById("gp-live-ui")'
  const inside = expression => panel.evaluate('((doc)=>doc && (' + expression + '))(' + frame + '?.contentDocument)')
  await until('two courses in packaged popup',()=>inside('doc.querySelectorAll(".course-check-row input").length===2'))
  async function click(selector) {
    // The popup resizes its iframe after font loading and the entrance
    // animation. Only dispatch trusted input once the visible control owns
    // the same hit point on two consecutive checks, including on slower CI.
    let last
    const point = await until('stable hit target for ' + selector,async()=>{
      const next = await panel.evaluate('(' + function locate(selector) {
        const frame = document.getElementById('gp-live-ui')
        const doc = frame?.contentDocument
        const control = doc?.querySelector(selector)
        if (!control?.offsetWidth || control.disabled || doc.fonts.status !== 'loaded') return null
        if (doc.getAnimations().some(a=>a.animationName==='pop-in' && a.playState==='running')) return null
        control.scrollIntoView({block:'nearest',behavior:'instant'})
        const rect = control.getBoundingClientRect(), offset = frame.getBoundingClientRect()
        const x = rect.left+rect.width/2, y = rect.top+rect.height/2
        if (!control.contains(doc.elementFromPoint(x,y))) return null
        if (document.elementFromPoint(offset.left+x,offset.top+y) !== frame) return null
        return {x:offset.left+x,y:offset.top+y}
      } + ')(' + JSON.stringify(selector) + ')')
      const stable = next && last?.x===next.x && last.y===next.y
      last = next
      return stable && next
    })
    for (const type of ['mousePressed','mouseReleased']) {
      await panel.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1})
    }
  }
  return {click,inside}
}

async function exercise(browser, extension) {
  const {product} = await browser.send('Browser.getVersion')
  const {id} = await browser.send('Extensions.loadUnpacked',{path:extension})
  const site = await browser.page(app)
  await until('built GPAway app',()=>site.evaluate('!!(window.__gpawayEnterCloud && window.GPAwayPlannerBridge)'))
  await site.evaluate('(' + function setup() {
    window.__gpawayCloud = {save(){},flushNow:async()=>({synced:true,revision:1})}
    window.fixtureReplies = []
    addEventListener('message',e=>{
      if (e.source===window && e.data?.type==='GPAWAY_AUTO_SYNC_RES') fixtureReplies.push(e.data)
    })
    window.openFixture = (id,currentTerm) => {
      const keyId = 'cloud-' + id
      const data = {version:1,enrollmentYear:2026,major:'finance',currentTerm,registrations:{},
        US:{records:{},rules:''},China:{records:{},rules:''}}
      localStorage.setItem('gpaway.v1:'+keyId, JSON.stringify(data))
      window.__gpawayEnterCloud({id,keyId,cloud:true,username:'Fixture',email:id+'@example.invalid'})
    }
    openFixture('first','0-春季')
  } + ')()')
  await until('first account',()=>site.evaluate(
    '!document.getElementById("app-shell").hidden && __gpawayReadCoreData().currentTerm==="0-春季"'))
  await browser.page(school)
  const ui = await popup(browser,id)
  assert.match(await ui.inside('doc.querySelector(".course-check-row").innerText'),/ENG\*1300/)
  await ui.click('.course-check-row input')
  await until('single selection',()=>ui.inside('doc.querySelectorAll(".course-check-row input:checked").length===1'))
  await ui.click('#btn-confirm')
  const first = await until('first receipt',()=>site.evaluate('fixtureReplies[0]'))
  assert.equal(first.imported,1,'The popup should import only the selected course')
  const data = await site.evaluate('__gpawayReadCoreData()')
  assert.deepEqual(data.registrations['0-春季'],['MATH 1010'])
  const sections = data.termPlans[term].plans[0].sections
  assert.equal(sections.length,1)
  const [section] = sections
  assert.equal(section.courseCode,'MATH 1010')
  assert.equal(section.sectionNumber,'W01')
  assert.deepEqual(section.meetings[0].days,[1])
  assert.equal(section.meetings[0].startMin,600)
  await site.evaluate('__gpawayNavigatePage("calendar","2027SPW")')
  const rendered = await until('weekly calendar',()=>site.evaluate(
    'document.querySelector("#cal-grid-card .cal-event-code")?.dataset.calDetail'))
  assert.equal(rendered,section.sectionId)

  // Keep the second row in the original popup while the app changes accounts.
  await until('pending second course',()=>ui.inside(
    'doc.querySelectorAll(".course-check-row").length===1 && doc.querySelector(".course-check-row input:not(:checked)") !== null'))
  await site.evaluate('openFixture("second","0-秋季")')
  await until('second account',()=>site.evaluate('__gpawayReadCoreData().currentTerm==="0-秋季"'))
  await ui.click('.course-check-row input')
  await ui.click('#btn-confirm')
  const rejected = await until('account change receipt',()=>site.evaluate('fixtureReplies[1]'))
  assert.equal(rejected.error,'account_changed','The original scan must not transfer to the new account')
  await until('account change notice',()=>ui.inside('doc.querySelector("#unauth-msg")?.offsetWidth'))
  const records = await site.evaluate(
    '["first","second"].map(id=>JSON.parse(localStorage.getItem("gpaway.v1:cloud-"+id)).registrations)')
  assert.deepEqual(Object.values(records[0]).flat(),['MATH 1010'])
  assert.deepEqual(Object.values(records[1]).flat(),[])
  assert.deepEqual(await site.evaluate('Object.values(__gpawayReadCoreData().registrations).flat()'),[])
  console.log(product + ': calendar import and stale account rejection passed')
}

async function main() {
  const binary = process.env.CHROME_BIN || [
    '/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    path.join(process.env.ProgramFiles || 'C:/Program Files','Google/Chrome/Application/chrome.exe')
  ].find(file=>fs.existsSync(file))
  if (!binary || !fs.existsSync(binary) || !fs.statSync(binary).isFile()) throw Error(help)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'gpaway-plugin-'))
  try {
    const extension = path.join(dir,'extension')
    console.log('Testing packaged extension ' + unpack(extension))
    const browser = launch(binary, dir)
    try { await exercise(browser,extension) } finally { await browser.close() }
  } finally {
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
  }
}

main().catch(error=>{
  console.error(error.message)
  if (error.message!==help && /Extensions\.|Chromium (?:closed|stopped)|extension popup/.test(error.message)) console.error(help)
  process.exitCode=1
})
