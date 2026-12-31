'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {fixture,migration}=require('./support/test-db.cjs')
const {prepare}=require('./support/test-matins.cjs')
const {connect}=require('./support/test-routes.cjs')
const {executeTool}=require('../api/_lib/ai-tools')
const {item,courseResolver}=require('./support/test-kw-requisites.cjs')
const account=require('../api/account-status')
const fs=require('node:fs')
const vm=require('node:vm')

const terms=(...codes)=>[{term:'0-春季',courses:codes.map(code=>({code}))}]
async function setup(t){
  const rules={}
  t.mock.method(require('../api/_lib/keanwise-catalog'),'requisitesFor',courseResolver(rules))
  const state={currentTerm:'0-秋季',enrollmentYear:2026,major:'finance',US:{records:{}},China:{records:{}},
    registrations:{'0-春季':['MATH 1010']},preferences:{theme:'dark'}}
  const f=await fixture(state,['matins_schedule','study_plan_receipts'])
  t.after(f.close)
  const mat=await prepare(f)
  const read=async(sql,args)=>(await f.db.query(sql,args)).rows
  const api=connect(f,async(url,opts,uid)=>{
    const get=k=>url.searchParams.get(k)?.slice(3)
    if(url.pathname.endsWith('/gpaway_ai_messages')&&get('cards')){
      assert.equal(get('user_id'),uid)
      assert.equal(get('role'),'assistant')
      return Response.json(await read("select id,session_id,cards from gpaway_ai_messages where user_id=$1 and role='assistant' and cards @> $2 limit 9",[uid,get('cards')]))
    }
    if(url.pathname.endsWith('/gpaway_ai_plan_snapshots')){
      assert.equal(get('user_id'),uid)
      return Response.json(await read('select message_id,applied_patch from gpaway_ai_plan_snapshots where user_id=$1 and id=$2 and reverted_at is null',[uid,get('id')]))
    }
    return mat.rest(url,opts,uid)
  })
  t.after(api.restore)
  const auth={env:{url:process.env.GPAWAY_SUPABASE_URL,publicKey:'test-only',serviceKey:'local-only'},user:{id:f.uid},bearer:'Bearer test-token'}
  const {card}=await executeTool('generate_study_plan_draft',{termCount:2},{auth,question:'Draft a two-semester study plan',lang:'en'})
  rules['ENG 1300']=[item('ESL*0305','either')]
  const post=(op,body={},headers={})=>api.request(account,{headers,query:{action:'ai-plan-apply'},body:{op,...body}})
  const current=async(uid=f.uid)=>(await read('select state,revision from gpaway_account_state where user_id=$1',[uid]))[0]
  const reload=async id=>{
    const r=await api.request(account,{method:'GET',query:{action:'ai-sessions',op:'get',id:mat.session}})
    assert.equal(r.code,200,JSON.stringify(r.body))
    return r.body.messages.find(m=>m.id===id).cards[0]
  }
  return {state,f,mat,api,card,post,current,reload,rules}
}

