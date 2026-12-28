'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const vm = require('node:vm')
const origin = 'https://gpaway.cn'
const script = name => readFileSync('assets/plugin/'+name, 'utf8')
const row = {code:'ACCT 2200', title:'Accounting', term:'2026 Fall', grade:'A', state:'COMPLETED'}
const payload = {mode:'US', courses:[row]}

function bridge() {
  const target = {id:2, url:origin+'/app/settings/sync'}
  const source = {id:3, url:'https://qa.kean.edu/grades'}
  const control = {target, source, writes:[], account:'student-one', scan:()=>({ok:true,data:payload})}
  let receive, sequence = 0
  const replies = new Map()
  const frame = {contentWindow:{postMessage(msg, dest) {
    assert.equal(dest,origin)
    replies.set(msg.reqId,msg.result)
  }}}
  const tabs = {
    async query(options) { return options.url ? [target] : [source] },
    async get(id) { return id === 2 ? target : source },
    async sendMessage(id, msg) {
      if (msg.type === 'GPAWAY_CHECK_AUTH')
        return {ok:true, loggedIn:!!control.account, targetAccount:control.account}
      if (msg.type === 'KEANWISE_EXTRACT') return control.scan()
      if (msg.type === 'GPAWAY_AUTO_SYNC') {
        control.writes.push({id,...msg.payload})
        if (control.lost) throw Error('lost receipt')
        return {ok:true}
      }
    }
  }
  vm.runInNewContext(script('popup.js'), {
    window:{addEventListener(type,fn){if(type==='message') receive=fn}},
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

test('extension permissions are limited to the school systems and main site over HTTPS',()=>{
  const manifest = JSON.parse(script('manifest.json'))
  assert.deepEqual(manifest.permissions,['scripting'])
  assert.deepEqual(manifest.host_permissions.sort(),['https://*.elluciancloud.com/*','https://*.kean.edu/*','https://*.wku.edu.cn/*',origin+'/*'])
  assert.deepEqual(manifest.content_scripts.flatMap(c=>c.matches).sort(), manifest.host_permissions)
  for (const entry of manifest.content_scripts) {
    const listeners=[]
    const context = vm.createContext({
      window:{postMessage(){},addEventListener(){}}, location:new URL(entry.js[0]==='content-gpaway.js'?origin+'/app':'https://qa.kean.edu/'),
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
  for(const from of [{source:{}},{origin:'https://privacy.gpaway.cn'}])
    assert.equal(await b.call('SYNC_TO_GPAWAY',payload,from),undefined)
  for(const selection of [[], [row,row], [{...row,grade:'B'}], [{...row,state:'IN_PROGRESS'}], [{...row,title:'different'}]])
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
    if (scenario==='destination') b.target.url=origin+'/apple'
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
  assert.equal(b.writes.length,1)
  assert.equal(b.injected,undefined)
})
