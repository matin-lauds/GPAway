'use strict'
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm')
const source=p=>fs.readFileSync(require('node:path').join(__dirname,'..',p),'utf8')
const release=JSON.parse(source('api/_lib/consent-release.json'))
const auth=source('assets/cloud-account-entry.js'), ui=source('assets/liquid-glass-auth.js')
const get=(s,a,b)=>{const x=s.indexOf(a),y=s.indexOf(b,x+a.length);assert.ok(x>=0&&y>x);return s.slice(x,y)}
async function run({base=true,round=false,method,pref={decided:false,subscribed:false},confirm=true,bootstrap=false,registered=false,suspended=false}={}){
 const id='acct',user={id,email:'demo@example.invalid'},session={user,access_token:'test'}
 const records=[],reads=[],dialogs=[],posts=[],flags=[]
 const client={auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),signOut:async()=>flags.push('logout')},
 from(table){assert.equal(table,'gpaway_agreement_consents');let version;return{select(){return this},eq(k,v){if(k==='user_id')assert.equal(v,id);else if(k==='terms_version')version=v;return this},limit(){reads.push(version);return {data:(version===release.confirmation?round:base)?[{user_id:id}]:[]}}}},
 rpc:(name,args)=>{if(name==='gpaway_is_suspended')return{abortSignal:async()=>({data:suspended})};records.push(args);return{data:{ok:true}}}}
 const globals={client,release,agreementVersion:release.version,privacyVersion:release.version,navigator:{userAgent:'fixture'},
 active:null,enforceTotpIfEnabled:async()=>true,syncSessionCookie:async()=>true,recordLoginEvent(){},readState:async()=>null,
 sessionStorage:{setItem(){}},redirectToSuspended(){flags.push('suspended')},clearSharedCookie(){},notify(){},AbortSignal,
 window:{__gpawayReadCloudAgreement:async(email,p)=>{assert.equal(email,user.email);dialogs.push(p);return confirm},__gpawayTakeMailChoice:()=>null},
 fetch:async(_url,opts)=>{if(opts.method==='POST')posts.push(opts.body);return{ok:pref!==null,json:async()=>pref}}}
 const core=get(auth,'async function attach(user, session,','  const shared = await (issued || syncSessionCookie(activeSession));')+'\n}'
 const fn=vm.runInNewContext(get(auth,'async function recordServerConsent()','/** 检查已认证')+'\n('+core+')',globals)
 await fn(user,session,registered,undefined,method,bootstrap?{user,access_token:session.access_token,initial:base?{version:release.version,cloud:null}:null,issued:true}:undefined)
 return {records,reads,dialogs,posts,flags}
}
test('only a new interactive sign-in asks once for the unchanged, auditable agreement release',async()=>{
 assert.equal(release.version,'v2.5');assert.equal(release.confirmation,'v2.5-r1')
 for(const method of ['password','email_code','google','microsoft','passkey','recovery_code']){
  const fresh=await run({method,bootstrap:['google','microsoft'].includes(method)})
  assert.equal(fresh.dialogs.length,1);assert.equal(fresh.records.length,1);assert.equal(fresh.records[0].p_terms_version,release.confirmation)
  assert.equal((await run({method,round:true})).dialogs.length,0)
 }
 for(const bootstrap of [true,false]){const existing=await run({bootstrap});assert.equal(existing.dialogs.length,0);assert.equal(existing.records.length,0)}
 assert.equal((await run({method:'email_code',registered:true,base:false})).records.length,1)
 const rejected=await run({method:'password',confirm:false});assert.deepEqual(rejected.flags,['logout']);assert.equal(rejected.records.length,0)
 const blocked=await run({method:'password',suspended:true});assert.deepEqual(blocked.flags,['suspended']);assert.equal(blocked.dialogs.length,0)
 assert.equal((await run({method:'password',pref:null})).dialogs[0],null)
})
test('optional subscription failures wait for the matching account screen, never for a later login',async()=>{
 const save=get(auth,'let mailSaved;','// 首次签发临时不可用')
 const enter=get(auth,'window.__gpawayEnterCloud({ keyId,','if (shared && loginMethod)')
 for(const [early,switched] of [[true,false],[false,false],[false,true]]){
  const notices=[],pending=Promise.withResolvers(),account={id:'first'}
  let entered
  const env={account,active:account,keyId:'cloud-first',local:null,remote:null,loginMethod:'password',
   needsAgreement:true,user:{id:account.id,email:'first@example.invalid'},
   activeSession:{access_token:'synthetic'},AbortSignal,fetch:()=>pending.promise,notify:m=>notices.push(m),
   window:{__gpawayTakeMailChoice:()=>({subscribed:false,observed:null}),__gpawayEnterCloud:(_,cb)=>{entered=cb}}}
  vm.runInNewContext(save+'\n'+enter,env)
  if(early)pending.reject(Error('offline'))
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(notices,[])
  entered()
  if(switched)env.active={id:'second'}
  if(!early)pending.resolve({ok:false})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(notices,switched?[]:['请前往隐私门户确认邮件订阅状态。'])
 }
})
test('only an explicit sign-in on the active account checks planned classes after the app is ready',()=>{
 const enter=get(auth,'window.__gpawayEnterCloud({ keyId,','if (shared && loginMethod)')
 for(const loginMethod of [undefined,'password','email_code','google','microsoft','passkey','recovery_code']){
  for(const mode of ['normal','conflict','switched']){
   const account={conflict:mode==='conflict'}
   let entered,checks=0
   const ctx={account,active:account,keyId:'fixture',local:'{}',remote:null,user:{},loginMethod,mailSaved:null,
    window:{__gpawayEnterCloud:(_,callback)=>{entered=callback},GPAwayCalendarPlanner:{refreshPlanned(){checks++}}}}
   vm.runInNewContext(enter,ctx)
   assert.equal(checks,0)
   if(mode==='switched')ctx.active={}
   entered()
   assert.equal(checks,loginMethod && mode==='normal'?1:0)
  }
 }
})
test('only the immediate email return waits for a choice, then reloads even after a failed save',async()=>{
 const redirect=get(auth,'const shared = await (issued || syncSessionCookie(activeSession));','const keyId = ')
 for(const [panel,saved,erased] of [['email',true],['email',false],['email',true,true],['export',true],['',false]]){
  const pending=Promise.withResolvers(),redirects=[]
  let deleted=false
  const ctx={issued:true,window:{GPAwayAccountErased:()=>deleted},user:{id:'first'},oauthProvider:null,
   URLSearchParams,mailSaved:pending.promise,location:{search:panel?'?privacyReturn=/portal/'+panel:'',replace:url=>redirects.push(url)}}
  const finished=vm.runInNewContext('(async()=>{'+redirect+'return "app"})()',ctx)
  await new Promise(resolve=>setImmediate(resolve))
  if(panel==='email')assert.deepEqual(redirects,[])
  else if(panel)assert.equal(redirects.length,1)
  else assert.equal(await finished,'app')
  deleted=erased
  pending.resolve(saved)
  if(erased){
   await assert.rejects(finished,/已注销/)
   assert.deepEqual(redirects,[])
  }else{
   await finished
   assert.deepEqual(redirects,panel?['https://privacy.gpaway.cn/portal/'+panel+'?agreementChecked=1']:[])
  }
 }
})
function dialogue(){
 const listeners={},mailSwitch={},agreeConfirmBtn={},agreeCheck={},agreeDialog={open:true,
 addEventListener(name,fn){listeners[name]=fn},close(){this.open=false;listeners.close?.()}},window={GPAwayLegalReady:Promise.resolve()}
 const ctx={mailSwitch,agreeCheck,agreementCheckbox:{checked:true},agreeConfirmBtn,agreeDialog,window,
  sessionStorage:{setItem(){}},userInput:{addEventListener(){}},agreeForm:{addEventListener(name,fn){listeners[name]=fn}},
  openAgreementModal(){agreeDialog.open=true},showError(){}}
 const binding=get(ui,"agreeForm?.addEventListener('submit',","    /* Native Settings")
 const reader=get(ui,"    let pendingMailChoice = null;","    window.__gpawayEnterCloud =")
 window.gpAction=fn=>fn
 vm.runInNewContext('let mailObservation=null,submittedMailChoice=null,agreementConfirmed=false,agreementReadDone=true;function resetAgreementState(){agreementConfirmed=false}\n'+binding+'\n'+reader,ctx)
 return async(pref,submit,toggle)=>{
  delete listeners.close; const p=window.__gpawayReadCloudAgreement('Demo@example.invalid',pref);await new Promise(r=>setImmediate(r));assert.ok(listeners.close)
  const initial=mailSwitch.checked,disabled=mailSwitch.disabled
  if(toggle!==undefined&&!disabled)mailSwitch.checked=toggle
  await listeners.submit({preventDefault(){},submitter:submit==='primary'?agreeConfirmBtn:null})
  if(submit!=='primary')agreeDialog.close()
  assert.equal(await p,submit==='primary')
  const choice=window.__gpawayTakeMailChoice('demo@example.invalid')
  assert.equal(window.__gpawayTakeMailChoice('demo@example.invalid'),null)
  return{initial,disabled,choice:choice===null?null:JSON.parse(JSON.stringify(choice))}
 }
}
test('consent to cloud processing and marketing are separate, prior unsubscribe is never overwritten by merely agreeing',async()=>{
 const run=dialogue(), first={decided:false,subscribed:false},at='2026-12-28T12:00:00+00:00',off={decided:true,subscribed:false,changedAt:at},on={...off,subscribed:true}
 assert.deepEqual(await run(first,'primary'),{initial:true,disabled:false,choice:{subscribed:true,observed:null}})
 assert.deepEqual((await run(first,'primary',true)).choice,{subscribed:true,observed:null})
 assert.deepEqual((await run(first,'primary',false)).choice,{subscribed:false,observed:null})
 assert.deepEqual((await run(first,'other')).choice,null)
 assert.deepEqual(await run(off,'primary'),{initial:false,disabled:false,choice:null})
 assert.deepEqual((await run(off,'primary',true)).choice,{subscribed:true,observed:at})
 assert.deepEqual(await run(on,'primary'),{initial:true,disabled:false,choice:null})
 assert.deepEqual((await run(on,'other')).choice,null)
 assert.deepEqual((await run(on,'primary',false)).choice,{subscribed:false,observed:at})
 assert.deepEqual(await run(null,'primary'),{initial:false,disabled:true,choice:null})
 const page=source('index.html')
 const row=get(page,'<div class="agreement-modal-consent-row"','<div class="dialog-actions" id="agreement-review-actions"')
 assert.equal((row.match(/type="checkbox"/g)||[]).length,2)
 assert.doesNotMatch(row, /id="agreement-mail-optin"[^>]*checked/)
 assert.doesNotMatch(row,/agreement-cloud-transfer/)
 assert.match(page,/id="agreement-cloud-notice">[^<]*日本东京/)
 assert.match(row,/id="agreement-confirm-btn"[^>]+aria-describedby="agreement-cloud-notice"/)
 assert.match(row,/id="agreement-modal-check" disabled/)
 const buttons=row.slice(row.indexOf('id="agreement-register-actions"'))
 assert.equal((buttons.match(/<button\b/g)||[]).length,2)
 assert.match(buttons,/<button type="button"[^>]*data-close>暂不同意<\/button>/)
 assert.match(buttons,/<button type="submit" id="agreement-confirm-btn"[^>]*disabled>/)
 assert.doesNotMatch(page,/agreement-only-btn/)
 assert.doesNotMatch(ui,/agreementOnly|agreement-only-btn/)
})

