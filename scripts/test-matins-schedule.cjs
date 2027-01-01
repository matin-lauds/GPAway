'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {fixture}=require('./support/test-db.cjs')
const {connect}=require('./support/test-routes.cjs')
const {prepare}=require('./support/test-matins.cjs')
const {item,facts}=require('./support/test-kw-requisites.cjs')
const {plan,review,courseStatus,instructorMatches}=require('../api/_lib/matins-schedule')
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
const draft = (args={},s=state(),sections=rows(),resolve)=>plan(s,{...request,...args},lookup,search(sections),resolve)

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

test('detached grades stay in history without occupying the live roster or appearing as missing classes',async()=>{
  const s=state(),key='0-春季',code='MATH 1010'
  const {card:oldCard}=await draft({courses:[code]},s)
  s.US.records[code]={status:2,grade:'A'}
  planner.registerSection(s,rows()[0])
  planner.removeScheduledSection(s,'2027SPW','1')
  assert.deepEqual(s.US.records[code].detachedTerms,[key])
  const before=structuredClone(s)
  const {result}=await draft({mode:'view'},s)
  assert.deepEqual(result.unassigned,[])
  assert.equal(result.workload.credits,0)
  assert.deepEqual(courseStatus(s,code,'2027SPW'),[])
  await assert.rejects(draft({courses:[]},s),/没有待排班/)
  await assert.rejects(draft({optimize:true},s),/没有已登记课程/)
  await assert.rejects(draft({courses:[code]},s),/已有成绩/)
  await assert.rejects(review(s,oldCard,[oldCard.choices[0].sectionId],lookup,search()),/已有成绩/)
  const resolve=async q=>facts(q,[])
  const {card}=await draft({courses:['CPS 1032']},s,rows(),resolve)
  assert.equal(card.totalCredits,3)
  assert.deepEqual(card.warnings,[])
  const {change,totalCredits}=await review(s,card,['5'],lookup,search(),resolve)
  assert.deepEqual(change.registrations,[code,'CPS 1032'])
  assert.equal(totalCredits,3)
  assert.deepEqual(s,before)
})

test('detaching one attempt preserves the other term and its prerequisite history',async()=>{
  const s=state(),code='MATH 1010',fall='0-秋季',spring='0-春季'
  s.registrations[fall]=[code]
  s.US.records[code]={status:2,grade:'C',detachedTerms:[fall],retakes:[{term:spring,grade:'',credit:0}]}
  assert.deepEqual(courseStatus(s,code),[{key:spring,term:'2027SPW',status:'unassigned'}])
  const {result}=await draft({mode:'view'},s)
  assert.deepEqual(result.unassigned,[code])
  await assert.rejects(draft({courses:[code]},s),/重修记录/)
  s.US.records[code].detachedTerms.push(spring)
  assert.deepEqual(courseStatus(s,code),[])
  const {card}=await draft({courses:['CPS 1032']},s,rows(),async q=>facts(q,['MATH*1010']))
  assert.deepEqual(card.warnings,[])
  assert.equal(card.totalCredits,3)
})

test('removed ungraded repeats cannot count as provisional prerequisites',()=>{
  const {priorCourses}=require('../api/_lib/plan-rules')
  const s=state(),code='MATH 1010',fall='0-秋季',winter='0-冬季',spring='0-春季'
  s.registrations={[fall]:[code],[winter]:[code]}
  const rec=s.US.records[code]={status:2,grade:'F',retakes:[{term:winter,grade:''}]}
  assert.ok(priorCourses(s,spring).earlier.has(code))
  rec.detachedTerms=[winter]
  assert.ok(!priorCourses(s,spring).earlier.has(code))
  rec.retakes[0].grade='B'
  assert.ok(priorCourses(s,spring).passed.has(code))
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
  await assert.rejects(draft({courses:['ACCT 2210']},state(),[section('ACCT 2210',7,'Q Chen',[2],600)],
    async query=>facts(query,['MATH*1044'])),/先修 MATH 1044/)
  const overloaded=state()
  overloaded.kwCourseMeta={'DEMO 1010':{credits:15}}
  overloaded.US.records['DEMO 1010']={credit:0}
  overloaded.registrations['0-春季'].push('DEMO 1010')
  await assert.rejects(draft({},overloaded),/21 学分.*Advisor/)
  overloaded.advisorApprovals['2027SPW']=21
  assert.equal((await draft({},overloaded)).card.totalCredits,21)
})

