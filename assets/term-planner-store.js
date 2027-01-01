/**
 * 学期选课计划与日历共享数据引擎（assets/term-planner-store.js）
 * 作为「KeanWISE 课程」「计划课程」「日历」三处视图的唯一数据源，读写用户云端账号状态 data.termPlans，
 * 不另建独立本地存储，保障多端云同步、多方案切换、冲突检测、学分预警、同课替换与日历订阅完全一致。
 */
(function (factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.GPAwayTermPlanner = api;
  }
})(function () {
  'use strict';

  const TERM_CAPS = Object.freeze({ 秋季: 19, 冬季: 4, 春季: 19, 夏季: 7 });
  const CREDIT_LIMIT = TERM_CAPS.秋季;
  const SECTION_CREDIT_LIMIT = 18;
  const TERM_KEY = /^[0-3]-(秋季|冬季|春季|夏季)$/;
  const TERM_CODE = /^(?:20\d{2}|\d{2}\/)(?:FA|SP|WI|WB|SU|S1|S2)(?:WZ|W)?$/;
  const COURSE_CODE = /^[A-Z][A-Z0-9]{0,9} \d{3,4}[A-Z0-9]{0,4}$/;
  const MAX_PLANS = 12;
  const MAX_SECTIONS = 40;

  function validDate(value) {
    const text = String(value || '');
    if (!/^20\d\d-\d\d-\d\d$/.test(text)) return '';
    const ms = Date.parse(text);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === text ? text : '';
  }

  function numeric(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    return Number.isFinite(Number(value)) ? Number(value) : null;
  }

  // 固定学分的目录班级通常返回 MaximumCredits=0。只有真正的区间才需要学生选择。
  function creditRange(section) {
    const min = numeric(section?.credits), max = numeric(section?.maxCredits);
    return min != null && min >= 0 && max > min ? { min, max } : null;
  }

  // 学校有些课只在 units 中列出不同班级的学分区间，不能把首个数字当作已修学分。
  function catalogCreditRange(row) {
    for (const raw of [row?.credit, row?.units]) {
      const range = /(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)/.exec(raw || '');
      if (range) return creditRange({ credits: range[1], maxCredits: range[2] });
    }
    return null;
  }

  function validCredits(credits) {
    return Number.isFinite(credits) && credits >= 0 && credits <= SECTION_CREDIT_LIMIT;
  }

  // 同一学期可能来自旧版插件、Colleague Cloud 或账号备份。保留校区差异。
  function canonicalTerm(value) {
    const raw = String(value || '').trim().toUpperCase();
    if (!TERM_CODE.test(raw)) return '';
    return raw.replace(/^(\d{2})\//, '20$1').replace(/WZ$/, 'W').replace('WB','WI');
  }

  // 旧扩展的 "2026 Fall" 已丢失校区，不能与学校原文 "Fall 2026" 等同。
  function termCodeFromLabel(value) {
    const label = String(value || '').normalize('NFKC').trim();
    const match = label.match(/^(Fall|Winter|Spring|Summer)\s+(20\d{2})(?:\s*[-–—,·]?\s*(Wenzhou))?$/i);
    if (!match) return '';
    const season = {fall:'FA', winter:'WI', spring:'SP', summer:'SU'}[match[1].toLowerCase()];
    return match[2] + season + (match[3] ? 'W' : '');
  }

  function catalogTermLabel(value) {
    const code = canonicalTerm(value);
    if (!code) return '';
    const season = {FA:'Fall',WI:'Winter',SP:'Spring',SU:'Summer',S1:'Summer I',S2:'Summer II'}[code.slice(4,6)];
    return season + ' ' + code.slice(0,4) + (code.endsWith('W') ? ' Wenzhou' : '');
  }

  // 只有在册、未出分、学期明确的无号卡片可暂存。标题从不用于检索目录或计入学分。
  function pendingCourse(row) {
    const termCode = canonicalTerm(row?.termCode);
    const title = typeof row?.title === 'string' ? row.title.trim().slice(0,160) : '';
    if (!termCode || !title || row.code || row.grade ||
        !['REGISTERED_NOT_STARTED','IN_PROGRESS'].includes(row.state)) return null;
    return {termCode,title,state:row.state};
  }

  function registeredTermCode(key, enrollmentYear) {
    if (!TERM_KEY.test(key) || !Number.isInteger(enrollmentYear)) return '';
    const [index, season] = key.split('-');
    const year = enrollmentYear + Number(index) + (season === '秋季' ? 0 : 1);
    return year + ({ 秋季: 'FA', 冬季: 'WI', 春季: 'SP', 夏季: 'SU' })[season] + 'W';
  }

  // Published teaching dates only. Registration and move-in days do not start a term.
  // https://www.wku.edu.cn/zh-hans/academics/cal (2026-27, checked 2027-01-01)
  const wkuTeachingDates = [
    ['2026S2W','2026-08-17','2026-08-28'],
    ['2026FAW','2026-08-31','2026-12-17'],
    ['2027WIW','2027-01-04','2027-01-22'],
    ['2027SPW','2027-02-15','2027-06-02'],
    ['2027S1W','2027-06-07','2027-07-16']
  ];
  function wkuTermKey(data, now = new Date(), initial = false) {
    const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(now);
    // During a break, only new profiles need the most recently started term.
    const term = wkuTeachingDates.findLast(([,first,last])=>first <= today && (today <= last || initial));
    if (!term || today > wkuTeachingDates.at(-1)[2]) return null;
    const mapped = mapToGpawayTermKey(term[0], '', data.enrollmentYear);
    return mapped && Number.isInteger(data.studyYear) && data.studyYear >= 0 && data.studyYear <= 3
      ? data.studyYear + '-' + mapped.split('-')[1] : mapped;
  }

  function followsWkuCalendar(data) {
    if (typeof data.followWkuCalendar === 'boolean') return data.followWkuCalendar;
    // Never assume the Wenzhou calendar for an account with another campus.
    return !Object.values(data.termPlans || {}).some(bucket => {
      const code = canonicalTerm(bucket.termCode);
      return code && !code.endsWith('W') && getActivePlan(data,code)?.sections.length;
    });
  }

  function termBucket(data, code) {
    const terms = data?.termPlans;
    const normalized = canonicalTerm(code);
    if (!terms || !normalized) return null;
    return terms[code] || terms[normalized] || Object.values(terms).find(t => canonicalTerm(t?.termCode) === normalized) || null;
  }

  function resolveTermKey(data, code) {
    const term = canonicalTerm(code);
    if (!term) return null;
    if (Number.isInteger(data?.enrollmentYear)) return mapToGpawayTermKey(term, '', data.enrollmentYear);
    const saved = termBucket(data, code)?.gpawayTermKey;
    return TERM_KEY.test(saved) ? saved : null;
  }

  // A relative registration term does not identify a campus or summer session.
  // Preserve an explicit choice, then a unique saved term. Old Clear Term
  // versions left the semester but removed the sections of graded courses.
  function calendarTermCode(data, key, preferred) {
    if (!TERM_KEY.test(key)) return '';
    const selected = canonicalTerm(preferred);
    if (selected && resolveTermKey(data, selected) === key) return selected;
    const saved = new Set(), active = new Set();
    for (const bucket of Object.values(data.termPlans || {})) {
      const code = canonicalTerm(bucket?.termCode);
      if (!code || resolveTermKey(data, code) !== key) continue;
      saved.add(code);
      if (getActivePlan(data, bucket.termCode)?.sections?.length) active.add(code);
    }
    let completed = false;
    for (const id of data.registrations?.[key] || []) {
      const record = data.US?.records?.[id];
      const code = record?.syncTerm === key && canonicalTerm(record.scheduleLookup?.termCode);
      if (code && resolveTermKey(data, code) === key) active.add(code);
      if (completedAttempt(record, key)) completed = true;
    }
    if (active.size === 1) return [...active][0];
    if (!active.size && completed && saved.size === 1) return [...saved][0];
    return registeredTermCode(key, data.enrollmentYear);
  }

  // 仅解释无法匹配的学期。改变入学年份会移动已有班级对应的注册学期。
  function termResolutionMessage(data, requested) {
    if (requested !== 'next' && !canonicalTerm(requested)) return '无法识别该学期，请重新选择。';
    const year = data?.enrollmentYear;
    if (year != null) {
      if (!canonicalTerm(registeredTermCode('0-秋季', year))) return '无法识别当前档案的入学年份。';
      return `该学期超出档案范围。请选择 ${year} 年秋季至 ${year + 4} 年夏季之间的学期。`;
    }
    if (requested === 'next') return '四年计划内已没有下一个春季或秋季学期。';

    // 仅建议旧空档案通过同步推算。一个学年的导入会按当前年级倒推，多学年则按最早学年推算。
    const hasHistory = [data?.termPlans, data?.kwStarredSections, data?.advisorApprovals,
      data?.kwCourseMeta, data?.US?.records, data?.China?.records].some(rows => Object.keys(rows || {}).length) ||
      Object.values(data?.registrations || {}).some(ids => ids?.length);
    return hasHistory ? '当前档案缺少入学年份，无法匹配该学期。'
      : '缺少入学年份。请在「设置 → 学期设置」选好当前学期，再用插件只同步本学期的 KeanWISE 课程以推算入学年份。';
  }

  /** 学科配色板（浅色/深色模式均通过 CSS 变量与半透明层次呈现，保证同学科同色且高对比可读）。 */
  const SUBJECT_PALETTE = [
    { bg: '#2563eb', soft: 'rgba(37, 99, 235, 0.14)', border: 'rgba(37, 99, 235, 0.45)', text: '#1d4ed8', darkText: '#93c5fd' },
    { bg: '#0d9488', soft: 'rgba(13, 148, 136, 0.14)', border: 'rgba(13, 148, 136, 0.45)', text: '#0f766e', darkText: '#5eead4' },
    { bg: '#d97706', soft: 'rgba(217, 119, 6, 0.14)', border: 'rgba(217, 119, 6, 0.45)', text: '#b45309', darkText: '#fcd34d' },
    { bg: '#7c3aed', soft: 'rgba(124, 58, 237, 0.14)', border: 'rgba(124, 58, 237, 0.45)', text: '#6d28d9', darkText: '#c4b5fd' },
    { bg: '#db2777', soft: 'rgba(219, 39, 119, 0.14)', border: 'rgba(219, 39, 119, 0.45)', text: '#be185d', darkText: '#f9a8d4' },
    { bg: '#059669', soft: 'rgba(5, 150, 105, 0.14)', border: 'rgba(5, 150, 105, 0.45)', text: '#047857', darkText: '#6ee7b7' },
    { bg: '#0284c7', soft: 'rgba(2, 132, 199, 0.14)', border: 'rgba(2, 132, 199, 0.45)', text: '#0369a1', darkText: '#7dd3fc' },
    { bg: '#ea580c', soft: 'rgba(234, 88, 12, 0.14)', border: 'rgba(234, 88, 12, 0.45)', text: '#c2410c', darkText: '#fdba74' },
    { bg: '#4f46e5', soft: 'rgba(79, 70, 229, 0.14)', border: 'rgba(79, 70, 229, 0.45)', text: '#4338ca', darkText: '#a5b4fc' },
    { bg: '#65a30d', soft: 'rgba(101, 163, 13, 0.14)', border: 'rgba(101, 163, 13, 0.45)', text: '#4d7c0f', darkText: '#bef264' },
    { bg: '#c026d3', soft: 'rgba(192, 38, 211, 0.14)', border: 'rgba(192, 38, 211, 0.45)', text: '#a21caf', darkText: '#f0abfc' },
    { bg: '#0891b2', soft: 'rgba(8, 145, 178, 0.14)', border: 'rgba(8, 145, 178, 0.45)', text: '#0e7490', darkText: '#67e8f9' }
  ];

  /**
   * 计算字符串哈希值，为同一学科分配稳定一致的主题颜色。
   * @param {string} subject 学科代码（如 MATH、ECON）
   * @returns {{bg:string, soft:string, border:string, text:string, darkText:string}}
   */
  function getSubjectColor(subject) {
    const code = String(subject || 'OTHER').trim().toUpperCase();
    let hash = 0;
    for (let i = 0; i < code.length; i++) {
      hash = ((hash << 5) - hash + code.charCodeAt(i)) | 0;
    }
    const idx = Math.abs(hash) % SUBJECT_PALETTE.length;
    return SUBJECT_PALETTE[idx];
  }

  const TITLE_SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'nor', 'of', 'on', 'or', 'per', 'the', 'to', 'vs', 'with']);
  const TITLE_KEEP_UPPER = new Set(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'US', 'USA', 'UK', 'WKU', 'WHS', 'AI', 'ML', 'IT', 'CS', 'CPS', 'SQL', 'API', 'UI', 'UX', 'OS', 'CAD', 'BIM', 'GIS', 'CPA', 'CFA', 'MBA', 'ESL', 'ELL', 'GE', 'PE', 'PR', 'HR', 'TV', '3D', '2D', 'HTML', 'CSS', 'DNA', 'RNA']);

  /**
   * 将 KeanWISE 全大写英文课程名转换为自然易读的 Title Case（保留罗马数字与常见缩写）。
   * @param {string} rawTitle 原始英文标题
   * @returns {string} 格式化后的标题
   */
  function toReadableTitle(rawTitle) {
    const raw = String(rawTitle || '').trim();
    if (!raw) return '';
    // 若本身已含中文或并非全大写，直接规范空格后返回
    if (/[\u4e00-\u9fff]/.test(raw) || raw !== raw.toUpperCase()) {
      return raw.replace(/\s+/g, ' ');
    }
    const words = raw.replace(/\s+/g, ' ').split(' ');
    return words.map((word, idx) => {
      return word.split(/([-/&():])/).map(part => {
        if (!part || /^[-/&():]$/.test(part)) return part;
        const upper = part.toUpperCase();
        if (TITLE_KEEP_UPPER.has(upper)) return upper;
        const lower = part.toLowerCase();
        if (idx > 0 && TITLE_SMALL_WORDS.has(lower)) return lower;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      }).join('');
    }).join(' ');
  }

  /**
   * 统一保留英文原版课程名称（不做中文翻译），若上游为全大写英文则自动转为自然 Title Case 以便阅读。
   * @param {string} _courseCode 规范化课程号（保留签名兼容调用方）
   * @param {string} rawTitle KeanWISE 原始课程标题
   * @returns {string} 面向用户的课程显示标题
   */
  function formatDisplayTitle(_courseCode, rawTitle) {
    return toReadableTitle(rawTitle);
  }

  /**
   * 将全大写英文长句（如备注、校区名）转换为自然大小写，避免通篇大写难以阅读。
   * @param {string} rawText 原始文本
   * @returns {string}
   */
  function toReadableSentence(rawText) {
    const raw = String(rawText || '').trim();
    if (!raw || /[\u4e00-\u9fff]/.test(raw)) return raw;
    // 将全大写片段（如 "WENZHOU-KEAN UNIVERSITY"、"WENZHOU KEAN STUDENTS ONLY."）转为首字母大写
    return raw.replace(/\b[A-Z]{2,}(?:[\s&/-]+[A-Z]{2,})*\b/g, segment => {
      if (TITLE_KEEP_UPPER.has(segment)) return segment;
      return toReadableTitle(segment);
    });
  }

  // A restored or refreshed section can have an old display label (W01)
  // even when the section number used for registration is already W02.
  // Keep custom labels and cross-listed course names intact.
  function sectionLabel(label, subject, number, sectionNumber) {
    const raw = String(label || '').trim();
    const standard = raw.match(/^([A-Z]{2,10})\*(\d{3,4}[A-Z]?)\*([A-Z0-9-]+)$/i);
    if (!raw || (standard && standard[1].toUpperCase() === subject && standard[2].toUpperCase() === number &&
        sectionNumber && standard[3].toUpperCase() !== sectionNumber)) {
      return [subject, number, sectionNumber].join('*');
    }
    return raw;
  }

  /**
   * 规范化课程代码（如 "MATH*1010" -> "MATH 1010"）。
   * @param {string} code 原始课程代码
   * @returns {string} 规范化课程代码
   */
  function normalizeCourseCode(code) {
    return String(code || '').toUpperCase().replace(/[\s*-]+/g, ' ').trim();
  }

  // 接受完整班号 MATH*2400*W03 和独立课号，始终将课程和班级分开存储。
  function courseReference(value) {
    const text = normalizeCourseCode(String(value || '').normalize('NFKC'));
    const parts = text.match(/^([A-Z][A-Z0-9]{0,9}) (\d{3,4}[A-Z0-9]{0,4})(?: ([A-Z0-9]{1,16}))?$/) ||
      text.match(/^([A-Z]{1,10})(\d{3,4}[A-Z]?)(?: ([A-Z0-9]{1,16}))?$/);
    if (!parts || (parts[3] && !/\d/.test(parts[3]))) return null;
    return {courseCode:parts[1] + ' ' + parts[2],sectionNumber:parts[3] || ''};
  }

  /**
   * 解析 KeanWISE 学期编码（支持新版 2027SPW/2026FAW 与旧版 27/SPWZ）为年份与季节。
   * @param {string} termCode 学期编码
   * @param {string} [termLabel] 学期名称
   * @returns {{year:number, seasonCode:string, seasonCn:string, acadYear:number, rank:number}|null}
   */
  function parseTermMeta(termCode, termLabel = '') {
    const raw = String(termCode || '').trim().toUpperCase();
    const buildMeta = (year, s) => {
      const map = {
        FA: { cn: '秋季', acadYear: year, sRank: 5 },
        WI: { cn: '冬季', acadYear: year - 1, sRank: 1 },
        WB: { cn: '冬季', acadYear: year - 1, sRank: 1 },
        SP: { cn: '春季', acadYear: year - 1, sRank: 2 },
        SU: { cn: '夏季', acadYear: year - 1, sRank: 3 },
        S1: { cn: '夏季', acadYear: year - 1, sRank: 3 },
        S2: { cn: '夏季', acadYear: year - 1, sRank: 4 }
      };
      const info = map[s] || { cn: '春季', acadYear: year - 1, sRank: 0 };
      return { year, seasonCode: s, seasonCn: info.cn, acadYear: info.acadYear, rank: year * 10 + info.sRank };
    };
    const cm = raw.match(/^(\d{4})(FA|SP|SU|S1|S2|WI|WB)(WZ|W)?$/);
    if (cm) return buildMeta(parseInt(cm[1], 10), cm[2]);
    const m = raw.match(/^(\d{2})\/(FA|SP|SU|S1|S2|WI|WB)(WZ|W)?$/);
    if (m) return buildMeta(2000 + parseInt(m[1], 10), m[2]);
    const text = String(termLabel || '');
    const ym = text.match(/\b(20\d{2})\b/);
    if (!ym) return null;
    const year = parseInt(ym[1], 10);
    if (/fall/i.test(text)) return { year, seasonCode: 'FA', seasonCn: '秋季', acadYear: year, rank: year * 10 + 5 };
    if (/winter/i.test(text)) return { year, seasonCode: 'WB', seasonCn: '冬季', acadYear: year - 1, rank: year * 10 + 1 };
    if (/summer/i.test(text)) return { year, seasonCode: 'S1', seasonCn: '夏季', acadYear: year - 1, rank: year * 10 + 3 };
    return /spring/i.test(text) ? buildMeta(year, 'SP') : null;
  }

  /**
   * 依据用户入学年份，将 KeanWISE 学期自动映射为 GPAway 四年制学期键（如 "1-春季"）。
   * @param {string} termCode KeanWISE 学期编码
   * @param {string} termLabel 学期名称
   * @param {number|null} enrollmentYear 入学年份
   * @returns {string|null} GPAway 学期键或 null
   */
  function mapToGpawayTermKey(termCode, termLabel, enrollmentYear) {
    const meta = parseTermMeta(termCode, termLabel);
    if (!meta || !Number.isInteger(enrollmentYear)) return null;
    const yearIdx = meta.acadYear - enrollmentYear;
    if (yearIdx < 0 || yearIdx > 3) return null;
    return `${yearIdx}-${meta.seasonCn}`;
  }

  // A staff placeholder is valid, but cannot outrank an actual name from the same section.
  const unassigned = /^(?:t\.?\s*b\.?\s*[ad]\.?|staff|unknown|unassigned|not assigned|to be (?:announced|assigned|determined)|待定|未定|未公布|待公布)$/i;
  function facultyNames(list) {
    const labels = Array.isArray(list) ? list : typeof list === 'string' ? [list] : [];
    const values = [...new Set(labels.filter(s => typeof s === 'string').map(s => s.trim()
      .replace(/^(?:instructors?|faculty|professors?|任[课課]教[师師]|授[课課]教[师師])\s*[:：]\s*/i, '')
      .replace(/\s+/g,' ').slice(0,80)).filter(Boolean))];
    // A team may have one known instructor and another still unassigned.
    return values.slice(0,8);
  }
  function hasInstructor(list) {
    return facultyNames(list).some(n => !unassigned.test(n));
  }

  function meetingMinutes(value) {
    const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})(?::[0-5]\d)?\s*(AM|PM)?$/i);
    if (!m) return null;
    const h=Number(m[1]), min=Number(m[2]);
    if (min>59 || (m[3] ? h<1 || h>12 : h>23)) return null;
    return (m[3] ? h%12 + (/PM/i.test(m[3]) ? 12 : 0) : h)*60 + min;
  }

  // KeanWISE displays both M/Th and Monday, Thursday. Never parse unrelated prose as days.
  function meetingWeekdays(days, display) {
    const values = Array.isArray(days) ? days.filter(n => /^[0-6]$/.test(String(n))).map(Number) : [];
    if (!values.length && display) {
      const labels = String(display).trim().toLowerCase().split(/[\s,\/]+/);
      const map = {su:0,sun:0,sunday:0,m:1,mon:1,monday:1,t:2,tu:2,tue:2,tues:2,tuesday:2,
        w:3,wed:3,wednesday:3,r:4,th:4,thu:4,thur:4,thurs:4,thursday:4,f:5,fri:5,friday:5,sa:6,sat:6,saturday:6};
      for (const label of labels) {
        if (Object.hasOwn(map,label)) values.push(map[label]);
        else if (/^(?:th|tu|su|sa|[mtwrf]){2,7}$/.test(label)) {
          values.push(...label.match(/th|tu|su|sa|[mtwrf]/g).map(day=>map[day]));
        } else return [];
      }
    }
    return [...new Set(values)].sort((a,b)=>a-b);
  }

  /**
   * 将单个上课时间段对象清洗为安全可持久化的结构。
   * @param {object} m 原始 meeting 对象
   * @returns {object} 清洗后的 meeting 对象
   */
  function sanitizeMeeting(m) {
    const days = meetingWeekdays(m?.days,m?.daysDisplay);
    const startMin = numeric(m?.startMin) ?? meetingMinutes(m?.startTime);
    const endMin = numeric(m?.endMin) ?? meetingMinutes(m?.endTime);
    const valid = Number.isInteger(startMin) && Number.isInteger(endMin) && startMin >= 0 && endMin <= 1440 && startMin < endMin;
    return {
      days,
      daysDisplay: String(m?.daysDisplay || '').slice(0, 32),
      startMin: valid ? startMin : null,
      endMin: valid ? endMin : null,
      startTime: String(m?.startTime || '').slice(0, 24),
      endTime: String(m?.endTime || '').slice(0, 24),
      method: String(m?.method || '').slice(0, 40),
      room: String(m?.room || '').slice(0, 120),
      isOnline: Boolean(m?.isOnline),
      // A saved TBA flag can accompany old numeric slots. Only override it
      // when a matching pair of displayed wall clocks verifies this meeting.
      isTbd: !days.length || !valid || (Boolean(m?.isTbd) &&
        (meetingMinutes(m?.startTime) !== startMin || meetingMinutes(m?.endTime) !== endMin)),
      startDate: validDate(m?.startDate),
      endDate: validDate(m?.endDate)
    };
  }

  // 没有班号或校区的在册课程只保存查课所需的线索，不能先建一个虚构的班级。
  function pluginScheduleHint(source) {
    const courseCode = normalizeCourseCode(source?.courseCode);
    const termCode = canonicalTerm(source?.termCode);
    const sectionNumber = String(source?.sectionNumber || '').trim().toUpperCase();
    if (!COURSE_CODE.test(courseCode) || (source.termCode && !termCode) ||
        (sectionNumber && !/^[A-Z0-9-]{1,16}$/.test(sectionNumber))) return null;
    return {
      courseCode, termCode, sectionNumber,
      ...(validCredits(source.credits) ? {credits:source.credits} : {}),
      ...(source.creditsPending === true ? {creditsPending:true} : {}),
      startDate:validDate(source.startDate), endDate:validDate(source.endDate),
      faculty:facultyNames(source.faculty),
      meetings:Array.isArray(source.meetings) ? source.meetings.slice(0,8).map(sanitizeMeeting) : []
    };
  }

  /**
   * 将 section 数据清洗为安全紧凑的账号存储对象。
   * @param {object} sec 原始 section 对象
   * @returns {object|null} 清洗后的 section 或 null
   */
  function sanitizeSection(sec) {
    if (!sec || typeof sec !== 'object') return null;
    const sectionId = String(sec.sectionId || '').trim().slice(0, 64);
    const courseCode = normalizeCourseCode(sec.courseCode || `${sec.subject || ''} ${sec.number || ''}`).slice(0, 32);
    const termCode = String(sec.termCode || '').trim().toUpperCase();
    if (!/^[A-Za-z0-9_:./*-]{1,64}$/.test(sectionId) || !COURSE_CODE.test(courseCode) || !canonicalTerm(termCode)) return null;
    const [subject, number] = courseCode.split(' ');
    const sectionNumber = String(sec.sectionNumber || sec.sectionName?.split?.('*')?.[2] || '').trim().toUpperCase().slice(0, 16);
    if (sectionNumber && !/^[A-Z0-9-]+$/.test(sectionNumber)) return null;
    const hours = numeric(sec.credits);
    const credits = validCredits(hours) ? hours : 0;
    const faculty = facultyNames(sec.faculty);
    const meetings = Array.isArray(sec.meetings) ? sec.meetings.slice(0, 8).map(sanitizeMeeting) : [];
    return {
      sectionId,
      termCode,
      termLabel: String(sec.termLabel || '').trim().slice(0, 64),
      subject,
      number,
      courseCode,
      sectionNumber,
      sectionName: sectionLabel(sec.sectionName, subject, number, sectionNumber).slice(0, 48),
      title: String(sec.title || '').trim().slice(0, 160),
      credits,
      ...(creditRange(sec) ? { maxCredits: Number(sec.maxCredits) } : {}),
      ...(sec.creditsPending === true || !validCredits(hours) ? { creditsPending: true } : {}),
      faculty,
      available: numeric(sec.available),
      capacity: numeric(sec.capacity),
      waitlisted: Number.isFinite(Number(sec.waitlisted)) ? Number(sec.waitlisted) : 0,
      location: String(sec.location || '').trim().slice(0, 80),
      startDate: validDate(sec.startDate),
      endDate: validDate(sec.endDate),
      ...(sec.registrationId && typeof sec.registrationId === 'string' && !['constructor','__proto__','prototype'].includes(sec.registrationId)
        ? { registrationId: sec.registrationId.slice(0, 180) } : {}),
      ...(typeof sec.pluginRegistered === 'boolean' ? { pluginRegistered: sec.pluginRegistered } : {}),
      ...(sec.pluginRegistered === true && sec.pluginNotStarted === true ? { pluginNotStarted:true } : {}),
      ...(sec.pluginRegistered === true && sec.pluginTermInferred === true ? { pluginTermInferred:true } : {}),
      ...(['pending','verified'].includes(sec.pluginLookup) ? {pluginLookup:sec.pluginLookup} : {}),
      ...(typeof sec.pluginSourceTitle === 'string' && sec.pluginSourceTitle.trim()
        ? {pluginSourceTitle:sec.pluginSourceTitle.trim().slice(0,160)} : {}),
      isHonors: Boolean(sec.isHonors) || /^WHS/i.test(sectionNumber),
      meetings,
      addedAt: String(sec.addedAt || new Date().toISOString()).slice(0, 32)
    };
  }

  /**
   * 校验并清洗整个 data.termPlans 结构，供 Core.decode 与云端状态恢复使用。
   * @param {object} raw 原始 termPlans 对象
   * @returns {object} 清洗后的 termPlans 对象
   */
  function sanitizeTermPlans(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    for (const [termKey, bucket] of Object.entries(raw)) {
      const termCode = String(bucket?.termCode || termKey || '').trim().slice(0, 24);
      if (!canonicalTerm(termCode) || !bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue;
      const rawPlans = Array.isArray(bucket.plans) ? bucket.plans : [];
      const plans = [];
      const seenPlanIds = new Set();
      for (const p of rawPlans.slice(0, MAX_PLANS)) {
        if (!p || typeof p !== 'object') continue;
        const id = String(p.id || '').trim().slice(0, 48) || `plan-${plans.length + 1}`;
        if (seenPlanIds.has(id)) continue;
        seenPlanIds.add(id);
        const sections = [];
        const seenSecIds = new Set();
        for (const s of (Array.isArray(p.sections) ? p.sections : []).slice(0, MAX_SECTIONS)) {
          const clean = sanitizeSection({ ...s, termCode: s?.termCode || termCode, termLabel: s?.termLabel || bucket.termLabel || termCode });
          if (clean && canonicalTerm(clean.termCode) === canonicalTerm(termCode) && !seenSecIds.has(clean.sectionId)) {
            seenSecIds.add(clean.sectionId);
            sections.push(clean);
          }
        }
        plans.push({
          id,
          name: String(p.name || `方案 ${plans.length + 1}`).trim().slice(0, 40) || `方案 ${plans.length + 1}`,
          createdAt: String(p.createdAt || new Date().toISOString()).slice(0, 32),
          sections
        });
      }
      if (!plans.length) {
        plans.push({ id: 'plan-1', name: '方案 1', createdAt: new Date().toISOString(), sections: [] });
      }
      const activePlanId = plans.some(p => p.id === bucket.activePlanId) ? bucket.activePlanId : plans[0].id;
      out[termCode] = {
        termCode,
        termLabel: String(bucket.termLabel || termCode).trim().slice(0, 64),
        gpawayTermKey: typeof bucket.gpawayTermKey === 'string' && /^[0-3]-(秋季|冬季|春季|夏季)$/.test(bucket.gpawayTermKey)
          ? bucket.gpawayTermKey : null,
        activePlanId,
        plans
      };
    }
    return out;
  }

  /**
   * 确保 data.termPlans 中存在指定学期容器；不存在时自动创建默认方案并标记 createdTerm=true。
   * @param {object} data GPAway 学业数据对象（会被就地补全）
   * @param {string} termCode 学期编码
   * @param {string} [termLabel] 学期显示名
   * @returns {{bucket:object, plan:object, createdTerm:boolean}}
   */
  function ensureTermBucket(data, termCode, termLabel) {
    if (!data.termPlans || typeof data.termPlans !== 'object') {
      data.termPlans = {};
    }
    const requested = String(termCode || '').trim();
    if (!canonicalTerm(requested)) throw new Error('缺少学期标识');
    const existing = termBucket(data, requested);
    const code = existing && data.termPlans[existing.termCode] === existing ? existing.termCode : requested;
    let createdTerm = false;
    if (!data.termPlans[code]) {
      createdTerm = true;
      data.termPlans[code] = {
        termCode: code,
        termLabel: String(termLabel || code).trim(),
        gpawayTermKey: mapToGpawayTermKey(code, termLabel, data.enrollmentYear),
        activePlanId: 'plan-1',
        plans: [{
          id: 'plan-1',
          name: '方案 1',
          createdAt: new Date().toISOString(),
          sections: []
        }]
      };
    } else if (termLabel && data.termPlans[code].termLabel === code) {
      data.termPlans[code].termLabel = String(termLabel).trim();
    }
    const bucket = data.termPlans[code];
    if (!Array.isArray(bucket.plans) || !bucket.plans.length) {
      bucket.plans = [{ id: 'plan-1', name: '方案 1', createdAt: new Date().toISOString(), sections: [] }];
      bucket.activePlanId = 'plan-1';
    }
    let plan = bucket.plans.find(p => p.id === bucket.activePlanId);
    if (!plan) {
      plan = bucket.plans[0];
      bucket.activePlanId = plan.id;
    }
    return { bucket, plan, createdTerm };
  }

  /**
   * 获取指定学期当前激活的方案对象（只读，不修改 data）。
   * @param {object} data 学业数据对象
   * @param {string} termCode 学期编码
   * @returns {object|null} 激活方案或 null
   */
  function getActivePlan(data, termCode) {
    const bucket = termBucket(data, termCode);
    if (!bucket || !Array.isArray(bucket.plans) || !bucket.plans.length) return null;
    return bucket.plans.find(p => p.id === bucket.activePlanId) || bucket.plans[0];
  }

  /**
   * 判断某个 section 是否已加入所属学期当前激活方案。
   * @param {object} data 学业数据对象
   * @param {string} termCode 学期编码
   * @param {string} sectionId Section ID
   * @returns {boolean}
   */
  function isSectionPlanned(data, termCode, sectionId) {
    const plan = getActivePlan(data, termCode);
    if (!plan) return false;
    return plan.sections.some(s => s.sectionId === String(sectionId));
  }

  /**
   * 判断两个上课时间段是否存在重叠冲突。
   * @param {object} a meeting A
   * @param {object} b meeting B
   * @returns {{days:number[], overlapStart:number, overlapEnd:number}|null}
   */
  function meetingsOverlap(a, b) {
    if (!a || !b || a.isTbd || b.isTbd) return null;
    if (a.startMin === null || a.endMin === null || b.startMin === null || b.endMin === null) return null;
    const start = [a.startDate, b.startDate].filter(Boolean).sort().at(-1);
    const end = [a.endDate, b.endDate].filter(Boolean).sort()[0];
    const commonDays = (a.days || []).filter(day => {
      if (!b.days?.includes(day)) return false;
      if (!start || !end) return true;
      const first = new Date(start);
      const offset = (day - first.getUTCDay() + 7) % 7;
      return first.getTime() + offset * 86400000 <= Date.parse(end);
    });
    if (!commonDays.length) return null;
    const overlapStart = Math.max(a.startMin, b.startMin);
    const overlapEnd = Math.min(a.endMin, b.endMin);
    if (overlapStart < overlapEnd) {
      return { days: commonDays, overlapStart, overlapEnd };
    }
    return null;
  }

  /**
   * 检测两个 section 之间是否存在时间冲突。
   * @param {object} secA Section A
   * @param {object} secB Section B
   * @returns {Array<{days:number[], overlapStart:number, overlapEnd:number}>} 冲突列表
   */
  function findSectionConflicts(secA, secB) {
    if (!secA || !secB || secA.sectionId === secB.sectionId) return [];
    const conflicts = [];
    for (const ma of (secA.meetings || [])) {
      for (const mb of (secB.meetings || [])) {
        const hit = meetingsOverlap(withDates(ma, secA), withDates(mb, secB));
        if (hit) conflicts.push(hit);
      }
    }
    return conflicts;
  }

  /**
   * 统计单个方案内的总学分、冲突对以及受冲突影响的 sectionId 集合。
   * @param {Array<object>} sections 方案内 section 列表
   * @returns {{totalCredits:number, overLimit:boolean, conflicts:Array, conflictIds:Set<string>, bySubject:Array}}
   */
  function analyzePlan(sections = []) {
    const list = Array.isArray(sections) ? sections : [];
    let totalCredits = 0;
    const subjectMap = new Map();
    const counted = new Set();
    for (const sec of list) {
      if (counted.has(sec.courseCode)) continue;
      counted.add(sec.courseCode);
      const cr = sec.creditsPending || creditRange(sec) ? 0 : Number(sec.credits) || 0;
      totalCredits += cr;
      const subj = sec.subject || 'OTHER';
      const entry = subjectMap.get(subj) || { subject: subj, credits: 0, count: 0, color: getSubjectColor(subj) };
      entry.credits += cr;
      entry.count += 1;
      subjectMap.set(subj, entry);
    }
    const conflicts = [];
    const conflictIds = new Set();
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const hits = findSectionConflicts(list[i], list[j]);
        if (hits.length) {
          conflictIds.add(list[i].sectionId);
          conflictIds.add(list[j].sectionId);
          conflicts.push({ a: list[i], b: list[j], hits });
        }
      }
    }
    const bySubject = [...subjectMap.values()].sort((a, b) => a.subject.localeCompare(b.subject));
    return {
      totalCredits: Math.round(totalCredits * 100) / 100,
      overLimit: totalCredits > (TERM_CAPS[parseTermMeta(list[0]?.termCode)?.seasonCn] || CREDIT_LIMIT),
      conflicts,
      conflictIds,
      bySubject
    };
  }

  /**
   * 预检向指定学期激活方案加入一个 section 时可能触发的提醒：
   * 1) 同门课已有其他 section（需询问替换或都保留）
   * 2) 时间冲突（排除待替换的 section 时可按模式重算）
   * 3) 超过 19 学分上限
   * @param {object} data 学业数据对象
   * @param {object} candidate 待加入的 section
   * @param {object} [opts] { excludeSectionIds?: string[] }
   * @returns {object} 预检结果
   */
  function evaluateAddition(data, candidate, opts = {}) {
    const clean = sanitizeSection(candidate);
    if (!clean) throw new Error('无效的课程 Section');
    const existingPlan = getActivePlan(data, clean.termCode);
    const exclude = new Set(opts.excludeSectionIds || []);
    const currentSections = (existingPlan?.sections || []).filter(s => !exclude.has(s.sectionId));
    const alreadyAdded = currentSections.some(s => sameSection(s, clean));
    const sameCourseSections = currentSections.filter(
      s => s.courseCode === clean.courseCode && !sameSection(s, clean)
    );
    const timeConflicts = [];
    for (const sec of currentSections) {
      if (sameSection(sec, clean)) continue;
      const hits = findSectionConflicts(clean, sec);
      if (hits.length) timeConflicts.push({ withSection: sec, hits });
    }
    const current = termWorkload(data, clean.termCode, opts.registrations, currentSections);
    const projected = termWorkload(data, clean.termCode, opts.projectedRegistrations || opts.registrations, [...currentSections, clean]);
    return {
      termExists: Boolean(data?.termPlans?.[clean.termCode]),
      alreadyAdded,
      sameCourseSections,
      timeConflicts,
      currentCredits: current.credits,
      projectedCredits: projected.credits,
      overCreditLimit: projected.needsApproval,
      creditLimit: projected.cap
    };
  }

  /**
   * 将 section 加入其所属学期的当前激活方案，支持自动建学期与同课替换。
   * @param {object} data 学业数据对象（在副本上修改）
   * @param {object} rawSection 待加入 section
   * @param {object} [options] { mode?: 'keep'|'replace' }
   * @returns {{createdTerm:boolean, replaced:Array<object>, section:object, termCode:string, termLabel:string, planId:string}}
   */
  function addSectionToPlan(data, rawSection, options = {}) {
    const clean = sanitizeSection(rawSection);
    if (!clean || !clean.termCode) throw new Error('无法识别该课程所属学期');
    const { bucket, plan, createdTerm } = ensureTermBucket(data, clean.termCode, clean.termLabel);
    const replaced = [];
    if (options.mode === 'replace') {
      const kept = [];
      for (const s of plan.sections) {
        if (s.courseCode === clean.courseCode && s.sectionId !== clean.sectionId) {
          replaced.push(s);
        } else {
          kept.push(s);
        }
      }
      plan.sections = kept;
    }
    clean.termCode = bucket.termCode;
    const existsIdx = plan.sections.findIndex(s => sameSection(s, clean));
    if (existsIdx >= 0) {
      plan.sections[existsIdx] = clean;
    } else {
      if (plan.sections.length >= MAX_SECTIONS) throw new Error('本学期班级数量已达上限');
      plan.sections.push(clean);
    }
    return {
      createdTerm,
      replaced,
      section: clean,
      termCode: bucket.termCode,
      termLabel: bucket.termLabel,
      planId: plan.id
    };
  }

  /**
   * 从指定学期激活方案中移除某 section。
   * @param {object} data 学业数据对象
   * @param {string} termCode 学期编码
   * @param {string} sectionId Section ID
   * @returns {object|null} 被移除的 section，不存在返回 null
   */
  function removeSectionFromPlan(data, termCode, sectionId) {
    const plan = getActivePlan(data, termCode);
    if (!plan) return null;
    const idx = plan.sections.findIndex(s => s.sectionId === String(sectionId));
    if (idx < 0) return null;
    const [removed] = plan.sections.splice(idx, 1);
    return removed;
  }

  /**
   * 在指定学期新建一套排课方案并切换为激活状态。
   * @param {object} data 学业数据对象
   * @param {string} termCode 学期编码
   * @param {string} [termLabel] 学期名称
   * @param {object} [opts] { name?: string, copyFromPlanId?: string }
   * @returns {object} 新建方案对象
   */
  function createAlternativePlan(data, termCode, termLabel, opts = {}) {
    const { bucket } = ensureTermBucket(data, termCode, termLabel);
    if (bucket.plans.length >= MAX_PLANS) throw new Error('本学期方案数量已达上限');
    const id = 'plan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const source = opts.copyFromPlanId ? bucket.plans.find(p => p.id === opts.copyFromPlanId) : null;
    const name = String(opts.name || `方案 ${bucket.plans.length + 1}`).trim().slice(0, 40) || `方案 ${bucket.plans.length + 1}`;
    const nextPlan = {
      id,
      name,
      createdAt: new Date().toISOString(),
      sections: source ? JSON.parse(JSON.stringify(source.sections)) : []
    };
    bucket.plans.push(nextPlan);
    bucket.activePlanId = id;
    return nextPlan;
  }

  /**
   * 切换指定学期的当前激活方案。
   * @param {object} data 学业数据对象
   * @param {string} termCode 学期编码
   * @param {string} planId 目标方案 ID
   * @returns {boolean} 是否切换成功
   */
  function switchActivePlan(data, termCode, planId) {
    const bucket = data?.termPlans?.[termCode];
    if (!bucket || !bucket.plans.some(p => p.id === planId)) return false;
    bucket.activePlanId = planId;
    return true;
  }

  /**
   * 重命名指定学期的某套方案。
   * @param {object} data 学业数据对象
   * @param {string} termCode 学期编码
   * @param {string} planId 方案 ID
   * @param {string} newName 新名称
   * @returns {boolean}
   */
  function renamePlan(data, termCode, planId, newName) {
    const bucket = data?.termPlans?.[termCode];
    const plan = bucket?.plans?.find(p => p.id === planId);
    const clean = String(newName || '').trim().slice(0, 40);
    if (!plan || !clean) return false;
    plan.name = clean;
    return true;
  }

  /**
   * 删除指定学期的某套方案（若只剩 1 套方案则清空其课程而非删除）。
   * @param {object} data 学业数据对象
   * @param {string} termCode 学期编码
   * @param {string} planId 方案 ID
   * @returns {boolean}
   */
  function deletePlan(data, termCode, planId) {
    const bucket = data?.termPlans?.[termCode];
    if (!bucket) return false;
    if (!bucket.plans.some(p => p.id === planId)) return false;
    if (bucket.plans.length <= 1) {
      if (bucket.plans[0]) bucket.plans[0].sections = [];
      return true;
    }
    const idx = bucket.plans.findIndex(p => p.id === planId);
    if (idx < 0) return false;
    bucket.plans.splice(idx, 1);
    if (bucket.activePlanId === planId) {
      bucket.activePlanId = bucket.plans[0].id;
    }
    return true;
  }

  function withDates(meeting, section) {
    return {
      ...meeting,
      startDate: [meeting.startDate, section.startDate].filter(Boolean).sort().at(-1),
      endDate: [meeting.endDate, section.endDate].filter(Boolean).sort()[0]
    };
  }

  // 周表可展示尚无日期的时段，日历订阅则要求每个课次有完整日期。
  function scheduleGaps(section) {
    const meetings = section.meetings || [];
    const time = !meetings.length || meetings.some(m => m.isTbd);
    const dates = meetings.some(m => {
      if (m.isTbd) return false;
      const {startDate, endDate} = withDates(m, section);
      return !startDate || !endDate;
    });
    return { time, dates };
  }

  // 插件离线时只有班级号，查到公开目录后会有官方 ID。两个来源必须认作同一班。
  function sameSection(a, b) {
    return Boolean(a && b && canonicalTerm(a.termCode) && canonicalTerm(a.termCode) === canonicalTerm(b.termCode) &&
      a.courseCode === b.courseCode && ((a.sectionId && String(a.sectionId) === String(b.sectionId)) ||
        (a.sectionNumber && a.sectionNumber === b.sectionNumber)));
  }

  function matchingRegistrations(data, termKey, code) {
    const ids = data?.registrations?.[termKey] || [];
    return ids.filter(id => normalizeCourseCode(data.US?.records?.[id]?.courseCode || id.split('::').at(-1)) === code);
  }

  function registrationId(data, termKey, code, suggestedId) {
    return matchingRegistrations(data, termKey, code)[0] || suggestedId || code;
  }

  // 成绩需要保留学期归属。该次修读已结束时，移除班级不会产生待关联的在册课程。
  function completedAttempt(record, key) {
    const attempt = record?.retakes?.find(row => row.term === key) || record;
    return attempt?.status === 2 || [attempt?.grade, attempt?.letterGrade, attempt?.score]
      .some(value => String(value ?? '').trim() !== '');
  }

  function sectionStatus(data, sec, suggestedId) {
    const plan = getActivePlan(data, sec.termCode);
    if (plan?.sections.some(s => sameSection(s, sec))) return 'planned';
    if (plan?.sections.some(s => s.courseCode === sec.courseCode)) return 'alternate';
    const key = resolveTermKey(data, sec.termCode);
    const id = registrationId(data, key, sec.courseCode, suggestedId);
    if (scheduledFor(data, key).some(p => p.sections.some(s => s.courseCode === sec.courseCode))) return 'available';
    return key && data.registrations?.[key]?.includes(id) ? 'registered' : 'available';
  }

  function courseDetails(code, source) {
    const credits = numeric(source.credits);
    return { name: String(source.name || source.title || code).trim().slice(0, 160),
      credits: validCredits(credits) ? credits : 3,
      ...(source.creditsPending === true ? { creditsPending:true } : {}) };
  }

  function courseMetadata(code, source = {}) {
    if (!COURSE_CODE.test(code) || normalizeCourseCode(code) !== code) return null;
    const meta = { id: code, code, ...courseDetails(code, source), system: 'US', category: '' };
    if (!source.byTerm || typeof source.byTerm !== 'object' || Array.isArray(source.byTerm)) return meta;
    for (const [key, details] of Object.entries(source.byTerm)) {
      if (!TERM_KEY.test(key) || !validCredits(details?.credits)) continue;
      (meta.byTerm ||= {})[key] = courseDetails(code, details);
    }
    return meta;
  }

  function sanitizeFavorites(...lists) {
    const result = [];
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const raw of list) {
        const sec = sanitizeSection(raw);
        if (!sec || result.some(other => sameSection(sec, other))) continue;
        result.push({ ...sec, starredAt: String(raw.starredAt || sec.addedAt).slice(0, 32),
          description: String(raw.description || '').slice(0, 1200), comments: String(raw.comments || '').slice(0, 500),
          waitlistAvailable: Boolean(raw.waitlistAvailable), availabilityStatus: String(raw.availabilityStatus || '').slice(0, 64) });
      }
    }
    return result;
  }

  // 调用方在副本上同时提交站内登记和实际班级。目录外课号保留受限的展示元数据。
  function registerSection(data, raw, { mode = 'keep', course = null } = {}) {
    const sec = sanitizeSection(raw);
    if (!sec) throw new Error('请核对课程与班级信息');
    if (creditRange(raw)) throw new Error('请先确认本次修读的学分。');
    const termKey = resolveTermKey(data, sec.termCode);
    if (!termKey) throw new Error(termResolutionMessage(data, sec.termCode));
    const id = registrationId(data, termKey, sec.courseCode, course?.system === 'US' ? course.id : null);
    const record = data.US?.records?.[id];
    if (!data.registrations?.[termKey]?.includes(id)) {
      if (record?.grade || record?.status === 2 || record?.retakes?.length ||
          Object.values(data.registrations || {}).some(ids => ids.includes(id))) {
        throw new Error('该课程已有其他学期的记录，请先在注册课程中核对或安排重修。');
      }
    }
    const outcome = addSectionToPlan(data, { ...sec, registrationId: id }, { mode });
    if (record?.syncTerm === termKey && record.scheduleLookup?.courseCode === sec.courseCode &&
        (!record.scheduleLookup.termCode || canonicalTerm(record.scheduleLookup.termCode) === canonicalTerm(sec.termCode))) {
      delete record.scheduleLookup;
    }
    data.termPlans[outcome.termCode].gpawayTermKey = termKey;
    const ids = (data.registrations ||= {})[termKey] ||= [];
    if (!ids.includes(id)) ids.push(id);
    if (id === sec.courseCode && (!course || data.kwCourseMeta?.[id] || course.credits !== sec.credits)) {
      refreshCourseMeta(data, id, termKey, { added: sec, keepTerm: Boolean(course) });
    }
    return { ...outcome, termKey };
  }

  function scheduledFor(data, key) {
    if (!TERM_KEY.test(key)) return [];
    return Object.values(data.termPlans || {}).filter(bucket => resolveTermKey(data, bucket.termCode) === key)
      .map(bucket => getActivePlan(data, bucket.termCode)).filter(Boolean);
  }

  // 旧版插件离线导入的班级有可识别的合成 ID。不能仅凭课程登记推断目录中手动规划的班级来源。
  function pluginRegistration(section, record, key) {
    if (!section || !key || record?.syncTerm !== key) return false;
    if (typeof section.pluginRegistered === 'boolean') return section.pluginRegistered;
    return Boolean(section.sectionNumber && section.sectionId ===
      canonicalTerm(section.termCode) + ':' + section.courseCode.replace(' ', '*') + '*' + section.sectionNumber);
  }

  // A Timeline plan is opt-in. Its local status is also 0 for a future enrollment,
  // so require the saved non-enrollment marker and the matching ungraded attempt.
  function pluginPlan(section, record, key) {
    return Boolean(section?.pluginRegistered === false && key && record?.syncTerm === key &&
      record.status === 0 && !record.grade && !record.letterGrade && !record.retakes?.length &&
      !String(record.score ?? '').trim());
  }

  // A checkmark means enrolled, not necessarily in progress. Some sections start
  // later in the term. Keep the two import states distinct for future scans.
  function plannedInCurrentTerm(section, record, key, now = new Date()) {
    if (pluginPlan(section, record, key)) return true;
    if (!section?.pluginRegistered || record?.syncTerm !== key ||
        record.retakes?.length || completedAttempt(record, key)) return false;
    const starts = [section.startDate, ...(section.meetings || []).map(m => m.startDate)].filter(Boolean);
    // A Timeline checkmark alone cannot prove that a class has begun. Only
    // dated evidence from the same section can correct that estimate.
    if (record.status !== 0 && !(record.status === 1 && section.pluginTermInferred && starts.length)) return false;
    if (!starts.length && !section.endDate) return section.pluginNotStarted === true;
    const timeZone = canonicalTerm(section.termCode).endsWith('W') ? 'Asia/Shanghai' : 'America/New_York';
    const today = new Intl.DateTimeFormat('sv-SE', {timeZone}).format(now);
    if (section.endDate && section.endDate <= today) return false;
    return starts.length ? starts.every(d => d > today) : section.pluginNotStarted === true;
  }

  // 旧备份只有一份课程信息。优先匹配该学期实际保留的班级，若同课多班则沿用已选班级。
  function selectedSection(data, id, key) {
    const meta = data.kwCourseMeta?.[id];
    const saved = meta?.byTerm?.[key] || meta;
    const sections = scheduledFor(data, key).flatMap(p => p.sections.filter(s => s.courseCode === id));
    const enrolled = sections.filter(s => s.pluginRegistered === true);
    const selected = enrolled.length ? enrolled : sections;
    return selected.find(s => saved && (s.title || id) === saved.name && s.credits === saved.credits) || selected.at(-1);
  }

  function sectionDetails(data, id, key) {
    const source = selectedSection(data, id, key);
    return source && courseDetails(id, source);
  }

  // 同一课号不同学期可以采用不同学分。没有班级时只读该次修读的备份值。
  function scheduledCredits(data, code, key) {
    if (!TERM_KEY.test(key) || !COURSE_CODE.test(code)) return;
    const source = selectedSection(data, code, key) || data.kwCourseMeta?.[code]?.byTerm?.[key];
    if (source?.creditsPending || creditRange(source)) return NaN;
    return source?.credits;
  }

  function termCourseDetails(data, id, key) {
    const meta = data.kwCourseMeta?.[id];
    if (!meta || !key || !data.registrations?.[key]?.includes(id)) return meta;
    return sectionDetails(data, id, key) || meta.byTerm?.[key] || meta;
  }

  // 成绩表可能只有课程号和学分，没有具体班号。不要虚构一个班级或覆盖其他学期。
  function recordTermCredits(data, course, key, credits) {
    const id = course?.id;
    if (!COURSE_CODE.test(id) || !TERM_KEY.test(key) || !data.registrations?.[key]?.includes(id) ||
        !validCredits(credits)) return;
    const sections = scheduledFor(data, key).flatMap(p => p.sections.filter(s => s.courseCode === id));
    if (sections.length > 1) return;
    if (sections.length) {
      sections[0].credits = credits;
      delete sections[0].creditsPending;
      delete sections[0].maxCredits;
    }
    if (course.credits === credits && !data.kwCourseMeta?.[id]) return;
    refreshCourseMeta(data, id, key, { added: sections[0] || { name:course.name, credits }, keepTerm:true });
  }

  // 清空课表时成绩和登记可继续存在。目录内的学分修正只属于确实已知的学期。
  function refreshCourseMeta(data, id, key, { added, removed, detached, keepTerm } = {}) {
    const previous = data.kwCourseMeta?.[id];
    if (!previous && !added) return;
    const byTerm = {};
    let active;
    for (const [term, ids] of Object.entries(data.registrations || {})) {
      if (!TERM_KEY.test(term) || !ids.includes(id) || (detached && term === key)) continue;
      const section = term === key && added ? courseDetails(id, added) : sectionDetails(data, id, term);
      if (section && (!active || term === key)) active = section;
      if ((keepTerm || previous?.byTerm) && !section && !previous?.byTerm?.[term] && term !== key) continue;
      const fallback = previous?.byTerm?.[term] || (term === key && removed) || previous || added;
      byTerm[term] = section || courseDetails(id, fallback);
    }
    const details = Object.values(byTerm);
    const main = active || byTerm[key] || details.at(-1);
    if (!main) {
      // 删除最后一次无成绩的登记后，同一学期重新登记不能继承已删除的班级学分。
      if (previous?.byTerm?.[key]) {
        const next = { ...previous };
        delete next.byTerm;
        data.kwCourseMeta[id] = next;
      }
      return;
    }
    const next = courseMetadata(id, main);
    if (!next) return;
    if (keepTerm || previous?.byTerm || details.some(d => d.credits !== main.credits || d.name !== main.name || d.creditsPending !== main.creditsPending)) next.byTerm = byTerm;
    (data.kwCourseMeta ||= {})[id] = next;
  }

  // 以站内注册学分为准，同课多班只算一次。只读的课表预检也要算上还没有班级的登记。
  function termWorkload(data, code, registrations = [], sections = []) {
    const key = TERM_KEY.test(code) ? code : resolveTermKey(data, code);
    const season = key?.split('-')[1] || parseTermMeta(code)?.seasonCn;
    const cap = TERM_CAPS[season] || CREDIT_LIMIT;
    const counted = new Map();
    const pending = new Set();
    const planOnly = new Map();
    for (const entry of registrations) {
      const id = normalizeCourseCode(entry.code || entry.id);
      if (id && Number.isFinite(entry.credits)) counted.set(id, entry.credits);
      else if (id) pending.add(id);
    }
    for (const sec of sections) {
      // Registered but not started and Planned both have status 0. Only an
      // explicit Timeline plan can be subtracted from the registered load.
      const record = data?.US?.records?.[sec.registrationId || sec.courseCode];
      if (planOnly.get(sec.courseCode) !== false) planOnly.set(sec.courseCode, pluginPlan(sec, record, key));
      if (pending.has(sec.courseCode) || sec.creditsPending || creditRange(sec)) pending.add(sec.courseCode);
      else if (!counted.has(sec.courseCode)) counted.set(sec.courseCode, Number(sec.credits) || 0);
    }
    for (const id of counted.keys()) pending.delete(id);
    const round = n => Math.round(n * 100) / 100;
    let total = 0, esl = 0, planned = 0;
    for (const [id, hours] of counted) {
      total += hours;
      if (/^ESL \d/.test(id)) esl += hours;
      if (planOnly.get(id)) planned += hours;
    }
    const credits = round(total);
    const creditBreakdown = { registeredCredits: round(total - planned), plannedCredits: round(planned), eslCredits: round(esl) };
    const approvalKey = registeredTermCode(key, data?.enrollmentYear) || key;
    const approved = approvalKey && data?.advisorApprovals?.[approvalKey];
    const needsApproval = credits > cap && !(Number.isFinite(approved) && approved >= credits);
    return { key, credits, cap, needsApproval, approvalKey, ...(planned || esl ? { creditBreakdown } : {}),
      ...(pending.size ? { pending: [...pending] } : {}) };
  }

  function sanitizeApprovals(raw) {
    const out = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [key, amount] of Object.entries(raw)) {
        if ((TERM_KEY.test(key) || /^20\d\d(?:FA|WI|SP|SU)W$/.test(key)) &&
            Number.isFinite(amount) && amount > 0 && amount <= 720) out[key] = amount;
      }
    }
    return out;
  }

  // sectionStatus 的 planned 只表示已排进课表。日历和目录只能移除本次修读仍为计划的班级。
  function canRemovePlannedSection(data, sec, suggestedId, now = new Date()) {
    if (!sec) return false;
    const key = resolveTermKey(data, sec.termCode);
    const current = typeof data.currentTerm === 'number'
      ? Math.floor(data.currentTerm / 2) + (data.currentTerm % 2 ? '-春季' : '-秋季')
      : data.currentTerm;
    if (!key || !TERM_KEY.test(current)) return false;
    const ids = matchingRegistrations(data, key, sec.courseCode);
    if (ids.length > 1) return false;
    const id = ids[0] || suggestedId || sec.courseCode;
    if (!data.registrations?.[key]?.includes(id)) return false;
    const rec = data.US?.records?.[id];
    const latest = rec?.retakes?.at(-1);
    if (completedAttempt(rec, key) || (latest && latest.term !== key) ||
        (!latest && rec?.syncTerm && rec.syncTerm !== key)) return false;
    // Do not remove any part of a mixed course once one enrolled section starts.
    if (key === current) return plannedInCurrentTerm(sec, rec, key, now) && scheduledFor(data, key)
      .every(p => p.sections.every(s => s.courseCode !== sec.courseCode || plannedInCurrentTerm(s, rec, key, now)));
    if ((latest || rec)?.status === 1) return false;
    const order = term => Number(term[0]) * 4 + ['秋季','冬季','春季','夏季'].indexOf(term.slice(2));
    return order(key) > order(current);
  }

  // Resolve from the saved plan again. A dialog or an old tab can outlive a status change.
  function removePlannedSection(data, code, sectionId, suggestedId) {
    const sec = getActivePlan(data, code)?.sections.find(s => s.sectionId === String(sectionId));
    if (!canRemovePlannedSection(data, sec, suggestedId)) return null;
    return removeScheduledSection(data, code, sectionId, suggestedId, { cancelPlannedRetake: true });
  }

  function removeScheduledSection(data, code, sectionId, suggestedId, { cancelPlannedRetake = false } = {}) {
    const removed = removeSectionFromPlan(data, code, sectionId);
    const key = resolveTermKey(data, code);
    if (!removed || !key) return removed;
    // 只使用本次从培养方案解析的 ID，备份里附带的 registrationId 不能授权删除别的登记。
    const id = registrationId(data, key, removed.courseCode, suggestedId);
    const remaining = scheduledFor(data, key).some(plan => plan.sections.some(s => s.courseCode === removed.courseCode));
    const rec = data.US?.records?.[id];
    // Only cancel the ungraded future attempt, never its earlier academic history.
    if (!remaining && cancelPlannedRetake && rec?.retakes?.at(-1)?.term === key && !completedAttempt(rec, key)) {
      rec.retakes.pop();
      if (!rec.retakes.length) delete rec.retakes;
      data.registrations[key] = data.registrations[key].filter(value => value !== id);
    }
    if (!remaining && data.registrations?.[key]?.includes(id) && !completedAttempt(rec, key) && !rec?.retakes?.length) {
      data.registrations[key] = data.registrations[key].filter(value => value !== id);
      if (rec && !Object.values(data.registrations).some(ids => ids.includes(id))) {
        rec.confirmed = false;
        rec.status = 0;
        delete rec.syncTerm;
        delete rec.scheduleLookup;
      }
    }
    if (id === removed.courseCode) refreshCourseMeta(data, id, key, { removed });
    return removed;
  }

  function detachCourse(data, key, id, code = id) {
    const detached = [];
    for (const plan of scheduledFor(data, key)) {
      plan.sections = plan.sections.filter((s, index) => {
        if (s.courseCode !== normalizeCourseCode(code) && (s.registrationId !== id || COURSE_CODE.test(normalizeCourseCode(code)))) return true;
        detached.push({ section: s, planId: plan.id, index });
        return false;
      });
    }
    const previous = data.kwCourseMeta?.[id];
    if (previous && id === normalizeCourseCode(code)) {
      refreshCourseMeta(data, id, key, { detached: true });
      // 课表可能早已清空。撤销凭据跟随这次移除，不能依赖仍有班级可附加。
      const after = JSON.stringify(data.kwCourseMeta[id]);
      if (after !== JSON.stringify(previous)) detached.metadata = { id, previous, after };
    }
    return detached;
  }

  function restoreSections(data, detached) {
    for (const { section, planId, index } of detached) {
      const plan = termBucket(data, section.termCode)?.plans.find(p => p.id === planId);
      if (plan && !plan.sections.some(s => sameSection(s, section))) plan.sections.splice(index, 0, section);
    }
    const meta = detached.metadata;
    if (meta && JSON.stringify(data.kwCourseMeta?.[meta.id]) === meta.after) {
      data.kwCourseMeta[meta.id] = meta.previous;
    }
  }

  /**
   * 将分钟数格式化为 24 小时制 HH:MM 字符串。
   * @param {number} minutes 分钟数
   * @returns {string}
   */
  function formatMinutes(minutes) {
    if (!Number.isFinite(minutes)) return '--:--';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /**
   * 列出用户已有计划的所有学期（按时间倒序）。
   * @param {object} data 学业数据对象
   * @returns {Array<{termCode:string, termLabel:string, rank:number, planCount:number, activeCourseCount:number}>}
   */
  function listPlannedTerms(data) {
    const map = data?.termPlans || {};
    return Object.values(map)
      .map(bucket => {
        const meta = parseTermMeta(bucket.termCode, bucket.termLabel);
        const active = bucket.plans?.find(p => p.id === bucket.activePlanId) || bucket.plans?.[0];
        return {
          termCode: bucket.termCode,
          termLabel: bucket.termLabel || bucket.termCode,
          rank: meta?.rank || 0,
          planCount: bucket.plans?.length || 1,
          activeCourseCount: active?.sections?.length || 0
        };
      })
      .sort((a, b) => b.rank - a.rank);
  }

  return {
    CREDIT_LIMIT,
    TERM_CAPS,
    termWorkload,
    sanitizeApprovals,
    canonicalTerm,
    termCodeFromLabel,
    catalogTermLabel,
    pendingCourse,
    registeredTermCode,
    calendarTermCode,
    wkuTermKey,
    followsWkuCalendar,
    resolveTermKey,
    termResolutionMessage,
    termBucket,
    courseMetadata,
    termCourseDetails,
    catalogCreditRange,
    creditRange,
    validCredits,
    SECTION_CREDIT_LIMIT,
    scheduledCredits,
    recordTermCredits,
    sanitizeFavorites,
    sameSection,
    sectionStatus,
    completedAttempt,
    canRemovePlannedSection,
    removePlannedSection,
    plannedInCurrentTerm,
    matchingRegistrations,
    registerSection,
    removeScheduledSection,
    scheduledFor,
    pluginRegistration,
    pluginPlan,
    pluginScheduleHint,
    detachCourse,
    restoreSections,
    getSubjectColor,
    toReadableTitle,
    toReadableSentence,
    formatDisplayTitle,
    normalizeCourseCode,
    facultyNames,
    hasInstructor,
    meetingMinutes,
    meetingWeekdays,
    courseReference,
    sectionLabel,
    parseTermMeta,
    mapToGpawayTermKey,
    sanitizeSection,
    sanitizeTermPlans,
    ensureTermBucket,
    getActivePlan,
    isSectionPlanned,
    meetingsOverlap,
    withDates,
    scheduleGaps,
    findSectionConflicts,
    analyzePlan,
    evaluateAddition,
    addSectionToPlan,
    removeSectionFromPlan,
    createAlternativePlan,
    switchActivePlan,
    renamePlan,
    deletePlan,
    formatMinutes,
    listPlannedTerms
  };
});
