'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {extract,reconcile}=require('../api/_lib/matins-constraints')
const {plan}=require('../api/_lib/matins-schedule')
const planner=require('../assets/term-planner-store')
const user=content=>({role:'user',content})
const block=(day,start,end)=>({day,start,end})

test('teacher lists keep both directions, honorifics and initials separate from days',()=>{
  assert.deepEqual(extract('首选周老师和李教授，绕开周一老师，周日不排。'),{
    preferInstructors:['周','李'],avoidInstructors:['周一'],avoidDays:[0]
  })
  assert.deepEqual(extract('金老師和戴教授的班先略過，優先考慮 Dr. June Sun，週二休息。'),{
    preferInstructors:['June Sun'],avoidInstructors:['金','戴'],avoidDays:[2]
  })
  assert.deepEqual(extract('Avoid Dr. A. J. Dávila and Prof. Sun. T. O’Neil is my first choice. No Sundays.'),{
    avoidInstructors:['A. J. Dávila','Sun'],preferInstructors:['T. O’Neil'],avoidDays:[0]
  })
  assert.deepEqual(extract('Please prefer shorter classes, avoid travel between buildings and skip lunch breaks.'),{})
  assert.deepEqual(extract("Don't schedule anything after 5:30 pm with Dr. Sun."),{notAfter:'17:30'})
})

test('double negatives withdraw a preference without imposing its opposite',()=>{
  assert.deepEqual(extract('不要避开赵老师，别选张教授，也不要优先周老师。'),{avoidInstructors:['张']})
  assert.deepEqual(extract("Don't avoid Dr. Moon, but please skip Prof. K. Chen."),{avoidInstructors:['K. Chen']})
  assert.deepEqual(extract('早八也能接受，老師都隨意。'),{})
  assert.deepEqual(extract("I'm free after 10 am on Fridays."),{blockedTimes:[block(5,0,600)]})
  assert.deepEqual(extract('Keep Fridays free after 10 am.'),{blockedTimes:[block(5,600,1440)]})
  assert.deepEqual(extract('I am only free in the mornings.'),{notAfter:'12:00'})
})

test('named days constrain only their own intervals and shared qualifiers',()=>{
  assert.deepEqual(extract('周一和周三下午两点一刻到四点半有事，周六上午也别排。'),{
    blockedTimes:[block(1,855,990),block(3,855,990),block(6,0,720)]
  })
  assert.deepEqual(extract('I work on Thursdays between 11:15 am and 2 pm. Keep Saturdays free until noon.'),{
    blockedTimes:[block(4,675,840),block(6,0,720)]
  })
  assert.deepEqual(extract('週三至週五早上十點前不方便，週一下午三點後再上課。'),{
    blockedTimes:[block(3,0,600),block(4,0,600),block(5,0,600),block(1,0,900)]
  })
  assert.deepEqual(extract('No classes 10 am - 11 am on Monday or Tuesday.'),{
    blockedTimes:[block(1,600,660),block(2,600,660)]
  })
})

test('an overnight exclusion ends the following morning and wraps to Sunday',()=>{
  const expected={blockedTimes:[block(6,1335,1440),block(0,0,90)]}
  for(const q of ['周六晚上十点一刻到次日凌晨一点半值班。','周六22:15到周日凌晨1:30没空。','I am busy Saturday from 10:15 pm to 1:30 am.']){
    assert.deepEqual(extract(q),expected,q)
  }
})

test('global lower and upper bounds distinguish an allowed range from a blackout',()=>{
  assert.deepEqual(extract('上午九点十分到下午五点三刻之间上课。'),{notBefore:'09:10',notAfter:'17:45'})
  assert.deepEqual(extract('最早九點二十五分到，四點四十分以前要走。'),{notBefore:'09:25',notAfter:'16:40'})
  assert.deepEqual(extract('不要早八也别排晚课。'),{notBefore:'09:00',notAfter:'18:00'})
  assert.deepEqual(extract('No classes before 10 or after 5.'),{notBefore:'10:00',notAfter:'17:00'})
  assert.deepEqual(extract('No classes earlier than 9:30a.m. or later than 4:30p.m.'),{notBefore:'09:30',notAfter:'16:30'})
  assert.deepEqual(extract('每天中午12:00–13:15不排。'),{blockedTimes:Array.from({length:7},(_,d)=>block(d,720,795))})
})

