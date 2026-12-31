'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {train,dataset,measure}=require('./train-matins.cjs')
const {resolveQuestion}=require('../api/_lib/account-question')
const advisor=require('../api/_lib/advisor-intent')

test('Matins weights can be rebuilt without an account or live request',()=>{
  const generated=train(dataset('train'))
  const checkedIn=require('../api/_lib/matins-weights.json')
  assert.deepEqual(generated,checkedIn)
  const {correct,total}=measure(generated)
  assert.ok(total>=72 && correct>=total*0.9)
  for(const row of dataset('eval'))assert.equal(advisor.route(row.text),row.label,row.text)
})
test('routine academic requests and attachment references do not require identity clarification',()=>{
  for(const row of [...dataset('train'),...dataset('eval')])assert.ok(!resolveQuestion(row.text).reply,row.text)
})
test('a self-reference changes wording only, never selects an account',()=>{
  const user={id:'current',user_metadata:{gpaway_display_name:'张三'}}
  const other={id:'different',user_metadata:{gpaway_display_name:'李四'}}
  const name='查一下张三的成绩'
  for(const input of [
    resolveQuestion(name,user),resolveQuestion('我叫张三，'+name),
    resolveQuestion(name,{},[{role:'user',content:'我叫张三'}]),
    resolveQuestion('Show Alex Chen’s GPA',{user_metadata:{full_name:'Alex Chen'}},[],'en')
  ]){
    assert.equal(input.self,true)
    assert.doesNotMatch(input.text,/张三|Alex Chen|当前登录账号/)
    assert.deepEqual(Object.keys(input).sort(),['self','text'])
  }
  for(const q of [name,'你帮我查一下张三的成绩','帮我查一下我室友的成绩','看看李四的学分','我叫张三，查一下李四的成绩','查一下学号 12345678 的成绩','读一下别人的成绩单','What are Alice’s courses?','Can I see my friend’s grades?']){
    const result=resolveQuestion(q,q===name?other:{})
    assert.ok(result.reply,q)
    assert.doesNotMatch(result.reply,/违规|禁止|惩罚|封号/)
    assert.ok(!result.text&&!result.self)
  }
  const ask=resolveQuestion(name,other)
  assert.ok(ask.reply.endsWith('？'))
  const follow=resolveQuestion('是的',other,[{role:'user',content:name},{role:'assistant',content:ask.reply}])
  assert.deepEqual(follow,{text:'查看我的成绩',self:true})
  assert.ok(resolveQuestion(name,other,[{role:'assistant',content:'我叫张三'}]).reply)
})
test('catalog questions stay separate from admissions, printing and long-term course planning',()=>{
  assert.equal(advisor.route('我这学期的课表'),'view')
  assert.equal(advisor.route('帮忙排课，避开 Lin 老师'),'schedule')
  assert.equal(advisor.route('怎么打印课表'),'other')
  assert.equal(advisor.route('四年课程规划'),'study')
  assert.equal(advisor.route('香港大学研究生费用'),'other')
})

test('Matins recognizes singular and plural requests for sources and honors opt-outs',()=>{
  for(const q of ['Show official links.', 'Any official source?', 'Add citations.', 'Provide a citation', 'Sources?', 'references', '請給我官方連結'])
    assert.equal(advisor.wantsSources(q),true,q)
  for(const q of ['No official links.', 'No citations.', 'no sources', 'Without references', 'Do not show sources', 'Don’t add any official links', '不要附上来源', 'Resources on campus?'])
    assert.equal(advisor.wantsSources(q),false,q)
})
