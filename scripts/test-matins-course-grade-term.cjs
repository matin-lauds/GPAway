'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {lookupKind,gradeReply,singleProjection}=require('../api/_lib/matins-facts')
const {resolveQuestion}=require('../api/_lib/account-question')
const {fixture}=require('./support/test-db.cjs')
const {prepare}=require('./support/test-matins.cjs')
const {connect}=require('./support/test-routes.cjs')

const history=(q,reply)=>[{role:'user',content:q},{role:'assistant',content:reply}]

test('single-course lookups keep the selected semester in Chinese and English',()=>{
  for(const [q,term] of [
    ['查看我的上学期 ENG 1430 成绩','last'],
    ['我上学期 ENG 1430 考了多少分？','last'],
    ['查看我的2026年秋季 ENG 1430 成績','2026秋季'],
    ['請幫我查一下 ENG*1430 這學期的成績','current'],
    ['我上學期的 ENG 1430 成績是幾分？','last'],
    ['Show my grade in ENG 1430 for last semester','last'],
    ['What was my ENG-1430 grade in Spring 2027?','2027春季'],
    ['What was my grade in last semester’s ENG 1430?','last'],
    ['Can you show me my grade in ENG 1430 from last term?','last'],
    ['Please check my ENG 1430 grade for Fall 2026.','2026秋季'],
    ['What grade did I get in ENG 1430 this term?','current'],
    ['Show my grade in ENG 1430 for Fall 2026','2026秋季']
  ]){
    assert.deepEqual(lookupKind(q),{course:'ENG 1430',term},q)
    assert.equal(singleProjection(q),undefined,q)
  }
  assert.deepEqual(lookupKind('Show my grade in MATH 1010 for Fall 2026'),{course:'MATH 1010',term:'2026秋季'})
  assert.deepEqual(lookupKind('查看我的 ENG 1430 成績'),{course:'ENG 1430'})
  assert.equal(lookupKind('Show my grade in Fall 2026').mode,'grades')
})

test('only a preceding student lookup or resolved confirmation supplies the course',()=>{
  const q='查王婧的 2026年秋季 ENG*1430 成績'
  const asked=history(q,resolveQuestion(q,{},[],'zh-Hant').reply)
  const assistant='MATH 1010 · **A** · Fall 2026'
  const follow='那這學期呢？'
  const confirmed=[...asked,...history('是的',assistant)]
  assert.deepEqual(lookupKind(follow,confirmed),{course:'ENG 1430',term:'current'})
  assert.deepEqual(lookupKind(follow,history('我叫张三，查一下张三上学期的 ENG1430 成绩',assistant)),{course:'ENG 1430',term:'current'})
  assert.deepEqual(lookupKind('What about last term?',[...confirmed,...history(follow,assistant)]),{course:'ENG 1430',term:'last'})
  for(const prior of [
    [],asked,[...asked,...history('不是我',assistant)],
    [...confirmed,...history('我想换专业',assistant)],
    history('What would my GPA be if I got an A in ENG 1430?',assistant),
    history('Show my friend’s ENG 1430 grade for Fall 2026',assistant),
    history('你好',assistant),[{role:'assistant',content:'查看我的 ENG 1430 成绩'}]
  ])assert.equal(lookupKind(follow,prior),'')
  for(const other of ['上学期和本学期 ENG1430 成绩对比','如果下学期重修 ENG 1430 拿 A 呢？',
    '查看这学期 ENG 1430 和 MATH 1010 成绩','Change my ENG 1430 grade for Fall 2026 to A'])
    assert.equal(lookupKind(other,confirmed),'',other)
})

test('missing, in-progress and planned attempts never fall back to a prior result',()=>{
  const courses=[
    {code:'ENG*1430',term:'Fall 2026',grade:'A',status:'已修'},
    {code:'MATH 1010',term:'Spring 2027',grade:'B',status:'已修'},
    {code:'ENG-1430',term:'Spring 2027',grade:null,status:'在修'},
    {code:'ENG 1430',term:'Fall 2027',grade:null,status:'计划'}
  ]
  for(const [gradeTerm,status] of [['Spring 2027',/awaiting/],['Fall 2027',/Planned/],['Spring 2028',/No grade/],[undefined,/couldn’t match/]]){
    const kind=lookupKind('Show my grade in ENG 1430 for '+(gradeTerm||'Fall 2099'))
    const answer=gradeReply({gradeTerm,courses},kind,'en')
    assert.match(answer,status)
    assert.doesNotMatch(answer,/MATH|Fall 2026|\*\*/)
  }
})

