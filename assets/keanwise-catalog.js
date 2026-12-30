/**
 * KeanWISE 公开课程目录浏览与一键加入课表界面（assets/keanwise-catalog.js）
 * 仅展示本科（Undergraduate）课程；学期与搜索/科目/课程编号/班级/教师/座位状态并排于同一筛选栏；
 * 级联筛选逻辑：未选科目时「课程编号」与「班级」不可选、「教师」为全体教师；选定科目后开放编号与班级下拉选择；
 * 所有课程分组默认展开，不单独标注荣誉科目，星标位于每门具体班级前并同步至「课程收藏」完整展示。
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
    allSubjects: [],
    termSubjects: [],
    termFacultyOptions: [],
    facultyOptions: [],
    courseOptions: [],
    sectionOptions: [],
    sectionsByCourse: {},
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
    collapsedCourses: new Set(),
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
   * 读取当前账号下已收藏的完整 KeanWISE 班级列表。
   * @returns {Array<object>}
   */
  function getStarredSections() {
    const data = window.GPAwayPlannerBridge?.getData?.() || {};
    return Array.isArray(data.starredSections) ? data.starredSections : [];
  }

  /**
   * 判断某个班级（sectionId）是否已收藏。
   * @param {string} sectionId Section ID
   * @returns {boolean}
   */
  function isSectionStarred(sectionId) {
    const id = String(sectionId || '');
    if (!id) return false;
    return getStarredSections().some(item => String(item?.sectionId) === id);
  }

  /**
   * 切换某个具体班级的星标收藏状态，并同步更新「课程收藏」页面。
   * @param {string} sectionId Section ID
   * @param {object} [fallbackSection] 备用 section 对象（在收藏页取消收藏时使用）
   */
  function handleToggleStarSection(sectionId, fallbackSection = null) {
    const id = String(sectionId || '');
    const bridge = window.GPAwayPlannerBridge;
    if (!id || !bridge) return;
    const sec = state.sectionMap.get(id) || fallbackSection || getStarredSections().find(s => String(s?.sectionId) === id);
    if (!sec) return;

    let added = false;
    bridge.updateData(next => {
      const list = Array.isArray(next.starredSections) ? next.starredSections.slice() : [];
      const idx = list.findIndex(item => String(item?.sectionId) === id);
      if (idx >= 0) {
        list.splice(idx, 1);
        added = false;
      } else {
        list.unshift({ ...sec, starredAt: new Date().toISOString() });
        added = true;
      }
      next.starredSections = list;
    });

    const code = sec.sectionName || sec.courseCode || id;
    bridge.showToast(added ? `已收藏 ${code}` : `已取消收藏 ${code}`);
    renderResults();
    window.renderCourseFavorites?.();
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
   * 格式化座位状态胶囊与「余位 / 容量 / 候补」（胶囊固定等宽）。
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
   * 返回当前学期可用的本科科目列表（优先使用当前学期 UG 实时科目 facet，热门学科置顶）。
   * @returns {Array<{code:string, name:string}>}
   */
  function orderedSubjects() {
    const source = state.termSubjects.length ? state.termSubjects : state.allSubjects;
    const map = new Map();
    for (const s of source) {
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
   * 按课程号（courseCode）将 section 分组。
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
          plannedCount: 0
        });
      }
      const g = groups.get(key);
      g.sections.push(sec);
      if (Number.isFinite(sec.available) && sec.available > 0) g.openCount += 1;
      if (planner && planner.isSectionPlanned(currentData, sec.termCode, sec.sectionId)) {
        g.plannedCount += 1;
      }
    }
    return [...groups.values()].sort((a, b) => a.courseCode.localeCompare(b.courseCode, 'en', { numeric: true }));
  }

  /**
   * 渲染单个 KeanWISE 班级表格行（供「KeanWISE 课程」与「课程收藏」复用）。
   * @param {object} sec 标准化 section
   * @param {object} currentData 当前学业数据
   * @returns {string}
   */
  function renderSectionRowHtml(sec, currentData) {
    const planner = window.GPAwayTermPlanner;
    const planned = planner && planner.isSectionPlanned(currentData, sec.termCode, sec.sectionId);
    const starred = isSectionStarred(sec.sectionId);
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
            <button type="button" class="kw-star-btn kw-row-star${starred ? ' is-starred' : ''}" data-kw-star-sec="${esc(sec.sectionId)}" aria-pressed="${starred}" aria-label="${starred ? '取消收藏' : '收藏该班级'}" title="${starred ? '取消收藏' : '收藏该班级'}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path stroke-linejoin="round" d="m12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9Z"/></svg>
            </button>
            <div class="kw-code-text-wrap">
              <button type="button" class="kw-code-btn" data-kw-detail="${esc(sec.sectionId)}">${esc(displayCode)}</button>
              <div class="kw-cell-sub">${esc(sec.termLabel || sec.termCode)}</div>
            </div>
          </div>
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
   * @param {object} [fallbackSection] 备用 section（从「课程收藏」加入时使用）
   * @returns {Promise<void>}
   */
  async function handleToggleSection(sectionId, fallbackSection = null) {
    const sec = state.sectionMap.get(String(sectionId)) || fallbackSection || getStarredSections().find(s => String(s?.sectionId) === String(sectionId));
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!sec || !bridge || !planner) return;

    const currentData = bridge.getData();
    if (planner.isSectionPlanned(currentData, sec.termCode, sec.sectionId)) {
      bridge.updateData(next => {
        const bucket = next.termPlans?.[sec.termCode];
        const termKey = bucket?.gpawayTermKey || bridge.resolveTermKey?.(next, sec.termCode) || bridge.getCurrentTermKey?.();
        planner.removeSectionFromPlan(next, sec.termCode, sec.sectionId);
        const stillHasCourse = (planner.getActivePlan(next, sec.termCode)?.sections || []).some(s => s.courseCode === sec.courseCode);
        if (!stillHasCourse) bridge.syncRegistrationCourse?.(next, termKey, sec.courseCode, 'remove', sec);
      });
      bridge.showToast(`已从 ${sec.termLabel || sec.termCode} 课表移除 ${sec.sectionName}`);
      renderResults();
      window.renderCourseFavorites?.();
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
      const resolvedKey = bridge.resolveTermKey?.(next, sec.termCode) || bridge.getCurrentTermKey?.();
      outcome = planner.addSectionToPlan(next, sec, { mode, gpawayTermKey: resolvedKey });
      const bucket = next.termPlans?.[sec.termCode];
      const termKey = bucket?.gpawayTermKey || resolvedKey;
      bridge.syncRegistrationCourse?.(next, termKey, sec.courseCode, 'add', sec);
    });

    if (outcome?.createdTerm) {
      bridge.showToast(`已加入 ${outcome.termLabel}：${sec.sectionName}`);
    } else if (outcome?.replaced?.length) {
      bridge.showToast(`已替换原班级，当前选中 ${sec.sectionName}`);
    } else {
      bridge.showToast(`已加入 ${sec.termLabel || sec.termCode}：${sec.sectionName}`);
    }
    renderResults();
    window.renderCourseFavorites?.();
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
      state.allSubjects = Array.isArray(payload.subjects) ? payload.subjects : [];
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
   * 根据后端返回的 UG 全量数据更新级联下拉选项：
   * - 未选科目时：记录该学期全体本科科目与全体教师；
   * - 选定科目后：填充该科目的全部课程编号、班级与教师下拉项。
   * @param {object} payload 后端返回的搜索响应
   */
  function updateDynamicFilterOptions(payload) {
    // 1. 记录该学期的全部本科科目（未选科目且无关键词时）
    if (!state.subject && !state.keyword && !state.instructor && Array.isArray(payload?.facets?.subjects) && payload.facets.subjects.length) {
      state.termSubjects = payload.facets.subjects.map(s => ({ code: s.code, name: s.name || s.code }));
    }

    // 2. 记录该学期的全体教师（未选科目且未选教师时）
    const facetFac = Array.isArray(payload?.facets?.faculty)
      ? payload.facets.faculty.map(f => f?.name).filter(Boolean)
      : [];
    if (!state.subject && !state.instructor && facetFac.length) {
      state.termFacultyOptions = [...new Set(facetFac)].sort((a, b) => a.localeCompare(b));
    }

    if (!state.subject) {
      state.courseOptions = [];
      state.sectionOptions = [];
      state.sectionsByCourse = {};
      state.facultyOptions = state.termFacultyOptions.length
        ? state.termFacultyOptions
        : [...new Set(facetFac)].sort((a, b) => a.localeCompare(b));
      return;
    }

    // 3. 选定科目后：使用后端返回的该科目全量 cascade 填充课程编号与班级下拉框
    const cascade = payload?.cascade || {};
    if (Array.isArray(cascade.courses)) {
      state.courseOptions = cascade.courses;
    }
    if (cascade.sectionsByCourse && typeof cascade.sectionsByCourse === 'object') {
      state.sectionsByCourse = cascade.sectionsByCourse;
    }
    if (state.courseNumber && state.sectionsByCourse[state.courseNumber]) {
      state.sectionOptions = state.sectionsByCourse[state.courseNumber];
    } else if (Array.isArray(cascade.sections)) {
      state.sectionOptions = cascade.sections;
    }

    const subjFacSet = new Set(facetFac);
    for (const sec of (payload?.sections || [])) {
      for (const f of (sec.faculty || [])) subjFacSet.add(f);
    }
    if (!state.instructor) {
      state.facultyOptions = [...subjFacSet].sort((a, b) => a.localeCompare(b));
    }
  }

  /**
   * 按当前筛选条件请求后端 KeanWISE 公开目录（仅本科），带客户端兜底缓存防白屏。
   * @returns {Promise<void>}
   */
  async function loadSearch() {
    const params = new URLSearchParams();
    params.set('mode', 'search');
    if (state.term) params.set('term', state.term);
    if (state.subject) params.set('subject', state.subject);
    if (state.keyword.trim()) params.set('keyword', state.keyword.trim());
    if (state.subject && state.courseNumber) params.set('courseNumber', state.courseNumber);
    if (state.subject && state.sectionNumber) params.set('sectionNumber', state.sectionNumber);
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
        cachedAt: state.cachedAt,
        cascade: payload.cascade,
        facets: payload.facets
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
    const prevTerm = state.term;
    const prevSubject = state.subject;
    const prevCourse = state.courseNumber;

    state.term = root.querySelector('#kw-term-select')?.value || state.term;
    state.keyword = root.querySelector('#kw-keyword-input')?.value || '';
    state.subject = root.querySelector('#kw-subject-select')?.value || '';
    state.courseNumber = state.subject ? (root.querySelector('#kw-course-select')?.value || '') : '';
    state.sectionNumber = state.subject ? (root.querySelector('#kw-section-select')?.value || '') : '';
    state.instructor = root.querySelector('#kw-instructor-select')?.value || '';
    state.seatStatus = root.querySelector('#kw-seat-select')?.value || '';

    if (state.term !== prevTerm) {
      state.termSubjects = [];
      state.termFacultyOptions = [];
      state.subject = '';
      state.courseNumber = '';
      state.sectionNumber = '';
      state.instructor = '';
    } else if (state.subject !== prevSubject) {
      state.courseNumber = '';
      state.sectionNumber = '';
      state.instructor = '';
    } else if (state.courseNumber !== prevCourse) {
      state.sectionNumber = '';
    }

    state.page = 1;
    renderControls();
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
    state.courseOptions = [];
    state.sectionOptions = [];
    state.sectionsByCourse = {};
    state.page = 1;
    if (root) {
      root.querySelector('#kw-keyword-input').value = '';
      root.querySelector('#kw-subject-select').value = '';
      root.querySelector('#kw-course-select').value = '';
      root.querySelector('#kw-section-select').value = '';
      root.querySelector('#kw-instructor-select').value = '';
      root.querySelector('#kw-seat-select').value = '';
    }
    renderControls();
    loadSearch();
  }

  /**
   * 确保页面挂载课程简介弹窗（精简展示课程简介，避免与列表信息重复）。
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
          <button type="button" class="close" data-kw-detail-close aria-label="关闭课程简介">×</button>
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
   * 打开单个课程 Section 的课程简介弹窗（仅展示课程简介，不重复展示列表已有的学分/时间/座位信息）。
   * @param {string} sectionId Section ID
   * @param {object} [fallbackSection] 备用 section
   */
  function openSectionDetail(sectionId, fallbackSection = null) {
    const sec = state.sectionMap.get(String(sectionId)) || fallbackSection || getStarredSections().find(s => String(s?.sectionId) === String(sectionId));
    if (!sec) return;
    const dialog = ensureDetailDialog();
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    const planned = bridge && planner && planner.isSectionPlanned(bridge.getData(), sec.termCode, sec.sectionId);
    const displayCode = sec.sectionName || (sec.sectionNumber ? `${sec.subject}*${sec.number}*${sec.sectionNumber}` : sec.courseCode);
    const displayTitle = planner?.formatDisplayTitle ? planner.formatDisplayTitle(sec.courseCode, sec.title) : (sec.title || displayCode);

    dialog.querySelector('#kw-detail-kicker').textContent = `${displayCode} · ${sec.termLabel || sec.termCode}`;
    dialog.querySelector('#kw-detail-title').textContent = displayTitle || displayCode;
    dialog.querySelector('#kw-detail-body').innerHTML = `
      <div class="kw-detail-only-desc">
        <h3>课程简介</h3>
        <p class="kw-detail-desc">${esc(sec.description || '暂无课程简介。')}</p>
      </div>
    `;
    dialog.querySelector('#kw-detail-actions').innerHTML = `
      <button type="button" class="button secondary" data-kw-detail-close>关闭</button>
      <button type="button" class="button ${planned ? 'secondary is-added' : 'primary'}" data-kw-detail-add="${esc(sec.sectionId)}">${planned ? '已加入（点击移出）' : '加入课表'}</button>
    `;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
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
      state.termSubjects = [];
      state.termFacultyOptions = [];
      state.subject = '';
      state.courseNumber = '';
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
      </header>

      <form class="card kw-filter-bar" id="kw-filter-form" aria-label="筛选条件">
        <div class="kw-bar-grid">
          <label class="kw-field kw-field-term">
            <span>学期</span>
            <select id="kw-term-select" aria-label="选择学期"></select>
          </label>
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
            <select id="kw-course-select" aria-label="课程编号" disabled></select>
          </label>
          <label class="kw-field kw-field-sec">
            <span>班级</span>
            <select id="kw-section-select" aria-label="班级" disabled></select>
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

    root.querySelector('#kw-filter-form').addEventListener('submit', e => {
      e.preventDefault();
      submitFilterForm();
    });

    root.querySelector('#kw-reset-filters').addEventListener('click', resetFilters);

    for (const selId of ['#kw-term-select', '#kw-subject-select', '#kw-course-select', '#kw-section-select', '#kw-instructor-select', '#kw-seat-select']) {
      root.querySelector(selId).addEventListener('change', () => submitFilterForm());
    }

    /** 关键词输入防抖自动搜索。 */
    root.querySelector('#kw-keyword-input').addEventListener('input', () => {
      clearTimeout(state.searchDebounce);
      state.searchDebounce = setTimeout(submitFilterForm, 380);
    });

    root.querySelector('#kw-results').addEventListener('click', e => {
      const starBtn = e.target.closest('[data-kw-star-sec]');
      if (starBtn) {
        e.preventDefault();
        e.stopPropagation();
        handleToggleStarSection(starBtn.dataset.kwStarSec);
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
          if (details.open) state.collapsedCourses.delete(code);
          else state.collapsedCourses.add(code);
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
   * 同步更新学期、科目、课程编号（级联）、班级（级联）、教师与座位状态下拉框。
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

    const hasSubject = Boolean(state.subject);

    const courseSel = root.querySelector('#kw-course-select');
    if (courseSel) {
      courseSel.disabled = !hasSubject;
      if (!hasSubject) {
        courseSel.innerHTML = '<option value="">请先选科目</option>';
      } else {
        courseSel.innerHTML = [
          `<option value=""${state.courseNumber === '' ? ' selected' : ''}>全部编号</option>`,
          ...state.courseOptions.map(c =>
            `<option value="${esc(c.number)}"${c.number === state.courseNumber ? ' selected' : ''}>${esc(c.number)}</option>`
          )
        ].join('');
      }
    }

    const secSel = root.querySelector('#kw-section-select');
    if (secSel) {
      secSel.disabled = !hasSubject;
      if (!hasSubject) {
        secSel.innerHTML = '<option value="">请先选科目</option>';
      } else {
        const list = state.courseNumber && state.sectionsByCourse[state.courseNumber]
          ? state.sectionsByCourse[state.courseNumber]
          : state.sectionOptions;
        secSel.innerHTML = [
          `<option value=""${state.sectionNumber === '' ? ' selected' : ''}>全部班级</option>`,
          ...list.map(s => `<option value="${esc(s)}"${s === state.sectionNumber ? ' selected' : ''}>${esc(s)}</option>`)
        ].join('');
      }
    }

    const facSel = root.querySelector('#kw-instructor-select');
    if (facSel) {
      const facList = hasSubject ? state.facultyOptions : (state.termFacultyOptions.length ? state.termFacultyOptions : state.facultyOptions);
      facSel.innerHTML = [
        `<option value=""${state.instructor === '' ? ' selected' : ''}>全体教师</option>`,
        ...facList.map(name => `<option value="${esc(name)}"${name === state.instructor ? ' selected' : ''}>${esc(name)}</option>`)
      ].join('');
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
   * 渲染按课程号分组的 7 列课程表格与分页控件（全部课程默认展开，星标位于每门具体班级前）。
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

    container.innerHTML = groups.map(g => {
      const color = planner ? planner.getSubjectColor(g.subject) : { bg: '#2563eb' };
      const isOpen = !state.collapsedCourses.has(g.courseCode);
      const rows = g.sections.map(sec => renderSectionRowHtml(sec, currentData)).join('');
      const groupTitle = planner?.formatDisplayTitle ? planner.formatDisplayTitle(g.courseCode, g.title) : g.title;

      return `
        <details class="card kw-course-group" data-course-code="${esc(g.courseCode)}"${isOpen ? ' open' : ''}>
          <summary class="kw-group-summary">
            <div class="kw-group-left">
              <span class="kw-subj-dot" style="background:${color.bg}"></span>
              <span class="kw-group-code">${esc(g.courseCode)}</span>
              <span class="kw-group-title">${esc(groupTitle)}</span>
              ${g.plannedCount > 0 ? `<span class="kw-tag kw-tag-planned">已选 ${g.plannedCount}</span>` : ''}
            </div>
            <div class="kw-group-right">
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
   * 在「课程收藏」页面渲染完整的 KeanWISE 收藏班级条目（支持星标取消、点击看简介与一键加入/移出课表）。
   * @param {HTMLElement} container 收藏页列表容器
   */
  function renderFavoritesInto(container) {
    if (!container) return;
    const bridge = window.GPAwayPlannerBridge;
    const currentData = bridge?.getData?.() || {};
    const starred = getStarredSections();

    if (!starred.length) {
      container.innerHTML = '<div class="card kw-empty">还没有收藏的课程。在「KeanWISE 课程」中点击任意班级前的星标即可收藏。</div>';
      return;
    }

    const rows = starred.map(sec => renderSectionRowHtml(sec, currentData)).join('');
    container.innerHTML = `
      <section class="card kw-course-group kw-favorites-card">
        <div class="kw-table-wrap" style="border-top:0">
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
      </section>
    `;

    if (!container.dataset.kwFavBound) {
      container.dataset.kwFavBound = '1';
      container.addEventListener('click', e => {
        const starBtn = e.target.closest('[data-kw-star-sec]');
        if (starBtn) {
          e.preventDefault();
          e.stopPropagation();
          handleToggleStarSection(starBtn.dataset.kwStarSec);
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
        }
      });
    }
  }

  /**
   * 仅同步更新「加入 / 已加入」按钮与分组统计。
   */
  function syncPlannedButtons() {
    if (state.initialized && state.sections.length) renderResults();
    const favContainer = document.querySelector('#favorites-page [data-stars-list]');
    if (favContainer && !document.getElementById('favorites-page')?.hidden) {
      renderFavoritesInto(favContainer);
    }
  }

  /**
   * 渲染入口：首次进入挂载骨架、拉取元数据与默认学期本科课程列表。
   */
  async function render() {
    mountShell();
    renderControls();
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
    renderFavoritesInto,
    getState: () => state
  };
})();
