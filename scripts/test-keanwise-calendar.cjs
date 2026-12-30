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

  // 5. 导出标准 iCal (.ics)
  const ics = planner.generateIcs(data.termPlans['27/SPWZ'], planner.getActivePlan(data, '27/SPWZ'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('BEGIN:VEVENT'));
  assert.ok(ics.includes('RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270605T235959Z'));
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
  const patchJs = fs.readFileSync(path.join(ROOT, 'assets/compliance-auth-patch.js'), 'utf8');
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const apiFiles = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js'));

  // 确保 Vercel Serverless Functions 数量未超 12
  assert.ok(apiFiles.length <= 12, `api/*.js count is ${apiFiles.length}, exceeds 12`);

  // 确保移动端 Dock 基础 3 项 + 新增 2 项（共 5 个栏目）与页面容器均已挂载
  const baseDockTabs = [...html.matchAll(/class="mobile-dock-tab"[^>]*data-m-tab="([^"]+)"/g)].map(m => m[1]);
  assert.ok(baseDockTabs.includes('analysis') && baseDockTabs.includes('courses') && baseDockTabs.includes('settings'));
  assert.ok(patchJs.includes("kwTab.dataset.mTab = 'keanwise'") && patchJs.includes("calTab.dataset.mTab = 'calendar'"));
  assert.ok(patchJs.includes("kwBtn.dataset.page = 'keanwise'") && patchJs.includes("calBtn.dataset.page = 'calendar'"));
  assert.ok(patchJs.includes("kwPage.id = 'keanwise-page'") && patchJs.includes("calPage.id = 'calendar-page'"));

  // 确保 vercel.json 已配置 /api/keanwise-catalog 与 /app/keanwise、/app/calendar 路由
  const hasApiRoute = vercel.routes.some(r => r.src === '^/api/keanwise-catalog$');
  assert.ok(hasApiRoute, 'Missing /api/keanwise-catalog rewrite in vercel.json');
  const appRoute = vercel.routes.find(r => r.dest === '/index.html' && r.src.includes('keanwise') && r.src.includes('calendar'));
  assert.ok(appRoute, 'Missing /app/keanwise and /app/calendar route in vercel.json');
});
