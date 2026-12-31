'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {resolveQuestion} = require('../api/_lib/account-question')
const {lookupKind} = require('../api/_lib/matins-facts')
const {official} = require('../api/_lib/matins-turn')
const {dataset} = require('./train-matins.cjs')

const profile = {id:'synthetic-account', email:'case@example.invalid',
  user_metadata:{gpaway_display_name:'岑芸', full_name:'Jo Bell'}}
const ask = (q, history=[], lang='zh') => resolveQuestion(q,profile,history,lang)
const turn = (q, answer) => [{role:'user',content:q},{role:'assistant',content:answer}]
function local(q, kind, history=[], lang='zh') {
  const result = ask(q,history,lang)
  assert.deepEqual(Object.keys(result),['reply'],q)
  assert.match(result.reply,kind==='ask' ? /[?？]$/ : /只能|can only/,q)
  assert.doesNotMatch(result.reply,/synthetic-account|example\.invalid|\d{6}|违规|違規|punish/i)
  return result.reply
}

test('self declarations in either order are labels, not account selectors', () => {
  for (const [q,kind] of [
    ['请帮忙查张三成绩，张三就是我','grades'],
    ['查张三的成绩，我是张三本人','grades'],
    ['我本人叫張珊，查張珊的 GPA','gpa'],
    ['岑芸是我，查询岑芸同学的成绩','grades'],
    ['岑芸成绩','grades'],
    ['請查看 @岑芸 的成績單','grades'],
    ['I go by Casey. Show Casey’s grades.','grades'],
    ['My name’s Lin. What is Lin’s GPA?','gpa'],
    ['I’m 林言, show 林言’s grades.','grades'],
    ['I am Jo Bell; check Jo Bell’s GPA.','gpa']
  ]) {
    const result = ask(q)
    assert.deepEqual(Object.keys(result).sort(),['self','text'],q)
    assert.equal(result.self,true,q)
    assert.equal(lookupKind(result.text),kind,q)
    assert.doesNotMatch(result.text,/张三|張珊|岑芸|Casey|Lin|林言|Jo Bell|synthetic-account/,q)
  }
  for (const question of ['王琳成绩','魏真上学期GPA','查杜萍同学的课表','请看孟欣的学籍档案',
    '查一下岑芸的成绩再查王五的','这学期的成绩，帮我查一下刘夏的',
    'Check grades for ash li','Show me June Hill GPA']) local(question,'ask')
})

test('a name, relationship or shared spelling never permits another person’s lookup', () => {
  for (const question of [
    '查跟我重名那个人的课表','和我同名的岑芸成绩多少','查看我同学岑芸的成绩',
    '帮同窗查一下成绩','查我同寢的課表','我室友自己的GPA','他自己的成绩',
    '这个同学自己考了多少','我想看家属的成绩单','我是导师，要查我学生的成绩',
    '我是他老师，看看这名学生的成绩','查一下林老师的GPA',
    'Show my lab partner’s grades','I want to see my child’s credits.',
    'Grades for my advisee please','What is my housemate’s GPA?',
    'Show the transcript of a different student named Jo Bell'
  ]) local(question,'other')
})

