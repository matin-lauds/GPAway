'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const html = require('node:fs').readFileSync('privacy.html','utf8')
const tick = () => new Promise(resolve=>setImmediate(resolve))

function section(from,to){
  const start=html.indexOf(from),end=html.indexOf(to,start+from.length)
  assert.ok(start>0 && end>start,from)
  return html.slice(start,end)
}

// Exercise the portal's own listeners and account header logic with synthetic responses.
function fixture(){
  const elements=new Map(),requests=[],notices=[]
  const byId=id=>{
    if(!elements.has(id))elements.set(id,{
      value:'',checked:false,disabled:false,hidden:false,open:false,
      classList:{remove(){},toggle(){}},replaceChildren(){this.textContent=''},append(){},
      addEventListener(event,handler){this[event]=handler},
      showModal(){this.open=true},close(){this.open=false}
    })
    return elements.get(id)
  }
  let account='local-a'
  const events={sent:[],postMessage(value){this.sent.push(value)}}
  const storage=new Map([['gpaway_portal_sso_logged',account]])
  const env={
    document:{getElementById:byId,querySelectorAll:()=>[],addEventListener(){},body:{append(){}},createElement:()=>({})},
    location:{origin:'https://test.invalid',reload(){env.reloaded=true}},URL,Headers,AbortSignal,
    window:{addEventListener(){},GPAwayEraseAccount(){},GPAwayEraseCaches:async()=>{}},
    BroadcastChannel:function(){return events},sessionStorage:{getItem:key=>storage.get(key),removeItem:key=>storage.delete(key)},
    setTimeout(){},btnNavLogout:byId('btn-nav-logout'),
    portalShell:{hidden:false},viewAiConsent:{hidden:false},viewEmail:{hidden:false},
    activeView:'submit',activeReqTab:'delete',currentUser:{id:account},
    passwordToken:'',cooldownTimer:0,setInterval(){return 1},clearInterval(){},
    openProtectedView(view,tab){env.activeView=view;env.activeReqTab=tab},
    confirmExport:async()=>'123456',
    showAlert(_el,type,message){notices.push({type,message})},
    fetch(path,options){
      const gate=Promise.withResolvers()
      requests.push({path,owner:options.headers.get('X-GPAway-Account'),
        body:options.body&&JSON.parse(options.body),
        reply:(json,status=200)=>gate.resolve(Response.json(json,{status})),fail:gate.reject})
      return gate.promise
    }
  }
  const methods=vm.runInNewContext([
    section('async function portalFetch(', 'const sessionRequest ='),
    section('let accountGeneration =', 'const tocList ='),
    section('function setButtonLoading(', 'function showAlert('),
    section('const mailStatus =','btnNavEmail.addEventListener('),
    section('const visionCheck =','btnNavSubmit.addEventListener('),
    section('function recheckPortalSession()', "document.querySelectorAll('[data-req-tab]')"),
    section('const reqExportBtn =','async function syncRouteFromLocation()'),
    ';({syncMailPreference,loadAiConsentPortal,resetPortalAccount})'
  ].join('\n'),env)
  return {...methods,byId,requests,notices,env,events,storage,
    switchAccount(id='local-b'){env.currentUser={id};methods.resetPortalAccount()}}
}

const enabled={consentValid:true,record:{status:'granted',allowVisionRawImage:true}}
const withdrawn={consentValid:false,record:{status:'withdrawn',allowVisionRawImage:false}}

test('a delayed read cannot reinstate a withdrawn consent, even when the account is unchanged',async()=>{
  const {loadAiConsentPortal,requests,byId,switchAccount}=fixture()
  const first=loadAiConsentPortal(),second=loadAiConsentPortal()
  requests[1].reply(withdrawn)
  await second
  requests[0].reply(enabled)
  await first
  assert.equal(byId('ai-consent-status-text').textContent,'已撤回')
  assert.equal(byId('btn-ai-withdraw').hidden,true)
  const read=loadAiConsentPortal()
  requests[2].reply(enabled)
  await read
  assert.equal(byId('ai-consent-vision-check').checked,true)
  switchAccount()
  const stale=loadAiConsentPortal()
  assert.equal(byId('ai-consent-vision-wrap').hidden,true)
  assert.equal(byId('ai-consent-vision-check').checked,false)
  requests[3].reply({error:'offline'},503)
  await stale
  assert.equal(byId('btn-ai-retry').hidden,false)
  assert.equal(byId('btn-ai-withdraw').hidden,true)
  assert.equal(requests[3].owner,'local-b')
})

test('withdrawal needs explicit confirmation and a matching server receipt',async()=>{
  for(const [reply,expected] of [[enabled,'error'],[{},'error'],[null,'error'],[withdrawn,'success']]){
    const {loadAiConsentPortal,requests,byId,notices}=fixture()
    const open=loadAiConsentPortal()
    requests[0].reply(enabled)
    await open
    byId('btn-ai-withdraw').click()
    byId('privacy-confirm-cancel').click()
    assert.equal(requests.length,1)
    byId('btn-ai-withdraw').click()
    byId('privacy-confirm-ok').click()
    assert.equal(requests[1].owner,'local-a')
    assert.deepEqual(requests[1].body,{op:'withdraw'})
    if(reply)requests[1].reply(reply)
    else requests[1].fail(Error('offline'))
    await tick()
    assert.equal(notices.length,1)
    assert.equal(notices[0].type,expected)
    assert.equal(byId('btn-ai-retry').hidden,expected==='success')
  }
})

