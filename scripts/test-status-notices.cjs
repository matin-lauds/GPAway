'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {readFileSync} = require('node:fs')
const core = readFileSync('assets/core-app.js', 'utf8')

function notices() {
  const timers = new Map(), events = {}
  const toast = {
    classList:{add(){},remove(){},replace(){}},
    querySelector:selector => selector === 'button' && toast.undo,
    getBoundingClientRect:()=>({top:70,bottom:170,left:14,right:306})
  }
  const window = {
    __gpawayActiveAccount: {keyId:'first'},
    __gpawayRenderToast(text,undo) { Object.assign(toast,{text,undo,firstChild:!!text}) }
  }
  const context = vm.createContext({
    window, $:()=>toast, reducedMotion:{matches:true},
    document:{addEventListener:(event,fn)=>{events[event]=fn}},
    setTimeout(fn,delay){timers.set(fn,delay);return fn},
    clearTimeout:fn=>timers.delete(fn)
  })
  vm.runInContext('let toastTimer, toastVersion = 0\n' +
    core.slice(core.indexOf('function renderToast('),core.indexOf('function validateCodes(')), context)
  return {toast, window, events, timers, show:context.announce, dismiss:context.dismissToast}
}

test('notices use the translated length and leave the full undo window available',()=>{
  const {show,timers,window} = notices()
  const delay = () => {
    assert.equal(timers.size,1)
    return [...timers.values()][0]
  }
  show('已保存')
  assert.equal(delay(),2400)
  show('请在设置中确认当前学期，再同步本学期的课程。')
  assert.ok(delay()>2400 && delay()<8000)
  window.GPAwayI18n = {translateText:()=> 'Long translated notice. '.repeat(12)}
  show('已保存')
  assert.equal(delay(),8000)
  window.GPAwayI18n.translateText = () => 'Saved'
  show('已保存',()=>{})
  assert.equal(delay(),8000)
})

test('a covered field dismisses only passive feedback and only on an actual overlap',()=>{
  const {show,toast,events,timers} = notices()
  const target = {matches:()=>true,getBoundingClientRect:()=>({top:15,bottom:60,left:50,right:260})}
  show('Keep typing')
  events.focusin({target})
  assert.equal(toast.text,'Keep typing')
  target.getBoundingClientRect=()=>({top:52,bottom:96,left:50,right:260})
  events.beforeinput({target})
  assert.equal(toast.text,'')
  assert.equal(timers.size,0)
  show('Course removed',()=>{})
  events.beforeinput({target})
  assert.equal(toast.text,'Course removed')
})

test('only a current, single-use undo can run, including after the original account signs back in',()=>{
  const {show,toast,window,dismiss,timers} = notices()
  let writes=0
  const first=window.__gpawayActiveAccount
  const undo=()=>{writes++}
  show('First action',undo)
  const stale=toast.undo
  window.__gpawayActiveAccount={keyId:'second'}
  stale()
  assert.equal(writes,0)
  dismiss()
  assert.equal(timers.size,0)
  assert.equal(toast.text,'')
  window.__gpawayActiveAccount=first
  show('Second action',undo)
  const current=toast.undo
  stale()
  assert.equal(writes,0)
  current()
  current()
  assert.equal(writes,1)
  assert.equal(toast.text,'')
})

test('closing a form after a session change does not publish the old confirmation or undo',async()=>{
  const window={__gpawayActiveAccount:{keyId:'first'}}
  let finish
  const context=vm.createContext({window,closeDialog:()=>new Promise(done=>{finish=done})})
  vm.runInContext(core.slice(core.indexOf('async function closeForCurrentAccount('),
    core.indexOf('function celebrateCourseCompletion(')),context)
  const previous=context.closeForCurrentAccount({})
  window.__gpawayActiveAccount={keyId:'first'}
  finish()
  assert.equal(await previous,false)
  const active=context.closeForCurrentAccount({})
  finish()
  assert.equal(await active,true)
})

test('returning to sign-in clears the outgoing account’s status, undo and timer',()=>{
  const {show,toast,window,dismiss,timers}=notices()
  const auth=readFileSync('assets/liquid-glass-auth.js','utf8')
  const noop=()=>{}
  Object.assign(window,{__gpawayDismissToast:dismiss,scrollTo:noop})
  const leave=vm.runInNewContext(auth.slice(auth.indexOf('function leaveToAuthPage('),
    auth.indexOf('function openSuspensionNotice('))+'\nleaveToAuthPage',{
      window, reduceMotion:{matches:true}, setTimeout:fn=>fn(), requestAnimationFrame:fn=>fn(),
      appShell:{classList:{add:noop,remove:noop}}, authPage:{}, userInput:{},
      localStorage:{removeItem:noop}, sessionStorage:{removeItem:noop}, SESSION_KEY:'test',
      syncAccountBadge:noop, setMode:noop
    })
  show('Private action',()=>{})
  leave()
  assert.equal(window.__gpawayActiveAccount,null)
  assert.equal(toast.text,'')
  assert.equal(toast.undo,undefined)
  assert.equal(timers.size,0)
})
