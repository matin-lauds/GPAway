'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')
const vm = require('node:vm')
const origin = 'https://gpaway.cn'
const source = readFileSync('assets/liquid-glass-auth.js', 'utf8')
const validation = source.slice(source.indexOf('function validSyncGrade('), source.indexOf('function renderKwPreview('))
const bridge = source.slice(source.indexOf('let scannedAccount ='), source.indexOf('const pluginDlDialog ='))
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

test('a converted numeric grade is not proposed again on the next scan',()=>{
  const popup=readFileSync('assets/plugin-ui/popup.js','utf8')
  const diff=vm.runInNewContext(popup.slice(popup.indexOf('function resolveChinaId('),popup.indexOf('function termOrder('))+'\ncomputeSyncDiff')
  const course={...row,code:'CNCC 2401',grade:'95.00'}
  const existing={china:{critical:{status:2,score:'95',grade:'A'}}}
  assert.equal(diff([course],'CHINA',existing).length,0)
  assert.equal(diff([{...course,grade:'96'}],'CHINA',existing).length,1)
})

test('future registrations stay in their own terms without moving the current term forward',()=>{
  const core=readFileSync('assets/core-app.js','utf8')
  const source=core.slice(core.indexOf('const Retakes ='),core.indexOf('function courseFlags('))+
    core.slice(core.indexOf('const seasonRank ='),core.indexOf('window.__gpawayGetExistingSummary ='))+
    core.slice(core.indexOf('window.__gpawaySyncKeanwise ='),core.indexOf('  render()',core.indexOf('return { count, term }')))
  const ctx={
    data:{US:{records:{}},registrations:{}},
    Core:{currentTermKey:d=>d.currentTerm,getRecord:(d,system,id)=>({...d[system].records[id]})},
    window:{__gpawayCatalogLookup:code=>({code,system:'US',id:code})},
    saveData:d=>{ctx.data=d},render(){},registrationTerm:'0-秋季'
  }
  vm.runInNewContext(source,ctx)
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
