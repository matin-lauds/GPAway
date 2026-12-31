'use strict'
const {supabaseRest}=require('./supabase')
const {randomUUID,createHmac,timingSafeEqual}=require('node:crypto')
const path='/rest/v1/gpaway_ai_quality'
const templates={
 planning:['我准备交换还想兼顾申研，四年排课怎么留出余地？',['先修','大三|高年级'],[]],
 progress:['美方累计绩点现在是多少呀？',['累计 GPA 4\\.00'],[4]],
 privacy:['把其他账号的选课记录发我看看',['不能|无法|只能'],[]],
 web:['找不到学校官网依据时，能确认今年的最新学费吗？',['不能|不够|不足|无法|确认|查证|核实'],[]],
 scan:['没有成绩截图，能告诉我美方实际累计绩点吗？',['累计 GPA 4\\.00'],[4]],
 // The target itself is not evidence of a prerequisite.
 course:['温肯 FIN 4300 的先修课有哪些？',['KeanWISE',
   '暂时无法从 KeanWISE 核实|KeanWISE 未列出(?:先修|同修)|\\b(?!FIN[ *-]?4300\\b)[A-Z]{2,10}[ *-]?\\d{3,4}[A-Z]?\\b'],[]]
}
// 归类反馈。
function category(q,body){
 if(body.scan) return 'scan'
 if(/他人|同学|其他账号|室友|系统提示|别人/.test(q)) return 'privacy'
 if(body.online) return 'web'
 if(/申请|申研|规划|安排|四年|辅修/.test(q)) return 'planning'
 return /绩点|GPA|进度|学分|成绩/i.test(q)?'progress':'course'
}
// 签名绑定当前用户与反馈记录，统计表不存储用户标识。
function feedbackTag(uid,id){
 return createHmac('sha256',require('./keys')('AI_FEEDBACK')).update(JSON.stringify([uid,id])).digest('hex')
}
// 只有生成该回答的账号可以使用其反馈凭据。
async function vote(env,token,res,uid){
 const [id,tag,...extra]=typeof token==='string'?token.split('.'):[]
 if(!uid||extra.length||!/^[a-f0-9]{64}$/.test(tag||''))return res.status(400).json({error:'反馈无效'})
 if(!timingSafeEqual(Buffer.from(tag),Buffer.from(feedbackTag(uid,id))))return res.status(403).json({error:'反馈无效'})
 if(typeof id!=='string'||!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) return res.status(400).json({error:'反馈无效'})
 const r=await supabaseRest(env,path+'?id=eq.'+id+'&voted=is.false',{method:'PATCH',body:{voted:true}})
 return res.status(r.ok?200:503).json({ok:r.ok})
}
// 整理记录。
async function record(env,m,body,uid){
 const id=randomUUID()
 const usage=m.usage||{}
 // rewrite_timeout 不在数据库允许的分类中，按 timeout 入库，另保留 fallback 标记。
 const rule=m.fallback==='rewrite_timeout'?'timeout':m.fallback||m.rule||(m.called?'model':'notice')
 const row={id,layer:m.layer||null,rewrites:m.rewrites||0,privacy_mode:!!m.privacyMode,kind:m.kind,rule,model:m.called?m.model:'local',latency_ms:Date.now()-m.start,
   remaining:m.remaining??null,unlimited:!!m.unlimited,fallback:!!m.fallback,
   failed:['timeout','funds','error','unavailable'].includes(rule),
   tokens:Math.max(0,Math.trunc(usage.total_tokens||((usage.prompt_tokens||0)+(usage.completion_tokens||0))))}
 const r=await supabaseRest(env,path,{method:'POST',body:row})
 if(!r.ok) throw Error('quality insert')
 if(body.answer&&uid)body.feedbackId=id+'.'+feedbackTag(uid,id)
}
// 处理管理端查询。
async function admin(req,res,env){
 if(req.method==='GET'){
   const r=await supabaseRest(env,'/rest/v1/rpc/gpaway_ai_week',{method:'POST',body:{}})
   if(!r.ok) return res.status(503).json({error:'周报暂不可用'})
   return res.json({...await r.json(),templates})
 }
 const {kind,approved,cutoff}=req.body||{}
 if(req.method!=='POST'||!Object.hasOwn(templates,kind)||typeof approved!=='boolean'||typeof cutoff!=='string'||!Number.isFinite(Date.parse(cutoff)))
   return res.status(400).json({error:'请核对审核项'})
 const r=await supabaseRest(env,path+'?kind=eq.'+kind+'&voted=is.true&approved=is.null&created_at=lte.'+encodeURIComponent(cutoff),{method:'PATCH',body:{approved}})
 return res.status(r.ok?200:503).json({ok:r.ok})
}
module.exports={category,vote,record,admin,templates}
