'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const advisor=require('../api/_lib/advisor-intent')
const {extract,reconcile}=require('../api/_lib/matins-constraints')
const {lookupKind,gradeReply}=require('../api/_lib/matins-facts')
const {resolveQuestion}=require('../api/_lib/account-question')
const {prepare}=require('../api/_lib/transcript')

test('a short request is resolved only against the signed-in profile',()=>{
  const ctx={user_metadata:{full_name:'任明'}}
  assert.equal(lookupKind(resolveQuestion('查一下任明的成绩',ctx).text),'grades')
  assert.equal(lookupKind("What's my GPA?"),'gpa')
  for(const q of ['我的春季成绩','对比我的成绩','My MATH 1010 grade','如何提高我的GPA'])assert.equal(lookupKind(q),'')
  const data={usSummary:{gpa:3.3},cnSummary:null,courses:[
    {status:'已修',code:'ENG 1430',grade:'B+',term:'Fall 2026'},
    {status:'在修',code:'MATH 1010',grade:null,term:'Spring 2027'}]}
  assert.equal(gradeReply(data,'grades','en'),'ENG 1430 · **B+** · Fall 2026')
  assert.equal(gradeReply(data,'gpa','en'),'US GPA **3.30**.')
  for(const q of ['查我表妹的课表','我們同名，查另一個任明的成績','Can I see my brother’s timetable?']){
    const value=resolveQuestion(q,ctx)
    assert.ok(value.reply && !value.text,q)
    assert.doesNotMatch(value.reply,/违规|处罚|封号|警告/)
  }
  for(const q of ['室友说让我看自己的绩点','My friend told me to look at my own grades','我只看本人的成绩']){
    assert.ok(!resolveQuestion(q,ctx).reply,q)
  }
})
test('a request for analysis or help does not start a transcript import',async()=>{
  for(const question of ['这张成绩单只要分析一下，不要写进系统','這是示範成績，幫我解釋 P','成绩上传为什么会报错','Did my upload go through?',"Don’t add these grades to my account, compare them instead."]){
    for(const files of [[],[{text:'ENG 1430 B+'}]]){
      const value=await prepare({question,att:{files,images:[]},tier:'pro',lang:'zh',lookup:()=>true})
      assert.equal(value,null,question)
    }
  }
})
test('continuations keep the academic topic private and never authorize a school write',()=>{
  const previous=[{role:'user',content:'查看我的成绩'},{role:'assistant',content:'上学期 B。'}]
  assert.equal(advisor.route('上上学期呢',previous),'grades')
  assert.ok(advisor.privateTurn('上上学期呢',previous))
  assert.equal(advisor.route('请介绍香港大学',previous),'other')
  for(const q of ['替我去学校教务系统提交选课','Please enroll me through the university portal']){
    assert.equal(advisor.official(q),true)
    assert.equal(advisor.allowTool('plan_keanwise_schedule',q),false)
  }
  assert.equal(advisor.official('在 GPAway 的 KeanWISE 帮我排课'),false)
  for(const q of ["Don't change my timetable, just check my classes.",'不用调整，只列当前课程','只想核对我的课表']){
    assert.ok(advisor.readOnly(q),q)
    assert.equal(advisor.route(q),'view',q)
  }
})
test('teacher names, day exclusions and exact sections survive tool arguments',()=>{
  const req='春季2027 下学期给我排 MATH*1010*W02 和 CPS 1032，避雷周老师和张教授，优先李老师，周二、周四不排，10:30–18:10'
  const args=reconcile({mode:'plan',term:'current',courses:['OTHER 1345'],avoidInstructors:['Nobody']},req)
  assert.deepEqual(args,{
    mode:'plan',term:'2027SPW',courses:['MATH*1010*W02','CPS 1032'],
    avoidInstructors:['周','张'],preferInstructors:['李'],avoidDays:[2,4],notBefore:'10:30',notAfter:'18:10'
  })
  assert.deepEqual(extract('Keep Friday afternoons free and avoid Professor Sun'),{avoidInstructors:['Sun'],blockedTimes:[{day:5,start:720,end:1080}]})
  assert.deepEqual(extract('No 8am classes or Fridays'),{notBefore:'09:00',avoidDays:[5]})
  assert.deepEqual(extract('no classes before 10:30 or after 5 pm'),{notBefore:'10:30',notAfter:'17:00'})
  assert.deepEqual(extract('避开周三下午和周五，周二上午十点前不要排课'),{
    avoidDays:[5],blockedTimes:[{day:3,start:720,end:1080},{day:2,start:0,end:600}]
  })
  const follow=extract('再空出周二',[{role:'user',content:'下学期给我排课 MATH 1010，避开 Smith 教授，上午九点半之后再上课'}])
  assert.deepEqual(follow,{term:'next',courses:['MATH 1010'],avoidInstructors:['Smith'],notBefore:'09:30',avoidDays:[2]})
})

