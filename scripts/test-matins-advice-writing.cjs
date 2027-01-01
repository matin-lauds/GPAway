'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')

const {fit,examples,evaluate}=require('./train-matins-advice.cjs')
const {request,evaluate:review}=require('../api/_lib/matins-advice-writing')
const {open}=require('./support/matins-advising.cjs')

test('answer ranking is reproducible and favors grounded actions on independent examples',()=>{
  const weights=fit(examples('train'))
  assert.deepEqual(weights,require('../api/_lib/matins-advice-weights.json'))
  const {correct,total}=evaluate(weights)
  assert.ok(total>=10&&correct/total>=0.9)
})

test('messages contain evidence, not suggested prose, private fields or model-provided links',()=>{
  const evidence={degree:{gpa:3.62},program:{liveVerified:false,listingDate:'2026-11-12',regulations:{reviewed:'2027-02-01'},deadline:'2028-04-05'},preparation:[{code:'ECO 2010',id:123,notes:'confidential',term:'2028FAW'}]}
  const sourceNote='[Published program](https://studies.example)'
  const input=request('admissions',{reply:'fixture-draft',sourceNote,evidence},'What would help my application?','en')
  const payload=JSON.stringify(input.messages)
  assert.doesNotMatch(payload,/fixture-draft|confidential|studies\.example|2028FAW/)
  assert.match(payload,/Fall 2028/)
  assert.doesNotMatch(payload,/2026-11-12|2027-02-01|listingDate/)
  assert.match(payload,/2028-04-05/)
  const detail='Use ECO 2010 to test a forecast against published data and explain why the results differ.'
  const text=review(input,detail.replace('ECO 2010','ECO*2010*W01')+'\n\n'+detail,'en')
  assert.equal(text.text,detail+'\n\n'+sourceNote)
  assert.doesNotMatch(review(input,detail+' See https://wrong.example','en').text,/wrong\.example/)
  for(const s of ['Study harder.',detail+' Try ECO 3950 too.',detail+' 我推荐',detail+' I checked the official website.']){
    assert.ok(review(input,s,'en').issue,s)
  }
})

test('identical wording yields different verified conclusions with different registration data',()=>{
  const query='Can I take another three credits?'
  const load=current=>request('load',{evidence:{registeredCredits:current,extra:3,cap:19,afterAdding:current+3,
    overBy:Math.max(current+3-19,0),withinRegularCap:current+3<=19}},query,'en')
  const within='Yes. Adding 3 credits to 16 puts you at the limit of 19.'
  const over='No. Adding 3 credits to 18 would be 21, or 2 above the cap of 19.'
  assert.ok(review(load(16),within,'en').text)
  assert.equal(review(load(18),within,'en').issue,'load')
  assert.equal(review(load(18),over,'en').issue,'approval')
  assert.ok(review(load(18),over+' You need advisor approval.','en').text)
  assert.equal(review(load(16),over+' You need advisor approval.','en').issue,'load')
})

test('admissions fit cannot misrepresent all earned credits as graded credits',()=>{
  const input=request('admissions',{evidence:{degree:{gpa:4,completed:10,gradedCredits:4}}},'How am I doing?','en')
  assert.equal(review(input,'Your 4.00 GPA across 10 completed credits is strong.','en').issue,'graded_credits')
  assert.ok(review(input,'Your 4.00 GPA is based on 4 graded credits out of 10 completed.','en').text)
})

test('a rounded display never forces a less precise grade target',()=>{
  const input=request('target',{evidence:{targetGpa:3.9,achievable:true,requiredAvg:3.769,pointsNeeded:60.3,targetTermCredits:16}},'How high?','en')
  for(const n of [3.76875,3.769,3.77,3.76,3.8]){
    const result=review(input,'For a 3.90 cumulative GPA, aim for an average of '+n+'.','en')
    assert.equal(!!result.text,[3.76875,3.769,3.77].includes(n))
  }
})

test('a four-year plan must cover the terms and quantify both the shortfall and overload',()=>{
  const plan={terms:[{term:'Fall 2028',degreeChoices:[{code:'BIO 2300'}]},{term:'Spring 2029'}],
    workload:{shortfall:3,fullCredits:35,capacity:32,overloads:[{term:'Fall 2028',projectedCredits:21,cap:19,excess:2}]}}
  const input=request('roadmap',{evidence:{academicPlan:plan}},'What should I take?','en')
  const draft='Fall 2028 — Take BIO 2300. Spring 2029 — Finish your major. 35 credits exceed 32 by 3. With 21 in fall, 2 above 19, seek advisor approval.'
  assert.ok(review(input,draft,'en').text)
  for(const omit of ['Spring 2029','BIO 2300','35','21','advisor approval'])assert.ok(review(input,draft.replace(omit,''),'en').issue)
})

