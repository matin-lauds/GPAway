(() => {
  'use strict';

  let lang = /^zh/i.test(navigator.language) ? (/TW|HK|MO|Hant/i.test(navigator.language)?'zh-Hant':'zh') : 'en'
  const english = {
    '同学期有多条同课号登记，请先在 GPAway 注册课程中核对。':'Multiple registrations share a course code in this semester. Check Registered Courses in GPAway first.',
    '正在同步注册课程与日历…':'Syncing registered courses and calendar…',
    '已启动后台同步，可在 GPAway 日历中查看进度。':'Background sync started. Check Calendar in GPAway for progress.',
    '课程已登记，暂未查到课表。可在 GPAway 日历中重试。':'Courses saved. Schedule lookup is unavailable. Retry in GPAway Calendar.',
    '部分课程待选班，可在 GPAway 日历中选择班级。':'Choose a section for the remaining courses in GPAway Calendar.',
    '请在 GPAway 日历中补充缺失的课号，再选择班级。':'Enter the missing course code in GPAway Calendar, then select a section.',
    '待补课号':'Course code needed',
    '部分班级的上课时间待定，可稍后重新同步。':'Some meeting times are still pending. Sync again later.',
    '部分班级的上课日期待定，可稍后打开日历补齐。':'Some meeting dates are still pending. Open Calendar later to check again.',
    '部分班级的时间或日期待定，可稍后打开日历补齐。':'Some meeting times or dates are still pending. Open Calendar later to check again.',
    '正在验证平台端登录状态…':'Checking your GPAway sign-in…','请先完成平台端登录':'Sign in to GPAway first.',
    '登录账号已变更，请核对 GPAway 账号后重新打开插件。':'Account changed. Check your GPAway account and reopen the extension.',
    '请刷新已打开的 GPAway 页面，再回到教务页面重新打开插件。':'Refresh open GPAway tabs, then reopen the extension on the course page.',
    ' 的成绩格式不支持，可取消勾选后导入其他课程。':' has an unsupported grade. Deselect it to import the other courses.',
    '导入结果尚未确认，请先在 GPAway 核对课程，再重新打开插件。':'Import pending. Check your courses in GPAway before reopening the extension.',
    '未能确认导入结果，请核对 GPAway 课程并重新扫描。':'Import unconfirmed. Check your GPAway courses and scan again.',
    '页面或课程已变更，未导入。请回到教务页面重新打开插件。':'Page or course details changed. Nothing was imported. Reopen the extension on the course page.',
    '已取消导入。核对所选课程后可重试。':'Import canceled. Review your selections and try again.',
    '部分课程的学期或成绩不明确，已跳过。请核对教务页面后重新扫描。':'Some courses were skipped because the term or grade was unclear. Check the course page and scan again.',
    '没有可导入的课程，请核对课程和学期。':'No courses imported. Check the courses and terms.',
    '正在识别新增与状态变更的课程…':'Checking for new or updated courses…',
    '确认导入':'Import selected','取消全选':'Deselect all','全选':'Select all','已登录':'Signed in',
    '中方课程':'Chinese-side courses','其他学期':'Other terms',
    '退课 · 移除同步记录':'Dropped · Remove synced record',
    '请先进入 KeanWISE 的 Plan & Schedule → Timeline 或 Grades。':'Open Plan & Schedule → Timeline or Grades in KeanWISE.',
    '未切换页面。请检查是否已登录或有未完成的操作，再到 Plan & Schedule → Timeline 打开插件。':'Could not open Timeline. Check your sign-in and any unfinished edits. Open Plan & Schedule → Timeline and try again.',
    'Timeline · 导入后自动核对班级、教师、时间和教室。计划中的课程默认不选。':'Timeline · GPAway checks sections, instructors, times and rooms after import. Planned courses are unchecked.',
    '正在读取课程，打开 Timeline 时请稍候…':'Reading courses. If Timeline opens, please wait…',
    '请先在温肯教务系统进入 My Class Schedule（我的课表）页面。':'Open My Class Schedule in PeopleSoft.',
    '当前 CCC 报告尚无在修/已修记录，请切换至 My Class Schedule（我的课表）页面同步。':'No current or completed courses in this report. Open My Class Schedule to sync.',
    '当前页面未识别到课程记录。':'No courses found on this page.',
    '无法获取当前标签页。':'Cannot access this tab.',
    '读取失败，请刷新当前教务页面后重试。':'Refresh the course page and try again.',
    '请打开 KeanWISE（美方课表/成绩）或温肯中方教务系统（My Class Schedule）后再点开插件。':'Open KeanWISE or My Class Schedule in PeopleSoft, then reopen this extension.',
    '插件需要更新。请重新下载 GPAway 课程同步插件，并在浏览器扩展管理中重新加载。':'Download the latest GPAway extension and reload it in your browser.'
  }
  // 选择本地化文本。
  function tr(text){
    if(lang==='zh')return text
    if(lang==='zh-Hant')return window.GPAwayI18n.toTraditional(text).replaceAll('级','級')
    if(english[text])return english[text]
    if(text==='当前页面的 1 门课程均已是最新状态，暂无新增或变更。')return 'The course on this page is up to date.'
    if(text==='导入完成 · 已实时同步 1 门课程至云端')return 'Synced 1 course to the cloud.'
    return text.replace(/^当前页面的 (\d+) 门课程均已是最新状态，暂无新增或变更。$/,'All $1 courses on this page are up to date.')
      .replace(/^已选 (\d+) \/ (\d+) 门$/,'$1 of $2 selected')
      .replace(/^已写入本机 (\d+) 门，云端待确认$/,'Saved $1 locally. Cloud sync pending.')
      .replace(/^导入完成 · 已实时同步 (\d+) 门课程至云端$/,'Synced $1 courses to the cloud.')
      .replace(/^(\d+) 门未导入，请核对课程和学期$/,'$1 not imported. Check the courses and terms.')
      .replace('更新 · ','Update · ').replace('成绩 ','Grade ').replace('已注册未开课','Registered').replace('计划中','Planned').replace('在读','In progress')
      .replace('秋季','Fall').replace('冬季','Winter').replace('春季','Spring').replace('夏季','Summer').replace('学期','Semester')
  }
  // 校验扩展来源前就设置标题，旧扩展的更新提示也需要正确的语言。
  function applyLanguage(language) {
    if (['zh','zh-Hant','en'].includes(language)) lang = language
    document.documentElement.lang = lang
    document.title = lang === 'en' ? 'GPAway · Course Sync' : tr('GPAway · 课程同步助手')
  }
  applyLanguage(lang)

  // 仅翻译分组标题。同步、排序及学期校准依赖原始的英文季节名。
  function termLabel(term) {
    const match = String(term).match(/^(20\d{2})\s+(Fall|Winter|Spring|Summer)$/i)
    if (!match || lang === 'en') return tr(term)
    const season = { fall:'秋季', winter:'冬季', spring:'春季', summer:'夏季' }[match[2].toLowerCase()]
    return tr(match[1] + ' ' + season + '学期')
  }

  // 沿用 KeanWISE 的学期名称。班号和课程名不能证明校区，显示也不改动同步键。
  const keanwiseSeasons = {FA:'Fall',WI:'Winter',WB:'Winter',SP:'Spring',SU:'Summer',S1:'Summer I',S2:'Summer II'}
  function keanwiseTermLabel(item) {
    const raw = String(item.termCode || item.term || '').trim().toUpperCase().replace(/^(\d{2})\//,'20$1')
    const code = raw.match(/^(20\d{2})(FA|WI|WB|SP|SU|S1|S2)(WZ?)?$/)
    if (code) return keanwiseSeasons[code[2]] + ' ' + code[1] + (code[3] ? ' Wenzhou' : '')
    const parse = value => {
      const text = String(value || '').normalize('NFKC').trim().replace(/\s+/g,' ')
        .replace(/^(20\d{2}) (Fall|Winter|Spring|Summer(?: II?)?)\b/i,'$2 $1')
      const m = text.match(/^(Fall|Winter|Spring|Summer(?: II?)?) (20\d{2})(?:\s*[-–—,·]?\s*(Wenzhou|温州|溫州))?$/i)
      if (!m) return null
      const season = Object.values(keanwiseSeasons).find(name => name.toLowerCase() === m[1].toLowerCase())
      return {name:season + ' ' + m[2],wenzhou:!!m[3]}
    }
    const original = parse(item.termLabel)
    const term = parse(item.term) || original
    if (!term) return tr(item.term || '其他学期')
    const wenzhou = term.wenzhou || (original?.name === term.name && original.wenzhou)
    return term.name + (wenzhou ? ' Wenzhou' : '')
  }

  let extensionOrigin = ''
  try { extensionOrigin = decodeURIComponent(location.hash.slice(1)) } catch {}
  if (!/^(?:chrome|moz)-extension:\/\/[a-z0-9-]+$/i.test(extensionOrigin)) {
    document.body.textContent=tr('插件需要更新。请重新下载 GPAway 课程同步插件，并在浏览器扩展管理中重新加载。')
    return
  }
  const shellEl = document.getElementById('shell');
  const viewUnauth = document.getElementById('view-unauth');
  const unauthMsg = document.getElementById('unauth-msg');
  const viewMain = document.getElementById('view-main');

  const authInfo = document.getElementById('auth-info');
  const statusEl = document.getElementById('status');
  const listWrap = document.getElementById('list-wrap');
  const scrollBox = document.getElementById('course-scroll-box');
  const selectAllBtn = document.getElementById('btn-select-all');
  const selectedCountEl = document.getElementById('selected-count');
  const checklistEl = document.getElementById('course-checklist');
  const resultBanner = document.getElementById('import-result');
  const btnConfirm = document.getElementById('btn-confirm');

  let gpawayCohort = null;
  let scannedAccount = '';
  const skippedScan = '部分课程的学期或成绩不明确，已跳过。请核对教务页面后重新扫描。';
  let gpawayCurrentTerm = null;
  let existingSummary = { us: {}, china: {} };
  let calibratedTerm = null;
  let extractedData = null;
  let extractedCourses = [];
  let importing = false;

  const CN_CODE_LABELS = {
    'CNCC 2401': '辨与思',
    'CNCC 2402': '我与社会',
    'CNCC 2403': '古与今',
    'CNCC 2404': '文化传承与国际化',
    'CNCC 2405': '习思想概论',
    'CNCC 2406': '形势与政策',
    'CNCC 2507': '国家安全教育',
    'CNCC 2407': '国家安全教育'
  };

  // 匹配中方课程编号。
  function resolveChinaId(code, title, cnMap) {
    const normCode = String(code || '').toUpperCase().replace(/\s+/g, ' ').trim();
    const t = (normCode + ' ' + String(title || '')).trim();
    if (/CNCC\s*2[45]01\b|Arguing\s+and\s+Thinking|辨与思|马克思主义基本原理/i.test(t)) return 'critical';
    if (/CNCC\s*2[45]02\b|Social\s+Concerns|我与社会|思想道德/i.test(t)) return 'society';
    if (/CNCC\s*2[45]03\b|Approaching\s+History|古与今|中国近现代史/i.test(t)) return 'history';
    if (/CNCC\s*2[45]04\b|Inheritance|Cultural\s+Heritage|文化传承|毛泽东思想/i.test(t)) return 'culture';
    if (/CNCC\s*2[45]05\b|Xi\s+Jinping|习近平新时代|习思想/i.test(t)) return 'thought';
    if (/CNCC\s*2[45]06\b|Situation\s+and\s+Polic|形势与政策/i.test(t)) return 'policy';
    if (/CNCC\s*2[45]07|National\s+Security|国家安全/i.test(t)) return 'security';

    // Match existing PE/Art slot by courseCode or notes first
    if (cnMap && normCode) {
      const slots = /^(?:PE\s*\d|3210\d{2}$)/i.test(normCode) ? ['pe1', 'pe2', 'pe3', 'pe4']
        : /^AE\s*\d/i.test(normCode) ? ['art1', 'art2'] : [];
      for (const s of slots) {
        const rec = cnMap[s];
        if (!rec) continue;
        const rc = String(rec.courseCode || '').toUpperCase().replace(/\s+/g, ' ').trim();
        const rn = String(rec.notes || '').toUpperCase().replace(/\s+/g, ' ');
        if (rc === normCode || rn.includes(normCode)) return s;
      }
    }
    return null;
  }

  // 确定课程目标状态。
  function targetStatusForItem(item) {
    if (item.grade && item.grade !== '-') return 2;
    if (item.state === 'REGISTERED_NOT_STARTED' || item.state === 'PLANNED') return 0;
    return 1;
  }

  // 计算同步差异。
  function computeSyncDiff(courses, mode, existing) {
    if (!Array.isArray(courses) || !courses.length) return [];
    const usMap = existing?.us || {};
    const cnMap = existing?.china || {};
    const result = [];

    for (const item of courses) {
      if (!item?.code) {
        if (mode === 'US' && item?.missingCode && item.title && item.termCode &&
            !existing?.pendingCourses?.some(p => p.title === item.title && p.termCode === item.termCode)) {
          result.push({...item,isUpdate:false});
        }
        continue;
      }
      const normCode = String(item.code).toUpperCase().replace(/\s+/g, ' ').trim();
      const targetGrade = String(item.grade || '').toUpperCase().trim();
      const targetStatus = targetStatusForItem(item);

      let prev = null;
      if (mode === 'CHINA') {
        const cnId = resolveChinaId(normCode, item.title, cnMap);
        if (cnId && cnMap[cnId]) prev = cnMap[cnId];
      } else {
        const key = item.term + '|' + normCode;
        prev = existing?.byTerm && item.term && Object.keys(existing.byTerm).length
          ? existing.byTerm[key] || null : usMap[normCode] || null;
      }

      if (prev?.multipleRegistrations) {
        result.push({ ...item, isUpdate: true });
        continue;
      }
      const section = String(item.section || '').toUpperCase();
      const termCode = String(item.termCode || '').toUpperCase().replace(/^(\d{2})\//, '20$1').replace(/WZ$/, 'W').replace('WB', 'WI');
      const active = mode === 'US' && targetStatus !== 2 && ['IN_PROGRESS','REGISTERED_NOT_STARTED'].includes(item.state);
      const matches = prev?.schedules?.filter(s => (section ? s.section === section : active && s.synced) &&
        (!termCode || s.termCode === termCode)) || [];
      const saved = matches.length === 1 ? matches[0] : null;
      if (item.state === 'dropped') {
        const transfer = courses.some(other => other?.code === item.code && other.term === item.term && other.state !== 'dropped');
        if (prev && (saved ? saved.synced !== false : !transfer && !prev.schedules?.length)) result.push({...item,isUpdate:true})
        continue
      }
      if (!prev) {
        result.push({ ...item, isUpdate: false });
        continue;
      }

      if (mode === 'US' && item.state === 'PLANNED' && (prev.status > 0 || prev.grade ||
          (prev.schedules?.length && (prev.schedules.length !== 1 || !termCode || !section ||
            !saved?.planned || saved.synced)))) continue;

      const prevGrade = String(prev.grade || '').toUpperCase().trim();
      const prevStatus = Number(prev.status || 0);
      const sameScore = /^\d+(?:\.\d+)?$/.test(targetGrade) && prev.score != null && prev.score !== '' && Number(targetGrade) === Number(prev.score);
      const gradeChanged = Boolean(targetGrade && targetGrade !== prevGrade && !sameScore);
      const statusChanged = targetStatus !== prevStatus && !(prevStatus === 2 && prevGrade && !targetGrade);
      const times = (item.meetings || []).filter(m => !m.isTbd).map(m => [m.days.join(','),m.startMin,m.endMin].join(':')).sort();
      // 旧站摘要不含这些字段。源页面没有提供的信息也不能清空已有记录。
      const names = list => list.map(name => name.trim().replace(/\s+/g, ' ').toLowerCase())
        .filter(n=>!/^(?:(?:instructors?|faculty)\s*[:：]\s*)?(?:t\.?\s*b\.?\s*[ad]\.?|staff|unknown|unassigned|not assigned|to be (?:announced|assigned|determined)|待定|未定|未公布|待公布)$/i.test(n)).sort();
      // 未给校区且没有唯一同班时，只能比较已保存的成绩和独立学分，不重复请求补同一条空课表。
      const only = prev.schedules?.length === 1 && prev.schedules[0];
      const previousCredits = !prev.schedules?.length ? prev.credits : section ? saved?.credits :
        only && (!termCode || only.termCode === termCode) ? prev.credits : undefined;
      const creditsChanged = mode !== 'CHINA' && previousCredits !== undefined &&
        Number.isFinite(item.credits) && previousCredits !== item.credits;
      const detailsChanged = saved && (
        ['startDate','endDate'].some(key => item[key] && saved[key] != null && item[key] !== saved[key]) ||
        (item.faculty?.length && names(item.faculty).length && Array.isArray(saved.faculty) && JSON.stringify(names(item.faculty)) !== JSON.stringify(names(saved.faculty)))
      );
      // Final grades without a meeting pattern cannot fill an old timetable.
      // Keep actual schedule changes and retries for active classes visible.
      const retryTime = targetStatus !== 2 && (!saved?.hasTime || saved?.missingTimes || saved?.missingDates);
      // A collapsed card may show Monday only even though the catalog has M/W and a lab.
      const slots = patterns => (patterns||[]).flatMap(pattern=>{
        const [days,start,end]=pattern.split(':');
        return days.split(',').map(day=>[day,start,end].join(':'));
      });
      const known = new Set(slots(saved?.times));
      const newTime = slots(times).some(slot=>!known.has(slot));
      const needsScheduleSync = mode !== 'CHINA' && (active || Boolean(section && (termCode || saved))) && (prev.schedules
        ? !saved || (active && saved.planned) || retryTime || detailsChanged || newTime || (item.source==='timeline' && saved.lookupPending)
        : prev.hasSchedule === false);

      if (gradeChanged || statusChanged || needsScheduleSync || creditsChanged) {
        result.push({ ...item, isUpdate: true });
      }
    }
    return result;
  }

  function duplicateRegistrations(courses, existing) {
    const codes = new Set();
    for (const item of courses) {
      const code = String(item.code || '').toUpperCase().replace(/\s+/g, ' ').trim();
      if (existing?.byTerm?.[item.term + '|' + code]?.multipleRegistrations) codes.add(code);
    }
    return [...codes];
  }

  // 计算学期顺序。
  function termOrder(termStr) {
    const m = String(termStr || '').match(/\b(20\d{2})\s*(Winter|Spring|Summer|Fall)\b/i);
    if (!m) return 0;
    const rank = { winter: 1, spring: 2, summer: 3, fall: 4 }[m[2].toLowerCase()] || 0;
    return Number(m[1]) * 10 + rank;
  }

  // Calibrate active term directly from user's GPAway (enrollmentYear + currentTerm)
  // 换算校准后的学期。
  function computeCalibratedTerm(cohortYear, termKey) {
    const yr = Number(cohortYear);
    if (!yr || yr < 2018 || yr > 2035 || !termKey) return null;
    const m = String(termKey).match(/^(\d)-(秋季|冬季|春季|夏季)$/);
    if (!m) return null;
    const yearIdx = Number(m[1]);
    const seasonCn = m[2];
    const map = {
      '秋季': { season: 'Fall', offset: 0, rank: 4 },
      '冬季': { season: 'Winter', offset: 1, rank: 1 },
      '春季': { season: 'Spring', offset: 1, rank: 2 },
      '夏季': { season: 'Summer', offset: 1, rank: 3 }
    }[seasonCn];
    if (!map) return null;
    const calYear = yr + yearIdx + map.offset;
    return {
      calYear,
      season: map.season,
      label: `${calYear} ${map.season}`,
      ord: calYear * 10 + map.rank
    };
  }

  // 应用学期校准。
  function applyCalibration(courses, cal, now = new Date()) {
    if (!cal || !cal.ord || !Array.isArray(courses)) return courses;
    const dates = new Map();
    return courses.map((item) => {
      if (!item || item.state === 'dropped' || item.grade || item.state === 'COMPLETED' || item.state === 'PLANNED') return item;
      const ord = termOrder(item.term);
      if (!ord) return item;
      if (item.state === 'REGISTERED_NOT_STARTED' && item.notStarted === true) return item;
      // Older readers may have calibrated this class against the whole term.
      const start = item.startDate;
      if (ord === cal.ord && item.termCode && /^20\d\d-\d\d-\d\d$/.test(start) && Number.isFinite(Date.parse(start)) &&
          new Date(start).toISOString().slice(0,10) === start) {
        const timeZone = /WZ?$/i.test(item.termCode) ? 'Asia/Shanghai' : 'America/New_York';
        if (!dates.has(timeZone)) dates.set(timeZone, new Intl.DateTimeFormat('sv-SE',{timeZone}).format(now));
        if (start > dates.get(timeZone)) return {...item,state:'REGISTERED_NOT_STARTED'};
      }
      const nextState = ord > cal.ord ? 'REGISTERED_NOT_STARTED' : 'IN_PROGRESS';
      return { ...item, state: nextState };
    });
  }

  // 获取课程显示标签（美方课程识别到班级号时严格按 SUBJECT*NUMBER*SECTION 显示）。
  function displayLabelForCourse(item, mode) {
    if (mode !== 'CHINA') {
      if (item.missingCode) return item.title + ' · ' + tr('待补课号');
      const norm = String(item.code || '').toUpperCase().replace(/\s+/g, ' ').trim();
      const parts = norm.split(' ');
      if (item.section && parts.length >= 2) {
        return `${parts[0]}*${parts[1]}*${String(item.section).toUpperCase()}`;
      }
      return item.code;
    }
    if (lang === 'en') return item.code;
    const normCode = String(item.code || '').toUpperCase().replace(/\s+/g, ' ').trim();
    const label = CN_CODE_LABELS[normCode.replace(/^CNCC 250([1-6])$/, 'CNCC 240$1')];
    if (label) return `${normCode} · ${label}`;
    const t = String(item.title || '');
    if (/tai\s*chi/i.test(t)) return `${normCode} · 体育：太极拳`;
    if (/music\s*appreciation/i.test(t)) return `${normCode} · 艺术：音乐鉴赏`;
    if (/^(?:PE\s+\d|3210\d{2}$)/i.test(normCode)) return `${normCode} · 体育课`;
    if (/^AE\s+\d/i.test(normCode)) return `${normCode} · 艺术课`;
    return normCode;
  }

  // 通知宿主高度变化。
  function notifyHeight() {
    requestAnimationFrame(() => {
      const h = Math.max(240, Math.min(560, Math.ceil(shellEl.offsetHeight)));
      window.parent.postMessage({ type: 'GP_BRIDGE_RESIZE', height: h }, extensionOrigin);
    });
  }

  // 更新滚动渐隐效果。
  function updateScrollFade() {
    if (!scrollBox || !checklistEl) return;
    const atBottom = checklistEl.scrollHeight - checklistEl.scrollTop - checklistEl.clientHeight <= 6;
    scrollBox.classList.toggle('at-bottom', atBottom);
  }

  // 调用插件端方法。
  function rpc(action, payload = {}, timeoutMs = 18000) {
    return new Promise((resolve) => {
      const reqId = 'rpc_' + crypto.randomUUID();
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        window.removeEventListener('message', onMsg);
        resolve({ ok: false, error: 'timeout' });
      }, timeoutMs);
      // 处理插件消息。
      function onMsg(e) {
        if (e.source !== parent || e.origin !== extensionOrigin || !e.data || e.data.type !== 'GP_BRIDGE_RES' || e.data.reqId !== reqId) return;
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(e.data.result || { ok: false });
      }
      window.addEventListener('message', onMsg);
      window.parent.postMessage({ type: 'GP_BRIDGE_REQ', reqId, action, payload }, extensionOrigin);
    });
  }

  // 显示未登录提示。
  function showUnauth(text) {
    viewMain.hidden = true;
    viewUnauth.hidden = false;
    unauthMsg.textContent = tr(text);
    notifyHeight();
  }

  // 显示同步主界面。
  function showMain() {
    viewUnauth.hidden = true;
    viewMain.hidden = false;
    notifyHeight();
  }

  // 更新状态提示。
  function setStatus(msg, state = '') {
    statusEl.hidden = !msg;
    statusEl.textContent = tr(msg || '');
    statusEl.classList.toggle('ok', state === 'ok');
    statusEl.classList.toggle('warn', state === 'warn');
    notifyHeight();
  }

  // 展示操作结果。
  function showResult(text, isWarn = false) {
    resultBanner.textContent = tr(text);
    resultBanner.classList.toggle('warn', Boolean(isWarn));
    resultBanner.hidden = !text;
    notifyHeight();
  }

  // 获取状态说明。
  function stateMeta(item) {
    if (item.state === 'dropped') return {text:'退课 · 移除同步记录',cls:'planned'}
    const prefix = item.isUpdate ? '更新 · ' : '';
    if (item.grade) return { text: `${prefix}成绩 ${item.grade}`, cls: 'completed' };
    if (item.state === 'REGISTERED_NOT_STARTED') return { text: `${prefix}已注册未开课`, cls: 'not-started' };
    if (item.state === 'PLANNED') return { text: `${prefix}计划中`, cls: 'planned' };
    return { text: `${prefix}在读`, cls: 'in-progress' };
  }

  // 更新选择界面。
  function updateSelectionUI() {
    const boxes = Array.from(checklistEl.querySelectorAll('input[type="checkbox"]'));
    for (const box of boxes) box.disabled = importing;
    selectAllBtn.disabled = importing;
    const checked = boxes.filter((b) => b.checked);
    selectedCountEl.textContent = tr(`已选 ${checked.length} / ${boxes.length} 门`);
    selectAllBtn.textContent = tr(checked.length === boxes.length ? '取消全选' : '全选');
    btnConfirm.disabled = importing || checked.length === 0;
    btnConfirm.classList.toggle('is-loading', importing);
    if (importing) {
      btnConfirm.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span>';
    } else {
      btnConfirm.textContent = tr('确认导入');
    }
  }

  // 渲染待同步清单。
  function renderChecklist(data, selectAll = true) {
    extractedData = data;
    const rawCourses = Array.isArray(data?.courses) ? [...data.courses] : [];
    const calibrated = applyCalibration(rawCourses, calibratedTerm);
    extractedCourses = computeSyncDiff(calibrated, data.mode || 'US', existingSummary);
    extractedCourses.sort((a, b) => (termOrder(a.term) || 999999) - (termOrder(b.term) || 999999) || a.code.localeCompare(b.code));
    checklistEl.innerHTML = '';
    showResult('');

    if (!extractedCourses.length) {
      listWrap.hidden = true;
      btnConfirm.hidden = true;
      if (data.skippedCount) return setStatus(skippedScan, 'warn');
      setStatus(`当前页面的 ${rawCourses.length} 门课程均已是最新状态，暂无新增或变更。`, 'ok');
      notifyHeight();
      return;
    }

    setStatus(data.skippedCount ? skippedScan : '', data.skippedCount ? 'warn' : '');

    const groups = new Map();
    extractedCourses.forEach((item, idx) => {
      const t = data.mode === 'CHINA' ? termLabel(item.term || '中方课程') : keanwiseTermLabel(item);
      if (!groups.has(t)) groups.set(t, []);
      groups.get(t).push({ item, idx });
    });

    for (const [termName, entries] of groups.entries()) {
      const head = document.createElement('div');
      head.className = 'term-group-head';
      head.textContent = termName;
      checklistEl.appendChild(head);

      for (const { item, idx } of entries) {
        const row = document.createElement('label');
        row.className = 'course-check-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = selectAll && !(data.mode === 'US' && item.state === 'PLANNED');
        cb.dataset.idx = String(idx);
        cb.addEventListener('change', () => {
          showResult('');
          updateSelectionUI();
        });

        const info = document.createElement('span');
        info.className = 'course-check-info';
        const codeEl = document.createElement('strong');
        const label = tr(displayLabelForCourse(item, data.mode));
        const multipleTerms = data.mode === 'US' && rawCourses.some(other => other.code === item.code &&
          other.term === item.term && keanwiseTermLabel(other) !== termName);
        codeEl.textContent = multipleTerms || (item.state === 'dropped' && item.termCode) ? label + ' · ' + termName : label;
        const meta = stateMeta(item);
        const pill = document.createElement('span');
        pill.className = 'state-pill ' + meta.cls;
        pill.textContent = tr(meta.text);
        info.appendChild(codeEl);
        info.appendChild(pill);

        row.appendChild(cb);
        row.appendChild(info);
        checklistEl.appendChild(row);
      }
    }

    listWrap.hidden = false;
    if (!data.skippedCount && data.stats?.timeline?.count)
      setStatus('Timeline · 导入后自动核对班级、教师、时间和教室。计划中的课程默认不选。');
    btnConfirm.hidden = false;
    updateSelectionUI();
    requestAnimationFrame(() => {
      updateScrollFade();
      notifyHeight();
    });
  }

  // 扫描当前教务页面。
  async function scanCurrentPage() {
    setStatus('正在读取课程，打开 Timeline 时请稍候…');
    listWrap.hidden = true;
    btnConfirm.hidden = true;
    showResult('');

    const res = await rpc('SCAN_ACTIVE_TAB', { calibratedTerm }, 26000);
    if (!res || !res.ok) {
      setStatus(res?.message || '请打开 KeanWISE（美方课表/成绩）或温肯中方教务系统（My Class Schedule）后再点开插件。', res?.warn ? 'warn' : '');
      return;
    }
    const data = res.data || {};
    if (data.mode === 'US' && data.recognized === false) {
      setStatus('请先进入 KeanWISE 的 Plan & Schedule → Timeline 或 Grades。', 'warn');
      return;
    }
    if (data.mode === 'CHINA' && data.recognized === false) {
      setStatus('请先在温肯教务系统进入 My Class Schedule（我的课表）页面。', 'warn');
      return;
    }
    if (!Array.isArray(data.courses) || !data.courses.length) {
      if (data.skippedCount) return setStatus(skippedScan, 'warn');
      if (data.mode === 'CHINA' && data.isCccReport) {
        setStatus('当前 CCC 报告尚无在修/已修记录，请切换至 My Class Schedule（我的课表）页面同步。');
      } else {
        setStatus('当前页面未识别到课程记录。');
      }
      return;
    }
    renderChecklist(data);
  }

  const rowKey = row => JSON.stringify([row.term, row.termCode, row.code, row.section, row.missingCode ? row.title : '']);

  // 3.1.1–3.1.4 使用站点托管的弹窗。网址不变时，旧版外层扩展
  // 无法判断源页面是否已切换学期。对照校准前的原始行，只核对已勾选项。
  async function checkHostedSelection(selected) {
    if (location.origin === extensionOrigin) return true;
    const res = await rpc('SCAN_ACTIVE_TAB', { calibratedTerm });
    if (!res?.ok || res.data?.mode !== extractedData.mode || !Array.isArray(res.data.courses)) return false;
    const keys = new Set(selected.map(rowKey));
    const original = extractedData.courses.filter(row => keys.has(rowKey(row)));
    const current = new Set(res.data.courses.map(row => JSON.stringify(row)));
    return original.length === selected.length && original.every(row => current.has(JSON.stringify(row)));
  }

  // 确认导入选中项。
  async function confirmImport() {
    if (importing) return;
    const selected = Array.from(checklistEl.querySelectorAll('input[type="checkbox"]:checked'))
      .map((cb) => extractedCourses[Number(cb.dataset.idx)])
      .filter(Boolean);
    if (!selected.length) return;

    importing = true;
    setStatus(extractedData.mode === 'US' && selected.some(item => item.section ||
      ['IN_PROGRESS','REGISTERED_NOT_STARTED'].includes(item.state)) ? '正在同步注册课程与日历…' : '');
    showResult('');
    updateSelectionUI();

    try {
      if (!await checkHostedSelection(selected)) {
        return showUnauth('页面或课程已变更，未导入。请回到教务页面重新打开插件。');
      }
      const syncRes = await rpc('SYNC_TO_GPAWAY', {
        mode: extractedData?.mode || 'US',
        cohort: gpawayCohort,
        currentTerm: (calibratedTerm && calibratedTerm.label) || extractedData?.currentTerm || '',
        courses: selected
      });

      if (!syncRes?.ok) {
        const error = syncRes?.error;
        if (error === 'not_logged_in') return showUnauth('请先完成平台端登录');
        if (error === 'account_changed' || error === '登录账号已变更，请重新扫描') {
          return showUnauth('登录账号已变更，请核对 GPAway 账号后重新打开插件。');
        }
        if (error === 'cancelled') return showResult('已取消导入。核对所选课程后可重试。', true);
        if (error === 'source_changed') return showUnauth('页面或课程已变更，未导入。请回到教务页面重新打开插件。');
        if (error === 'app_not_ready') {
          return showUnauth('请刷新已打开的 GPAway 页面，再回到教务页面重新打开插件。');
        }
        if (error === 'invalid_grade') {
          return showResult(String(syncRes.code || '') + tr(' 的成绩格式不支持，可取消勾选后导入其他课程。'), true);
        }
        if (error === 'sync_in_progress') return setStatus('正在同步注册课程与日历…');
        if (error === 'timeout') {
          return showUnauth('导入结果尚未确认，请先在 GPAway 核对课程，再重新打开插件。');
        }
        return showUnauth('未能确认导入结果，请核对 GPAway 课程并重新扫描。');
      }

      // 新版主站直接返回写入后的摘要，旧页面仍可通过状态查询刷新。
      let latest = syncRes.existingCourses;
      if (!latest) {
        const auth = await rpc('CHECK_AUTH');
        if (!auth?.loggedIn || auth.targetAccount !== scannedAccount)
          return showUnauth('登录账号已变更，请核对 GPAway 账号后重新打开插件。');
        latest = auth.existingCourses;
      }
      const skipped = Number(syncRes.skippedCount) || 0;
      if (latest || syncRes.imported > 0) {
        if (latest) existingSummary = latest;
        const scannedCount = extractedData.scannedCount ||= extractedData.courses.length;
        if (syncRes.imported > 0) {
          if (skipped || syncRes.imported !== selected.length) extractedData.partial = true;
          const done = new Set(selected.map(rowKey));
          extractedData.courses = extractedData.courses.filter(row => !done.has(rowKey(row)));
        }
        if (extractedData.courses.length) renderChecklist(extractedData, false);
        else {
          extractedCourses = [];
          checklistEl.replaceChildren();
          listWrap.hidden = btnConfirm.hidden = true;
          if (extractedData.skippedCount) setStatus(skippedScan, 'warn');
          else if (syncRes.serverSynced && !extractedData.partial) setStatus(`当前页面的 ${scannedCount} 门课程均已是最新状态，暂无新增或变更。`, 'ok');
        }
      }
      if (syncRes.calendarSyncing) setStatus('已启动后台同步，可在 GPAway 日历中查看进度。');
      else if (syncRes.lookupFailed) setStatus('课程已登记，暂未查到课表。可在 GPAway 日历中重试。', 'warn');
      else if (syncRes.pendingCodes > 0) setStatus('请在 GPAway 日历中补充缺失的课号，再选择班级。', 'warn');
      else if (syncRes.pendingSections > 0) setStatus('部分课程待选班，可在 GPAway 日历中选择班级。', 'warn');
      else if (syncRes.pendingDates > 0) setStatus(syncRes.pendingTimes > 0
        ? '部分班级的时间或日期待定，可稍后打开日历补齐。' : '部分班级的上课日期待定，可稍后打开日历补齐。', 'warn');
      else if (syncRes.pendingTimes > 0) setStatus('部分班级的上课时间待定，可稍后重新同步。', 'warn');
      const messages = [];
      if (syncRes.imported > 0) {
        messages.push(syncRes.serverSynced
          ? tr('导入完成 · 已实时同步 ' + syncRes.imported + ' 门课程至云端')
          : tr('已写入本机 ' + syncRes.imported + ' 门，云端待确认'));
      }
      if (skipped) messages.push(tr(skipped + ' 门未导入，请核对课程和学期'));
      const duplicates = skipped && extractedData?.mode === 'US' ? duplicateRegistrations(selected, latest) : [];
      if (duplicates.length) messages.push(duplicates.join(', ') + ' · ' + tr('同学期有多条同课号登记，请先在 GPAway 注册课程中核对。'));
      showResult(messages.join(' · ') || tr('没有可导入的课程，请核对课程和学期。'), (!syncRes.serverSynced && !syncRes.calendarSyncing) || skipped > 0 || !syncRes.imported);
    } catch {
      showUnauth('未能确认导入结果，请核对 GPAway 课程并重新扫描。');
    } finally {
      importing = false;
      if (statusEl.textContent === tr('正在同步注册课程与日历…')) setStatus('');
      updateSelectionUI();
    }
  }

  selectAllBtn.addEventListener('click', () => {
    const boxes = Array.from(checklistEl.querySelectorAll('input[type="checkbox"]'));
    const allChecked = boxes.every((b) => b.checked);
    boxes.forEach((b) => { b.checked = !allChecked; });
    showResult('');
    updateSelectionUI();
  });

  checklistEl.addEventListener('scroll', updateScrollFade, { passive: true });
  btnConfirm.addEventListener('click', event => {
    if (event.isTrusted && !viewMain.hidden && !btnConfirm.hidden && !btnConfirm.disabled) confirmImport();
  });

  new ResizeObserver(notifyHeight).observe(shellEl);

  (async () => {
    showUnauth('正在验证平台端登录状态…');
    const auth = await rpc('CHECK_AUTH');
    applyLanguage(auth?.language)
    if (auth?.error === 'stale_data') {
      showUnauth('请刷新已打开的 GPAway 页面，再回到教务页面重新打开插件。');
      return;
    }
    if (!auth || !auth.loggedIn) {
      showUnauth('请先完成平台端登录');
      return;
    }
    gpawayCohort = Number(auth.enrollmentYear) || null;
    scannedAccount = auth.targetAccount;
    gpawayCurrentTerm = auth.currentTerm || null;
    existingSummary = auth.existingCourses || { us: {}, china: {} };
    calibratedTerm = computeCalibratedTerm(gpawayCohort, gpawayCurrentTerm);
    const cohortTag = gpawayCohort ? lang==='en'?' · Entry year ' + gpawayCohort : ` · ${gpawayCohort} 级` : '';
    authInfo.textContent = `${auth.account || tr('已登录')}${tr(cohortTag)}`;
    showMain();
    await scanCurrentPage();
  })();
})();
