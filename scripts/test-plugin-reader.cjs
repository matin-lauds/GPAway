'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const reader=readFileSync('assets/plugin/content-keanwise.js','utf8')

test('the toolbar action can only select the exact Timeline tab on the current planning page',()=>{
  const src=readFileSync('assets/plugin/popup.js','utf8')
  const fn=src.slice(src.indexOf('function inspectKeanwiseView('),src.indexOf('async function openTimeline('))
  const origin='https://kean-ss.colleague.elluciancloud.com'
  const path='/Student/Planning/DegreePlans'
  for(const scenario of ['valid','login','edit','modal','hidden','disabled','otherHost','iframe','duplicate','wrongTarget','handler','unrelated','noPanel','detached','redirect']){
    let clicks=0
    const el={getClientRects:()=>[{}],classList:{contains:()=>true}}
    const tab={...el,click(){clicks++},hasAttribute:n=>scenario==='handler'&&n==='onclick',
      closest:()=>scenario==='detached'?null:{querySelector:()=>scenario!=='unrelated'},
      getAttribute:k=>({'href':scenario==='wrongTarget'?'/Student/Registration':'#schedplan-dp',
        'data-toggle':'tab','aria-disabled':scenario==='disabled'?'true':'false'}[k])}
    const location=new URL((scenario==='otherHost'?'https://example.invalid':origin)+(scenario==='login'?'/Student/Account/Login':path))
    const window={},document={hidden:scenario==='hidden',readyState:'complete',getElementById:()=>scenario==='noPanel'?null:el,
      querySelectorAll:s=>s.startsWith('a#')?(scenario==='duplicate'?[tab,tab]:[tab]):
        s.startsWith('input,')?(scenario==='edit'?[{...el,value:'unfinished',defaultValue:''}]:[]):scenario==='modal'?[el]:[]}
    window.top=scenario==='iframe'?{}:window
    const inspect=vm.runInNewContext(fn+';inspectKeanwiseView',{window,location,document,getComputedStyle:()=>({visibility:'visible'})})
    assert.equal(inspect(scenario==='redirect'?origin+'/Student':location.href,'start'),scenario==='valid'?'selected':'blocked',scenario)
    assert.equal(clicks,scenario==='valid'?1:0)
    assert.equal(inspect(location.href,'wait')==='selected',false)
    assert.equal(clicks,scenario==='valid'?1:0,'no second click')
  }
})

// 仅读取自建的内存节点，运行正式内容脚本及其消息监听。没有网络、账号或浏览器依赖。
function element(text='',one={},many={},extra={}){
  return {
    textContent:text,innerText:text,
    querySelector:s=>one[s]||null,querySelectorAll:s=>many[s]||[],
    getAttribute:()=>null,closest:()=>null,...extra
  }
}
function scan({cards=[],tables=[],timeline=[],history=[],label='',summaries=[],body='',china=false,
  calibratedTerm={ord:20264,label:'2026 Fall'},now}={}){
  const doc=element('',{'#schedule-activeterm-text, [id*="activeterm" i], .schedule-term-title':element(label)},{
    'li.schedule-listitem':cards,
    'li.dp-termouter':timeline,
    'table.student-grade-table, table[id^="student-grade-table"]':tables,
    'span[id$="-enrolled-credits-ceus"], span[id$="-planned-credits-ceus"]':summaries.map(id=>({id})),
    'tr[id^="trTERM_CLASSES$"], tr[id^="trCRSE_HIST$"]':history
  },{body:element(body),getElementById:()=>null})
  let handler,result
  const Clock=now?class extends Date{constructor(...args){super(...(args.length?args:[now]))}}:Date
  vm.runInNewContext(reader,{Date:Clock,document:doc,location:{protocol:'https:',hostname:china?'ps.wku.edu.cn':'fixture.kean.edu'},
    chrome:{runtime:{id:'fixture',onMessage:{addListener:fn=>{handler=fn}}}}})
  handler({type:'KEANWISE_EXTRACT',calibratedTerm},{id:'fixture'},res=>{result=structuredClone(res)})
  assert.equal(result.ok,true,result.error)
  return result.data
}
function card(section,status,time,{term='2027SPW',teacher='Faculty: Fixture',dates='02/15/2027 - 06/02/2027',credit='3 Credits'}={}){
  const title='TEST*1710'+(section?'*'+section:'')
  return element([status,title,credit,teacher,time,dates].join(' '),{
    'span[id^="status-banner-"]':element(status),'.schedule-listitem-header-title':element(title)
  },{'[data-bind*="Faculty" i], .schedule-listitem-instructor, [id*="instructor" i]':[element(teacher)]},
  {closest:()=>({id:'plan-list-'+term})})
}
function grades(term,heading,marks,id=''){
  const rows=marks.map(([code,grade,credits='3'])=>{
    const name=element(code)
    return element(code,{'td.student-grades-course-name':name},{td:[name,element(credits),element('B'),element(grade)]})
  })
  return element('',{caption:element(term)},{'thead th':['Course','Credits','Midterm',heading].map(v=>element(v)),'tbody tr':rows},{id})
}
function historyRow(code,term,mark,alt=''){
  return element('',{'[id*="CRSE_GRADE_OFF" i]':element(mark),'img[alt]':{getAttribute:()=>alt}},
    {td:[code,'Fixture',term,mark].map(v=>element(v))})
}

