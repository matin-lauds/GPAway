'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')
const vm = require('node:vm')
const origin = 'https://gpaway.cn'
const source = readFileSync('assets/liquid-glass-auth.js', 'utf8')
const validation = source.slice(source.indexOf('function validSyncGrade('), source.indexOf('/* GPAway Extension Direct Auto-Sync Bridge'))
const bridge = source.slice(source.indexOf('let scannedAccount ='), source.indexOf('/* Mobile navigation and course tabs */'))
const row = {code:'ENG 1300', term:'2026 Fall', grade:'P', state:'COMPLETED'}
const payload = {mode:'US', targetAccount:'one', cohort:2026, courses:[row]}

function app() {
  const shell = {hidden:false}
  const replies = new Map()
  const state = {writes:[], held:[], shown:[], dialogs:0, flushes:0, shell}
  let receive
  const window = {
    addEventListener(type, fn) { assert.equal(type,'message'); receive = fn },
    postMessage(msg, target) { assert.equal(target,origin); replies.set(msg.reqId,msg) },
    confirm() { state.dialogs++; return false },
    __gpawayActiveAccount:{keyId:'one', cloud:true},
    __gpawayCatalogLookup:code=>code==='OTHER 1111' ? null : {id:code,code,system:'US'},
    __gpawayChinaLookup:()=>({id:'critical',system:'China'}),
    __gpawayGetExistingSummary:()=>({us:{},china:{}}),
    __gpawayKeepUnmatched(items, opts) { state.held.push(...items); if (opts?.notify !== false) state.dialogs++ },
    __gpawaySyncKeanwise(items,year,term,held) {
      for (const item of items) {
        if (item.term==='2038 Fall') held.push(item)
        else state.writes.push(item)
      }
      return items.length-held.length
    },
    __gpawayCloud:{async flushNow() { state.flushes++; return {synced:true,revision:9} }}
  }
  state.window = window
  vm.runInNewContext(validation + '\n' + bridge, {
    get transitioning() { return !!state.transitioning },
    location:{origin}, window, document:{documentElement:{dataset:{lang:'zh'}},getElementById:id=>id==='app-shell'?shell:null},
    resolveActiveAccountLabel:()=>window.__gpawayActiveAccount?.keyId,
    showSyncCompleteDialog:items=>state.shown.push(...items),
    setTimeout(fn,ms) { assert.ok(ms < 15000); state.timeout = fn; return 1 },
    clearTimeout() { state.timeout = null }
  })
  async function request(type, data, from={}, reqId='gp_'+randomUUID()) {
    await receive({origin,source:window,...from,data:{type,reqId,payload:data}})
    return replies.get(reqId)
  }
  state.scan = id => request('GPAWAY_AUTH_STATUS_REQ',undefined,{},id)
  state.sync = (data=payload, from, id) => request('GPAWAY_AUTO_SYNC_REQ',data,from,id)
  return state
}

test('a stale GPAway tab cannot report old classes or write after another tab clears a term',async()=>{
  const a=app()
  a.window.__gpawayCourseDataCurrent=()=>false
  const stale=await a.scan()
  assert.equal(stale.error,'stale_data')
  assert.equal(stale.targetAccount,'one')
  assert.equal(stale.loggedIn,false)
  assert.equal(stale.existingCourses,undefined)
  a.window.__gpawayCourseDataCurrent=()=>true
  assert.equal((await a.scan()).loggedIn,true)
  a.window.__gpawayCourseDataCurrent=()=>false
  assert.equal((await a.sync()).error,'app_not_ready')
  assert.equal(a.writes.length,0)
})