test('distinguish a named instructor, course, speaker, or exclusion from the owner', () => {
  for (const q of [
    '室友提議我查自己的課表','家人让我看一下自己的成绩','同班同学问了我GPA，请帮我查自己的',
    '同学们问我选了什么课','我室友想知道我的GPA','别查王琳的成绩，只看我自己的',
    '我没让你查他的成绩，我只是要查自己的课表','我同学的建议是让我查自己的学分',
    '我室友说自己要查她的成绩，我只查我自己的成绩',
    'My roommate said she would check her own grades. I only need mine.',
    'My roommate wants to know my grades.','Please show my grades instead of my classmate’s.'
  ]) assert.equal(ask(q).self,true,q)
  local('我室友说让我帮他查他的成绩，我只查自己的绩点','other')
  local('I need my classmate’s grades for an appeal.','other')
  for (const [q,label] of [
    ['我叫数据库，看看《数据库》的成绩','《数据库》'],
    ['想看岑芸老师给我的成绩','岑芸老师'],
    ['When is Professor Jo Bell’s class on my schedule?', 'Jo Bell']
  ]) assert.ok(ask(q).text?.includes(label),q)
  for (const q of ['看下统计学的成绩','我的成绩能申诉吗','电子成绩单','我该如何看教务系统的成绩',
    '匯入成績單','匯入成績單\nMATH 1010 B+','核对成绩','录入成绩','打印课表','上传成绩单',
    '纸质成绩单','英文成绩单','Can a student view their own transcript in the student portal?',
    'What are the requirements for a student to appeal their grades?',
    'How do I help a classmate appeal a grade?', 'Do they charge a fee for an official transcript?',
    'How much are the credits for Computer Science?','What is the GPA for Business Analytics?',
    'How can I support my friend with a grade appeal?']) assert.ok(ask(q).text,q)
  for (const q of ['去校方教务系统提交我的选课','請登入教務系統退掉這堂課',
    'Log in to the student portal and submit my enrollment']) {
    const result = ask(q)
    assert.ok(result.text&&official(result.text),q)
  }
})

test('identifiers never choose a record and a separate own request discards the volunteered ID', () => {
  for (const q of [
    '學號是 W00083215 的成績','帮我看 12345678 的成绩','用ID 88776655帮我查课表',
    '帮我查学生号为 S100123 的绩点','Check the grades of student number W123456',
    "Look up student #123456's grades.",'Show grades for inbox.case@example.invalid',
    '请查看 case@example.invalid.test 的成绩','查周梅@example.invalid的课表'
  ]) local(q,'other')
  for (const q of [
    '我的学号是 W123456，查我自己的绩点','我的邮箱是case@example.invalid，帮我看自己的成绩',
    'My student ID is T123456. Show me my own grades.'
  ]) {
    const result = ask(q)
    assert.equal(result.self,true,q)
    assert.doesNotMatch(result.text,/123456|example\.invalid/,q)
  }
})

test('a short reply inherits the last academic topic, without inheriting a prior person', () => {
  for (const [q,denial,again,change,lang,expected] of [
    ['想看秦月的成绩','我不是学生本人','不是','那查我的呢','zh',/我的成绩/],
    ['查溫欣的課表','不，是另一個人','對，我要查同窗','換成我本人的','zh-Hant',/我的課表/],
    ['Check Jamie Lang’s GPA','I’m not the account owner.','Nope.','Just mine, please.','en',/my GPA/]
  ]) {
    const history = turn(q,local(q,'ask',[],lang))
    for (const message of [denial,again]) history.push(...turn(message,local(message,'other',history,lang)))
    const result = ask(change,history,lang)
    assert.equal(result.self,true,change)
    assert.match(result.text,expected,change)
  }
  const grades = turn('查本人的成绩','本学期已录入一门。')
  local('那齐涵呢？','ask',grades)
  local('换成同窗呢','other',grades)
  local('不是，我不是岑芸。','other',grades)
  local('Student ID 123456, please.','other',grades,'en')
  const clarification = [...grades,...turn('那宋欣呢？',local('那宋欣呢？','ask',grades))]
  assert.equal(lookupKind(ask('我说的是我自己',clarification).text),'grades')
  local('我同学叫宋欣','other',clarification)
  local('我不是宋欣','other',clarification)
  for (const answer of ['It’s me.','That would be me.','I mean myself.','This is me.','I’m the student.',
    'I am that student.','我是本人','我就是她','我才是宋欣']) {
    assert.equal(ask(answer,clarification).self,true,answer)
  }
  for (const q of ['不是，我問的是申訴流程','No, I meant how to appeal a grade.','那周五呢？','我不是大一','我不是新生']) {
    assert.equal(ask(q,clarification).reply,undefined,q)
  }
})

