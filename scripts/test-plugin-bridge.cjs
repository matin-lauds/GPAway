'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const vm = require('node:vm')
const appOrigin = 'https://gpaway.cn'
const origin = 'chrome-extension://fixture'
const script = name => readFileSync('assets/plugin/'+name, 'utf8')
const row = {code:'ACCT 2200', title:'Accounting', term:'2026 Fall', grade:'A', state:'COMPLETED'}
const payload = {mode:'US', courses:[row]}

function bridge() {
  const target = {id:2, url:appOrigin+'/app/settings/sync'}
  const source = {id:3, url:'https://qa.kean.edu/grades'}
  const control = {target, source, apps:[target], checks:[], writes:[], account:'student-one', scan:()=>({ok:true,data:payload})}
  let receive, sequence = 0
  const replies = new Map()
  const frame = {contentWindow:{postMessage(msg, dest) {
    assert.equal(dest,origin)
    replies.set(msg.reqId,msg.result)
  }}}
  const tabs = {
    async query(options) { return options.url ? control.apps : [source] },
    async get(id) { return id === source.id ? source : control.apps.find(tab=>tab.id===id) },
    async sendMessage(id, msg) {
      if (msg.type === 'GPAWAY_CHECK_AUTH') {
        control.checks.push(id)
        if (control.auth) return control.auth(id)
        return {ok:true, loggedIn:!!control.account, targetAccount:control.account}
      }
      if (msg.type === 'KEANWISE_EXTRACT') return structuredClone(await control.scan())
      if (msg.type === 'GPAWAY_AUTO_SYNC') {
        control.writes.push({id,...msg.payload})
        if (control.lost) throw Error('lost receipt')
        if (control.receipt) return control.receipt()
        return {ok:true,imported:msg.payload.courses.length}
      }
    }
  }
  vm.runInNewContext(script('popup.js'), {
    window:{addEventListener(type,fn){if(type==='message') receive=fn},close(){control.closed=true}},
    location:{origin:'chrome-extension://fixture'}, document:{getElementById:()=>frame},
    chrome:{tabs,scripting:{executeScript:async()=>{control.injected=true}}}, URL,setTimeout,clearTimeout
  })
  control.call = async (action, data, from={}) => {
    const reqId='rpc_'+(++sequence)
    await receive({source:frame.contentWindow,origin,...from,data:{reqId,type:'GP_BRIDGE_REQ',action,payload:data}})
    return replies.get(reqId)
  }
  control.start = async () => {
    assert.equal((await control.call('CHECK_AUTH')).loggedIn,true)
    assert.equal((await control.call('SCAN_ACTIVE_TAB')).ok,true)
  }
  return control
}

const stale = {ok:false,loggedIn:false,error:'stale_data',targetAccount:'student-one'}
const fresh = {ok:true,loggedIn:true,targetAccount:'student-one'}
const appTab = (id,lastAccessed) => ({id,lastAccessed,url:appOrigin+'/app'})