test('the selected 11 courses save once without a second confirmation in the background tab', async()=>{
  const a=app()
  await a.scan()
  const courses = ['ENG 1300','ESL 0303','ESL 0305','GE 1000','MATH 2400','MATH 2415','ENG 1430','ESL 0403','ESL 0405','ECON 1021','CPS 1032']
    .map((code,i)=>i<5?{...row,code,grade:i<3?'P':'A'}:{code,term:i===5?'2027 Winter':'2027 Spring',grade:'',state:'REGISTERED_NOT_STARTED'})
  const result=await a.sync({...payload,courses})
  assert.equal(result.ok,true)
  assert.equal(result.imported,11)
  assert.equal(result.serverSynced,true)
  assert.equal(result.revision,9)
  assert.equal(a.flushes,1)
  assert.equal(a.dialogs,0)
  assert.deepEqual(a.shown.map(r=>r.code),courses.map(r=>r.code))
  await a.sync({...payload,courses},{},result.reqId)
  assert.equal(a.writes.length,11)
})

test('3.1.0 and 3.1.1 message IDs still work with the same scan and account checks',async()=>{
  const a=app()
  const legacyId=n=>'gp_a2bk1ofq5mh_'+(Date.now()+n)
  assert.equal(await a.scan('gp_invalid'),undefined)
  assert.equal((await a.scan(legacyId(0))).targetAccount,'one')
  assert.equal((await a.sync({...payload,targetAccount:'other'},{},legacyId(1))).error,'account_changed')
  assert.equal((await a.sync(payload,{},legacyId(2))).imported,1)
  assert.equal(a.dialogs,0)
  assert.equal(a.writes.length,1)
})

test('the receiver routes active course-only rows to the calendar and suppresses unfinished gap warnings',async()=>{
  const a=app()
  a.window.GPAwayTermPlanner={canonicalTerm:value=>value,scheduleGaps:()=>({time:true,dates:true})}
  let seen=0
  a.window.GPAwayCalendarPlanner={
    async preparePluginItems(items){seen++;items[0].schedule={}},
    finishSync(){return true}
  }
  await a.scan()
  const result=await a.sync({...payload,courses:[{...row,termCode:'2026FAW',grade:'',state:'IN_PROGRESS'}]})
  assert.equal(seen,1)
  assert.equal(result.calendarSyncing,true)
  assert.equal(result.pendingTimes,0)
  assert.equal(result.pendingDates,0)
})

test('a legacy full KeanWISE code in one field retains its section, and conflicting fields are held',async()=>{
  const a=app()
  a.window.GPAwayTermPlanner=require('../assets/term-planner-store')
  a.window.GPAwayCalendarPlanner={async preparePluginItems(){}}
  await a.scan()
  const entry={...row,code:'MATH*2400*W03',grade:'',state:'IN_PROGRESS'}
  assert.equal((await a.sync({...payload,courses:[entry]})).imported,1)
  assert.equal(a.writes[0].code,'MATH 2400')
  assert.equal(a.writes[0].section,'W03')
  assert.equal((await a.sync({...payload,courses:[{...entry,section:'W02'}]})).imported,0)
})

test('a title-only active section requires a real term, a campus and explicit preview, never a grade',async()=>{
  const a=app()
  a.window.GPAwayTermPlanner=require('../assets/term-planner-store')
  await a.scan()
  const noCode={code:'',grade:'',term:'2026 Fall',termCode:'2026FAW',state:'IN_PROGRESS',title:'Calculus',missingCode:true}
  for (const change of [{missingCode:false},{grade:'A'},{state:'PLANNED'},{title:' '},{termCode:''},{termCode:'2027SPW'}]){
    assert.equal((await a.sync({...payload,courses:[{...noCode,...change}]})).error,'invalid_courses')
  }
  assert.equal(a.writes.length,0)
  const res=await a.sync({...payload,courses:[{...noCode,meetings:[{}],faculty:['Fixture']}]})
  assert.equal(res.pendingCodes,1)
  assert.equal(a.writes[0].missingCode,true)
  assert.ok(!a.writes[0].faculty && !a.writes[0].meetings)
})

