'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const planner=require('../assets/term-planner-store')
const {buildCalendar}=require('../api/_lib/calendar-format')
const script=fs.readFileSync('assets/calendar-planner.js','utf8')

function fixture(){return {currentTerm:'0-秋季',enrollmentYear:2026,US:{records:{}},registrations:{}}}
function add(data,termCode,number,meetings){
  planner.registerSection(data,{termCode,sectionId:'fixture'+number,courseCode:'DEMO '+number,
    title:'Fixture course',faculty:['Demo Teacher'],sectionNumber:'W01',credits:1,meetings})
}
const hour=(startDate,endDate,room,days=[1])=>({days,startMin:540,endMin:570,startDate,endDate,room})

// 运行正式的 render 和下拉事件，仅模拟页面节点及 A4 的排版测量结果。
function view(data,{lang='en',height=180,catalog='',terms=[],search,importSearch}={}){
  const elements={},listeners={}
  function node(){
    const classes=new Set()
    return {innerHTML:'',classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)},
      firstElementChild:{scrollTo(){}},querySelector:selector=>elements[selector.slice(1)],
      addEventListener:(name,fn)=>{listeners[name]=fn},
      getBoundingClientRect(){assert.ok(classes.has('cal-paper-measure'));return {width:297,height}}}
  }
  for(const id of ['calendar-page','cal-toolbar','cal-grid-card','cal-alerts'])elements[id]=node()
  const detail=elements['cal-meeting-detail']=node(),body=node()
  detail.querySelector=selector=>selector==='.dialog-body'?body:node()
  detail.showModal=()=>{detail.open=true}
  const document={documentElement:{lang},getElementById:id=>elements[id],createElement:()=>node(),
    body:{append:el=>{elements[el.id]=el}}}
  const window={GPAwayTermPlanner:planner,GPAwayPlannerBridge:{getData:()=>data},
    GPAwayKeanwiseCatalog:{getState:()=>({term:catalog,terms})},__gpawayGetCurrentTerm:()=>data.currentTerm,
    __gpawaySelectPlanningTerm:value=>window.GPAwayCalendarPlanner.selectTerm(planner.canonicalTerm(value)||value)}
  window.__gpawayActiveAccount={keyId:'synthetic'}
  window.__gpawayCloud={claimPlannedRefresh:()=>true}
  window.GPAwayPlannerBridge.updateData=fn=>{
    const next=structuredClone(data)
    fn(next)
    data=next
    window.GPAwayCalendarPlanner.onDataChanged()
    return true
  }
  window.GPAwayPlannerBridge.showToast=()=>{}
  const Clock=class extends Date {constructor(...args){super(...(args.length?args:['2027-01-01T00:00:00Z']))}}
  window.__gpawayReadCoreData=()=>data
  vm.runInNewContext(script,{document,window,AbortController,clearTimeout,URLSearchParams,fetch:search||importSearch,Date:Clock,
    setTimeout:(fn,ms)=>setTimeout(fn,ms===3500?1:ms)})
  window.GPAwayCalendarPlanner.render()
  if (search) window.GPAwayCalendarPlanner.refreshPlanned()
  return {select:value=>listeners.change({target:{id:'cal-term-select',value}}),
    get data(){return data},
    wait:()=>window.GPAwayCalendarPlanner.waitForSync(window.__gpawayActiveAccount),
    remove(calTerm,calRemove){
      listeners.click({stopPropagation(){},target:{closest:selector=>selector==='[data-cal-remove]'?{dataset:{calTerm,calRemove}}:null}})
    },
    clear(){
      window.confirm=()=>true
      listeners.click({target:{closest:selector=>selector==='#cal-clear-term'}})
    },
    cancelClear(){
      let message
      window.confirm=text=>{message=text;return false}
      listeners.click({target:{closest:selector=>selector==='#cal-clear-term'}})
      return message
    },
    openDetail(id){
      detail.open=false
      listeners.click({target:{closest:selector=>selector==='[data-cal-detail]'?{dataset:{calDetail:id}}:null}})
      assert.ok(detail.open)
      return body.innerHTML
    },
    startSync:(rows=[])=>window.GPAwayCalendarPlanner.preparePluginItems(rows,window.__gpawayActiveAccount),
    finishSync:(rows=[])=>window.GPAwayCalendarPlanner.finishSync(window.__gpawayActiveAccount,rows,data),
    get paper(){return elements['cal-print-sheet'].innerHTML},
    get grid(){return elements['cal-grid-card'].innerHTML},
    get alerts(){return elements['cal-alerts'].innerHTML},
    get options(){return elements['cal-toolbar'].innerHTML}}
}
test('completed sections stay on the calendar and in print, even after a stale delete or clear',()=>{
  const data=fixture(),key='0-秋季',term='2026FAW'
  const grades=[{grade:'P'},{grade:'A'},{status:2},{letterGrade:'F'},{score:0}]
  grades.forEach((fields,i)=>{
    add(data,term,1100+i,[hour('2026-09-01','2026-12-10','A101')])
    data.US.records['DEMO '+(1100+i)]={syncTerm:key,confirmed:true,...fields}
  })
  const history=structuredClone(data.US.records)
  add(data,'2027SPW',2200,[hour('2027-02-15','2027-06-02','B202')])
  const ui=view(data)
  ui.select(term)
  assert.match(ui.grid,/A101/)
  assert.doesNotMatch(ui.grid+ui.alerts+ui.options,/data-cal-remove|cal-clear-term/)
  assert.equal(ui.cancelClear(),undefined)
  ui.remove(term,'fixture1100')
  ui.clear()
  assert.deepEqual(ui.data.US.records,history)
  assert.deepEqual(ui.data.registrations[key],Object.keys(history))
  assert.equal(planner.getActivePlan(ui.data,term).sections.length,grades.length)
  assert.equal(planner.getActivePlan(ui.data,'2027SPW').sections.length,1)
  assert.match(ui.grid,/A101/)
  assert.match(ui.paper,/A101/)
  // An old clear left the registrations intact. The term must be selectable
  // even after visiting spring, with no false alert or fabricated event.
  const copy=JSON.parse(JSON.stringify(ui.data))
  planner.getActivePlan(copy,term).sections=[]
  const empty=view(copy)
  empty.select('2027SPW')
  assert.match(empty.options,/value="2026FAW"/)
  empty.select(term)
  assert.match(empty.options,/value="2026FAW" selected/)
  assert.match(empty.alerts,/cal-history.*DEMO 1100.*DEMO 1104/s)
  assert.doesNotMatch(empty.alerts,/kw-banner-warn|Registered without|Time TBA|data-cal-(link|remove)/)
  assert.doesNotMatch(empty.grid+empty.paper,/DEMO 1100|data-cal-detail/)
  assert.doesNotMatch(empty.options,/cal-clear-term/)
  empty.clear()
  assert.deepEqual(empty.data.US.records,history)
  copy.registrations[key].push('DEMO 1234')
  const retry={grade:'D',status:2,retakes:[{term:key,grade:''}]}
  copy.US.records['DEMO 1234']=retry
  const again=view(copy)
  again.select(term)
  assert.match(again.alerts,/DEMO 1234/)
  assert.doesNotMatch(again.alerts.match(/<div class="cal-unscheduled-row">.*?<\/div>/gs)?.join('')||'',/DEMO 110/)
  copy.US.records['DEMO 1234'].retakes[0].grade='B'
  again.select(term)
  assert.match(again.alerts,/cal-history.*DEMO 1234/s)
  assert.doesNotMatch(again.alerts,/Registered without|data-cal-link/)
})

