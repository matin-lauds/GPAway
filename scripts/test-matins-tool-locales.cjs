'use strict'
const {facts,courseResolver}=require('./support/test-kw-requisites.cjs')
const catalog=require('../api/_lib/keanwise-catalog')
const requirement='ENG*1030 or equivalent and MATH*1000'
const {test,mock,after}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const {toTraditional}=require('../assets/i18n-zh-hant')
const {grades,majors}=require('../api/_lib/study-public.json')
const state={version:1,major:'finance',enrollmentYear:2026,currentTerm:'0-春季',registrations:{},
  US:{records:{},rules:grades.US},China:{records:{},rules:grades.China}}
const auth={env:{},user:{id:'student-fixture'}}
mock.method(require('../api/_lib/supabase'),'supabaseRest',async()=>({ok:true,json:async()=>[{state:structuredClone(state),revision:1}]}))
after(()=>mock.restoreAll())
const {executeTool}=require('../api/_lib/ai-tools')
const src=fs.readFileSync(require.resolve('../assets/ai-workspace.js'),'utf8')
const section=(from,to)=>src.slice(src.indexOf(from),src.indexOf(to,src.indexOf(from)))
const renderSource=[
  section('  function esc(s)','  function safeUrl('),
  section('  function tr(en)','  function renderInline('),
  section('    function archiveText(','    function renderHistoryListHtml('),
  section('    function scheduleDay(','    const transcriptViews='),
  section('    function transcriptTerm(','    function transcriptCard('),
  section('    function scheduleCard(','    function renderFeedbackBoxHtml('),
  '(card=>renderCard(card,0,0,tr(isEn())))'
].join('\n')
async function run(lang,name,question,args={}){
  const steps=[]
  const research={find:async()=>({programs:[],context:{}})}
  const {card,sources,result}=await executeTool(name,args,{auth,question,lang,research,emitStep:s=>steps.push(s)})
  assert.deepEqual(steps.map(s=>s.status),['running','done'])
  const progress=steps.map(s=>s.label).join('\n')
  if(lang==='en')assert.doesNotMatch(progress+' '+(sources[0]?.title||''),/\p{Script=Han}/u)
  if(lang==='zh-Hant')assert.equal(progress,toTraditional(progress))
  const view={messages:[{id:'fixture'}]}
  const render=vm.runInNewContext(renderSource,{window:{GPAwayI18n:{getLang:()=>lang,toTraditional}},isEn:()=>lang==='en',ICONS:{close:''},
    document:{documentElement:{lang,dataset:{lang}}},state:view})
  return {card,progress,result,render,view,html:render(card)}
}

test('毕业审核显示美方要求的范围，保留专业原名和中美双方学分统计',async()=>{
  const audit=lang=>run(lang,'run_graduation_audit','Which graduation requirements have I met?')
  const zh=await audit('zh'),hant=await audit('zh-Hant'),en=await audit('en')
  assert.match(zh.html,/美方毕业审核 · 金融学/)
  assert.match(hant.html,/美方畢業審核 · 金融學/)
  assert.match(hant.html,/已滿足課程/)
  assert.match(hant.html,/尚未滿足/)
  assert.match(en.html,/US degree audit · Finance \(International Finance\)/)
  assert.match(en.html,/eligibility is determined by the university/)
  assert.doesNotMatch(en.html,/\p{Script=Han}/u)
  for(const {card,progress} of [zh,hant,en]){
    assert.equal(card.major,majors.finance.name)
    for(const k of ['usSummary','cnSummary','met','inProgress','unmet'])assert.deepEqual(card[k],zh.card[k])
    assert.ok(progress.includes(String(card.unmet.length)))
  }
})

test('两方 GPA 卡区分所需平均绩点和每门等级相同的示例，保留自填名称',async()=>{
  const sample={courses:[{grade:'B',credits:3}]}
  for(const lang of ['zh','zh-Hant','en'])for(const system of ['US','China']){
    const args={system,targetGpa:3.5,plannedCredits:15,scenarios:[sample,{...sample,label:'A < B'}]}
    const {card,html}=await run(lang,'calculate_gpa_scenarios','Compare scenarios for a target GPA of 3.5',args)
    assert.match(html,system==='US'?/美方|United States/:/中方|Chinese-Side/)
    assert.match(html,/A &lt; B/)
    assert.equal(card.requiredAvg,3.5)
    assert.match(html,/>3\.5</)
    assert.match(html,/A- \(3\.7\)/)
    if(lang==='en'){
      assert.doesNotMatch(html,/\p{Script=Han}/u)
      assert.match(html,/If every grade is the same/)
    }
    if(lang==='zh-Hant')assert.match(html,/所需平均績點/)
  }
})

