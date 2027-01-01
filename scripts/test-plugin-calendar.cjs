'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const planner = require('../assets/term-planner-store')
const read = file => fs.readFileSync('assets/' + file, 'utf8')
const popup = read('plugin-ui/popup.js')
const diff = vm.runInNewContext(popup.slice(popup.indexOf('function resolveChinaId('), popup.indexOf('function termOrder(')) + '\ncomputeSyncDiff')
const duplicateRegistrations = vm.runInNewContext(popup.slice(popup.indexOf('function duplicateRegistrations('), popup.indexOf('function termOrder(')) + '\nduplicateRegistrations')
const core = read('core-app.js')
const syncCode = core.slice(core.indexOf('const Retakes ='), core.indexOf('function courseFlags(')) +
  core.slice(core.indexOf('const seasonRank ='), core.indexOf('window.__gpawayGetEnrollmentYear =')) +
  core.slice(core.indexOf('window.__gpawaySyncKeanwise ='), core.indexOf('  render()', core.indexOf('return { count, term }')))
const code = 'TEST 1710', term = '0-春季'
const course = {code, id:code, system:'US', term:'2027 Spring', termCode:'2027SPW', section:'01',
  state:'REGISTERED_NOT_STARTED', startDate:'2027-02-15', endDate:'2027-06-02', faculty:['Studio Staff'],
  meetings:[{days:[1], startMin:600, endMin:675}]}

// 真正的站内同步、排课补全与弹窗差异判定，只替换存储和目录请求。
function app(search, timers = {}) {
  const events = {}
  let writes = 0, selected
  const window = {GPAwayTermPlanner:planner, __gpawayActiveAccount:{keyId:'fixture'},
    __gpawayCloud:{claimPlannedRefresh:timers.claim || (async()=>true)},
    addEventListener:(name,fn)=>{events[name]=fn},
    __gpawayPlanningTerm:()=>selected,
    GPAwayPlannerBridge:{getData:()=>ctx.data,notifyDataChanged(){},updateData:(fn,options)=>{
      const next=structuredClone(ctx.data)
      fn(next)
      ctx.data=next
      if(options?.targetTermKey)selected=options.targetTermKey
      writes++
    }},
    __gpawayCatalogLookup:id=>({id, code:id, system:'US'}), __gpawayReadCoreData:()=>ctx.data}
  const ctx = {
    data:{currentTerm:'0-秋季', enrollmentYear:2026, US:{records:{}}, registrations:{}},
    window, document:{getElementById:()=>null}, registrationTerm:'0-秋季', findCourse:(_system,id)=>({code:id}),
    Core:{currentTermKey:d=>d.currentTerm, getRecord:(d,system,id)=>({...d[system].records[id]}), clearCourseGrade:()=>{}},
    saveData:d=>{ctx.data=d}, selectPlanningTerm(value){selected=value}, render(){}, AbortController, URLSearchParams, setTimeout, clearTimeout, ...timers,
    fetch:async url=>{
      const result=await search?.(new URL(url,'https://fixture.invalid').searchParams)
      return {ok:!!result && !result.httpStatus, status:result?.httpStatus, json:async()=>({ok:true,...result})}
    }
  }
  vm.runInNewContext(syncCode,ctx)
  vm.runInNewContext(read('calendar-planner.js'),ctx)
  return {
    get data(){return ctx.data},
    get writes(){return writes},
    get selected(){return selected},
    get calendar(){return window.GPAwayCalendarPlanner},
    get owner(){return window.__gpawayActiveAccount},
    online:()=>events.online(),
    switchAccount(){window.__gpawayActiveAccount={keyId:'new-owner'}},
    edit(){ctx.data=structuredClone(ctx.data)},
    browse(value){selected=value},
    reset(){window.GPAwayCalendarPlanner.reset()},
    sections:key=>planner.getActivePlan(ctx.data,key)?.sections||[],
    changes:rows=>diff(rows,'US',window.__gpawayGetExistingSummary()),
    duplicates:rows=>Array.from(duplicateRegistrations(rows,window.__gpawayGetExistingSummary())),
    async sync(...rows){
      const items=structuredClone(rows)
      await window.GPAwayCalendarPlanner.preparePluginItems(items,window.__gpawayActiveAccount)
      const count=window.__gpawaySyncKeanwise(items,2026,null,[])
      window.GPAwayCalendarPlanner.finishSync(window.__gpawayActiveAccount,items,ctx.data)
      return count
    }
  }
}

test('repeat imports and changing sections keep the elective ID, its own credits and only one registration',async()=>{
  const a=app(),slot='Free Electives'
  a.data.registrations[term]=[slot]
  a.data.US.records[slot]={courseCode:code,courseName:'Chosen title',courseCredits:2.5,notes:'Keep this',status:0}
  for(const section of ['01','01','02','02']){
    const row={...course,section,credits:section==='01'?2:3}
    assert.equal(await a.sync(row),1)
    assert.deepEqual(Array.from(a.data.registrations[term]),[slot])
    assert.equal(a.data.US.records[code],undefined)
    assert.equal(a.data.US.records[slot].courseCredits,2.5)
    assert.equal(a.data.US.records[slot].notes,'Keep this')
    const sections=a.sections(course.termCode)
    assert.equal(sections.length,1)
    assert.equal(sections[0].registrationId,slot)
    assert.equal(sections[0].sectionNumber,section)
    assert.equal(a.changes([row]).length,0)
  }
})

test('two matching registrations in the same term are reported without modifying either one',async()=>{
  const a=app(),slot='Free Electives'
  const row={...course,credits:3}
  await a.sync(row)
  a.data.registrations[term].push(slot)
  a.data.US.records[slot]={courseCode:code,courseCredits:2.5,status:0}
  const before=JSON.stringify(a.data)
  assert.equal(a.changes([row]).length,1)
  assert.deepEqual(a.duplicates([row,row]),[code])
  assert.deepEqual(a.duplicates([{...row,term:'2026 Fall'}]),[])
  assert.equal(await a.sync({...row,credits:2}),0)
  assert.equal(await a.sync({...row,state:'dropped'}),0)
  assert.equal(JSON.stringify(a.data),before)
})

test('a credit-only change is synced once and an incomplete scan keeps the same section’s credits',async()=>{
  const a=app()
  const initial={...course,credits:1.5}, next={...course,credits:2.5}
  assert.equal(await a.sync(initial),1)
  assert.equal(a.changes([initial]).length,0)
  assert.equal(a.changes([next]).length,1)
  assert.equal(await a.sync(next),1)
  assert.equal(a.changes([next]).length,0)
  assert.equal(a.changes([course]).length,0)
  await a.sync({...course,faculty:['New Teacher']})
  assert.equal(planner.scheduledCredits(a.data,code,term),2.5)
  assert.equal(a.sections('2027SPW')[0].credits,2.5)
})

