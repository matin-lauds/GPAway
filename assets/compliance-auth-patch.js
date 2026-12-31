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
      return typeof path === 'string' && /^\/app(?:\/(?:ai(?:\/[A-Za-z0-9_-]{1,128})?|dashboard|keanwise|calendar|favorites|courses(?:\/(?:us(?:\/(?:registered|planned|minor|guide|forecast))?|china(?:\/(?:guide|forecast))?)?)?|settings(?:\/(?:profile|sync|term|rules|backup|privacy))?)?)?(?:#subscription)?$/.test(path);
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

    window.__gpawaySetAppPath = path => {
      if (isAppDestination(path)) setAppPath(path)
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
          document.querySelector('#us-course-dock [data-usview="registered"]')?.click();
        } else if (p === '/app/courses/us/planned') {
          document.querySelector('[data-usview="planned"]')?.click();
        } else if (p === '/app/courses/us/minor') {
          document.querySelector('[data-usview="minor"]')?.click();
        } else if (p === '/app/courses/us/forecast') {
          window.__gpawayNavigateCourses?.('US','forecast');
        } else if (p === '/app/courses/us/guide') {
          document.querySelector('#us-course-dock [data-usview="guide"], #course-navigation [data-usview="guide"]')?.click();
        } else if (p === '/app/courses/china/forecast') {
          window.__gpawayNavigateCourses?.('China','forecast');
        } else if (p === '/app/courses/china' || p === '/app/courses/china/guide') {
          canonical = '/app/courses/china';
          document.querySelector('[data-system="China"]')?.click();
        } else if (['/app/keanwise','/app/calendar','/app/favorites'].includes(p)) {
          window.__gpawayNavigatePage?.(p.slice(5));
        } else if (p === '/app/settings') {
          document.querySelector('[data-page="settings"]')?.click();
          document.querySelector('[data-settings-back]')?.click();
        } else if (p.startsWith('/app/settings/') && isAppDestination(p)) {
          const sub = p.slice('/app/settings/'.length);
          document.querySelector('[data-page="settings"]')?.click();
          document.querySelector(`[data-settings-open="${sub}"]`)?.click();
        } else {
          canonical = isAppDestination(p) ? p : '/app';
          document.querySelector('[data-page="analysis"]')?.click();
          document.getElementById('analysis-page')?.firstElementChild?.__applyAppPath?.(canonical);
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
      if (t.matches('[data-page="home"], [data-page="analysis"], [data-m-tab="analysis"]')) {
        const workspace = document.getElementById('analysis-page')?.firstElementChild;
        setAppPath(workspace?.__appPath?.() || '/app');
      }
      else if (t.matches('[data-page="settings"], [data-m-tab="settings"]')) setAppPath('/app/settings');
      else if (t.matches('[data-us-root], [data-m-tab="courses"], [data-m-sys="US"]')) {
        const cn = document.querySelector('#course-navigation [data-system="China"][aria-current="page"]');
        const view = document.querySelector('#us-course-dock [aria-current="page"]')?.dataset.usview || 'registered';
        setAppPath(cn ? '/app/courses/china' : '/app/courses/us/' + view);
      }
      else if (t.matches('[data-usview="registered"], [data-m-view="registered"]')) setAppPath('/app/courses/us/registered');
      else if (t.matches('[data-usview="planned"], [data-m-view="planned"]')) setAppPath('/app/courses/us/planned');
      else if (t.matches('[data-usview="guide"], [data-m-view="guide"]')) setAppPath('/app/courses/us/guide');
      else if (t.matches('[data-cn-forecast]')) setAppPath('/app/courses/china/forecast');
      else if (t.matches('[data-cn-guide]')) setAppPath('/app/courses/china/guide');
      else if (t.matches('[data-usview="minor"], [data-m-view="minor"]')) setAppPath('/app/courses/us/minor');
      else if (t.matches('[data-usview="forecast"], [data-m-view="forecast"]')) setAppPath('/app/courses/us/forecast');
      else if (t.matches('[data-system="China"], [data-m-sys="China"]')) setAppPath('/app/courses/china');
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
    const wait = window.__gpawayEnsureCloud?.() || window.__gpawayCloudReady || new Promise(resolve => {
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

  // 7. 课程目录和日历共用主应用的导航、账号数据与保存入口。
  (function mountPlannerBridge() {
    if (typeof document.createElement !== 'function') return;
    // 与主站共享同一份账号快照，未加载时绝不读写无账号前缀的存储键。
    const readData = () => window.__gpawayReadCoreData?.() || {};
    const showToast = (text, undo) => window.__gpawayAnnounce?.(text, undo);

    function notifyDataChanged() {
      window.GPAwayKeanwiseCatalog?.syncPlannedButtons?.();
      window.GPAwayCalendarPlanner?.onDataChanged?.();
    }

    window.GPAwayPlannerBridge = {
      getData: readData,
      resolveTermKey: (data, code) => window.GPAwayTermPlanner.resolveTermKey(data, code),
      updateData(change, opts = {}) {
        try {
          if (typeof window.__gpawayWriteCoreData !== 'function') throw new Error('请等待账号数据加载完成。');
          window.__gpawayWriteCoreData(change, opts.targetTermKey);
        } catch (err) {
          showToast(err.message);
          return false;
        }
        notifyDataChanged();
        return true;
      },
      notifyDataChanged,
      showToast,
      openPage: (target, termCode) => window.__gpawayNavigatePage?.(target, termCode)
    };

  })();

})();