// Exercise the deployed control handler rather than duplicating its decision logic.
test('the terms checkbox unlocks the separate transfer action and email remains optional',()=>{
 const btn={},mail={checked:true,disabled:false},check={checked:false}
 const script=get(ui,'function updateAgreementControls()','// 打开协议弹窗。')
 const context={mailObservation:{decided:false,subscribed:false},agreeConfirmBtn:btn,mailSwitch:mail,agreementCheckbox:check,agreementReadDone:false,agreementSecondsLeft:15}
 const update=vm.runInNewContext('('+script.trim()+')',context)
 update();assert.equal(btn.disabled,true);assert.equal(check.disabled,true);assert.match(btn.textContent,/剩余 15 秒/)
 context.agreementReadDone=true;update();assert.equal(btn.disabled,true);assert.equal(check.disabled,false)
 check.checked=true;update();assert.equal(btn.disabled,false)
 for(const [checked,disabled] of [[false,false],[true,false],[true,true]]){
   mail.checked=checked;mail.disabled=disabled;update()
   assert.equal(btn.textContent,checked&&!disabled?'同意跨境传输并订阅邮件':'同意跨境传输并继续')
   assert.equal(btn.disabled,false)
 }
 context.mailObservation={decided:true,subscribed:true}
 mail.disabled=false;mail.checked=true;update()
 assert.equal(btn.textContent,'同意跨境传输并继续')
 check.checked=false;update();assert.equal(btn.disabled,true)
 const en=source('assets/i18n-dict-en.js'),zhHant=source('assets/i18n-zh-hant.js')
 assert.match(en,/'同意跨境传输并继续': 'Allow cross-border transfer'/)
 assert.match(zhHant,/"同意跨境传输并继续", "同意跨境傳輸並繼續"/)
 assert.match(en,/'同意跨境传输并订阅邮件': 'Allow cross-border transfer and subscribe to emails'/)
 assert.match(zhHant,/"同意跨境传输并订阅邮件", "同意跨境傳輸並訂閱郵件"/)
 assert.doesNotMatch(en,/Agree to Terms Only/);assert.doesNotMatch(zhHant,/僅同意協議/)
})