test('a scan can repair a calendar cleared by an old release without overwriting its grade',async()=>{
  const done={...course,state:'COMPLETED',source:'timeline',grade:'A',credits:3,
    meetings:[{...course.meetings[0],room:'A101'}]}
  const a=app()
  await a.sync(done)
  const [section]=a.sections(course.termCode)
  assert.equal(a.changes([done]).length,0)
  assert.equal(planner.removePlannedSection(a.data,course.termCode,section.sectionId),null)
  planner.removeSectionFromPlan(a.data,course.termCode,section.sectionId)
  assert.equal(planner.sectionStatus(a.data,section),'registered')
  const [choice]=a.changes([done])
  assert.equal(choice.isUpdate,true)
  assert.equal(a.changes([{...done,section:''}]).length,0)
  assert.equal(a.changes([{...done,state:'PLANNED',grade:''}]).length,0)
  const record=a.data.US.records[code]
  record.score='96'
  record.gradeMode='score'
  const saved=JSON.stringify(record)
  assert.equal(await a.sync(done),1)
  assert.equal(JSON.stringify(a.data.US.records[code]),saved)
  assert.equal(a.sections(course.termCode).length,1)
  assert.equal(a.changes([done]).length,0)
  assert.deepEqual(Array.from(a.data.registrations[term]),[code])
})

test('removing a Timeline plan updates the registration, catalog and next extension scan',async()=>{
  const a=app()
  const plan={...course,state:'PLANNED',source:'timeline',grade:'',credits:3,
    meetings:[{...course.meetings[0],room:'A101'}]}
  await a.sync(plan)
  const [sec]=a.sections(course.termCode)
  assert.equal(a.changes([plan]).length,0)
  assert.ok(planner.removePlannedSection(a.data,course.termCode,sec.sectionId))
  assert.equal(planner.sectionStatus(a.data,sec),'available')
  assert.equal(a.data.registrations[term].length,0)
  assert.equal(a.data.US.records[code].syncTerm,undefined)
  assert.equal(a.changes([plan])[0].isUpdate,false)
})

test('late section details can complete a matching manual grade without granting grade sync rights',async()=>{
  const gate=Promise.withResolvers()
  const a=app(()=>gate.promise,{setTimeout:(fn,ms)=>setTimeout(fn,ms===3500?1:ms)})
  const original={grade:'A',status:2,confirmed:true,notes:'Manual grade'}
  a.data.US.records[code]={...original}
  a.data.registrations[term]=[code]
  const done={...course,meetings:[],state:'COMPLETED',source:'timeline',grade:'A',credits:3}
  assert.equal(await a.sync(done),1)
  gate.resolve({sections:[catalog]})
  await a.calendar.waitForSync(a.owner)
  assert.equal(a.sections(course.termCode)[0].meetings[0]?.startMin,660)
  assert.equal(await a.sync({...done,grade:'B'}),0)
  assert.deepEqual({...a.data.US.records[code]},original)
})

test('a completed-only import opens its own campus and keeps the academic term unchanged',async()=>{
  const a=app()
  await a.sync({...course,state:'COMPLETED',grade:'A',termCode:'2027SP',section:'01'})
  assert.equal(a.selected,'2027SP')
  assert.equal(a.data.currentTerm,'0-秋季')
  assert.equal(a.sections('2027SP')[0].meetings[0].startMin,600)
  assert.equal(a.sections('2027SPW').length,0)
})

test('a grade-only record can recover its section on a later Timeline scan, without losing its campus or mark',async()=>{
  const a=app()
  const row={...course,termCode:'2027SP',section:'',credits:3,state:'COMPLETED',grade:'P'}
  assert.equal(await a.sync(row),1)
  assert.equal(planner.calendarTermCode(a.data,term),'2027SP')
  assert.equal(a.sections('2027SP').length,0)
  const full={...row,section:'03',source:'timeline',meetings:[{...course.meetings[0],room:'A101'}]}
  assert.equal(await a.sync(full),1)
  assert.equal(a.data.US.records[code].grade,'P')
  assert.equal(a.data.US.records[code].scheduleLookup,undefined)
  assert.equal(a.sections('2027SP')[0].meetings[0].startMin,600)
  assert.equal(planner.scheduledCredits(a.data,code,term),3)
  assert.equal(a.changes([full]).length,0)
  assert.deepEqual(Array.from(a.data.registrations[term]),[code])
})

test('a grade table with no section keeps verified credits without inventing a class',async()=>{
  const a=app()
  const row={...course,section:'',credits:2.75,state:'COMPLETED',grade:'A'}
  assert.equal(await a.sync(row),1)
  assert.equal(planner.scheduledCredits(a.data,code,term),2.75)
  assert.equal(a.sections('2027SPW').length,0)
  assert.equal(a.changes([row]).length,0)
  assert.equal(a.changes([{...row,credits:2.5}]).length,1)
  const b=app()
  await b.sync({...course,credits:1.5})
  await b.sync(row)
  assert.equal(b.sections('2027SPW')[0].credits,2.75)
  assert.equal(b.changes([row]).length,0)
})

test('same class updates dates or faculty without losing known hours or triggering another update',async()=>{
  const a=app()
  await a.sync(course)
  for(const update of [{...course,startDate:'2027-03-01'}, {...course,faculty:['Fixture Tutor'],startDate:'2027-03-01',meetings:[]}]){
    assert.equal(a.changes([update]).length,1)
    assert.equal(await a.sync(update),1)
    const [section]=a.sections('2027SPW')
    assert.equal(section.startDate,update.startDate)
    assert.equal(section.faculty[0],update.faculty[0])
    assert.equal(section.meetings[0].startMin,600)
    assert.equal(a.changes([update]).length,0)
  }
  assert.equal(a.changes([{...course,faculty:[' fixture  tutor '],startDate:'',endDate:''}]).length,0)
  assert.equal(a.changes([{...course,faculty:[],startDate:'',endDate:''}]).length,0)
})

