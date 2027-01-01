'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const planner=require('../assets/term-planner-store')
const advisor=require('../api/_lib/advisor-intent')
const {scheduleMode}=require('../api/_lib/matins-turn')
const {extract,reconcile}=require('../api/_lib/matins-constraints')
const {plan,review}=require('../api/_lib/matins-schedule')
const {matches,answer}=require('../api/_lib/matins-optimization')
const {facts}=require('./support/test-kw-requisites.cjs')

const query='Optimise my Spring 2027 timetable. Find alternative sections for my registered classes, avoid early mornings and reduce gaps without changing my total credits.'
const args=(q=query)=>reconcile({mode:'plan'},q,[],'2026FAW')
const lookup=()=>({credit:3})
const resolve=async q=>facts(q,[])
const section=(code,n,start,overrides={})=>({
  termCode:'2027SPW',courseCode:code,sectionId:code.split(' ')[0]+n,sectionNumber:'W0'+n,
  credits:3,available:5,faculty:['TBA'],meetings:[meeting([1,3],start)],...overrides
})
const meeting=(days,startMin)=>({days,startMin,endMin:startMin+60})
const state=(...sections)=>{
  const data={enrollmentYear:2026,currentTerm:'0-秋季',registrations:{},US:{records:{}}}
  for(const item of sections)planner.registerSection(data,item)
  return data
}
const search=sections=>async q=>{
  assert.deepEqual(Object.keys(q).sort(),['page','pageSize','subject','term'])
  return {totalPages:1,stale:false,sections:sections.filter(s=>s.courseCode.startsWith(q.subject+' '))}
}
const original=section('ART 1001',1,480)
const fixed=section('BIO 1002',1,660,{available:0})
const options=[
  original,fixed,section('ART 1001',2,540,{available:20}),
  section('ART 1001',3,600,{available:1}),section('BIO 1002',2,660),
  section('ART 1001',4,600,{credits:4,available:20})
]

test('explicit whole-term requests are plans, while checking gaps and declining a change stay read only',()=>{
  for(const q of [query,'Optimize my current schedule without changing my credits.',
    'Rearrange my 2027 Spring schedule without changing the total number of credits.',
    'Rearrange my Fall 2027 Wenzhou courses to shorten the gaps.',
    '把下学期的课表排得更紧凑一些，周四不要排课。','幫我把春季課表排緊點。',
    '优化下学期时间表，总学分保持不变。','重排我的課表，學分維持不變。',
    'Find alternative sections for all my registered courses. Reduce gaps between classes.',
    '优化我下学期的课表，减少空档，避开早课，不改变总学分。','幫我優化課表，維持學分不變，避開早八。']){
    assert.equal(scheduleMode(q),'schedule',q)
    assert.equal(advisor.route(q),'schedule',q)
    assert.equal(advisor.readOnly(q),false,q)
    assert.equal(args(q).optimize,true,q)
  }
  for(const q of ['Just show my current schedule and gaps.','Optimize my schedule without changing my sections.',
    'Do not optimize my current schedule.','Optimize my schedule while keeping my current sections.',
    '别优化，只查我的课表','不要换班，优化我的课表。','优化我的课表，但不要换班。','优化一下我的课表，班级保持不变。']){
    assert.equal(scheduleMode(q),'view',q)
    assert.ok(!args(q).optimize,q)
  }
  assert.ok(!reconcile({mode:'plan',optimize:true},'Pick sections for my classes.').optimize)
  assert.ok(!args('Switch ART 1001 to the afternoon.').optimize)
  for(const q of ['我的课表排得紧凑吗？','我的课表别排得太紧。','下學期的課表排得緊湊嗎？'])
    assert.equal(matches(q),false,q)
})

test('early starts have a narrower cutoff than a whole morning, and an explicit hour wins',()=>{
  assert.deepEqual(extract(query),{term:'2027SPW',notBefore:'09:00'})
  for(const q of ['No early-morning lectures','Avoid early mornings','避开早课','不要早課','避开早八'])
    assert.equal(extract(q).notBefore,'09:00',q)
  for(const q of ['No mornings','Avoid morning classes','不要上午的课'])assert.equal(extract(q).notBefore,'12:00',q)
  assert.equal(extract('Avoid early mornings before 10:30 am').notBefore,'10:30')
  assert.equal(extract('No classes before 10:30 am. Avoid early mornings.').notBefore,'10:30')
  assert.deepEqual(extract('Avoid Mondays and early starts.'),{avoidDays:[1],notBefore:'09:00'})
  assert.deepEqual(extract('Avoid Professor Lin and Fridays.'),{avoidInstructors:['Lin'],avoidDays:[5]})
  assert.deepEqual(extract('No early mornings on Tuesday').blockedTimes,[{day:2,start:0,end:540}])
})