test('schedule checks only selected sections and never substitutes course, stale or mismatched rules',async t=>{
  const args={courses:['ACCT 2210']}
  const s={...state(),registrations:{}}
  const sections=[section('ACCT 2210',7,'Q Chen',[2],600)]
  const selected={course:'ACCT 2210',term:'2027SPW',sectionId:'7',sectionNumber:'W07'}
  const missing=async resolve=>{
    const {card}=await draft(args,s,sections,resolve)
    assert.equal(card.warnings.length,1)
    assert.match(card.warnings[0],/ACCT 2210.*先修要求待核实/)
    assert.doesNotMatch(card.warnings[0],/ACCT 2200|MATH/)
  }
  const defaultResolve=t.mock.method(catalog,'getRequisites',async()=>assert.fail('An injected catalog must stay offline'))
  await missing()
  assert.equal(defaultResolve.mock.callCount(),0)
  await missing(async()=>{throw Error('offline')})
  await missing(async()=>facts('ACCT 2210',['MATH*1044']))
  for(const overrides of [{stale:true},{status:'unavailable'},{courseCode:'ACCT 2200'},
    {termCode:'2028SPW'},{sectionId:'8'},{sectionNumber:'W08'}])
    await missing(async q=>facts(q,['MATH*1044'],overrides))
  const noRules=await draft(args,s,sections,async q=>{
    assert.deepEqual(q,selected)
    return facts(q,[],{overridesCourse:true})
  })
  assert.deepEqual(noRules.card.warnings,[])
  const complex=await draft(args,s,sections,async q=>facts(q,['MATH*1044 or equivalent']))
  assert.match(complex.card.warnings.join(),/MATH\*1044 or equivalent/)
  await assert.rejects(review(s,noRules.card,['7'],lookup,search(sections),async q=>facts(q,['MATH*1044'])),/缺少先修 MATH 1044/)
  assert.deepEqual(s.registrations,{})
})

test('partial schedule confirmation rechecks the remaining section and its concurrent option',async()=>{
  const queries=[]
  const resolve=async q=>{
    queries.push(q)
    return facts(q,q.course==='MATH 1010'?[item('CPS*1032 or ACCT*2200','either')]:[])
  }
  const {card}=await draft({},state(),rows(),resolve)
  assert.deepEqual(queries.map(q=>q.sectionId),['2','5'])
  assert.deepEqual(card.warnings,[])
  await assert.rejects(review(state(),card,['2'],lookup,search(),resolve),/须先修或同修 CPS 1032 或 ACCT 2200/)
  assert.deepEqual(queries.map(q=>q.sectionId),['2','5','2'])
  const passed=state()
  passed.US.records['ACCT 2200']={status:2,grade:'P'}
  const reduced=await review(passed,card,['2'],lookup,search(),resolve)
  assert.deepEqual(reduced.warnings,[])
})