test('a legacy grade with no campus reuses only the unique exact class from that season',async()=>{
  const a=app()
  const enrolled={...course,termCode:'2027SP',credits:2.5}
  await a.sync(enrolled)
  const grade={...course,termCode:'',grade:'B+',state:'COMPLETED',meetings:[],startDate:'',endDate:'',faculty:[]}
  assert.equal(await a.sync(grade),1)
  assert.equal(a.sections('2027SPW').length,0)
  const [saved]=a.sections('2027SP')
  assert.equal(saved.credits,2.5)
  assert.equal(saved.startDate,course.startDate)
  assert.equal(saved.meetings[0].startMin,600)
  assert.equal(a.data.US.records[code].grade,'B+')
  assert.equal(a.changes([grade]).length,0)
  const blank=app()
  await blank.sync({...grade,credits:2})
  assert.equal(blank.sections('2027SPW').length,0)
  assert.equal(planner.scheduledCredits(blank.data,code,term),2)
  assert.equal(blank.changes([{...grade,credits:2}]).length,0)
  assert.equal(blank.changes([{...grade,credits:2.5}]).length,1)
})

test('a grade without a unique campus or matching section changes no unrelated credits, times or locations',async()=>{
  for(const kind of ['same-number','different-section','no-section-other-campus']){
    const a=app()
    await a.sync({...course,credits:1.5})
    if(kind==='same-number')await a.sync({...course,termCode:'2027SP',credits:2.5,meetings:[{days:[3],startMin:750,endMin:805}]})
    const before=JSON.stringify(a.data.termPlans)
    const row={...course,state:'COMPLETED',grade:'B',termCode:kind==='no-section-other-campus'?'2027SP':'',
      section:kind==='same-number'?'01':kind==='different-section'?'02':'',credits:4,meetings:[],startDate:'',endDate:''}
    assert.equal(await a.sync(row),1)
    assert.equal(JSON.stringify(a.data.termPlans),before,kind)
    assert.equal(a.data.US.records[code].grade,'B')
    assert.equal(a.changes([row]).length,0)
  }
})

test('switching campus keeps a manual alternative and unrelated courses even when both campuses use section 01',async()=>{
  const a=app()
  await a.sync(course)
  const same=a.sections('2027SPW')[0]
  const manual={...same,sectionId:'manual',sectionNumber:'02',pluginRegistered:undefined}
  planner.registerSection(a.data,manual,{course})
  planner.registerSection(a.data,{...manual,sectionId:'other',courseCode:'TEST 9999',registrationId:'TEST 9999'})
  const moved={...course,termCode:'2027SP'}
  const drop={...course,state:'dropped'}
  assert.equal(a.changes([moved,drop]).length,2)
  assert.equal(await a.sync(moved),1)
  // 模拟重新加载已保存的课表后才确认退班。
  a.data.termPlans=planner.sanitizeTermPlans(a.data.termPlans)
  assert.equal(a.changes([moved,drop]).length,1)
  assert.equal(await a.sync(drop),1)
  assert.deepEqual(Array.from(a.sections('2027SPW'),s=>s.sectionId),['manual','other'])
  assert.equal(a.sections('2027SP')[0].sectionNumber,'01')
  assert.equal(a.changes([moved,drop]).length,0)
  assert.equal(await a.sync({...drop,section:'02'}),0)
  assert.equal(await a.sync({...drop,termCode:'2027SP'}),1)
  assert.equal(a.sections('2027SP').length,0)
  assert.ok(a.data.registrations[term].includes(code))
  assert.equal(a.sections('2027SPW')[0].sectionId,'manual')
})

test('a 3.1.6 generated section can be replaced, while a manually added section and other term survive',async()=>{
  const a=app()
  await a.sync(course)
  const saved=a.sections('2027SPW')[0]
  delete saved.pluginRegistered
  planner.registerSection(a.data,{...saved,sectionId:'manual',sectionNumber:'03'},{course})
  planner.addSectionToPlan(a.data,{...saved,termCode:'2026FAW',sectionId:'other-term'})
  assert.equal(await a.sync({...course,section:'02'}),1)
  assert.deepEqual(Array.from(a.sections('2027SPW'),s=>s.sectionNumber),['03','02'])
  assert.equal(a.sections('2026FAW')[0].sectionId,'other-term')
  assert.equal(await a.sync({...course,state:'dropped',section:'03'}),0)
})

const catalog={...course,sectionId:'cat-01',courseCode:code,sectionNumber:'01',faculty:['Outdated Instructor'],
  meetings:[{days:[4],startMin:660,endMin:735,room:'Old room'}]}

const byCode = {...course,section:'',meetings:[],faculty:[],startDate:'',endDate:''}

const loginClock = class extends Date {
  constructor(...args){ super(...(args.length ? args : ['2027-01-05T07:00:00Z'])) }
}
function planned(a,number=1710,overrides={}) {
  const courseCode='TEST '+number
  return planner.registerSection(a.data,{...catalog,courseCode,sectionId:'local-'+number,
    pluginLookup:'verified',faculty:['TBA'],credits:3,...overrides}).section
}

test('a new confirmed Timeline scan retries the same untimed section even after a verified match and reload',async()=>{
  for(const state of ['PLANNED','REGISTERED_NOT_STARTED']){
    const row={...course,source:'timeline',state,section:'WHS01',faculty:[],meetings:[],credits:3}
    const section={...catalog,sectionNumber:'WHS01',sectionId:'official',credits:3,faculty:['TBA']}
    const queries=[]
    const a=app(q=>{
      queries.push([q.get('term'),q.get('sectionNumber')])
      return {sections:[{...section,meetings:queries.length===1?[{days:[2,4],isTbd:true}]:
        [{days:[2,4],startMin:600,endMin:675,room:'Lab 201'}]}]}
    })
    assert.equal(await a.sync(row),1)
    const [before]=a.sections(course.termCode)
    assert.equal(before.pluginLookup,'verified')
    assert.equal(before.meetings[0].isTbd,true)
    const registration=structuredClone(a.data.registrations)
    a.data.termPlans=planner.sanitizeTermPlans(a.data.termPlans)
    a.reset()
    assert.equal(a.changes([row]).length,1)
    assert.equal(await a.sync(row),1)
    assert.deepEqual(queries,[['2027SPW','WHS01'],['2027SPW','WHS01']])
    assert.deepEqual(structuredClone(a.data.registrations),registration)
    const [saved]=a.sections(course.termCode)
    assert.equal(saved.meetings[0].startMin,600)
    assert.equal(saved.meetings[0].endMin,675)
    assert.equal(saved.pluginRegistered,state!=='PLANNED')
    assert.equal(saved.credits,3)
    assert.equal(saved.faculty[0],'TBA')
    assert.equal(a.changes([row]).length,0)
  }
})