test('a fixed course list permits an explicit section swap but never overrides a refusal',async()=>{
  for(const q of [
    '我下学期的课别增减，能换个班让我少等一小时吗？',
    '課程不增減，能不能幫我換班縮短空檔？',
    '课程保持不变，帮我调个班，少等一会。',
    '这学期不加课不退课，可以换班缩短空档吗？',
    'Can you switch sections to reduce waiting time without adding or dropping courses?',
    'Do not add or drop my classes. Could you change sections to cut waiting time?',
    'Keep the same courses, please swap sections to reduce my gaps.'
  ]){
    assert.equal(advisor.route(q),'schedule',q)
    assert.equal(advisor.readOnly(q),false,q)
    assert.equal(matches(q),true,q)
    assert.equal(args(q).optimize,true,q)
    assert.ok(!args(q).replacementTitle,q)
  }
  for(const q of [
    '我这学期的课别增减，也别换班，查一下空档。',
    '課程不增減，能不換班嗎？','我的课不增减，先不要帮我调班。',
    '我的课别增减，也别帮我调一下班。','课别增减，我不想调一下班。',
    '课别增减，不想换班让我少等一小时。','课程保持不变，我的班级也保持不变。',
    'I want to know whether I can switch sections without adding or dropping courses.',
    'Do not add or drop courses and do not switch sections.',
    'Keep the same courses, but don’t swap sections.'
  ]){
    assert.equal(scheduleMode(q),'view',q)
    assert.ok(!args(q).optimize,q)
  }
  assert.ok(!args('我这学期的课别增减，MATH 1010 换个班少等一小时。').optimize)
  assert.equal(args('微积分换个班，课程别增减。').replacementTitle?.title,'微积分')
  const input=args('我下学期的课别增减，帮我换个班少等一会，避开早八。')
  assert.equal(input.term,'next')
  assert.equal(input.notBefore,'09:00')
  const result=await plan(state(original,fixed),input,lookup,search(options),resolve)
  assert.equal(result.card.totalCredits,6)
  assert.deepEqual(result.card.choices.map(c=>c.sectionId),['ART3'])
  assert.equal(result.result.optimization.before-result.result.optimization.after,240)
})

test('weekly gaps use all meetings, not seat counts. Keep full originals, TBA faculty and the registered load',async()=>{
  const data=state(original,fixed)
  const before=structuredClone(data)
  const {card,result}=await plan(data,args(),lookup,search(options),resolve)
  assert.equal(card.totalCredits,6)
  assert.deepEqual(card.choices.map(c=>[c.previous.sectionId,c.sectionId]),[['ART1','ART3']])
  assert.deepEqual(result.preserved,['BIO*1002*W01'])
  assert.equal(result.optimization.before,240)
  assert.equal(result.optimization.after,0)
  assert.deepEqual(data,before)
  const reviewed=await review(data,JSON.parse(JSON.stringify(card)),['ART3'],lookup,search(options),resolve)
  assert.equal(reviewed.totalCredits,6)
  assert.deepEqual(reviewed.change.registrations,data.registrations['0-春季'])
  const saved=reviewed.change.bucket.plans[0].sections
  assert.deepEqual(saved.map(s=>s.sectionId).sort(),['ART3','BIO1'])
  assert.deepEqual(data,before)
  const stable=state(options[3],fixed)
  assert.equal((await plan(stable,args(),lookup,search(options),resolve)).card,null)
})

test('an unassigned registration only receives a section when its credit load is known',async()=>{
  const data=state(fixed)
  data.registrations['0-春季'].push('ART 1001')
  const {card,result}=await plan(data,args(),lookup,search(options),resolve)
  assert.equal(card.totalCredits,6)
  assert.equal(result.optimization.before,null)
  assert.equal(card.choices[0].previous,null)
  assert.equal(card.choices[0].sectionId,'ART3')
  await assert.rejects(plan(data,args(),()=>({creditRange:{min:1,max:5}}),search(options),resolve),/学分/)
  await assert.rejects(plan(data,args(),lookup,search([fixed,{...options[3],credits:1,maxCredits:5}]),resolve),/学分/)
})

