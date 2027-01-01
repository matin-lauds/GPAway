(() => {
  'use strict';

  const FINAL_GRADE_RE = /^(?:[A-D][+-]?|F|P|NP|S|U|W|AU|CR|NC|I|100(?:\.0+)?|\d{1,2}(?:\.\d+)?)$/;
  const CN_GRADE_RE = /^(?:优(?:秀)?|良(?:好)?|中(?:等)?|不?及格|(?:不|未)?通过|不?合格)$/;
  const SEASON_NAME = { FA: 'Fall', WI: 'Winter', WB: 'Winter', SP: 'Spring', SU: 'Summer' };
  const STATE_PRIORITY = { COMPLETED: 4, IN_PROGRESS: 3, REGISTERED_NOT_STARTED: 2, PLANNED: 1 };

  // 清理文本。
  const clean = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();

  // 只接受专用成绩栏。待公布和空白保留在读状态，无法识别的分数交给用户核对。
  function readMark(value) {
    const mark = clean(value).toUpperCase().replace(/優/g, '优').replace(/過/g, '过').replace(/−/g, '-');
    if (!mark || /^(?:[-—–]+|I|IP|IN PROGRESS|N\/A|PENDING|TBD|待定|未公布|未出分|暂[无無]|暫無)$/.test(mark)) return '';
    return FINAL_GRADE_RE.test(mark) || CN_GRADE_RE.test(mark) ? mark : null;
  }

  // 计算学期顺序。
  function termOrder(termStr) {
    const m = String(termStr || '').match(/\b(20\d{2})\s*(Winter|Spring|Summer|Fall)\b/i);
    if (!m) return 0;
    const rank = { winter: 1, spring: 2, summer: 3, fall: 4 }[m[2].toLowerCase()] || 0;
    return Number(m[1]) * 10 + rank;
  }

  // 从编码读取学期。
  const termCodePattern = /(?:^|[^A-Z0-9])((20\d{2}|\d{2}\/)(FA|WI|WB|SP|SU|S1|S2)(?:WZ|W)?)(?![A-Z0-9])/i;
  const extractTermCode = value => clean(value).match(termCodePattern)?.[1]?.toUpperCase() || '';
  const canonical = code => code.replace(/^(\d{2})\//, '20$1').replace(/WZ$/, 'W').replace('WB', 'WI');
  function termFromCode(s) {
    const m = clean(s).match(termCodePattern);
    if (!m) return '';
    const year = m[2].includes('/') ? '20' + m[2].slice(0, 2) : m[2];
    return year + ' ' + (SEASON_NAME[m[3].toUpperCase()] || 'Summer');
  }

  // 解析教务系统学期。
  function termFromPeopleSoft(text) {
    const t = clean(text);
    const labels = t.match(/(?:20\d{2}|\d{2}\/)(?:FA|WI|WB|SP|SU|S1|S2)(?:WZ|W)?(?![A-Z0-9])|(?:Fall|Spring|Summer|Winter)\s*20\d{2}|20\d{2}\s*(?:Fall|Spring|Summer|Winter|年?\s*[秋冬春夏]季)/gi) || [];
    const terms = new Set(labels.map(label => termFromCode(label) || termFromText(label)));
    return terms.size === 1 ? [...terms][0] : '';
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

  // 保存原始标题中的校区，再把学季转为插件通用的 "2026 Fall"。旧版回执的学季本身没有校区。
  function termCodeFromLabel(value) {
    const label = clean(value);
    const match = label.match(/^(Fall|Winter|Spring|Summer)\s+(20\d{2})(?:\s*[-–—,·]?\s*(Wenzhou))?$/i);
    if (!match) return '';
    const season = {fall:'FA', winter:'WI', spring:'SP', summer:'SU'}[match[1].toLowerCase()];
    return match[2] + season + (match[3] ? 'W' : '');
  }

  // 从标题提取课程编号。
  function codeFromTitle(text) {
    const codes = clean(text).toUpperCase().matchAll(/\b([A-Z]{2,10})[\s*-]*(\d{4}[A-Z]?)\b/g);
    for (const [,subject,number] of codes) {
      if (!/^(?:FALL|SPRING|SUMMER|WINTER|TERM|YEAR)$/.test(subject)) return subject + ' ' + number;
    }
    return '';
  }

  // 解析日期区间。
  function parseDateRange(text) {
    const t = clean(text).replace(/年|月/g, '/').replace(/日/g, '');
    const ymd = t.match(/(20\d{2})[\/.-](\d{1,2})[\/.-](\d{1,2})\s*(?:[-–—~至]|to)\s*(20\d{2})[\/.-](\d{1,2})[\/.-](\d{1,2})/i);
    const m = ymd || t.match(/(\d{1,2})\/(\d{1,2})\/(20\d{2})\s*(?:[-–—~至]|to)\s*(\d{1,2})\/(\d{1,2})\/(20\d{2})/i);
    if (!m) return null;
    function date(offset) {
      const [a,b,c] = m.slice(offset,offset+3).map(Number);
      const [year,month,day] = ymd ? [a,b,c] : [c,a,b];
      const value = new Date(year, month-1, day);
      return value.getFullYear() === year && value.getMonth() === month-1 && value.getDate() === day ? value : null;
    }
    const start = date(1), end = date(4);
    if (!start || !end || end < start) return null;
    end.setHours(23,59,59,999);
    return { start, end };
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

  const dateText = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');

  // 同一学期内，晚开课班级以校区当地的开课日为准。
  function classifyRegistered(range, termStr, now = new Date(), calibratedTerm = null, termCode = '') {
    if (range && termCode && (!calibratedTerm?.ord || termOrder(termStr) === calibratedTerm.ord)) {
      const timeZone = /WZ?$/.test(termCode) ? 'Asia/Shanghai' : 'America/New_York';
      const today = new Intl.DateTimeFormat('sv-SE',{timeZone}).format(now);
      return dateText(range.start) > today ? 'REGISTERED_NOT_STARTED' : 'IN_PROGRESS';
    }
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

  const placeholder = /^(?:t\.?\s*b\.?\s*[ad]\.?|staff|unassigned|unknown|to be (?:announced|assigned|determined)|待定|未定|未公布)$/i;
  function mergeFaculty(values) {
    const all = [...new Set(values.filter(Boolean))];
    const assigned = all.filter(name => !placeholder.test(name));
    return assigned.length ? assigned : all.slice(0,1);
  }

  // 添加课程（保留班级 section、学期码、时间与教师等扩展元数据，供日历自动排课）。
  function addCourse(found, code, term, grade, state, fromTimeline = false, title = '', extra = null) {
    if (!code) return;
    const normState = grade ? 'COMPLETED' : (state || 'IN_PROGRESS');
    const key = (term || '') + '|' + code;
    const prev = found.get(key);
    // 同一门课的退班或候补卡片不能为已注册班级提供时间、教师或班号。
    if (prev && !grade) {
      if (state === 'dropped' || (state === 'PLANNED' && prev.state !== 'PLANNED')) return;
      if (prev.state === 'dropped' && (fromTimeline || !extra?.section && !title)) return;
    }
    const replaceSection = prev && (prev.state === 'dropped' ||
      (prev.state === 'PLANNED' && normState !== 'PLANNED') ||
      (grade && prev.section && extra?.section && prev.section !== extra.section) ||
      (grade && prev.termCode && extra?.termCode && canonical(prev.termCode) !== canonical(extra.termCode)));
    /** 合并班级与上课时间等元数据。 */
    const mergeExtra = target => {
      if (!extra || typeof extra !== 'object') return;
      if (extra.section && !target.section) target.section = extra.section;
      if (extra.termCode && !target.termCode) target.termCode = extra.termCode;
      if (extra.startDate && !target.startDate) target.startDate = extra.startDate;
      if (extra.endDate && !target.endDate) target.endDate = extra.endDate;
      if (extra.notStarted && target.state !== 'COMPLETED') target.notStarted = true;
      if (fromTimeline) target.source = 'timeline';
      if (extra.faculty?.length) target.faculty = mergeFaculty([...(target.faculty || []),...extra.faculty]);
      if (extra.meetings?.length) {
        const times = target.meetings ||= [];
        for (const mt of extra.meetings) {
          if (!times.some(other => String(other.days) === String(mt.days) &&
              other.startMin === mt.startMin && other.endMin === mt.endMin)) times.push(mt);
        }
      }
      if (!Number.isFinite(target.credits)) {
        if (Number.isFinite(extra.credits)) {
          target.credits = extra.credits;
          delete target.creditsPending;
        } else if (extra.creditsPending) target.creditsPending = true;
      }
    };
    if (!prev || replaceSection) {
      const entry = { code, term: term || '', grade: grade || '', state: normState };
      if (title) entry.title = title;
      mergeExtra(entry);
      found.set(key, entry);
      return;
    }
    if (title && !prev.title) prev.title = title;
    if ((!prev.section || !extra?.section || prev.section === extra.section) &&
        (!prev.termCode || !extra?.termCode || canonical(prev.termCode) === canonical(extra.termCode))) mergeExtra(prev);
    if (!prev.grade && grade) {
      prev.grade = grade;
      prev.state = 'COMPLETED';
      delete prev.notStarted;
      return;
    }
    if (fromTimeline) return;
    if (!prev.grade && normState) {
      const prevPri = STATE_PRIORITY[prev.state] || 0;
      const nextPri = STATE_PRIORITY[normState] || 0;
      if (prev.notStarted && nextPri < STATE_PRIORITY.COMPLETED) prev.state = 'REGISTERED_NOT_STARTED';
      else if (nextPri > prevPri) prev.state = normState;
      if (prev.state === 'COMPLETED') delete prev.notStarted;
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
    const upper = clean(text).toUpperCase().replace(/\b\d+(?:\.\d+)?\s*(?:CREDITS?\b|[学學]分)/g,' ');
    if (!upper) return '';
    if (courseCode) {
      const parts = clean(courseCode).toUpperCase().split(/\s+/);
      if (parts.length >= 2) {
        const re = new RegExp(`\\b${parts[0]}[\\s*\\/-]+${parts[1]}[\\s*\\/-]+([A-Z0-9]{1,8})\\b`);
        const hit = upper.match(re);
        if (hit && !SECTION_STOPWORDS.has(hit[1]) && /\d/.test(hit[1])) return hit[1];
      }
    }
    const m = !courseCode && upper.match(/\b[A-Z]{2,10}[\s*\/-]+\d{4}[A-Z]?[\s*\/-]+([A-Z0-9]{1,8})\b/);
    if (m && !SECTION_STOPWORDS.has(m[1]) && /\d/.test(m[1])) return m[1];
    const secLabel = upper.match(/(?:\bSECTION|\bSEC\.?|班[级級号號])\s*[:#-]?\s*([A-Z0-9]{1,8})\b/);
    if (secLabel && !SECTION_STOPWORDS.has(secLabel[1]) && /\d/.test(secLabel[1])) return secLabel[1];
    return '';
  }

  // 教务课表同时使用 T/Th、MWF、完整星期名和「週二、四」一类缩写。
  function parseMeetings(text) {
    const meetings = [];
    const dayMap = {
      sun:0, sunday:0, su:0, mon:1, monday:1, m:1, tue:2, tues:2, tuesday:2, t:2, tu:2,
      wed:3, wednesday:3, w:3, thu:4, thur:4, thurs:4, thursday:4, th:4, r:4,
      fri:5, friday:5, f:5, sat:6, saturday:6, sa:6
    };
    const day = Object.keys(dayMap).sort((a,b) => b.length-a.length).join('|');
    const english = '\\b(?:' + day + ')(?:[\\s,\\/]*(?:' + day + ')){0,6}';
    const chinese = '(?:星期|周|週|禮拜|礼拜)[一二三四五六日天](?:[\\s,、\\/]+(?:星期|周|週|禮拜|礼拜)?[一二三四五六日天]){0,6}';
    const clock = '(?:上午|下午|晚上)?\\s*\\d{1,2}:\\d{2}(?:\\s*(?:AM|PM)\\b)?';
    const range = new RegExp('(' + english + '|' + chinese + ')\\s+(' + clock + ')\\s*(?:[-–—~至]|to)\\s*(' + clock + ')','gi');
    function minutes(input) {
      const m = input.trim().match(/^(上午|下午|晚上)?\s*(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
      if (!m || m[1] && m[4]) return null;
      const hour = Number(m[2]), minute = Number(m[3]);
      const marker = m[1] ? (m[1] === '上午' ? 'AM' : 'PM') : m[4]?.toUpperCase();
      if (minute > 59 || (marker ? hour < 1 || hour > 12 : hour > 23)) return null;
      return (marker ? hour%12 + (marker === 'PM' ? 12 : 0) : hour)*60 + minute;
    }
    for (const [,label,start,end] of clean(text).matchAll(range)) {
      const cn = label.match(/[一二三四五六日天]/g);
      const numbers = cn ? cn.map(v => '日一二三四五六'.indexOf(v === '天' ? '日' : v))
        : label.toLowerCase().match(new RegExp(day,'g')).map(tok => dayMap[tok]);
      const days = [...new Set(numbers)].sort((a,b)=>a-b);
      // 只标一端的 AM/PM 有歧义，保留为待核对，不猜上课时间。
      if (/AM|PM/i.test(start) !== /AM|PM/i.test(end)) continue;
      const startMin = minutes(start);
      const endMin = minutes(end.trim().replace(/^(\d{1,2}):/, (raw,h) =>
        /^(下午|晚上)/.test(start.trim()) && Number(h) <= 12 ? '下午' + raw : raw));
      if (startMin === null || endMin === null || endMin <= startMin) continue;
      if (meetings.some(m => m.startMin === startMin && m.endMin === endMin && String(m.days) === String(days))) continue;
      meetings.push({days, daysDisplay:label.trim(), startMin, endMin, startTime:start.trim().toUpperCase(),
        endTime:end.trim().toUpperCase(), room:'', isOnline:/online|线上|線上/i.test(text), isTbd:false});
    }
    return meetings;
  }

  // 优先使用该课程列表上的学期。页面有多个汇总且没有明确学期时不猜。
  function scheduleContext(card) {
    const holderId = card.closest('[id^="plan-list"]')?.id || '';
    const own = extractTermCode(holderId);
    if (own) return {term:termFromCode(own), termCode:own};
    const label = document.querySelector('#schedule-activeterm-text, [id*="activeterm" i], .schedule-term-title')?.textContent;
    const term = termFromText(label) || termFromCode(label);
    const credits = document.querySelectorAll('span[id$="-enrolled-credits-ceus"], span[id$="-planned-credits-ceus"]');
    const options = new Set(Array.from(credits, span=>extractTermCode(span.id)).filter(c=>c && (!term || termFromCode(c) === term)));
    const termCode = extractTermCode(label) || termCodeFromLabel(label) || (options.size === 1 ? [...options][0] : '');
    return {term:term || termFromCode(termCode), termCode};
  }

  // A unit range isn't an enrollment. Only carry a single explicit credit value.
  function courseCredits(text) {
    const fields = [...clean(text).matchAll(/\b(\d+(?:\.\d+)?)\s*(?:(?:[-–—~～至到]|to)\s*(\d+(?:\.\d+)?)\s*)?(?:Credits?\b|[学學]分)/gi)];
    const values = new Set(fields.filter(m => !m[2]).map(m => Number(m[1])));
    const credits = values.size === 1 ? [...values][0] : undefined;
    return {credits,creditsPending:fields.length > 0 && credits == null};
  }

  // 提取班号、教师、学分以及明确的上课时间。
  function extractScheduleMeta(card, courseCode = '', termCode = '') {
    const titleEl = card.querySelector('.schedule-listitem-header-title');
    const titleText = clean(titleEl ? titleEl.textContent : '');
    const cardText = clean(card.innerText || card.textContent);
    const labels = [...card.querySelectorAll('[aria-label], [title]')].flatMap(el =>
      ['aria-label','title'].map(key => clean(el.getAttribute(key))).filter(Boolean));
    const secEl = card.querySelector('[id*="section-name" i], [id*="section-number" i], [class*="section-number" i], a[id*="section" i]');
    const secText = clean(secEl?.textContent).toUpperCase();
    const section = sectionFromTitle(titleText, courseCode)
      || (/^[A-Z]{0,5}\d{1,3}[A-Z]?$/.test(secText) ? secText : sectionFromTitle(secText, courseCode))
      || sectionFromTitle(cardText, courseCode) || labels.map(t=>sectionFromTitle(t,courseCode)).find(Boolean) || '';
    const faculty = [];
    const remember = raw => {
      const name = clean(raw).replace(/^(?:instructors?|faculty|任[课課]教[师師]|授[课課]教[师師]|教[师師])\s*[:：]?\s*/i, '');
      if (name && name.length <= 80 && !/^(?:office hours|contact|email|details|information)\b|@|\d{1,2}:\d{2}/i.test(name)) faculty.push(name);
    };
    const links = card.querySelectorAll('a.instructor-details, [data-bind*="FacultyName" i]');
    const fields = links.length ? links : card.querySelectorAll('[data-bind*="Faculty" i], .schedule-listitem-instructor, [id*="instructor" i]');
    for (const el of fields) remember(el.textContent);
    if (!faculty.some(name=>!placeholder.test(name))) {
      for (const label of labels) if (/^(?:instructors?|faculty|任[课課]教[师師])\s*[:：]/i.test(label)) remember(label);
    }
    const {credits,creditsPending} = courseCredits(cardText);
    const times = [cardText, ...labels.filter(t=>/\d:\d/.test(t))];
    for (const el of card.querySelectorAll('[data-bind*="MeetingsDisplay"], [data-bind*="MeetingTimes"], .meeting-info')) {
      times.push(clean(el.textContent));
    }
    const meetings = parseMeetings([...new Set(times)].join(' · '));
    const range = parseDateRange(cardText);
    return { section, termCode, faculty:mergeFaculty(faculty), meetings, credits, creditsPending,
      startDate: range ? dateText(range.start) : '', endDate: range ? dateText(range.end) : '' };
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
  const notStartedLabel = /\bnot\s*start(?:ed)?\b|未[开開][课課]|尚未[开開]始/i;
  function cardStatus(card, label, termStr, termCode, now, calibratedTerm) {
    if (/^(?:dropped|withdrawn|cancel|(?:已)?(?:退[课課選选]|撤[课課]|取消))/i.test(label)) return 'dropped';
    if (/^(?:waitlist|planned|not registered|候[补補]|[计計][划劃]|未[注註][册冊])/i.test(label)) return 'PLANNED';
    if (notStartedLabel.test(label)) return 'REGISTERED_NOT_STARTED';
    if (/^(?:completed|已完成|已修[毕畢])/i.test(label)) return 'COMPLETED';
    if (/^(?:registered|enrolled|in progress|已[注註][册冊]|已[选選]|在[读讀修]|修[读讀]中)/i.test(label)) {
      const range = parseDateRange(card.innerText || card.textContent);
      return classifyRegistered(range, termStr, now, calibratedTerm, termCode);
    }

    const classes = [];
    card.querySelectorAll('[class*="schedule-listitem-"]').forEach(el => {
      String(el.className || '').split(/\s+/).forEach(c => {
        const m = c.match(/^schedule-listitem-([a-z]+?)section(banner)?$/i);
        if (m) classes.push(m[1].toLowerCase());
      });
    });
    if (classes.some(c => /drop|withdraw|cancel/.test(c))) return 'dropped';
    if (classes.some(c => /waitlist|planned|notregistered/.test(c))) return 'PLANNED';
    if (classes.some(c => /^(registered|enrolled|taken|inprogress)$/.test(c))) {
      const range = parseDateRange(card.innerText || card.textContent);
      return classifyRegistered(range, termStr, now, calibratedTerm, termCode);
    }
    return 'unknown';
  }

  // 读取课程表。
  function readSchedule(found, now = new Date(), calibratedTerm = null) {
    const cards = document.querySelectorAll('li.schedule-listitem');
    const withdrawals = [];
    let currentTerm = '';
    cards.forEach(card => {
      const {term,termCode} = scheduleContext(card);
      const label = readBannerLabel(card);
      const status = cardStatus(card, label, term, termCode, now, calibratedTerm);
      const notStarted = status === 'REGISTERED_NOT_STARTED' && notStartedLabel.test(label);
      if (status !== 'dropped' && status !== 'IN_PROGRESS' && status !== 'REGISTERED_NOT_STARTED' && status !== 'PLANNED' && status !== 'COMPLETED') return;
      const title = card.querySelector('.schedule-listitem-header-title');
      const titleText = clean(title?.textContent);
      // 折叠卡片有时把完整班号放在独立链接或无障碍名称中。只从本卡片取值。
      const link = card.querySelector('[id*="section-name" i], a[id*="section" i]');
      const full = clean(card.innerText || card.textContent).match(/\b[A-Z]{2,10}\s*\*\s*\d{4}[A-Z]?\s*\*\s*[A-Z0-9]{1,16}\b/i);
      const code = codeFromTitle(titleText) || codeFromTitle(link?.textContent) ||
        codeFromTitle(title?.getAttribute('aria-label')) || codeFromTitle(full?.[0]);
      if (!code) {
        if (titleText && term && termCode && ['IN_PROGRESS','REGISTERED_NOT_STARTED'].includes(status)) {
          const name = titleText.slice(0,160);
          found.set(JSON.stringify([canonical(termCode),name]), {code:'', missingCode:true,
            term,termCode:canonical(termCode),title:name,grade:'',state:status,...(notStarted ? {notStarted} : {})});
        }
        return;
      }
      const meta = extractScheduleMeta(card, code, termCode);
      if (notStarted) meta.notStarted = true;
      meta.section ||= sectionFromTitle(title?.getAttribute('aria-label'),code);
      const cleanTitle = clean(titleText).replace(/^[^:：]+[:：]\s*/, '');
      if (status === 'dropped' && termCode && meta.section) {
        withdrawals.push({code, term, termCode, section:meta.section, grade:'', state:status});
      }
      addCourse(found, code, term, '', status, false, cleanTitle, meta);
      if (status === 'IN_PROGRESS' && term && !currentTerm) currentTerm = term;
    });
    // 同一学季可以有不同校区或暑期分段。另列明确退掉的旧班，供用户独立勾选。
    for (const row of withdrawals) {
      const active = found.get(row.term + '|' + row.code);
      if (!active?.termCode || !active.section || !['REGISTERED_NOT_STARTED','IN_PROGRESS'].includes(active.state)) continue;
      if (canonical(row.termCode) !== canonical(active.termCode)) {
        found.set([row.term,row.code,canonical(row.termCode),row.section].join('|'), row);
      }
    }
    return { cards: cards.length, currentTerm };
  }

  // 获取成绩表标题。
  function gradeTableHeaderText(table) {
    const labelledBy = table.getAttribute('aria-labelledby');
    if (labelledBy) {
      const txt = clean(labelledBy.trim().split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' '));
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
  function readGrades(found, now = new Date(), calibratedTerm = null) {
    const tables = document.querySelectorAll('table.student-grade-table, table[id^="student-grade-table"]');
    let rows = 0;
    let skippedCount = 0;
    let currentTerm = '';
    tables.forEach(table => {
      const headers = Array.from(table.querySelectorAll('thead th')).map(th => clean(th.textContent));
      const fgIdx = headers.findIndex(h => /final\s*grade|(?:期末|[总總][评評]|最[终終])成[绩績]/i.test(h));
      const creditIdx = headers.findIndex(h => /^(?:credits?(?:\s+hours?)?|[学學]分)$/i.test(h));
      const headerTxt = gradeTableHeaderText(table);
      const holderId = table.closest('li[id^="Print_"]')?.id;
      const term = termFromText(headerTxt) || termFromCode(headerTxt) || termFromCode(holderId) || termFromCode(table.id);
      // 标题常只有年份和学季，校区及暑期分段来自表格编号。冲突时不要猜用哪一个。
      const codes = [headerTxt,holderId,table.id].map(extractTermCode).filter(Boolean);
      const termCode = !codes.length ? termCodeFromLabel(headerTxt) :
        new Set(codes.map(canonical)).size === 1 && termFromCode(codes[0]) === term ? codes[0] : '';
      const termRange = parseDateRange(headerTxt);
      table.querySelectorAll('tbody tr').forEach(tr => {
        const tds = tr.querySelectorAll('td');
        if (!tds.length) return;
        const nameCell = tr.querySelector('td.student-grades-course-name') || tds[0];
        const nameText = nameCell.querySelector('p')?.textContent || nameCell.textContent;
        const code = codeFromTitle(nameText) || codeFromTitle(nameCell.textContent);
        if (!code) return;
        const section = sectionFromTitle(nameText, code) || sectionFromTitle(nameCell.textContent, code);
        const fgCell = tr.querySelector('td[class*="final" i], td[headers^="FinalGrade" i], td[headers^="CourseFinalGrade" i]') || (fgIdx >= 0 ? tds[fgIdx] : null);
        const grade = readMark(fgCell?.textContent);
        if (grade === null) { skippedCount++; return; }
        const rowRange = parseDateRange(nameCell.textContent) || termRange;
        const state = grade ? 'COMPLETED' : classifyRegistered(rowRange, term, now, calibratedTerm);
        const units = clean(tds[creditIdx]?.textContent);
        const credits = /^\d+(?:\.\d+)?$/.test(units) ? Number(units) : undefined;
        addCourse(found, code, term, grade, state, false, '', { section, credits, termCode });
        rows++;
        if (state === 'IN_PROGRESS' && term && !currentTerm) currentTerm = term;
      });
    });
    return { tables: tables.length, rows, currentTerm, skippedCount };
  }

  // 读取时间线。
  function readTimeline(found, now = new Date(), calibratedTerm = null) {
    const terms = document.querySelectorAll('li.dp-termouter');
    let count = 0;
    let currentTerm = '';
    terms.forEach(li => {
      const heading = li.querySelector('.dp-termheader');
      const anchor = heading?.querySelector('a') || li.querySelector('a[id^="timeline-schedule-term-header-"]') || li.querySelector('a[id]');
      const header = clean(anchor?.textContent || heading?.textContent).replace(/\s*[×✕]\s*$/,'');
      const column = extractTermCode(anchor?.id) || extractTermCode(header) || termCodeFromLabel(header);
      li.querySelectorAll('div.dp-coursebubble').forEach(bubble => {
        const link = bubble.querySelector('.dp-planneditemlink, a[id^="timeline-schedule-listitem-header-"]');
        const source = extractTermCode(link?.id);
        if (source && column && canonical(source) !== canonical(column)) return;
        const termCode = column || source;
        const term = termFromCode(termCode) || termFromText(header);
        const linkText = clean(link?.textContent || link?.getAttribute('aria-label'));
        const code = codeFromTitle(linkText) || codeFromTitle(bubble.textContent);
        if (!code) return;
        const section = sectionFromTitle(linkText, code) || sectionFromTitle(bubble.textContent, code);
        const title = linkText.replace(/^[^:：]+[:：]\s*/, '');
        const courseTitle = title === linkText ? '' : title.slice(0,160);
        const creditsText = bubble.querySelector('.dp-creditstext')?.parentElement?.textContent || bubble.textContent;
        const warningTxt = clean(bubble.querySelector('.dp-warning-bubble')?.textContent);
        // Timeline normally provides only the section. Use any additional times
        // on its own card, never the other course mentioned by a conflict warning.
        const meta = section && !warningTxt ? extractScheduleMeta(bubble,code,termCode) : {};
        const tlExtra = { ...meta, section, termCode, ...courseCredits(creditsText) };
        const add = (grade,state) => addCourse(found,code,term,grade,state,true,courseTitle,tlExtra);

        const gradeDisplay = clean(bubble.querySelector('.dp-gradedisplay, span[id^="display-grade-"]')?.textContent);
        const gradeUpper = gradeDisplay.toUpperCase();
        const isWaitlisted = /waitlist|候[补補]/i.test(warningTxt);
        const checked = /[✓✔]/.test(gradeDisplay);
        const markedPlanned = bubble.classList?.contains('dp-coursebubble-planned') ||
          /^(?:planned|not registered|未[注註][册冊]|[计計][划劃]中)$/i.test(gradeDisplay);

        if (FINAL_GRADE_RE.test(gradeUpper) && gradeUpper !== 'I') {
          add(gradeUpper, 'COMPLETED');
          count++;
          return;
        }
        if (isWaitlisted || (!checked && markedPlanned)) {
          add('', 'PLANNED');
          count++;
          return;
        }
        const isRegistered = checked || bubble.classList?.contains('dp-coursebubble-complete') || Boolean(bubble.querySelector('section.dp-completedcoursetable'));
        if (isRegistered) {
          const state = isFutureTerm(term, now, calibratedTerm) ? 'REGISTERED_NOT_STARTED' : 'IN_PROGRESS';
          add('', state);
          if (state === 'IN_PROGRESS' && term && !currentTerm) currentTerm = term;
          count++;
          return;
        }
        add('', 'PLANNED');
        count++;
      });
    });
    return { terms: terms.length, count, currentTerm };
  }

  // 提取美方注册课程。
  function extractUSRegisteredCourses(now = new Date(), calibratedTerm = null) {
    const found = new Map();
    // Ellucian keeps the last visited Schedule in the DOM behind Timeline.
    // Only read the selected tab, regardless of what was open before it.
    const tab = document.getElementById('schedplan-timeline-tablink');
    const selected = tab?.getAttribute('aria-expanded') === 'true';
    const schedule = selected ? {cards:0} : readSchedule(found, now, calibratedTerm);
    const grades = selected ? {tables:0,skippedCount:0} : readGrades(found, now, calibratedTerm);
    const timeline = tab && !selected ? {terms:0} : readTimeline(found, now, calibratedTerm);
    const recognized = schedule.cards > 0 || grades.tables > 0 || timeline.terms > 0;
    // 缺少学期的记录不能默认落在用户正在查看的学期。
    const courses = Array.from(found.values()).filter(row => row.term);
    const currentTerm = (calibratedTerm && calibratedTerm.label) || schedule.currentTerm || grades.currentTerm || timeline.currentTerm || '';
    const counts = {
      completed: courses.filter(c => c.state === 'COMPLETED').length,
      inProgress: courses.filter(c => c.state === 'IN_PROGRESS').length,
      notStarted: courses.filter(c => c.state === 'REGISTERED_NOT_STARTED').length,
      planned: courses.filter(c => c.state === 'PLANNED').length
    };
    return {
      mode: 'US',
      skippedCount: grades.skippedCount + found.size - courses.length,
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

  // Only the Chinese-side guide lists six-digit PE codes. Keep unrelated IDs out of the course list.
  function chinaCode(text) {
    const value = clean(text);
    return value.match(/^(3210(?:0[1-9]|1[0-35-9]|20))(?=$|\s|[-–—:])/i)?.[1] || codeFromTitle(value);
  }

  // 解析课程标题。
  function parsePsCourseHeader(raw) {
    const txt = clean(raw);
    const m = txt.match(/^([A-Z]{2,5})\s*(\d{4}[A-Z]?)\s*[-–—:]\s*(.+)$/i);
    if (m) return { code: m[1].toUpperCase() + ' ' + m[2].toUpperCase(), title: clean(m[3]) };
    const code = chinaCode(txt);
    return { code, title: txt };
  }

  // 提取中方课程。
  function extractChinaCourses(now = new Date(), calibratedTerm = null) {
    const docs = getPeopleSoftDocs();
    const found = new Map();
    let recognized = false;
    let isCccReport = false;
    const detectedTerm = termFromPeopleSoft(docs.map(doc => doc.body?.innerText || '').join(' '));
    let skippedCount = 0;

    for (const doc of docs) {
      const bodyText = clean(doc.body?.innerText || '');
      const pageTerm = termFromPeopleSoft(bodyText) || detectedTerm;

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
          if (/drop|withdraw|cancel|退[课課選选]|已取消/i.test(statusTxt)) { addCourse(found,code,pageTerm,'','dropped',false,title); return }

          let grade = '';
          const recvTable = idx !== '' ? doc.getElementById('SSR_DUMMY_RECVW$scroll$' + idx) : card.querySelector('table[id^="SSR_DUMMY_RECVW$scroll$"]');
          if (recvTable) {
            const cells = recvTable.querySelectorAll('tr[id^="trSSR_DUMMY_RECVW$"] td.PSLEVEL3GRIDROW');
            if (cells.length >= 4) {
              grade = readMark(cells[3].textContent);
              if (grade === null) { skippedCount++; return; }
            }
          }

          const datesEl = idx !== '' ? doc.getElementById('MTG_DATES$' + idx) : card.querySelector('[id^="MTG_DATES$"]');
          const range = parseDateRange(datesEl?.textContent || '');
          const term = pageTerm;

          let state = 'IN_PROGRESS';
          if (grade) {
            state = 'COMPLETED';
          } else if (/wait|plan|候[补補]|[计計][划劃]/i.test(statusTxt)) {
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
          const code = chinaCode(rawCode);
          if (!code) return;

          const title = clean(doc.getElementById('CRSE_DESCR$' + idx)?.textContent || '');
          const whenTxt = clean(doc.getElementById('CRSE_WHEN$' + idx)?.textContent || '');
          const term = termFromPeopleSoft(whenTxt);
          const rawGrade = clean(doc.getElementById('SAA_ACRSE_AVLVW_CRSE_GRADE_OFF$' + idx)?.textContent || '').toUpperCase();
          const grade = readMark(rawGrade);
          if (grade === null) { skippedCount++; return; }

          const statDiv = doc.getElementById('win0divCRSE_STAT$' + idx);
          const statImg = statDiv?.querySelector('img');
          const statHint = ((statImg?.getAttribute('alt') || '') + ' ' + (statImg?.getAttribute('src') || '') + ' ' + clean(statDiv?.textContent)).toLowerCase();

          let state = '';
          if (!grade && /(?:\bnot[ _]+taken\b|\buntaken\b|未修[读讀]?)/.test(statHint)) return;
          if (grade || /(?:^|\s)taken\b|credit_taken|已完成|已修[毕畢]/.test(statHint)) {
            state = 'COMPLETED';
          } else if (/in\s*progress|course_enrolled|在修|已[注註][册冊]/.test(statHint)) {
            state = classifyRegistered(null, term, now, calibratedTerm);
          } else if (/planned|course_planned|[计計][划劃]/.test(statHint)) {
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
          const codeCell = cells.find(c => chinaCode(c));
          const code = chinaCode(codeCell || '');
          if (!code) return;
          const title = cells[1] && !chinaCode(cells[1]) ? cells[1] : '';
          const rowTerms = new Set(cells.map(termFromPeopleSoft).filter(Boolean));
          const term = rowTerms.size === 1 ? [...rowTerms][0]
            : !rowTerms.size && tr.id?.startsWith('trTERM_CLASSES$') ? pageTerm : '';
          const gradeCell = tr.querySelector('[id*="CRSE_GRADE_OFF" i]');
          const g = clean(gradeCell?.textContent || '').toUpperCase();
          const grade = readMark(g);
          if (grade === null) { skippedCount++; return; }
          const statusImg = tr.querySelector('img[alt]');
          const alt = (statusImg?.getAttribute('alt') || '').toLowerCase();
          const state = grade ? 'COMPLETED' : /drop|withdraw|cancel|退[课課選选]/.test(alt) ? 'dropped'
            : /plan|wait|[计計][划劃]|候[补補]/.test(alt) ? 'PLANNED' : classifyRegistered(null, term, now, calibratedTerm);
          addCourse(found, code, term, grade, state, false, title);
        });
      }
    }

    const courses = Array.from(found.values()).filter(row => row.term);
    const currentTerm = (calibratedTerm && calibratedTerm.label) || detectedTerm || '';
    const counts = {
      completed: courses.filter(c => c.state === 'COMPLETED').length,
      inProgress: courses.filter(c => c.state === 'IN_PROGRESS').length,
      notStarted: courses.filter(c => c.state === 'REGISTERED_NOT_STARTED').length,
      planned: courses.filter(c => c.state === 'PLANNED').length
    };
    return {
      mode: 'CHINA',
      skippedCount: skippedCount + found.size - courses.length,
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
          !/^(?:kean-ss\.colleague\.elluciancloud\.com|(?:[a-z0-9-]+\.)*kean\.edu|ps\.wku\.edu\.cn)$/i.test(location.hostname)) return;
      if (msg && msg.type === 'KEANWISE_EXTRACT') {
        try {
          const isWkuChina = /(?:^|\.)wku\.edu\.cn$/i.test(location.hostname);
          const calibratedTerm = msg.calibratedTerm || null;
          const data = isWkuChina
            ? extractChinaCourses(new Date(), calibratedTerm)
            : extractUSRegisteredCourses(new Date(), calibratedTerm);
          sendResponse({ ok: true, data });
        } catch (err) {
          sendResponse({ ok: false, error: String(err?.message || err) });
        }
        return true;
      }
    });
  }
})();
