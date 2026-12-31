(() => {
  'use strict';

  const i18n = window.GPAwayI18n;
  if (!i18n) return;

  // 判断是否使用英文。
  const isEn = () => i18n.isEn();
  // 判断是否为繁体中文。
  const isZhHant = () => i18n.isZhHant?.() || i18n.getLang?.() === 'zh-Hant';
  // 转换为繁体。
  const toTC = text => (i18n.toTraditional ? i18n.toTraditional(text) : text);

  const dict = i18n.DICT_EN || {};
  const EXTRA_EXACT = {
    'GPAway 协议中心 · 公开文档': 'GPAway Legal Center · Public Documents',
    'GPAway 服务条款': 'GPAway Terms of Service',
    'GPAway 隐私权政策': 'GPAway Privacy Policy',
    'GPAway 隐私门户 · 个人数据权利中心': 'GPAway Privacy Portal · Personal Data Center',
    '欢迎访问 GPAway隐私门户': 'Welcome to the GPAway Privacy Portal',
    '欢迎访问 GPAway 隐私门户': 'Welcome to the GPAway Privacy Portal',
    '个人数据权利中心': 'Personal Data Center',
    '公开文档': 'Public Documents',
    '返回 GPAway': 'Back to GPAway',
    '已包含': 'Included',
    'GPAway 是由温州肯恩大学学生构建、面向本校学生的独立学业规划平台，非学校官方系统。': 'GPAway is an independent academic planning platform built by Wenzhou-Kean University students for students, and is not an official university system.',
    'GPAway 是由温州肯恩大学学生构建、面向本校学生的独立学业规划平台，非学校官方系统。如您无法访问账号，可前往': 'GPAway is an independent academic planning platform built by Wenzhou-Kean University students for students, and is not an official university system. If you cannot access your account, visit the ',
    '语言': 'Language',
    '切换界面与课程显示语言': 'Choose your display language across GPAway',
    '和': ' and ',
    '简体中文': '简体中文',
    '繁體中文': '繁體中文'
  };
  const EXACT = Object.assign({}, dict.EXACT || {}, EXTRA_EXACT);
  const PATTERNS = [...(dict.PATTERNS || []), [/(\d[\d,]*(?:\.\d+)?)\s*元/g, '$1 CNY']];
  const FRAGMENTS = (dict.FRAGMENTS || []).filter(([zh]) => zh && zh.length > 1);
  const CHINA_MAP = i18n.CHINA_TITLE_EN || {};
  const PLACEHOLDER_MAP = i18n.PLACEHOLDER_EN || {};
  const COLLEGE_MAP = i18n.COLLEGE_EN || {};
  const CATEGORY_MAP = i18n.CATEGORY_EN || {};
  const TEXT_MAP = i18n.TEXT_MAP_EN || {};
  const MAJOR_NAME_MAP = i18n.MAJOR_EN || {};

  const CJK_RE = /[\u4e00-\u9fff]/;
  const ATTRS = ['placeholder', 'aria-label', 'title', 'alt', 'data-label', 'aria-description', 'aria-valuetext', 'data-tooltip'];

  const interfaceLabels = {
    '暂不同意': 'Not now', '学业问题输入框': 'Academic question',
    '我已完整阅读并主动同意《GPAway 服务条款》和《GPAway 隐私权政策》': 'I have read and agree to the GPAway Terms of Service and Privacy Policy.',
    '注册学期': 'Registration Semester', '计划学期': 'Planning Semester',
    '数据处理说明': 'Data processing details', '输入你的学业问题…': 'Ask an academic question…', '学业问题': 'Academic question',
    '快速': 'Fast', '轻度': 'Light', '最高': 'Maximum', '高': 'High'
  };

  // 预测页把课程名、课号、学分和学期拼进一个读屏标签。按字段翻译，保留原始课号和自定义名称。
  const forecastTitles = { ...PLACEHOLDER_MAP, ...CHINA_MAP, '待注册': EXACT['待注册'] };
  const forecastKeys = Object.keys(forecastTitles).sort((a, b) => b.length - a.length);
  function forecastLabelEn(label) {
    const key = forecastKeys.find(name => label === name || label.startsWith(name + ' '));
    const text = key ? forecastTitles[key] + label.slice(key.length) : label;
    const parts = text.replace(/(\d+(?:\.\d+)?)\s*学分/g, (_, n) =>
      n + (Number(n) === 1 ? ' credit' : ' credits')).split(' · ');
    return 'What-if grade for ' + parts.map(part => translateTextEn(part)).join(' · ');
  }

  // 翻译为英文。
  function translateTextEn(raw, keanwise = false) {
    if (!raw) return raw;
    if (/^[。；，、：]+$/.test(raw.trim())) {
      const trimmed = raw.trim();
      if (trimmed === '。') return '.';
      if (trimmed === '，') return ', ';
      if (trimmed === '：') return ': ';
      if (trimmed === '；') return '; ';
      if (trimmed === '、') return ', ';
    }
    if (!CJK_RE.test(raw)) return raw;
    const lead = raw.match(/^\s*/)[0];
    const trail = raw.match(/\s*$/)[0];
    const core = raw.trim();
    if (!core) return raw;

    if (keanwise) {
      if (Object.hasOwn(dict.KEANWISE_EN || {}, core)) return lead + dict.KEANWISE_EN[core] + trail;
      for (const [re, rep] of dict.KEANWISE_PATTERNS || []) {
        if (re.test(core)) return lead + core.replace(re, rep) + trail;
      }
    }
    if (interfaceLabels[core]) return lead + interfaceLabels[core] + trail;
    if (core.endsWith(' 预设成绩')) {
      return lead + forecastLabelEn(core.slice(0, -' 预设成绩'.length).trim()) + trail;
    }
    if (core.endsWith(' · 重修')) {
      const title = core.slice(0, -' · 重修'.length);
      const name = Object.hasOwn(forecastTitles, title) ? forecastTitles[title] : title;
      return lead + name + ' · ' + EXACT['重修'] + trail;
    }
    const synced = core.match(/^已(实时)?同步\s*(\d+)\s*门(美方|中方)课程(至云端)?$/);
    if (synced) {
      const side = synced[3] === '美方' ? 'United States' : 'Chinese-side';
      return lead + 'Synced ' + synced[2] + ' ' + side + (synced[2] === '1' ? ' course' : ' courses') +
        (synced[4] ? ' to the cloud' : '') + trail;
    }
    const grade = core.match(/^成绩\s+([A-Z]{1,2}[+-]?|-|\d{1,3}(?:\.\d+)?|优(?:秀)?|良(?:好)?|中(?:等)?|不?及格|(?:不|未)?通过|不?合格)$/);
    if (grade) {
      const labels = { 优:'Excellent', 优秀:'Excellent', 良:'Good', 良好:'Good', 中:'Average', 中等:'Average',
        及格:'Pass', 合格:'Pass', 通过:'Pass', 不及格:'Fail', 不合格:'Fail', 未通过:'Fail', 不通过:'Fail' };
      return lead + 'Grade ' + (labels[grade[1]] || grade[1]) + trail;
    }
    // 搜索结果把学分和已注册状态拼在一起。只匹配整行标签，兼容学分缺失或已译成英文的情况。
    const registered = core.match(/^(?:(\d+(?:\.\d+)?)\s*(?:学分|credits?)\s*)?·\s*已注册$/);
    if (registered) {
      const credits = registered[1] ? translateTextEn(registered[1] + ' 学分') + ' ' : '';
      return lead + credits + '· ' + EXACT['已注册'] + trail;
    }
    // 移动版辅修详情把状态和已译好的先修说明放在同一行。只拆解有已知状态前缀的行。
    if (/^(包含在四年计划里|待选择|学分待核对) · /.test(core)) {
      return lead + core.split(' · ').map(part => translateTextEn(part)).join(' · ') + trail;
    }
    // 安全日志的首段是登录方式。后面可含自定义设备名，只有系统生成的附加说明才继续翻译。
    if (/^(邮箱验证码|邮箱密码|邮箱登录|通行密钥|恢复码|主站会话快捷登录|动态口令|Google|Microsoft|Apple) · /.test(core)) {
      const [method, ...details] = core.split(' · ');
      const parts = details.map(item => /^(?:编号 [a-f\d-]{8,12}|移除 \d+ 个凭据|允许发送图片与文件原件|仅发送文本与摘要)$/i.test(item)
        ? translateTextEn(item) : item);
      return lead + [EXACT[method] || method, ...parts].join(' · ') + trail;
    }
    const formatted = core
      .replace(/^(成绩|均分) (.*?) · 等第 (.*?) · 绩点 (.*)$/, (_, key, n, g, v) => (key === '均分' ? 'Average' : 'Score') + ' ' + n + ' · Grade ' + g.replaceAll('、', ', ') + ' · Grade points ' + v)
      .replace(/非学分课程/g, 'Non-credit course')
      .replace(/正在修读/g, 'In Progress').replace(/计划课程/g, 'Planned Courses')
      .replace(/已达最低成绩要求/g, 'Meeting minimum grade requirements:')
      .replace(/(\d+)\s*门(?!课程)/g, (_, n) => n + (n === '1' ? ' course' : ' courses'))
      .replace(/ · (\d+(?:\.\d+)?)\s*学分$/, (_, n) => ' · ' + n + (Number(n) === 1 ? ' credit' : ' credits'))
      .replace(/(DeepSeek.* · )(快速|轻度|最高|高)$/, (_, name, k) => name + interfaceLabels[k]);
    if (formatted !== core && !CJK_RE.test(formatted)) return lead + formatted + trail;
    if (formatted !== core && formatted.includes('Meeting minimum')) return lead + formatted.replace(/学分/g, 'credits') + trail;
    if (EXACT[core]) return lead + EXACT[core] + trail;
    if (CHINA_MAP[core]) return lead + CHINA_MAP[core] + trail;
    if (PLACEHOLDER_MAP[core]) return lead + PLACEHOLDER_MAP[core] + trail;
    if (COLLEGE_MAP[core]) return lead + COLLEGE_MAP[core] + trail;
    if (CATEGORY_MAP[core]) return lead + CATEGORY_MAP[core] + trail;
    if (TEXT_MAP[core]) return lead + TEXT_MAP[core] + trail;
    if (MAJOR_NAME_MAP[core]) return lead + MAJOR_NAME_MAP[core] + trail;

    for (const [re, rep] of PATTERNS) {
      if (re.test(core)) {
        const replaced = core.replace(re, rep);
        if (!CJK_RE.test(replaced)) return lead + replaced + trail;
        let s = replaced;
        for (const [zh, en] of FRAGMENTS) {
          if (s.includes(zh)) s = s.split(zh).join(en);
        }
        return lead + cleanPunctuation(s) + trail;
      }
    }

    let s = core;
    let changed = false;
    for (const [zh, en] of FRAGMENTS) {
      if (s.includes(zh)) {
        s = s.split(zh).join(en);
        changed = true;
      }
    }
    if (changed) {
      s = cleanPunctuation(s);
      return lead + s + trail;
    }

    return raw;
  }

  // 翻译文本。
  function translateText(raw) {
    if (isEn()) return translateTextEn(raw);
    if (isZhHant()) return toTC(raw);
    return raw;
  }

  // 整理标点。
  function cleanPunctuation(s) {
    if (CJK_RE.test(s)) return s;
    return s
      .replace(/：/g, ': ')
      .replace(/，/g, ', ')
      .replace(/。/g, '. ')
      .replace(/、/g, ', ')
      .replace(/；/g, '; ')
      .replace(/（/g, ' (')
      .replace(/）/g, ')')
      .replace(/「/g, '"')
      .replace(/」/g, '"')
      .replace(/《/g, '')
      .replace(/》/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([,.;:)])/g, '$1')
      .trim();
  }

  // Matins 自行管理语言，消息与附件始终跳过整页翻译。只给繁体模式下的固定控件补字形，
  // 不改输入值、聊天记录、文件名、记忆正文、历史标题、自定义快捷指令或发给模型的参数。
  const MATINS_CHROME = [
    '.gp-ob-scroll', '.gp-ai-greeting', '.gp-ai-side-nav', '.gp-ai-hist-group', '.gp-ai-hist-empty',
    '.gp-ai-hist-menu', '.gp-ai-topbar', '.gp-ai-toolbar', '.gp-ai-quota-wrap', '.gp-ai-quota-pop',
    '.gp-ai-ov-card', '.gp-ai-ov-head', '.gp-ai-memory-card', '.gp-ai-feedback-head',
    '.gp-ai-feedback-chips', '.gp-ai-feedback-foot', '.gp-ai-actions', '.gp-ai-fallback-note',
    '.gp-ai-think-toggle', '.gp-ai-feedback-saved', '.gp-ai-confirm-modal', '.gp-ai-quick-prompts > p[role="status"]'
  ].join(', ');
  const MATINS_DEFAULTS = new Set([
    '分析我目前的学业情况。', '我应该如何提高 GPA？', '帮我规划下学期选课。',
    '检查我距离毕业还有哪些要求。', '分析我申请目标院校的条件缺口。'
  ]);
  function inMatins(el) {
    return isZhHant() && el?.closest?.('.gp-ai-shell[data-i18n-skip], .gp-ai-confirm-backdrop[data-i18n-skip]');
  }
  function matinsControl(el) {
    if (el.closest('.gp-ai-prose, .gp-ai-msg-user-text, .gp-ai-hist-title, .gp-ai-user-chip, .gp-ai-attach-strip')) return false;
    if (el.matches('[data-quick]')) {
      return MATINS_DEFAULTS.has(el.dataset.quick) && el.textContent === el.dataset.quick;
    }
    return el.matches('.gp-ai-sidebar, .gp-ai-hist-more, .gp-ai-circle-btn, [data-composer-input], [data-memory-input], [data-open-shortcuts], [data-add-key], [data-key-input], [data-more-history]') ||
      Boolean(el.closest(MATINS_CHROME));
  }

  // 判断是否跳过翻译。
  function shouldSkip(node) {
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return true;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || (tag === 'TEXTAREA' && node.nodeType === 3) || tag === 'CODE' || tag === 'PRE') return true;
    if (el.closest?.('[data-i18n-skip]')) return !inMatins(el) || !matinsControl(el);
    if (el.closest?.('.intro-calligraphy, .gp-lang-wrap, .gp-lang-switch, .profile-lang-group')) return true;
    return false;
  }

  const visitedText = new WeakMap();
  const visitedAttrs = new WeakMap();

  // 翻译登录服务商名称。
  function translateAuthProviderLabels(root) {
    if (!root || root.nodeType !== 1) return;
    const nodes = root.matches?.('.auth-provider-label')
      ? [root]
      : [...(root.querySelectorAll?.('.auth-provider-label') || [])];
    for (const el of nodes) {
      const text = el.textContent.replace(/\s+/g, ' ').trim();
      if (isEn()) {
        if (/^使用\s*Google\s*(?:继续|繼續|Continue|登录|登入)?$/i.test(text) || /^Continue with Google\s+Continue$/i.test(text)) {
          el.textContent = 'Continue with Google';
        } else if (/^使用\s*Microsoft\s*(?:继续|繼續|Continue|登录|登入)?$/i.test(text) || /^Continue with Microsoft\s+Continue$/i.test(text)) {
          el.textContent = 'Continue with Microsoft';
        } else if (/^使用\s*(?:通行密钥|通行密鑰|Passkey)\s*(?:继续|繼續|Continue|登录|登入)?$/i.test(text)) {
          el.textContent = 'Continue with Passkey';
        }
      } else if (isZhHant()) {
        if (/^使用\s*Google\s*(?:继续|繼續|Continue|登录|登入)?$/i.test(text)) {
          el.textContent = '使用 Google 繼續';
        } else if (/^使用\s*Microsoft\s*(?:继续|繼續|Continue|登录|登入)?$/i.test(text)) {
          el.textContent = '使用 Microsoft 繼續';
        } else if (/^使用\s*(?:通行密钥|通行密鑰|Passkey)\s*(?:继续|繼續|Continue|登录|登入)?$/i.test(text)) {
          el.textContent = '使用通行密鑰繼續';
        }
      }
    }
  }

  const NON_INLINE_LINK_SELECTOR = 'a.terms-nav-btn, a.subpage-row-link, a.subpage-btn-black, a.subpage-btn-outline, a.terms-logo-link, a.subpage-logo, a.privacy-topbar-btn, a.privacy-public-enter, a.terms-login-btn, .nav-link, .mobile-dock a, .dock a';

  // 统一行内链接间距。
  function normalizeInlineLinkSpacing(root) {
    if (!root || root.nodeType !== 1) return;
    if (isEn()) {
      const footnotes = root.matches?.('.auth-footnote, .m-cta-terms, .subpage-footer')
        ? [root]
        : [...(root.querySelectorAll?.('.auth-footnote, .m-cta-terms, .subpage-footer') || [])];
      for (const el of footnotes) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) {
          if (n.nodeValue === 'and') n.nodeValue = ' and ';
          else if (n.nodeValue === '。') n.nodeValue = '.';
          else if (/Serviceand/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('Serviceand', 'Service and ');
        }
      }
    }

    const anchors = root.matches?.('a[href]')
      ? [root]
      : [...(root.querySelectorAll?.('a[href]') || [])];
    for (const a of anchors) {
      if (a.matches?.(NON_INLINE_LINK_SELECTOR)) continue;
      if (a.closest?.('.gp-lang-wrap, .gp-lang-menu, header, nav, button, .terms-sidebar, .privacy-sidebar')) continue;
      const linkText = (a.textContent || '').trim();
      if (!linkText) continue;
      const prev = a.previousSibling;
      const next = a.nextSibling;

      if (isEn()) {
        if (prev && prev.nodeType === 3 && /[A-Za-z0-9,:;!?)]$/.test(prev.nodeValue) && !/\s$/.test(prev.nodeValue)) {
          prev.nodeValue = prev.nodeValue + ' ';
        } else if (prev && prev.nodeType === 1 && prev.tagName === 'A') {
          a.classList.add('gp-inline-link-gap-start');
        }
        if (next && next.nodeType === 3 && /^[A-Za-z0-9(]/.test(next.nodeValue) && !/^\s/.test(next.nodeValue)) {
          next.nodeValue = ' ' + next.nodeValue;
        }
      } else {
        const startsBook = /^[《「『（(]/.test(linkText);
        const endsBook = /[》」』）)]$/.test(linkText);
        const needStart = !startsBook && prev && prev.nodeType === 3 && /[\u4e00-\u9fffA-Za-z0-9]$/.test(prev.nodeValue);
        const needEnd = !endsBook && next && next.nodeType === 3 && /^[\u4e00-\u9fffA-Za-z0-9]/.test(next.nodeValue);
        if (needStart && needEnd) a.classList.add('gp-inline-link-gap');
        else if (needStart) a.classList.add('gp-inline-link-gap-start');
        else if (needEnd) a.classList.add('gp-inline-link-gap-end');
      }
    }
  }

  // 新版工作区未加载时，备用界面沿用独立控件。只翻译这些控件及其读屏提示，避免改写同文的聊天消息。
  const studyControlsEn = {
    'DeepSeek V4 Pro · 未开放': 'DeepSeek V4 Pro · Unavailable'
  };
  function translateControl(el, text) {
    if (isEn() && el?.closest?.('#keanwise-page, #favorites-page, #kw-section-detail-dialog, #kw-plan-confirm-dialog')) {
      return translateTextEn(text, true);
    }
    if (isEn() && Object.hasOwn(studyControlsEn, text) &&
        el?.matches?.('#study-versions button[value="pro"]')) {
      return studyControlsEn[text];
    }
    return translateText(text);
  }

  // 翻译元素属性。
  function translateAttrs(el) {
    if (!el || el.nodeType !== 1 || shouldSkip(el)) return;
    let cache = visitedAttrs.get(el);
    if (!cache) { cache = {}; visitedAttrs.set(el, cache); }

    for (const attr of ATTRS) {
      const av = el.getAttribute?.(attr);
      if (!av || cache[attr] === av || !CJK_RE.test(av)) continue;
      const next = translateControl(el, av);
      if (next !== av) {
        cache[attr] = next;
        el.setAttribute(attr, next);
      } else {
        cache[attr] = av;
      }
    }

    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit')) {
      const val = el.value;
      if (val && cache.value !== val && CJK_RE.test(val)) {
        const next = translateText(val);
        if (next !== val) {
          cache.value = next;
          el.value = next;
        } else {
          cache.value = val;
        }
      }
    }
  }

  // 翻译文本节点。
  function translateTextNode(node) {
    if (shouldSkip(node)) return;
    const val = node.nodeValue;
    if (!val || visitedText.get(node) === val) return;
    if (!CJK_RE.test(val) && !(isEn() && val.trim() === '。')) return;
    // 只在事件标题上用完成时，避免把登录按钮显示成已经验证成功。
    const event = isEn() && node.parentElement?.matches?.('.log-event-head > strong') &&
      Object.hasOwn(dict.ACTIVITY_EN || {}, val) && dict.ACTIVITY_EN[val];
    const next = event || translateControl(node.parentElement, val);
    if (next !== val) {
      visitedText.set(node, next);
      node.nodeValue = next;
    } else {
      visitedText.set(node, val);
    }
  }

  // 处理元素及子节点。
  function processElement(root) {
    if (!root || (!isEn() && !isZhHant())) return;
    if (root.nodeType === 3) {
      translateTextNode(root);
      return;
    }
    // 新插入的 Matins 容器可能同时包含控件和消息，每个后代仍须分别通过 shouldSkip。
    if (root.nodeType !== 1 || (shouldSkip(root) && !inMatins(root))) return;

    translateAuthProviderLabels(root);
    translateAttrs(root);

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === 3) translateTextNode(node);
      else if (node.nodeType === 1) translateAttrs(node);
    }
    normalizeInlineLinkSpacing(root);
  }

  // 翻译页面标题。
  function translateTitle() {
    if (isEn()) {
      const next = translateTextEn(document.title)
        .replace('GPAway 隐私门户', 'GPAway Privacy Portal')
        .replace('服务条款', 'Terms of Service')
        .replace('隐私权政策', 'Privacy Policy')
        .replace('隐私政策', 'Privacy Policy')
        .replace('协议中心', 'Legal Center')
        .replace('账号已暂停', 'Account Suspended')
        .replace('您的账号已暂停', 'Account Suspended')
        .replace('账号申诉', 'Account Appeal');
      if (next !== document.title) document.title = next;
    } else if (isZhHant()) {
      const next = toTC(document.title);
      if (next !== document.title) document.title = next;
    }
  }

  // 将浏览器原生提示转为应用内对话框并同步多语言文案。
  function showFallbackInAppAlert(text) {
    if (typeof window.__gpawayDialog?.alert === 'function') {
      void window.__gpawayDialog.alert(text);
      return true;
    }
    if (typeof document === 'undefined' || !document.body) return false;
    const translated = (isEn() || isZhHant()) ? translateText(text) : text;
    const existing = document.getElementById('privacy-message');
    if (existing && typeof existing.showModal === 'function') {
      const titleEl = document.getElementById('privacy-message-title');
      const bodyEl = document.getElementById('privacy-message-body');
      if (titleEl) titleEl.textContent = translateText('操作提示');
      if (bodyEl) bodyEl.textContent = translated;
      if (!existing.open) existing.showModal();
      return true;
    }
    let dialog = document.getElementById('gp-i18n-alert-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'gp-i18n-alert-dialog';
      dialog.className = 'subpage-dialog';
      const h2 = document.createElement('h2');
      const p = document.createElement('p');
      const form = document.createElement('form');
      form.method = 'dialog';
      const btn = document.createElement('button');
      btn.type = 'submit';
      btn.className = 'subpage-btn-outline';
      form.append(btn);
      dialog.append(h2, p, form);
      dialog.addEventListener('click', e => {
        if (e.target !== dialog) return;
        const b = dialog.getBoundingClientRect();
        if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close();
      });
      document.body.append(dialog);
    }
    if (typeof dialog.showModal !== 'function') return false;
    dialog.querySelector('h2').textContent = translateText('操作提示');
    dialog.querySelector('p').textContent = translated;
    dialog.querySelector('button').textContent = translateText('确定');
    if (!dialog.open) dialog.showModal();
    return true;
  }

  // 包装原生对话框。
  function wrapNativeDialogs() {
    if (window.__gpawayI18nDialogsWrapped) return;
    window.__gpawayI18nDialogsWrapped = true;
    const origAlert = window.alert?.bind(window);
    const origConfirm = window.confirm?.bind(window);
    const origPrompt = window.prompt?.bind(window);
    if (origPrompt) /* 本地化输入提示 */ window.prompt = (msg, ...args) => origPrompt(translateText(String(msg ?? '')), ...args);
    if (origAlert) {
      // 使用应用内弹窗替代浏览器原生提醒。
      window.alert = msg => {
        const text = String(msg ?? '');
        if (showFallbackInAppAlert(text)) return;
        origAlert((isEn() || isZhHant()) ? translateText(text) : text);
      };
    }
    if (origConfirm) {
      // 本地化确认提示。
      window.confirm = msg => origConfirm((isEn() || isZhHant()) ? translateText(String(msg ?? '')) : msg);
    }
  }

  // 包装分析请求以同步语言。
  function wrapAnalysisFetch() {
    if (window.__gpawayI18nFetchWrapped || typeof window.fetch !== 'function') return;
    window.__gpawayI18nFetchWrapped = true;
    const origFetch = window.fetch.bind(window);
    // 发起网络请求。
    window.fetch = function (input, init) {
      const activeLang = i18n.getLang?.() || 'zh';
      if (activeLang !== 'zh' && init && init.method === 'POST' && typeof init.body === 'string') {
        try {
          const url = typeof input === 'string' ? input : (input?.url || '');
          if (url.includes('/api/account-status') && url.includes('action=analysis')) {
            const parsed = JSON.parse(init.body);
            if (parsed && typeof parsed === 'object' && !parsed.feedbackId && !parsed.lang) {
              parsed.lang = activeLang;
              return origFetch(input, Object.assign({}, init, { body: JSON.stringify(parsed) }));
            }
          }
        } catch {}
      }
      return origFetch.apply(window, arguments);
    };
  }

  const GLOBE_SVG = '<svg class="lang-globe" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19"/><path d="M12 2.5a14.5 14.5 0 0 1 0 19"/><path d="M12 2.5a14.5 14.5 0 0 0 0 19"/></svg>';
  const CARET_SVG = '<svg class="lang-caret" width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.25 6 7.75l3.5-3.5"/></svg>';

  const LANG_OPTIONS = [
    ['zh', '简体中文', '简体'],
    ['zh-Hant', '繁體中文', '繁體'],
    ['en', 'English', 'EN']
  ];

  let fixedWrapRef = null;
  let globalListenersBound = false;
  const dropdownInstances = [];

  // 关闭全部菜单。
  function closeAllMenus(exceptWrap) {
    for (const inst of dropdownInstances) {
      if (inst.wrap !== exceptWrap && !inst.menu.hidden) {
        inst.menu.hidden = true;
        inst.btn.setAttribute('aria-expanded', 'false');
      }
    }
  }

  // 绑定全局菜单监听器。
  function bindGlobalMenuListeners() {
    if (globalListenersBound) return;
    globalListenersBound = true;
    document.addEventListener('click', e => {
      for (const inst of dropdownInstances) {
        if (!inst.menu.hidden && !inst.wrap.contains(e.target)) {
          inst.menu.hidden = true;
          inst.btn.setAttribute('aria-expanded', 'false');
        }
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      for (const inst of dropdownInstances) {
        if (!inst.menu.hidden) {
          inst.menu.hidden = true;
          inst.btn.setAttribute('aria-expanded', 'false');
          inst.btn.focus();
        }
      }
    });
  }

  // 获取无障碍标签。
  function getAriaLabel(cur) {
    if (cur === 'en') return 'Switch language';
    if (cur === 'zh-Hant') return '切換語言';
    return '切换语言';
  }

  // 创建语言下拉菜单。
  function createLangDropdown(variant) {
    bindGlobalMenuListeners();
    const cur = i18n.getLang?.() || 'zh';
    const curOpt = LANG_OPTIONS.find(([id]) => id === cur) || LANG_OPTIONS[0];
    const variantClass = variant === 'auth-topbar'
      ? 'gp-auth-lang'
      : (variant === 'terms-topbar' ? 'gp-topbar-lang' : 'gp-lang-switch-fixed');

    const wrap = document.createElement('div');
    wrap.className = 'gp-lang-wrap ' + variantClass;
    wrap.setAttribute('data-i18n-skip', 'true');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gp-lang-switch';
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', getAriaLabel(cur));
    btn.innerHTML = `${GLOBE_SVG}<span class="lang-label-full">${curOpt[1]}</span><span class="lang-label-short">${curOpt[2]}</span>${CARET_SVG}`;

    const menu = document.createElement('div');
    menu.className = 'gp-lang-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;

    for (const [code, label] of LANG_OPTIONS) {
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(code === cur));
      item.className = 'gp-lang-item' + (code === cur ? ' is-active' : '');
      item.textContent = label;
      item.addEventListener('click', () => {
        menu.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
        if (code !== i18n.getLang()) i18n.setLang(code, { reload: true });
      });
      menu.appendChild(item);
    }

    btn.addEventListener('click', e => {
      e.stopPropagation();
      const open = menu.hidden;
      closeAllMenus(wrap);
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    });

    // All switchers sit at the top-right, so the button always precedes the downward menu.
    wrap.appendChild(btn);
    wrap.appendChild(menu);

    dropdownInstances.push({ wrap, btn, menu });
    return wrap;
  }

  // 挂载切换按钮。
  function mountSwitchButton() {
    if (fixedWrapRef && fixedWrapRef.isConnected) return;
    const existing = document.querySelector('.gp-lang-switch-fixed');
    if (existing) { fixedWrapRef = existing; return; }
    fixedWrapRef = createLangDropdown('fixed');
    document.body.appendChild(fixedWrapRef);
  }

  // 挂载认证页语言控件。
  function mountAuthTopbarSwitchers() {
    const topbars = document.querySelectorAll('header.auth-topbar');
    for (const bar of topbars) {
      if (bar.querySelector('.gp-auth-lang')) continue;
      bar.appendChild(createLangDropdown('auth-topbar'));
    }
  }

  // 挂载协议页语言控件。
  function mountTermsTopbarSwitchers() {
    const topbars = document.querySelectorAll('header.terms-topbar');
    for (const bar of topbars) {
      if (bar.querySelector('.gp-topbar-lang')) continue;
      const cta = bar.querySelector('a.terms-login-btn, a.privacy-public-enter');
      let actions = bar.querySelector('.terms-topbar-actions');
      if (!actions) {
        actions = document.createElement('div');
        actions.className = 'terms-topbar-actions';
        if (cta && cta.parentNode === bar) {
          bar.insertBefore(actions, cta);
        } else {
          bar.appendChild(actions);
        }
      }
      actions.appendChild(createLangDropdown('terms-topbar'));
      if (cta && cta.parentNode !== actions) {
        actions.appendChild(cta);
      }
    }
  }

  // 挂载子页语言控件。
  function mountSubpageTopbarSwitchers() {
    const topbars = document.querySelectorAll('header.subpage-topbar');
    for (const bar of topbars) {
      if (bar.querySelector('.gp-topbar-lang')) continue;
      const btn = bar.querySelector('#btn-subpage-logout, .subpage-btn-outline');
      let actions = bar.querySelector('.subpage-topbar-actions');
      if (!actions) {
        actions = document.createElement('div');
        actions.className = 'subpage-topbar-actions';
        if (btn && btn.parentNode === bar) {
          bar.insertBefore(actions, btn);
        } else {
          bar.appendChild(actions);
        }
      }
      actions.appendChild(createLangDropdown('terms-topbar'));
      if (btn && btn.parentNode !== actions) {
        actions.appendChild(btn);
      }
    }
  }

  // 判断元素是否可见。
  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.hidden) return false;
      const cs = window.getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      cur = cur.parentElement;
    }
    return el.getClientRects().length > 0;
  }

  // 同步浮动控件可见性。
  function syncFloatingPillVisibility() {
    if (!fixedWrapRef) return;
    const topbarSwitchers = document.querySelectorAll('header.auth-topbar .gp-auth-lang, header.terms-topbar .gp-topbar-lang, header.subpage-topbar .gp-topbar-lang');
    const app = document.getElementById('app-shell');
    let hasVisibleTopbarSwitcher = !!app && !app.hidden;
    for (const sw of topbarSwitchers) {
      if (isElementVisible(sw)) {
        hasVisibleTopbarSwitcher = true;
        break;
      }
    }
    if (fixedWrapRef.hidden !== hasVisibleTopbarSwitcher) {
      fixedWrapRef.hidden = hasVisibleTopbarSwitcher;
      if (hasVisibleTopbarSwitcher) {
        const menu = fixedWrapRef.querySelector('.gp-lang-menu');
        const btn = fixedWrapRef.querySelector('.gp-lang-switch');
        if (menu && !menu.hidden) {
          menu.hidden = true;
          btn?.setAttribute('aria-expanded', 'false');
        }
      }
    }
  }

  // 添加个人资料语言选项。
  function mountProfileLanguageRow() {
    const card = document.querySelector('#settings-sub-profile .profile-detail-card') || document.querySelector('.profile-detail-card');
    if (!card || document.getElementById('profile-lang-row')) return;
    const cur = i18n.getLang?.() || 'zh';

    const copy = cur === 'en'
      ? { title: 'Language', desc: 'Choose your display language across GPAway', aria: 'Display language' }
      : (cur === 'zh-Hant'
        ? { title: '語言', desc: '切換介面與課程顯示語言', aria: '顯示語言' }
        : { title: '语言', desc: '切换界面与课程显示语言', aria: '显示语言' });

    const row = document.createElement('div');
    row.className = 'profile-detail-row';
    row.id = 'profile-lang-row';
    row.setAttribute('data-i18n-skip', 'true');

    const left = document.createElement('div');
    left.className = 'profile-row-left';
    const strong = document.createElement('strong');
    strong.textContent = copy.title;
    const span = document.createElement('span');
    span.textContent = copy.desc;
    left.appendChild(strong);
    left.appendChild(span);

    const right = document.createElement('div');
    right.className = 'profile-row-right';

    const group = document.createElement('div');
    group.className = 'profile-lang-group';
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', copy.aria);

    for (const [code, label] of LANG_OPTIONS) {
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = 'profile-lang-opt' + (code === cur ? ' is-active' : '');
      opt.dataset.langCode = code;
      opt.setAttribute('role', 'radio');
      opt.setAttribute('aria-checked', String(code === cur));
      opt.textContent = label;
      opt.addEventListener('click', () => {
        if (code !== i18n.getLang()) i18n.setLang(code, { reload: true });
      });
      group.appendChild(opt);
    }

    right.appendChild(group);
    row.appendChild(left);
    row.appendChild(right);

    const legalLink = card.querySelector('#profile-legal-link');
    const legalRow = legalLink?.closest('.profile-detail-row');
    const dangerRow = card.querySelector('.profile-detail-row.is-danger-row');
    if (legalRow) {
      card.insertBefore(row, legalRow);
    } else if (dangerRow) {
      card.insertBefore(row, dangerRow);
    } else {
      card.appendChild(row);
    }
  }

  let layoutSyncQueued = false;
  // 安排布局同步。
  function scheduleLayoutSync() {
    if (layoutSyncQueued) return;
    layoutSyncQueued = true;
    // 执行当前任务。
    const run = () => {
      layoutSyncQueued = false;
      mountAuthTopbarSwitchers();
      mountTermsTopbarSwitchers();
      mountSubpageTopbarSwitchers();
      mountProfileLanguageRow();
      syncFloatingPillVisibility();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 0);
  }

  // 监听布局变化。
  function attachLayoutObserver() {
    if (window.__gpawayI18nLayoutObserver) return;
    const obs = new MutationObserver(mutations => {
      let needsSync = false;
      for (const m of mutations) {
        if (m.target?.nodeType === 1 && m.target.closest?.('#analysis-page')) continue;
        if (m.type === 'childList') {
          for (const n of m.addedNodes) {
            if (n.nodeType !== 1) continue;
            if (n.matches?.('header.auth-topbar, header.terms-topbar, header.subpage-topbar, .auth-page, .profile-detail-card') ||
                n.querySelector?.('header.auth-topbar, header.terms-topbar, header.subpage-topbar, .auth-page, .profile-detail-card')) {
              needsSync = true;
              break;
            }
          }
          if (!needsSync && m.removedNodes.length) {
            for (const n of m.removedNodes) {
              if (n.nodeType !== 1) continue;
              if (n.matches?.('header.auth-topbar, header.terms-topbar, header.subpage-topbar, .auth-page') ||
                  n.querySelector?.('header.auth-topbar, header.terms-topbar, header.subpage-topbar')) {
                needsSync = true;
                break;
              }
            }
          }
        } else if (m.type === 'attributes') {
          const t = m.target;
          if (t?.nodeType === 1 && (
            t === document.body ||
            t.id === 'auth-page' ||
            t.id === 'app-shell' ||
            t.id === 'subpage-content-wrap' ||
            t.id === 'subpage-login-host' ||
            t.id === 'suspended-boot' ||
            t.id === 'subpage-boot' ||
            t.matches?.('.auth-page, header.auth-topbar, header.terms-topbar, header.subpage-topbar')
          )) {
            needsSync = true;
          }
        }
        if (needsSync) break;
      }
      if (needsSync) scheduleLayoutSync();
    });
    obs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'data-mobile-route', 'data-privacy-view', 'style', 'class']
    });
    window.addEventListener('resize', scheduleLayoutSync, { passive: true });
    window.__gpawayI18nLayoutObserver = obs;
  }

  // 启动模块。
  function boot() {
    mountSwitchButton();
    mountAuthTopbarSwitchers();
    mountTermsTopbarSwitchers();
    mountSubpageTopbarSwitchers();
    mountProfileLanguageRow();
    syncFloatingPillVisibility();
    attachLayoutObserver();
    setTimeout(syncFloatingPillVisibility, 0);

    // Ensure inline blue hyperlink spacing runs even in Simplified Chinese
    normalizeInlineLinkSpacing(document.body);
    wrapNativeDialogs();

    if (!isEn() && !isZhHant()) return;

    wrapAnalysisFetch();
    translateTitle();
    processElement(document.body);

    const titleEl = document.querySelector('title');
    if (titleEl) {
      new MutationObserver(translateTitle).observe(titleEl, { childList: true, characterData: true, subtree: true });
    }

    let pending = new Set();
    let queued = false;
    // 处理待更新内容。
    const flush = () => {
      queued = false;
      const batch = [...pending];
      pending.clear();
      for (const node of batch) {
        if (node && node.isConnected) processElement(node);
      }
    };
    // 安排后续操作。
    const schedule = node => {
      if (!node) return;
      pending.add(node);
      if (!queued) {
        queued = true;
        queueMicrotask(flush);
      }
    };

    const obs = new MutationObserver(mutations => {
      for (const m of mutations) {
        const mt = m.target?.nodeType === 1 ? m.target : m.target?.parentElement;
        if (mt?.closest?.('[data-i18n-skip]') && !inMatins(mt)) continue;
        if (m.type === 'characterData') {
          schedule(m.target);
        } else if (m.type === 'attributes') {
          if (m.target?.nodeType === 1 && !shouldSkip(m.target)) translateAttrs(m.target);
        } else if (m.type === 'childList') {
          for (const n of m.addedNodes) schedule(n);
        }
      }
    });
    obs.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...ATTRS, 'value']
    });
  }

  window.GPAwayI18n.translateText = translateText;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
