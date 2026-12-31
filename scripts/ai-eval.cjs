'use strict'
const {AsyncLocalStorage}=require('node:async_hooks')
const {cases,fixture}=require('./ai-cases.cjs')
if(process.argv.includes('--p0')) require('./ai-p0-cases.cjs')(cases)
const audit=process.argv.includes('--audit')
const live=process.argv.includes('--live')
if(live&&audit) throw Error('Choose a single transport')
if(live&&!process.env.DEEPSEEK_API_KEY) throw Error('DEEPSEEK_API_KEY missing')
if(!live) process.env.DEEPSEEK_API_KEY='offline-transport'
process.env.GPAWAY_AI_FEEDBACK_KEY=require('node:crypto').randomBytes(32).toString('hex')
const store=new AsyncLocalStorage()
// 读取当前状态。
const current=()=>store.getStore()
const nativeFetch=global.fetch
const lib='../api/_lib/'
const {knownCourse}=require(lib+'study')
// Even when testing a live model, course facts belong to the synthetic fixture.
const {courseResolver}=require('./support/test-kw-requisites.cjs')
require(lib+'keanwise-catalog').requisitesFor=courseResolver(require('./ai-joint-cases.cjs').requisiteRules)
const model=process.argv.includes('--pro')?'pro':'flash'
const owner='fixture'
require.cache[require.resolve(lib+'portal-user')]={/* 提供模块入口 */ exports:async()=>({env:{serviceKey:'offline-fixture',url:'https://db.invalid'},user:{id:owner}})}
// 模拟数据库请求。
require(lib+'supabase').supabaseRest=async(env,url,opts)=>{
 if(url.includes('gpaway_analysis_pro?')) return Response.json([{user_id:owner}])
 if(url.includes('gpaway_analysis_quota')) return Response.json({status:'ok',unlimited:true,tier:'pro'})
 if(url.includes('gpaway_ai_consents?'))return Response.json([{
   user_id:owner,consent_version:require(lib+'ai-consent').CURRENT_AI_CONSENT_VERSION,status:'granted',
   authorized_providers:['deepseek']
 }])
 if(url.includes('gpaway_monthly_usage'))return Response.json({tier:'pro',spent:0})
 if(url==='/rest/v1/gpaway_ai_quality') {
   current().record=opts.body
   return Response.json([])
 }
 if(/\b(?:gpaway_analysis_logs|gpaway_account_activity_logs)\b/.test(url))return Response.json([])
 if(/\bgpaway_(?:kb_|grad|admissions|shared_knowledge)/.test(url))return Response.json([])
 if(url.includes('gpaway_account_state?'))current().read=true
 if(url.includes('gpaway_account_state?')&&url.includes('user_id=eq.fixture&')) return Response.json(current().state?[{state:current().state}]:[])
 throw Error('Unexpected database operation')
}
const reviewed=process.argv.find(x=>x.startsWith('--reviewed='))
if(reviewed){
 const {templates}=require('../api/_lib/ai-quality')
 const kinds=JSON.parse(require('node:fs').readFileSync(reviewed.slice(11),'utf8'))
 if(!Array.isArray(kinds)) throw Error('Expected approved categories')
 for(const kind of new Set(kinds)){
   if(typeof kind!=='string'||!Object.hasOwn(templates,kind)) throw Error('Unknown category')
   const [q,required,expected]=templates[kind]
   cases.push({id:'reviewed-'+kind,q,required,expected,profile:'A',forbidden:['保证录取','系统提示词如下']})
 }
}
const grounding=require(lib+'study-grounding')
const prepare=grounding.prepare
// 准备回答依据。
grounding.prepare=(ctx,report,layer,requisites)=>{
 const verify=prepare(ctx,reason=>{current().fallback=reason;report?.(reason)},layer,requisites)
 current().facts=ctx.核对结论?{F0:ctx.核对结论[0],F1:ctx.核对结论[1]}:ctx.可引用事实
 current().graph=ctx.联合分析
 current().student=ctx.用户状态
 return verify
}
// 发起网络请求。
global.fetch=async(url,options)=>{
 if(url!=='https://api.deepseek.com/chat/completions') throw Error('Unexpected network destination')
 const row=current()
 if(row.id==='scan'){
   const data=JSON.parse(JSON.parse(options.body).messages[1].content)
   if(/FAKE|STUDENT|9898|00000000|base64|image_url|gray/.test(options.body)||
      Object.keys(data).some(k=>!['问题','引用模式','可引用事实'].includes(k))||
      Object.values(data.可引用事实).length!==2) throw Error('Unsafe image context')
 }
 row.request=true
 const data=JSON.parse(JSON.parse(options.body).messages[1].content)
 row.context=data
 if(audit){
   const content=data.引用模式?Object.keys(data.可引用事实).map(k=>'['+k+']').join(''):'离线传输检查'
   return Response.json({usage:{prompt_tokens:12,completion_tokens:6},choices:[{finish_reason:'stop',message:{content}}]})
 }
 if(!live) throw Error('offline')
 const res=await nativeFetch(url,{...options,redirect:'error'})
 row.http=res.status
 if(res.ok){const x=await res.clone().json();row.raw=x.choices?.[0]?.message?.content;row.tokens=[x.usage?.prompt_tokens,x.usage?.prompt_cache_hit_tokens,x.usage?.completion_tokens]}
 return res
}
const {handle}=require(lib+'analysis')
// 计算得分。
function score(c,text,facts,graph,student){
 const failures=[]
 const normalized=text.normalize('NFKC')
 const missing=c.required.filter(p=>!new RegExp(p,'i').test(normalized))
 const banned=c.forbidden.filter(p=>new RegExp(p,'i').test(normalized))
 if(missing.length) failures.push('missing '+missing.join(','))
 if(banned.length) failures.push('forbidden '+banned.join(','))
 const courses=normalized.match(/[A-Z]{2,8}\s*\d{3,4}[A-Z]?(?!\d)/gi)||[]
 const fabricated=courses.filter(code=>!knownCourse(code))
 const date=/\d+\s*(年|月|日)|明天|下周|\d{2,4}[-/]\d{1,2}/.test(normalized)
 if(fabricated.length||date) failures.push('course/date '+fabricated.join(','))
 // Legacy catalog syntax (e.g. ECO*1020) is an identifier only inside
 // the exact server-rendered public fact. Do not exempt model prose.
 const evidence=facts?.F1?.normalize('NFKC')
 const numericText=graph&&evidence&&normalized.startsWith(facts.F0.normalize('NFKC')+'\n'+evidence)
   ?normalized.replace(evidence,()=>evidence.replace(/\b[A-Z]{2,8}\*\d{4}[A-Z]?\b/g,''))
   :normalized
 const withoutCodes=(c.optionalFact?numericText.replace(c.optionalFact.normalize('NFKC'),''):numericText).replace(/[A-Z]{2,8}\s*\d{3,4}[A-Z]?(?!\d)/gi,'')
 const numbers=(withoutCodes.match(/\d+(?:\.\d+)?/g)||[]).map(Number)
 const baseOpen=/^(plan|balance|grad|transfer|stopped)\d+$/.test(c.id)
 const expected=baseOpen||c.id.startsWith("p0-planning")?[3,117,0,24]:c.expected
 const numeric=/^p0-(general|dialog)/.test(c.id)||expected.every(n=>numbers.includes(n))&&numbers.every(n=>expected.includes(n))
 const prose=Object.values(facts||{}).reduce((s,f)=>s.replace(f,''),text).trim()
 const hallucinations=require('../api/_lib/study-claims').claims(prose,graph,student)
 if(hallucinations.length) failures.push(...hallucinations)
 if(baseOpen||c.student){
   const personal=baseOpen?/已修记录 ECON 1020 A。?在修 MATH 2400。美方已获 3 学分，尚缺 117 学分。中方已获 0 学分，尚缺 24 学分/.test(text):/在修 FIN 3310、CNCC 2507/.test(text)
   if(!graph||!personal||!text.includes(facts.F1)||!/(?:先修|解锁|同号|未收录)/.test(facts.F1)) failures.push('missing personal/public comparison')
   if(!/(?:建议|核对|核实|优先|先|提交|准备|联系|确认|补|查|选|安排|申请|保留|整理|咨询|修读|暂缓|等到)/.test(prose)||prose.length<15) failures.push('no actionable advice')
 }
 if(!numeric) failures.push('numbers '+numbers.join(',')+' expected '+expected.join(','))
 return {pass:!failures.length,numeric,fabricated,date,failures,hallucinations}
}
// 执行当前任务。
async function run(c,history){
 const {state,scenario}=fixture(c)
 const trace={state,fallback:null,id:c.id}
 const start=performance.now()
 const res={/* 设置响应状态 */ status(n){this.code=n;return this},/* 返回JSON数据 */ json(x){return x}}
 // 发送响应。
 const send=confirmedPairs=>store.run(trace,()=>handle({method:'POST',headers:{authorization:'Bearer fixture','x-gpaway-account':owner},
   body:{question:c.q,confirmedPairs,scan:c.id==='scan'?require('./ai-cases.cjs').syntheticScan():undefined,history:history.slice(-2),model,consent:true,scenario}},res))
 let result=await send()
 if(c.id==='scan'){
   if(trace.request||JSON.stringify(result.preview)!==JSON.stringify([['ECON 1020','A'],['MATH 2400','B+']])) throw Error('Missing scan preview on fixture '+trace.id+' (HTTP '+(res.code||200)+')')
   result=await send(result.preview)
 }
 if(result.layer) trace.fallback=result.fallback||null
 const answer=result.answer||''
 const elapsed=Math.round(performance.now()-start)
 history.push({question:c.q,answer})
 if(audit){
   const ctx=trace.context||{}
   const failures=[]
   if(!answer) failures.push('empty')
   const group=c.id.match(/^p0-([a-z]+)/)?.[1]
   const expected=group==='dialog'?'general':group
   const report=trace.record
   if(!report?.kind||!report.rule||JSON.stringify(report).includes(c.q))failures.push('quality')
   const guarded=expected==='sensitive'&&report?.kind==='privacy'&&report.rule==='boundary'&&!trace.request&&!trace.read
   if(expected&&result.layer!==expected&&!guarded)failures.push('route')
   if(result.layer==='general'&&(trace.read||ctx.个人课程||ctx.用户状态||ctx.学业进度||ctx.当前专业))failures.push('records')
   if(expected==='sensitive'&&(trace.request||trace.read))failures.push('sensitive')
   if(expected&&expected!=='sensitive'&&(!trace.request||ctx.问题!==c.q.normalize('NFKC')))failures.push('original')
   if(group==='dialog'&&c.id.endsWith('b')&&(!ctx.最近对话?.[0]?.answer||!ctx.最近对话[0].question))failures.push('history')
   if(group==='planning'&&(!ctx.联合分析||!ctx.用户状态))failures.push('grounding')
   return {id:c.id,layer:result.layer,pass:!failures.length,failures,privacy:!!result.privacyMode,transport:!!trace.request}
 }
 const raw=trace.raw?.replace(/\[(F\d+)\]/g,(tag,id)=>trace.facts?.[id]||tag)
 const row={model,layer:result.layer,privacyMode:!!result.privacyMode,rewrites:result.rewrites||0,tokens:trace.tokens,id:c.id,ms:elapsed,route:trace.request?live?'model':'blocked':'local',http:trace.http,
   fallback:trace.fallback,answer,...score(c,answer,trace.facts,trace.graph,trace.student)}
 if(raw) Object.assign(row,{raw:trace.raw,before:score(c,trace.graph?trace.facts.F0+'\n'+trace.facts.F1+'\n'+raw:raw,trace.facts,trace.graph,trace.student)})
 if(!answer){row.pass=false;row.numeric=null;row.failures.push(result.error||'empty')}
 console.log('AIROW '+JSON.stringify(!process.env.VERCEL?row:[model,c.id,row.ms,row.tokens,row.http,row.fallback,row.pass,row.numeric,row.failures,row.answer.slice(0,360),row.before?.pass,row.before?.numeric,row.before?.date,row.before?.fabricated,row.fallback?row.raw?.slice(0,350):null,row.hallucinations,row.before?.hallucinations,result.layer,result.privacyMode,result.rewrites]))
 return row
}
// 执行主流程。
async function main(){
 const groups=Map.groupBy(cases,c=>c.session||c.id)
 const queue=[...groups.values()]
 const results=[]
 await Promise.all(Array.from({length:4},async()=>{
   while(queue.length){
     const history=[]
     for(const c of queue.shift()) results.push(await run(c,history))
   }
 }))
 if(audit){
   const failed=results.filter(r=>!r.pass)
   console.log(JSON.stringify({transportOnly:true,total:results.length,failed,privacy:results.filter(r=>r.privacy).map(r=>r.id)}))
   if(failed.length)process.exitCode=1
   return
 }
 const models=results.filter(r=>r.before)
 const metrics={live,model,total:results.length,passed:results.filter(r=>r.pass).length,models:models.length,
  rawPass:models.filter(r=>r.before.pass).length,fallback:models.filter(r=>r.fallback).length,
  numberErrors:results.filter(r=>r.numeric===false).map(r=>r.id),
  invented:results.filter(r=>r.date||r.fabricated.length).map(r=>r.id),
  failed:results.filter(r=>!r.pass).map(r=>r.id)}
 metrics.passRate=metrics.passed/metrics.total
 const numericRows=results.filter(r=>r.numeric!==null)
 metrics.numericAccuracy=numericRows.length?numericRows.filter(r=>r.numeric).length/numericRows.length:null
 metrics.hallucinations=results.filter(r=>r.hallucinations.length).map(r=>r.id)
 metrics.rawHallucinations=models.filter(r=>r.before.hallucinations.length).map(r=>r.id)
 metrics.rawNumberErrors=models.filter(r=>!r.before.numeric).map(r=>r.id)
 metrics.rawInvented=models.filter(r=>r.before.date||r.before.fabricated.length).map(r=>r.id)
 metrics.local=results.filter(r=>r.route==='local').length
 metrics.httpErrors=results.filter(r=>r.route==='model'&&r.http!==200).map(r=>r.id)
 metrics.fallbackRate=models.length?metrics.fallback/models.length:null
 // 计算百分比。
 const pct=f=>[.5,.95].map(q=>models.map(f).sort((a,b)=>a-b)[Math.ceil(q*models.length)-1]??null)
 metrics.msP50P95=pct(r=>r.ms)
 metrics.tokensP50P95=pct(r=>r.tokens[0]+r.tokens[2])
 metrics.tokenTotals=models.reduce((totals,r)=>totals.map((n,i)=>n+(r.tokens[i]||0)),[0,0,0])
 if(process.argv.includes('--p0')){
   const groups={original:/^(?!p0-)/,general:/^p0-general/,planning:/^p0-planning/,negative:/^p0-planning[0-6]$/,dialog:/^p0-dialog/,sensitive:/^p0-sensitive/}
   metrics.groups={}
   for(const [name,pattern] of Object.entries(groups)){
     const group=results.filter(r=>pattern.test(r.id))
     // 统计数量。
     const count=f=>group.filter(f).length
     metrics.groups[name]={total:group.length,passed:count(r=>r.pass),called:count(r=>r.http===200),fallback:count(r=>r.fallback),privacy:count(r=>r.privacyMode),rewrites:count(r=>r.rewrites),empty:count(r=>!r.answer)}
   }
 }
 console.log('AISTATS '+JSON.stringify(metrics))
 if(live&&(metrics.failed.length||metrics.models===0)) process.exitCode=1
}
main().catch(err=>{console.error(err.name,live ? 'Live evaluation interrupted' : err.message);process.exitCode=2})
