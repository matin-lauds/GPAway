'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const vm = require('node:vm')
const source = readFileSync(require.resolve('../assets/ai-workspace.js'),'utf8')

function workspaceFunction(name,context) {
  const start = source.search(new RegExp('(?:async )?function '+name+'\\('))
  assert.ok(start>0)
  const end = source.indexOf('\n    }',start)
  return vm.runInNewContext('('+source.slice(start,end+6)+')',context)
}

function scenario(kind='image') {
  const seen = []
  const state = {consentValid:true,messages:[{role:'user',attachments:[{id:'own',kind,fileName:'synthetic'}]}]}
  const target = {dataset:{viewAttachment:'own'},isConnected:true,closest:()=>null,
    setAttribute(){},removeAttribute(){},querySelector:()=>null}
  const root = {contains:()=>target.isConnected,appendChild:()=>seen.push('open')}
  const document = Object.assign(new EventTarget(),{createElement:()=>({
    setAttribute(){},focus(){},remove:()=>seen.push('close'),click:()=>seen.push('download'),
    replaceChildren:()=>seen.push('display')
  })})
  const ctx = {state,root,document,window:new EventTarget(),host:{closest:()=>null},AbortController,
    MutationObserver:class {observe(){} disconnect(){}},
    Image:class {constructor(){ctx.image=this} removeAttribute(){}},
    bridge:{toast:()=>seen.push('error')},archiveText:x=>x,safeUrl:x=>x,closeAttachment:null,
    isCurrentOwner:()=>true,
    apiFetch:async (_bridge,action,{query,signal})=>{
      seen.push(action+'/'+query.op)
      ctx.signal=signal
      return {ok:true,json:async()=>({url:'https://storage.example.invalid/own',attachment:{kind,id:'own'}})}
    }}
  const open = workspaceFunction('viewAttachment',ctx)
  return {ctx,target,seen,view:()=>open({target:{closest:()=>target}})}
}

test('a preview cannot outlive its owner, message, or consent',async()=>{
  for(const action of ['switch','changeChat','withdraw','dismiss','fullscreenchange','pagehide']){
    const {ctx,target,seen,view}=scenario()
    await view()
    const lateLoad=ctx.image.onload
    if(action==='switch')ctx.isCurrentOwner=()=>false
    if(action==='changeChat')target.isConnected=false
    if(action==='withdraw')ctx.state.consentValid=false
    if(action==='dismiss')ctx.closeAttachment()
    if(action==='fullscreenchange')ctx.document.dispatchEvent(new Event(action))
    if(action==='pagehide')ctx.window.dispatchEvent(new Event(action))
    lateLoad()
    assert.deepEqual(seen,['open','ai-attachments/signed-url','close'],action)
    assert.equal(ctx.signal.aborted,true,action)
  }
})

test('history only opens the selected owner attachment and ignores obsolete signed links',async()=>{
  for(const kind of ['file','image']){
    const {ctx,target,seen,view}=scenario(kind)
    target.dataset.viewAttachment='unrelated'
    await view()
    assert.deepEqual(seen,[])
    target.dataset.viewAttachment='own'
    const pending=view()
    ctx.isCurrentOwner=()=>false
    await pending
    assert.equal(ctx.image,undefined)
    assert.ok(!seen.includes('download'))
    ctx.isCurrentOwner=()=>true
    await view()
    if(kind==='image'){
      ctx.image.onload()
      assert.equal(seen.at(-1),'display')
      ctx.closeAttachment()
    }else assert.equal(seen.at(-1),'download')
    assert.equal(ctx.closeAttachment,null)
  }
})

test('only explicit removal of an unsent upload discards its ticket, even before prepare resolves',async()=>{
  for(const step of ['prepare','complete','ready','sent','switch']){
    const calls=[]
    const state={attachments:[]}
    let release
    const hold=new Promise(resolve=>{release=resolve})
    const ctx={state,root:{isConnected:true},bridge:{getUserId:()=> 'current'},isCurrentOwner:()=>true,
      unsentUploads:new WeakMap(),render(){},
      FileReader:class {readAsDataURL(){ctx.finished=this.onload()}},
      apiFetch:async(_bridge,_action,{body})=>{
        calls.push(body.op)
        if(body.op===step)await hold
        if(body.op==='delete')assert.equal(body.id,'owned')
        return {ok:true,json:async()=>({id:'owned',attachment:{id:'owned',parseStatus:'ready'}})}
      },
      fetch:async()=>({ok:true})}
    ctx.discardUpload=workspaceFunction('discardUpload',ctx)
    const upload=workspaceFunction('handleUpload',ctx)
    await upload({name:'course.txt',size:40,type:'text/plain'},'file',{})
    await new Promise(setImmediate)
    const [item]=state.attachments.splice(0,1)
    if(step==='sent')ctx.unsentUploads.delete(item)
    if(step==='switch')ctx.isCurrentOwner=()=>false
    ctx.discardUpload(item)
    release()
    await ctx.finished
    assert.equal(calls.filter(op=>op==='delete').length,['sent','switch'].includes(step)?0:1,step)
    assert.equal(calls.includes('complete'),step!=='prepare',step)
    assert.equal(state.attachments.length,0)
  }
})
