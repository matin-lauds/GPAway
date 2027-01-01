/**
 * KeanWISE 课程目录与日历排课全流程自动化测试（scripts/test-keanwise-calendar.cjs）
 * 覆盖：动态默认学期、访客令牌查课、中心化缓存、403/429 冷却退避与失败回退缓存、
 * 分类与多条件叠加筛选、自动识别学期建计划、同课替换/保留、时间冲突与 19 学分上限、
 * 多套方案切换与持久化、日历移除同步、iCal 导出、5 栏目 Dock 与构建产物校验。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const kw = require(path.join(ROOT, 'api/_lib/keanwise-catalog.js'));
const planner = require(path.join(ROOT, 'assets/term-planner-store.js'));

test('WKU academic terms follow published teaching dates in Shanghai, including gaps, cohorts and August summer II',()=>{
  const period = (at,enrollmentYear=2026)=>planner.wkuTermKey({enrollmentYear},new Date(at))
  for(const [start,end,term] of [
    ['2026-08-31','2026-12-17','0-秋季'],['2027-01-04','2027-01-22','0-冬季'],
    ['2027-02-15','2027-06-02','0-春季'],['2027-06-07','2027-07-16','0-夏季']]){
    const first=Date.parse(start+'T00:00:00+08:00'),last=Date.parse(end+'T23:59:59.999+08:00')
    assert.equal(period(first-1),null)
    assert.equal(period(first),term)
    assert.equal(period(last),term)
    assert.equal(period(last+1),null)
  }
  assert.equal(period('2026-08-18',2025),'0-夏季')
  assert.equal(period('2026-08-18'),null)
  assert.equal(period('2027-01-01'),null)
  const firstTerm=(enrollmentYear,date,studyYear)=>planner.wkuTermKey({enrollmentYear,studyYear},new Date(date),true)
  assert.equal(firstTerm(2026,'2027-01-01'),'0-秋季')
  assert.equal(firstTerm(2025,'2027-01-23'),'1-冬季')
  assert.equal(firstTerm(2024,'2027-02-14T16:00Z'),'2-春季')
  assert.equal(firstTerm(2023,'2027-06-05'),'3-春季')
  assert.equal(firstTerm(2026,'2027-01-05',2),'2-冬季')
  assert.equal(firstTerm(2026,'2027-02-15',2),'2-春季')
  assert.equal(firstTerm(2027,'2027-02-15'),null)
  assert.equal(firstTerm(2026,'2027-12-01'),null)
  assert.equal(period('2027-02-17',2023),'3-春季')
  assert.equal(period('2027-02-17',2022),null)
  assert.equal(period('2027-09-13'),null)
  assert.equal(period('2027-01-04',null),null)
  const data={enrollmentYear:2026,registrations:{},US:{records:{}}}
  assert.equal(planner.followsWkuCalendar(data),true)
  planner.registerSection(data,{sectionId:'a',courseCode:'DEMO 1010',termCode:'2027SP',sectionNumber:'01',credits:3})
  assert.equal(planner.followsWkuCalendar(data),false)
  assert.equal(planner.followsWkuCalendar({...data,followWkuCalendar:true}),true)
  assert.equal(planner.followsWkuCalendar({followWkuCalendar:false}),false)
})

test('parallel planned-course lookups share one guest session and one upstream search across student accounts',async()=>{
  kw.resetRuntimeForTest()
  const mock=createMockKeanwiseFetch()
  const load=()=>kw.searchCatalog({term:'27/SPWZ',subject:'MATH',courseNumber:'1010',keyword:'MATH 1010',pageSize:100},
    {fetchImpl:mock.fetchImpl})
  const all=await Promise.all(Array.from({length:100},load))
  assert.ok(all.every(page=>!page.stale&&page.sections.some(s=>s.sectionNumber==='W01')))
  assert.equal(mock.calls.length,2)
  assert.equal((await load()).cached,true)
  assert.equal(mock.calls.length,2)
  kw.resetRuntimeForTest()
})

/**
 * 构造一个可控的模拟 KeanWISE fetch 函数，用于测试访客令牌、缓存、限频退避与失败回退。
 * @param {object} opts 控制参数
 * @returns {{fetchImpl:Function, calls:Array}}
 */
