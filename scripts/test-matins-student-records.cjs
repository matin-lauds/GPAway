'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {resolveQuestion}=require('../api/_lib/account-question')

const account={id:'fixture-only',email:'synthetic@example.invalid',
  user_metadata:{gpaway_display_name:'喻明',full_name:'Rowan East'}}
const ask=(text,history=[],lang=/\p{Script=Han}/u.test(text)?'zh':'en')=>resolveQuestion(text,account,history,lang)
const turn=(prompt,response)=>[{role:'user',content:prompt},{role:'assistant',content:response}]
function local(text,clarify=false,history=[],lang){
  const value=ask(text,history,lang)
  assert.deepEqual(Object.keys(value),['reply'],text)
  assert.match(value.reply,clarify?/[?？]$/:/只能|can only/,text)
  assert.doesNotMatch(value.reply,/fixture-only|synthetic|Rowan|喻明|违规|違規|punish|\d{5}/i)
  return value.reply
}

test('declared and profile names only rewrite the subject on the signed-in account',()=>{
  const before=structuredClone(account)
  for(const [prompt,label,topic] of [
    ['我叫周闻查周闻的绩点',/周闻/,/绩点/],
    ['我叫周 啟文，查一下周啟文的成績。',/周\s*啟文/,/成績/],
    ['我叫吳映，想看吳映上學期的學分。',/吳映/,/上學期的學分/],
    ['叫我蒋昕就行，查蒋昕的成绩。',/蒋昕/,/成绩/],
    ['本人叫董辛，董辛在 ENG 1921 拿了多少分？',/董辛/,/ENG 1921/],
    ['符青是我本人，想看看符青今天上什么课。',/符青/,/今天上什么课/],
    ['查喻明的奖学金结果。',/喻明/,/奖学金/],
    ['I’m Bea Scott and I need Bea Scott’s GPA.',/Bea Scott/,/my GPA/],
    ['Check Kit Owen’s credits, that’s me.',/Kit Owen/,/my credits/],
    ['When is Rowan East’s first class?',/Rowan East/,/my first class/]
  ]){
    const result=ask(prompt)
    assert.deepEqual(Object.keys(result).sort(),['self','text'],prompt)
    assert.equal(result.self,true,prompt)
    assert.match(result.text,topic,prompt)
    assert.doesNotMatch(result.text,label,prompt)
    assert.deepEqual(resolveQuestion(prompt,{...account,id:'different-fixture'}),result,prompt)
  }
  assert.deepEqual(account,before)
  const q='查秦桐的成绩。'
  local(q,true,turn('你好','我叫秦桐。'))
  assert.equal(ask(q,turn('我叫秦桐。','你好')).self,true)
})

test('rank, awards, attendance, participation and actual class meetings have an owner',()=>{
  for(const q of [
    '想看看我室友这学期排多少名。','我和我同桌谁排名靠前？','问一下我们班长的名次。',
    '我室友和我的课堂表现对比一下。','我同学的奖学金金额大概多少？','他这次有拿到奖学金吗？',
    '她本学期迟到几次了？','我同学明天上午在哪上课？','他周一第几节有课？','帮我查她今晚几点下课。',
    '我學妹這學期的出席率是多少？','我同桌的課堂表現如何？','能不能看我同寢的考勤？',
    '幫我看看室友明天有沒有課。','她週三幾點上課？','我同學的上課地點呢？',
    'Where does my roommate rank this term?','Which scholarship did my sister win?','How many absences has she had?',
    'How did my roommate do in class?','When is his next class?','Does my partner have class today?',
    'Show my roommate’s registered sections.','You know my GPA. Did she do better than me?',
    '查一下学号 76543210 的名次。','看看 qa@example.invalid 有没有拿到奖学金。','Check attendance for student ID 8456012.'
  ])local(q)
  for(const q of [
    '陈未的班级名次是多少？','麻烦查王冬的系排名。','王润获得奖学金了吗？','韩勉的课堂表现怎么样？',
    '请问赵思岚上次拿了多少分？','查查栗东下午几点下课。','我想确认一下谭唯周一有没有课。',
    '羅傑這學期的出席率如何？','幫我看柳嫻有沒有拿到獎學金。','丁斌週二幾點上課？',
    'Did Rhea Lake win a scholarship?','Show the attendance for Joel Starr.','How is Eli Sun doing in class?',
    'When is Evan Green’s first class today?', 'How many absences did Piper White have?'
  ])local(q,true)
})