test('the checkmark on a saved Timeline plan changes its enrollment flag once and never in reverse',async()=>{
  const currentStatus=vm.runInNewContext(core.slice(core.indexOf('  const hasCourseGrade = record =>'),
    core.indexOf('  store.statuses[2] ='))+'\ncourseStatus',{window:{GPAwayTermPlanner:planner}})
  const row={...course,state:'PLANNED',source:'timeline',meetings:[],faculty:[],
    startDate:'2099-02-15',endDate:'2099-06-02'}
  const a=app(()=>({sections:[catalog]}))
  await a.sync(row)
  a.data.currentTerm=term
  assert.equal(currentStatus(a.data,'US',code,a.data.US.records[code]),3)
  assert.equal(a.sections(course.termCode)[0].pluginRegistered,false)
  assert.equal(a.changes([row]).length,0)
  assert.equal(a.changes([{...row,section:'02'}]).length,0)
  const enrolled={...row,state:'REGISTERED_NOT_STARTED'}
  assert.equal(a.changes([enrolled]).length,1)
  await a.sync(enrolled)
  assert.equal(a.sections(course.termCode)[0].pluginRegistered,true)
  assert.equal(currentStatus(a.data,'US',code,a.data.US.records[code]),3)
  assert.equal(planner.canRemovePlannedSection(a.data,a.sections(course.termCode)[0]),true)
  assert.equal(currentStatus(a.data,'US',code,{grade:'B+'}),2)
  assert.equal(a.sections(course.termCode).length,1)
  assert.equal(a.data.registrations[term].length,1)
  assert.equal(a.changes([enrolled]).length,0)
  assert.equal(a.changes([row]).length,0)
  await a.sync({...row,source:'schedule',state:'IN_PROGRESS'})
  assert.equal(currentStatus(a.data,'US',code,a.data.US.records[code]),1)
  assert.equal(planner.removePlannedSection(a.data,course.termCode,a.sections(course.termCode)[0].sectionId),null)
})

test('a first Timeline checkmark can be corrected by exact catalog dates, including after a slow lookup',async()=>{
  for (const slow of [false,true]) {
    const gate=Promise.withResolvers()
    const result={sections:[{...catalog,startDate:'2099-02-15',endDate:'2099-05-31'}]}
    const a=app(()=>slow?gate.promise:result,{setTimeout:(fn,ms)=>setTimeout(fn,ms===3500?1:ms)})
    a.data.currentTerm=term
    const row={...course,source:'timeline',state:'IN_PROGRESS',startDate:'',endDate:'',meetings:[],faculty:[]}
    assert.equal(await a.sync(row),1)
    const eligible=()=>planner.canRemovePlannedSection(a.data,a.sections(course.termCode)[0])
    if(slow){
      assert.equal(eligible(),false)
      gate.resolve(result)
      await a.calendar.waitForSync(a.owner)
    }
    assert.equal(eligible(),true)
    assert.equal(a.changes([row]).length,0)
    await a.sync({...row,source:'schedule'})
    assert.equal(eligible(),false)
    await a.sync(row)
    assert.equal(eligible(),false,'an explicit in-progress state wins over later Timeline estimates')
  }
})

test('only a fresh login checks planned classes, once per course, with one write across all sections',async()=>{
  const requests=[]
  let active=0,peak=0
  const a=app(async q=>{
    requests.push(q)
    peak=Math.max(peak,++active)
    await new Promise(r=>setImmediate(r))
    active--
    const updated={...catalog,courseCode:'TEST '+q.get('courseNumber'),faculty:['New Faculty'],credits:1,
      meetings:[{days:[2],startMin:900,endMin:975,room:'East 212'}]}
    return {sections:[updated,{...updated,sectionNumber:'02',sectionId:'other',faculty:['Second Faculty']}]}
  },{Date:loginClock})
  planned(a)
  planned(a,1710,{sectionNumber:'02',sectionId:'local-alt'})
  planned(a,1720,{faculty:['Former Faculty']})
  a.data.US.records[code]={status:0,syncTerm:term,notes:'keep me'}
  const records=JSON.stringify([a.data.US,a.data.registrations,a.data.kwCourseMeta])
  await a.online()
  assert.equal(requests.length,0)
  await Promise.all([a.calendar.refreshPlanned(),a.calendar.refreshPlanned()])
  assert.equal(peak,1)
  assert.equal(requests.length,2)
  assert.ok(requests.every(q=>q.get('term')==='2027SPW' && q.get('subject')==='TEST' &&
    q.get('keyword')==='TEST '+q.get('courseNumber') && !q.has('sectionNumber')))
  assert.equal(a.writes,1)
  const sections=a.sections('2027SPW')
  assert.deepEqual(Array.from(sections,s=>s.faculty[0]),['New Faculty','Second Faculty','New Faculty'])
  for (const section of sections) {
    assert.equal(section.meetings[0].room,'East 212')
    assert.equal(section.meetings[0].startMin,900)
    assert.equal(section.credits,3)
    assert.match(section.sectionId,/^local-/)
  }
  assert.equal(JSON.stringify([a.data.US,a.data.registrations,a.data.kwCourseMeta]),records)
  await a.calendar.refreshPlanned()
  await a.online()
  assert.equal(requests.length,2)
  a.reset()
  await a.calendar.refreshPlanned()
  assert.equal(requests.length,4)
  assert.equal(a.writes,1,'unchanged information requires no cloud write')
})

test('sign-in excludes the current term, earlier terms, classes that started, grades, retakes and inactive plans before fetching',async()=>{
  const requested=[]
  const a=app(q=>{requested.push(q.get('courseNumber'));return {sections:[]}},{Date:loginClock})
  a.data.currentTerm='0-冬季'
  planned(a,1801,{termCode:'2026FAW',meetings:[],pluginLookup:'pending'})
  planned(a,1802,{termCode:'2027WIW',meetings:[],pluginLookup:'pending'})
  planned(a,1803,{startDate:'2027-01-04'})
  planned(a,1804,{startDate:'',meetings:[{...catalog.meetings[0],startDate:'2027-01-05'}]})
  for(const [i,record] of [{status:1},{status:2},{grade:'P'},{letterGrade:'B+'},{score:'82'},
    {retakes:[{}]},{unlinkedGrade:{grade:'A'}},{syncTerm:'0-冬季'}].entries()){
    const section=planned(a,1810+i)
    a.data.US.records[section.courseCode]=record
  }
  planned(a,1820,{sectionNumber:'',sectionName:''})
  planned(a,1821,{sectionNumber:'W99'})
  planned(a,1822)
  a.data.registrations[term]=a.data.registrations[term].filter(id=>id!=='TEST 1822')
  a.data.termPlans['2027SPW'].plans.push({id:'unused',sections:[{...catalog,courseCode:'TEST 1823'}]})
  await a.calendar.refreshPlanned()
  assert.deepEqual(requested,['1821'])
  assert.equal(a.writes,0)
})

