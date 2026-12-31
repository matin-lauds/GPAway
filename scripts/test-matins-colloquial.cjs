'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {extract,reconcile}=require('../api/_lib/matins-constraints')
const {plan,review}=require('../api/_lib/matins-schedule')

const user=content=>({role:'user',content})
const block=(day,start,end)=>({day,start,end})
const examples=cases=>{
  for(const [text,expected] of cases)assert.deepEqual(extract(text),expected,text)
}

test('instructor notes support initials, spaced names, and independent preferences in either order',()=>{
  examples([
    ['老师备注：X. Y. Pan 老师优先，不想要L. Cho 教授。',{preferInstructors:['X. Y. Pan'],avoidInstructors:['L. Cho']}],
    ['希望是 林 以 安 老師，別讓 周 景 教授帶班。',{preferInstructors:['林以安'],avoidInstructors:['周景']}],
    ['老师优先秦舟，尽量别给黄蕾老师。',{preferInstructors:['秦舟'],avoidInstructors:['黄蕾']}],
    ['周老师、李教授都不要，唐老师、何教授优先。',{avoidInstructors:['周','李'],preferInstructors:['唐','何']}],
    ['優先 J. D. Rivera 博士、王 明 老師，再避開陳老師。',{preferInstructors:['J. D. Rivera','王明'],avoidInstructors:['陳']}],
    ['Prefer Prof. E.K. Lu or Dr. Ann de la Cruz. Avoid Mr. Sun and Ms. Wells.',{preferInstructors:['E.K. Lu','Ann de la Cruz'],avoidInstructors:['Sun','Wells']}],
    ['Avoid Dr. A. Sun, Prof. Jay Li preferred.',{avoidInstructors:['A. Sun'],preferInstructors:['Jay Li']}],
    ['Avoid Prof. Chen, S. J. and Dr. Grant.',{avoidInstructors:['S. J. Chen','Grant']}],
    ['Prefer Dean, R. Scott and Dr. Z.',{preferInstructors:['Dean','R. Scott','Z']}],
    ['Prefer instructor: Dr. Lee, J. W. No Friday.',{preferInstructors:['J. W. Lee'],avoidDays:[5]}],
    ['I’d rather have Prof.Riley Tan. Steer clear of Dr.Fox.',{preferInstructors:['Riley Tan'],avoidInstructors:['Fox']}],
    ['Prefer dr. chen wei, please skip dr. lin hui.',{preferInstructors:['chen wei'],avoidInstructors:['lin hui']}],
    ['Prefer Dr. Kai Tan, not Prof. Simon. No Friday classes.',{preferInstructors:['Kai Tan'],avoidInstructors:['Simon'],avoidDays:[5]}],
    ["Don't put me with Dr. Frey or Dr Van Dyke.",{avoidInstructors:['Frey','Van Dyke']}]
  ])
})

test('an incidental mention, negation or open preference does not create a faculty restriction',()=>{
  examples([
    ['Notes: Prof. Lima taught this last term.',{}],
    ["It's not Dr. Mo, it's Dr. Ho who's teaching this class.",{}],
    ['No professor preference. Keep Mon and Tue. clear.',{avoidDays:[1,2]}],
    ['老師偏好：都可以，只有週一不行。',{avoidDays:[1]}],
    ['老师优先考虑时间，避开堵车高峰。',{}],
    ['No instructor preference. Please avoid long days or gaps.',{}],
    ['別優先 蔡 文 老師，也不用避開羅老師。',{}]
  ])
})

test('timetable shorthand, weekday lists and time-qualified days stay separate from instructors',()=>{
  examples([
    ['No MWF classes. Avoid Dr. Sun.',{avoidDays:[1,3,5],avoidInstructors:['Sun']}],
    ['No class Mon, Wed, Fri.',{avoidDays:[1,3,5]}],
    ['Avoid Sun, Mon, and Thu.',{avoidDays:[0,1,4]}],
    ['No T/Th, and avoid Wed.',{avoidDays:[2,4,3]}],
    ['No class on Tue. or Thu. and wrap up by 6 p.m.',{avoidDays:[2,4],notAfter:'18:00'}],
    ['Keep Tues and Thurs open.',{avoidDays:[2,4]}],
    ['Please avoid MW mornings and Thu. afternoons.',{blockedTimes:[block(1,0,720),block(3,0,720),block(4,720,1080)]}],
    ['Mon./Wed. off. No Tue or Thu after 3.',{avoidDays:[1,3],blockedTimes:[block(2,900,1440),block(4,900,1440)]}],
    ['Keep Friday free between nine and two.',{blockedTimes:[block(5,540,840)]}],
    ["I can't attend after 3 on Tuesdays or Fridays after 4 pm.",{blockedTimes:[block(2,900,1440),block(5,960,1440)]}],
    ['不要周一三五，週二、四下午兩點半到四點不能排。',{avoidDays:[1,3,5],blockedTimes:[block(2,870,960),block(4,870,960)]}],
    ['安排 MWF 2210，周一不排。',{courses:['MWF 2210'],avoidDays:[1]}],
    ['No Friday but prefer Thursday.',{avoidDays:[5]}]
  ])
})

