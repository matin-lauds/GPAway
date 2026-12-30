/**
 * KeanWISE 公开课程目录查询模块（api/_lib/keanwise-catalog.js）
 * 仅访问 KeanWISE 公开课程目录页面获取访客防伪令牌，不登录任何学生账号。
 * 提供中心化缓存、请求限频、403/429 退避冷却、失败回退缓存、动态默认学期识别与标准化字段输出。
 */
'use strict';

const KEANWISE_BASE = 'https://kean-ss.colleague.elluciancloud.com';
const CATALOG_PAGE_URL = `${KEANWISE_BASE}/Student/Courses/Search?searchResultsView=SectionListing`;
const ADVANCED_SEARCH_URL = `${KEANWISE_BASE}/Student/Courses/GetCatalogAdvancedSearch`;
const SEARCH_ASYNC_URL = `${KEANWISE_BASE}/Student/Courses/PostSearchCriteria`;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const GUEST_SESSION_TTL_MS = 12 * 60 * 1000;
const META_CACHE_TTL_MS = 15 * 60 * 1000;
const SEARCH_CACHE_TTL_MS = 3 * 60 * 1000;
const STALE_CACHE_MAX_MS = 24 * 60 * 60 * 1000;
const MIN_UPSTREAM_INTERVAL_MS = 450;
const MAX_CACHE_ENTRIES = 250;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_AUTO_FETCH_PAGES = 12;

/** 内存级中心化状态（单实例复用，支持测试注入与重置）。 */
const runtime = {
  guestSession: null,
  metaCache: null,
  searchCache: new Map(),
  termFacultyCache: new Map(),
  lastUpstreamAt: 0,
  cooldownUntil: 0,
  cooldownStep: 0,
  inFlightMeta: null,
  inFlightSearches: new Map()
};

/**
 * 格式化时间间隔为可读秒数。
 * @param {number} ms 毫秒数
 * @returns {number} 向上取整后的秒数
 */
function toSeconds(ms) {
  return Math.max(1, Math.ceil(ms / 1000));
}

/**
 * 按指定毫秒数暂停，用于温和控制上游请求间隔。
 * @param {number} ms 等待毫秒数
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 解析 Ellucian 学期编码（支持新版 "2027SPW"/"2026FAW"/"2026SUW"/"2027WIW" 与旧版 "27/SPWZ"/"25/FA"）为结构化年份、季节与校区信息。
 * @param {string} code 学期编码
 * @param {string} [label] 学期显示名称
 * @returns {{year:number, season:'SP'|'S1'|'S2'|'FA'|'WB'|'OT', isWenzhou:boolean, rank:number}|null}
 */
function parseTermCode(code, label = '') {
  const raw = String(code || '').trim().toUpperCase();
  const seasonMap = { WI: 'WB', WB: 'WB', SP: 'SP', SU: 'S1', S1: 'S1', S2: 'S2', FA: 'FA' };
  const seasonRankMap = { WB: 1, SP: 2, S1: 3, S2: 4, FA: 5, OT: 0 };

  // 新版 Colleague Cloud 编码（如 2027SPW, 2026FAW, 2026SUW, 2027WIW, 2027SP）
  const cloudMatch = raw.match(/^(\d{4})(FA|SP|SU|S1|S2|WI|WB)(WZ|W)?$/);
  if (cloudMatch) {
    const year = parseInt(cloudMatch[1], 10);
    const season = seasonMap[cloudMatch[2]] || 'OT';
    const isWenzhou = Boolean(cloudMatch[3]) || /wenzhou/i.test(label);
    return { year, season, isWenzhou, rank: year * 10 + seasonRankMap[season] };
  }

  // 兼容旧版斜杠编码（如 27/SPWZ, 25/FA）
  const match = raw.match(/^(\d{2})\/([A-Z0-9]{2})(WZ)?$/);
  if (match) {
    const year = 2000 + parseInt(match[1], 10);
    const season = seasonMap[match[2]] || 'OT';
    const isWenzhou = Boolean(match[3]) || /wenzhou/i.test(label);
    return { year, season, isWenzhou, rank: year * 10 + seasonRankMap[season] };
  }

  const text = String(label || '');
  const yearMatch = text.match(/\b(20\d{2})\b/);
  if (!yearMatch) return null;
  const year = parseInt(yearMatch[1], 10);
  let season = 'OT';
  if (/spring/i.test(text)) season = 'SP';
  else if (/fall/i.test(text)) season = 'FA';
  else if (/winter/i.test(text)) season = 'WB';
  else if (/summer\s*ii|summer\s*2/i.test(text)) season = 'S2';
  else if (/summer/i.test(text)) season = 'S1';
  return { year, season, isWenzhou: /wenzhou/i.test(text), rank: year * 10 + seasonRankMap[season] };
}

/**
 * 根据当前日期动态推算目标默认学期（例如 10-12 月指向次年春季，1-4 月指向当年春季，5-9 月指向当年秋季），
 * 并从 KeanWISE 返回的实时学期列表中优先匹配温州肯恩（WZ）对应学期；若尚未开放则回退到最新可用温肯主学期。
 * @param {Array<{code:string, label:string, isWenzhou:boolean, rank:number}>} terms 可用学期列表
 * @param {Date} [now] 当前日期对象（便于单测）
 * @returns {string} 推荐默认学期编码
 */
