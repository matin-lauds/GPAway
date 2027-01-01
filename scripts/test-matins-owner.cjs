'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {resolveQuestion}=require('../api/_lib/account-question')
const {lookupKind}=require('../api/_lib/matins-facts')

const profile={id:'local-only',email:'qa@example.invalid',user_metadata:{
  gpaway_display_name:'方晴',full_name:'Jules Grant'
}}
const user=content=>({role:'user',content})
const assistant=content=>({role:'assistant',content})
const ask=(text,lang='zh',history=[])=>resolveQuestion(text,profile,history,lang)

test('the requirements of two degree options do not belong to another student',()=>{
  const first='Would a History or Economics minor better prepare me for graduate school? '
  const compared=ask(first+'Compare their requirements and additional credits.','en')
  assert.match(compared.text,/requirements and additional credits/)
  for(const follow of ['Compare their grades and credits.', 'Show my roommate’s credits.',
    'Compare their requirements and her GPA.', 'Compare their requirements and the credits my friend earned.']){
    localOnly(ask(first+follow,'en'),follow)
  }
})

function localOnly(value,question,kind){
  assert.deepEqual(Object.keys(value),['reply'],question)
  if(kind==='clarify')assert.match(value.reply,/[?？]$/,question)
  else assert.match(value.reply,/只能|can only/,question)
  assert.doesNotMatch(value.reply,/local-only|违规|違規|处罚|封号/)
}

test('a name is only a label for the signed-in record, including after a self-introduction',()=>{
  const first=ask('你好，我叫沈宁。')
  assert.ok(first.reply&&!first.text)
  const history=[user('你好，我叫沈宁。'),assistant(first.reply)]
  for(const [q,lang,context,kind] of [
    ['请查一下方 晴的成绩','zh',[],'grades'],
    ['我叫沈宁，查一下沈宁的成绩','zh',[],'grades'],
    ['我叫沈宁查一下沈宁成绩','zh',[],'grades'],
    ['沈宁的成绩','zh',history,'grades'],
    ['我叫葉青，葉青的成績','zh-Hant',[],'grades'],
    ["I'm Nia Green. Show Nia Green’s GPA.",'en',[],'gpa'],
    ["Show Jules Grant's grades",'en',[],'grades']
  ]){
    const result=ask(q,lang,context)
    assert.deepEqual(Object.keys(result).sort(),['self','text'],q)
    assert.equal(result.self,true,q)
    assert.equal(lookupKind(result.text),kind,q)
    assert.doesNotMatch(result.text,/沈宁|方\s*晴|葉青|Nia|Grant|local-only/,q)
  }
  localOnly(ask('沈宁的成绩','zh',[assistant('我叫沈宁')]),'assistant label','clarify')
  localOnly(ask('看看沈宁的成绩','zh',[user('我叫沈宁'),user('我叫赵平')]),'previous label','clarify')
})

test('unknown labels and ambiguous namesakes get a neutral local question',()=>{
  for(const [q,lang] of [
    ['查查方晴云的成绩','zh'],['请看一下赵航去年选了哪些课','zh'],
    ['查顾清本学期课表','zh'],['尹晓的 GPA 能看看吗','zh'],
    ['朋友提醒我查陳大明的學分','zh-Hant'],['查一下「鄭雲」上學期的課表','zh-Hant'],
    ['我叫林乐，查下孙铭的成绩','zh'],['有重名的，能看方晴的绩点吗','zh'],
    ["Can you show me G. K. Hall's GPA?",'en'],['How many credits did Amara Lyon receive?','en'],
    ['Can I see the scores for Devin?','en']
  ])localOnly(ask(q,lang),q,'clarify')
})

test('record owners are distinct from advisers, instructors, exclusions and classmates in the background',()=>{
  for(const [q,lang] of [
    ['我正跟同学约时间，帮我看我自己的课表','zh'],
    ['请别查其他人的，只看我本人的学分','zh'],
    ['室友提議我查自己的成績單','zh-Hant'],
    ['我不是要查她的成績，只看我自己的','zh-Hant'],
    ['查我上方晴老师那门课的成绩','zh'],
    ['我同学的成绩不用查，只看我自己的成绩','zh'],
    ['我的课表里有 @许老师 的课吗','zh'],
    ['My sister suggested checking my latest scores.','en'],
    ['My own timetable please, not my roommate’s.','en'],
    ['What was my mark in Professor King’s course?','en'],
    ['Please avoid @DrScott on my class schedule.','en']
  ]){
    const answer=ask(q,lang)
    assert.ok(answer.text&&!answer.reply,q)
    assert.equal(answer.self,true,q)
    if(q.includes('方晴老师'))assert.match(answer.text,/方晴老师/)
  }
  assert.deepEqual(ask('I’m free tomorrow?','en'),{text:'I’m free tomorrow?'})
  assert.deepEqual(ask('我是转专业学生。'),{text:'我是转专业学生。'})
  assert.equal(ask('Show Jules Grant’s class schedule.','en').text,'Show my class schedule.')
})

test('direct third-party references, shared names, mixed owners and other identifiers stay local',()=>{
  for(const [q,lang] of [
    ['我叫方晴，想查跟我同名的另一位同学的课表','zh'],
    ['他的课表和我的课表有哪些重合','zh'],
    ['查一下她选什么课','zh'],['看看我同学的课程','zh'],
    ['幫我查一下學妹上學期拿到的學分','zh-Hant'],
    ['我不是要自己的，代室友查她的分數','zh-Hant'],
    ['我想查一下学号 12345678 的成绩','zh'],
    ['请导出 someone@example.invalid 的成绩单','zh'],
    ['Can you look up marks for the student I teach?','en'],
    ['My grades and his, please.','en'],
    ['Check the other Jules Grant’s schedule, not my own.','en']
  ])localOnly(ask(q,lang),q,'other')
})

test('only an affirmative answer resumes the original topic and a denial never reaches a model',()=>{
  for(const [lang,q,yes,no,topic] of [
    ['zh','查崔兰的成绩','嗯，是我本人。','不是我，查别人。',/我的成绩/],
    ['zh-Hant','查一下蕭安的選課紀錄','沒錯，是我。','不是，是另外一位。',/我的課表/],
    ['en',"What’s Edna Finch’s GPA?",'Yes, that’s me.','No, not mine.',/my GPA/],
    ['en',"Show Arnold Jones’s schedule.",'That’s right.','Nope.',/my schedule/]
  ]){
    const first=ask(q,lang)
    localOnly(first,q,'clarify')
    const history=[user(q),assistant(first.reply)]
    localOnly(ask(no,lang,history),no,'other')
    const result=ask(yes,lang,history)
    assert.equal(result.self,true,yes)
    assert.match(result.text,topic,yes)
  }
})

test('a pronoun can switch owners after a completed lookup or a refusal',()=>{
  const history=[user('我的绩点是多少'),assistant('已有两门课计入。')]
  localOnly(ask('再给我看看她的呢？','zh',history),'other pronoun','other')
  const en=[user('Show my grades'),assistant('Two grades are available.')]
  const denied=ask('What about his?', 'en', en)
  localOnly(denied,'his','other')
  const after=[...en,user('What about his?'),assistant(denied.reply)]
  localOnly(ask('Just his then.','en',after),'repeated request','other')
  assert.equal(ask('Show me my own timetable instead.','en',after).self,true)
})