test('a newly opened background tab reports pending until the account and course data are ready',async()=>{
  const a=app()
  a.transitioning=true
  a.shell.hidden=true
  const starting=await a.scan()
  assert.equal(starting.loggedIn,false)
  assert.equal(starting.bootPending,true)
  assert.equal(starting.existingCourses,undefined)
  a.shell.hidden=false
  a.transitioning=false
  assert.equal((await a.scan()).loggedIn,true)
  a.transitioning=true
  assert.equal((await a.sync()).error,'not_logged_in')
  assert.equal(a.writes.length,0)
})

test('only the scanned account in the same visible app shell can accept an import',async()=>{
  const a=app()
  assert.equal((await a.sync()).error,'account_changed')
  await a.scan()
  assert.equal(await a.sync(payload,{source:{}}),undefined)
  assert.equal(await a.sync(payload,{origin:'https://qa.kean.edu'}),undefined)
  assert.equal((await a.sync({...payload,targetAccount:'other'})).error,'account_changed')
  a.window.__gpawayActiveAccount={keyId:'one',cloud:true}
  assert.equal((await a.sync()).error,'account_changed')
  a.shell.hidden=true
  assert.equal((await a.sync()).error,'not_logged_in')
  assert.equal((await a.scan()).existingCourses,undefined)
  assert.equal(a.writes.length,0)
})

test('term calibration stays bound to the scan, including while class times are loading',async()=>{
  const a=app()
  let term='0-秋季',year=2026
  a.window.__gpawayGetCurrentTerm=()=>term
  a.window.__gpawayGetEnrollmentYear=()=>year
  await a.scan()
  term='0-春季'
  assert.equal((await a.sync()).error,'source_changed')
  await a.scan()
  year=2025
  assert.equal((await a.sync()).error,'source_changed')
  await a.scan()
  assert.equal((await a.sync()).error,'source_changed') // older popup still has the original entry year
  const fresh={...payload,cohort:year,courses:[{...row,section:'W01'}]}
  a.window.GPAwayCalendarPlanner={async preparePluginItems(){term='1-秋季'}}
  assert.equal((await a.sync(fresh)).error,'source_changed')
  assert.equal(a.writes.length,0)
  assert.equal(a.flushes,0)
  await a.scan()
  assert.equal((await a.sync(fresh)).imported,1)
})

test('a legacy scan without a term cannot fall back to the displayed semester',async()=>{
  const a=app()
  await a.scan()
  const unknown={...row,term:''}
  const result=await a.sync({...payload,courses:[unknown,{...row,term:undefined},row]})
  assert.equal(result.skippedCount,2)
  assert.equal(result.imported,1)
  assert.deepEqual(a.writes.map(r=>r.term),['2026 Fall'])
  assert.equal((await a.sync({...payload,mode:'CHINA',courses:[unknown]})).imported,0)
  assert.equal(a.flushes,1)
})

test('planned imports may only revisit one ungraded plan for that exact campus, term and section',async()=>{
  const a=app()
  const old={section:'WHS01',termCode:'2026FAW',planned:true,synced:false,hasTime:false}
  let saved={status:0,schedules:[old]}
  a.window.__gpawayGetExistingSummary=()=>({byTerm:{'2026 Fall|ENG 1300':saved},us:{}})
  a.window.GPAwayTermPlanner={canonicalTerm:code=>code}
  a.window.GPAwayCalendarPlanner={async preparePluginItems(){}}
  const item={...row,state:'PLANNED',grade:'',section:'WHS01',termCode:'2026FAW'}
  await a.scan()
  for(const other of [{...item,section:'WHS02'},{...item,termCode:'2026FA'},{...item,termCode:''}]){
    assert.equal((await a.sync({...payload,courses:[other]})).skippedCount,1)
  }
  for(const change of [{grade:'A'},{status:1},{multipleRegistrations:true},{schedules:[old,old]},
    {schedules:[{...old,synced:true}]},{schedules:[{...old,planned:false}]}]){
    saved={status:0,schedules:[old],...change}
    assert.equal((await a.sync({...payload,courses:[item]})).skippedCount,1)
  }
  assert.equal(a.writes.length,0)
  saved={status:0,schedules:[old]}
  assert.equal((await a.sync({...payload,courses:[item]})).imported,1)
  assert.equal(a.writes.length,1)
})

