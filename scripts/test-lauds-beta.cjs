'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {validate,standing,constraints}=require('../api/_lib/plan-rules')
const {lookupCourseInfo,pointToLetter,computeGpaPoints,executeTool}=require('../api/_lib/ai-tools')
const {archive,cleanup}=require('../api/_lib/ai-lifecycle')
const {handleSessions}=require('../api/_lib/ai-sessions')
const {handleAttachments}=require('../api/_lib/ai-attachments')
const {handlePlanApply}=require('../api/_lib/ai-plan-apply')
const {facts,item,courseResolver}=require('./support/test-kw-requisites.cjs')
const catalog=require('../api/_lib/keanwise-catalog')
const uid=crypto.randomUUID()
const auth={user:{id:uid},env:{url:'https://example.invalid',serviceKey:'fixture',publicKey:'fixture'},bearer:'Bearer fixture'}
const course=(code)=>({code,credits:0})
const term=(term,...codes)=>({term,courses:codes.map(course)})
const state={currentTerm:'1-秋季',US:{records:{}},registrations:{}}
const rules={
  'FIN 3311':['FIN*3310'],'FIN 4300':['FIN*3311'],
  'BIO 1400':['BIO*1300',item('CHEM*1083','corequisite')]
}
const check=(s,...terms)=>validate(s,terms,code=>({...lookupCourseInfo(code),requisites:facts(code,rules[code])}))
test('an explicit KeanWISE prerequisite requires a prior pass, permission clauses need review',()=>{
  for(const record of [{status:1},{status:2,grade:'F'},{status:3},{status:2,grade:'I'},{status:2,grade:''}]){
    const s={...state,US:{records:{'FIN 3310':record}}}
    assert.match(check(s,term('1-春季','FIN 3311')).errors.join(),/FIN 3310/)
  }
  const s={...state,US:{records:{'FIN 3310':{status:2,grade:'B'}}}}
  const draft=check(s,term('2-秋季','FIN 4300'),term('1-春季','FIN 3311'))
  assert.deepEqual(draft.errors,[])
  assert.match(draft.warnings.join(),/须先通过 FIN 3311/)
  const permission=facts('FIN 4300',['FIN*3311 or permission of instructor'])
  const pending=constraints('FIN 4300',new Set(),new Set(),new Set(),permission)
  assert.deepEqual(pending.blocking,[])
  assert.match(pending.review.join(),/FIN\*3311 or permission of instructor/)
  assert.equal(constraints('FIN 4300',new Set(['FIN 3311']),new Set(),new Set(),facts('FIN 4300',['FIN*3311'])).review.length,0)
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
test('KeanWISE course lines are conjunctive, individual alternatives are not',()=>{
  const code='FIN 3310'
  const requisites=facts(code,['ACCT*2200','ECON*1020 or ECON*1021','MATH*1044 or MATH*1054'])
  const lookup=id=>({...lookupCourseInfo(id),requisites:id===code?requisites:facts(id)})
  const draft=(passed,...earlier)=>{
    const records=Object.fromEntries(passed.map(id=>[id,{status:2,grade:'B'}]))
    return validate({...state,US:{records}},[term('2-秋季',code),term('1-春季',...earlier)],lookup)
  }
  const passed=['ACCT 2200','ECON 1021','MATH 1044']
  assert.deepEqual(draft(passed).errors,[])
  const missing=draft(['ACCT 2200'])
  assert.deepEqual(missing.errors,[
    'FIN 3310 缺少先修 ECON 1020 或 ECON 1021',
    'FIN 3310 缺少先修 MATH 1044 或 MATH 1054'
  ])
  const earlier=draft(['ACCT 2200','MATH 1054'],'ECON 1021')
  assert.deepEqual(earlier.errors,[])
  assert.deepEqual(earlier.warnings,['FIN 3310 须先通过 ECON 1020 或 ECON 1021'])
  const same=validate(state,[term('1-春季',code,'ACCT 2200','ECON 1020','MATH 1044')],lookup)
  assert.equal(same.errors.length,3)
})
test('a study plan takes only trusted course-level facts and preserves complex conditions for review',()=>{
  const code='ACCT 2210'
  const selected=term('1-春季',code)
  selected.courses[0].requisites=facts(code,[])
  const check=requisites=>validate(state,[selected],id=>({...lookupCourseInfo(id),prereq:'ECON 1020',requisites}))
  const missing=check()
  assert.deepEqual(missing.errors,[])
  assert.deepEqual(missing.warnings,['ACCT 2210 先修要求待核实'])
  const none=check(facts(code))
  assert.deepEqual(none.errors,[])
  assert.deepEqual(none.warnings,[])
  assert.deepEqual(check(facts(code,['MATH*1044'])).errors,['ACCT 2210 缺少先修 MATH 1044'])
  const other=facts({course:code,term:'2027SPW',sectionId:'8',sectionNumber:'W08'},['MATH*1044'])
  for(const bad of [other,facts('ACCT 2200',['MATH*1044']),facts(code,['MATH*1044'],{stale:true})]){
    assert.deepEqual(check(bad).warnings,missing.warnings)
    assert.deepEqual(check(bad).errors,[])
  }
  const complex=check(facts(code,[
    'MATH*1044 with a grade of C or better',item('ACCT*2200','prerequisite',{required:false}),
    item('ECON*1020','prerequisite',{invalid:true})
  ]))
  assert.deepEqual(complex.errors,[])
  assert.equal(complex.warnings.length,3)
  assert.match(complex.warnings.join(),/MATH\*1044 with a grade of C or better/)
})
test('a concurrent requirement differs from a prior-or-concurrent option',()=>{
  const run=(kind,passed=[],same=[])=>constraints('ENG 1300',new Set(passed),new Set(),new Set(same),
    facts('ENG 1300',[item('ESL*0305 or ESL*0303',kind)]))
  assert.deepEqual(run('corequisite',['ESL 0305']).blocking,['需同修 ESL 0305 或 ESL 0303'])
  assert.deepEqual(run('corequisite',[],['ESL 0303']).blocking,[])
  assert.deepEqual(run('either',['ESL 0303']).blocking,[])
  assert.deepEqual(run('either',[],['ESL 0305']).blocking,[])
})
test('a registration with a failed grade is not a pending prerequisite, and future attempts cannot qualify it early',()=>{
  const prior='FIN 3310'
  const audit=(grade,repeat,when='1-冬季')=>{
    const record={status:2,grade}
    const registrations={'1-秋季':[prior]}
    if(repeat!==undefined){
      registrations[when]=[prior]
      record.retakes=[{term:when,grade:repeat}]
    }
    return check({...state,registrations,US:{records:{[prior]:record}}},term('1-春季','FIN 3311'))
  }
  for(const result of [audit('F'),audit('NP'),audit('F','F'),audit('F','A','2-秋季')]){
    assert.deepEqual(result.errors,['FIN 3311 缺少先修 FIN 3310'])
    assert.deepEqual(result.warnings,[])
  }
  assert.deepEqual(audit('F','').warnings,['FIN 3311 须先通过 FIN 3310'])
  assert.deepEqual(audit('F','B+').errors,[])
  assert.deepEqual(audit('F','B+').warnings,[])
  const uncertain=audit('C','F')
  assert.deepEqual(uncertain.errors,[])
  assert.deepEqual(uncertain.warnings,['FIN 3311 重修后的先修资格待核实 FIN 3310'])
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
  t.mock.method(catalog,'requisitesFor',courseResolver(rules))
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
