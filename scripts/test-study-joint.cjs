'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {student,requisiteRules}=require('./ai-joint-cases.cjs')
const {academicState}=require('../api/_lib/academic-state')
const {prepare}=require('../api/_lib/study-grounding')
const {context,requisites}=require('../api/_lib/study')
const {courseResolver,facts,item}=require('./support/test-kw-requisites.cjs')
const {claims}=require('../api/_lib/study-claims')
const {messages}=require('../api/_lib/study-prompt')
// 构造联合测试样本。
const lookup=courseResolver(requisiteRules)
async function make(question,state=student()){
 const ctx=context({question,history:[],...academicState(state,question)})
 const reasons=[]
 const verify=prepare(ctx,r=>reasons.push(r),undefined,await requisites(ctx,lookup))
 return {ctx,verify,reasons}
}
test('Non-quantitative single counting question is valid; actual numerical cap is not',async()=>{
 const {verify,reasons}=await make('我想兼顾辅修经济学和申研')
 const s='需向院系确认重复课程是否仅计一次及毕业学分核定规则。'
 assert.match(verify(s),/仅计一次/)
 assert.deepEqual(reasons,[])
 assert.doesNotMatch(verify('辅修上限为 12 学分'),/上限为 12/)
})
test('Stable prompt and identical ordered facts across default GPA request',async()=>{
 const {ctx,verify,reasons}=await make('我的累计 GPA')
 assert.match(verify('[F0][F1]'),/美方累计 GPA.*中方累计 GPA/)
 assert.deepEqual(reasons,[])
 assert.match(verify('[F0]'),/中方累计 GPA/)
 assert.deepEqual(reasons,['citation'])
 assert.equal(messages(ctx)[0].content,messages((await make('我下学期能选哪些课')).ctx)[0].content)
})
test('Chinese relations require a directed public edge, not just familiar titles',async()=>{
 const {ctx,verify,reasons}=await make('我下学期能选 FIN 3311 吗')
 const graph=ctx.联合分析
 for(const text of ['基础金融 I 是基础金融 II 的先修','修基础金融 II 前必须先修基础金融 I'])
   assert.deepEqual(claims(text,graph),[])
 for(const text of ['会计学原理 I 是基础金融 II 的先修','修基础金融 II 前必须先修微积分','基础金融 II 是基础金融 I 的先修','火星探测学是外星贸易学的先修']){
   assert.ok(claims(text,graph).length)
   assert.doesNotMatch(verify(text),/基础金融|火星探测/)
 }
 assert.equal(reasons.length,4)
})
test('Retake flag and pass are independent and cannot override prerequisite status',async()=>{
 for(const grade of ['F','C+','D']){
   const {ctx}=await make('ECON 3020、FIN 4300、GE 1000 能选吗',student({grade}))
   const g=ctx.联合分析
   assert.equal(g.已解锁.includes('ECON 3020'),grade!=='F')
   assert.equal(ctx.用户状态.已修.find(c=>c[0]==='ECON 1020')[2],true)
   assert.ok(g.未核实.课号.includes('FIN 4300'))
   assert.ok(g.未核实.课号.includes('GE 1000'))
   assert.equal(ctx.用户状态.进度[1].计划尚缺学分,21)
   assert.equal(Object.keys(ctx.用户状态.学期绩点).length,2)
 }
})
test('What-if never mutates actual dashboard records',async()=>{
 const state=student()
 const before=structuredClone(state)
 for(const [q,n,open] of [['如果 FIN 3310 拿 C，能选 FIN 3311 吗',82,true],['FIN 3310 退课后能选 FIN 3311 吗',85,false]]){
   const {ctx}=await make(q,state)
   assert.equal(ctx.用户状态.模拟.remaining,n)
   assert.equal(ctx.联合分析.模拟影响.find(c=>c.id==='FIN 3311').prerequisite_status,open?'unlocked':'locked')
   assert.equal(ctx.用户状态.进度[0].计划尚缺学分,85)
 }
 assert.deepEqual(state,before)
})

test('Check only injected edges and distinguish questions from prerequisite assertions',async()=>{
 const {ctx}=await make('我下学期能选 FIN 3311 吗')
 const graph=ctx.联合分析
 assert.deepEqual(JSON.parse(JSON.stringify(graph)),JSON.parse(messages(ctx)[1].content).联合分析)
 assert.deepEqual(claims('登录教务系统检索是否开班，并核对课程大纲中的先修要求',graph),[])
 assert.deepEqual(claims('先补 FIN 3310 才能修 FIN 3311',graph),[])
 assert.ok(claims('先补 FIN 3311 才能修 FIN 3310',graph).length)
 assert.ok(claims('FIN 3310 是 FIN 3380 的先修',{先修关系:[]}).length)
})

test('Permission alternative is present without certifying eligibility',async()=>{
 const {ctx}=await make('FIN 4300 能选吗')
 assert.match(ctx.核对结论[1],/FIN 3311 或.*许可.*教务确认/)
 assert.ok(ctx.联合分析.未核实.课号.includes('FIN 4300'))
 assert.deepEqual(claims('选择已确认开课且满足条件的课'),[])
 assert.ok(claims('FIN 4300 已确认开课').length)
 for(const lang of ['Respond in English','使用繁體中文']) assert.ok(messages(ctx,lang)[0].content.endsWith(lang))
})

test('An optional choice is not a numerical graduation requirement',async()=>{
 const {verify,reasons}=await make('经济学辅修怎么安排')
 verify('建议从已解锁的同号必修中选一门，先向教务核实。')
 assert.deepEqual(reasons,[])
 verify('毕业要求为一门课。')
 assert.deepEqual(reasons,['invalid'])
})

