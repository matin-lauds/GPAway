/**
 * 学期选课计划与日历共享数据引擎（assets/term-planner-store.js）
 * 作为「KeanWISE 课程」「计划课程」「日历」三处视图的唯一数据源，读写用户云端账号状态 data.termPlans，
 * 不另建独立本地存储，保障多端云同步、多方案切换、冲突检测、19学分预警、同课替换与 iCal 导出完全一致。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.GPAwayTermPlanner = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CREDIT_LIMIT = 19;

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
   * 优先返回 GPAway 内置中文课程名（中文界面下），若目录未收录则自动转为可读 Title Case，避免全大写难以阅读。
   * @param {string} courseCode 规范化课程号（如 MATH 1010）
   * @param {string} rawTitle KeanWISE 原始课程标题
   * @returns {string} 面向用户的课程显示标题
   */
  function formatDisplayTitle(courseCode, rawTitle) {
    const isEn = typeof window !== 'undefined' && window.GPAwayI18n?.isEn?.();
    if (!isEn && typeof window !== 'undefined' && window.GPAwayPlannerBridge?.lookupCourseTitle) {
      const zh = window.GPAwayPlannerBridge.lookupCourseTitle(courseCode);
      if (zh && /[\u4e00-\u9fff]/.test(zh)) return zh;
    }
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

  /**
   * 规范化课程代码（如 "MATH*1010" -> "MATH 1010"）。
   * @param {string} code 原始课程代码
   * @returns {string} 规范化课程代码
   */
  function normalizeCourseCode(code) {
    return String(code || '').toUpperCase().replace(/[\s*-]+/g, ' ').trim();
  }

  /**
   * 解析 KeanWISE 学期编码（如 27/SPWZ）为年份与季节。
   * @param {string} termCode 学期编码
   * @param {string} [termLabel] 学期名称
   * @returns {{year:number, seasonCode:string, seasonCn:string, acadYear:number, rank:number}|null}
   */
  function parseTermMeta(termCode, termLabel = '') {
    const raw = String(termCode || '').trim().toUpperCase();
    const m = raw.match(/^(\d{2})\/([A-Z0-9]{2})(WZ)?$/);
    if (m) {
      const year = 2000 + parseInt(m[1], 10);
      const s = m[2];
      const map = {
        FA: { cn: '秋季', acadYear: year, sRank: 5 },
        WB: { cn: '冬季', acadYear: year - 1, sRank: 1 },
        SP: { cn: '春季', acadYear: year - 1, sRank: 2 },
        S1: { cn: '夏季', acadYear: year - 1, sRank: 3 },
        S2: { cn: '夏季', acadYear: year - 1, sRank: 4 }
      };
      const info = map[s] || { cn: '春季', acadYear: year - 1, sRank: 0 };
      return { year, seasonCode: s, seasonCn: info.cn, acadYear: info.acadYear, rank: year * 10 + info.sRank };
    }
    const text = String(termLabel || '');
    const ym = text.match(/\b(20\d{2})\b/);
    if (!ym) return null;
    const year = parseInt(ym[1], 10);
    if (/fall/i.test(text)) return { year, seasonCode: 'FA', seasonCn: '秋季', acadYear: year, rank: year * 10 + 5 };
    if (/winter/i.test(text)) return { year, seasonCode: 'WB', seasonCn: '冬季', acadYear: year - 1, rank: year * 10 + 1 };
    if (/summer/i.test(text)) return { year, seasonCode: 'S1', seasonCn: '夏季', acadYear: year - 1, rank: year * 10 + 3 };
    return { year, seasonCode: 'SP', seasonCn: '春季', acadYear: year - 1, rank: year * 10 + 2 };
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

  /**
   * 将单个上课时间段对象清洗为安全可持久化的结构。
   * @param {object} m 原始 meeting 对象
   * @returns {object} 清洗后的 meeting 对象
   */
  function sanitizeMeeting(m) {
    const days = Array.isArray(m?.days)
      ? [...new Set(m.days.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b)
      : [];
    const startMin = Number.isFinite(Number(m?.startMin)) ? Number(m.startMin) : null;
    const endMin = Number.isFinite(Number(m?.endMin)) ? Number(m.endMin) : null;
    return {
      days,
      daysDisplay: String(m?.daysDisplay || '').slice(0, 32),
      startMin,
      endMin,
      startTime: String(m?.startTime || '').slice(0, 24),
      endTime: String(m?.endTime || '').slice(0, 24),
      method: String(m?.method || '').slice(0, 40),
      room: String(m?.room || '').slice(0, 120),
      isOnline: Boolean(m?.isOnline),
      isTbd: Boolean(m?.isTbd) || !days.length || startMin === null || endMin === null,
      startDate: String(m?.startDate || '').slice(0, 16),
      endDate: String(m?.endDate || '').slice(0, 16)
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
    if (!sectionId || !courseCode) return null;
    const parts = courseCode.split(' ');
    const subject = String(sec.subject || parts[0] || '').trim().toUpperCase().slice(0, 12);
    const number = String(sec.number || parts[1] || '').trim().toUpperCase().slice(0, 16);
    const sectionNumber = String(sec.sectionNumber || '').trim().toUpperCase().slice(0, 16);
    const credits = Number.isFinite(Number(sec.credits)) ? Math.max(0, Math.min(18, Number(sec.credits))) : 0;
    const faculty = Array.isArray(sec.faculty)
      ? sec.faculty.map(f => String(f || '').trim().slice(0, 80)).filter(Boolean).slice(0, 8)
      : [];
    const meetings = Array.isArray(sec.meetings) ? sec.meetings.slice(0, 8).map(sanitizeMeeting) : [];
    return {
      sectionId,
      termCode: String(sec.termCode || '').trim().slice(0, 24),
      termLabel: String(sec.termLabel || '').trim().slice(0, 64),
      subject,
      number,
      courseCode,
      sectionNumber,
      sectionName: String(sec.sectionName || `${subject}*${number}*${sectionNumber}`).trim().slice(0, 48),
      title: String(sec.title || '').trim().slice(0, 160),
      credits,
      faculty,
      available: Number.isFinite(Number(sec.available)) ? Number(sec.available) : null,
      capacity: Number.isFinite(Number(sec.capacity)) ? Number(sec.capacity) : null,
      waitlisted: Number.isFinite(Number(sec.waitlisted)) ? Number(sec.waitlisted) : 0,
      location: String(sec.location || '').trim().slice(0, 80),
      startDate: String(sec.startDate || '').trim().slice(0, 16),
      endDate: String(sec.endDate || '').trim().slice(0, 16),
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
      if (!termCode || !bucket || typeof bucket !== 'object') continue;
      const rawPlans = Array.isArray(bucket.plans) ? bucket.plans : [];
      const plans = [];
      const seenPlanIds = new Set();
      for (const p of rawPlans.slice(0, 12)) {
        if (!p || typeof p !== 'object') continue;
        const id = String(p.id || '').trim().slice(0, 48) || `plan-${plans.length + 1}`;
        if (seenPlanIds.has(id)) continue;
        seenPlanIds.add(id);
        const sections = [];
        const seenSecIds = new Set();
        for (const s of (Array.isArray(p.sections) ? p.sections : []).slice(0, 40)) {
          const clean = sanitizeSection({ ...s, termCode: s?.termCode || termCode, termLabel: s?.termLabel || bucket.termLabel || termCode });
          if (clean && !seenSecIds.has(clean.sectionId)) {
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
    const code = String(termCode || '').trim();
    if (!code) throw new Error('缺少学期标识');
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
    const bucket = data?.termPlans?.[termCode];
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
    const commonDays = (a.days || []).filter(d => (b.days || []).includes(d));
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
        const hit = meetingsOverlap(ma, mb);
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
    for (const sec of list) {
      const cr = Number(sec.credits) || 0;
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
      overLimit: totalCredits > CREDIT_LIMIT,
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
    const alreadyAdded = currentSections.some(s => s.sectionId === clean.sectionId);
    const sameCourseSections = currentSections.filter(
      s => s.courseCode === clean.courseCode && s.sectionId !== clean.sectionId
    );
    const timeConflicts = [];
    for (const sec of currentSections) {
      if (sec.sectionId === clean.sectionId) continue;
      const hits = findSectionConflicts(clean, sec);
      if (hits.length) timeConflicts.push({ withSection: sec, hits });
    }
    const currentCredits = currentSections.reduce((sum, s) => sum + (Number(s.credits) || 0), 0);
    const projectedCredits = Math.round((currentCredits + (alreadyAdded ? 0 : (Number(clean.credits) || 0))) * 100) / 100;
    return {
      termExists: Boolean(data?.termPlans?.[clean.termCode]),
      alreadyAdded,
      sameCourseSections,
      timeConflicts,
      currentCredits: Math.round(currentCredits * 100) / 100,
      projectedCredits,
      overCreditLimit: projectedCredits > CREDIT_LIMIT,
      creditLimit: CREDIT_LIMIT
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
    const existsIdx = plan.sections.findIndex(s => s.sectionId === clean.sectionId);
    if (existsIdx >= 0) {
      plan.sections[existsIdx] = clean;
    } else {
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
   * 转义 iCalendar 文本字段中的特殊字符。
   * @param {string} text 原始文本
   * @returns {string}
   */
  function escapeIcalText(text) {
    return String(text || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  /**
   * 将某个学期方案导出为标准 RFC 5545 iCalendar (.ics) 文本，支持主流日历导入。
   * @param {object} bucket 学期容器对象
   * @param {object} plan 方案对象
   * @returns {string} .ics 文件内容
   */
  function generateIcs(bucket, plan) {
    const ICAL_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//GPAway//WKU Course Calendar//ZH',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcalText(`GPAway · ${bucket?.termLabel || bucket?.termCode || ''} (${plan?.name || '方案 1'})`)}`,
      'X-WR-TIMEZONE:Asia/Shanghai'
    ];

    const sections = Array.isArray(plan?.sections) ? plan.sections : [];
    for (const sec of sections) {
      const meetings = Array.isArray(sec.meetings) ? sec.meetings : [];
      meetings.forEach((mt, idx) => {
        if (mt.isTbd || !mt.days?.length || mt.startMin === null || mt.endMin === null) return;
        const baseStart = mt.startDate || sec.startDate || new Date().toISOString().slice(0, 10);
        const baseEnd = mt.endDate || sec.endDate || '';
        const [sy, sm, sd] = baseStart.split('-').map(Number);
        const startDateObj = (sy && sm && sd) ? new Date(Date.UTC(sy, sm - 1, sd)) : new Date();
        // 对齐到第一个符合上课星期几的日期
        for (let offset = 0; offset < 7; offset++) {
          const probe = new Date(startDateObj.getTime() + offset * 86400000);
          if (mt.days.includes(probe.getUTCDay())) {
            startDateObj.setTime(probe.getTime());
            break;
          }
        }
        const ymd = `${startDateObj.getUTCFullYear()}${String(startDateObj.getUTCMonth() + 1).padStart(2, '0')}${String(startDateObj.getUTCDate()).padStart(2, '0')}`;
        const sh = String(Math.floor(mt.startMin / 60)).padStart(2, '0');
        const smn = String(mt.startMin % 60).padStart(2, '0');
        const eh = String(Math.floor(mt.endMin / 60)).padStart(2, '0');
        const emn = String(mt.endMin % 60).padStart(2, '0');
        const byDay = mt.days.map(d => ICAL_DAYS[d]).filter(Boolean).join(',');
        const until = baseEnd && /^\d{4}-\d{2}-\d{2}$/.test(baseEnd)
          ? `;UNTIL=${baseEnd.replace(/-/g, '')}T235959Z`
          : ';COUNT=16';
        const uid = `gpaway-${sec.sectionId}-${idx}-${(bucket?.termCode || 'term').replace(/[^A-Za-z0-9]/g, '')}@gpaway.cn`;
        const summary = `${sec.sectionName || sec.courseCode} ${sec.title || ''}`.trim();
        const descParts = [
          `课程: ${sec.courseCode} (${sec.credits} 学分)`,
          sec.faculty?.length ? `教师: ${sec.faculty.join(', ')}` : '',
          mt.method ? `形式: ${mt.method}` : '',
          `学期: ${bucket?.termLabel || bucket?.termCode || ''}`
        ].filter(Boolean);

        lines.push(
          'BEGIN:VEVENT',
          `UID:${uid}`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART;TZID=Asia/Shanghai:${ymd}T${sh}${smn}00`,
          `DTEND;TZID=Asia/Shanghai:${ymd}T${eh}${emn}00`,
          `RRULE:FREQ=WEEKLY;BYDAY=${byDay}${until}`,
          `SUMMARY:${escapeIcalText(summary)}`,
          mt.room ? `LOCATION:${escapeIcalText(mt.room)}` : 'LOCATION:Wenzhou-Kean University',
          `DESCRIPTION:${escapeIcalText(descParts.join('\n'))}`,
          'END:VEVENT'
        );
      });
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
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
    getSubjectColor,
    toReadableTitle,
    toReadableSentence,
    formatDisplayTitle,
    normalizeCourseCode,
    parseTermMeta,
    mapToGpawayTermKey,
    sanitizeSection,
    sanitizeTermPlans,
    ensureTermBucket,
    getActivePlan,
    isSectionPlanned,
    meetingsOverlap,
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
    generateIcs,
    listPlannedTerms
  };
});
