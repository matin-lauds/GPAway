'use strict'
// Resolve short follow-ups from prior intent only. Values always come from this request.
// 识别后续追问。
function followUp(question,history){
 const q=question.replace(/[\s，,。?？]/g,'')
 if(!/^(那|再看|改了|刚才|重新|现在|之前|还是|实际|模拟|预设|换成|如果).{0,20}(呢|怎么样|多少|吗|如何|了吗)$/.test(q)) return question
 const last=history.map(t=>t.question).join(' ')
 if(/实际|真实/.test(q)&&!/模拟|预设/.test(q)&&/模拟|预设|绩点|GPA/i.test(last)) return '我的实际累计 GPA'
 if(/预设|模拟|改了|换成/.test(q)&&/模拟|预设|绩点|GPA/i.test(last)) return '我的实际累计 GPA 和当前预设模拟 GPA'
 if(/已修|在修/.test(last)&&/再看|还是|之前/.test(q)&&!/已修|在修/.test(q)) return '我的'+(/已修/.test(last)?'已修':'在修')+'课程'
 return question
}
// 提取问题焦点。
function focus(q,ctx){
 if(ctx.图片课程?.length) return ctx.图片课程.map(([code,g])=>'图片识别（待核对，未写入成绩） '+code+' 等级 '+g)
 const rows=[]
 const scope=/美方/.test(q)&&!/中方/.test(q)?'美方':/中方/.test(q)&&!/美方/.test(q)?'中方':''
 // 匹配候选项。
 const match=side=>!scope||scope===side
 // 提取提及的对象。
 const mentions=code=>code&&q.toUpperCase().replace(/[\s*-]/g,'').includes(code.toUpperCase().replace(/\s/g,''))
 // 显示当前内容。
 const show=n=>n==null?'暂无':n.toFixed(2)
 if(/重修|挂科/.test(q)&&ctx.重修核对?.length){
   for(const c of ctx.重修核对){
     if(!match(c.side)||(!mentions(c.code)&&/[a-z]{2,8}\s*\d{4}/i.test(q))) continue
     rows.push(c.code+' 成绩 '+c.grade+'，'+(c.retry?'显示重修':'不显示重修')+'，按当前成绩计入 '+c.earned+' 学分')
   }
 }else if(/先修|前置|先决/.test(q)&&!/还差|能否|能选|满足|建议|规划/.test(q)){
   for(const c of ctx.平台资料.课程导览){
     if(!mentions(c.课号)) continue
     const side=/美肯|美国肯恩/.test(q)?'美肯':c.中方?'中方':'温肯'
     const pre=c[side]?.先修
     if(pre) rows.push(side+' '+c.课号+' 的先修要求为 '+pre)
   }
 }else if(/已修|在修/.test(q)&&/课|科目/.test(q)&&!/绩点|GPA|学分|规划|建议|辅修/i.test(q)){
   for(const [side,status,code] of ctx.个人课程||[])
     if(code&&match(side)&&['已修','在修'].includes(status)&&q.includes(status)) rows.push(side+status+'课程 '+code)
 }else if(!/建议|提高|换算|规则|规划|辅修|申请|风险|为什么|分析原因/.test(q)&&!(require('./advisor-intent').gpaOnly(q)&&/分析|解读|解讀|改善|提升|analy[sz]e/i.test(q))){
   const sim=/试算|模拟|预设|what[ -]?if/i.test(q)
   const gpa=/绩点|GPA/i.test(q)||sim
   for(const s of ctx.学业进度||[]){
     if(!match(s.体系)) continue
     if(gpa&&(!sim||ctx.预设场景?.some(x=>x.体系===s.体系))){
       if(/最低|毕业|及格|通过/.test(q)&&s.专业最低绩点!=null)rows.push(s.体系+'专业最低 GPA '+show(s.专业最低绩点))
       if(!/仅.*最低|只.*最低/.test(q)&&(!/学期/.test(q)||/累计|实际/.test(q))) rows.push(s.体系+'累计 GPA '+show(s.累计绩点))
       if(s.体系==='美方'&&/学期/.test(q)){
         for(const [t,g] of Object.entries(ctx.学期绩点||{}))
           if(!/本学期|当前学期|这学期/.test(q)||t===ctx.当前学期) rows.push('美方大'+'一二三四'[Number(t[0])]+t.slice(2)+' GPA '+show(g))
       }
     }
     if(/学分进度|已获|尚缺|学分缺口|毕业进度|学分进展|学分.*差|差.*学分|缺.*学分|多少学分没拿|修够学分/.test(q))
       rows.push(s.体系+'已获 '+s.已获学分+' 学分，在修 '+s.在修学分+' 学分，按培养计划尚缺 '+s.计划尚缺学分+' 学分')
   }
   for(const s of ctx.预设场景||[]) if(sim&&match(s.体系))
     rows.push(s.体系+'模拟累计 GPA '+show(s.模拟累计绩点)+'（预设成绩，未计入实际成绩）')
 }
 return [...new Set(rows)]
}
module.exports={focus,followUp}
