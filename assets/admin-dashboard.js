(() => {
  const panel = document.getElementById('panel-overview');
  if (!panel) return;

  const bodyEl = document.getElementById('cost-dashboard-body');
  const statusEl = document.getElementById('cost-dash-status');
  const refreshBtn = document.getElementById('cost-dash-refresh');

  let loadedAt = 0;
  let pending = false;
  let reqSeq = 0;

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

  // 格式化整数。
  function fmtInt(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    return Math.trunc(num).toLocaleString('zh-CN');
  }

  // 格式化人民币金额。
  function fmtCny(nanoOrCny, isNano = false) {
    const raw = Number(nanoOrCny);
    if (!Number.isFinite(raw)) return '¥0.0000';
    const val = isNano ? raw / 1_000_000_000 : raw;
    if (val === 0) return '¥0.0000';
    if (Math.abs(val) < 0.01) return '¥' + val.toFixed(4);
    return '¥' + val.toFixed(2);
  }

  // 格式化字节数。
  function fmtBytes(bytes) {
    const num = Number(bytes);
    if (!Number.isFinite(num) || num <= 0) return '0 B';
    if (num >= 1024 ** 3) return (num / 1024 ** 3).toFixed(2) + ' GB';
    if (num >= 1024 ** 2) return (num / 1024 ** 2).toFixed(2) + ' MB';
    if (num >= 1024) return (num / 1024).toFixed(1) + ' KB';
    return Math.round(num) + ' B';
  }

  // 格式化比例。
  function fmtPct(used, limit) {
    const u = Number(used);
    const l = Number(limit);
    if (!Number.isFinite(u) || !Number.isFinite(l) || l <= 0) return 0;
    return Math.max(0, Math.min(100, (u / l) * 100));
  }

  // 生成百分比文本。
  function fmtPctText(pct) {
    if (pct === 0) return '0%';
    if (pct < 1) return pct.toFixed(2) + '%';
    if (pct < 10) return pct.toFixed(1) + '%';
    return Math.round(pct) + '%';
  }

  // 生成进度条。
  function barHtml(used, limit, tone = '') {
    const pct = fmtPct(used, limit);
    let cls = tone;
    if (!cls) {
      cls = pct >= 85 ? 'is-danger' : (pct >= 65 ? 'is-warn' : '');
    }
    const width = pct > 0 && pct < 1.5 ? 1.5 : pct;
    return `<div class="cost-bar-track" aria-label="占比 ${pct.toFixed(1)}%"><div class="cost-bar-fill ${cls}" style="width:${width.toFixed(2)}%"></div></div>`;
  }

  // 生成环形指标卡。
  function ringCardHtml({ title, used, limit, valueText, subText }) {
    const pct = fmtPct(used, limit);
    const visualPct = pct > 0 ? Math.max(pct, 2.5) : 0;
    const radius = 35;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference * (1 - visualPct / 100);
    const tone = pct >= 85 ? 'is-danger' : (pct >= 65 ? 'is-warn' : '');
    return `
      <div class="cost-ring-card">
        <div class="cost-ring-wrap" aria-label="${esc(title)} 占比 ${pct.toFixed(2)}%">
          <svg class="cost-ring-svg" viewBox="0 0 88 88" aria-hidden="true">
            <circle class="cost-ring-track" cx="44" cy="44" r="${radius}" />
            <circle class="cost-ring-arc ${tone}" cx="44" cy="44" r="${radius}"
              stroke-dasharray="${circumference.toFixed(2)}"
              stroke-dashoffset="${offset.toFixed(2)}"
              transform="rotate(-90 44 44)" />
          </svg>
          <span class="cost-ring-pct">${fmtPctText(pct)}</span>
        </div>
        <div class="cost-ring-title">${esc(title)}</div>
        <div class="cost-ring-meta">${valueText}${subText ? `<br>${esc(subText)}` : ''}</div>
      </div>`;
  }

  // 格式化时间。
  function fmtTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '—';
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: 'Asia/Shanghai'
    }).format(d);
  }

  // 获取模型展示名。
  function modelDisplayName(id) {
    if (id === 'deepseek-v4-pro') return 'DeepSeek V4 Pro';
    if (id === 'deepseek-flash' || id === 'deepseek-v4-flash') return 'DeepSeek V4.1 Flash';
    return id || '未知模型';
  }

  // 渲染Matins用量卡。
  function renderAiCard(ai) {
    const total = ai?.total || {};
    const month = ai?.month || {};
    const today = ai?.today || {};
    const bal = ai?.balance || {};
    const scnet = ai?.scnet || {};
    const byModel = Array.isArray(ai?.by_model) ? ai.by_model : [];
    const byTask = Array.isArray(ai?.by_task_type) ? ai.by_task_type : [];

    // SCNet cumulative budget progress (stage cap, NOT monthly reset)
    const scLimit = Number(scnet.budgetLimit || 100);
    const scSpent = Number(scnet.spentUsd || 0);
    const scReserved = Number(scnet.reservedUsd || 0);
    const scTotalUsed = scSpent + scReserved;
    const scCurrency = scnet.budgetCurrency || 'USD';
    const scHasLiveData = Boolean(scnet.configured && (scnet.available || scTotalUsed > 0));
    const scPct = scLimit > 0 ? fmtPct(scTotalUsed, scLimit) : 0;

    // DeepSeek official balance
    const totalCostCny = Number(total.cost_nano_cny || 0) / 1_000_000_000;
    const totalCostUsd = Number(total.cost_usd_micros || 0) / 1_000_000;
    let balanceNum = 0;
    let balanceAvailable = false;
    let balanceText = '';
    let balanceSub = '';
    let balDotCls = 'ad-dot-green';
    if (bal.configured && bal.available && Array.isArray(bal.balances) && bal.balances.length) {
      const cny = bal.balances.find(b => b.currency === 'CNY') || bal.balances[0];
      const prefix = cny.currency === 'USD' ? '$' : '¥';
      balanceNum = Math.max(0, Number(cny.total || 0));
      balanceAvailable = true;
      balanceText = `${prefix}${balanceNum.toFixed(2)}`;
      balanceSub = `充值 ${prefix}${Number(cny.toppedUp || 0).toFixed(2)} · 赠金 ${prefix}${Number(cny.granted || 0).toFixed(2)}`;
      balDotCls = balanceNum < 1 ? 'ad-dot-red' : (balanceNum < 5 ? 'ad-dot-amber' : 'ad-dot-green');
    }

    // Strict 2-column symmetric metric row (hide unavailable providers cleanly)
    let firstMetricHtml = '';
    if (balanceAvailable) {
      firstMetricHtml = `
          <div class="cost-metric">
            <small><span class="ad-dot ${balDotCls}"></span>DeepSeek 账户余额</small>
            <strong class="cost-value">${esc(balanceText)}</strong>
            <span class="cost-sub">${esc(balanceSub)}</span>
          </div>`;
    } else if (scHasLiveData) {
      const scDotCls = scnet.voucherStatus === 'exhausted' || scnet.voucherStatus === 'expired' || scPct >= 85
        ? 'ad-dot-red' : (scPct >= 65 ? 'ad-dot-amber' : 'ad-dot-green');
      firstMetricHtml = `
          <div class="cost-metric">
            <small><span class="ad-dot ${scDotCls}"></span>SCNet 累计消费</small>
            <strong class="cost-value">$${scTotalUsed.toFixed(4)}</strong>
            <span class="cost-sub">上限 $${scLimit.toFixed(0)} ${esc(scCurrency)}</span>
          </div>`;
    } else {
      firstMetricHtml = `
          <div class="cost-metric">
            <small>累计调用次数</small>
            <strong class="cost-value">${fmtInt(total.calls)}</strong>
            <span class="cost-sub">今日 ${fmtInt(today.calls)} 次</span>
          </div>`;
    }

    const scVoucherSuffix = scnet.voucherStatus === 'active'
      ? ' · 代金券有效'
      : (scnet.voucherStatus === 'exhausted' || scnet.voucherStatus === 'expired')
        ? ' · 已暂停'
        : '';

    const scnetBarBlock = scHasLiveData
      ? `<div class="cost-quota-item">
           <div class="cost-quota-label">
             <span>SCNet 累计预算${scVoucherSuffix}</span>
             <span class="cost-quota-right"><strong>$${scTotalUsed.toFixed(4)} / $${scLimit.toFixed(0)} ${esc(scCurrency)}</strong><span class="cost-pct">${fmtPctText(scPct)}</span></span>
           </div>
           ${barHtml(scTotalUsed, scLimit || 1, scPct >= 85 ? 'is-danger' : (scPct >= 65 ? 'is-warn' : 'is-blue'))}
         </div>`
      : '';

    const totalPool = balanceAvailable ? (balanceNum + totalCostCny) : 0;
    const balancePct = totalPool > 0 ? fmtPct(balanceNum, totalPool) : 0;
    const balanceTone = balanceAvailable
      ? (balanceNum < 1 ? 'is-danger' : (balanceNum < 5 ? 'is-warn' : ''))
      : 'is-muted';

    const balanceBarBlock = balanceAvailable
      ? `<div class="cost-quota-item">
           <div class="cost-quota-label">
             <span>DeepSeek 余额余量</span>
             <span class="cost-quota-right"><strong>${esc(balanceText)}</strong><span class="cost-pct">${fmtPctText(balancePct)}</span></span>
           </div>
           ${barHtml(balanceNum, totalPool, balanceTone)}
         </div>`
      : '';

    const totalModelCost = byModel.reduce((sum, m) => sum + Math.max(0, Number(m.cost_nano_cny || 0)), 0);
    const modelBars = byModel.length
      ? byModel.map(m => {
          const mCost = Math.max(0, Number(m.cost_nano_cny || 0));
          const mPct = totalModelCost > 0 ? fmtPct(mCost, totalModelCost) : 0;
          const tone = String(m.model || '').includes('pro') ? 'is-warn' : (m.provider === 'scnet' ? 'is-blue' : '');
          const provLabel = m.provider === 'scnet' ? 'SCNet · ' : (m.provider === 'deepseek' ? 'DeepSeek · ' : (m.provider ? `${m.provider} · ` : ''));
          return `<div class="cost-quota-item">
            <div class="cost-quota-label">
              <span>${esc(provLabel + modelDisplayName(m.model))}</span>
              <span class="cost-quota-right"><span>${fmtInt(m.calls)} 次 · ${fmtCny(mCost, true)}</span><span class="cost-pct">${fmtPctText(mPct)}</span></span>
            </div>
            ${barHtml(mCost, totalModelCost || 1, tone)}
          </div>`;
        }).join('')
      : '';

    const taskLabelMap = { student_chat: '学生聊天', admin_archive: '管理员归档', kb_embedding: '知识库索引', admin_test: '连通测试' };
    const taskRow = byTask.length
      ? `<div class="cost-kv-row"><span>用途费用分布</span><span>${byTask.map(t => `${esc(taskLabelMap[t.task_type] || t.task_type)} ${fmtCny(t.cost_nano_cny, true)}`).join(' · ')}</span></div>`
      : '';
    const quotaListHtml = (scnetBarBlock || balanceBarBlock || modelBars)
      ? `<div class="cost-quota-list">${scnetBarBlock}${balanceBarBlock}${modelBars}</div>`
      : '';
    const costSubLine = totalCostUsd > 0
      ? `折合 $${totalCostUsd.toFixed(4)} · 本月 ${fmtCny(month.cost_nano_cny, true)} · 今日 ${fmtCny(today.cost_nano_cny, true)}`
      : `本月 ${fmtCny(month.cost_nano_cny, true)} · 今日 ${fmtCny(today.cost_nano_cny, true)}`;

    return `
      <section class="cost-card">
        <div class="cost-card-head">
          <h2>AI 成本与服务额度</h2>
          <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            <a class="ad-btn ad-btn-sm" href="https://platform.deepseek.com/usage" target="_blank" rel="noopener noreferrer">DeepSeek 官网</a>
            <button type="button" class="ad-btn ad-btn-sm" data-dash-jump="ai">Matins 管理</button>
          </div>
        </div>
        <div class="cost-metrics-row">
          ${firstMetricHtml}
          <div class="cost-metric">
            <small>累计调用成本</small>
            <strong class="cost-value">${fmtCny(total.cost_nano_cny, true)}</strong>
            <span class="cost-sub">${esc(costSubLine)}</span>
          </div>
        </div>
        ${quotaListHtml}
        <div class="cost-kv-list">
          <div class="cost-kv-row"><span>累计调用（总 / 今日 / 异常）</span><span><strong>${fmtInt(total.calls)}</strong> / ${fmtInt(today.calls)} / ${fmtInt(total.error_calls)}</span></div>
          <div class="cost-kv-row"><span>Token 总量</span><span>${fmtInt(total.total_tokens)}（入 ${fmtInt(total.prompt_tokens)} · 出 ${fmtInt(total.completion_tokens)} · 缓存 ${fmtInt(total.cache_hit_tokens)}）</span></div>
          ${taskRow}
        </div>
      </section>`;
  }

  // 渲染数据库指标。
  function renderSupabaseCard(sb) {
    const dbBytes = Number(sb?.db_bytes || 0);
    const dbLimit = Number(sb?.db_limit_bytes || 524288000);
    const stBytes = Number(sb?.storage_bytes || 0);
    const stLimit = Number(sb?.storage_limit_bytes || 1073741824);
    const mau = Number(sb?.auth_mau_30d || 0);
    const mauLimit = Number(sb?.auth_mau_limit || 50000);
    const dbRemain = Math.max(0, dbLimit - dbBytes);
    const stRemain = Math.max(0, stLimit - stBytes);
    const topTables = Array.isArray(sb?.top_tables) ? sb.top_tables.slice(0, 2) : [];

    const topTableRows = topTables.map((t, idx) => `
          <div class="cost-kv-row"><span>${idx === 0 ? '占用最高数据表' : '次高数据表'}</span><span><span class="cost-mono">${esc(t?.name || '—')}</span> · ${fmtBytes(t?.bytes)}</span></div>`).join('');

    return `
      <section class="cost-card">
        <div class="cost-card-head">
          <h2>Supabase 免费额度与存储</h2>
          <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            <span class="cost-pill">Free Tier</span>
            <a class="ad-btn ad-btn-sm" href="https://supabase.com/dashboard/project/rnjjntlaschljwdhihrk" target="_blank" rel="noopener noreferrer">Supabase 官网</a>
          </div>
        </div>
        <div class="cost-ring-grid">
          ${ringCardHtml({
            title: '数据库用量',
            used: dbBytes,
            limit: dbLimit,
            valueText: `<strong style="color:#EDEDED;">${fmtBytes(dbBytes)}</strong> / ${fmtBytes(dbLimit)}`
          })}
          ${ringCardHtml({
            title: 'Storage 文件存储',
            used: stBytes,
            limit: stLimit,
            valueText: `<strong style="color:#EDEDED;">${fmtBytes(stBytes)}</strong> / ${fmtBytes(stLimit)}`,
            subText: `存储对象 ${fmtInt(sb?.storage_objects_count)} 个`
          })}
        </div>
        <div class="cost-quota-list">
          <div class="cost-quota-item">
            <div class="cost-quota-label">
              <span>Auth 30 天月活 (MAU)</span>
              <span class="cost-quota-right"><strong>${fmtInt(mau)}</strong> / ${fmtInt(mauLimit)}<span class="cost-pct">${fmtPctText(fmtPct(mau, mauLimit))}</span></span>
            </div>
            ${barHtml(mau, mauLimit)}
            <span class="cost-quota-note">总注册用户 ${fmtInt(sb?.auth_users_total)} 人</span>
          </div>
        </div>
        <div class="cost-kv-list">
          <div class="cost-kv-row"><span>剩余额度（数据库 / 存储）</span><span><strong>${fmtBytes(dbRemain)}</strong> / ${fmtBytes(stRemain)}</span></div>
          ${topTableRows}
        </div>
      </section>`;
  }

  // 渲染托管指标。
  function renderVercelCard(vc) {
    const limits = vc?.limits || { fastDataTransferBytes: 100 * 1024 ** 3, functionInvocations: 1_000_000, deploymentsDaily: 100 };
    const consoleUrl = esc(vc?.consoleUrl || 'https://vercel.com/silasatisfaction-4332/~/usage');
    const planLabel = vc?.plan || 'Hobby';
    if (!vc?.configured) return '';

    const dep = vc.deployments;
    const bw = vc.bandwidthBytes;
    const inv = vc.functionInvocations;

    const depBlock = dep
      ? `<div class="cost-quota-item">
           <div class="cost-quota-label">
             <span>今日部署次数</span>
             <span class="cost-quota-right"><strong>${fmtInt(dep.today)}</strong> / ${fmtInt(limits.deploymentsDaily)}<span class="cost-pct">${fmtPctText(fmtPct(dep.today, limits.deploymentsDaily))}</span></span>
           </div>
           ${barHtml(dep.today, limits.deploymentsDaily, 'is-blue')}
           <span class="cost-quota-note">本月累计 ${fmtInt(dep.month)}${dep.capped ? '+' : ''} 次 · 最近状态 ${esc(dep.latestState || '—')}（${esc(fmtTime(dep.latestAt))}）</span>
         </div>`
      : '';

    const bwBlock = bw !== null && bw !== undefined && Number.isFinite(Number(bw))
      ? `<div class="cost-quota-item">
           <div class="cost-quota-label">
             <span>Fast Data Transfer（月度流量）</span>
             <span class="cost-quota-right"><strong>${fmtBytes(bw)}</strong> / ${fmtBytes(limits.fastDataTransferBytes)}<span class="cost-pct">${fmtPctText(fmtPct(bw, limits.fastDataTransferBytes))}</span></span>
           </div>
           ${barHtml(bw, limits.fastDataTransferBytes)}
         </div>`
      : '';

    const invBlock = inv !== null && inv !== undefined && Number.isFinite(Number(inv))
      ? `<div class="cost-quota-item">
           <div class="cost-quota-label">
             <span>Function Invocations（月度函数调用）</span>
             <span class="cost-quota-right"><strong>${fmtInt(inv)}</strong> / ${fmtInt(limits.functionInvocations)}<span class="cost-pct">${fmtPctText(fmtPct(inv, limits.functionInvocations))}</span></span>
           </div>
           ${barHtml(inv, limits.functionInvocations)}
         </div>`
      : '';

    if (!depBlock && !bwBlock && !invBlock) return '';

    return `
      <section class="cost-card">
        <div class="cost-card-head">
          <h2>Vercel 流量、函数与部署</h2>
          <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            <span class="cost-pill">${esc(planLabel)}</span>
            <a class="ad-btn ad-btn-sm" href="${consoleUrl}" target="_blank" rel="noopener noreferrer">Vercel 官网</a>
          </div>
        </div>
        <div class="cost-quota-list">
          ${depBlock}
          ${bwBlock}
          ${invBlock}
        </div>
      </section>`;
  }

  // 渲染邮件与会员统计。
  function renderEmailAndMembersCard(email, accounts) {
    const aliyunToday = Number(email?.aliyun_today || 0);
    const aliyunLimit = Number(email?.aliyun_daily_limit || 200);
    const resendMonth = Number(email?.resend_replies_month || 0) + Number(email?.resend_received_month || 0);
    const resendLimit = Number(email?.resend_monthly_limit || 3000);
    const mem = accounts?.members || {};
    const totalAcc = Math.max(0, Number(accounts?.total || 0));
    const paidAcc = Math.max(0, Number(mem.pro || 0) + Number(mem.plus || 0));

    return `
      <section class="cost-card">
        <div class="cost-card-head">
          <h2>邮件服务与会员分布</h2>
          <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            <a class="ad-btn ad-btn-sm" href="https://dm.console.aliyun.com/" target="_blank" rel="noopener noreferrer">阿里云邮件</a>
            <a class="ad-btn ad-btn-sm" href="https://resend.com/emails" target="_blank" rel="noopener noreferrer">Resend</a>
            <button type="button" class="ad-btn ad-btn-sm" data-dash-jump="members">会员管理</button>
          </div>
        </div>
        <div class="cost-quota-list">
          <div class="cost-quota-item">
            <div class="cost-quota-label">
              <span>阿里云邮件推送 (今日)</span>
              <span class="cost-quota-right"><strong>${fmtInt(aliyunToday)}</strong> / ${fmtInt(aliyunLimit)} 封<span class="cost-pct">${fmtPctText(fmtPct(aliyunToday, aliyunLimit))}</span></span>
            </div>
            ${barHtml(aliyunToday, aliyunLimit)}
            <span class="cost-quota-note">本月已发 ${fmtInt(email?.aliyun_month)} 封 · 累计 ${fmtInt(email?.aliyun_total)} 封</span>
          </div>
          <div class="cost-quota-item">
            <div class="cost-quota-label">
              <span>Resend 收发额度 (本月)</span>
              <span class="cost-quota-right"><strong>${fmtInt(resendMonth)}</strong> / ${fmtInt(resendLimit)} 封<span class="cost-pct">${fmtPctText(fmtPct(resendMonth, resendLimit))}</span></span>
            </div>
            ${barHtml(resendMonth, resendLimit)}
          </div>
          <div class="cost-quota-item">
            <div class="cost-quota-label">
              <span>付费会员占比</span>
              <span class="cost-quota-right"><strong>${fmtInt(paidAcc)}</strong> / ${fmtInt(totalAcc)} 人<span class="cost-pct">${fmtPctText(fmtPct(paidAcc, totalAcc || 1))}</span></span>
            </div>
            ${barHtml(paidAcc, totalAcc || 1, 'is-warn')}
            <span class="cost-quota-note">Pro ${fmtInt(mem.pro)} · Plus ${fmtInt(mem.plus)} · 免费 ${fmtInt(mem.free)}</span>
          </div>
        </div>
      </section>`;
  }

  // 渲染当前视图。
  function render(data) {
    if (!bodyEl) return;
    bodyEl.innerHTML = `
      <div class="cost-section-grid">
        ${renderAiCard(data.ai)}
        ${renderSupabaseCard(data.supabase)}
        ${renderVercelCard(data.vercel)}
        ${renderEmailAndMembersCard(data.email, data.accounts)}
      </div>`;

    bodyEl.querySelectorAll('[data-dash-jump]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.dashJump;
        if (target && typeof window.GPAwayAdminSwitchTab === 'function') {
          window.GPAwayAdminSwitchTab(target, true, true);
        }
      });
    });

    if (data.accounts?.pending) {
      if (Number.isFinite(Number(data.accounts.pending.appeals))) {
        window.GPAwayAdminUpdatePendingBadge?.('kpi-appeals-pending', data.accounts.pending.appeals);
      }
      if (Number.isFinite(Number(data.accounts.pending.exports))) {
        window.GPAwayAdminUpdatePendingBadge?.('kpi-exports-pending', data.accounts.pending.exports);
      }
    }
    if (data.accounts) {
      const line = document.getElementById('overview-account-line');
      const paid = Number(data.accounts.members?.pro || 0) + Number(data.accounts.members?.plus || 0);
      if (line) {
        line.textContent = `账号 ${fmtInt(data.accounts.total)} · 付费会员 ${fmtInt(paid)} · 暂停中 ${fmtInt(data.accounts.suspended)}`;
      }
    }
  }

  // 加载当前数据。
  async function load(force = false) {
    if (!bodyEl) return;
    if (pending && !force) return;
    const seq = ++reqSeq;
    pending = true;
    if (refreshBtn) refreshBtn.disabled = true;
    setLoading(true);
    try {
      const url = '/api/admin?action=cost-dashboard' + (force ? '&refresh=1' : '');
      const res = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(15000) });
      if (res.status === 401) throw new Error('登录已失效，请重新登录。');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || '无法读取成本仪表盘数据。');
      if (seq !== reqSeq) return;
      loadedAt = Date.now();
      render(data);
      if (statusEl) statusEl.textContent = `更新于 ${fmtTime(data.generatedAt)}${data.cached ? '（缓存）' : ''}`;
    } catch (err) {
      if (seq === reqSeq) {
        if (statusEl) statusEl.textContent = err.message || '读取失败，请重试。';
        if (!bodyEl.children.length) {
          bodyEl.innerHTML = `<div class="ad-card ad-empty">${esc(err.message || '读取失败，请点击右上角刷新数据。')}</div>`;
        }
      }
    } finally {
      if (seq === reqSeq) {
        pending = false;
        setLoading(false);
        if (refreshBtn) refreshBtn.disabled = false;
      }
    }
  }

  if (refreshBtn) refreshBtn.addEventListener('click', () => load(true));

  // 确保数据已加载。
  function ensureLoaded() {
    if (!pending && Date.now() - loadedAt > 60000) return load(false);
  }

  window.GPAwayAdminDashboardLoad = ensureLoaded;

  const dashboard = document.getElementById('admin-dashboard-section');
  // 响应页面可见性变化。
  function onVisibility() {
    if (!dashboard || dashboard.hidden) {
      reqSeq++;
      pending = false;
      loadedAt = 0;
      setLoading(false);
      if (bodyEl) bodyEl.replaceChildren();
      if (statusEl) statusEl.textContent = '';
      return;
    }
    if (!panel.hidden) ensureLoaded();
  }
  if (dashboard) {
    new MutationObserver(onVisibility).observe(dashboard, { attributes: true, attributeFilter: ['hidden'] });
  }
})();