test('MATH*2400*W03 从课表、成绩单和时间线保留完整班号和标题中的校区',()=>{
  const example=card('W03','Registered','',{term:'',dates:''})
  example.querySelector('.schedule-listitem-header-title').textContent='MATH*2400*W03: Fixture'
  example.innerText=example.textContent='Registered MATH*2400*W03: Fixture 3 Credits'
  const bubble=element('MATH*2400*W03',{
    '.dp-planneditemlink, a[id^="timeline-schedule-listitem-header-"]':element('MATH*2400*W03'),
    '.dp-gradedisplay, span[id^="display-grade-"]':element('✓')
  })
  for(const [label,expected] of [['Fall 2026 Wenzhou','2026FAW'],['Fall 2026','2026FA'],
      ['Spring 2027 Wenzhou','2027SPW'],['Spring 2027','2027SP']]){
    const timeline=[element('',{'.dp-termheader':element(label)},{'div.dp-coursebubble':[bubble]})]
    const table=grades(label,'Final Grade',[['MATH*2400*W03','']])
    for(const data of [scan({cards:[example],label}),scan({tables:[table]}),scan({timeline})]){
      const [row]=data.courses
      assert.equal(row.code,'MATH 2400')
      assert.equal(row.section,'W03')
      assert.equal(row.term,expected.startsWith('2027')?'2027 Spring':'2026 Fall')
      assert.equal(row.termCode,expected,label)
    }
  }
})

test('标题分行或只剩课程名时先读同卡片的完整班号，只有在册且确实缺号的行才进入补录',()=>{
  const make=(status,name='Calculus',details='')=>element([status,name,details,'3 Credits'].join(' '),{
    'span[id^="status-banner-"]':element(status),'.schedule-listitem-header-title':element(name)
  })
  for (const details of ['MATH*2400*W03','ＭＡＴＨ＊２４００＊Ｗ０３','MATH * 2400 * W03']) {
    const {courses:[row]}=scan({cards:[make('Registered','Calculus',details)],label:'Fall 2026 Wenzhou'})
    assert.equal(row.code,'MATH 2400')
    assert.equal(row.section,'W03')
    assert.ok(!row.missingCode)
  }
  const {courses}=scan({cards:['Registered','Registered','Waitlisted','Dropped','Completed'].map(s=>make(s)),label:'Fall 2026'})
  assert.deepEqual(courses,[{code:'',missingCode:true,title:'Calculus',term:'2026 Fall',termCode:'2026FA',grade:'',state:'IN_PROGRESS'}])
  assert.equal(scan({cards:[make('Registered')]}).courses.length,0)
})