test('planned alternatives and unrelated section withdrawals leave saved registrations intact',async()=>{
  const a=app()
  const saved={status:0,schedules:[{section:'W01',termCode:'2026FAW'}]}
  a.window.__gpawayGetExistingSummary=()=>({
    byTerm:{'2026 Fall|ENG 1300':saved},us:{'CPS 1032':{status:1}},china:{critical:{status:1}}
  })
  a.window.GPAwayTermPlanner={canonicalTerm:code=>code}
  a.window.GPAwayCalendarPlanner={async preparePluginItems(){}}
  const planned={...row,state:'PLANNED',grade:'',section:'W02'}
  const dropped={...planned,state:'dropped',section:'W01',termCode:'2026FAW'}
  await a.scan()
  for(const item of [planned,{...planned,code:'CPS 1032'},{...dropped,section:'W03'},
    {...dropped,termCode:'2026FA'},{...dropped,section:''}]){
    assert.equal((await a.sync({...payload,courses:[item]})).skippedCount,1)
  }
  assert.equal((await a.sync({...payload,mode:'CHINA',courses:[planned]})).skippedCount,1)
  assert.equal(a.writes.length,0)
  assert.equal(a.flushes,0)
  for(const item of [dropped,{...planned,state:'REGISTERED_NOT_STARTED'},{...planned,code:'MATH 1010'}]){
    assert.equal((await a.sync({...payload,courses:[item]})).imported,1)
  }
  assert.equal(a.flushes,3)
})

test('the bridge keeps both selected changes for a campus switch and protects manual sections',async()=>{
  const a=app()
  const schedules=[
    {termCode:'2026FAW',section:'01',synced:true},
    {termCode:'2026FAW',section:'02',synced:false},
    {termCode:'2026FA',section:'01',synced:true}
  ]
  a.window.__gpawayGetExistingSummary=()=>({byTerm:{'2026 Fall|ENG 1300':{schedules}}})
  a.window.GPAwayTermPlanner={canonicalTerm:code=>code}
  a.window.GPAwayCalendarPlanner={async preparePluginItems(){}}
  const active={...row,state:'REGISTERED_NOT_STARTED',grade:'',section:'01',termCode:'2026FA'}
  const old={...active,termCode:'2026FAW',state:'dropped'}
  await a.scan()
  assert.equal((await a.sync({...payload,courses:[active,old]})).imported,2)
  assert.deepEqual(a.writes.map(r=>r.termCode),['2026FA','2026FAW'])
  for(const item of [{...old,section:'02'},{...old,termCode:''}]){
    assert.equal((await a.sync({...payload,courses:[item]})).skippedCount,1)
  }
  assert.equal(a.writes.length,2)
})

test('invalid grades and incomplete scans fail before writes, without being called cancellations',async()=>{
  const a=app()
  await a.scan()
  const bad=await a.sync({...payload,courses:[row,{...row,code:'GE 1000',grade:'101'}]})
  assert.equal(bad.error,'invalid_grade')
  assert.equal(bad.code,'GE 1000')
  for (const courses of [[],[null],[{...row,state:'unknown'}],[{...row,grade:{}}]])
    assert.equal((await a.sync({...payload,courses})).error,'invalid_courses')
  assert.equal(a.writes.length,0)
  assert.equal(a.flushes,0)
  assert.equal(a.dialogs,0)
})

