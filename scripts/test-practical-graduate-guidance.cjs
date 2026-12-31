'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm')
const {readFileSync}=require('node:fs')
const {resolve,dirname}=require('node:path')
const {brotliCompressSync}=require('node:zlib')
// Public, real project facts sampled via the read-only published QS graduate RPC
// 2026-12-29. Condensed to the exact fields under test; no account data.
const programs={
 FTDA:{id:268,name:'Master of Science in Financial Technology and Data Analytics',degree:'MSc(FTDA)',field:'School of Computing and Data Science',academic:'工程或理科学士或同等',prerequisites:'工程或理科学士或同等',gre:'项目页未核实；不等于豁免',domains:['portal.hku.hk'],school:'香港大学（HKU）',schoolEn:'The University of Hong Kong',intake:'September 2027',rank:'11',quality:'已录部分明细，非全校完整',notes:'收录项目约274个',references:[{role:'program',url:'https://portal.hku.hk/tpg-admissions/programme-details?programme=master-of-science-in-financial-technology-and-data-analytics-cds&mode=0'}]},
 MFF:{id:268,name:'Master of Finance in Financial Technology',degree:'MFFinTech',field:'HKU Business School',academic:'本科学位或同等学历',prerequisites:'',domains:['portal.hku.hk'],school:'香港大学（HKU）',schoolEn:'The University of Hong Kong',intake:'September 2027'},
 Glasgow:{id:231,name:'Finance & Management',degree:'MSc',field:'business; economics; management',school:'格拉斯哥大学',schoolEn:'University of Glasgow',academic:'英国原制 2.1荣誉学位或学校认可对应资格；任意本科',prerequisites:'任意本科',intake:'September 2027',domains:['gla.ac.uk'],references:[{role:'program',url:'https://www.gla.ac.uk/postgraduate/taught/financemanagement/'}],supplements:[
 {role:'programme_entry_requirement',year:'2027',date:'2026-12-28',fact:'Finance & Management MSc 的学术入口要求为英国 2:1 荣誉学位或非英国同等学历，本科专业不限。',url:'https://www.gla.ac.uk/postgraduate/taught/financemanagement/#entryrequirements'},
 {role:'wku_qualification_equivalency',year:'2027',date:'2026-12-28',fact:'格拉斯哥大学2027中国认可院校表第14页TNE栏明确列温州肯恩大学；该校 GPA 2.8 对应英国 2:1、GPA 2.6 对应英国 2:2。应选择目标项目实际要求的学位等级。',url:'https://www.gla.ac.uk/media/Media_1290754_smxx.pdf#page=14'}]},
 UCL:{id:365,name:'Economics MSc',degree:'MSc',field:'经济学',school:'伦敦大学学院',schoolEn:'UCL',academic:'2:1经济学本科且定量成分显著；统计、数学、物理等其他定量背景按等值个案。',prerequisites:'较强的定量课程背景。',gre:'本科主要或全部在英国境外完成，必须上传GRE General成绩，定量≥162。',domains:['ucl.ac.uk'],intake:'September 2027'}
}
const courses=[['MATH 2415','微积分 I','Calculus I',4],['MATH 2416','微积分 II','Calculus II',4],['MATH 2995','矩阵与线性代数','Matrix & Linear Algebra',3],['MATH 2526','应用统计学 I','Applied Statistics I',3],['MATH 3544','概率论与数理统计','Probability & Mathematical Statistics',3],['MATH 3710','数据分析基础','Foundations of Data Analytics',3],['MATH 3790','应用机器学习','Applied Machine Learning',3],['CPS 2231','计算机程序设计','Computer Programming',4],['CPS 3320','Python 程序设计','Python Programming',3]]
programs.FTDA.candidates=courses.map(([code,cn,en,credits])=>({code,cn,en,credits,requirement:'学科/研究方向相关本科准备；项目未列此具体WKU课程为硬性先修',strength:'背景准备候选；非正式先修',reason:'所列温肯真实课程主题适合作该专业学习准备，不能证明必修、同等学分、专业学位或执照。',status:'候选对照，须经院校确认'}))
programs.FTDA.candidates.push({...programs.FTDA.candidates[0]}, {...programs.FTDA.candidates[0],code:'BAD 0000',status:'未核实课号'})
const schools=[[268,'11','香港大学（HKU）','The University of Hong Kong','Hong Kong SAR','','已录部分明细，非全校完整',274,['portal.hku.hk']],
 [231,'80','格拉斯哥大学','University of Glasgow','United Kingdom','','',412,['gla.ac.uk']],
 [365,'=8','伦敦大学学院','UCL','United Kingdom','','',635,['ucl.ac.uk']]]