test('目录、档案、申请、排课及对比工具的进度提示遵循问答语言',async t=>{
  t.mock.method(catalog,'requisitesFor',courseResolver({'CPS 1032':[requirement]}))
  for(const lang of ['zh','zh-Hant','en']){
    const lookup=await run(lang,'query_catalog_and_programs','Tell me about CPS 1032',{courseCodes:['CPS 1032']})
    assert.match(lookup.result.courses[0].prereq,/ENG\*1030 or equivalent/)
    assert.equal(lookup.result.courses[0].requisiteSource,'KeanWISE')
    if(lang==='en')assert.match(lookup.progress,/Found 1 course$/)
    await run(lang,'get_student_academic_profile','Which courses have I taken?')
    await run(lang,'analyze_grad_admissions','How can I prepare for a graduate program?')
    await run(lang,'plan_keanwise_schedule','Show my schedule for this semester',{mode:'view'})
    const comparison=await run(lang,'compare_options','Compare my course plans',{kind:'courses'})
    if(lang==='en')assert.equal(comparison.card.title,'Course plan comparison')
  }
})

test('学期草案的课号、学期键与预览警示原文不随展示语言改变',async t=>{
  t.mock.method(catalog,'requisitesFor',courseResolver({'CPS 1032':[requirement]}))
  const args={targetTerms:['1-秋季','1-春季'],focusCourses:['CPS 1032']}
  const draft=lang=>run(lang,'generate_study_plan_draft','Help me create a four-year plan for my degree',args)
  const zh=await draft('zh'),hant=await draft('zh-Hant'),en=await draft('en')
  for(const {card,html,result} of [zh,hant,en]){
    assert.deepEqual(card.terms.map(t=>t.term),args.targetTerms)
    assert.deepEqual(card.terms,zh.card.terms)
    assert.deepEqual(card.terms,result.terms)
    assert.ok(!result.warningLabels && !result.termLabels)
    assert.doesNotMatch(html,/1-秋季|1-春季/)
    assert.match(html,/CPS 1032/)
    assert.match(html,/data-apply-plan/)
  }
  assert.match(zh.html,/2027 年秋季/)
  assert.match(hant.html,/歷史開課（當期未確認）/)
  assert.match(hant.html,/確認儲存至計畫|確認儲存至計劃/)
  assert.match(en.html,/Fall 2027/)
  assert.match(en.html,/Spring 2028/)
  assert.match(en.html,/Microcomputer Applications/)
  assert.match(en.html,/ENG\*1030 or equivalent and MATH\*1000/)
  assert.match(en.html,/unconfirmed for this term/)
  assert.doesNotMatch(en.html,/\p{Script=Han}/u)
  const changed=structuredClone(en.card)
  changed.terms[0].courses[0].conflict='CPS 1032 校方要求核对'
  assert.match(en.render(changed),/Check enrollment requirements/)
  assert.doesNotMatch(en.render(changed),/\p{Script=Han}|KeanWISE/u)
  assert.equal(changed.terms[0].courses[0].conflict,'CPS 1032 校方要求核对')
  const saved=en.render({...en.card,confirmed:true,snapshotId:'test'})
  assert.match(saved,/data-undo-plan/)
  assert.doesNotMatch(saved,/data-apply-plan|data-remove-plan-course|Remove any courses/)
  const empty=en.render({...en.card,terms:[{term:'1-秋季',courses:[],totalCredits:0}]})
  assert.match(empty,/No courses to save/)
  assert.doesNotMatch(empty,/data-apply-plan|data-remove-plan-course/)
  for(const view of [{readOnly:true},{readOnly:false,messages:[{streaming:true,id:'pending'}]},{messages:[{}]}]){
    Object.assign(en.view,view)
    assert.doesNotMatch(en.render(en.card),/data-apply-plan|data-remove-plan-course/)
    assert.doesNotMatch(en.render({...en.card,confirmed:true,snapshotId:'test'}),/data-undo-plan/)
  }
})

test('排课卡与复核窗口保留教师、时间和原始约束，英文先修条件来自同一课程',async t=>{
  t.mock.method(catalog,'getRequisites',async query=>facts(query,query.course==='CPS 1032'?[requirement]:[]))
  const rows=['MATH 1010','CPS 1032'].map((code,i)=>({
    termCode:'2027SPW',termLabel:'Spring 2027 Wenzhou',courseCode:code,sectionId:String(i+1),
    sectionNumber:'W01',faculty:['Instructor '+i],credits:3,available:10,location:'Wenzhou',
    meetings:[{days:[i+1],startMin:540,endMin:615,room:'GEH 201'}]
  }))
  t.mock.method(require('../api/_lib/keanwise-catalog'),'searchCatalog',async query=>({
    stale:false,totalPages:1,sections:rows.filter(s=>s.courseCode.startsWith(query.subject+' '))
  }))
  const args={mode:'plan',term:'current',courses:rows.map(s=>s.courseCode)}
  const schedule=lang=>run(lang,'plan_keanwise_schedule','Build a schedule for MATH 1010 and CPS 1032 this term.',args)
  const zh=await schedule('zh'),hant=await schedule('zh-Hant'),en=await schedule('en')
  assert.match(hant.html,/3 學分/)
  assert.match(en.html,/No enrollment request/)
  assert.doesNotMatch(en.html,/\p{Script=Han}/u)
  for(const {card,html,result} of [zh,hant,en]){
    assert.match(html,/09:00–10:15/)
    assert.deepEqual(card.choices,zh.card.choices)
    assert.deepEqual(card.warnings,zh.card.warnings)
    assert.equal(result.warningLabels,undefined)
  }
  const review=en.card.warnings.map(w=>en.card.warningLabels[w]).join('\n')
  assert.doesNotMatch(review,/\p{Script=Han}/u)
  assert.match(review,/ENG\*1030 or equivalent and MATH\*1000/)
})