test('a sign-in never downgrades verified times or staff and discards ambiguous, stale or different-campus results',async()=>{
  for(const result of [null,{sections:[]},{stale:true,sections:[catalog]},
    {cachedAt:'2020-01-01T00:00:00Z',sections:[catalog]},
    {sections:[catalog,{...catalog,sectionId:'second'}]},
    {sections:[{...catalog,termCode:'2027SP'}]},{sections:[{...catalog,sectionNumber:'02'}]},
    {sections:[{...catalog,meetings:[],faculty:['TBA']}]},
    {sections:[{...catalog,meetings:[{...catalog.meetings[0],room:''}],faculty:[]}]}]){
    const a=app(()=>result,{Date:loginClock})
    planned(a,1710,{faculty:['Saved Faculty']})
    await a.calendar.refreshPlanned()
    assert.equal(a.writes,0)
  }
})

test('a pending login response cannot change a course that started, was graded, edited or changed accounts',async()=>{
  for (const change of ['switchAccount','edit','reset','started','graded','dropped']) {
    const gate=Promise.withResolvers()
    const a=app(()=>gate.promise,{Date:loginClock})
    planned(a)
    const update=a.calendar.refreshPlanned()
    if(change==='started')a.data.currentTerm=term
    else if(change==='graded')a.data.US.records[code]={grade:'B'}
    else if(change==='dropped')a.data.registrations[term]=[]
    else a[change]()
    gate.resolve({sections:[catalog]})
    await update
    assert.equal(a.writes,0,change)
  }
})

test('rate limiting interrupts a sign-in batch without a polling loop or any mutation',async()=>{
  let calls=0
  const a=app(()=>{calls++;return {httpStatus:503}},{Date:loginClock})
  for(let i=0;i<12;i++)planned(a,2000+i)
  await a.calendar.refreshPlanned()
  await a.online()
  assert.equal(calls,1)
  assert.equal(a.writes,0)
})

test('only the device granted the daily slot starts a lookup, and an empty plan consumes no slot',async()=>{
  let claims=0,requests=0
  const newDevice=()=>app(()=>{requests++;return {sections:[catalog]}},
    {Date:loginClock,claim:async()=>++claims===1})
  await newDevice().calendar.refreshPlanned()
  assert.equal(claims,0)
  const clients=[newDevice(),newDevice(),newDevice()]
  for(const a of clients)planned(a)
  await Promise.all(clients.map(a=>a.calendar.refreshPlanned()))
  assert.equal(claims,3)
  assert.equal(requests,1)
  assert.deepEqual(clients.map(a=>a.writes),[1,0,0])
  await clients[2].sync({...course,code:'TEST 1900',meetings:[],faculty:[]})
  assert.equal(requests,2,'confirmed plugin imports are independent')
})

test('a multi-term Timeline import keeps looking up completed sections after the extension receipt',async()=>{
  const gate=Promise.withResolvers()
  const a=app(()=>gate.promise,{setTimeout:(fn,ms)=>setTimeout(fn,ms<5000?1:1000)})
  const done={...byCode,section:'01',grade:'P',state:'COMPLETED',credits:4}
  await a.sync(done)
  assert.equal(a.data.US.records[code].grade,'P')
  gate.resolve({sections:[catalog]})
  await a.calendar.waitForSync(a.owner)
  const [sec]=a.sections(course.termCode)
  assert.equal(sec.meetings[0]?.startMin,660)
  assert.equal(sec.faculty[0],catalog.faculty[0])
  assert.equal(sec.credits,4)
  assert.equal(a.data.US.records[code].grade,'P')
  assert.equal(a.changes([done]).length,0)
  assert.equal(a.writes,1)
})

test('completed classes with a unique synced enrollment recover offline, including pre-upgrade grade imports',async()=>{
  let online=false
  const a=app(()=>online?{sections:[catalog]}:null)
  await a.sync({...byCode,section:'01',grade:'B+',state:'COMPLETED',credits:3})
  const [old]=a.sections(course.termCode)
  old.pluginRegistered=false
  const before=JSON.stringify(a.data.US.records)
  online=true
  await a.online()
  const [saved]=a.sections(course.termCode)
  assert.equal(saved.meetings[0]?.startMin,660)
  assert.equal(JSON.stringify(a.data.US.records),before)
  assert.equal(saved.sectionId,old.sectionId)
  assert.equal(a.writes,1)
})

test('Schedule and Grades in either order keep the calendar, final grade and credits',async()=>{
  const done={...byCode,section:'01',grade:'A-',state:'COMPLETED',credits:4}
  for (const rows of [[done,course],[course,done]]){
    const a=app()
    for(const row of rows)await a.sync(row)
    const [sec]=a.sections(course.termCode)
    assert.equal(sec.meetings[0]?.startMin,600)
    assert.equal(sec.faculty[0],course.faculty[0])
    assert.equal(a.data.US.records[code].grade,'A-')
    assert.equal(sec.credits,4)
    assert.equal(a.sections(course.termCode).length,1)
  }
})

test('a timed class with complete dates still picks up its instructor and room by exact term and section',async()=>{
  for (const faculty of [[],['TBA'],['T.B.D.'],['Instructor: To be announced']]) {
    const calls=[]
    const match={...catalog,faculty:['Morgan Demo'],meetings:[{...course.meetings[0],room:'Building B303'}]}
    const a=app(q=>{
      calls.push([q.get('term'),q.get('courseNumber'),q.get('sectionNumber')])
      return {sections:[{...match,termCode:'2027SP',faculty:['Different Campus']},
        {...match,sectionNumber:'02',faculty:['Other Section']},match]}
    })
    const item={...course,faculty}
    await a.sync(item)
    const [sec]=a.sections(course.termCode)
    assert.deepEqual(calls,[['2027SPW','1710','01']])
    assert.equal(sec.faculty.join(), 'Morgan Demo')
    assert.equal(sec.meetings[0].room,'Building B303')
    assert.equal(a.changes([item]).length,0)
    const ics=require('../api/_lib/calendar-format').buildCalendar(a.data.termPlans[course.termCode],{sections:[sec]}).ics
    assert.match(ics,/Morgan Demo/)
    assert.match(ics,/Building B303/)
  }
})

