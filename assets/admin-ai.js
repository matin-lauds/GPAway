(() => {
  const panel = document.getElementById('panel-ai');
  if (!panel) return;

  const listView = document.getElementById('ai-list-view');
  const detailView = document.getElementById('ai-detail-view');
  const statusEl = document.getElementById('ai-status');
  const listEl = document.getElementById('ai-accounts-list');
  const recentLogsWrap = document.getElementById('ai-recent-logs-wrap');
  const searchInput = document.getElementById('ai-search-input');
  const reloadBtn = document.getElementById('ai-reload-btn');
  const backBtn = document.getElementById('btn-back-ai');
  const detailReloadBtn = document.getElementById('ai-detail-reload-btn');

  const detailHeading = document.getElementById('ai-detail-email-heading');
  const detailBadges = document.getElementById('ai-detail-badges');
  const detailInfoWrap = document.getElementById('ai-detail-info-wrap');
  const detailLogsEl = document.getElementById('ai-detail-logs');

  const modal = document.getElementById('ai-quota-dialog');
  const modalTitle = document.getElementById('ai-quota-dialog-title');
  const modalForm = document.getElementById('ai-quota-dialog-form');
  const modalLimitWrap = document.getElementById('ai-modal-limit-wrap');
  const modalLimitInput = document.getElementById('ai-modal-limit-input');
  const modalNoteInput = document.getElementById('ai-modal-note');
  const modalError = document.getElementById('ai-modal-error');
  const modalCancelBtn = document.getElementById('ai-modal-cancel');
  const modalSaveBtn = document.getElementById('ai-modal-save');
  const modalModeBtns = [...modal.querySelectorAll('[data-ai-modal-mode]')];
  const modalPresetBtns = [...modal.querySelectorAll('[data-ai-modal-preset]')];

  const toastEl = document.getElementById('ad-toast');
  let toastTimer = null;
  let searchTimer = null;
  let state = { totals: null, accounts: [], recentLogs: [] };
  let activeFilter = 'all';
  let queryText = '';
  let loadedAt = 0;
  let logsLoaded = false;
  let logsLoading = false;
  let dirtyOverview = false;
  let pending = false;
  let listSeq = 0;
  let detailSeq = 0;
  let currentUserId = null;
  let modalMode = 'default';
  let modalTarget = null;

  // 切换加载状态。
  function setLoading(flag) {
    window.GPAwayAdminSetPanelLoading?.(panel, Boolean(flag));
  }

  // 显示临时提示。
  function showToast(msg, isError = false) {
    if (!msg || !toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.toggle('is-error', Boolean(isError));
    toastEl.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2800);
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

  // 格式化用户标识。
  function fmtUid(id) {
    if (typeof window.GPAwayFormatUserId === 'function') return window.GPAwayFormatUserId(id);
    const hex = String(id || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
    if (hex.length < 8) return hex ? `UID-${hex}` : 'UID-—';
    return `UID-${hex.slice(0, 4)}-${hex.slice(-4)}`;
  }

  // 复制用户标识。
  function copyUid(uid) {
    const label = fmtUid(uid);
    if (typeof window.GPAwayCopyText === 'function') {
      window.GPAwayCopyText(label, `已复制 ${label}`);
      return;
    }
    navigator.clipboard?.writeText(label).then(() => showToast(`已复制 ${label}`)).catch(() => {});
  }

  // 格式化整数。
  function fmtInt(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    return Math.trunc(num).toLocaleString('zh-CN');
  }

  // 格式化响应延迟。
  function fmtLatency(ms) {
    const num = Number(ms);
    if (!Number.isFinite(num) || ms === null || ms === undefined) return '—';
    if (num >= 1000) return (num / 1000).toFixed(2) + ' s';
    return Math.round(num) + ' ms';
  }

  // 格式化费用。
  function fmtCost(cny) {
    const num = Number(cny);
    if (!Number.isFinite(num) || num <= 0) return '¥0.0000';
    return '¥' + num.toFixed(4);
  }

  // 同步地址栏路径。
  function syncPath(path, push = true) {
    if (location.pathname === path && !location.hash) return;
    if (push) history.pushState(null, '', path);
    else history.replaceState(null, '', path);
  }

  // 生成等级标签。
  function tierTagHtml(acc) {
    if (acc.subscriptionTier === 'pro') return '<span class="ad-pill-box ad-tier-pro">Pro</span>';
    if (acc.subscriptionTier === 'plus') return '<span class="ad-pill-box ad-tier-plus">Plus</span>';
    if (acc.hasPro) return '<span class="ad-pill-box ad-tier-pro">Pro</span>';
    return '<span class="ad-pill-box ad-pill-neutral">Free</span>';
  }

  // 显示默认额度。
  function defaultLimitLabel(acc) {
    return acc.tierDefaultLimit;
  }

  // 生成额度状态。
  function quotaStatusHtml(acc) {
    if (acc.unlimited) {
      return '<span class="ad-pill-box ad-pill-green"><span class="ad-dot ad-dot-green"></span>无限</span>';
    }
    if (acc.dailyLimit !== null) {
      const exhausted = acc.todayRemaining === 0;
      const cls = exhausted ? 'ad-pill-red' : 'ad-pill-amber';
      const dot = exhausted ? 'ad-dot-red' : 'ad-dot-amber';
      return `<span class="ad-pill-box ${cls}"><span class="ad-dot ${dot}"></span>${fmtInt(acc.dailyLimit)} Token</span>`;
    }
    if (acc.todayRemaining === 0) {
      return `<span class="ad-pill-box ad-pill-red"><span class="ad-dot ad-dot-red"></span>已用完</span>`;
    }
    return `<span class="ad-pill-box ad-pill-neutral">默认</span>`;
  }

  // 生成日志状态。
  function logStatusHtml(status, label) {
    if (status === 'ok') {
      return `<span class="ad-status ad-status-green"><span class="ad-dot ad-dot-green"></span>${esc(label || '成功')}</span>`;
    }
    if (status === 'filtered' || status === 'funds' || status === 'error') {
      return `<span class="ad-status ad-status-red"><span class="ad-dot ad-dot-red"></span>${esc(label || status)}</span>`;
    }
    return `<span class="ad-status ad-status-amber"><span class="ad-dot ad-dot-amber"></span>${esc(label || status)}</span>`;
  }

  // 更新模式按钮。
  function setModeButtons(mode, btns, wrapEl, inputEl) {
    btns.forEach(btn => {
      const val = btn.dataset.aiModalMode;
      const active = val === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    wrapEl.hidden = mode !== 'custom';
    if (mode === 'custom' && inputEl && !inputEl.value.trim()) inputEl.value = '30';
  }

  // 生成日志表格。
  function buildLogsTableHtml(logs, showEmail) {
    if (!logs || !logs.length) {
      return '<div class="ad-empty">暂无模型调用记录</div>';
    }
    return `
      <div class="ad-table-wrap">
        <table class="ad-table">
          <thead>
            <tr>
              <th>时间</th>
              ${showEmail ? '<th>账号 / 任务</th>' : ''}
              <th>提供商 / 模型</th>
              <th>Token / 费用</th>
              <th>状态 / 延迟</th>
            </tr>
          </thead>
          <tbody>
            ${logs.map(l => {
              const provLabel = l.provider === 'scnet' ? 'SCNet' : (l.provider === 'deepseek' ? 'DeepSeek' : String(l.provider || 'DeepSeek'));
              const modelName = l.modelLabel || l.model || '未知';
              const meta = [
                l.modelVersion && l.modelVersion !== modelName ? l.modelVersion : '',
                `思考${l.effortLabel || '关'}`,
                l.online ? '联网' : '',
                l.hasScan ? '原图' : '',
                l.hasAttachment ? '附件' : '',
                l.toolCalls?.length ? `工具×${l.toolCalls.length}` : '',
                l.fallbackFrom ? `回退自${l.fallbackFrom}` : ''
              ].filter(Boolean).join(' · ');
              const taskMap = { student_chat: '学生对话', admin_archive: '后台归档', kb_embedding: '向量索引' };
              const costSub = l.costUsd > 0 ? `$${l.costUsd.toFixed(5)} · ${fmtCost(l.costCny)}` : fmtCost(l.costCny);
              return `
                <tr>
                  <td style="white-space:nowrap;">${esc(l.createdAtFormatted || '—')}</td>
                  ${showEmail ? `<td><div class="ad-cell-primary">${esc(l.email || '—')}</div><div class="ad-cell-sub">${esc(taskMap[l.taskType] || l.taskType || '')}</div></td>` : ''}
                  <td>
                    <div class="ad-cell-primary">${esc(provLabel)} · ${esc(modelName)}</div>
                    <div class="ad-cell-sub">${esc(meta)}</div>
                  </td>
                  <td style="white-space:nowrap;">
                    <div class="ad-cell-primary">${fmtInt(l.totalTokens)}</div>
                    <div class="ad-cell-sub">入${fmtInt(l.promptTokens)} / 出${fmtInt(l.completionTokens)}${l.reasoningTokens ? ` / 推${fmtInt(l.reasoningTokens)}` : ''}${l.cacheHitTokens ? ` / 缓${fmtInt(l.cacheHitTokens)}` : ''}</div>
                    <div class="ad-cell-sub">${esc(costSub)}</div>
                  </td>
                  <td style="white-space:nowrap;">
                    <div>${logStatusHtml(l.status, l.statusLabel)}</div>
                    <div class="ad-cell-sub">${esc(fmtLatency(l.latencyMs))}</div>
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
  }

  // 加载近期日志。
  async function loadRecentLogs(force = false) {
    if (logsLoading) return;
    if (logsLoaded && !force) return;
    logsLoading = true;
    setLoading(true);
    try {
      const res = await fetch('/api/admin?action=ai-recent-logs&limit=50', {
        credentials: 'include',
        signal: AbortSignal.timeout(12000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '无法读取调用流水。');
      state.recentLogs = Array.isArray(data.recentLogs) ? data.recentLogs : [];
      logsLoaded = true;
      renderList();
    } catch (err) {
      recentLogsWrap.innerHTML = `<div class="ad-empty">${esc(err.message || '流水加载失败')}</div>`;
    } finally {
      logsLoading = false;
      setLoading(false);
    }
  }

  // 渲染列表。
  function renderList() {
    const showRecent = activeFilter === 'recent';
    listEl.hidden = showRecent;
    recentLogsWrap.hidden = !showRecent;

    if (showRecent) {
      if (!logsLoaded && !logsLoading) {
        loadRecentLogs(false);
        return;
      }
      if (logsLoading) return;
      const logs = (state.recentLogs || []).filter(l => {
        if (!queryText) return true;
        const hay = `${l.email || ''} ${fmtUid(l.userId)} ${l.modelLabel || ''} ${l.statusLabel || ''}`.toLowerCase();
        return hay.includes(queryText);
      });
      recentLogsWrap.innerHTML = buildLogsTableHtml(logs, true);
      return;
    }

    const list = (state.accounts || []).filter(acc => {
      if (activeFilter === 'used' && acc.totalCalls <= 0 && acc.todayUsed <= 0) return false;
      if (activeFilter === 'special' && !acc.unlimited && acc.dailyLimit === null) return false;
      if (queryText) {
        const hay = `${acc.email || ''} ${fmtUid(acc.userId)} ${acc.quotaNote || ''} ${acc.userId || ''}`.toLowerCase();
        if (!hay.includes(queryText)) return false;
      }
      return true;
    });

    if (!list.length) {
      listEl.innerHTML = '<div class="ad-empty">暂无匹配的账号记录</div>';
      return;
    }

    listEl.innerHTML = '';
    list.forEach(acc => {
      const item = document.createElement('div');
      item.className = 'ad-list-item';

      const noteChip = acc.quotaNote
        ? `<span class="ad-note-chip" title="${esc(acc.quotaNote)}">${esc(acc.quotaNote)}</span>`
        : '';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ad-list-row';
      btn.innerHTML = `
        <span class="ad-row-main ad-row-main-inline">
          <span class="ad-row-title">${esc(acc.email)}</span>${noteChip}
        </span>
        <span class="ad-row-right">${tierTagHtml(acc)}</span>`;
      btn.addEventListener('click', () => openUserDetail(acc.userId, true));
      item.appendChild(btn);

      const actionSlot = document.createElement('div');
      actionSlot.className = 'ad-list-del-slot';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'ad-btn ad-btn-sm';
      editBtn.textContent = '调整配额';
      editBtn.addEventListener('click', ev => {
        ev.stopPropagation();
        openQuotaModal(acc);
      });
      actionSlot.appendChild(editBtn);
      item.appendChild(actionSlot);

      listEl.appendChild(item);
    });
  }

  // 打开额度设置。
  function openQuotaModal(acc) {
    modalTarget = acc;
    const def = defaultLimitLabel(acc);
    modalTitle.textContent = '调整 AI 额度';
    modalMode = acc.quotaMode || 'default';
    modalLimitInput.value = acc.dailyLimit !== null ? String(acc.dailyLimit) : String(def);
    modalNoteInput.value = acc.quotaNote || '';
    modalError.textContent = '';
    setModeButtons(modalMode, modalModeBtns, modalLimitWrap, modalLimitInput);
    modal.showModal();
  }

  // 渲染详情摘要。
  function renderDetailSummary(acc) {
    detailHeading.textContent = acc.email;
    detailBadges.innerHTML = `${quotaStatusHtml(acc)} ${tierTagHtml(acc)}`;

    const uidLabel = fmtUid(acc.userId);
    const todayMeta = '本周期已用 '+fmtInt(acc.todayUsed)+' Token · '+(acc.unlimited?'无上限':'剩余 '+fmtInt(acc.todayRemaining)+' Token');
    const noteMeta = acc.quotaNote ? `<span>备注：<strong>${esc(acc.quotaNote)}</strong></span>` : '';
    const updatedMeta = acc.quotaUpdatedAtFormatted ? `<span>配额更新：<strong>${esc(acc.quotaUpdatedAtFormatted)}</strong></span>` : '';

    detailInfoWrap.innerHTML = `
      <div class="ad-stat-grid">
        <div class="ad-stat-card">
          <small>总调用次数</small>
          <strong>${fmtInt(acc.totalCalls)}</strong>
          <span class="ad-stat-sub">Flash ${fmtInt(acc.flashCalls)} · Pro ${fmtInt(acc.proCalls)}</span>
        </div>
        <div class="ad-stat-card">
          <small>累计 Token</small>
          <strong>${fmtInt(acc.totalTokens)}</strong>
          <span class="ad-stat-sub">入 ${fmtInt(acc.promptTokens)} · 出 ${fmtInt(acc.completionTokens)}</span>
        </div>
        <div class="ad-stat-card">
          <small>累计 AI 成本</small>
          <strong>${esc(fmtCost(acc.costCny))}</strong>
          <span class="ad-stat-sub">累计估算成本</span>
        </div>
        <div class="ad-stat-card">
          <small>最近调用</small>
          <strong>${esc(acc.lastCallAtFormatted || '暂未调用')}</strong>
          <span class="ad-stat-sub">异常 ${fmtInt(acc.errorCalls)} 次</span>
        </div>
      </div>
      <div class="ad-meta-strip">
        <span>编号：<button type="button" class="ad-uid-badge" data-copy-uid="${esc(acc.userId)}" title="点击复制编号">${esc(uidLabel)}</button></span>
        <span>${esc(todayMeta)}</span>
        ${updatedMeta}
        ${noteMeta}
      </div>`;

    const copyBtn = detailInfoWrap.querySelector('[data-copy-uid]');
    if (copyBtn) copyBtn.addEventListener('click', () => copyUid(acc.userId));
  }

  // 展示详情。
  function renderDetail(acc, logs) {
    renderDetailSummary(acc);
    detailLogsEl.innerHTML = buildLogsTableHtml(logs, false);
  }

  // 保存额度。
  async function saveQuota({ userId, mode, dailyLimit, resetToday, note }) {
    const body = { userId, mode, resetToday: Boolean(resetToday), note: String(note || '').trim() };
    if (mode === 'custom') {
      const parsed = Number(String(dailyLimit).trim());
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000000000 || !String(dailyLimit).trim()) {
        throw new Error('请输入 0 至 10 亿之间的整数 Token 额度。');
      }
      body.dailyLimit = parsed;
    }
    const res = await fetch('/api/admin?action=ai-set-quota', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '保存配额失败。');
    return data;
  }

  const limitsForm=document.getElementById('ai-token-limits');
  const saveLimits=limitsForm.querySelector('[type=submit]');
  const feedback=limitsForm.querySelector('output');
  const limitKeys=['free','plus','pro','monthly_free','monthly_plus','monthly_pro'];
  let editingLimits=false;
  const resetAll=limitsForm.querySelector('[data-reset-all]');
  // 二次确认后重置全员额度。
  resetAll.onclick=async()=>{
    if(resetAll.disabled)return;
    resetAll.disabled=true;
    try{
      const ok=await window.GPAwayAdminConfirm({title:'重置全员额度？',message:'所有账号的 24 小时和每月额度将立即恢复。套餐上限、个人设置和调用记录保持不变。',confirmText:'确认重置',danger:true});
      if(!ok)return;
      const res=await fetch('/api/admin?action=ai-reset-all',{
        method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({confirm:'reset-all-usage'}),signal:AbortSignal.timeout(15000)
      });
      if(!res.ok||!(await res.json()).ok)throw Error();
      showToast('全员额度已重置');
      await loadOverview(true);
    }catch{feedback.textContent='未能确认重置结果，请刷新核对'}
    finally{resetAll.disabled=false}
  };
  // 响应输入变化。
  limitsForm.oninput=()=>{editingLimits=true;feedback.textContent=''};
  // 处理表单提交。
  limitsForm.onsubmit=async event=>{
    event.preventDefault();
    if(saveLimits.disabled)return;
    saveLimits.disabled=true;
    feedback.textContent='保存中…';
    const body=Object.fromEntries([...new FormData(limitsForm)].map(([tier,v])=>[tier,Number(v)]));
    try{
      const res=await fetch('/api/admin?action=ai-token-limits',{
        method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(15000)
      });
      const result=await res.json();
      if(!res.ok||!result.ok)throw Error(result.error||'额度保存失败');
      editingLimits=false;
      feedback.textContent='两项使用限额已保存';
      await loadOverview(true);
    }catch(err){feedback.textContent=err.message}
    finally{saveLimits.disabled=false}
  };

  // 加载概览。
  async function loadOverview(force = false) {
    if (pending && !force) return;
    const seq = ++listSeq;
    pending = true;
    statusEl.textContent = '';
    setLoading(true);
    try {
      const res = await fetch('/api/admin?action=ai-overview', {
        credentials: 'include',
        signal: AbortSignal.timeout(15000)
      });
      if (res.status === 401) throw new Error('登录已失效，请重新登录。');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '无法读取 Matins 管理数据。');
      if (seq !== listSeq) return;
      if(!editingLimits && data.limits){
        for(const tier of limitKeys)limitsForm.elements[tier].value=data.limits[tier];
        saveLimits.disabled=false;
      }
      state.totals = data.totals || {};
      state.accounts = Array.isArray(data.accounts) ? data.accounts : [];
      if (data.logsLoaded && Array.isArray(data.recentLogs)) {
        state.recentLogs = data.recentLogs;
        logsLoaded = true;
      }
      loadedAt = Date.now();
      dirtyOverview = false;
      statusEl.textContent = '';
      renderList();
    } catch (err) {
      if (seq === listSeq) {
        statusEl.textContent = err.message || '读取失败，请重试。';
      }
    } finally {
      if (seq === listSeq) {
        pending = false;
        if (!logsLoading) setLoading(false);
      }
    }
  }

  // 打开用户详情。
  async function openUserDetail(userId, push = true) {
    const seq = ++detailSeq;
    currentUserId = userId;
    if (typeof window.GPAwayAdminSwitchTab === 'function') {
      window.GPAwayAdminSwitchTab('ai', false, false);
    } else {
      document.querySelectorAll('[data-dash-tab]').forEach(b => {
        if (b.dataset.dashTab === 'ai') b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      });
      document.querySelectorAll('[data-dash-panel]').forEach(p => { p.hidden = p.dataset.dashPanel !== 'ai'; });
    }
    listView.hidden = true;
    detailView.hidden = false;
    syncPath('/ai/' + encodeURIComponent(userId), push);
    setLoading(true);

    try {
      const res = await fetch('/api/admin?action=ai-user-detail&userId=' + encodeURIComponent(userId), {
        credentials: 'include',
        signal: AbortSignal.timeout(15000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.account) throw new Error(data.error || '无法读取账号 AI 详情。');
      if (seq !== detailSeq || currentUserId !== userId) return;
      renderDetail(data.account, data.logs || []);
    } catch (err) {
      if (seq === detailSeq && currentUserId === userId) {
        detailLogsEl.innerHTML = '<div class="ad-empty">读取失败</div>';
        showToast(err.message, true);
      }
    } finally {
      if (seq === detailSeq && currentUserId === userId) {
        setLoading(false);
      }
    }
  }

  panel.querySelectorAll('[data-filter-ai]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filterAi;
      panel.querySelectorAll('[data-filter-ai]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderList();
    });
  });

  searchInput.addEventListener('input', () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      queryText = searchInput.value.trim().toLowerCase();
      renderList();
    }, 120);
  });

  reloadBtn.addEventListener('click', () => {
    if (activeFilter === 'recent') loadRecentLogs(true);
    loadOverview(true);
  });

  backBtn.addEventListener('click', () => {
    currentUserId = null;
    detailView.hidden = true;
    listView.hidden = false;
    syncPath('/ai', true);
    if (dirtyOverview) loadOverview(true);
  });

  detailReloadBtn.addEventListener('click', () => {
    if (currentUserId) openUserDetail(currentUserId, false);
  });

  modalModeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      modalMode = btn.dataset.aiModalMode;
      modalError.textContent = '';
      setModeButtons(modalMode, modalModeBtns, modalLimitWrap, modalLimitInput);
    });
  });
  modalPresetBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      modalMode = 'custom';
      modalError.textContent = '';
      modalLimitInput.value = btn.dataset.aiModalPreset;
      setModeButtons(modalMode, modalModeBtns, modalLimitWrap, modalLimitInput);
    });
  });
  modalCancelBtn.addEventListener('click', () => modal.close());
  modal.addEventListener('click', ev => { if (ev.target === modal) modal.close(); });
  modalForm.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!modalTarget || modalSaveBtn.disabled) return;
    modalSaveBtn.disabled = true;
    modalError.textContent = '';
    const prev = modalSaveBtn.textContent;
    modalSaveBtn.textContent = '保存中…';
    try {
      await saveQuota({
        userId: modalTarget.userId,
        mode: modalMode,
        dailyLimit: modalLimitInput.value,
        resetToday: false,
        note: modalNoteInput.value
      });
      modal.close();
      showToast(`已更新 ${modalTarget.email} 的 AI 配额`);
      await loadOverview(true);
    } catch (err) {
      modalError.textContent = err.message;
    } finally {
      modalSaveBtn.disabled = false;
      modalSaveBtn.textContent = prev;
    }
  });

  // 确保数据已加载。
  function ensureLoaded() {
    if (!pending && (dirtyOverview || Date.now() - loadedAt > 60000)) return loadOverview(false);
  }

  window.GPAwayAdminAiLoad = ensureLoaded;
  window.GPAwayAdminAiOpenUser = openUserDetail;
  // 清除管理页缓存。
  window.GPAwayAdminAiInvalidate = () => {
    loadedAt = 0;
    dirtyOverview = true;
    logsLoaded = false;
  };

  const dashboard = document.getElementById('admin-dashboard-section');
  // 响应页面可见性变化。
  function onVisibility() {
    if (!dashboard || dashboard.hidden) {
      listSeq++;
      detailSeq++;
      pending = false;
      loadedAt = 0;
      logsLoaded = false;
      dirtyOverview = false;
      currentUserId = null;
      setLoading(false);
      state = { totals: null, accounts: [], recentLogs: [] };
      listEl.replaceChildren();
      recentLogsWrap.replaceChildren();
      detailView.hidden = true;
      listView.hidden = false;
      return;
    }
    if (!panel.hidden) ensureLoaded();
  }
  if (dashboard) {
    new MutationObserver(onVisibility).observe(dashboard, { attributes: true, attributeFilter: ['hidden'] });
  }
})();