test('arrival and latest finish constrain the whole meeting, with a local day when specified',()=>{
  examples([
    ['最早上课时间：上午九点。最晚结束时间：下午五点半。',{notBefore:'09:00',notAfter:'17:30'}],
    ['最遲下午四點要結束，早上十點半才能到。',{notBefore:'10:30',notAfter:'16:00'}],
    ['No classes before ten or after five.',{notBefore:'10:00',notAfter:'17:00'}],
    ['Done by 5pm, start no earlier than nine.',{notAfter:'17:00',notBefore:'09:00'}],
    ['My latest end time is 5 pm. Avoid mornings on Fri.',{notAfter:'17:00',blockedTimes:[block(5,0,720)]}],
    ['Please be done with class by 5:15 pm.',{notAfter:'17:15'}],
    ['No Fri. I can’t do class past 17:30.',{avoidDays:[5],notAfter:'17:30'}],
    ['On Monday and Thursday I need to be out by 4:45 pm.',{blockedTimes:[block(1,1005,1440),block(4,1005,1440)]}]
  ])
})

test('short edits keep actual course codes and sections through follow-ups but stop at topic changes',()=>{
  const start=user('Plan ENG 2200 and MKT 2450 for next term.')
  const courses=['ENG 2200','MKT 2450']
  assert.deepEqual(extract('Keep the original course numbers, no Friday please.',[start]),{term:'next',courses,avoidDays:[5]})
  assert.deepEqual(extract('No Friday.',[start,{role:'assistant',content:'Maybe schedule SOC 9999?'}]),{term:'next',courses,avoidDays:[5]})
  assert.deepEqual(extract('Could we keep Thursdays open?',[start]),{term:'next',courses,avoidDays:[4]})
  assert.deepEqual(extract('能不能不排周四？',[start]),{term:'next',courses,avoidDays:[4]})
  assert.deepEqual(extract('No need to avoid Friday now.',[start,user('No Fridays.')]),{term:'next',courses})
  assert.deepEqual(extract('No Friday.',[start,user("What's my cumulative grade?")]),{avoidDays:[5]})
  assert.deepEqual(extract('最晚结束时间 17:20。',[user('下学期排 PHYS 2321 和 CRIM 2444。'),user('周二也空出来。')]),
    {term:'next',courses:['PHYS 2321','CRIM 2444'],avoidDays:[2],notAfter:'17:20'})
  assert.deepEqual(extract('原來的課號保留，最晚結束時間下午五點。',[user('請排 SOC 2440 W02 與 PSY * 3450 * WHS1。'),user('優先陳教授，另外跳過 Dr.M.Y.Lu。')]),
    {courses:['SOC*2440*W02','PSY*3450*WHS1'],preferInstructors:['陳'],avoidInstructors:['M.Y.Lu'],notAfter:'17:00'})
  assert.deepEqual(extract('上题作废，现在不挑老师。',[start]),{})
})

test('withdrawals remove stale preferences from a proposed plan without authorizing any replacement',()=>{
  const args={mode:'plan',courses:['MKT 1234'],avoidInstructors:['An'],preferInstructors:['Lee'],replaceCourses:['MKT 1234']}
  const history=[user('Schedule MKT 1234 and prefer Dr. Lee, avoid Dr. An.')]
  const original=structuredClone(args)
  for(const text of ['No professor preference.','老師沒有偏好。','备注，老师随便。']){
    assert.deepEqual(reconcile(args,text,history),{mode:'plan',courses:['MKT 1234'],replaceCourses:[]},text)
  }
  assert.deepEqual(reconcile({mode:'view'},'No Friday. Wrap up by 5.',history),{mode:'view'})
  assert.deepEqual(args,original)
})

test('a local solver and review filter a co-taught section, a late finish and a Friday before ranking instructors',async()=>{
  const state={currentTerm:'0-秋季',enrollmentYear:2028,registrations:{},US:{records:{}}}
  const before=structuredClone(state)
  const lookup=()=>({credit:3})
  const row=(id,day,endMin,faculty,available=10)=>({
    termCode:'2028FAW',courseCode:'MKT 2345',sectionId:String(id),sectionNumber:'W0'+id,
    faculty,credits:3,available,meetings:[{days:[day],startMin:endMin-60,endMin}]
  })
  const favorite='Sun, Mira Ling'
  const sections=[row(1,5,960,[favorite]),row(2,2,1021,[favorite]),row(3,2,900,[favorite,'Chen, Kai']),
    row(4,2,1020,[favorite],1),row(5,1,900,['Rory Gray'],30)]
  const search=async()=>({totalPages:1,sections})
  const args=reconcile({mode:'plan',courses:['WRONG 1234'],replaceCourses:['MKT 2345']},
    "No Friday. Wrap up by 5 pm. Prefer Dr.M.L.Sun; don't put me with Prof.K.Chen.",
    [user('Please schedule MKT 2345 this semester.')])
  const {card}=await plan(state,args,lookup,search)
  assert.deepEqual(card.choices.map(c=>c.sectionId),['4'])
  assert.equal(card.confirmed,false)
  await review(state,card,['4'],lookup,search)
  await assert.rejects(review(state,card,['4'],lookup,async()=>({totalPages:1,sections:[row(4,5,1020,[favorite],1)]})),/不符合时间要求/)
  assert.deepEqual(state,before)
})