test('a current-term Schedule class keeps its explicit not-started label or later campus start date',()=>{
  const sample=(status,dates='',term='2027SPW')=>scan({
    cards:[card('01',status,'T 12:00-13:00',{dates,term})],
    calibratedTerm:{ord:20272,label:'2027 Spring'},now:'2027-03-10T16:15:00Z'
  }).courses[0]
  for(const label of ['Registered, but not started','Registered but not start','已注册未开课','已註冊未開課']){
    const item=sample(label)
    assert.equal(item.state,'REGISTERED_NOT_STARTED',label)
    assert.equal(item.notStarted,true)
  }
  assert.equal(sample('Registered').state,'IN_PROGRESS')
  assert.equal(sample('Registered','03/12/2027 - 05/05/2027').state,'REGISTERED_NOT_STARTED')
  assert.equal(sample('Registered','03/11/2027 - 05/05/2027').state,'IN_PROGRESS')
  assert.equal(sample('Registered','03/11/2027 - 05/05/2027','2027SP').state,'REGISTERED_NOT_STARTED')
  assert.equal(sample('Planned','03/01/2027 - 05/05/2027').state,'PLANNED')
  const pending=card('01','Registered but not start','',{dates:''})
  const done=card('01','Completed','',{dates:''})
  for(const cards of [[pending,done],[done,pending]]){
    const [item]=scan({cards}).courses
    assert.equal(item.state,'COMPLETED')
    assert.equal(item.notStarted,undefined)
  }
})

test('同一学期换班时使用在册班的时间和教师，不受退课卡片顺序影响',()=>{
  const old=card('W01','Dropped','T/Th 1:00 PM - 2:15 PM',{teacher:'Faculty: Old'})
  const waiting=card('W03','Waitlisted','F 10:00 AM - 11:00 AM')
  const active=card('W02','Registered, but not started','T/Th 10:00 AM - 11:15 AM')
  for(const cards of [[old,active],[active,old],[waiting,active],[active,waiting]]){
    const {courses}=scan({cards})
    assert.equal(courses.length,1)
    const [row]=courses
    assert.equal(row.state,'REGISTERED_NOT_STARTED')
    assert.equal(row.section,'W02')
    assert.deepEqual(row.faculty,['Fixture'])
    assert.equal(row.meetings[0].startMin,600)
    assert.equal(row.meetings[0].endMin,675)
    assert.deepEqual(row.meetings[0].days,[2,4])
    assert.equal(row.startDate,'2027-02-15')
  }
  assert.equal(scan({cards:[old]}).courses[0].state,'dropped')
})

test('跨校区换课单列退班，旧学期别名和普通候补不会被识别成跨校区',()=>{
  const former=card('01','Dropped','T 12:00-13:00',{term:'27/SPWZ'})
  const active=card('01','Registered','W 10:00-11:00',{term:'2027SP'})
  for(const cards of [[former,active],[active,former,former]]) {
    const {courses}=scan({cards})
    assert.deepEqual(courses.map(r=>[r.termCode,r.section,r.state]),
      [['2027SP','01','REGISTERED_NOT_STARTED'],['27/SPWZ','01','dropped']])
    assert.equal(courses[0].meetings[0].startMin,600)
    assert.equal(courses[1].meetings,undefined)
  }
  assert.equal(scan({cards:[former,card('02','Registered','F 10:00-11:00')]}).courses.length,1)
  assert.equal(scan({cards:[active,card('02','Waitlisted','F 10:00-11:00')]}).courses.length,1)
})

test('24 小时、中文星期、全角冒号、日期、教师及学分可混合使用',()=>{
  for(const [time,days,start,end] of [
    ['週二、四 下午２：００ 至 ３：１５',[2,4],840,915],
    ['星期一、星期三 08:30—09:20',[1,3],510,560],
    ['MWF 14:30-15:20',[1,3,5],870,920],
    ['Monday, Wednesday 11:45 AM – 12:55 PM',[1,3],705,775],
    ['TuTh 08:00-09:00',[2,4],480,540],
    ['Sun 12:00 AM-1:00 AM',[0],0,60]
  ]){
    const {courses:[row]}=scan({cards:[card('W05','已註冊，尚未開始',time,{teacher:'任課教師：測試',credit:'2.5 學分',dates:'2027年2月4日至2027年6月1日'})]})
    assert.equal(row.credits,2.5)
    assert.deepEqual(row.faculty,['測試'])
    assert.equal(row.startDate,'2027-02-04')
    assert.equal(row.endDate,'2027-06-01')
    assert.deepEqual(row.meetings.map(m=>[m.days,m.startMin,m.endMin]),[[days,start,end]],time)
  }
})

