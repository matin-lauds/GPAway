'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const planner = require('../assets/term-planner-store')
const catalog = require('../api/_lib/keanwise-catalog')
const dashboard = require('../api/_lib/dashboard.cjs')

const course = {
  sectionId:'33045', termCode:'2027SPW', termLabel:'Spring 2027 Wenzhou',
  courseCode:'MATH 1010', sectionNumber:'W01', credits:3, title:'Foundations of Math',
  faculty:['Example, Jane'], startDate:'2027-02-15', endDate:'2027-06-02',
  meetings:[{days:[2,4], startMin:600, endMin:675, room:'A 101'}]
}
const blank = () => ({version:1,major:'finance',enrollmentYear:2026,currentTerm:'0-秋季',
  registrations:{},US:{records:{},rules:''},China:{records:{},rules:''}})

test('注册与排课分开显示，异源班级 ID 不导致重复，移除最后一个班级才清理站内登记',()=>{
  const state=blank()
  state.registrations['0-春季']=['MATH 1010']
  assert.equal(planner.sectionStatus(state,course),'registered')
  planner.addSectionToPlan(state,{...course,sectionId:'2027SPW:MATH*1010*W01'})
  assert.equal(planner.sectionStatus(state,course),'planned')
  assert.equal(planner.sectionStatus(state,{...course,termCode:'2026FAW'}),'available')
  planner.addSectionToPlan(state,course)
  assert.equal(planner.getActivePlan(state,course.termCode).sections.length,1)
  const other={...course,sectionId:'33046',sectionNumber:'W02'}
  planner.addSectionToPlan(state,other)
  planner.removeScheduledSection(state,course.termCode,'33045')
  assert.deepEqual(state.registrations['0-春季'],['MATH 1010'])
  planner.removeScheduledSection(state,course.termCode,'33046')
  assert.deepEqual(state.registrations['0-春季'],[])
})

test('站内移除保护正式成绩、重修与另一校区的登记，注册列表移除可以精确撤销',()=>{
  const state=blank()
  planner.registerSection(state,course)
  planner.registerSection(state,{...course,termCode:'2027SP',sectionId:'us1',sectionNumber:'01'})
  planner.removeScheduledSection(state,course.termCode,course.sectionId)
  assert.deepEqual(state.registrations['0-春季'],['MATH 1010'])
  const removed=planner.detachCourse(state,'0-春季','MATH 1010')
  assert.equal(removed.length,1)
  planner.restoreSections(state,removed)
  state.US.records['MATH 1010']={grade:'B',status:2}
  planner.removeScheduledSection(state,'2027SP','us1')
  assert.deepEqual(state.registrations['0-春季'],['MATH 1010'])
  assert.deepEqual(planner.registrationIds(state,'0-春季'),[])
  assert.equal(state.US.records['MATH 1010'].grade,'B')
  planner.registerSection(state,course)
  assert.deepEqual(planner.registrationIds(state,'0-春季'),['MATH 1010'])
  assert.throws(()=>planner.registerSection(state,{...course,termCode:'2032SPW'}))
  assert.equal(state.registrations['0-秋季'],undefined)
})

test('a zero score in a legacy backup survives clearing and reloading without re-registering',()=>{
  const state=blank(),key='0-春季',id='MATH 2400'
  planner.registerSection(state,{...course,courseCode:id})
  state.US.records[id]={status:1,grade:'',score:0,gradeMode:'score',credit:0,confirmed:true,
    visits:0,minutes:0,requirement:'',notes:''}
  const {data}=dashboard(state)
  planner.removeScheduledSection(data,course.termCode,course.sectionId)
  const restored=dashboard(data).data
  assert.equal(restored.US.records[id].score,'0')
  assert.equal(restored.registrations[key].includes(id),true)
  assert.deepEqual(Array.from(planner.registrationIds(restored,key)),[])
  assert.ok(planner.completedAttempt(restored.US.records[id],key))
})