test('a selected variable credit amount survives section choice and partial confirmation',async()=>{
  const data=state({...original,credits:2},fixed)
  const choices=[fixed,section('ART 1001',2,540,{credits:1,maxCredits:3}),section('ART 1001',3,600)]
  const {card}=await plan(data,args(),lookup,search(choices),resolve)
  assert.equal(card.totalCredits,5)
  assert.equal(card.choices[0].credits,2)
  const confirm=()=>review(data,card,['ART2'],lookup,search(choices),resolve)
  const {change}=await confirm()
  assert.equal(change.metadata['ART 1001'].credits,2)
  assert.equal(change.card.totalCredits,5)
  choices[1].maxCredits=1
  await assert.rejects(confirm(),/学分/)
  choices[1].maxCredits=3
  data.registrations['0-春季'].push('SCI 1004')
  await assert.rejects(confirm(),/变化/)
})

test('preserve restrictions and recheck alternatives, seats and partial-confirmation clashes',async()=>{
  const existing=section('BIO 1002',1,600)
  const data=state(original,existing)
  const choices=[original,existing,
    section('ART 1001',2,600,{faculty:['Lee']}),
    section('ART 1001',3,600,{faculty:['Ray']}),
    section('BIO 1002',2,660,{faculty:['Ray']})]
  const rule=async q=>facts(q,q.sectionId==='ART2'?['MATH*1001']:[])
  const {card}=await plan(data,args(),lookup,search(choices),rule)
  assert.deepEqual(card.choices.map(c=>c.sectionId),['ART3','BIO2'])
  const confirm=ids=>review(data,card,ids,lookup,search(choices),rule)
  await assert.rejects(confirm(['ART3']),/冲突/)
  assert.equal((await confirm(['BIO2'])).totalCredits,6)
  choices[3].available=0
  await assert.rejects(confirm(['ART3','BIO2']),/余位/)
  await assert.rejects(plan(data,args(query+' Avoid Professor Lee.'),lookup,search(choices),resolve),/已排除的教师/)
})

test('a weekly lab contributes its own gaps only on days when it actually meets',async()=>{
  const term={startDate:'2027-02-01',endDate:'2027-02-28'}
  const anchor={...fixed,...term,meetings:[meeting([1],660)]}
  const old={...original,...term,meetings:[meeting([1],480)]}
  const many=section('ART 1001',2,600,{...term,meetings:[meeting([1],600),meeting([1],780)]})
  const brief={...many,sectionId:'ART3',sectionNumber:'W03',available:1,meetings:[
    meeting([1],600),{...meeting([1],780),endDate:'2027-02-08'}]}
  const {result,card}=await plan(state(old,anchor),args(),lookup,search([many,brief]),resolve)
  assert.equal(card.choices[0].sectionId,'ART3')
  assert.equal(result.optimization.before,120)
  assert.equal(result.optimization.after,30)
})

test('a term name follows the enrolled campus, but a specific campus cannot move another campus’s section',async()=>{
  const swap=options[3]
  const us={...original,termCode:'2027SP',sectionNumber:'01'}
  const other={...swap,termCode:'2027SP',sectionNumber:'03'}
  const data=state(us)
  const {card}=await plan(data,args(),lookup,search([swap,other]),resolve)
  assert.equal(card.termCode,'2027SP')
  assert.equal(card.choices[0].name,'ART*1001*03')
  await assert.rejects(plan(data,args('Optimize my Spring 2027 Wenzhou timetable'),lookup,search([swap]),resolve),/校区/)
  const w=state(original,{...fixed,termCode:'2027SP',sectionNumber:'02'})
  const {card:local}=await plan(w,args(),lookup,search(options),resolve)
  assert.deepEqual(local.choices.map(c=>c.code),['ART 1001'])
  assert.equal(local.totalCredits,6)
})