test('a confirmed retake lookup reads only the requested attempt from the signed-in account',async t=>{
  const state={
    version:1,currentTerm:'0-春季',enrollmentYear:2026,major:'finance',
    US:{rules:require('../api/_lib/study-public.json').grades.US,records:{
      'ENG 1430':{status:2,grade:'F',credit:1,requirement:'',notes:'',confirmed:true,visits:0,minutes:0,
        retakes:[{term:'0-春季',grade:'B+',credit:0}]}
    }},
    China:{rules:'',records:{}},registrations:{'0-秋季':['ENG 1430'],'0-春季':['ENG 1430','MATH 1010']}
  }
  const f=await fixture(state,['matins_schedule'])
  t.after(f.close)
  const matins=await prepare(f)
  const api=connect(f,matins.rest)
  t.after(api.restore)
  const model=t.mock.method(require('../api/_lib/ai-provider'),'invokeChatModel',async()=>assert.fail('Unexpected model request'))
  const account=require('../api/account-status')
  async function turn(question,lang='zh'){
    const res=await api.request(account,{query:{action:'analysis'},body:{stream:true,question,lang,sessionId:matins.session}})
    assert.equal(model.mock.callCount(),0,question)
    assert.equal(res.code,200,question)
    const events=res.body.trim().split('\n\n')
    assert.match(events.at(-1),/^event: done/,question)
    const data=events.map(d=>JSON.parse(d.split('\ndata: ')[1]))
    assert.deepEqual(data.at(-1).cards,[])
    return data.map(d=>d.text).join('')
  }
  assert.match(await turn('查张三上学期的 ENG 1430 成绩'),/当前登录账号/)
  assert.equal(await turn('是我'),'ENG 1430 · **F** · 2026 年秋季')
  assert.equal(await turn('那这学期呢？'),'ENG 1430 · **B+** · 2027 年春季')
  assert.match(await turn('What was Jo’s grade in ENG1430 last semester?','en'),/signed-in account/)
  assert.equal(await turn('It’s me.','en'),'ENG 1430 · **F** · Fall 2026')
  assert.equal(await turn('What about this semester?','en'),'ENG 1430 · **B+** · Spring 2027')
  assert.match(await turn('Show my grade in MATH 1010 for Fall 2026','en'),/^Fall 2026 · MATH 1010 · No grade/)
  assert.match(await turn('How about this term?','en'),/^Spring 2027 · MATH 1010 · In progress/)
  assert.equal(await turn('查看我的 ENG 1430 成績','zh-Hant'),'- ENG 1430 · **F** · 2026 年秋季\n- ENG 1430 · **B+** · 2027 年春季')
  assert.equal(await turn('那上學期呢？','zh-Hant'),'ENG 1430 · **F** · 2026 年秋季')
  assert.deepEqual((await f.db.query('select state,revision from gpaway_account_state where user_id=$1',[f.uid])).rows,[{state,revision:1}])
  // Simulate a separate grade correction between turns in this fixture only.
  const updated=structuredClone(state)
  updated.US.records['ENG 1430'].retakes[0].grade='C'
  await f.db.query('update gpaway_account_state set state=$1,revision=2 where user_id=$2',[JSON.stringify(updated),f.uid])
  assert.equal(await turn('那這學期呢？','zh-Hant'),'ENG 1430 · **C** · 2027 年春季')
  assert.deepEqual((await f.db.query('select state,revision from gpaway_account_state where user_id=$1',[f.uid])).rows,[{state:updated,revision:2}])
  assert.ok(matins.charges.every(c=>['reserve','cancel'].includes(c.p_action)))
})
