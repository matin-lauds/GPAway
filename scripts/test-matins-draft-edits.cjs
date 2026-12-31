'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const advisor=require('../api/_lib/advisor-intent')
const {reconcile}=require('../api/_lib/matins-constraints')
const {plan,review}=require('../api/_lib/matins-schedule')
const {scheduleProblem}=require('../api/_lib/matins-facts')
const planner=require('../assets/term-planner-store')

const viz='VIZ 2305',mus='MUS 1520'
const lookup=()=>({credit:3})
const profile=()=>({currentTerm:'0-秋季',enrollmentYear:2027,US:{records:{}},registrations:{},termPlans:{}})
const section=(courseCode,id,days,teacher,available=10,startMin=720,termCode='2027FAW')=>({
  courseCode,termCode,sectionId:String(id),sectionNumber:'W0'+id,credits:3,available,faculty:[teacher],
  meetings:[{days,startMin,endMin:startMin+60,room:'Synthetic hall'}]
})
const search=rows=>async({subject})=>({totalPages:1,sections:rows.filter(s=>s.courseCode.startsWith(subject+' '))})
const history=turns=>turns.flatMap(content=>[{role:'user',content},{role:'assistant',content:'Draft only.'}])
function request(text,turns=[],stale={}){
  const context=history(turns)
  const mode=advisor.route(text,context)==='schedule'&&!advisor.readOnly(text,context)?'plan':'view'
  return reconcile({...stale,mode},text,context)
}
const draft=async(state,input,rows)=>{
  assert.equal(input.mode,'plan')
  const before=structuredClone(state)
  const {card}=await plan(state,input,lookup,search(rows))
  assert.deepEqual(state,before)
  assert.equal(card.confirmed,false)
  return card
}
const picks=card=>card.choices.map(c=>c.sectionId)

test('narrowing a proposal preserves earlier restrictions and can never re-add a protected section',async()=>{
  const state=profile()
  const old=section(viz,1,[1],'Jules')
  const protectedClass=section(mus,2,[2],'Sky')
  planner.registerSection(state,old)
  planner.registerSection(state,protectedClass)
  const rows=[section(viz,3,[2],'River',50),section(viz,4,[4],'River'),section(mus,5,[5],'Wei')]
  const stale={courses:[viz,mus,'ART 4567'],replaceCourses:[viz,mus]}
  const h=['换 VIZ 2305 和 MUS 1520 的班，不要早八。']
  for(const q of ['只保留 VIZ 2305。','MUS 1520 先不動，其他不變。','除了 VIZ 2305，其他课都别动。',
    '除了 MUS 1520，其他都排。','Don’t touch MUS 1520.','Keep only VIZ 2305 in the proposal.','Leave MUS 1520 alone.']){
    const input=request(q,h,stale)
    assert.deepEqual(input.courses,[viz],q)
    assert.deepEqual(input.replaceCourses,[viz],q)
    assert.equal(input.notBefore,'09:00')
    const card=await draft(state,input,rows)
    assert.deepEqual(picks(card),['4'])
    const {change}=await review(state,card,['4'],lookup,search(rows))
    assert.deepEqual(planner.getActivePlan({termPlans:{'2027FAW':change.bucket}},'2027FAW').sections.map(s=>s.sectionId).sort(),['2','4'])
  }
  for(const q of ['VIZ 2305 也不要排了。','取消这个方案。','Forget it, don’t move anything.']){
    assert.equal(request(q,[...h,'不要动 MUS 1520。'],stale).mode,'view',q)
  }
  assert.equal(request('周四也行。',[...h,'取消这个方案。']).courses,undefined)
})

test('a request for all other registrations only considers existing unassigned courses',async()=>{
  const state=profile()
  state.registrations['0-秋季']=[viz,mus]
  const rows=[section(viz,1,[1],'Jules'),section(mus,2,[2],'Sky')]
  for(const q of ['除了 MUS 1520，其他都排。','Schedule all my registered courses except MUS 1520.']){
    assert.deepEqual(picks(await draft(state,request(q,[],{courses:[mus,'ART 4567']}),rows)),['1'])
  }
})