test('selected study courses persist on the original card, survive a reopen and undo exactly once',async t=>{
  const {state,f,mat,api,card,post,current,reload,rules}=await setup(t)
  const messageId=await mat.addCard(card)
  const selection=terms('CPS 1032')
  const study={messageId,index:0,terms:selection}
  const other=randomUUID()
  await f.insert(other,state)
  await f.db.query('insert into gpaway_ai_consents(user_id,consent_version,status) select $1,consent_version,status from gpaway_ai_consents where user_id=$2',[other,f.uid])
  const args={p_user:f.uid,p_revision:1,p_message:messageId,p_index:0,p_card:card,p_terms:selection,p_undo:null}
  for(const role of ['anon','authenticated'])await assert.rejects(f.rpc('gpaway_study_plan_change',args,role),/permission denied/)
  for(const p_terms of [terms('CPS 1032','CPS 1032'),terms('FIN 3310'),terms('MATH 1010')]){
    assert.equal(await f.rpc('gpaway_study_plan_change',{...args,p_terms}),null)
    assert.deepEqual(await current(),{revision:1,state})
  }
  assert.equal((await post('preview',{study},{'x-gpaway-account':other})).code,409)
  assert.equal((await post('apply',{study})).code,400)
  assert.equal((await post('preview',{study:{...study,index:1}})).code,409)
  assert.equal((await post('preview',{study:{...study,terms:terms('FIN 3310')}})).code,409)
  assert.equal((await post('preview',{study:{...study,terms:terms('ENG 1300')}})).code,422)
  assert.equal((await post('apply',{terms:selection,confirmed:true,reviewed:true,revision:1})).code,409)
  await f.db.exec("update gpaway_ai_consents set status='withdrawn'")
  assert.equal((await post('preview',{study})).code,403)
  await f.db.exec("update gpaway_ai_consents set status='granted'")
  const preview=await post('preview',{study})
  assert.equal(preview.code,200,JSON.stringify(preview.body))
  assert.deepEqual(preview.body.added,[{term:'0-春季',code:'CPS 1032'}])
  assert.equal(preview.body.terms[0].totalCredits,3)
  const apply={study,confirmed:true,reviewed:true,revision:preview.body.revision,receipt:preview.body.receipt,expires:preview.body.expires}
  rules['CPS 1032']=['ACCT*2200']
  const blocked=await post('apply',apply)
  assert.equal(blocked.code,422)
  assert.match(blocked.body.error,/缺少先修 ACCT 2200/)
  rules['CPS 1032']=null
  assert.equal((await post('apply',apply)).code,409)
  assert.deepEqual(await current(),{revision:1,state})
  rules['CPS 1032']=[]
  for(const override of [{receipt:''},{expires:0},{reviewed:false},{revision:4},{study:{...study,terms:terms('CPS 1032','ESL 0303')}}]){
    assert.equal((await post('apply',{...apply,...override})).code,409)
  }
  api.select(other)
  assert.equal((await post('apply',apply)).code,409)
  assert.deepEqual(await current(other),{revision:1,state})
  api.select(f.uid)
  await f.db.exec('update gpaway_ai_sessions set archived=true')
  assert.equal((await post('apply',apply)).code,409)
  await f.db.exec('update gpaway_ai_sessions set archived=false')
  assert.deepEqual(await current(),{revision:1,state})
  assert.deepEqual(await reload(messageId),card)
  const applied=await post('apply',apply)
  assert.equal(applied.code,200,JSON.stringify(applied.body))
  const {snapshotId,revision}=applied.body
  assert.equal(revision,2)
  const saved=await reload(messageId)
  assert.deepEqual(saved,applied.body.card)
  assert.ok(saved.confirmed&&!saved.editable&&saved.snapshotId===snapshotId)
  assert.deepEqual(saved.terms.map(t=>t.courses.map(c=>c.code)),[['CPS 1032']])
  assert.deepEqual((await current()).state,{...state,registrations:{'0-春季':['MATH 1010','CPS 1032']}})
  assert.deepEqual((await f.db.query('select previous_state from gpaway_ai_plan_snapshots')).rows[0].previous_state,{registrations:state.registrations})
  assert.equal((await post('apply',apply)).code,422)
  const undo={study:{messageId,index:0},revision,snapshotId}
  assert.equal((await post('undo',{snapshotId})).code,409)
  assert.equal((await post('undo',{...undo,revision:1})).code,409)
  api.select(other)
  assert.equal((await post('undo',undo)).code,409)
  api.select(f.uid)
  await f.db.exec('update gpaway_ai_sessions set archived=true')
  assert.equal((await post('undo',undo)).code,409)
  await f.db.exec('update gpaway_ai_sessions set archived=false')
  const undone=await post('undo',undo)
  assert.equal(undone.code,200)
  assert.deepEqual(await current(),{revision:3,state})
  assert.deepEqual(await reload(messageId),card)
  assert.equal((await post('undo',undo)).code,409)
  assert.equal((await post('apply',apply)).code,409)
})

