/**
 * 管理员首页成本与资源仪表盘数据聚合（api/_lib/admin-metrics.js）
 * 聚合 Supabase 免费额度、DeepSeek 账户实时余额与调用成本、Vercel 部署/流量/函数调用、
 * 阿里云邮件推送与 Resend 免费额度。单源失败互不阻塞，内置 60 秒内存缓存。
 */
const { supabaseRest } = require('./supabase');

const CACHE_TTL_MS = 60_000;
let metricsCache = { at: 0, data: null };

// 返回上海本月起点毫秒数。
function getShanghaiMonthStartMs(nowMs = Date.now()) {
  const sh = new Date(nowMs + 8 * 3600_000);
  const y = sh.getUTCFullYear();
  const m = String(sh.getUTCMonth() + 1).padStart(2, '0');
  return Date.parse(`${y}-${m}-01T00:00:00+08:00`);
}

// 返回上海今日起点毫秒数。
function getShanghaiTodayStartMs(nowMs = Date.now()) {
  const sh = new Date(nowMs + 8 * 3600_000);
  const day = sh.toISOString().slice(0, 10);
  return Date.parse(`${day}T00:00:00+08:00`);
}

// 解析指标数值。
function parseNumericMetric(val) {
  if (val === null || val === undefined) return NaN;
  if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    return Number.isFinite(n) ? n : NaN;
  }
  if (typeof val === 'object') {
    for (const k of ['value', 'sum', 'total', 'count']) {
      const n = parseNumericMetric(val[k]);
      if (Number.isFinite(n)) return n;
    }
  }
  return NaN;
}

// 汇总监控指标。
function extractObservabilityTotals(payload) {
  let fdt = NaN;
  let inv = NaN;
  if (!payload || typeof payload !== 'object') return { fdt, inv };

  const totals = payload.totals || payload.summary || payload.metrics;
  if (totals && typeof totals === 'object' && !Array.isArray(totals)) {
    const f = parseNumericMetric(totals.fdt ?? totals['vercel.request.fdt_total_bytes']);
    const i = parseNumericMetric(totals.inv ?? totals['vercel.function_invocation.count']);
    if (Number.isFinite(f)) fdt = f;
    if (Number.isFinite(i)) inv = i;
  }

  const rows = Array.isArray(payload.data) ? payload.data
    : (Array.isArray(payload.results) ? payload.results
      : (Array.isArray(payload.rows) ? payload.rows : null));
  if (rows && rows.length) {
    let fSum = 0;
    let fSeen = false;
    let iSum = 0;
    let iSeen = false;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const rf = parseNumericMetric(row.fdt ?? row['vercel.request.fdt_total_bytes']);
      const ri = parseNumericMetric(row.inv ?? row['vercel.function_invocation.count']);
      if (Number.isFinite(rf)) { fSum += rf; fSeen = true; }
      if (Number.isFinite(ri)) { iSum += ri; iSeen = true; }
    }
    if (!Number.isFinite(fdt) && fSeen) fdt = fSum;
    if (!Number.isFinite(inv) && iSeen) inv = iSum;
  }

  return { fdt, inv };
}

// 统一换算为字节。
function unitToBytes(quantity, unit) {
  const q = Number(quantity);
  if (!Number.isFinite(q) || q < 0) return 0;
  const u = String(unit || '').trim().toLowerCase();
  if (u === 'gb' || u === 'gib' || u.includes('gigabyte')) return q * 1024 ** 3;
  if (u === 'mb' || u === 'mib' || u.includes('megabyte')) return q * 1024 ** 2;
  if (u === 'kb' || u === 'kib' || u.includes('kilobyte')) return q * 1024;
  return q;
}