test('grade-only terms survive navigation and reload, including legacy campuses and retakes, without login queries',async()=>{
  const data=fixture(),key='0-秋季'
  data.currentTerm='0-春季'
  data.registrations[key]=['DEMO 1101','slot']
  data.US.records={'DEMO 1101':{status:2,grade:'P'},slot:{courseCode:'DEMO 1102',grade:'A'}}
  const hits=[]
  for (const lang of ['en','zh-CN','zh-Hant']) {
    const ui=view(structuredClone(data),{lang,search:url=>hits.push(url)})
    assert.match(ui.options,/value="2026FAW" selected/)
    assert.match(ui.alerts,/DEMO 1101.*DEMO 1102/s)
    assert.doesNotMatch(ui.alerts,/data-cal-link|kw-banner-warn|kw-spinner/)
  }
  add(data,'26/FA',1101,[hour('2026-09-08','2026-12-01','East')])
  planner.getActivePlan(data,'26/FA').sections=[]
  const ui=view(data)
  assert.match(ui.options,/Fall 2026/)
  assert.doesNotMatch(ui.options,/2026FAW|Wenzhou/)
  assert.deepEqual(hits,[])
})

test('in a mixed term only explicit Timeline plans have remove controls and release registrations',()=>{
  const data=fixture(),key='0-秋季',term='2026FAW'
  for (const [i,fields] of [{grade:'A',status:2},{status:1},{status:0},{status:0},{status:0}].entries()) {
    add(data,term,2100+i,i%2?[]:[hour('2026-09-01','2026-12-10','A'+i)])
    const sec=planner.getActivePlan(data,term).sections.at(-1)
    sec.pluginRegistered=i<3
    data.US.records[sec.courseCode]={syncTerm:key,confirmed:true,...fields}
  }
  const ui=view(data)
  const retained=['DEMO 2100','DEMO 2101','DEMO 2102']
  assert.match(ui.grid,/data-cal-remove="fixture2104"/)
  assert.match(ui.alerts,/data-cal-remove="fixture2103"/)
  assert.doesNotMatch(ui.grid+ui.alerts,/data-cal-remove="fixture210[012]"/)
  assert.match(ui.cancelClear(),/2 planned sections/)
  ui.remove(term,'fixture2101')
  assert.equal(ui.data.registrations[key].length,5)
  ui.remove(term,'fixture2103')
  assert.deepEqual(ui.data.registrations[key],[...retained,'DEMO 2104'])
  ui.clear()
  assert.deepEqual(ui.data.registrations[key],retained)
  assert.deepEqual(planner.getActivePlan(ui.data,term).sections.map(s=>s.courseCode),retained)
  assert.doesNotMatch(ui.options+ui.grid+ui.alerts,/cal-clear-term|data-cal-remove|Registered without/)
  assert.match(ui.paper,/A0/)
})