const generated=content=>({content,model:'sample',modelSlug:'scnet:sample',provider:'scnet',
  usage:{prompt_tokens:150,completion_tokens:22,total_tokens:172}})
test('the selected model writes the answer from the audit, corrects a wrong GPA and settles once',async t=>{
  const calls=[]
  const text='You have a 3.95 GPA across 39 graded credits. You earned 45 credits and have 85 left. Plan for FIN 3311 next.'
  const {stream,charges}=await open(t,{writer:async(env,params)=>{
    calls.push({...params,messages:params.messages.slice()})
    return generated(calls.length===1?text.replace('3.95','4.99'):text)
  }})
  const q='How is my academic progress so far?'
  const events=await stream(q,'en',{model:'scnet:sample',effort:'max'})
  assert.equal(calls.length,2)
  assert.equal(calls[0].messages.length,3)
  assert.equal(calls[0].messages[2].content,q)
  assert.equal(calls[0].tools,null)
  assert.equal(calls[0].effort,'max')
  assert.ok(calls[0].authorizedProviders.includes('scnet'))
  assert.ok(calls[0].tokenCap()<=4096)
  const payload=JSON.stringify(calls[0].messages)
  assert.match(payload,/3\.95/)
  assert.doesNotMatch(payload,/fixture-private-note|test-token|Plan for FIN/)
  assert.match(calls[1].messages.at(-1).content,/progress/)
  assert.match(events.at(-1),/^event: done/)
  assert.doesNotMatch(events.join(' '),/4\.99/)
  const data=events.map(event=>JSON.parse(event.split('\ndata: ')[1]))
  assert.ok(data.some(x=>x.advising&&x.text===text))
  assert.deepEqual(charges.map(c=>c.p_action),['reserve','finish'])
})

test('a provider outage marks the step failed, preserves only checked facts and releases the reservation',async t=>{
  let n=0
  const {stream,charges}=await open(t,{writer:async()=>{n++;throw Error('model unavailable')}})
  for(const extra of ['',' Offline only.']){
    const events=await stream('Can I fit another 3 credits in Spring 2027 without going over my credit limit?'+extra,'en',{model:'scnet:sample'})
    assert.match(events.at(-1),/^event: done/)
    assert.match(events.join(' '),/19/)
    assert.doesNotMatch(events.join(' '),/model unavailable/)
    if(!extra){
      assert.match(events.at(-1),/"status":"failed"/)
      assert.doesNotMatch(events.join(' '),/verify the full analysis/)
      assert.match(events.find(e=>e.startsWith('event: delta')),/16.*19/)
    }
  }
  assert.equal(n,1)
  assert.deepEqual(charges.map(c=>c.p_action),['reserve','cancel','reserve','cancel'])
})

test('a high-effort failed review retains the complete audit and sends it before the card',async t=>{
  const {stream}=await open(t,{writer:async()=>generated('Try a course that sounds interesting.')})
  const events=await stream('How am I doing academically so far?','en',{advising:true,model:'scnet:sample',effort:'max'})
  const event=name=>events.findIndex(e=>e.startsWith('event: '+name+'\n'))
  assert.ok(event('academic_preview')>=0&&event('academic_preview')<event('card'))
  assert.ok(event('card')<event('delta'))
  assert.doesNotMatch(events.join(' '),/verify the full analysis|sounds interesting/)
  const body=name=>JSON.parse(events[event(name)].split('\ndata: ')[1]).text
  assert.equal(body('academic_preview'),body('delta'))
  assert.match(body('delta'),/3\.95[\s\S]+39[\s\S]+CPS 1032/)
})

test('a busy reservation still permits a personal audit without stealing or billing the reservation',async t=>{
  const {stream,charges}=await open(t,{busy:true})
  const events=await stream('How am I doing academically so far?','en',{advising:true,model:'scnet:sample'})
  assert.match(events.at(-1),/^event: done/)
  assert.match(events.join(' '),/3\.95/)
  assert.doesNotMatch(events.join(' '),/正在分析中/)
  assert.deepEqual(charges.map(c=>c.p_action),['reserve'])
  const src=readFileSync(require.resolve('../assets/ai-workspace.js'),'utf8')
  assert.doesNotMatch(src,/waitForAdvice/)
})
