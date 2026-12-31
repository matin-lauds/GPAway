'use strict'
const db=require('./study-public.json')
const {comparePrograms,describeRequisites}=require('./study')
const {classify}=require('./keanwise-requisites')
const guide=new Map(require('../../assets/course-data.json').map(c=>[c.id,c.w]))
const code=/^[A-Z]{2,8} \d{4}[A-Z]?$/
// 整理固定项。
const fixed=m=>Object.values(m.terms).flat().filter(([id,,units,group])=>code.test(id)&&units>0&&!group).map(r=>r[0])
const unknown='需核对课程大纲或向教务确认'
// 检查约束条件。
function check(id,passed,facts){
 const {prior:required,concurrent,either,alternatives,review,verified}=classify(facts)
 if(verified&&facts.status==='none') return {id,prerequisite_status:'none'}
 // This path has no section selections. Never infer eligibility from an
 // exception, a co-requisite or just one part of an alternative.
 if(!verified||!required.length||concurrent.length||either.length||alternatives.length||review.length)
   return {id,prerequisite_status:'unverified'}
 const missing=required.filter(c=>!passed.has(c))
 return {id,prerequisite_status:missing.length?'locked':'unlocked',required,missing}
}
// 计算重合程度。
function overlap(q,main,records){
 if(/转专业|换方向/.test(q)){
   const target=Object.values(db.majors).filter(m=>m!==main&&q.includes(m.name.split('（')[0].replace(/学$/,''))).sort((a,b)=>b.name.length-a.name.length)[0]
   if(!target) return
   const next=new Set(fixed(target))
   return {目标:target.name,同号:fixed(main).filter(id=>next.has(id)),候选:[]}
 }
 if(!/辅修/.test(q)) return
 const after=q.split('辅修')[1]||''
 const minors=/美肯|美国肯恩/.test(q)?require('../../assets/kean-minors.json'):db.minors
 // 查找匹配项。
 const find=t=>minors.filter(m=>t.includes(m.name.split('（')[0].replace(/(?<=..)学$/,''))||m.name==='计算机科学'&&/计算机|\bCS\b/i.test(t)).sort((a,b)=>b.name.length-a.name.length)[0]
 const minor=find(after.split(/同时|申请|和申研|，|,/)[0])||find(q.split('辅修')[0].split(/[，,]/).pop())
 if(!minor) return
 const result=comparePrograms(main,minor,records,new Set())
 return {目标:minor.name,同号:result.必修对照.filter(r=>r.主修计划学期).map(r=>r.课号),
   额外必修:result.必修对照.filter(r=>!r.主修计划学期).map(r=>r.课号),
   候选:[...new Set(result.选修及其他条件.flatMap(g=>g.主修同号候选))]}
}
// 生成描述。
function describe(r,facts){
 if(r.prerequisite_status==='none')return describeRequisites(r.id,facts)
 if(r.prerequisite_status==='unverified'){
   return describeRequisites(r.id,facts)+'。个人资格认定结果'+unknown
 }
 return r.prerequisite_status==='locked'?r.id+' 尚未解锁，缺 '+r.missing.join('、')+'（据 KeanWISE）':
   r.id+' 已满足先修（据 KeanWISE，'+r.required.join('、')+'），可优先核对开课'
}
// 构造结果。
function build(ctx,q,mode,requisites=new Map()){
 const main=Object.values(db.majors).find(m=>m.name===ctx.当前专业)
 if(!main||!ctx.学业进度?.length) return
 const records=ctx.个人课程||[]
 const completed=(ctx.重修核对||[]).filter(r=>r.side==='美方')
 const passed=new Set(completed.filter(r=>r.met).map(r=>r.code))
 const active=records.filter(r=>r[1]==='在修'&&r[2]).map(r=>r[2])
 const done=new Set(completed.map(r=>r.code))
 const plan=[...new Set(fixed(main))]
 const named=[...q.toUpperCase().matchAll(/([A-Z]{2,8})[ *-]*(\d{4}[A-Z]?)/g)].map(m=>m[1]+' '+m[2]).filter(id=>guide.has(id)||plan.includes(id))
 const mentioned=[...new Set([...named,...requisites.keys()])]
 const cross=overlap(q,main,records)
 const checked=Array.from(requisites,([id,facts])=>check(id,passed,facts))
 const remaining=plan.filter(id=>!done.has(id)&&!active.includes(id))
 const future=checked.filter(r=>remaining.includes(r.id))
 const open=future.filter(r=>r.prerequisite_status==='unlocked')
 const locked=future.filter(r=>r.prerequisite_status==='locked')
 const scenario=ctx.假设
 const changed=new Set(passed)
 if(scenario) scenario.met?changed.add(scenario.code):changed.delete(scenario.code)
 const effects=scenario?checked.filter(r=>r.required?.includes(scenario.code)&&!passed.has(r.id)).map(r=>check(r.id,changed,requisites.get(r.id))):[]
 const targeted=mentioned.length>0||mode==='开课核实'||mode==='学分认定'||!!scenario
 const selected=checked.filter(r=>r.id!==scenario?.code)
 const progress=!targeted&&/四年|毕业|学分|进度|长期规划/.test(q+' '+mode)?ctx.学业进度.map(s=>s.体系+'已获 '+s.已获学分+' 学分，尚缺 '+s.计划尚缺学分+' 学分'):[]
 const picks=completed.filter(c=>(!targeted&&c.retry)||mentioned.includes(c.code)||cross?.同号.includes(c.code)||selected.some(r=>r.required?.includes(c.code)))
 const facts=[...picks.slice(0,5).map(c=>c.code+' '+c.grade+(c.retry?'（显示重修，计入 '+c.earned+' 学分）':''))]
 const relevantActive=targeted?active.filter(c=>mentioned.includes(c)||selected.some(r=>r.required?.includes(c))||(scenario&&scenario.code===c)):active
 const personal=[facts.length?'已修记录 '+facts.join('、'):'',relevantActive.length?'在修 '+relevantActive.join('、'):'',...progress].filter(Boolean).join('。')
 const advice=[]
 if(/辅修/.test(q)&&!cross) advice.push('请确认具体辅修方向，才能核对主辅修重叠')
 if(cross){
   advice.push(cross.目标+'与主修同号必修'+(cross.同号.length?' '+cross.同号.join('、'):'暂未匹配'))
   if(cross.额外必修?.length) advice.push('主修外待补的辅修必修 '+(cross.额外必修.filter(c=>!passed.has(c)&&!active.includes(c)).join('、')||'暂无'))
   if(cross.候选.length) advice.push('可核对的选修重叠候选 '+cross.候选.join('、'))
   advice.push('重复计入上限'+unknown)
 }
 if(scenario){
   advice.push('模拟 '+scenario.code+' '+scenario.grade+' 后，美方尚缺 '+scenario.remaining+' 学分'+(scenario.retry?'，显示重修':''))
   advice.push(...effects.slice(0,2).map(r=>'模拟下 '+describe(r,requisites.get(r.id))))
 }else if(mode==='情景推演') advice.push('无法确定模拟课程或成绩，请补充课号和假设等级')
 if(mode==='开课核实') advice.push('当期开课状态'+unknown)
 if(mode==='学分认定') advice.push('跨校认定结论'+unknown)
 // Graduate preparation is advice by default; actual target-specific evidence
 // is handled by the program research layer, not an unconditional warning.
 advice.push(...selected.filter(r=>!effects.some(e=>e.id===r.id)).map(r=>describe(r,requisites.get(r.id))))
 if(!advice.length) advice.push('优先考虑与当前目标和专业方向相关的课程')
 const edges=checked.filter(r=>r.required).map(r=>[r.id,r.required])
 const user={专业:main.name,年级:ctx.当前年级,进度:ctx.学业进度,学期绩点:ctx.学期绩点,在修:active,
   已修字段:['课号','成绩','重修','满足要求'],已修:(ctx.重修核对||[]).map(c=>[c.code,c.grade,c.retry,c.met]),模拟:scenario}
 const joint={已满足必修:plan.filter(id=>passed.has(id)),未修必修:remaining,重修待核:plan.filter(id=>done.has(id)&&!passed.has(id)),
  已解锁:open.map(r=>r.id),锁定及缺项:locked.map(r=>[r.id,r.missing]),先修关系:edges,
  未核实:{prerequisite_status:'unverified',课号:checked.filter(r=>r.prerequisite_status==='unverified').map(r=>r.id)},对照:cross,模拟影响:effects}
 const constraints=q.match(/暑期不修课|不想延毕|大[一二三四]交换|数学基础弱|实习|交换|压力|平衡|撞课|读研|研究生|升学|留学|申研|计算机|经济学|数据科学|金融|会计|数学|辅修|转专业|重修|在修|毕业|高阶|方向|选修|必修|替代|后面|硕士|跨校|暑校|退课|先修|开课/g)||[]
 return {问题:[mode,...constraints,...mentioned].join(' '),模式:mode,用户状态:user,联合分析:joint,
   ...(ctx.互联网资料?.length?{互联网资料:ctx.互联网资料.slice(0,3).map(r=>({title:r.title,text:r.text.slice(0,350)}))}:{}),
   核对结论:[personal?personal+'。':'',advice.join('。')+'。']}
}
module.exports={build,check,guide,unknown}
