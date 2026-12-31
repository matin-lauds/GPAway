/* GPAway 账号与隐私门户统一登录组件（直连 Google OAuth + 通行密钥 + 原版 Liquid Glass 双栏手绘动画 + 仅登录） */
(function () {
  let cachedConfig = null;
  let stopSketch = null;

  // 将Base64URL解码为字节。
  function b64uToBytes(str) {
    const pad = '='.repeat((4 - (str.length % 4)) % 4);
    const raw = atob((String(str || '').replace(/-/g, '+').replace(/_/g, '/')) + pad);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  // 将字节编码为Base64URL。
  function bytesToB64u(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  // 判断是否为站点域名。
  function isGpawayHost() {
    return location.hostname === 'gpaway.cn' || location.hostname.endsWith('.gpaway.cn');
  }

  // 获取云端配置。
  async function getCloudConfig() {
    if (cachedConfig) return cachedConfig;
    const res = await fetch('/api/cloud-config', { redirect:'error', signal: AbortSignal.timeout(15000), credentials: 'include' });
    if (!res.ok) throw new Error('无法读取登录服务配置');
    const data = await res.json();
    if (!data?.url || !data?.key) throw new Error('登录服务暂未配置完成');
    cachedConfig = data;
    return data;
  }

  let ticketQueue = Promise.resolve();
  // 更新登录票据。
  function updateTicket(ticket, accessToken, owner, refresh) {
    ticketQueue = ticketQueue.catch(() => {}).then(async () => {
      const headers = { 'Content-Type': 'application/json' };
      if (owner) headers['X-GPAway-Account'] = owner;
      if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
      const response = await fetch('/api/account-status', {
        method: 'POST',
        headers,
        redirect: 'error',
        body: JSON.stringify({ ticket, refresh, forgetOAuth:ticket==='clear' }),
        keepalive: true,
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw Error('会话更新失败');
    });
    return ticketQueue;
  }
  // 设置会话Cookie。
  function setSessionCookie(accessToken, refresh) {
    return updateTicket('issue', accessToken, undefined, refresh);
  }

  // 清除会话Cookie。
  async function clearSessionCookies(owner) {
    await updateTicket('clear', undefined, owner);
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    const domain = isGpawayHost() ? '; Domain=.gpaway.cn' : '';
    document.cookie = `gpaway_at=; Path=/${domain}${secure}; SameSite=Lax; Max-Age=0`;
    document.cookie = `gpaway_google_at=; Path=/${domain}${secure}; SameSite=Lax; Max-Age=0`;
    document.cookie = `gpaway_portal_pkce=; Path=/${domain}${secure}; SameSite=Lax; Max-Age=0`;
    try { sessionStorage.removeItem('gpaway_tab_alive'); sessionStorage.removeItem('portal.pkce'); } catch {}
  }

  // 在子页面内显示统一风格提示对话框，不使用浏览器原生弹窗。
  function showSubpageAlert(title, message) {
    const tr = text => window.GPAwayI18n?.translateText?.(text) ?? text;
    const existing = document.getElementById('privacy-message');
    if (existing && typeof existing.showModal === 'function') {
      const titleEl = document.getElementById('privacy-message-title');
      const bodyEl = document.getElementById('privacy-message-body');
      if (titleEl) titleEl.textContent = tr(title);
      if (bodyEl) bodyEl.textContent = tr(message);
      if (!existing.open) existing.showModal();
      return;
    }
    let dialog = document.getElementById('subpage-alert-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'subpage-alert-dialog';
      dialog.className = 'subpage-dialog';
      dialog.setAttribute('aria-labelledby', 'subpage-alert-title');
      dialog.setAttribute('aria-describedby', 'subpage-alert-body');
      const h2 = document.createElement('h2');
      h2.id = 'subpage-alert-title';
      const p = document.createElement('p');
      p.id = 'subpage-alert-body';
      const form = document.createElement('form');
      form.method = 'dialog';
      const btn = document.createElement('button');
      btn.className = 'subpage-btn-outline';
      btn.type = 'submit';
      form.append(btn);
      dialog.append(h2, p, form);
      dialog.addEventListener('click', e => {
        if (e.target !== dialog) return;
        const b = dialog.getBoundingClientRect();
        if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close();
      });
      document.body.append(dialog);
    }
    dialog.querySelector('#subpage-alert-title').textContent = tr(title);
    dialog.querySelector('#subpage-alert-body').textContent = tr(message);
    dialog.querySelector('button').textContent = tr('确定');
    if (!dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
  }

  // 退出登录。
  async function logout(redirectUrl, owner) {
    try { await clearSessionCookies(owner); }
    catch { showSubpageAlert('操作未完成', '退出未完成，请检查网络后重试。'); return; }
    try {
      for (const store of [localStorage, sessionStorage]) {
        for (let i = store.length - 1; i >= 0; i--) {
          const k = store.key(i);
          if (k && /^sb-.*-auth-token$/.test(k)) store.removeItem(k);
        }
      }
    } catch {}
    if (redirectUrl) location.replace(redirectUrl);
    else location.reload();
  }

  // 挂载界面。
  function mount(containerId, {
    title,
    subtitle = '温州肯恩大学个人学业系统',
    sketchTheme = 'default',
    returnTo = '',
    logoHref = 'https://gpaway.cn/',
    onSuccess
  }) {
    const host = document.getElementById(containerId);
    if (!host) return;
    if (stopSketch) { stopSketch(); stopSketch = null; }

    const headingText = title || subtitle;
    const subText = title ? subtitle : '温州肯恩大学个人学业系统';
    const previewHtml = sketchTheme === 'privacy' ? '' : (window.GPAwayAuthSketch?.PREVIEW_SCENE_HTML || '');

    host.hidden = false;
    host.innerHTML = `
      <section class="auth-page" aria-labelledby="sub-auth-heading">
        <header class="auth-topbar">
          <div class="auth-topbar-brand">
            <a href="${logoHref}" aria-label="返回 GPAway">
              <img src="/assets/gpaway-logo.svg" alt="GPAway" class="auth-topbar-logo">
            </a>
          </div>
        </header>

        <div class="auth-stage">
          <div class="auth-editorial">
            <div class="auth-intro">
              <h1 id="sub-auth-heading">${headingText}</h1>
              <p class="auth-subheadline">${subText}</p>
            </div>
            <div class="auth-scenes" aria-hidden="true">
              <figure class="auth-scene auth-scene-sketch is-active" id="auth-scene-sketch">
                <div class="sketch-canvas-wrap">
                  <canvas id="auth-sketch-canvas" class="sketch-canvas" width="936" height="420"></canvas>
                </div>
              </figure>
              ${previewHtml}
            </div>
          </div>

          <form id="sub-login-form" class="auth-card" novalidate autocomplete="off">
            <div class="auth-card-head">
              <img class="mobile-auth-logo" src="/assets/gpaway-logo.svg" alt="GPAway">
              <h2 id="sub-auth-title">账号登录</h2>
              <p id="sub-auth-subtitle">请输入电子邮件地址以继续。</p>
            </div>

            <div class="auth-fields">
              <div class="auth-reveal" style="margin-top:0">
                <div class="auth-reveal-inner">
                  <label class="auth-field">
                    <span>电子邮件地址</span>
                    <div class="auth-input-wrap">
                      <input id="sub-login-email" type="email" inputmode="email" autocapitalize="none" autocorrect="off" placeholder="请输入电子邮件地址" autocomplete="username" required>
                      <button type="button" id="sub-step-next" class="auth-step-next" aria-label="继续" title="继续">→</button>
                    </div>
                  </label>
                </div>
              </div>

              <div id="sub-pass-reveal" class="auth-reveal is-collapsed" inert>
                <div class="auth-reveal-inner">
                  <label class="auth-field">
                    <span>密码</span>
                    <div class="auth-pass-wrap">
                      <input id="sub-login-password" type="password" lang="en" inputmode="latin" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="请输入密码" autocomplete="current-password" maxlength="64">
                      <button type="button" id="sub-toggle-pass" class="auth-eye" aria-label="显示或隐藏密码">显示</button>
                    </div>
                  </label>
                </div>
              </div>
            </div>

            <p id="sub-login-error" class="auth-error" role="alert" aria-live="polite"></p>
            <button type="submit" id="sub-login-submit" class="button primary auth-submit">继续</button>

            <section class="auth-provider-section" aria-labelledby="sub-provider-heading">
              <p id="sub-provider-heading" class="auth-provider-heading">其他登录方式</p>
              <div class="auth-provider-options">
                <button class="auth-provider-button" type="button" id="sub-google-login">
                  <img src="/assets/google-sign-in.png" width="20" height="20" alt="">
                  <span class="auth-provider-label"><span>使用</span> <span lang="en">Google</span> <span>继续</span></span>
                </button>
                <button class="auth-provider-button" type="button" id="sub-ms-login">
                  <span class="auth-microsoft-mark" aria-hidden="true"></span>
                  <span class="auth-provider-label"><span>使用</span> <span lang="en">Microsoft</span> <span>继续</span></span>
                </button>
                <button class="auth-provider-button" type="button" id="sub-passkey-login" data-auth-provider="passkey">
                  <svg class="auth-passkey-sketch" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <circle cx="9" cy="7.5" r="3.4"/>
                    <path d="M3.2 19.2c.6-3.3 2.9-5.2 5.8-5.2 1.2 0 2.3.3 3.2.9"/>
                    <circle cx="17.2" cy="14.2" r="2.5"/>
                    <path d="M17.2 16.7v4.5m0-2.1h2.2"/>
                  </svg>
                  <span class="auth-provider-label"><span>使用通行密钥继续</span></span>
                </button>
              </div>
            </section>

            <div class="auth-footnote-reveal">
              <p class="auth-footnote">继续即表示您同意 GPAway 的<a class="auth-terms-link" href="https://gpaway.cn/legal/terms" target="_blank" rel="noopener noreferrer">《服务条款》</a>和<a class="auth-terms-link" href="https://gpaway.cn/legal/privacy" target="_blank" rel="noopener noreferrer">《隐私权政策》</a>。</p>
            </div>
          </form>
        </div>

        <p class="auth-bottom-disclaimer">GPAway 是由温州肯恩大学学生构建、面向本校学生的独立学业规划平台，非学校官方系统。</p>
      </section>
    `;

    const authPageEl = host.querySelector('.auth-page');
    if (window.GPAwayAuthSketch) {
      stopSketch = window.GPAwayAuthSketch.start(authPageEl, { theme: sketchTheme });
    }

    const form = host.querySelector('#sub-login-form');
    const emailInput = host.querySelector('#sub-login-email');
    const stepNextBtn = host.querySelector('#sub-step-next');
    const passReveal = host.querySelector('#sub-pass-reveal');
    const passInput = host.querySelector('#sub-login-password');
    const togglePassBtn = host.querySelector('#sub-toggle-pass');
    const submitBtn = host.querySelector('#sub-login-submit');
    const googleBtn = host.querySelector('#sub-google-login');
    const microsoft = host.querySelector('#sub-ms-login');
    const passkeyBtn = host.querySelector('#sub-passkey-login');
    const errEl = host.querySelector('#sub-login-error');
    const subtitleEl = host.querySelector('#sub-auth-subtitle');
    let passwordStepOpen = false;
    let oauthInFlightBtn = null;
    let oauthSavedHtml = '';

    // 显示错误。
    function showErr(msg) {
      errEl.textContent = msg || '';
      errEl.classList.toggle('is-visible', Boolean(msg));
    }

    // 切换按钮加载动画。
    function setBtnSpinner(btn, loading, restoreHtml) {
      btn.disabled = loading;
      btn.innerHTML = loading
        ? '<span class="gp-spinner" aria-hidden="true"></span>'
        : restoreHtml;
    }

    const urlParams = new URLSearchParams(location.search);
    if (urlParams.get('auth_error')) {
      urlParams.delete('auth_error');
      const cleanUrl = location.pathname + (urlParams.toString() ? '?' + urlParams.toString() : '');
      history.replaceState(null, '', cleanUrl);
      showErr('登录失败');
    }

    if (window.__gpawaySubpagePageshow) {
      window.removeEventListener('pageshow', window.__gpawaySubpagePageshow);
    }
    // 响应子页重新显示。
    window.__gpawaySubpagePageshow = (e) => {
      if (oauthInFlightBtn && e.persisted) {
        const btn = oauthInFlightBtn;
        const html = oauthSavedHtml;
        oauthInFlightBtn = null;
        oauthSavedHtml = '';
        setBtnSpinner(btn, false, html);
        showErr('登录失败');
      }
    };
    window.addEventListener('pageshow', window.__gpawaySubpagePageshow);

    // 显示密码步骤。
    function revealPasswordStep() {
      const email = emailInput.value.trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showErr('请输入有效的电子邮件地址。');
        emailInput.focus();
        return false;
      }
      showErr('');
      if (!passwordStepOpen) {
        passwordStepOpen = true;
        passReveal.classList.remove('is-collapsed');
        passReveal.removeAttribute('inert');
        subtitleEl.textContent = '请输入账号密码以完成登录。';
        submitBtn.textContent = '登录';
        stepNextBtn.hidden = true;
        setTimeout(() => passInput.focus(), 140);
      }
      return true;
    }

    stepNextBtn.addEventListener('click', revealPasswordStep);

    togglePassBtn.addEventListener('click', () => {
      const showing = passInput.type === 'text';
      passInput.type = showing ? 'password' : 'text';
      togglePassBtn.textContent = showing ? '显示' : '隐藏';
    });

    const buttons = [googleBtn, microsoft];
    for (const btn of buttons) {
      btn.addEventListener('click', async () => {
        if (oauthInFlightBtn) return;
        showErr('');
        const currentHtml = btn.innerHTML;
        oauthInFlightBtn = btn;
        oauthSavedHtml = currentHtml;
        setBtnSpinner(btn, true, currentHtml);
        try {
          const cfg = await getCloudConfig();
          const google = btn === googleBtn;
          const { url, verifier, state, nonce } = await window.gpawayOAuthRequest(cfg, google, google ? 'gpaway-portal-google-' : '');
          const next = new URL(returnTo, location.origin).pathname;
          const payload = JSON.stringify({ state, verifier, nonce, next, google, time: Date.now() });
          try { sessionStorage.setItem('portal.pkce', payload); } catch {}
          const secure = location.protocol === 'https:' ? '; Secure' : '';
          const domain = isGpawayHost() ? '; Domain=.gpaway.cn' : '';
          await window.gpawayOAuthState('gpaway_portal_pkce',state,payload).catch(()=>null);
          if (!google) {
            document.cookie = `gpaway_portal_ms=${state}; Path=/${domain}${secure}; SameSite=Lax; Max-Age=600`;
          }
          location.assign(url.href);
        } catch {
          oauthInFlightBtn = null;
          oauthSavedHtml = '';
          setBtnSpinner(btn, false, currentHtml);
          showErr('无法启动第三方登录，请重试。');
        }
      });
    }

    passkeyBtn?.addEventListener('click', async () => {
      if (oauthInFlightBtn) return;
      showErr('');
      const currentHtml = passkeyBtn.innerHTML;
      oauthInFlightBtn = passkeyBtn;
      oauthSavedHtml = currentHtml;
      setBtnSpinner(passkeyBtn, true, currentHtml);
      try {
        if (!window.PublicKeyCredential || !navigator.credentials?.get) {
          throw new Error('当前浏览器不支持通行密钥。');
        }
        const optRes = await fetch('/api/user-totp', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'passkey-login-options' })
        });
        const optData = await optRes.json().catch(() => ({}));
        if (!optRes.ok || !optData?.ok || !optData?.options) {
          throw new Error(optData.error || '无法启动通行密钥验证。');
        }
        const cred = await navigator.credentials.get({
          publicKey: {
            challenge: b64uToBytes(optData.options.challenge),
            rpId: optData.options.rpId,
            timeout: optData.options.timeout || 60000,
            userVerification: optData.options.userVerification || 'required'
          }
        });
        if (!cred) throw new Error('已取消通行密钥验证。');
        const verRes = await fetch('/api/user-totp', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'passkey-login-verify',
            challengeId: optData.challengeId,
            credential: {
              id: cred.id,
              rawId: bytesToB64u(cred.rawId),
              type: cred.type,
              response: {
                clientDataJSON: bytesToB64u(cred.response.clientDataJSON),
                authenticatorData: bytesToB64u(cred.response.authenticatorData),
                signature: bytesToB64u(cred.response.signature),
                userHandle: cred.response.userHandle ? bytesToB64u(cred.response.userHandle) : null
              }
            }
          })
        });
        const verData = await verRes.json().catch(() => ({}));
        if (!verRes.ok || !verData?.ok || !verData?.tokenHash) {
          throw new Error(verData.error || '通行密钥验证失败。');
        }
        const cfg = await getCloudConfig();
        const verifyRes = await fetch(`${cfg.url.replace(/\/$/, '')}/auth/v1/verify`, {
          method: 'POST',
          headers: { apikey: cfg.key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ token_hash: verData.tokenHash, type: 'magiclink' })
        });
        const sessionData = await verifyRes.json().catch(() => ({}));
        if (!verifyRes.ok || !sessionData?.access_token) {
          throw new Error('登录会话创建失败。');
        }
        // The privacy portal checks privacy-status before setting its session cookie.
        if (sketchTheme !== 'privacy') await setSessionCookie(sessionData.access_token, sessionData.refresh_token);
        oauthInFlightBtn = null;
        oauthSavedHtml = '';
        if (stopSketch) { stopSketch(); stopSketch = null; }
        host.hidden = true;
        host.innerHTML = '';
        if (typeof onSuccess === 'function') await onSuccess(sessionData.access_token, 'passkey', sessionData.refresh_token);
      } catch (err) {
        oauthInFlightBtn = null;
        oauthSavedHtml = '';
        setBtnSpinner(passkeyBtn, false, currentHtml);
        showErr(
          err?.name === 'NotAllowedError'
            ? '已取消通行密钥验证。如无法验证，请前往 gpaway.cn 使用恢复码或发送邮件至 support@gpaway.cn 说明情况。'
            : (err.message || '通行密钥登录失败，请前往 gpaway.cn 使用恢复码或发送邮件至 support@gpaway.cn 说明情况。')
        );
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!passwordStepOpen) {
        revealPasswordStep();
        return;
      }
      const email = emailInput.value.trim();
      const password = passInput.value;
      if (!email || !password) {
        showErr('请输入邮箱和密码。');
        return;
      }
      showErr('');
      const currentSubmitLabel = submitBtn.textContent || '登录';
      setBtnSpinner(submitBtn, true, currentSubmitLabel);
      try {
        const cfg = await getCloudConfig();
        const gate=await fetch('/api/account-status?action=auth-attempt',{method:'POST',
          headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'signin',email}),signal:AbortSignal.timeout(8000)});
        if(!gate.ok)throw Object.assign(Error('验证请求失败'), {
          status:gate.status, retryAfterSeconds:gate.headers?.get?.('Retry-After')
        });
        const res = await fetch(`${cfg.url.replace(/\/$/, '')}/auth/v1/token?grant_type=password`, {
          signal: AbortSignal.timeout(20000),
          method: 'POST',
          headers: {
            apikey: cfg.key,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.access_token) {
          throw Object.assign(Error('登录失败'), {
            status:res.status, retryAfterSeconds:res.headers?.get?.('Retry-After')
          });
        }
        if (sketchTheme !== 'privacy') await setSessionCookie(data.access_token, data.refresh_token);
        if (stopSketch) { stopSketch(); stopSketch = null; }
        host.hidden = true;
        host.innerHTML = '';
        if (typeof onSuccess === 'function') await onSuccess(data.access_token, 'password', data.refresh_token);
      } catch (error) {
        if (error.status === 429) showErr(window.GPAwayI18n?.retryAfterMessage?.(error.retryAfterSeconds) || '操作过于频繁，请稍后再试。');
        else showErr(error.name === 'TimeoutError' ? '登录请求超时，请重试。' : '登录失败，请检查邮箱、密码和网络。');
        setBtnSpinner(submitBtn, false, currentSubmitLabel);
      }
    });
  }

  window.GPAwaySubpageLogin = { mount, logout, clearSessionCookies, getCloudConfig, setSessionCookie };
})();