'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const vm = require('node:vm')
const source = readFileSync('assets/liquid-glass-auth.js','utf8')
function part(start, end, text=source) {
  const a=text.indexOf(start), b=text.indexOf(end,a+start.length)
  assert.ok(a>=0 && b>a, 'Missing form handler '+start)
  return text.slice(a,b)
}

function element(){
  const classes = new Set()
  return {
    value:'', dataset:{}, hidden:false, events:{},
    classList:{
      toggle(name,on){if(on)classes.add(name);else classes.delete(name)},
      contains:name=>classes.has(name), remove:name=>classes.delete(name), add:name=>classes.add(name)
    },
    setAttribute(key,value){this[key]=value},
    addEventListener(event,action){
      const previous=this.events[event]
      this.events[event]=()=>{ previous?.();action() }
    },
    scrollIntoView({block}){this.scrolled=block},
    focus(){}, blur(){}, querySelector(){return null}
  }
}

function formFixture(cssMask){
  const fields = 'passInput confirmInput userInput stepNextBtn passReveal confirmReveal forgotRow agreeReveal authTerms userReveal cardSubtitle togglePass submitBtn cardTitle tabsWrap authPage'
  const ui=Object.fromEntries(fields.split(' ').map(name=>[name,element()]))
  const media={...element(),matches:true}
  const origin='https://gpaway.example'
  const location=new URL('/app#login',origin)
  const history={
    state:{gpawayAuth:true},
    // The document's base is the site root. A fragment alone would target the welcome page.
    replaceState(state,_,path){this.state=state;location.href=new URL(path,origin)},
    pushState(state,title,path){this.replaceState(state,title,path)}
  }
  const buttons=['login','register'].map(authMode=>({...element(),dataset:{authMode}}))
  const env={
    ...ui,tabButtons:buttons,location,history,media,URLSearchParams,mode:'login',passStepOpen:false,
    window:{matchMedia:()=>media,addEventListener(){},scrollTo(){}},
    document:{getElementById:()=>element(),querySelector:()=>null,activeElement:ui.passInput},
    CSS:{supports:()=>cssMask},form:{contains:()=>true},reduceMotion:{matches:true},
    requestAnimationFrame:cb=>cb(),showError(){},resetAgreementState(){}
  }
  ui.authPage.dataset.mobileRoute='login'
  vm.runInNewContext([
    part('const supportsTextSecurity =', "document.getElementById('auth-forgot-btn')"),
    part('function openPasswordStep()', 'const forgotRow ='),
    part('function setAuthReveal(', 'const emailDialog ='),
    part("userInput.addEventListener('input',", '/* Anti-Strong-Password'),
    part("togglePass.addEventListener('click',", '/* Zero-Overlap')
  ].join('\n'),env)
  env.draft=()=>{
    env.userInput.value='student@example.invalid'
    env.userInput.validity={valid:true}
    env.openPasswordStep()
    env.passInput.value=env.confirmInput.value='test draft'
  }
  return env
}

test('changing tabs or correcting a registration email clears and re-masks both password fields',()=>{
  for(const cssMask of [true,false]){
    const ui=formFixture(cssMask)
    const check=()=>{
      for(const input of [ui.passInput,ui.confirmInput]){
        assert.equal(input.value,'')
        assert.equal(cssMask?input.classList.contains('is-masked'):input.type==='password',true)
      }
      assert.equal(ui.passReveal.inert,true)
      assert.equal(ui.confirmReveal.inert,true)
      assert.equal(ui.passStepOpen,false)
      assert.equal(ui.togglePass.textContent,'显示')
    }
    ui.draft()
    ui.tabButtons[1].events.click()
    check()
    assert.equal(ui.userInput.value,'')
    ui.draft()
    ui.togglePass.events.click()
    assert.equal(ui.togglePass.textContent,'隐藏')
    ui.userInput.events.input()
    check()
    assert.equal(ui.userInput.value,'student@example.invalid')
    assert.match(ui.cardSubtitle.textContent,/电子邮件地址/)
  }
})

