'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const {extract,reconcile}=require('../api/_lib/matins-constraints')
const {teacherPolicy}=require('../api/_lib/matins-teacher-policy')
const {scheduleProblem}=require('../api/_lib/matins-facts')
const {plan,review,instructorMatches}=require('../api/_lib/matins-schedule')
const planner=require('../assets/term-planner-store')

const lit='LIT 2230',math='MATH 1010'
const profile=()=>({currentTerm:'0-秋季',enrollmentYear:2027,US:{records:{}},registrations:{},termPlans:{}})
const section=(courseCode,id,day,startMin,teacher='Chris Lane',available=10,dates={})=>({
  courseCode,termCode:'2027FAW',sectionId:String(id),sectionNumber:'W0'+id,credits:3,available,
  faculty:[teacher],meetings:[{days:[day],startMin,endMin:startMin+45,room:'Synthetic hall',...dates}]
})
const lookup=()=>({credit:3})
const search=rows=>async({subject})=>({totalPages:1,sections:rows.filter(s=>s.courseCode.startsWith(subject+' '))})
const args=(q,model={},history=[])=>reconcile({mode:'plan',...model},q,history.map(content=>({role:'user',content})))
const schedule=async (q,rows,model={},state=profile())=>(await plan(state,args(q,model),lookup,search(rows))).card
const picks=card=>card.choices.map(c=>c.sectionId)
const block=(day,start,end)=>({day,start,end})
const rows=()=>[section(lit,1,1,540,'Ivy Chen',35),section(lit,2,2,540,'Chris Lane',18),
  section(lit,3,4,810,'周 玲',2),section(math,4,3,660,'Ivy Chen',12),section(math,5,5,660,'Chris Lane',33)]

test('mandatory instructors are different from preferences and still apply when a card is reviewed',async()=>{
  assert.ok(instructorMatches('陳 思 祺','陳思祺'))
  assert.ok(instructorMatches('Dr. Dávila, Jules R.','J. R. Davila'))
  assert.ok(!instructorMatches('Jessica Lambert','Lam'))
  const all=rows()
  for(const q of ['排 LIT 2230，只要周玲老师的班。','幫我排 LIT 2230，只上周玲老師的班。']){
    assert.deepEqual(picks(await schedule(q,all)),['3'])
  }
  const q='Schedule LIT 2230 only with Dr. Lane.'
  const card=await schedule(q,all)
  assert.deepEqual(picks(card),['2'])
  const changed=rows()
  changed[1].faculty=['Ivy Chen']
  await assert.rejects(review(profile(),card,['2'],lookup,search(changed)),/指定的教师/)
  await assert.rejects(schedule('Schedule LIT 2230. I can only take Dr. Sun.',all),/指定的教师/)
  await assert.rejects(schedule(q,[section(lit,6,5,600,'TBD')]),/待定/)
  assert.deepEqual(picks(await schedule('排 LIT 2230，优先葛老师。',all)),['1'])
})

test('opposing requests for one teacher bind to their own courses, even with overly broad model arguments',async()=>{
  const all=rows()
  for(const q of [
    '排 LIT 2230 和 MATH 1010，LIT 2230 避开 Chen 教授，MATH 1010 优先 Chen 教授。',
    'Schedule LIT 2230 and MATH 1010. For LIT 2230, avoid Dr. Chen. For MATH 1010, prefer Dr. Chen.',
    '請排 LIT 2230、MATH 1010。LIT 2230 只選 Lane 教授，MATH 1010 只上 Chen 教授的班。'
  ]){
    const card=await schedule(q,all,{avoidInstructors:['Chen'],preferInstructors:['Chen']})
    assert.deepEqual(picks(card),['2','4'],q)
    assert.equal(Object.keys(card.prefs.courseRules).length,2)
  }
  const first='排 LIT 2230 和 MATH 1010，LIT 2230 只要周玲老师，MATH 1010 避开周玲老师。'
  assert.deepEqual(picks(await schedule(first,all)),['3','5'])
  const second='Prefer Dr. Lane for LIT 2230 and Dr. Chen for MATH 1010.'
  assert.deepEqual(picks(await schedule(second,all)),['2','4'])
  const impossible='排 LIT 2230 和 MATH 1010，LIT 2230 只要陈老师，MATH 1010 只要陈老师。'
  await assert.rejects(schedule(impossible,[section(lit,1,1,540,'陈'),section(math,2,1,550,'陈'),section(math,3,3,540)]),/互相冲突/)
})

