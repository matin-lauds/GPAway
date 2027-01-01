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
// These URLs are fulfilled exclusively by Fetch.fulfillRequest on an offline browser.
const home = 'https://kean-ss.colleague.elluciancloud.com/Student'
const plans = home + '/Planning/DegreePlans'
const timeline = '<div role="tablist"><a role="tab" class="esg-tab__link" id="schedplan-schedule-tablink" href="#schedplan-schedule">Schedule</a>'+
  '<a role="tab" class="esg-tab__link" data-toggle="tab" id="schedplan-timeline-tablink" href="#schedplan-dp">Timeline</a></div>'+
  '<div id="schedplan-schedule"><li class="schedule-listitem"><span id="status-banner-m">Registered</span>'+
  '<div class="schedule-listitem-header-title">TEST*1111*W99: Stale course</div></li></div>'+
  '<div class="esg-tab__panel" id="schedplan-dp" hidden><button>Add a Term</button><ul>'+
  ['2026FAW','2027WIW','2027SPW'].map((term,i)=>
    '<li class="dp-termouter"><div class="dp-termheader"><a id="timeline-schedule-term-header-'+term+'">'+
    ['Fall 2026 Wenzhou','Winter 2027 Wenzhou','Spring 2027 Wenzhou'][i]+'</a></div>'+
    [[1,2],[3],[4,5]][i].map(n=>'<div class="dp-coursebubble dp-coursebubble-'+(n===5?'planned':'complete')+'">'+
    '<a class="dp-planneditemlink" id="timeline-schedule-listitem-header-'+term+'-'+n+'">DEMO*100'+n+'*W01: Sample seminar '+n+'</a>'+
    '<span class="dp-gradedisplay">'+(['','B+','P','✓','✓',''][n])+'</span><div><span class="dp-creditstext">Credits:</span> 3 Credits</div></div>').join('')+'</li>').join('')+
  '</ul></div><form><button>Register Now</button><button>Drop</button></form>'+
  '<script>window.actions=[]; document.addEventListener("click",e=>{e.preventDefault();actions.push(e.target.id||e.target.textContent);'+
  'if(e.target.id==="schedplan-timeline-tablink"){e.target.setAttribute("aria-expanded","true");document.getElementById("schedplan-schedule").hidden=true;document.getElementById("schedplan-dp").hidden=false}})</script>'
const term = '2027SPW'
const fixture = '<ol id="plan-list-2027SPW">' + ['ENG*1300*W02','MATH*1010*W01'].map((code, i) =>
  '<li class="schedule-listitem"><span id="status-banner-' + i + '">Registered</span>' +
  '<div class="schedule-listitem-header-title">' + code + ': Fixture</div>' +
  '<p>3 Credits</p><p>Mon 10:00 AM - 11:15 AM</p><p>02/15/2027 - 06/02/2027</p></li>'
).join('') + '</ol><div id="schedule-activeterm-text">Spring 2027 Wenzhou</div><ol>' +
  ['MATH*2400*W03: Calculus','CPS*2231: Computer Programming','Survey of History'].map((title,i)=>
    '<li class="schedule-listitem"><span id="status-banner-extra-'+i+'">Registered</span>' +
    '<div class="schedule-listitem-header-title">'+title+'</div><p>3 Credits</p></li>'
  ).join('')+'</ol>'

const catalogCalls = []
const schoolCalls = []
const held = Promise.withResolvers()
const math = {termCode:term,termLabel:'Spring 2027 Wenzhou',subject:'MATH',number:'2400',faculty:['TBA'],title:'Calculus',
  sectionId:'fixture-03',courseCode:'MATH 2400',sectionNumber:'W03',
  sectionName:'MATH*2400*W03',credits:3,startDate:'2027-02-15',endDate:'2027-06-02',
  meetings:[{days:[2,4],startMin:780,endMin:855,room:'Fixture 3'}]}