test('automatic section choice can use a verified override, never an unknown substitute or a different pinned section',async()=>{
  const s={...state(),registrations:{}}
  const code='MATH 2400'
  const sections=[1,2,3,4].map(i=>section(code,i,'Instructor',[i],540))
  const seen=[]
  const resolve=async q=>{
    seen.push(q.sectionNumber)
    if(q.sectionId==='1')return facts(q,['MATH*1044'])
    if(q.sectionId==='2')throw Error('unavailable')
    return facts(q,[],{overridesCourse:true})
  }
  const {card}=await draft({courses:[code]},s,sections,resolve)
  assert.deepEqual(seen,['W01','W02','W03'])
  assert.deepEqual(card.choices.map(c=>c.sectionId),['3'])
  assert.deepEqual(card.warnings,[])
  seen.length=0
  await assert.rejects(draft({courses:['MATH*2400*W01']},s,sections,resolve),/W01 缺少先修 MATH 1044/)
  assert.deepEqual(seen,['W01'])
  seen.length=0
  await assert.rejects(review(s,card,['3'],lookup,search(sections),async q=>{
    seen.push(q.sectionNumber)
    return facts(q,q.sectionId==='3'?['MATH*1044']:[])
  }),/W03 缺少先修 MATH 1044/)
  assert.deepEqual(seen,['W03'])
  seen.length=0
  await assert.rejects(draft({courses:[code],avoidDays:[3,4]},s,sections,resolve),/W02 先修或同修资格待核实/)
  assert.deepEqual(seen,['W01','W02'])
  seen.length=0
  await assert.rejects(draft({courses:[code]},s,sections,async q=>{
    seen.push(q.sectionNumber)
    return facts(q,q.sectionNumber==='W04'?[]:['MATH*1044'])
  }),e=>/仅尝试核对/.test(e.message)&&!e.message.includes('W04'))
  assert.deepEqual(seen,['W01','W02','W03'])
  assert.deepEqual(s.registrations,{})
})

test('alternate section search keeps instructor and clash constraints, reuses checks and respects the query budget',async()=>{
  const seen=[]
  const resolve=async q=>{
    seen.push(q.sectionId)
    return facts(q,q.sectionId==='1'?['ACCT*2200']:[])
  }
  const options=[
    section('MATH 1010',1,'Allowed',[1],540),
    section('MATH 1010',2,'Avoid',[2],540),
    section('MATH 1010',3,'Allowed',[3],540),
    section('MATH 1010',4,'Allowed',[4],540),
    section('CPS 1032',5,'Allowed',[3],540)
  ]
  const {card}=await draft({avoidInstructors:['Avoid']},state(),options,resolve)
  assert.deepEqual(card.choices.map(s=>s.sectionId),['4','5'])
  assert.deepEqual(seen,['1','5','4'])
  seen.length=0
  const codes=Array.from({length:8},(_,i)=>'DEMO '+(1001+i))
  const many=codes.map((code,i)=>section(code,i+1,'Allowed',[1],480+i*90,{credits:2}))
  many.push(section(codes[0],9,'Allowed',[2],540,{credits:2}))
  await assert.rejects(draft({courses:codes},{...state(),registrations:{}},many,resolve),/仅尝试核对/)
  assert.deepEqual(seen,['1','2','3','4','5','6','7','8'])
})

test('the same prior-attempt history is checked on a schedule draft and on later review',async()=>{
  const code='ACCT 2210',prior='ACCT 2200'
  const s=state()
  s.registrations={'0-秋季':[prior],'0-冬季':[prior]}
  const record=s.US.records[prior]={status:2,grade:'F',retakes:[{term:'0-冬季',grade:'B+'}]}
  const sections=[section(code,1,'Instructor',[2],540)]
  const resolve=async q=>facts(q,['ACCT*2200'])
  const {card}=await draft({courses:[code]},s,sections,resolve)
  assert.deepEqual(card.warnings,[])
  const recheck=()=>review(s,card,['1'],lookup,search(sections),resolve)
  record.retakes[0].grade='F'
  await assert.rejects(recheck(),/缺少先修 ACCT 2200/)
  record.grade='C'
  assert.match((await recheck()).warnings.join(),/重修后的先修资格待核实 ACCT 2200/)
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
  let required=[]
  t.mock.method(catalog,'getRequisites',async q=>facts(q,q.course==='MATH 1010'?required:[]))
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
  required=['ACCT*2200']
  const rejected=await post('apply',apply)
  assert.equal(rejected.code,422)
  assert.match(rejected.body.error,/缺少先修 ACCT 2200/)
  required=['ACCT*2200 or permission']
  assert.equal((await post('apply',apply)).code,409)
  assert.deepEqual(await current(),{state:s,revision:1})
  required=[]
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