test('selective cancellation survives a stale model call and multiple follow-ups',()=>{
  const history=[
    user('下学期排课 CPS 1032，周一周五不排，避开周老师和林教授，优先高老师，最早九点，最晚下午六点。'),
    {role:'assistant',content:'周四也要空出来吗？'},
    user('周五可以排了，其他照旧。'),
    user('另外，林教授不用避开了。')
  ]
  const expected={term:'next',courses:['CPS 1032'],avoidDays:[1],avoidInstructors:['周'],preferInstructors:['高'],notAfter:'18:00'}
  const change='最早时间不限制了，别的都不变。'
  assert.deepEqual(extract(change,history),expected)
  const stale={mode:'plan',notBefore:'09:00',avoidInstructors:['林','周'],avoidDays:[1,5]}
  const before=structuredClone(stale)
  assert.deepEqual(reconcile(stale,change,history),{mode:'plan',...expected})
  assert.deepEqual(stale,before)
  assert.deepEqual(extract('本学期安排 SCI 3010。',history),{term:'current',courses:['SCI 3010']})
})

test('a replacement changes only the named field, additions retain prior courses',()=>{
  const history=[user('For spring 2028 schedule ARTS 3120, keep Tuesdays free, prefer Dr. Cho, no classes before 9 am.')]
  const original={term:'2028SPW',courses:['ARTS 3120'],avoidDays:[2],preferInstructors:['Cho'],notBefore:'09:00'}
  assert.deepEqual(extract('Instead, start at 11:45 am.',history),{...original,notBefore:'11:45'})
  assert.deepEqual(extract('Actually prefer Dr. Lee instead.',history),{...original,preferInstructors:['Lee']})
  assert.deepEqual(extract('Also add BIO 2450.',history),{...original,courses:['ARTS 3120','BIO 2450']})
  assert.deepEqual(extract('再加上 CHEM*3100*W02，其他照舊。',history),{...original,courses:['ARTS 3120','CHEM*3100*W02']})
})

test('same-day cancellation does not discard an unrelated time or an opposite preference',()=>{
  const original={mode:'plan',blockedTimes:[block(3,720,1080),block(3,0,600)],avoidInstructors:['Lee','Moore'],preferInstructors:['Sun']}
  assert.deepEqual(reconcile(original,'取消周三下午的限制，不再避开 Lee 教授。'),{
    mode:'plan',blockedTimes:[block(3,0,600)],avoidInstructors:['Moore'],preferInstructors:['Sun']
  })
  const switched=reconcile(original,'改为优先 Lee 老师。')
  assert.deepEqual(switched.avoidInstructors,['Moore'])
  assert.deepEqual(switched.preferInstructors,['Lee'])
})

test('a model can propose replacing only a section the student specifically requested',()=>{
  const args={mode:'plan',courses:['ARTS 3120','LIT 1210'],replaceCourses:['ARTS 3120','LIT 1210']}
  for(const q of ['保留 ARTS 3120，給 LIT 1210 換班。','Keep ARTS 3120 and switch LIT 1210 to another section.']){
    assert.deepEqual(reconcile(args,q),{mode:'plan',courses:['LIT 1210'],replaceCourses:['LIT 1210']})
  }
  assert.deepEqual(reconcile(args,'Please change only my earliest start time for LIT 1210.').replaceCourses,[])
  assert.deepEqual(reconcile(args,'别动已有课，排一下 ARTS 3120。').replaceCourses,[])
  assert.deepEqual(reconcile({mode:'view'},'下学期周三不排，优先李老师。'),{mode:'view',term:'next'})
})