test('旧收藏、课表和目录外课程经服务端及前端同一解码路径往返，不共享账号元数据',()=>{
  const state=blank()
  state.starredSections=[course]
  state.kwStarredSections=[course]
  const extra={...course,courseCode:'XYZ 1987',title:'Test Seminar',credits:2}
  planner.registerSection(state,extra)
  const {data,Core}=dashboard(state)
  assert.equal(Core.findCourse('US','XYZ 1987').credits,2)
  assert.equal(data.kwStarredSections.length,1)
  assert.equal(data.kwStarredSections[0].sectionId,'33045')
  assert.equal(data.termPlans['2027SPW'].plans[0].sections[0].title,'Test Seminar')
  assert.equal(dashboard(blank()).Core.findCourse('US','XYZ 1987') == null,true)
  assert.deepEqual(dashboard(data).data,data)
})

test('无效日期、空时间和原型属性不能生成日历事件，跨周但不重叠的短学期无冲突',()=>{
  const invalid={...course,meetings:[{days:[null,1],startMin:null,endMin:800},{days:[2],startMin:900,endMin:700}]}
  const clean=planner.sanitizeSection(invalid)
  assert.ok(clean.meetings.every(m=>m.isTbd))
  assert.equal(require('../api/_lib/calendar-format').buildCalendar({}, {sections:[clean]}).ics.includes('BEGIN:VEVENT'),false)
  assert.throws(()=>planner.ensureTermBucket({},'__proto__'))
  assert.equal(Object.prototype.plans,undefined)
  assert.deepEqual(planner.findSectionConflicts(course,{...course,sectionId:'later',startDate:'2027-06-03',endDate:'2027-07-30'}),[])
  assert.deepEqual(planner.findSectionConflicts(course,{...course,sectionId:'weekend',startDate:'2027-02-20',endDate:'2027-02-21'}),[])
  assert.equal(planner.findSectionConflicts(course,{...course,sectionId:'same'}).length,1)
})

test('同一上游查询的并发筛选与回退互相独立，只访问公开目录，后续页失败不会缓存残缺结果',async()=>{
  catalog.resetRuntimeForTest()
  const requests=[]
  let failLater=false
  const fetchImpl=async(url,init)=>{
    const target=new URL(url)
    assert.equal(target.origin,'https://kean-ss.colleague.elluciancloud.com')
    assert.equal(init.redirect,'error')
    assert.ok(!init.headers.Authorization)
    requests.push(target.pathname)
    if(target.pathname==='/Student/Courses/Search'){
      assert.equal(init.method,'GET')
      return new Response('<input name="__RequestVerificationToken" value="test">')
    }
    assert.equal(target.pathname,'/Student/Courses/PostSearchCriteria')
    assert.equal(init.method,'POST')
    const body=JSON.parse(init.body)
    assert.deepEqual(body.subjects,['MATH'])
    const p=body.pageNumber
    if(p===2&&failLater)return new Response(null,{status:429})
    return Response.json({TotalPages:2,TotalItems:2,CurrentPageIndex:p,Sections:[{
      Id:String(p),TermId:'2027SPW',SectionNameDisplay:'MATH*1010*W0'+p,
      Available:p===1?0:1,MinimumCredits:null,Course:{MinimumCredits:3}
    }]})
  }
  const query={term:'2027SPW',subject:'MATH'}
  const search=seatStatus=>catalog.searchCatalog({...query,seatStatus},{fetchImpl})
  const [open,closed]=await Promise.all([search('open'),search('closed')])
  assert.equal(requests.length,3)
  assert.equal(open.sections[0].sectionId,'2')
  assert.equal(closed.sections[0].sectionId,'1')
  assert.equal(closed.sections[0].credits,3)
  assert.equal(closed.cascade.sections.length,2)
  for(const entry of catalog._runtime.searchCache.values()) entry.savedAt-=10*60*1000
  failLater=true
  const stale=await search('open')
  assert.equal(stale.stale,true)
  assert.equal(stale.totalItems,1)
  assert.equal(stale.sections[0].sectionId,'2')
  assert.equal(catalog._runtime.inFlightSearches.size,0)
  await assert.rejects(catalog.searchCatalog({term:'bad'},{fetchImpl}),{status:400})
})