function createMockKeanwiseFetch(opts = {}) {
  const calls = [];
  let failSearchStatus = opts.failSearchStatus || 0;
  const mockTerms = opts.terms || [
    { Item1: '26/FAWZ', Item2: 'Fall 2026 Wenzhou' },
    { Item1: '27/SP', Item2: 'Spring 2027' },
    { Item1: '27/SPWZ', Item2: 'Spring 2027 Wenzhou' }
  ];
  const mockSections = opts.sections || [
    {
      Id: 'sec-101',
      TermId: '27/SPWZ',
      TermDisplay: 'Spring 2027 Wenzhou',
      Course: { SubjectCode: 'MATH', Number: '1010', MinimumCredits: 3, Title: 'FOUNDATIONS OF MATH' },
      SectionNameDisplay: 'MATH*1010*W01',
      SectionTitleDisplay: 'FOUNDATIONS OF MATH',
      Number: 'W01',
      MinimumCredits: 3,
      Available: 5,
      Capacity: 25,
      Waitlisted: 0,
      FacultyDisplay: ['Smith, Alice'],
      LocationCode: 'W',
      LocationDisplay: 'WENZHOU-KEAN UNIVERSITY',
      StartDate: '/Date(1802736000000)/',
      EndDate: '/Date(1812067200000)/',
      FormattedMeetingTimes: [{
        DaysOfWeekDisplay: 'M/W',
        Days: [1, 3],
        StartTime: '10:00:00',
        EndTime: '11:15:00',
        StartTimeDisplay: '10:00 AM',
        EndTimeDisplay: '11:15 AM',
        BuildingDisplay: 'CSMT',
        RoomDisplay: '139',
        IsOnline: false,
        ShowTBD: false
      }]
    },
    {
      Id: 'sec-102',
      TermId: '27/SPWZ',
      TermDisplay: 'Spring 2027 Wenzhou',
      Course: { SubjectCode: 'MATH', Number: '1010', MinimumCredits: 3, Title: 'FOUNDATIONS OF MATH' },
      SectionNameDisplay: 'MATH*1010*WHS1',
      SectionTitleDisplay: 'FOUNDATIONS OF MATH (HONORS)',
      Number: 'WHS1',
      MinimumCredits: 3,
      Available: 0,
      Capacity: 20,
      Waitlisted: 3,
      FacultyDisplay: ['Chen, Bob'],
      LocationCode: 'W',
      LocationDisplay: 'WENZHOU-KEAN UNIVERSITY',
      FormattedMeetingTimes: [{
        DaysOfWeekDisplay: 'T/Th',
        Days: [2, 4],
        StartTime: '19:00:00',
        EndTime: '20:15:00',
        StartTimeDisplay: '7:00 PM',
        EndTimeDisplay: '8:15 PM',
        BuildingDisplay: 'GEH',
        RoomDisplay: '205',
        IsOnline: false,
        ShowTBD: false
      }]
    }
  ];

  async function fetchImpl(url) {
    calls.push(url);
    if (url.includes('/Student/Courses/Search') || url.endsWith('/Student/Courses')) {
      return {
        ok: true,
        status: 200,
        headers: { getSetCookie: () => ['__RequestVerificationToken_test=cookieval; Path=/'] },
        text: async () => '<input name="__RequestVerificationToken" value="guest-token-123" />'
      };
    }
    if (url.includes('GetCatalogAdvancedSearch')) {
      return {
        ok: true,
        status: 200,
        headers: { getSetCookie: () => [] },
        json: async () => ({
          Terms: mockTerms,
          Subjects: [
            { Code: 'MATH', Description: 'MATHEMATICS', ShowInCourseSearch: true },
            { Code: 'ECON', Description: 'ECONOMICS', ShowInCourseSearch: true },
            { Code: 'CPS', Description: 'COMPUTER SCIENCE', ShowInCourseSearch: true }
          ],
          Locations: [{ Item1: 'W', Item2: 'WENZHOU-KEAN UNIVERSITY' }]
        })
      };
    }
    if (url.includes('PostSearchCriteria') || url.includes('SearchAsync')) {
      if (failSearchStatus) {
        return { ok: false, status: failSearchStatus, headers: { getSetCookie: () => [] }, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        headers: { getSetCookie: () => [] },
        json: async () => ({
          TotalItems: mockSections.length,
          TotalPages: 1,
          PageSize: 50,
          CurrentPageIndex: 1,
          Sections: mockSections,
          Subjects: [],
          TermFilters: []
        })
      };
    }
    throw new Error('Unexpected URL ' + url);
  }

  return {
    fetchImpl,
    calls,
    setFailSearchStatus(status) { failSearchStatus = status; }
  };
}

test('catalog keeps independently confirmed names, class days and local clock times',()=>{
  const raw={Id:'demo',TermId:'2026FAW',SectionNameDisplay:'TEST*1000*W03',
    InstructorDetails:[{FacultyNameFull:'TBA'}],FacultyDisplay:['Casey Lecturer'],
    FormattedMeetingTimes:[{DaysOfWeekDisplay:'M/Th',StartTimeDisplay:'11:30 AM',EndTimeDisplay:'2:15 PM',
      BuildingDisplay:'Main Hall',RoomDisplay:'B303',ShowTBD:true}]}
  const sec=kw.normalizeSection(raw)
  assert.deepEqual(sec.faculty,['Casey Lecturer'])
  const [m]=sec.meetings
  assert.equal(m.isTbd,false)
  assert.deepEqual(m.days,[1,4])
  assert.equal(m.startMin,690)
  assert.equal(m.endMin,855)
  assert.equal(m.room,'Main Hall B303')
  const real=kw.normalizeSection({...raw,FacultyDisplay:[],FormattedMeetingTimes:[{Days:[2,4],ShowTBD:true}]})
  assert.equal(real.faculty[0],'TBA')
  assert.equal(real.meetings[0].isTbd,true)
  assert.deepEqual(real.meetings[0].days,[2,4])
})

test('full KeanWISE meeting labels can supply local times without treating UTC values or mobile shorthand as local clocks',()=>{
  const raw={Id:'demo',TermId:'2026FAW',SectionNameDisplay:'TEST*1000*W03',
    Meetings:[{Days:[1,4],StartTime:'2026-12-31T13:30:00+00:00',EndTime:'2026-12-31T16:15:00+00:00'}],
    MeetingsDisplay:['Monday, Thursday 8:30 AM - 11:15 AM Main Hall B502 (Lecture) '],
    MobileMeetingsDisplay:['M, Th 8:30-11:15 AM']}
  const [m]=kw.normalizeSection(raw).meetings
  assert.deepEqual(m.days,[1,4])
  assert.equal(m.startMin,510)
  assert.equal(m.endMin,675)
  assert.equal(m.room,'Main Hall B502')
  assert.equal(m.method,'Lecture')
  assert.equal(kw.normalizeSection({...raw,MeetingsDisplay:[]}).meetings.some(m=>!m.isTbd),false)
  const legacy=planner.sanitizeSection({courseCode:'TEST 1000',sectionId:'demo',termCode:'2026FAW',
    meetings:[{daysDisplay:'T/F',startTime:'1:00 PM',endTime:'2:15 PM',isTbd:true}]})
  assert.equal(legacy.meetings[0].startMin,780)
  assert.deepEqual(legacy.meetings[0].days,[2,5])
  assert.equal(legacy.meetings[0].isTbd,false)
})

test('KeanWISE 动态默认学期：2026年12月自动优先 Spring 2027 Wenzhou，无该学期时动态回退最新温肯主学期', () => {
  const termsCloud = [
    { code: '2026SPW', label: 'Spring 2026 Wenzhou' },
    { code: '2026FAW', label: 'Fall 2026 Wenzhou' },
    { code: '2027SP', label: 'Spring 2027' },
    { code: '2027SPW', label: 'Spring 2027 Wenzhou' }
  ];
  assert.equal(kw.pickDefaultTerm(termsCloud, new Date('2026-12-30T12:00:00Z')), '2027SPW');

  const termsWith27 = [
    { code: '25/SPWZ', label: 'Spring 2025 Wenzhou' },
    { code: '26/FAWZ', label: 'Fall 2026 Wenzhou' },
    { code: '27/SP', label: 'Spring 2027' },
    { code: '27/SPWZ', label: 'Spring 2027 Wenzhou' }
  ];
  assert.equal(kw.pickDefaultTerm(termsWith27, new Date('2026-12-30T12:00:00Z')), '27/SPWZ');

  const termsWithout27 = [
    { code: '24/FAWZ', label: 'Fall 2024 Wenzhou' },
    { code: '25/SPWZ', label: 'Spring 2025 Wenzhou' },
    { code: '25/S1WZ', label: 'Summer I 2025 Wenzhou' }
  ];
  assert.equal(kw.pickDefaultTerm(termsWithout27, new Date('2026-12-30T12:00:00Z')), '25/SPWZ');
});

test('KeanWISE 访客令牌查课、中心化缓存复用、筛选叠加及 429 冷却退避回退旧缓存', async () => {
  kw.resetRuntimeForTest();
  const mock = createMockKeanwiseFetch();
  const now = new Date('2026-12-30T12:00:00Z');

  // 1. 首次查课自动取访客令牌 + 默认学期 27/SPWZ
  const res1 = await kw.searchCatalog({ subject: 'MATH' }, { fetchImpl: mock.fetchImpl, now });
  assert.equal(res1.term, '27/SPWZ');
  assert.equal(res1.cached, false);
  assert.equal(res1.sections.length, 2);
  const callsAfterFirst = mock.calls.length;

  // 2. 同条件叠加荣誉班(WHS) + 晚上筛选，复用中心化缓存不重打上游
  const res2 = await kw.searchCatalog({ term: '27/SPWZ', subject: 'MATH', honorsOnly: true, timeSlot: 'evening' }, { fetchImpl: mock.fetchImpl, now });
  assert.equal(res2.cached, true);
  assert.equal(mock.calls.length, callsAfterFirst);
  assert.equal(res2.sections.length, 1);
  assert.equal(res2.sections[0].sectionNumber, 'WHS1');

  // 3. 叠加只看有空位 + 老师 + 上午筛选
  const res3 = await kw.searchCatalog({ term: '27/SPWZ', subject: 'MATH', instructor: 'Smith', timeSlot: 'morning' }, { fetchImpl: mock.fetchImpl, now });
  assert.equal(res3.sections.length, 1);
  assert.equal(res3.sections[0].sectionId, 'sec-101');

  // 4. 模拟缓存过期后上游返回 429：触发冷却退避并返回上次缓存（stale=true，不白屏）
  for (const entry of kw._runtime.searchCache.values()) {
    entry.savedAt = Date.now() - 10 * 60 * 1000;
  }
  mock.setFailSearchStatus(429);
  const res4 = await kw.searchCatalog({ term: '27/SPWZ', subject: 'MATH' }, { fetchImpl: mock.fetchImpl, now });
  assert.equal(res4.stale, true);
  assert.ok(res4.cachedAt);
  assert.ok(res4.warning && res4.warning.includes('冷却'));
  assert.equal(res4.sections.length, 2);
  assert.ok(kw._runtime.cooldownUntil > Date.now());
});

test('计划课程与日历唯一数据源：自动识别学期建计划、同课替换/保留、冲突检测、超19学分、多方案与 iCal 导出', () => {
  const data = { version: 1, currentTerm: '0-秋季', enrollmentYear: 2025, US: { records: {}, rules: '' }, China: { records: {}, rules: '' } };

  const secA = {
    sectionId: 's1', termCode: '27/SPWZ', termLabel: 'Spring 2027 Wenzhou',
    subject: 'MATH', number: '1010', courseCode: 'MATH 1010', sectionNumber: 'W01', sectionName: 'MATH*1010*W01',
    title: 'FOUNDATIONS OF MATH', credits: 3, faculty: ['Smith, A'],
    startDate: '2027-02-15', endDate: '2027-06-05',
    meetings: [{ days: [1, 3], startMin: 600, endMin: 675, startTime: '10:00 AM', endTime: '11:15 AM', daysDisplay: 'M/W', room: 'CSMT 139' }]
  };
  const secA2 = {
    ...secA, sectionId: 's2', sectionNumber: 'W02', sectionName: 'MATH*1010*W02',
    meetings: [{ days: [2, 4], startMin: 600, endMin: 675, startTime: '10:00 AM', endTime: '11:15 AM', daysDisplay: 'T/Th', room: 'CSMT 140' }]
  };
  const secConflict = {
    sectionId: 's3', termCode: '27/SPWZ', termLabel: 'Spring 2027 Wenzhou',
    subject: 'ECON', number: '1020', courseCode: 'ECON 1020', sectionNumber: 'W01', sectionName: 'ECON*1020*W01',
    title: 'MACROECONOMICS', credits: 17, faculty: ['Lee, K'],
    startDate: '2027-02-15', endDate: '2027-06-05',
    meetings: [{ days: [2], startMin: 630, endMin: 705, startTime: '10:30 AM', endTime: '11:45 AM', daysDisplay: 'T', room: 'CBPM 201' }]
  };

  // 1. 首次加入自动创建 Spring 2027 Wenzhou 学期计划并自动映射 GPAway 学期键
  const r1 = planner.addSectionToPlan(data, secA);
  assert.equal(r1.createdTerm, true);
  assert.equal(data.termPlans['27/SPWZ'].gpawayTermKey, '1-春季');
  assert.equal(planner.isSectionPlanned(data, '27/SPWZ', 's1'), true);

  // 2. 同门课加入第二个 section 时检测到同课重复，支持替换
  const checkDup = planner.evaluateAddition(data, secA2);
  assert.equal(checkDup.sameCourseSections.length, 1);
  const r2 = planner.addSectionToPlan(data, secA2, { mode: 'replace' });
  assert.equal(r2.replaced.length, 1);
  assert.equal(planner.isSectionPlanned(data, '27/SPWZ', 's1'), false);
  assert.equal(planner.isSectionPlanned(data, '27/SPWZ', 's2'), true);

  // 3. 时间冲突 + 超 19 学分检测，确认后仍允许加入
  const checkConflict = planner.evaluateAddition(data, secConflict);
  assert.equal(checkConflict.timeConflicts.length, 1);
  assert.equal(checkConflict.overCreditLimit, true);
  assert.equal(checkConflict.projectedCredits, 20);
  planner.addSectionToPlan(data, secConflict, { mode: 'keep' });

  const analysis = planner.analyzePlan(planner.getActivePlan(data, '27/SPWZ').sections);
  assert.equal(analysis.totalCredits, 20);
  assert.equal(analysis.overLimit, true);
  assert.equal(analysis.conflicts.length, 1);
  assert.equal(analysis.bySubject.length, 2);

  // 4. 多套方案切换、复制、重命名与移除同步
  const plan1Id = data.termPlans['27/SPWZ'].activePlanId;
  const plan2 = planner.createAlternativePlan(data, '27/SPWZ', 'Spring 2027 Wenzhou', { name: '备选方案', copyFromPlanId: plan1Id });
  assert.equal(data.termPlans['27/SPWZ'].activePlanId, plan2.id);
  assert.equal(plan2.sections.length, 2);
  planner.removeSectionFromPlan(data, '27/SPWZ', 's3');
  assert.equal(planner.getActivePlan(data, '27/SPWZ').sections.length, 1);
  planner.switchActivePlan(data, '27/SPWZ', plan1Id);
  assert.equal(planner.getActivePlan(data, '27/SPWZ').sections.length, 2);

  // 5. 订阅返回标准 iCalendar 日程
  const ics = require('../api/_lib/calendar-format').buildCalendar(data.termPlans['27/SPWZ'], planner.getActivePlan(data, '27/SPWZ')).ics;
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('BEGIN:VEVENT'));
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270605T155959Z'));
  assert.ok(ics.includes('SUMMARY:MATH*1010*W02 FOUNDATIONS OF MATH'));
  assert.ok(ics.trim().endsWith('END:VCALENDAR'));

  // 6. sanitizeTermPlans 校验与持久化安全 + 课程名去全大写格式化
  const sanitized = planner.sanitizeTermPlans(data.termPlans);
  assert.equal(sanitized['27/SPWZ'].plans.length, 2);
  assert.equal(planner.toReadableTitle('FOUNDATIONS OF MATH I'), 'Foundations of Math I');
  assert.equal(planner.toReadableTitle('PRINCIPLES OF ACCOUNTING II'), 'Principles of Accounting II');
});

