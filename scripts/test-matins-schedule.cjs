'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {fixture}=require('./support/test-db.cjs')
const {connect}=require('./support/test-routes.cjs')
const {prepare}=require('./support/test-matins.cjs')
const {plan,review,instructorMatches}=require('../api/_lib/matins-schedule')
const {lookupCourseInfo:lookup,executeTool}=require('../api/_lib/ai-tools')
const planner=require('../assets/term-planner-store')
const catalog=require('../api/_lib/keanwise-catalog')
const advisor=require('../api/_lib/advisor-intent')
const account=require('../api/account-status')

const state = () => ({
  currentTerm:'0-秋季', enrollmentYear:2026, major:'finance',US:{records:{},rules:'unchanged'},China:{records:{},rules:'test'},
  registrations:{'0-春季':['MATH 1010']},advisorApprovals:{'2026FAW':20}
})
function section(code,id,faculty,days,start,overrides={}) {
  return {termCode:'2027SPW',termLabel:'Spring 2027 Wenzhou',courseCode:code,sectionId:String(id),
    sectionNumber:'W0'+id,faculty:[faculty],credits:3,available:10,location:'Wenzhou',
    meetings:[{days,startMin:start,endMin:start+75,room:'GEH 201'}],...overrides}
}
const rows = () => [
  section('MATH 1010',1,'García, Mei',[1,3],540),
  section('MATH 1010',2,'Helen Lin',[2,4],630,{available:8}),
  section('MATH 1010',3,'Mei Lin',[5],600,{available:0}),
  section('MATH 1010',4,'TBA',[5],600,{available:2}),
  section('CPS 1032',5,'Chen Yu',[1,3],540),
  section('CPS 1032',6,'Sun Zhang',[5],540,{available:0})
]
const request={mode:'plan',term:'next',courses:['MATH 1010','CPS 1032']}
const search = (sections=rows())=>async query=>{
  assert.deepEqual(Object.keys(query).sort(),['page','pageSize','subject','term'])
  return {stale:false,totalPages:1,sections:sections.filter(s=>s.courseCode.startsWith(query.subject+' '))}
}
const draft = (args={},s=state(),sections=rows())=>plan(s,{...request,...args},lookup,search(sections))

test('Matins checks GPAway first, resolves academic terms, and keeps source data read only',async ()=>{
  for (const q of ['帮我排课','我的课表有没有时间冲突','請幫我換班','Show my class schedule']) {
    assert.equal(advisor.allowTool('plan_keanwise_schedule',q),true)
    assert.equal(advisor.allowTool('generate_study_plan_draft',q),false)
    assert.equal(advisor.allowTool('search_knowledge_and_web',q),false)
  }
  const s=state()
  const {result}=await draft({mode:'view'},s)
  assert.deepEqual(result.unassigned,['MATH 1010'])
  assert.equal(result.termCode,'2027SPW')
  const facts=require('../api/_lib/matins-facts')
  assert.deepEqual(result.workload,{credits:3,cap:19,needsApproval:false,markedApproved:false})
  assert.match(facts.creditReply({...result,term:'2027 年春季'},'zh'),/已登记 3 学分.*19 学分.*16 学分/)
  const over={...result,workload:{credits:21,cap:19,needsApproval:true,markedApproved:false}}
  assert.match(facts.creditReply(over,'zh'),/需要 Advisor 批准/)
  over.workload={...over.workload,needsApproval:false,markedApproved:true}
  assert.doesNotMatch(facts.creditReply(over,'zh'),/需要 Advisor 批准/)
  const {card}=await draft({},s)
  assert.equal(card.totalCredits,6)
  assert.deepEqual(card.choices.map(c=>c.sectionId),['2','5'])
  const {change}=await review(s,JSON.parse(JSON.stringify(card)),['2','5'],lookup,search())
  assert.deepEqual(change.registrations,['MATH 1010','CPS 1032'])
  assert.equal(change.bucket.plans[0].sections.length,2)
  assert.deepEqual(s,state())
  const narrowed=await review(s,card,['2'],lookup,search())
  assert.equal(narrowed.totalCredits,3)
  assert.equal(narrowed.change.bucket.plans[0].sections[0].registrationId,'MATH 1010')
  await assert.rejects(review(s,card,['3'],lookup,search()),/已预览/)
  await assert.rejects(review(s,card,[],lookup,search()),/至少/)
  await assert.rejects(draft({term:'2024FAW'}),/四年/)
  await assert.rejects(draft({term:'2026FAW'},{...s,currentTerm:'0-春季'}),/已过/)
  await assert.rejects(draft({term:'2027SP'}),/未找到/)
})

