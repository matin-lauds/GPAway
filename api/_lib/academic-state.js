'use strict'
const {supabaseRest}=require('./supabase')
const dashboard=require('./dashboard.cjs')
const grade=/^(?:[A-F][+-]?|NP|W|P|I|100|\d{1,2}(?:\.\d{1,2})?)$/
// 转换数值并处理无效输入。
const number=n=>Number.isFinite(n)?Number(n.toFixed(2)):null
// 整理学业状态。
function academicState(state,question,scenario={},gradeTotals){
 const empty={summaries:[],academic:{}}
 if(!state) return empty
 let view
 try{view=dashboard(state)}catch(error){
   // 只标记站内档案的解码错误，网络和权限错误仍由原来的读取流程处理。
   if(gradeTotals)error.invalidAcademicState=true
   throw error
 }
 const {Core,data,studyRows,snapshot,registrationCourse,estimate,minorPlans,courseKey,courseFlags}=view
 const term=Core.currentTermKey(data)
 const rows=studyRows()
 // Include completed standalone and plan records without a registration term.
 const seen=new Set(rows.filter(c=>c.side==='美方').map(c=>c.id))
 for(const id of Object.keys(data.US.records)){
   if(seen.has(id)) continue
   const c=registrationCourse(id)
   if(c?.status===2) rows.push({...c,side:'美方',id})
 }
 const summaries=rows.length?snapshot(gradeTotals):[]
 const rules=Core.parseRules(data.US.rules)
 if(gradeTotals){
   for(const system of ['US','China']){
     const source=data[system].rules
     const scale=system==='US'?rules:Core.parseRules(source)
     const totals=gradeTotals[system]||={qualityPoints:0,gradedCredits:0,gpa:null}
     const letters=scale.filter(r=>/^[A-F][+-]?$/.test(r.key) && Number.isFinite(r.point))
     totals.letters=Object.fromEntries(letters.map(r=>[r.key,r.point]))
     const points=scale.map(r=>r.point).filter(Number.isFinite)
     totals.maxPoint=points.length?Math.max(...points):null
     // 与站内成绩编辑使用相同的数字区间和中方等第换算。未匹配与明确排除绩点分开处理。
     totals.scenarioPoint=(grade,code)=>{
       let rule=Core.matchGrade(scale,grade)
       if(!rule && /^\d+(?:\.\d+)?$/.test(grade)){
         const mapped=Core.convertScore(grade,system,source,scale).grade
         if(mapped)rule=Core.matchGrade(scale,mapped)
       }
       if(!rule)return undefined
       return courseFlags({code}).countsGpa ? rule.point : null
     }
      // Reuse the dashboard forecast for a pending retake. Its row key and
      // original weight stay private, just like the other calculator inputs.
      totals.retakeEstimate=(code,letter)=>{
        const matches=estimate(system,new Map()).rows.filter(r=>r.retryTerm && courseKey(r.code)===courseKey(code))
        if(matches.length!==1)return
        const {count,value}=estimate(system,new Map([[matches[0].key,letter]]))
        if(count===1&&Number.isFinite(Number(value)))return Number(value)
      }
   }
 }
 const academic={major:data.major,term}
 if(!rows.length&&!data.major&&!term&&!scenario?.US?.length&&!scenario?.China?.length) return empty
 academic.courses=rows.map(c=>[c.side,c.status,c.code||c.id,
   grade.test(c.grade)?c.grade:null,c.credits,c.countsCredits,c.countsGpa,c.term,
   c.side==='中方'?c.id:null])
 academic.retake=[]
 if(/重修|挂科/.test(question)||require('./study-intent').mode(question)){
   const checked=new Set()
   for(const c of rows){
     if(c.status!==2||!grade.test(c.grade)||!require('./study').knownCourse(c.code)) continue
     const system=c.side==='美方'?'US':'China'
     // The Matins profile lists all attempts under courses, but eligibility
     // refers to the effective grade, not every historical failing attempt.
     const record=system==='US'?registrationCourse(c.id,gradeTotals?undefined:c.term):Core.getRecord(data,system,c.id)
     if(gradeTotals){
       const key=system+'/'+c.id
       if(checked.has(key))continue
       checked.add(key)
     }
     const course=Core.findCourse(system,c.id)
     const result=Core.courseResult(record,Core.parseRules(data[system].rules),course)
     const effective=gradeTotals?(record.letterGrade||record.grade||record.score):c.grade
     if(!grade.test(effective))continue
     const pending=record.retakes?.at(-1)
     const credits=gradeTotals&&system==='US'?record.credits:c.credits
     academic.retake.push({side:c.side,code:c.code,grade:effective,met:result.requirementMet,retry:result.needsRetake,
       ...(gradeTotals&&pending&&!pending.grade?.trim()?{pending:true}:{}),
       earned:result.earnsCredit&&c.countsCredits&&Number.isFinite(credits)?credits:0})
   }
 }
 const terms={}
 for(const [key,ids] of Object.entries(data.registrations||{})){
   if(!/^[0-3]-[春夏秋冬]季$/.test(key)) continue
   const courses=[...new Set(ids)].map(id=>registrationCourse(id,key)).filter(Boolean)
     .map(c=>({...c,...Core.courseResult(c,rules,c)}))
   const gpa=number(Core.summarize(courses).gpa)
   if(gpa!==null) terms[key]=gpa
 }
 academic.terms=terms
 academic.minors=[]
 for(const m of minorPlans){
   if(!question.includes(m.name.replace(/学$/,''))&&!question.toLowerCase().includes(m.source.toLowerCase())&&m.source!==scenario?.minor) continue
   const met=new Set()
   for(const g of m.groups){
     for(const id of [...(g.courses||[]).map(row=>row[0]),...(g.slotIds||[])]){
       const record=Core.getRecord(data,'US',id)
       const course=Core.findCourse('US',id)
       if(Core.courseResult(record,rules,{...course,minimum:m.minimum}).requirementMet)
         met.add(courseKey(record.courseCode||id))
     }
   }
   academic.minors.push({方向:m.name,达到最低成绩门数:met.size})
 }
 academic.forecast=[]
 for(const system of ['US','China']){
   const pairs=scenario?.[system]
   if(!Array.isArray(pairs)||!pairs.length||pairs.length>200) continue
   const picks=new Map(pairs.filter(p=>Array.isArray(p)&&typeof p[0]==='string'&&p[0].length<256&&typeof p[1]==='string'&&grade.test(p[1])))
   const {count,value,rows,letters}=estimate(system,picks)
   if(!count) continue
   const selected=rows.filter(r=>letters.some(l=>l.key===picks.get(r.key)))
   academic.forecast.push({体系:system==='US'?'美方':'中方',预设门数:count,模拟累计绩点:value==='—'?null:Number(value),
     假设:selected.map(r=>[require('./study').knownCourse(r.code)?r.code:null,picks.get(r.key)])})
 }
 if(require('./study-intent').mode(question)&&/如果|假如|假设|模拟|重修后|退课/.test(question)){
   const match=question.toUpperCase().match(/\b([A-Z]{2,7})[ *-]*(\d{4}[A-Z]?)/)
   const candidates=rows.filter(c=>c.side==='美方'&&(match?(c.code||c.id)===match[1]+' '+match[2]:c.status===1))
   const letter=/退课|退选/.test(question)?'W':question.toUpperCase().match(/(?:拿到?|得了?|改成|重修后?|成绩为|变成|考了?)\s*(NP|[A-FWP][+-]?)(?![A-Z])/u)?.[1]
   if(letter&&candidates.length===1){
     const c=candidates[0]
     if([1,2].includes(c.status)&&state.US?.records&&c.id===c.code){
       const copy=structuredClone(state)
       copy.US.records[c.id]={credit:0,confirmed:true,visits:0,minutes:0,requirement:'',notes:'',...copy.US.records[c.id],status:2,grade:letter}
       const simulated=academicState(copy,'重修核对')
       const result=simulated.academic.retake.find(r=>r.code===c.code&&r.grade===letter)
       const stats=simulated.summaries.find(s=>s.system==='US')
       if(result&&stats) academic.hypothesis={...result,remaining:stats.remaining,gpa:stats.gpa}
     }
   }
 }
 return {academic,summaries}
}
// 从存储加载学业记录。
async function loadAcademic(auth,question,scenario,revision,read=supabaseRest,gradeTotals){
 const result=await read(auth.env,'/rest/v1/gpaway_account_state?select=state,revision&user_id=eq.'+encodeURIComponent(auth.user.id)+'&limit=1',
   {headers:{apikey:auth.env.publicKey,Authorization:auth.bearer}})
 if(!result.ok) throw Error('Academic data unavailable')
 const rows=await result.json()
 if(!Array.isArray(rows)||rows.length>1||revision!=null&&revision!==rows[0]?.revision) throw Error('Academic state changed')
 const state=rows[0]?.state
 return {...academicState(state,question,scenario,gradeTotals),enrollmentYear:state?.enrollmentYear}
}
module.exports={academicState,loadAcademic}