test('unmatched courses and term conflicts stay out of the success list and never open a background alert',async()=>{
  const a=app()
  await a.scan()
  const result=await a.sync({...payload,courses:[row,{...row,term:'2038 Fall'},{...row,code:'OTHER 1111'}]})
  assert.equal(result.skippedCount,2)
  assert.equal(result.imported,1)
  assert.equal(a.shown.length,1)
  assert.equal(a.held.length,2)
  assert.equal(a.dialogs,0)
})

test('slow writes, failed flushes and missing cloud support acknowledge only the local save',async()=>{
  for (const scenario of ['slow','offline','missing','conflict']) {
    const a=app()
    await a.scan()
    a.window.__gpawayCloud.flushNow = {
      slow:()=>new Promise(()=>{}), offline:()=>Promise.reject(Error('offline')), missing:undefined, conflict:()=>({synced:false})
    }[scenario]
    const pending=a.sync()
    if (scenario==='slow') a.timeout()
    const result=await pending
    assert.equal(result.ok,true)
    assert.equal(result.serverSynced,false)
    assert.equal(result.imported,1)
    assert.equal(a.writes.length,1)
  }
})

test('the app rejects concurrent imports and does not show a prior account’s results after a switch',async()=>{
  const a=app()
  await a.scan()
  let finish
  a.window.__gpawayCloud.flushNow=()=>new Promise(resolve=>{finish=resolve})
  const first=a.sync()
  assert.equal((await a.sync()).error,'sync_in_progress')
  a.window.__gpawayActiveAccount={keyId:'two',cloud:true}
  finish({synced:true})
  assert.equal((await first).error,'account_changed')
  assert.equal(a.writes.length,1)
  assert.equal(a.shown.length,0)
})

test('only the older hosted popup rechecks selected rows before passing them to the extension',async()=>{
  const popup=readFileSync('assets/plugin-ui/popup.js','utf8')
  const extensionOrigin='chrome-extension://fixture'
  const location={origin}
  const first={...row,grade:'',state:'REGISTERED_NOT_STARTED',section:'W01'}
  const other={...row,code:'CPS 1032'}
  const extractedData={mode:'US',courses:[first,other]}
  const selected=[{...first,state:'IN_PROGRESS',isUpdate:true}]
  let fresh,scans=0
  const check=vm.runInNewContext(popup.slice(popup.indexOf('const rowKey ='),popup.indexOf('async function confirmImport('))+'\ncheckHostedSelection',{
    location,extensionOrigin,extractedData,calibratedTerm:null,
    rpc:async action=>{
      assert.equal(action,'SCAN_ACTIVE_TAB')
      scans++
      return fresh
    }
  })
  for(const changes of [{term:'2027 Spring'},{section:'W02'},{grade:'A'},{state:'dropped'}]){
    fresh={ok:true,data:{mode:'US',courses:[{...first,...changes},other]}}
    assert.equal(await check(selected),false)
  }
  fresh={ok:true,data:{mode:'US',courses:[{...other,grade:'A'},first]}}
  assert.equal(await check(selected),true)
  fresh={ok:false}
  assert.equal(await check(selected),false)
  location.origin=extensionOrigin
  assert.equal(await check(selected),true)
  assert.equal(scans,6)
})

test('the site receipt distinguishes a successful withdrawal from an active class',()=>{
  const code=source.slice(source.indexOf('function showSyncCompleteDialog('),source.indexOf('let scannedAccount ='))
  const element=()=>({children:[],appendChild(child){this.children.push(child)}})
  const list=element()
  const document={createElement:element,getElementById:id=>id==='sync-complete-list'?list:{open:true}}
  const show=vm.runInNewContext(code+'\nshowSyncCompleteDialog',{document})
  const rows=['dropped','IN_PROGRESS','REGISTERED_NOT_STARTED','PLANNED'].map(state=>({...row,grade:'',state}))
  show([...rows,row],'US',true)
  const pills=list.children.map(item=>item.children.at(-1).children[0])
  assert.deepEqual(pills.map(p=>p.textContent),['已退课','在读','已注册未开课','计划中','成绩 P'])
  assert.doesNotMatch(pills[0].className,/is-progress/)
})