function pickDefaultTerm(terms, now = new Date()) {
  if (!Array.isArray(terms) || !terms.length) return '';
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  let targetYear = year;
  let targetSeason = 'SP';
  if (month >= 10) {
    targetYear = year + 1;
    targetSeason = 'SP';
  } else if (month <= 4) {
    targetYear = year;
    targetSeason = 'SP';
  } else {
    targetYear = year;
    targetSeason = 'FA';
  }

  const parsed = terms.map(t => ({ ...t, meta: parseTermCode(t.code, t.label) }));
  // 1. 优先精确匹配目标年份 + 目标季节 + 温州校区
  const exactWz = parsed.find(t => t.meta && t.meta.year === targetYear && t.meta.season === targetSeason && t.meta.isWenzhou);
  if (exactWz) return exactWz.code;
  // 2. 次选目标年份 + 目标季节任意校区
  const exactAny = parsed.find(t => t.meta && t.meta.year === targetYear && t.meta.season === targetSeason);
  if (exactAny) return exactAny.code;
  // 3. 回退到最新可用的温州校区主学期（Spring / Fall）
  const wzMain = parsed
    .filter(t => t.meta && t.meta.isWenzhou && (t.meta.season === 'SP' || t.meta.season === 'FA'))
    .sort((a, b) => b.meta.rank - a.meta.rank);
  if (wzMain.length) return wzMain[0].code;
  // 4. 回退到最新可用温州校区任意学期
  const wzAny = parsed.filter(t => t.meta && t.meta.isWenzhou).sort((a, b) => b.meta.rank - a.meta.rank);
  if (wzAny.length) return wzAny[0].code;
  // 5. 最终回退到按时间排序的最新学期
  const sorted = parsed.filter(t => t.meta).sort((a, b) => b.meta.rank - a.meta.rank);
  return sorted[0]?.code || terms[0].code;
}

/**
 * 解析 KeanWISE 的 .NET 日期字符串 "/Date(1739682000000)/" 或普通日期字符串为 YYYY-MM-DD。
 * @param {string} raw 原始日期字符串
 * @returns {string} YYYY-MM-DD 或空字符串
 */
function parseDotNetDate(raw) {
  if (!raw) return '';
  const str = String(raw);
  const msMatch = str.match(/\/Date\((-?\d+)\)\//);
  if (msMatch) {
    const ms = Number(msMatch[1]);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
  }
  const iso = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const slash = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) {
    return `${slash[3]}-${slash[1].padStart(2, '0')}-${slash[2].padStart(2, '0')}`;
  }
  return '';
}

/**
 * 将 "10:00:00" 或 "10:00 AM" 解析为当天从 00:00 起的分钟数。
 * @param {string} timeStr 时间文本
 * @returns {number|null} 分钟数（0-1439）或 null
 */
function parseTimeToMinutes(timeStr) {
  if (!timeStr) return null;
  const s = String(timeStr).trim();
  const hms = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hms) {
    const h = parseInt(hms[1], 10);
    const m = parseInt(hms[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return h * 60 + m;
  }
  const ampm = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const m = parseInt(ampm[2], 10);
    const meridiem = ampm[3].toUpperCase();
    if (meridiem === 'PM' && h < 12) h += 12;
    if (meridiem === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  }
  return null;
}

/**
 * 规范化单个课程 section 的上课时间列表。
 * @param {object} rawSection KeanWISE 原始 section 对象
 * @returns {Array<object>} 标准化上课时间数组
 */
function normalizeMeetings(rawSection) {
  const formatted = Array.isArray(rawSection?.FormattedMeetingTimes) ? rawSection.FormattedMeetingTimes : [];
  const results = [];
  for (const mt of formatted) {
    const days = Array.isArray(mt.Days) ? mt.Days.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6) : [];
    const startMin = parseTimeToMinutes(mt.StartTime) ?? parseTimeToMinutes(mt.StartTimeDisplay);
    const endMin = parseTimeToMinutes(mt.EndTime) ?? parseTimeToMinutes(mt.EndTimeDisplay);
    const roomParts = [mt.BuildingDisplay, mt.RoomDisplay].filter(Boolean);
    const room = roomParts.length ? roomParts.join(' ') : String(mt.Room || '').replace(/\*/g, ' ').trim();
    const isOnline = Boolean(mt.IsOnline) || /online/i.test(mt.InstructionalMethodDisplay || '');
    const isTbd = Boolean(mt.ShowTBD) || !days.length || startMin === null || endMin === null;
    results.push({
      days,
      daysDisplay: String(mt.DaysOfWeekDisplay || '').trim(),
      startMin,
      endMin,
      startTime: String(mt.StartTimeDisplay || '').trim(),
      endTime: String(mt.EndTimeDisplay || '').trim(),
      method: String(mt.InstructionalMethodDisplay || mt.InstructionalMethodCode || '').trim(),
      room,
      isOnline,
      isTbd,
      startDate: parseDotNetDate(mt.StartDate),
      endDate: parseDotNetDate(mt.EndDate)
    });
  }
  return results;
}

/**
 * 将 KeanWISE 原始 Section 记录转换为前端统一的精简数据结构。
 * @param {object} raw KeanWISE SearchAsync 返回的单条 Section
 * @returns {object} 标准化 section 对象
 */