test('schedule refinements keep previous restrictions without cancelling the entire draft',()=>{
  const q='帮我排下学期的课，如果都是 Garcia 老师就跳过，不要动已经安排的。'
  const previous=[{role:'user',content:q}]
  assert.equal(advisor.route(q),'schedule')
  assert.equal(advisor.readOnly(q),false)
  assert.deepEqual(extract(q),{term:'next',avoidInstructors:['Garcia']})
  for(const change of ['周三晚上有实验，别排课','下午一点半前别排课，我想午休。','No classes on Monday mornings.']){
    assert.equal(advisor.route(change,previous),'schedule',change)
    assert.equal(advisor.readOnly(change),false,change)
  }
  assert.deepEqual(extract('周三晚上有实验，别排课').blockedTimes,[{day:3,start:1080,end:1440}])
  assert.equal(extract('下午一点半前别排课，我想午休。').notBefore,'13:30')
  for(const view of ['求证下原换班有没有生效','看看已选课的地点','Do not schedule any classes for me.']){
    assert.equal(advisor.readOnly(view),true,view)
    assert.equal(advisor.route(view,previous),'view',view)
  }
})
test('short credit and grade questions draw on the matching account record',()=>{
  const facts=require('../api/_lib/matins-facts')
  const {handoff}=require('../api/_lib/matins-navigation')
  assert.equal(lookupKind('幫我看我的成績'),'grades')
  assert.equal(lookupKind('What about just the GPA?'),'gpa')
  assert.equal(lookupKind('那我现在 GPA 呢？'),'gpa')
  for(const q of ['下学期我能修多少学分？','GPAway 本學期還能選幾學分？','How many credits can I take next semester?']){
    assert.ok(facts.creditQuestion(q),q)
  }
  for(const q of ['本学期 MATH 1010 多少学分？','本学期这门课多少学分？','How many credits does my class count for this semester?','本學期的課程平均幾學分？','下学期还差多少学分毕业？','学分怎么算绩点？','How many credits to graduate next semester?']){
    assert.equal(facts.creditQuestion(q),false,q)
  }
  assert.equal(handoff('怎么暂停上学期的订阅？').card.target,'subscription')
  assert.equal(handoff('我要订阅学期档'),null)
  const spec={grade:'A',credits:3}
  assert.deepEqual(facts.singleProjection('如果接下去一门三学分课拿 A，我的美方 GPA 是多少？'),spec)
  assert.deepEqual(facts.singleProjection('What would my GPA be if I got an A in a 3-credit course?'),spec)
  assert.deepEqual(facts.singleProjection('如果再拿一门 3 学分的 A，美方 GPA 会是多少？'),spec)
  assert.equal(facts.singleProjection('如果重修 3 学分的课拿 A，GPA 是多少？'),undefined)
  assert.equal(facts.singleProjection('如果两门 3 学分的课拿 A，GPA 有多少？'),undefined)
  for(const q of ['如果再修 3 学分拿 A 或 B，我的 GPA 是多少？','如果兩門 3 學分的課拿 A，我的 GPA 是？','如果再拿十三学分的 A，GPA 呢？','What would my GPA be if I got an A or B in a 3-credit course?']){
    assert.equal(facts.singleProjection(q),undefined,q)
  }
  assert.equal(facts.missingScenario('预测一下加一门课的 GPA',{}),true)
  assert.equal(facts.missingScenario('帮我试算 GPA',{targetGpa:3.0}),false)
  assert.equal(facts.missingScenario('What is my cumulative GPA?',{}),false)
  assert.match(facts.incompleteGpa({reason:'missing_grade'},'zh'),/分值/)
  assert.match(facts.projectionReply({comparisons:[{projectedGpa:3.533}]},spec,'zh'),/3\.53/)
  assert.match(facts.projectionReply({reason:'missing_grade',grade:'A'},spec,'zh'),/没有 A 的换算值/)
  const result={type:'gpa_analysis',system:'US',comparisons:[{label:'A',extraCredits:3,projectedGpa:3.53}]}
  const retry=structuredClone(result)
  retry.comparisons[0].label='New name'
  assert.ok(facts.sameCard(result,retry))
  retry.comparisons[0].extraCredits=4
  assert.ok(!facts.sameCard(result,retry))
})
test('partial provider markup is never displayed, stored in the visible history or treated as a tool call',()=>{
  const {cleanReply,replyStream}=require('../api/_lib/ai-reply')
  for(const tag of ['<｜DSML｜ calls>','<|DSML|invoke name="example">','<tool_call>','<function_call>']){
    const text='保留原课表。\n'+tag+'\n<parameter name="example">do not display</parameter>'
    assert.equal(cleanReply(text),'保留原课表。')
    let result=''
    const stream=replyStream('',piece=>result+=piece)
    for(const ch of text)stream.push(ch)
    stream.finish()
    assert.equal(result.trim(),'保留原课表。')
  }
  assert.equal(cleanReply('x < y, x > 0'),'x < y, x > 0')
})

test('schedule as an imperative proposes sections while a possessive schedule remains read-only',()=>{
  const {extract}=require('../api/_lib/matins-constraints')
  const q='Please schedule MATH 1010 and CPS 1032 this semester, avoiding Garcia.'
  assert.equal(advisor.route(q),'schedule')
  assert.deepEqual(extract(q),{term:'current',courses:['MATH 1010','CPS 1032'],avoidInstructors:['Garcia']})
  assert.deepEqual(extract('Schedule MATH 1010 next term avoiding Fridays').avoidDays,[5])
  for(const view of ['What is my schedule this semester?','Please show my schedule for MATH 1010.',"Don't schedule CPS 1032. Just show me the current timetable."]){
    assert.equal(advisor.route(view),'view',view)
  }
})

test('where-to-upload requests show the correct controls before any file is attached',async()=>{
  for(const [tier,expected] of [['free',/每行粘贴/],['plus',/“＋”/],['pro',/文档/]]){
    const att={images:[],files:[]}
    const reply=await prepare({question:'同学问成绩截图在哪传，能给下入口吗？',att,tier,allowImages:true,lang:'zh'})
    assert.match(reply.reply,expected)
    assert.equal(reply.card,undefined)
    assert.equal(await prepare({question:'成绩单在哪传？先别导入，帮我检查文件',att,tier,allowImages:true,lang:'zh'}),null)
  }
})