test('构建产物校验：5 栏目 Dock、桌面导航、页面容器、API 路由与 Vercel 函数上限(<=12)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const apiFiles = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js'));

  // 确保 Vercel Serverless Functions 数量未超 12
  assert.ok(apiFiles.length <= 12, `api/*.js count is ${apiFiles.length}, exceeds 12`);

  // 所有入口在脚本启动前就存在，手势位置与 aria-current 必须共用这个顺序。
  const tabs = [...html.matchAll(/class="mobile-dock-tab"[^>]*data-m-tab="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(tabs, ['analysis','courses','calendar','keanwise','settings']);
  for (const page of ['keanwise','calendar','favorites']) {
    assert.ok(html.includes('data-page="' + page + '"'));
    assert.ok(html.includes('id="' + page + '-page"'));
    assert.ok(vercel.routes.some(r => r.dest === '/index.html' && new RegExp(r.src).test('/app/' + page)));
  }

  // 确保 vercel.json 已配置 /api/keanwise-catalog 与 /app/keanwise、/app/calendar 路由
  const hasApiRoute = vercel.routes.some(r => r.src === '^/api/keanwise-catalog$');
  assert.ok(hasApiRoute, 'Missing /api/keanwise-catalog rewrite in vercel.json');
  const appRoute = vercel.routes.find(r => r.dest === '/index.html' && r.src.includes('keanwise') && r.src.includes('calendar'));
  assert.ok(appRoute, 'Missing /app/keanwise and /app/calendar route in vercel.json');
});