test('mobile sign-in, registration and rotation keep the application URL on a language reload',()=>{
  const ui=formFixture(true)
  ui.location.href='https://gpaway.example/app/settings/backup'
  ui.window.__gpawayCurrentAppDestination=()=>'/app/settings/backup'
  ui.openMobilePasswordPage()
  assert.equal(ui.location.pathname+ui.location.hash,'/app/settings/backup#login')
  ui.tabButtons[1].events.click()
  assert.equal(ui.location.pathname+ui.location.hash,'/app/settings/backup#register')
  ui.location.hash=''
  ui.media.events.change()
  assert.equal(ui.location.pathname+ui.location.hash,'/app/settings/backup#register')
  ui.tabButtons[0].events.click()
  assert.equal(ui.location.pathname+ui.location.hash,'/app/settings/backup#login')
})

test('mobile sign-in carries only a known portal destination and preserves the subscription flag',()=>{
  for(const section of ['export','delete','history','account-log','authenticator','passkeys','ai','email']){
    const ui=formFixture(true)
    ui.location.href='https://gpaway.example/app?privacyReturn=%2Fportal%2F'+section+'&code=sample&state=sample#access_token=sample'
    ui.openMobilePasswordPage()
    ui.tabButtons[1].events.click()
    assert.equal(ui.location.href,'https://gpaway.example/app?privacyReturn=%2Fportal%2F'+section+'#register')
  }
  const ui=formFixture(true)
  ui.location.href='https://gpaway.example/?privacyReturn=%2Fother&token_hash=sample#subscription'
  ui.window.__gpawayCurrentAppDestination=()=>'/app#subscription'
  ui.openMobilePasswordPage()
  assert.equal(ui.location.href,'https://gpaway.example/app#login')
  ui.tabButtons[1].events.click()
  assert.equal(ui.history.state.gpawaySubscription,true)
  assert.equal(ui.location.href,'https://gpaway.example/app#register')
})

test('a desktop language reload reopens the registration tab without storing draft credentials',()=>{
  const ui=formFixture(true)
  ui.media.matches=false
  ui.location.hash='#subscription'
  ui.tabButtons[1].events.click()
  ui.draft()
  assert.equal(ui.location.href,'https://gpaway.example/app#register')
  assert.equal(JSON.stringify(ui.history.state),'{"gpawaySubscription":true}')
  const reloaded=formFixture(true)
  reloaded.media.matches=false
  delete reloaded.authPage.dataset.mobileRoute
  reloaded.location.href=ui.location.href
  reloaded.syncMobileAuthRoute()
  assert.equal(reloaded.tabsWrap.dataset.mode,'register')
  assert.equal(reloaded.authPage.dataset.mobileRoute,undefined)
  assert.equal(reloaded.userInput.value+reloaded.passInput.value+reloaded.confirmInput.value,'')
  reloaded.tabButtons[0].events.click()
  assert.equal(reloaded.location.href,'https://gpaway.example/app#login')
})

test('resizing preserves registration in the existing form, leaving it clears both inputs',()=>{
  const ui=formFixture(true)
  ui.tabButtons[1].events.click()
  ui.draft()
  for(const matches of [false,true]){
    ui.media.matches=matches
    ui.media.events.change()
    assert.equal(ui.location.hash,'#register')
    assert.equal(ui.authPage.dataset.mobileRoute,matches?'register':undefined)
    assert.equal(ui.passStepOpen,true)
    assert.equal(ui.passInput.value,'test draft')
    assert.equal(ui.confirmInput.value,'test draft')
    assert.equal(ui.passInput.scrolled,'nearest')
  }
  assert.deepEqual(ui.history.state,{gpawayAuth:true})
  ui.location.hash='#start'
  ui.syncMobileAuthRoute()
  assert.equal(ui.passInput.value,'')
  assert.equal(ui.confirmInput.value,'')
})