test('day-specific time filters are checked on selection and again when confirming',async()=>{
  const blockedTimes=[{day:1,start:615,end:780},{day:2,start:630,end:690}]
  const args={courses:['MATH 1010'],blockedTimes}
  const sections=rows().slice(0,2)
  const {card}=await draft(args,state(),sections)
  assert.equal(card.choices[0].sectionId,'1')
  assert.deepEqual(card.prefs.blockedTimes,blockedTimes)
  const amended=rows().slice(0,2)
  amended[0].meetings[0].endMin=620
  await assert.rejects(review(state(),card,['1'],lookup,search(amended)),/时间要求/)
  await assert.rejects(draft({...args,blockedTimes:[{day:7,start:0,end:1440}]}),/时段/)
  await assert.rejects(draft({...args,blockedTimes:[{day:3,start:800,end:700}]}),/时段/)
})

test('Exclusions are hard constraints even for mixed faculty, TBA, days, closed seats and stale catalogs',async ()=>{
  assert.ok(instructorMatches('García, Mei A.','Dr. Mei Garcia'))
  assert.ok(instructorMatches('王明','王老师'))
  assert.ok(!instructorMatches('Helen Ling','Lin'))
  const one={courses:[]}
  const {card}=await draft({...one,avoidInstructors:['Prof. Garcia'],notBefore:'10:00',notAfter:'12:00'})
  assert.equal(card.choices[0].sectionId,'2')
  assert.equal((await draft({...one,preferInstructors:['Helen Lin']})).card.choices[0].sectionId,'2')
  const classes=rows()
  classes[1].faculty.push('Mei Garcia')
  await assert.rejects(draft({...one,avoidInstructors:['Garcia']},state(),classes),/已排除的教师.*无余位.*教师待定/)
  await assert.rejects(draft({...one,avoidDays:[1,2,5]}),/时间要求/)
  await assert.rejects(draft({...one,notBefore:'12:99'}),/24 小时/)
  await assert.rejects(draft({courses:['MATH*1010*W03']}),/无余位/)
  await assert.rejects(draft({courses:['MATH*1010*W01','CPS 1032']}),/冲突/)
  await assert.rejects(plan(state(),request,lookup,async()=>({sections:rows(),stale:true,totalPages:1})),/不完整/)
  const changed=rows()
  changed[1].meetings[0].room='GEH 302'
  await assert.rejects(review(state(),card,['2'],lookup,search(changed)),/已经变化/)
  changed[1].available=0
  await assert.rejects(review(state(),card,['2'],lookup,search(changed)),/无余位/)
})

test('An occupied class can be replaced only explicitly and never with a stale view of the original',async ()=>{
  const s=state()
  planner.registerSection(s,rows()[0])
  await assert.rejects(draft({courses:['MATH1010']},s),/已有班级/)
  await assert.rejects(draft({courses:['CPS 1032']},s),/已有班级冲突/)
  const {card}=await draft({replaceCourses:['MATH 1010'],avoidInstructors:['Garcia']},s)
  assert.equal(card.choices[0].previous.sectionId,'1')
  const {change}=await review(s,card,['2','5'],lookup,search())
  assert.deepEqual(change.bucket.plans[0].sections.map(a=>a.sectionId),['2','5'])
  await assert.rejects(review(s,card,['5'],lookup,search()),/已有班级冲突/)
  s.termPlans['2027SPW'].plans[0].sections[0].faculty=['New name']
  await assert.rejects(review(s,card,['2'],lookup,search()),/原有课表/)
})

