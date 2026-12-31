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

  let searchController;
  let metaRequest;
  let navigation = 0;
  const state = {
    initialized: false,
    metaLoaded: false,
    loadingMeta: false,
    loadingSearch: false,
    terms: [],
    allSubjects: [],
    termSubjects: [],
    termFacultyOptions: [],
    facultyIds: new Map(),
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
  function getStarredSections(data = window.GPAwayPlannerBridge?.getData?.() || {}) {
    return Array.isArray(data.kwStarredSections) ? data.kwStarredSections : [];
  }

  // 账号数据以新快照提交。每份快照对同一课号只查一次登记，避免按班级重复遍历培养方案。
  const registrationCache = new WeakMap();
  function courseStatus(data, sec) {
    const planner = window.GPAwayTermPlanner;
    const key = planner.resolveTermKey(data, sec.termCode);
    let byTerm = registrationCache.get(data);
    if (!byTerm) registrationCache.set(data, byTerm = new Map());
    if (!byTerm.has(key)) {
      const rows = key && window.__gpawayRegistrationRows?.(key) || [];
      byTerm.set(key, new Map(rows.map(r => [planner.normalizeCourseCode(r.code), r.id])));
    }
    return planner.sectionStatus(data, sec, byTerm.get(key).get(sec.courseCode));
  }

  // 上游 ID 可能在另一学期复用。目录、收藏和详情按钮均携带原行的身份，
  // 仅当整行匹配时才采用最近一次搜索的数据。
  function sectionAttributes(sec) {
    return `data-kw-term="${esc(sec.termCode)}" data-kw-course="${esc(sec.courseCode)}" data-kw-number="${esc(sec.sectionNumber)}"`;
  }

  function resolveSection({ kwTerm, kwCourse, kwNumber, kwDetail, kwDetailAdd }) {
    const id = kwDetail || kwDetailAdd;
    const matches = sec => sec && sec.termCode === kwTerm && sec.courseCode === kwCourse &&
      String(sec.sectionNumber || '') === kwNumber && String(sec.sectionId) === id;
    const current = state.sectionMap.get(id);
    return matches(current) ? current : state.sections.find(matches) || getStarredSections().find(matches);
  }

  // 同一学期内，计划使用 ID 移除班级。遇到互相矛盾的课号或班号时先保留原来的记录。
  function conflictingId(saved, sec) {
    const planner = window.GPAwayTermPlanner;
    return saved.sectionId === sec.sectionId && planner.canonicalTerm(saved.termCode) === planner.canonicalTerm(sec.termCode) &&
      (saved.courseCode !== sec.courseCode || (saved.sectionNumber && sec.sectionNumber && saved.sectionNumber !== sec.sectionNumber));
  }

  function handleRowClick(e) {
    const row = e.target.closest('tr[data-kw-detail]');
    if (!row) return false;
    e.preventDefault();
    e.stopPropagation();
    const sec = resolveSection(row.dataset);
    if (!sec) return true;
    if (e.target.closest('[data-kw-star-sec]')) handleToggleStarSection(sec);
    else if (e.target.closest('[data-kw-add]')) handleToggleSection(sec);
    else openSectionDetail(sec);
    return true;
  }

  function handleToggleStarSection(sec) {
    const bridge = window.GPAwayPlannerBridge;
    if (!bridge) return;
    if (getStarredSections().some(s => s.courseCode === sec.courseCode && conflictingId(s, sec))) {
      bridge.showToast('请核对课程与班级信息');
      return;
    }

    let added = false;
    if (!bridge.updateData(next => {
      const list = Array.isArray(next.kwStarredSections) ? next.kwStarredSections.slice() : [];
      const idx = list.findIndex(item => window.GPAwayTermPlanner.sameSection(item, sec));
      if (idx >= 0) {
        list.splice(idx, 1);
        added = false;
      } else {
        list.unshift({ ...sec, starredAt: new Date().toISOString() });
        added = true;
      }
      next.kwStarredSections = window.GPAwayTermPlanner.sanitizeFavorites(list);
    })) return;

    const code = sec.sectionName || sec.courseCode || sec.sectionId;
    bridge.showToast(added ? `已收藏 ${code}` : `已取消收藏 ${code}`);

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
        return `<div class="kw-meeting-main" data-i18n-skip>${esc(m.daysDisplay || '')} ${esc(range)}${esc(room)}${esc(method)}</div>`;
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
    let statusLabel, pillClass;
    if (avail === null) {
      statusLabel = sec.availabilityStatus || '—';
      pillClass = 'kw-seat-unknown';
    } else if (avail > 0) {
      statusLabel = '有空位';
      pillClass = 'kw-seat-open';
    } else if (wait > 0 || sec.waitlistAvailable) {
      statusLabel = '候补';
      pillClass = 'kw-seat-wait';
    } else {
      statusLabel = '已满';
      pillClass = 'kw-seat-full';
    }
    const counts = avail === null ? '—' : `${avail} / ${cap ?? '—'} / ${wait}`;
    return `
      <div class="kw-seat-stack">
        <span class="kw-seat-pill ${pillClass}"${avail === null ? ' data-i18n-skip' : ''}>${esc(statusLabel)}</span>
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
  function groupSectionsByCourse(sections, currentData) {
    const groups = new Map();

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
          plannedCount: 0
        });
      }
      const g = groups.get(key);
      g.sections.push(sec);
      if (courseStatus(currentData, sec) === 'planned') {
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
    const status = courseStatus(currentData, sec);
    const planned = status === 'planned';
    const range = planner.creditRange(sec);
    const saved = planned && planner.getActivePlan(currentData, sec.termCode)?.sections.find(s => planner.sameSection(s, sec));
    const credits = saved && !saved.creditsPending && !planner.creditRange(saved) ? saved.credits :
      range ? range.min + '–' + range.max : sec.credits;
    const starred = getStarredSections(currentData).some(s => planner.sameSection(s, sec) && !conflictingId(s, sec));
    const facultyText = sec.faculty?.length ? sec.faculty.join(', ') : 'TBA';
    const displayCode = sec.sectionName || (sec.sectionNumber ? `${sec.subject}*${sec.number}*${sec.sectionNumber}` : sec.courseCode);
    const locText = planner?.toReadableSentence ? planner.toReadableSentence(sec.location || '') : (sec.location || '');
    const noteText = planner?.toReadableSentence ? planner.toReadableSentence(sec.comments || '') : (sec.comments || '');
    const subtitleParts = [locText, noteText].filter(Boolean);
    const displayTitle = planner?.formatDisplayTitle ? planner.formatDisplayTitle(sec.courseCode, sec.title) : sec.title;

    return `
      <tr class="kw-row-clickable${planned ? ' is-planned' : ''}" data-kw-detail="${esc(sec.sectionId)}" ${sectionAttributes(sec)}>
        <td data-label="课程" class="kw-col-course">
          <div class="kw-code-line">
            <button type="button" class="kw-star-btn kw-row-star${starred ? ' is-starred' : ''}" data-kw-star-sec="${esc(sec.sectionId)}" aria-pressed="${starred}" aria-label="${starred ? '取消收藏' : '收藏该班级'}" title="${starred ? '取消收藏' : '收藏该班级'}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path stroke-linejoin="round" d="m12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9Z"/></svg>
            </button>
            <div class="kw-code-text-wrap" data-i18n-skip>
              <button type="button" class="kw-code-btn" data-kw-detail="${esc(sec.sectionId)}">${esc(displayCode)}</button>
              <div class="kw-cell-sub">${esc(sec.termLabel || sec.termCode)}</div>
            </div>
          </div>
        </td>
        <td data-label="标题" class="kw-col-title">
          <div class="kw-title-main" data-i18n-skip>${esc(displayTitle)}</div>
          ${subtitleParts.length ? `<div class="kw-cell-sub kw-title-note" data-i18n-skip>${esc(subtitleParts.join(' · '))}</div>` : ''}
        </td>
        <td data-label="上课时间" class="kw-col-time">${formatMeetingsCell(sec)}</td>
        <td data-label="教师" class="kw-col-faculty"><span data-i18n-skip>${esc(facultyText)}</span></td>
        <td data-label="座位" class="kw-col-seat">${formatSeatCell(sec)}</td>
        <td data-label="学分" class="kw-col-credits">
          <div class="kw-credits-val">${esc(credits)}</div>
          <div class="kw-cell-sub">学分</div>
        </td>
        <td data-label="课表" class="kw-col-action">
          <button type="button" class="button ${planned ? 'secondary is-added' : 'secondary kw-join-btn'} kw-add-btn" data-kw-add="${esc(sec.sectionId)}" data-kw-status="${status}"${status === 'registered' ? ' title="这门课已注册，点击关联此班级"' : ''}>
            ${planned ? '已加入' : status === 'registered' ? '已注册' : status === 'alternate' ? '换班' : '加入'}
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
   * @returns {Promise<string|number>}
   */
  function openConfirmModal({ kicker = '选课提醒', title, bodyHtml, actions, range }) {
    const dialog = ensureConfirmDialog();
    dialog.querySelector('#kw-dialog-kicker').textContent = kicker;
    dialog.querySelector('#kw-dialog-title').textContent = title;
    dialog.querySelector('#kw-dialog-body').innerHTML = bodyHtml;
    const input = range && dialog.querySelector('[data-kw-credits]');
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
        dialog.removeEventListener('submit', onSubmit);
        if (dialog.open) dialog.close();
        resolve(value);
      };
      /** 响应点击选项。 */
      const onClick = e => {
        if (e.target.closest('[data-kw-close]')) return finish('cancel');
        const btn = e.target.closest('[data-kw-choice]');
        if (input && btn?.dataset.kwChoice === 'confirm') onSubmit(e);
        else if (btn) finish(btn.dataset.kwChoice);
      };
      const onSubmit = e => {
        if (!input) return;
        e.preventDefault();
        const value = input.valueAsNumber;
        if (input.reportValidity() && Number.isFinite(value) && value >= range.min && value <= range.max) finish(value);
      };
      /** 响应 ESC 取消。 */
      const onCancel = e => {
        e.preventDefault();
        finish('cancel');
      };
      dialog.addEventListener('click', onClick);
      dialog.addEventListener('cancel', onCancel);
      dialog.addEventListener('submit', onSubmit);
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      if (input) input.focus();
    });
  }

  /**
   * 格式化冲突详情列表供弹窗展示。
   * @param {Array<object>} conflicts 冲突条目
   * @returns {string}
   */
  function renderConflictDetails(conflicts) {
    const planner = window.GPAwayTermPlanner;
    const lang = window.GPAwayI18n?.getLang?.();
    const DAY_NAMES = lang === 'en' ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : [...'日一二三四五六'].map(day => (lang === 'zh-Hant' ? '週' : '周') + day);
    return `<ul class="kw-alert-list" data-i18n-skip>${conflicts.map(c => {
      const desc = c.hits.map(h => {
        const dStr = h.days.map(d => DAY_NAMES[d] || '').join('/');
        return `${dStr} ${planner.formatMinutes(h.overlapStart)}-${planner.formatMinutes(h.overlapEnd)}`;
      }).join(lang === 'en' ? ', ' : '，');
      const title = planner.formatDisplayTitle(c.withSection.courseCode, c.withSection.title);
      return `<li><strong>${esc(c.withSection.sectionName)}</strong> · ${esc(title)} · ${esc(desc)}</li>`;
    }).join('')}</ul>`;
  }

  /**
   * 一键「加入 / 已加入」切换：自动识别学期 -> 同课重复询问 -> 冲突与19学分提醒 -> 写入云端数据并同步注册课程与日历。
   * @param {object} sec 已与原行核对的班级
   * @returns {Promise<void>}
   */
  async function handleToggleSection(sec) {
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!sec || !bridge || !planner) return;

    const currentData = bridge.getData();
    const owner = window.__gpawayActiveAccount;
    const known = window.__gpawayCatalogLookup?.(sec.courseCode);
    const sections = planner.getActivePlan(currentData, sec.termCode)?.sections || [];
    if (sections.some(s => conflictingId(s, sec))) {
      bridge.showToast('请核对课程与班级信息');
      return;
    }
    const selected = sections.find(s => planner.sameSection(s, sec));
    if (selected) {
      if (!bridge.updateData(next => planner.removeScheduledSection(next, sec.termCode, selected.sectionId, known?.id))) return;
      bridge.showToast(`已从 ${sec.termLabel || sec.termCode} 课表移除 ${sec.sectionName}`);
      return;
    }
    const targetTermKey = planner.resolveTermKey(currentData, sec.termCode);
    if (!targetTermKey) {
      bridge.showToast(planner.termResolutionMessage(currentData, sec.termCode));
      return;
    }

    const initialCheck = planner.evaluateAddition(currentData, sec);
    let mode = 'keep';
    let excludeIds = [];
    if (initialCheck.sameCourseSections.length > 0) {
      const existingNames = initialCheck.sameCourseSections.map(s => s.sectionName).join(window.GPAwayI18n?.isEn?.() ? ', ' : '、');
      const choice = await openConfirmModal({
        kicker: `${sec.termLabel || sec.termCode} · 同门课程提醒`,
        title: `已选择 ${sec.courseCode} 的其他班级`,
        bodyHtml: `
          <p>当前学期课表中已包含 <strong data-i18n-skip>${esc(existingNames)}</strong>。</p>
          <p>要替换为 <strong data-i18n-skip>${esc(sec.sectionName)}</strong>，还是两个都保留？</p>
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

    const range = planner.creditRange(sec);
    const lang = window.GPAwayI18n?.getLang?.();
    if (!planner.validCredits(sec.credits) || sec.creditsPending) {
      bridge.showToast(lang === 'en' ? 'This section has no supported credit value. Please check the credits.' :
        lang === 'zh-Hant' ? '班級學分缺失或超出可儲存範圍，請先核對。' : '班级学分缺失或超出可保存范围，请先核对。');
      return;
    }
    if (range) {
      const max = Math.min(range.max, planner.SECTION_CREDIT_LIMIT);
      const limit = range.max > max ? (lang === 'en' ? `GPAway can save up to ${max} credits per section.` :
        lang === 'zh-Hant' ? `單班最多可儲存 ${max} 學分。` : `单班最多可保存 ${max} 学分。`) : '';
      const credits = await openConfirmModal({
        kicker: sec.sectionName,
        title: lang === 'en' ? 'Confirm credits for this section' :
          lang === 'zh-Hant' ? '確認本次修讀的學分' : '确认本次修读的学分',
        range: { min: range.min, max },
        bodyHtml: `<label class="kw-field"><span>学分（${range.min}–${range.max}）</span>
          <input type="number" data-kw-credits inputmode="decimal" min="${range.min}" max="${max}" step="0.01" required></label>${limit}`,
        actions: [{ label: '取消', value: 'cancel' }, { label: '确认', value: 'confirm', kind: 'primary' }]
      });
      if (!Number.isFinite(credits)) return;
      sec = { ...sec, credits, maxCredits: null };
    }
    if (owner !== window.__gpawayActiveAccount || currentData !== bridge.getData()) {
      bridge.showToast('账号或课表已变更，请重新选择。');
      return;
    }
    const registrations = window.__gpawayRegistrationRows?.(targetTermKey) || [];
    let projectedRegistrations;
    try {
      projectedRegistrations = window.__gpawayRegistrationRows?.(targetTermKey, undefined, { section: sec, mode, course: known });
    } catch (error) {
      bridge.showToast(error.message);
      return;
    }
    const finalCheck = planner.evaluateAddition(currentData, sec, { excludeSectionIds: excludeIds, registrations, projectedRegistrations });
    if (finalCheck.timeConflicts.length > 0 || finalCheck.overCreditLimit) {
      const parts = [];
      if (finalCheck.timeConflicts.length > 0) {
        parts.push(`<div class="kw-alert-block"><strong>检测到上课时间冲突：</strong>${renderConflictDetails(finalCheck.timeConflicts)}</div>`);
      }
      if (finalCheck.overCreditLimit) {
        parts.push(`<div class="kw-alert-block"><strong>超出学分上限提醒：</strong>加入后该学期总学分将为 <strong>${finalCheck.projectedCredits} 学分</strong>（超过 ${finalCheck.creditLimit} 学分上限），需要 Advisor 批准。</div>`);
      }
      const proceed = await openConfirmModal({
        kicker: `${sec.termLabel || sec.termCode} · 冲突与学分检查`,
        title: finalCheck.timeConflicts.length && finalCheck.overCreditLimit
          ? `存在时间冲突且超出 ${finalCheck.creditLimit} 学分`
          : finalCheck.timeConflicts.length ? '存在上课时间冲突' : `超出 ${finalCheck.creditLimit} 学分上限`,
        bodyHtml: parts.join(''),
        actions: [
          { label: '取消', value: 'cancel', kind: 'secondary' },
          { label: '仍要加入', value: 'confirm', kind: 'primary' }
        ]
      });
      if (proceed !== 'confirm') return;
    }

    if (owner !== window.__gpawayActiveAccount || currentData !== bridge.getData()) {
      bridge.showToast('账号或课表已变更，请重新选择。');
      return;
    }
    let outcome;
    if (!bridge.updateData(next => {
      outcome = planner.registerSection(next, sec, { mode, course: known });
    }, { targetTermKey })) return;
    window.__gpawaySelectPlanningTerm?.(outcome.termCode);
    window.GPAwayCalendarPlanner?.selectTerm?.(outcome.termCode);
    if (outcome?.createdTerm) {
      bridge.showToast(`已加入 ${outcome.termLabel}：${sec.sectionName}`);
    } else if (outcome?.replaced?.length) {
      bridge.showToast(`已替换原班级，当前选中 ${sec.sectionName}`);
    } else {
      bridge.showToast(`已加入 ${sec.termLabel || sec.termCode}：${sec.sectionName}`);
    }

  }

  /**
   * 请求后端元数据接口，获取温州肯恩可用学期、科目列表与动态默认学期。
   * @returns {Promise<void>}
   */
  function loadMeta() {
    if (!metaRequest) metaRequest = requestMeta().finally(() => { metaRequest = null; });
    return metaRequest;
  }

  async function requestMeta() {
    state.loadingMeta = true;
    renderStatus();
    try {
      const res = await fetch(`${API_ENDPOINT}?mode=meta`, { cache: 'no-store', signal: AbortSignal.timeout(9000) });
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
    for (const f of payload?.facets?.faculty || []) {
      if (f?.name && f?.id) state.facultyIds.set(f.name, f.id);
    }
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
    if (state.instructor) {
      params.set('instructor', state.instructor);
      const id = state.facultyIds.get(state.instructor);
      if (id && !state.subject) params.set('facultyId', id);
    }
    if (state.seatStatus) params.set('seatStatus', state.seatStatus);
    if (state.seatStatus === 'open') params.set('openOnly', '1');
    params.set('page', String(state.page));
    params.set('pageSize', String(state.pageSize));

    const cacheKey = params.toString();
    searchController?.abort();
    const controller = searchController = new AbortController();
    state.loadingSearch = true;
    state.error = state.warning = '';
    state.sections = [];
    state.sectionMap.clear();
    renderStatus();
    renderResults();

    try {
      const res = await fetch(`${API_ENDPOINT}?${cacheKey}`, { cache: 'no-store', signal: controller.signal });
      const payload = await res.json();
      if (controller !== searchController) return;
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
      if (state.lastClientCache.size >= 12) state.lastClientCache.delete(state.lastClientCache.keys().next().value);
      state.lastClientCache.set(cacheKey, {
        sections: state.sections,
        totalItems: state.totalItems,
        totalPages: state.totalPages,
        cachedAt: state.cachedAt,
        cascade: payload.cascade,
        facets: payload.facets
      });
    } catch (err) {
      if (controller !== searchController) return;
      const fallback = state.lastClientCache.get(cacheKey);
      if (fallback && Date.now() - Date.parse(fallback.cachedAt) < 86400000) {
        updateDynamicFilterOptions(fallback);
        state.sections = fallback.sections;
        state.sectionMap = new Map(state.sections.map(s => [s.sectionId, s]));
        state.totalItems = fallback.totalItems;
        state.totalPages = fallback.totalPages;
        state.cachedAt = fallback.cachedAt;
        state.stale = true;
        state.warning = `${(err.message || '网络波动').replace(/。$/, '')}，已回退显示上次缓存结果。`;
        state.error = '';
      } else {
        state.error = err.message || '暂时无法获取课程列表，请稍后重试。';
      }
    } finally {
      if (controller !== searchController) return;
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
    clearTimeout(state.searchDebounce);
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

    if (state.term !== prevTerm || state.subject !== prevSubject) {
      state.courseOptions = [];
      state.sectionOptions = [];
      state.sectionsByCourse = {};
      state.facultyOptions = [];
    }
    if (state.term !== prevTerm) {
      window.__gpawaySelectPlanningTerm?.(state.term);
      state.facultyIds.clear();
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
    clearTimeout(state.searchDebounce);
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
            <p class="kicker" id="kw-detail-kicker" data-i18n-skip></p>
            <h2 id="kw-detail-title" data-i18n-skip></h2>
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
        const sec = resolveSection(addBtn.dataset);
        if (dialog.open) dialog.close();
        if (sec) handleToggleSection(sec);
      }
    });
    document.body.append(dialog);
    return dialog;
  }

  // 课程导览按校区查询，班级详情只接受所选学期和班级。旧收藏、插件导入的本地 ID 不外发。
  function requisiteQuery(source) {
    const planner = window.GPAwayTermPlanner;
    const course = planner.normalizeCourseCode(source.courseCode);
    if (!/^[A-Z][A-Z0-9]{0,9} \d{3,4}[A-Z0-9]{0,4}$/.test(course)) return null;
    const query = new URLSearchParams({mode:'requisites', course});
    if (source.compareCourse) return query;
    if (!source.termCode && (source.campus === 'w' || source.campus === 'u')) {
      query.set('campus', source.campus);
    } else {
      const term = planner.canonicalTerm(source.termCode);
      if (!term) return null;
      query.set('term', term);
      const id = String(source.sectionId || '');
      const number = String(source.sectionNumber || '').trim().toUpperCase();
      if (/^\d+$/.test(id)) query.set('sectionId', id);
      if (/^[A-Z0-9-]{1,16}$/.test(number)) query.set('sectionNumber', number);
      if (!query.has('sectionId') && !query.has('sectionNumber')) return null;
    }
    return query;
  }

  function matchesRequisites(row, query) {
    const planner = window.GPAwayTermPlanner;
    if (!row?.ok || row.source !== 'KeanWISE' || planner.normalizeCourseCode(row.courseCode) !== query.get('course')) return false;
    const term = planner.canonicalTerm(row.termCode);
    if (query.has('term')) {
      return row.scope === 'section' && term === query.get('term') && Boolean(row.sectionId && row.sectionNumber) &&
        (!query.has('sectionId') || String(row.sectionId) === query.get('sectionId')) &&
        (!query.has('sectionNumber') || String(row.sectionNumber).toUpperCase() === query.get('sectionNumber'));
    }
    if (row.termCode && (!term || (query.has('campus') && term.endsWith('W') !== (query.get('campus') === 'w')))) return false;
    return row.scope === 'course';
  }

  function reqText(zh, en) {
    const i18n = window.GPAwayI18n;
    if (i18n?.isEn?.()) return en;
    return i18n?.getLang?.() === 'zh-Hant' ? i18n.toTraditional(zh) : zh;
  }

  function requisiteDetails(row) {
    if (!Array.isArray(row.items)) return '';
    const t = reqText;
    const kinds = {
      prerequisite: t('先修', 'Prerequisite'),
      corequisite: t('同修', 'Corequisite'),
      either: t('先修或同修', 'Prerequisite or corequisite'),
      other: t('其他要求', 'Other requirement')
    };
    const scope = row.scope === 'course' ? t('课程通用要求', 'Course-level requirements')
      : t('班级 ', 'Section ') + row.sectionNumber;
    const caption = ['KeanWISE', row.termCode, scope].filter(Boolean).join(' · ');
    let html = `<p class="kw-req-source">${esc(caption)}</p>`;
    if (row.scope === 'section' && row.overridesCourse) html += `<p>${t(
      'KeanWISE 为本班单独设置了要求，选课时以本班为准。',
      'KeanWISE sets separate requirements for this section. These take precedence.')}</p>`;
    if (row.stale) {
      const stamp = formatTimeStamp(row.cachedAt);
      html += `<p class="kw-req-warning">${esc(t('上次缓存', 'Cached result') + (stamp ? ' · ' + stamp : '') +
        t('，请在 KeanWISE 核对最新要求。', '. Check KeanWISE for updates.'))}</p>`;
    }
    if (row.status === 'none' && !row.items.length) {
      const notice = row.scope === 'section' ? t(
        'KeanWISE 未列出本班的先修或同修要求。', 'KeanWISE lists no prerequisites or corequisites for this section.') : t(
        'KeanWISE 未列出本课程的先修或同修要求。', 'KeanWISE lists no prerequisites or corequisites for this course.');
      return html + `<p>${notice}${t('选课资格仍需学校确认。', ' This does not confirm eligibility.')}</p>`;
    }
    if (row.status !== 'listed' || !row.items.length) return '';
    const items = [];
    for (const item of row.items) {
      if (!item || !Object.hasOwn(kinds, item.kind) || typeof item.text !== 'string' ||
          (item.note != null && typeof item.note !== 'string') || !(item.text.trim() || item.note?.trim())) return '';
      const required = item.required === true ? t('必须满足', 'Required')
        : item.required === false ? t('非必需', 'Optional') : '';
      const label = [kinds[item.kind], required].filter(Boolean).join(' · ');
      const warning = item.invalid ? t('KeanWISE 标为无效，请向学校核实。', 'Marked invalid by KeanWISE. Check with the university.') : '';
      items.push(`<li><strong>${esc(label)}</strong>
        ${item.text ? '<p class="kw-req-value"></p>' : ''}
        ${item.note ? '<p class="kw-req-note"></p>' : ''}
        ${warning ? `<p class="kw-req-warning">${warning}</p>` : ''}</li>`);
    }
    return html + `<ul>${items.join('')}</ul>`;
  }

  const requisiteLoads = new Map();

  const standardNotes = {
    prerequisite: 'Must be completed prior to taking this course.',
    corequisite: 'Must be taken at the same time as this course.',
    either: 'Must be taken either prior to or at the same time as this course.'
  };

  // 仅将规则正文中的完整课号设为入口。原文和说明都作为文本插入，不重组条件或补全省略的课号。
  function fillRequisites(host, items, source, campus, dialog) {
    const rows = host.querySelectorAll('li');
    const originals = [];
    items.forEach((item, i) => {
      const li = rows[i];
      if (item.note) {
        const note = li.querySelector('.kw-req-note');
        note.textContent = item.note;
        // 标签已完整表达标准说明时按需查看。附加分数、许可、例外等文字始终直接显示。
        if (item.required === true && !item.invalid && item.text.trim() && item.note.trim() === standardNotes[item.kind]) {
          note.hidden = true;
          originals.push(note);
        }
      }
      if (!item.text) return;
      const value = li.querySelector('.kw-req-value');
      if (source.related || item.kind === 'other' || item.invalid) {
        value.textContent = item.text;
        return;
      }
      let start = 0;
      for (const match of item.text.matchAll(/\b([A-Z]{2,6})(?:\*|[ \u00a0]+)(\d{3,4}[A-Z]?)\b(?!\*|[-–—]\d)/g)) {
        const code = match[1] + ' ' + match[2];
        if (/^(AND|OR|NOT|OF|GPA)$/.test(match[1]) || code === window.GPAwayTermPlanner.normalizeCourseCode(source.courseCode)) continue;
        const button = document.createElement('button');
        button.className = 'kw-req-code';
        button.type = 'button';
        button.textContent = match[0];
        button.title = reqText(`查看 ${code} 的要求`, `View requirements for ${code}`);
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-expanded', 'false');
        button.onclick = () => toggleRelated(button, li, {courseCode:code, campus, related:true}, dialog);
        value.append(item.text.slice(start,match.index), button);
        start = match.index + match[0].length;
      }
      value.append(item.text.slice(start));
    });
    if (originals.length) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'kw-req-original';
      const setVisible = show => {
        for (const note of originals) note.hidden = !show;
        toggle.setAttribute('aria-expanded', String(show));
        toggle.textContent = show ? reqText('收起原文', 'Hide original') : reqText('查看原文', 'Show original');
      };
      setVisible(false);
      toggle.onclick = () => setVisible(originals[0].hidden);
      host.querySelector('.kw-req-source').append(' ', toggle);
    }
  }

  // 同一张卡片（含班级和通用要求对照）一次只打开一门，不递归查询下一层。
  const expandedCourse = new WeakMap();
  function toggleRelated(button, li, source, dialog) {
    const card = button.closest('.kw-requisites');
    const previous = expandedCourse.get(card);
    previous?.close();
    if (previous?.button === button) return button.focus();
    const panel = document.createElement('section');
    panel.className = 'kw-req-related';
    const title = document.createElement('strong');
    title.textContent = source.courseCode;
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = reqText('收起', 'Collapse');
    const content = document.createElement('div');
    content.setAttribute('aria-live', 'polite');
    panel.append(title, dismiss, content);
    li.append(panel);
    button.setAttribute('aria-expanded', 'true');
    const close = () => {
      requisiteLoads.get(content)?.abort();
      panel.remove();
      button.setAttribute('aria-expanded','false');
      button.onkeydown = null;
      expandedCourse.delete(card);
    };
    const restore = () => {
      close();
      button.focus();
    };
    panel.onkeydown = button.onkeydown = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      restore();
    };
    dismiss.onclick = restore;
    expandedCourse.set(card, {button,close});
    renderRequisites(content, source, dialog);
  }

  async function renderRequisites(host, source, dialog) {
    const query = requisiteQuery(source);
    const campus = query?.has('term') ? (query.get('term').endsWith('W') ? 'w' : 'u') : source.campus;
    const owner = window.__gpawayActiveAccount?.keyId;
    const controller = new AbortController();
    const live = () => requisiteLoads.get(host) === controller && host.isConnected && dialog.open &&
      owner === window.__gpawayActiveAccount?.keyId;
    const cancel = () => { if (!live()) controller.abort(); };
    requisiteLoads.get(host)?.abort();
    requisiteLoads.set(host, controller);
    dialog.addEventListener('close', cancel);
    const heading = source.compareCourse || source.related ? '' : `<h3>${reqText('先修与同修', 'Prerequisites and corequisites')}</h3>`;
    host.innerHTML = heading + `<p>${reqText('正在查询 KeanWISE…', 'Checking KeanWISE…')}</p>`;
    const timer = setTimeout(() => controller.abort(), 12000);
    let details = '';
    let items;
    try {
      if (query) {
        const response = await fetch(`${API_ENDPOINT}?${query}`, {
          cache:'no-store', credentials:'omit', signal:controller.signal
        });
        const row = response.ok && await response.json();
        if (!controller.signal.aborted && matchesRequisites(row, query)) {
          details = requisiteDetails(row);
          if (details && row.status === 'listed') items = row.items;
          if (details && row.scope === 'section' && row.overridesCourse) {
            details += `<details><summary>${reqText('对照课程通用要求', 'Compare course-level requirements')}</summary>
              <div aria-live="polite"></div></details>`;
          }
        }
      }
    } catch { /* 无法核实的课程不能显示为无先修。 */ }
    finally {
      clearTimeout(timer);
      dialog.removeEventListener('close', cancel);
      if (live()) {
        host.innerHTML = heading + (details || `<p>${reqText(
          '暂时无法核实 KeanWISE 要求，请稍后重试。', 'Unable to verify the KeanWISE requirements. Try again later.')}</p>
          ${query ? `<button type="button" class="button secondary kw-btn-sm">${reqText('重新查询', 'Retry')}</button>` : ''}`);
        if (items) fillRequisites(host, items, source, campus, dialog);
        const comparison = host.querySelector('details');
        if (comparison) comparison.ontoggle = () => {
          if (!comparison.open || !dialog.open || !host.isConnected) return;
          comparison.ontoggle = null;
          renderRequisites(comparison.querySelector('div'), {courseCode:query.get('course'), compareCourse:true, campus}, dialog);
        };
        const retry = !details && host.querySelector('button');
        if (retry) retry.onclick = () => {
          host.tabIndex = -1;
          host.focus({preventScroll:true});
          renderRequisites(host, source, dialog);
        };
      }
      if (requisiteLoads.get(host) === controller) requisiteLoads.delete(host);
    }
  }

  /**
   * 打开班级详情，按所选学期和班级获取 KeanWISE 先修与同修要求。
   * @param {object} sec 已与原行核对的班级
   */
  function openSectionDetail(sec) {
    const dialog = ensureDetailDialog();
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    const status = courseStatus(bridge.getData(), sec);
    const planned = status === 'planned';
    const displayCode = sec.sectionName || (sec.sectionNumber ? `${sec.subject}*${sec.number}*${sec.sectionNumber}` : sec.courseCode);
    const displayTitle = planner?.formatDisplayTitle ? planner.formatDisplayTitle(sec.courseCode, sec.title) : (sec.title || displayCode);

    dialog.querySelector('#kw-detail-kicker').textContent = `${displayCode} · ${sec.termLabel || sec.termCode}`;
    dialog.querySelector('#kw-detail-title').textContent = displayTitle || displayCode;
    dialog.querySelector('#kw-detail-body').innerHTML = `
      <section class="kw-requisites" data-i18n-skip aria-live="polite"></section>
      <div class="kw-detail-only-desc">
        <h3>课程简介</h3>
        <p class="kw-detail-desc"${sec.description ? ' data-i18n-skip' : ''}>${esc(sec.description || '暂无课程简介。')}</p>
      </div>
    `;
    dialog.querySelector('#kw-detail-actions').innerHTML = `
      <button type="button" class="button secondary" data-kw-detail-close>关闭</button>
      <button type="button" class="button ${planned ? 'secondary is-added' : 'primary'}" ${sectionAttributes(sec)} data-kw-detail-add="${esc(sec.sectionId)}">${planned ? '已加入（点击移出）' : status === 'registered' ? '已注册，关联此班级' : status === 'alternate' ? '选择此班级' : '加入课表'}</button>
    `;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    renderRequisites(dialog.querySelector('.kw-requisites'), sec, dialog);
  }

  // 辅修清单没有班级。只在学生点开具体课程时加载该校区课程级信息。
  function openCourseRequirements(courseCode, campus, title) {
    const dialog = ensureDetailDialog();
    const location = campus === 'w' ? reqText('温州肯恩大学', 'Wenzhou-Kean') : reqText('美国肯恩大学', 'Kean USA');
    dialog.querySelector('#kw-detail-kicker').textContent = courseCode + ' · ' + location;
    dialog.querySelector('#kw-detail-title').textContent = title || courseCode;
    dialog.querySelector('#kw-detail-body').innerHTML =
      '<section class="kw-requisites" data-i18n-skip aria-live="polite"></section>';
    dialog.querySelector('#kw-detail-actions').innerHTML =
      '<button type="button" class="button secondary" data-kw-detail-close>关闭</button>';
    dialog.showModal();
    renderRequisites(dialog.querySelector('.kw-requisites'), {courseCode, campus}, dialog);
  }

  /**
   * 渲染入口：供外部（如「添加注册课程」）指定学期直达「KeanWISE 课程」。
   * @param {string} termCode 目标学期编码（如 2027SPW）
   * @returns {Promise<boolean>} 目标学期不可用时交回注册页处理。
   */
  async function openForTerm(termCode, active = () => true) {
    if (!termCode) return false;
    if (!state.metaLoaded) await loadMeta();
    if (!active() || !state.metaLoaded || !state.terms.some(t => t.code === termCode)) return false;
    window.GPAwayPlannerBridge.openPage('keanwise', termCode);
    return true;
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
        <button type="button" class="button secondary kw-btn-sm kw-mobile-favorites" data-page="favorites">课程收藏</button>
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
      if (handleRowClick(e)) return;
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
          `<option data-i18n-skip value="${esc(t.code)}"${t.code === state.term ? ' selected' : ''}>${esc(t.label)}</option>`
        ).join('');
      }
    }

    const subjects = orderedSubjects();
    const subjSel = root.querySelector('#kw-subject-select');
    if (subjSel) {
      subjSel.innerHTML = [
        `<option value=""${state.subject === '' ? ' selected' : ''}>全部科目</option>`,
        ...subjects.map(s => `<option data-i18n-skip value="${esc(s.code)}"${s.code === state.subject ? ' selected' : ''}>${esc(s.code)} · ${esc(s.name)}</option>`)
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
        ...facList.map(name => `<option data-i18n-skip value="${esc(name)}"${name === state.instructor ? ' selected' : ''}>${esc(name)}</option>`)
      ].join('');
    }

    const seatSel = root.querySelector('#kw-seat-select');
    if (seatSel) seatSel.value = state.seatStatus;

    // base-select 内置的选中内容无法省略长名称。只替换收起态，选项仍由浏览器管理。
    if (window.HTMLSelectedContentElement && window.CSS?.supports('appearance', 'base-select')) {
      for (const select of [termSel, subjSel, courseSel, secSel, facSel, seatSel]) {
        if (!select || select.querySelector('selectedcontent')) continue;
        const button = document.createElement('button');
        button.type = 'button';
        if (select.selectedOptions[0]?.hasAttribute('data-i18n-skip')) button.dataset.i18nSkip = '';
        button.append(document.createElement('selectedcontent'));
        select.prepend(button);
      }
    }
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
    const groups = groupSectionsByCourse(state.sections, currentData);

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
              <span class="kw-group-code" data-i18n-skip>${esc(g.courseCode)}</span>
              <span class="kw-group-title" data-i18n-skip>${esc(groupTitle)}</span>
              ${g.plannedCount > 0 ? `<span class="kw-tag kw-tag-planned">已选 ${g.plannedCount}</span>` : ''}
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
      container.addEventListener('click', handleRowClick);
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
  async function render(termCode) {
    const generation = ++navigation;
    mountShell();
    renderControls();
    if (!state.metaLoaded) await loadMeta();
    if (generation !== navigation) return;
    const selected = window.__gpawayPlanningTerm?.();
    // loadMeta can resolve after navigation. A hidden page must never change
    // the registration, calendar or next Matins request.
    const visible = !document.getElementById('keanwise-page')?.hidden;
    if (visible && !selected && !termCode && state.term) window.__gpawaySelectPlanningTerm?.(state.term);
    if (!termCode && selected && selected !== state.term && state.terms.some(t=>t.code===selected)) termCode=selected;
    if (termCode) {
      const term = state.terms.find(t => t.code === termCode);
      if (term) {
        state.term = term.code;
        if (visible) window.__gpawaySelectPlanningTerm?.(term.code);
        state.facultyIds.clear();
        state.termSubjects = state.termFacultyOptions = state.facultyOptions = [];
        return resetFilters();
      }
      state.warning = '公开目录中暂时没有该学期，请核对当前显示的学期。';
    }
    if (state.metaLoaded && !state.loadingSearch && !state.sections.length) return loadSearch();
    renderStatus();
    renderResults();
  }

  function reset() {
    for (const controller of requisiteLoads.values()) controller.abort();
    requisiteLoads.clear();
    navigation++;
    clearTimeout(state.searchDebounce);
    searchController?.abort();
    searchController = null;
    state.loadingSearch = false;
    state.term = state.subject = state.keyword = state.courseNumber = state.sectionNumber = '';
    state.instructor = state.seatStatus = state.error = state.warning = '';
    state.sectionMap.clear();
    state.collapsedCourses.clear();
    state.facultyIds.clear();
    state.lastClientCache.clear();
    state.sections = state.termSubjects = state.termFacultyOptions = state.facultyOptions = [];
    state.courseOptions = state.sectionOptions = [];
    state.sectionsByCourse = {};
    state.page = 1;
    state.metaLoaded = false;
    const keyword = document.getElementById('kw-keyword-input');
    if (keyword) keyword.value = '';
    const detail = document.getElementById('kw-section-detail-dialog');
    if (detail?.open) detail.close();
    document.querySelector('#favorites-page [data-stars-list]')?.replaceChildren();
    document.getElementById('kw-results')?.replaceChildren();
  }

  window.GPAwayKeanwiseCatalog = {
    render, reset,
    renderRequisites,
    openCourseRequirements,
    openForTerm,
    syncPlannedButtons,
    renderFavoritesInto,
    getState: () => state
  };
})();