test('clearing one term during a slow import ignores the cleared rows and still finishes other terms',async()=>{
  const data=fixture(),gate=Promise.withResolvers()
  const rows=['2026FAW','2027SPW'].map((termCode,i)=>({
    termCode,term:i?'2027 Spring':'2026 Fall',code:'DEMO '+(1100+i),section:'W01',credits:3,
    system:'US',state:i?'REGISTERED_NOT_STARTED':'COMPLETED',grade:i?'':'P'
  }))
  const ui=view(data,{importSearch:async url=>{
    await gate.promise
    const term=new URL(url,'https://example.invalid').searchParams.get('term')
    const {schedule}=rows.find(r=>r.termCode===term)
    return {ok:true,json:async()=>({ok:true,sections:[{...schedule,
      meetings:[hour('2026-08-01','2027-06-01','Lab 123')]}]})}
  }})
  await ui.startSync(rows)
  for (const row of rows) {
    const {termKey}=planner.registerSection(data,{...row.schedule,pluginRegistered:!row.grade})
    data.US.records[row.code]={syncTerm:termKey,status:row.grade?2:0,grade:row.grade,confirmed:true}
  }
  ui.finishSync(rows)
  ui.select('2027SPW')
  assert.match(ui.alerts,/kw-spinner/)
  ui.clear()
  const clearedAlerts=ui.alerts
  gate.resolve()
  await ui.wait()
  assert.equal(planner.getActivePlan(ui.data,'2027SPW').sections.length,0)
  assert.equal(planner.getActivePlan(ui.data,'2026FAW').sections[0].meetings[0]?.room,'Lab 123')
  assert.equal(clearedAlerts,'')
  assert.equal(ui.alerts,'')
})