test('Matins preserves grades, checks other terms, prerequisites, duplicates and credit caps',async ()=>{
  const s=state()
  s.US.records['MATH 1010']={status:2,grade:'B'}
  await assert.rejects(draft({},s),/已有成绩/)
  delete s.US.records['MATH 1010']
  s.registrations['0-秋季']=['CPS 1032']
  await assert.rejects(draft({},s),/其他学期/)
  await assert.rejects(draft({courses:['ACCT 2210']},state(),[section('ACCT 2210',7,'Q Chen',[2],600)]),/先修 ACCT 2200/)
  const overloaded=state()
  overloaded.kwCourseMeta={'DEMO 1010':{credits:15}}
  overloaded.US.records['DEMO 1010']={credit:0}
  overloaded.registrations['0-春季'].push('DEMO 1010')
  await assert.rejects(draft({},overloaded),/21 学分.*Advisor/)
  overloaded.advisorApprovals['2027SPW']=21
  assert.equal((await draft({},overloaded)).card.totalCredits,21)
})

test('Authenticated Matins schedule preview, atomic apply, persisted receipt and revision-safe undo',async t=>{
  const s=state()
  const f=await fixture(s,['matins_schedule'])
  t.after(f.close)
  const matins=await prepare(f)
  const api=connect(f,matins.rest)
  t.after(api.restore)
  const savedSearch=catalog.searchCatalog
  t.after(()=>{catalog.searchCatalog=savedSearch})
  catalog.searchCatalog=search()
  const auth={env:{url:process.env.GPAWAY_SUPABASE_URL,publicKey:'test-only',serviceKey:'local-only'},user:{id:f.uid},bearer:'Bearer test-token'}
  const output=await executeTool('plan_keanwise_schedule',request,{auth,question:'帮我排课'})
  assert.equal(output.card?.type,'schedule_draft',JSON.stringify(output.result))
  const messageId=await matins.addCard(output.card)
  const schedule={messageId,index:0,sectionIds:['2','5']}
  const args={p_user:f.uid,p_revision:1,p_message:messageId,p_index:0,p_card:null,p_change:null,p_undo:null}
  const post=(op,extra={},headers={})=>api.request(account,{headers,query:{action:'ai-plan-apply'},body:{op,schedule,...extra}})
  const current=async()=>(await f.db.query('select state,revision from gpaway_account_state where user_id=$1',[f.uid])).rows[0]
  for(const role of ['anon','authenticated']) await assert.rejects(f.rpc('gpaway_schedule_change',args,role),/permission denied/)
  assert.equal((await post('apply')).code,400)
  assert.equal((await post('preview',{},{'x-gpaway-account':randomUUID()})).code,409)
  assert.equal((await post('preview',{schedule:{...schedule,messageId:randomUUID()}})).code,404)
  assert.equal((await post('preview',{schedule:{...schedule,sectionIds:['99']}})).code,422)
  await f.db.exec("update gpaway_ai_consents set status='withdrawn'")
  assert.equal((await post('preview')).code,403)
  await f.db.exec("update gpaway_ai_consents set status='granted'")
  const preview=await post('preview')
  assert.equal(preview.code,200,JSON.stringify(preview.body))
  assert.equal(preview.body.totalCredits,6)
  assert.deepEqual((await current()).state,s)
  const apply={...preview.body,confirmed:true,reviewed:true}
  assert.equal((await post('apply',{...apply,expires:0})).code,409)
  assert.equal((await post('apply',{...apply,schedule:{...schedule,sectionIds:['2']}})).code,409)
  await f.db.exec('update gpaway_ai_sessions set archived=true')
  assert.equal((await post('apply',apply)).code,409)
  await f.db.exec('update gpaway_ai_sessions set archived=false')
  const changed=rows()
  changed[1].faculty=['Someone else']
  catalog.searchCatalog=search(changed)
  assert.equal((await post('apply',apply)).code,422)
  catalog.searchCatalog=search()
  const saved=await post('apply',{...apply,state:{major:'other'},choices:[{name:'custom'}]})
  assert.equal(saved.code,200,JSON.stringify(saved.body))
  const {snapshotId,revision,card}=saved.body
  assert.equal(revision,2)
  assert.equal(card.confirmed,true)
  assert.equal(card.snapshotId,snapshotId)
  const after=await current()
  assert.deepEqual(after.state.registrations['0-春季'],['MATH 1010','CPS 1032'])
  assert.equal(planner.getActivePlan(after.state,'2027SPW').sections.length,2)
  for (const key of ['major','US','China','advisorApprovals']) assert.deepEqual(after.state[key],s[key])
  assert.deepEqual((await f.db.query('select cards from gpaway_ai_messages')).rows[0].cards[0],card)
  const history=(await f.db.query('select previous_state from gpaway_ai_plan_snapshots')).rows[0]
  assert.deepEqual(history.previous_state,{registrations:s.registrations})
  assert.notEqual((await post('apply',apply)).code,200)
  const reverted=await post('undo',{snapshotId,revision})
  assert.equal(reverted.code,200,JSON.stringify(reverted.body))
  assert.equal(reverted.body.card.confirmed,false)
  assert.equal(reverted.body.revision,3)
  assert.deepEqual((await current()).state,s)
  assert.notEqual((await post('undo',{snapshotId,revision:3})).code,200)
  const next=(await post('preview')).body
  const again=await post('apply',{...apply,...next})
  assert.equal(again.code,200)
  await f.db.exec("update gpaway_account_state set state=state||'{\"other\":true}'")
  assert.equal((await post('undo',{snapshotId:again.body.snapshotId,revision:5})).code,409)
  assert.equal((await current()).state.other,true)
})