test('reopening email preferences during unsubscribe waits for the write, then reads once',async()=>{
  const {syncMailPreference,requests,byId}=fixture()
  const save=syncMailPreference(false)
  const refresh=syncMailPreference()
  assert.equal(requests.length,1)
  assert.equal(byId('mail-pref-action').disabled,true)
  assert.deepEqual(requests[0].body,{subscribed:false})
  requests[0].reply({subscribed:false})
  await save
  await tick()
  assert.equal(requests.length,2)
  assert.equal(requests[1].body,undefined)
  requests[1].reply({subscribed:false})
  await refresh
  assert.equal(byId('mail-pref-status').textContent,'未订阅')
  assert.equal(byId('mail-pref-action').disabled,false)
})

test('portal opt-ins carry the last observed decision and a stale write only allows a fresh read',async()=>{
  const {syncMailPreference,requests,byId,env,events}=fixture()
  env.activeView='email'
  const action=byId('mail-pref-action'),at='2026-12-31T08:03:02.123456+08:00'
  const first=syncMailPreference()
  requests[0].reply({subscribed:false,decided:false})
  await first
  action.click()
  action.click()
  assert.equal(requests.length,2)
  assert.deepEqual(requests[1].body,{subscribed:true,observed:null})
  requests[1].reply({error:'changed'},409)
  await tick()
  assert.equal(action.textContent,'重新加载')
  assert.deepEqual(events.sent,[])
  action.click()
  assert.equal(requests[2].body,undefined)
  requests[2].reply({subscribed:false,decided:true,changedAt:at})
  await tick()
  action.click()
  assert.deepEqual(requests[3].body,{subscribed:true,observed:at})
  requests[3].reply({subscribed:true,decided:true,changedAt:'2026-12-31T08:04:00+08:00'})
  await tick()
  assert.deepEqual(events.sent,['mail-preference'])
  events.onmessage({data:'mail-preference'})
  requests[4].reply({})
  await tick()
  assert.equal(requests[5].owner,'local-a')
  assert.equal(requests[5].body,undefined)
  requests[5].reply({subscribed:false,decided:true,changedAt:'2026-12-31T08:05:00+08:00'})
  await tick()
  assert.equal(byId('mail-pref-status').textContent,'未订阅')
  assert.deepEqual(events.sent,['mail-preference'])
})

test('cancel clears deletion inputs, keeps the original cooldown and ignores delayed codes',async()=>{
  for(const changed of [false,true]){
    const {byId,requests,switchAccount,env,notices}=fixture()
    byId('del-code').value='000123'
    byId('del-confirm-check').checked=true
    const sent=byId('btn-send-code').click()
    byId('btn-cancel-delete').click()
    assert.equal(env.activeReqTab,'export')
    if(changed)switchAccount()
    env.activeReqTab='delete'
    requests[0].reply({ok:true,inlineCode:'987654'})
    await sent
    assert.equal(requests.length,1)
    assert.equal(requests[0].owner,'local-a')
    assert.deepEqual(requests[0].body,{step:'send-code'})
    assert.equal(byId('del-code').value,'')
    assert.equal(byId('del-confirm-check').checked,false)
    assert.equal(byId('btn-send-code').disabled,!changed)
    assert.deepEqual(notices,[])
  }
})

test('an export receipt never reports success in a subsequent account session',async()=>{
  const {byId,requests,switchAccount,env,notices}=fixture()
  env.activeReqTab='export'
  const submitted=byId('btn-request-export').click()
  await tick()
  switchAccount()
  switchAccount('local-a')
  requests[0].reply({ok:true,export:{id:'synthetic'}},201)
  await submitted
  assert.equal(requests.length,1)
  assert.equal(requests[0].owner,'local-a')
  assert.deepEqual(notices,[])
  assert.equal(byId('btn-request-export').disabled,false)
})

test('erasing the account clears codes and logs, then asks other windows to recheck without sending an identity',async()=>{
  const {byId,requests,env,events}=fixture()
  byId('del-code').value='123456'
  byId('del-confirm-check').checked=true
  byId('account-log-list').textContent='old event'
  const submitted=byId('del-form').submit({preventDefault(){}})
  requests[0].reply({ok:true,confirmationSent:true})
  await submitted
  assert.equal(env.currentUser,null)
  assert.equal(byId('del-code').value,'')
  assert.equal(byId('del-confirm-check').checked,false)
  assert.equal(byId('account-log-list').textContent,'')
  assert.equal(byId('del-form').hidden,true)
  assert.equal(byId('del-done').hidden,false)
  assert.deepEqual(events.sent,['deleted'])
})

test('only a server-confirmed invalid session closes the matching privacy window',async()=>{
  for(const [status,switched] of [[200,false],[503,false],[401,false],[409,true]]){
    const {events,storage,requests,env,switchAccount}=fixture()
    events.onmessage({data:'deleted'})
    assert.equal(requests[0].owner,'local-a')
    if(switched){
      switchAccount()
      storage.set('gpaway_portal_sso_logged','local-b')
    }
    requests[0].reply({},status)
    await tick()
    assert.equal(!!env.reloaded,status===401)
    assert.equal(storage.get('gpaway_portal_sso_logged'),switched?'local-b':status===401?undefined:'local-a')
  }
})