test('导出按校区保留当地时间，跨午夜顺延，按字节折行并跳过日期未定、已结束的课次',()=>{
  const exportOne=(input)=>require('../api/_lib/calendar-format').buildCalendar({termCode:input.termCode,termLabel:'课表\rX-TEST:X'}, {sections:[input]})
  const chinese=exportOne({...course,title:'课程🌸'.repeat(60), meetings:[{days:[2,4],startMin:1335,endMin:1440,room:'A\r\nBEGIN:VALARM'}]})
  assert.match(chinese.ics,/DTSTART;TZID=Asia\/Shanghai:20270216T221500/)
  assert.match(chinese.ics,/DTEND;TZID=Asia\/Shanghai:20270217T000000/)
  assert.match(chinese.ics,/UNTIL=20270602T155959Z/)
  assert.doesNotMatch(chinese.ics,/[\r\n](BEGIN:VALARM|X-TEST)/)
  assert.ok(chinese.ics.split('\r\n').every(line=>Buffer.byteLength(line)<=75))
  const us=exportOne({...course,termCode:'2027SP'})
  assert.match(us.ics,/DTSTART;TZID=America\/New_York:20270216T100000/)
  assert.match(us.ics,/UNTIL=20270603T035959Z/)
  assert.match(us.ics,/BEGIN:DAYLIGHT/)
  for (const sec of [{...course,endDate:''},{...course,startDate:''},{...course,endDate:course.startDate}]){
    const result=exportOne(sec)
    assert.deepEqual(result.skipped,[course.courseCode])
    assert.doesNotMatch(result.ics,/BEGIN:VEVENT/)
  }
})

test('同课多班不重复计分，未排班的注册课程、冬夏季上限与用户确认均计入预检',()=>{
  const state=blank()
  const summer={...course,termCode:'2027SUW'}
  const winter={...course,termCode:'2027WIW'}
  const registrations=[{code:'ACCT 2200',credits:3}]
  assert.equal(planner.evaluateAddition(state,summer,{registrations}).overCreditLimit,false)
  const w=planner.evaluateAddition(state,winter,{registrations})
  assert.equal(w.creditLimit,4)
  assert.equal(w.projectedCredits,6)
  assert.equal(w.overCreditLimit,true)
  state.advisorApprovals={'2027WIW':6,'unknown':9,'2027FAW':10000,'2027SUW':'10'}
  planner.registerSection(state,winter)
  const second={...winter,sectionNumber:'W02',sectionId:'second'}
  assert.equal(planner.sectionStatus(state,second),'alternate')
  const check=planner.evaluateAddition(state,second,{registrations})
  assert.equal(check.projectedCredits,6)
  assert.equal(check.overCreditLimit,false)
  assert.equal(planner.evaluateAddition(state,{...second,courseCode:'ECON 1020'},{registrations}).overCreditLimit,true)
  assert.deepEqual(dashboard(state).data.advisorApprovals,{'2027WIW':6})
  assert.equal(planner.analyzePlan([winter,second]).totalCredits,3)
})

test('备份内的关联标识无法改写其他登记，班级筛选按完整编号匹配',()=>{
  const state=blank()
  state.registrations['0-春季']=['CPS 1032','MATH 1010']
  planner.addSectionToPlan(state,{...course,registrationId:'CPS 1032'})
  const decoded=dashboard(state).data
  assert.equal(planner.getActivePlan(decoded,course.termCode).sections[0].registrationId,'MATH 1010')
  planner.removeScheduledSection(state,course.termCode,course.sectionId)
  assert.deepEqual(state.registrations['0-春季'],['CPS 1032'])
  const sec={...course,number:'1010',subject:'MATH',academicLevel:'UG'}
  const match=catalog.applyLocalFilters([sec,{...sec,sectionNumber:'W010'},{...sec,number:'1010H'}],
    catalog.normalizeQuery({subject:'MATH',courseNumber:'1010',sectionNumber:'W01'}))
  assert.deepEqual(match,[sec])
})

test('a changed section number updates its standard label without overwriting cross-listings',()=>{
  const refreshed={...course,sectionName:'MATH*1010*W01',sectionNumber:'W02'}
  assert.equal(planner.sanitizeSection(refreshed).sectionName,'MATH*1010*W02')
  assert.equal(planner.sanitizeSection({...refreshed,sectionName:'STAT*1010*W01'}).sectionName,'STAT*1010*W01')
  assert.equal(planner.sanitizeSection({...refreshed,sectionName:'Honors Lab'}).sectionName,'Honors Lab')
  const fromCatalog=catalog.normalizeSection({Number:'W02',SectionNameDisplay:'MATH*1010*W01',TermCode:course.termCode})
  assert.equal(fromCatalog.sectionName,'MATH*1010*W02')
})