const bundle='a'.repeat(64),pages={schools,wku:Object.fromEntries(courses.map(([code,...r])=>[code,r]))}
function pack(rows){
 const dict=[],index=v=>{let i=dict.indexOf(v||'');if(i<0)i=dict.push(v||'')-1;return i},maps=[],entries=[]
 for(const p of rows){
   const fields=['name','degree','field','intake','duration','mode','checked','quality','notes','status','academic','prerequisites','gre','gmat','ielts','toefl','experience','other','deadline','fee','amount','amountKind','currency','feeBasis','feeChecked'].map(k=>index(p[k]))
   const ids=(p.candidates||[]).map(r=>maps.push([r.code,r.requirement,r.strength,r.reason,r.status,'2026-12-28','','',''].map(index))-1)
   entries.push([fields,(p.references||[]).map(r=>[index(r.role),index(r.url)]),ids,(p.supplements||[]).map(s=>[s.role,s.year,s.date,s.fact,s.url]),[]])
 }
 return [dict,maps,entries]
}
for(const school of schools){
 const list=Object.values(programs).filter(p=>p.id===school[0]);pages['s-'+school[0]]=[list.map((p,i)=>[p.name,p.degree,p.field,0,i]),[]];pages['p-'+school[0]+'-0']=pack(list)
}
// Use the actual entry code, with only external data access and model/provider
// dependencies substituted. Never call a paid model or a user account.
const root=resolve(__dirname,'..'),cache=new Map(),state={rpc:[],kb:0,academic:0}
const snap={summaries:[{system:'US',gpa:2.7,minimum:2.0,completed:42,remaining:77,inProgress:12,unmatched:3}],academic:{courses:[['美方',2,'MATH 2415','B',4,true,true,'0-秋季']],terms:{'0-秋季':2.7}}}
const stubs={
 'api/_lib/matins-weights.json':require('../api/_lib/matins-weights.json'),
 'api/_lib/matins-privacy-weights.json':require('../api/_lib/matins-privacy-weights.json'),
 'api/_lib/supabase':{supabaseRest:async (_env,path,opts)=>{
    assert.equal(path,'/rest/v1/rpc/gpaway_graduate_pages');const body=opts.body;state.rpc.push(...body.p_parts)
    return {ok:true,json:async()=>body.p_parts.filter(k=>pages[k]).map(part=>({part,bundle,payload:brotliCompressSync(Buffer.from(JSON.stringify(pages[part]))).toString('base64')}))}
 }},
 'api/_lib/kb-search':{searchSharedKnowledge:async()=>{state.kb++;return {chunks:[],structured:[]}}},
 'api/_lib/study-search':{searchQuery:()=>''},
 'api/_lib/kb-parser':{sanitizeUntrustedText:s=>({text:s,injectionDetected:/ignore all previous instructions/i.test(s)})},
 'api/_lib/academic-state':{loadAcademic:async()=>{state.academic++;return snap}},
 'api/_lib/dashboard.cjs':{},
 'api/_lib/study-public.json':{china:[],majors:{},minors:[]},
 'api/_lib/keanwise-catalog':{requisitesFor:require('./support/test-kw-requisites.cjs').courseResolver({'CPS 3320':['CPS*2231']})},
 'assets/course-data.json':courses.map(([id,cn,en,credit])=>({id,w:{cn,en,credit,...(id==='CPS 3320'?{pre:'OLD 0000'}:{})}})),
 'assets/kean-minors.json':[],
 'api/_lib/plan-rules':{standing:r=>r.status===2&&r.grade!=='F'?'passed':r.status===1?'active':r.status===3?'planned':'unknown'},
 'api/_lib/ai-guard':{guardStream:(_system,write)=>({push:write,finish(){}})}
}
function load(rel){
 rel=rel.replaceAll('\\','/').replace(/\.js$/,'');if(Object.hasOwn(stubs,rel))return stubs[rel]
 if(cache.has(rel))return cache.get(rel).exports
 const path=resolve(root,rel+'.js'),mod={exports:{}};cache.set(rel,mod)
 const req=name=>name.startsWith('node:')?require(name):name.startsWith('.')?load(resolve(dirname(path),name).slice(root.length+1)):require(name)
 vm.runInThisContext('(function(module,exports,require){'+readFileSync(path,'utf8')+'\n})',{filename:path})(mod,mod.exports,req)
 return mod.exports
}
const env={serviceKey:'fixture'},auth={env,user:{id:'fixture'}}
const intent=load('api/_lib/advisor-intent'),index=load('api/_lib/graduate-index'),guidance=load('api/_lib/graduate-guidance'),research=load('api/_lib/ai-research'),tools=load('api/_lib/ai-tools'),reply=load('api/_lib/ai-reply')
const HKU='香港大学 Master of Science in Financial Technology and Data Analytics 有哪些先修课？'
test('Exact HKU FTDA program only; diversified actual WKU prep, not official mandatory requirements',async()=>{
 const result=await index.graduateSearch(env,{query:HKU})
 assert.deepEqual(result.programs.map(p=>p.name),[programs.FTDA.name])
 assert.equal((await index.graduateSearch(env,{query:HKU,program:programs.MFF.name,userQuery:HKU})).programs[0].name,programs.FTDA.name)
 assert.equal((await index.graduateSearch(env,{query:'港大 金融科技与数据分析硕士先修',program:'MSc(FTDA)'})).programs[0].name,programs.FTDA.name)
 const context=await research.researchForTurn(env,{question:HKU}).preflight()
 const text=JSON.stringify(context.context)
 assert.match(text,/工程或理科学士或同等/)
 assert.doesNotMatch(text,/收录|核验范围|补查状态|已录部分|September 2027|项目未列此具体|候选对照/)
 const out=await tools.executeTool('analyze_grad_admissions',{institution:'香港大学',program:programs.FTDA.name},{auth,question:HKU})
 assert.equal(out.card.program,programs.FTDA.name)
 assert.equal(out.card.hardRequirements.length,1)
 assert.equal(out.card.hardRequirements[0].status,null)
 assert.equal(out.card.prereqMappings.length,5)
 assert.equal(new Set(out.card.prereqMappings.map(c=>c.wkuCode)).size,5)
 assert(out.card.prereqMappings.some(c=>c.wkuCode==='CPS 3320'&&c.requisiteSource==='KeanWISE'&&c.wkuPrerequisite?.startsWith('CPS*2231')))
 assert(out.card.prereqMappings.some(c=>c.wkuCode==='MATH 2995'))
 assert(out.card.prereqMappings.some(c=>c.wkuCode==='MATH 2526'))
 assert(out.card.prereqMappings.every(c=>c.targetRequirement===''&&c.credits>0&&!c.requirementRelated))
 assert.equal(out.card.disclaimer,undefined);assert.equal(out.card.year,undefined)
 assert(!JSON.stringify(out.card).includes('Master of Finance in Financial Technology'))
})
test('Academic facts retained: Glasgow 2:1 needs 2.8 not 2.6, UCL GRE 162; exact requirement topic distinct from background',async()=>{
 const q='格拉斯哥大学 Finance & Management MSc 我的 GPA 2.70 能申请吗'
 const out=await tools.executeTool('analyze_grad_admissions',{institution:'Glasgow',program:'Finance & Management MSc'},{auth,question:q})
 assert.equal(out.card.hardRequirements[0].gpa4Scale,2.8);assert.equal(out.card.hardRequirements[0].status,'unmet')
 assert.equal(guidance.gpaThreshold(programs.Glasgow,'2028'),null)
 const r=await research.researchForTurn(env,{question:'UCL Economics MSc 的 GRE 要求'}).preflight()
 assert.match(JSON.stringify(r.context),/定量≥162/)
 assert.doesNotMatch(JSON.stringify(r.context),/收录|核验范围|补查状态/)
 const p={name:'Data Science',prerequisites:'Linear algebra',candidates:[{...programs.FTDA.candidates[2],requirement:'Linear algebra',strength:'高'}]}
 assert.equal(guidance.practicalCourses(p)[0].requirementRelated,true)
 assert(guidance.officialLinks(programs.Glasgow).some(l=>l.role==='wku_qualification_equivalency'))
})
test('School overview is not admissions; pure GPA does not export unrelated thresholds or graduation audit',async()=>{
 state.rpc.length=0;state.kb=0;state.academic=0
 const q='你知道香港大学吗'
 assert.equal(intent.overviewOnly(q),true)
 assert.equal(intent.overviewOnly('温州肯恩大学四年规划'),false)
 assert.equal(intent.overviewOnly('温州肯恩大学的 FIN 3310'),false)
 assert.equal(intent.allowTool('query_catalog_and_programs','温州肯恩大学 FIN 3310'),true)
 const r=await research.researchForTurn(env,{question:q}).preflight()
 assert.deepEqual(state.rpc,['schools']);assert.equal(state.kb,0);assert.equal(r.programs.length,0)
 assert.doesNotMatch(JSON.stringify(r.context),/274|收录|排名|项目|检索|补查/)
 assert.equal((await tools.executeTool('analyze_grad_admissions',{institution:'HKU'},{auth,question:q})).card,null)
 assert.equal(state.academic,0)
 assert.equal(intent.gpaOnly('GPA是什么'),false)
 const gpa='分析我自己的 GPA'
 const profile=await tools.executeTool('get_student_academic_profile',{},{auth,question:gpa})
 assert.equal(profile.result.usSummary.gpa,2.7);assert.equal(profile.result.usSummary.gradedCredits,4)
 assert.doesNotMatch(JSON.stringify(profile.result),/minimum|remaining|unmatched|retakeChecks/)
 assert.equal((await tools.executeTool('run_graduation_audit',{},{auth,question:gpa})).card,null)
 const min=await tools.executeTool('get_student_academic_profile',{},{auth,question:'我的毕业最低 GPA 是多少'})
 assert.equal(min.result.usSummary.minimum,2);assert(intent.allowTool('run_graduation_audit','我的毕业最低 GPA'))
})
test('Audit prose removed; useful prose/real database course and later headings preserved',()=>{
 const s='从这一轮检索到的公开信息来看，先修 MATH 2995。\n| 检索项 | 结果 |\n|---|---|\n| 站内共享知识库 | 0条，空白 |\n| 联网检索 | 未返回有效结果 |\n## 建议\nCPS 3320 与数据库课程可提升数据处理能力。'
 const clean=reply.cleanReply(s)
 assert.doesNotMatch(clean,/检索|知识库|0条|空白/)
 assert.match(clean,/先修 MATH 2995/);assert.match(clean,/CPS 3320 与数据库课程/)
 let streamed='';const out=reply.replyStream('',v=>streamed+=v)
 for(const chunk of s.match(/.{1,7}|\n/g)||[])out.push(chunk)
 out.finish()
 assert.equal(streamed.trim(),clean.trim())
})
test('Real card renderer in zh/en/zh-Hant hides generic and unknown status, keeps official name, useful reasons and course codes',async()=>{
 const out=await tools.executeTool('analyze_grad_admissions',{institution:'香港大学',program:programs.FTDA.name},{auth,question:HKU})
 const src=readFileSync(resolve(root,'assets/ai-workspace.js'),'utf8')
 const tr=src.slice(src.indexOf('  function tr(en)'),src.indexOf('  // 渲染行内标记。'))
 const render=src.slice(src.indexOf('    function renderCard('),src.indexOf("      if (card.type === 'plan_draft')"))+'\nreturn "";}'
 const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 for(const lang of ['zh','zh-Hant','en']){
  const ctx={window:{GPAwayI18n:{getLang:()=>lang,toTraditional:s=>s.replaceAll('课程','課程').replaceAll('建议','建議').replaceAll('准备','準備')}},document:{documentElement:{lang}},esc,isEn:()=>lang==='en'}
  const html=vm.runInNewContext(tr+'\n'+render+'\n(renderCard)',ctx)(out.card,0,0,vm.runInNewContext(tr+'\ntr('+String(lang==='en')+')',ctx))
  assert.match(html,/Master of Science in Financial Technology and Data Analytics/)
  assert.match(html,/CPS 3320/);assert.match(html,/MATH 2995/)
  assert.doesNotMatch(html,/无法确认|原始要求|候选参考|Unverified|Candidate WKU|学术要求须|September 2027|知识库/)
  assert.match(html,lang==='en'?/Suggested preparation courses/:lang==='zh-Hant'?/建議準備課程/:/建议准备课程/)
  if(lang==='en')assert.match(html,/Python Programming/)
 }
})