test('first-use feedback clears only when the missing cohort or major is corrected',async()=>{
  const handlers={},feedback=element(),fields={'onboarding-error':feedback}
  const cohort=fields['onboarding-cohort']={id:'onboarding-cohort',value:'',validity:{valid:false},focus(){}}
  const major=fields['onboarding-major']={id:'onboarding-major',value:'',validity:{valid:false}}
  const account={keyId:'fixture',needsSetup:true}
  const env={setupOwner:account.keyId,onboardingDialog:element(),
    document:{getElementById:id=>fields[id]},onboardingForm:{addEventListener:(name,fn)=>{handlers[name]=fn}},
    window:{gpAction:fn=>fn,__gpawayActiveAccount:account,__gpawayNeedsMajor:()=>true,
      __gpawayCompleteSetup(major,year){assert.equal(year,2026);if(!major)throw Error('请选择学院和专业。')}}}
  vm.runInNewContext(part('const setupFeedback =', '    // 返回认证界面。'),env)
  const submit=()=>handlers.submit({preventDefault(){}})
  const change=(target,value)=>{target.value=value;target.validity.valid=Boolean(value);handlers.change({target})}
  await submit()
  assert.equal(feedback.hidden,false)
  change(major,'finance')
  change(cohort,'')
  assert.equal(feedback.hidden,false)
  change(cohort,'2026')
  assert.equal(feedback.hidden,true)
  change(major,'')
  await submit()
  assert.equal(feedback.hidden,false)
  change(major,'finance')
  assert.equal(feedback.hidden,true)
  assert.equal(account.needsSetup,true)
  await submit()
  assert.equal(account.needsSetup,false)
})

test('keyboard movement waits for a stable viewport and only reveals a still-hidden sign-in field once',()=>{
  function fixture(){
    const timers=new Set(),scrolls=[]
    const field={getBoundingClientRect:()=>({top:340,bottom:384,height:44}),
      scrollIntoView:opts=>scrolls.push(opts.block)}
    const env={viewport:{height:568,scale:1,offsetTop:0},mobileMQ:{matches:false},window:{},
      document:{activeElement:field,getElementById:()=>null,querySelector:()=>null},
      authPage:{hidden:false},mode:'login',userInput:field,passInput:element(),confirmInput:element(),
      setTimeout:fn=>{timers.add(fn);return fn},clearTimeout:fn=>timers.delete(fn)}
    vm.runInNewContext(part('const shortForms =', 'function queuePosition()'),env)
    env.viewport.height=305
    env.positionSheets()
    env.viewport.height=280
    env.positionSheets()
    assert.deepEqual(scrolls,[])
    return {env,scrolls,finish(){for(const fn of timers)fn();timers.clear()}}
  }
  const {env,scrolls,finish}=fixture()
  finish()
  assert.deepEqual(scrolls,['center'])
  env.viewport.offsetTop=30
  env.positionSheets()
  finish()
  assert.deepEqual(scrolls,['center'])
  for(const change of [
    ui=>{ui.viewport.offsetTop=150},ui=>{ui.viewport.height=568},ui=>{ui.viewport.scale=1.5},
    ui=>{ui.document.activeElement=ui.passInput},ui=>{ui.mode='register'},ui=>{ui.authPage.hidden=true},
    ui=>{ui.document.querySelector=()=>element()},ui=>{ui.window.__gpawayActiveAccount={}}
  ]){
    const current=fixture()
    change(current.env)
    current.env.positionSheets()
    current.finish()
    assert.deepEqual(current.scrolls,[])
  }
})

test('on a short visual viewport the focused input scrolls into view once, including landscape phones',()=>{
  const dialog=element(),field=element(),viewport={height:390,offsetTop:0}
  field.matches=selector=>selector==='input'
  dialog.contains=node=>node===field
  dialog.open=true
  dialog.style={setProperty(name,value){this[name]=value}}
  dialog.toggleAttribute=(name,on)=>{dialog[name]=on}
  const env={
    viewport,mobileMQ:{matches:false},requestAnimationFrame:cb=>cb(),
    document:{getElementById:id=>id==='auth-email-dialog'?dialog:null,activeElement:field}
  }
  vm.runInNewContext(part('const shortForms =', 'function queuePosition()'),env)
  viewport.height=192
  env.positionSheets()
  assert.equal(dialog['data-short-viewport'],true)
  assert.equal(dialog.style['--sheet-height'],'192px')
  assert.equal(field.scrolled,'center')
  field.scrolled=null
  viewport.offsetTop=12
  env.positionSheets()
  assert.equal(field.scrolled,null)
  viewport.height=390
  env.positionSheets()
  assert.equal(dialog['data-short-viewport'],false)
})

