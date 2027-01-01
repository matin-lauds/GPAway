/**
 * 日历课表管理模块（assets/calendar-planner.js）
 * 每学期统一维护单一课表（存用户云端账号 data.termPlans，不建多套方案），与「KeanWISE 课程」及「注册课程」实时互通；
 * 支持按学期切换、周课表自动排布、时间冲突标色、学分预警、学科配色图例、打印、订阅日历与直接移除同步。
 */
(function () {
  'use strict';

  const HOUR_HEIGHT = 76;
  const GRID_START_HOUR = 8;
  const GRID_END_HOUR = 22;
  const DAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const DAY_LABELS_EN = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const weekdays = [1, 2, 3, 4, 5, 6, 0];
  const english = () => document.documentElement.lang.startsWith('en');
  const text = (cn, en) => english() ? en : document.documentElement.lang === 'zh-Hant'
    ? window.GPAwayI18n?.toTraditional?.(cn) || cn : cn;
  const dayLabel = day => text(DAY_LABELS[day], DAY_LABELS_EN[day]);

  const ui = {
    initialized: false,
    selectedTerm: '',
    pendingOwner: null,
    linkTargets: []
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
   * 将 GPAway 注册学期键（如 "0-秋季"）与入学年份转为标准学期编码与显示名称。
   * @param {string} termKey 注册学期键
   * @param {number|null} enrollmentYear 入学年份
   * @returns {{termCode:string, termLabel:string}}
   */
  function termKeyToCalendarTerm(termKey, enrollmentYear) {
    const [yStr, seasonCn] = String(termKey || '').split('-');
    const yIdx = parseInt(yStr, 10);
    const gradeNames = ['大一', '大二', '大三', '大四'];
    const cnLabel = (Number.isInteger(yIdx) && gradeNames[yIdx] && seasonCn)
      ? `${gradeNames[yIdx]} · ${seasonCn}学期`
      : termKey;
    const code = window.GPAwayTermPlanner.registeredTermCode(termKey, enrollmentYear);
    if (code) {
      const label = { FA:'Fall', WI:'Winter', SP:'Spring', SU:'Summer' }[code.slice(4,6)];
      return { termCode: code, termLabel: label + ' ' + code.slice(0,4) + ' Wenzhou' };
    }
    return { termCode: `REG:${termKey}`, termLabel: cnLabel };
  }

  // 同一学季在插件中可能有完全相同的名称。优先采用目录中的学期名称，
  // 目录未载入或仍有重名时显示原码。仅处理展示副本，不改课表或订阅标识。
  function termDisplayLabels(pairs) {
    const labels = new Map(pairs);
    if (new Set(labels.values()).size === labels.size) return labels;
    const {canonicalTerm} = window.GPAwayTermPlanner;
    const terms = window.GPAwayKeanwiseCatalog?.getState?.()?.terms || [];
    const catalog = new Map(terms.map(t => [canonicalTerm(t.code), t.label]));
    const proposed = new Map();
    for (const [code, label] of pairs) {
      if (!pairs.some(([other, name]) => other !== code && name === label)) continue;
      const canonical = canonicalTerm(code);
      proposed.set(code, (canonical && catalog.get(canonical)) || `${label} · ${code}`);
    }
    for (const [code, name] of proposed) {
      const duplicate = pairs.some(([other, label]) => other !== code && (proposed.get(other) || label) === name);
      labels.set(code, duplicate ? `${labels.get(code)} · ${code}` : name);
    }
    return labels;
  }

  /**
   * 获取日历中实际有课的学期列表：合并「日历课表 termPlans」与「注册课程 registrations」中所有非空学期，
   * 确保注册课程里有课的学期在日历中也一定可见。
   * @param {object} data 学业数据对象
   * @returns {Array<object>}
   */
  function listNonEmptyPlannedTerms(data) {
    const planner = window.GPAwayTermPlanner;
    const byCode = new Map();
    for (const t of planner.listPlannedTerms(data)) {
      if (t.activeCourseCount > 0) {
        byCode.set(t.termCode, { ...t });
      }
    }
    const regs = data?.registrations || {};
    const enroll = Number.isInteger(data?.enrollmentYear) ? data.enrollmentYear : null;
    // 还未取到班级时也使用导入时的校区，不能把非温州校区默认为温州。
    const addPendingTerm = code => {
      const termCode = planner.canonicalTerm(code);
      const key = termCode && planner.resolveTermKey(data,termCode);
      if (key && ![...byCode.keys()].some(k => planner.canonicalTerm(k) === termCode)) {
        byCode.set(termCode,{termCode,termLabel:planner.catalogTermLabel(termCode),gpawayTermKey:key,
          activeCourseCount:0,registeredCount:regs[key]?.length || 0});
      }
    };
    for (const row of data.kwPendingCourses || []) addPendingTerm(row.termCode);
    for (const [termKey, ids] of Object.entries(regs)) {
      if (!Array.isArray(ids) || !ids.length) continue;
      for (const id of ids) addPendingTerm(data.US?.records?.[id]?.scheduleLookup?.termCode);
      // 若已有 termPlans 关联到该 gpawayTermKey，则无需重复创建
      const linked = [...byCode.values()].find(t => planner.resolveTermKey(data, t.termCode) === termKey);
      if (linked) {
        linked.registeredCount = ids.length;
        linked.gpawayTermKey = termKey;
        continue;
      }
      const mapped = termKeyToCalendarTerm(termKey, enroll);
      if (byCode.has(mapped.termCode)) {
        const existing = byCode.get(mapped.termCode);
        existing.registeredCount = ids.length;
        existing.gpawayTermKey = termKey;
      } else {
        byCode.set(mapped.termCode, {
          termCode: mapped.termCode,
          termLabel: mapped.termLabel,
          gpawayTermKey: termKey,
          activeCourseCount: ids.length,
          registeredCount: ids.length,
          registeredOnly: true
        });
      }
    }
    // Keep the semester just opened in registration or the catalog, even after
    // its last section was removed. Do not silently display an unrelated term.
    const requested = window.__gpawayPlanningTerm?.();
    const code = planner.canonicalTerm(requested);
    const key = code && planner.resolveTermKey(data, code);
    if (key && ![...byCode.keys()].some(k => planner.canonicalTerm(k) === code)) {
      const catalog = window.GPAwayKeanwiseCatalog?.getState?.();
      const term = catalog?.terms?.find(t => planner.canonicalTerm(t.code) === code);
      const mapped = termKeyToCalendarTerm(key, enroll);
      if (term || mapped.termCode === code) {
        byCode.set(code, {termCode:code,termLabel:term?.label || mapped.termLabel,
          gpawayTermKey:key,activeCourseCount:0,registeredCount:regs[key]?.length || 0});
      }
    }
    const labels = termDisplayLabels([...byCode].map(([code, term]) => [code, term.termLabel]));
    for (const [code, label] of labels) byCode.get(code).termLabel = label;
    return [...byCode.values()].sort((a, b) => {
      const rank = term => planner.parseTermMeta(term.termCode, term.termLabel)?.rank || 0;
      return rank(b) - rank(a);
    });
  }

  /**
   * 解析当前默认展示学期：仅从有课的学期中选择，优先用户已选学期，其次 KeanWISE 当前学期，再其次最近有课的学期。
   * @param {object} data 学业数据对象
   * @returns {string}
   */
  function resolveSelectedTerm(data, terms = listNonEmptyPlannedTerms(data)) {
    if (!terms.length) {
      ui.selectedTerm = '';
      return '';
    }
    // 目录传入规范码，旧档案仍以原码存储。保留实际键，避免切换后读取到另一学期。
    const {canonicalTerm} = window.GPAwayTermPlanner;
    const findTerm = value => {
      if (!value) return null;
      const code = canonicalTerm(value);
      return terms.find(t => t.termCode === value) ||
        (code && terms.find(t => canonicalTerm(t.termCode) === code));
    };
    const selected = findTerm(ui.selectedTerm) || findTerm(window.GPAwayKeanwiseCatalog?.getState?.()?.term);
    const current=window.__gpawayGetCurrentTerm?.();
    ui.selectedTerm = selected?.termCode || terms.find(t=>t.gpawayTermKey===current)?.termCode || terms[0].termCode;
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
      </header>

      <section class="card cal-toolbar" id="cal-toolbar"></section>
      <div class="cal-alerts" id="cal-alerts"></div>
      <section class="card cal-grid-card" id="cal-grid-card"></section>
      <dialog id="cal-meeting-detail" class="kw-dialog kw-detail-dialog" aria-labelledby="cal-meeting-title">
        <form method="dialog" class="kw-dialog-form">
          <header class="dialog-head">
            <div><p class="kicker"></p><h2 id="cal-meeting-title"></h2></div>
            <button class="close" aria-label="关闭">×</button>
          </header>
          <div class="dialog-body"></div>
        </form>
      </dialog>
    `;

    root.addEventListener('click', e => {
      if (e.target.closest('#cal-print-btn')) {
        printCalendar();
        return;
      }
      if (e.target.closest('#cal-subscribe-btn')) {
        window.GPAwayCalendarSubscription.open(resolveSelectedTerm(window.GPAwayPlannerBridge.getData()));
        return;
      }
      if (e.target.closest('#cal-retry')) {
        recoverPending('retry');
        return;
      }
      const link = e.target.closest('[data-cal-link]');
      if (link) return openSectionPicker(ui.linkTargets[link.dataset.calLink]);
      if (e.target.closest('#cal-clear-term')) {
        handleClearTerm();
        return;
      }
      const details = e.target.closest('[data-cal-detail]');
      if (details) return openMeeting(details.dataset.calDetail);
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
        window.__gpawaySelectPlanningTerm?.(ui.selectedTerm);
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
    const terms = listNonEmptyPlannedTerms(data);
    const termCode = resolveSelectedTerm(data, terms);
    const bucket = data.termPlans?.[termCode];
    const active = planner.getActivePlan(data, termCode);
    if (!bucket || !active || !active.sections.length) return;
    const label = terms.find(t => t.termCode === termCode)?.termLabel || termCode;
    if (!window.confirm(`确定清空 ${label} 课表中的全部课程吗？`)) return;
    if (bridge.updateData(next => {
      for (const sec of active.sections) {
        const hit = window.__gpawayCatalogLookup?.(sec.courseCode);
        planner.removeScheduledSection(next, termCode, sec.sectionId, hit?.id);
      }
    })) bridge.showToast(`已清空 ${label} 课表`);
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
    let removed;
    if (bridge.updateData(next => {
      const sec = planner.getActivePlan(next, termCode)?.sections.find(s => s.sectionId === sectionId);
      const hit = sec && window.__gpawayCatalogLookup?.(sec.courseCode);
      removed = planner.removeScheduledSection(next, termCode, sectionId, hit?.id);
    }) && removed) bridge.showToast(`已移除 ${removed.sectionName}`);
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

  // 保留待定课次的已知星期。有明确时间的课次只列出日期范围内实际出现的星期。
  function meetingDays(mt) {
    const days = mt.isTbd ? mt.days : window.GPAwayTermPlanner.meetingsOverlap(mt, mt)?.days || [];
    return weekdays.filter(day => days.includes(day));
  }

  // 同一份课次用于周视图与打印。冲突只标在实际冲突的那一天。
  function weekEvents(sections) {
    const planner = window.GPAwayTermPlanner;
    const events = [];
    for (const sec of sections) {
      const color = planner.getSubjectColor(sec.subject);
      for (const mt of sec.meetings) {
        if (mt.isTbd) continue;
        const meeting = planner.withDates(mt, sec);
        for (const day of meetingDays(meeting)) {
          const current = { ...meeting, days: [day] };
          const ev = { sec, mt: current, color, day, startMin: mt.startMin, endMin: mt.endMin };
          for (const prior of events) {
            if (prior.sec !== sec && prior.day === day && planner.meetingsOverlap(prior.mt, current)) {
              prior.isConflict = ev.isConflict = true;
            }
          }
          events.push(ev);
        }
      }
    }
    return events;
  }

  // 共享刻度为短课保留完整的文字高度。同一时刻的所有列始终对齐，连堂课不会互相覆盖。
  function timeAxis(events) {
    const first = Math.min(GRID_START_HOUR, ...events.map(e => Math.floor(e.startMin / 60)));
    const last = Math.max(GRID_END_HOUR, ...events.map(e => Math.ceil(e.endMin / 60)));
    const hours = Array.from({ length: last - first + 1 }, (_, i) => (i + first) * 60);
    const times = new Set(hours);
    const ending = new Map();
    for (const { startMin, endMin } of events) {
      times.add(startMin);
      times.add(endMin);
      if (!ending.has(endMin)) ending.set(endMin, []);
      ending.get(endMin).push(startMin);
    }
    const y = new Map();
    let previous = hours[0];
    for (const time of Array.from(times).sort((a, b) => a - b)) {
      const linear = (y.get(previous) || 0) + (time - previous) * HOUR_HEIGHT / 60;
      y.set(time, Math.max(linear, ...(ending.get(time) || []).map(start => y.get(start) + 100)));
      previous = time;
    }
    return { y, hours, height: y.get(hours.at(-1)) };
  }

  function timeRange(mt) {
    const { formatMinutes } = window.GPAwayTermPlanner;
    return `${formatMinutes(mt.startMin)}–${formatMinutes(mt.endMin)}`;
  }

  function place(mt) {
    return mt.room || (mt.isOnline ? 'Online' : '');
  }

  function period(mt) {
    return [mt.startDate, mt.endDate].filter(Boolean).join(' – ');
  }

  function openMeeting(id) {
    const planner = window.GPAwayTermPlanner;
    const plan = planner.getActivePlan(window.GPAwayPlannerBridge.getData(), ui.selectedTerm);
    const sec = plan?.sections.find(s => s.sectionId === id);
    if (!sec) return;
    const dialog = document.getElementById('cal-meeting-detail');
    dialog.querySelector('.kicker').textContent = sec.sectionName;
    dialog.querySelector('h2').textContent = planner.formatDisplayTitle(sec.courseCode, sec.title) || sec.courseCode;
    const tbd = text('时间待定','Time TBA');
    const lines = sec.meetings.length ? sec.meetings.map(meeting => {
      const mt = planner.withDates(meeting, sec);
      const days = meetingDays(mt).map(dayLabel).join(' / ');
      const timing = mt.isTbd || !days ? [days, tbd].filter(Boolean).join(' · ') : `${days} ${timeRange(mt)}`;
      return [timing, place(mt), mt.method, period(mt)].filter(Boolean).join(' · ');
    }) : [[tbd, period(sec)].filter(Boolean).join(' · ')];
    dialog.querySelector('.dialog-body').innerHTML = [sec.faculty.join(', '), ...lines].filter(Boolean)
      .map(text => `<p>${esc(text)}</p>`).join('') +
      '<section class="kw-requisites" data-i18n-skip aria-live="polite"></section>';
    dialog.showModal();
    window.GPAwayKeanwiseCatalog?.renderRequisites?.(dialog.querySelector('.kw-requisites'), sec, dialog);
  }

  // 旋转屏幕或某天的并排数变化时，保留左侧可见的星期和当天的相对位置。
  function dayColumns(scroll) {
    const days = [...scroll.querySelectorAll('.cal-day-col')];
    return days.map(day => ({ start: day.offsetLeft - days[0].offsetLeft, width: day.offsetWidth }));
  }

  function dayOffset(left, before, after) {
    // WebKit 在非整数缩放下读取的滚动位置可比列起点少 1–2 像素。
    const i = before.findLastIndex(day => day.start <= left + 2);
    if (!before[i]?.width || !after[i]?.width) return left;
    const fraction = Math.max(0, left - before[i].start) / before[i].width;
    return after[i].start + fraction * after[i].width;
  }

  function watchGrid(scroll) {
    if (!window.ResizeObserver) return;
    let columns = dayColumns(scroll);
    ui.gridObserver = new window.ResizeObserver(() => {
      if (!scroll.offsetWidth) return;
      const next = dayColumns(scroll);
      const left = scroll.scrollLeft;
      const target = dayOffset(left, columns, next);
      if (left > 0 && Math.abs(left - target) > 1) scroll.scrollLeft = target;
      columns = next;
    });
    ui.gridObserver.observe(scroll.firstElementChild);
  }

  function renderTimetableGrid(container, termCode, events) {
    const planner = window.GPAwayTermPlanner;
    const { y, hours, height } = timeAxis(events);
    const columns = weekdays.map(day => layoutDayEvents(events.filter(ev => ev.day === day)));
    const lanes = columns.map(column => Math.max(1, ...column.map(ev => ev.colTotal)));
    const gridCols = ['var(--cal-clock)', ...lanes.map(count => `minmax(0, ${count}fr)`)].join(' ');
    const hourLabels = hours.map((time, i) => {
      const cls = !i ? ' is-first' : time === hours.at(-1) ? ' is-last' : '';
      return `<span class="cal-hour-label${cls}" style="top:${y.get(time)}px">${planner.formatMinutes(time)}</span>`;
    });
    const rules = hours.slice(1, -1).map(t => `<span class="cal-hour-rule" style="top:${y.get(t)}px"></span>`).join('');
    const dayColsHtml = columns.map(positioned => {
      const blocks = positioned.map(ev => {
        const width = 100 / ev.colTotal;
        const style = [
          `top:${y.get(ev.startMin) + 2}px`, `height:${y.get(ev.endMin) - y.get(ev.startMin) - 4}px`,
          `left:calc(${ev.colIndex * width}% + 2px)`, `width:calc(${width}% - 4px)`,
          `--ev-soft:${ev.color.soft}`, `--ev-border:${ev.color.border}`,
          `--ev-text:${ev.color.text}`, `--ev-dark-text:${ev.color.darkText}`
        ].join(';');
        const title = planner.formatDisplayTitle(ev.sec.courseCode, ev.sec.title);
        const code = ev.sec.sectionName;
        const details = [code, title, dayLabel(ev.day), timeRange(ev), place(ev.mt), ev.sec.faculty.join(', '), period(ev.mt)]
          .filter(Boolean).join(' · ');
        return `
          <article class="cal-event${ev.isConflict ? ' is-conflict' : ''}" style="${style}" title="${esc(details)}">
            <div class="cal-event-head">
              <button type="button" class="cal-event-code" data-cal-detail="${esc(ev.sec.sectionId)}" aria-label="${esc(details)}">${esc(code).replace(/\*/g, '<wbr>*')}</button>
              <button type="button" class="cal-event-remove" data-cal-remove="${esc(ev.sec.sectionId)}" data-cal-term="${esc(termCode)}" aria-label="移除 ${esc(code)}" title="从课表移除">×</button>
            </div>
            <div class="cal-event-title">${esc(title)}</div>
            <time class="cal-event-meta">${timeRange(ev)}</time>
            ${place(ev.mt) ? `<div class="cal-event-room">${esc(place(ev.mt))}</div>` : ''}
          </article>`;
      }).join('');
      return `<div class="cal-day-col">${rules}${blocks}</div>`;
    }).join('');
    const old = container.querySelector('.cal-grid-scroll');
    const keepScroll = old?.dataset.term === termCode;
    const top = keepScroll ? old.scrollTop : 0;
    const left = keepScroll ? old.scrollLeft : 0;
    const columnsBefore = left > 0 ? dayColumns(old) : null;
    ui.gridObserver?.disconnect();
    const label = text('周课表','Weekly schedule');
    const grid = `
        <div class="cal-grid" style="--cal-lanes:${lanes.reduce((a, b) => a + b, 0)};--cal-columns:${gridCols}">
          <div class="cal-grid-header">
            <div class="cal-day-head">${text('时间','Time')}</div>
            ${weekdays.map(d => `<div class="cal-day-head"><span>${dayLabel(d)}</span></div>`).join('')}
          </div>
          <div class="cal-grid-body" style="height:${height}px">
            <div class="cal-time-col">${hourLabels.join('')}</div>
            ${dayColsHtml}
          </div>
        </div>`;
    if (keepScroll) {
      // 保留原滚动容器，避免 WebKit 每次写回缩放后的滚动坐标都损失小数。
      old.setAttribute('aria-label', label);
      old.innerHTML = grid;
      const target = columnsBefore ? dayOffset(left, columnsBefore, dayColumns(old)) : 0;
      if (Math.abs(old.scrollLeft - target) > 1) old.scrollLeft = target;
      if (Math.abs(old.scrollTop - top) > 1) old.scrollTop = top;
    } else {
      container.innerHTML = `<div class="cal-grid-scroll" data-term="${esc(termCode)}" tabindex="0" role="region" aria-label="${label}">${grid}</div>`;
    }
    watchGrid(container.firstElementChild);
  }

  // 周表只有一页时才便于对照下方的课程清单。离屏按 A4 纸宽实测，长地点和换行也计入。
  function fitsPaper(sheet) {
    sheet.classList.add('cal-paper-measure');
    try {
      const {width, height} = sheet.getBoundingClientRect();
      return !width || height <= width * 208 / 297;
    } finally {
      sheet.classList.remove('cal-paper-measure');
    }
  }

  // 打印直接排版完整的学期数据，不截取可滚动的屏幕网格。
  function renderPrintSheet(termLabel, events, sections, pending) {
    let sheet = document.getElementById('cal-print-sheet');
    if (!sheet) {
      sheet = document.createElement('section');
      sheet.id = 'cal-print-sheet';
      document.body.append(sheet);
    }
    const planner = window.GPAwayTermPlanner;
    const days = weekdays.filter(d => (d > 0 && d < 6) || events.some(ev => ev.day === d));
    const bands = new Map();
    for (const ev of events) {
      const key = timeRange(ev);
      if (!bands.has(key)) bands.set(key, { start: ev.startMin, end: ev.endMin, days: new Map() });
      const row = bands.get(key).days;
      if (!row.has(ev.day)) row.set(ev.day, []);
      row.get(ev.day).push(ev);
    }
    const times = [...bands.values()].sort((a, b) => a.start - b.start || a.end - b.end);
    const byStart = (a, b) => (a.startDate || '').localeCompare(b.startDate || '') ||
      Number(a.isTbd) - Number(b.isTbd) || a.startMin - b.startMin || a.endMin - b.endMin;
    const ordered = sections.slice().sort((a, b) => a.courseCode.localeCompare(b.courseCode, 'en', {numeric:true}));
    const slots = times.reduce((n, band) => n + Math.max(...Array.from(band.days.values(), group => group.length)), 0);
    const entries = ordered.map(sec => ({
      sec, meetings:sec.meetings.map(m => planner.withDates(m, sec)).sort(byStart)
    }));
    // 分周上课或有待定课次时不能把日期合并到课程级别，每条课次都需对应自己的地点和时段。
    const weekly = slots > 0 && slots <= 8 && ordered.length + pending.length <= 10 &&
      entries.every(({meetings}) => meetings.length && meetings.every(m => !m.isTbd && meetingDays(m).length) &&
        new Set(meetings.map(period)).size === 1);
    const heading = `<div class="cal-paper-heading">
      <img src="/assets/gpaway-logo.svg" alt="GPAway" width="139" height="36">
      <span>${esc(termLabel)}</span><strong>${text('周课表','Weekly schedule')}</strong>
    </div>`;
    const courseLabel = sec => esc(sec.sectionName || sec.courseCode);
    const title = sec => esc(planner.formatDisplayTitle(sec.courseCode, sec.title) || sec.courseCode);
    const cell = ev => `<div class="cal-paper-class" style="--subject:${ev.color.bg}">
      <b>${courseLabel(ev.sec)}</b>${place(ev.mt) ? `<span>${esc(place(ev.mt))}</span>` : ''}
    </div>`;
    const grid = weekly ? `<table class="cal-paper-week">
      <thead><tr><th>${text('时间','Time')}</th>${days.map(d => `<th>${dayLabel(d)}</th>`).join('')}</tr></thead>
      <tbody>${times.map(band => `<tr>
        <th scope="row">${timeRange({startMin:band.start,endMin:band.end})}</th>
        ${days.map(day => `<td>${(band.days.get(day) || []).map(cell).join('')}</td>`).join('')}
      </tr>`).join('')}</tbody>
    </table>` : '';
    const tbd = text('待定','TBA');
    function layout(asWeek) {
      const details = [];
      for (const {sec, meetings} of entries) {
        const faculty = esc(sec.faculty.join(', ') || tbd);
        const rows = asWeek ? meetings.slice(0,1) : meetings.length ? meetings : [null];
        for (const mt of rows) {
          const validDays = mt ? meetingDays(mt) : [];
          const time = mt && !mt.isTbd && validDays.length ? timeRange(mt) : tbd;
          const when = validDays.map(dayLabel).join('/') + ' <span class="cal-paper-clock">' + time + '</span>';
          details.push(`<tr>
            <th scope="row">${courseLabel(sec)}</th>
            <td>${title(sec)}</td>
            ${asWeek ? '' : `<td>${when}</td><td>${esc(mt && place(mt) || '—')}</td>`}
            <td>${faculty}</td><td>${esc(period(mt || sec) || tbd)}</td>
          </tr>`);
        }
      }
      for (const code of pending) {
        details.push(`<tr><th scope="row">${esc(code)}</th><td colspan="${asWeek ? 3 : 5}">${text('班级和时间待定','Section and time TBA')}</td></tr>`);
      }
      const labels = [text('班级','Section'), text('课程','Course'),
        ...(asWeek ? [] : [text('上课时间','Time'), text('地点','Room')]), text('任课教师','Instructor'), text('上课日期','Dates')];
      const table = `<table class="cal-paper-courses${asWeek ? '' : ' is-agenda'}">
        ${asWeek ? '' : '<colgroup><col><col><col><col><col><col></colgroup>'}
        <thead>${asWeek ? '' : `<tr><td colspan="${labels.length}">${heading}</td></tr>`}
        <tr>${labels.map(name => `<th>${name}</th>`).join('')}</tr></thead>
        <tbody>${details.join('')}</tbody>
      </table>`;
      sheet.classList.toggle('cal-paper-dense', slots >= 7 || details.length > 7);
      sheet.innerHTML = details.length ? `${asWeek ? heading + grid : ''}${table}` : '';
    }
    layout(weekly);
    if (weekly && !fitsPaper(sheet)) layout(false);
  }

  async function printCalendar() {
    const sheet = document.getElementById('cal-print-sheet');
    if (!sheet?.firstElementChild) return window.GPAwayPlannerBridge.showToast('当前学期暂无课程可打印。');
    const logo = sheet.querySelector('img');
    await Promise.all([document.fonts?.ready, logo?.decode?.().catch(() => {})]);
    if (logo?.isConnected && !document.getElementById('calendar-page').hidden) window.print();
  }

  function render(recover = true) {
    mountShell();
    const root = document.getElementById('calendar-page');
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    if (!root || !bridge || !planner) return;

    const data = bridge.getData();
    const plannedTerms = listNonEmptyPlannedTerms(data);
    const termCode = resolveSelectedTerm(data, plannedTerms);
    if (ui.picker && !ui.picker.current()) ui.picker.close();
    ui.linkTargets = [];
    if (!root.hidden && termCode && !window.__gpawayPlanningTerm?.()) {
      window.__gpawaySelectPlanningTerm?.(termCode);
    }
    const bucket = termCode ? data.termPlans?.[termCode] : null;
    const activePlan = bucket ? planner.getActivePlan(data, termCode) : null;
    const sections = activePlan?.sections || [];
    const analysis = planner.analyzePlan(sections);
    if (recover && !root.hidden) recoverPending('open');

    // 1. 紧凑单行工具栏：学期切换 + 操作按钮一行对齐排布（不显示科目标识与学分门数）
    const toolbar = root.querySelector('#cal-toolbar');
    const termOptions = plannedTerms.length
      ? plannedTerms.map(t => `<option value="${esc(t.termCode)}"${t.termCode === termCode ? ' selected' : ''}>${esc(t.termLabel)}</option>`).join('')
      : `<option value="">暂无已选学期</option>`;

    toolbar.innerHTML = `
      <div class="cal-toolbar-row">
        <div class="cal-term-switch">
          <span class="cal-term-label kw-muted kw-nowrap">学期</span>
          <select id="cal-term-select" aria-label="切换日历学期">${termOptions}</select>
        </div>
        <div class="cal-head-actions">
          ${sections.length ? '<button type="button" class="button secondary kw-btn-sm" id="cal-clear-term">清空本学期</button>' : ''}
          <button type="button" class="button secondary kw-btn-sm" id="cal-print-btn">打印课表</button>
          <button type="button" class="button primary kw-btn-sm" id="cal-subscribe-btn" aria-haspopup="dialog">订阅日历</button>
        </div>
      </div>
    `;

    // 2. 冲突与学分提醒
    const alertsEl = root.querySelector('#cal-alerts');
    const alerts = [];
    const currentTermMeta = plannedTerms.find(t => t.termCode === termCode);
    const key = currentTermMeta?.gpawayTermKey || planner.resolveTermKey(data, termCode);
    const registered = data.registrations?.[key] || [];
    const known = new Set();
    for (const t of plannedTerms) {
      if (planner.resolveTermKey(data, t.termCode) !== key) continue;
      for (const sec of planner.getActivePlan(data, t.termCode)?.sections || []) {
        known.add(sec.registrationId || window.__gpawayCatalogLookup?.(sec.courseCode)?.id || sec.courseCode);
        known.add(sec.courseCode);
      }
    }
    const campus = planner.canonicalTerm(termCode);
    const belongs = code => !code || planner.canonicalTerm(code) === campus;
    const pending = registered.filter(id => !known.has(id) && belongs(data.US?.records?.[id]?.scheduleLookup?.termCode));
    const events = weekEvents(sections);
    const unscheduled = sections.filter(sec => {
      const gaps = planner.scheduleGaps(sec);
      return gaps.time || gaps.dates || sec.meetings.some(mt => !meetingDays(planner.withDates(mt, sec)).length);
    });
    const owner = window.__gpawayActiveAccount;
    const current = owner && owner === recovery.owner && owner.keyId === recovery.keyId;
    const checking = current && recovery.tasks?.some(row => row.key === key && belongs(row.source.termCode));
    if ((owner && owner === ui.pendingOwner) || (checking && recovery.busy)) {
      alerts.push('<p class="kw-banner" role="status">' + text('正在同步课表，正在核对班级与上课时间…','Syncing your schedule and checking class times…') + '</p>');
    } else {
      const failed = new Set(checking && data === recovery.data ? recovery.tasks.filter(row =>
        row.key === key && belongs(row.source.termCode) && row.failed).map(row => row.id) : []);
      const unlinked = pending.filter(id => !failed.has(id));
      if (failed.size) {
        const names = pending.filter(id => failed.has(id)).map(id => esc(data.US?.records?.[id]?.courseCode || id));
        alerts.push(`<p class="kw-banner kw-banner-warn" role="status">${text('暂未读到课表','Schedule unavailable')}${names.length ? ' · '+names.join(text('、',', ')) : ''}
          <button type="button" class="button secondary kw-btn-sm" id="cal-retry">${text('重新查询','Retry')}</button></p>`);
      }
      const links = [];
      const addLink = target => {
        const index = ui.linkTargets.push({...target,owner,data,termCode}) - 1;
        const label = target.missing ? text('手动输入课号','Enter course code') : text('选择班级','Select section');
        const name = esc(target.missing?.title || target.source.courseCode);
        const status = target.missing ? text('待补课号','Course code needed') : text('已注册，待关联班级','Registered without a section');
        links.push(`<div class="cal-unscheduled-row">
          <span><strong data-i18n-skip>${name}</strong> · ${status}</span>
          <button type="button" class="button secondary kw-btn-sm" aria-haspopup="dialog" data-cal-link="${index}"
            ${target.missing ? 'data-cal-input' : 'data-cal-choose'} aria-label="${label} · ${name}">${label}</button></div>`);
      };
      for (const id of unlinked) {
        const record = data.US?.records?.[id];
        const code = record?.courseCode || window.__gpawayCatalogLookup?.(id)?.code || id.split('::').at(-1);
        const source = planner.pluginScheduleHint(record?.scheduleLookup || {...planner.courseReference(code),termCode:campus});
        if (source && campus && !record?.grade && !record?.retakes?.length && record?.status !== 2 &&
            planner.matchingRegistrations(data,key,source.courseCode).length <= 1) {
          const cached = checking && data === recovery.data && recovery.tasks.find(t => t.key === key && t.id === id);
          addLink({source,choices:cached?.choices});
        } else {
          links.push('<div class="cal-unscheduled-row"><span>' + text('已注册，待关联班级','Registered without a section') +
            ' · <strong>' + esc(code) + '</strong></span></div>');
        }
      }
      for (const missing of data.kwPendingCourses || []) {
        if (missing.termCode === campus) addLink({missing});
      }
      if (links.length) alerts.push('<div class="kw-banner kw-banner-warn" role="status">' + links.join('') + '</div>');
      if (unscheduled.length) {
        const rows = unscheduled.map(sec => {
          const gaps = planner.scheduleGaps(sec);
          const status = failed.has(sec.registrationId || sec.courseCode) ? text('班级已登记','Section saved')
            : gaps.dates && !gaps.time ? text('上课日期待定','Dates TBA')
            : events.some(event => event.sec === sec) ? text('部分上课时间待定','Some times TBA') : text('上课时间待定','Time TBA');
          return `
          <div class="cal-unscheduled-row">
            <span>${status} · <button type="button" class="cal-unscheduled-detail" data-cal-detail="${esc(sec.sectionId)}"
              aria-label="${text('查看班级详情','Section details')} ${esc(sec.sectionName)}">${esc(sec.sectionName)}</button></span>
            <button type="button" class="button secondary kw-btn-sm" data-cal-remove="${esc(sec.sectionId)}"
              data-cal-term="${esc(termCode)}" aria-label="移除 ${esc(sec.sectionName)}">移除</button>
          </div>`;
        });
        alerts.push(`<div class="kw-banner kw-banner-warn" role="status">${rows.join('')}</div>`);
      }
    }
    const advisor = window.__gpawayAdvisorNotice?.(key);
    if (advisor) alerts.push(advisor);
    if (analysis.conflicts.length) {
      const details = analysis.conflicts.map(c => {
        const hitStr = c.hits.map(h => `${h.days.map(dayLabel).join('/')} ${planner.formatMinutes(h.overlapStart)}-${planner.formatMinutes(h.overlapEnd)}`).join(text('、',', '));
        return `${esc(c.a.sectionName)} ${text('与','and')} ${esc(c.b.sectionName)}${text('（',' (')}${esc(hitStr)}${text('）',')')}`;
      }).join(text('；',' · '));
      const count = analysis.conflicts.length;
      const summary = text(`检测到 <strong>${count} 处时间冲突</strong>：`,
        `<strong>${count} schedule ${count === 1 ? 'conflict' : 'conflicts'}</strong> · `);
      alerts.push(`<p class="kw-banner kw-banner-err" role="alert">${summary}${details}</p>`);
    }
    alertsEl.innerHTML = alerts.join('');

    // 3. 周课表网格
    renderTimetableGrid(root.querySelector('#cal-grid-card'), termCode, events);
    renderPrintSheet(currentTermMeta?.termLabel || termCode, events, sections,
      pending.map(id => data.US?.records?.[id]?.courseCode || id));
  }

  // 只补空字段。课表更新时，其他时段的教室和日期不能挪到新时段上。
  function fillSchedule(sec, extra) {
    const planner = window.GPAwayTermPlanner;
    const useCredits = sec.creditsPending && !extra.creditsPending &&
      !planner.creditRange(extra) && planner.validCredits(extra.credits);
    const hasTime = sec.meetings.some(m => !m.isTbd);
    const meetings = (hasTime ? sec.meetings : extra.meetings).map(m => {
      const same = hasTime ? extra.meetings.filter(old => !old.isTbd && old.startMin === m.startMin &&
        old.endMin === m.endMin && String(old.days) === String(m.days)) : [];
      const match = same.length === 1 ? same[0] : null;
      return {
        ...m, room: m.room || match?.room || '', method: m.method || match?.method || '',
        startDate: m.startDate || (!sec.startDate && match?.startDate) || '',
        endDate: m.endDate || (!sec.endDate && match?.endDate) || ''
      };
    });
    return {
      ...extra, ...sec, sectionId: extra.sectionId, location: sec.location || extra.location,
      credits: useCredits ? extra.credits : sec.credits, maxCredits: null,
      creditsPending: sec.creditsPending && !useCredits,
      faculty: sec.faculty.length ? sec.faculty : extra.faculty,
      startDate: sec.startDate || extra.startDate, endDate: sec.endDate || extra.endDate,
      meetings: meetings.length ? meetings : sec.meetings
    };
  }

  // 旧版成绩表只有「2027 Spring」一类学季。校区与暑期分段必须由唯一匹配的原班级确定。
  function pluginTermCode(data, item, code, sectionNumber) {
    const planner = window.GPAwayTermPlanner;
    const explicit = planner.canonicalTerm(item.termCode) || planner.termCodeFromLabel(item.term);
    if (explicit) return explicit;
    const meta = planner.parseTermMeta('', item.term);
    if (!meta) return '';
    const matches = new Set();
    for (const bucket of Object.values(data?.termPlans || {})) {
      const saved = planner.parseTermMeta(bucket.termCode);
      if (saved?.year !== meta.year || saved.seasonCn !== meta.seasonCn) continue;
      const plan = planner.getActivePlan(data, bucket.termCode);
      if (plan?.sections.some(s => s.courseCode === code && s.sectionNumber === sectionNumber)) {
        matches.add(planner.canonicalTerm(bucket.termCode));
      }
    }
    return matches.size === 1 ? [...matches][0] : '';
  }

  // 优先使用页面和原班级的确切课时。学季没有校区时，须查齐该学季的所有校区和分段。
  function selectMatch(candidates, source) {
    if (source.sectionNumber) {
      const exact = candidates.filter(s => s.sectionNumber === source.sectionNumber);
      return exact.length === 1 ? exact[0] : null;
    }
    // 已知教师和已读出的时段只用于本机消歧。目录缺失相应字段时保留候选，不能据此排除。
    const names = list => list.some(name => /^(?:t\.?b\.?[ad]\.?|staff|unknown|unassigned|to be (?:announced|assigned|determined)|待定|未定|未公布)$/i.test(name.trim()))
      ? '' : list.map(name => name.trim().replace(/\s+/g, ' ').toLowerCase()).sort().join('|');
    const faculty = names(source.faculty);
    const known = source.meetings.filter(m => !m.isTbd);
    const matches = candidates.filter(s => {
      const other = names(s.faculty);
      if (faculty && other && faculty !== other) return false;
      return !s.meetings.length || s.meetings.some(m => m.isTbd) || known.every(m => s.meetings.some(other =>
        m.startMin === other.startMin && m.endMin === other.endMin && String(m.days) === String(other.days)));
    });
    return matches.length === 1 && matches[0].sectionNumber ? matches[0] : null;
  }

  function resolvedSchedule(row) {
    const {source, match} = row;
    if (!match) return null;
    const sec = row.original || window.GPAwayTermPlanner.sanitizeSection({
      ...source, sectionId:match.sectionId, termCode:match.termCode, termLabel:match.termLabel,
      sectionNumber:match.sectionNumber, sectionName:match.sectionName, title:match.title || row.item?.title || source.courseCode
    });
    return sec && fillSchedule(sec, match);
  }

  // 请求只含公开课程字段。一次导入共享学期列表、并发上限和取消信号。
  function startLookup(owner, tasks, background) {
    const planner = window.GPAwayTermPlanner;
    const controller = new AbortController();
    const job = {owner, keyId:owner.keyId, controller, tasks, busy:true};
    const signal = controller.signal;
    let remaining = background ? 8 : 32;
    let terms;
    async function read(params) {
      if (signal.aborted || owner !== window.__gpawayActiveAccount || owner.keyId !== job.keyId ||
          remaining-- <= 0) throw Error('cancelled');
      const response = await fetch('/api/keanwise-catalog?' + params, {cache:'no-store', signal});
      if (!response.ok) throw Error('catalog unavailable');
      const result = await response.json();
      if (signal.aborted || !result.ok || result.stale) throw Error('incomplete catalog');
      return result;
    }
    async function lookup(row) {
      const {source, meta} = row;
      const [subject, number] = source.courseCode.split(' ');
      let codes = [planner.canonicalTerm(source.termCode)];
      if (!codes[0]) {
        terms ||= read('mode=meta');
        const list = (await terms).terms;
        if (!Array.isArray(list)) throw Error('missing terms');
        codes = [...new Set(list.map(t => planner.canonicalTerm(t.code)).filter(code => {
          const candidate = planner.parseTermMeta(code);
          return candidate && candidate.year === meta.year && candidate.seasonCn === meta.seasonCn;
        }))];
        if (!codes.length) return;
      }
      const found = [];
      for (const term of codes) {
        const params = new URLSearchParams({mode:'search', term, subject, courseNumber:number, page:'1', pageSize:'100'});
        if (source.sectionNumber) params.set('sectionNumber', source.sectionNumber);
        else params.set('keyword', source.courseCode);
        let pages = 1;
        for (let page = 1; page <= pages; page++) {
          params.set('page', String(page));
          const result = await read(params);
          const count = Number(result.totalPages ?? 1);
          if (!Array.isArray(result.sections) || (result.page && Number(result.page) !== page) ||
              (result.term && planner.canonicalTerm(result.term) !== term) ||
              !Number.isInteger(count) || count < 0 || (!count && result.sections.length) ||
              (page > 1 && count !== pages)) throw Error('incomplete catalog');
          if (count > 3) {
            // courseNumber 只做站内筛选。大科目再用完整课号缩小上游查询，截断时不能认定唯一。
            if (params.has('keyword')) throw Error('incomplete catalog');
            params.set('keyword', source.courseCode);
            page = 0;
            continue;
          }
          pages = count;
          for (const raw of result.sections) {
            const candidate = planner.sanitizeSection(raw);
            if (candidate?.courseCode === source.courseCode && planner.canonicalTerm(candidate.termCode) === term) {
              found.push(candidate);
            }
          }
        }
      }
      row.match = selectMatch(found, source);
      if (source.sectionNumber && source.termCode && !row.match) row.failed = true;
      // 匹配失败或需要人工确认时才保留班级列表，不能把同课的其他班号当作指定班级。
      if (!row.match || row.picker) {
        row.choices = found.filter(s => s.sectionNumber && (!source.sectionNumber || s.sectionNumber === source.sectionNumber));
      }
    }
    const queue = tasks.slice();
    async function worker() {
      while (queue.length) {
        const row = queue.shift();
        try { await lookup(row); }
        catch { row.failed = true; }
        row.done = true;
      }
    }
    const timeout = setTimeout(() => controller.abort(), 30000);
    job.work = Promise.all(Array.from({length: Math.min(background ? 2 : 3, queue.length)}, worker))
      .finally(() => clearTimeout(timeout));
    return job;
  }

  // 用户只确认教学班，不逐条选择上课时段。同一教学班的全部课次由目录共同写入。
  function openSectionPicker(target) {
    if (!target) return;
    const {owner,data,termCode,missing,source} = target;
    const planner = window.GPAwayTermPlanner;
    const bridge = window.GPAwayPlannerBridge;
    const current = () => owner === window.__gpawayActiveAccount && data === bridge.getData() &&
      termCode === ui.selectedTerm && !ui.pendingOwner && !document.getElementById('calendar-page')?.hidden;
    if (!current()) return;
    ui.picker?.close();
    const dialog = document.createElement('dialog');
    dialog.className = 'kw-dialog cal-section-picker';
    dialog.setAttribute('aria-labelledby','cal-picker-title');
    const title = missing?.title || source.courseCode;
    const label = source && !source.termCode ? text('核对校区','Check campus') : planner.catalogTermLabel(termCode);
    dialog.innerHTML = `<header class="dialog-head">
      <div><p class="kicker" data-i18n-skip>${esc(label)} · ${esc(title)}</p>
        <h2 id="cal-picker-title">${text('选择班级','Select section')}</h2></div>
      <button type="button" class="close" aria-label="${text('关闭','Close')}">×</button>
      </header><div class="dialog-body">
      ${missing ? `<form class="cal-code-form">
        <label class="kw-field"><span>${text('课号或完整班号','Course or section code')}</span>
          <input maxlength="48" placeholder="MATH*2400*W03" required autofocus autocomplete="off" spellcheck="false"></label>
        <button class="button primary" type="submit">${text('查询班级','Find sections')}</button></form>` : ''}
      <p class="kw-muted" role="status"></p><div class="cal-choice-list"></div></div>`;
    let job;
    const close = () => {
      job?.controller.abort();
      if (ui.picker?.close === close) ui.picker = null;
      if (dialog.open) dialog.close();
      dialog.remove();
    };
    ui.picker = {current,close};
    dialog.querySelector('.close').onclick = close;
    dialog.addEventListener('close', close, {once:true});
    const input = dialog.querySelector('input');
    const status = dialog.querySelector('[role=status]');
    const list = dialog.querySelector('.cal-choice-list');
    async function search() {
      job?.controller.abort();
      list.replaceChildren();
      const ref = source || planner.courseReference(input.value);
      if (!ref) {
        status.textContent = text('请输入有效课号，例如 MATH*2400 或 MATH*2400*W03。','Enter a course or section such as MATH*2400 or MATH*2400*W03.');
        input.focus();
        return;
      }
      let choices = target.choices;
      if (!choices?.length) {
        const row = {picker:true,source:source || planner.pluginScheduleHint({...ref,termCode}),meta:planner.parseTermMeta(termCode)};
        if (!row.source) return;
        status.textContent = text('正在查询班级…','Looking up sections…');
        const request = job = startLookup(owner,[row],false);
        await request.work;
        if (request !== job || !dialog.open || !current()) return;
        if (row.failed) {
          status.textContent = text('暂未读到班级，请重试。','Could not load sections. Please try again.');
          return;
        }
        choices = row.choices;
      }
      status.textContent = choices?.length ? '' : text('本学期未查到匹配的班级。','No matching section in this term.');
      for (const section of choices || []) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cal-section-choice';
        button.setAttribute('data-i18n-skip','');
        const name = section.courseCode.replace(' ','*') + '*' + section.sectionNumber;
        const detail = [source && !source.termCode ? planner.catalogTermLabel(section.termCode) : '',
          section.faculty.join(', ') || section.title].filter(Boolean).join(' · ');
        button.innerHTML = `<strong>${esc(name)}</strong><span>${esc(detail)}</span>`;
        button.onclick = () => {
          if (!current()) return close();
          close();
          const range = planner.creditRange(section);
          const credits = source?.credits;
          const confirmed = planner.validCredits(credits) && !source.creditsPending &&
            (!range || (credits >= range.min && credits <= range.max));
          window.GPAwayKeanwiseCatalog.chooseSection(confirmed ? {...section,credits,maxCredits:null,creditsPending:false} : section,missing);
        };
        list.appendChild(button);
      }
    }
    if (input) {
      input.form.onsubmit = e => { e.preventDefault(); search(); };
      input.oninput = () => {
        job?.controller.abort();
        job = null;
        status.textContent = '';
        list.replaceChildren();
      };
    }
    document.getElementById('calendar-page').appendChild(dialog);
    dialog.showModal();
    if (source) search();
  }

  let recovery = {};
  async function preparePluginItems(items, owner) {
    const planner = window.GPAwayTermPlanner;
    recovery.controller?.abort();
    recovery = {};
    ui.pendingOwner = owner;
    ui.finished = new Promise(resolve => { ui.finish = resolve; });
    onDataChanged();
    const data = window.__gpawayReadCoreData?.();
    const tasks = [];
    for (const item of items) {
      if (item.system !== 'US' || item.state === 'dropped') continue;
      const active = ['IN_PROGRESS','REGISTERED_NOT_STARTED'].includes(item.state) && (!item.grade || item.grade === '-');
      const code = planner.normalizeCourseCode(item.code);
      const sectionNumber = String(item.section || '').trim().toUpperCase();
      const termCode = pluginTermCode(data, item, code, sectionNumber);
      const meta = planner.parseTermMeta('', item.term);
      if (!meta || !planner.courseMetadata(code)) continue;
      if (termCode && sectionNumber) {
        const sectionName = code.replace(' ', '*') + '*' + sectionNumber;
        const sec = planner.sanitizeSection({
          sectionId: termCode + ':' + sectionName, termCode, termLabel:planner.catalogTermLabel(termCode),
          sectionName, sectionNumber, courseCode:code, title:item.title || item.name || code,
          credits:item.credits, faculty:item.faculty, meetings:item.meetings,
          startDate:item.startDate, endDate:item.endDate
        });
        if (!sec) continue;
        const old = data && planner.getActivePlan(data, termCode)?.sections.find(s => planner.sameSection(s, sec));
        item.schedule = old ? fillSchedule(sec, old) : sec;
        const gaps = planner.scheduleGaps(item.schedule);
        if (!gaps.time && !gaps.dates) continue;
      } else if (active) {
        item.scheduleLookup = planner.pluginScheduleHint({...item,courseCode:code,sectionNumber,termCode});
        if (!item.scheduleLookup) continue;
      } else continue;
      tasks.push({item, active, original:item.schedule, source:item.schedule || item.scheduleLookup, meta});
    }
    // 插件桥最多等待 15 秒，云端保存另有 9 秒预算。到点只交回登记回执，保留正在运行的查询。
    const job = ui.importJob = startLookup(owner, tasks.sort((a,b) => Number(b.active)-Number(a.active)), false);
    let timer;
    try {
      await Promise.race([job.work, new Promise(resolve => { timer = setTimeout(resolve, 3500); })]);
    } finally { clearTimeout(timer); }
    if (owner !== window.__gpawayActiveAccount || job !== ui.importJob) return;
    for (const row of tasks) {
      if (!row.done) {
        row.continue = row.active;
        // 尚未取得本班的学分范围，不能抢先填入培养方案里的默认学分。
        if (row.active && row.original?.creditsPending) row.item.creditsPending = true;
        continue;
      }
      if (row.failed) row.item.lookupFailed = true;
      if (!row.match) continue;
      if (planner.creditRange(row.match)) row.item.creditsPending = true;
      row.item.schedule = resolvedSchedule(row);
    }
    // 优先采用源页面、原班级或本期目录给出的确切值。仅当缺少明确范围时才回退到固定课程学分。
    for (const item of items) {
      const sec = item.schedule;
      if (!sec?.creditsPending || item.creditsPending) continue;
      const known = window.__gpawayCatalogLookup?.(sec.courseCode);
      if (!data?.kwCourseMeta?.[sec.courseCode] && planner.validCredits(known?.credits)) {
        sec.credits = known.credits;
        delete sec.creditsPending;
      }
    }
  }

  function pendingSchedules(data) {
    const planner = window.GPAwayTermPlanner;
    const tasks = [];
    for (const [key, ids] of Object.entries(data.registrations || {})) {
      const meta = planner.parseTermMeta(planner.registeredTermCode(key, data.enrollmentYear));
      if (!meta || !Array.isArray(ids)) continue;
      const sections = planner.scheduledFor(data, key).flatMap(p => p.sections);
      for (const id of ids) {
        const rec = data.US?.records?.[id];
        if (rec?.syncTerm !== key || rec.grade || rec.status === 2 || rec.retakes?.length) continue;
        const code = planner.normalizeCourseCode(rec.courseCode || window.__gpawayCatalogLookup?.(id)?.code || id.split('::').at(-1));
        const saved = sections.filter(s => (s.registrationId || s.courseCode) === id || s.courseCode === code);
        if (saved.length) {
          for (const sec of saved) {
            if (!sec.sectionNumber || (sec.registrationId && sec.registrationId !== id) ||
                !planner.pluginRegistration(sec, rec, key)) continue;
            const gaps = planner.scheduleGaps(sec);
            if (gaps.time || gaps.dates) tasks.push({key,id,meta,original:sec,source:sec});
          }
          continue;
        }
        // 老档案中，未开课和候补的状态相同。只自动追补明确在读或带在册标记的登记。
        if (!rec.confirmed || (!rec.scheduleLookup && rec.status !== 1)) continue;
        const source = planner.pluginScheduleHint(rec.scheduleLookup || {
          courseCode:code, credits:planner.scheduledCredits(data,code,key)
        });
        if (!source || source.courseCode !== code || (source.termCode && planner.resolveTermKey(data,source.termCode) !== key) ||
            planner.matchingRegistrations(data,key,code).length > 1) continue;
        tasks.push({key,id,meta,source});
      }
    }
    return tasks;
  }

  // 只写入同一账号、同一份登记快照。课表被编辑、切换账号或再次导入时舍弃迟到的响应。
  async function completeLookup(job) {
    const bridge = window.GPAwayPlannerBridge;
    const planner = window.GPAwayTermPlanner;
    try {
      await job.work;
      if (job !== recovery || job.owner !== window.__gpawayActiveAccount || job.owner.keyId !== job.keyId ||
          job.data !== bridge.getData() || ui.pendingOwner || document.getElementById('app-shell')?.hidden) return;
      const changes = [];
      for (const row of job.tasks) {
        const sec = resolvedSchedule(row);
        if (!sec || planner.resolveTermKey(job.data, sec.termCode) !== row.key) continue;
        if (row.original) {
          if (row.original.startDate === sec.startDate && row.original.endDate === sec.endDate &&
              JSON.stringify(row.original.meetings) === JSON.stringify(sec.meetings) &&
              !(row.original.creditsPending && !sec.creditsPending)) continue;
        }
        changes.push({row,sec});
      }
      if (!changes.length) return;
      // 旧扩展只给学季时，首次查到校区后跟随该学期。用户主动切页或已有其他校区的课表时不跳转。
      const term = window.__gpawayPlanningTerm?.() || ui.selectedTerm;
      const key = planner.resolveTermKey(job.data,term) || term;
      const resolved = new Set(changes.filter(({row}) => !row.source.termCode && row.key === key)
        .map(({sec}) => sec.termCode));
      const targetTermKey = term === job.browse && resolved.size === 1 && !planner.scheduledFor(job.data,key).some(p => p.sections.length)
        ? [...resolved][0] : undefined;
      const saved = bridge.updateData(next => {
        for (const {row,sec} of changes) {
          if (row.original) {
            const plan = planner.getActivePlan(next, row.original.termCode);
            const saved = plan?.sections.find(s => s.sectionId === row.original.sectionId && planner.sameSection(s, row.original));
            if (!saved) continue;
            Object.assign(saved, {meetings:sec.meetings, startDate:sec.startDate,
              endDate:sec.endDate, faculty:sec.faculty, location:sec.location});
            if (saved.creditsPending && !sec.creditsPending && planner.validCredits(sec.credits)) {
              saved.credits = sec.credits;
              delete saved.creditsPending;
              planner.recordTermCredits(next,{id:row.id},row.key,sec.credits);
            }
          } else {
            const known = window.__gpawayCatalogLookup?.(sec.courseCode);
            planner.registerSection(next, {...sec,pluginRegistered:true}, {course:{...known,id:row.id,system:'US'}});
          }
        }
      }, {targetTermKey});
      if (saved === false) {
        for (const {row} of changes) row.failed = true;
      } else {
        job.data = bridge.getData();
      }
    } finally {
      job.busy = false;
      if (job === recovery) onDataChanged();
    }
  }

  function recoverPending(reason) {
    const bridge = window.GPAwayPlannerBridge;
    const owner = window.__gpawayActiveAccount;
    const keyId = owner?.keyId;
    if (owner !== recovery.owner || keyId !== recovery.keyId) {
      recovery.controller?.abort();
      recovery = {owner, keyId};
    }
    if (!keyId || !bridge?.updateData || !window.GPAwayTermPlanner || ui.pendingOwner || recovery.busy ||
        window.navigator?.onLine === false || document.getElementById('app-shell')?.hidden) return;
    const now = Date.now();
    if (reason !== 'retry' && now < (reason === 'online' ? recovery.nextOnline : recovery.nextOpen)) return;
    const data = bridge.getData();
    const tasks = pendingSchedules(data);
    if (!tasks.length) return;
    const selected = window.GPAwayTermPlanner.resolveTermKey(data,ui.selectedTerm);
    tasks.sort((a,b) => Number(b.key === selected) - Number(a.key === selected));
    const job = startLookup(owner, tasks, true);
    Object.assign(job, {data,browse:window.__gpawayPlanningTerm?.() || ui.selectedTerm,
      nextOpen:now+60000, nextOnline:reason === 'online' ? now+30000 : recovery.nextOnline});
    recovery = job;
    if (reason !== 'open') onDataChanged();
    return job.completion = completeLookup(job);
  }
  window.addEventListener?.('online', () => recoverPending('online'));

  function finishSync(owner, accepted = [], data) {
    if (owner !== ui.pendingOwner) return false;
    const job = ui.importJob;
    ui.pendingOwner = ui.importJob = null;
    ui.finish?.();
    ui.finished = ui.finish = null;
    const bridge = window.GPAwayPlannerBridge;
    if (job && data && bridge?.updateData && data === bridge.getData() && owner === window.__gpawayActiveAccount) {
      const rows = job.tasks.filter(row => row.active && accepted.includes(row.item));
      // 按刚刚保存的登记重新取班级。未导入、被用户保留或有成绩的行不能参与补写。
      const pending = pendingSchedules(data);
      const tasks = [];
      for (const row of rows) {
        const saved = pending.find(p => p.source.courseCode === row.source.courseCode && p.meta.year === row.meta.year &&
          p.meta.seasonCn === row.meta.seasonCn && p.source.sectionNumber === row.source.sectionNumber &&
          window.GPAwayTermPlanner.canonicalTerm(p.source.termCode) === window.GPAwayTermPlanner.canonicalTerm(row.source.termCode));
        if (saved) {
          Object.assign(row, saved);
          delete row.item;
          tasks.push(row);
        }
      }
      recovery = Object.assign(job, {tasks, data, browse:window.__gpawayPlanningTerm?.() || ui.selectedTerm,
        nextOpen:Date.now()+60000, busy:tasks.some(row => row.continue)});
      if (job.busy) job.completion = completeLookup(job);
    }
    if (recovery !== job || !job.busy) job?.controller.abort();
    onDataChanged();
    return Boolean(job && job === recovery && job.busy);
  }

  async function waitForSync(owner) {
    if (ui.pendingOwner === owner) await ui.finished;
    if (recovery.owner === owner && recovery.busy) await recovery.completion;
  }

  /**
   * 当共享数据在其他页面发生变化时，如果当前正展示日历页则立即刷新。
   */
  function onDataChanged() {
    const page = document.getElementById('calendar-page');
    if (page && !page.hidden) render(false);
  }

  window.GPAwayCalendarPlanner = {
    render,
    termDisplayLabels,
    preparePluginItems,
    finishSync,
    waitForSync,
    reset() {
      ui.picker?.close();
      ui.linkTargets = [];
      ui.gridObserver?.disconnect();
      ui.gridObserver = null;
      recovery.controller?.abort();
      recovery = {};
      ui.importJob?.controller.abort();
      ui.finish?.();
      ui.importJob = ui.finished = ui.finish = null;
      window.GPAwayCalendarSubscription?.reset();
      ui.pendingOwner = null;
      const details = document.getElementById('cal-meeting-detail');
      if (details?.open) details.close();
      document.getElementById('cal-print-sheet')?.remove();
      details?.querySelector('.dialog-body')?.replaceChildren();
      ui.selectedTerm = '';
      for (const id of ['cal-toolbar','cal-alerts','cal-grid-card']) document.getElementById(id)?.replaceChildren();
    },
    selectTerm(code) { ui.selectedTerm = code; },
    onDataChanged
  };
})();