test('同班折叠卡片和可见课次互补，教师占位符不覆盖姓名，不能混入另一个班的教师',()=>{
  const cards=[card('W03','Registered','M 10:00 AM - 11:15 AM',{teacher:'Instructor: TBA'}),
    card('W03','Registered','Th 1:00 PM - 2:15 PM',{teacher:'Instructors: Riley Demo'}),
    card('W05','Planned','Tu 12:00-13:15',{teacher:'Other Person'})]
  for(const entries of [cards,[...cards].reverse()]){
    const {courses:[row]}=scan({cards:entries})
    assert.equal(row.section,'W03')
    assert.deepEqual(row.faculty,['Riley Demo'])
    assert.deepEqual(row.meetings.map(m=>m.startMin).sort((a,b)=>a-b),[600,780])
  }
})

test('授课信息仅在本卡片的独立文字、无障碍标签或折叠区时也能读到',()=>{
  const c=card('W03','Registered','',{teacher:''})
  c.textContent+=' Instructor: Riley Demo\nM/Th 11:30 AM – 2:15 PM'
  const title=element('TEST*1710*W03')
  const original=c.querySelector
  c.querySelector=s=>s==='.schedule-listitem-header-title'?title:original(s)
  const labels=[element('',{},{},{getAttribute:n=>n==='aria-label'?'Instructor: Riley Demo':null}),
    element('',{},{},{getAttribute:n=>n==='title'?'M/Th 11:30 AM – 2:15 PM':null})]
  c.querySelectorAll=s=>s.includes('[aria-label]')?labels:[]
  const {courses:[row]}=scan({cards:[c]})
  assert.deepEqual(row.faculty,['Riley Demo'])
  assert.deepEqual(row.meetings.map(m=>[m.days,m.startMin,m.endMin]),[[[1,4],690,855]])
})

test('Timeline uses each term heading and full section, actual credits and grade or enrollment status',()=>{
  const bubble=(id,title,credit,mark)=>element(id+': '+title+' Credits: '+credit+' Credits, Pass/Fail only '+mark,{
    '.dp-planneditemlink, a[id^="timeline-schedule-listitem-header-"]':element(id+': '+title),
    '.dp-gradedisplay, span[id^="display-grade-"]':element(mark)
  },{},{classList:{contains:()=>false}})
  const column=(label,rows)=>element('',{'.dp-termheader':element(label+' ×',{a:element(label)})},{'div.dp-coursebubble':rows})
  const timeline=[column('Fall 2026 Wenzhou',[bubble('DEMO*1100*W01','First Studio',6,'P')]),
    column('Winter 2027 Wenzhou',[bubble('TEST*1011*W03','Math Lab',4,'✓')]),
    column('Spring 2027 Wenzhou',[bubble('TEST*0221*W12','Practice',3,'✔'),bubble('TEST*2999*WHS01','Example',2,'')]),
    column('Fall 2027',[bubble('TEST*1010*01','Art',1,'')])]
  const {courses}=scan({timeline})
  assert.deepEqual(courses.map(r=>[r.termCode,r.code,r.section,r.title,r.credits,r.grade,r.state]),[
    ['2026FAW','DEMO 1100','W01','First Studio',6,'P','COMPLETED'],
    ['2027WIW','TEST 1011','W03','Math Lab',4,'','REGISTERED_NOT_STARTED'],
    ['2027SPW','TEST 0221','W12','Practice',3,'','REGISTERED_NOT_STARTED'],
    ['2027SPW','TEST 2999','WHS01','Example',2,'','PLANNED'],
    ['2027FA','TEST 1010','01','Art',1,'','PLANNED']
  ])
})