// 逐行解析账单。
function parseBillingJsonl(text) {
  let fdt = 0;
  let fdtSeen = false;
  let inv = 0;
  let invSeen = false;
  const lines = String(text || '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let rec;
    try {
      rec = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const label = `${rec?.ServiceName || ''} ${rec?.ChargeDescription || ''}`.toLowerCase();
    const qty = Number(rec?.ConsumedQuantity ?? NaN);
    if (!Number.isFinite(qty)) continue;
    if (label.includes('fast data transfer')) {
      fdt += unitToBytes(qty, rec?.ConsumedUnit);
      fdtSeen = true;
    } else if (label.includes('function invocation')) {
      inv += qty;
      invSeen = true;
    }
  }
  return {
    fdt: fdtSeen ? Math.round(fdt) : NaN,
    inv: invSeen ? Math.round(inv) : NaN
  };
}

// 查询DeepSeek余额。
async function fetchDeepSeekBalance() {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) return { configured: false, available: false, balances: [] };
  try {
    const res = await fetch('https://api.deepseek.com/user/balance', {
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + apiKey },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return { configured: true, available: false, error: 'http_' + res.status, balances: [] };
    const data = await res.json();
    const infos = Array.isArray(data?.balance_infos) ? data.balance_infos : [];
    return {
      configured: true,
      available: Boolean(data?.is_available),
      balances: infos.map(b => ({
        currency: String(b.currency || 'CNY'),
        total: Number(b.total_balance ?? 0),
        granted: Number(b.granted_balance ?? 0),
        toppedUp: Number(b.topped_up_balance ?? 0)
      }))
    };
  } catch {
    return { configured: true, available: false, error: 'timeout', balances: [] };
  }
}

// 获取Vercel使用指标。
async function fetchVercelMetrics() {
  const token = (process.env.GPAWAY_VERCEL_API_TOKEN || process.env.VERCEL_API_TOKEN || '').trim();
  const teamId = (process.env.GPAWAY_VERCEL_TEAM_ID || 'team_Hq0vbQQ40wruhhHQCeptSxRV').trim();
  const projectId = (process.env.GPAWAY_VERCEL_PROJECT_ID || 'prj_lSJSlTZjmrYN1WhhgpknzRL6qHys').trim();
  const consoleUrl = 'https://vercel.com/silasatisfaction-4332/~/usage';
  const limits = {
    fastDataTransferBytes: 100 * 1024 * 1024 * 1024,
    functionInvocations: 1_000_000,
    deploymentsDaily: 100
  };
  if (!token) {
    return {
      configured: false,
      limits,
      deployments: null,
      bandwidthBytes: null,
      functionInvocations: null,
      usageSource: 'unconfigured',
      plan: null,
      consoleUrl
    };
  }

  const monthStartMs = getShanghaiMonthStartMs();
  const todayStartMs = getShanghaiTodayStartMs();
  const fromIso = new Date(monthStartMs).toISOString();
  const toIso = new Date().toISOString();
  const headers = { Authorization: 'Bearer ' + token };

  let deployments = null;
  let bandwidthBytes = null;
  let functionInvocations = null;
  let usageSource = 'unavailable';
  let tokenInvalid = false;

  try {
    const depUrl = `https://api.vercel.com/v6/deployments?projectId=${encodeURIComponent(projectId)}&teamId=${encodeURIComponent(teamId)}&since=${monthStartMs}&limit=100`;
    const depRes = await fetch(depUrl, { redirect: 'error', headers, signal: AbortSignal.timeout(6000) });
    if (depRes.status === 401 || depRes.status === 403) {
      tokenInvalid = true;
    } else if (depRes.ok) {
      const data = await depRes.json();
      const list = Array.isArray(data?.deployments) ? data.deployments : [];
      const todayCount = list.filter(d => Number(d.created || d.createdAt || 0) >= todayStartMs).length;
      const latest = list[0] || null;
      deployments = {
        today: todayCount,
        month: list.length,
        capped: list.length >= 100,
        latestState: latest?.readyState || latest?.state || null,
        latestAt: latest?.created || latest?.createdAt || null
      };
    }
  } catch {
    deployments = null;
  }

  // Primary: Vercel Observability Metrics API
  let obsStatus = 0;
  try {
    const obsUrl = `https://api.vercel.com/v1/observability/metrics?teamId=${encodeURIComponent(teamId)}`;
    const obsRes = await fetch(obsUrl, {
      redirect: 'error',
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        since: fromIso,
        until: toIso,
        scope: { ownerId: teamId, projectIds: [projectId] },
        metrics: {
          fdt: { metric: 'vercel.request.fdt_total_bytes', aggregation: 'sum' },
          inv: { metric: 'vercel.function_invocation.count', aggregation: 'sum' }
        }
      }),
      signal: AbortSignal.timeout(6000)
    });
    obsStatus = obsRes.status;
    if (obsRes.ok) {
      const obsData = await obsRes.json().catch(() => null);
      const { fdt, inv } = extractObservabilityTotals(obsData);
      if (Number.isFinite(fdt)) bandwidthBytes = fdt;
      if (Number.isFinite(inv)) functionInvocations = inv;
      if (bandwidthBytes !== null || functionInvocations !== null) {
        usageSource = 'observability';
      }
    } else if (obsRes.status === 401 || obsRes.status === 403) {
      tokenInvalid = true;
    }
  } catch {
    // Proceed to billing charges fallback
  }

  // Fallback: Vercel FOCUS v1.3 Billing Charges API
  let billingStatus = 0;
  if (bandwidthBytes === null && functionInvocations === null && !tokenInvalid) {
    try {
      const billingUrl = `https://api.vercel.com/v1/billing/charges?teamId=${encodeURIComponent(teamId)}&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`;
      const bRes = await fetch(billingUrl, { redirect: 'error', headers, signal: AbortSignal.timeout(6000) });
      billingStatus = bRes.status;
      if (bRes.ok) {
        const text = await bRes.text();
        const { fdt, inv } = parseBillingJsonl(text);
        if (Number.isFinite(fdt)) bandwidthBytes = fdt;
        if (Number.isFinite(inv)) functionInvocations = inv;
        if (bandwidthBytes !== null || functionInvocations !== null) {
          usageSource = 'billing';
        }
      } else if (bRes.status === 401 || bRes.status === 403) {
        tokenInvalid = true;
      }
    } catch {
      // Keep deployments data even if billing endpoint is unavailable
    }
  }

  if (usageSource === 'unavailable') {
    if (tokenInvalid) usageSource = 'auth_error';
    else if (obsStatus === 402 || billingStatus === 404) usageSource = 'hobby_plan';
  }

  return {
    configured: true,
    limits,
    deployments,
    bandwidthBytes,
    functionInvocations,
    usageSource,
    plan: usageSource === 'hobby_plan' ? 'Hobby' : null,
    consoleUrl
  };
}