test('day-specific and course-specific bounds never suppress unrelated sections',async()=>{
  const day='排 LIT 2230，周一早上十点前不上。'
  assert.deepEqual(picks(await schedule(day,rows(),{notBefore:'10:00',avoidDays:[1]})),['2'])
  const scoped='排 LIT 2230 和 MATH 1010，LIT 2230 只排周四下午， MATH 1010 周五十一点半前不要排。'
  const card=await schedule(scoped,rows(),{avoidDays:[0,1,2,3,5,6],notBefore:'12:00',notAfter:'18:00'})
  assert.deepEqual(picks(card),['3','4'])
  assert.deepEqual(card.prefs.courseRules[lit].onlyDays,[4])
  assert.deepEqual(card.prefs.courseRules[math].blockedTimes,[block(5,0,690)])
  assert.deepEqual(picks(await schedule('I need LIT 2230 on Thursdays only.',rows())),['3'])
  assert.deepEqual(extract('I can only do afternoons.'),{notBefore:'12:00',notAfter:'18:00'})
  assert.deepEqual(extract('我只有星期一和星期三下午有空。').onlyDays,[1,3])
  assert.deepEqual(extract('周二不用整天空着，只要上午别排。'),{blockedTimes:[block(2,0,720)]})
  assert.deepEqual(extract('周四最早十点开课，最晚下午四点下课。'),{blockedTimes:[block(4,0,600),block(4,960,1440)]})
})

test('exceptions, corrections and early starts preserve the unaffected days and people',()=>{
  assert.deepEqual(extract('不是要避开刘老师，我是想避开王老师。'),{avoidInstructors:['王']})
  assert.deepEqual(extract('不要選李老師，不對，是陳老師。'),{avoidInstructors:['陳']})
  assert.deepEqual(extract('不是周四不行，是周五不行。'),{avoidDays:[5]})
  assert.deepEqual(extract('不要早八，八点半可以。'),{notBefore:'08:30'})
  assert.deepEqual(extract('No 8 am classes please, but 8:30 is okay.'),{notBefore:'08:30'})
  const h=['下学期排 LIT 2230，不要早八。']
  const restored=args('周五早八可以。',{notBefore:'09:00'},h)
  assert.equal(restored.notBefore,undefined)
  assert.deepEqual(restored.blockedTimes,[0,1,2,3,4,6].map(day=>block(day,0,540)))
  assert.deepEqual(extract('No classes before 8am except Tuesdays.').blockedTimes,[0,1,3,4,5,6].map(day=>block(day,0,480)))
  assert.deepEqual(extract('不要给我排上午，周三除外。').blockedTimes,[0,1,2,4,5,6].map(day=>block(day,0,720)))
})

test('overnight work ends on the named weekday, with a half-open boundary and no extra overnight shift',async()=>{
  const all=[section(lit,1,6,590,'Sky',50),section(lit,2,6,600,'Sky',15),section(lit,3,0,560,'Sky',10)]
  for(const q of [
    'LIT 2230 週五晚上 9 點到週六上午 10 點不排。',
    '排 LIT 2230，周五晚九点到周六早十点不方便。',
    'Pick LIT 2230. I work from 9 pm on Fridays to 10 am on Saturdays.',
    'Schedule LIT 2230. Please leave Friday 9pm until Saturday 10am free.'
  ]){
    assert.deepEqual(extract(q).blockedTimes,[block(5,1260,1440),block(6,0,600)],q)
    assert.deepEqual(picks(await schedule(q,all)),['2'],q)
  }
  assert.deepEqual(extract('星期六晚上九点到星期一上午九点不排课。').blockedTimes,
    [block(6,1260,1440),block(0,0,1440),block(1,0,540)])
})