test('a missing calendar entry is diagnosed from the owner’s matching registration and term',async()=>{
  const {questionAboutCalendar,calendarAnswer}=require('../api/_lib/matins-calendar')
  const {displayTerm}=require('../api/_lib/ai-tools')
  const data=state()
  const original=structuredClone(data)
  const auth={user:{id:randomUUID()}}
  const help=async (q,lang='zh')=>calendarAnswer(questionAboutCalendar(q),auth,'2026FAW',lang,{
    displayTerm,getRawAccountState:async current=>{
      assert.equal(current,auth)
      return {state:data}
    }
  })
  const q='我的 MATH 1010 为什么注册了日历却没课？'
  const first=await help(q)
  assert.match(first.reply,/2027 年春季.*待关联班级/)
  assert.deepEqual(first.card,{type:'site_navigation',target:'catalog',term:'2027SPW'})
  assert.match((await help('Why is MATH 1010 missing from my timetable?','en')).reply,/Spring 2027.*no linked section/)
  assert.match((await help('為什麼註冊了 MATH 1010 但日曆沒課？','zh-Hant')).reply,/已註冊/)
  assert.match((await help('本学期的 MATH 1010 在日历里没出现？')).reply,/这学期.*没有找到/)
  assert.deepEqual(data,original)
  for(const q of ['日历没有 MATH 1010，帮我排到周一','打印的课表为什么没有 ENG 1430？',
    'MATH 1010 和 CPS 1032 的日历都没时间','My MATH 1010 calendar subscription is missing']){
    assert.equal(questionAboutCalendar(q),null,q)
  }
  planner.registerSection(data,{...rows()[0],meetings:[]})
  const pending=await help(q)
  assert.match(pending.reply,/上课时间待定/)
  assert.equal(pending.card.target,'calendar')
  const unavailable=await calendarAnswer(questionAboutCalendar(q),auth,null,'en',{getRawAccountState:async()=>({state:null})})
  assert.match(unavailable.reply,/cloud sync/)
  assert.equal(unavailable.card,undefined)
})
