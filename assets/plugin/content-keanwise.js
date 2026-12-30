(() => {
  'use strict';

  const FINAL_GRADE_RE = /^(A-|A|B\+|B-|B|C\+|C-|C|D\+|D-|D|F|P|NP|S|U|W|AU|CR|NC|IP|I)$/;
  const CN_GRADE_RE = /^(A-|A|B\+|B-|B|C\+|C-|C|D\+|D-|D|F|P|NP|S|U|W|CR|NC|优|良|中|及格|不及格|通过|不通过|合格|不合格|\d{1,3}(\.\d{1,2})?)$/;
  const SEASON_NAME = { FA: 'Fall', WI: 'Winter', WB: 'Winter', SP: 'Spring', SU: 'Summer' };
  const STATE_PRIORITY = { COMPLETED: 4, IN_PROGRESS: 3, REGISTERED_NOT_STARTED: 2, PLANNED: 1 };

  // 清理文本。
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

  // 计算学期顺序。
  function termOrder(termStr) {
    const m = String(termStr || '').match(/\b(20\d{2})\s*(Winter|Spring|Summer|Fall)\b/i);
    if (!m) return 0;
    const rank = { winter: 1, spring: 2, summer: 3, fall: 4 }[m[2].toLowerCase()] || 0;
    return Number(m[1]) * 10 + rank;
  }

  // 从编码读取学期。
  function termFromCode(s) {
    const m = String(s || '').match(/(20\d{2})(FA|WI|WB|SP|SU)/i);
    return m ? m[1] + ' ' + SEASON_NAME[m[2].toUpperCase()] : '';
  }

  // 解析教务系统学期。
  function termFromPeopleSoft(text) {
    const t = clean(text);
    const m = t.match(/\b(\d{2})\/(FA|WI|WB|SP|SU)WZ\b/i);
    if (m) return '20' + m[1] + ' ' + SEASON_NAME[m[2].toUpperCase()];
    return termFromText(t);
  }

  // 从文本识别学期。
  function termFromText(text) {
    const t = clean(text);
    let m = t.match(/\b(Fall|Spring|Summer|Winter)\s*(20\d{2})\b/i);
    if (m) return m[2] + ' ' + m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    m = t.match(/\b(20\d{2})\s*(Fall|Spring|Summer|Winter)\b/i);
    if (m) return m[1] + ' ' + m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase();
    m = t.match(/(20\d{2})\s*年?\s*(秋季|冬季|春季|夏季)/);
    if (m) {
      const map = { '秋季': 'Fall', '冬季': 'Winter', '春季': 'Spring', '夏季': 'Summer' };
      return m[1] + ' ' + map[m[2]];
    }
    return '';
  }

  // 从标题提取课程编号。
  function codeFromTitle(text) {
    const m = clean(text).toUpperCase().match(/\b([A-Z]{2,5})[\s*-]?(\d{4}[A-Z]?)\b/);
    return m ? m[1] + ' ' + m[2] : '';
  }

  // 解析日期区间。
  function parseDateRange(text) {
    let m = clean(text).match(/(\d{1,2})\/(\d{1,2})\/(20\d{2})\s*(?:-|to|–|—)\s*(\d{1,2})\/(\d{1,2})\/(20\d{2})/i);
    if (m) {
      const start = new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]), 0, 0, 0, 0);
      const end = new Date(Number(m[6]), Number(m[4]) - 1, Number(m[5]), 23, 59, 59, 999);
      if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) return { start, end };
    }
    m = clean(text).match(/(20\d{2})\/(\d{1,2})\/(\d{1,2})\s*(?:-|to|–|—)\s*(20\d{2})\/(\d{1,2})\/(\d{1,2})/i);
    if (m) {
      const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
      const end = new Date(Number(m[4]), Number(m[5]) - 1, Number(m[6]), 23, 59, 59, 999);
      if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) return { start, end };
    }
    return null;
  }

  // 判断是否为未来学期。
  function isFutureTerm(termStr, now = new Date(), calibratedTerm = null) {
    if (calibratedTerm && calibratedTerm.ord) {
      const ord = termOrder(termStr);
      if (ord) return ord > calibratedTerm.ord;
    }
    const m = String(termStr || '').match(/\b(20\d{2})\s*(Fall|Spring|Summer|Winter)\b/i);
    if (!m) return false;
    const yr = Number(m[1]);
    const s = m[2].toLowerCase();
    const approxStart = s === 'winter'
      ? new Date(yr, 0, 1)
      : s === 'spring'
        ? new Date(yr, 1, 1)
        : s === 'summer'
          ? new Date(yr, 5, 1)
          : new Date(yr, 7, 15);
    return now < approxStart;
  }

  // 分类已注册课程。
  function classifyRegistered(range, termStr, now = new Date(), calibratedTerm = null) {
    if (calibratedTerm && calibratedTerm.ord) {
      const ord = termOrder(termStr);
      if (ord) return ord > calibratedTerm.ord ? 'REGISTERED_NOT_STARTED' : 'IN_PROGRESS';
    }
    if (range) {
      if (now < range.start) return 'REGISTERED_NOT_STARTED';
      return 'IN_PROGRESS';
    }
    return isFutureTerm(termStr, now, calibratedTerm) ? 'REGISTERED_NOT_STARTED' : 'IN_PROGRESS';
  }

  // 添加课程（保留班级 section、学期码、时间与教师等扩展元数据，供日历自动排课）。
  function addCourse(found, code, term, grade, state, fromTimeline = false, title = '', extra = null) {
    if (!code) return;
    const normState = grade ? 'COMPLETED' : (state || 'IN_PROGRESS');
    const key = (term || '') + '|' + code;
    const prev = found.get(key);
    /** 合并班级与上课时间等元数据。 */
    const mergeExtra = target => {
      if (!extra || typeof extra !== 'object') return;
      if (extra.section && !target.section) target.section = extra.section;
      if (extra.termCode && !target.termCode) target.termCode = extra.termCode;
      if (extra.faculty?.length && !target.faculty?.length) target.faculty = extra.faculty;
      if (extra.meetings?.length && !target.meetings?.length) target.meetings = extra.meetings;
      if (Number.isFinite(extra.credits) && !Number.isFinite(target.credits)) target.credits = extra.credits;
    };
    if (!prev) {
      const entry = { code, term: term || '', grade: grade || '', state: normState };
      if (title) entry.title = title;
      mergeExtra(entry);
      found.set(key, entry);
      return;
    }
    if (title && !prev.title) prev.title = title;
    mergeExtra(prev);
    if (!prev.grade && grade) {
      prev.grade = grade;
      prev.state = 'COMPLETED';
      return;
    }
    if (fromTimeline) return;
    if (!prev.grade && normState) {
      const prevPri = STATE_PRIORITY[prev.state] || 0;
      const nextPri = STATE_PRIORITY[normState] || 0;
      if (nextPri > prevPri) prev.state = normState;
    }
  }

  const SECTION_STOPWORDS = new Set([
    'CREDITS', 'CREDIT', 'FALL', 'SPRING', 'WINTER', 'SUMMER', 'WENZHOU', 'UNION',
    'ONLINE', 'LECTURE', 'LAB', 'REGISTERED', 'PLANNED', 'WAITLIST', 'DROPPED',
    'COMPLETED', 'TERM', 'YEAR', 'COURSE', 'SECTION', 'STATUS', 'GRADE', 'FINAL'
  ]);

  /**
   * 从 KeanWISE 标题或卡片文本中提取班级编号（Section，如 W01、W03、01、ON01、WHS1）。
   * @param {string} text 文本内容
   * @param {string} [courseCode] 已知课程编号（如 "MATH 2415"）
   * @returns {string}
   */
  function sectionFromTitle(text, courseCode = '') {
    const upper = clean(text).toUpperCase();
    if (!upper) return '';
    if (courseCode) {
      const parts = clean(courseCode).toUpperCase().split(/\s+/);
      if (parts.length >= 2) {
        const re = new RegExp(`\\b${parts[0]}[\\s*\\/-]+${parts[1]}[\\s*\\/-]+([A-Z0-9]{1,8})\\b`);
        const hit = upper.match(re);
        if (hit && !SECTION_STOPWORDS.has(hit[1]) && /\d/.test(hit[1])) return hit[1];
      }
    }
    const m = upper.match(/\b[A-Z]{2,6}[\s*\/-]+\d{4}[A-Z]?[\s*\/-]+([A-Z0-9]{1,8})\b/);
    if (m && !SECTION_STOPWORDS.has(m[1]) && /\d/.test(m[1])) return m[1];
    const secLabel = upper.match(/\b(?:SECTION|SEC\.?)\s*[:#-]?\s*([A-Z0-9]{1,8})\b/);
    if (secLabel && !SECTION_STOPWORDS.has(secLabel[1]) && /\d/.test(secLabel[1])) return secLabel[1];
    return '';
  }

  /**
   * 从 KeanWISE 课表卡片提取班级号、原始学期码、教师、学分与上课时间。
   * @param {Element} card 课表卡片节点
   * @param {string} [courseCode] 已知课程编号
   * @returns {object}
   */
  function extractScheduleMeta(card, courseCode = '') {
    const titleEl = card.querySelector('.schedule-listitem-header-title');
    const titleText = clean(titleEl ? titleEl.textContent : '');
    const cardText = clean(card.textContent);
    const secEl = card.querySelector('[id*="section-name" i], [id*="section-number" i], [class*="section-number" i], a[id*="section" i]');
    const section = sectionFromTitle(titleText, courseCode)
      || sectionFromTitle(secEl ? secEl.textContent : '', courseCode)
      || sectionFromTitle(cardText, courseCode);
    const holder = card.closest('[id^="plan-list"]');
    const holderId = holder ? holder.id : '';
    const creditSpan = document.querySelector('span[id$="-enrolled-credits-ceus"], span[id$="-planned-credits-ceus"]');
    const termSource = holderId || (creditSpan ? creditSpan.id : '');
    const termCodeMatch = termSource.match(/(20\d{2}(?:FA|SP|SU|WI|WB)W?|\d{2}\/[A-Z0-9]{2,4})/i);
    const termCode = termCodeMatch ? termCodeMatch[1].toUpperCase() : '';
    const faculty = [];
    card.querySelectorAll('[data-bind*="Faculty" i], .schedule-listitem-instructor, [id*="instructor" i]').forEach(el => {
      const name = clean(el.textContent).replace(/^(instructor|faculty)\s*[:：]?\s*/i, '');
      if (name && name.length <= 60 && !faculty.includes(name)) faculty.push(name);
    });
    const crMatch = clean(card.textContent).match(/\b(\d+(?:\.\d+)?)\s*Credits?\b/i);
    const credits = crMatch ? parseFloat(crMatch[1]) : undefined;
    const meetings = [];
    const dayMap = {
      sun: 0, sunday: 0, su: 0, mon: 1, monday: 1, m: 1, tue: 2, tues: 2, tuesday: 2, t: 2, tu: 2,
      wed: 3, wednesday: 3, w: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, th: 4, r: 4,
      fri: 5, friday: 5, f: 5, sat: 6, saturday: 6, sa: 6
    };
    const toMin = str => {
      const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
      if (!m) return null;
      let h = parseInt(m[1], 10);
      const mi = parseInt(m[2], 10);
      const mer = m[3].toUpperCase();
      if (mer === 'PM' && h < 12) h += 12;
      if (mer === 'AM' && h === 12) h = 0;
      return h * 60 + mi;
    };
    const text = clean(card.textContent);
    const mtRe = /\b((?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun|M|T|W|Th|Tu|F|Sa|Su)(?:\s*[,\/]\s*(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun|M|T|W|Th|Tu|F|Sa|Su))*)\s+(\d{1,2}:\d{2}\s*(?:AM|PM))\s*[-–]\s*(\d{1,2}:\d{2}\s*(?:AM|PM))/gi;
    let m;
    while ((m = mtRe.exec(text)) !== null) {
      const days = [...new Set(m[1].split(/\s*[,\/]\s*/).map(tok => dayMap[tok.toLowerCase()]).filter(n => Number.isInteger(n)))].sort((a, b) => a - b);
      const startMin = toMin(m[2]);
      const endMin = toMin(m[3]);
      if (days.length && startMin !== null && endMin !== null && endMin > startMin) {
        meetings.push({
          days, daysDisplay: m[1].trim(), startMin, endMin,
          startTime: m[2].trim().toUpperCase(), endTime: m[3].trim().toUpperCase(),
          room: '', isOnline: /online/i.test(text), isTbd: false
        });
      }
    }
    return { section, termCode, faculty, meetings, credits };
  }

  /* ========================================================================
     1. US KeanWISE (Ellucian Colleague Self-Service)
     ======================================================================== */
  // 读取横幅标签。
  function readBannerLabel(card) {
    const direct = card.querySelector('span[id^="status-banner-"]');
    if (direct && clean(direct.textContent)) return clean(direct.textContent);
    const banner = card.querySelector('div[data-bind*="courseBannerStyle"] span.esg-icon__label, [class*="sectionbanner"] span.esg-icon__label');
    if (banner && clean(banner.textContent)) return clean(banner.textContent);
    return '';
  }

  // 识别卡片状态。
  function cardStatus(card, termStr, now = new Date(), calibratedTerm = null) {
    const label = readBannerLabel(card);
    if (/^(dropped|withdrawn|cancel)/i.test(label)) return 'dropped';
    if (/registered\s*,\s*but\s*not\s*started/i.test(label) || /not\s*started/i.test(label)) {
      return classifyRegistered(null, termStr, now, calibratedTerm) === 'IN_PROGRESS' && calibratedTerm?.ord
        ? 'IN_PROGRESS'
        : 'REGISTERED_NOT_STARTED';
    }
    if (/^completed/i.test(label)) return 'COMPLETED';
    if (/^(registered|enrolled|in progress)/i.test(label)) {
      const range = parseDateRange(card.textContent);
      return classifyRegistered(range, termStr, now, calibratedTerm);
    }
    if (/^(waitlist|planned|not registered)/i.test(label)) return 'PLANNED';

    const classes = [];
    card.querySelectorAll('[class*="schedule-listitem-"]').forEach(el => {
      String(el.className || '').split(/\s+/).forEach(c => {
        const m = c.match(/^schedule-listitem-([a-z]+?)section(banner)?$/i);
        if (m) classes.push(m[1].toLowerCase());
      });
    });
    if (classes.some(c => /drop|withdraw|cancel/.test(c))) return 'dropped';
    if (classes.some(c => /registered|enrolled|taken|inprogress/.test(c))) {
      const range = parseDateRange(card.textContent);
      return classifyRegistered(range, termStr, now, calibratedTerm);
    }
    if (classes.some(c => /waitlist|planned|notregistered/.test(c))) return 'PLANNED';
    return 'unknown';
  }

  // 确定课表学期。
  function scheduleTermFor(card) {
    const holder = card.closest('[id^="plan-list"]');
    const t = holder ? termFromCode(holder.id) : '';
    if (t) return t;
    const creditSpan = document.querySelector('span[id$="-enrolled-credits-ceus"], span[id$="-planned-credits-ceus"]');
    if (creditSpan) {
      const ct = termFromCode(creditSpan.id);
      if (ct) return ct;
    }
    const label = document.querySelector('#schedule-activeterm-text, [id*="activeterm" i], .schedule-term-title');
    return label ? termFromText(label.textContent) : '';
  }

  // 读取课程表。
  function readSchedule(found, now = new Date(), rules = null, calibratedTerm = null) {
    const cards = document.querySelectorAll(rules?.scheduleCardSelector || 'li.schedule-listitem');
    let currentTerm = '';
    cards.forEach(card => {
      const term = scheduleTermFor(card);
      const status = cardStatus(card, term, now, calibratedTerm);
      if (status !== 'dropped' && status !== 'IN_PROGRESS' && status !== 'REGISTERED_NOT_STARTED' && status !== 'PLANNED' && status !== 'COMPLETED') return;
      const title = card.querySelector('.schedule-listitem-header-title');
      const titleText = title ? title.textContent : '';
      const code = codeFromTitle(titleText);
      if (!code) return;
      const meta = extractScheduleMeta(card, code);
      const cleanTitle = clean(titleText).replace(/^[^:：]+[:：]\s*/, '');
      addCourse(found, code, term, '', status, false, cleanTitle, meta);
      if (status === 'IN_PROGRESS' && term && !currentTerm) currentTerm = term;
    });
    return { cards: cards.length, currentTerm };
  }

  // 获取成绩表标题。
  function gradeTableHeaderText(table) {
    const labelledBy = table.getAttribute('aria-labelledby');
    if (labelledBy) {
      const txt = clean(document.getElementById(labelledBy)?.textContent);
      if (txt) return txt;
    }
    const li = table.closest('li[id^="Print_"]');
    if (li) {
      const titleSpan = li.querySelector('.esg-collapsible-group__title-text span, button.esg-collapsible-group__toggle');
      if (titleSpan && clean(titleSpan.textContent)) return clean(titleSpan.textContent);
      return clean(li.id.replace(/^Print_/, ''));
    }
    const cap = table.querySelector('caption');
    if (cap && clean(cap.textContent)) return clean(cap.textContent);
    return '';
  }

  // 读取成绩。
  function readGrades(found, now = new Date(), rules = null, calibratedTerm = null) {
    const tables = document.querySelectorAll(rules?.gradeTableSelector || 'table.student-grade-table, table[id^="student-grade-table"]');
    let rows = 0;
    let currentTerm = '';
    tables.forEach(table => {
      const headers = Array.from(table.querySelectorAll('thead th')).map(th => clean(th.textContent));
      const fgIdx = headers.findIndex(h => /final\s*grade/i.test(h));
      const headerTxt = gradeTableHeaderText(table);
      const term = termFromText(headerTxt);
      const termRange = parseDateRange(headerTxt);
      table.querySelectorAll('tbody tr').forEach(tr => {
        const tds = tr.querySelectorAll('td');
        if (!tds.length) return;
        const nameCell = tr.querySelector('td.student-grades-course-name') || tds[0];
        const nameText = nameCell.querySelector('p')?.textContent || nameCell.textContent;
        const code = codeFromTitle(nameText) || codeFromTitle(nameCell.textContent);
        if (!code) return;
        const section = sectionFromTitle(nameText, code)
          || sectionFromTitle(nameCell.textContent, code)
          || sectionFromTitle(tr.textContent, code);
        const fgCell = tr.querySelector('td[class*="final" i], td[headers^="FinalGrade" i], td[headers^="CourseFinalGrade" i]') || (fgIdx >= 0 ? tds[fgIdx] : null);
        const g = clean(fgCell?.textContent).toUpperCase();
        const grade = FINAL_GRADE_RE.test(g) && g !== 'IP' && g !== 'I' ? g : '';
        const rowRange = parseDateRange(nameCell.textContent) || termRange;
        const state = grade ? 'COMPLETED' : classifyRegistered(rowRange, term, now, calibratedTerm);
        addCourse(found, code, term, grade, state, false, '', section ? { section } : null);
        rows++;
        if (state === 'IN_PROGRESS' && term && !currentTerm) currentTerm = term;
      });
    });
    return { tables: tables.length, rows, currentTerm };
  }

  // 读取时间线。
  function readTimeline(found, now = new Date(), rules = null, calibratedTerm = null) {
    const terms = document.querySelectorAll(rules?.timelineTermSelector || 'li.dp-termouter');
    let count = 0;
    let currentTerm = '';
    terms.forEach(li => {
      const anchor = li.querySelector('a[id]');
      const term = termFromCode(anchor ? anchor.id : '') || termFromText(li.querySelector('.dp-termheader')?.textContent);
      li.querySelectorAll(rules?.timelineBubbleSelector || 'div.dp-coursebubble').forEach(bubble => {
        const link = bubble.querySelector('.dp-planneditemlink, a[id^="timeline-schedule-listitem-header-"]');
        const linkText = link ? link.textContent : '';
        const code = codeFromTitle(linkText) || codeFromTitle(bubble.textContent);
        if (!code) return;
        const section = sectionFromTitle(linkText, code) || sectionFromTitle(bubble.textContent, code);
        const tlExtra = section ? { section } : null;

        const gradeDisplay = clean(bubble.querySelector('.dp-gradedisplay, span[id^="display-grade-"]')?.textContent);
        const gradeUpper = gradeDisplay.toUpperCase();
        const warningTxt = clean(bubble.querySelector('.dp-warning-bubble')?.textContent);
        const isWaitlisted = /waitlist/i.test(warningTxt);

        if (FINAL_GRADE_RE.test(gradeUpper) && gradeUpper !== 'IP' && gradeUpper !== 'I') {
          addCourse(found, code, term, gradeUpper, 'COMPLETED', true, '', tlExtra);
          count++;
          return;
        }
        if (isWaitlisted) {
          addCourse(found, code, term, '', 'PLANNED', true, '', tlExtra);
          count++;
          return;
        }
        const isRegistered = /[✓✔]/.test(gradeDisplay) || bubble.classList.contains('dp-coursebubble-complete') || Boolean(bubble.querySelector('section.dp-completedcoursetable'));
        if (isRegistered) {
          const state = isFutureTerm(term, now, calibratedTerm) ? 'REGISTERED_NOT_STARTED' : 'IN_PROGRESS';
          addCourse(found, code, term, '', state, true, '', tlExtra);
          if (state === 'IN_PROGRESS' && term && !currentTerm) currentTerm = term;
          count++;
          return;
        }
        addCourse(found, code, term, '', 'PLANNED', true, '', tlExtra);
        count++;
      });
    });
    return { terms: terms.length, count, currentTerm };
  }

  // 提取美方注册课程。
  function extractUSRegisteredCourses(now = new Date(), rules = null, calibratedTerm = null) {
    const found = new Map();
    const schedule = readSchedule(found, now, rules, calibratedTerm);
    const grades = readGrades(found, now, rules, calibratedTerm);
    const timeline = readTimeline(found, now, rules, calibratedTerm);
    const recognized = schedule.cards > 0 || grades.tables > 0 || timeline.terms > 0;
    const courses = Array.from(found.values());
    const currentTerm = (calibratedTerm && calibratedTerm.label) || schedule.currentTerm || grades.currentTerm || timeline.currentTerm || '';
    const counts = {
      completed: courses.filter(c => c.state === 'COMPLETED').length,
      inProgress: courses.filter(c => c.state === 'IN_PROGRESS').length,
      notStarted: courses.filter(c => c.state === 'REGISTERED_NOT_STARTED').length,
      planned: courses.filter(c => c.state === 'PLANNED').length
    };
    return {
      mode: 'US',
      recognized,
      currentTerm,
      counts,
      stats: { schedule, grades, timeline },
      courses
    };
  }

  /* ========================================================================
     2. WKU Chinese Core Curriculum (Oracle PeopleSoft: ps.wku.edu.cn:7777)
     ======================================================================== */
  // 收集教务系统文档。
  function getPeopleSoftDocs() {
    const docs = [document];
    const mainFrame = document.getElementById('ptifrmtgtframe') || document.querySelector('iframe[name="TargetContent"]');
    if (mainFrame) {
      try {
        if (mainFrame.contentDocument) docs.push(mainFrame.contentDocument);
      } catch {}
    }
    document.querySelectorAll('iframe').forEach(fr => {
      try {
        if (fr.contentDocument && !docs.includes(fr.contentDocument)) docs.push(fr.contentDocument);
      } catch {}
    });
    return docs;
  }

  // 解析课程标题。
  function parsePsCourseHeader(raw) {
    const txt = clean(raw);
    const m = txt.match(/^([A-Z]{2,5})\s*(\d{4}[A-Z]?)\s*[-–—:]\s*(.+)$/i);
    if (m) return { code: m[1].toUpperCase() + ' ' + m[2].toUpperCase(), title: clean(m[3]) };
    const code = codeFromTitle(txt);
    return { code, title: txt };
  }

  // 提取中方课程。
  function extractChinaCourses(now = new Date(), _rules = null, calibratedTerm = null) {
    const docs = getPeopleSoftDocs();
    const found = new Map();
    let recognized = false;
    let isCccReport = false;
    let detectedTerm = '';

    for (const doc of docs) {
      const bodyText = clean(doc.body?.innerText || '');
      const pageTerm = termFromPeopleSoft(bodyText);
      if (pageTerm && !detectedTerm) detectedTerm = pageTerm;

      // Parser A: My Class Schedule (div[id^="win0divDERIVED_REGFRM1_DESCR20$"])
      const schedCards = doc.querySelectorAll('div[id^="win0divDERIVED_REGFRM1_DESCR20$"]');
      if (schedCards.length) {
        recognized = true;
        schedCards.forEach(card => {
          const idxMatch = card.id.match(/\$(\d+)$/);
          const idx = idxMatch ? idxMatch[1] : '';
          const headerCell = card.querySelector('td.PAGROUPDIVIDER');
          if (!headerCell) return;
          const { code, title } = parsePsCourseHeader(headerCell.textContent);
          if (!code) return;

          const statusEl = idx !== '' ? doc.getElementById('STATUS$' + idx) : card.querySelector('[id^="STATUS$"]');
          const statusTxt = clean(statusEl?.textContent);
          if (/drop|withdraw|cancel|退课/i.test(statusTxt)) { addCourse(found,code,pageTerm || detectedTerm,'','dropped',false,title); return }

          let grade = '';
          const recvTable = idx !== '' ? doc.getElementById('SSR_DUMMY_RECVW$scroll$' + idx) : card.querySelector('table[id^="SSR_DUMMY_RECVW$scroll$"]');
          if (recvTable) {
            const cells = recvTable.querySelectorAll('tr[id^="trSSR_DUMMY_RECVW$"] td.PSLEVEL3GRIDROW');
            if (cells.length >= 4) {
              const g = clean(cells[3].textContent).toUpperCase();
              if (g && g !== '-' && CN_GRADE_RE.test(g)) grade = g;
            }
          }

          const datesEl = idx !== '' ? doc.getElementById('MTG_DATES$' + idx) : card.querySelector('[id^="MTG_DATES$"]');
          const range = parseDateRange(datesEl?.textContent || '');
          const term = pageTerm || detectedTerm;

          let state = 'IN_PROGRESS';
          if (grade) {
            state = 'COMPLETED';
          } else if (/wait|plan|候补|计划/i.test(statusTxt)) {
            state = 'PLANNED';
          } else {
            state = classifyRegistered(range, term, now, calibratedTerm);
          }
          addCourse(found, code, term, grade, state, false, title);
        });
      }

      // Parser B: View Advisement Report of CCC (tr[id^="trSAA_ACRSE_VW$"])
      const cccRows = doc.querySelectorAll('tr[id^="trSAA_ACRSE_VW$"]');
      if (cccRows.length || /Chinese Curriculum Advisement/i.test(bodyText)) {
        recognized = true;
        isCccReport = true;
        cccRows.forEach(tr => {
          const nameDiv = tr.querySelector('div[id^="win0divCRSE_NAME$"]');
          const idxMatch = nameDiv?.id.match(/\$(\d+)$/);
          if (!idxMatch) return;
          const idx = idxMatch[1];

          const rawCode = clean(nameDiv.textContent);
          const code = codeFromTitle(rawCode);
          if (!code) return;

          const title = clean(doc.getElementById('CRSE_DESCR$' + idx)?.textContent || '');
          const whenTxt = clean(doc.getElementById('CRSE_WHEN$' + idx)?.textContent || '');
          const term = termFromPeopleSoft(whenTxt);
          const rawGrade = clean(doc.getElementById('SAA_ACRSE_AVLVW_CRSE_GRADE_OFF$' + idx)?.textContent || '').toUpperCase();
          const grade = (rawGrade && rawGrade !== '-' && CN_GRADE_RE.test(rawGrade)) ? rawGrade : '';

          const statDiv = doc.getElementById('win0divCRSE_STAT$' + idx);
          const statImg = statDiv?.querySelector('img');
          const statHint = ((statImg?.getAttribute('alt') || '') + ' ' + (statImg?.getAttribute('src') || '') + ' ' + clean(statDiv?.textContent)).toLowerCase();

          let state = '';
          if (grade || /taken|credit_taken/.test(statHint)) {
            state = 'COMPLETED';
          } else if (/in\s*progress|course_enrolled/.test(statHint)) {
            state = classifyRegistered(null, term, now, calibratedTerm);
          } else if (/planned|course_planned/.test(statHint)) {
            state = 'PLANNED';
          }
          if (!state) return; // Ignore untaken catalog options
          addCourse(found, code, term, grade, state, false, title);
        });
      }

      // Parser C: PeopleSoft View My Grades / Course History (tr[id^="trTERM_CLASSES$"], tr[id^="trCRSE_HIST$"])
      const histRows = doc.querySelectorAll('tr[id^="trTERM_CLASSES$"], tr[id^="trCRSE_HIST$"]');
      if (histRows.length) {
        recognized = true;
        histRows.forEach(tr => {
          const cells = Array.from(tr.querySelectorAll('td')).map(td => clean(td.textContent));
          if (cells.length < 3) return;
          const codeCell = cells.find(c => codeFromTitle(c));
          const code = codeFromTitle(codeCell || '');
          if (!code) return;
          const title = cells[1] && !codeFromTitle(cells[1]) ? cells[1] : '';
          const term = termFromPeopleSoft(cells.join(' ')) || pageTerm;
          const gradeCell = tr.querySelector('[id*="CRSE_GRADE_OFF" i]');
          const g = clean(gradeCell?.textContent || '').toUpperCase();
          const grade = (g && g !== '-' && CN_GRADE_RE.test(g)) ? g : '';
          const statusImg = tr.querySelector('img[alt]');
          const alt = (statusImg?.getAttribute('alt') || '').toLowerCase();
          let state = grade ? 'COMPLETED' : (/plan/.test(alt) ? 'PLANNED' : classifyRegistered(null, term, now, calibratedTerm));
          addCourse(found, code, term, grade, state, false, title);
        });
      }
    }

    const courses = Array.from(found.values());
    const currentTerm = (calibratedTerm && calibratedTerm.label) || detectedTerm || '';
    const counts = {
      completed: courses.filter(c => c.state === 'COMPLETED').length,
      inProgress: courses.filter(c => c.state === 'IN_PROGRESS').length,
      notStarted: courses.filter(c => c.state === 'REGISTERED_NOT_STARTED').length,
      planned: courses.filter(c => c.state === 'PLANNED').length
    };
    return {
      mode: 'CHINA',
      recognized,
      isCccReport,
      currentTerm,
      counts,
      stats: { docs: docs.length },
      courses
    };
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    if (globalThis.__gpawayCourseReader) return;
    globalThis.__gpawayCourseReader = true;
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (_sender?.id !== chrome.runtime.id || location.protocol !== 'https:' ||
          !/(?:^|\.)(?:kean\.edu|elluciancloud\.com|wku\.edu\.cn)$/i.test(location.hostname)) return;
      if (msg && msg.type === 'KEANWISE_EXTRACT') {
        try {
          const isWkuChina = /(?:^|\.)wku\.edu\.cn$/i.test(location.hostname);
          const calibratedTerm = msg.calibratedTerm || null;
          const data = isWkuChina
            ? extractChinaCourses(new Date(), msg.rules || null, calibratedTerm)
            : extractUSRegisteredCourses(new Date(), msg.rules || null, calibratedTerm);
          sendResponse({ ok: true, data });
        } catch (err) {
          sendResponse({ ok: false, error: String(err?.message || err) });
        }
        return true;
      }
    });
  }

  if (typeof window !== 'undefined') {
    window.__gpawayExtractUS = extractUSRegisteredCourses;
    window.__gpawayExtractChina = extractChinaCourses;
  }
})();