test('a Planned Timeline card keeps its own clock and does not inherit a time from a warning',()=>{
  const sample = (mark,warning='')=>{
    const title='TEST*2999*WHS01: Seminar'
    const bubble=element(title+' Credits: 3 Credits '+(warning||'T/Th 10:00 AM - 11:15 AM'),{
      '.dp-planneditemlink, a[id^="timeline-schedule-listitem-header-"]':element(title),
      '.dp-gradedisplay, span[id^="display-grade-"]':element(mark),
      '.dp-warning-bubble':element(warning),
      'section.dp-completedcoursetable':element('')
    },{},{classList:{contains:name=>name==='dp-coursebubble-planned'}})
    const label=element('Spring 2027 Wenzhou')
    const li=element('',{'.dp-termheader':element('',{a:label})},{'div.dp-coursebubble':[bubble]})
    return scan({timeline:[li]}).courses[0]
  }
  const planned=sample('')
  assert.equal(planned.state,'PLANNED')
  assert.deepEqual(planned.meetings.map(m=>[m.days,m.startMin,m.endMin]),[[[2,4],600,675]])
  assert.equal(sample('✓').state,'REGISTERED_NOT_STARTED')
  assert.equal(sample('P').state,'COMPLETED')
  assert.equal(sample('Planned','Conflict with M/W 9:00 AM - 10:15 AM').meetings,undefined)
})

test('可变学分区间不代表所选学分，单独列明的本次学分才可导入',()=>{
  for(const credit of ['1–3 Credits','1 to 3 Credits','0.5 - 12.5 Credits','1.5至5.5 学分','1 到 6 學分']){
    const {courses:[row]}=scan({cards:[card('W01','Registered','T 12:00-13:00',{credit})]})
    assert.equal(row.credits,undefined,credit)
    assert.equal(row.creditsPending,true,credit)
  }
  const options={credit:'1–3 Credits (2.5 Credits)'}
  const {courses:[selected]}=scan({cards:[card('W01','Registered','T 12:00-13:00',options)]})
  assert.equal(selected.credits,2.5)
  assert.equal(selected.creditsPending,undefined)
  const tables=[grades('Spring 2027','Final Grade',[['TEST*1710','B','2.75'],['TEST*1711','A','1–3']])]
  const scores=scan({tables}).courses
  assert.equal(scores.find(r=>r.code==='TEST 1710').credits,2.75)
  assert.equal(scores.find(r=>r.code==='TEST 1711').credits,undefined)
})

test('缺失和不合法的日期、时间、班号不会被猜成有效排课',()=>{
  for(const time of ['TBD','W 10:00 - 11:15 AM','周二 10:88-11:45','Fri 13:00 PM-3:00 PM','M 15:00–14:00']){
    const {courses:[row]}=scan({cards:[card('','在修',time,{dates:'2027-02-30 - 2027-05-01'})]})
    assert.ok(!row.meetings?.length,time)
    assert.ok(!row.startDate)
    assert.ok(!row.section,'credit was taken as a section')
  }
})

test('无学期的记录不默认写入当前学期，不取其他学期的课程汇总',()=>{
  const cards=[card('W02','Registered','TBD',{term:''})]
  const summaries=['2026FAW-enrolled-credits-ceus','2027SPW-planned-credits-ceus']
  const missing=scan({cards,summaries,tables:[grades('','Final grade',[['TEST 1810','C+']])]})
  assert.equal(missing.courses.length,0)
  assert.equal(missing.skippedCount,2)
  const [row]=scan({cards,summaries,label:'2027 年春季學期'}).courses
  assert.equal(row.term,'2027 Spring')
  assert.equal(row.termCode,'2027SPW')
})

test('从成绩表的正确列读取全角等级、分数和零分，待公布不作为成绩',()=>{
  const data=scan({tables:[
    grades('2026年秋季','總評成績',[['TEST*1234*W01','Ａ＋'],['TEST 1235','99.50'],['TEST 1236','0'],['TEST 1237','—']]),
    grades('','Final Grade',[['TEST 1234','NP'],['TEST 1998','101'],['TEST 1999','?'],['Spring 2027','A']],'student-grade-table-2027SPW')
  ]})
  assert.deepEqual(data.courses.map(r=>[r.code,r.term,r.grade,r.state]),[
    ['TEST 1234','2026 Fall','A+','COMPLETED'],['TEST 1235','2026 Fall','99.50','COMPLETED'],
    ['TEST 1236','2026 Fall','0','COMPLETED'],['TEST 1237','2026 Fall','','IN_PROGRESS'],
    ['TEST 1234','2027 Spring','NP','COMPLETED']
  ])
  assert.equal(data.skippedCount,2)
})

