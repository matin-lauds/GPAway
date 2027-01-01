(() => {
  const authSection = document.getElementById('admin-auth-section');
  if (!authSection) return;

  const cardHead = authSection.querySelector('.auth-card-head');
  const cardTitle = document.getElementById('admin-card-title');
  const cardSubtitle = document.getElementById('admin-card-subtitle');
  const authFeedback = document.getElementById('admin-auth-feedback');
  const legacyLoginForm = document.getElementById('admin-totp-login-form');
  const legacyInitForm = document.getElementById('admin-totp-init-form');
  const legacyConfirmForm = document.getElementById('admin-totp-confirm-form');
  const legacyBindBtn = document.getElementById('btn-show-bind-totp');

  const passkeyView = document.getElementById('admin-passkey-view');
  const passkeyBtn = document.getElementById('btn-admin-passkey-login');
  const passkeyTotpForm = document.getElementById('admin-passkey-totp-form');
  const passkeyTotpInput = document.getElementById('passkey-totp-code');

  const recoveryView = document.getElementById('admin-recovery-view');
  const recoveryCodeForm = document.getElementById('recovery-code-form');
  const recoveryCodeInput = document.getElementById('recovery-code-input');
  const recoveryCodeBtn = document.getElementById('btn-recovery-verify-code');
  const recoveryPasskeyStep = document.getElementById('recovery-passkey-step');
  const recoveryPasskeyBtn = document.getElementById('btn-recovery-bind-passkey');
  const recoveryTotpStep = document.getElementById('recovery-totp-step');
  const recoveryQrBox = document.getElementById('recovery-qr-box');
  const recoverySecretText = document.getElementById('recovery-secret-text');
  const recoveryCopySecretBtn = document.getElementById('btn-recovery-copy-secret');
  const recoveryTotpForm = document.getElementById('recovery-totp-form');
  const recoveryTotpInput = document.getElementById('recovery-totp-code');
  const recoveryTotpBtn = document.getElementById('btn-recovery-complete');
  const recoveryCodesStep = document.getElementById('recovery-codes-step');
  const recoveryCodesList = document.getElementById('recovery-codes-list');
  const recoveryCopyAllBtn = document.getElementById('btn-recovery-copy-all');
  const recoveryDownloadBtn = document.getElementById('btn-recovery-download');
  const recoveryEnterBtn = document.getElementById('btn-recovery-enter-dash');

  let lastRecoveryCodes = [];
  let lastRecoverySecret = '';
  let submittingTotp = false;

  // 将Base64URL解码为字节。
  function b64uToBytes(str) {
    const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // 将字节编码为Base64URL。
  function bytesToB64u(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  // 准备密钥创建参数。
  function prepareCreationOptions(pub) {
    return {
      ...pub,
      challenge: b64uToBytes(pub.challenge),
      user: { ...pub.user, id: b64uToBytes(pub.user.id) },
      excludeCredentials: (pub.excludeCredentials || []).map(c => ({ ...c, id: b64uToBytes(c.id) }))
    };
  }

  // 准备认证请求参数。
  function prepareRequestOptions(pub) {
    return {
      ...pub,
      challenge: b64uToBytes(pub.challenge),
      allowCredentials: (pub.allowCredentials || []).map(c => ({ ...c, id: b64uToBytes(c.id) }))
    };
  }

  // 序列化注册证明。
  function serializeAttestation(cred) {
    const r = cred.response;
    return {
      id: cred.id,
      rawId: bytesToB64u(cred.rawId),
      type: cred.type,
      response: {
        clientDataJSON: bytesToB64u(r.clientDataJSON),
        attestationObject: bytesToB64u(r.attestationObject),
        transports: typeof r.getTransports === 'function' ? r.getTransports() : []
      }
    };
  }

  // 序列化认证断言。
  function serializeAssertion(cred) {
    const r = cred.response;
    return {
      id: cred.id,
      rawId: bytesToB64u(cred.rawId),
      type: cred.type,
      response: {
        clientDataJSON: bytesToB64u(r.clientDataJSON),
        authenticatorData: bytesToB64u(r.authenticatorData),
        signature: bytesToB64u(r.signature),
        userHandle: r.userHandle ? bytesToB64u(r.userHandle) : null
      }
    };
  }

  // 显示错误。
  function showErr(msg, isOk = false) {
    if (!authFeedback) return;
    authFeedback.textContent = msg || '';
    authFeedback.style.color = isOk ? '#4CC38A' : '#F87171';
    authFeedback.classList.toggle('is-visible', Boolean(msg));
  }

  // 切换忙碌状态。
  function setBusy(btn, busy, label) {
    if (!btn) return;
    btn.disabled = busy;
    if (busy) btn.innerHTML = '<span class="gp-spinner" aria-hidden="true"></span>';
    else btn.textContent = label;
  }

  // 显示恢复码。
  function renderRecoveryCodes(targetEl, codes) {
    if (!targetEl) return;
    targetEl.replaceChildren();
    codes.forEach(code => {
      const li = document.createElement('code');
      li.className = 'ad-recovery-code-item';
      li.textContent = code;
      targetEl.appendChild(li);
    });
  }

  // 下载恢复码文件。
  function downloadCodesFile(codes) {
    const content = 'GPAway Admin Recovery Codes\n\n' + codes.join('\n') + '\n';
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gpaway-admin-recovery-codes.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // 隐藏全部认证视图。
  function hideAllAuthViews() {
    if (legacyLoginForm) legacyLoginForm.hidden = true;
    if (legacyInitForm) legacyInitForm.hidden = true;
    if (legacyConfirmForm) legacyConfirmForm.hidden = true;
    if (passkeyView) passkeyView.hidden = true;
    if (passkeyTotpForm) passkeyTotpForm.hidden = true;
    if (recoveryView) recoveryView.hidden = true;
    if (legacyBindBtn) legacyBindBtn.hidden = true;
  }

  // 切换精简模式。
  function setMinimalMode(minimal) {
    authSection.classList.toggle('is-minimal-auth', Boolean(minimal));
    if (cardHead) cardHead.hidden = Boolean(minimal);
    if (cardTitle) cardTitle.hidden = Boolean(minimal);
    if (cardSubtitle) cardSubtitle.hidden = Boolean(minimal);
  }

  // 显示密钥验证第一步。
  function showPasskeyStep1() {
    hideAllAuthViews();
    showErr('');
    setMinimalMode(true);
    if (passkeyView) passkeyView.hidden = false;
  }

  // 切换步骤或异步校验结束时，不从正在操作的语言菜单抢走焦点。
  function focusCode(input) {
    if (!document.activeElement?.closest('[data-admin-language]')) input.focus();
  }

  // 显示密钥验证第二步。
  function showPasskeyStep2() {
    hideAllAuthViews();
    showErr('');
    setMinimalMode(true);
    submittingTotp = false;
    if (passkeyTotpForm) passkeyTotpForm.hidden = false;
    if (passkeyTotpInput) {
      passkeyTotpInput.value = '';
      passkeyTotpInput.disabled = false;
      setTimeout(() => focusCode(passkeyTotpInput), 40);
    }
  }

  // 显示恢复步骤。
  function showRecoveryStep(step) {
    hideAllAuthViews();
    showErr('');
    setMinimalMode(false);
    if (cardTitle) cardTitle.textContent = '重置验证';
    if (cardSubtitle) cardSubtitle.textContent = '';
    if (recoveryView) recoveryView.hidden = false;
    if (recoveryCodeForm) recoveryCodeForm.hidden = step !== 'code';
    if (recoveryPasskeyStep) recoveryPasskeyStep.hidden = step !== 'passkey';
    if (recoveryTotpStep) recoveryTotpStep.hidden = step !== 'totp';
    if (recoveryCodesStep) recoveryCodesStep.hidden = step !== 'codes';
    if (step === 'code' && recoveryCodeInput) {
      recoveryCodeInput.value = '';
      setTimeout(() => focusCode(recoveryCodeInput), 40);
    }
  }

  // 初始化认证界面。
  async function initAuthView() {
    if (location.pathname === '/recovery' || location.hash === '#recovery') {
      showRecoveryStep('code');
      return true;
    }

    let hasStage = false;
    try {
      const res = await fetch('/api/admin?action=auth-status', { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) hasStage = Boolean(data.hasStage);
    } catch {}

    if (hasStage) showPasskeyStep2();
    else showPasskeyStep1();
    return true;
  }

  // 提交通行密钥登录。
  async function submitPasskeyLogin() {
    if (!window.PublicKeyCredential) {
      showErr('当前浏览器不支持通行密钥');
      return;
    }
    showErr('');
    setBusy(passkeyBtn, true, '使用通行密钥登录');
    try {
      const optRes = await fetch('/api/admin?action=passkey-auth-options', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const optData = await optRes.json().catch(() => ({}));
      if (!optRes.ok || !optData.publicKey) throw new Error(optData.error || '无法发起通行密钥验证');

      const cred = await navigator.credentials.get({
        publicKey: prepareRequestOptions(optData.publicKey)
      });
      if (!cred) throw new Error('已取消通行密钥验证');

      const verRes = await fetch('/api/admin?action=passkey-auth-verify', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challenge: optData.publicKey.challenge,
          credential: serializeAssertion(cred)
        })
      });
      const verData = await verRes.json().catch(() => ({}));
      if (!verRes.ok) throw new Error(verData.error || '通行密钥验证失败');

      showPasskeyStep2();
    } catch (err) {
      if (err?.name === 'NotAllowedError') showErr('已取消或验证超时');
      else showErr(err?.message || '通行密钥验证失败');
    } finally {
      setBusy(passkeyBtn, false, '使用通行密钥登录');
    }
  }

  // 提交第二步动态口令。
  async function submitPasskeyTotpStep2() {
    if (submittingTotp || !passkeyTotpInput) return;
    const code = passkeyTotpInput.value.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) return;
    submittingTotp = true;
    passkeyTotpInput.disabled = true;
    showErr('');
    try {
      const res = await fetch('/api/admin?action=login-totp-step2', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.restart) {
          showPasskeyStep1();
          showErr(data.error || '请重新验证通行密钥');
          return;
        }
        passkeyTotpInput.value = '';
        passkeyTotpInput.disabled = false;
        focusCode(passkeyTotpInput);
        showErr(data.error || '验证码不正确');
        return;
      }
      if (typeof window.GPAwayAdminLoadDashboard === 'function') {
        await window.GPAwayAdminLoadDashboard(true);
      } else {
        location.replace('/overview');
      }
    } catch {
      passkeyTotpInput.value = '';
      passkeyTotpInput.disabled = false;
      focusCode(passkeyTotpInput);
      showErr('网络异常，请重试');
    } finally {
      submittingTotp = false;
    }
  }

  passkeyBtn?.addEventListener('click', submitPasskeyLogin);
  passkeyTotpInput?.addEventListener('input', () => {
    const clean = passkeyTotpInput.value.replace(/\D/g, '').slice(0, 6);
    passkeyTotpInput.value = clean;
    if (clean.length === 6) submitPasskeyTotpStep2();
  });
  passkeyTotpForm?.addEventListener('submit', e => {
    e.preventDefault();
    submitPasskeyTotpStep2();
  });

  // Offline recovery flow (/recovery direct URL only)
  recoveryCodeForm?.addEventListener('submit', async e => {
    e.preventDefault();
    showErr('');
    setBusy(recoveryCodeBtn, true, '验证恢复码');
    try {
      const res = await fetch('/api/admin?action=recovery-verify-code', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: recoveryCodeInput.value.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '恢复码无效');
      showRecoveryStep('passkey');
    } catch (err) {
      showErr(err.message || '恢复码无效');
    } finally {
      setBusy(recoveryCodeBtn, false, '验证恢复码');
    }
  });

  recoveryPasskeyBtn?.addEventListener('click', async () => {
    showErr('');
    setBusy(recoveryPasskeyBtn, true, '绑定新通行密钥');
    try {
      const optRes = await fetch('/api/admin?action=recovery-passkey-options', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const optData = await optRes.json().catch(() => ({}));
      if (!optRes.ok || !optData.publicKey) throw new Error(optData.error || '无法发起通行密钥注册');

      const cred = await navigator.credentials.create({
        publicKey: prepareCreationOptions(optData.publicKey)
      });
      if (!cred) throw new Error('已取消绑定');

      const verRes = await fetch('/api/admin?action=recovery-passkey-verify', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challenge: optData.publicKey.challenge,
          credential: serializeAttestation(cred)
        })
      });
      const verData = await verRes.json().catch(() => ({}));
      if (!verRes.ok) throw new Error(verData.error || '绑定失败');

      const initRes = await fetch('/api/admin?action=recovery-totp-init', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.qrSvg) throw new Error(initData.error || '无法生成二维码');
      lastRecoverySecret = initData.secret || '';
      if (recoveryQrBox) recoveryQrBox.innerHTML = initData.qrSvg;
      if (recoverySecretText) recoverySecretText.textContent = lastRecoverySecret.replace(/(.{4})/g, '$1 ').trim();
      showRecoveryStep('totp');
    } catch (err) {
      if (err?.name === 'NotAllowedError') showErr('已取消或验证超时');
      else showErr(err.message || '绑定失败');
    } finally {
      setBusy(recoveryPasskeyBtn, false, '绑定新通行密钥');
    }
  });

  recoveryCopySecretBtn?.addEventListener('click', () => {
    if (!lastRecoverySecret) return;
    navigator.clipboard?.writeText(lastRecoverySecret).catch(() => {});
  });

  recoveryTotpInput?.addEventListener('input', () => {
    recoveryTotpInput.value = recoveryTotpInput.value.replace(/\D/g, '').slice(0, 6);
  });

  recoveryTotpForm?.addEventListener('submit', async e => {
    e.preventDefault();
    showErr('');
    setBusy(recoveryTotpBtn, true, '完成重置');
    try {
      const res = await fetch('/api/admin?action=recovery-complete', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: recoveryTotpInput.value.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '重置失败');
      lastRecoveryCodes = Array.isArray(data.recoveryCodes) ? data.recoveryCodes : [];
      renderRecoveryCodes(recoveryCodesList, lastRecoveryCodes);
      showRecoveryStep('codes');
    } catch (err) {
      showErr(err.message || '重置失败');
    } finally {
      setBusy(recoveryTotpBtn, false, '完成重置');
    }
  });

  recoveryCopyAllBtn?.addEventListener('click', () => {
    navigator.clipboard?.writeText(lastRecoveryCodes.join('\n')).catch(() => {});
  });
  recoveryDownloadBtn?.addEventListener('click', () => downloadCodesFile(lastRecoveryCodes));
  recoveryEnterBtn?.addEventListener('click', async () => {
    if (typeof window.GPAwayAdminLoadDashboard === 'function') {
      await window.GPAwayAdminLoadDashboard(true);
    } else {
      location.replace('/overview');
    }
  });

  window.GPAwayAdminSecurityAuth = initAuthView;
})();