test('attachment badges, titles and click permissions follow fresh tiers without replacing focused controls',()=>{
  const t={imgTitleOn:'Add an image',imgTitleOff:'Requires Plus',fileTitleOn:'Add a file',fileTitleOff:'Requires Pro',
    uploadImage:'Image',uploadFile:'File',plusOnly:'Plus+',proOnly:'Pro'}
  const state={tier:'free'}
  function button(){
    return {
      count:0,locked:false,focus:'kept',badge:null,
      querySelector(selector){
        assert.equal(selector,'.gp-ai-menu-right')
        return this.badge&&{remove:()=>{this.count--;this.badge=null}}
      },
      insertAdjacentHTML(where,html){
        assert.equal(where,'beforeend')
        this.count++
        this.badge=html
      }
    }
  }
  const buttons={image:button(),file:button()}
  for(const btn of Object.values(buttons))btn.classList={toggle:(key,v)=>{assert.equal(key,'is-locked');btn.locked=v}}
  const root={querySelector:key=>buttons[key.match(/^\[data-upload-(image|file)\]$/)?.[1]]}
  const methods=vm.runInNewContext(section('    function canAttach(','    function syncComposerControlsInPlace(')+
    '\n({refreshUploadControls,canAttach,uploadOptions})',{state,root,esc:String,ICONS:{lock:'Lock'}})
  for(const tier of ['free','pro','plus','free','plus','pro']){
    state.tier=tier
    methods.refreshUploadControls(t)
    methods.refreshUploadControls(t)
    for(const action of methods.uploadOptions(t)){
      const enabled=tier==='pro'||tier==='plus'&&action.kind==='image'
      const btn=buttons[action.kind]
      assert.equal(action.enabled,enabled)
      assert.equal(methods.canAttach(action.kind),enabled)
      assert.equal(btn.locked,!enabled)
      assert.equal(btn.count,Number(!enabled))
      assert.equal(btn.title,action.title)
      assert.equal(btn.title.startsWith('Add'),enabled)
      assert.equal(btn.focus,'kept')
      if(!enabled)assert.match(btn.badge,action.kind==='image'?/Plus\+/:/Pro/)
    }
  }
  assert.match(section('    function syncComposerControlsInPlace(','    function renderComposer('),/refreshUploadControls\(t\)/)
})

test('a failed or stopped stream cannot show a successful step header',()=>{
  const render=vm.runInNewContext(section('    function renderMetaBarHtml(','    function renderAssistantActionsHtml(')+'\nrenderMetaBarHtml',{
    state:{userToggledSteps:new Map(),openSteps:new Set()},esc:String,researchStepLabel:s=>s.label,ICONS:{check:'✓',checkCircle:'✓'}
  })
  const labels={stepsLabel:()=>'Completed',thinkingLabel:'Thinking'}
  const saved={steps:[{stage:'admissions',label:'Checking',status:'done'}]}
  assert.match(render(saved,0,labels),/Completed/)
  assert.match(render({...saved,streaming:true},0,labels),/Thinking/)
  for(const flags of [{isError:true},{aborted:true},{steps:[{stage:'admissions',status:'failed'}]},{steps:[{stage:'admissions',status:'stopped'}]}]){
    assert.doesNotMatch(render({...saved,...flags},0,labels),/Completed|✓|thinking/i)
  }
})

test('live and saved research steps use the display language while preserving tool-specific labels',()=>{
  const source=section('    function archiveText(','    function renderHistoryListHtml(')+
    section('    function researchStepLabel(','    function renderMetaBarHtml(')+'\nresearchStepLabel'
  const document={documentElement:{dataset:{lang:'en'}}}
  const label=vm.runInNewContext(source,{document,isEn:()=>document.documentElement.dataset.lang==='en'})
  for(const [stage,zh,en] of [['kb_preflight','已整理相关信息','Reviewed relevant information'],['web_search','信息整理完成','Finished checking public university information']]){
    const step={stage,status:'done',label:zh}
    document.documentElement.dataset.lang='en'
    assert.equal(label(step),en)
    assert.doesNotMatch(label({...step,status:'running'}),/\p{Script=Han}/u)
    document.documentElement.dataset.lang='zh-Hant'
    assert.match(label(step),/資訊/)
    document.documentElement.dataset.lang='zh-CN'
    assert.equal(label(step),zh)
  }
  assert.equal(label({stage:'course',label:'MATH*1010'}),'MATH*1010')
  assert.match(section('    function renderMetaBarHtml(', '    function renderAssistantActionsHtml('),/esc\(researchStepLabel\(s\)\)/)
})
