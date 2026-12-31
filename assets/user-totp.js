/**
 * GPAway 用户端安全设置与登录验证前端模块（动态验证器 TOTP + 通行密钥 Passkey + 恢复码强制重置）
 * 1. 设置页：极简两张卡片（动态验证器 / 通行密钥），均带开关与状态按钮；已设置后在说明下方提供重置入口，
 *    无论是初次设置还是重置，均须先通过 6 位邮箱验证码校验，完成后一次性展示 8 个备用恢复码。
 * 2. 登录页：通行密钥或动态验证器无法继续时，禁用邮箱恢复，仅支持恢复码验证并强制重置；
 *    若均无法验证，仅可通过发送邮件至 support@gpaway.cn 说明情况。
 */
(function () {
  const CACHE_KEY = 'gpaway.totp-cache.v1';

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

  // 调用动态验证接口。
  async function totpApi(method, payload, explicitToken) {
    const owner = window.__gpawayActiveAccount;
    const hasExplicit = explicitToken !== undefined;
    const token = hasExplicit ? explicitToken : (await window.__gpawayGetAccessToken?.());
    if (!hasExplicit && owner !== window.__gpawayActiveAccount) throw new Error('登录账号已更换。');
    if (!token && explicitToken !== '') throw new Error('登录状态已失效，请重新登录。');
    const url = method === 'GET' ? '/api/user-totp?action=status' : '/api/user-totp';
    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(!hasExplicit && owner?.keyId?.startsWith('cloud-') ? { 'X-GPAway-Account':owner.keyId.slice(6) } : {}),
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {})
      },
      ...(method === 'POST' ? { body: JSON.stringify(payload || {}) } : {})
    });
    const data = await res.json().catch(() => ({}));
    if (!hasExplicit && owner !== window.__gpawayActiveAccount) throw new Error('登录账号已更换。');
    if (!res.ok) throw new Error(data.error || '操作失败，请稍后重试。');
    return data;
  }

  // 创建通行密钥凭据。
  async function createPasskeyCredential(options) {
    if (!window.PublicKeyCredential || !navigator.credentials?.create) {
      throw new Error('当前浏览器或设备不支持通行密钥。');
    }
    const publicKey = {
      challenge: b64uToBytes(options.challenge),
      rp: options.rp,
      user: {
        id: b64uToBytes(options.user.id),
        name: options.user.name,
        displayName: options.user.displayName || options.user.name
      },
      pubKeyCredParams: options.pubKeyCredParams || [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
        { type: 'public-key', alg: -8 }
      ],
      authenticatorSelection: options.authenticatorSelection || {
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'required'
      },
      timeout: options.timeout || 60000,
      attestation: options.attestation || 'none'
    };
    const cred = await navigator.credentials.create({ publicKey });
    if (!cred) throw new Error('已取消设置通行密钥。');
    return {
      id: cred.id,
      rawId: bytesToB64u(cred.rawId),
      type: cred.type,
      response: {
        clientDataJSON: bytesToB64u(cred.response.clientDataJSON),
        attestationObject: bytesToB64u(cred.response.attestationObject),
        transports: typeof cred.response.getTransports === 'function' ? cred.response.getTransports() : []
      }
    };
  }

  // 设置按钮忙碌状态。
  function setBtnBusy(btn, busy, label) {
    if (!btn) return;
    btn.disabled = busy;
    if (busy) {
      btn.innerHTML = '<span class="gp-totp-spinner" aria-hidden="true"></span>';
    } else if (label !== undefined) {
      btn.textContent = label;
    }
  }

  // 启动冷却倒计时。
  function startCooldown(btn, defaultText) {
    let sec = 60;
    btn.disabled = true;
    btn.textContent = `${sec} 秒后重发`;
    const timer = setInterval(() => {
      sec -= 1;
      if (sec <= 0) {
        clearInterval(timer);
        btn.disabled = false;
        btn.textContent = defaultText;
      } else {
        btn.textContent = `${sec} 秒后重发`;
      }
    }, 1000);
    return () => clearInterval(timer);
  }

  // 转义HTML特殊字符。
  function esc(str) {
    return String(str ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  // 生成恢复码列表。
  function renderRecoveryCodesHtml(codes) {
    return (Array.isArray(codes) ? codes : [])
      .map(c => `<code class="gp-recovery-code-item">${esc(c)}</code>`)
      .join('');
  }

  // 下载恢复码。
  function downloadRecoveryCodes(codes) {
    if (!Array.isArray(codes) || !codes.length) return;
    const file = new Blob([codes.join('\r\n') + '\r\n'], {type: 'text/plain;charset=utf-8'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'GPAway-recovery-codes.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  // 播放关闭动画后收起对话框。
  function closeDialogAnimated(dlg) {
    if (!dlg || !dlg.open || dlg.classList.contains('is-closing')) return;
    dlg.classList.add('is-closing');
    setTimeout(() => {
      dlg.classList.remove('is-closing');
      if (dlg.open) dlg.close();
    }, 160);
  }

  // 读取验证状态缓存。
  function readCachedTotpState() {
    try {
      const raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.uid && parsed.uid === window.__gpawayActiveAccount?.keyId && typeof parsed.enabled === 'boolean') {
        return {
          enabled: parsed.enabled,
          count: Number(parsed.count || 0),
          hasPasskey: Boolean(parsed.hasPasskey),
          passkeyEnabled: parsed.passkeyEnabled !== undefined ? Boolean(parsed.passkeyEnabled) : Boolean(parsed.hasPasskey),
          passkeyCount: Number(parsed.passkeyCount || 0)
        };
      }
    } catch {}
    return null;
  }

  // 写入验证状态缓存。
  function writeCachedTotpState(state) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({
        uid: window.__gpawayActiveAccount?.keyId,
        enabled: Boolean(state.enabled),
        count: Number(state.count || 0),
        hasPasskey: Boolean(state.hasPasskey),
        passkeyEnabled: Boolean(state.passkeyEnabled),
        passkeyCount: Number(state.passkeyCount || 0)
      }));
    } catch {}
  }

  /* ============================================================================
     一、主站登录：动态验证对话框（无邮箱恢复，仅支持恢复码 + 强制重置）
     ============================================================================ */

  let pendingCleanupFn = null;

  // 完成验证面板操作。
  window.__gpawayFinishTotpPanel = function finishTotpPanel() {
    if (typeof pendingCleanupFn === 'function') {
      const fn = pendingCleanupFn;
      pendingCleanupFn = null;
      fn();
    }
  };

  // 请求动态口令验证。
  window.__gpawayPromptTotpChallenge = function promptTotpChallenge(email, accessToken, allowCancel = false) {
    return new Promise((resolve) => {
      const panel = document.createElement('dialog');
      panel.id = 'gp-login-totp-panel';
      panel.className = 'gp-login-totp-panel auth-card lg-dialog';
      panel.setAttribute('aria-labelledby', 'gp-login-totp-title');
      panel.setAttribute('aria-describedby', 'gp-login-totp-subtitle');
      panel.innerHTML = `
        <header class="auth-card-head">
          <h2 id="gp-login-totp-title">动态验证</h2>
          <p id="gp-login-totp-subtitle">请输入验证器中的 6 位动态验证码。</p>
        </header>

        <div id="gp-login-totp-mode" class="gp-totp-step">
          <label class="auth-field gp-totp-field">
            <span>动态验证码</span>
            <input id="gp-login-totp-input" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="请输入 6 位数字">
          </label>
          <p id="gp-login-totp-err" class="auth-error" role="alert" aria-live="polite"></p>
          <button type="button" id="gp-login-totp-submit" class="button primary auth-submit">${allowCancel ? '继续验证' : '验证并登录'}</button>
          <div class="gp-login-totp-links">
            <button type="button" id="gp-login-use-recovery" class="auth-forgot-link">无法使用动态验证器？使用恢复码验证</button>
          </div>
        </div>

        <div id="gp-login-recovery-mode" class="gp-totp-step" hidden>
          <label class="auth-field gp-totp-field">
            <span>恢复码</span>
            <input id="gp-login-recovery-input" type="text" autocapitalize="characters" autocomplete="off" maxlength="24" placeholder="请输入恢复码">
          </label>
          <p id="gp-login-recovery-err" class="auth-error" role="alert" aria-live="polite"></p>
          <button type="button" id="gp-login-recovery-submit" class="button primary auth-submit">验证恢复码并继续</button>
          <p class="gp-support-note">若恢复码也无法使用，请发送邮件至 support@gpaway.cn 说明情况。</p>
          <div class="gp-login-totp-links">
            <button type="button" id="gp-login-back-totp" class="auth-forgot-link">返回动态验证码验证</button>
          </div>
        </div>

        ${allowCancel ? '<button type="button" id="gp-login-totp-cancel" class="auth-forgot-link">取消</button>' : ''}
        <div id="gp-login-reset-mode" class="gp-totp-step" hidden>
          <div class="gp-reset-choice-tabs" role="tablist">
            <button type="button" id="gp-login-reset-tab-totp" class="button secondary is-active" role="tab" aria-selected="true">重置动态验证器</button>
            <button type="button" id="gp-login-reset-tab-passkey" class="button secondary" role="tab" aria-selected="false">重置通行密钥</button>
          </div>
          <div id="gp-login-reset-totp-pane">
            <div id="gp-login-rebind-qr" class="gp-totp-qr"></div>
            <div class="gp-totp-secret-box">
              <small>手动密钥</small>
              <code id="gp-login-rebind-secret"></code>
            </div>
            <label class="auth-field gp-totp-field">
              <span>新动态验证码</span>
              <input id="gp-login-rebind-input" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="请输入 6 位数字">
            </label>
            <p id="gp-login-rebind-err" class="auth-error" role="alert" aria-live="polite"></p>
            <button type="button" id="gp-login-rebind-submit" class="button primary auth-submit">完成重置并继续</button>
          </div>
          <div id="gp-login-reset-passkey-pane" hidden>
            <p class="gp-totp-hint">点击下方按钮创建新的通行密钥，完成后原有通行密钥将全部失效。</p>
            <p id="gp-login-reset-passkey-err" class="auth-error" role="alert" aria-live="polite"></p>
            <button type="button" id="gp-login-reset-passkey-submit" class="button primary auth-submit">创建新通行密钥</button>
          </div>
        </div>

        <div id="gp-login-codes-mode" class="gp-totp-step" hidden>
          <p class="gp-totp-hint">请立即下载并妥善离线保存以下恢复码，关闭后将无法再次查看。</p>
          <div id="gp-login-codes-grid" class="gp-recovery-grid"></div>
          <div class="gp-recovery-actions">
            <button type="button" id="gp-login-codes-download" class="button secondary">下载恢复码</button>
            <button type="button" id="gp-login-codes-done" class="button primary">我已妥善保存并进入系统</button>
          </div>
        </div>
      `;

      const titleEl = panel.querySelector('#gp-login-totp-title');
      const subtitleEl = panel.querySelector('#gp-login-totp-subtitle');
      const totpMode = panel.querySelector('#gp-login-totp-mode');
      const recoveryMode = panel.querySelector('#gp-login-recovery-mode');
      const resetMode = panel.querySelector('#gp-login-reset-mode');
      const codesMode = panel.querySelector('#gp-login-codes-mode');

      const totpInput = panel.querySelector('#gp-login-totp-input');
      const totpErr = panel.querySelector('#gp-login-totp-err');
      const totpBtn = panel.querySelector('#gp-login-totp-submit');
      const cancelBtn = panel.querySelector('#gp-login-totp-cancel');
      const useRecoveryBtn = panel.querySelector('#gp-login-use-recovery');
      const backTotpBtn = panel.querySelector('#gp-login-back-totp');

      const recInput = panel.querySelector('#gp-login-recovery-input');
      const recErr = panel.querySelector('#gp-login-recovery-err');
      const recBtn = panel.querySelector('#gp-login-recovery-submit');

      const tabTotp = panel.querySelector('#gp-login-reset-tab-totp');
      const tabPasskey = panel.querySelector('#gp-login-reset-tab-passkey');
      const totpPane = panel.querySelector('#gp-login-reset-totp-pane');
      const passkeyPane = panel.querySelector('#gp-login-reset-passkey-pane');
      const rebindQr = panel.querySelector('#gp-login-rebind-qr');
      const rebindSecret = panel.querySelector('#gp-login-rebind-secret');
      const rebindInput = panel.querySelector('#gp-login-rebind-input');
      const rebindErr = panel.querySelector('#gp-login-rebind-err');
      const rebindBtn = panel.querySelector('#gp-login-rebind-submit');
      const pkResetErr = panel.querySelector('#gp-login-reset-passkey-err');
      const pkResetBtn = panel.querySelector('#gp-login-reset-passkey-submit');

      const codesGrid = panel.querySelector('#gp-login-codes-grid');
      const codesDownload = panel.querySelector('#gp-login-codes-download');
      const codesDone = panel.querySelector('#gp-login-codes-done');

      let recoveryResetToken = '';
      let totpQrLoaded = false;
      let freshCodes = [];

      // 清理待处理验证。
      pendingCleanupFn = () => {
        document.removeEventListener('keydown', escape, true);
        panel.close();
        panel.remove();
      };

      // 显示当前模式的错误。
      function showModeError(el, msg) {
        el.textContent = msg || '';
        el.classList.toggle('is-visible', Boolean(msg));
      }

      // 显示新恢复码。
      function showFreshCodes(codes) {
        freshCodes = Array.isArray(codes) ? codes : [];
        codesGrid.innerHTML = renderRecoveryCodesHtml(freshCodes);
        resetMode.hidden = true;
        codesMode.hidden = false;
        titleEl.textContent = '保存新的恢复码';
        subtitleEl.textContent = '验证方式已重置，请保存以下新的恢复码。';
      }

      // 加载重置二维码。
      async function loadResetTotpQr() {
        if (totpQrLoaded) return;
        showModeError(rebindErr, '');
        rebindQr.innerHTML = '<span class="gp-totp-spinner" aria-hidden="true"></span>';
        try {
          const data = await totpApi('POST', { action: 'recovery-reset-totp-init', recoveryResetToken }, '');
          rebindQr.innerHTML = data.qrSvg || '';
          rebindSecret.textContent = data.secret || '';
          totpQrLoaded = true;
        } catch (err) {
          rebindQr.innerHTML = '';
          showModeError(rebindErr, err.message || '无法生成二维码。');
        }
      }

      // 切换重置页签。
      function selectResetTab(kind) {
        const isTotp = kind === 'totp';
        tabTotp.classList.toggle('is-active', isTotp);
        tabTotp.setAttribute('aria-selected', String(isTotp));
        tabPasskey.classList.toggle('is-active', !isTotp);
        tabPasskey.setAttribute('aria-selected', String(!isTotp));
        totpPane.hidden = !isTotp;
        passkeyPane.hidden = isTotp;
        if (isTotp) void loadResetTotpQr();
      }

      function challengeBusy(button, busy, label) {
        setBtnBusy(button, busy, label);
        useRecoveryBtn.disabled = backTotpBtn.disabled = busy;
        if (cancelBtn) cancelBtn.disabled = busy;
      }

      // 提交动态口令。
      async function submitTotp() {
        if (totpBtn.disabled || recBtn.disabled) return;
        const code = totpInput.value.replace(/\s+/g, '');
        if (!/^\d{6}$/.test(code)) {
          showModeError(totpErr, '请输入 6 位数字动态验证码。');
          totpInput.focus();
          return;
        }
        showModeError(totpErr, '');
        challengeBusy(totpBtn, true);
        try {
          await totpApi('POST', { action: 'verify-login', code }, accessToken);
          resolve(true);
        } catch (err) {
          challengeBusy(totpBtn, false, allowCancel ? '继续验证' : '验证并登录');
          showModeError(totpErr, err.message || '动态验证码不正确。');
          totpInput.select();
        }
      }

      // 提交恢复码。
      async function submitRecoveryCode() {
        if (recBtn.disabled || totpBtn.disabled) return;
        const recoveryCode = recInput.value.trim();
        if (!recoveryCode) {
          showModeError(recErr, '请输入恢复码。');
          recInput.focus();
          return;
        }
        showModeError(recErr, '');
        challengeBusy(recBtn, true);
        try {
          const data = await totpApi('POST', { action: 'verify-login-recovery', recoveryCode }, accessToken);
          recoveryResetToken = data.recoveryResetToken || '';
          if (cancelBtn) cancelBtn.hidden = true;
          recoveryMode.hidden = true;
          resetMode.hidden = false;
          titleEl.textContent = '重置验证方式';
          subtitleEl.textContent = '使用恢复码后必须重置动态验证器或通行密钥。';
          selectResetTab('totp');
        } catch (err) {
          challengeBusy(recBtn, false, '验证恢复码并继续');
          showModeError(recErr, err.message || '恢复码不正确。');
          recInput.select();
        }
      }

      // 提交验证器重置。
      async function submitResetTotp() {
        const totpCode = rebindInput.value.replace(/\s+/g, '');
        if (!/^\d{6}$/.test(totpCode)) {
          showModeError(rebindErr, '请输入 6 位数字动态验证码。');
          rebindInput.focus();
          return;
        }
        showModeError(rebindErr, '');
        setBtnBusy(rebindBtn, true);
        try {
          const data = await totpApi('POST', {
            action: 'recovery-reset-totp-confirm',
            recoveryResetToken,
            totpCode
          }, accessToken);
          showFreshCodes(data.recoveryCodes);
        } catch (err) {
          setBtnBusy(rebindBtn, false, '完成重置并继续');
          showModeError(rebindErr, err.message || '动态验证码不正确。');
          rebindInput.select();
        }
      }

      // 提交通行密钥重置。
      async function submitResetPasskey() {
        showModeError(pkResetErr, '');
        setBtnBusy(pkResetBtn, true);
        try {
          const optData = await totpApi('POST', {
            action: 'recovery-reset-passkey-options',
            recoveryResetToken
          }, '');
          const credential = await createPasskeyCredential(optData.options);
          const verData = await totpApi('POST', {
            action: 'recovery-reset-passkey-verify',
            recoveryResetToken,
            challengeId: optData.challengeId,
            credential
          }, accessToken);
          showFreshCodes(verData.recoveryCodes);
        } catch (err) {
          setBtnBusy(pkResetBtn, false, '创建新通行密钥');
          showModeError(pkResetErr, err?.name === 'NotAllowedError' ? '已取消通行密钥创建，请重试。' : (err.message || '通行密钥重置失败。'));
        }
      }

      totpBtn.addEventListener('click', submitTotp);
      totpInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitTotp(); }
      });

      useRecoveryBtn.addEventListener('click', () => {
        totpMode.hidden = true;
        recoveryMode.hidden = false;
        titleEl.textContent = '使用恢复码验证';
        subtitleEl.textContent = email ? `请为 ${email} 输入任一未使用的离线恢复码。` : '请输入任一未使用的离线恢复码。';
        recInput.focus();
      });

      backTotpBtn.addEventListener('click', () => {
        recoveryMode.hidden = true;
        totpMode.hidden = false;
        titleEl.textContent = '动态验证';
        subtitleEl.textContent = '请输入验证器中的 6 位动态验证码。';
        totpInput.focus();
      });

      recBtn.addEventListener('click', submitRecoveryCode);
      recInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitRecoveryCode(); }
      });

      tabTotp.addEventListener('click', () => selectResetTab('totp'));
      tabPasskey.addEventListener('click', () => selectResetTab('passkey'));
      rebindBtn.addEventListener('click', submitResetTotp);
      rebindInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitResetTotp(); }
      });
      pkResetBtn.addEventListener('click', submitResetPasskey);

      codesDownload.addEventListener('click', () => downloadRecoveryCodes(freshCodes));
      codesDone.addEventListener('click', () => resolve(true));

      // 只有已登录用户主动发起的改密可以放弃，使用恢复码后仍必须完成重置。
      function cancel(event) {
        event.preventDefault();
        if (cancelBtn && !cancelBtn.hidden && !cancelBtn.disabled) resolve(false);
      }
      // 连续按 Escape 时浏览器可能强制关闭对话框，直接在按键阶段处理。
      function escape(event) {
        if (event.key !== 'Escape' || event.isComposing || !panel.open) return;
        event.stopPropagation();
        cancel(event);
      }
      cancelBtn?.addEventListener('click', cancel);
      document.addEventListener('keydown', escape, true);
      panel.addEventListener('cancel', cancel);
      panel.addEventListener('close', () => {
        if (!panel.isConnected || panel.open) return;
        // 系统关闭时，已使用恢复码的用户仍需重置并保存新码，其余未验证请求直接中止。
        if (recBtn.disabled || !resetMode.hidden || !codesMode.hidden) panel.showModal();
        else resolve(false);
      });
      document.body.appendChild(panel);
      panel.showModal();
      window.__gpawaySetAuthBootLoading?.(false);
      totpInput.focus({ preventScroll: true });
    });
  };

  /* ============================================================================
     二、独立恢复码登录 + 强制重置弹窗（通行密钥无法继续时使用）
     ============================================================================ */

  // 打开恢复登录弹窗。
  window.__gpawayOpenRecoveryLoginDialog = function openRecoveryLoginDialog(prefillEmail) {
    let dlg = document.getElementById('gp-recovery-login-dialog');
    if (dlg) dlg.remove();

    dlg = document.createElement('dialog');
    dlg.id = 'gp-recovery-login-dialog';
    dlg.className = 'gp-totp-dialog gp-recovery-login-dialog';
    dlg.innerHTML = `
      <div class="gp-totp-dlg-inner">
        <header class="dialog-head">
          <h2 id="gp-reclog-title">使用恢复码验证</h2>
          <button type="button" id="gp-reclog-close" class="button secondary">关闭</button>
        </header>

        <div id="gp-reclog-step1" class="gp-totp-step">
          <label class="auth-field gp-totp-field">
            <span>电子邮件地址</span>
            <input id="gp-reclog-email" type="email" inputmode="email" autocomplete="username" placeholder="请输入电子邮件地址">
          </label>
          <label class="auth-field gp-totp-field">
            <span>恢复码</span>
            <input id="gp-reclog-code" type="text" autocapitalize="characters" autocomplete="off" maxlength="24" placeholder="请输入恢复码">
          </label>
          <p id="gp-reclog-err1" class="auth-error" role="alert"></p>
          <button type="button" id="gp-reclog-verify" class="button primary auth-submit">验证恢复码并继续</button>
          <p class="gp-support-note">若恢复码也无法使用，请发送邮件至 support@gpaway.cn 说明情况。</p>
        </div>

        <div id="gp-reclog-step2" class="gp-totp-step" hidden>
          <p class="gp-totp-hint">使用恢复码后必须重置通行密钥或动态验证器。</p>
          <div class="gp-reset-choice-tabs" role="tablist">
            <button type="button" id="gp-reclog-tab-passkey" class="button secondary is-active" role="tab" aria-selected="true">重置通行密钥</button>
            <button type="button" id="gp-reclog-tab-totp" class="button secondary" role="tab" aria-selected="false">重置动态验证器</button>
          </div>
          <div id="gp-reclog-pane-passkey">
            <p class="gp-totp-hint">点击下方按钮创建新的通行密钥，完成后原有通行密钥将全部失效。</p>
            <p id="gp-reclog-pk-err" class="auth-error" role="alert"></p>
            <button type="button" id="gp-reclog-pk-btn" class="button primary auth-submit">创建新通行密钥</button>
          </div>
          <div id="gp-reclog-pane-totp" hidden>
            <div id="gp-reclog-qr" class="gp-totp-qr"></div>
            <div class="gp-totp-secret-box">
              <small>手动密钥</small>
              <code id="gp-reclog-secret"></code>
            </div>
            <label class="auth-field gp-totp-field">
              <span>新动态验证码</span>
              <input id="gp-reclog-totp-input" type="text" inputmode="numeric" maxlength="6" placeholder="请输入 6 位数字">
            </label>
            <p id="gp-reclog-totp-err" class="auth-error" role="alert"></p>
            <button type="button" id="gp-reclog-totp-btn" class="button primary auth-submit">完成重置并继续</button>
          </div>
        </div>

        <div id="gp-reclog-step3" class="gp-totp-step" hidden>
          <p class="gp-totp-hint">请立即下载并妥善离线保存以下恢复码，关闭后将无法再次查看。</p>
          <div id="gp-reclog-codes-grid" class="gp-recovery-grid"></div>
          <div class="gp-recovery-actions">
            <button type="button" id="gp-reclog-download" class="button secondary">下载恢复码</button>
            <button type="button" id="gp-reclog-enter" class="button primary">我已妥善保存并进入系统</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(dlg);
    const titleEl = dlg.querySelector('#gp-reclog-title');
    const closeBtn = dlg.querySelector('#gp-reclog-close');
    const step1 = dlg.querySelector('#gp-reclog-step1');
    const step2 = dlg.querySelector('#gp-reclog-step2');
    const step3 = dlg.querySelector('#gp-reclog-step3');
    const emailInput = dlg.querySelector('#gp-reclog-email');
    const codeInput = dlg.querySelector('#gp-reclog-code');
    const err1 = dlg.querySelector('#gp-reclog-err1');
    const verifyBtn = dlg.querySelector('#gp-reclog-verify');
    const tabPk = dlg.querySelector('#gp-reclog-tab-passkey');
    const tabTotp = dlg.querySelector('#gp-reclog-tab-totp');
    const panePk = dlg.querySelector('#gp-reclog-pane-passkey');
    const paneTotp = dlg.querySelector('#gp-reclog-pane-totp');
    const pkErr = dlg.querySelector('#gp-reclog-pk-err');
    const pkBtn = dlg.querySelector('#gp-reclog-pk-btn');
    const qrBox = dlg.querySelector('#gp-reclog-qr');
    const secretBox = dlg.querySelector('#gp-reclog-secret');
    const totpInput = dlg.querySelector('#gp-reclog-totp-input');
    const totpErr = dlg.querySelector('#gp-reclog-totp-err');
    const totpBtn = dlg.querySelector('#gp-reclog-totp-btn');
    const codesGrid = dlg.querySelector('#gp-reclog-codes-grid');
    const downloadBtn = dlg.querySelector('#gp-reclog-download');
    const enterBtn = dlg.querySelector('#gp-reclog-enter');

    if (prefillEmail) emailInput.value = prefillEmail;

    let locked = false;
    let recoveryResetToken = '';
    let tokenHash = '';
    let proofToken = '';
    let freshCodes = [];
    let qrLoaded = false;

    // 显示错误。
    function showErr(el, msg) {
      el.textContent = msg || '';
      el.classList.toggle('is-visible', Boolean(msg));
    }

    // 显示第三步。
    function showStep3(data) {
      tokenHash = data.tokenHash || '';
      proofToken = data.proofToken || '';
      freshCodes = Array.isArray(data.recoveryCodes) ? data.recoveryCodes : [];
      codesGrid.innerHTML = renderRecoveryCodesHtml(freshCodes);
      step2.hidden = true;
      step3.hidden = false;
      titleEl.textContent = '保存新的恢复码';
    }

    // 加载二维码。
    async function loadQr() {
      if (qrLoaded) return;
      showErr(totpErr, '');
      qrBox.innerHTML = '<span class="gp-totp-spinner" aria-hidden="true"></span>';
      try {
        const data = await totpApi('POST', { action: 'recovery-reset-totp-init', recoveryResetToken }, '');
        qrBox.innerHTML = data.qrSvg || '';
        secretBox.textContent = data.secret || '';
        qrLoaded = true;
      } catch (err) {
        qrBox.innerHTML = '';
        showErr(totpErr, err.message || '无法生成二维码。');
      }
    }

    // 切换页签。
    function selectTab(kind) {
      const isPk = kind === 'passkey';
      tabPk.classList.toggle('is-active', isPk);
      tabPk.setAttribute('aria-selected', String(isPk));
      tabTotp.classList.toggle('is-active', !isPk);
      tabTotp.setAttribute('aria-selected', String(!isPk));
      panePk.hidden = !isPk;
      paneTotp.hidden = isPk;
      if (!isPk) void loadQr();
    }

    closeBtn.addEventListener('click', () => { if (!locked) closeDialogAnimated(dlg); });
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (!locked) closeDialogAnimated(dlg);
    });
    dlg.addEventListener('close', () => dlg.remove());

    verifyBtn.addEventListener('click', async () => {
      const email = emailInput.value.trim();
      const recoveryCode = codeInput.value.trim();
      if (!email || !recoveryCode) {
        showErr(err1, '请输入有效的邮箱地址和恢复码。');
        return;
      }
      showErr(err1, '');
      setBtnBusy(verifyBtn, true);
      try {
        const data = await totpApi('POST', { action: 'login-with-recovery', email, recoveryCode }, '');
        recoveryResetToken = data.recoveryResetToken || '';
        locked = true;
        closeBtn.hidden = true;
        step1.hidden = true;
        step2.hidden = false;
        titleEl.textContent = '重置验证方式';
        selectTab('passkey');
      } catch (err) {
        setBtnBusy(verifyBtn, false, '验证恢复码并继续');
        showErr(err1, err.message || '恢复码不正确。');
      }
    });

    tabPk.addEventListener('click', () => selectTab('passkey'));
    tabTotp.addEventListener('click', () => selectTab('totp'));

    pkBtn.addEventListener('click', async () => {
      showErr(pkErr, '');
      setBtnBusy(pkBtn, true);
      try {
        const optData = await totpApi('POST', { action: 'recovery-reset-passkey-options', recoveryResetToken }, '');
        const credential = await createPasskeyCredential(optData.options);
        const verData = await totpApi('POST', {
          action: 'recovery-reset-passkey-verify',
          recoveryResetToken,
          challengeId: optData.challengeId,
          credential
        }, '');
        showStep3(verData);
      } catch (err) {
        setBtnBusy(pkBtn, false, '创建新通行密钥');
        showErr(pkErr, err?.name === 'NotAllowedError' ? '已取消通行密钥创建，请重试。' : (err.message || '通行密钥重置失败。'));
      }
    });

    totpBtn.addEventListener('click', async () => {
      const totpCode = totpInput.value.replace(/\s+/g, '');
      if (!/^\d{6}$/.test(totpCode)) {
        showErr(totpErr, '请输入 6 位数字动态验证码。');
        return;
      }
      showErr(totpErr, '');
      setBtnBusy(totpBtn, true);
      try {
        const data = await totpApi('POST', {
          action: 'recovery-reset-totp-confirm',
          recoveryResetToken,
          totpCode
        }, '');
        showStep3(data);
      } catch (err) {
        setBtnBusy(totpBtn, false, '完成重置并继续');
        showErr(totpErr, err.message || '动态验证码不正确。');
      }
    });

    downloadBtn.addEventListener('click', () => downloadRecoveryCodes(freshCodes));
    enterBtn.addEventListener('click', async () => {
      setBtnBusy(enterBtn, true);
      try {
        await window.__gpawayCloud.finishRecoveryResetLogin(tokenHash, proofToken);
        locked = false;
        closeDialogAnimated(dlg);
      } catch (err) {
        setBtnBusy(enterBtn, false, '我已妥善保存并进入系统');
        window.__gpawayAnnounce?.(err.message || '登录失败，请重试。');
      }
    });

    dlg.showModal();
    (prefillEmail ? codeInput : emailInput).focus({ preventScroll: true });
  };

  /* ============================================================================
     三、主站「设置」页：极简两张卡片（动态验证器 + 通行密钥，开关与重置分开显示）
     ============================================================================ */

  let totpState = readCachedTotpState() || {
    enabled: false,
    count: 0,
    hasPasskey: false,
    passkeyEnabled: false,
    passkeyCount: 0
  };

  // 应用验证状态。
  function applyTotpState(data, silent = false) {
    const prev = totpState;
    totpState = {
      enabled: data?.enabled !== undefined ? Boolean(data.enabled) : prev.enabled,
      count: data?.count !== undefined
        ? Number(data.count)
        : (Array.isArray(data?.authenticators) ? data.authenticators.length : prev.count),
      hasPasskey: data?.hasPasskey !== undefined ? Boolean(data.hasPasskey) : prev.hasPasskey,
      passkeyEnabled: data?.passkeyEnabled !== undefined ? Boolean(data.passkeyEnabled) : prev.passkeyEnabled,
      passkeyCount: data?.passkeyCount !== undefined ? Number(data.passkeyCount) : prev.passkeyCount
    };
    writeCachedTotpState(totpState);
    renderTotpCard(silent);
  }

  // 初始化用户验证状态。
  window.__gpawayHydrateUserTotp = function hydrateUserTotp(data) {
    ensureSettingsTotpUi();
    applyTotpState(data, true);
  };

  // 清除用户验证缓存。
  window.__gpawayClearUserTotpCache = function clearUserTotpCache(erasedId) {
    // 注销按回执所属账号清理持久化缓存，普通退出仍清除当前会话。
    try { if(!erasedId) sessionStorage.removeItem(CACHE_KEY); } catch {}
    totpState = { enabled: false, count: 0, hasPasskey: false, passkeyEnabled: false, passkeyCount: 0 };
    document.getElementById('settings-security-toggle')?.setAttribute('aria-expanded', 'false');
    renderTotpCard(true);
  };

  const compactSettings = window.matchMedia('(max-width: 760px)');
  compactSettings.addEventListener('change', () => renderTotpCard(true));

  // 准备设置页验证控件。
  function ensureSettingsTotpUi() {
    if (!document.getElementById('settings-root-view')) return;
    if (!document.getElementById('gp-totp-dialog')) {
      const dlg = document.createElement('dialog');
      dlg.id = 'gp-totp-dialog';
      dlg.className = 'gp-totp-dialog';
      dlg.innerHTML = `
        <div class="gp-totp-dlg-inner">
          <header class="dialog-head">
            <h2 id="gp-totp-dlg-title">添加动态验证器</h2>
            <button type="button" id="gp-totp-dlg-close" class="button secondary">关闭</button>
          </header>

          <!-- 视图 1：添加 / 重置动态验证器（先验证邮箱 -> 扫码确认 -> 恢复码） -->
          <div id="gp-totp-bind-view">
            <div id="gp-totp-bind-step1" class="gp-totp-step">
              <p class="gp-totp-hint">支持 Okta Verify、Google Authenticator、Microsoft Authenticator 等动态验证器。</p>
              <label class="auth-field gp-totp-field">
                <span>邮箱验证码</span>
                <div class="gp-totp-code-row">
                  <input id="gp-bind-email-code" type="text" inputmode="numeric" maxlength="6" placeholder="6 位邮箱验证码">
                  <button type="button" id="gp-bind-send-code" class="button secondary gp-totp-send-btn">发送验证码</button>
                </div>
              </label>
              <p id="gp-bind-err1" class="auth-error" role="alert"></p>
              <button type="button" id="gp-bind-next" class="button primary auth-submit">验证邮箱并生成二维码</button>
            </div>

            <div id="gp-totp-bind-step2" class="gp-totp-step" hidden>
              <p class="gp-totp-hint">使用 Okta Verify、Google Authenticator 或 Microsoft Authenticator 扫描下方二维码，并输入 6 位动态验证码。</p>
              <div id="gp-bind-qr" class="gp-totp-qr"></div>
              <div class="gp-totp-secret-box">
                <small>手动密钥</small>
                <code id="gp-bind-secret"></code>
              </div>
              <label class="auth-field gp-totp-field">
                <span>动态验证码</span>
                <input id="gp-bind-totp-code" type="text" inputmode="numeric" maxlength="6" placeholder="请输入 6 位动态验证码">
              </label>
              <p id="gp-bind-err2" class="auth-error" role="alert"></p>
              <button type="button" id="gp-bind-confirm" class="button primary auth-submit">确认并完成绑定</button>
            </div>
          </div>

          <!-- 视图 2：关闭登录动态验证 -->
          <div id="gp-totp-disable-view" hidden>
            <div id="gp-disable-totp-mode" class="gp-totp-step">
              <label class="auth-field gp-totp-field">
                <span>动态验证码</span>
                <input id="gp-disable-totp-code" type="text" inputmode="numeric" maxlength="6" placeholder="请输入 6 位动态验证码">
              </label>
              <p id="gp-disable-totp-err" class="auth-error" role="alert"></p>
              <button type="button" id="gp-disable-totp-confirm" class="button danger-soft auth-submit">验证并关闭动态验证</button>
              <div class="gp-login-totp-links">
                <button type="button" id="gp-disable-use-email" class="auth-forgot-link">验证器无法使用？改用邮箱验证码</button>
              </div>
            </div>

            <div id="gp-disable-email-mode" class="gp-totp-step" hidden>
              <label class="auth-field gp-totp-field">
                <span>邮箱验证码</span>
                <div class="gp-totp-code-row">
                  <input id="gp-disable-email-code" type="text" inputmode="numeric" maxlength="6" placeholder="6 位邮箱验证码">
                  <button type="button" id="gp-disable-send-code" class="button secondary gp-totp-send-btn">发送验证码</button>
                </div>
              </label>
              <p id="gp-disable-email-err" class="auth-error" role="alert"></p>
              <button type="button" id="gp-disable-email-confirm" class="button danger-soft auth-submit">验证并关闭动态验证</button>
              <div class="gp-login-totp-links">
                <button type="button" id="gp-disable-back-totp" class="auth-forgot-link">返回动态验证码验证</button>
              </div>
            </div>
          </div>

          <!-- 视图 3：设置 / 重置通行密钥（先验证邮箱 -> 创建通行密钥 -> 恢复码） -->
          <div id="gp-totp-passkey-view" hidden>
            <div id="gp-passkey-step1" class="gp-totp-step">
              <p id="gp-pk-step1-hint" class="gp-totp-hint">为保障账号安全，设置通行密钥前需先验证您的注册邮箱。</p>
              <label class="auth-field gp-totp-field">
                <span>邮箱验证码</span>
                <div class="gp-totp-code-row">
                  <input id="gp-pk-email-code" type="text" inputmode="numeric" maxlength="6" placeholder="6 位邮箱验证码">
                  <button type="button" id="gp-pk-send-code" class="button secondary gp-totp-send-btn">发送验证码</button>
                </div>
              </label>
              <p id="gp-pk-err1" class="auth-error" role="alert"></p>
              <button type="button" id="gp-pk-next" class="button primary auth-submit">验证邮箱并继续</button>
            </div>

            <div id="gp-passkey-step2" class="gp-totp-step" hidden>
              <p id="gp-pk-step2-hint" class="gp-totp-hint">邮箱验证已通过，点击下方按钮在当前设备创建通行密钥。</p>
              <p id="gp-pk-err2" class="auth-error" role="alert"></p>
              <button type="button" id="gp-pk-create" class="button primary auth-submit">创建通行密钥</button>
            </div>
          </div>

          <!-- 视图 4：关闭通行密钥登录（邮箱验证码核验） -->
          <div id="gp-totp-pk-disable-view" class="gp-totp-step" hidden>
            <label class="auth-field gp-totp-field">
              <span>邮箱验证码</span>
              <div class="gp-totp-code-row">
                <input id="gp-pk-disable-email-code" type="text" inputmode="numeric" maxlength="6" placeholder="6 位邮箱验证码">
                <button type="button" id="gp-pk-disable-send-code" class="button secondary gp-totp-send-btn">发送验证码</button>
              </div>
            </label>
            <p id="gp-pk-disable-err" class="auth-error" role="alert"></p>
            <button type="button" id="gp-pk-disable-confirm" class="button danger-soft auth-submit">验证并关闭通行密钥</button>
          </div>

          <!-- 视图 5：一次性展示 8 个备用恢复码 -->
          <div id="gp-totp-recovery-view" class="gp-totp-step" hidden>
            <p class="gp-totp-hint">无法使用通行密钥或动态验证器时，可使用以下恢复码登录并重置验证方式。请立即下载并离线保存，关闭后将无法再次查看。</p>
            <div id="gp-recovery-codes-grid" class="gp-recovery-grid"></div>
            <div class="gp-recovery-actions">
              <button type="button" id="gp-recovery-download-btn" class="button secondary">下载恢复码</button>
              <button type="button" id="gp-recovery-done-btn" class="button primary">我已妥善保存</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(dlg);
      wireDialogEvents(dlg);
    }

    wireSettingsCardEvents();
    renderTotpCard(true);
    const card = document.getElementById('settings-totp-card');
    const pkCard = document.getElementById('settings-passkey-card');
    requestAnimationFrame(() => {
      card?.classList.remove('gp-totp-no-anim');
      pkCard?.classList.remove('gp-totp-no-anim');
    });
  }

  // Keep the same focusable control and its click handler when the state changes.
  function renderMethodAction(card, button, configured, resetLabel, setupLabel) {
    if (!card || !button) return;
    const compact = compactSettings.matches;
    const inlineReset = compact && configured;
    const slot = card.querySelector(inlineReset ? '.gp-totp-copy' : '.gp-totp-head-actions');
    if (!slot) return;
    button.disabled = false;
    button.className = inlineReset ? 'gp-sec-reset-btn' : configured ? 'button danger-soft' : 'button secondary';
    if (button.parentElement !== slot) {
      const focused = document.activeElement === button;
      slot.insertBefore(button, inlineReset ? null : slot.firstChild);
      if (focused) button.focus({preventScroll:true});
    }
    if (!inlineReset) {
      button.textContent = configured ? '重置' : compact ? '添加' : setupLabel;
      return;
    }
    if (!button.querySelector('svg')) {
      button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 10a9 9 0 1 1 2.5 8M3 4v6h6"/></svg><span></span>';
    }
    button.querySelector('span').textContent = resetLabel;
  }

  // 渲染验证器卡片。
  function renderTotpCard(silent = false) {
    const card = document.getElementById('settings-totp-card');
    const pkCard = document.getElementById('settings-passkey-card');
    const toggle = document.getElementById('gp-totp-toggle');
    const pkToggle = document.getElementById('gp-passkey-toggle');
    const addBtn = document.getElementById('gp-totp-add-btn');
    const pkBtn = document.getElementById('gp-passkey-add-btn');
    if (!toggle) return;

    if (silent) {
      card?.classList.add('gp-totp-no-anim');
      pkCard?.classList.add('gp-totp-no-anim');
    }

    toggle.checked = Boolean(totpState.enabled);
    if (pkToggle) pkToggle.checked = Boolean(totpState.hasPasskey && totpState.passkeyEnabled);

    renderMethodAction(card, addBtn, totpState.count > 0, '重置动态验证器', '添加动态验证器');
    renderMethodAction(pkCard, pkBtn, totpState.hasPasskey, '重置通行密钥', '设置通行密钥');

    if (silent) {
      if (card) void card.offsetWidth;
      if (pkCard) void pkCard.offsetWidth;
      card?.classList.remove('gp-totp-no-anim');
      pkCard?.classList.remove('gp-totp-no-anim');
    }
  }

  // 刷新验证状态。
  async function refreshTotpStatus() {
    try {
      const data = await totpApi('GET');
      applyTotpState(data, true);
    } catch {}
  }

  let settingsWired = false;
  // 绑定设置卡片事件。
  function wireSettingsCardEvents() {
    if (settingsWired) return;
    const toggle = document.getElementById('gp-totp-toggle');
    const pkToggle = document.getElementById('gp-passkey-toggle');
    const addBtn = document.getElementById('gp-totp-add-btn');
    const pkBtn = document.getElementById('gp-passkey-add-btn');
    if (!toggle || !pkToggle || !addBtn || !pkBtn) return;
    settingsWired = true;
    const disclosure = document.getElementById('settings-security-toggle');
    disclosure?.addEventListener('click', () => {
      const expanded = disclosure.getAttribute('aria-expanded') === 'true';
      disclosure.setAttribute('aria-expanded', String(!expanded));
      if (!expanded) {
        refreshTotpStatus();
        requestAnimationFrame(() => document.getElementById('settings-security')?.scrollIntoView({block:'nearest'}));
      }
    });

    addBtn.addEventListener('click', () => openTotpDialog('bind'));
    pkBtn.addEventListener('click', () => openTotpDialog('passkey'));

    toggle.addEventListener('change', async () => {
      const wantEnable = toggle.checked;
      if (wantEnable) {
        if (!totpState.count) {
          toggle.checked = false;
          window.__gpawayAnnounce?.('请先添加动态验证器。');
          openTotpDialog('bind');
          return;
        }
        toggle.disabled = true;
        try {
          const data = await totpApi('POST', { action: 'enable' });
          applyTotpState(data, false);
          window.__gpawayAnnounce?.('已开启登录动态验证。');
        } catch (err) {
          toggle.checked = false;
          window.__gpawayAnnounce?.(err.message || '开启失败，请稍后重试。');
        } finally {
          toggle.disabled = false;
        }
      } else {
        toggle.checked = true;
        openTotpDialog('disable');
      }
    });

    pkToggle.addEventListener('change', async () => {
      const wantEnable = pkToggle.checked;
      if (wantEnable) {
        if (!totpState.hasPasskey) {
          pkToggle.checked = false;
          window.__gpawayAnnounce?.('请先设置通行密钥。');
          openTotpDialog('passkey');
          return;
        }
        pkToggle.disabled = true;
        try {
          const data = await totpApi('POST', { action: 'passkey-enable' });
          applyTotpState(data, false);
          window.__gpawayAnnounce?.('已开启通行密钥登录。');
        } catch (err) {
          pkToggle.checked = false;
          window.__gpawayAnnounce?.(err.message || '开启失败，请稍后重试。');
        } finally {
          pkToggle.disabled = false;
        }
      } else {
        pkToggle.checked = true;
        openTotpDialog('passkey-disable');
      }
    });
  }

  let activeStopTimer = null;
  let lastIssuedCodes = [];
  let pendingPasskeyReg = null;

  // 打开验证器对话框。
  function openTotpDialog(mode, recoveryCodes) {
    const dlg = document.getElementById('gp-totp-dialog');
    if (!dlg) return;
    if (activeStopTimer) { activeStopTimer(); activeStopTimer = null; }

    const titleEl = dlg.querySelector('#gp-totp-dlg-title');
    const bindView = dlg.querySelector('#gp-totp-bind-view');
    const disableView = dlg.querySelector('#gp-totp-disable-view');
    const pkView = dlg.querySelector('#gp-totp-passkey-view');
    const pkDisableView = dlg.querySelector('#gp-totp-pk-disable-view');
    const recoveryView = dlg.querySelector('#gp-totp-recovery-view');

    bindView.hidden = mode !== 'bind';
    disableView.hidden = mode !== 'disable';
    pkView.hidden = mode !== 'passkey';
    pkDisableView.hidden = mode !== 'passkey-disable';
    recoveryView.hidden = mode !== 'recovery';

    if (mode === 'bind') {
      const hasTotp = totpState.count > 0;
      titleEl.textContent = hasTotp ? '重置动态验证器' : '添加动态验证器';
      dlg.querySelector('#gp-totp-bind-step1').hidden = false;
      dlg.querySelector('#gp-totp-bind-step2').hidden = true;
      dlg.querySelector('#gp-bind-email-code').value = '';
      dlg.querySelector('#gp-bind-totp-code').value = '';
      dlg.querySelector('#gp-bind-confirm').textContent = hasTotp ? '确认并完成重置' : '确认并完成绑定';
      dlg.querySelector('#gp-bind-err1').textContent = '';
      dlg.querySelector('#gp-bind-err1').classList.remove('is-visible');
      dlg.querySelector('#gp-bind-err2').textContent = '';
      dlg.querySelector('#gp-bind-err2').classList.remove('is-visible');
      const sendBtn = dlg.querySelector('#gp-bind-send-code');
      sendBtn.disabled = false;
      sendBtn.textContent = '发送验证码';
    } else if (mode === 'disable') {
      titleEl.textContent = '关闭登录动态验证';
      dlg.querySelector('#gp-disable-totp-mode').hidden = false;
      dlg.querySelector('#gp-disable-email-mode').hidden = true;
      dlg.querySelector('#gp-disable-totp-code').value = '';
      dlg.querySelector('#gp-disable-email-code').value = '';
      dlg.querySelector('#gp-disable-totp-err').textContent = '';
      dlg.querySelector('#gp-disable-totp-err').classList.remove('is-visible');
      dlg.querySelector('#gp-disable-email-err').textContent = '';
      dlg.querySelector('#gp-disable-email-err').classList.remove('is-visible');
      const sendBtn = dlg.querySelector('#gp-disable-send-code');
      sendBtn.disabled = false;
      sendBtn.textContent = '发送验证码';
    } else if (mode === 'passkey') {
      pendingPasskeyReg = null;
      const hasPk = Boolean(totpState.hasPasskey);
      titleEl.textContent = hasPk ? '重置通行密钥' : '设置通行密钥';
      dlg.querySelector('#gp-pk-step1-hint').textContent = hasPk
        ? '为保障账号安全，重置通行密钥前需先验证您的注册邮箱。'
        : '为保障账号安全，设置通行密钥前需先验证您的注册邮箱。';
      dlg.querySelector('#gp-pk-step2-hint').textContent = hasPk
        ? '邮箱验证已通过，点击下方按钮创建新的通行密钥，完成后原有通行密钥将立即失效。'
        : '邮箱验证已通过，点击下方按钮在当前设备创建通行密钥。';
      dlg.querySelector('#gp-pk-create').textContent = hasPk ? '创建新通行密钥' : '创建通行密钥';
      dlg.querySelector('#gp-passkey-step1').hidden = false;
      dlg.querySelector('#gp-passkey-step2').hidden = true;
      dlg.querySelector('#gp-pk-email-code').value = '';
      dlg.querySelector('#gp-pk-err1').textContent = '';
      dlg.querySelector('#gp-pk-err1').classList.remove('is-visible');
      dlg.querySelector('#gp-pk-err2').textContent = '';
      dlg.querySelector('#gp-pk-err2').classList.remove('is-visible');
      const sendBtn = dlg.querySelector('#gp-pk-send-code');
      sendBtn.disabled = false;
      sendBtn.textContent = '发送验证码';
    } else if (mode === 'passkey-disable') {
      titleEl.textContent = '关闭通行密钥登录';
      dlg.querySelector('#gp-pk-disable-email-code').value = '';
      dlg.querySelector('#gp-pk-disable-err').textContent = '';
      dlg.querySelector('#gp-pk-disable-err').classList.remove('is-visible');
      const sendBtn = dlg.querySelector('#gp-pk-disable-send-code');
      sendBtn.disabled = false;
      sendBtn.textContent = '发送验证码';
    } else if (mode === 'recovery') {
      titleEl.textContent = '保存备用恢复码';
      lastIssuedCodes = Array.isArray(recoveryCodes) ? recoveryCodes : [];
      dlg.querySelector('#gp-recovery-codes-grid').innerHTML = renderRecoveryCodesHtml(lastIssuedCodes);
    }

    dlg.classList.remove('is-closing');
    if (!dlg.open) dlg.showModal();
    if (mode === 'disable') {
      setTimeout(() => dlg.querySelector('#gp-disable-totp-code')?.focus(), 40);
    }
  }

  // 绑定弹窗事件。
  function wireDialogEvents(dlg) {
    dlg.querySelector('#gp-totp-dlg-close').addEventListener('click', () => closeDialogAnimated(dlg));
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeDialogAnimated(dlg);
    });
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) closeDialogAnimated(dlg);
    });

    async function requestCode(purpose, field, button, announcement) {
      const data = await totpApi('POST', { action: 'send-code', purpose });
      activeStopTimer = startCooldown(button, '重新发送');
      if (data?.inlineCode) dlg.querySelector(field).value = data.inlineCode;
      else window.__gpawayAnnounce?.(announcement);
    }

    // 动态验证器：添加 / 重置
    const bindSendBtn = dlg.querySelector('#gp-bind-send-code');
    const bindNextBtn = dlg.querySelector('#gp-bind-next');
    const bindConfirmBtn = dlg.querySelector('#gp-bind-confirm');
    const bindErr1 = dlg.querySelector('#gp-bind-err1');
    const bindErr2 = dlg.querySelector('#gp-bind-err2');

    bindSendBtn.addEventListener('click', async () => {
      bindErr1.textContent = '';
      bindErr1.classList.remove('is-visible');
      setBtnBusy(bindSendBtn, true);
      try {
        await requestCode('bind', '#gp-bind-email-code', bindSendBtn, '验证码已发送至您的注册邮箱。');
      } catch (err) {
        setBtnBusy(bindSendBtn, false, '发送验证码');
        bindErr1.textContent = err.message || '发送失败。';
        bindErr1.classList.add('is-visible');
      }
    });

    bindNextBtn.addEventListener('click', async () => {
      const emailCode = dlg.querySelector('#gp-bind-email-code').value.replace(/\s+/g, '');
      if (!/^\d{6}$/.test(emailCode)) {
        bindErr1.textContent = '请输入 6 位数字邮箱验证码。';
        bindErr1.classList.add('is-visible');
        return;
      }
      bindErr1.textContent = '';
      bindErr1.classList.remove('is-visible');
      setBtnBusy(bindNextBtn, true);
      try {
        const data = await totpApi('POST', { action: 'init-bind', emailCode });
        dlg.querySelector('#gp-bind-qr').innerHTML = data.qrSvg;
        dlg.querySelector('#gp-bind-secret').textContent = data.secret;
        dlg.querySelector('#gp-totp-bind-step1').hidden = true;
        dlg.querySelector('#gp-totp-bind-step2').hidden = false;
        dlg.querySelector('#gp-bind-totp-code').focus();
      } catch (err) {
        bindErr1.textContent = err.message || '邮箱验证失败。';
        bindErr1.classList.add('is-visible');
      } finally {
        setBtnBusy(bindNextBtn, false, '验证邮箱并生成二维码');
      }
    });

    bindConfirmBtn.addEventListener('click', async () => {
      const totpCode = dlg.querySelector('#gp-bind-totp-code').value.replace(/\s+/g, '');
      if (!/^\d{6}$/.test(totpCode)) {
        bindErr2.textContent = '请输入验证器显示的 6 位动态验证码。';
        bindErr2.classList.add('is-visible');
        return;
      }
      bindErr2.textContent = '';
      bindErr2.classList.remove('is-visible');
      setBtnBusy(bindConfirmBtn, true);
      try {
        const data = await totpApi('POST', { action: 'confirm-bind', totpCode });
        applyTotpState(data, false);
        openTotpDialog('recovery', data.recoveryCodes);
        window.__gpawayAnnounce?.('已更新动态验证器，请妥善保存恢复码。');
      } catch (err) {
        bindErr2.textContent = err.message || '动态验证码不正确。';
        bindErr2.classList.add('is-visible');
      } finally {
        setBtnBusy(bindConfirmBtn, false, totpState.count > 0 ? '确认并完成重置' : '确认并完成绑定');
      }
    });

    // 通行密钥：设置 / 重置（须先通过邮箱验证）
    const pkSendBtn = dlg.querySelector('#gp-pk-send-code');
    const pkNextBtn = dlg.querySelector('#gp-pk-next');
    const pkCreateBtn = dlg.querySelector('#gp-pk-create');
    const pkErr1 = dlg.querySelector('#gp-pk-err1');
    const pkErr2 = dlg.querySelector('#gp-pk-err2');

    pkSendBtn.addEventListener('click', async () => {
      pkErr1.textContent = '';
      pkErr1.classList.remove('is-visible');
      setBtnBusy(pkSendBtn, true);
      try {
        await requestCode('passkey_bind', '#gp-pk-email-code', pkSendBtn, '验证码已发送至您的注册邮箱。');
      } catch (err) {
        setBtnBusy(pkSendBtn, false, '发送验证码');
        pkErr1.textContent = err.message || '发送失败。';
        pkErr1.classList.add('is-visible');
      }
    });

    pkNextBtn.addEventListener('click', async () => {
      const emailCode = dlg.querySelector('#gp-pk-email-code').value.replace(/\s+/g, '');
      if (!/^\d{6}$/.test(emailCode)) {
        pkErr1.textContent = '请输入 6 位数字邮箱验证码。';
        pkErr1.classList.add('is-visible');
        return;
      }
      pkErr1.textContent = '';
      pkErr1.classList.remove('is-visible');
      setBtnBusy(pkNextBtn, true);
      try {
        const optData = await totpApi('POST', { action: 'passkey-register-options', emailCode });
        pendingPasskeyReg = optData;
        dlg.querySelector('#gp-passkey-step1').hidden = true;
        dlg.querySelector('#gp-passkey-step2').hidden = false;
      } catch (err) {
        pkErr1.textContent = err.message || '邮箱验证失败。';
        pkErr1.classList.add('is-visible');
      } finally {
        setBtnBusy(pkNextBtn, false, '验证邮箱并继续');
      }
    });

    pkCreateBtn.addEventListener('click', async () => {
      if (!pendingPasskeyReg?.options) {
        pkErr2.textContent = '验证会话已过期，请返回重新验证邮箱。';
        pkErr2.classList.add('is-visible');
        return;
      }
      pkErr2.textContent = '';
      pkErr2.classList.remove('is-visible');
      setBtnBusy(pkCreateBtn, true);
      try {
        const credential = await createPasskeyCredential(pendingPasskeyReg.options);
        const verData = await totpApi('POST', {
          action: 'passkey-register-verify',
          challengeId: pendingPasskeyReg.challengeId,
          credential
        });
        pendingPasskeyReg = null;
        applyTotpState({ hasPasskey: true, passkeyEnabled: true, passkeyCount: verData.passkeyCount || 1 }, false);
        openTotpDialog('recovery', verData.recoveryCodes);
        window.__gpawayAnnounce?.('通行密钥已设置，请妥善保存恢复码。');
      } catch (err) {
        pkErr2.textContent = err?.name === 'NotAllowedError'
          ? '已取消创建通行密钥，请重试。'
          : (err.message || '创建通行密钥失败，请重试。');
        pkErr2.classList.add('is-visible');
      } finally {
        setBtnBusy(pkCreateBtn, false, totpState.hasPasskey ? '创建新通行密钥' : '创建通行密钥');
      }
    });

    // 关闭通行密钥登录（邮箱核验）
    const pkDisSend = dlg.querySelector('#gp-pk-disable-send-code');
    const pkDisConfirm = dlg.querySelector('#gp-pk-disable-confirm');
    const pkDisErr = dlg.querySelector('#gp-pk-disable-err');

    pkDisSend.addEventListener('click', async () => {
      pkDisErr.textContent = '';
      pkDisErr.classList.remove('is-visible');
      setBtnBusy(pkDisSend, true);
      try {
        await requestCode('passkey_disable', '#gp-pk-disable-email-code', pkDisSend, '关闭验证码已发送至您的注册邮箱。');
      } catch (err) {
        setBtnBusy(pkDisSend, false, '发送验证码');
        pkDisErr.textContent = err.message || '发送失败。';
        pkDisErr.classList.add('is-visible');
      }
    });

    pkDisConfirm.addEventListener('click', async () => {
      const emailCode = dlg.querySelector('#gp-pk-disable-email-code').value.replace(/\s+/g, '');
      if (!/^\d{6}$/.test(emailCode)) {
        pkDisErr.textContent = '请输入 6 位数字邮箱验证码。';
        pkDisErr.classList.add('is-visible');
        return;
      }
      pkDisErr.textContent = '';
      pkDisErr.classList.remove('is-visible');
      setBtnBusy(pkDisConfirm, true);
      try {
        const data = await totpApi('POST', { action: 'passkey-disable', emailCode });
        applyTotpState(data, false);
        closeDialogAnimated(dlg);
        window.__gpawayAnnounce?.('已关闭通行密钥登录。');
      } catch (err) {
        pkDisErr.textContent = err.message || '邮箱验证码不正确。';
        pkDisErr.classList.add('is-visible');
      } finally {
        setBtnBusy(pkDisConfirm, false, '验证并关闭通行密钥');
      }
    });

    // 恢复码视图按钮
    const recoveryDownloadBtn = dlg.querySelector('#gp-recovery-download-btn');
    const recoveryDoneBtn = dlg.querySelector('#gp-recovery-done-btn');
    recoveryDownloadBtn.addEventListener('click', () => downloadRecoveryCodes(lastIssuedCodes));
    recoveryDoneBtn.addEventListener('click', () => closeDialogAnimated(dlg));

    // 关闭动态验证
    const disableTotpMode = dlg.querySelector('#gp-disable-totp-mode');
    const disableEmailMode = dlg.querySelector('#gp-disable-email-mode');
    const disableTotpInput = dlg.querySelector('#gp-disable-totp-code');
    const disableTotpErr = dlg.querySelector('#gp-disable-totp-err');
    const disableTotpConfirm = dlg.querySelector('#gp-disable-totp-confirm');
    const disableUseEmail = dlg.querySelector('#gp-disable-use-email');
    const disableBackTotp = dlg.querySelector('#gp-disable-back-totp');
    const disableSendBtn = dlg.querySelector('#gp-disable-send-code');
    const disableEmailConfirm = dlg.querySelector('#gp-disable-email-confirm');
    const disableEmailErr = dlg.querySelector('#gp-disable-email-err');

    disableUseEmail.addEventListener('click', () => {
      disableTotpMode.hidden = true;
      disableEmailMode.hidden = false;
      dlg.querySelector('#gp-disable-email-code')?.focus();
    });

    disableBackTotp.addEventListener('click', () => {
      disableEmailMode.hidden = true;
      disableTotpMode.hidden = false;
      disableTotpInput?.focus();
    });

    disableTotpConfirm.addEventListener('click', async () => {
      const totpCode = disableTotpInput.value.replace(/\s+/g, '');
      if (!/^\d{6}$/.test(totpCode)) {
        disableTotpErr.textContent = '请输入 6 位数字动态验证码。';
        disableTotpErr.classList.add('is-visible');
        return;
      }
      disableTotpErr.textContent = '';
      disableTotpErr.classList.remove('is-visible');
      setBtnBusy(disableTotpConfirm, true);
      try {
        const data = await totpApi('POST', { action: 'disable', totpCode });
        applyTotpState(data, false);
        closeDialogAnimated(dlg);
        window.__gpawayAnnounce?.('已关闭登录动态验证。');
      } catch (err) {
        disableTotpErr.textContent = err.message || '动态验证码不正确。';
        disableTotpErr.classList.add('is-visible');
      } finally {
        setBtnBusy(disableTotpConfirm, false, '验证并关闭动态验证');
      }
    });

    disableSendBtn.addEventListener('click', async () => {
      disableEmailErr.textContent = '';
      disableEmailErr.classList.remove('is-visible');
      setBtnBusy(disableSendBtn, true);
      try {
        await requestCode('disable', '#gp-disable-email-code', disableSendBtn, '关闭验证码已发送至您的注册邮箱。');
      } catch (err) {
        setBtnBusy(disableSendBtn, false, '发送验证码');
        disableEmailErr.textContent = err.message || '发送失败。';
        disableEmailErr.classList.add('is-visible');
      }
    });

    disableEmailConfirm.addEventListener('click', async () => {
      const emailCode = dlg.querySelector('#gp-disable-email-code').value.replace(/\s+/g, '');
      if (!/^\d{6}$/.test(emailCode)) {
        disableEmailErr.textContent = '请输入 6 位数字邮箱验证码。';
        disableEmailErr.classList.add('is-visible');
        return;
      }
      disableEmailErr.textContent = '';
      disableEmailErr.classList.remove('is-visible');
      setBtnBusy(disableEmailConfirm, true);
      try {
        const data = await totpApi('POST', { action: 'disable', emailCode });
        applyTotpState(data, false);
        closeDialogAnimated(dlg);
        window.__gpawayAnnounce?.('已关闭登录动态验证。');
      } catch (err) {
        disableEmailErr.textContent = err.message || '邮箱验证码不正确。';
        disableEmailErr.classList.add('is-visible');
      } finally {
        setBtnBusy(disableEmailConfirm, false, '验证并关闭动态验证');
      }
    });
  }

  // 初始化设置页观察器。
  function initSettingsObserver() {
    ensureSettingsTotpUi();
    const settingsPage = document.getElementById('settings-page');
    if (settingsPage) {
      new MutationObserver(() => {
        if (!settingsPage.hidden) {
          ensureSettingsTotpUi();
          renderTotpCard(true);
          void refreshTotpStatus();
        }
      }).observe(settingsPage, { attributes: true, attributeFilter: ['hidden'] });
    }
    const appShell = document.getElementById('app-shell');
    if (appShell) {
      new MutationObserver(() => {
        if (appShell.hidden) {
          renderTotpCard(true);
        }
      }).observe(appShell, { attributes: true, attributeFilter: ['hidden'] });
    }
    window.__gpawayRefreshUserTotp = refreshTotpStatus;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSettingsObserver);
  } else {
    initSettingsObserver();
  }
})();
