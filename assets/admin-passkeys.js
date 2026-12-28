(() => {
  const panel = document.getElementById('panel-passkeys');
  if (!panel) return;

  const listEl = document.getElementById('passkey-list');
  const statusEl = document.getElementById('passkey-status');
  const pagerEl = document.getElementById('passkey-pager');
  const prevBtn = document.getElementById('passkey-prev');
  const nextBtn = document.getElementById('passkey-next');
  const reloadBtn = document.getElementById('passkey-reload');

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

  // 转义HTML特殊字符。
  function esc(str) {
    return String(str ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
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
      const res = await fetch('/api/admin-authenticators?type=passkeys&offset=' + offset, {
        credentials: 'include',
        signal: AbortSignal.timeout(12000)
      });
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
      return;
    }
    if (!panel.hidden) ensureLoaded();
  }
  if (dashboard) {
    new MutationObserver(onVisibility).observe(dashboard, { attributes: true, attributeFilter: ['hidden'] });
  }
})();