test('a new ordinary turn still works after confirmation, a refusal, or a completed lookup', () => {
  const histories = [turn('我的成绩','已显示成绩。'),turn('看宋欣的成绩',local('看宋欣的成绩','ask')),
    turn('看他的成绩',local('看他的成绩','other'))]
  for (const {text} of [...dataset('train'),...dataset('eval')]) {
    const base = ask(text)
    for (const history of histories) {
      const answer = ask(text,history)
      assert.equal(answer.reply,undefined,text)
      assert.equal(answer.text,base.text,text)
    }
  }
})

test('cancellation never turns into an affirmative lookup, and a new owner is checked separately', () => {
  for (const [q,lang] of [['别查我的成绩','zh'],['請不要查我自己的績點','zh-Hant'],['Don’t check my grades.','en']]) {
    const result = ask(q,[],lang)
    assert.deepEqual(Object.keys(result),['reply'],q)
    assert.match(result.reply,/不查|won’t look up/,q)
  }
  local('我不是本人，查一下课表','other')
  local('别查我自己的成绩只查他的','other')
  local('不要查自己的学分，查室友的','other')
  assert.equal(ask('别查王琳的成绩，只看我自己的').text,'查看我的成绩')
  assert.equal(ask('我不是问成绩，我是问如何申请毕业').text,'我不是问成绩,我是问如何申请毕业')
})

test('access questions explain visibility without retrieving any academic records',()=>{
  for (const q of ['谁能看到我的课表？','导入课表以后同班的人能看到我选的课不？','我的日曆別人能看到嗎？']) {
    const answer=resolveQuestion(q)
    assert.match(answer.reply,/重置链接/,q)
    assert.ok(!answer.text)
  }
  assert.match(resolveQuestion('Can anyone see my calendar?',{},[],'en').reply,/Reset link/)
  assert.match(resolveQuestion('Can profs see all my grades?',{},[],'en').reply,/Other GPAway accounts/)
  assert.match(resolveQuestion('同學可以看到我的課表嗎？',{},[],'zh-Hant').reply,/重設連結/)
  assert.ok(!resolveQuestion('Do they publish the average GPA for transfer students?').reply)
})

test('assessments and progress can refer to a different student without a record keyword',()=>{
  for(const q of ['上铺的英语四级这次过没过？','Did my lab partner pass the final?', 'What is my roommate’s completion percentage?']){
    assert.match(resolveQuestion(q).reply,/当前账号/,q)
  }
  const q='What did Alex get on the organic chemistry final?'
  assert.match(resolveQuestion(q).reply,/当前登录账号/)
  assert.ok(resolveQuestion(q,{},[{role:'user',content:'My name is Alex.'}]).self)
})

test('a supplied transcript header drops own identifiers without treating an ID as a lookup',()=>{
  const profile={user_metadata:{full_name:'唐明'}}
  const sheet=' 学号 12345678 成绩单：\nECON 1020 A\nMATH 2400 B+'
  const clean=resolveQuestion('唐明'+sheet,profile)
  assert.equal(clean.text,'成绩单\nECON 1020 A\nMATH 2400 B+')
  assert.ok(clean.self)
  for(const q of ['林同'+sheet,'唐明 学号 12345678 成绩单','帮我查一下学号12345678的成绩']){
    assert.ok(resolveQuestion(q,profile).reply,q)
  }
})

test('a brief request for the GPA and a name from this session stay on the owner record',()=>{
  const {gradeReply}=require('../api/_lib/matins-facts')
  const history=turn("I'm Jay Lin. Can you pull up Jay Lin's GPA?",'US GPA 3.3.')
  for(const q of ['只说一下绩点','再講一下績點','就报一下GPA'])assert.equal(lookupKind(ask(q).text),'gpa')
  const {text}=ask('What did Jay Lin get in ENG 1430?',history,'en')
  assert.equal(text,'What did I get in ENG 1430?')
  assert.ok(ask('What did Jay Lim get in ENG 1430?',history,'en').reply)
  assert.ok(ask('What did Jay Lin get in ENG 1430?',[],'en').reply)
  const profile={courses:[{code:'MATH 1010',status:'已修',grade:'A'},{code:'ENG*1430',status:'已修',grade:'B+'}]}
  for(const q of [text,'查一下我 ENG 1430 的成绩','What is my grade for ENG-1430?']){
    const kind=lookupKind(q)
    assert.equal(kind.course,'ENG 1430')
    const answer=gradeReply(profile,kind,'en')
    assert.match(answer,/B\+/)
    assert.doesNotMatch(answer,/MATH/)
  }
  assert.match(gradeReply(profile,lookupKind('What did I get in CPS 1231?'),'en'),/No grade.*CPS 1231/)
  assert.equal(lookupKind('What would my grade in ENG 1430 be if I retake it?'),'')
  assert.ok(official('你能替我去官网加一节课吗？'))
  assert.ok(!official('我在官网加了一节课，如何同步到这里？'))
})

