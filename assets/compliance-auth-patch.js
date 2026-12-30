/* GPAway 合规与登录体验增强补丁（紧随 liquid-glass-auth.js 加载） */
(function () {
  const authPage = document.getElementById('auth-page');
  const authBootOverlay = document.getElementById('auth-boot-overlay');
  const authBootLabel = document.getElementById('auth-boot-label');
  const authError = document.getElementById('auth-error');
  const authForm = document.getElementById('auth-form');
  const submitBtn = document.getElementById('auth-submit');

  // 1. 账号暂停跳转（跳转至主域 /account/suspended）
  // 展示账号暂停说明。
  window.__gpawayShowSuspension = () => {
    location.assign('/account/suspended');
  };

  // 2. 启动核验遮罩与登录错误提示工具
  // 切换认证启动状态。
  window.__gpawaySetAuthBootLoading = (visible, label = '正在核验登录状态…') => {
    if (authBootLabel && label) authBootLabel.textContent = label;
    if (authBootOverlay) authBootOverlay.hidden = !visible;
  };
  // 显示认证页。
  window.__gpawayRevealAuthPage = () => {
    if (authBootOverlay) authBootOverlay.hidden = true;
    if (authPage && !window.__gpawayActiveAccount) authPage.hidden = false;
  };
  // 展示认证错误。
  window.__gpawayShowAuthError = (msg) => {
    if (!msg) return;
    if (authError) {
      authError.textContent = msg;
      authError.classList.add('is-visible');
    }
    window.__gpawayAnnounce?.(msg);
  };

  // 3. 第三方 OAuth 登录用户隐藏设置页中的“修改邮箱”入口
  // 同步第三方邮箱控件。
  window.__gpawaySyncThirdPartyEmailUI = (isThirdParty) => {
    window.__gpawayIsThirdPartyUser = Boolean(isThirdParty);
    const editBtn = document.getElementById('profile-edit-email-btn');
    const editForm = document.getElementById('profile-email-form');
    if (editBtn) editBtn.hidden = Boolean(isThirdParty);
    if (editForm && isThirdParty) {
      editForm.hidden = true;
      editForm.classList.remove('is-open');
    }
  };

  // 4. 从后台标签页切回登录页时恢复手绘动画可见状态
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && authPage && !authPage.hidden && !window.__gpawayActiveAccount) {
      const sketchScene = document.getElementById('auth-scene-sketch');
      const previewScene = document.getElementById('auth-scene-preview');
      if (sketchScene && !sketchScene.classList.contains('is-active') && (!previewScene || !previewScene.classList.contains('is-active'))) {
        sketchScene.classList.add('is-active');
      }
      window.dispatchEvent(new Event('resize'));
    }
  });

  // 4b. 始终保持底部服务条款/隐私政策提示在登录与注册页签下均可点击
  const footnoteReveal = document.querySelector('.auth-footnote-reveal');
  if (footnoteReveal) {
    // 保持脚注可交互。
    const keepFootnoteInteractive = () => {
      if (footnoteReveal.classList.contains('is-collapsed')) footnoteReveal.classList.remove('is-collapsed');
      if (footnoteReveal.hasAttribute('inert')) footnoteReveal.removeAttribute('inert');
    };
    keepFootnoteInteractive();
    new MutationObserver(keepFootnoteInteractive).observe(footnoteReveal, {
      attributes: true,
      attributeFilter: ['class', 'inert']
    });
  }

  // 4c. 主站课程与设置视图统一归口路由同步（/app、/app/courses/*、/app/settings/*）
  const appShell = document.getElementById('app-shell');
  if (appShell) {
    let syncingFromPath = false;
    // 授权参数由对应的登录模块消费，界面切换不能提前清空它们。
    function isOAuthUrl() {
      const query = new URLSearchParams(location.search);
      const fragment = new URLSearchParams(location.hash.slice(1));
      return ['code', 'state', 'error', 'error_description', 'access_token', 'refresh_token', 'token_hash']
        .some(key => query.has(key) || fragment.has(key));
    }

    // 只接受本站实际开放的应用路径和订阅锚点，不保留查询串或完整 URL。
    function isAppDestination(path) {
      return typeof path === 'string' && /^\/app(?:\/(?:ai(?:\/[A-Za-z0-9_-]{1,128})?|dashboard|keanwise|calendar|courses(?:\/(?:us(?:\/(?:registered|planned|minor|guide|forecast))?|china(?:\/(?:guide|forecast))?)?)?|settings(?:\/(?:profile|sync|term|rules|backup|privacy))?)?)?(?:#subscription)?$/.test(path);
    }

    // 随本次授权请求保存入口，手机密码页临时使用 #login 时仍记得订阅入口。
    window.__gpawayCurrentAppDestination = () => {
      const subscription = location.hash === '#subscription' ||
        (location.hash === '#login' && history.state?.gpawaySubscription === true);
      const path = normalizeAppPath(location.pathname) + (subscription ? '#subscription' : '');
      return !isOAuthUrl() && isAppDestination(path) ? path : '/app';
    };

    // 仅在认证完成后还原初始视图，保留回调时已指定的具体页面。
    window.__gpawayRestoreAppDestination = path => {
      if (!window.__gpawayActiveAccount?.cloud || !isAppDestination(path) || isOAuthUrl()) return;
      if (!['/', '/app'].includes(location.pathname) || location.hash === '#subscription') return;
      history.replaceState(history.state, '', path);
    };

    /** 同步更新浏览器地址栏友好路由路径（不刷新页面）。 */
    function setAppPath(path, push = true) {
      if (syncingFromPath || isOAuthUrl()) return;
      if (location.pathname === path && !location.search) return;
      try {
        if (push) history.pushState(null, '', path);
        else history.replaceState(null, '', path);
      } catch {}
    }

    /** 规范化路径（去掉尾斜杠，并将旧的 /courses/*、/settings/* 映射至 /app/*）。 */
    function normalizeAppPath(rawPath) {
      const trimmed = (rawPath || '/app').replace(/\/+$/, '') || '/';
      if (trimmed === '/' || trimmed === '/app') return '/app';
      if (trimmed.startsWith('/app/')) return trimmed;
      if (trimmed === '/courses' || trimmed.startsWith('/courses/')) return '/app' + trimmed;
      if (trimmed === '/settings' || trimmed.startsWith('/settings/')) return '/app' + trimmed;
      return '/app';
    }

    /** 根据当前 URL 路径自动切换到主站对应的课程或设置视图。 */
    function applyPathToApp() {
      if (appShell.hidden || isOAuthUrl()) return;
      const p = normalizeAppPath(location.pathname);
      let canonical = p;
      syncingFromPath = true;
      try {
        if (p === '/app/courses' || p === '/app/courses/us' || p === '/app/courses/us/registered') {
          canonical = '/app/courses/us/registered';
          document.querySelector('[data-usview="registered"]')?.click();
        } else if (p === '/app/courses/us/planned') {
          document.querySelector('[data-usview="planned"]')?.click();
        } else if (p === '/app/courses/us/minor') {
          document.querySelector('[data-usview="minor"]')?.click();
        } else if (p === '/app/courses/us/forecast') {
          document.querySelector('[data-usview="forecast"]')?.click();
        } else if (p === '/app/courses/us/guide') {
          document.querySelector('#us-course-dock [data-usview="guide"], #course-navigation [data-usview="guide"]')?.click();
        } else if (p === '/app/courses/china/forecast' || p === '/app/courses/china/guide') {
          canonical = '/app/courses/china';
          document.querySelector('[data-system="China"]')?.click();
        } else if (p === '/app/courses/china') {
          document.querySelector('[data-system="China"]')?.click();
        } else if (p === '/app/keanwise') {
          document.querySelector('[data-page="keanwise"]')?.click();
        } else if (p === '/app/calendar') {
          document.querySelector('[data-page="calendar"]')?.click();
        } else if (p === '/app/settings') {
          document.querySelector('[data-page="settings"]')?.click();
          document.querySelector('[data-settings-back]')?.click();
        } else if (p.startsWith('/app/settings/')) {
          const sub = p.slice('/app/settings/'.length);
          document.querySelector('[data-page="settings"]')?.click();
          document.querySelector(`[data-settings-open="${sub}"]`)?.click();
        } else {
          canonical = isAppDestination(p) ? p : '/app';
          document.querySelector('[data-page="analysis"]')?.click();
        }
      } finally {
        syncingFromPath = false;
      }
      if (location.pathname !== canonical) setAppPath(canonical, false);
    }

    document.addEventListener('click', (e) => {
      if (syncingFromPath || appShell.hidden) return;
      const t = e.target.closest('button, a');
      if (!t) return;
      if (t.matches('[data-page="home"], [data-page="analysis"], [data-m-tab="analysis"]')) setAppPath('/app');
      else if (t.matches('[data-page="keanwise"], [data-m-tab="keanwise"]')) setAppPath('/app/keanwise');
      else if (t.matches('[data-page="calendar"], [data-m-tab="calendar"]')) setAppPath('/app/calendar');
      else if (t.matches('[data-page="settings"]')) setAppPath('/app/settings');
      else if (t.matches('[data-usview="registered"], [data-m-view="registered"]')) setAppPath('/app/courses/us/registered');
      else if (t.matches('[data-usview="planned"], [data-m-view="planned"]')) setAppPath('/app/courses/us/planned');
      else if (t.matches('[data-usview="guide"], [data-m-view="guide"]')) setAppPath('/app/courses/us/guide');
      else if (t.matches('[data-cn-forecast]')) setAppPath('/app/courses/china/forecast');
      else if (t.matches('[data-cn-guide]')) setAppPath('/app/courses/china/guide');
      else if (t.matches('[data-usview="minor"], [data-m-view="minor"]')) setAppPath('/app/courses/us/minor');
      else if (t.matches('[data-usview="forecast"], [data-m-view="forecast"]')) setAppPath('/app/courses/us/forecast');
      else if (t.matches('[data-system="China"], [data-m-sys="China"]')) setAppPath('/app/courses/china');
      else if (t.matches('[data-m-sys="US"]')) setAppPath('/app/courses/us/registered');
      else if (t.matches('[data-start="US"]')) setAppPath('/app/courses/us/registered');
      else if (t.matches('[data-settings-open]')) {
        const sub = t.getAttribute('data-settings-open');
        if (sub) setAppPath('/app/settings/' + sub);
      } else if (t.matches('[data-settings-back]')) {
        setAppPath('/app/settings');
      }
    });

    window.addEventListener('popstate', () => {
      if (!appShell.hidden) applyPathToApp();
    });

    let initialApplied = false;
    const shellObserver = new MutationObserver(() => {
      if (!appShell.hidden && !initialApplied) {
        initialApplied = true;
        setTimeout(applyPathToApp, 0);
      } else if (appShell.hidden) {
        initialApplied = false;
      }
    });
    shellObserver.observe(appShell, { attributes: true, attributeFilter: ['hidden'] });
    if (!appShell.hidden) {
      initialApplied = true;
      setTimeout(applyPathToApp, 0);
    }
  }

  // 5. 登录提交期间在按钮上显示加载转圈动画（兼容简中、繁中与英文按钮文案）
  if (submitBtn && authForm) {
    const busyLabels = new Set([
      '登录', '继续', '继续验证邮箱',
      '登入', '繼續', '繼續驗證郵箱', '繼續驗證電子郵件',
      'Sign In', 'Continue', 'Continue to Verify Email'
    ]);
    const observer = new MutationObserver(() => {
      const busy = submitBtn.disabled && busyLabels.has(submitBtn.textContent.trim());
      submitBtn.toggleAttribute('data-login-spinner', busy);
      if (busy) submitBtn.setAttribute('aria-busy', 'true');
      else submitBtn.removeAttribute('aria-busy');
    });
    observer.observe(submitBtn, { attributes: true, attributeFilter: ['disabled'] });
  }

  // 5b. 避免页面刚载入时点击 Google / Microsoft 登录按钮早于 __gpawayCloud 初始化完成
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-auth-provider]');
    if (!btn || window.__gpawayCloud || btn.dataset.gpReadyReplay === '1') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    btn.disabled = true;
    btn.setAttribute('data-login-spinner', '');
    btn.setAttribute('aria-busy', 'true');
    const wait = window.__gpawayCloudReady || new Promise(resolve => {
      const timer = setInterval(() => {
        if (window.__gpawayCloud) { clearInterval(timer); resolve(); }
      }, 50);
      setTimeout(() => { clearInterval(timer); resolve(); }, 12000);
    });
    wait.finally(() => {
      btn.disabled = false;
      btn.removeAttribute('data-login-spinner');
      btn.removeAttribute('aria-busy');
      if (window.__gpawayCloud) {
        btn.dataset.gpReadyReplay = '1';
        btn.click();
        delete btn.dataset.gpReadyReplay;
      } else {
        window.__gpawayShowAuthError?.('登录暂未完成，请稍后重试。');
      }
    });
  }, true);

  // 6. 检测用户从 Google 或 Microsoft 授权页直接点浏览器返回（bfcache）未完成登录时的提示
  let oauthPending = false;
  document.querySelectorAll('[data-auth-provider="google"], [data-auth-provider="microsoft"]').forEach(btn => {
    btn.addEventListener('click', () => { oauthPending = true; });
  });
  window.addEventListener('pageshow', (e) => {
    if (oauthPending && e.persisted && !window.__gpawayActiveAccount) {
      oauthPending = false;
      document.querySelectorAll('[data-auth-provider="google"], [data-auth-provider="microsoft"]').forEach(btn => {
        btn.disabled = false;
        btn.removeAttribute('data-login-spinner');
        btn.removeAttribute('aria-busy');
      });
      window.__gpawayShowAuthError('登录失败');
    }
  });

  // 7. 挂载「KeanWISE 课程」与「日历」两个 Dock 栏目、桌面导航、页面容器与统一云端状态桥接
  // 在 glisse-ui.js 执行前同步插入 5 栏目 Dock，使液态玻璃底栏原生接管 5 个标签。
  (function mountKeanwiseAndCalendar() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    const STORAGE_KEY = 'gpaway.v1';
    const tabbar = document.querySelector('header.masthead nav.tabbar');
    const favDesk = tabbar?.querySelector('button[data-page="favorites"]');
    const settingsDesk = tabbar?.querySelector('button[data-page="settings"]');
    const anchorDesk = favDesk || settingsDesk;
    if (tabbar && anchorDesk && !tabbar.querySelector('[data-page="keanwise"]')) {
      const calBtn = document.createElement('button');
      calBtn.type = 'button';
      calBtn.dataset.page = 'calendar';
      calBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18M8 13.5h2M14 13.5h2M8 17.5h2M14 17.5h2"/></svg><span>日历</span>';
      const kwBtn = document.createElement('button');
      kwBtn.type = 'button';
      kwBtn.dataset.page = 'keanwise';
      kwBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8.5 11h5M11 8.5v5"/></svg><span>KeanWISE 课程</span>';
      // 侧栏顺序：Matins → 课程 → 日历 → KeanWISE 课程 → 课程收藏 → 设置
      anchorDesk.before(calBtn, kwBtn);
    }

    const dock = document.getElementById('mobile-dock');
    const settingsDock = dock?.querySelector('button[data-m-tab="settings"]');
    if (dock && settingsDock && !dock.querySelector('[data-m-tab="keanwise"]')) {
      const calTab = document.createElement('button');
      calTab.type = 'button';
      calTab.className = 'mobile-dock-tab';
      calTab.dataset.mTab = 'calendar';
      calTab.setAttribute('aria-label', '日历');
      calTab.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18M8 13.5h2M14 13.5h2M8 17.5h2M14 17.5h2"/></svg><span>日历</span>';
      const kwTab = document.createElement('button');
      kwTab.type = 'button';
      kwTab.className = 'mobile-dock-tab';
      kwTab.dataset.mTab = 'keanwise';
      kwTab.setAttribute('aria-label', 'KeanWISE 课程');
      kwTab.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8.5 11h5M11 8.5v5"/></svg><span>KeanWISE</span>';
      // 底部 Dock 顺序与桌面一致：Matins → 课程 → 日历 → KeanWISE → 设置
      settingsDock.before(calTab, kwTab);
    }

    const main = document.querySelector('#app-shell main.wrap');
    if (main && !document.getElementById('keanwise-page')) {
      const kwPage = document.createElement('section');
      kwPage.id = 'keanwise-page';
      kwPage.setAttribute('aria-labelledby', 'keanwise-title');
      kwPage.hidden = true;
      const calPage = document.createElement('section');
      calPage.id = 'calendar-page';
      calPage.setAttribute('aria-labelledby', 'calendar-title');
      calPage.hidden = true;
      main.append(kwPage, calPage);
    }

    const selfVer = (document.currentScript?.src || '').match(/[?&]v=([a-f0-9]+)/i)?.[1] || '20261230v6';
    const bundleVer = (document.querySelector('script[src*="/assets/core-bundle.js"]')?.getAttribute('src') || '').match(/[?&]v=([a-f0-9]+)/i)?.[1] || '';
    const assetVer = bundleVer ? `${selfVer}-${bundleVer}` : selfVer;

    if (!document.querySelector('link[href^="/assets/keanwise-calendar.css"]')) {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = `/assets/keanwise-calendar.css?v=${assetVer}`;
      document.head.append(css);
    }

    /** 顺序加载脚本并保证执行依赖。 */
    function loadScripts(urls) {
      let chain = Promise.resolve();
      for (const src of urls) {
        const base = src.split('?')[0];
        if (document.querySelector(`script[src^="${base}"]`)) continue;
        chain = chain.then(() => new Promise(resolve => {
          const s = document.createElement('script');
          s.src = src;
          s.onload = s.onerror = resolve;
          document.body.append(s);
        }));
      }
      return chain;
    }

    const ready = loadScripts([
      `/assets/term-planner-store.js?v=${assetVer}`,
      `/assets/keanwise-catalog.js?v=${assetVer}`,
      `/assets/calendar-planner.js?v=${assetVer}`
    ]);

    /** 读取当前账号作用域下的共享学业状态对象（优先复用 Core.load 避免云端账号 key 不一致）。 */
    function readData() {
      if (typeof window.__gpawayReadCoreData === 'function') {
        try { return window.__gpawayReadCoreData(); } catch {}
      }
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      } catch {}
      return { version: 1, currentTerm: null, US: { records: {}, rules: '' }, China: { records: {}, rules: '' } };
    }

    /** 写入共享学业状态（回退路径，主路径走 __gpawayWriteCoreData 写入当前账号作用域并同步云端）。 */
    function writeData(next) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {}
    }

    /** 显示全局 Toast 提示，并在 3 秒后自动收起。 */
    function showToast(text, undo) {
      clearTimeout(window.__kwToastTimer);
      if (typeof window.__gpawayRenderToast === 'function') {
        window.__gpawayRenderToast(text, undo);
        if (text) {
          window.__kwToastTimer = setTimeout(() => {
            try { window.__gpawayRenderToast(''); } catch {}
          }, 3000);
        }
        return;
      }
      const el = document.getElementById('toast');
      if (!el) return;
      el.textContent = text;
      el.classList.add('is-visible');
      window.__kwToastTimer = setTimeout(() => el.classList.remove('is-visible'), 3000);
    }

    /** 同步顶部导航与底部 5 栏目 Dock 激活态。 */
    function syncNavActive(target) {
      for (const name of ['home', 'courses', 'analysis', 'favorites', 'keanwise', 'calendar', 'settings']) {
        const el = document.getElementById(name + '-page');
        if (el) el.hidden = name !== target;
      }
      document.querySelectorAll('header.masthead nav [data-page]').forEach(btn => {
        if (btn.dataset.page === target) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
      });
      const courseNav = document.getElementById('course-navigation');
      if (courseNav) {
        courseNav.toggleAttribute('data-active', target === 'courses');
        if (target !== 'courses') courseNav.querySelector('[aria-current="page"]')?.removeAttribute('aria-current');
      }
      const tabs = Array.from(document.querySelectorAll('#mobile-dock .mobile-dock-tab'));
      const idx = tabs.findIndex(b => b.dataset.mTab === target);
      if (dock && idx >= 0) dock.dataset.activeIdx = String(idx);
      tabs.forEach(b => {
        if (b.dataset.mTab === target) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      });
    }

    /** 打开「KeanWISE 课程」或「日历」页面。 */
    function openCustomPage(target) {
      window.__gpawayLeaveNativePage?.();
      syncNavActive(target);
      try {
        const path = '/app/' + target;
        if (location.pathname !== path) history.pushState(null, '', path);
      } catch {}
      window.scrollTo({ top: 0, behavior: 'auto' });
      ready.then(() => {
        if (target === 'keanwise') window.GPAwayKeanwiseCatalog?.render?.();
        if (target === 'calendar') window.GPAwayCalendarPlanner?.render?.();
      });
    }

    const origNav = window.__gpawayNavigatePage;
    window.__gpawayNavigatePage = targetPage => {
      if (targetPage === 'keanwise' || targetPage === 'calendar') {
        openCustomPage(targetPage);
        return;
      }
      document.getElementById('keanwise-page')?.setAttribute('hidden', '');
      document.getElementById('calendar-page')?.setAttribute('hidden', '');
      origNav?.(targetPage);
    };

    const origSync = window.__gpawaySyncKeanwise;
    if (typeof origSync === 'function') {
      window.__gpawaySyncKeanwise = function (...args) {
        const res = origSync.apply(this, args);
        ready.then(() => window.GPAwayCalendarPlanner?.syncFromPluginItems?.(args[0]));
        return res;
      };
    }

    /** 将 KeanWISE 学期编码（如 2026FAW / 2027SPW）映射为 GPAway 注册学期键（如 0-秋季 / 1-春季）。 */
    function resolveTermKey(next, termCode) {
      const fallback = (() => {
        const d = next || readData();
        return typeof d.currentTerm === 'number'
          ? Math.floor(d.currentTerm / 2) + (d.currentTerm % 2 ? '-春季' : '-秋季')
          : (d.currentTerm || '0-秋季');
      })();
      const raw = String(termCode || '').trim().toUpperCase();
      const m = raw.match(/^(\d{4})(FA|SP|SU|S1|S2|WI|WB)(?:WZ|W)?$/);
      if (!m) return fallback;
      const year = parseInt(m[1], 10);
      const season = m[2];
      const enroll = Number.isInteger(next?.enrollmentYear) ? next.enrollmentYear : null;
      if (enroll === null) return fallback;
      const seasonMap = { FA: [0, '秋季'], WI: [-1, '冬季'], WB: [-1, '冬季'], SP: [-1, '春季'], SU: [-1, '夏季'], S1: [-1, '夏季'], S2: [-1, '夏季'] };
      const entry = seasonMap[season];
      if (!entry) return fallback;
      const yIdx = year - enroll + entry[0];
      if (yIdx < 0 || yIdx > 3) return fallback;
      return `${yIdx}-${entry[1]}`;
    }

    window.GPAwayPlannerBridge = {
      getData: readData,
      resolveTermKey,
      getCurrentTermKey: () => {
        const d = readData();
        return typeof d.currentTerm === 'number'
          ? Math.floor(d.currentTerm / 2) + (d.currentTerm % 2 ? '-春季' : '-秋季')
          : (d.currentTerm || '0-秋季');
      },
      lookupCourseTitle: code => window.__gpawayCatalogLookup?.(code)?.name || window.__gpawayOfficialTitle?.(code) || '',
      syncRegistrationCourse: (next, termKey, courseCode, action, sec = null) => {
        if (!termKey || !courseCode) return;
        const normCode = String(courseCode || '').trim().toUpperCase().replace(/\s+/g, ' ');
        const hit = window.__gpawayCatalogLookup?.(normCode);
        const courseId = hit?.system === 'US' ? hit.id : normCode;
        if (!courseId) return;
        if (!hit) {
          if (!next.kwCourseMeta || typeof next.kwCourseMeta !== 'object') next.kwCourseMeta = {};
          const cnTitle = window.__gpawayOfficialTitle?.(normCode) || '';
          next.kwCourseMeta[courseId] = {
            id: courseId,
            code: normCode,
            name: cnTitle || sec?.title || normCode,
            credits: Number.isFinite(sec?.credits) ? sec.credits : 3,
            system: 'US',
            category: ''
          };
          window.__gpawayKwCourseMeta = next.kwCourseMeta;
        }
        if (!next.registrations || typeof next.registrations !== 'object') next.registrations = {};
        const list = Array.isArray(next.registrations[termKey]) ? next.registrations[termKey] : [];
        if (action === 'add') {
          if (!list.includes(courseId)) next.registrations[termKey] = [...list, courseId];
        } else if (action === 'remove') {
          const rec = next.US?.records?.[courseId];
          if (!rec || (!rec.grade && rec.status !== 2)) {
            next.registrations[termKey] = list.filter(id => id !== courseId);
          }
        }
      },
      updateData: (change, opts = {}) => {
        if (typeof window.__gpawayWriteCoreData === 'function') {
          window.__gpawayWriteCoreData(change, opts?.targetTermKey);
        } else {
          const next = readData();
          change(next);
          writeData(next);
          window.__gpawayReloadFromStorage?.();
          if (window.__gpawayActiveAccount?.cloud) window.__gpawayCloud?.save?.();
        }
        window.GPAwayKeanwiseCatalog?.syncPlannedButtons?.();
        window.GPAwayCalendarPlanner?.onDataChanged?.();
      },
      showToast,
      openPage: target => {
        if (target === 'keanwise' || target === 'calendar') {
          openCustomPage(target);
          return;
        }
        window.__gpawayNavigatePage?.(target);
      },
      openPlannedCourses: () => window.__gpawayNavigateCourses?.('US', 'registered')
    };

    document.addEventListener('click', e => {
      const btn = e.target.closest('button[data-page="keanwise"], button[data-page="calendar"], button[data-m-tab="keanwise"], button[data-m-tab="calendar"]');
      if (btn) {
        const target = btn.dataset.page || btn.dataset.mTab;
        openCustomPage(target);
        return;
      }
      const otherNav = e.target.closest('button[data-page], button[data-m-tab], #course-navigation button');
      if (otherNav) {
        const kw = document.getElementById('keanwise-page');
        const cal = document.getElementById('calendar-page');
        if (kw) kw.hidden = true;
        if (cal) cal.hidden = true;
      }
    });

    /** 为「设置」页功能卡片注入简约手绘风格简笔画图标、副标题与底部简笔画装饰。 */
    function decorateSettingsCards() {
      const rootView = document.getElementById('settings-root-view');
      if (!rootView || rootView.dataset.sketchDecorated === '1') return;
      rootView.dataset.sketchDecorated = '1';

      const tileMeta = {
        sync: {
          desc: '通过插件自动同步两校课表、班级与成绩',
          svg: '<path d="M6.5 14.5a3.5 3.5 0 0 1-.4-6.97 5 5 0 0 1 9.6-1.33A3.2 3.2 0 0 1 18 14.5"/><path d="M9.5 14.5 12 12l2.5 2.5"/><path d="M12 12v7"/><path d="M9.5 17.5 12 20l2.5-2.5"/>'
        },
        term: {
          desc: '校准入学级数与当前学期状态',
          svg: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M8 3.5v3.5M16 3.5v3.5M4 10h16"/><path d="M8.5 14l2 2 5-4.5"/>'
        },
        rules: {
          desc: '查阅或自定义美方与中方 GPA 换算表',
          svg: '<path d="M12 4v16M7 20h10"/><path d="M5 8h14"/><path d="M6 8l-2.2 5a2.6 2.6 0 0 0 4.4 0L6 8Z"/><path d="M18 8l-2.2 5a2.6 2.6 0 0 0 4.4 0L18 8Z"/>'
        },
        backup: {
          desc: '导出本地 JSON 备份或跨设备恢复',
          svg: '<path d="M4.5 7.5A2 2 0 0 1 6.5 5.5h4l2 2h5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-10Z"/><path d="M12 11v5.5M9.5 14l2.5 2.5 2.5-2.5"/>'
        }
      };

      for (const [key, info] of Object.entries(tileMeta)) {
        const row = rootView.querySelector(`.settings-group-row[data-settings-open="${key}"]`);
        const copy = row?.querySelector('.settings-row-copy');
        if (!copy || copy.querySelector('.settings-tile-icon')) continue;
        const titleEl = copy.querySelector('strong');
        const iconWrap = document.createElement('span');
        iconWrap.className = 'settings-tile-icon';
        iconWrap.setAttribute('aria-hidden', 'true');
        iconWrap.innerHTML = `<svg viewBox="0 0 24 24">${info.svg}</svg>`;
        const textWrap = document.createElement('span');
        textWrap.className = 'settings-tile-text';
        if (titleEl) textWrap.appendChild(titleEl);
        const sub = document.createElement('span');
        sub.className = 'settings-tile-desc';
        sub.textContent = info.desc;
        textWrap.appendChild(sub);
        copy.replaceChildren(iconWrap, textWrap);
      }

      if (!rootView.querySelector('.settings-sketch-banner')) {
        const banner = document.createElement('div');
        banner.className = 'settings-sketch-banner';
        banner.setAttribute('aria-hidden', 'true');
        banner.innerHTML = `
          <svg viewBox="0 0 360 76">
            <path d="M22 58 Q 92 52 150 57 T 338 56"/>
            <path d="M68 54 c-2-14 4-26 14-34 c2 12-1 24-12 34 Z"/>
            <path d="M68 54 c-11-9-19-18-21-29 c11 2 19 10 21 29 Z"/>
            <path d="M132 54 V24 c0-3 2-5 5-5 h24 c4 0 7 2 9 5 c2-3 5-5 9-5 h24 c3 0 5 2 5 5 v30"/>
            <path d="M170 24 v30 M142 30 h18 M142 38 h16 M180 30 h18 M180 38 h14"/>
            <circle cx="256" cy="36" r="14"/>
            <path d="M256 26 v10 l7 4"/>
            <path d="M294 26 l2 6 l6 2 l-6 2 l-2 6 l-2-6 l-6-2 l6-2 Z"/>
            <path d="M314 18 l1.2 3.6 l3.6 1.2 l-3.6 1.2 l-1.2 3.6 l-1.2-3.6 l-3.6-1.2 l3.6-1.2 Z"/>
          </svg>
          <span class="settings-sketch-caption">GPAway · 掌握每一学分的去向</span>
        `;
        rootView.appendChild(banner);
      }
    }

    decorateSettingsCards();
  })();

})();