function normalizeSection(raw) {
  const course = raw?.Course || {};
  const sectionName = String(raw?.SectionNameDisplay || '').trim();
  const parts = sectionName.split('*');
  const subject = String(course.SubjectCode || parts[0] || '').trim().toUpperCase();
  const number = String(course.Number || parts[1] || '').trim().toUpperCase();
  const sectionNumber = String(raw?.Number || parts[2] || '').trim().toUpperCase();
  const courseCode = subject && number ? `${subject} ${number}` : String(raw?.CourseName || sectionName).replace(/\*/g, ' ').trim();
  const credits = Number.isFinite(Number(raw?.MinimumCredits))
    ? Number(raw.MinimumCredits)
    : Number.isFinite(Number(course.MinimumCredits))
      ? Number(course.MinimumCredits)
      : 0;
  const maxCredits = Number.isFinite(Number(raw?.MaximumCredits)) ? Number(raw.MaximumCredits) : null;
  const available = Number.isFinite(Number(raw?.Available)) ? Number(raw.Available) : null;
  const capacity = Number.isFinite(Number(raw?.Capacity)) ? Number(raw.Capacity) : null;
  const waitlisted = Number.isFinite(Number(raw?.Waitlisted)) ? Number(raw.Waitlisted) : 0;
  const facultyFromDetails = Array.isArray(raw?.InstructorDetails)
    ? raw.InstructorDetails.map(d => String(d?.FacultyNameFull || d?.FacultyNameDisplay || d?.FacultyName || '').trim()).filter(Boolean)
    : [];
  const facultyFromDisplay = Array.isArray(raw?.FacultyDisplay)
    ? raw.FacultyDisplay.map(s => String(s || '').trim()).filter(Boolean)
    : [];
  const faculty = facultyFromDetails.length ? [...new Set(facultyFromDetails)] : facultyFromDisplay;
  const meetings = normalizeMeetings(raw);
  const isHonors = /^WHS/i.test(sectionNumber) || /\*WHS/i.test(sectionName) || /\bhonors\b/i.test(String(raw?.SectionTitleDisplay || raw?.Title || ''));
  const termCode = String(raw?.TermId || raw?.Term?.Code || '').trim();
  const termLabel = String(raw?.TermDisplay || raw?.Term?.Description || termCode).trim();

  return {
    sectionId: String(raw?.Id || `${termCode}:${sectionName}`),
    termCode,
    termLabel,
    subject,
    number,
    courseCode,
    sectionNumber,
    sectionName: sectionName || `${subject}*${number}*${sectionNumber}`,
    title: String(raw?.SectionTitleDisplay || raw?.Title || course.Title || '').trim(),
    description: String(raw?.CourseDescription || course.Description || '').trim().slice(0, 1200),
    credits,
    maxCredits,
    faculty,
    available,
    capacity,
    waitlisted,
    waitlistAvailable: Boolean(raw?.WaitlistAvailable),
    availabilityStatus: String(raw?.AvailabilityStatusDisplay || '').trim(),
    academicLevel: String(raw?.AcademicLevel || '').trim(),
    synonym: String(raw?.Synonym || '').trim(),
    locationCode: String(raw?.LocationCode || raw?.Location || '').trim(),
    location: String(raw?.LocationDisplay || '').trim(),
    startDate: parseDotNetDate(raw?.StartDate) || parseDotNetDate(raw?.StartDateDisplay),
    endDate: parseDotNetDate(raw?.EndDate) || parseDotNetDate(raw?.EndDateDisplay),
    comments: String(raw?.Comments || '').trim().slice(0, 500),
    isHonors,
    meetings
  };
}

/**
 * 提取响应头中的 Set-Cookie 列表并拼成 Cookie 请求头字符串。
 * @param {Response} response Fetch 响应对象
 * @returns {string} Cookie 头内容
 */
function extractCookieHeader(response) {
  const list = typeof response.headers?.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : (response.headers?.get('set-cookie') ? [response.headers.get('set-cookie')] : []);
  return list
    .map(c => String(c || '').split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
}

/**
 * 在发起上游请求前执行冷却检查与温和限频，避免高频请求触发 KeanWISE 风控。
 * @returns {Promise<void>}
 */
async function throttleUpstream() {
  const now = Date.now();
  if (runtime.cooldownUntil > now) {
    const err = new Error('KEANWISE_COOLDOWN');
    err.status = 429;
    err.retryAfterSeconds = toSeconds(runtime.cooldownUntil - now);
    throw err;
  }
  const elapsed = now - runtime.lastUpstreamAt;
  if (elapsed < MIN_UPSTREAM_INTERVAL_MS) {
    await delay(MIN_UPSTREAM_INTERVAL_MS - elapsed);
  }
  runtime.lastUpstreamAt = Date.now();
}

/**
 * 当上游返回 403 或 429 时触发指数级冷却退避（15s -> 30s -> 60s -> 120s），并清理旧访客令牌。
 * @param {number} status 上游 HTTP 状态码
 * @returns {number} 本次冷却时长（秒）
 */
function triggerCooldown(status) {
  runtime.cooldownStep = Math.min(runtime.cooldownStep + 1, 4);
  const seconds = 15 * (2 ** (runtime.cooldownStep - 1));
  runtime.cooldownUntil = Date.now() + seconds * 1000;
  if (status === 403) runtime.guestSession = null;
  return seconds;
}

/**
 * 请求成功时重置冷却计数。
 */
function clearCooldown() {
  runtime.cooldownStep = 0;
  runtime.cooldownUntil = 0;
}

/**
 * 访问 KeanWISE 公开课程目录首页并提取访客 __RequestVerificationToken 与会话 Cookie（不登录任何账号）。
 * @param {Function} fetchImpl Fetch 实现（便于测试注入）
 * @param {boolean} [forceRefresh] 是否强制刷新令牌
 * @returns {Promise<{token:string, cookie:string, fetchedAt:number}>}
 */
async function getGuestSession(fetchImpl = fetch, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && runtime.guestSession && (now - runtime.guestSession.fetchedAt) < GUEST_SESSION_TTL_MS) {
    return runtime.guestSession;
  }
  await throttleUpstream();
  const res = await fetchImpl(CATALOG_PAGE_URL, {
    method: 'GET',
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (res.status === 403 || res.status === 429) {
    const retryAfterSeconds = triggerCooldown(res.status);
    const err = new Error(`KEANWISE_BLOCKED_${res.status}`);
    err.status = res.status;
    err.retryAfterSeconds = retryAfterSeconds;
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`KEANWISE_PAGE_HTTP_${res.status}`);
    err.status = res.status;
    throw err;
  }
  const cookie = extractCookieHeader(res);
  const html = await res.text();
  const token = html.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/)?.[1]
    || html.match(/value="([^"]+)"[^>]*name="__RequestVerificationToken"/)?.[1];
  if (!token) {
    throw new Error('KEANWISE_GUEST_TOKEN_MISSING');
  }
  clearCooldown();
  runtime.guestSession = { token, cookie, fetchedAt: Date.now() };
  return runtime.guestSession;
}

