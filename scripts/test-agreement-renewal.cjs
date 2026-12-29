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
 assert.equal(release.version,'v2.4');assert.equal(release.confirmation,'v2.4-r1')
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
function dialogue(){
 const listeners={},mailSwitch={},agreeConfirmBtn={},agreeCheck={},agreeDialog={open:true,
 addEventListener(name,fn){listeners[name]=fn},close(){listeners.close?.()}},window={GPAwayLegalReady:Promise.resolve()}
 const ctx={mailSwitch,agreeCheck,agreementCheckbox:{checked:true},agreeConfirmBtn,agreeDialog,window,
  sessionStorage:{setItem(){}},userInput:{addEventListener(){}},agreeForm:{addEventListener(name,fn){listeners[name]=fn}},
  resetAgreementState(){},openAgreementModal(){},showError(){}}
 const binding=get(ui,"agreeForm?.addEventListener('submit',","    /* Native Settings")
 const reader=get(ui,"    let pendingMailChoice = null;","    window.__gpawayEnterCloud =")
 window.gpAction=fn=>fn
 vm.runInNewContext('let mailObservation=null,submittedMailChoice=null,agreementConfirmed=false,agreementReadDone=true;\n'+binding+'\n'+reader,ctx)
 return async(pref,submit,toggle)=>{
  delete listeners.close; const p=window.__gpawayReadCloudAgreement('Demo@example.invalid',pref);await new Promise(r=>setImmediate(r));assert.ok(listeners.close)
  const initial=mailSwitch.checked,disabled=mailSwitch.disabled
  if(toggle!==undefined&&!disabled)mailSwitch.checked=toggle
  await listeners.submit({preventDefault(){},submitter:submit==='primary'?agreeConfirmBtn:null});await p
  const choice=window.__gpawayTakeMailChoice('demo@example.invalid')
  assert.equal(window.__gpawayTakeMailChoice('demo@example.invalid'),null)
  return{initial,disabled,choice:choice===null?null:JSON.parse(JSON.stringify(choice))}
 }
}
test('the two switches stay separate; prior unsubscribe is never overwritten by merely agreeing',async()=>{
 const run=dialogue(), first={decided:false,subscribed:false},at='2026-12-28T12:00:00+00:00',off={decided:true,subscribed:false,changedAt:at},on={...off,subscribed:true}
 assert.deepEqual(await run(first,'primary'),{initial:true,disabled:false,choice:{subscribed:true,observed:null}})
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
 assert.match(row, /id="agreement-mail-optin" checked/)
 assert.match(row,/id="agreement-modal-check" disabled/)
 const buttons=row.slice(row.indexOf('id="agreement-register-actions"'))
 assert.equal((buttons.match(/<button\b/g)||[]).length,2)
 assert.match(buttons,/<button type="button"[^>]*data-close>暂不同意<\/button>/)
 assert.match(buttons,/<button type="submit" id="agreement-confirm-btn"[^>]*disabled>/)
 assert.doesNotMatch(page,/agreement-only-btn/)
 assert.doesNotMatch(ui,/agreementOnly|agreement-only-btn/)
})

// Exercise the deployed control handler rather than duplicating its decision logic.
test('original two-button confirmation shows the explicit mail choice and retains the 15-second gate',()=>{
 const btn={},mail={checked:true,disabled:false},check={checked:false}
 const script=get(ui,'function updateAgreementControls()','// 打开协议弹窗。')
 const context={agreeConfirmBtn:btn,mailSwitch:mail,agreementCheckbox:check,agreementReadDone:false,agreementSecondsLeft:15}
 const update=vm.runInNewContext('('+script.trim()+')',context)
 update();assert.equal(btn.disabled,true);assert.equal(check.disabled,true);assert.match(btn.textContent,/剩余 15 秒/)
 context.agreementReadDone=true;update();assert.equal(btn.disabled,true);assert.equal(check.disabled,false)
 check.checked=true;update();assert.equal(btn.disabled,false);assert.equal(btn.textContent,'同意协议并订阅邮件')
 mail.checked=false;update();assert.equal(btn.textContent,'同意协议')
 mail.checked=true;mail.disabled=true;update();assert.equal(btn.textContent,'同意协议')
 const en=source('assets/i18n-dict-en.js'),zhHant=source('assets/i18n-zh-hant.js')
 assert.match(en,/'同意协议并订阅邮件': 'Agree and Subscribe'/);assert.match(en,/'同意协议': 'Agree'/)
 assert.match(zhHant,/"同意协议并订阅邮件", "同意協議並訂閱郵件"/);assert.match(zhHant,/"同意协议", "同意協議"/)
 assert.doesNotMatch(en,/Agree to Terms Only/);assert.doesNotMatch(zhHant,/僅同意協議/)
})
