'use strict'
const {test,mock,after}=require('node:test')
const assert=require('node:assert/strict')
const {grades}=require('../api/_lib/study-public.json')
const dashboard=require('../api/_lib/dashboard.cjs')
let state
let readFailed=false
mock.method(require('../api/_lib/supabase'),'supabaseRest',async()=>({
  ok:!readFailed,json:async()=>state?[{state,revision:1}]:[]
}))
after(()=>mock.restoreAll())
const {executeTool}=require('../api/_lib/ai-tools')

const record=grade=>({status:2,grade,credit:0,confirmed:true,visits:0,minutes:0,requirement:'',notes:''})
function student(rules='B+ | 3.3 | 是',existing=true){
  const ids=existing?['ACCT 2200','ACCT 2210']:[]
  return {version:1,major:'finance',currentTerm:'0-秋季',registrations:{'0-秋季':ids},
    US:{rules,records:Object.fromEntries(ids.map(id=>[id,record('B+')]))},
    China:{rules:grades.China,records:{}}}
}
const course=(grade,credits=3)=>({grade,credits})
const plan=(...courses)=>({scenarios:[{courses}]})
const forecast=(args,question='再拿一门 3 学分的 A 美方 GPA 是多少')=>
  executeTool('calculate_gpa_scenarios',args,{auth:{env:{},user:{id:'fixture'}},question})
async function unavailable(args,reason,grade,question){
  const response=await forecast(args,question)
  assert.ok(response.result.error)
  assert.deepEqual(response,{result:{error:response.result.error,code:'gpa_unavailable',reason,...(grade?{grade}:{})},
    card:null,sources:[]})
  return response.result
}

test('只有 B+ 规则时，未知 A 不能把原 3.30 误报为试算结果，缺一门或缺一组均停止',async()=>{
  state=student()
  await unavailable(plan(course(' a ')),'missing_grade','A')
  await unavailable(plan(course('B+'),course('A')),'missing_grade','A')
  await unavailable({scenarios:[{courses:[course('B+')]},{courses:[course('W')]}]},'missing_grade','W')
  await unavailable(plan(course('88')),'missing_grade','88')
  const wrong=await unavailable(plan(course('not a private message')),'missing_grade')
  assert.doesNotMatch(JSON.stringify(wrong),/private/i)
  const {card}=await forecast(plan(course('b+')))
  assert.deepEqual([card.currentGpa,card.gradedCredits],[3.3,6])
  assert.deepEqual(card.comparisons,[{label:'方案',extraCredits:3,projectedGpa:3.3,delta:0}])
  assert.doesNotMatch(JSON.stringify(card),/scenarioPoint|letters|qualityPoints|maxPoint/)
})

test('规则缺失、已配置但不计绩点和不存在旧成绩分别处理，不用默认分值补缺',async()=>{
  state=student('',false)
  await unavailable(plan(course('A')),'missing_grade','A')
  state=student('A | 3.6 | 是\nP | - | 是\nNP | - | 否\nW | - | 否\nI | - | 否\nTR | - | 是',false)
  for(const grade of ['P','NP','W','I'])await unavailable(plan(course('A'),course(grade)),'ungraded',grade)
  await unavailable(plan(course('TR')),'ungraded')
  for(const code of ['ENG 1300','ESL 0303'])await unavailable(plan({...course('A'),code}),'ungraded','A')
  const {card}=await forecast(plan(course('A')))
  assert.deepEqual([card.currentGpa,card.gradedCredits,card.verified],[null,0,false])
  assert.deepEqual(card.comparisons,[{label:'方案',extraCredits:3,projectedGpa:3.6,delta:null}])
  state=null
  await unavailable(plan(course('A')),'missing_grade','A')
})

test('档案无法解码时只提供安全提示，读取服务失败仍走原来的错误流程',async()=>{
  for(const rules of [null,[], 'A | 4.1 | 是','A | 4 | 是\nA | 3 | 是','private rule text']){
    state=student(rules)
    const result=await unavailable(plan(course('A')),'invalid_rules')
    assert.doesNotMatch(result.error,/private|第 \d+ 行/)
  }
  state=student()
  delete state.US.rules
  await unavailable(plan(course('A')),'invalid_rules')
  readFailed=true
  try{await assert.rejects(forecast(plan(course('A'))),/Academic data unavailable/)}
  finally{readFailed=false}
})

test('历史成绩未能匹配时不做不完整的预测，真实零绩点照常计学分，另一体系独立核算',async()=>{
  state=student()
  state.US.records['ACCT 2200']=record('F')
  assert.equal(dashboard(state).snapshot()[0].unmatched,1)
  await unavailable(plan(course('B+')),'missing_grade')
  await unavailable({targetGpa:3,plannedCredits:3},'missing_grade',null,'目标 GPA 达到 3 还需要多少分')
  const other=await forecast({system:'China',...plan(course('A'))})
  assert.equal(other.card.comparisons[0].projectedGpa,4)
  state.US.rules=grades.US
  state.US.records['ACCT 2210']=record('F')
  const {card}=await forecast(plan(course('B+')))
  assert.deepEqual([card.currentGpa,card.gradedCredits,card.verified],[0,6,true])
  assert.deepEqual(card.comparisons,[{label:'方案',extraCredits:3,projectedGpa:1.1,delta:1.1}])
})