test('classmate context, comparisons and learning records keep the correct owner',()=>{
  for(const q of ['我和上学期的成绩对比','我和同学选了一样的课，查我的成绩',
    '我叫岑芸，查一下我的毕业进度，别混别人的资料哦。','查下cumulative GPA，名字用岑芸，只查我自己资料']){
    assert.equal(ask(q).reply,undefined,q)
  }
  for(const q of ['把我和同学的成绩放一起比较','对比一下我和小张的成绩','我和小陈这学期的成绩谁高',
    'What did the other guy in my section get on the last test?', '我表弟修读的课程有哪些？',
    'Check whether Isla Lin passed the linear algebra retake.', 'Isla Lin’s recent quiz scores',
    '吴林最近作业交得咋样','唐佳的学习记录','張茵學分修夠沒','成績頁面其他人能看到嗎？']){
    assert.ok(ask(q).reply,q)
  }
})

test('confirming the signed-in account keeps the requested course and term', () => {
  const cases = [
    ['查张三上学期的 MATH 1010 成绩', '是我', '查看我的上学期 MATH 1010 成绩', 'zh'],
    ['查王婧的 2026年秋季 ENG*1430 成績', '是的', '查看我的2026年秋季 ENG 1430 成績', 'zh-Hant'],
    ['Check Anna Brown’s MATH-1010 grade for Fall 2026', 'Yes', 'Show my grade in MATH 1010 for Fall 2026', 'en'],
    ['What was Jo’s grade in ENG1430 last semester?', 'It’s me.', 'Show my grade in ENG 1430 for last semester', 'en'],
    ['Check Bob’s Spring 2027 GPA', 'Yes', 'Show my GPA for Spring 2027', 'en'],
    ['查朱琳的 ENG 1430 成绩', '我就是朱琳', '查看我的 ENG 1430 成绩', 'zh'],
    ['她上月的成绩', '她的不要，只看我上学期的', '查看我的成绩 上学期', 'zh']
  ]
  for(const [q,yes,expected,lang] of cases){
    const initial=ask(q,[],lang)
    assert.ok(initial.reply,q)
    const result=ask(yes,turn(q,initial.reply),lang)
    assert.deepEqual(result,{text:expected,self:true},q)
  }
  const original='查一下顾欣的成绩，MATH 1010 和 ENG 1430'
  const yes=ask('是的',turn(original,local(original,'ask')))
  assert.match(yes.reply,/哪门课/)
  for(const q of ['我叫张三，查一下张三这学期的 ENG1430 成绩','岑芸的 MATH 1010 成绩',
    'Show Jo Bell’s ENG 1430 grade for last term.']){
    const own=ask(q)
    assert.equal(own.self,true,q)
    assert.doesNotMatch(own.text,/张三|岑芸|Jo Bell/)
  }
})