test('moving a named class keeps all other sections and rechecks open seats, timing and existing meetings',async()=>{
  const state=profile(),all=rows()
  planner.registerSection(state,all[0])
  planner.registerSection(state,all[3])
  const before=structuredClone(state)
  for(const q of ['帮我换 LIT 2230 的班，周一不行，改到周四。','把 LIT 2230 換到週四，MATH 1010 不要換。',
    'Move LIT 2230 from Monday morning to Thursday afternoon. Leave MATH 1010 alone.']){
    const card=await schedule(q,all,{},state)
    assert.deepEqual(picks(card),['3'],q)
    assert.equal(card.choices[0].previous.sectionId,'1')
    const closed=rows()
    closed[2].available=0
    await assert.rejects(review(state,card,['3'],lookup,search(closed)),/无余位/)
    const moved=rows()
    moved[2].meetings[0].days=[2]
    await assert.rejects(review(state,card,['3'],lookup,search(moved)),/时间要求/)
    const conflict=structuredClone(state)
    planner.registerSection(conflict,section('ART 2300',7,4,810))
    await assert.rejects(review(conflict,card,['3'],lookup,search(all)),/已有班级冲突/)
    const {change}=await review(state,card,['3'],lookup,search(all))
    assert.deepEqual(planner.getActivePlan({termPlans:{'2027FAW':change.bucket}},'2027FAW').sections.map(s=>s.sectionId).sort(),['3','4'])
    assert.deepEqual(state,before)
  }
  for(const q of ['我不想换 LIT 2230 的班。','Keep LIT 2230 unchanged.','Please change only my earliest start time for LIT 2230.']){
    assert.deepEqual(args(q,{replaceCourses:[lit]}).replaceCourses,[],q)
  }
})

test('overlapping date ranges require a real common weekday for an actual meeting conflict',async()=>{
  const state=profile()
  planner.registerSection(state,section(math,9,1,600,'Ali',10,{startDate:'2027-09-06',endDate:'2027-09-08'}))
  const first=section(lit,1,1,610,'Sam',20,{startDate:'2027-09-07',endDate:'2027-09-13'})
  const card=await schedule('排 LIT 2230。',[first],{},state)
  assert.deepEqual(picks(card),['1'])
  first.meetings[0].startDate='2027-09-06'
  await assert.rejects(review(state,card,['1'],lookup,search([first])),/已有班级冲突/)
})

test('references, additions, explicit lists and original section IDs stay separate during a switch',async()=>{
  const stale={replaceCourses:[lit,math],courses:[lit,math]}
  for(const q of [
    'Swap LIT 2230 but please don’t touch MATH 1010','Move LIT 2230 without adjusting MATH 1010',
    'Switch LIT 2230 and leave MATH 1010 alone.','Switch LIT 2230 to avoid a clash with MATH 1010.',
    '不換 MATH 1010，給 LIT 2230 調班。','把 LIT 2230 换到周四，MATH 1010 不要动。',
    '把 LIT 2230 换到不与 MATH 1010 冲突的时段。'
  ]){
    const parsed=args(q,stale)
    assert.deepEqual(parsed.replaceCourses,[lit],q)
    assert.deepEqual(parsed.courses,[lit],q)
  }
  assert.deepEqual(args('给 LIT 2230 和 MATH 1010 换班。').replaceCourses,[lit,math])
  assert.deepEqual(args('帮我换 LIT 2230 并新增 MATH 1010。',stale).replaceCourses,[lit])
  assert.deepEqual(args('What if I switch LIT 2230 from W01 to W02?',stale).replaceCourses,[])
  const state=profile()
  planner.registerSection(state,rows()[0])
  for(const q of ['将 LIT*2230*W01 换成 LIT*2230*W02。','幫我把 LIT 2230 由 W01 換成 W02。','Switch LIT 2230 from W01 to W02.']){
    assert.deepEqual(picks(await schedule(q,rows(),{},state)),['2'])
  }
  await assert.rejects(schedule('Switch LIT 2230 from W03 to W02.',rows(),{},state),/原班号/)
  await assert.rejects(schedule('Move LIT 2230 from W03 to Tuesday.',rows(),{},state),/原班号/)
  assert.deepEqual(picks(await schedule('Move LIT*2230*W01 to Tuesday.',rows(),{},state)),['2'])
})