test('分数、等第、零分和区间按本账号的站内规则计算，未覆盖的数字不自动套用参考规则',async()=>{
  state=student('A | 3.6 | 是\nB+ | 3.1 | 是\n90-100 | 3.6 | 是\n85-89.9 | 3.1 | 是\n<60 | 0 | 否',false)
  for(const grade of ['A','b+',0,59.5,'85','89.95','90',100]){
    const {card}=await forecast(plan(course(grade)))
    const {Core}=dashboard(state)
    const expected=Core.matchGrade(Core.parseRules(state.US.rules),String(grade)).point
    assert.equal(card.comparisons[0].projectedGpa,expected)
    assert.equal(card.comparisons[0].extraCredits,3)
  }
  await unavailable(plan(course('80')),'missing_grade','80')
  state=student('85-100 | 3.25 | 是',false)
  await unavailable(plan(course('A')),'missing_grade','A')
  assert.equal((await forecast(plan(course(85)))).card.comparisons[0].projectedGpa,3.25)
})

test('中方只有等第时先用站内参考线确定等第，再用中方自定义分值，已配置数字区间时优先匹配',async()=>{
  state=student()
  state.China.records.critical=record('B')
  state.China.rules='A | 3.65 | 是\nB | 2.75 | 是'
  const trial=grade=>forecast({system:'China',...plan(course(grade))},'再拿 3 学分后中方 GPA 是多少')
  const {card}=await trial('97')
  assert.deepEqual([card.system,card.currentGpa,card.gradedCredits],['China',2.75,3])
  assert.equal(card.comparisons[0].projectedGpa,3.2)
  assert.equal((await trial('A')).card.comparisons[0].projectedGpa,3.2)
  state.China.rules+='\n90-100 | 3.15 | 是'
  assert.equal((await trial(97)).card.comparisons[0].projectedGpa,2.95)
  await unavailable({system:'China',...plan(course(85))},'missing_grade','85')
  state.China.rules='B | 2.75 | 是'
  await unavailable({system:'China',...plan(course(97))},'missing_grade','97')
})

test('中美预设数字分数临界值与站内编辑器重新计分一致',async()=>{
  state=student(grades.US,false)
  const {Core}=dashboard(state)
  const scores=[0,59.95,60,69.95,70,76.95,77,79.95,80,82.95,83,86.95,87,89.95,90,92.95,93,100]
  for(const system of ['US','China']){
    const rules=Core.parseRules(grades[system])
    const expected=scores.map(score=>{
      const attempt={...record(String(score)),score:String(score),gradeMode:'score'}
      Core.applyGradeRules({records:{attempt}},system,grades[system])
      return Core.courseResult(attempt,rules).point
    })
    const scenarios=scores.map(score=>({courses:[course(score)]}))
    for(let i=0;i<scores.length;i+=5){
      const {card}=await forecast({system,scenarios:scenarios.slice(i,i+5)})
      assert.deepEqual(card.comparisons.map(c=>c.projectedGpa),expected.slice(i,i+5))
    }
  }
})

test('无效、缺项或超出可比较数量时不给部分结果和假设学分',async()=>{
  state=student()
  for(const credits of [null,undefined,0,-2,NaN,Infinity,Number.MIN_VALUE,true,'','0x10','3学分',[],{}]){
    await unavailable(plan(course('B+'),{grade:'B+',credits}),'invalid_credits')
  }
  for(const grade of [undefined,null,'','   '])await unavailable(plan(course(grade)),'missing_grade')
  for(const grade of [false,{},[],NaN,Infinity,-1,101,'100.1','1e2','NaN','Infinity','-1']){
    await unavailable(plan(course(grade)),'invalid_scenario')
  }
  for(const args of [null,[],course('B+'),{courses:[course('B+')]},{system:'other'},plan(null),plan(),{scenarios:null},{scenarios:[]},
    {scenarios:[{}]},{scenarios:[null]},{scenarios:Array(6).fill({courses:[course('B+')]})},
    {targetGpa:4.1},{targetGpa:''},{targetGpa:false},{plannedCredits:3}]){
    await unavailable(args,'invalid_scenario')
  }
  for(const plannedCredits of [0,-2,NaN,'bad',null])await unavailable({plannedCredits,targetGpa:3},'invalid_credits')
})

test('目标绩点测算以该体系的实际最高分值为准，保留正常当前 GPA 和计划学分字段',async()=>{
  state=student()
  const current=await forecast({},'分析我自己的 GPA')
  assert.equal(current.card.currentGpa,3.3)
  const {card}=await forecast({targetGpa:3.4,plannedCredits:3},'目标 GPA 达到 3.4 还需要多少分')
  assert.deepEqual([card.requiredAvg,card.achievable,card.requiredLetter,card.plannedCreditsAssumed],[3.6,false,null,false])
  state.US.rules+='\nA | 3.75 | 是'
  const next=await forecast({targetGpa:3.4,plannedCredits:3},'目标 GPA 达到 3.4 还需要多少分')
  assert.deepEqual([next.card.achievable,next.card.requiredLetter],[true,'A (3.75)'])
  state.US.rules=grades.US
  const standard=await forecast({targetGpa:3.5,plannedCredits:3},'目标 GPA 达到 3.5 还需要多少分')
  assert.equal(standard.card.requiredLetter,'A (4.0)')
  state=student('A | 3.7505 | 是',false)
  const precise=await forecast({targetGpa:3.7505,plannedCredits:3},'目标 GPA 达到 3.7505 还需要多少分')
  assert.deepEqual([precise.card.requiredAvg,precise.card.achievable,precise.card.requiredLetter],[3.7505,true,'A (3.7505)'])
})