test('简中日历在后台查课期间只显示同步进度，完成后刷新周表和打印课表',async()=>{
  const data=fixture(),term='2027SPW',key='0-春季'
  add(data,term,1111,[])
  const [section]=planner.getActivePlan(data,term).sections
  section.pluginRegistered=true
  data.US.records[section.courseCode]={syncTerm:key,confirmed:true,status:0}
  let release
  const ui=view(data,{lang:'zh-CN',search:()=>new Promise(resolve=>{release=resolve})})
  await Promise.resolve()
  assert.match(ui.alerts,/正在同步课表/)
  assert.match(ui.alerts,/cal-sync-state.*class="kw-spinner".*role="status"/)
  assert.doesNotMatch(ui.alerts.replace(/<[^>]*>/g,''),/\S/)
  assert.doesNotMatch(ui.alerts,/待定|待关联|无法同步|kw-banner-err/)
  release({ok:true,json:async()=>({ok:true,sections:[{...section,meetings:[hour('2027-02-15','2027-06-02','Room 1')]}]})})
  await new Promise(resolve=>setImmediate(resolve))
  assert.doesNotMatch(ui.alerts,/正在同步|待定|待关联/)
  assert.doesNotMatch(ui.alerts,/kw-spinner/)
  assert.match(ui.grid,/Room 1/)
  assert.match(ui.paper,/Room 1/)
})
test('目录读取中没有错误提示，网络失败后能重试且保留完整班号和移除操作',async()=>{
  const data=fixture(),key='0-春季'
  add(data,'2027SPW',1303,[])
  const [sec]=planner.getActivePlan(data,'2027SPW').sections
  sec.pluginRegistered=true
  data.US.records[sec.courseCode]={syncTerm:key,confirmed:true,status:0}
  const ui=view(data,{lang:'zh-CN',search:async()=>{throw Error('offline')}})
  await Promise.resolve()
  assert.doesNotMatch(ui.alerts,/重试|查询|待定|失败|未读到|手动输入/)
  await new Promise(resolve=>setImmediate(resolve))
  assert.match(ui.alerts,/重新查询/)
  assert.doesNotMatch(ui.alerts,/kw-spinner/)
  assert.match(ui.alerts,/DEMO\*1303\*W01/)
  assert.match(ui.alerts,/data-cal-remove/)
  assert.doesNotMatch(ui.alerts,/待定|手动输入|选择班级/)
})
test('仅缺课号的在册卡片显示手动输入，已知课号只选班级，完整班号不要求再输入',()=>{
  const data=fixture(),key='0-秋季',code='MATH 2400'
  data.kwPendingCourses=[{title:'Calculus <&>',state:'IN_PROGRESS',termCode:'2026FA'}]
  const ui=view(data,{lang:'zh-CN'})
  assert.match(ui.alerts,/Calculus &lt;&amp;&gt;.*手动输入课号/s)
  assert.match(ui.options,/value="2026FA"/)
  assert.doesNotMatch(ui.options,/2026FAW/)
  data.registrations[key]=[code]
  data.US.records[code]={syncTerm:key,status:1,confirmed:true,scheduleLookup:{courseCode:code,termCode:'2026FAW'}}
  ui.select('2026FAW')
  assert.match(ui.alerts,/MATH 2400.*选择班级/s)
  assert.doesNotMatch(ui.alerts,/手动输入|Calculus/)
  planner.registerSection(data,{termCode:'2026FAW',courseCode:code,sectionNumber:'W03',sectionId:'fixture',credits:3,meetings:[]})
  ui.select('2026FAW')
  assert.match(ui.alerts,/MATH\*2400\*W03/)
  assert.doesNotMatch(ui.alerts,/手动输入|选择班级/)
})
test('同名学期按目录区分，缺少目录或暑期仍重名时，选择器、打印及清空确认保留原码',()=>{
  const data=fixture()
  const terms=[{code:'2027SPW',label:'Spring 2027 Wenzhou'},{code:'2027SP',label:'Spring 2027'}]
  for(const [i,code] of ['27/SPWZ','2027SP','2027S1W','2027S2W','2026FAW'].entries()){
    add(data,code,1200+i,[hour('','','Demo Room '+i)])
    data.termPlans[code].termLabel=i<2?'2027 Spring':i<4?'2027 Summer':'2026 Fall'
  }
  const before=structuredClone(data)
  const ui=view(data,{terms:[...terms,...['2027S1W','2027S2W'].map(code=>({code,label:'Summer 2027'}))]})
  assert.match(ui.options,/>2026 Fall<\/option>/)
  for(const [code,name] of [['27/SPWZ','Spring 2027 Wenzhou'],['2027SP','Spring 2027'],
    ['2027S1W','2027 Summer · 2027S1W'],['2027S2W','2027 Summer · 2027S2W']]){
    ui.select(code)
    assert.ok(ui.options.includes(`value="${code}" selected>${name}</option>`))
    assert.ok(ui.paper.includes(`<span>${name}</span>`))
    assert.ok(ui.cancelClear().includes(`from ${name}?`))
  }
  const offline=view(data)
  offline.select('27/SPWZ')
  assert.match(offline.options,/>2027 Spring · 27\/SPWZ<\/option>/)
  assert.match(offline.cancelClear(),/27\/SPWZ/)
  assert.deepEqual(data,before)
})