test('Clear term offers the five graded sections as new imports from the most recently used tab',async()=>{
  const b=bridge()
  const courses=['A','A-','B+','P','A'].map((grade,i)=>({
    ...row,grade,code:'TEST '+(2020+i),termCode:'2026FAW',section:'W01',source:'timeline'
  }))
  // Clearing a term removes the registrations from the bridge summary. The
  // original academic record remains on the site and is not sent as a match.
  const history=Object.fromEntries(courses.map(c=>[c.code,{status:2,grade:c.grade}]))
  const summary=registered=>{
    const us={},byTerm={}
    for(const c of registered){
      const info={...history[c.code],hasSchedule:true,schedules:[{section:c.section,termCode:c.termCode,hasTime:true}]}
      us[c.code]=byTerm[c.term+'|'+c.code]=info
    }
    return {us,byTerm}
  }
  b.apps.push(appTab(4,100),{id:5,lastAccessed:200,url:appOrigin+'/apple'})
  b.auth=id=>({...fresh,existingCourses:summary(id===4?[]:courses)})
  b.scan=()=>({ok:true,data:{mode:'US',courses}})
  const auth=await b.call('CHECK_AUTH')
  assert.deepEqual(b.checks,[4])
  const ui=readFileSync('assets/plugin-ui/popup.js','utf8')
  const diff=vm.runInNewContext(ui.slice(ui.indexOf('function resolveChinaId('),ui.indexOf('function termOrder('))+'\ncomputeSyncDiff')
  const scanned=await b.call('SCAN_ACTIVE_TAB')
  assert.equal(diff(scanned.data.courses,'US',summary(courses)).length,0)
  const selected=diff(scanned.data.courses,'US',auth.existingCourses)
  assert.equal(selected.length,5)
  assert.ok(selected.every(c=>c.isUpdate===false && c.grade===history[c.code].grade))
  // The scan stays bound to this tab even if a different tab later becomes active.
  b.target.lastAccessed=300
  await b.call('CHECK_AUTH')
  assert.deepEqual(b.checks,[4,4])
  assert.equal((await b.call('SYNC_TO_GPAWAY',{mode:'US',courses:selected})).imported,5)
  assert.equal(b.writes[0].id,4)
  assert.ok(b.writes[0].courses.every(c=>c.isUpdate===false && c.grade===history[c.code].grade))
})

test('a stale tab can be replaced only by a fresh tab for the same account',async()=>{
  const b=bridge()
  b.target.lastAccessed=500
  b.apps.push(appTab(4,100),appTab(5,300),appTab(6,400))
  b.auth=id=>id===6?{...fresh,targetAccount:'student-two'}:id===4?fresh:stale
  await b.start()
  assert.deepEqual(b.checks,[2,6,5,4])
  assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,true)
  assert.equal(b.writes[0].id,4)
  assert.equal(b.writes[0].targetAccount,'student-one')
})

test('without a matching fresh account the stale result reaches the UI and blocks sync',async()=>{
  for(const candidate of [null,{...fresh,targetAccount:'student-two'},stale,{...fresh,bootPending:true}]){
    const b=bridge()
    b.target.lastAccessed=100
    if(candidate)b.apps.push(appTab(4,10))
    b.auth=id=>id===2?stale:candidate
    const result=await b.call('CHECK_AUTH')
    assert.equal(result.error,'stale_data')
    assert.equal(result.loggedIn,false)
    assert.equal(result.targetAccount,'student-one')
    assert.deepEqual(b.checks,candidate?[2,4]:[2])
    assert.equal((await b.call('SCAN_ACTIVE_TAB')).ok,false)
    assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,false)
    assert.equal(b.writes.length,0)
  }
})

test('a stale result without an account never selects another tab',async()=>{
  const b=bridge()
  b.target.lastAccessed=100
  b.apps.push(appTab(4,10))
  b.auth=id=>id===2?{...stale,targetAccount:''}:fresh
  assert.equal((await b.call('CHECK_AUTH')).error,'stale_data')
  assert.deepEqual(b.checks,[2])
  assert.equal((await b.call('SCAN_ACTIVE_TAB')).ok,false)
})

test('moving to a fresh tab for the same account invalidates selections from the stale tab',async()=>{
  const b=bridge()
  await b.start()
  b.apps.push(appTab(4,10))
  b.auth=id=>id===2?stale:fresh
  assert.equal((await b.call('CHECK_AUTH')).loggedIn,true)
  assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,false)
  assert.equal(b.writes.length,0)
  assert.equal((await b.call('SCAN_ACTIVE_TAB')).ok,true)
  assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,true)
  assert.equal(b.writes[0].id,4)
})

test('a late fallback cannot replace a newer account check',async()=>{
  const b=bridge()
  b.target.lastAccessed=100
  b.apps.push(appTab(4,10))
  let finish
  b.auth=id=>id===2?stale:new Promise(resolve=>{finish=resolve})
  const pending=b.call('CHECK_AUTH')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(typeof finish,'function')
  b.auth=()=>fresh
  await b.start()
  finish(fresh)
  assert.equal((await pending).ok,false)
  assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,true)
  assert.equal(b.writes[0].id,2)
})