test('email and appeal errors become visible after validation without forcing an unavailable appeal form into view',()=>{
  const emailError=element(),feedbackEl=element(),formEl=element()
  emailError.hidden=feedbackEl.hidden=true
  const feedback=part('function showFeedback(', 'async function appealRequest(',readFileSync('appeal.html','utf8'))
  const env={emailError,feedbackEl,formEl}
  vm.runInNewContext(part('function showEmailError(', 'async function submitEmailForm(')+feedback,env)
  env.showEmailError('Try again')
  assert.equal(emailError.hidden,false)
  assert.equal(emailError.scrolled,'nearest')
  formEl.hidden=true
  env.showFeedback('error','Link unavailable')
  assert.equal(feedbackEl.scrolled,undefined)
  formEl.hidden=false
  env.showFeedback('error','Please give more detail')
  assert.equal(feedbackEl.hidden,false)
  assert.equal(feedbackEl.scrolled,'nearest')
})

test('password form distinguishes rejected credentials, outages and changes with session warnings',async()=>{
  const submit={},cpError={},calls=[]
  const env={navigator:{onLine:true},cpError,cpDialog:{open:true,dataset:{},addEventListener(_,handler){env.close=handler}},
    cpForm:{querySelector:()=>submit,addEventListener(_,handler){env.save=handler},reset(){calls.push('reset')}},
    cpCurrent:{value:'old-input'},cpNext:{value:'new-input'},cpConfirm:{value:'new-input'},
    window:{gpAction:fn=>fn,__gpawayActiveAccount:{},__gpawayCloud:{},__gpawayCloseDialog:()=>calls.push('close')}}
  vm.runInNewContext(part('function connectionHint()', 'async function openEmailVerification(')+
    part('let passwordRequest;','openDeleteAcctBtn?.addEventListener('),env)
  for(const [error,message] of [
    [{code:'invalid_credentials'},/检查当前密码/],[{status:429},/过于频繁/],[{status:503},/无法连接/],
    [{code:'totp_status'},/动态验证/],[{code:'totp_cancelled'},/尚未完成/],
    [{code:'credential_check'},/重新登录/],[{code:'weak_password'},/强度/],[{code:'same_password'},/不能与当前密码相同/],
    [{message:'Internal detail'},/^更新失败/]
  ]){
    env.window.__gpawayCloud.changePassword=async()=>{throw error}
    await env.save({preventDefault(){}})
    assert.match(cpError.textContent,message)
    assert.equal(submit.disabled,false)
  }
  assert.deepEqual(calls,[])
  for(const warning of ['sessions','signIn',undefined]){
    env.window.__gpawayCloud.changePassword=async()=>warning
    await env.save({preventDefault(){}})
    assert.match(cpError.textContent,warning==='sessions'?/密码已更新.*其他会话/:warning?/密码已更新.*重新登录/:/^$/)
  }
  assert.deepEqual(calls,['reset','reset','close'])
  const notices=[]
  env.window.__gpawayAnnounce=msg=>notices.push(msg)
  env.window.__gpawayCloud.changePassword=async (_old,_next,current)=>{
    assert.equal(current(),true)
    env.close()
    assert.equal(current(),false,'reopening the dialog cannot resume an old request')
  }
  await env.save({preventDefault(){}})
  assert.deepEqual(notices,['密码已更新。'])
  env.window.__gpawayCloud.changePassword=async()=>{env.window.__gpawayActiveAccount={}}
  await env.save({preventDefault(){}})
  assert.equal(notices.length,1,'a different account must not see the previous request result')
})