test('late and offline faculty-only repairs persist even if dates and meeting times did not change',async()=>{
  const full={...course,faculty:['TBA'],meetings:[{...course.meetings[0],room:'Studio'}]}
  const match={...catalog,faculty:['Jordan Example'],meetings:full.meetings}
  let release
  const a=app(()=>new Promise(resolve=>{release=resolve}),{
    setTimeout:(fn,ms)=>setTimeout(fn,ms<5000?1:1000)
  })
  await a.sync(full)
  assert.equal(a.sections(course.termCode)[0].faculty[0],'TBA')
  assert.ok(release)
  release({sections:[match]})
  await a.calendar.waitForSync(a.owner)
  assert.equal(a.sections(course.termCode)[0].faculty[0],'Jordan Example')
  assert.equal(a.writes,1)
  let online=false
  const b=app(()=>online?{sections:[match]}:null)
  await b.sync(full)
  online=true
  await b.online()
  assert.equal(b.sections(course.termCode)[0].faculty[0],'Jordan Example')
  assert.equal(b.writes,1)
  await b.sync(full)
  assert.equal(b.sections(course.termCode)[0].faculty[0],'Jordan Example')
})

test('an incomplete row does not hide the remaining confirmed meeting days or create repeat imports',async()=>{
  const start=course.meetings[0]
  const confirmed=[{...start,days:[1,3],room:'B303'},{days:[5],startMin:840,endMin:900,room:'Lab 101'}]
  for(const meetings of [[start],[start,{days:[5],isTbd:true}]]){
    const a=app(()=>({sections:[{...catalog,meetings:confirmed}]}))
    const row={...course,meetings}
    await a.sync(row)
    const [sec]=a.sections(course.termCode)
    assert.deepEqual(structuredClone(sec.meetings.map(m=>[m.days,m.startMin,m.room])),[[[1,3],600,'B303'],[[5],840,'Lab 101']])
    assert.equal(planner.scheduleGaps(sec).time,false)
    assert.equal(a.changes([row]).length,0)
  }
})

test('an actual TBA teacher does not invalidate a schedule or replace a named instructor',async()=>{
  const official={...catalog,faculty:['TBA'],meetings:[{...course.meetings[0],room:'Studio'}]}
  const a=app(()=>({sections:[official]}))
  await a.sync({...course,faculty:['TBA']})
  const [sec]=a.sections(course.termCode)
  assert.equal(sec.faculty[0],'TBA')
  assert.equal(sec.meetings[0].isTbd,false)
  assert.equal(sec.meetings[0].room,'Studio')
  await a.sync({...course,faculty:['Taylor Test']})
  await a.sync({...course,faculty:['TBA']})
  assert.equal(a.sections(course.termCode)[0].faculty[0],'Taylor Test')
  assert.equal(a.changes([{...course,faculty:['TBA']}]).length,0)
})

test('new faculty alone must not transfer rooms or extra days from a conflicting timetable',async()=>{
  const a=app(()=>({sections:[{...catalog,faculty:['Correct Faculty']}]}))
  await a.sync({...course,faculty:['TBA']})
  const [sec]=a.sections(course.termCode)
  assert.equal(sec.faculty[0],'Correct Faculty')
  assert.equal(sec.meetings.length,1)
  assert.equal(sec.meetings[0].room,'')
  assert.equal(sec.meetings[0].startMin,600)
})

test('a missing course code stays outside GPA, registrations and the calendar feed until a class is chosen',async()=>{
  const a=app(()=>{throw Error('No directory search by title')})
  const row={system:'US',term:'2027 Spring',termCode:'2027SP',state:'REGISTERED_NOT_STARTED',code:'',title:'Test Seminar',missingCode:true}
  assert.equal(a.changes([row]).length,1)
  assert.equal(await a.sync(row),1)
  assert.equal(a.changes([row]).length,0)
  await a.sync(row)
  assert.equal(a.data.kwPendingCourses.length,1)
  assert.equal(a.selected,'2027SP')
  assert.deepEqual(Object.keys(a.data.registrations),[])
  assert.deepEqual(Object.keys(a.data.US.records),[])
  assert.equal(a.sections('2027SP').length,0)
  await a.sync({...course,title:row.title})
  assert.equal(a.data.kwPendingCourses.length,1,'another campus does not clear a pending row')
  await a.sync({...course,termCode:'2027SP',title:row.title})
  assert.equal(a.data.kwPendingCourses?.length || 0,0)
  assert.equal(a.changes([row]).length,0)
})

test('an upcoming code-only import uses the exact course in its own semester and opens it without advancing the current term', async()=>{
  const requests=[]
  const a=app(q=>{
    requests.push(Object.fromEntries(q))
    return {sections:[catalog,{...catalog,termCode:'2027SP'}, {...catalog,courseCode:'TEST 1710A'}]}
  })
  assert.equal(await a.sync(byCode),1)
  assert.equal(requests.length,1)
  assert.equal(requests[0].term,'2027SPW')
  assert.equal(requests[0].courseNumber,'1710')
  assert.equal(requests[0].subject,'TEST')
  assert.equal(requests[0].sectionNumber,undefined)
  assert.equal(a.selected,course.termCode)
  assert.equal(a.data.currentTerm,'0-秋季')
  const [sec]=a.sections(course.termCode)
  assert.equal(sec.sectionId,catalog.sectionId)
  assert.equal(sec.sectionNumber,'01')
  assert.equal(sec.meetings[0].startMin,660)
  assert.equal(sec.pluginRegistered,true)
  assert.equal(a.changes([byCode]).length,0)
  assert.match(require('../api/_lib/calendar-format').buildCalendar(a.data.termPlans[course.termCode],{sections:[sec]}).ics,/BEGIN:VEVENT/)
})

test('mixed old and new labels for the same spring open one calendar without changing academic progress',async()=>{
  const a=app(()=>null)
  await a.sync(course,{...byCode,termCode:'',code:'TEST 1212',section:'W02'})
  assert.equal(a.selected,'2027SPW')
  assert.equal(a.data.currentTerm,'0-秋季')
})

test('a season label resolves a missing campus only after all matching directory terms have answered',async()=>{
  const item={...byCode,termCode:'',section:'01',credits:2.5}
  for (const kind of ['ambiguous','failed','stale','missing','unique']) {
    const queries=[]
    const a=app(q=>{
      if(q.get('mode')==='meta')return {terms:['2026FAW','2027SPW','2027SP'].map(code=>({code}))}
      queries.push(q.get('term'))
      if(q.get('term')==='2027SPW')return {sections:[catalog]}
      if(kind==='failed')throw Error('network')
      return {stale:kind==='stale',sections:kind==='ambiguous'?[{...catalog,termCode:'2027SP'}]:
        kind==='missing'?[{...catalog,termCode:'2027SP',sectionNumber:''}]:[]}
    })
    assert.equal(await a.sync(item),1)
    assert.deepEqual(queries.sort(),['2027SP','2027SPW'])
    assert.equal(a.sections('2027SP').length,0)
    assert.equal(a.sections('2027SPW').length,kind==='unique'||kind==='missing'?1:0,kind)
    assert.equal(a.changes([item]).length,kind==='unique'||kind==='missing'?0:1,kind)
    assert.equal(planner.scheduledCredits(a.data,code,term),2.5)
  }
})