const fixtureSections = [math,{...math,subject:'MATH',number:'1010',courseCode:'MATH 1010',sectionName:'MATH*1010*W01',
  sectionNumber:'W01',sectionId:'class-1010',faculty:['Sample Instructor'],
  meetings:[{days:[1],startMin:600,endMin:675,room:'WKU General Education Hall B303'}]},
  ...['CPS 2231','HIST 1000','MATH 2400'].flatMap((courseCode,i)=>
  ['W01','W02'].map((sectionNumber,j)=>{
    const [subject,number]=courseCode.split(' ')
    const startMin=540+i*120+j*15
    return {...math,subject,number,courseCode,sectionNumber,title:['Computer Programming','Survey of History','Calculus'][i],
      sectionId:subject+'-'+sectionNumber,sectionName:[subject,number,sectionNumber].join('*'),
      faculty:['Faculty '+(j+1)],meetings:[{days:[3,5],startMin,endMin:startMin+75,room:'Fixture '+(j+1)}]}
  }))]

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
async function response(request) {
  const url = new URL(request.url)
  const reply = (type, body) => ({responseCode:200, responseHeaders:[{name:'Content-Type',value:type}],
    body:Buffer.from(body).toString('base64')})
  if (url.origin === new URL(school).origin) schoolCalls.push([request.method,request.url])
  if (url.origin === new URL(home).origin) schoolCalls.push([request.method,request.url])
  if (request.url === home) return reply('text/html; charset=utf-8','<h1>KeanWISE</h1><a href="/Student/Planning">Student Planning</a>')
  if (request.url === plans) return reply('text/html; charset=utf-8',timeline)
  if (request.url === school) return reply('text/html; charset=utf-8',fixture)
  if (url.origin === new URL(app).origin) {
    if (url.pathname === '/api/keanwise-catalog') {
      const query=Object.fromEntries(url.searchParams)
      catalogCalls.push(query)
      if (query.mode==='meta') return reply('application/json',JSON.stringify({ok:true,
        terms:[term,'2027SP','2026FAW'].map(code=>({code,label:code})),subjects:[],defaultTerm:term}))
      await held.promise
      if(query.subject==='DEMO'){
        const n=Number(query.courseNumber.slice(-1))
        const days = n<=2?[1,4]:[3]
        const startMin=540+75*n
        const section={...math,subject:'DEMO',number:query.courseNumber,courseCode:'DEMO '+query.courseNumber,
          sectionName:'DEMO*'+query.courseNumber+'*W01',title:'Seminar in Environmental Science and Public Policy',
          termCode:query.term,termLabel:query.term,sectionId:'demo-'+n,sectionNumber:'W01',
          startDate:query.term==='2026FAW'?'2026-09-01':'2027-01-01',endDate:query.term==='2026FAW'?'2026-12-11':'2027-04-01',
          faculty:['Sample Instructor '+n],meetings:[{days,startMin,endMin:startMin+75,room:'WKU General Education Hall B30'+n}]}
        return reply('application/json',JSON.stringify({ok:true,term:query.term,sections:[section],page:1,totalPages:1}))
      }
      const sections=query.term===term ? fixtureSections.filter(s=>(!query.subject || s.subject===query.subject) &&
        (!query.courseNumber || s.number===query.courseNumber) && (!query.sectionNumber || s.sectionNumber===query.sectionNumber)) : []
      return reply('application/json',JSON.stringify({ok:true,term:query.term,sections,page:1,totalPages:sections.length?1:0}))
    }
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
        response(msg.params.request).then(result=>send('Fetch.fulfillRequest',{requestId:msg.params.requestId,...result},msg.sessionId))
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
async function popup(browser, id, url=school) {
  const {targetInfos} = await browser.send('Target.getTargets',{filter:[{type:'tab'}]})
  const tab = targetInfos.find(t=>t.url===url)
  assert.ok(tab,'Missing course fixture tab')
  await browser.send('Extensions.triggerAction',{id,targetId:tab.targetId})
  const target = await until('extension popup', async()=> (await browser.send('Target.getTargets')).targetInfos
    .find(t=>t.url==='chrome-extension://' + id + '/popup.html'))
  const panel = await browser.attach(target.targetId)
  const frame = 'document.getElementById("gp-live-ui")'
  const inside = expression => panel.evaluate('((doc)=>doc && (' + expression + '))(' + frame + '?.contentDocument)')
  await until('five courses in packaged popup',()=>inside('doc.querySelectorAll(".course-check-row input").length===5'))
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
  return {click,inside,close:()=>browser.send('Target.closeTarget',{targetId:target.targetId})}
}

async function exerciseTimeline(browser,site,id) {
  const page=await browser.page(home)
  assert.equal(await page.evaluate('location.href'),home)
  assert.deepEqual(schoolCalls.filter(([,url])=>url===plans),[])
  const ui=await popup(browser,id,home)
  assert.equal(await page.evaluate('location.href'),plans)
  assert.deepEqual(await page.evaluate('window.actions'),['schedplan-timeline-tablink'])
  assert.equal(await ui.inside('doc.querySelectorAll(".course-check-row input:checked").length'),4)
  assert.doesNotMatch(await ui.inside('doc.querySelector("#course-checklist").innerText'),/Stale course|W99/)
  assert.deepEqual(await site.evaluate('Object.values(__gpawayReadCoreData().registrations).flat()'),[])
  await ui.click('#btn-confirm')
  await until('Timeline section metadata',()=>site.evaluate('Object.values(__gpawayReadCoreData().termPlans||{}).flatMap(b=>b.plans[0].sections).filter(s=>s.meetings.length && s.faculty.length).length===4'))
  assert.deepEqual(await site.evaluate('Object.values(__gpawayReadCoreData().registrations).map(t=>t.length).sort()'),[1,1,2])
  assert.equal(await site.evaluate('__gpawayReadCoreData().US.records["DEMO 1001"]?.grade'),'B+')
  assert.deepEqual(await page.evaluate('window.actions'),['schedplan-timeline-tablink'])
  assert.deepEqual(schoolCalls.filter(([method])=>method!=='GET'),[])
  await site.evaluate('document.getElementById("sync-complete-dialog")?.close(); __gpawayNavigatePage("calendar","2026FAW")')
  await until('graded weekly meetings',()=>site.evaluate('document.querySelectorAll(".cal-event-teacher").length===4'))
  const week = await site.evaluate('Array.from(document.querySelectorAll("#cal-print-sheet .cal-paper-week thead th"),el=>el.textContent)')
  assert.equal(week.length,8,'Print must keep the time column and every weekday, even on an empty weekend')
  assert.ok(['Sat/Sun','周六/周日','週六/週日'].includes(week.slice(-2).join('/')))
  assert.equal(await site.evaluate('document.querySelectorAll("#cal-print-sheet .cal-paper-class").length'),4)
  await site.call('Page.bringToFront')
  for(const width of [1480,390,320,1024]) {
    await site.call('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:width===1024?1.25:1,mobile:false})
    await site.evaluate('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))')
    const layout=await site.evaluate('('+function(){
      const labels=document.querySelectorAll('.cal-event-title,.cal-event-room,.cal-event-teacher,.cal-event-code,.cal-event-meta')
      const cut=[...labels].filter(el=>el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1||
        el.getBoundingClientRect().bottom>el.closest('.cal-event').getBoundingClientRect().bottom+1)
      const overlap=[...document.querySelectorAll('.cal-day-col')].some(col=>{
        const cards=[...col.querySelectorAll('.cal-event')].map(el=>el.getBoundingClientRect()).sort((a,b)=>a.top-b.top)
        return cards.some((r,i)=>i>0&&r.top<cards[i-1].bottom)
      })
      return [cut.length,overlap,document.querySelectorAll('.cal-event-room').length]
    }+')()')
    assert.deepEqual(layout,[0,false,4],'Course text at width '+width)
  }
  console.log('Click-only Timeline navigation, graded sections, planned exclusion and responsive classroom labels passed')
}

async function exerciseOnboarding(site) {
  await site.call('Page.bringToFront')
  const before = catalogCalls.length
  await site.evaluate('('+function(){
    const keyId='cloud-onboarding'
    const calendar=GPAwayTermPlanner.wkuTermKey
    window.fixtureToday='2027-01-01T00:00:00+08:00'
    GPAwayTermPlanner.wkuTermKey=(data,now,initial)=>calendar(data,new Date(fixtureToday),initial)
    __gpawayCloud.canSyncTerm=()=>true
    __gpawayEnterCloud({keyId,cloud:true,username:'Demo',needsSetup:true})
  }+')()')
  await until('first-time profile',()=>site.evaluate('document.querySelector("#onboarding-dialog").open'))
  assert.deepEqual(await site.evaluate('Array.from(document.querySelectorAll("#onboarding-form select"),s=>s.id)'),
    ['onboarding-college','onboarding-major','onboarding-cohort'])
  assert.equal(await site.evaluate('document.querySelectorAll("#onboarding-major-fields .select-field").length'),0)
  assert.equal(await site.evaluate('getComputedStyle(document.getElementById("onboarding-cohort").parentElement,"::after").content'),'none')
  await site.evaluate('('+function(){
    const fill=(id,value)=>{
      const el=document.getElementById(id)
      el.value=value
      el.dispatchEvent(new Event('change',{bubbles:true}))
    }
    fill('onboarding-college',GPAwayMajors.finance.college)
    fill('onboarding-major','finance')
    fill('onboarding-cohort','2025')
  }+')()')
  assert.equal(await site.evaluate('getComputedStyle(document.getElementById("onboarding-cohort").parentElement,"::after").content!=="none"'),true)
  await site.evaluate('document.querySelector("#onboarding-form").requestSubmit()')
  await until('onboarding saved',()=>site.evaluate('!document.querySelector("#onboarding-dialog").open'))
  assert.equal(await site.evaluate('__gpawayGetCurrentTerm()'),'1-秋季')
  await site.evaluate('fixtureToday="2027-01-04T00:00:00+08:00";__gpawaySyncWkuTerm()')
  assert.equal(await site.evaluate('__gpawayGetCurrentTerm()'),'1-冬季')
  await site.evaluate('__gpawayNavigatePage("settings");document.querySelector("[data-settings-open=term]").click();true')
  await until('semester settings',()=>site.evaluate('document.getElementById("current-study-year").offsetWidth>0'))
  const appearance = await site.evaluate('('+function(){
    const year = document.getElementById('current-study-year')
    const term = document.getElementById('current-term')
    const cue = getComputedStyle(year.parentElement, '::after')
    const reference = term.querySelector('.picker-action')
    return {
      label:cue.content.split('"')[1], reference:reference.textContent.trim(),
      sameSize:cue.fontSize===getComputedStyle(reference).fontSize && year.offsetHeight===term.offsetHeight,
      sameColor:cue.color===getComputedStyle(reference).color,
      interactive:cue.pointerEvents, image:getComputedStyle(year).backgroundImage,
      name:year.labels.length
    }
  }+')()')
  assert.ok(appearance.reference && appearance.label===appearance.reference)
  assert.ok(appearance.sameSize && appearance.sameColor)
  assert.equal(appearance.interactive,'none')
  assert.equal(appearance.image,'none')
  assert.equal(appearance.name,1)
  assert.equal(await site.evaluate('document.getElementById("wku-term-auto").checked'),true)
  await site.evaluate('const yearControl=document.getElementById("current-study-year");yearControl.value="2";yearControl.dispatchEvent(new Event("change",{bubbles:true}))')
  assert.deepEqual(await site.evaluate('[__gpawayGetCurrentTerm(),__gpawayGetEnrollmentYear(),__gpawayReadCoreData().followWkuCalendar]'),
    ['2-冬季',2025,true])
  await site.evaluate('__gpawayReloadAccount();fixtureToday="2027-02-15T00:00:00+08:00";__gpawaySyncWkuTerm()')
  assert.equal(await site.evaluate('__gpawayGetCurrentTerm()'),'2-春季')
  await site.evaluate('__gpawayNavigatePage("settings");document.querySelector("[data-settings-open=term]").click();true')
  await until('manual semester',()=>site.evaluate('!!document.querySelector("#current-term-menu [data-term-choice=\\"2-秋季\\"]")'))
  await site.evaluate('document.getElementById("current-term").click();document.querySelector("#current-term-menu [data-term-choice=\\"2-秋季\\"]").click();__gpawaySyncWkuTerm()')
  assert.deepEqual(await site.evaluate('[__gpawayGetCurrentTerm(),__gpawayReadCoreData().followWkuCalendar]'),['2-秋季',false])
  assert.equal(catalogCalls.length,before,'changing the current semester is local')
  console.log('Cohort-only year calculation, holiday, first teaching day, class standing, reload and manual override passed')
}

async function exerciseForecast(site) {
  await site.evaluate('('+function(){
    const keyId='cloud-forecast'
    const rules='A | 4 | 是\nB | 3 | 是\nF | 0 | 否'
    const data={version:1,enrollmentYear:2026,major:'finance',currentTerm:'0-秋季',
      registrations:{'0-秋季':['ENG 1300'],'0-春季':['CPS 1032','ECON 1021','ENG 1430','ESL 0403','ESL 0405']},
      US:{records:{},rules},China:{records:{},rules}}
    GPAwayTermPlanner.registerSection(data,{termCode:'2027SPW',courseCode:'HIST 1062',title:'History',
      credits:3,sectionId:'history',sectionNumber:'W01',pluginRegistered:false,meetings:[]})
    data.US.records['HIST 1062']={status:0,grade:'',confirmed:true,syncTerm:'0-春季',
      credit:0,notes:'',requirement:'',minutes:0,visits:0}
    localStorage.setItem('gpaway.v1:'+keyId,JSON.stringify(data))
    __gpawayEnterCloud({keyId,cloud:true,username:'Demo'})
  }+')()')
  await until('forecast account',()=>site.evaluate('__gpawayReadCoreData().registrations["0-春季"]?.includes("CPS 1032")'))
  assert.deepEqual(await site.evaluate('__gpawayRegistrationRows("0-春季").filter(c=>c.code.startsWith("ESL ")).map(c=>c.credits)'),[3,3])
  for (const width of [1440,390]) {
    await site.call('Emulation.setDeviceMetricsOverride',{width,height:860,deviceScaleFactor:1,mobile:width<761})
    await until('course layout',()=>site.evaluate('innerWidth==='+width))
    for (const [term,values] of [['2027SPW',['19','18','3']],['2026FAW',['19','6']]]) {
      await site.evaluate('__gpawayNavigatePage("calendar","'+term+'")')
      await site.evaluate('__gpawayNavigateCourses("US","registered")')
      await until('registered load '+term,()=>site.evaluate('document.querySelectorAll(".registration-stats strong")[1]?.textContent==="'+values[1]+'"'))
      const result=await site.evaluate('('+function(){
        const header=document.querySelector('.registration-header')
        const stats=header.querySelector('.registration-stats')
        const alert=header.querySelector('.cal-advisor-row')
        const bounds=node=>node.getBoundingClientRect()
        // GPAway scales the desktop shell. Compare gaps in CSS pixels.
        const scale=bounds(header).width/header.offsetWidth
        const toolbar=bounds(header.querySelector('.registration-toolbar'))
        const bottom=bounds(header).bottom
        const gaps=[toolbar.top-bounds(header).top,bounds(stats).top-toolbar.bottom,
          bounds(stats.firstElementChild).top-bounds(stats).top-scale*parseFloat(getComputedStyle(stats).borderTopWidth),
          (alert?bounds(alert).top:bottom)-bounds(stats.lastElementChild).bottom]
        if(alert)gaps.push(bottom-bounds(alert).bottom)
        return {values:Array.from(stats.querySelectorAll('strong'),n=>n.textContent),gaps:gaps.map(n=>n/scale),alert:!!alert}
      }+')()')
      assert.deepEqual(result.values,values)
      assert.equal(result.alert,term==='2027SPW')
      assert.ok(result.gaps.every(g=>Math.abs(g-(width<761?14:16))<1),
        'Registration spacing at '+width+'px for '+term+': '+result.gaps)
    }
    for (const system of ['US','China']) {
      await site.evaluate('__gpawayNavigateCourses('+JSON.stringify(system)+',"forecast")')
      await until(system+' editable forecast '+width,()=>site.evaluate('!!document.querySelector("#course-list .inline-forecast-select:enabled")?.offsetWidth'))
      const result=await site.evaluate('('+function(){
        const saved=JSON.stringify(__gpawayReadCoreData())
        const phone=innerWidth<761
        const picker=document.querySelector('#course-list .inline-forecast-select:enabled')
        const row=picker.closest('.course-row')
        const status=row.querySelector(phone?'.course-mobile-badge':'.course-actions > .badge:not(.course-letter-badge)')
        const before=status?.textContent
        const arrow=()=>getComputedStyle(picker).backgroundImage!=='none'
        const hasCue=arrow()
        picker.value='A'
        picker.dispatchEvent(new Event('change',{bubbles:true}))
        const box=picker.getBoundingClientRect(), badge=status?.getBoundingClientRect()
        const appearance=hasCue && (phone ? !arrow() && getComputedStyle(picker).borderTopWidth==='0px' : arrow())
        const sameRow=badge?.width>0 && box.width>0 && box.right<=badge.x &&
          Math.abs(box.y+box.height/2-badge.y-badge.height/2)<2
        const search=document.getElementById(document.getElementById('course-list').dataset.system==='US'?'course-search':'china-course-search')
        const filter=value=>{search.value=value;search.dispatchEvent(new Event('input',{bubbles:true}))}
        filter(row.dataset.course)
        const searchable=picker.offsetWidth>0 && picker.value==='A' && !document.getElementById('course-list').hidden
        filter('')
        const kept=!!before && status.textContent===before && picker.value==='A'
        document.querySelector('[data-inline-fc-reset]').click()
        const cleared=!picker.value && arrow()
        document.querySelector('[data-inline-fc-exit]').click()
        return {appearance,sameRow,searchable,kept,cleared,unchanged:saved===JSON.stringify(__gpawayReadCoreData())}
      }+')()')
      assert.deepEqual(result,{appearance:true,sameRow:true,searchable:true,kept:true,cleared:true,unchanged:true},system+' forecast '+width)
    }
  }
  console.log('Desktop and phone What-If grade selection, course search, real status and reset passed')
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
    openFixture('first','0-秋季')
  } + ')()')
  await until('first account',()=>site.evaluate(
    '!document.getElementById("app-shell").hidden && __gpawayReadCoreData().currentTerm==="0-秋季"'))
  await site.evaluate('__gpawayNavigatePage("calendar")')
  await browser.page(school)
  const ui = await popup(browser,id)
  assert.match(await ui.inside('doc.querySelectorAll(".course-check-row")[2].innerText'),/ENG\*1300/)
  await ui.click('.course-check-row input[data-idx="2"]')
  assert.match(await ui.inside('doc.querySelector("#course-checklist").innerText'),/MATH\*2400\*W03/)
  await until('four selected',()=>ui.inside('doc.querySelectorAll(".course-check-row input:checked").length===4'))
  await ui.click('#btn-confirm')
  const first = await until('first receipt',()=>site.evaluate('fixtureReplies[0]'))
  assert.equal(first.imported,4,'The popup should import only the selected courses')
  assert.equal(first.calendarSyncing,true)
  assert.equal(first.pendingTimes+first.pendingDates+first.pendingSections,0)
  const progress=await site.evaluate('document.getElementById("cal-alerts").textContent')
  assert.equal(progress.trim(),'')
  assert.doesNotMatch(progress,/待定|待关联|手动输入|无法同步|TBA|unavailable|without a section/i)
  await until('progress in the extension',()=>ui.inside('/后台同步|背景同步|後台同步|background/i.test(doc.querySelector("#status").textContent)'))
  assert.match(await site.evaluate('document.querySelector("#cal-alerts .kw-spinner")?.getAttribute("aria-label")'),/正在同步|Syncing/)
  held.resolve()
  await until('the slow section reaches the grid',()=>site.evaluate(
    'Array.from(document.querySelectorAll("#cal-grid-card .cal-event-code")).filter(el=>el.textContent==="MATH*2400*W03").length===2'))
  assert.deepEqual(catalogCalls.filter(q=>q.mode==='search').map(q=>[q.term,q.subject,q.courseNumber,q.sectionNumber]).sort(),
    [['2027SPW','CPS','2231',undefined],['2027SPW','MATH','1010','W01'],['2027SPW','MATH','2400','W03']])
  assert.equal(await site.evaluate('document.querySelectorAll("[data-cal-input]").length'),1)
  assert.equal(await site.evaluate('!!document.querySelector("#cal-alerts .kw-spinner")'),false)
  assert.match(await site.evaluate('document.querySelector("[data-cal-input]").parentElement.textContent'),/Survey of History/)
  assert.match(await site.evaluate('document.querySelector("[data-cal-choose]").parentElement.textContent'),/CPS 2231/)
  assert.equal(await site.evaluate('document.getElementById("cal-term-select").value'),term)
  const data = await site.evaluate('__gpawayReadCoreData()')
  assert.equal(data.currentTerm,'0-秋季')
  assert.deepEqual(data.registrations['0-春季'],['CPS 2231','MATH 1010','MATH 2400'])
  const sections = data.termPlans[term].plans[0].sections
  assert.equal(sections.length,2)
  assert.deepEqual(sections[1].meetings[0].days,[2,4])
  assert.deepEqual(sections[1].faculty,['TBA'])
  assert.equal(sections[1].meetings[0].startMin,780)
  const [section] = sections
  assert.equal(section.courseCode,'MATH 1010')
  assert.equal(section.sectionNumber,'W01')
  assert.deepEqual(section.meetings[0].days,[1])
  assert.equal(section.meetings[0].startMin,600)
  assert.equal(section.faculty[0],'Sample Instructor')
  assert.equal(section.meetings[0].room,'WKU General Education Hall B303')
  await site.evaluate('__gpawayNavigatePage("calendar","2027SPW")')
  const rendered = await until('weekly calendar',()=>site.evaluate(
    'document.querySelector("#cal-grid-card .cal-event-code")?.dataset.calDetail'))
  assert.equal(rendered,section.sectionId)

  await site.evaluate('document.getElementById("sync-complete-dialog").close()')
  await site.evaluate('document.querySelector("[data-cal-choose]").click()')
  assert.equal(await site.evaluate('document.querySelector(".cal-section-picker input")'),null)
  const labels=await site.evaluate('Array.from(document.querySelectorAll(".cal-section-choice"), b => b.textContent)')
  assert.deepEqual(labels,['CPS*2231*W01Faculty 1','CPS*2231*W02Faculty 2'])
  await site.evaluate('document.querySelectorAll(".cal-section-choice")[1].click()')
  await until('chosen class on calendar',()=>site.evaluate('document.querySelectorAll("[data-cal-detail=CPS-W02]").length===2'))
  assert.equal(await site.evaluate('__gpawayGetExistingSummary().byTerm["2027 Spring|CPS 2231"].schedules[0].synced'),true)
  assert.equal(catalogCalls.filter(q=>q.subject==='CPS').length,1,'Retain the previously loaded section list')
  await site.evaluate('document.querySelector("[data-cal-input]").click()')
  await site.evaluate('document.querySelector(".cal-section-picker input").value="HIST*1000"; document.querySelector(".cal-code-form").requestSubmit()')
  await until('sections for typed course',()=>site.evaluate('document.querySelectorAll(".cal-section-choice").length===2'))
  await site.evaluate('document.querySelector(".cal-section-choice").click()')
  await until('registration and calendar link',()=>site.evaluate('document.querySelectorAll("[data-cal-detail=HIST-W01]").length===2'))
  assert.equal(await site.evaluate('document.querySelectorAll("[data-cal-link]").length'),0)
  assert.deepEqual(await site.evaluate('__gpawayRegistrationRows("0-春季").map(r=>r.code)'),
    ['CPS 2231','MATH 1010','MATH 2400','HIST 1000'])
  assert.equal(await site.evaluate('!!__gpawayReadCoreData().kwPendingCourses'),false)
  await site.evaluate('__gpawayNavigatePage("keanwise","2027SPW")')
  await until('matching catalog rows',()=>site.evaluate('document.querySelectorAll("[data-kw-status=planned]").length===4'))
  assert.equal(await site.evaluate('document.querySelectorAll("#kw-filter-form .select-field").length'),0)
  assert.equal(await site.evaluate('document.querySelectorAll("#kw-results .kw-group-summary .kw-tag-planned").length'),0)
  assert.equal(await site.evaluate('document.querySelector("[data-kw-add=fixture-03]").dataset.kwStatus'),'planned')
  await site.evaluate('document.querySelector("[data-kw-add=CPS-W01]").click()')
  await until('same course replacement',()=>site.evaluate('!!document.querySelector("[data-kw-choice=replace]")'))
  await site.evaluate('document.querySelector("[data-kw-choice=replace]").click()')
  await until('replacement marked in catalog',()=>site.evaluate('document.querySelector("[data-kw-add=CPS-W01]").dataset.kwStatus==="planned"'))
  await site.evaluate('__gpawayNavigatePage("calendar","2027SPW")')
  await until('replacement on calendar',()=>site.evaluate('document.querySelectorAll("[data-cal-detail=CPS-W01]").length===2'))
  assert.equal(await site.evaluate('document.querySelector("#cal-term-select").closest(".select-field")===null'),true)
  assert.equal(await site.evaluate('document.querySelectorAll("[data-cal-detail=CPS-W02]").length'),0)
  await site.evaluate('document.querySelector("[data-cal-remove=CPS-W01]").click()')
  assert.equal(await site.evaluate('document.querySelector("[data-kw-add=CPS-W01]").dataset.kwStatus'),'available')
  assert.equal(await site.evaluate('__gpawayRegistrationRows("0-春季").length'),3)
  // Keep an unselected row in the original popup while the app changes accounts.
  await until('pending second course',()=>ui.inside(
    'doc.querySelectorAll(".course-check-row").length===1 && doc.querySelector(".course-check-row input:not(:checked)") !== null'))
  await site.evaluate('openFixture("second","0-冬季")')
  await until('second account',()=>site.evaluate('__gpawayReadCoreData().currentTerm==="0-冬季"'))
  await ui.click('.course-check-row input')
  await ui.click('#btn-confirm')
  const rejected = await until('account change receipt',()=>site.evaluate('fixtureReplies[1]'))
  assert.equal(rejected.error,'account_changed','The original scan must not transfer to the new account')
  await until('account change notice',()=>ui.inside('doc.querySelector("#unauth-msg")?.offsetWidth'))
  const records = await site.evaluate(
    '["first","second"].map(id=>JSON.parse(localStorage.getItem("gpaway.v1:cloud-"+id)).registrations)')
  assert.deepEqual(Object.values(records[0]).flat(),['MATH 1010','MATH 2400','HIST 1000'])
  assert.deepEqual(Object.values(records[1]).flat(),[])
  assert.deepEqual(await site.evaluate('Object.values(__gpawayReadCoreData().registrations).flat()'),[])
  assert.deepEqual(schoolCalls.filter(([method])=>method!=='GET'),[])
  console.log(product + ': packaged import, campus label, deferred lookup, section selection, replacement, removal and stale account rejection passed')
  await ui.close()
  await until('popup closes',async()=>!(await browser.send('Target.getTargets')).targetInfos.some(t=>t.url==='chrome-extension://' + id + '/popup.html'))
  await exerciseTimeline(browser,site,id)
  await exerciseOnboarding(site)
  await exerciseForecast(site)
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
