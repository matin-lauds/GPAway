(() => {
  'use strict';

  const i18n = window.GPAwayI18n;
  if (!i18n) return;

  // 查找单个元素。
  const qs = (sel, root = document) => root.querySelector(sel);
  // 查找全部匹配元素。
  const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];
  const savedHtml = new Map();
  const savedText = new Map();
  const savedAttrs = new Map();
  const savedNodes = new Map();
  const observers = [];
  // 判断是否为繁体中文。
  const isZhHant = () => i18n.isZhHant?.() || i18n.getLang?.() === 'zh-Hant';
  // 转换为繁体。
  const toTC = text => (i18n.toTraditional ? i18n.toTraditional(text) : text);

  // 保存原始标记。
  function captureHtml(el) {
    if (el && !savedHtml.has(el)) savedHtml.set(el, el.innerHTML);
  }
  // 保存原始文本。
  function captureText(el) {
    if (el && !savedText.has(el)) savedText.set(el, el.textContent);
  }
  // 保存原始属性。
  function captureAttr(el, attr) {
    if (!el) return;
    let map = savedAttrs.get(el);
    if (!map) { map = {}; savedAttrs.set(el, map); }
    if (!(attr in map)) map[attr] = el.getAttribute(attr);
  }
  // 设置页面标记。
  function setHtml(el, html) {
    if (!el) return;
    captureHtml(el);
    el.innerHTML = html;
  }
  // 设置文本。
  function setText(el, text) {
    if (!el) return;
    captureText(el);
    el.textContent = text;
  }
  // 设置属性。
  function setAttr(el, attr, val) {
    if (!el) return;
    captureAttr(el, attr);
    el.setAttribute(attr, val);
  }
  // 断开观察器。
  function disconnectObservers() {
    while (observers.length) {
      const obs = observers.pop();
      try { obs.disconnect(); } catch {}
    }
  }
  // 恢复原始内容。
  function restoreAll() {
    disconnectObservers();
    for (const [node, val] of savedNodes) {
      if (node.isConnected) node.nodeValue = val;
    }
    savedNodes.clear();
    for (const [el, html] of savedHtml) el.innerHTML = html;
    for (const [el, txt] of savedText) el.textContent = txt;
    for (const [el, attrs] of savedAttrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null) el.removeAttribute(k);
        else el.setAttribute(k, v);
      }
    }
  }

  const origTitle = document.title;

  // 翻译动态文本。
  function translateDynamicTextEn(text) {
    if (!text) return text;
    const t = String(text).trim();
    if (t === '插件已识别 3 项状态') return '3 updates detected';
    if (t === '插件已识别 3 门中方课') return '3 Chinese-side courses detected';
    if (t === '必修 2 门 · 微积分 I / II') return '2 required courses · Calculus I and II';
    if (t === '选修 · 至少 6 学分 3000+') return 'Electives · at least 6 credits at 3000+ level';
    if (t === '辅修总学分') return 'Total Minor Credits';
    const delta = t.match(/^较示例\s*([+-]?[\d.]+)$/);
    if (delta) return 'Change from sample ' + delta[1];
    return null;
  }

  // 翻译成绩无障碍标签。
  function translateGradeAriaEn(label) {
    if (!label || !/[\u4e00-\u9fff]/.test(label)) return null;
    return label
      .replace('基础金融 II', 'Corporate Finance II')
      .replace('金融机构与市场', 'Financial Institutions and Markets')
      .replace('心理学通识', 'General Psychology')
      .replace('学分，成绩', 'credits, grade');
  }

  // 监听动态内容。
  function attachDynamicObservers() {
    disconnectObservers();
    // 监听文本变化。
    const watchText = el => {
      if (!el) return;
      // 同步当前状态。
      const sync = () => {
        if (i18n.isEn()) {
          const mapped = translateDynamicTextEn(el.textContent);
          if (mapped && el.textContent !== mapped) el.textContent = mapped;
        } else if (isZhHant()) {
          const cur = el.textContent;
          const mapped = toTC(cur);
          if (mapped !== cur) el.textContent = mapped;
        }
      };
      sync();
      const obs = new MutationObserver(sync);
      obs.observe(el, { childList: true, characterData: true, subtree: true });
      observers.push(obs);
    };

    watchText(qs('#sync-status'));
    watchText(qs('#ring-caption'));
    watchText(qs('#gpa-delta'));

    const calc = qs('#calculator');
    if (calc) {
      // 同步计算器属性。
      const syncCalcAttrs = () => {
        if (!i18n.isEn() && !isZhHant()) return;
        qsa('.grade button[aria-label]', calc).forEach(btn => {
          const cur = btn.getAttribute('aria-label');
          const next = i18n.isEn() ? translateGradeAriaEn(cur) : toTC(cur);
          if (next && next !== cur) btn.setAttribute('aria-label', next);
        });
        const picker = qs('.grade-picker', calc);
        if (picker) {
          const cur = picker.getAttribute('aria-label');
          if (i18n.isEn() && cur === '选择成绩') picker.setAttribute('aria-label', 'Choose grade');
          else if (isZhHant() && cur && /[\u4e00-\u9fff]/.test(cur)) {
            const next = toTC(cur);
            if (next !== cur) picker.setAttribute('aria-label', next);
          }
        }
      };
      syncCalcAttrs();
      const obs = new MutationObserver(syncCalcAttrs);
      obs.observe(calc, { attributes: true, attributeFilter: ['aria-label'], subtree: true, childList: true });
      observers.push(obs);
    }
  }

  // 应用繁体中文。
  function applyTraditional() {
    restoreAll();
    document.title = toTC(origTitle);
    const metaDesc = qs('meta[name="description"]');
    if (metaDesc && metaDesc.getAttribute('content')) {
      setAttr(metaDesc, 'content', toTC(metaDesc.getAttribute('content')));
    }

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === 3) {
        const parent = node.parentElement;
        if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName)) continue;
        if (parent.closest('.lang-switcher, .intro-calligraphy, [data-i18n-skip]')) continue;
        const val = node.nodeValue;
        if (val && /[\u4e00-\u9fff]/.test(val)) {
          const next = toTC(val);
          if (next !== val) {
            if (!savedNodes.has(node)) savedNodes.set(node, val);
            node.nodeValue = next;
          }
        }
      } else if (node.nodeType === 1) {
        if (node.closest('.lang-switcher, .intro-calligraphy, [data-i18n-skip]')) continue;
        for (const attr of ['aria-label', 'title', 'alt', 'placeholder']) {
          const av = node.getAttribute(attr);
          if (av && /[\u4e00-\u9fff]/.test(av)) {
            const next = toTC(av);
            if (next !== av) setAttr(node, attr, next);
          }
        }
      }
    }

    attachDynamicObservers();
  }

  // 应用英文。
  function applyEnglish() {
    restoreAll();
    document.title = 'GPAway: Four-Year Academic Planning and GPA Tracker';

    // Header navigation and controls (full natural English labels, zero abbreviations)
    const hLinks = qsa('header.site-header .header-nav a');
    const hLabels = ['Matins', 'Course Guide', 'Minor Plans', 'Course Sync', 'GPA Calculator', 'Cloud Privacy'];
    hLinks.forEach((a, i) => { if (hLabels[i]) setText(a, hLabels[i]); });
    setAttr(qs('header.site-header .header-nav'), 'aria-label', 'Primary Navigation');
    setText(qs('header.site-header .header-link'), 'Privacy Portal');
    setText(qs('header.site-header .pill'), 'Get Started');

    // Floating dock (full labels on desktop, compact labels only on narrow mobile viewports)
    const dock = qs('#floating-dock');
    if (dock) setAttr(dock, 'aria-label', 'Quick Navigation');
    const dockFull = ['Matins', 'Course Guide', 'Minor Plans', 'Course Sync', 'GPA Calculator', 'Cloud Privacy'];
    const dockShort = ['Matins', 'Courses', 'Minors', 'Sync', 'GPA', 'Privacy'];
    qsa('#floating-dock a[href^="#"]').forEach((a, i) => {
      if (!dockFull[i]) return;
      setAttr(a, 'aria-label', dockFull[i]);
      setText(qs('.dock-full', a), dockFull[i]);
      setText(qs('.dock-short', a), dockShort[i]);
    });
    const dockCta = qs('#floating-dock .dock-cta');
    if (dockCta) {
      setHtml(dockCta, '<span class="dock-full">Get Started</span><span class="dock-short">Start</span>');
    }

    // Hero section
    const heroSpans = qsa('.hero-headline > span');
    setText(heroSpans[0], 'Four Years of Courses, GPA, and Graduate Planning');
    setText(heroSpans[1], 'All in One Place');
    setText(qs('.hero-cta-primary'), 'Get Started');
    setText(qs('.hero-cta-secondary'), 'Explore Features');
    setText(qs('.hero-note'), 'Currently available at Wenzhou-Kean University, with more universities coming soon.');

    // Intro (#features): preserve see-beyond-cn.svg calligraphy untouched
    setHtml(
      qs('#features > p'),
      'Plan four years of college courses and track your GPA<sup class="fn"><a href="#fn-1" aria-label="Note 1">1</a></sup>. Compare minors, sync courses across campuses, and explore options with your academic assistant Matins.'
    );
    const metrics = qsa('#features .metric');
    if (metrics[0]) {
      setText(qs('span', metrics[0]), 'Majors and Tracks');
      setHtml(qs('small', metrics[0]), '4-year plans and official PDFs<sup class="fn"><a href="#fn-2" aria-label="Note 2">2</a></sup>');
    }
    if (metrics[1]) {
      setText(qs('span', metrics[1]), 'Dual-Campus Minors');
      setText(qs('small', metrics[1]), 'Wenzhou Campus 20 · US Campus 54');
    }
    if (metrics[2]) {
      setText(qs('span', metrics[2]), 'United States Course Codes');
      setText(qs('small', metrics[2]), 'Wenzhou Campus 471 · US Campus 4,551');
    }
    if (metrics[3]) {
      setText(qs('span', metrics[3]), 'Chinese-Side Courses');
      setText(qs('small', metrics[3]), 'General Studies 20 · Physical Education 19 · Arts 29');
    }

    // Section 02: Course Guide (#courses), official English course titles from catalog
    setText(qs('#courses .eyebrow'), '02  KeanWISE and Calendar');
    setHtml(qs('#courses h2'), 'Find a section.<br>Plan your week.');
    setText(
      qs('#courses .copy-col > p'),
      'Search public Wenzhou and US sections by term, course, instructor or seat availability. Pick a section to update your GPAway schedule.'
    );
    const cList = qsa('#courses .feature-list li');
    if (cList[0]) {
      setText(qs('strong', cList[0]), 'Schedule and conflict alerts');
      setText(qs('span', cList[0]), 'Check overlaps and credit limits in the weekly view. Print a landscape timetable or subscribe in your calendar app.');
    }
    if (cList[1]) {
      setText(qs('strong', cList[1]), 'Course and section requirements');
      setText(qs('span', cList[1]), 'Expand a course to see general KeanWISE requirements. Individual sections may differ. Check the section details before making a choice.');
    }
    setAttr(qs('#courses figure'), 'aria-label', 'General KeanWISE requirements for Finance courses');
    const finDetails = qsa('#courses details');
    const finData = ['Corporate Finance I', 'Corporate Finance II', 'Investments', 'Financial Institutions and Markets'];
    finDetails.forEach((d, i) => {
      if (!finData[i]) return;
      setText(qs('.course-title', d), finData[i]);
      setText(qs('.course-credit', d), '3 credits');
      setText(qs('p', d), 'See KeanWISE course requirements');
    });

    // Section 03: Curriculum and Minors (#minor)
    setAttr(qs('#minor figure'), 'aria-label', 'Mathematics minor credit breakdown');
    setText(qs('#ring-caption'), 'Total Minor Credits');
    const legendBtns = qsa('#minor .legend-btn');
    if (legendBtns[0]) {
      const dot = qs('.legend-dot', legendBtns[0]);
      captureHtml(legendBtns[0]);
      legendBtns[0].replaceChildren(dot, document.createTextNode('Required 8 credits'));
    }
    if (legendBtns[1]) {
      const dot = qs('.legend-dot', legendBtns[1]);
      captureHtml(legendBtns[1]);
      legendBtns[1].replaceChildren(dot, document.createTextNode('Electives 12 credits'));
    }
    setText(qs('#minor .eyebrow'), '03  Plans and Minors');
    setHtml(qs('#minor h2'), 'How does a Mathematics minor<br>allocate credits?');
    setText(
      qs('#minor .copy-col > p'),
      'The Wenzhou-Kean Mathematics minor requires 20 credits: 2 required calculus courses (8 credits) plus 12 credits of electives (MATH 2000 level or above, with at least 6 credits at the 3000 level or above). Open any major or minor plan to see credits earned and courses still remaining.'
    );
    const mList = qsa('#minor .feature-list li');
    if (mList[0]) {
      setText(qs('strong', mList[0]), 'Three-State Tracking');
      setText(qs('span', mList[0]), 'Separates completed, in-progress, and planned coursework across both United States and Chinese-side tracks to prevent missed prerequisites or double-counting.');
    }
    if (mList[1]) {
      setText(qs('strong', mList[1]), 'Official Degree Plans');
      setText(qs('span', mList[1]), 'Covers 21 undergraduate majors, 20 Wenzhou-Kean minors, and 54 Kean USA minors alongside the General Education list and original PDFs for quick catalog verification.');
    }

    // Section 04: Course Sync (#sync)
    setText(qs('#sync .eyebrow'), '04  Course Sync');
    setHtml(qs('#sync h2'), 'One browser extension,<br>automatic schedule sync');
    setHtml(
      qs('#sync .copy-col > p'),
      'No manual entry or copy-pasting text. Install the companion browser extension from Settings → Course Sync<sup class="fn"><a href="#fn-5" aria-label="Note 5">5</a></sup>, open KeanWISE or the Wenzhou-Kean portal, and click the icon to detect new enrollments, posted grades, and drops, then select to sync.'
    );
    const sList = qsa('#sync .feature-list li');
    if (sList[0]) {
      setText(qs('strong', sList[0]), 'Smart Status Matching');
      setText(qs('span', sList[0]), 'Uses your entry year and active term to tell in-progress, upcoming registered, graded, and dropped courses apart, surfacing only what changed.');
    }
    if (sList[1]) {
      setText(qs('strong', sList[1]), 'No Password Shared');
      setText(qs('span', sList[1]), 'One extension supports Chrome, Edge, and Firefox. It reads only the currently open portal tab when you click, never asking for your school credentials.');
    }
    setAttr(qs('#sync figure'), 'aria-label', 'Course sync extension preview');
    setAttr(qs('#sync .sync-tabs'), 'aria-label', 'Switch sync preview');
    const syncTabs = qsa('#sync .sync-tab');
    setText(syncTabs[0], 'KeanWISE (U.S. Track)');
    setText(syncTabs[1], 'Wenzhou-Kean Portal');
    setText(qs('#sync-status'), '3 updates detected');

    const syncUsRows = qsa('#sync-us .sync-row');
    const usData = [
      ['Corporate Finance II', '2026 Fall · In Progress', 'Added'],
      ['Financial Institutions and Markets', '2026 Spring · A', 'Grade Updated'],
      ['General Psychology', '2026 Spring · A', 'Up to Date']
    ];
    syncUsRows.forEach((r, i) => {
      if (!usData[i]) return;
      setText(qs('.sync-row-name', r), usData[i][0]);
      setText(qs('.sync-row-meta', r), usData[i][1]);
      setText(qs('.sync-tag', r), usData[i][2]);
    });
    const syncCnRows = qsa('#sync-china .sync-row');
    const cnData = [
      ['Arguing and Thinking', 'General Studies · Grade A', 'Grade Updated'],
      ['Situation and Policies', 'General Studies · In Progress', 'Added'],
      ['Social Concerns', 'General Studies · Completed', 'Up to Date']
    ];
    syncCnRows.forEach((r, i) => {
      if (!cnData[i]) return;
      setText(qs('.sync-row-name', r), cnData[i][0]);
      setText(qs('.sync-row-meta', r), cnData[i][1]);
      setText(qs('.sync-tag', r), cnData[i][2]);
    });
    const syncFoot = qs('#sync .sync-foot') || qs('#sync figure .lg-body > :last-child');
    if (syncFoot && syncFoot.children.length >= 2) {
      setHtml(syncFoot.children[0], 'Automatic detection · No text pasting<sup class="fn"><a href="#fn-6" aria-label="Note 6">6</a></sup>');
      setText(syncFoot.children[1], 'Review and sync to cloud');
    }

    // Section 05: Grades and GPA (#calculator)
    setText(qs('#calculator .eyebrow'), '05  Grades and GPA');
    setHtml(qs('#calculator h2'), 'How much does one grade<br>move your GPA?');
    setText(qs('#calculator .copy-col > p'), 'Try changing Corporate Finance II from B to A to see the instant lift on this sample semester.');
    const gList = qsa('#calculator .feature-list li');
    if (gList[0]) {
      setText(qs('strong', gList[0]), 'Dual-Track and Retakes');
      setText(qs('span', gList[0]), 'Supports United States 4.0 and Chinese-side weighted GPAs, retake grade replacement, and custom grade-point scales with live term and cumulative totals.');
    }
    if (gList[1]) {
      setText(qs('strong', gList[1]), 'What-If Forecasts');
      setHtml(qs('span', gList[1]), 'Built-in United States and Chinese-side what-if grades<sup class="fn"><a href="#fn-7" aria-label="Note 7">7</a></sup> let you preview hypothetical outcomes without ever overwriting your official transcript.');
    }
    setText(qs('#calculator .total-meta > span:first-child'), 'Sample Term GPA');
    const gradeRows = qsa('#calculator .grade');
    const gNames = [
      ['Corporate Finance II', 'FIN 3311 · 3 credits'],
      ['Financial Institutions and Markets', 'FIN 4310 · 3 credits'],
      ['General Psychology', 'PSY 1000 · 3 credits']
    ];
    gradeRows.forEach((r, i) => {
      if (!gNames[i]) return;
      setText(qs('.grade-name', r), gNames[i][0]);
      setText(qs('.grade-sub', r), gNames[i][1]);
      const btn = qs('button', r);
      const letter = qs('b', r)?.textContent || '';
      if (btn) setAttr(btn, 'aria-label', `${gNames[i][0]} · 3 credits, grade ${letter}`);
    });
    const picker = qs('#calculator .grade-picker');
    if (picker) setAttr(picker, 'aria-label', 'Choose grade');
    setText(qs('#calculator .calc-foot small'), 'Forecasts never modify official records.');
    setText(qs('#reset-gpa'), 'Reset Sample');

    // Section 01: Matins (#ai)
    setAttr(qs('#ai figure'), 'aria-label', 'Matins sample conversations');
    setText(qs('#ai .ai-id-text span'), 'Your personal academic assistant');
    setAttr(qs('#ai .ai-tabs'), 'aria-label', 'Switch AI example scenario');
    const aiTabs = qsa('#ai .ai-tab');
    setText(aiTabs[0], 'Course Planning');
    setText(aiTabs[1], 'Minors');
    setText(aiTabs[2], 'Grad Prep');
    setText(qs('#ai .gpa-delta'), 'Multi-Model AI');

    const aiCopy = {
      '#ai-progress': {
        q: 'How can I balance Finance, a Math minor and graduate applications?',
        a: 'Completed analysis from your academic record:\n01  Read 72 earned credits and current GPA snapshot\n02  Check Finance major, Math minor, and prerequisites\n03  Verify current graduate program requirements online\n04  Draft next semester course plan and credit load',
        tags: ['Suggested order: finish Calculus I before Calculus II. Confirm availability and credit rules with your school.']
      },
      '#ai-minor': {
        q: 'I am a Finance major considering a Wenzhou-Kean Mathematics minor. Which required courses am I still missing?',
        a: 'Cross-checking your Finance plan against the Wenzhou-Kean Mathematics minor (20 credits): Calculus I is already in your major plan. You still need Calculus II plus 12 credits of MATH 2000+ electives (at least 6 credits at the 3000+ level). Confirm double-counting rules with your department.',
        tags: ['Mathematics Minor Plan', 'Dual-Campus Catalog', 'Personal Academic Snapshot']
      },
      '#ai-grad': {
        q: 'I am targeting a Master’s in Finance or Data Science. What Wenzhou-Kean courses should I take to cover prerequisites?',
        a: 'Based on your completed and in-progress courses, prioritize calculus, linear algebra, probability and statistics, econometrics, and programming coursework to cover common quantitative prerequisites. I can check public sources when needed for a specific program.',
        tags: ['Graduate Prerequisite Mapping', 'Public Web Search', 'DeepSeek, Qwen, Kimi, GLM']
      }
    };
    for (const [sel, d] of Object.entries(aiCopy)) {
      const p = qs(sel);
      if (!p) continue;
      setText(qs('.ai-q .ai-role', p), 'Question');
      setText(qs('.ai-q p', p), d.q);
      setText(qs('.ai-a .ai-role', p), 'Matins');
      setText(qs('.ai-a p', p), d.a);
      qsa('.ai-tag', p).forEach((t, i) => { if (d.tags[i]) setText(t, d.tags[i]); });
    }
    const aiFoot = qs('#ai .calc-foot') || qs('#ai figure .lg-body > :last-child');
    if (aiFoot) {
      const smalls = qsa('small, span', aiFoot);
      if (smalls[0]) setText(smalls[0], '4 reasoning levels, web search, and image or document analysis.');
      if (smalls[1]) setText(smalls[1], 'Scoped to your account only');
    }

    setText(qs('#ai .eyebrow'), '01  Matins');
    setHtml(qs('#ai .copy-col h2'), 'Matins,<br>your personal academic assistant');
    setHtml(
      qs('#ai .copy-col > p'),
      'Your built-in academic assistant in GPAway, letting you switch freely across DeepSeek, Qwen, Kimi, and GLM with four reasoning levels<sup class="fn"><a href="#fn-3" aria-label="Note 3">3</a></sup>. Grounded in your transcript, degree plan, and course catalog, it calculates GPA, checks major and minor gaps, plans upcoming terms, and maps graduate prerequisites to your campus courses using public sources when needed<sup class="fn"><a href="#fn-4" aria-label="Note 4">4</a></sup>.'
    );
    const aList = qsa('#ai .feature-list li');
    if (aList[0]) {
      setText(qs('strong', aList[0]), 'Grounded Calculations');
      setText(qs('span', aList[0]), 'GPA, credits, and graduation progress are computed directly from your server-side academic snapshot and site catalog, clearly separating official grades from what-if simulations.');
    }
    if (aList[1]) {
      setText(qs('strong', aList[1]), 'Privacy Under Your Control');
      setText(qs('span', aList[1]), 'Off by default and reads your records only after explicit consent. Manage original image and file analysis or withdraw consent anytime in the Privacy Portal.');
    }

    // Section 06: Cloud Sync and Privacy (#privacy)
    setText(qs('#privacy .eyebrow'), '06  Cloud Sync and Privacy');
    setHtml(qs('#privacy h2'), 'Privacy first,<br>your data stays yours');
    setText(
      qs('#privacy .trust-head > p'),
      'From sign-in to storage, GPAway minimizes data collection, enforces strict access isolation, and keeps viewing, exporting, and permanently deleting your records in your hands.'
    );
    const tCards = qsa('#privacy .trust-card');
    if (tCards[0]) {
      setText(qs('h3', tCards[0]), 'Cloud Sync and JSON Backup');
      setHtml(qs('p', tCards[0]), 'Once signed in<sup class="fn"><a href="#fn-8" aria-label="Note 8">8</a></sup>, schedules, grades, and term settings stay synced across desktop, tablet, and mobile. Export standard JSON backups anytime for offline archives or migration.');
    }
    if (tCards[1]) {
      setText(qs('h3', tCards[1]), 'Flexible Sign-In, Passkeys, and Two-Factor Authentication');
      setText(qs('p', tCards[1]), 'Sign in with email, Google, Microsoft, or passwordless Passkeys. Standard time-based two-factor authentication works seamlessly with Okta Verify, Google Authenticator, and Microsoft Authenticator.');
    }
    if (tCards[2]) {
      setText(qs('h3', tCards[2]), 'AI Training Boundary');
      setHtml(qs('p', tCards[2]), 'Matins is completely optional. Unless you explicitly consent and enable analysis, your academic records and chat data are never used to train AI models<sup class="fn"><a href="#fn-9" aria-label="Note 9">9</a></sup>. When enabled, only necessary academic summaries and authorized attachments are sent.');
    }
    if (tCards[3]) {
      setText(qs('h3', tCards[3]), 'Dedicated Privacy Portal');
      setHtml(qs('p', tCards[3]), 'Visit the <a href="https://privacy.gpaway.cn/">Privacy Portal</a> anytime to request a cloud data export, track export history, review recent sign-in logs, or permanently delete your account.');
    }

    // End CTA and Footer
    setText(qs('.end h2'), 'Start planning today');
    setText(qs('.end .pill'), 'Get Started');
    const fLinks = qsa('footer nav a');
    setText(fLinks[0], 'Terms of Service');
    setText(fLinks[1], 'Privacy Policy');

    // Footnotes (natural, clear English disclosures with zero dashes)
    setAttr(qs('#footnotes'), 'aria-label', 'Page notes and disclosures');
    setText(qs('.footnotes-eyebrow'), 'Notes');
    const fnTexts = [
      'GPAway is independently built and maintained by Wenzhou-Kean University students and is not affiliated with, endorsed by, or sponsored by Wenzhou-Kean University or Kean University. Figures and forecasts are for personal planning only; always confirm official registration, minor declarations, credits, and graduation audits with university systems.',
      'Degree plans, dual-campus minor requirements, 4,553 United States course codes, and 68 Chinese-side courses reflect the currently archived catalog snapshot. Applicable plans by entry year, actual term offerings, prerequisites, and seat availability may change; verify against current official catalogs before registering.',
      'Matins supports DeepSeek, Qwen, Kimi, GLM, and other compatible models with four reasoning levels. Available models, web search, and quotas reflect what is shown live in the app and may evolve across releases.',
      'Course recommendations, major and minor checks, and graduate-program prerequisite mapping in Matins are continuously evolving and may contain omissions or inaccuracies. Always verify admission prerequisites, deadlines, and policies on official graduate admissions sites.',
      'The course sync extension is under continuous refinement and supports desktop Chrome, Edge, and Firefox. Because school portal layouts or endpoints can change periodically, please review each detected item before syncing and keep a JSON backup beforehand.',
      'All courses, credit breakdowns, extension sync states, sample GPAs, and AI conversations on this page are illustrative examples and do not represent real student records.',
      'What-if grades and homepage calculator examples are strictly for simulation and never overwrite official grade records. Default United States 4.0 and Chinese-side GPA scales can be customized in the main app; official transcripts govern special marks, retakes, and transfer credits.',
      'Cloud sync, Matins, Passkeys, two-factor authentication, and the Privacy Portal require a signed-in account.',
      'Matins is strictly optional; no academic data is sent to any AI provider when disabled. Only after you opt in and submit a question are necessary academic summaries and authorized attachments sent to generate your answer. See our <a href="/legal/privacy">Privacy Policy</a> for details.'
    ];
    fnTexts.forEach((html, i) => {
      const li = qs(`#fn-${i + 1} > span:last-child`);
      if (li) setHtml(li, html);
    });

    attachDynamicObservers();
  }

  const GLOBE_SVG = '<svg class="lang-globe" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19"/><path d="M12 2.5a14.5 14.5 0 0 1 0 19"/><path d="M12 2.5a14.5 14.5 0 0 0 0 19"/></svg>';
  const CARET_SVG = '<svg class="lang-caret" width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.25 6 7.75l3.5-3.5"/></svg>';

  const LANG_OPTIONS = [
    ['zh', '简体中文', '简体'],
    ['zh-Hant', '繁體中文', '繁體'],
    ['en', 'English', 'EN']
  ];

  let menuRef = null;
  let btnRef = null;

  // 初始化语言切换器。
  function setupSwitcher() {
    const existing = qs('#lang-toggle');
    if (!existing) return;
    btnRef = existing;
    if (existing.closest('.lang-switcher')) {
      menuRef = qs('.lang-menu', existing.closest('.lang-switcher'));
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'lang-switcher';
    wrap.setAttribute('data-i18n-skip', 'true');
    existing.parentNode.insertBefore(wrap, existing);
    wrap.appendChild(existing);

    existing.setAttribute('aria-haspopup', 'menu');
    existing.setAttribute('aria-expanded', 'false');

    const menu = document.createElement('div');
    menu.className = 'lang-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    menuRef = menu;

    for (const [code, label] of LANG_OPTIONS) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'lang-menu-item';
      item.dataset.langCode = code;
      item.setAttribute('role', 'menuitemradio');
      item.textContent = label;
      item.addEventListener('click', () => {
        menu.hidden = true;
        existing.setAttribute('aria-expanded', 'false');
        if (code !== i18n.getLang()) i18n.setLang(code);
      });
      menu.appendChild(item);
    }

    wrap.appendChild(menu);

    // 关闭菜单。
    const closeMenu = () => {
      menu.hidden = true;
      existing.setAttribute('aria-expanded', 'false');
    };

    existing.addEventListener('click', e => {
      e.stopPropagation();
      const open = menu.hidden;
      menu.hidden = !open;
      existing.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', e => {
      if (!menu.hidden && !wrap.contains(e.target)) closeMenu();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !menu.hidden) { closeMenu(); existing.focus(); }
    });
  }

  // 更新切换按钮标签。
  function updateToggleLabel() {
    if (!btnRef) return;
    const cur = i18n.getLang?.() || 'zh';
    const opt = LANG_OPTIONS.find(([id]) => id === cur) || LANG_OPTIONS[0];
    btnRef.innerHTML = `${GLOBE_SVG}<span class="lang-label-full">${opt[1]}</span><span class="lang-label-short">${opt[2]}</span>${CARET_SVG}`;
    btnRef.setAttribute('aria-label', cur === 'en' ? 'Switch language' : (cur === 'zh-Hant' ? '切換語言' : '切换语言'));
    if (menuRef) {
      qsa('.lang-menu-item', menuRef).forEach(item => {
        const active = item.dataset.langCode === cur;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-checked', String(active));
      });
    }
  }

  // Only read a public course when its example is expanded and visible.
  // Re-render the original rules on language changes, including during a read.
  const examples = qsa('#courses details[name="finance"]');
  const publicRules = new Map();
  const visible = new Set();
  function showExample(el) {
    if (!el.open || !visible.has(el)) return;
    const code = qs('.course-code',el)?.textContent.trim();
    const out = qs('p',el);
    if (!out || !/^FIN \d{4}$/.test(code)) return;
    const local = (zh,en) => i18n.isEn() ? en : isZhHant() ? toTC(zh) : zh;
    const row = publicRules.get(code);
    if (row && row.expires>Date.now()) {
      const data=row.data;
      if (data?.status==='listed') {
        const kinds = {
          prerequisite:local('先修','Prerequisite'), corequisite:local('同修','Corequisite'),
          either:local('先修或同修','Prior or concurrent'), other:local('其他要求','Other requirement')
        };
        out.textContent=data.items.map(item=>{
          const type=kinds[item.kind]||kinds.other;
          const note=item.kind==='other'||item.required!==true||item.invalid ? item.note : '';
          const verify=item.invalid ? local('待核对','Check with the school') : '';
          return [type,item.text,note,verify].filter(Boolean).join(' · ');
        }).join('\n');
      } else if (data?.status==='none') out.textContent=local('KeanWISE 未列出通用先修或同修要求。','KeanWISE lists no general requirements here.');
      else out.textContent=local('暂时无法核对 KeanWISE 要求，请稍后重新展开。','Could not verify KeanWISE requirements. Reopen to retry.');
      return;
    }
    out.textContent=local('正在读取 KeanWISE 课程要求…','Checking KeanWISE requirements…');
    if (row?.pending) return;
    publicRules.set(code,{pending:true});
    const finish=data=>{
      publicRules.set(code,{data,expires:Date.now()+(data?180000:3000)});
      showExample(el);
    };
    fetch('/api/keanwise-catalog?mode=requisites&course='+encodeURIComponent(code),{
      credentials:'omit', redirect:'error', signal:AbortSignal.timeout(14000)
    }).then(r=>r.ok?r.json():null).then(r=>{
      if (!r?.ok || r.source!=='KeanWISE' || r.scope!=='course' || r.courseCode!==code || r.stale ||
          !Array.isArray(r.items) || r.status!==(r.items.length?'listed':'none')) return finish(null);
      finish(r);
    }).catch(()=>finish(null));
  }
  const observer = 'IntersectionObserver' in window && new IntersectionObserver(entries=>{
    for (const {target, isIntersecting} of entries) {
      if(isIntersecting) { visible.add(target); showExample(target); }
      else visible.delete(target);
    }
  });
  examples.forEach(el=>{
    if(observer) observer.observe(el);
    else visible.add(el);
    el.addEventListener('toggle',()=>showExample(el));
  });

  // 渲染当前视图。
  function render() {
    if (i18n.isEn()) {
      applyEnglish();
    } else if (isZhHant()) {
      applyTraditional();
      setText(qs('#ai-progress .ai-a p'), '已結合你的學業記錄完成梳理：\n01　讀取已修 72 學分與目前績點快照\n02　核對金融主修、數學輔修與先修條件\n03　連網核對目標碩士課程當期先修要求\n04　產生下學期建議選課與學分安排');
    } else {
      restoreAll();
      document.title = origTitle;
    }
    // Restore the active interaction rather than the initial demo values.
    qsa('[data-demo-source]').forEach(el => {
      const source = el.dataset.demoSource;
      el.textContent = i18n.isEn() ? translateDynamicTextEn(source) || source
        : isZhHant() ? toTC(source) : source;
    });
    updateToggleLabel();
    examples.forEach(showExample);
    window.dispatchEvent(new Event('resize'));
  }

  setupSwitcher();
  window.addEventListener('gpaway:langchange', render);
  render();
})();