test('a class named as a conflict reference remains fixed, including at confirmation',async()=>{
  const state=profile()
  const anchor=section(mus,1,[1],'Reed')
  planner.registerSection(state,anchor)
  const rows=[section(viz,2,[1],'Jules',30),section(viz,3,[3],'River')]
  for(const q of ['排 VIZ 2305 错开 MUS 1520。','幫我排 VIZ 2305，和 MUS 1520 的課錯開。','Schedule VIZ 2305 around MUS 1520.']){
    const input=request(q,[],{courses:[viz,mus],replaceCourses:[viz,mus]})
    assert.deepEqual(input.courses,[viz])
    const card=await draft(state,input,rows)
    assert.deepEqual(picks(card),['3'])
    await assert.rejects(review(profile(),card,['3'],lookup,search(rows)),err=>{
      assert.match(scheduleProblem({error:err.message},'en'),/meeting times for MUS 1520/)
      return true
    })
  }
  planner.registerSection(state,section(viz,5,[4],'Pat'))
  const moved=await draft(state,request('把 VIZ 2305 的班换掉，跟 MUS 1520 错开。'),rows)
  assert.equal(moved.choices[0].previous.sectionId,'5')
})

test('a student can resolve a conflict one teacher or weekday at a time',async()=>{
  const state=profile()
  const h=['Schedule VIZ 2305 only with Dr. Wang. Wednesdays only.']
  const rows=[section(viz,1,[4],'Wang',4),section(viz,2,[3],'Chen',10),section(viz,3,[3],'Lin',25)]
  await assert.rejects(draft(state,request(h[0]),rows),err=>{
    assert.match(scheduleProblem({error:err.message},'en'),/requested instructor/)
    assert.match(scheduleProblem({error:err.message},'zh-Hant'),/時間要求/)
    return true
  })
  for(const q of ['週四也行。','Thursdays are also fine.']){
    assert.deepEqual(picks(await draft(state,request(q,h),rows)),['1'])
  }
  assert.deepEqual(request('Friday instead of Wednesday.',h).onlyDays,[5])
  for(const q of ['Dr. Chen works too.','改成 Chen 老师吧。','Use Dr. Chen instead.']){
    const card=await draft(state,request(q,h),rows)
    assert.deepEqual(picks(card),['2'])
    assert.deepEqual(card.prefs.onlyDays,[3])
  }
  const relaxed=request('Wang 老师也不要了。',h)
  assert.equal(relaxed.requiredInstructors,undefined)
  assert.deepEqual(relaxed.avoidInstructors,['Wang'])
  assert.deepEqual(picks(await draft(state,request('Any professor works.',h),rows)),['3'])
  const first='下学期帮 VIZ 2305 和 MUS 1520 排课，周一空出来，避开何老师。'
  const edited=request('何老师也行。',[first,'王老师也不要。'],{avoidInstructors:['何','王']})
  assert.deepEqual(edited,{mode:'plan',term:'next',courses:[viz,mus],avoidInstructors:['王'],avoidDays:[1]})
})

test('a course-specific follow-up keeps the other subject and unrelated constraints',()=>{
  const h=['排 VIZ 2305 和 MUS 1520，VIZ 2305 只选李老师，MUS 1520 只排周五。']
  const revised=request('VIZ 2305 改成陈老师。',h)
  assert.deepEqual(revised.courses,[viz,mus])
  assert.deepEqual(revised.courseRules,{[viz]:{requiredInstructors:['陈']},[mus]:{onlyDays:[5]}})
  const alternative=request('For VIZ 2305, Dr. Reed works too.',h)
  assert.equal(alternative.mode,'plan')
  assert.deepEqual(alternative.courseRules[viz].requiredInstructors,['李','Reed'])
  assert.deepEqual(request('MUS 1520 周四也行。',h).courseRules[mus].onlyDays,[5,4])
})

test('opening one afternoon leaves the rest of the day blocked',async()=>{
  const h=['幫我排 VIZ 2305，週一和週四不要排，上午九點前不要。']
  const input=request('週四下午也可以。',h,{avoidDays:[1,4]})
  assert.deepEqual(input.avoidDays,[1])
  assert.equal(input.notBefore,'09:00')
  const rows=[section(viz,1,[4],'Ivy',40,660),section(viz,2,[4],'Ivy',2,810),section(viz,3,[4],'Ivy',30,1080)]
  assert.deepEqual(picks(await draft(profile(),input,rows)),['2'])
})