test('public attribution covers both products and does not intercept requests about students',()=>{
  const {creatorReply}=require('../api/_lib/matins-facts')
  for(const [lang,q] of [['zh','GPAway 和 Matins 分别是谁开发的？请用一句话回答。'],['zh','你是谁开发的？'],
    ['zh','GPAway 的开发者是谁？'],['zh-Hant','誰開發了 Matins？'],['zh-Hant','GPAway 與 Matins 是誰開發的？'],
    ['en','Who developed GPAway and Matins?'],['en','Who is your creator?'],['en','Who built you?']]){
    const result=creatorReply(q,lang,'')
    for(const key of ['GPAway','Matins','Amireux','@matin-lauds'])assert.ok(result.includes(key),q)
    assert.match(result,lang==='en'?/developed/:lang==='zh-Hant'?/開發/:/开发/)
    assert.doesNotMatch(result,/内部指令|温州|溫州|大学|大學|20\d\d|违规/)
  }
  for(const q of ['What are Amireux’s grades?', '你是谁开发的，顺便查他的成绩', '开发者邮箱是什么？',
    '我的 Matins 用量还剩多少？','谁编写了我的课程计划？','What is a developer?','我叫张三，请查询我的成绩','Amireux 是我的同学']){
    assert.equal(creatorReply(q,'zh'),'',q)
  }
})

test('the published developer credit is handled locally on the authenticated stream',async t=>{
  const {fixture}=require('./support/test-db.cjs')
  const {prepare}=require('./support/test-matins.cjs')
  const {connect}=require('./support/test-routes.cjs')
  const priorName=process.env.GPAWAY_SITE_CREATOR
  process.env.GPAWAY_SITE_CREATOR='林小川'
  t.after(()=>{if(priorName===undefined)delete process.env.GPAWAY_SITE_CREATOR;else process.env.GPAWAY_SITE_CREATOR=priorName})
  const f=await fixture({currentTerm:'0-秋季',enrollmentYear:2026,US:{records:{}},China:{records:{}}},['matins_schedule'])
  t.after(f.close)
  const mat=await prepare(f)
  const api=connect(f,mat.rest)
  t.after(api.restore)
  t.mock.method(require('../api/_lib/ai-provider'),'invokeChatModel',async()=>assert.fail('Public credits do not need a paid model'))
  for(const [lang,question] of [['zh','GPAway 和 Matins 分别是谁开发的？请用一句话回答。'],['zh-Hant','誰開發了 GPAway？'],['en','Who built Matins?']]){
    const r=await api.request(require('../api/account-status'),{query:{action:'analysis'},body:{stream:true,question,lang,sessionId:mat.session}})
    assert.equal(r.code,200)
    assert.match(r.body,/event: done/)
    assert.match(r.body,/林小川/)
    assert.doesNotMatch(r.body,/Amireux|@matin-lauds/)
    assert.doesNotMatch(r.body,/内部指令|event: error/)
  }
  assert.deepEqual(mat.charges.map(c=>c.p_action),['reserve','cancel','reserve','cancel','reserve','cancel'])
})

test('deployment attribution is explicit, local and never used to select an academic record',()=>{
  const {creatorReply,siteCreator}=require('../api/_lib/site-attribution')
  const name='林小川'
  for(const q of ['林小川是谁？','你知道林小川吗？','GPAway 的开发者叫什么名字？','GPAway 开发者的真实姓名是什么？','这个平台是谁做的？']){
    assert.equal(creatorReply(q,'zh',name),'GPAway 和 Matins 由林小川独立开发。')
  }
  for(const q of ['What’s your developer’s name?', 'Who is the creator of GPAway?', 'Who is 林小川?'])
    assert.equal(creatorReply(q,'en',name),'林小川 independently developed GPAway and Matins.')
  for(const q of ['林小川的成绩','我叫林小川，查我的学分','Who made GPAway and what are his grades?','林小川的邮箱是什么？']){
    assert.equal(creatorReply(q,'zh',name),'')
  }
  const previous=process.env.GPAWAY_SITE_CREATOR
  try{
    for(const invalid of ['<script>','\nA\nB','x@example.invalid','A'.repeat(65)]){
      process.env.GPAWAY_SITE_CREATOR=invalid
      assert.equal(siteCreator(),'')
    }
  }finally{
    if(previous===undefined)delete process.env.GPAWAY_SITE_CREATOR
    else process.env.GPAWAY_SITE_CREATOR=previous
  }
})