test('shifting unassigned registrations and adding a later target retain the original timetable constraints',async()=>{
  const state=profile()
  state.registrations['0-秋季']=[lit]
  for(const data of [state,profile()]){
    const shifted=await schedule("I only want a proposal. Shift LIT 2230 to an afternoon section, don't enroll me.",rows(),{},data)
    assert.deepEqual(picks(shifted),['3'])
    assert.equal(shifted.choices[0].previous,null)
    assert.deepEqual(data.termPlans,{})
  }
  const added=args('Also include MATH 1010 in the same plan.',{},['For next term, schedule LIT 2230 and keep Thursday free.'])
  assert.deepEqual(added,{mode:'plan',term:'next',courses:[lit,math],avoidDays:[4]})
})

test('a request to keep instructors is separate from a request to preserve a course and can be withdrawn',()=>{
  const first='Move LIT 2230 to Tuesday.'
  for(const q of ['老师别换。','授課教師不要變。','Keep the same instructor.','Please do not switch professors.']){
    assert.deepEqual(args(q,{},[first]),{mode:'plan',courses:[lit],replaceCourses:[lit],onlyDays:[2],sameInstructor:true},q)
  }
  for(const q of ['不用保留老师了。','教授可以換了。','Any teacher is fine now.','No need to keep my instructor.']){
    assert.deepEqual(args(q,{sameInstructor:true},[first,'Keep my professor.']),args(first),q)
  }
  for(const q of ['别换 LIT 2230 的老师。','Do not switch LIT 2230.','Keep MATH 1010 as is.']){
    assert.equal(teacherPolicy(q),q)
    assert.deepEqual(args(q,{replaceCourses:[lit]}).replaceCourses,[])
  }
  assert.equal(args('排 LIT 2230。',{replacementTitle:'Linear Algebra'}).replacementTitle,undefined)
  assert.equal(args('如果把线性代数换到周四会有冲突吗？').replacementTitle,undefined)
})

test('a title must uniquely identify a current class before matching its entire teaching team',async()=>{
  const state=profile()
  const original={...section(math,1,1,540),title:'Linear Algebra',faculty:['Chen, Jules','Pat Fu']}
  const initial=section(math,2,2,810,'J. Chen',39)
  const partial=section(math,3,2,810,'Jules Chen',30)
  const match={...section(math,4,2,810,'Jules Chen',3),faculty:['Dr. Pat Fu','Jules Chen']}
  const wrongDay={...match,sectionId:'5',sectionNumber:'W05',available:25,meetings:original.meetings}
  const all=[original,initial,partial,match,wrongDay]
  planner.registerSection(state,original)
  const before=structuredClone(state)
  const info=()=>({cn:'线性代数',credit:3})
  for(const q of ['把线性代数换到周二，老师别换。','線性代數換到週二，請保留原來的老師。','Move my Linear Algebra class to Tuesday. Same professor, please.',
    'Switch Linear Algebra to Tuesday afternoons and keep my instructor.','把 MATH 1010 换到周二但不要换老师。','Can you switch MATH 1010 to Tuesday without changing teachers?']){
    const request=args(q,{courses:[lit],replaceCourses:[lit]})
    const {card}=await plan(state,request,info,search(all))
    assert.deepEqual(picks(card),['4'],q)
    assert.equal(card.prefs.courseRules[math].sameInstructor,true)
    assert.equal(card.confirmed,false)
    assert.deepEqual(card.choices[0].previous.faculty,original.faculty)
    await assert.rejects(review(state,card,['4'],info,search([{...match,faculty:['Jules Chen']}])),/与原任课教师不一致/)
    await review(state,card,['4'],info,search(all))
    assert.deepEqual(state,before)
  }
  const changedGoal=args('把线性代数从周一换到周二，老师别换。',{},['把 LIT 2230 换到周四。'])
  assert.deepEqual(picks((await plan(state,changedGoal,info,search(all))).card),['4'])
  const incorrectSource=args('Switch Linear Algebra from W03 to W04 and keep the instructor unchanged.')
  await assert.rejects(plan(state,incorrectSource,info,search(all)),/原班号/)
  const byTitle=args('Move Linear Algebra to Tuesday and keep the instructor unchanged.',{courses:[math]})
  await assert.rejects(plan(state,byTitle,info,search([initial,partial])),err=>{
    assert.match(scheduleProblem({error:err.message},'en'),/different instructor/)
    assert.match(scheduleProblem({error:err.message},'zh-Hant'),/原授課教師不同/)
    return true
  })
  const unexpected=async()=>assert.fail('Do not search the catalog for an ambiguous or unknown source.')
  await assert.rejects(plan(state,args('Move Algebra to Tuesday.'),info,unexpected),/无法唯一匹配/)
  planner.registerSection(state,{...section(lit,6,3,660),title:'Linear Algebra'})
  await assert.rejects(plan(state,byTitle,info,unexpected),err=>{
    assert.match(scheduleProblem({error:err.message},'en'),/course code/)
    return true
  })
})