test('a change of instructor excludes the original faculty at preview and confirmation',async()=>{
  const state=profile()
  const rows=[section(viz,1,[1],'Jules'),section(viz,2,[2],'Jules',40),section(viz,3,[3],'Ren',2)]
  planner.registerSection(state,rows[0])
  for(const q of ['把 VIZ 2305 的老师换掉。','Move VIZ 2305 to a section with a different instructor.']){
    const input=request(q)
    const card=await draft(state,input,rows)
    assert.deepEqual(picks(card),['3'])
    assert.deepEqual(card.prefs.courseRules[viz].avoidInstructors,['Jules'])
    await assert.rejects(review(state,card,['3'],lookup,search([section(viz,3,[3],'Jules')])),/已排除的教师/)
    await assert.rejects(draft(profile(),input,rows),/原任课教师待定/)
  }
  for(const q of ['我没说要换掉 VIZ 2305 的老师。','我只想看看周一有没有课。','Can you check if Tuesday is free?','I only want to see if my Friday is free.']){
    assert.equal(request(q,['Schedule VIZ 2305 and MUS 1520.']).mode,'view',q)
  }
})

test('a Tuesday meeting can share a section with Thursday unless other days were explicitly excluded',async()=>{
  const math='MATH 1010',state=profile()
  const first='你能替我去官网加一节课吗？'
  const q='只在 GPAway 里可以。把我下学期的 MATH 1010 排到周二，别选 García。'
  const rows=[section(math,1,[1,3],'García',15),section(math,2,[2,4],'Helen Lin',4),section(math,3,[5],'Sky',30)]
    .map(row=>({...row,termCode:'2028SPW'}))
  const code=fs.readFileSync(require.resolve('../assets/ai-workspace.js'),'utf8')
  const part=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b,code.indexOf(a)))
  const render=[part('    function scheduleDay(','    const transcriptViews='),part('    function scheduleCard(','    function planLabel('),
    'scheduleCard(card,0,0,{creditsShort:"cr"})'].join('\n')
  for(const avoidDays of [[],[1,3,4,5],[0,1,3,4,5,6]]){
    const card=await draft(state,request(q,[first],{avoidDays}),rows)
    assert.deepEqual(picks(card),['2'])
    assert.deepEqual(card.choices[0].meetings[0].days,[2,4])
    for(const [i,filter,other] of [[0,'含上课日 周二','周四'],[1,'含上課日 週二','週四'],[2,'Meets on Tue','Thu']]){
      const html=vm.runInNewContext(render,{state:{messages:[{}]},card,isEn:()=>i===2,esc:v=>v,planLabel:v=>v,archiveText:(...options)=>options[i]})
      assert.ok(html.includes(filter)&&html.includes(other))
    }
    const moved=structuredClone(rows)
    moved[1].meetings[0].days=[4]
    await assert.rejects(review(state,card,['2'],lookup,search(moved)),/时间要求/)
  }
  const unavailable='下学期排 MATH 1010，周四没空。'
  const proposed='把 MATH 1010 排到周二，避开 García。'
  for(const [text,h] of [['下学期 MATH 1010 只能周二，避开 García。',[]],
    ['下學期 MATH 1010 只排在週二，避開 García。',[]],['Next term, schedule MATH 1010 on Tuesdays only.',[]],
    [proposed,[unavailable]]]){
    const input=request(text,h,{avoidDays:[1,3,4,5]})
    await assert.rejects(draft(state,input,rows),err=>{
      for(const [lang,other] of [['zh',/还要在周四上课/],['zh-Hant',/還要在週四上課/],['en',/also meets on Thursday/]]){
        assert.match(scheduleProblem({error:err.message},lang),other,text)
      }
      return true
    })
  }
  const relaxed=request('那周四也行。',[unavailable,proposed],{avoidDays:[1,3,4,5]})
  assert.deepEqual(picks(await draft(state,relaxed,rows)),['2'])
})
