(() => {
  'use strict';

  let lang = /^zh/i.test(navigator.language) ? (/TW|HK|MO|Hant/i.test(navigator.language)?'zh-Hant':'zh') : 'en'
  const english = {
    '正在验证平台端登录状态…':'Checking your GPAway sign-in…','请先完成平台端登录':'Sign in to GPAway first.',
    '正在识别新增与状态变更的课程…':'Checking for new or updated courses…',
    '确认导入':'Import selected','取消全选':'Deselect all','全选':'Select all','已登录':'Signed in',
    '中方课程':'Chinese-side courses','其他学期':'Other terms',
    '退课 · 移除同步记录':'Dropped · Remove synced record',
    '请先进入 KeanWISE 的 Plan & Schedule 或 Grades 页面。':'Open Plan & Schedule or Grades in KeanWISE.',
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
    return text.replace(/^当前页面的 (\d+) 门课程均已是最新状态，暂无新增或变更。$/,'All $1 courses on this page are up to date.')
      .replace(/^已选 (\d+) \/ (\d+) 门$/,'$1 of $2 selected')
      .replace(/^已写入本机 (\d+) 门，云端待确认$/,'Saved $1 locally. Cloud sync pending.')
      .replace(/^导入完成 · 已实时同步 (\d+) 门课程至云端$/,'Synced $1 courses to the cloud.')
      .replace(/^同步失败：.*/,'Sync failed. Refresh and try again.')
      .replace('更新 · ','Update · ').replace('成绩 ','Grade ').replace('已注册未开课','Registered').replace('计划中','Planned').replace('在读','In progress')
      .replace('秋季','Fall').replace('冬季','Winter').replace('春季','Spring').replace('夏季','Summer').replace('学期','Semester')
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
    if (/CNCC\s*2401|Arguing\s+and\s+Thinking|辨与思|马克思主义基本原理/i.test(t)) return 'critical';
    if (/CNCC\s*2402|Social\s+Concerns|我与社会|思想道德/i.test(t)) return 'society';
    if (/CNCC\s*2403|Approaching\s+History|古与今|中国近现代史/i.test(t)) return 'history';
    if (/CNCC\s*2404|Inheritance|Cultural\s+Heritage|文化传承|毛泽东思想/i.test(t)) return 'culture';
    if (/CNCC\s*2405|Xi\s+Jinping|习近平新时代|习思想/i.test(t)) return 'thought';
    if (/CNCC\s*2406|Situation\s+and\s+Polic|形势与政策/i.test(t)) return 'policy';
    if (/CNCC\s*2[45]07|National\s+Security|国家安全/i.test(t)) return 'security';

    // Match existing PE/Art slot by courseCode or notes first
    if (cnMap && normCode) {
      const slots = /^PE\s*\d/i.test(normCode) ? ['pe1', 'pe2', 'pe3', 'pe4']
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
    if (item.grade || item.state === 'COMPLETED') return 2;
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
      if (!item || !item.code) continue;
      const normCode = String(item.code).toUpperCase().replace(/\s+/g, ' ').trim();
      const targetGrade = String(item.grade || '').toUpperCase().trim();
      const targetStatus = targetStatusForItem(item);

      let prev = null;
      if (mode === 'CHINA') {
        const cnId = resolveChinaId(normCode, item.title, cnMap);
        if (cnId && cnMap[cnId]) prev = cnMap[cnId];
      } else {
        prev = usMap[normCode] || null;
      }

      if (item.state === 'dropped') {
        if (prev) result.push({...item,isUpdate:true})
        continue
      }
      if (!prev) {
        result.push({ ...item, isUpdate: false });
        continue;
      }

      const prevGrade = String(prev.grade || '').toUpperCase().trim();
      const prevStatus = Number(prev.status || 0);
      const gradeChanged = Boolean(targetGrade && targetGrade !== prevGrade);
      const statusChanged = targetStatus !== prevStatus && !(prevStatus === 2 && prevGrade && !targetGrade);

      if (gradeChanged || statusChanged) {
        result.push({ ...item, isUpdate: true });
      }
    }
    return result;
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
  function applyCalibration(courses, cal) {
    if (!cal || !cal.ord || !Array.isArray(courses)) return courses;
    return courses.map((item) => {
      if (!item || item.state === 'dropped' || item.grade || item.state === 'COMPLETED' || item.state === 'PLANNED') return item;
      const ord = termOrder(item.term);
      if (!ord) return item;
      const nextState = ord > cal.ord ? 'REGISTERED_NOT_STARTED' : 'IN_PROGRESS';
      return { ...item, state: nextState };
    });
  }

  // 获取课程显示标签。
  function displayLabelForCourse(item, mode) {
    if (lang==='en'||mode !== 'CHINA') return item.code;
    const normCode = String(item.code || '').toUpperCase().replace(/\s+/g, ' ').trim();
    if (CN_CODE_LABELS[normCode]) return `${normCode} · ${CN_CODE_LABELS[normCode]}`;
    const t = String(item.title || '');
    if (/tai\s*chi/i.test(t)) return `${normCode} · 体育：太极拳`;
    if (/music\s*appreciation/i.test(t)) return `${normCode} · 艺术：音乐鉴赏`;
    if (/^PE\s+\d/i.test(normCode)) return `${normCode} · 体育课`;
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
  function renderChecklist(data) {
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
      setStatus(`当前页面的 ${rawCourses.length} 门课程均已是最新状态，暂无新增或变更。`, 'ok');
      notifyHeight();
      return;
    }

    setStatus('');

    const groups = new Map();
    extractedCourses.forEach((item, idx) => {
      const t = item.term || (data.mode === 'CHINA' ? '中方课程' : '其他学期');
      if (!groups.has(t)) groups.set(t, []);
      groups.get(t).push({ item, idx });
    });

    for (const [termName, entries] of groups.entries()) {
      const head = document.createElement('div');
      head.className = 'term-group-head';
      head.textContent = tr(termName);
      checklistEl.appendChild(head);

      for (const { item, idx } of entries) {
        const row = document.createElement('label');
        row.className = 'course-check-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = true;
        cb.dataset.idx = String(idx);
        cb.addEventListener('change', () => {
          showResult('');
          updateSelectionUI();
        });

        const info = document.createElement('span');
        info.className = 'course-check-info';
        const codeEl = document.createElement('strong');
        codeEl.textContent = tr(displayLabelForCourse(item, data.mode));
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
    btnConfirm.hidden = false;
    updateSelectionUI();
    requestAnimationFrame(() => {
      updateScrollFade();
      notifyHeight();
    });
  }

  // 扫描当前教务页面。
  async function scanCurrentPage() {
    setStatus('正在识别新增与状态变更的课程…');
    listWrap.hidden = true;
    btnConfirm.hidden = true;
    showResult('');

    let rules = null;
    try {
      const r = await fetch('/assets/plugin-ui/keanwise-rules.json?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) rules = await r.json();
    } catch {}

    const res = await rpc('SCAN_ACTIVE_TAB', { rules, calibratedTerm });
    if (!res || !res.ok) {
      setStatus(res?.message || '请打开 KeanWISE（美方课表/成绩）或温肯中方教务系统（My Class Schedule）后再点开插件。', res?.warn ? 'warn' : '');
      return;
    }
    const data = res.data || {};
    if (data.mode === 'US' && data.recognized === false) {
      setStatus('请先进入 KeanWISE 的 Plan & Schedule 或 Grades 页面。', 'warn');
      return;
    }
    if (data.mode === 'CHINA' && data.recognized === false) {
      setStatus('请先在温肯教务系统进入 My Class Schedule（我的课表）页面。', 'warn');
      return;
    }
    if (!Array.isArray(data.courses) || !data.courses.length) {
      if (data.mode === 'CHINA' && data.isCccReport) {
        setStatus('当前 CCC 报告尚无在修/已修记录，请切换至 My Class Schedule（我的课表）页面同步。');
      } else {
        setStatus('当前页面未识别到课程记录。');
      }
      return;
    }
    renderChecklist(data);
  }

  // 确认导入选中项。
  async function confirmImport() {
    if (importing) return;
    const selected = Array.from(checklistEl.querySelectorAll('input[type="checkbox"]:checked'))
      .map((cb) => extractedCourses[Number(cb.dataset.idx)])
      .filter(Boolean);
    if (!selected.length) return;

    importing = true;
    showResult('');
    updateSelectionUI();

    try {
      const syncRes = await rpc('SYNC_TO_GPAWAY', {
        mode: extractedData?.mode || 'US',
        cohort: gpawayCohort,
        currentTerm: (calibratedTerm && calibratedTerm.label) || extractedData?.currentTerm || '',
        courses: selected
      });

      if (!syncRes || !syncRes.ok) {
        if (syncRes && syncRes.error === 'not_logged_in') {
          showUnauth('请先完成平台端登录');
          return;
        }
        throw new Error(syncRes?.error || '服务器同步失败');
      }

      if (syncRes.serverSynced === false) {
        showResult(`已写入本机 ${syncRes.imported} 门，云端待确认`, true);
        return;
      }

      const refreshedAuth = await rpc('CHECK_AUTH');
      if (refreshedAuth && refreshedAuth.existingCourses) {
        existingSummary = refreshedAuth.existingCourses;
      }
      renderChecklist(extractedData);
      showResult(`导入完成 · 已实时同步 ${syncRes.imported} 门课程至云端`);
    } catch (err) {
      showResult('同步失败：' + String(err?.message || '请重试'), true);
    } finally {
      importing = false;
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
  btnConfirm.addEventListener('click', () => confirmImport());

  new ResizeObserver(notifyHeight).observe(shellEl);

  (async () => {
    showUnauth('正在验证平台端登录状态…');
    const auth = await rpc('CHECK_AUTH');
    if(['zh','zh-Hant','en'].includes(auth?.language))lang=auth.language
    document.documentElement.lang=lang
    document.title=lang==='en'?'GPAway · Course Sync':tr('GPAway · 课程同步助手')
    if (!auth || !auth.loggedIn) {
      showUnauth('请先完成平台端登录');
      return;
    }
    gpawayCohort = Number(auth.enrollmentYear) || null;
    gpawayCurrentTerm = auth.currentTerm || null;
    existingSummary = auth.existingCourses || { us: {}, china: {} };
    calibratedTerm = computeCalibratedTerm(gpawayCohort, gpawayCurrentTerm);
    const cohortTag = gpawayCohort ? lang==='en'?' · Entry year ' + gpawayCohort : ` · ${gpawayCohort} 级` : '';
    authInfo.textContent = `${auth.account || tr('已登录')}${tr(cohortTag)}`;
    showMain();
    await scanCurrentPage();
  })();
})();