test('a known meeting without dates stays on the weekly grid and reports missing dates separately',()=>{
  const data=fixture()
  add(data,'2026FAW',1001,[hour('','','Studio 101')])
  add(data,'2026FAW',1002,[])
  const ui=view(data)
  assert.match(ui.grid,/Studio 101/)
  assert.match(ui.alerts,/Dates TBA[^<]*<button[^>]*>DEMO\*1001\*W01/)
  assert.match(ui.alerts,/Time TBA[^<]*<button[^>]*>DEMO\*1002\*W01/)
})

test('冬季旧码与目录规范码选中相同的档案，切换学期后不会留下旧课表',()=>{
  const data=fixture()
  add(data,'2026FAW',1001,[hour('2026-08-14','2026-12-11','Fall Room')])
  add(data,'27/WBWZ',1002,[hour('2026-12-28','2027-01-22','Winter Room')])
  add(data,'2027S1W',1003,[hour('2027-06-01','2027-06-30','Early')])
  add(data,'2027S2W',1004,[hour('2027-07-01','2027-07-31','Late')])
  const before=structuredClone(data)
  const ui=view(data)
  assert.match(ui.options,/value="2026FAW" selected/)
  ui.select('27/WBWZ')
  assert.match(ui.options,/value="27\/WBWZ" selected/)
  assert.match(ui.grid,/Winter Room/)
  assert.match(ui.paper,/2026-12-28 – 2027-01-22/)
  assert.doesNotMatch(ui.paper,/Fall Room|Early|Late/)
  for(const [term,room] of [['2027S1W','Early'],['2027S2W','Late'],['2026FAW','Fall Room']]){
    ui.select(term)
    assert.ok(ui.paper.includes(room))
    assert.doesNotMatch(ui.paper,/Winter Room/)
  }
  const catalog=view(data,{catalog:'2027WIW'})
  assert.match(catalog.options,/value="27\/WBWZ" selected/)
  assert.match(catalog.paper,/DEMO\*1002\*W01/)
  assert.deepEqual(data,before)
})

test('分周教学保留周表和日期对应的明细，部分待定仅跳过未排课次',()=>{
  const data=fixture()
  add(data,'2027SPW',1020,[
    hour('2027-02-01','2027-03-31','First Studio'),
    hour('2027-04-01','2027-05-31','Second Studio'),
    {days:[4],isTbd:true,room:'Third Studio',startDate:'2027-06-01',endDate:'2027-06-15'}])
  add(data,'2027SPW',1021,[{days:[6],isTbd:true,room:'Pending Room'}])
  data.registrations['0-春季'].push('TEST 1717')
  const before=structuredClone(data)
  const ui=view(data)
  assert.match(ui.paper,/cal-paper-week/)
  assert.match(ui.paper,/is-agenda/)
  const rows=ui.paper.match(/<tr>[\s\S]*?<\/tr>/g).map(t=>t.replace(/<[^>]*>/g,' ').replace(/\s+/g,' '))
  for(const [room,day,range] of [['First Studio','Mon 09:00','2027-02-01'],['Second Studio','Mon 09:00','2027-04-01']]){
    assert.equal(rows.filter(r=>r.includes(room)&&r.includes(day)&&r.includes(range)).length,1,room)
  }
  assert.doesNotMatch(ui.paper,/TEST 1717|Third Studio|Pending Room|1021|TBA/)
  assert.doesNotMatch(ui.grid,/is-conflict/)
  assert.doesNotMatch(ui.alerts,/时间冲突/)
  assert.doesNotMatch(view(data,{lang:'zh-CN'}).paper,/待定|Third Studio|Pending Room/)
  assert.deepEqual(data,before)
})

