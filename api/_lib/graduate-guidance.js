'use strict'
const {clean}=require('./graduate-index')
const codeKey=c=>String(c||'').toUpperCase().replace(/[\s*-]/g,'')
const generic=/学科\/研究方向相关本科准备|学科.{0,8}相关本科准备|项目未列此具体|非正式先修|未列此课|背景(?:准备|参考)?候选|academic preparation|general background/i
const pending=/待核实课号|未核实课号|未收录课号|来源缺失|unmatched|unresolved/i
const families=[
 ['programming',/python|programming|编程|程式設計|程序设计|软件开发/,['数据处理与模型实现','資料處理與模型實作','Data processing and model implementation']],
 ['linear',/linear algebra|矩阵|線性代數|线性代数/,['矩阵运算与量化建模','矩陣運算與量化建模','Matrix methods and quantitative modelling']],
 ['statistics',/probability|statistics|statistical|概率|统计|統計|機率/,['数据推断与风险建模','資料推論與風險建模','Statistical inference and risk modelling']],
 ['calculus',/calculus|微积分|微積分|differential equation|微分方程/,['数学建模与优化基础','數學建模與最佳化基礎','Mathematical modelling and optimization']],
 ['analytics',/data analytics|data science|data mining|regression|business analytics|数据分析|資料分析|回归|迴歸|数据挖掘|資料探勘|商业分析|商業分析/,['实证分析与数据建模','實證分析與資料建模','Empirical analysis and data modelling']],
 ['ml',/machine learning|artificial intelligence|机器学习|機器學習|人工智能/,['机器学习与预测模型','機器學習與預測模型','Machine learning and predictive modelling']],
 ['finance',/financial|finance|investment|证券|證券|金融|投资|投資/,['金融业务与投资分析基础','金融業務與投資分析基礎','Financial markets and investment analysis']],
 ['economics',/economics|econometric|经济|經濟/,['经济模型与实证方法','經濟模型與實證方法','Economic models and empirical methods']],
 ['accounting',/accounting|会计|會計/,['财务报表与业务分析','財務報表與業務分析','Financial statements and business analysis']],
 ['database',/database|数据结构|資料結構|data structures|algorithm|算法|演算法|数据库|資料庫/,['数据组织与计算方法','資料組織與運算方法','Data organization and computational methods']]
]
const langs=(a)=>({zh:a[0],'zh-Hant':a[1],en:a[2]})
function family(r){
 const name=(r.en+' '+r.cn).toLowerCase()
 return families.find(f=>f[1].test(name))||['other',null,[r.cn+'相关专业基础',r.cn+'相關專業基礎',r.en+' foundations']]
}
function meaningful(x){return typeof x==='string'&&x.trim()&&!/^(?:[-—]|暂无|未知|未收录|待核实|未注明|n\/a|unknown)$/i.test(x.trim())}
function relevantRequirement(p,r){
 const req=String(r.requirement||'').trim()
 if(!req||generic.test(req)||/未见|未列|未明确|not (?:stated|required|specified)/i.test(req))return ''
 // Never turn a mapped WKU course into an officially required course. Use the
 // requirement topic only when the program itself contains evidence of it.
 const target=clean(p.prerequisites||'')
 const raw=clean(req)
 if(!target||generic.test(target)||/未列|未明确|未核实|无具体|未公布|not (?:listed|specified)/i.test(target))return ''
 if(raw.length>2&&(target.includes(raw)||raw.includes(target)))return req
 const f=family(r)
 return f[1]&&f[1].test(target)&&f[1].test(raw)?req:''
}
function practicalCourses(p,{status=null,lookup=null,limit=5,sanitize=(s,n)=>String(s||'').slice(0,n)}={}){
 if(!p)return []
 const list=[],used=new Set()
 const data=/technology|analytics|data science|computing|machine learning|金融科技|数据分析|資料分析|人工智能/i.test(p.name+' '+p.field)
 const groups=data?{statistics:28,programming:27,linear:26,analytics:25,ml:19,calculus:18,database:15,finance:8}:{calculus:23,statistics:22,finance:28,economics:26,linear:18,accounting:15,analytics:17,programming:16,ml:8,database:8}
 for(const r of p.candidates||[]){
  if(!/^[A-Z]{2,8} \d{4}[A-Z]?$/.test(r.code||'')||!r.cn||!r.en||!Number.isFinite(Number(r.credits))||Number(r.credits)<=0||Number(r.credits)>20||pending.test(r.status||''))continue
  const key=codeKey(r.code), [group,,reasons]=family(r), course=lookup?.(r.code)
  const req=sanitize(relevantRequirement(p,r),110)
  const standing=status?status.get(key)||'not_taken':null
  // Explicit requested and actual requirement-related courses come first.
  // Prefer foundation courses to specialized ones unless the foundation is already passed.
  const advanced=/\b(?:III|IV|advanced|machine learning|data mining)\b|进阶|進階|高等/i.test(r.en)
  const score=(r.highlighted?120:0)+(req?70:0)+(groups[group]||8)+(data&&/python/i.test(r.en)?3:0)+
    (standing==='not_taken'?8:standing==='active'?5:standing==='passed'?1:0)+(advanced?-4:4)
  const candidate={wkuCode:r.code,wkuCn:sanitize(r.cn,100),wkuEn:sanitize(r.en,100),credits:Number(r.credits),standing,
    taken:standing===null?null:standing==='passed',group,priority:0,requirementRelated:Boolean(req),targetRequirement:req,
    reason:langs(reasons.map(s=>sanitize(s,130))),wkuPrerequisite:sanitize(course?.prereq,1500)||null,wkuCorequisite:sanitize(course?.coreq,1500)||null,
    requisiteSource:course?.requisiteSource,requisiteStatus:course?.requisiteStatus,
    score,highlighted:Boolean(r.highlighted)}
  if(!candidate.wkuCn||!candidate.wkuEn)continue
  list.push(candidate)
 }
 list.sort((a,b)=>b.score-a.score||a.wkuCode.localeCompare(b.wkuCode))
 const selected=[],selectedGroups=new Set()
 const add=row=>{if(used.has(codeKey(row.wkuCode)))return;used.add(codeKey(row.wkuCode));selectedGroups.add(row.group);selected.push(row)}
 for(const r of list)if(selected.length<limit&&(r.highlighted||r.requirementRelated))add(r)
 for(const r of list)if(selected.length<limit&&!selectedGroups.has(r.group))add(r)
 for(const r of list)if(selected.length<Math.min(limit,3))add(r)
 // For foundational courses with known real WKU prerequisites, put the
 // selected prerequisite ahead of the dependent course; never invent availability.
 for(let j=0;j<selected.length;j++){
   const row=selected[j],pre=row.wkuPrerequisite
   if(!pre)continue
   const idx=selected.findIndex((other,i)=>i>j&&pre.replaceAll('*',' ').includes(other.wkuCode))
   if(idx>=0){const first=selected.splice(idx,1)[0];selected.splice(j,0,first)}
 }
 return selected.map(({score,highlighted,...c},i)=>({...c,priority:i+1}))
}
function officialLinks(p){
 if(!p)return []
 const seen=new Set(), domains=(p.domains||[]).filter(d=>/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(d))
 return [...(p.references||[]),...(p.supplements||[])].flatMap(r=>{
   try{
     const u=new URL(r.url)
     if(u.protocol!=='https:'||u.username||u.password||u.href.length>800||!domains.some(d=>u.hostname===d||u.hostname.endsWith('.'+d))||seen.has(u.href))return []
     seen.add(u.href);return [{role:r.role,url:u.href}]
   }catch{return []}
 }).slice(0,5)
}
function gpaThreshold(p,year){
 if(!p||!p.supplements?.length)return null
 const target=String(p.academic||'').match(/\b2[.:]([12])\b/)
 if(!target)return null
 const source=p.supplements.find(s=>s.role==='wku_qualification_equivalency'&&/温州肯恩大学|Wenzhou.Kean University/i.test(s.fact||'')&&
    officialLinks(p).some(l=>l.url===s.url)&&(!year||String(s.year)===year))
 if(!source)return null
 const score=[...String(source.fact).matchAll(/GPA\s*([0-4](?:\.\d{1,2})?)\s*对应英国\s*2:([12])/gi)].find(m=>m[2]===target[1])
 const n=score?Number(score[1]):NaN
 return Number.isFinite(n)&&n>0&&n<=4?{threshold:n,source:source.url,degree:'2:'+target[1]}:null
}
module.exports={practicalCourses,meaningful,officialLinks,gpaThreshold,relevantRequirement}