test('only GPAway has permanent access, the course reader runs on explicit action with local selectors',()=>{
  const manifest = JSON.parse(script('manifest.json'))
  assert.deepEqual(manifest.permissions,['activeTab','scripting'])
  assert.deepEqual(manifest.host_permissions,[appOrigin+'/*'])
  assert.deepEqual(manifest.content_scripts.flatMap(c=>c.matches),manifest.host_permissions)
  assert.doesNotMatch(script('content-keanwise.js'),/\b(?:fetch|XMLHttpRequest|sendBeacon|msg\.rules)\b|\.(?:click|submit|requestSubmit)\s*\(/)
  for (const entry of [...manifest.content_scripts,{js:['content-keanwise.js']}]) {
    const listeners=[]
    const context = vm.createContext({
      window:{postMessage(){},addEventListener(){}}, location:new URL(entry.js[0]==='content-gpaway.js'?appOrigin+'/app':'https://qa.kean.edu/'),
      chrome:{runtime:{getManifest:()=>manifest,id:'local',onMessage:{addListener:fn=>listeners.push(fn)}}}
    })
    for(let i=0;i<2;i++) vm.runInContext(script(entry.js[0]),context)
    assert.equal(listeners.length,1)
    for(const type of ['GPAWAY_CHECK_AUTH','GPAWAY_AUTO_SYNC','KEANWISE_EXTRACT'])
      assert.equal(listeners[0]({type,payload},{id:'foreign'},assert.fail),undefined)
  }
})

test('popup accepts only the displayed frame and only original, distinct scanned rows',async()=>{
  const b = bridge()
  await b.start()
  for(const from of [{source:{}},{origin:appOrigin}])
    assert.equal(await b.call('SYNC_TO_GPAWAY',payload,from),undefined)
  for(const selection of [[], [row,row], [{...row,grade:'B'}], [{...row,state:'IN_PROGRESS'}], [{...row,title:'different'}], [{...row,section:'W02'}], [{...row,termCode:'2027SPW'}]])
    assert.equal((await b.call('SYNC_TO_GPAWAY',{mode:'US',courses:selection})).ok,false)
  assert.equal((await b.call('SYNC_TO_GPAWAY',{...payload,mode:'CHINA'})).ok,false)
  assert.equal(b.writes.length,0)
  assert.equal((await b.call('SYNC_TO_GPAWAY',{...payload,courses:[{...row,untrusted:'x'}],targetAccount:'other'})).ok,true)
  assert.equal(b.writes.length,1)
  assert.equal(b.writes[0].id,2)
  assert.equal(b.writes[0].targetAccount,'student-one')
  assert.equal(b.writes[0].courses[0].untrusted,undefined)
})

test('switching accounts, changing either page or a failed scan prevents stale imports', async()=>{
  for(const scenario of ['logout','switch','source','destination','failed','http','unrelated']) {
    const b=bridge()
    await b.start()
    if (scenario==='logout' || scenario==='switch') {
      b.account=scenario==='switch'?'student-two':null
      await b.call('CHECK_AUTH')
    }
    if (scenario==='source') b.source.url+='?page=2'
    if (scenario==='destination') b.target.url=appOrigin+'/apple'
    if (scenario==='failed') b.scan=()=>({ok:false})
    if (scenario==='http') b.source.url='http://qa.kean.edu/'
    if (scenario==='unrelated') b.source.url='https://example.invalid/'
    if (['failed','http','unrelated'].includes(scenario)) assert.equal((await b.call('SCAN_ACTIVE_TAB')).ok,false)
    assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,false,scenario)
    assert.equal(b.writes.length,0)
  }
})