test('the receipt uses the matched section or the scanned term to identify Wenzhou',()=>{
  const code=source.slice(source.indexOf('function showSyncCompleteDialog('),source.indexOf('let scannedAccount ='))
  const element=()=>({children:[],appendChild(child){this.children.push(child)}})
  const list=element()
  const document={createElement:element,getElementById:id=>id==='sync-complete-list'?list:{open:true}}
  const window={GPAwayTermPlanner:require('../assets/term-planner-store')}
  const show=vm.runInNewContext(code+'\nshowSyncCompleteDialog',{document,window})
  show([{...row,schedule:{termCode:'2026FAW'}},{...row,termCode:'26/FAWZ'},{...row,termCode:'2026FA'}],'US',true)
  assert.deepEqual(list.children.map(item=>item.children[0].children[1].textContent),
    ['Fall 2026 Wenzhou','Fall 2026 Wenzhou','Fall 2026'])
})

test('popup calibration preserves campus dates and explicit not-started labels within the current term',()=>{
  const popup=readFileSync('assets/plugin-ui/popup.js','utf8')
  const apply=vm.runInNewContext(popup.slice(popup.indexOf('function termOrder('),popup.indexOf('function displayLabelForCourse('))+'\napplyCalibration')
  const course={term:'2027 Spring',termCode:'2027SPW',state:'REGISTERED_NOT_STARTED'}
  const status=extra=>apply([{...course,...extra}],{ord:20272},new Date('2027-03-10T16:15:00Z'))[0].state
  assert.equal(status({notStarted:true}),'REGISTERED_NOT_STARTED')
  assert.equal(status({startDate:'2027-03-12'}),'REGISTERED_NOT_STARTED')
  assert.equal(status({startDate:'2027-03-11'}),'IN_PROGRESS')
  assert.equal(status({startDate:'2027-03-11',state:'IN_PROGRESS',termCode:'2027SP'}),'REGISTERED_NOT_STARTED')
  assert.equal(status({startDate:'2027-04-31'}),'IN_PROGRESS')
  assert.equal(status({}),'IN_PROGRESS')
  assert.equal(status({state:'PLANNED'}),'PLANNED')
  assert.equal(status({term:'2027 Fall',state:'IN_PROGRESS'}),'REGISTERED_NOT_STARTED')
})

test('a converted numeric grade is not proposed again on the next scan',()=>{
  const popup=readFileSync('assets/plugin-ui/popup.js','utf8')
  const diff=vm.runInNewContext(popup.slice(popup.indexOf('function resolveChinaId('),popup.indexOf('function termOrder('))+'\ncomputeSyncDiff')
  const course={...row,code:'CNCC 2401',grade:'95.00'}
  const existing={china:{critical:{status:2,score:'95',grade:'A'}}}
  assert.equal(diff([course],'CHINA',existing).length,0)
  assert.equal(diff([{...course,grade:'96'}],'CHINA',existing).length,1)
})

function syncFixture(){
  const core=readFileSync('assets/core-app.js','utf8')
  const source=core.slice(core.indexOf('const Retakes ='),core.indexOf('function courseFlags('))+
    core.slice(core.indexOf('const seasonRank ='),core.indexOf('window.__gpawayGetExistingSummary ='))+
    core.slice(core.indexOf('window.__gpawaySyncKeanwise ='),core.indexOf('  render()',core.indexOf('return { count, term }')))
  const ctx={
    data:{US:{records:{}},registrations:{}},
    Core:{currentTermKey:d=>d.currentTerm,getRecord:(d,system,id)=>({...d[system].records[id]})},
    window:{__gpawayCatalogLookup:code=>({code,system:'US',id:code})},
    saveData:d=>{ctx.data=d},render(){},selectPlanningTerm:term=>{ctx.registrationTerm=term},registrationTerm:'0-秋季'
  }
  vm.runInNewContext(source,ctx)
  return ctx
}

