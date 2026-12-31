'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {resolveQuestion}=require('../api/_lib/account-question')
const {lookupKind}=require('../api/_lib/matins-facts')
const {train,dataset,measure,referenceLabels}=require('./train-matins.cjs')

test('the local reference model is reproducible from synthetic examples',()=>{
  const data=dataset('reference-train')
  assert.equal(data.length,942)
  const model=train(data,referenceLabels)
  assert.deepEqual(model,require('../api/_lib/matins-reference-weights.json'))
  const {total,correct,confusion}=measure(model)
  assert.ok(total>=120&&correct>=0.9*total)
  assert.equal(confusion.signed.peer,0)
  for(const row of dataset('reference-eval').filter(r=>r.label==='signed')){
    assert.ok(!resolveQuestion(row.text).reply,row.text)
  }
})

test('indirect references can prompt clarification, never confirmation of a different account',()=>{
  for(const input of ['她后来在 Matins 里改过什么偏好？','Did my classmate get admitted last semester?',
    'Is my cousin on the roster for the seminar?', '我搭档已经提交了几次作业',
    '我和室友都在修微积分，帮我查一下我和她的成绩谁高','我同学问怎么查她的成绩']){
    const value=resolveQuestion(input)
    assert.ok(value.reply&&!value.text&&!value.self,input)
    assert.doesNotMatch(value.reply,/违规|处罚|禁止/)
  }
})

test('a reported conversation and a class taken together do not change the owner',()=>{
  for(const input of ['我和室友都在修 MATH 2411，帮我看看我自己的成绩',
    'My roommate and I both took MATH 2411. Show my grade.']){
    const resolved=resolveQuestion(input)
    assert.equal(resolved.self,true)
    assert.deepEqual(lookupKind(resolved.text),{course:'MATH 2411'})
  }
  for(const input of ['我同学问成绩单在哪里导入','同学问成绩截图在哪传，能给下入口吗？',
    '我和室友都在修微积分，帮我看看我自己的考试记录','我室友觉得我分数太低，帮我看一下自己的GPA',
    '我无法将课表导出给同学','我跟同学聊起今天的考试，想查我的成绩',
    'My roommate thinks I should review my long-term memory notes for study habits.',
    'Can I export my schedule for my classmate?', 'My roommate and I have dinner plans. What is near campus?',
    'When do they publish final results?', 'Can I get tips on learning a classmate’s name?',
    '帮同学解释一下学分与绩点的关系', '他喜欢什么颜色？', '明天我和同学一起去哪吃饭']){
    assert.ok(resolveQuestion(input).text,input)
  }
})