test('成绩表和时间线给出的学期原码保留校区及暑期分段，不借用另一校区同号班的时间',()=>{
  const grade=(label,code)=>grades(label,'Final Grade',[['TEST*1710*01','A']],'student-grade-table-'+code)
  const current=card('01','Registered','T 10:00-11:00',{term:'2027SPW'})
  const {courses:[row]}=scan({cards:[current],tables:[grade('Spring 2027','2027SP')]})
  assert.equal(row.termCode,'2027SP')
  assert.equal(row.grade,'A')
  assert.equal(row.meetings,undefined)
  const alias=scan({cards:[current],tables:[grade('Spring 2027','27/SPWZ')]}).courses[0]
  assert.equal(alias.meetings[0].startMin,600)
  const other=scan({tables:[grade('Spring 2027','2026FAW')]}).courses[0]
  assert.equal(other.termCode,undefined)
  const conflict=scan({tables:[grade('Spring 2027 (2027SPW)','2027SP')]}).courses[0]
  assert.equal(conflict.termCode,undefined)
  const summer=scan({tables:[grade('Summer 2027','27/S2WZ')]}).courses[0]
  assert.equal(summer.termCode,'27/S2WZ')
  const bubble=element('TEST*1710*01',{
    '.dp-planneditemlink, a[id^="timeline-schedule-listitem-header-"]':element('TEST*1710*01'),
    '.dp-gradedisplay, span[id^="display-grade-"]':element('✓')
  })
  const timeline=[element('',{'a[id]':{id:'timeline-2027SP'}},{'div.dp-coursebubble':[bubble]})]
  assert.equal(scan({timeline}).courses[0].termCode,'2027SP')
})

test('中方记录识别短学期码、繁体成绩和退课，不借用历史列表第一行的学期',()=>{
  const data=scan({china:true,body:'Course history 26/FAWZ 27/SPWZ',history:[
    historyRow('TEST 1701','26/FAWZ','優秀'),historyRow('TEST 1702','2027年春季','通過'),
    historyRow('TEST 1703','27/SPWZ','','已退課'),historyRow('TEST 1704','','83')
  ]})
  assert.deepEqual(data.courses.map(r=>[r.term,r.grade,r.state]),[
    ['2026 Fall','优秀','COMPLETED'],['2027 Spring','通过','COMPLETED'],['2027 Spring','','dropped']
  ])
  assert.equal(data.skippedCount,1)
})

test('单学期成绩页可沿用唯一的页标题，多学期历史中不可补猜',()=>{
  const row={...historyRow('TEST 1820','','B'),id:'trTERM_CLASSES$1'}
  const single=scan({china:true,body:'Spring 2027',history:[row]})
  assert.equal(single.courses[0].term,'2027 Spring')
  const mixed=scan({china:true,body:'Fall 2026 and Spring 2027',history:[row]})
  assert.equal(mixed.courses.length,0)
  assert.equal(mixed.skippedCount,1)
})

test('Chinese-side imports accept exactly the numeric PE codes in the guide, never a student number or US course',()=>{
  const guide=readFileSync('assets/guide.js','utf8')
  const documented=[...guide.matchAll(/\["体育","(\d{6})"/g)].map(m=>m[1])
  assert.ok(documented.includes('321008'))
  const codes=[...documented,'321000','321014','321021','123456','3210087','id 321008']
  const history=codes.map(code=>historyRow(code,'26/FAWZ','A-'))
  assert.deepEqual(scan({china:true,history}).courses.map(r=>r.code),documented)
  assert.equal(scan({tables:[grades('2026 Fall','Final Grade',[['321008','A-']])]}).courses.length,0)
})
