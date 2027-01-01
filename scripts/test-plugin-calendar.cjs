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
      return {ok:!!result, json:async()=>({ok:true,...result})}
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

test('automatic retries are bounded, skip manual entries and never repeat on rapid online events',async()=>{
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
  assert.equal(calls,8)
  assert.equal(peak,2)
  assert.equal(a.writes,0)
  const b=app(()=>{calls++;return {sections:[catalog]}})
  planner.registerSection(b.data,{...catalog,meetings:[]},{course})
  await b.online()
  assert.equal(calls,8)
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
