(() => {
  const panel = document.getElementById('panel-members');
  if (!panel) return;

  const statusEl = document.getElementById('members-status');
  const noticeEl = document.getElementById('members-migration-notice');
  const listEl = document.getElementById('members-list');
  const searchInput = document.getElementById('members-search-input');
  const reloadBtn = document.getElementById('members-reload-btn');

  const detailDialog = document.getElementById('member-detail-dialog');
  const detailTitle = document.getElementById('member-detail-title');
  const detailTier = document.getElementById('member-detail-tier');
  const detailBody = document.getElementById('member-detail-body');
  const detailCloseBtn = document.getElementById('member-detail-close');
  const detailEditBtn = document.getElementById('member-detail-edit');

  const modal = document.getElementById('member-plan-dialog');
  const modalTitle = document.getElementById('member-plan-dialog-title');
  const modalForm = document.getElementById('member-plan-dialog-form');
  const modalDurationWrap = document.getElementById('member-duration-wrap');
  const modalCustomWrap = document.getElementById('member-custom-date-wrap');
  const modalDateInput = document.getElementById('member-custom-date-input');
  const modalNoteInput = document.getElementById('member-note-input');
  const modalError = document.getElementById('member-modal-error');
  const modalCancelBtn = document.getElementById('member-modal-cancel');
  const modalSaveBtn = document.getElementById('member-modal-save');
  const tierBtns = [...modal.querySelectorAll('[data-member-tier]')];
  const durationBtns = [...modal.querySelectorAll('[data-member-duration]')];

  const {esc, showToast} = window.GPAwayAdminUI;
  const fmtUid = window.GPAwayFormatUserId;
  let searchTimer = null;
  let state = { totals: null, members: [], migrationPending: false };
  let activeFilter = 'all';
  let queryText = '';
  let loadedAt = 0;
  let pending = false;
  let listSeq = 0;
  let modalTarget = null;
  let detailTarget = null;
  let selectedTier = 'free';
  let selectedDuration = '30d';

  // 切换加载状态。
  function setLoading(flag) {
    window.GPAwayAdminSetPanelLoading?.(panel, Boolean(flag));
  }

  // 生成会员等级徽章。
  function tierBadgeHtml(tier) {
    if (tier === 'pro') return '<span class="ad-pill-box ad-tier-pro">Pro</span>';
    if (tier === 'plus') return '<span class="ad-pill-box ad-tier-plus">Plus</span>';
    return '<span class="ad-pill-box ad-pill-neutral">Free</span>';
  }

  // 打开详情对话框。
  function openDetailDialog(m) {
    if (!detailDialog) {
      openPlanModal(m);
      return;
    }
    detailTarget = m;
    const expiryText = m.tier === 'free'
      ? '长期有效（免费计划）'
      : (m.isPermanent ? '永久有效' : (m.expiresAtFormatted || '—'));
    const waitlistText = m.waitlistStatus === 'waiting'
      ? `正在等候 ${m.waitlistTier === 'pro' ? 'Pro' : 'Plus'}`
      : '无';
    const budgetText = m.monthlyBudgetCny
      ? `¥${Number(m.monthlySpentCny || 0).toFixed(2)} / ¥${m.monthlyBudgetCny}`
      : `¥${Number(m.monthlySpentCny || 0).toFixed(4)}（无固定预算）`;

    detailTitle.textContent = m.email || '会员详情';
    if (detailTier) detailTier.innerHTML = tierBadgeHtml(m.tier);
    detailBody.innerHTML = `
      <div class="cost-kv-list">
        <div class="cost-kv-row"><span>当前套餐</span><span>${tierBadgeHtml(m.tier)}</span></div>
        <div class="cost-kv-row"><span>有效期</span><span>${esc(expiryText)}</span></div>
        <div class="cost-kv-row"><span>本月 AI 消耗 / 预算</span><span>${esc(budgetText)}</span></div>
        <div class="cost-kv-row"><span>升级等候名单</span><span>${esc(waitlistText)}</span></div>
        <div class="cost-kv-row"><span>管理员备注</span><span ${m.note ? 'data-i18n-skip' : ''}>${esc(m.note || '无')}</span></div>
      </div>`;
    detailDialog.showModal();
  }

  // 渲染列表。
  function renderList() {
    if (noticeEl) {
      noticeEl.hidden = !state.migrationPending;
    }

    const list = (state.members || []).filter(m => {
      if (activeFilter === 'paid' && !['plus', 'pro'].includes(m.tier)) return false;
      if (activeFilter === 'waitlist' && m.waitlistStatus !== 'waiting') return false;
      if (activeFilter === 'free' && m.tier !== 'free') return false;
      if (queryText) {
        const hay = `${m.email || ''} ${fmtUid(m.userId)} ${m.note || ''} ${m.userId || ''}`.toLowerCase();
        if (!hay.includes(queryText)) return false;
      }
      return true;
    });

    if (!list.length) {
      listEl.innerHTML = '<div class="ad-empty">暂无匹配的账号记录</div>';
      return;
    }

    listEl.innerHTML = '';
    list.forEach(m => {
      const item = document.createElement('div');
      item.className = 'ad-list-item';

      const noteChip = m.note
        ? `<span class="ad-note-chip" title="${esc(m.note)}">${esc(m.note)}</span>`
        : '';

      const rowBtn = document.createElement('button');
      rowBtn.type = 'button';
      rowBtn.className = 'ad-list-row';
      rowBtn.innerHTML = `
        <span class="ad-row-main ad-row-main-inline">
          <span class="ad-row-title">${esc(m.email)}</span>${noteChip}
        </span>
        <span class="ad-row-right">${tierBadgeHtml(m.tier)}</span>`;
      rowBtn.addEventListener('click', () => openDetailDialog(m));
      item.appendChild(rowBtn);

      const actionSlot = document.createElement('div');
      actionSlot.className = 'ad-list-del-slot';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'ad-btn ad-btn-sm';
      editBtn.textContent = '调整套餐';
      editBtn.addEventListener('click', ev => {
        ev.stopPropagation();
        openPlanModal(m);
      });
      actionSlot.appendChild(editBtn);
      item.appendChild(actionSlot);

      listEl.appendChild(item);
    });
  }

  // 同步弹窗控件。
  function syncModalControls() {
    tierBtns.forEach(btn => {
      const active = btn.dataset.memberTier === selectedTier;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    const isPaid = selectedTier !== 'free';
    modalDurationWrap.hidden = !isPaid;
    durationBtns.forEach(btn => {
      const active = btn.dataset.memberDuration === selectedDuration;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    modalCustomWrap.hidden = !isPaid || selectedDuration !== 'custom_date';
    if (!modalCustomWrap.hidden && !modalDateInput.value) {
      const d = new Date(Date.now() + 90 * 86400_000);
      modalDateInput.value = d.toISOString().slice(0, 10);
    }
  }

  // 打开套餐弹窗。
  function openPlanModal(member) {
    modalTarget = member;
    modalTitle.textContent = '调整会员套餐';
    selectedTier = ['plus', 'pro'].includes(member.tier) ? member.tier : 'free';
    if (member.isPermanent) selectedDuration = 'permanent';
    else selectedDuration = '30d';
    modalDateInput.value = '';
    modalNoteInput.value = member.note || '';
    modalError.textContent = '';
    syncModalControls();
    modal.showModal();
  }

  // 加载概览。
  async function loadOverview(force = false) {
    if (pending && !force) return;
    const seq = ++listSeq;
    pending = true;
    statusEl.textContent = '';
    setLoading(true);
    try {
      const res = await fetch('/api/admin?action=members-overview', {
        credentials: 'include',
        signal: AbortSignal.timeout(15000)
      });
      if (res.status === 401) throw new Error('登录已失效，请重新登录。');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '无法读取会员数据。');
      if (seq !== listSeq) return;
      state = {
        totals: data.totals || {},
        members: Array.isArray(data.members) ? data.members : [],
        migrationPending: data.migrationPending === true
      };
      loadedAt = Date.now();
      statusEl.textContent = '';
      renderList();
    } catch (err) {
      if (seq === listSeq) {
        statusEl.textContent = err.message || '读取失败，请重试。';
      }
    } finally {
      if (seq === listSeq) {
        pending = false;
        setLoading(false);
      }
    }
  }

  panel.querySelectorAll('[data-filter-members]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filterMembers;
      panel.querySelectorAll('[data-filter-members]').forEach(b => b.classList.toggle('is-active', b === btn));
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

  reloadBtn.addEventListener('click', () => loadOverview(true));

  if (detailCloseBtn && detailDialog) {
    detailCloseBtn.addEventListener('click', () => detailDialog.close());
    detailDialog.addEventListener('click', ev => { if (ev.target === detailDialog) detailDialog.close(); });
  }
  if (detailEditBtn && detailDialog) {
    detailEditBtn.addEventListener('click', () => {
      const target = detailTarget;
      detailDialog.close();
      if (target) openPlanModal(target);
    });
  }

  tierBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      selectedTier = btn.dataset.memberTier;
      modalError.textContent = '';
      syncModalControls();
    });
  });

  durationBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      selectedDuration = btn.dataset.memberDuration;
      modalError.textContent = '';
      syncModalControls();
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
      const payload = {
        userId: modalTarget.userId,
        tier: selectedTier,
        durationMode: selectedTier === 'free' ? '30d' : selectedDuration,
        note: modalNoteInput.value.trim()
      };
      if (selectedTier !== 'free' && selectedDuration === 'custom_date') {
        if (!modalDateInput.value) throw new Error('请选择到期日期。');
        payload.expiresAt = modalDateInput.value;
      }
      const res = await fetch('/api/admin?action=members-set-plan', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '保存套餐失败。');
      modal.close();
      const tierName = selectedTier === 'pro' ? 'Pro' : (selectedTier === 'plus' ? 'Plus' : '免费计划');
      showToast(`已将 ${modalTarget.email} 调整为 ${tierName}`);
      window.GPAwayAdminAiInvalidate?.();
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
    if (!pending && Date.now() - loadedAt > 60000) return loadOverview(false);
  }

  window.GPAwayAdminMembersLoad = ensureLoaded;

  const dashboard = document.getElementById('admin-dashboard-section');
  // 响应页面可见性变化。
  function onVisibility() {
    if (!dashboard || dashboard.hidden) {
      listSeq++;
      pending = false;
      loadedAt = 0;
      setLoading(false);
      state = { totals: null, members: [], migrationPending: false };
      listEl.replaceChildren();
      return;
    }
    if (!panel.hidden) ensureLoaded();
  }
  if (dashboard) {
    new MutationObserver(onVisibility).observe(dashboard, { attributes: true, attributeFilter: ['hidden'] });
  }
})();