test('Checking a condition is not asserting a relation or an opening',()=>{
 for(const s of ['向教务核实其是否作为后续经济类核心课的前置条件','确认在修课中的先修是否通过','选取已确认开课的课程','再选已确认开课的课程']) assert.deepEqual(claims(s,{}),[])
 for(const s of ['基础金融 I 是基础金融 II 的先修','FIN 3310 已确认开课']) assert.ok(claims(s,{}).length)
})

test('only explicitly requested public course keys leave the local context',async()=>{
 const calls=[]
 const read=async(...args)=>{calls.push(args);return new Map()}
 const query=(问题,extra={})=>requisites({问题,个人课程:[['美方','在修','FIN 3310','Title','B+']],
   平台资料:{课程导览:[{课号:'ECON 1020'}]},最近对话:[],...extra},read)
 for(const q of ['我的四年选课规划','我能选哪些课？','我参加考试后能上研究生吗','My GPA for FIN 3311','FAKE 9999 的先修','学号 12345678 的同修'])
   assert.equal((await query(q)).size,0)
 await query('申请香港大学硕士时基础金融 II 是先修吗',{申请方向:'研究生'})
 await query('ACCT 2210 先修',{图片课程:[['FIN 3311','A']]})
 await query('math*2400、MATH-2400 和 MATH   2400 的先修，成绩 A，邮箱 local@example.invalid')
 await query('What are the co-requisites for ACCT 2210?')
 await query('那先修呢？',{最近对话:[{question:'FIN 3311 学分多少？',answer:'ACCT 2200'}]})
 await query('那 FAKE*9999 的先修呢？',{最近对话:[{question:'FIN 3311 学分多少？'}]})
 await query('基础金融 II 需要什么先修？')
 await query('MATH 2400 需要先上什么？')
 await query('ACCT*2210 要和哪些课一起修？')
 assert.deepEqual(calls,[[['MATH 2400']],[['ACCT 2210']],[['FIN 3311']],[['FIN 3311']],[['MATH 2400']],[['ACCT 2210']]])
})

test('a catalog outage returns an unverified fact for every requested course',async()=>{
 const ctx=context({question:'ACCT 2210、FIN 3311 的先修？',history:[],summaries:[]})
 const rows=await requisites(ctx,async()=>{throw Error('offline')})
 const verify=prepare(ctx,null,'planning',rows)
 const reply=verify('先修是 MATH 1044')
 assert.match(reply,/ACCT 2210.*暂时无法从 KeanWISE 核实[\s\S]*FIN 3311.*暂时无法从 KeanWISE 核实/)
 assert.doesNotMatch(reply,/MATH 1044/)
})

test('older plan PDFs do not become course requirement evidence',()=>{
 const pages=require('../api/_lib/study-pages.json')
 const {document}=require('../api/_lib/study-public.json').majors.finance
 const original=pages[document]
 try{
   pages[document]=['Pre-\nrequisites: FIN*1010','Co-Requisite ACCT 1010','先修课程','课程规划示例']
   const ctx={平台资料:{培养方案:[{document}],课程导览:[]},问题:'金融培养方案'}
   const docs=require('../api/_lib/study-search').documents(ctx)
   assert.deepEqual(docs.map(r=>r.摘录),['课程规划示例'])
 }finally{pages[document]=original}
})

test('generic plans and simulations never guess future course requirements',async()=>{
 for(const question of ['我的四年选课规划','如果 FIN 3310 拿 C 呢？']){
   const {ctx}=await make(question)
   assert.deepEqual(ctx.联合分析.先修关系,[])
   assert.deepEqual(ctx.联合分析.模拟影响,[])
   assert.deepEqual(ctx.联合分析.已解锁,[])
 }
})

test('the legacy answer uses current course facts only and keeps alternatives for review',async()=>{
 const question='FIN 3311 能选吗'
 async function decide(record){
   const ctx=context({question,history:[],...academicState(student(),question)})
   const rows=await requisites(ctx,async()=>new Map([['FIN 3311',record]]))
   prepare(ctx,null,'planning',rows)
   return ctx
 }
 const fresh=await decide(facts('FIN 3311',['ACCT*2200']))
 assert.deepEqual(fresh.联合分析.先修关系,[['FIN 3311',['ACCT 2200']]])
 assert.deepEqual(fresh.联合分析.已解锁,['FIN 3311'])
 for(const record of [null,facts('FIN 3310',['ACCT*2200']),facts('FIN 3311',['ACCT*2200'],{stale:true}),
   facts({course:'FIN 3311',sectionId:'42'},['ACCT*2200'])]){
   const result=await decide(record)
   assert.deepEqual(result.联合分析.先修关系,[])
   assert.match(result.核对结论[1],/暂时无法从 KeanWISE 核实/)
 }
 const none=await decide(facts('FIN 3311'))
 assert.match(none.核对结论[1],/未列出/)
 assert.deepEqual(none.联合分析.已解锁,[])
 for(const rule of [item('ACCT*2200 or FIN*3310'),item('ACCT*2200','corequisite'),
   item('ACCT*2200','either'),item('ACCT*2200','prerequisite',{invalid:true})]){
   const result=await decide(facts('FIN 3311',[rule]))
   assert.ok(result.核对结论[1].includes(rule.text))
   assert.deepEqual(result.联合分析.已解锁,[])
   assert.deepEqual(result.联合分析.锁定及缺项,[])
   assert.deepEqual(result.联合分析.先修关系,[])
 }
})
