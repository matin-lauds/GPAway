/**
 * KeanWISE 公开课程目录浏览与一键加入课表界面（assets/keanwise-catalog.js）
 * 简洁单行多字段筛选栏（搜索、科目、课程编号、班级下拉、教师下拉、座位状态 + 搜索/重置），
 * 科目/班级/教师下拉选项根据已检索数据自动生成；加载时仅显示轻量转圈指示；
 * 课程按课程号折叠分组展示 7 列清爽表格，支持星标收藏同步至「课程收藏」，点击课程弹出完整详情，一键加入自动识别学期并同步日历。
 */
(function () {
  'use strict';

  const API_ENDPOINT = '/api/keanwise-catalog';
  const FEATURED_SUBJECTS = ['MATH', 'ECON', 'ENG', 'ESL', 'CPS', 'HIST', 'ACCT', 'FIN', 'MGS', 'BIO', 'CHEM', 'PHYS', 'PSY', 'COMM', 'ID', 'GE'];

  const state = {
    initialized: false,
    metaLoaded: false,
    loadingMeta: false,
    loadingSearch: false,
    terms: [],
    subjects: [],
    facultyOptions: [],
    sectionOptions: [],
    term: '',
    subject: '',
    keyword: '',
    courseNumber: '',
    sectionNumber: '',
    instructor: '',
    seatStatus: '',
    page: 1,
    pageSize: 50,
    totalItems: 0,
    totalPages: 0,
    sections: [],
    sectionMap: new Map(),
    expandedCourses: new Set(),
    cachedAt: '',
    stale: false,
    warning: '',
    error: '',
    lastClientCache: new Map(),
    searchDebounce: null
  };

  /**
   * HTML 转义，防止课程标题、备注或教师姓名中的特殊字符影响 DOM。
   * @param {string} value 原始文本
   * @returns {string}
   */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
  }

  /**
   * 格式化缓存时间戳为 MM-DD HH:MM（仅在接口失败回退旧缓存时展示）。
   * @param {string} iso ISO 时间字符串
   * @returns {string}
   */
  function formatTimeStamp(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  }

  /**
   * 格式化上课时间、教室与起止日期。
   * @param {object} sec 标准化 section
   * @returns {string}
   */
  function formatMeetingsCell(sec) {
    const meetings = Array.isArray(sec.meetings) ? sec.meetings : [];
    const lines = !meetings.length
      ? ['<div class="kw-meeting-main kw-muted">时间待定 (TBD)</div>']
      : meetings.map(m => {
        if (m.isTbd) {
          return `<div class="kw-meeting-main">${m.isOnline ? 'Online · ' : ''}<span class="kw-muted">TBD</span></div>`;
        }
        const range = m.startTime && m.endTime ? `${m.startTime} - ${m.endTime}` : '';
        const room = m.room ? ` ${m.room}` : (m.isOnline ? ' Online' : '');
        const method = m.method ? ` (${m.method})` : '';
        return `<div class="kw-meeting-main">${esc(m.daysDisplay || '')} ${esc(range)}${esc(room)}${esc(method)}</div>`;
      });
    const dates = sec.startDate && sec.endDate ? `<div class="kw-cell-sub">${esc(sec.startDate)} ~ ${esc(sec.endDate)}</div>` : '';
    return lines.join('') + dates;
  }

  /**
   * 格式化座位状态胶囊与「余位 / 容量 / 候补」。
   * @param {object} sec 标准化 section
   * @returns {string}
   */
  function formatSeatCell(sec) {
    const avail = Number.isFinite(sec.available) ? sec.available : null;
    const cap = Number.isFinite(sec.capacity) ? sec.capacity : null;
    const wait = Number.isFinite(sec.waitlisted) ? sec.waitlisted : 0;
    let statusLabel = 'Open';
    let pillClass = 'kw-seat-open';
    if (avail === null) {
      statusLabel = sec.availabilityStatus || '—';
      pillClass = 'kw-seat-unknown';
    } else if (avail > 0) {
      statusLabel = 'Open';
      pillClass = 'kw-seat-open';
    } else if (wait > 0 || sec.waitlistAvailable) {
      statusLabel = 'Waitlist';
      pillClass = 'kw-seat-wait';
    } else {
      statusLabel = 'Closed';
      pillClass = 'kw-seat-full';
    }
    const counts = avail === null ? '—' : `${avail} / ${cap ?? '—'} / ${wait}`;
    return `
      <div class="kw-seat-stack">
        <span class="kw-seat-pill ${pillClass}">${esc(statusLabel)}</span>
        <span class="kw-cell-sub kw-tabular">${esc(counts)}</span>
      </div>
    `;
  }

  /**
   * 返回热门学科置顶的完整科目列表。
   * @returns {Array<{code:string, name:string}>}
   */
  function orderedSubjects() {
    const map = new Map();
    for (const s of state.subjects) {
      if (s?.code) map.set(s.code, s);
    }
    const list = [];
    for (const code of FEATURED_SUBJECTS) {
      if (map.has(code)) {
        list.push(map.get(code));
        map.delete(code);
      }
    }
    const rest = [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
    return [...list, ...rest];
  }

  /**
   * 按课程号（courseCode）将 section 折叠分组。
   * @param {Array<object>} sections Section 列表
   * @returns {Array<object>}
   */
  function groupSectionsByCourse(sections) {
    const groups = new Map();
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    const currentData = bridge?.getData?.() || {};

    for (const sec of sections) {
      const key = sec.courseCode || `${sec.subject} ${sec.number}`.trim();
      if (!groups.has(key)) {
        groups.set(key, {
          courseCode: key,
          subject: sec.subject,
          number: sec.number,
          title: sec.title,
          credits: sec.credits,
          sections: [],
          openCount: 0,
          honorsCount: 0,
          plannedCount: 0
        });
      }
      const g = groups.get(key);
      g.sections.push(sec);
      if (Number.isFinite(sec.available) && sec.available > 0) g.openCount += 1;
      if (sec.isHonors) g.honorsCount += 1;
      if (planner && planner.isSectionPlanned(currentData, sec.termCode, sec.sectionId)) {
        g.plannedCount += 1;
      }
    }
    return [...groups.values()].sort((a, b) => a.courseCode.localeCompare(b.courseCode));
  }

  /**
   * 确保页面挂载统一的交互确认弹窗（同课替换、时间冲突与 19 学分提醒）。
   * @returns {HTMLDialogElement}
   */
  function ensureConfirmDialog() {
    let dialog = document.getElementById('kw-plan-confirm-dialog');
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'kw-plan-confirm-dialog';
    dialog.className = 'kw-dialog';
    dialog.innerHTML = `
      <form method="dialog" class="kw-dialog-form">
        <header class="dialog-head">
          <div>
            <p class="kicker" id="kw-dialog-kicker">选课提醒</p>
            <h2 id="kw-dialog-title"></h2>
          </div>
          <button type="button" class="close" data-kw-close aria-label="关闭">×</button>
        </header>
        <div class="dialog-body" id="kw-dialog-body"></div>
        <div class="dialog-actions" id="kw-dialog-actions"></div>
      </form>
    `;
    document.body.append(dialog);
    return dialog;
  }

  /**
   * 打开确认弹窗并返回用户选择结果。
   * @param {object} config 弹窗配置
   * @returns {Promise<string>}
   */
  function openConfirmModal({ kicker = '选课提醒', title, bodyHtml, actions }) {
    const dialog = ensureConfirmDialog();
    dialog.querySelector('#kw-dialog-kicker').textContent = kicker;
    dialog.querySelector('#kw-dialog-title').textContent = title;
    dialog.querySelector('#kw-dialog-body').innerHTML = bodyHtml;
    const actionsEl = dialog.querySelector('#kw-dialog-actions');
    actionsEl.innerHTML = actions.map(a =>
      `<button type="button" class="button ${a.kind === 'primary' ? 'primary' : 'secondary'}" data-kw-choice="${esc(a.value)}">${esc(a.label)}</button>`
    ).join('');

    return new Promise(resolve => {
      let settled = false;
      /** 统一关闭并回传结果。 */
      const finish = value => {
        if (settled) return;
        settled = true;
        dialog.removeEventListener('click', onClick);
        dialog.removeEventListener('cancel', onCancel);
        if (dialog.open) dialog.close();
        resolve(value);
      };
      /** 响应点击选项。 */
      const onClick = e => {
        if (e.target.closest('[data-kw-close]')) return finish('cancel');
        const btn = e.target.closest('[data-kw-choice]');
        if (btn) finish(btn.dataset.kwChoice);
      };
      /** 响应 ESC 取消。 */
      const onCancel = e => {
        e.preventDefault();
        finish('cancel');
      };
      dialog.addEventListener('click', onClick);
      dialog.addEventListener('cancel', onCancel);
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    });
  }

  /**
   * 格式化冲突详情列表供弹窗展示。
   * @param {Array<object>} conflicts 冲突条目
   * @returns {string}
   */
  function renderConflictDetails(conflicts) {
    const planner = window.GPAwayTermPlanner;
    const DAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `<ul class="kw-alert-list">${conflicts.map(c => {
      const desc = c.hits.map(h => {
        const dStr = h.days.map(d => DAY_NAMES[d] || '').join('/');
        return `${dStr} ${planner.formatMinutes(h.overlapStart)}-${planner.formatMinutes(h.overlapEnd)}`;
      }).join('，');
      return `<li><strong>${esc(c.withSection.sectionName)}</strong>（${esc(planner.formatDisplayTitle(c.withSection.courseCode, c.withSection.title))}）：${esc(desc)}</li>`;
    }).join('')}</ul>`;
  }

  /**
   * 一键「加入 / 已加入」切换：自动识别学期 -> 同课重复询问 -> 冲突与19学分提醒 -> 写入云端数据并同步注册课程与日历。
   * @param {string} sectionId Section ID
   * @returns {Promise<void>}
   */
  async function handleToggleSection(sectionId) {
    const sec = state.sectionMap.get(String(sectionId));
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!sec || !bridge || !planner) return;

    const currentData = bridge.getData();
    if (planner.isSectionPlanned(currentData, sec.termCode, sec.sectionId)) {
      bridge.updateData(next => {
        const bucket = next.termPlans?.[sec.termCode];
        const termKey = bucket?.gpawayTermKey || bridge.getCurrentTermKey?.();
        planner.removeSectionFromPlan(next, sec.termCode, sec.sectionId);
        const stillHasCourse = (planner.getActivePlan(next, sec.termCode)?.sections || []).some(s => s.courseCode === sec.courseCode);
        if (!stillHasCourse) bridge.syncRegistrationCourse?.(next, termKey, sec.courseCode, 'remove');
      });
      bridge.showToast(`已从 ${sec.termLabel || sec.termCode} 课表移除 ${sec.sectionName}`);
      renderResults();
      return;
    }

    const initialCheck = planner.evaluateAddition(currentData, sec);
    let mode = 'keep';
    let excludeIds = [];
    if (initialCheck.sameCourseSections.length > 0) {
      const existingNames = initialCheck.sameCourseSections.map(s => s.sectionName).join('、');
      const choice = await openConfirmModal({
        kicker: `${sec.termLabel || sec.termCode} · 同门课程提醒`,
        title: `已选择 ${sec.courseCode} 的其他班级`,
        bodyHtml: `
          <p>当前学期课表中已包含 <strong>${esc(existingNames)}</strong>。</p>
          <p>要替换为 <strong>${esc(sec.sectionName)}</strong>，还是两个都保留？</p>
        `,
        actions: [
          { label: '取消', value: 'cancel', kind: 'secondary' },
          { label: '两个都保留', value: 'keep', kind: 'secondary' },
          { label: '替换原班级', value: 'replace', kind: 'primary' }
        ]
      });
      if (choice === 'cancel') return;
      mode = choice;
      if (mode === 'replace') excludeIds = initialCheck.sameCourseSections.map(s => s.sectionId);
    }

    const finalCheck = planner.evaluateAddition(currentData, sec, { excludeSectionIds: excludeIds });
    if (finalCheck.timeConflicts.length > 0 || finalCheck.overCreditLimit) {
      const parts = [];
      if (finalCheck.timeConflicts.length > 0) {
        parts.push(`<div class="kw-alert-block"><strong>检测到上课时间冲突：</strong>${renderConflictDetails(finalCheck.timeConflicts)}</div>`);
      }
      if (finalCheck.overCreditLimit) {
        parts.push(`<div class="kw-alert-block"><strong>超出学分上限提醒：</strong>加入后该学期总学分将为 <strong>${finalCheck.projectedCredits} 学分</strong>（超过 ${finalCheck.creditLimit} 学分上限）。</div>`);
      }
      const proceed = await openConfirmModal({
        kicker: `${sec.termLabel || sec.termCode} · 冲突与学分检查`,
        title: finalCheck.timeConflicts.length && finalCheck.overCreditLimit
          ? '存在时间冲突且超出 19 学分'
          : finalCheck.timeConflicts.length ? '存在上课时间冲突' : '超出 19 学分上限',
        bodyHtml: parts.join(''),
        actions: [
          { label: '取消', value: 'cancel', kind: 'secondary' },
          { label: '仍要加入', value: 'confirm', kind: 'primary' }
        ]
      });
      if (proceed !== 'confirm') return;
    }

    let outcome = null;
    bridge.updateData(next => {
      outcome = planner.addSectionToPlan(next, sec, { mode });
      const bucket = next.termPlans?.[sec.termCode];
      const termKey = bucket?.gpawayTermKey || bridge.getCurrentTermKey?.();
      bridge.syncRegistrationCourse?.(next, termKey, sec.courseCode, 'add');
    });

    if (outcome?.createdTerm) {
      bridge.showToast(`已自动创建 ${outcome.termLabel} 课表，并加入 ${sec.sectionName}`);
    } else if (outcome?.replaced?.length) {
      bridge.showToast(`已替换原班级，当前选中 ${sec.sectionName}`);
    } else {
      bridge.showToast(`已加入 ${sec.termLabel || sec.termCode}：${sec.sectionName}`);
    }
    renderResults();
  }

  /**
   * 请求后端元数据接口，获取温州肯恩可用学期、科目列表与动态默认学期。
   * @returns {Promise<void>}
   */
  async function loadMeta() {
    if (state.loadingMeta) return;
    state.loadingMeta = true;
    renderStatus();
    try {
      const res = await fetch(`${API_ENDPOINT}?mode=meta`, { cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || '无法加载 KeanWISE 学期与科目目录');
      }
      state.terms = Array.isArray(payload.terms) ? payload.terms : [];
      state.subjects = Array.isArray(payload.subjects) ? payload.subjects : [];
      if (!state.term) {
        state.term = payload.defaultTerm || state.terms[0]?.code || '';
      }
      state.metaLoaded = true;
      if (payload.warning) state.warning = payload.warning;
      if (payload.cachedAt) state.cachedAt = payload.cachedAt;
      state.stale = Boolean(payload.stale);
      renderControls();
    } catch (err) {
      state.error = err.message || '无法加载 KeanWISE 课程目录';
      renderStatus();
    } finally {
      state.loadingMeta = false;
      renderStatus();
    }
  }

  /**
   * 从已检索数据中自动聚合可用教师与班级列表，供筛选下拉框直接使用（无需用户手动输入）。
   * @param {object} payload 后端返回的搜索响应
   */
  function updateDynamicFilterOptions(payload) {
    const facSet = new Set();
    if (Array.isArray(payload?.facets?.faculty)) {
      for (const f of payload.facets.faculty) {
        if (f?.name) facSet.add(f.name);
      }
    }
    const secSet = new Set();
    for (const sec of (payload?.sections || [])) {
      for (const f of (sec.faculty || [])) facSet.add(f);
      if (sec.sectionNumber) secSet.add(sec.sectionNumber);
    }
    if (!state.instructor) {
      state.facultyOptions = [...facSet].sort((a, b) => a.localeCompare(b));
    }
    if (!state.sectionNumber) {
      state.sectionOptions = [...secSet].sort((a, b) => a.localeCompare(b));
    }
  }

  /**
   * 按当前筛选条件请求后端 KeanWISE 公开目录，带客户端兜底缓存防白屏。
   * @returns {Promise<void>}
   */
  async function loadSearch() {
    const params = new URLSearchParams();
    params.set('mode', 'search');
    if (state.term) params.set('term', state.term);
    if (state.subject) params.set('subject', state.subject);
    if (state.keyword.trim()) params.set('keyword', state.keyword.trim());
    if (state.courseNumber.trim()) params.set('courseNumber', state.courseNumber.trim());
    if (state.sectionNumber === '__WHS__') {
      params.set('honorsOnly', '1');
    } else if (state.sectionNumber) {
      params.set('sectionNumber', state.sectionNumber);
    }
    if (state.instructor) params.set('instructor', state.instructor);
    if (state.seatStatus) params.set('seatStatus', state.seatStatus);
    if (state.seatStatus === 'open') params.set('openOnly', '1');
    params.set('page', String(state.page));
    params.set('pageSize', String(state.pageSize));

    const cacheKey = params.toString();
    state.loadingSearch = true;
    state.error = '';
    renderStatus();

    try {
      const res = await fetch(`${API_ENDPOINT}?${cacheKey}`, { cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || 'KeanWISE 查课请求失败');
      }
      if (!state.term && payload.term) state.term = payload.term;
      state.sections = Array.isArray(payload.sections) ? payload.sections : [];
      state.sectionMap = new Map(state.sections.map(s => [s.sectionId, s]));
      state.totalItems = Number(payload.totalItems) || state.sections.length;
      state.totalPages = Number(payload.totalPages) || (state.sections.length ? 1 : 0);
      state.cachedAt = payload.cachedAt || new Date().toISOString();
      state.stale = Boolean(payload.stale);
      state.warning = payload.warning || '';
      updateDynamicFilterOptions(payload);
      state.lastClientCache.set(cacheKey, {
        sections: state.sections,
        totalItems: state.totalItems,
        totalPages: state.totalPages,
        cachedAt: state.cachedAt
      });
    } catch (err) {
      const fallback = state.lastClientCache.get(cacheKey);
      if (fallback) {
        state.sections = fallback.sections;
        state.sectionMap = new Map(state.sections.map(s => [s.sectionId, s]));
        state.totalItems = fallback.totalItems;
        state.totalPages = fallback.totalPages;
        state.cachedAt = fallback.cachedAt;
        state.stale = true;
        state.warning = `${err.message || '网络波动'}，已回退显示上次缓存结果。`;
        state.error = '';
      } else {
        state.error = err.message || '暂时无法获取课程列表，请稍后重试。';
      }
    } finally {
      state.loadingSearch = false;
      renderControls();
      renderStatus();
      renderResults();
    }
  }

  /**
   * 同步表单输入值到 state 并立即执行查课。
   */
  function submitFilterForm() {
    const root = document.getElementById('keanwise-page');
    if (!root) return;
    state.keyword = root.querySelector('#kw-keyword-input')?.value || '';
    state.subject = root.querySelector('#kw-subject-select')?.value || '';
    state.courseNumber = root.querySelector('#kw-course-input')?.value || '';
    state.sectionNumber = root.querySelector('#kw-section-select')?.value || '';
    state.instructor = root.querySelector('#kw-instructor-select')?.value || '';
    state.seatStatus = root.querySelector('#kw-seat-select')?.value || '';
    state.term = root.querySelector('#kw-term-select')?.value || state.term;
    state.page = 1;
    loadSearch();
  }

  /**
   * 重置所有筛选条件并重新查询。
   */
  function resetFilters() {
    const root = document.getElementById('keanwise-page');
    state.subject = '';
    state.keyword = '';
    state.courseNumber = '';
    state.sectionNumber = '';
    state.instructor = '';
    state.seatStatus = '';
    state.page = 1;
    if (root) {
      root.querySelector('#kw-keyword-input').value = '';
      root.querySelector('#kw-course-input').value = '';
      root.querySelector('#kw-subject-select').value = '';
      root.querySelector('#kw-section-select').value = '';
      root.querySelector('#kw-instructor-select').value = '';
      root.querySelector('#kw-seat-select').value = '';
    }
    loadSearch();
  }

  /**
   * 确保页面挂载课程详情弹窗。
   * @returns {HTMLDialogElement}
   */
  function ensureDetailDialog() {
    let dialog = document.getElementById('kw-section-detail-dialog');
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'kw-section-detail-dialog';
    dialog.className = 'kw-dialog kw-detail-dialog';
    dialog.innerHTML = `
      <form method="dialog" class="kw-dialog-form">
        <header class="dialog-head">
          <div>
            <p class="kicker" id="kw-detail-kicker"></p>
            <h2 id="kw-detail-title"></h2>
          </div>
          <button type="button" class="close" data-kw-detail-close aria-label="关闭课程详情">×</button>
        </header>
        <div class="dialog-body" id="kw-detail-body"></div>
        <div class="dialog-actions" id="kw-detail-actions"></div>
      </form>
    `;
    dialog.addEventListener('click', e => {
      if (e.target.closest('[data-kw-detail-close]')) {
        if (dialog.open) dialog.close();
        return;
      }
      const addBtn = e.target.closest('[data-kw-detail-add]');
      if (addBtn) {
        const sid = addBtn.dataset.kwDetailAdd;
        if (dialog.open) dialog.close();
        handleToggleSection(sid);
      }
    });
    document.body.append(dialog);
    return dialog;
  }

  /**
   * 打开单个课程 Section 的完整详细信息弹窗。
   * @param {string} sectionId Section ID
   */
  function openSectionDetail(sectionId) {
    const sec = state.sectionMap.get(String(sectionId));
    if (!sec) return;
    const dialog = ensureDetailDialog();
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    const planned = bridge && planner && planner.isSectionPlanned(bridge.getData(), sec.termCode, sec.sectionId);
    const displayCode = sec.sectionName || (sec.sectionNumber ? `${sec.subject}*${sec.number}*${sec.sectionNumber}` : sec.courseCode);
    const facultyText = sec.faculty?.length ? sec.faculty.join(', ') : 'TBA';
    const seatSummary = Number.isFinite(sec.available)
      ? `余位 ${sec.available} / 容量 ${sec.capacity ?? '—'} / 候补 ${sec.waitlisted ?? 0}`
      : (sec.availabilityStatus || '暂无数据');
    const dateRange = sec.startDate && sec.endDate ? `${sec.startDate} ~ ${sec.endDate}` : '—';
    const locDisplay = planner?.toReadableSentence ? planner.toReadableSentence(sec.location || '') : (sec.location || '');
    const commentsDisplay = planner?.toReadableSentence ? planner.toReadableSentence(sec.comments || '') : (sec.comments || '');

    dialog.querySelector('#kw-detail-kicker').textContent = `${displayCode}${sec.isHonors ? ' · 荣誉班 (WHS)' : ''} · ${sec.termLabel || sec.termCode}`;
    const displayTitle = planner?.formatDisplayTitle ? planner.formatDisplayTitle(sec.courseCode, sec.title) : (sec.title || displayCode);
    dialog.querySelector('#kw-detail-title').textContent = displayTitle || displayCode;
    dialog.querySelector('#kw-detail-body').innerHTML = `
      <div class="kw-detail-grid">
        <div class="kw-detail-item"><span>学分</span><strong>${esc(sec.credits)} Credits</strong></div>
        <div class="kw-detail-item"><span>教师</span><strong>${esc(facultyText)}</strong></div>
        <div class="kw-detail-item"><span>座位</span><strong>${esc(seatSummary)}</strong></div>
        <div class="kw-detail-item"><span>校区</span><strong>${esc(locDisplay || '—')}</strong></div>
        <div class="kw-detail-item"><span>起止日期</span><strong>${esc(dateRange)}</strong></div>
        ${sec.synonym ? `<div class="kw-detail-item"><span>课程编号 (Synonym)</span><strong>${esc(sec.synonym)}</strong></div>` : ''}
      </div>
      <div class="kw-detail-section">
        <h3>上课时间与地点</h3>
        <div>${formatMeetingsCell(sec)}</div>
      </div>
      ${commentsDisplay ? `<div class="kw-detail-section"><h3>选课要求与备注</h3><p class="kw-detail-desc">${esc(commentsDisplay)}</p></div>` : ''}
      ${sec.description ? `<div class="kw-detail-section"><h3>课程简介</h3><p class="kw-detail-desc">${esc(sec.description)}</p></div>` : ''}
    `;
    dialog.querySelector('#kw-detail-actions').innerHTML = `
      <button type="button" class="button secondary" data-kw-detail-close>关闭</button>
      <button type="button" class="button ${planned ? 'secondary is-added' : 'primary'}" data-kw-detail-add="${esc(sec.sectionId)}">${planned ? '已加入（点击移出）' : '加入课表'}</button>
    `;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  /**
   * 切换某门课程的星标收藏状态，并与「课程收藏」页面实时同步。
   * @param {string} courseCode 规范化课程号（如 ACCT 2200）
   * @returns {Promise<void>}
   */
  async function handleToggleStar(courseCode) {
    const code = String(courseCode || '').trim().toUpperCase().replace(/\s+/g, ' ');
    const bridge = window.GPAwayPlannerBridge;
    const fav = window.GPAwayFavorites;
    if (!code || !fav) return;
    try {
      const res = await fav.toggle(code);
      if (res?.ok) {
        bridge?.showToast?.(res.favorite ? `已收藏 ${code}，可在「课程收藏」中查看` : `已取消收藏 ${code}`);
        renderResults();
      }
    } catch (err) {
      if (err?.message === 'membership') {
        bridge?.showToast?.('课程收藏需要 Plus 或 Pro 会员');
      } else {
        bridge?.showToast?.('更新收藏失败，请稍后重试');
      }
    }
  }

  /**
   * 渲染入口：供外部（如「添加注册课程」）指定学期直达「KeanWISE 课程」。
   * @param {string} termCode 目标学期编码（如 2027SPW）
   * @returns {Promise<void>}
   */
  async function openForTerm(termCode) {
    const bridge = window.GPAwayPlannerBridge;
    bridge?.openPage?.('keanwise');
    mountShell();
    if (!state.metaLoaded) await loadMeta();
    const target = String(termCode || '').trim().toUpperCase();
    if (target && state.terms.some(t => t.code.toUpperCase() === target)) {
      const matched = state.terms.find(t => t.code.toUpperCase() === target);
      state.term = matched.code;
      state.sectionNumber = '';
      state.instructor = '';
      state.page = 1;
      renderControls();
    }
    await loadSearch();
  }

  /**
   * 首次挂载「KeanWISE 课程」页面骨架并绑定全部交互事件。
   */
  function mountShell() {
    const root = document.getElementById('keanwise-page');
    if (!root || state.initialized) return;
    state.initialized = true;

    root.innerHTML = `
      <header class="page-heading kw-page-head">
        <h1 id="keanwise-title">KeanWISE 课程</h1>
        <div class="kw-head-actions">
          <label class="kw-term-inline">
            <span class="kw-muted">学期</span>
            <select id="kw-term-select" aria-label="选择学期"></select>
          </label>
        </div>
      </header>

      <form class="card kw-filter-bar" id="kw-filter-form" aria-label="筛选条件">
        <div class="kw-bar-grid">
          <label class="kw-field kw-field-search">
            <span>搜索</span>
            <input id="kw-keyword-input" type="search" placeholder="关键词、标题、课程" autocomplete="off">
          </label>
          <label class="kw-field kw-field-subject">
            <span>科目</span>
            <select id="kw-subject-select" aria-label="科目"></select>
          </label>
          <label class="kw-field kw-field-num">
            <span>课程编号</span>
            <input id="kw-course-input" type="search" placeholder="2232" autocomplete="off">
          </label>
          <label class="kw-field kw-field-sec">
            <span>班级</span>
            <select id="kw-section-select" aria-label="班级"></select>
          </label>
          <label class="kw-field kw-field-faculty">
            <span>教师</span>
            <select id="kw-instructor-select" aria-label="教师"></select>
          </label>
          <label class="kw-field kw-field-seat">
            <span>座位状态</span>
            <select id="kw-seat-select" aria-label="座位状态">
              <option value="">不限</option>
              <option value="open">仅看有空位</option>
              <option value="closed">已满 / 候补</option>
            </select>
          </label>
          <div class="kw-bar-btns">
            <button type="submit" class="button primary kw-search-submit">搜索</button>
            <button type="button" class="button secondary kw-search-reset" id="kw-reset-filters">重置</button>
          </div>
        </div>
      </form>

      <div class="kw-status-bar" id="kw-status-bar"></div>
      <div class="kw-results" id="kw-results"></div>
      <div class="kw-pagination" id="kw-pagination"></div>
    `;

    root.querySelector('#kw-term-select').addEventListener('change', e => {
      state.term = e.target.value;
      state.sectionNumber = '';
      state.instructor = '';
      state.page = 1;
      loadSearch();
    });

    root.querySelector('#kw-filter-form').addEventListener('submit', e => {
      e.preventDefault();
      submitFilterForm();
    });

    root.querySelector('#kw-reset-filters').addEventListener('click', resetFilters);

    for (const selId of ['#kw-subject-select', '#kw-section-select', '#kw-instructor-select', '#kw-seat-select']) {
      root.querySelector(selId).addEventListener('change', () => submitFilterForm());
    }

    /** 输入防抖自动搜索。 */
    const scheduleSearch = () => {
      clearTimeout(state.searchDebounce);
      state.searchDebounce = setTimeout(submitFilterForm, 380);
    };
    for (const id of ['#kw-keyword-input', '#kw-course-input']) {
      root.querySelector(id).addEventListener('input', scheduleSearch);
    }

    root.querySelector('#kw-results').addEventListener('click', e => {
      const starBtn = e.target.closest('[data-kw-star]');
      if (starBtn) {
        e.preventDefault();
        e.stopPropagation();
        handleToggleStar(starBtn.dataset.kwStar);
        return;
      }
      const actionBtn = e.target.closest('[data-kw-add]');
      if (actionBtn) {
        e.preventDefault();
        e.stopPropagation();
        handleToggleSection(actionBtn.dataset.kwAdd);
        return;
      }
      const detailTrigger = e.target.closest('[data-kw-detail]');
      if (detailTrigger) {
        e.preventDefault();
        openSectionDetail(detailTrigger.dataset.kwDetail);
        return;
      }
      const summary = e.target.closest('.kw-course-group > summary');
      if (summary) {
        const details = summary.parentElement;
        const code = details.dataset.courseCode;
        setTimeout(() => {
          if (details.open) state.expandedCourses.add(code);
          else state.expandedCourses.delete(code);
        }, 0);
      }
    });

    root.querySelector('#kw-pagination').addEventListener('click', e => {
      const btn = e.target.closest('[data-kw-page]');
      if (!btn || btn.disabled) return;
      const target = parseInt(btn.dataset.kwPage, 10);
      if (target >= 1 && target <= Math.max(1, state.totalPages)) {
        state.page = target;
        loadSearch();
        root.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  /**
   * 同步更新学期、科目、班级、教师与座位状态下拉框选项。
   */
  function renderControls() {
    const root = document.getElementById('keanwise-page');
    if (!root || !state.initialized) return;

    const termSel = root.querySelector('#kw-term-select');
    if (termSel) {
      if (!state.terms.length) {
        termSel.innerHTML = '<option value="">加载中…</option>';
      } else {
        termSel.innerHTML = state.terms.map(t =>
          `<option value="${esc(t.code)}"${t.code === state.term ? ' selected' : ''}>${esc(t.label)}</option>`
        ).join('');
      }
    }

    const subjects = orderedSubjects();
    const subjSel = root.querySelector('#kw-subject-select');
    if (subjSel) {
      subjSel.innerHTML = [
        `<option value=""${state.subject === '' ? ' selected' : ''}>全部科目</option>`,
        ...subjects.map(s => `<option value="${esc(s.code)}"${s.code === state.subject ? ' selected' : ''}>${esc(s.code)} · ${esc(s.name)}</option>`)
      ].join('');
    }

    const secSel = root.querySelector('#kw-section-select');
    if (secSel) {
      const opts = [
        `<option value=""${state.sectionNumber === '' ? ' selected' : ''}>全部班级</option>`,
        `<option value="__WHS__"${state.sectionNumber === '__WHS__' ? ' selected' : ''}>荣誉班 (WHS)</option>`,
        ...state.sectionOptions.map(s => `<option value="${esc(s)}"${s === state.sectionNumber ? ' selected' : ''}>${esc(s)}</option>`)
      ];
      secSel.innerHTML = opts.join('');
    }

    const facSel = root.querySelector('#kw-instructor-select');
    if (facSel) {
      const opts = [
        `<option value=""${state.instructor === '' ? ' selected' : ''}>全部教师</option>`,
        ...state.facultyOptions.map(name => `<option value="${esc(name)}"${name === state.instructor ? ' selected' : ''}>${esc(name)}</option>`)
      ];
      facSel.innerHTML = opts.join('');
    }

    const seatSel = root.querySelector('#kw-seat-select');
    if (seatSel) seatSel.value = state.seatStatus;
  }

  /**
   * 渲染轻量状态栏：加载中仅显示转圈圈，仅缓存回退或报错时才展示提示条。
   */
  function renderStatus() {
    const bar = document.getElementById('kw-status-bar');
    if (!bar) return;
    const parts = [];
    if (state.loadingSearch || state.loadingMeta) {
      parts.push('<span class="kw-spinner" role="status" aria-label="加载中"></span>');
    } else if (state.stale && state.cachedAt) {
      const stamp = formatTimeStamp(state.cachedAt);
      parts.push(`<span class="kw-badge kw-badge-warn">缓存数据 · 更新于 ${esc(stamp)}</span>`);
    }
    if (!state.loadingSearch && !state.loadingMeta && !state.error && state.sections.length) {
      parts.push(`<span class="kw-count-text">共 ${state.totalItems} 条</span>`);
    }
    const banner = state.warning
      ? `<p class="kw-banner kw-banner-warn" role="status">${esc(state.warning)}</p>`
      : state.error
        ? `<p class="kw-banner kw-banner-err" role="alert">${esc(state.error)}</p>`
        : '';
    bar.innerHTML = `${parts.length ? `<div class="kw-status-meta">${parts.join('')}</div>` : ''}${banner}`;
  }

  /**
   * 渲染按课程号折叠分组的清爽 7 列课程表格与分页控件。
   */
  function renderResults() {
    const container = document.getElementById('kw-results');
    const pager = document.getElementById('kw-pagination');
    if (!container || !pager) return;

    if ((state.loadingSearch || state.loadingMeta) && !state.sections.length) {
      container.innerHTML = '<div class="card kw-empty kw-empty-loading"><span class="kw-spinner kw-spinner-lg" role="status" aria-label="加载中"></span></div>';
      pager.innerHTML = '';
      return;
    }

    if (!state.sections.length) {
      container.innerHTML = `<div class="card kw-empty">${state.error ? '暂未能拉取课程，请点击「搜索」重试。' : '当前筛选条件下没有匹配的课程，可点击「重置」查看全部。'}</div>`;
      pager.innerHTML = '';
      return;
    }

    const planner = window.GPAwayTermPlanner;
    const bridge = window.GPAwayPlannerBridge;
    const currentData = bridge?.getData?.() || {};
    const groups = groupSectionsByCourse(state.sections);
    const autoExpandAll = groups.length <= 5;

    container.innerHTML = groups.map((g, idx) => {
      const color = planner ? planner.getSubjectColor(g.subject) : { bg: '#2563eb' };
      const isOpen = autoExpandAll || state.expandedCourses.has(g.courseCode) || idx < 2;
      const rows = g.sections.map(sec => {
        const planned = planner && planner.isSectionPlanned(currentData, sec.termCode, sec.sectionId);
        const facultyText = sec.faculty?.length ? sec.faculty.join(', ') : 'TBA';
        const displayCode = sec.sectionName || (sec.sectionNumber ? `${sec.subject}*${sec.number}*${sec.sectionNumber}` : sec.courseCode);
        const locText = planner?.toReadableSentence ? planner.toReadableSentence(sec.location || '') : (sec.location || '');
        const noteText = planner?.toReadableSentence ? planner.toReadableSentence(sec.comments || '') : (sec.comments || '');
        const subtitleParts = [locText, noteText].filter(Boolean);
        const displayTitle = planner?.formatDisplayTitle ? planner.formatDisplayTitle(sec.courseCode, sec.title) : sec.title;

        return `
          <tr class="kw-row-clickable${planned ? ' is-planned' : ''}" data-kw-detail="${esc(sec.sectionId)}">
            <td data-label="课程" class="kw-col-course">
              <div class="kw-code-line">
                <button type="button" class="kw-code-btn" data-kw-detail="${esc(sec.sectionId)}">${esc(displayCode)}</button>
                ${sec.isHonors ? '<span class="kw-tag kw-tag-honors">WHS</span>' : ''}
              </div>
              <div class="kw-cell-sub">${esc(sec.termLabel || sec.termCode)}</div>
            </td>
            <td data-label="标题" class="kw-col-title">
              <div class="kw-title-main">${esc(displayTitle)}</div>
              ${subtitleParts.length ? `<div class="kw-cell-sub kw-title-note">${esc(subtitleParts.join(' · '))}</div>` : ''}
            </td>
            <td data-label="上课时间" class="kw-col-time">${formatMeetingsCell(sec)}</td>
            <td data-label="教师" class="kw-col-faculty">${esc(facultyText)}</td>
            <td data-label="座位" class="kw-col-seat">${formatSeatCell(sec)}</td>
            <td data-label="学分" class="kw-col-credits">
              <div class="kw-credits-val">${esc(sec.credits)}</div>
              <div class="kw-cell-sub">Credits</div>
            </td>
            <td data-label="课表" class="kw-col-action">
              <button type="button" class="button ${planned ? 'secondary is-added' : 'secondary kw-join-btn'} kw-add-btn" data-kw-add="${esc(sec.sectionId)}">
                ${planned ? '已加入' : '加入'}
              </button>
            </td>
          </tr>
        `;
      }).join('');

      const groupTitle = planner?.formatDisplayTitle ? planner.formatDisplayTitle(g.courseCode, g.title) : g.title;
      const isStarred = Boolean(window.GPAwayFavorites?.has?.(g.courseCode));
      return `
        <details class="card kw-course-group" data-course-code="${esc(g.courseCode)}"${isOpen ? ' open' : ''}>
          <summary class="kw-group-summary">
            <div class="kw-group-left">
              <span class="kw-subj-dot" style="background:${color.bg}"></span>
              <span class="kw-group-code">${esc(g.courseCode)}</span>
              <span class="kw-group-title">${esc(groupTitle)}</span>
              ${g.honorsCount > 0 ? '<span class="kw-tag kw-tag-honors">WHS</span>' : ''}
              ${g.plannedCount > 0 ? `<span class="kw-tag kw-tag-planned">已选 ${g.plannedCount}</span>` : ''}
            </div>
            <div class="kw-group-right">
              <button type="button" class="kw-star-btn${isStarred ? ' is-starred' : ''}" data-kw-star="${esc(g.courseCode)}" data-star-code="${esc(g.courseCode)}" aria-pressed="${isStarred}" aria-label="${isStarred ? '取消收藏' : '收藏课程'}" title="${isStarred ? '取消收藏' : '收藏课程'}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path stroke-linejoin="round" d="m12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9Z"/></svg>
              </button>
              <span class="kw-group-meta">${g.credits} 学分 · ${g.sections.length} 班 · ${g.openCount} 有空位</span>
              <span class="kw-chevron" aria-hidden="true"></span>
            </div>
          </summary>
          <div class="kw-table-wrap">
            <table class="kw-table">
              <thead>
                <tr>
                  <th>课程</th>
                  <th>标题</th>
                  <th>上课时间</th>
                  <th>教师</th>
                  <th>座位</th>
                  <th>学分</th>
                  <th>课表</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </details>
      `;
    }).join('');

    if (state.totalPages > 1) {
      pager.innerHTML = `
        <button type="button" class="button secondary kw-btn-sm" data-kw-page="${state.page - 1}"${state.page <= 1 ? ' disabled' : ''}>上一页</button>
        <span class="kw-page-info">第 ${state.page} / ${state.totalPages} 页</span>
        <button type="button" class="button secondary kw-btn-sm" data-kw-page="${state.page + 1}"${state.page >= state.totalPages ? ' disabled' : ''}>下一页</button>
      `;
    } else {
      pager.innerHTML = '';
    }
  }

  /**
   * 仅同步更新「加入 / 已加入」按钮与分组统计。
   */
  function syncPlannedButtons() {
    if (!state.initialized || !state.sections.length) return;
    renderResults();
  }

  /**
   * 渲染入口：首次进入挂载骨架、预加载星标收藏、拉取元数据与默认学期课程列表。
   */
  async function render() {
    mountShell();
    renderControls();
    window.GPAwayFavorites?.load?.().then(() => { if (state.sections.length) renderResults(); }).catch(() => {});
    if (!state.metaLoaded) {
      await loadMeta();
      await loadSearch();
    } else {
      renderStatus();
      renderResults();
    }
  }

  window.GPAwayKeanwiseCatalog = {
    render,
    openForTerm,
    syncPlannedButtons,
    getState: () => state
  };
})();
