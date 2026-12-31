'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const source=readFileSync('assets/cloud-account-entry.js','utf8')
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function part(from,to){
  const start=source.indexOf(from),end=source.indexOf(to,start+from.length)
  assert.ok(start>=0 && end>start)
  return source.slice(start,end)
}
const storage=()=>({
  getItem(key){return this[key]??null},
  setItem(key,value){this[key]=value},
  removeItem(key){delete this[key]}
})

// Exercise the real request order without contacting an authentication service.
test('a slow sign-in reservation must return successfully before password authentication can start',async()=>{
  const login=part('async passwordLogin(', '// 保存个人资料')
  for(const status of [200,429,503]){
    const gate=Promise.withResolvers()
    const calls=[]
    const env={
      AbortSignal,sessionStorage:storage(),pending2faKey:'pending',window:{},
      fetch(url,options){
        assert.equal(url,'/api/account-status?action=auth-attempt')
        assert.deepEqual(JSON.parse(options.body),{kind:'signin',email:'demo@example.invalid'})
        calls.push('reserve')
        env.signal=options.signal
        return gate.promise
      },
      client:{auth:{signInWithPassword:async()=>{
        calls.push('authenticate')
        return {data:{user:{id:'demo'},session:{access_token:'synthetic'}}}
      }}},
      attach:async()=>calls.push('check session')
    }
    const run=vm.runInNewContext(part('async function reserveAttempt(', 'async function credentialPermit(')+';({'+login+'}).passwordLogin',env)
    const result=run('demo@example.invalid','local test only')
    if(status===200)await new Promise(resolve=>setTimeout(resolve,800))
    assert.equal(env.signal.aborted,false)
    assert.deepEqual(calls,['reserve'])
    gate.resolve(new Response(null,{status}))
    if(status===200){
      await result
      assert.deepEqual(calls,['reserve','authenticate','check session'])
    }else{
      await assert.rejects(result,e=>e.status===status)
      assert.deepEqual(calls,['reserve'])
    }
  }
})

test('fallback login waits for TOTP, then overlaps independent reads and honors a suspension',async()=>{
  for(const verified of [false,true]){
    const challenge=Promise.withResolvers(),consent=Promise.withResolvers(),suspension=Promise.withResolvers()
    const calls=[]
    const user={id:'demo'},session={user,access_token:'synthetic'}
    const client={
      from(table){
        assert.equal(table,'gpaway_agreement_consents')
        return {select(){return this},eq(){return this},limit(){calls.push('consent');return consent.promise}}
      },
      rpc(name){
        assert.equal(name,'gpaway_is_suspended')
        return {abortSignal(){return {then(resolve,reject){calls.push('suspension');suspension.promise.then(resolve,reject)}}}}
      },
      auth:{signOut:async()=>calls.push('signed out')}
    }
    const env={
      window:{__gpawayPromptTotpChallenge(){calls.push('challenge');return challenge.promise}},
      active:null,client,sessionStorage:storage(),pending2faKey:'pending',AbortSignal,
      agreementVersion:'fixture',privacyVersion:'fixture',
      fetch:async url=>{
        assert.equal(url,'/api/user-totp?action=status')
        return Response.json({ok:true,enabled:true,verified:false})
      },
      syncSessionCookie:async()=>true,recordLoginEvent(){},
      redirectToSuspended(){calls.push('redirect')}
    }
    const attach=vm.runInNewContext(part('async function enforceTotpIfEnabled(', 'function sameState(')+';attach',env)
    const result=attach(user,session,false,undefined,'password')
    await tick()
    assert.deepEqual(calls,['challenge'])
    challenge.resolve(verified)
    await tick()
    if(!verified){
      assert.equal(await result,false)
      assert.deepEqual(calls,['challenge','signed out'])
      continue
    }
    assert.deepEqual(calls.slice(1).sort(),['consent','suspension'])
    suspension.resolve({data:true})
    await tick()
    assert.equal(calls.includes('redirect'),false)
    consent.resolve({data:[]})
    await result
    assert.equal(calls.at(-1),'redirect')
    assert.equal(env.active,null)
  }
})

test('a delayed status warmup never overwrites a newer settings view or another account',async()=>{
  for(const mode of ['background','opened','left','switched','retry']){
    const response=Promise.withResolvers()
    const settings={hidden:true},hydrated=[]
    let observe,disconnected=false,requests=0
    const env={
      active:{id:'fixture'},document:{getElementById:id=>id==='settings-page'?settings:null},
      MutationObserver:class{
        constructor(handler){observe=handler}
        observe(target){assert.equal(target,settings)}
        disconnect(){disconnected=true}
      },
      window:{__gpawayHydrateUserTotp:data=>hydrated.push(data.enabled),__gpawayGetAccessToken:async()=>'refreshed'},
      AbortSignal,fetch:async()=>++requests===1?response.promise:Response.json({ok:true,enabled:true})
    }
    const warm=vm.runInNewContext(part('async function preloadTotpStatus(', 'async function attach(')+';preloadTotpStatus',env)
    const pending=warm(env.active,'synthetic')
    if(mode==='opened'||mode==='left'){
      settings.hidden=false
      observe([{oldValue:''}])
      hydrated.push(true)
      if(mode==='left')settings.hidden=true
    }
    if(mode==='switched')env.active={id:'other'}
    response.resolve(mode==='retry'?new Response(null,{status:503}):Response.json({ok:true,enabled:false}))
    await pending
    assert.deepEqual(hydrated,mode==='background'?[false]:mode==='switched'?[]:[true],mode)
    assert.equal(requests,mode==='retry'?2:1)
    assert.equal(disconnected,true)
  }
})

test('a new edit during backup confirmation stays local and the user is told to retry',async()=>{
  const localStorage=storage(),notices=[]
  const account={storageKey:'draft',syncKey:'ack',revisionKey:'revision'}
  localStorage.setItem('draft','first edit')
  const env={
    localStorage,active:account,notify:message=>notices.push(message),
    Blob,URL:{createObjectURL:()=>'blob:synthetic'},setTimeout(){},
    document:{createElement:()=>({click(){localStorage.setItem('draft','new edit')}})},
    confirmInApp:async()=>true,location:{reload(){assert.fail('a newer draft must survive')}}
  }
  const resolve=vm.runInNewContext(part('function resolveConflict(', 'function confirmInApp(')+';resolveConflict',env)
  resolve(account)
  await tick()
  assert.equal(localStorage.getItem('draft'),'new edit')
  assert.equal(account.conflict,true)
  assert.equal(notices.length,1)
  assert.match(notices[0],/刷新后重试/)
})

test('a pending conflict prompt cannot silently swallow the next account’s conflict',async()=>{
  const first={},second={},oldPrompt=Promise.withResolvers()
  let prompts=0
  const env={active:first,confirmInApp:async()=>++prompts===1?oldPrompt.promise:false}
  const resolve=vm.runInNewContext(part('function resolveConflict(', 'function confirmInApp(')+';resolveConflict',env)
  resolve(first)
  env.active=second
  resolve(second)
  oldPrompt.resolve(true)
  await tick()
  assert.equal(prompts,2)
  assert.equal(second.conflict,true)
})