/**
 * 构造发送给 KeanWISE AJAX 接口的公共请求头。
 * @param {{token:string, cookie:string}} session 访客会话
 * @returns {object} HTTP 请求头对象
 */
function buildAjaxHeaders(session) {
  return {
    'User-Agent': USER_AGENT,
    Cookie: session.cookie,
    __RequestVerificationToken: session.token,
    'X-Requested-With': 'XMLHttpRequest',
    Accept: 'application/json, text/javascript, */*; q=0.01',
    'Content-Type': 'application/json; charset=UTF-8',
    Referer: CATALOG_PAGE_URL
  };
}

/**
 * 获取 KeanWISE 公开目录元数据（全部可用学期、全部学科、校区列表与动态默认学期），带中心化缓存与失败兜底。
 * @param {object} [options] 可选项
 * @param {Function} [options.fetchImpl] 自定义 fetch
 * @param {Date} [options.now] 当前时间
 * @returns {Promise<{terms:Array, subjects:Array, locations:Array, defaultTerm:string, cachedAt:string, stale:boolean, warning?:string}>}
 */
async function fetchCatalogMeta({ fetchImpl = fetch, now = new Date() } = {}) {
  const nowMs = now.getTime();
  if (runtime.metaCache && (nowMs - runtime.metaCache.savedAt) < META_CACHE_TTL_MS) {
    return {
      ...runtime.metaCache.data,
      defaultTerm: pickDefaultTerm(runtime.metaCache.data.terms, now),
      cachedAt: new Date(runtime.metaCache.savedAt).toISOString(),
      stale: false
    };
  }
  if (runtime.inFlightMeta) return runtime.inFlightMeta;

  runtime.inFlightMeta = (async () => {
    try {
      const session = await getGuestSession(fetchImpl);
      await throttleUpstream();
      let res = await fetchImpl(ADVANCED_SEARCH_URL, {
        method: 'GET',
        headers: buildAjaxHeaders(session),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      if (res.status === 400 || res.status === 401) {
        const fresh = await getGuestSession(fetchImpl, true);
        await throttleUpstream();
        res = await fetchImpl(ADVANCED_SEARCH_URL, {
          method: 'GET',
          headers: buildAjaxHeaders(fresh),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
      }
      if (res.status === 403 || res.status === 429) {
        const retryAfterSeconds = triggerCooldown(res.status);
        const err = new Error(`KEANWISE_BLOCKED_${res.status}`);
        err.status = res.status;
        err.retryAfterSeconds = retryAfterSeconds;
        throw err;
      }
      if (!res.ok) throw new Error(`KEANWISE_META_HTTP_${res.status}`);

      const raw = await res.json();
      clearCooldown();

      const allTerms = (Array.isArray(raw?.Terms) ? raw.Terms : [])
        .map(t => {
          const code = String(t?.Code || t?.Item1 || t?.Value || '').trim();
          const label = String(t?.Description || t?.Item2 || code).trim();
          const meta = parseTermCode(code, label);
          return { code, label, isWenzhou: Boolean(meta?.isWenzhou), rank: meta?.rank || 0 };
        })
        .filter(t => t.code);
      const terms = allTerms
        .sort((a, b) => (b.rank - a.rank) || (Number(b.isWenzhou) - Number(a.isWenzhou)) || a.label.localeCompare(b.label));

      const subjects = (Array.isArray(raw?.Subjects) ? raw.Subjects : [])
        .filter(s => s && (s.Code || s.Value) && s.ShowInCourseSearch !== false)
        .map(s => ({
          code: String(s.Code || s.Value).trim().toUpperCase(),
          name: String(s.Description || s.Code || s.Value).trim()
        }))
        .sort((a, b) => a.code.localeCompare(b.code));

      const locations = (Array.isArray(raw?.Locations) ? raw.Locations : [])
        .map(l => ({ code: String(l?.Code || l?.Item1 || l?.Value || '').trim(), name: String(l?.Description || l?.Item2 || '').trim() }))
        .filter(l => l.code);

      const defaultTerm = pickDefaultTerm(terms, now);
      const data = { terms, subjects, locations, defaultTerm };
      const savedAt = Date.now();
      runtime.metaCache = { data, savedAt };
      return { ...data, cachedAt: new Date(savedAt).toISOString(), stale: false };
    } catch (err) {
      if (runtime.metaCache && (Date.now() - runtime.metaCache.savedAt) < STALE_CACHE_MAX_MS) {
        return {
          ...runtime.metaCache.data,
          defaultTerm: pickDefaultTerm(runtime.metaCache.data.terms, now),
          cachedAt: new Date(runtime.metaCache.savedAt).toISOString(),
          stale: true,
          warning: err.retryAfterSeconds
            ? `KeanWISE 请求受限，正在冷却（约 ${err.retryAfterSeconds} 秒），当前展示上次缓存数据。`
            : 'KeanWISE 暂时无法连接，当前展示上次缓存数据。'
        };
      }
      throw err;
    } finally {
      runtime.inFlightMeta = null;
    }
  })();

  return runtime.inFlightMeta;
}

/**
 * 规范化前端查询参数并生成稳定的中心化缓存键。
 * @param {object} query 原始查询参数
 * @returns {object} 规范化后的查询条件与缓存键
 */
function normalizeQuery(query = {}) {
  const term = String(query.term || '').trim().slice(0, 24);
  const subject = String(query.subject || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const keyword = String(query.keyword || '').trim().slice(0, 60);
  const courseNumber = String(query.courseNumber || '').trim().toUpperCase().replace(/[^A-Z0-9\s*-]/g, '').slice(0, 24);
  const sectionNumber = String(query.sectionNumber || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
  const instructor = String(query.instructor || '').trim().slice(0, 60);
  const seatStatus = ['open', 'closed'].includes(String(query.seatStatus || '')) ? String(query.seatStatus) : '';
  const openOnly = seatStatus === 'open' || query.openOnly === true || query.openOnly === '1' || query.openOnly === 'true';
  const honorsOnly = query.honorsOnly === true || query.honorsOnly === '1' || query.honorsOnly === 'true';
  const timeSlot = ['morning', 'afternoon', 'evening'].includes(String(query.timeSlot || ''))
    ? String(query.timeSlot) : '';
  const location = String(query.location || '').trim().toUpperCase().slice(0, 12);
  const facultyId = String(query.facultyId || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  const page = Math.max(1, Math.min(80, parseInt(query.page, 10) || 1));
  const pageSize = Math.max(10, Math.min(100, parseInt(query.pageSize, 10) || 50));

  // KeanWISE 服务端按本科（UG）+ 学期/学科/关键词/教师ID/校区/分页缓存，
  // 选中科目或关键词/教师时自动拉取全部分页，确保任何条件下都不会漏课。
  const upstreamKeyword = keyword || (!subject && courseNumber ? courseNumber : '') || '';
  const fetchAllPages = Boolean(subject || upstreamKeyword || facultyId);
  const upstreamKey = JSON.stringify({ term, subject, upstreamKeyword, facultyId, location, page: fetchAllPages ? 1 : page, pageSize, fetchAllPages, level: 'UG' });
  return { term, subject, keyword, courseNumber, sectionNumber, instructor, facultyId, seatStatus, openOnly, honorsOnly, timeSlot, location, page, pageSize, upstreamKeyword, fetchAllPages, upstreamKey };
}

/**
 * 根据时间段（上午 <12:00，下午 12:00-17:59，晚上 >=18:00）判断某 section 是否命中。
 * @param {object} section 标准化 section
 * @param {string} slot 'morning'|'afternoon'|'evening'|''
 * @returns {boolean} 是否匹配
 */
function matchesTimeSlot(section, slot) {
  if (!slot) return true;
  const meetings = Array.isArray(section.meetings) ? section.meetings : [];
  return meetings.some(m => {
    if (m.isTbd || m.startMin === null) return false;
    if (slot === 'morning') return m.startMin < 12 * 60;
    if (slot === 'afternoon') return m.startMin >= 12 * 60 && m.startMin < 18 * 60;
    if (slot === 'evening') return m.startMin >= 18 * 60;
    return true;
  });
}

/**
 * 判断标准化 section 是否属于本科课程（排除研究生 GR / 博士 DR 课程）。
 * @param {object} sec 标准化 section
 * @returns {boolean}
 */
function isUndergraduateSection(sec) {
  const lvl = String(sec?.academicLevel || '').trim().toUpperCase();
  if (lvl && /^(GR|GRAD|GRADUATE|DR|DOC|DOCTORAL|PB)/.test(lvl)) return false;
  const num = parseInt(String(sec?.number || '').match(/\d+/)?.[0] || '', 10);
  if (Number.isFinite(num) && num >= 5000 && !lvl.startsWith('UG') && !lvl.startsWith('UNDER')) return false;
  return true;
}

/**
 * 在标准化 section 列表上应用本地叠加筛选（本科限定、老师、课程号、班级、仅看空位、时间段）。
 * @param {Array<object>} sections 标准化 section 列表
 * @param {object} q 规范化查询条件
 * @returns {Array<object>} 过滤后的 section 列表
 */
function applyLocalFilters(sections, q) {
  return sections.filter(sec => {
    if (!isUndergraduateSection(sec)) return false;
    if (q.subject && sec.subject !== q.subject) return false;
    if (q.keyword) {
      const needle = q.keyword.toUpperCase();
      const compact = needle.replace(/[\s*-]+/g, '');
      const hay = `${sec.courseCode} ${sec.sectionName} ${sec.title} ${(sec.faculty || []).join(' ')}`.toUpperCase();
      const compactHay = `${sec.subject}${sec.number}${sec.sectionNumber}`.toUpperCase();
      if (!hay.includes(needle) && !compactHay.includes(compact)) return false;
    }
    if (q.courseNumber) {
      const needle = q.courseNumber.replace(/[\s*-]+/g, '').toUpperCase();
      const hay = `${sec.subject}${sec.number}`.toUpperCase();
      const exactNum = String(sec.number || '').toUpperCase();
      if (exactNum !== needle && !hay.includes(needle) && !exactNum.includes(needle)) return false;
    }
    if (q.sectionNumber) {
      const needle = q.sectionNumber.toUpperCase();
      if (sec.sectionNumber.toUpperCase() !== needle && !sec.sectionNumber.toUpperCase().includes(needle)) return false;
    }
    if (q.instructor) {
      const needle = q.instructor.toLowerCase();
      const facText = (sec.faculty || []).join(' ').toLowerCase();
      if (!facText.includes(needle)) return false;
    }
    if (q.openOnly && !(Number.isFinite(sec.available) && sec.available > 0)) return false;
    if (q.seatStatus === 'closed' && Number.isFinite(sec.available) && sec.available > 0) return false;
    if (q.honorsOnly && !sec.isHonors) return false;
    if (q.timeSlot && !matchesTimeSlot(sec, q.timeSlot)) return false;
    return true;
  });
}

/**
 * 清理超出容量上限的旧搜索缓存条目，避免内存无限增长。
 */
function pruneSearchCache() {
  if (runtime.searchCache.size <= MAX_CACHE_ENTRIES) return;
  const entries = [...runtime.searchCache.entries()].sort((a, b) => a[1].savedAt - b[1].savedAt);
  const removeCount = runtime.searchCache.size - MAX_CACHE_ENTRIES;
  for (let i = 0; i < removeCount; i++) {
    runtime.searchCache.delete(entries[i][0]);
  }
}

/**
 * 查询 KeanWISE 公开课程目录，支持按学期、学科、课程号、老师、空位、荣誉班、时间段筛选与分页。
 * 同查询短时间复用中心化缓存；上游异常或冷却时回退上次缓存并标注数据时间。
 * @param {object} rawQuery 查询参数
 * @param {object} [options] 可选项（如 fetchImpl、now）
 * @returns {Promise<object>} 标准化搜索结果
 */
async function searchCatalog(rawQuery = {}, { fetchImpl = fetch, now = new Date() } = {}) {
  const q = normalizeQuery(rawQuery);

  // 如果未显式指定学期，先获取元数据并动态解析默认学期
  let effectiveTerm = q.term;
  let metaInfo = null;
  if (!effectiveTerm) {
    metaInfo = await fetchCatalogMeta({ fetchImpl, now });
    effectiveTerm = metaInfo.defaultTerm || '';
  }

  // 若按教师姓名筛选但未传 facultyId，尝试从该学期已缓存的全体教师映射表反查 facultyId，实现跨页全量检索
  let resolvedFacultyId = q.facultyId;
  if (!resolvedFacultyId && q.instructor && effectiveTerm) {
    const facMap = runtime.termFacultyCache.get(effectiveTerm);
    if (facMap) {
      resolvedFacultyId = facMap.get(q.instructor.toLowerCase()) || '';
    }
  }
  const fetchAllPages = Boolean(q.subject || q.upstreamKeyword || resolvedFacultyId);

  const effectiveQuery = {
    ...q,
    term: effectiveTerm,
    facultyId: resolvedFacultyId,
    fetchAllPages,
    upstreamKey: JSON.stringify({
      term: effectiveTerm,
      subject: q.subject,
      upstreamKeyword: q.upstreamKeyword,
      facultyId: resolvedFacultyId,
      location: q.location,
      page: fetchAllPages ? 1 : q.page,
      pageSize: q.pageSize,
      fetchAllPages,
      level: 'UG'
    })
  };

  /** 根据全量标准化 sections 提取供前端级联下拉框使用的课程编号与班级元数据。 */
  function buildCascadeMeta(allSections) {
    const courseMap = new Map();
    const sectionSet = new Set();
    const byCourse = {};
    for (const sec of allSections) {
      if (!isUndergraduateSection(sec)) continue;
      if (sec.number) {
        if (!courseMap.has(sec.number)) {
          courseMap.set(sec.number, { number: sec.number, courseCode: sec.courseCode, title: sec.title });
        }
        if (sec.sectionNumber) {
          if (!byCourse[sec.number]) byCourse[sec.number] = [];
          if (!byCourse[sec.number].includes(sec.sectionNumber)) byCourse[sec.number].push(sec.sectionNumber);
        }
      }
      if (sec.sectionNumber) sectionSet.add(sec.sectionNumber);
    }
    for (const arr of Object.values(byCourse)) arr.sort((a, b) => a.localeCompare(b));
    return {
      courses: [...courseMap.values()].sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true })),
      sections: [...sectionSet].sort((a, b) => a.localeCompare(b)),
      sectionsByCourse: byCourse
    };
  }

  const cached = runtime.searchCache.get(effectiveQuery.upstreamKey);
  const nowMs = Date.now();
  if (cached && (nowMs - cached.savedAt) < SEARCH_CACHE_TTL_MS) {
    const filtered = applyLocalFilters(cached.data.sections, effectiveQuery);
    return {
      ...cached.data,
      sections: filtered,
      filteredCount: filtered.length,
      totalItems: effectiveQuery.fetchAllPages ? filtered.length : cached.data.totalItems,
      totalPages: effectiveQuery.fetchAllPages ? (filtered.length ? 1 : 0) : cached.data.totalPages,
      cascade: buildCascadeMeta(cached.data.sections),
      cached: true,
      stale: false,
      cachedAt: new Date(cached.savedAt).toISOString()
    };
  }

  if (runtime.inFlightSearches.has(effectiveQuery.upstreamKey)) {
    const shared = await runtime.inFlightSearches.get(effectiveQuery.upstreamKey);
    const filtered = applyLocalFilters(shared.sections, effectiveQuery);
    return {
      ...shared,
      sections: filtered,
      filteredCount: filtered.length,
      totalItems: effectiveQuery.fetchAllPages ? filtered.length : shared.totalItems,
      totalPages: effectiveQuery.fetchAllPages ? (filtered.length ? 1 : 0) : shared.totalPages,
      cascade: buildCascadeMeta(shared.sections)
    };
  }

  const runPromise = (async () => {
    try {
      let session = await getGuestSession(fetchImpl);

      /** 向 KeanWISE PostSearchCriteria 请求指定页码（仅本科 UG）。 */
      async function fetchPage(pageNum) {
        const searchParams = {
          keyword: effectiveQuery.upstreamKeyword || null,
          terms: effectiveTerm ? [effectiveTerm] : [],
          subjects: effectiveQuery.subject ? [effectiveQuery.subject] : [],
          academicLevels: ['UG'],
          faculty: effectiveQuery.facultyId ? [effectiveQuery.facultyId] : [],
          locations: effectiveQuery.location ? [effectiveQuery.location] : [],
          openSections: null,
          pageNumber: pageNum,
          quantityPerPage: effectiveQuery.pageSize,
          sortOn: 'None',
          sortDirection: 'Ascending',
          searchResultsView: 'SectionListing'
        };

        await throttleUpstream();
        let res = await fetchImpl(SEARCH_ASYNC_URL, {
          method: 'POST',
          headers: buildAjaxHeaders(session),
          body: JSON.stringify(searchParams),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });

        if (res.status === 400 || res.status === 401) {
          session = await getGuestSession(fetchImpl, true);
          await throttleUpstream();
          res = await fetchImpl(SEARCH_ASYNC_URL, {
            method: 'POST',
            headers: buildAjaxHeaders(session),
            body: JSON.stringify(searchParams),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
          });
        }

        if (res.status === 403 || res.status === 429) {
          const retryAfterSeconds = triggerCooldown(res.status);
          const err = new Error(`KEANWISE_BLOCKED_${res.status}`);
          err.status = res.status;
          err.retryAfterSeconds = retryAfterSeconds;
          throw err;
        }
        if (!res.ok) throw new Error(`KEANWISE_SEARCH_HTTP_${res.status}`);
        clearCooldown();
        return res.json();
      }

      const raw = await fetchPage(effectiveQuery.fetchAllPages ? 1 : effectiveQuery.page);
      let allRawSections = Array.isArray(raw?.Sections) ? [...raw.Sections] : [];
      const upstreamTotalPages = Number(raw?.TotalPages) || (allRawSections.length ? 1 : 0);

      // 当选定科目/关键词/教师时，自动拉取剩余全部分页，确保该条件下的全部本科课程完整显示
      if (effectiveQuery.fetchAllPages && upstreamTotalPages > 1) {
        const capPages = Math.min(upstreamTotalPages, MAX_AUTO_FETCH_PAGES);
        for (let p = 2; p <= capPages; p++) {
          try {
            const nextRaw = await fetchPage(p);
            if (Array.isArray(nextRaw?.Sections) && nextRaw.Sections.length) {
              allRawSections.push(...nextRaw.Sections);
            }
          } catch {
            break;
          }
        }
      }

      // 按 sectionId 去重并过滤保留本科课程
      const seenIds = new Set();
      const sections = [];
      for (const item of allRawSections) {
        const normSec = normalizeSection(item);
        if (!isUndergraduateSection(normSec)) continue;
        if (seenIds.has(normSec.sectionId)) continue;
        seenIds.add(normSec.sectionId);
        sections.push(normSec);
      }

      const facultyList = (Array.isArray(raw?.Faculty) ? raw.Faculty : []).map(f => ({
        id: String(f.Value || '').trim(),
        name: String(f.Description || f.Value || '').trim(),
        count: Number(f.Count) || 0
      })).filter(f => f.name).sort((a, b) => a.name.localeCompare(b.name));

      // 缓存该学期全体教师姓名 -> facultyId 映射，供无科目筛选时直接按教师全量查询
      if (effectiveTerm && !effectiveQuery.subject && !effectiveQuery.facultyId && facultyList.length) {
        const map = new Map();
        for (const f of facultyList) {
          if (f.id && f.name) map.set(f.name.toLowerCase(), f.id);
        }
        runtime.termFacultyCache.set(effectiveTerm, map);
      }

      const facets = {
        subjects: (Array.isArray(raw?.Subjects) ? raw.Subjects : []).map(s => ({
          code: String(s.Value || '').trim().toUpperCase(),
          name: String(s.Description || s.Value || '').trim(),
          count: Number(s.Count) || 0
        })).filter(s => s.code),
        terms: (Array.isArray(raw?.TermFilters) ? raw.TermFilters : []).map(t => ({
          code: String(t.Value || '').trim(),
          label: String(t.Description || t.Value || '').trim(),
          count: Number(t.Count) || 0
        })).filter(t => t.code),
        faculty: facultyList
      };

      const savedAt = Date.now();
      const baseData = {
        term: effectiveTerm,
        page: effectiveQuery.fetchAllPages ? 1 : (Number(raw?.CurrentPageIndex) || effectiveQuery.page),
        pageSize: Number(raw?.PageSize) || effectiveQuery.pageSize,
        totalItems: Number(raw?.TotalItems) || sections.length,
        totalPages: effectiveQuery.fetchAllPages ? (sections.length ? 1 : 0) : upstreamTotalPages,
        sections,
        facets,
        defaultTerm: metaInfo?.defaultTerm || effectiveTerm
      };

      runtime.searchCache.set(effectiveQuery.upstreamKey, { data: baseData, savedAt });
      pruneSearchCache();

      const filtered = applyLocalFilters(sections, effectiveQuery);
      return {
        ...baseData,
        sections: filtered,
        filteredCount: filtered.length,
        totalItems: effectiveQuery.fetchAllPages ? filtered.length : baseData.totalItems,
        totalPages: effectiveQuery.fetchAllPages ? (filtered.length ? 1 : 0) : baseData.totalPages,
        cascade: buildCascadeMeta(sections),
        cached: false,
        stale: false,
        cachedAt: new Date(savedAt).toISOString()
      };
    } catch (err) {
      if (cached && (Date.now() - cached.savedAt) < STALE_CACHE_MAX_MS) {
        const filtered = applyLocalFilters(cached.data.sections, effectiveQuery);
        return {
          ...cached.data,
          sections: filtered,
          filteredCount: filtered.length,
          cascade: buildCascadeMeta(cached.data.sections),
          cached: true,
          stale: true,
          cachedAt: new Date(cached.savedAt).toISOString(),
          warning: err.retryAfterSeconds
            ? `KeanWISE 请求频率受限，正在冷却（约 ${err.retryAfterSeconds} 秒），当前显示缓存结果。`
            : 'KeanWISE 暂时不可用，当前显示上次缓存结果。'
        };
      }
      throw err;
    } finally {
      runtime.inFlightSearches.delete(effectiveQuery.upstreamKey);
    }
  })();

  runtime.inFlightSearches.set(effectiveQuery.upstreamKey, runPromise);
  return runPromise;
}

/**
 * HTTP 接口处理器（GET /api/keanwise-catalog）。
 * 支持 mode=meta（返回学期、学科与动态默认学期）与 mode=search（默认，返回分页课程 section 列表）。
 * @param {object} request HTTP 请求对象
 * @param {object} response HTTP 响应对象
 */
async function handle(request, response) {
  const { applyCors } = require('./supabase');
  applyCors(request, response, 'GET, OPTIONS');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET, OPTIONS');
    return response.status(405).end();
  }
  response.setHeader('Cache-Control', 'public, max-age=30, s-maxage=90, stale-while-revalidate=300');

  const mode = String(request.query?.mode || 'search').toLowerCase();
  try {
    if (mode === 'meta') {
      const meta = await fetchCatalogMeta();
      return response.status(200).json({ ok: true, ...meta });
    }
    const result = await searchCatalog(request.query || {});
    return response.status(200).json({ ok: true, ...result });
  } catch (err) {
    const status = err.status === 429 || err.status === 403 ? 503 : 502;
    return response.status(status).json({
      ok: false,
      error: err.retryAfterSeconds
        ? `KeanWISE 正在冷却退避中，请约 ${err.retryAfterSeconds} 秒后再试。`
        : '暂时无法连接 KeanWISE 公开课程目录，请稍后重试。',
      retryAfterSeconds: err.retryAfterSeconds || null,
      cooldownUntil: runtime.cooldownUntil > Date.now() ? new Date(runtime.cooldownUntil).toISOString() : null
    });
  }
}

/**
 * 清空内存缓存与冷却状态（仅用于自动化测试）。
 */
function resetRuntimeForTest() {
  runtime.guestSession = null;
  runtime.metaCache = null;
  runtime.searchCache.clear();
  runtime.termFacultyCache.clear();
  runtime.lastUpstreamAt = 0;
  runtime.cooldownUntil = 0;
  runtime.cooldownStep = 0;
  runtime.inFlightMeta = null;
  runtime.inFlightSearches.clear();
}

module.exports = {
  handle,
  fetchCatalogMeta,
  searchCatalog,
  pickDefaultTerm,
  parseTermCode,
  parseDotNetDate,
  parseTimeToMinutes,
  normalizeSection,
  normalizeQuery,
  isUndergraduateSection,
  applyLocalFilters,
  matchesTimeSlot,
  resetRuntimeForTest,
  _runtime: runtime
};