test('a late scan cannot replace a newer result and a lost sync response is never replayed', async()=>{
  const b=bridge()
  await b.start()
  let finish
  const pending = new Promise(resolve=>{finish=resolve})
  b.scan=()=>pending
  const stale=b.call('SCAN_ACTIVE_TAB')
  await new Promise(resolve=>{setImmediate(resolve)})
  const next={mode:'US',courses:[{...row,grade:'B'}]}
  b.scan=()=>({ok:true,data:next})
  assert.equal((await b.call('SCAN_ACTIVE_TAB')).ok,true)
  finish({ok:true,data:payload})
  assert.equal((await stale).ok,false)
  assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,false)
  b.lost=true
  assert.equal((await b.call('SYNC_TO_GPAWAY',next)).ok,false)
  b.lost=false
  assert.equal((await b.call('SYNC_TO_GPAWAY',next)).ok,false)
  assert.equal(b.writes.length,1)
  assert.equal(b.injected,undefined)
})

test('分批确认只消耗已完成的一批，剩余课程绑定同一账号和页面',async()=>{
  const b=bridge()
  const other={...row,code:'ACCT 2210',section:'W01'}
  b.scan=()=>({ok:true,data:{mode:'US',courses:[row,other]}})
  await b.start()
  assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).imported,1)
  assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,false)
  assert.equal((await b.call('SYNC_TO_GPAWAY',{mode:'US',courses:[other]})).imported,1)
  assert.deepEqual(b.writes.map(item=>item.courses[0].code),[row.code,other.code])
})

test('确认时原网址内的学期、分数、时间或用户内容变化会撤销扫描',async()=>{
  for (const change of [[],[{...row,term:'2027 Spring'}],[{...row,grade:'C'}],
    [{...row,meetings:[{days:[1],startMin:655,endMin:720}]}]]) {
    const b=bridge()
    await b.start()
    b.scan=()=>({ok:true,data:{mode:'US',courses:change}})
    assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).error,'source_changed')
    b.scan=()=>({ok:true,data:payload})
    assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,false)
    assert.equal(b.writes.length,0)
  }
})

test('复核期间切换账号或者同时重复确认不会写入另一份扫描',async()=>{
  const b=bridge()
  await b.start()
  let finish
  b.scan=()=>new Promise(resolve=>{finish=resolve})
  const first=b.call('SYNC_TO_GPAWAY',payload)
  assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,false)
  b.account='another-fixture'
  await b.call('CHECK_AUTH')
  finish({ok:true,data:payload})
  assert.equal((await first).error,'account_changed')
  assert.equal(b.writes.length,0)
})

test('明确取消或未通过分数校验后可重试，回执不明时必须重新扫描',async()=>{
  for(const error of ['cancelled','invalid_grade','account_changed','timeout','sync_failed','sync_in_progress','missing']){
    const b=bridge()
    await b.start()
    b.receipt=()=>error==='missing'?undefined:{ok:false,error}
    assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,false)
    b.receipt=null
    const retry=['cancelled','invalid_grade'].includes(error)
    assert.equal((await b.call('SYNC_TO_GPAWAY',payload)).ok,retry,error)
    assert.equal(b.writes.length,retry?2:1)
  }
})

test('部分写入后不重放原批次，未勾选课程仍可导入',async()=>{
  const b=bridge()
  const second={...row,code:'ART 1200'},third={...row,code:'ART 1400'}
  b.scan=()=>({ok:true,data:{mode:'US',courses:[row,second,third]}})
  await b.start()
  b.receipt=()=>({ok:true,imported:1,skippedCount:1})
  const selected={mode:'US',courses:[row,second]}
  assert.equal((await b.call('SYNC_TO_GPAWAY',selected)).imported,1)
  b.receipt=null
  assert.equal((await b.call('SYNC_TO_GPAWAY',selected)).ok,false)
  assert.equal((await b.call('SYNC_TO_GPAWAY',{mode:'US',courses:[third]})).imported,1)
  assert.equal(b.writes.length,2)
})

test('复核尚未完成就关闭弹窗会取消待发送的数据',async()=>{
  const b=bridge()
  await b.start()
  let finish
  b.scan=()=>new Promise(resolve=>{finish=resolve})
  const pending=b.call('SYNC_TO_GPAWAY',payload)
  assert.equal((await b.call('CLOSE_POPUP')).ok,true)
  finish({ok:true,data:payload})
  assert.equal((await pending).ok,false)
  assert.equal(b.closed,true)
  assert.equal(b.writes.length,0)
})