test('an explicit catalog term or summer session cannot optimize the semester open in another tab',async()=>{
  const autumn={...original,termCode:'2026FAW'}
  const early={...fixed,termCode:'2027S1W',startDate:'2027-06-02',endDate:'2027-06-26'}
  const late=section('CPS 2270',5,480,{termCode:'2027S2W',startDate:'2027-07-02',endDate:'2027-07-27'})
  const later={...late,sectionId:'CPS6',sectionNumber:'W06',meetings:[meeting([0],600)]}
  const alternative={...options[3],termCode:'2026FAW'}
  const data=state(autumn,early,late)
  const originalState=structuredClone(data)
  for(const question of ['Optimize my 2027S2W timetable. Avoid early mornings.',
    'Optimize my Summer II 2027 schedule to avoid early classes.',
    'Optimize my 2027 Summer session 2 schedule, avoiding early mornings.',
    '只优化我 2027 年夏季二的课表，别排早八。','幫我優化 2027 年暑期第二段的課表，避開早八。']){
    assert.equal(matches(question),true,question)
    const input=args(question)
    assert.equal(input.term,'2027S2W',question)
    assert.equal(input.optimize,true,question)
    assert.equal(input.courses,undefined,question)
    const {card}=await plan(data,input,lookup,search([alternative,later]),resolve)
    assert.equal(card.termCode,'2027S2W')
    assert.deepEqual(card.choices.map(c=>c.sectionId),['CPS6'])
    assert.equal(card.totalCredits,6)
    const checked=await review(data,card,['CPS6'],lookup,search([alternative,later]),resolve)
    assert.equal(checked.change.bucket.termCode,'2027S2W')
  }
  assert.deepEqual(data,originalState)
})

test('an unqualified summer session must have a unique year and never inherits an unrelated open tab',async()=>{
  const late=section('CPS 2270',5,480,{termCode:'2027S2W'})
  const later={...late,sectionId:'CPS6',sectionNumber:'W06',meetings:[meeting([0],600)]}
  const request=args('Optimize my Summer II schedule and avoid early mornings.')
  const {card}=await plan(state(late),request,lookup,search([later]),resolve)
  assert.equal(card.termCode,'2027S2W')
  const other=section('CPS 2390',1,480,{termCode:'2028S2W'})
  await assert.rejects(plan(state(late,other),request,lookup,search([later]),resolve),/年份和校区/)
  await assert.rejects(plan(state(late),args('Optimize my Summer I 2027 timetable.'),lookup,search([later]),resolve),/校区/)
})

test('relative terms and quoted KeanWISE labels keep an explicit campus when both have registrations',async()=>{
  const local=section('ART 1001',1,480)
  const union=section('BIO 1002',2,480,{termCode:'2027SP',sectionNumber:'02'})
  const data=state(local,union)
  const swaps=[section('ART 1001',3,660),section('BIO 1002',4,780,{termCode:'2027SP',sectionNumber:'04'})]
  for(const [question,term,choice] of [
    ['Optimize my Union campus schedule for next term. Avoid early classes.','2027SP','BIO4'],
    ['下学期美国校区的课表帮我优化一下，尽量避开早八。','2027SP','BIO4'],
    ['幫我優化下學期溫州校區的課表，避開早八。','2027SPW','ART3'],
    ['Optimize my “Spring 2027” schedule. Avoid early morning sections.','2027SP','BIO4'],
    ['Optimize my Spring 2027 Wenzhou schedule. Avoid early classes.','2027SPW','ART3']
  ]){
    const {card}=await plan(data,args(question),lookup,search(swaps),resolve)
    assert.equal(card.termCode,term,question)
    assert.deepEqual(card.choices.map(c=>c.sectionId),[choice])
    assert.equal(card.totalCredits,6)
  }
})

test('the authenticated schedule tool returns a concrete localized comparison or a reason to keep the original',async t=>{
  const auth={env:{url:'https://db.example.invalid'},user:{id:'schedule-test'}}
  const catalog=require('../api/_lib/keanwise-catalog')
  const data=state(original,fixed)
  t.mock.method(global,'fetch',async url=>{
    assert.equal(url.hostname,'db.example.invalid')
    assert.equal(url.pathname,'/rest/v1/gpaway_account_state')
    assert.equal(url.searchParams.get('user_id'),'eq.schedule-test')
    return Response.json([{state:data,revision:1}])
  })
  const {executeTool}=require('../api/_lib/ai-tools')
  let available=options
  t.mock.method(catalog,'searchCatalog',async q=>search(available)(q))
  t.mock.method(catalog,'getRequisites',resolve)
  const run=async(question,lang)=>{
    const steps=[]
    const output=await answer({auth,question,lang,browsingTerm:'2026FAW',executeTool,emitStep:s=>steps.push(s)})
    assert.deepEqual(steps.map(s=>s.status),['running','done'])
    return output
  }
  assert.equal(matches('Check for gaps in my schedule.'),false)
  assert.equal(await answer({question:'Show my current schedule.'}),null)
  const en=await run(query,'en')
  assert.equal(en.card.type,'schedule_draft')
  assert.match(en.reply,/Spring 2027 Wenzhou.*6 credits/)
  assert.match(en.reply,/ART 1001.*W01.*W03.*Mon\/Wed 10:00–11:00/)
  assert.match(en.reply,/09:00.*4 hours/)
  assert.doesNotMatch(en.reply,/\p{Script=Han}/u)
  const zh=await run('优化下学期课表，别排早八，减少空档。','zh')
  assert.match(zh.reply,/6 学分[\s\S]*W03[\s\S]*09:00.*4 小时/)
  const tw=await run('優化下學期課表，避開早課，減少空檔。','zh-Hant')
  assert.match(tw.reply,/6 學分[\s\S]*09:00.*4 小時/)
  available=[original,fixed]
  const fail=await run(query,'en')
  assert.equal(fail.card,undefined)
  assert.match(fail.reply,/unchanged[\s\S]*ART 1001.*outside/)
  available=[...available,options[3]]
  planner.registerSection(data,options[3],{mode:'replace'})
  const keep=await run(query,'en')
  assert.equal(keep.card,undefined)
  assert.match(keep.reply,/keep.*6 credits/)
  assert.doesNotMatch(keep.reply,/confirm|save/i)
})