test('a course with more than one section needs reliable evidence and can be rescanned',async()=>{
  const second={...catalog,sectionNumber:'02',sectionId:'cat-02',faculty:['Studio Staff'],meetings:course.meetings}
  const a=app(()=>({sections:[catalog,second]}))
  assert.equal(await a.sync(byCode),1)
  assert.equal(a.sections(course.termCode).length,0)
  assert.equal(a.changes([byCode]).length,1)
  assert.equal(await a.sync({...byCode,faculty:second.faculty}),1)
  assert.equal(a.sections(course.termCode)[0].sectionNumber,'02')
  assert.equal(a.data.registrations[term].length,1)
})

test('a TBA instructor neither disqualifies a section nor distinguishes two otherwise identical sections',async()=>{
  for(const [source,faculty] of [['TBA','Faculty A'],['Faculty A','TBA'],['TBD','To be announced']]){
    const a=app(()=>({sections:[{...catalog,faculty:[faculty]}]}))
    await a.sync({...byCode,faculty:[source]})
    const [sec]=a.sections('2027SPW')
    assert.equal(sec?.sectionNumber,'01')
    assert.equal(sec.meetings[0].startMin,660)
    assert.deepEqual(planner.scheduleGaps(sec),{time:false,dates:false})
    assert.match(require('../api/_lib/calendar-format').buildCalendar(a.data.termPlans['2027SPW'],{sections:[sec]}).ics,/BEGIN:VEVENT/)
  }
  const uncertain=app(()=>({sections:[catalog,{...catalog,sectionId:'cat-02',sectionNumber:'02',faculty:['TBA']}]}))
  await uncertain.sync({...byCode,faculty:['TBA']})
  assert.equal(uncertain.sections('2027SPW').length,0)
  assert.deepEqual([...uncertain.data.registrations[term]],[code])
  await uncertain.sync({...byCode,section:'02',faculty:['TBA']})
  assert.equal(uncertain.sections('2027SPW')[0].sectionNumber,'02')
})

test('offline code-only enrollment recovers on reconnect without guessing a campus or losing the selected credits',async()=>{
  let offline=true
  const a=app(q=>offline?null:{sections:[catalog]})
  const item={...byCode,credits:2.75,termCode:'27/SPWZ'}
  await a.sync(item)
  assert.equal(a.sections('2027SPW').length,0)
  assert.equal(a.changes([item]).length,1)
  a.edit()
  offline=false
  await a.online()
  const [sec]=a.sections('2027SPW')
  assert.equal(sec.credits,2.75)
  assert.equal(sec.meetings[0].startMin,660)
  assert.equal(a.changes([item]).length,0)
  assert.equal(a.writes,1)
})

test('slow catalog responses continue after the extension receipt and do not trigger a second query',async()=>{
  let release,calls=0
  const a=app(()=>{calls++;return new Promise(resolve=>{release=resolve})},{
    setTimeout:(fn,ms)=>setTimeout(fn,ms<5000?1:1000)
  })
  const item={...byCode,section:'01'}
  await a.sync(item)
  release({sections:[catalog]})
  await a.calendar.waitForSync(a.owner)
  assert.equal(a.sections('2027SPW')[0].meetings[0].startMin,660)
  assert.equal(a.writes,1)
  assert.equal(calls,1)
})

test('a delayed legacy campus resolution follows the imported term without pulling users back from another semester',async()=>{
  for(const navigate of [false,true]){
    const gate=Promise.withResolvers()
    const a=app(q=>q.get('mode')==='meta'?{terms:[{code:'2027SPW'},{code:'2027SP'}]}:
      q.get('term')==='2027SPW'?{sections:[]}:gate.promise,{setTimeout:(fn,ms)=>setTimeout(fn,ms===3500?1:ms)})
    await a.sync({...byCode,section:'01',termCode:''})
    if(navigate)a.browse('2026FAW')
    gate.resolve({sections:[{...catalog,termCode:'2027SP'}]})
    await a.calendar.waitForSync(a.owner)
    assert.equal(a.selected,navigate?'2026FAW':'2027SP')
    assert.equal(a.sections('2027SP').length,1)
    assert.equal(a.sections('2027SPW').length,0)
  }
})

test('slow lookups handle fixed and variable credits exactly like synchronous results',async()=>{
  for (const [maxCredits,credits,result] of [[3,2.25,2.25],[0,undefined,1],[3,undefined,NaN]]) {
    const gate=Promise.withResolvers()
    const a=app(()=>gate.promise,{setTimeout:(fn,ms)=>setTimeout(fn,ms===3500?1:ms)})
    await a.sync({...course,credits,meetings:[]})
    gate.resolve({sections:[{...catalog,credits:1,maxCredits}]})
    await a.calendar.waitForSync(a.owner)
    assert.equal(planner.scheduledCredits(a.data,code,term),result)
  }
})

test('a legacy packet with the original term label queries one campus even with no separate term code',async()=>{
  for(const [term,expected] of [['Fall 2026 Wenzhou','2026FAW'],['Fall 2026','2026FA']]){
    const searches=[]
    const a=app(q=>{searches.push(q.get('term'));return {sections:[{...catalog,termCode:expected}]}})
    await a.sync({...course,term,termCode:'',meetings:[]})
    assert.deepEqual(searches,[expected])
    assert.equal(a.sections(expected)[0].termLabel,term)
  }
})

test('directory enrichment keeps explicit credits, fills fixed values and leaves ranges unresolved',async()=>{
  for (const [maxCredits,credits,result] of [[3,2.25,2.25],[0,undefined,1],[3,undefined,NaN]]) {
    const a=app(()=>({sections:[{...catalog,credits:1,maxCredits}]}))
    await a.sync({...course,credits,meetings:[]})
    const [saved]=a.sections('2027SPW')
    assert.equal(saved.sectionId,catalog.sectionId)
    assert.equal(planner.scheduledCredits(a.data,code,term),result)
    assert.equal(Boolean(saved.creditsPending),Number.isNaN(result))
  }
})

test('the directory fills missing dates without replacing source times, rooms or faculty',async()=>{
  const a=app(()=>({sections:[catalog]}))
  const item={...course,startDate:'',endDate:''}
  await a.sync(item)
  const [saved]=a.sections('2027SPW')
  assert.equal(saved.startDate,catalog.startDate)
  assert.equal(saved.endDate,catalog.endDate)
  assert.equal(saved.faculty[0],course.faculty[0])
  assert.equal(saved.meetings[0].startMin,600)
  assert.equal(saved.meetings[0].room,'')
  assert.equal(a.changes([item]).length,0)
})