// 统计Resend本月收信量。
async function fetchResendReceivedMonthCount() {
  const mailKey = (process.env.GPAWAY_RESEND_INBOX_API_KEY || process.env.GPAWAY_RESEND_API_KEY || '').trim();
  if (!mailKey) return null;
  try {
    const monthStartMs = getShanghaiMonthStartMs();
    const res = await fetch('https://api.resend.com/emails/receiving?limit=100', {
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + mailKey },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return null;
    const payload = await res.json();
    const list = Array.isArray(payload?.data) ? payload.data : [];
    return {
      month: list.filter(item => Date.parse(item?.created_at || 0) >= monthStartMs).length,
      total: list.length
    };
  } catch {
    return null;
  }
}

// 汇总管理端成本数据。
async function getAdminCostDashboard(env, { force = false } = {}) {
  if (!force && metricsCache.data && Date.now() - metricsCache.at < CACHE_TTL_MS) {
    return { ...metricsCache.data, cached: true };
  }

  const [dbRes, deepseek, scnetStatus, fx, vercel, resendReceived] = await Promise.all([
    supabaseRest(env, '/rest/v1/rpc/gpaway_admin_cost_dashboard', { method: 'POST', body: {} }),
    fetchDeepSeekBalance(),
    require('./ai-budget').fetchScnetOfficialStatus().catch(() => ({ configured: false, available: false, voucherStatus: 'unverified' })),
    require('./ai-budget').getFxRateCnyPerUsd(env).catch(() => ({ rate: 7.0, source: 'conservative_estimate' })),
    fetchVercelMetrics(),
    fetchResendReceivedMonthCount()
  ]);

  if (!dbRes.ok) {
    throw new Error('cost_dashboard_rpc_failed');
  }
  const db = await dbRes.json();
  const budgetEnv = require('./ai-budget').getScnetBudgetEnv();
  const scnetRow = (db?.ai?.provider_states || []).find(s => s.provider === 'scnet') || {};

  const data = {
    ok: true,
    generatedAt: db?.generated_at || new Date().toISOString(),
    cached: false,
    supabase: db?.supabase || null,
    ai: {
      ...(db?.ai || {}),
      balance: deepseek,
      scnet: {
        ...scnetStatus,
        budgetLimit: budgetEnv.limit,
        budgetCurrency: budgetEnv.currency,
        spentUsd: Number((Number(scnetRow.spent_usd_micros || 0) / 1_000_000).toFixed(4)),
        reservedUsd: Number((Number(scnetRow.reserved_usd_micros || 0) / 1_000_000).toFixed(4)),
        voucherStatus: scnetRow.voucher_status || 'unverified',
        voucherNote: scnetRow.voucher_note || null,
        voucherExpiresAt: scnetRow.voucher_expires_at || null,
        fxRate: fx.rate,
        fxSource: fx.source,
        autoStop: scnetRow.auto_stop_on_budget !== false
      }
    },
    kb: db?.kb || null,
    vercel,
    email: {
      ...(db?.email || {}),
      resend_received_month: resendReceived?.month ?? null,
      resend_received_total: resendReceived?.total ?? null
    },
    accounts: db?.accounts || null
  };

  metricsCache = { at: Date.now(), data };
  return data;
}

module.exports = { getAdminCostDashboard };