test('an unknown teaching team is never guessed and a newly added course does not inherit it',async()=>{
  const from=section(lit,1,1,540,'Jules Chen')
  const different=section(lit,2,2,660,'James Chen',20)
  const same=section(lit,3,2,720,'Jules Chen',5)
  const added=section(math,4,5,720,'Rory Lee')
  for(const faculty of [[],['TBA'],['Jules Chen','Staff'],['未公布']]){
    const state=profile()
    planner.registerSection(state,{...from,faculty})
    await assert.rejects(schedule('Move LIT 2230 to Tuesday and keep the same teacher.',[same],{},state),err=>{
      assert.match(scheduleProblem({error:err.message},'en'),/original instructor unconfirmed/)
      return true
    })
  }
  const state=profile()
  planner.registerSection(state,from)
  const all=[different,same,added]
  const followUp=args('Also add MATH 1010.',{},['Move LIT 2230 to Tuesday and keep my professor.'])
  assert.deepEqual(picks((await plan(state,followUp,lookup,search(all))).card),['3','4'])
  for(const q of ['把 LIT 2230 换到周二，老师别换，再加 MATH 1010。','Move LIT 2230 to Tuesday and add MATH 1010, but keep the same instructor.']){
    const card=await schedule(q,all,{},state)
    assert.deepEqual(picks(card),['3','4'])
    assert.equal(card.prefs.courseRules[math],undefined)
    const {change}=await review(state,card,['4'],lookup,search(all))
    assert.deepEqual(planner.getActivePlan({termPlans:{'2027FAW':change.bucket}},'2027FAW').sections.map(s=>s.sectionId).sort(),['1','4'])
  }
  await assert.rejects(schedule('Move LIT 2230 to Tuesday, keep the same professor.',[{...same,faculty:['Staff']}],{},state),/任课教师待定/)
  assert.deepEqual(picks(await schedule('把 LIT 2230 换到周二，老师可以换。',all,{},state)),['2'])
})

test('the card shows teacher and hour requirements beside the right course in three languages',async()=>{
  const q='排 LIT 2230 和 MATH 1010，LIT 2230 只要 Lane 教授，MATH 1010 周五十一点半前不要排。'
  const card=await schedule(q,rows())
  const src=fs.readFileSync(require.resolve('../assets/ai-workspace.js'),'utf8')
  const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)))
  const render=[part('    function scheduleDay(','    const transcriptViews='),part('    function scheduleCard(','    function planLabel('),
    'scheduleCard(card,0,0,{creditsShort:"cr"})'].join('\n')
  const state=profile()
  planner.registerSection(state,section(lit,9,1,540,'Chris Lane'))
  const moved=await schedule('Move LIT 2230 to Tuesday. Keep the same instructor.',rows(),{},state)
  for(const [i,teacher,day,keep] of [[0,'指定教师','周五','保留原教师'],[1,'指定教師','週五','保留原教師'],[2,'Required instructor','Fri','Keep instructor']]){
    const view=card=>vm.runInNewContext(render,{state:{messages:[{}]},card,isEn:()=>i===2,esc:v=>v,planLabel:v=>v,archiveText:(...labels)=>labels[i]})
    const html=view(card)
    assert.ok(view(moved).includes(lit+' · '+keep+' Chris Lane'))
    assert.ok(html.includes(lit+' · '+teacher+' Lane'))
    assert.ok(html.includes(day+' 00:00–11:30'))
    assert.ok(html.indexOf(math+' · ')<html.indexOf(day+' 00:00–11:30'))
  }
})