test('sparse and complete calls preserve the saved class and select the same available section',async()=>{
  const state={currentTerm:'0-秋季',enrollmentYear:2027,US:{records:{}},registrations:{},termPlans:{}}
  function section(courseCode,id,day,startMin,available){
    return {courseCode,termCode:'2027FAW',sectionId:String(id),sectionNumber:'W0'+id,credits:3,available,
      faculty:['R. Sun'],meetings:[{days:[day],startMin,endMin:startMin+40,room:'Test'}]}
  }
  planner.registerSection(state,section('ARTS 3120',1,2,540,20))
  const before=structuredClone(state)
  const search=async({subject})=>{
    assert.equal(subject,'LIT')
    return {totalPages:1,sections:[section('LIT 1210',2,4,825,25),section('LIT 1210',3,4,930,5)]}
  }
  const q='保留 ARTS 3120，排 LIT 1210。周四下午一点至三点我在实习。'
  for(const args of [{replaceCourses:['ARTS 3120']},{courses:['LIT 1210'],blockedTimes:[block(4,780,900)]}]){
    const inputs=reconcile({mode:'plan',...args},q)
    const {card}=await plan(state,inputs,()=>({credit:3}),search)
    assert.deepEqual(card.choices.map(x=>x.sectionId),['3'])
    assert.equal(card.choices[0].previous,null)
    assert.deepEqual(state,before)
  }
})

test('removing the last named target does not silently select every unassigned registration',async()=>{
  const state={currentTerm:'0-秋季',enrollmentYear:2027,US:{records:{}},registrations:{'0-秋季':['LIT 1210']}}
  const q='保留 ARTS 3120。'
  const input=reconcile({mode:'plan',courses:['ARTS 3120'],replaceCourses:['ARTS 3120']},q)
  const search=async()=>assert.fail('No class search should occur without a target')
  await assert.rejects(plan(state,input,()=>({credit:3}),search),/请提供课号/)
  assert.deepEqual(reconcile({mode:'plan',courses:['ARTS 3120','LIT 1210']},q).courses,['LIT 1210'])
})

test('an explicit semester overrides the open calendar and default tool arguments',()=>{
  const a={mode:'view',term:'current'}
  assert.equal(reconcile(a,'查我的课表',[],'27/SPWZ').term,'2027SPW')
  assert.equal(reconcile(a,'这学期几节课',[],'2027SPW').term,'current')
  assert.equal(reconcile(a,'下学期的课表',[],'2027SPW').term,'next')
  assert.equal(reconcile(a,'Spring 2029 on the US campus',[],'2027SPW').term,'2029SP')
  assert.equal(reconcile(a,'我的课表',[],{}).term,'current')
  assert.equal(reconcile(a,'我的课表',[],'2027SPW / extra').term,'current')
  assert.equal(reconcile({mode:'plan'},'排课',[],'2027FAW').term,'2027FAW')
})

test('changing only one instructor constraint keeps the requested courses, term and time',()=>{
  const advisor=require('../api/_lib/advisor-intent')
  const history=[user('下学期先帮我排 MATH 1010 和 CPS 1032，避开 Garcia，别排8点之前。')]
  const both={mode:'plan',term:'next',courses:['MATH 1010','CPS 1032'],notBefore:'08:00',avoidDays:[2]}
  const second='现在周二的课都不能去，最好保留其他课'
  assert.equal(advisor.route(second,history),'schedule')
  assert.deepEqual(reconcile({mode:'plan'},second,history),{...both,avoidInstructors:['Garcia']})
  history.push(user(second))
  for(const q of ['那 García 可以了，还是周二不上','Professor García is fine now.']){
    assert.deepEqual(reconcile({mode:'plan',avoidInstructors:['Garcia']},q,history),both)
  }
  assert.equal(advisor.route('别排啦，看看我现在注册了哪几门？',history),'view')
  assert.deepEqual(reconcile({mode:'plan'},'那別人也可以了',history).avoidInstructors,['Garcia'])
})

test('keeping Tuesday morning free is an edit and leaves Tuesday afternoon available',()=>{
  const advisor=require('../api/_lib/advisor-intent')
  const q='Can you leave the whole morning free on Tuesday as well?'
  const h=[user('Could you schedule MATH 1010 and CPS 1032 for next semester, avoiding Professor Garcia?')]
  assert.equal(advisor.route(q,h),'schedule')
  const edit=reconcile({mode:'plan',avoidDays:[2]},q,h)
  assert.deepEqual(edit.blockedTimes,[block(2,0,720)])
  assert.deepEqual(edit.avoidDays,[])
  assert.deepEqual(edit.avoidInstructors,['Garcia'])
  assert.deepEqual(edit.courses,['MATH 1010','CPS 1032'])
})