test('A4 长课表仍保留周视图和明细，分页时保留表头',()=>{
  const data=fixture()
  for(let n=0;n<3;n++)add(data,'2027SPW',1130+n,[hour('2027-02-01','2027-04-30','Studio '+n)])
  const ui=view(data)
  assert.match(ui.paper,/cal-paper-week/)
  assert.equal(ui.grid.match(/cal-event is-conflict/g).length,3)
  assert.match(ui.alerts,/3 schedule conflicts.*Mon 09:00-09:30/)
  assert.match(view(data,{lang:'zh-CN'}).alerts,/3 处时间冲突.*周一 09:00-09:30/)
  const dense=view(data,{height:216})
  assert.match(dense.paper,/cal-paper-heading[\s\S]*Weekly schedule[\s\S]*cal-paper-week[\s\S]*cal-paper-courses/)
  assert.equal((dense.paper.match(/<thead>/g)||[]).length,2)
  for(let n=0;n<3;n++)assert.ok(dense.paper.includes('Studio '+n))
  assert.equal(view(fixture()).paper,'')
})

test('打印始终保留周一到周日，按时间排课，待定教师不影响有时间的课',()=>{
  const data=fixture(),term='2027SPW'
  add(data,term,1180,[hour('2027-02-15','2027-06-02','West Building',[2,4])])
  planner.getActivePlan(data,term).sections[0].faculty=['TBA']
  for(const lang of ['en','zh-CN','zh-Hant']){
    const {paper}=view(data,{lang})
    const headers=lang==='en'?['Time','Mon','Tue','Wed','Thu','Fri','Sat','Sun']:
      ['时间','周一','周二','周三','周四','周五','周六','周日']
    const title=paper.match(/<thead>(.*?)<\/thead>/)[1]
    assert.deepEqual([...title.matchAll(/<th>(.*?)<\/th>/g)].map(h=>h[1]),headers)
    assert.match(paper,/West Building/)
    assert.match(paper,/<td>TBA<\/td>/)
    assert.match(paper,/<td><\/td><td><\/td><td><\/td>\s*<\/tr>/)
  }
  add(data,term,1181,[hour('2027-02-15','2027-06-02','Saturday Hall',[6])])
  add(data,term,1182,[hour('2027-02-15','2027-06-02','Sunday Hall',[0])])
  const firstRow=view(data).paper.match(/<tbody><tr>([\s\S]*?)<\/tr>/)[1]
  const cells=Array.from(firstRow.matchAll(/<td>([\s\S]*?)<\/td>/g),m=>m[1])
  assert.equal(cells.length,7)
  assert.match(cells[5],/Saturday Hall/)
  assert.match(cells[6],/Sunday Hall/)
})

test('跨学期切换不会打印旧课表，已选的 Timeline 计划课缺课时时不误报 Time TBA',()=>{
  const data=fixture(),term='2027SPW',key='0-春季'
  add(data,'2026FAW',1190,[hour('2026-09-01','2026-12-01','Fall Room')])
  for(const n of [1191,1192]){
    add(data,term,n,n===1191?[]:[{days:[6],isTbd:true}])
    const section=planner.getActivePlan(data,term).sections.at(-1)
    section.pluginRegistered=false
    section.pluginLookup='verified'
    data.US.records[section.courseCode]={status:0,syncTerm:key,confirmed:true}
  }
  const ui=view(data)
  assert.match(ui.paper,/Fall Room/)
  ui.select(term)
  assert.equal(ui.paper,'')
  assert.match(ui.alerts,/Planned/)
  assert.doesNotMatch(ui.alerts+ui.openDetail('fixture1191')+ui.openDetail('fixture1192'),/Time TBA/)
  assert.doesNotMatch(ui.grid,/Fall Room/)
  ui.select('2026FAW')
  assert.match(ui.paper,/Fall Room/)
})