test('repeated Escape and native dialog dismissal cannot skip recovery or leave a pending challenge',()=>{
  const src=readFileSync('assets/user-totp.js','utf8')
  const code=part('function cancel(event) {','document.body.appendChild(panel);',src)
  for(const stage of ['login','change','reset','codes']){
    const handlers={},results=[]
    const listen=(name,handler)=>{handlers[name]=handler}
    const panel={open:true,isConnected:true,addEventListener:listen,showModal(){this.open=true}}
    const cancelBtn=stage==='login'?null:{hidden:stage!=='change',addEventListener:listen}
    const env={document:{addEventListener:listen},panel,cancelBtn,recBtn:{},
      resetMode:{hidden:stage!=='reset'},codesMode:{hidden:stage!=='codes'},resolve:value=>results.push(value)}
    vm.runInNewContext(code,env)
    let prevented=0
    const key={key:'Escape',stopPropagation(){},preventDefault(){prevented++}}
    const presses=stage==='change'?1:3
    for(let i=0;i<presses;i++)handlers.keydown(key)
    assert.equal(prevented,presses)
    assert.deepEqual(results,stage==='change'?[false]:[])
    if(stage==='change')continue
    panel.open=false
    handlers.close()
    assert.equal(panel.open,stage!=='login')
    assert.deepEqual(results,stage==='login'?[false]:[])
  }
})

test('the server retry delay reaches password and email hints without changing sign-in policy', async()=>{
  const i18n=require('../assets/i18n-core')
  const cloud=readFileSync('assets/cloud-account-entry.js','utf8')
  let seconds='900'
  const reserve=vm.runInNewContext(part('async function reserveAttempt(', 'async function credentialPermit(',cloud)+';reserveAttempt',{
    fetch:async()=>new Response('',{status:429,headers:seconds?{'Retry-After':seconds}:{}}),AbortSignal
  })
  const handlers=vm.runInNewContext(part('function connectionHint()', 'async function openEmailVerification(')+';({passwordError,emailRequestError})',
    {window:{GPAwayI18n:i18n},navigator:{onLine:true}})
  const old=i18n.getLang()
  try{
    for(const [locale,expected] of [['zh',/15 分钟/],['zh-Hant',/15 分鐘/],['en',/15 minutes/]]){
      i18n.setLang(locale)
      for(const kind of ['signin','send','signup','verify','recovery']){
        await assert.rejects(reserve(kind,'student@example.invalid'),e=>{
          assert.equal(e.status,429)
          assert.match(handlers.passwordError(e),expected)
          assert.match(handlers.emailRequestError(e,true),expected)
          return true
        })
      }
    }
    for(const [duration,expected] of [['30',/30 seconds/],['60',/1 minute\./],['1',/1 second\./],
      ['invalid',/later/],['-1',/later/],['',/later/],['9000000',/later/]]){
      seconds=duration
      await assert.rejects(reserve('send','student@example.invalid'),e=>{
        assert.match(handlers.emailRequestError(e,false),expected)
        return true
      })
    }
  } finally { i18n.setLang(old) }
})

test('email verification distinguishes transport failures from rate limits and rejected codes',()=>{
  const env={window:{},navigator:{onLine:true}}
  const hint=vm.runInNewContext(part('function connectionHint()', 'async function openEmailVerification(')+';emailRequestError',env)
  for(const error of [{status:503},{status:408},{status:0},{name:'TimeoutError'},{name:'AuthRetryableFetchError'},new TypeError()]){
    assert.match(hint(error,true),/无法连接云端/)
    assert.match(hint(error,false),/无法连接云端/)
  }
  assert.match(hint({status:429},true),/过于频繁/)
  assert.match(hint({status:400},true),/核对验证码/)
  assert.match(hint({status:400},false),/验证码发送失败/)
  env.navigator.onLine=false
  assert.match(hint(new Error(),true),/离线/)
})