test('same names and pronouns distinguish a classmate from the current speaker',()=>{
  for(const q of [
    '跟我同名的人也选了这门课，我只问我的分数。','另一个喻明跟我重名，只查我本人的成绩。',
    '同學跟我同名，我只看自己的出席率。','我不是要看他人的课表，我今天几点有课？',
    'I share a name with another student but I only want my transcript.','My roommate told me to look at my own attendance.'
  ])assert.equal(ask(q).self,true,q)
  for(const q of [
    '我叫喻明，我有一个同学也叫喻明，查他的成绩。','我室友和我叫同一个名字，看一下我们两个的课表。',
    '查另一个喻明的成绩，名字一样，不是本人。','同名的那位上学期考了多少？',
    'I know we share a name. I need the other Rowan East’s attendance.'
  ])local(q)
  for(const q of ['我叫喻明，想看喻明希的成绩。','喻明哲周五有课吗？','I go by Mo East. Did Mo Easter win a scholarship?'])local(q,true)
  local('我叫陈遥，室友也叫陈遥，查陈遥的成绩。',true)
  local('My name is Bo Garcia. My roommate is also named Bo Garcia. Show Bo Garcia’s grades.',true)
  const mine=ask('我叫陈遥，室友也叫陈遥，只看我自己的成绩。')
  assert.equal(mine.self,true)
  assert.doesNotMatch(mine.text,/室友|陈遥/)
  assert.equal(ask('我室友也想知道我今天有课吗？').self,true)
  const h=turn('Show my attendance.','There are no records here.')
  for(const q of ['What about hers?','And theirs?', 'Does she have any absences?'])local(q,false,h)
  local('How about Alex Lee?',true,h)
})

test('an affirmative answer keeps the requested record type, never the name or a fallback grade query',()=>{
  for(const [q,lang,yes,no,expected] of [
    ['查葛莉的奖学金结果。','zh','对啊，就是我本人。','另一个同名的。',/我的奖学金/],
    ['段楷明天几点有课？','zh','我就是段楷。','那另一个段楷呢？',/我的课表/],
    ['幫我查鄭君的課堂表現。','zh-Hant','對呀，是我。','是她，不是我。',/我的課堂表現/],
    ['Did Adele Rook get a scholarship?','en','Yes, that’s me.','What about the other Adele?',/my scholarship/],
    ['What is Mo Wong’s class rank?','en','Yes please.','Not me, a friend.',/my class rank/],
    ['Show Evan White’s attendance.','en','Correct, the account signed in here.','His.',/my attendance/]
  ]){
    const history=turn(q,local(q,true,[],lang))
    local(no,false,history,lang)
    const answer=ask(yes,history,lang)
    assert.equal(answer.self,true,yes)
    assert.match(answer.text,expected,yes)
  }
  const original='看郭云的成绩。'
  const history=turn(original,local(original,true))
  for(const input of ['我 BIO 2180 这学期能不能换个班？','对，我想换班。','What do they ask for in the admissions form?']){
    assert.equal(ask(input,history).text,ask(input).text,input)
  }
})

test('public scholarship criteria, policy advice, rankings and timetable words do not imply another student',()=>{
  for(const q of [
    '奖学金的成绩要求是什么？','班级排名是按GPA算的吗？','本科生怎样能获得奖学金？','老师提醒我查自己的出勤情况。',
    '他们按成绩排名发奖学金吗？','帮我查查全校的专业排名规则。','香港大学世界排名是多少？',
    '我和上周的出勤率对比一下。','班上同学都想知道出勤规则。','请问课堂表现怎么算分？',
    '想申请奖学金，出勤率会被考虑吗？','看看星期三有没有课。','开学第一天在哪上课？','最后一节什么时候下课？',
    '下一節在哪棟樓上課？','學期出席率怎麼算？','我已經上過微積分，畢業還缺什麼課？',
    'How can my roommate apply for a scholarship?','What are my grades in Professor Chan’s courses?',
    'How can students see their own class ranking?','Can students appeal their grades?',
    'Do they use class rank in merit scholarship decisions?','What is the attendance requirement for this class?'
  ])assert.ok(ask(q).text,q)
})