test('a legacy empty profile can infer its entry year by syncing the selected current semester only',()=>{
  const ctx=syncFixture()
  ctx.data.currentTerm='1-春季'
  const current={code:'CPS 1032',term:'2027 Spring',grade:'',state:'REGISTERED_NOT_STARTED'}
  assert.equal(ctx.window.__gpawaySyncKeanwise([current],null),1)
  assert.equal(ctx.data.enrollmentYear,2025)
  assert.equal(ctx.data.currentTerm,'1-春季')
  assert.equal(ctx.data.registrations['1-春季'][0],current.code)
})

test('future registrations stay in their own terms without moving the current term forward',()=>{
  const ctx=syncFixture()
  const sync=ctx.window.__gpawaySyncKeanwise
  const winter={code:'MATH 2415',term:'2027 Winter',grade:'',state:'REGISTERED_NOT_STARTED'}
  const spring={...winter,code:'CPS 1032',term:'2027 Spring'}
  assert.equal(sync([row,winter,spring],2026),3)
  assert.equal(ctx.data.currentTerm,'0-秋季')
  assert.equal(ctx.data.registrations['0-冬季'][0],winter.code)
  assert.equal(ctx.data.registrations['0-春季'][0],spring.code)
  assert.equal(ctx.data.US.records[winter.code].status,0)
  assert.equal(ctx.data.US.records[row.code].grade,'P')
  const original=JSON.stringify(ctx.data)
  const held=[]
  assert.equal(sync([{...row,term:'2027 Spring',grade:'B'}],2026,null,held),0)
  assert.equal(held.length,1)
  assert.equal(JSON.stringify(ctx.data),original)
  ctx.saveData=()=>{ throw Error('storage unavailable') }
  assert.throws(()=>sync([{...row,grade:'A'}],2026),/storage unavailable/)
  assert.equal(JSON.stringify(ctx.data),original)
})

test('only active or upcoming sections count toward missing meeting warnings on a mixed transcript import',async()=>{
  const a=app()
  a.window.GPAwayCalendarPlanner={async preparePluginItems(items){for(const item of items)item.schedule={}}}
  a.window.GPAwayTermPlanner={scheduleGaps:()=>({time:true,dates:true})}
  await a.scan()
  const courses=[{...row,section:'W01'},{...row,code:'MATH 1010',state:'IN_PROGRESS',grade:'',section:'W02'}]
  const result=await a.sync({...payload,courses})
  assert.equal(result.ok,true)
  assert.equal(result.imported,2)
  assert.equal(result.pendingTimes,1)
  assert.equal(result.pendingDates,1)
})

test('guide and degree-plan CNCC codes match the same slots without relying on the course title',()=>{
  const core=readFileSync('assets/core-app.js','utf8')
  const popup=readFileSync('assets/plugin-ui/popup.js','utf8')
  const popupSlot=vm.runInNewContext(popup.slice(popup.indexOf('function resolveChinaId('),popup.indexOf('function targetStatusForItem('))+'\nresolveChinaId')
  const ids=['critical','society','history','culture','thought','policy','security']
  const ctx={window:{},plan:{China:[...ids,'pe1'].map(id=>({id,name:id}))},data:{China:{records:{}}}}
  const start=core.indexOf('window.__gpawayChinaLookup =')
  vm.runInNewContext(core.slice(start,core.indexOf('\n  }',start)+4),ctx)
  for(const [i,id] of ids.entries()){
    for(const prefix of ['CNCC 240','CNCC 250']){
      const code=prefix+(i+1)
      assert.equal(popupSlot(code),id)
      assert.equal(ctx.window.__gpawayChinaLookup(code).id,id)
    }
  }
  assert.equal(ctx.window.__gpawayChinaLookup('321008').id,'pe1')
  assert.equal(ctx.window.__gpawayChinaLookup('321014'),null)
})
