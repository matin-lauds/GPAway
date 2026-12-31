const test=require('node:test')
const assert=require('node:assert/strict')
const web=require('../api/_lib/web-evidence')
const {rankSources}=require('../api/_lib/study-search')
test('course review expects KeanWISE evidence, not a hard-coded predecessor',()=>{
 const {templates}=require('../api/_lib/ai-quality')
 const {describeRequisites}=require('../api/_lib/study')
 const {facts}=require('./support/test-kw-requisites.cjs')
 const matches=text=>templates.course[1].every(pattern=>new RegExp(pattern,'i').test(text))
 const id='FIN 4300'
 for(const record of [facts(id,['ACCT*2200']),facts(id,['FIN 3380 or permission']),facts(id),undefined])
   assert.equal(matches(describeRequisites(id,record)),true)
 for(const answer of ['先修是 FIN 3311','FIN 4300 可查 KeanWISE','KeanWISE FIN*4300','KeanWISE FIN 4300 先修是 1234'])
   assert.equal(matches(answer),false)
})
test('Volatile values require target school HTTPS original, matching year; no secondary overwrite',()=>{
 const q='香港大学 2027 学费和截止日期'
 const rows=rankSources([
  {url:'https://hku.hk.example.org/',content:'香港大学 2027 学费 98765元'},
  {url:'https://hku.hk/old',content:'2026 学费 100元'},
  {url:'https://hku.hk/current',content:'2027 学费 12345元。申请截止日期 2027年3月15日。'},
  {url:'https://hku.hk/summary',summary:'2027 学费 333元'}
 ],{问题:q,最近对话:[]},q)
 const sources=[{title:'旧记录 100元'}]
 const out=web.volatile(q,rows,sources)
 assert.match(out,/12345元.*\n.*2027年3月15日.*\n检索日期/)
 assert.doesNotMatch(out,/98765|100元|333元/)
 assert.deepEqual(sources.map(r=>r.url),['https://hku.hk/current'])
 assert.match(web.volatile(q,rows.filter(x=>!x.original||!x.official),[]),/未找到/)
 assert.ok(rows.some(r=>web.label(r)==='二手信息'))
})
test('No web results and disabled search are distinct',()=>{
 assert.match(web.present('建议核实',true,{},[]),/未找到/)
 assert.doesNotMatch(web.present('我已经搜索到了',false,{},[]),/搜索/)
})
test('a rewrite timeout uses the database timeout rule and keeps the fallback flag',async t=>{
 let row
 t.mock.method(global,'fetch',async(_,opts)=>{row=JSON.parse(opts.body);return Response.json({})})
 const {record}=require('../api/_lib/ai-quality')
 await record({url:'https://db.invalid'},{kind:'planning',called:true,model:'fixture',fallback:'rewrite_timeout',rewrites:1,start:Date.now()},{})
 assert.equal(row.rule,'timeout')
 assert.equal(row.fallback,true)
 assert.equal(row.failed,true)
})
test('quality writes only allowlisted metadata; votes never send free text',async()=>{
 const old=global.fetch
 try{
  let sent
  // 发起网络请求。
  global.fetch=async(_,opts)=>{sent=JSON.parse(opts.body);return Response.json({})}
  process.env.GPAWAY_AI_FEEDBACK_KEY='synthetic-feedback-test'
  const q=require('../api/_lib/ai-quality')
  const env={url:'https://db.invalid'}
  const body={answer:'FAKE_TEXT'}
  await q.record(env,{kind:'course',called:true,model:'flash',fallback:'invalid',question:'FAKE_TEXT',usage:{total_tokens:17},start:Date.now()},body,'owner')
  assert.equal(sent.tokens,17)
  assert.equal(sent.fallback,true)
  assert.doesNotMatch(JSON.stringify(sent),/FAKE_TEXT|question|answer|user_id/)
  const res={/* 设置响应状态 */ status(n){this.code=n;return this},/* 返回JSON数据 */ json(x){return x}}
  await q.vote(env,body.feedbackId,res,'other')
  assert.equal(res.code,403)
  assert.equal(sent.tokens,17)
  await q.vote(env,body.feedbackId,res,'owner')
  assert.deepEqual(sent,{voted:true})
  await q.vote(env,'not-an-id',res)
  assert.equal(res.code,400)
 }finally{global.fetch=old}
})