test('超过十门课和八个时间段仍打印七天网格，未定课次不挤占位置',()=>{
  const data=fixture(),term='2027SPW'
  for(let n=0;n<12;n++)add(data,term,2000+n,[{days:[n%7],startMin:480+n*60,endMin:530+n*60,room:'Hall '+n}])
  add(data,term,2099,[{days:[0],room:'Unknown Sunday'}])
  const paper=view(data,{height:460}).paper
  assert.equal((paper.match(/cal-paper-class"/g)||[]).length,12)
  assert.match(paper,/cal-paper-week[\s\S]*<th>Sat<\/th><th>Sun<\/th>/)
  assert.doesNotMatch(paper,/2099|Unknown Sunday/)
})

test('屏幕、详情和打印保留已知的星期与教室，区分同步中、部分和全部待定',async()=>{
  const data=fixture(),term='2027SPW'
  add(data,term,1230,[hour('2027-04-05','2027-04-05','Studio',[0,1]),
    {days:[4],isTbd:true,room:'Lab 12',method:'Hybrid'}])
  add(data,term,1231,[{days:[6],isTbd:true,room:'Main Hall'}])
  add(data,term,1232,[])
  const ui=view(data)
  assert.equal(ui.grid.match(/<article class="cal-event/g).length,1)
  assert.match(ui.alerts,/Some times TBA.*data-cal-detail="fixture1230"/)
  assert.match(ui.alerts,/Time TBA.*data-cal-detail="fixture1231"/)
  assert.match(ui.alerts,/Time TBA.*data-cal-detail="fixture1232"/)
  const partial=ui.openDetail('fixture1230'),pending=ui.openDetail('fixture1231'),empty=ui.openDetail('fixture1232')
  assert.match(partial,/Mon 09:00–09:30.*Studio.*Thu · Time TBA.*Lab 12.*Hybrid/)
  assert.doesNotMatch(partial,/Sun/)
  assert.match(pending,/Demo Teacher.*Sat · Time TBA.*Main Hall/)
  assert.match(empty,/Demo Teacher.*Time TBA/)
  assert.doesNotMatch(partial+pending+empty+ui.paper,/00:00|--:--/)
  const zh=view(data,{lang:'zh-CN'})
  assert.match(zh.alerts,/部分上课时间待定.*data-cal-detail="fixture1230"/)
  assert.match(zh.openDetail('fixture1231'),/周六 · 时间待定.*Main Hall/)
  const before=ui.alerts
  await ui.startSync()
  assert.match(ui.alerts,/Syncing your schedule/)
  assert.match(ui.alerts,/kw-spinner/)
  assert.doesNotMatch(ui.alerts,/cal-unscheduled-row/)
  ui.finishSync()
  assert.equal(ui.alerts,before)
})

test('混合授课每个课次的地点与周表、打印和订阅相同，线上课不替换已知教室',async()=>{
  const data=fixture(), term='2027SPW'
  const meeting=(days,room,isOnline)=>({...hour('2027-03-01','2027-03-31',room,days),isOnline})
  add(data,term,1234,[meeting([1],'',true),meeting([3],'Hybrid Lab, 231',true),meeting([5],'Room 108',false)])
  const ui=view(data)
  const {ics}=buildCalendar(data.termPlans[term],planner.getActivePlan(data,term))
  const {default:ICAL}=await import('ical.js')
  const calendar=new ICAL.Component(ICAL.parse(ics))
  const locations=calendar.getAllSubcomponents('vevent').map(e=>new ICAL.Event(e).location)
  assert.deepEqual(locations,['Online','Hybrid Lab, 231','Room 108'])
  for(const location of locations){
    assert.ok(ui.grid.includes(location))
    assert.ok(ui.paper.includes(location))
  }
})