test('the signed-in chat reads the same term for credits, grades and optimization, with reversible confirmation',async t=>{
  const data=state({...original,credits:2},fixed)
  Object.assign(data,{version:1,major:'finance',China:{rules:'',records:{}}})
  data.US.rules=require('../api/_lib/study-public.json').grades.US
  const f=await require('./support/test-db.cjs').fixture(data,['matins_schedule'])
  t.after(f.close)
  const chat=await require('./support/test-matins.cjs').prepare(f)
  const api=require('./support/test-routes.cjs').connect(f,chat.rest)
  t.after(api.restore)
  const catalog=require('../api/_lib/keanwise-catalog')
  t.mock.method(catalog,'searchCatalog',search([fixed,{...options[3],credits:1,maxCredits:3}]))
  t.mock.method(catalog,'getRequisites',resolve)
  const model=t.mock.method(require('../api/_lib/ai-provider'),'invokeChatModel',async()=>assert.fail('Unexpected model request'))
  const account=require('../api/account-status')
  const current=async()=>(await f.db.query('select state,revision from gpaway_account_state where user_id=$1',[f.uid])).rows[0]
  async function ask(question,lang='en'){
    const body={stream:true,question,lang,sessionId:chat.session,browsingTerm:'2026FAW'}
    const r=await api.request(account,{query:{action:'analysis'},body})
    assert.equal(r.code,200)
    const events=r.body.trim().split('\n\n')
    assert.match(events.at(-1),/^event: done/,question)
    const chunks=events.map(e=>JSON.parse(e.split('\ndata: ')[1]))
    return {reply:chunks.map(c=>c.text).join(''),cards:chunks.at(-1).cards}
  }
  assert.match((await ask('我2027年春季注册了多少学分？','zh')).reply,/2027 年春季.*5 学分/)
  assert.match((await ask('What is my BIO 1002 grade?')).reply,/Spring 2027.*BIO 1002.*Planned/)
  const {reply,cards}=await ask('Optimize my Spring 2027 schedule by finding alternative sections for my registered courses. Avoid early morning classes and minimize gaps between classes without changing my total credits.')
  assert.match(reply,/Spring 2027 Wenzhou.*5 credits[\s\S]*W01.*W03[\s\S]*09:00/)
  assert.deepEqual(cards.map(c=>c.type),['schedule_draft'])
  assert.equal(model.mock.callCount(),0)
  const {id:messageId}=(await f.db.query('select id from gpaway_ai_messages where session_id=$1 order by created_at desc limit 1',[chat.session])).rows[0]
  const schedule={messageId,index:0,sectionIds:['ART3']}
  const post=async(op,extra={})=>{
    const res=await api.request(account,{query:{action:'ai-plan-apply'},body:{op,schedule,...extra}})
    assert.equal(res.code,200,JSON.stringify(res.body))
    return res.body
  }
  const preview=await post('preview')
  assert.equal(preview.totalCredits,5)
  assert.deepEqual(await current(),{state:data,revision:1})
  const saved=await post('apply',{...preview,confirmed:true,reviewed:true})
  const {state:after}=await current()
  assert.deepEqual(after.registrations,data.registrations)
  assert.equal(planner.scheduledCredits(after,'ART 1001','0-春季'),2)
  assert.deepEqual(planner.getActivePlan(after,'2027SPW').sections.map(s=>s.sectionId).sort(),['ART3','BIO1'])
  await post('undo',{snapshotId:saved.snapshotId,revision:saved.revision})
  assert.deepEqual((await current()).state,data)
})