test('offline registration can recover a unique section on the next page without accepting ambiguous results',async()=>{
  const requests=[]
  let mode='offline'
  const a=app(q=>{
    const page=Number(q.get('page'))
    requests.push([q.get('courseNumber'),q.get('sectionNumber'),page])
    if(mode==='offline') throw Error('offline')
    if(page===2 && mode==='interrupted')throw Error('offline again')
    const other={...catalog,termCode:'2027SP'}
    const first=mode==='unique'?other:{...catalog,sectionId:'different'}
    return {totalPages:2,page,sections:[page===1?first:catalog]}
  })
  const item={...course,meetings:[]}
  for(mode of ['offline','ambiguous','interrupted']){
    await a.sync(item)
    assert.equal(a.sections('2027SPW')[0].meetings.length,0)
    assert.equal(a.changes([item]).length,1)
  }
  mode='unique'
  await a.sync(item)
  assert.deepEqual(requests.slice(-2),[['1710','01',1],['1710','01',2]])
  assert.equal(a.sections('2027SPW')[0].meetings[0].startMin,660)
  assert.equal(a.changes([item]).length,0)
})

test('large subjects use one narrower search and never accept an incomplete match',async()=>{
  for(const complete of [true,false]){
    const requests=[]
    const a=app(q=>{
      requests.push(q.get('keyword'))
      return {totalPages:q.get('keyword') && complete?1:20,sections:[catalog]}
    })
    await a.sync({...course,meetings:[]})
    assert.deepEqual(requests,[null,code])
    assert.equal(a.sections('2027SPW')[0].meetings.length,complete?1:0)
  }
})

test('returning online fills calendar dates only, retaining verified times, registration and credits',async()=>{
  let calls=0
  const a=app(()=>++calls===1?null:{sections:[catalog]})
  const partial={...course,startDate:'',endDate:'',credits:4}
  await a.sync(partial)
  assert.equal(a.changes([partial]).length,1)
  const [before]=a.sections('2027SPW')
  assert.deepEqual(planner.scheduleGaps(before),{time:false,dates:true})
  await Promise.all([a.online(),a.online(),a.online()])
  const [after]=a.sections('2027SPW')
  assert.equal(calls,2)
  assert.equal(a.writes,1)
  assert.equal(after.sectionId,before.sectionId)
  assert.equal(after.credits,4)
  assert.equal(after.meetings[0].startMin,600)
  assert.equal(planner.withDates(after.meetings[0],after).startDate,'2027-02-15')
  assert.deepEqual(planner.scheduleGaps(after),{time:false,dates:false})
  assert.equal(a.changes([partial]).length,0)
})

test('background responses cannot commit after an account switch, sign-out or edit',async()=>{
  for(const change of ['switchAccount','reset','edit']){
    let calls=0,release
    const a=app(()=>++calls===1?null:new Promise(resolve=>{release=resolve}))
    await a.sync({...course,meetings:[]})
    const pending=a.online()
    a[change]()
    release({sections:[catalog]})
    await pending
    assert.equal(a.writes,0,change)
    assert.equal(a.sections('2027SPW')[0].meetings.length,0)
  }
})

test('recovery drains every queued section with two workers, skips manual entries and coalesces online events',async()=>{
  let offline=true,active=0,peak=0,calls=0
  const a=app(async()=>{
    if(offline)return null
    calls++
    peak=Math.max(peak,++active)
    await new Promise(resolve=>setImmediate(resolve))
    active--
    return {sections:[]}
  })
  const rows=Array.from('ABCDEFGHIJ',c=>({...course,code:'X'+c+' 1710',meetings:[]}))
  await a.sync(...rows)
  offline=false
  await a.online()
  await a.online()
  assert.equal(calls,rows.length)
  assert.equal(peak,2)
  assert.equal(a.writes,0)
  const b=app(()=>{calls++;return {sections:[catalog]}})
  planner.registerSection(b.data,{...catalog,meetings:[]},{course})
  await b.online()
  assert.equal(calls,rows.length)
  assert.equal(b.writes,0)
})

test('different date ranges for each part of a class survive enrichment and count as complete',async()=>{
  const meetings=[{days:[1],startMin:600,endMin:675,startDate:'2027-02-15',endDate:'2027-03-31'},
    {days:[3],startMin:630,endMin:705,startDate:'2027-04-01',endDate:'2027-06-02'}]
  const a=app(()=>({sections:[{...catalog,meetings}]}))
  await a.sync({...course,meetings:[]})
  const [section]=a.sections('2027SPW')
  assert.deepEqual(planner.scheduleGaps(section),{time:false,dates:false})
  assert.equal(planner.withDates(section.meetings[0],section).endDate,'2027-03-31')
  assert.equal(planner.withDates(section.meetings[1],section).startDate,'2027-04-01')
})

test('a grade-only section is not offered again for absent meeting times, but real changes and active classes still are',async()=>{
  const a=app()
  const grade={...course,state:'COMPLETED',grade:'A-',meetings:[],startDate:'',endDate:'',faculty:[]}
  assert.equal(await a.sync(grade),1)
  assert.equal(a.data.US.records[code].grade,'A-')
  assert.equal(a.sections(course.termCode).length,1)
  assert.equal(a.changes([grade]).length,0)
  assert.equal(a.changes([{...grade,grade:'B'}]).length,1)
  assert.equal(a.changes([{...grade,meetings:course.meetings}]).length,1)
  const b=app(),upcoming={...grade,state:'REGISTERED_NOT_STARTED',grade:''}
  assert.equal(await b.sync(upcoming),1)
  assert.equal(b.changes([upcoming]).length,1)
})

test('the same upcoming Chinese-side PE import keeps one slot even with a zero status',async()=>{
  const a=app()
  a.data.China={records:{}}
  const pe={code:'321008',id:'pe1',term:'2027 Spring',system:'China',state:'REGISTERED_NOT_STARTED',grade:''}
  assert.equal(await a.sync(pe),1)
  assert.equal(a.data.China.records.pe1.status,0)
  const ctx={data:a.data, window:{}}
  vm.runInNewContext(core.slice(core.indexOf('const seasonRank ='),core.indexOf('window.__gpawayGetEnrollmentYear =')),ctx)
  const existing=ctx.window.__gpawayGetExistingSummary()
  assert.equal(existing.china.pe1.courseCode,pe.code)
  assert.equal(diff([pe],'CHINA',existing).length,0)
  assert.equal(diff([{...pe,state:'IN_PROGRESS'}],'CHINA',existing).length,1)
  assert.equal(diff([{...pe,code:'321003'}],'CHINA',existing).length,1)
})