test('dock icons supplement clipped labels only, including after rotation and language changes',()=>{
  const dock = element(), labels = Array.from({length:5},()=>({clientWidth:52,scrollWidth:48}))
  const observed = []
  let resize, translate
  dock.toggleAttribute = (key,on)=>{dock[key]=on}
  vm.runInNewContext(part('const dockLabels =', 'const mSysSeg ='),{
    document:{}, mobileDock:dock, mobileDockTabs:labels.map(label=>({querySelector:()=>label})),
    ResizeObserver:class { constructor(fn){resize=fn} observe(label){observed.push(label)} },
    MutationObserver:class { constructor(fn){translate=fn} observe(target){assert.equal(target,dock)} }
  })
  assert.deepEqual(observed,labels)
  dock.offsetWidth=304
  resize()
  assert.equal(dock['data-dock-icons'],false)
  labels[3].scrollWidth=82
  translate()
  assert.equal(dock['data-dock-icons'],true)
  dock.offsetWidth=0
  labels[3].clientWidth=84
  resize()
  assert.equal(dock['data-dock-icons'],true)
  dock.offsetWidth=432
  resize()
  assert.equal(dock['data-dock-icons'],false)
})

test('embedded settings forms scroll in their parent, including password changes on a short mobile screen',()=>{
  const css=readFileSync('assets/styles.css','utf8').replace(/\/\*[\s\S]*?\*\//g,'')
  const registered=part('const settingsDetails = new Map()', 'const settingsScroller =')
  const ids=[...registered.matchAll(/\['([\w-]+-dialog)',/g)].map(m=>'#'+m[1])
  assert.ok(ids.includes('#change-password-dialog'))
  const fixed=[...css.matchAll(/([^{}]+)\{[^{}]*\bposition:\s*fixed\b/g)]
    .flatMap(m=>m[1].split(',').map(s=>s.trim()))
  // A bare ID overrides the later, more specific-looking non-modal rule.
  for(const id of ids)assert.ok(!fixed.includes(id),id+' still has fixed positioning outside :modal')
  assert.match(css,/\.settings-detail-page\s*>\s*dialog\[open\]:not\(:modal\)\s*\{[^}]*position:\s*static/)
})

test('settings Back restores the root scroll and keeps the focused row above the mobile dock',()=>{
  const scroller={scrollTop:350}, root=element(), term=element()
  term.id='settings-sub-term'
  let offset=637, focused=0
  const trigger={
    focus(){focused++},
    getBoundingClientRect:()=>({top:offset-scroller.scrollTop,bottom:offset+90-scroller.scrollTop})
  }
  root.querySelector=sel=>sel==='[data-settings-open="term"]'?trigger:null
  const dock={getBoundingClientRect:()=>({top:490})}
  const env={
    window:{matchMedia:()=>({matches:true}),__gpawayRevealPanel(){}},
    document:{activeElement:trigger,getElementById:id=>id==='mobile-dock'?dock:term},
    requestAnimationFrame:fn=>{env.frame=fn},
    settingsRootView:root, settingsPanels:[root,term],
    settingsPageEl:{hidden:false,closest:()=>scroller},
    settingsPageHead:{getBoundingClientRect:()=>({bottom:60})}
  }
  vm.runInNewContext(part('const settingsScroller =', 'window.__gpawayOpenSettingsDetail =')+
    part('function showSettingsRoot()', "document.querySelectorAll('[data-settings-open]')"),env)
  env.openSettingsSubpage('term')
  assert.equal(scroller.scrollTop,0)
  env.showSettingsRoot()
  scroller.scrollTop=0 // Native history restoration runs after the popstate callback.
  env.frame()
  assert.equal(scroller.scrollTop,350)
  assert.equal(focused,1)
  env.openSettingsSubpage('term')
  offset=870
  env.showSettingsRoot()
  env.frame()
  assert.equal(trigger.getBoundingClientRect().bottom,490)
  env.openSettingsSubpage('term')
  env.settingsPageEl.hidden=true
  env.showSettingsRoot()
  assert.equal(scroller.scrollTop,0)
  assert.equal(focused,2)
})

test('reselecting Settings from the header or mobile dock closes the detail without submitting it',()=>{
  const root=element(), rules=element(), detail=element(), form=element(), trigger=element()
  rules.id='settings-sub-rules'
  trigger.dataset.settingsOpen='rules'
  const controls={
    '[data-settings-open]':trigger,
    '[data-settings-back]':element(),
    'header.masthead [data-page="settings"]':element(),
    '#mobile-dock [data-m-tab="settings"]':element(),
    '[data-page="settings"]':element() // An inline shortcut has its own subpage destination.
  }
  const document={
    scrollingElement:{scrollTop:0},
    getElementById:id=>id===rules.id?rules:null,
    querySelectorAll:selectors=>selectors.split(',').map(s=>controls[s.trim()]).filter(Boolean)
  }
  form.show=()=>{form.open=true}
  form.close=()=>{form.open=false}
  form.submit=()=>assert.fail('Navigation must not submit the form')
  detail.append=node=>{form.attached=node===form}
  const anchor={after:node=>{assert.equal(node,form);form.attached=false}}
  const window={matchMedia:()=>({matches:false}),__gpawayRevealPanel(){}}
  const env={window,document,settingsRootView:root,settingsPageEl:element(),settingsPanels:[root,rules,detail],
    settingsDetails:new Map([[form,{parent:'rules',panel:detail,back:element(),anchor}]])}
  vm.runInNewContext(part('const settingsScroller =', 'window.__gpawayCloseSettingsDetail =')+
    part('function showSettingsRoot()', '/* Clicking "设置当前学期"'),env)
  assert.equal(controls['[data-page="settings"]'].events.click,undefined)
  for(const selector of ['header.masthead [data-page="settings"]','#mobile-dock [data-m-tab="settings"]']){
    const control=controls[selector]
    trigger.events.click()
    assert.equal(root.hidden,true)
    control.events.click()
    assert.equal(root.hidden,false)
    // Deep links select Settings and then the requested child.
    control.events.click()
    trigger.events.click()
    assert.equal(window.__gpawayOpenSettingsDetail(form),true)
    assert.ok(form.open&&form.attached&&!detail.hidden)
    control.events.click()
    assert.ok(!root.hidden&&!root.inert&&rules.hidden&&detail.hidden)
    assert.ok(!form.open&&!form.attached)
  }
})

test('a short avatar dialog keeps the circular preview at the same size as its crop canvas',()=>{
  const css=readFileSync('assets/styles.css','utf8')
  const stage=part('.avatar-crop-stage {','}',css)
  const canvas=part('#avatar-crop-canvas {','}',css)
  assert.match(stage,/flex-shrink:\s*0;/)
  const size=stage.match(/\bwidth:\s*(\d+px);/)[1]
  for(const block of [stage,canvas]){
    assert.equal(block.match(/\bwidth:\s*(\d+px);/)[1],size)
    assert.equal(block.match(/\bheight:\s*(\d+px);/)[1],size)
  }
})

test('cancelling logout after the unsynced data warning closes the dialog and stays signed in',async()=>{
  for(const outcome of ['cancel','error','leave']){
    const calls=[]
    const env={transitioning:false,logoutDialog:{close:()=>calls.push('close')},history:{replaceState(){}},
      logoutForm:{addEventListener(_,handler){env.submit=handler}},
      leaveToAuthPage:()=>calls.push('leave'),
      window:{gpAction:fn=>fn,__gpawayActiveAccount:{cloud:true},__gpawayAnnounce:()=>calls.push('error'),
        __gpawayCloud:{async logout(){if(outcome==='error')throw Error('failed');if(outcome==='cancel')return false}}}}
    vm.runInNewContext(part("logoutForm?.addEventListener('submit'", "openChangePwBtn?.addEventListener("),env)
    await env.submit({preventDefault(){}})
    assert.deepEqual(calls,outcome==='cancel'?['close']:outcome==='error'?['error']:['close','leave'])
    if(outcome!=='leave')assert.equal(env.transitioning,false)
  }
})
