(() => {
  const panel = document.getElementById('panel-passkeys');
  if (!panel) return;

  const listEl = document.getElementById('passkey-list');
  const statusEl = document.getElementById('passkey-status');
  const pagerEl = document.getElementById('passkey-pager');
  const prevBtn = document.getElementById('passkey-prev');
  const nextBtn = document.getElementById('passkey-next');
  const reloadBtn = document.getElementById('passkey-reload');

  const adminPkListEl = document.getElementById('admin-own-passkeys-list');
  const adminPkCountEl = document.getElementById('admin-own-passkeys-count');
  const adminAddPkBtn = document.getElementById('btn-admin-add-passkey');
  const addDialog = document.getElementById('admin-passkey-add-dialog');
  const addSteps = addDialog ? [...addDialog.querySelectorAll('[data-pk-add-step]')] : [];
  const addPanels = addDialog ? [...addDialog.querySelectorAll('[data-pk-add-panel]')] : [];
  const addVerifyBtn = document.getElementById('btn-pk-add-verify-existing');
  const addTotpForm = document.getElementById('pk-add-totp-form');
  const addTotpInput = document.getElementById('pk-add-totp-code');
  const addTotpBtn = document.getElementById('btn-pk-add-verify-totp');
  const addCreateBtn = document.getElementById('btn-pk-add-create-new');
  const addCancelBtn = document.getElementById('btn-pk-add-cancel');
  const addErrorEl = document.getElementById('pk-add-error');

  const detailDialog = document.getElementById('passkey-detail-dialog');
  const detailTitle = document.getElementById('passkey-detail-title');
  const detailStatus = document.getElementById('passkey-detail-status');
  const detailBody = document.getElementById('passkey-detail-body');
  const detailFootLeft = document.getElementById('passkey-detail-foot-left');
  const detailClose = document.getElementById('passkey-detail-close');

  const actionDialog = document.getElementById('passkey-action-dialog');
  const actionTitle = document.getElementById('passkey-action-title');
  const actionDesc = document.getElementById('passkey-action-desc');
  const actionForm = document.getElementById('passkey-action-form');
  const actionError = document.getElementById('passkey-action-error');
  const actionCancel = document.getElementById('passkey-action-cancel');

  const dateFmt = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
  let offset = 0;
  let loadedAt = 0;
  let pending = false;
  let reqSeq = 0;
  let activeChoice = null;

  // 切换加载状态。
  function setLoading(flag) {
    window.GPAwayAdminSetPanelLoading?.(panel, Boolean(flag));
  }

  const {esc, showToast} = window.GPAwayAdminUI;
  let pendingCreationOptions = null;
  let submittingAddTotp = false;

  // Base64URL 编解码与 WebAuthn 序列化工具。
  function b64uToBytes(str) {
    const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function bytesToB64u(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function prepareRequestOptions(pub) {
    return {
      ...pub,
      challenge: b64uToBytes(pub.challenge),
      allowCredentials: (pub.allowCredentials || []).map(c => ({ ...c, id: b64uToBytes(c.id) }))
    };
  }
  function prepareCreationOptions(pub) {
    return {
      ...pub,
      challenge: b64uToBytes(pub.challenge),
      user: { ...pub.user, id: b64uToBytes(pub.user.id) },
      excludeCredentials: (pub.excludeCredentials || []).map(c => ({ ...c, id: b64uToBytes(c.id) }))
    };
  }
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
  function formatTransports(list) {
    const map = { internal: '本机设备', hybrid: '跨设备同步', usb: 'USB 安全密钥', nfc: 'NFC', ble: '蓝牙' };
    const arr = Array.isArray(list) ? list : [];
    return arr.length ? arr.map(t => map[t] || t).join(' · ') : '通行密钥';
  }

  // 渲染管理员已绑定的通行密钥列表。
  function renderAdminPasskeys(items, maxPasskeys = 10) {
    if (adminPkCountEl) adminPkCountEl.textContent = `已绑定 ${items.length} / ${maxPasskeys}`;
    if (adminAddPkBtn) adminAddPkBtn.disabled = items.length >= maxPasskeys;
    if (!adminPkListEl) return;
    if (!items.length) {
      adminPkListEl.innerHTML = '<div class="ad-empty">暂无已绑定的管理员通行密钥。</div>';
      return;
    }
    adminPkListEl.innerHTML = items.map((pk, idx) => `
      <div class="ad-list-item">
        <div class="ad-list-row ad-list-row-static">
          <span class="ad-row-main">
            <span class="ad-row-title">管理员通行密钥 #${idx + 1}</span>
            <span class="ad-row-sub">
              <span>${esc(formatTransports(pk.transports))}</span>
              <span>绑定于 ${esc(pk.createdAtFormatted || fmtDate(pk.createdAt))}</span>
              <span>最近使用：${esc(pk.lastUsedAtFormatted || (pk.lastUsedAt ? fmtDate(pk.lastUsedAt) : '尚未使用'))}</span>
            </span>
          </span>
          <span class="ad-row-right"><span class="ad-pill-box ad-pill-green"><span class="ad-dot ad-dot-green"></span>已启用</span></span>
        </div>
      </div>`).join('');
  }

  async function loadAdminPasskeys() {
    if (!adminPkListEl) return;
    try {
      const res = await fetch('/api/admin?action=admin-passkeys-list', {
        credentials: 'include',
        signal: AbortSignal.timeout(12000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '无法读取管理员通行密钥。');
      renderAdminPasskeys(Array.isArray(data.passkeys) ? data.passkeys : [], data.maxPasskeys || 10);
    } catch (err) {
      adminPkListEl.innerHTML = `<div class="ad-empty">${esc(err.message || '管理员通行密钥读取失败')}</div>`;
    }
  }

  // 控制新增管理员通行密钥三步弹窗状态。
  function setAddStep(step, errMsg = '') {
    if (!addDialog) return;
    const order = ['passkey', 'totp', 'register'];
    const idx = order.indexOf(step);
    addSteps.forEach((el, i) => {
      el.classList.toggle('is-active', i === idx);
      el.classList.toggle('is-done', i < idx);
    });
    addPanels.forEach(p => { p.hidden = p.dataset.pkAddPanel !== step; });
    if (addErrorEl) addErrorEl.textContent = errMsg;
    if (step === 'passkey') {
      pendingCreationOptions = null;
      if (addTotpInput) addTotpInput.value = '';
    }
    if (step === 'totp' && addTotpInput) {
      submittingAddTotp = false;
      addTotpInput.value = '';
      addTotpInput.disabled = false;
      setTimeout(() => addTotpInput.focus(), 40);
    }
  }

  function openAddAdminPasskeyDialog() {
    if (!addDialog) return;
    if (!window.PublicKeyCredential) {
      showToast('当前浏览器不支持通行密钥。', true);
      return;
    }
    setAddStep('passkey', '');
    addDialog.showModal();
  }

  async function verifyExistingAdminPasskey() {
    if (!addVerifyBtn || addVerifyBtn.disabled) return;
    if (addErrorEl) addErrorEl.textContent = '';
    addVerifyBtn.disabled = true;
    const prevText = addVerifyBtn.textContent;
    addVerifyBtn.textContent = '验证中…';
    try {
      const optRes = await fetch('/api/admin?action=admin-passkey-add-auth-options', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const optData = await optRes.json().catch(() => ({}));
      if (!optRes.ok || !optData.publicKey) throw new Error(optData.error || '无法发起通行密钥验证。');

      const cred = await navigator.credentials.get({
        publicKey: prepareRequestOptions(optData.publicKey)
      });
      if (!cred) throw new Error('已取消通行密钥验证。');

      const verRes = await fetch('/api/admin?action=admin-passkey-add-auth-verify', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challenge: optData.publicKey.challenge,
          credential: serializeAssertion(cred)
        })
      });
      const verData = await verRes.json().catch(() => ({}));
      if (!verRes.ok) throw new Error(verData.error || '已有通行密钥验证失败。');

      setAddStep('totp', '');
    } catch (err) {
      if (addErrorEl) {
        addErrorEl.textContent = err?.name === 'NotAllowedError' ? '已取消或通行密钥验证超时，请重试。' : (err?.message || '验证失败。');
      }
    } finally {
      addVerifyBtn.disabled = false;
      addVerifyBtn.textContent = prevText;
    }
  }

  async function verifyAdminAddTotp() {
    if (submittingAddTotp || !addTotpInput) return;
    const code = addTotpInput.value.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      if (addErrorEl) addErrorEl.textContent = '请输入 6 位动态验证码。';
      return;
    }
    submittingAddTotp = true;
    addTotpInput.disabled = true;
    if (addTotpBtn) addTotpBtn.disabled = true;
    if (addErrorEl) addErrorEl.textContent = '';
    try {
      const res = await fetch('/api/admin?action=admin-passkey-add-totp-verify', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.restart) {
          setAddStep('passkey', data.error || '验证已过期，请重新验证已有通行密钥。');
          return;
        }
        addTotpInput.value = '';
        addTotpInput.disabled = false;
        addTotpInput.focus();
        if (addErrorEl) addErrorEl.textContent = data.error || '动态验证码不正确。';
        return;
      }
      if (!data.publicKey) throw new Error('无法获取新通行密钥注册参数。');
      pendingCreationOptions = data.publicKey;
      setAddStep('register', '');
    } catch (err) {
      addTotpInput.disabled = false;
      if (addErrorEl) addErrorEl.textContent = err?.message || '动态验证失败，请重试。';
    } finally {
      submittingAddTotp = false;
      if (addTotpBtn) addTotpBtn.disabled = false;
    }
  }

  async function createNewAdminPasskey() {
    if (!addCreateBtn || addCreateBtn.disabled) return;
    if (!pendingCreationOptions) {
      setAddStep('passkey', '注册会话已失效，请重新完成双重验证。');
      return;
    }
    if (addErrorEl) addErrorEl.textContent = '';
    addCreateBtn.disabled = true;
    const prevText = addCreateBtn.textContent;
    addCreateBtn.textContent = '绑定中…';
    try {
      const cred = await navigator.credentials.create({
        publicKey: prepareCreationOptions(pendingCreationOptions)
      });
      if (!cred) throw new Error('已取消添加新通行密钥。');

      const res = await fetch('/api/admin?action=admin-passkey-add-complete', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challenge: pendingCreationOptions.challenge,
          credential: serializeAttestation(cred)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          setAddStep('passkey', data.error || '授权已过期，请重新完成双重验证。');
          return;
        }
        throw new Error(data.error || '新通行密钥保存失败。');
      }
      pendingCreationOptions = null;
      addDialog.close();
      showToast('已添加新的管理员通行密钥');
      await loadAdminPasskeys();
    } catch (err) {
      if (addErrorEl) {
        if (err?.name === 'InvalidStateError') addErrorEl.textContent = '该设备上的通行密钥已绑定，请换用其他设备或安全密钥。';
        else if (err?.name === 'NotAllowedError') addErrorEl.textContent = '已取消或操作超时，请重试。';
        else addErrorEl.textContent = err?.message || '添加新通行密钥失败。';
      }
    } finally {
      addCreateBtn.disabled = false;
      addCreateBtn.textContent = prevText;
    }
  }

  // 格式化日期。
  function fmtDate(val) {
    if (!val || !Number.isFinite(Date.parse(val))) return '时间未记录';
    return dateFmt.format(new Date(val));
  }

  // 生成状态徽章。
  function statusPillHtml(enabled) {
    return enabled
      ? '<span class="ad-pill-box ad-pill-green"><span class="ad-dot ad-dot-green"></span>已开启</span>'
      : '<span class="ad-pill-box ad-pill-amber"><span class="ad-dot ad-dot-amber"></span>已关闭</span>';
  }

  // 打开操作确认框。
  function openActionDialog({ label, row, operation, passkey }) {
    activeChoice = { row, operation, passkey: passkey || null };
    actionTitle.textContent = label;
    actionDesc.textContent = operation === 'disable'
      ? `将关闭 ${row.email || '该账号'} 的通行密钥登录，已绑定的凭据仍保留。`
      : (passkey
        ? `将永久删除 ${row.email || '该账号'} 的这条通行密钥凭据，用户需重新绑定后方可再次使用。`
        : `将永久删除 ${row.email || '该账号'} 的全部通行密钥凭据。`);
    actionForm.reset();
    actionError.textContent = '';
    actionDialog.showModal();
  }

  // 打开详情对话框。
  function openDetailDialog(row) {
    detailTitle.textContent = row.email || '通行密钥详情';
    if (detailStatus) detailStatus.innerHTML = statusPillHtml(row.enabled);

    const items = Array.isArray(row.passkeys) ? row.passkeys : [];
    const cardsHtml = items.length
      ? items.map((pk, idx) => {
          const transports = Array.isArray(pk.transports) && pk.transports.length ? pk.transports.join(', ') : '未上报';
          const headLeft = items.length > 1
            ? statusPillHtml(pk.enabled)
            : `<span class="ad-cell-primary">通行密钥凭据 #${idx + 1}</span>`;
          return `
            <div class="pk-item-card">
              <div class="pk-item-head">
                ${headLeft}
                <span class="pk-item-actions">
                  ${pk.enabled ? `<button type="button" class="ad-btn ad-btn-sm" data-pk-op="disable" data-pk-id="${esc(pk.id)}">停用</button>` : ''}
                  <button type="button" class="ad-btn ad-btn-danger ad-btn-sm" data-pk-op="remove" data-pk-id="${esc(pk.id)}">删除</button>
                </span>
              </div>
              <div class="cost-kv-list">
                <div class="cost-kv-row"><span>绑定时间</span><span>${esc(fmtDate(pk.createdAt))}</span></div>
                <div class="cost-kv-row"><span>最近使用</span><span>${esc(pk.lastUsedAt ? fmtDate(pk.lastUsedAt) : '尚未使用')}</span></div>
                <div class="cost-kv-row"><span>传输方式</span><span>${esc(transports)}</span></div>
                <div class="cost-kv-row"><span>签名计数</span><span>${esc(String(pk.signCount ?? 0))}</span></div>
              </div>
            </div>`;
        }).join('')
      : '<div class="ad-empty">该账号暂无有效通行密钥。</div>';

    detailBody.innerHTML = cardsHtml;
    if (detailFootLeft) {
      detailFootLeft.innerHTML = (items.length > 1 && row.enabled)
        ? '<button type="button" class="ad-modal-btn ad-modal-btn-danger" data-pk-op="disable-all">关闭全部通行密钥</button>'
        : '';
      const disableAllBtn = detailFootLeft.querySelector('[data-pk-op="disable-all"]');
      if (disableAllBtn) {
        disableAllBtn.addEventListener('click', () => {
          openActionDialog({ label: '关闭通行密钥登录', row, operation: 'disable', passkey: null });
        });
      }
    }

    detailBody.querySelectorAll('[data-pk-op]').forEach(btn => {
      btn.addEventListener('click', () => {
        const op = btn.dataset.pkOp;
        const pk = items.find(i => i.id === btn.dataset.pkId) || null;
        openActionDialog({
          label: op === 'remove' ? '删除通行密钥' : '关闭通行密钥',
          row,
          operation: op,
          passkey: pk
        });
      });
    });

    detailDialog.showModal();
  }

  // 渲染当前视图。
  function render(rows) {
    listEl.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'ad-empty';
      empty.textContent = '暂无已绑定通行密钥的账号。';
      listEl.append(empty);
      return;
    }
    for (const row of rows) {
      const item = document.createElement('div');
      item.className = 'ad-list-item';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ad-list-row';
      btn.innerHTML = `
        <span class="ad-row-main">
          <span class="ad-row-title">${esc(row.email || '未知账号')}</span>
        </span>
        <span class="ad-row-right">${statusPillHtml(row.enabled)}</span>`;
      btn.addEventListener('click', () => openDetailDialog(row));
      item.append(btn);
      listEl.append(item);
    }
  }

  // 加载当前数据。
  async function load(force = false) {
    if (pending && !force) return;
    const seq = ++reqSeq;
    pending = true;
    statusEl.textContent = '';
    setLoading(true);
    if (reloadBtn) reloadBtn.disabled = true;
    if (prevBtn) prevBtn.disabled = true;
    if (nextBtn) nextBtn.disabled = true;
    try {
      const [res] = await Promise.all([
        fetch('/api/admin-authenticators?type=passkeys&offset=' + offset, {
          credentials: 'include',
          signal: AbortSignal.timeout(12000)
        }),
        loadAdminPasskeys()
      ]);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '无法读取通行密钥列表。');
      if (seq !== reqSeq) return;
      const rows = Array.isArray(data.rows) ? data.rows : [];
      render(rows);
      loadedAt = Date.now();
      const showPager = offset > 0 || Boolean(data.hasMore);
      if (pagerEl) pagerEl.hidden = !showPager;
      if (prevBtn) {
        prevBtn.disabled = offset === 0;
        prevBtn.hidden = !showPager;
      }
      if (nextBtn) {
        nextBtn.disabled = !data.hasMore;
        nextBtn.hidden = !showPager;
      }
      statusEl.textContent = '';
    } catch (err) {
      if (seq === reqSeq) statusEl.textContent = err.message || '读取失败，请重试。';
    } finally {
      if (seq === reqSeq) {
        pending = false;
        setLoading(false);
        if (reloadBtn) reloadBtn.disabled = false;
      }
    }
  }

  if (prevBtn) prevBtn.addEventListener('click', () => { offset = Math.max(0, offset - 50); load(true); });
  if (nextBtn) nextBtn.addEventListener('click', () => { offset += 50; load(true); });
  if (reloadBtn) reloadBtn.addEventListener('click', () => load(true));
  if (adminAddPkBtn) adminAddPkBtn.addEventListener('click', openAddAdminPasskeyDialog);
  if (addVerifyBtn) addVerifyBtn.addEventListener('click', verifyExistingAdminPasskey);
  if (addTotpInput) {
    addTotpInput.addEventListener('input', () => {
      const clean = addTotpInput.value.replace(/\D/g, '').slice(0, 6);
      addTotpInput.value = clean;
      if (clean.length === 6) verifyAdminAddTotp();
    });
  }
  if (addTotpForm) {
    addTotpForm.addEventListener('submit', ev => {
      ev.preventDefault();
      verifyAdminAddTotp();
    });
  }
  if (addCreateBtn) addCreateBtn.addEventListener('click', createNewAdminPasskey);
  if (addCancelBtn && addDialog) addCancelBtn.addEventListener('click', () => addDialog.close());
  if (addDialog) {
    addDialog.addEventListener('click', ev => { if (ev.target === addDialog) addDialog.close(); });
    addDialog.addEventListener('close', () => { pendingCreationOptions = null; if (addErrorEl) addErrorEl.textContent = ''; });
  }
  detailClose.addEventListener('click', () => detailDialog.close());
  detailDialog.addEventListener('click', ev => { if (ev.target === detailDialog) detailDialog.close(); });
  actionCancel.addEventListener('click', () => actionDialog.close());
  actionDialog.addEventListener('click', ev => { if (ev.target === actionDialog) actionDialog.close(); });
  actionDialog.addEventListener('close', () => { actionError.textContent = ''; });

  actionForm.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!activeChoice) return;
    const submit = actionForm.querySelector('button[type=submit]');
    if (submit.disabled) return;
    const reason = String(actionForm.elements.reason.value || '').trim();
    if (reason.length < 3 || reason.length > 240) {
      actionError.textContent = '请填写 3 至 240 字的操作原因。';
      return;
    }
    submit.disabled = true;
    actionError.textContent = '';
    try {
      const res = await fetch('/api/admin-authenticators', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          target: 'passkey',
          userId: activeChoice.row.user_id,
          operation: activeChoice.operation,
          id: activeChoice.passkey?.id || null,
          reason
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '操作失败。');
      actionDialog.close();
      detailDialog.close();
      await load(true);
      if (!statusEl.textContent) statusEl.textContent = '操作已完成并记录审计日志。';
    } catch (err) {
      actionError.textContent = err.message || '操作失败，请重试。';
    } finally {
      submit.disabled = false;
    }
  });

  // 确保数据已加载。
  function ensureLoaded() {
    if (!pending && Date.now() - loadedAt > 30000) return load(false);
  }

  window.GPAwayAdminPasskeysLoad = ensureLoaded;

  const dashboard = document.getElementById('admin-dashboard-section');
  // 响应页面可见性变化。
  function onVisibility() {
    if (!dashboard || dashboard.hidden) {
      reqSeq++;
      pending = false;
      loadedAt = 0;
      setLoading(false);
      listEl.replaceChildren();
      if (adminPkListEl) adminPkListEl.replaceChildren();
      return;
    }
    if (!panel.hidden) ensureLoaded();
  }
  if (dashboard) {
    new MutationObserver(onVisibility).observe(dashboard, { attributes: true, attributeFilter: ['hidden'] });
  }
})();
