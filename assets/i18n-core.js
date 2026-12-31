(() => {
  'use strict';

  const COOKIE_NAME = 'gpaway_lang';
  const STORAGE_KEY = 'gpaway_lang';
  const SMALL_WORDS = new Set(['of', 'in', 'and', 'to', 'for', 'the', 'a', 'an', 'on', 'with', 'from', 'by', 'at', 'or', 'as', 'vs', 'vs.']);
  const ROMAN = new Set(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']);
  const ACRONYMS = new Set([
    'ESL', 'GPA', 'AI', 'IT', 'GIS', 'CPA', 'CAD', '3D', '2D', 'US', 'U.S.', 'PR', 'HR',
    'UX', 'UI', 'SQL', 'HTML', 'CSS', 'JS', 'TV', 'STEM', 'MBA', 'VR', 'AR', 'API',
    'PDF', 'WKU', 'USA', 'UN', 'EU', 'CNCC', 'MATH', 'FIN', 'ACCT', 'ECON', 'CPS', 'PSY',
    'B2B', 'B2C', 'NGO', 'GDP', 'ESG', 'SEO', 'ERP', 'CRM', 'IoT', 'ML', 'NLP', 'AWS',
    'DNA', 'RNA', 'PCR', 'NMR', 'BIM', 'CFD', 'CNC', 'LAN', 'WAN', 'TCP', 'IP'
  ]);

  // 统一语言代码。
  function normalizeLang(v) {
    if (!v) return null;
    const s = String(v).trim().toLowerCase().replace(/_/g, '-');
    if (s === 'en' || s.startsWith('en-')) return 'en';
    if (
      s === 'zh-hant' || s.startsWith('zh-hant-') ||
      s === 'zh-tw' || s === 'zh-hk' || s === 'zh-mo' ||
      s === 'tc' || s === 'hant'
    ) return 'zh-Hant';
    if (s === 'zh' || s === 'zh-cn' || s === 'zh-hans' || s.startsWith('zh-hans-') || s === 'zh-sg' || s === 'sc' || s === 'hans' || s.startsWith('zh-')) {
      return 'zh';
    }
    return null;
  }

  // 检测浏览器语言。
  function detectBrowserLang(langs) {
    let raw = [];
    if (Array.isArray(langs)) {
      raw = langs;
    } else if (typeof navigator !== 'undefined') {
      if (Array.isArray(navigator.languages)) raw.push(...navigator.languages);
      if (navigator.language) raw.push(navigator.language);
    }
    const candidates = raw.map(v => String(v || '').trim()).filter(Boolean);
    if (!candidates.length) return 'zh';
    for (const tag of candidates) {
      const normalized = normalizeLang(tag);
      if (normalized) return normalized;
    }
    return 'en';
  }

  // 获取页面语言属性。
  function htmlLangAttr(lang) {
    if (lang === 'en') return 'en';
    if (lang === 'zh-Hant') return 'zh-Hant';
    return 'zh-CN';
  }

  // 读取语言Cookie。
  function readCookie(name) {
    try {
      const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : null;
    } catch {
      return null;
    }
  }

  // 写入语言Cookie。
  function writeCookie(name, value) {
    try {
      const host = location.hostname || '';
      const isProd = host === 'gpaway.cn' || host.endsWith('.gpaway.cn');
      const base = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax`;
      document.cookie = isProd ? `${base}; Domain=.gpaway.cn; Secure` : base;
    } catch { /* ignore cookie restrictions */ }
  }

  // 读取已保存语言。
  function readSavedLang() {
    const fromCookie = normalizeLang(readCookie(COOKIE_NAME));
    if (fromCookie) return fromCookie;
    try {
      const fromStore = normalizeLang(localStorage.getItem(STORAGE_KEY));
      if (fromStore) return fromStore;
    } catch {}
    return null;
  }

  // 判断是否为授权回调地址。
  function isOAuthCallbackUrl(url) {
    try {
      if (url.searchParams.has('code') || url.searchParams.has('state') || url.searchParams.has('error')) return true;
      if (/access_token=|#portal-return/.test(url.hash || '')) return true;
    } catch {}
    return false;
  }

  // 确保繁体字体就绪。
  function ensureTraditionalFont(lang) {
    if (lang !== 'zh-Hant' || typeof document === 'undefined') return;
    if (document.getElementById('gpaway-font-tc')) return;
    try {
      const link = document.createElement('link');
      link.id = 'gpaway-font-tc';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.loli.net/css2?family=Noto+Serif+TC:wght@400;600;700&display=swap';
      (document.head || document.documentElement).appendChild(link);
    } catch {}
  }

  // 确定初始语言。
  function detectInitialLang() {
    let fromUrl = null;
    let cleanUrl = false;
    try {
      const url = new URL(location.href);
      const q = normalizeLang(url.searchParams.get('lang'));
      const pathMatch = url.pathname.match(/^\/(en|zh-hant|tc|zh)(?:\/|$)/i);
      if (q) {
        fromUrl = q;
        url.searchParams.delete('lang');
        cleanUrl = true;
      } else if (pathMatch) {
        fromUrl = normalizeLang(pathMatch[1]);
        url.pathname = url.pathname.replace(/^\/(?:en|zh-hant|tc|zh)(?=\/|$)/i, '') || '/';
        cleanUrl = true;
      }
      if (fromUrl && cleanUrl) {
        writeCookie(COOKIE_NAME, fromUrl);
        try { localStorage.setItem(STORAGE_KEY, fromUrl); } catch {}
        if (!isOAuthCallbackUrl(url)) {
          try {
            const next = url.pathname + url.search + url.hash;
            history.replaceState(history.state, '', next);
          } catch {}
        }
      }
    } catch { /* ignore */ }

    if (fromUrl) return fromUrl;
    const saved = readSavedLang();
    if (saved) return saved;
    return detectBrowserLang();
  }

  let currentLang = 'zh';
  if (typeof document !== 'undefined' && typeof location !== 'undefined') {
    currentLang = detectInitialLang();
    document.documentElement.dataset.lang = currentLang;
    document.documentElement.lang = htmlLangAttr(currentLang);
    ensureTraditionalFont(currentLang);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('languagechange', () => {
        if (readSavedLang()) return;
        const next = detectBrowserLang();
        if (next === currentLang) return;
        currentLang = next;
        document.documentElement.dataset.lang = next;
        document.documentElement.lang = htmlLangAttr(next);
        ensureTraditionalFont(next);
        if (typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new CustomEvent('gpaway:langchange', { detail: { lang: next } }));
        }
        if (!document.getElementById('lang-toggle')) {
          location.reload();
        }
      });
    }
  }

  // 统一英文课程标题大小写。
  function toTitleCaseCourse(str) {
    if (!str) return '';
    return String(str)
      .split(/(\s+|[-:/&()])/)
      .map((tok, idx, arr) => {
        if (!tok || /^[\s\-:/&()]+$/.test(tok)) return tok;
        const upper = tok.toUpperCase();
        if (ROMAN.has(upper) || ACRONYMS.has(upper)) return upper;
        const lower = tok.toLowerCase();
        const isFirst = idx === 0;
        const prevSep = idx > 0 ? arr[idx - 1] : '';
        const afterMajorSep = prevSep === ':' || prevSep === '-' || prevSep === '/' || prevSep === '(';
        if (!isFirst && !afterMajorSep && SMALL_WORDS.has(lower)) return lower;
        if (/^[a-zA-Z]{1,4}\d+[a-zA-Z]?$/.test(tok)) return upper;
        return tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase();
      })
      .join('');
  }

  // 清理英文标题。
  function cleanEnTitle(raw) {
    if (!raw) return '';
    let s = String(raw).trim();
    s = s.replace(/\s*[（(][^）)]*(?:blan\s*ket|[\u4e00-\u9fff])[^）)]*[）)]?\s*$/i, '').trim();
    s = s.replace(/\s*[（(][^）)]*$/g, m => (/[\u4e00-\u9fff]|blan\s*ket/i.test(m) ? '' : m)).trim();
    s = s.replace(/\u3000/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (/[A-Z]{4,}/.test(s) && s === s.toUpperCase()) {
      s = toTitleCaseCourse(s);
    }
    return s;
  }

  // 应用语言选择。
  function setLang(nextLang, opts = {}) {
    const lang = normalizeLang(nextLang) || 'zh';
    currentLang = lang;
    if (typeof location !== 'undefined') {
      writeCookie(COOKIE_NAME, lang);
    }
    try { localStorage.setItem(STORAGE_KEY, lang); } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.lang = lang;
      document.documentElement.lang = htmlLangAttr(lang);
      ensureTraditionalFont(lang);
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('gpaway:langchange', { detail: { lang } }));
    }
    if (opts && opts.reload && typeof location !== 'undefined') {
      location.reload();
    }
    return lang;
  }

  // 获取当前语言。
  function getLang() {
    return currentLang;
  }

  // 判断是否使用英文。
  function isEn() {
    return currentLang === 'en';
  }

  // 判断是否为繁体中文。
  function isZhHant() {
    return currentLang === 'zh-Hant';
  }

  // 判断是否为中文。
  function isZh() {
    return currentLang === 'zh';
  }

  // 切换语言。
  function toggleLang(opts = {}) {
    const next = currentLang === 'zh' ? 'zh-Hant' : (currentLang === 'zh-Hant' ? 'en' : 'zh');
    return setLang(next, opts);
  }

  // Site rate limits supply a delay in seconds. A provider without a
  // duration should not appear to promise that a code will work in one minute.
  function retryAfterMessage(seconds) {
    const wait = Number(seconds);
    const known = Number.isSafeInteger(wait) && wait > 0 && wait <= 86400;
    const minutes = wait >= 60;
    const amount = minutes ? Math.ceil(wait / 60) : wait;
    if (isEn()) {
      if (!known) return 'Too many requests. Please try again later.';
      const unit = (minutes ? 'minute' : 'second') + (amount === 1 ? '' : 's');
      return 'Too many requests. Try again in ' + amount + ' ' + unit + '.';
    }
    if (isZhHant()) return known
      ? '操作過於頻繁，請在 ' + amount + (minutes ? ' 分鐘' : ' 秒') + '後重試。'
      : '操作過於頻繁，請稍後再試。';
    return known
      ? '操作过于频繁，请在 ' + amount + (minutes ? ' 分钟' : ' 秒') + '后重试。'
      : '操作过于频繁，请稍后再试。';
  }

  const api = { retryAfterMessage, getLang, setLang, toggleLang, isEn, isZhHant, isZh, toTitleCaseCourse, cleanEnTitle, normalizeLang, detectBrowserLang };
  if (typeof window !== 'undefined') {
    window.GPAwayI18n = Object.assign(window.GPAwayI18n || {}, api);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