test('an older client needs one matching old card, and both generations of saved receipt remain reversible',async t=>{
  const {state,f,mat,card,post,current,reload}=await setup(t)
  delete card.receiptVersion
  const legacy={terms:terms('CPS 1032'),reviewed:true,confirmed:true,revision:1}
  assert.equal((await post('apply',legacy)).code,409)
  const messageId=await mat.addCard(card)
  assert.equal((await post('preview',legacy)).code,200)
  const saved=await post('apply',legacy)
  assert.equal(saved.code,200)
  assert.equal((await reload(messageId)).snapshotId,saved.body.snapshotId)
  assert.equal((await post('undo',{snapshotId:saved.body.snapshotId})).code,200)
  assert.deepEqual(await reload(messageId),card)
  await mat.addCard(card)
  assert.equal((await post('apply',{...legacy,revision:3})).code,409)
  assert.deepEqual(await current(),{revision:3,state})
  const beta=migration('lauds_beta')
  await f.db.exec(beta.slice(beta.indexOf('create or replace function public.gpaway_plan_change'),beta.indexOf('revoke insert,update,delete on public.gpaway_ai_shortcuts')))
  const old=await f.rpc('gpaway_plan_change',{p_user:f.uid,p_revision:3,p_added:[{term:'0-春季',code:'CPS 1032'}],p_undo:null})
  assert.equal((await post('undo',{snapshotId:old.snapshotId})).code,200)
  assert.equal((await post('undo',{snapshotId:old.snapshotId})).code,409)
  assert.deepEqual(await current(),{revision:5,state})
  // A modern page can identify an old card even if another identical one exists.
  const study={messageId,index:0,terms:legacy.terms}
  const checked=await post('preview',{study})
  const after=await post('apply',{...checked.body,study,confirmed:true,reviewed:true})
  assert.equal(after.code,200)
  await f.db.exec("update gpaway_account_state set state=jsonb_set(state,'{preferences,theme}','\"light\"')")
  assert.equal((await post('undo',{study,snapshotId:after.body.snapshotId,revision:7})).code,409)
  assert.equal((await current()).state.preferences.theme,'light')
  assert.equal((await reload(messageId)).confirmed,true)
})

test('the study card confirms the exact preview and ignores cancellation, repeated clicks and late account changes',async()=>{
  const src=fs.readFileSync(require.resolve('../assets/ai-workspace.js'),'utf8')
  const bind=src.slice(src.indexOf('    function bindStudy('),src.indexOf('    const imageFiles='))
  const course={...terms('CPS 1032')[0],totalCredits:3}
  const original={type:'plan_draft',confirmed:false,terms:[course]}
  const saved={...original,confirmed:true,snapshotId:randomUUID()}
  const msg={id:randomUUID(),cards:[original]}
  const state={consentValid:true,messages:[msg]}
  const events={},calls=[],commits=[]
  const el={dataset:{study:'0:0'},isConnected:true,setAttribute(){},removeAttribute(){},querySelectorAll(){return []},
    querySelector:key=>({addEventListener:(_,fn)=>{events[key]=fn}})}
  let current=true,confirm=()=>false,after=()=>{}
  const bridge={flushNow:async()=>({synced:true,revision:3}),refreshState:d=>commits.push(d),toast(){}}
  const ctx={state,bridge,root:{isConnected:true},isCurrentOwner:()=>current,isEn:()=>true,tr:()=>({creditsShort:'credits'}),
    archiveText:(_,h,en)=>en,planLabel:s=>s,transcriptTerm:()=> 'Spring 2027',render(){},
    openConfirmModal:({message})=>{
      assert.match(message,/Spring 2027.*CPS 1032/)
      return confirm()
    },
    apiFetch:async(b,action,{body})=>{
      assert.equal(action,'ai-plan-apply')
      assert.equal(body.study.messageId,msg.id)
      calls.push(body.op)
      if(body.op==='preview')return Response.json({terms:[course],revision:3,receipt:'preview-token',expires:123,warnings:[]})
      if(body.op==='apply'){
        assert.ok(body.confirmed&&body.reviewed)
        assert.equal(body.receipt,'preview-token')
      }else assert.equal(body.snapshotId,saved.snapshotId)
      after()
      return Response.json({card:body.op==='apply'?saved:original})
    }}
  vm.runInNewContext(bind+'\nbindStudy(el)',{...ctx,el})
  const save=events['[data-apply-plan]']
  await save()
  assert.deepEqual(calls,['preview'])
  confirm=()=>{current=false;return true}
  await save()
  assert.deepEqual(calls,['preview','preview'])
  current=true
  confirm=()=>true
  after=()=>{current=false}
  await save()
  assert.equal(commits.length,0)
  assert.equal(msg.cards[0],original)
  current=true
  after=()=>{}
  await Promise.all([save(),save()])
  assert.deepEqual(calls,['preview','preview','preview','apply','preview','apply'])
  assert.equal(commits.length,1)
  assert.equal(msg.cards[0].snapshotId,saved.snapshotId)
  const next={...el,dataset:{study:'0:0'}}
  vm.runInNewContext(bind+'\nbindStudy(el)',{...ctx,el:next})
  await events['[data-undo-plan]']()
  assert.equal(calls.at(-1),'undo')
  assert.equal(msg.cards[0].confirmed,false)
  assert.equal(state.savingPlan,false)
})
