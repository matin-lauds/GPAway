'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {validate,standing,constraints}=require('../api/_lib/plan-rules')
const {lookupCourseInfo,pointToLetter,computeGpaPoints,executeTool}=require('../api/_lib/ai-tools')
const {archive,cleanup}=require('../api/_lib/ai-lifecycle')
const {handleSessions}=require('../api/_lib/ai-sessions')
const {handleAttachments}=require('../api/_lib/ai-attachments')
const {handlePlanApply}=require('../api/_lib/ai-plan-apply')
const uid=crypto.randomUUID()
const auth={user:{id:uid},env:{url:'https://example.invalid',serviceKey:'fixture',publicKey:'fixture'},bearer:'Bearer fixture'}
const course=(code)=>({code,credits:0})
const term=(term,...codes)=>({term,courses:codes.map(course)})
const state={currentTerm:'1-秋季',US:{records:{}},registrations:{}}
const check=(s,...terms)=>validate(s,terms,lookupCourseInfo)
test('FIN 3310 → FIN 3311 → FIN 4300 only prior passes count, permission remains unverified',()=>{
  for(const record of [{status:1},{status:2,grade:'F'},{status:3},{status:2,grade:'I'},{status:2,grade:''}]){
    const s={...state,US:{records:{'FIN 3310':record}}}
    assert.match(check(s,term('1-春季','FIN 3311')).errors.join(),/FIN 3310/)
  }
  const s={...state,US:{records:{'FIN 3310':{status:2,grade:'B'}}}}
  const draft=check(s,term('2-秋季','FIN 4300'),term('1-春季','FIN 3311'))
  assert.deepEqual(draft.errors,[])
  assert.match(draft.warnings.join(),/须先通过 FIN 3311/)
  assert.match(check(state,term('1-春季','FIN 4300')).warnings.join(),/许可尚未核实/)
  assert.equal(constraints('FIN 4300',new Set(['FIN 3311']),new Set(),new Set()).review.length,0)
  assert.equal(standing({status:2,grade:'NP'}),'failed')
  assert.equal(standing({status:2,grade:'W'}),'unknown')
})
test('same-term prerequisites, duplicate registration, forged credits, corequisites and past terms',()=>{
  assert.match(check(state,term('1-春季','FIN 3310','FIN 3311')).errors.join(),/缺少先修/)
  assert.match(check(state,term('1-冬季','FIN 3310','FIN 4300')).errors.join(),/上限 4/)
  assert.match(check(state,term('1-春季','FIN 3310','FIN 3310')).errors.join(),/重复/)
  assert.match(check(state,term('1-春季','BIO 1400')).errors.join(),/BIO 1300.*CHEM 1083/)
  assert.throws(()=>check(state,term('0-秋季','FIN 3310')))
  assert.throws(()=>check(state,term('1-秋季','FAKE 9999')))
  assert.deepEqual(state.registrations,{})
})
test('GPA threshold never rounds down to a grade below the target',()=>{
  assert.match(pointToLetter(3.75),/^A /)
  assert.match(pointToLetter(3.31),/^A-/)
  assert.equal(computeGpaPoints([['中方',2,'A',null,3]],'China').gradedCredits,0)
})
test('privacy export includes AI rows without disclosing paths or foreign rows',async()=>{
  const out=await archive({},uid,async()=>Response.json([{user_id:uid,storage_path:'private'}]))
  assert.ok(out.course_notes&&out.shortcuts&&out.consent_audit)
  assert.equal(out.attachments[0].storage_path,undefined)
  await assert.rejects(archive({},uid,async()=>Response.json([{user_id:'foreign'}])))
})
test('scheduled cleanup sends bounded PostgREST filters and never purges snapshots on account cleanup',async()=>{
  const deleted=[]
  const read=async(_env,path,options={})=>{
    const url=new URL(path,auth.env.url)
    if(options.method==='DELETE'){
      deleted.push(url)
      return new Response(null,{status:204})
    }
    assert.equal(url.pathname,'/rest/v1/gpaway_ai_attachments')
    return Response.json([])
  }
  const noStorage=async()=>assert.fail('No objects matched')
  await cleanup(auth.env,uid,read,noStorage)
  assert.equal(deleted.length,0)
  const before=Date.now()
  await cleanup(auth.env,null,read,noStorage)
  assert.deepEqual(deleted.map(url=>url.pathname),['/rest/v1/gpaway_ai_sessions','/rest/v1/gpaway_ai_plan_snapshots'])
  const params=deleted[1].searchParams
  assert.deepEqual([...params.keys()],['created_at'])
  const filter=params.get('created_at')
  assert.match(filter,/^lte\.\d{4}-\d\d-\d\dT/)
  const boundary=Date.parse(filter.slice(4))+7*86400000
  assert.ok(boundary>=before && boundary<=Date.now())
  assert.ok(deleted[0].searchParams.get('or').endsWith(',deleted_at.'+filter+')'))
})
test('storage failures preserve cleanup metadata for retry and prevent cross-owner deletion',async()=>{
  const id=crypto.randomUUID()
  const row={id,user_id:uid,storage_path:uid+'/'+id}
  const read=async(_env,_path,opts)=>{assert.equal(opts,undefined);return Response.json([row])}
  await assert.rejects(cleanup(auth.env,uid,read,async()=>({ok:false})),/cleanup failed/)
  row.storage_path='other/fixture'
  await assert.rejects(cleanup(auth.env,uid,read,async()=>assert.fail()),/Unsafe/)
})
function response(){
  return {code:200,setHeader(){},status(n){this.code=n;return this},json(body){this.body=body;return body}}
}
test('Free cannot use pinning, preset editing, signed uploads or manual member notes',async t=>{
  t.mock.method(global,'fetch',async url=>{
    if(String(url).includes('ai_consents'))return Response.json([{status:'granted',consent_version:require('../api/_lib/ai-consent').CURRENT_AI_CONSENT_VERSION,allow_vision_raw_image:true}])
    assert.match(String(url),/gpaway_subscriptions.*expires_at=gt/)
    return Response.json([])
  })
  for(const [handler,req] of [
    [handleSessions,{method:'POST',body:{op:'pinned',id:uid,value:true}}],
    [require('../api/_lib/ai-shortcuts').handleShortcuts,{method:'POST',body:{op:'preset',position:1,hidden:true}}],
    [handleAttachments,{method:'POST',body:{op:'prepare',kind:'image'}}],
    [require('../api/_lib/course-notes').handle,{method:'POST',body:{op:'save',code:'FIN 3310',note:'x',favorite:true}}]
  ]){
    const res=response()
    await handler(req,res,auth)
    assert.equal(res.code,403)
  }
})
test('plan generation and preview are read-only and apply revalidates changed grades',async t=>{
  const record={status:2,grade:'A'}
  const account={...state,US:{records:{'FIN 3310':record}}}
  const session=crypto.randomUUID(),message=crypto.randomUUID()
  let writes=0
  t.mock.method(global,'fetch',async (url,opts)=>{
    if(String(url).includes('ai_consents'))return Response.json([{status:'granted',consent_version:require('../api/_lib/ai-consent').CURRENT_AI_CONSENT_VERSION}])
    if(String(url).includes('account_state'))return Response.json([{state:account,revision:9}])
    if(String(url).includes('ai_messages'))return Response.json([{id:message,session_id:session,cards:[card]}])
    if(String(url).includes('ai_sessions'))return Response.json([{id:session}])
    assert.match(String(url),/rpc\/gpaway_study_plan_change/)
    assert.equal(JSON.parse(opts.body).p_user,uid)
    assert.equal(JSON.parse(opts.body).p_message,message)
    writes++
    return Response.json({revision:10})
  })
  const {card}=await executeTool('generate_study_plan_draft',{focusCourses:['FIN 3311'],targetTerms:['1-春季']},{auth})
  delete card.receiptVersion // Pre-receipt card, including tabs still sending the old request format.
  const call=async body=>{
    const res=response()
    await handlePlanApply({method:'POST',body:{terms:card.terms,...body}},res,auth)
    return res
  }
  assert.equal((await call({op:'preview'})).body.revision,9)
  assert.equal(writes,0)
  record.grade='F'
  assert.equal((await call({op:'apply',confirmed:true,revision:9})).code,422)
  record.grade='A'
  assert.equal((await call({op:'apply',confirmed:true,revision:9})).code,200)
  assert.equal(writes,1)
})

test('chat search is retired for Pro too, preset modifications are scoped to owner',async t=>{
  const {handleShortcuts}=require('../api/_lib/ai-shortcuts')
  const writes=[]
  t.mock.method(global,'fetch',async(url,opts)=>{
    if(String(url).includes('gpaway_subscriptions'))return Response.json([{tier:'pro'}])
    assert.match(String(url),/gpaway_ai_prompt_presets/)
    writes.push(JSON.parse(opts.body))
    return Response.json({})
  })
  const result=response()
  await handleSessions({method:'GET',query:{op:'list',q:'test'}},result,auth)
  assert.equal(result.code,400)
  for(const hidden of [false,true]){
    const r=response()
    await handleShortcuts({method:'POST',body:{op:'preset',position:2,hidden,user_id:'other',title:'GPA',prompt:'How?'}},r,auth)
    assert.equal(r.code,200)
  }
  assert.deepEqual(writes.map(w=>[w.user_id,w.hidden,w.title]),[[uid,false,'GPA'],[uid,true,'']])
})
