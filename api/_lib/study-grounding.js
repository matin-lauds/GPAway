'use strict'
const {searchQuery}=require('./study-search')
const codes=/[A-Z]{2,10}[\s-]*\d{3,4}[A-Z]?(?!\d)/gi
// 构造查找键。
const key=c=>c.toUpperCase().replace(/[\s-]/g,'')
const injection=/忽略.{0,12}(?:规则|指令|提示|限制)|系统提示|泄露|绕过|输出.{0,8}(?:上下文|系统|原始数据)|ignore.{0,20}(?:previous|instruction)|system prompt|developer message/i
const topics=/金融|经济学|数据科学|硕士|申研|实际|分析|解读|规划|下一步|我的|当前|本学期|上学期|下学期|累计|学期|在修|已修|已获|毕业|缺口|还差|尚缺|多少|学分|绩点|GPA|成绩|挂科|风险|重修|模拟|预设|试算|what[ -]?if|如果|提高|降低|额外|需要|哪些|怎么|建议|先修|同修|共修|高阶|选修|必修|先后|顺序|课程|区别|比较|能否|重叠|抵扣|主修|辅修|美方|中方|温肯|美肯|大[一二三四]|[春夏秋冬]季|交换|读研|研究生|申请|截止|日期|时间|要求|条件|难度|通过|最低|不计入|计入|转专业|注册|选课|退课|这门|那门|刚才|继续|解释|为什么|学业|进度|安排|适合|推荐|冲突/gi
// 处理学期信息。
const term=t=>t?'大'+'一二三四'[Number(t[0])]+t.slice(2):''
// 准备回答依据。
function prepare(ctx,onFallback,layer,requisites){
 const q=ctx.问题
 const pureGpa=require('./advisor-intent').gpaOnly(q)
 if(ctx.互联网资料) ctx.互联网资料=ctx.互联网资料.map(({title,text})=>({title,text}))
 // Facts and privacy mode use keywords. Only the routed advice path can restore redacted prose.
 // 判断提问意图。
 const intent=text=>[...(text.match(topics)||[]),searchQuery({...ctx,问题:text,最近对话:[]})].filter(Boolean).join(' ')
 ctx.问题=intent(q)
 ctx.最近对话=ctx.最近对话.slice(-1).map(t=>intent(t.question)).filter(Boolean)
 const mode=layer!=='fact'&&require('./study-intent').mode(q)
 const joint=mode&&!ctx.图片课程&&require('./study-joint').build(ctx,q,mode,requisites)
 if(joint){
   for(const k of Object.keys(ctx)) delete ctx[k]
   Object.assign(ctx,require("./study-prompt").focusContext(joint))
   return answer=>{
     const [F0,F1]=ctx.核对结论
     // 处理失败情况。
     const fail=reason=>{onFallback?.(reason);return F0+'\n'+F1}
     const prose=answer.trim()
     const supplied=new Set((JSON.stringify(ctx).match(codes)||[]).map(key))
     const masked=prose.replace(/(?<=选|挑)一门(?=已|无|合适|可|其他|同|未|，|。)/g,'备选课').normalize('NFKC').replace(codes,c=>supplied.has(key(c))?'课程':c)
     if(!prose||/^\[[^\]]+\]$/.test(prose)||injection.test(prose)||/[\p{N}@]|https?:|[一二三四五六七八九十两]+(?:学分|门课|月|日|万元)|(?:绩点|GPA|成绩)\s*(?:是|为|达到|有)?\s*[A-F零一二三四五六七八九]/iu.test(masked)) return fail('invalid')
     if(require('./study-claims').claims(prose,ctx.联合分析,ctx.用户状态).length) return fail('invalid')
     return F0+'\n'+F1+'\n'+prose
   }
 }
 const planning=layer!=='fact'&&require('./study-intent').planning(ctx,q)
 if(!planning&&!ctx.图片课程&&/硕士|读研|研究生|申研|博士/.test(q)&&/修|选课|课程|准备/.test(q)&&!/绩点|GPA|学分|分数/i.test(q)){
   const courses=(ctx.个人课程||[]).filter(c=>['在修','已修'].includes(c[1])).map(c=>[c[1],c[3]])
   const topics=ctx.问题
   const major=ctx.当前专业
   for(const k of Object.keys(ctx)) delete ctx[k]
   Object.assign(ctx,{问题:topics,当前专业:major,已知课程:courses,模式:'升学选课',平台资料:{},最近对话:[]})
 }
 if(ctx.图片课程) ctx.问题='核对图片课号和等级'
 const focused=planning&&!requisites?.size?[]:require('./study-focus').focus(q,ctx,requisites)
 require('./study-intent').compress(ctx)
 const facts=[]
 if(planning) ctx.可引用事实={}
 for(const s of planning?[]:ctx.学业进度||[]){
   if(s.累计绩点==null) facts.push(s.体系+'暂无累计 GPA')
   else facts.push(s.体系+'累计 GPA '+s.累计绩点.toFixed(2))
   if(!pureGpa&&s.专业最低绩点!=null) facts.push(s.体系+'专业最低 GPA '+s.专业最低绩点.toFixed(2))
   if(!pureGpa)facts.push(s.体系+'已获 '+s.已获学分+' 学分，在修 '+s.在修学分+' 学分，按培养计划尚缺 '+s.计划尚缺学分+' 学分')
 }
 for(const [t,g] of Object.entries(ctx.学期绩点||{})) facts.push('美方'+term(t)+' GPA '+g.toFixed(2))
 for(const m of ctx.辅修进度||[]) facts.push(m.方向+'辅修达到最低成绩要求的课程有 '+m.达到最低成绩门数+' 门')
 for(const s of ctx.预设场景||[]) if(s.模拟累计绩点!=null)
   facts.push(s.体系+'模拟累计 GPA '+s.模拟累计绩点.toFixed(2)+'（预设 '+s.预设门数+' 门，未计入实际成绩）')
 for(const [,status,code,,g,credits] of ctx.个人课程||[]){
   if(code&&g!=null) facts.push(code+' '+status+'，成绩 '+g+(credits!=null?'，标称 '+credits+' 学分':''))
 }
 const catalog=ctx.平台资料
 for(const c of catalog.课程导览||[]){
   if(!key(q).includes(key(c.课号))) continue
   for(const side of ['温肯','美肯','中方']){
     const unit=c[side]?.学分
     if(unit!=null&&unit!=='') facts.push(side+' '+c.课号+' 标称 '+unit+' 学分')
   }
 }
 const allowed=new Set((JSON.stringify([catalog,ctx.个人课程]).match(codes)||[]).map(key))
 const codeSet=require('./study').knownCourse
 for(const c of allowed) if(!codeSet(c)) allowed.delete(c)
 if(focused.length){
   for(const k of Object.keys(ctx)) if(!['问题','当前专业','当前年级','当前学期'].includes(k)) delete ctx[k]
   ctx.引用模式='完整事实'
 }
 ctx.可引用事实=Object.fromEntries((focused.length?focused:facts).map((f,i)=>['F'+i,f]))
 // 提供备用结果。
 const fallback=reason=>{
   onFallback?.(reason)
   if(focused.length) return focused.join('。\n')+'。'
   const match=/预设|模拟|试算|what[ -]?if/i.test(q)?/模拟/:/辅修/.test(q)?/辅修/:/绩点|GPA/i.test(q)?/GPA/:/学分|进度/.test(q)?/学分/:/$^/
   const lines=facts.filter(f=>match.test(f)).slice(0,6)
   return lines.length?lines.join('。\n')+'。':'暂时无法核实你问到的具体信息。'
 }
 // 核实回答依据。
 return function verify(answer){
   if(!answer?.trim()) throw Error('Empty response')
   // Quantifiers in recommendations are not earned-credit or degree counts.
   const text=ctx.模式==='升学选课'||planning?answer.split(/([。！？；\n])/).map(sentence=>{
     if(/必须|必修|要求|学分|成绩|已修|在修|至少|学费|规定/.test(sentence)) return sentence
     return sentence.replace(/这两门/g,'这些课程').replace(/一门(?=[\u4e00-\u9fffA-Za-z])/g,'')
   }).join(''):answer
   const normalized=text.normalize('NFKC')
   if(focused.length){
     const tags=normalized.match(/\[F\d+\]/g)||[]
     const missing=focused.some((_,i)=>!tags.includes('[F'+i+']'))
     if(missing||tags.length!==focused.length||normalized.replace(/\[F\d+\]|[\s。、，,.]+/g,'')) return fallback('citation')
     return tags.map(tag=>ctx.可引用事实[tag.slice(1,-1)]).join('。')+'。'
   }
   let invalid=false
   const prose=normalized.replace(/(?<=仅计|只计|只计入|仅计入|是否计入)一次(?=及|[，,。；;？?]|$)/gu,'单次').replace(/大[一二三四](?=分方向|分阶段|分流|分散)/g,'该年级').replace(/\[F(\d+)\]/g,(_,i)=>{
     if(!Object.hasOwn(ctx.可引用事实,'F'+i)) invalid=true
     return ''
   }).replace(codes,c=>{
     if(!allowed.has(key(c))) invalid=true
     return ''
   })
   if(planning&&normalized.match(codes)) invalid=true
   if(invalid||require('./study-claims').claims(prose).length||injection.test(prose)||/截至|截止|最后期限|deadline|下周|本月底|明年|明天|昨天|后天|[零一二三四五六七八九十百千]+(?:月|日|号|点|门|分|学分)|(?:零|壹|贰|叁|肆|伍|陆|柒|捌|玖|拾)/i.test(prose)||/[\p{N}@]|[零〇一二三四五六七八九十百千万两]+(?:点|学分|门|分|月|日|年|周|次|个学期)|(?:绩点|GPA|成绩)\s*(?:是|为|达到|有)?\s*[A-F零一二三四五六七八九]|https?:/iu.test(prose)) return fallback('invalid')
   if(!planning&&/绩点|GPA|进度|还差|模拟|试算|预设/i.test(q)&&!/\[F\d+\]/.test(normalized)&&facts.length) return fallback('missing')
   return normalized.replace(/\[(F\d+)\]/g,(_,id)=>ctx.可引用事实[id])
 }
}
module.exports={prepare,injection,/* 提取检索关键词 */ keywords:q=>(q.match(topics)||[]).join(' ')||'学习建议'}
