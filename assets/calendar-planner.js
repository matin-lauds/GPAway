/**
 * 日历课表管理模块（assets/calendar-planner.js）
 * 每学期统一维护单一课表（存用户云端账号 data.termPlans，不建多套方案），与「KeanWISE 课程」及「注册课程」实时互通；
 * 仅展示实际已添加课程的学期；支持周课表自动排布、时间冲突标色、19学分预警、学科配色图例、打印、导出 iCal 与直接移除同步。
 */
(function () {
  'use strict';

  const HOUR_HEIGHT = 56;
  const GRID_START_HOUR = 8;
  const GRID_END_HOUR = 22;
  const DAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const ui = {
    initialized: false,
    selectedTerm: '',
    defaultTermHint: '',
    defaultTermLabel: ''
  };

  /**
   * HTML 文本转义。
   * @param {string} value 原始文本
   * @returns {string}
   */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
  }

  /**
   * 获取日历中实际有课的学期列表（过滤掉 0 门课的空学期，仅展示已添加课程的学期）。
   * @param {object} data 学业数据对象
   * @returns {Array<object>}
   */
  function listNonEmptyPlannedTerms(data) {
    const planner = window.GPAwayTermPlanner;
    return planner.listPlannedTerms(data).filter(t => t.activeCourseCount > 0);
  }

  /**
   * 解析当前默认展示学期：仅从有课的学期中选择，优先用户已选学期，其次 KeanWISE 当前学期，再其次最近有课的学期。
   * @param {object} data 学业数据对象
   * @returns {string}
   */
  function resolveSelectedTerm(data) {
    const terms = listNonEmptyPlannedTerms(data);
    if (!terms.length) {
      ui.selectedTerm = '';
      return '';
    }
    if (ui.selectedTerm && terms.some(t => t.termCode === ui.selectedTerm)) {
      return ui.selectedTerm;
    }
    const kwState = window.GPAwayKeanwiseCatalog?.getState?.();
    if (kwState?.term && terms.some(t => t.termCode === kwState.term)) {
      ui.selectedTerm = kwState.term;
      return ui.selectedTerm;
    }
    ui.selectedTerm = terms[0].termCode;
    return ui.selectedTerm;
  }

  /**
   * 首次挂载「日历」页面骨架与交互事件。
   */
  function mountShell() {
    const root = document.getElementById('calendar-page');
    if (!root || ui.initialized) return;
    ui.initialized = true;

    root.innerHTML = `
      <header class="page-heading cal-page-head">
        <h1 id="calendar-title">日历</h1>
        <div class="cal-head-actions">
          <button type="button" class="button secondary kw-btn-sm" id="cal-print-btn">打印课表</button>
          <button type="button" class="button primary kw-btn-sm" id="cal-export-ics-btn">导出 iCal</button>
        </div>
      </header>

      <section class="card cal-toolbar" id="cal-toolbar"></section>
      <div class="cal-alerts" id="cal-alerts"></div>
      <section class="card cal-grid-card" id="cal-grid-card"></section>
      <div class="cal-section-list" id="cal-section-list"></div>
    `;

    root.querySelector('#cal-print-btn').addEventListener('click', () => {
      window.print();
    });
    root.querySelector('#cal-export-ics-btn').addEventListener('click', handleExportIcs);

    root.addEventListener('click', e => {
      if (e.target.closest('#cal-clear-term')) {
        handleClearTerm();
        return;
      }
      const removeBtn = e.target.closest('[data-cal-remove]');
      if (removeBtn) {
        e.stopPropagation();
        const sectionId = removeBtn.dataset.calRemove;
        const termCode = removeBtn.dataset.calTerm || ui.selectedTerm;
        handleRemoveSection(termCode, sectionId);
      }
    });

    root.addEventListener('change', e => {
      if (e.target.id === 'cal-term-select') {
        ui.selectedTerm = e.target.value;
        render();
      }
    });
  }

  /**
   * 清空当前学期课表中的所有课程，并同步更新注册课程与 KeanWISE 目录状态。
   */
  function handleClearTerm() {
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!bridge || !planner) return;
    const data = bridge.getData();
    const termCode = resolveSelectedTerm(data);
    const bucket = data.termPlans?.[termCode];
    const active = planner.getActivePlan(data, termCode);
    if (!bucket || !active || !active.sections.length) return;
    if (!window.confirm(`确定清空 ${bucket.termLabel || termCode} 课表中的全部课程吗？`)) return;
    bridge.updateData(next => {
      const targetBucket = next.termPlans?.[termCode];
      const termKey = targetBucket?.gpawayTermKey || bridge.getCurrentTermKey?.();
      const targetPlan = planner.getActivePlan(next, termCode);
      const removedCodes = [...new Set((targetPlan?.sections || []).map(s => s.courseCode))];
      if (targetPlan) targetPlan.sections = [];
      for (const code of removedCodes) {
        bridge.syncRegistrationCourse?.(next, termKey, code, 'remove');
      }
    });
    bridge.showToast(`已清空 ${bucket.termLabel || termCode} 课表`);
    render();
  }

  /**
   * 在日历中直接移除某门课，并同步更新注册课程与 KeanWISE 课程按钮状态。
   * @param {string} termCode 学期编码
   * @param {string} sectionId Section ID
   */
  function handleRemoveSection(termCode, sectionId) {
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!bridge || !planner) return;
    let removed = null;
    bridge.updateData(next => {
      const bucket = next.termPlans?.[termCode];
      const termKey = bucket?.gpawayTermKey || bridge.getCurrentTermKey?.();
      removed = planner.removeSectionFromPlan(next, termCode, sectionId);
      if (removed) {
        const stillHasCourse = (planner.getActivePlan(next, termCode)?.sections || []).some(s => s.courseCode === removed.courseCode);
        if (!stillHasCourse) bridge.syncRegistrationCourse?.(next, termKey, removed.courseCode, 'remove');
      }
    });
    if (removed) {
      bridge.showToast(`已移除 ${removed.sectionName}（注册课程已同步更新）`);
    }
    render();
  }

  /**
   * 导出当前学期课表为标准 .ics (iCal) 文件。
   */
  function handleExportIcs() {
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!bridge || !planner) return;
    const data = bridge.getData();
    const termCode = resolveSelectedTerm(data);
    const bucket = data.termPlans?.[termCode];
    const active = planner.getActivePlan(data, termCode);
    if (!bucket || !active || !active.sections.length) {
      bridge.showToast('当前学期暂无课程可导出。');
      return;
    }
    const ics = planner.generateIcs(bucket, active);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeTerm = termCode.replace(/[^A-Za-z0-9_-]+/g, '-');
    a.download = `GPAway-${safeTerm}.ics`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    bridge.showToast('已导出 iCal (.ics) 课表文件');
  }

  /**
   * 为同一天的课表块计算并排列宽，使重叠冲突的课程并排可见而非互相遮挡。
   * @param {Array<object>} events 当天事件列表
   * @returns {Array<object>} 附带 colIndex 与 colTotal 的事件列表
   */
  function layoutDayEvents(events) {
    const sorted = events.slice().sort((a, b) => (a.startMin - b.startMin) || (a.endMin - b.endMin));
    const clusters = [];
    for (const ev of sorted) {
      let placed = false;
      for (const cluster of clusters) {
        if (cluster.some(item => item.startMin < ev.endMin && ev.startMin < item.endMin)) {
          cluster.push(ev);
          placed = true;
          break;
        }
      }
      if (!placed) clusters.push([ev]);
    }
    const laidOut = [];
    for (const cluster of clusters) {
      const colEnds = [];
      const assigned = [];
      for (const ev of cluster) {
        let col = colEnds.findIndex(end => end <= ev.startMin);
        if (col === -1) {
          col = colEnds.length;
          colEnds.push(ev.endMin);
        } else {
          colEnds[col] = ev.endMin;
        }
        assigned.push({ ...ev, colIndex: col });
      }
      const total = Math.max(1, colEnds.length);
      for (const item of assigned) {
        laidOut.push({ ...item, colTotal: total });
      }
    }
    return laidOut;
  }

  /**
   * 渲染周课表网格（周一至周五，若含周末课则自动扩展周六/周日）。
   * @param {HTMLElement} container 网格容器
   * @param {object} bucket 学期容器
   * @param {object} plan 当前学期课表
   * @param {object} analysis analyzePlan 返回的分析结果
   */
  function renderTimetableGrid(container, bucket, plan, analysis) {
    const planner = window.GPAwayTermPlanner;
    const sections = plan?.sections || [];
    if (!sections.length) {
      container.innerHTML = '<div class="kw-empty">当前学期暂无排课。可前往「KeanWISE 课程」一键加入课程。</div>';
      return;
    }

    const dayEvents = new Map();
    let hasSat = false;
    let hasSun = false;
    for (const sec of sections) {
      const color = planner.getSubjectColor(sec.subject);
      const isConflict = analysis.conflictIds.has(sec.sectionId);
      for (const mt of (sec.meetings || [])) {
        if (mt.isTbd || !mt.days?.length || mt.startMin === null || mt.endMin === null) continue;
        for (const d of mt.days) {
          if (d === 6) hasSat = true;
          if (d === 0) hasSun = true;
          if (!dayEvents.has(d)) dayEvents.set(d, []);
          dayEvents.get(d).push({ sec, mt, color, isConflict, startMin: mt.startMin, endMin: mt.endMin });
        }
      }
    }

    const days = [1, 2, 3, 4, 5];
    if (hasSat) days.push(6);
    if (hasSun) days.push(0);

    const totalHours = GRID_END_HOUR - GRID_START_HOUR;
    const gridHeight = totalHours * HOUR_HEIGHT;
    const gridCols = `56px repeat(${days.length}, minmax(112px, 1fr))`;

    const hourLabels = [];
    for (let h = GRID_START_HOUR; h <= GRID_END_HOUR; h++) {
      const top = (h - GRID_START_HOUR) * HOUR_HEIGHT;
      hourLabels.push(`<span class="cal-hour-label" style="top:${top}px">${String(h).padStart(2, '0')}:00</span>`);
    }

    const dayColsHtml = days.map(day => {
      const positioned = layoutDayEvents(dayEvents.get(day) || []);
      const blocks = positioned.map(ev => {
        const clampedStart = Math.max(GRID_START_HOUR * 60, ev.startMin);
        const clampedEnd = Math.min(GRID_END_HOUR * 60, Math.max(clampedStart + 30, ev.endMin));
        const top = ((clampedStart - GRID_START_HOUR * 60) / 60) * HOUR_HEIGHT;
        const height = Math.max(30, ((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT - 2);
        const widthPct = 100 / ev.colTotal;
        const leftPct = ev.colIndex * widthPct;
        const style = [
          `top:${top}px`,
          `height:${height}px`,
          `left:calc(${leftPct}% + 2px)`,
          `width:calc(${widthPct}% - 4px)`,
          `--ev-soft:${ev.color.soft}`,
          `--ev-border:${ev.color.border}`,
          `--ev-text:${ev.color.text}`,
          `--ev-dark-text:${ev.color.darkText}`
        ].join(';');
        const timeText = `${planner.formatMinutes(ev.startMin)}-${planner.formatMinutes(ev.endMin)}`;
        const evTitle = planner.formatDisplayTitle ? planner.formatDisplayTitle(ev.sec.courseCode, ev.sec.title) : ev.sec.title;
        const secCode = ev.sec.sectionName || `${ev.sec.subject}*${ev.sec.number}*${ev.sec.sectionNumber}`;
        return `
          <article class="cal-event${ev.isConflict ? ' is-conflict' : ''}" style="${style}" title="${esc(secCode)} ${esc(evTitle)} (${esc(timeText)})">
            <div class="cal-event-head">
              <span class="cal-event-code">${esc(secCode)}</span>
              <button type="button" class="cal-event-remove" data-cal-remove="${esc(ev.sec.sectionId)}" data-cal-term="${esc(bucket.termCode)}" aria-label="移除 ${esc(secCode)}" title="从课表移除">×</button>
            </div>
            <div class="cal-event-title">${esc(evTitle)}</div>
            <div class="cal-event-meta">${esc(timeText)}${ev.mt.room ? ` · ${esc(ev.mt.room)}` : ''}</div>
          </article>
        `;
      }).join('');
      return `<div class="cal-day-col" style="height:${gridHeight}px">${blocks}</div>`;
    }).join('');

    container.innerHTML = `
      <div class="cal-grid-scroll">
        <div class="cal-grid">
          <div class="cal-grid-header" style="grid-template-columns:${gridCols}">
            <div class="cal-day-head">时间</div>
            ${days.map(d => `<div class="cal-day-head">${DAY_LABELS[d]}</div>`).join('')}
          </div>
          <div class="cal-grid-body" style="grid-template-columns:${gridCols}">
            <div class="cal-time-col" style="height:${gridHeight}px">${hourLabels.join('')}</div>
            ${dayColsHtml}
          </div>
        </div>
      </div>
    `;
  }

  /**
   * 渲染「日历」页面完整内容（学期切换、冲突与19学分提醒、学科图例、周课表与已选清单）。
   */
  function render() {
    mountShell();
    const root = document.getElementById('calendar-page');
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!root || !bridge || !planner) return;

    const data = bridge.getData();
    const plannedTerms = listNonEmptyPlannedTerms(data);
    const termCode = resolveSelectedTerm(data);
    const bucket = termCode ? data.termPlans?.[termCode] : null;
    const activePlan = bucket ? planner.getActivePlan(data, termCode) : null;
    const sections = activePlan?.sections || [];
    const analysis = planner.analyzePlan(sections);

    // 1. 紧凑单行工具栏：学期切换 + 学分汇总 + 学科图例 + 清空
    const toolbar = root.querySelector('#cal-toolbar');
    const termOptions = plannedTerms.length
      ? plannedTerms.map(t => `<option value="${esc(t.termCode)}"${t.termCode === termCode ? ' selected' : ''}>${esc(t.termLabel)}</option>`).join('')
      : `<option value="">暂无已选学期</option>`;
    const legendHtml = analysis.bySubject.map(item => `
      <span class="cal-legend-item">
        <span class="kw-subj-dot" style="background:${item.color.bg}"></span>
        <strong>${esc(item.subject)}</strong>
        <span class="kw-muted">${item.credits} 学分</span>
      </span>
    `).join('');

    toolbar.innerHTML = `
      <div class="cal-toolbar-row">
        <div class="cal-term-switch">
          <label for="cal-term-select" class="kw-muted kw-nowrap">学期</label>
          <select id="cal-term-select" aria-label="切换日历学期">${termOptions}</select>
          <div class="cal-credits-badge${analysis.overLimit ? ' is-over' : ''}">
            <span>${analysis.totalCredits} / ${planner.CREDIT_LIMIT} 学分</span>
            <span>· ${sections.length} 门</span>
          </div>
        </div>
        <div class="cal-legend" aria-label="学科图例">${legendHtml}</div>
        ${sections.length ? '<button type="button" class="button secondary kw-btn-sm" id="cal-clear-term">清空本学期</button>' : ''}
      </div>
    `;

    // 2. 冲突与 19 学分提醒
    const alertsEl = root.querySelector('#cal-alerts');
    const alerts = [];
    if (analysis.overLimit) {
      alerts.push(`<p class="kw-banner kw-banner-err" role="alert">当前学期共 <strong>${analysis.totalCredits} 学分</strong>，已超出 <strong>${planner.CREDIT_LIMIT} 学分</strong>上限。</p>`);
    }
    if (analysis.conflicts.length) {
      const details = analysis.conflicts.map(c => {
        const hitStr = c.hits.map(h => `${h.days.map(d => DAY_LABELS[d]).join('/')} ${planner.formatMinutes(h.overlapStart)}-${planner.formatMinutes(h.overlapEnd)}`).join('、');
        return `${esc(c.a.sectionName)} 与 ${esc(c.b.sectionName)}（${esc(hitStr)}）`;
      }).join('；');
      alerts.push(`<p class="kw-banner kw-banner-err" role="alert">检测到 <strong>${analysis.conflicts.length} 处时间冲突</strong>：${details}</p>`);
    }
    alertsEl.innerHTML = alerts.join('');

    // 3. 周课表网格
    renderTimetableGrid(root.querySelector('#cal-grid-card'), bucket, activePlan, analysis);

    // 5. 已选课程详细列表（含线上/TBD 课程，支持直接移除）
    const listEl = root.querySelector('#cal-section-list');
    if (!sections.length) {
      listEl.innerHTML = '';
      return;
    }
    listEl.innerHTML = sections.map(sec => {
      const color = planner.getSubjectColor(sec.subject);
      const conflict = analysis.conflictIds.has(sec.sectionId);
      const mtText = (sec.meetings || []).map(m =>
        m.isTbd ? (m.isOnline ? '线上 · 时间待定' : '时间待定 (TBD)') : `${m.daysDisplay} ${m.startTime}-${m.endTime}${m.room ? ` · ${m.room}` : ''}`
      ).join('；') || '时间待定 (TBD)';
      const dispTitle = planner.formatDisplayTitle ? planner.formatDisplayTitle(sec.courseCode, sec.title) : sec.title;
      return `
        <div class="card cal-section-item">
          <div class="cal-section-info">
            <div class="cal-section-title-row">
              <span class="kw-subj-dot" style="background:${color.bg}"></span>
              <strong>${esc(sec.sectionName)}</strong>
              <span>${esc(dispTitle)}</span>
              <span class="kw-tag">${sec.credits} 学分</span>
              ${sec.isHonors ? '<span class="kw-tag kw-tag-honors">WHS</span>' : ''}
              ${conflict ? '<span class="kw-tag" style="background:rgba(220,38,38,.16);color:#b91c1c">时间冲突</span>' : ''}
            </div>
            <div class="kw-muted" style="font-size:12.5px">${esc(mtText)} · 教师：${esc(sec.faculty?.join(', ') || 'TBA')}</div>
          </div>
          <button type="button" class="button secondary kw-btn-sm" data-cal-remove="${esc(sec.sectionId)}" data-cal-term="${esc(bucket.termCode)}">移除</button>
        </div>
      `;
    }).join('');
  }

  /**
   * 在「美方课程 -> 注册课程」视图中渲染与「日历 / KeanWISE 课程」实时同步的学期排课卡片，
   * 支持直接查看班级时间、冲突、学分与移除同步。
   * @param {HTMLElement} listContainer #course-list 容器
   */
  function renderRegisteredSyncCard(listContainer) {
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!listContainer || !bridge || !planner) return;
    const data = bridge.getData();
    const terms = listNonEmptyPlannedTerms(data);
    if (!terms.length) return;

    const card = document.createElement('section');
    card.className = 'card planned-sync-card';
    card.id = 'registered-term-sync-card';

    const blocks = terms.map(t => {
      const active = planner.getActivePlan(data, t.termCode);
      const secs = active?.sections || [];
      if (!secs.length) return '';
      const analysis = planner.analyzePlan(secs);
      const rows = secs.map(s => {
        const color = planner.getSubjectColor(s.subject);
        const sTitle = planner.formatDisplayTitle ? planner.formatDisplayTitle(s.courseCode, s.title) : s.title;
        return `
          <div class="planned-sync-row">
            <span>
              <span class="kw-subj-dot" style="display:inline-block;background:${color.bg};margin-right:6px"></span>
              <strong>${esc(s.sectionName)}</strong> ${esc(sTitle)}
              <span class="kw-muted">(${s.credits} 学分)</span>
            </span>
            <button type="button" class="button secondary kw-btn-sm" data-sync-remove="${esc(s.sectionId)}" data-sync-term="${esc(t.termCode)}">移除</button>
          </div>
        `;
      }).join('');

      return `
        <div class="planned-sync-term">
          <div class="planned-sync-row">
            <strong>${esc(t.termLabel)}</strong>
            <span class="kw-muted">${analysis.totalCredits} 学分${analysis.overLimit ? '（超19学分）' : ''}${analysis.conflicts.length ? ` · ${analysis.conflicts.length} 冲突` : ''}</span>
          </div>
          ${rows}
        </div>
      `;
    }).filter(Boolean).join('');

    if (!blocks) return;

    card.innerHTML = `
      <div class="planned-sync-head">
        <div>
          <h3 style="margin:0">KeanWISE 选课与日历同步</h3>
          <p class="muted" style="margin:4px 0 0;font-size:13px">在「KeanWISE 课程」加入或在「日历」调整的班级会与注册课程实时同步。</p>
        </div>
        <button type="button" class="button secondary kw-btn-sm" data-sync-open-cal="1">在日历中查看</button>
      </div>
      ${blocks}
    `;

    card.addEventListener('click', e => {
      if (e.target.closest('[data-sync-open-cal]')) {
        bridge.openPage('calendar');
        return;
      }
      const rm = e.target.closest('[data-sync-remove]');
      if (rm) {
        handleRemoveSection(rm.dataset.syncTerm, rm.dataset.syncRemove);
      }
    });

    listContainer.prepend(card);
  }

  /**
   * 将插件同步的学期文字（如 "2027 Spring" / "Fall 2026"）转换为 Colleague Cloud 温肯学期码（如 "2027SPW" / "2026FAW"）。
   * @param {string} termText 学期文本
   * @returns {{termCode:string, termLabel:string}|null}
   */
  function inferTermCodeFromPlugin(termText) {
    const m = String(termText || '').match(/\b(20\d{2})\s*(Fall|Spring|Summer|Winter)\b/i)
      || String(termText || '').match(/\b(Fall|Spring|Summer|Winter)\s*(20\d{2})\b/i);
    if (!m) return null;
    const isYearFirst = /^\d{4}$/.test(m[1]);
    const year = parseInt(isYearFirst ? m[1] : m[2], 10);
    const seasonRaw = (isYearFirst ? m[2] : m[1]).toLowerCase();
    const map = { spring: ['SP', 'Spring'], fall: ['FA', 'Fall'], winter: ['WI', 'Winter'], summer: ['SU', 'Summer'] };
    const [sc, labelSeason] = map[seasonRaw] || ['SP', 'Spring'];
    return { termCode: `${year}${sc}W`, termLabel: `${labelSeason} ${year} Wenzhou` };
  }

  /**
   * 接收浏览器插件同步来的 KeanWISE 课程与班级号：
   * 若插件已直接解析出上课时间则立即写入日历；若仅有班级号(section)，自动请求 KeanWISE 公开目录接口补全该班级的上课时间、地点、教师与学分。
   * @param {Array<object>} items 插件同步条目列表
   * @returns {Promise<void>}
   */
  async function syncFromPluginItems(items) {
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!Array.isArray(items) || !items.length || !bridge || !planner) return;

    const candidates = items.filter(it =>
      it && it.system !== 'China' && it.code && it.section && it.state !== 'dropped'
    );
    if (!candidates.length) return;

    const enriched = [];
    for (const item of candidates) {
      const inferredRaw = item.termCode
        ? { termCode: item.termCode, termLabel: item.term || item.termCode }
        : inferTermCodeFromPlugin(item.term);
      if (!inferredRaw) continue;
      // 将旧版斜杠学期码（如 27/SPWZ）统一转为 Colleague Cloud 学期码（如 2027SPW）
      const legacyMatch = String(inferredRaw.termCode || '').toUpperCase().match(/^(\d{2})\/(FA|SP|SU|S1|S2|WI|WB)(WZ)?$/);
      const inferred = legacyMatch
        ? {
            termCode: `20${legacyMatch[1]}${legacyMatch[2] === 'WB' ? 'WI' : legacyMatch[2].startsWith('S') && legacyMatch[2] !== 'SP' ? 'SU' : legacyMatch[2]}W`,
            termLabel: inferredRaw.termLabel
          }
        : inferredRaw;

      const courseCode = planner.normalizeCourseCode(item.code);
      const [subject, number] = courseCode.split(' ');
      if (!subject || !number) continue;

      let resolved = null;
      // 优先通过后端公开目录按 学期 + 科目 + 课程号 + 班级 精确补全官方时间、教室与学分
      try {
        const params = new URLSearchParams({
          mode: 'search',
          term: inferred.termCode,
          subject,
          courseNumber: number,
          sectionNumber: String(item.section).toUpperCase(),
          page: '1',
          pageSize: '20'
        });
        const res = await fetch(`/api/keanwise-catalog?${params.toString()}`, { cache: 'no-store' });
        if (res.ok) {
          const payload = await res.json();
          const hit = (payload.sections || []).find(s =>
            s.courseCode === courseCode && String(s.sectionNumber).toUpperCase() === String(item.section).toUpperCase()
          );
          if (hit) resolved = hit;
        }
      } catch {}

      if (!resolved) {
        resolved = {
          sectionId: `${inferred.termCode}:${subject}*${number}*${String(item.section).toUpperCase()}`,
          termCode: inferred.termCode,
          termLabel: inferred.termLabel,
          subject,
          number,
          courseCode,
          sectionNumber: String(item.section).toUpperCase(),
          sectionName: `${subject}*${number}*${String(item.section).toUpperCase()}`,
          title: item.title || courseCode,
          credits: Number.isFinite(item.credits) ? item.credits : 3,
          faculty: Array.isArray(item.faculty) ? item.faculty : [],
          meetings: Array.isArray(item.meetings) ? item.meetings : []
        };
      }
      if (resolved) enriched.push(resolved);
    }

    if (!enriched.length) return;
    bridge.updateData(next => {
      for (const sec of enriched) {
        planner.addSectionToPlan(next, sec, { mode: 'replace' });
      }
    });
    bridge.showToast(`已自动同步 ${enriched.length} 门班级的上课时间到日历`);
  }

  /**
   * 当共享数据在其他页面发生变化时，如果当前正展示日历页则立即刷新。
   */
  function onDataChanged() {
    const page = document.getElementById('calendar-page');
    if (page && !page.hidden) render();
  }

  window.GPAwayCalendarPlanner = {
    render,
    renderRegisteredSyncCard,
    syncFromPluginItems,
    onDataChanged
  };
})();
