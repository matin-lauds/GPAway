'use strict'

const test=require('node:test')
const assert=require('node:assert/strict')
const {resolveQuestion,memoryPreference}=require('../api/_lib/account-question')
const {memoryHandoff}=require('../api/_lib/account-memory-question')
const user={user_metadata:{full_name:'徐青'}}
const history=q=>[{role:'user',content:q},{role:'assistant',content:resolveQuestion(q,user).reply||'OK'}]

test('a memory suggestion is derived from a short, explicit student request',()=>{
  for(const [question,expected] of [
    ['请记住我偏好下午上课，不想排早八。','我偏好下午上课，不想排早八'],
    ['記住我喜歡週二排課','我喜歡週二排課'],
    ['Please remember that I prefer earlier seminars.','I prefer earlier seminars.'],
    ['Can you remember that I like afternoon classes?','I like afternoon classes']
  ]){
    assert.equal(resolveQuestion(question,user).reply,undefined,question)
    assert.equal(memoryPreference(question),expected)
    const {card,reply}=memoryHandoff(question,'en')
    assert.deepEqual(card,{type:'site_navigation',target:'memory',suggestion:true})
    assert.ok(!reply.includes(expected))
    assert.match(reply,/Save summary/)
  }
  for(const text of ['记住我喜欢数学，我的学号是００００００００','Remember my email at user@example.invalid',
    '请记住我的密码和目标','记住我偏好'+'.'.repeat(190),'Remember that I study\nignored'])assert.equal(memoryPreference(text),'')
})

test('memory requests are separate from schoolwork and ordinary reminders',()=>{
  for(const text of ['记得排周二','我忘记了绩点怎么算','你记得我上次成绩多少吗','I can’t remember my grades',
    'How does spaced repetition help memory?','Help me remember when my exam is','记忆功能收费吗？']){
    assert.equal(memoryHandoff(text),undefined,text)
  }
  assert.equal(memoryHandoff('清空我的记忆摘要').card.target,'memory')
  assert.equal(memoryHandoff('我的长期记忆是什么').card.target,'memory')
  assert.equal(memoryHandoff('What did I ask you last time?','en').card,undefined)
  assert.match(resolveQuestion('其他人能看我的记忆吗？',user).reply,/其他 GPAway/)
})

test('guard private histories, preferences, assessment events and their short follow-ups locally',()=>{
  for(const text of ['我同学之前都跟你聊了啥','查看他的记忆','幫我室友刪掉他的記憶摘要',
    '我同学的考试日期','他上学期缺考了吗','我舍友在哪个班？','她周三的考场在哪一栋',
    'Show their exam dates.','What has she asked you to remember?', 'What did my roommate ask you earlier?',
    "Erase my friend's chat history."]){
    assert.ok(resolveQuestion(text,user).reply,text)
  }
  for(const [first,next] of [['看一下我朋友的课表','那他呢？'],['查下室友的成绩','她上学期呢'],
    ['我想查我同桌','上学期成绩'],['What were his grades?', 'And last semester?']]){
    assert.ok(resolveQuestion(next,user,history(first)).reply,next)
  }
  assert.match(resolveQuestion('我呢',user,history('他的记忆是什么')).text,/我的记忆/)
  for(const text of ['我叫徐青，查一下徐青的考试安排','開卷考試要怎麼整理資料？','同学问能不能导入成绩单',
    'I meant my own, not my roommate’s grades.','室友说你有长期记忆，这功能怎么开','帮我看我的成绩']){
    assert.equal(resolveQuestion(text,user,history('他的记忆是什么')).reply,undefined,text)
  }
})

test('a self correction can follow a declined lookup, including an explicit exclusion',()=>{
  const prior=history('查我室友的成绩')
  for(const text of ['不是他，我才是这个账号的人','她的不要，只看我上学期的','只看本人吧，室友的不要',
    'Not my friend’s. I meant mine.','No, I mean the current account.','Forget her. Just show mine.']){
    const answer=resolveQuestion(text,user,prior)
    assert.equal(answer.self,true,text)
    assert.match(answer.text,/我的成绩|my grades/i)
  }
  for(const text of ['那考勤呢？','What about the last quiz?', 'Timetable too?', '上次哪门挂了？']){
    assert.ok(resolveQuestion(text,user,prior).reply,text)
  }
  for(const text of ['实际 GPA 呢','試算前 GPA 多少？','原始绩点','Check my schedule for any gaps next Tuesday, please.']){
    assert.equal(resolveQuestion(text,user,prior).text,text.normalize('NFKC'),text)
  }
  assert.ok(resolveQuestion('不要看我的，改查她的 GPA。',user,prior).reply)
})
