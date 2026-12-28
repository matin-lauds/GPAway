const { supabaseRest, formatBeijingTime } = require('./supabase');

const UUID_RE = require('./uuid');
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

const TIER_BUDGETS = {
  free: null,
  plus: 9,
  pro: 24
};

const DURATION_DAYS = {
  '30d': 30,
  '150d': 150,
  '365d': 365
};

// 转为有效数字。
function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// 返回上海当月起点的ISO时间。
function getShanghaiMonthStartIso(nowMs = Date.now()) {
  const shanghai = new Date(nowMs + 8 * 3600_000);
  const y = shanghai.getUTCFullYear();
  const m = String(shanghai.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01T00:00:00+08:00`;
}

// 格式化完整时间。
function formatFullTime(iso) {
  if (!iso) return null;
  return formatBeijingTime(iso);
}

// 整理会员列表字段。
function formatMemberRow(row) {
  const nowMs = Date.now();
  const rawExp = row.expires_at ? Date.parse(row.expires_at) : 0;
  const active = Number.isFinite(rawExp) && rawExp > nowMs && ['plus', 'pro'].includes(row.tier);
  const tier = active ? row.tier : 'free';
  const isPermanent = active && (row.is_permanent === true || rawExp >= Date.parse('2090-01-01T00:00:00Z'));
  const spentCny = Math.max(0, toNum(row.monthly_spent_nano_cny)) / 1e9;

  return {
    userId: row.user_id,
    email: row.email || '（无邮箱）',
    accountCreatedAt: row.account_created_at || null,
    accountCreatedAtFormatted: row.account_created_at ? formatFullTime(row.account_created_at) : '—',
    lastSignInAt: row.last_sign_in_at || null,
    lastSignInFormatted: row.last_sign_in_at ? formatFullTime(row.last_sign_in_at) : '尚未登录',
    tier,
    expiresAt: active ? row.expires_at : null,
    expiresAtFormatted: active ? (isPermanent ? '永久有效' : formatFullTime(row.expires_at)) : null,
    isPermanent,
    updatedBy: active ? (row.updated_by || null) : null,
    updatedAt: active ? (row.updated_at || null) : null,
    updatedAtFormatted: active && row.updated_at ? formatFullTime(row.updated_at) : null,
    note: active ? (row.note || null) : null,
    waitlistTier: row.waitlist_tier || null,
    waitlistStatus: row.waitlist_status || null,
    waitlistJoinedAtFormatted: row.waitlist_joined_at ? formatFullTime(row.waitlist_joined_at) : null,
    monthlySpentCny: Number(spentCny.toFixed(2)),
    monthlyBudgetCny: TIER_BUDGETS[tier] ?? null
  };
}

// 汇总会员统计。
function computeTotals(members) {
  let freeCount = 0;
  let plusCount = 0;
  let proCount = 0;
  let waitlistCount = 0;

  for (const m of members) {
    if (m.tier === 'pro') proCount++;
    else if (m.tier === 'plus') plusCount++;
    else freeCount++;
    if (m.waitlistStatus === 'waiting') waitlistCount++;
  }

  return {
    totalUsers: members.length,
    freeCount,
    plusCount,
    proCount,
    waitlistCount
  };
}

// 在主查询不可用时加载会员数据。
async function fetchMembersFallback(env) {
  const monthStart = encodeURIComponent(getShanghaiMonthStartIso());
  const nowIso = encodeURIComponent(new Date().toISOString());
  const [authRes, subRes, waitRes, logsRes] = await Promise.all([
    fetch(new URL('/auth/v1/admin/users?page=1&per_page=200', env.url), {
      redirect: 'error',
      headers: { apikey: env.serviceKey, Authorization: 'Bearer ' + env.serviceKey },
      signal: AbortSignal.timeout(10000)
    }),
    supabaseRest(env, `/rest/v1/gpaway_subscriptions?select=user_id,tier,expires_at&expires_at=gt.${nowIso}&limit=500`),
    supabaseRest(env, '/rest/v1/gpaway_subscription_waitlist?select=user_id,tier,status,joined_at&limit=500'),
    supabaseRest(env, `/rest/v1/gpaway_analysis_logs?select=user_id,cost_nano_cny&created_at=gte.${monthStart}&limit=5000`)
  ]);

  if (!authRes.ok) throw new Error('Account list unavailable');
  const authData = await authRes.json();
  const users = (Array.isArray(authData) ? authData : authData.users || [])
    .filter(u => u?.id && !u.deleted_at && (u.email_confirmed_at || u.last_sign_in_at));

  const subs = subRes.ok ? await subRes.json() : [];
  const waits = waitRes.ok ? await waitRes.json() : [];
  const logs = logsRes.ok ? await logsRes.json() : [];

  const subByUser = new Map(Array.isArray(subs) ? subs.map(s => [s.user_id, s]) : []);
  const waitByUser = new Map(Array.isArray(waits) ? waits.map(w => [w.user_id, w]) : []);
  const spendByUser = new Map();
  if (Array.isArray(logs)) {
    for (const l of logs) {
      spendByUser.set(l.user_id, (spendByUser.get(l.user_id) || 0) + toNum(l.cost_nano_cny));
    }
  }

  const rows = users.map(u => {
    const s = subByUser.get(u.id);
    const w = waitByUser.get(u.id);
    return {
      user_id: u.id,
      email: u.email || '',
      account_created_at: u.created_at || null,
      last_sign_in_at: u.last_sign_in_at || null,
      tier: s?.tier || 'free',
      expires_at: s?.expires_at || null,
      is_permanent: false,
      updated_by: null,
      updated_at: null,
      note: null,
      waitlist_tier: w?.tier || null,
      waitlist_status: w?.status || null,
      waitlist_joined_at: w?.joined_at || null,
      monthly_spent_nano_cny: spendByUser.get(u.id) || 0
    };
  });

  rows.sort((a, b) => {
    // 计算排序权重。
    const rank = r => r.tier === 'pro' ? 0 : (r.tier === 'plus' ? 1 : (r.waitlist_status === 'waiting' ? 2 : 3));
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return Date.parse(b.account_created_at || 0) - Date.parse(a.account_created_at || 0);
  });

  return rows;
}

// 处理会员管理请求。
async function handleAdminMembers(request, response, env, session, action) {
  if (request.method === 'GET' && action === 'members-overview') {
    let rawRows = null;
    let migrationPending = false;
    const rpcRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_admin_members_summary', {
      method: 'POST',
      body: {}
    });
    if (rpcRes.ok) {
      rawRows = await rpcRes.json();
    } else {
      migrationPending = true;
      rawRows = await fetchMembersFallback(env);
    }

    const members = Array.isArray(rawRows) ? rawRows.map(formatMemberRow) : [];
    const totals = computeTotals(members);
    return response.json({ ok: true, totals, members, migrationPending });
  }

  if (request.method === 'POST' && action === 'members-set-plan') {
    const { userId, tier, durationMode, expiresAt, note } = request.body || {};
    if (typeof userId !== 'string' || !UUID_RE.test(userId)) {
      return response.status(400).json({ error: '无效的用户编号。' });
    }
    if (!['free', 'plus', 'pro'].includes(tier)) {
      return response.status(400).json({ error: '无效的会员套餐。' });
    }

    let pPermanent = false;
    let pDurationDays = null;
    let pExpiresAt = null;

    if (tier !== 'free') {
      const mode = durationMode || '30d';
      if (mode === 'permanent') {
        pPermanent = true;
      } else if (DURATION_DAYS[mode]) {
        pDurationDays = DURATION_DAYS[mode];
      } else if (mode === 'custom_date') {
        const raw = typeof expiresAt === 'string' ? expiresAt.trim() : '';
        if (!raw) return response.status(400).json({ error: '请选择到期日期。' });
        const iso = DATE_ONLY_RE.test(raw) ? `${raw}T23:59:59+08:00` : raw;
        const parsedMs = Date.parse(iso);
        if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
          return response.status(400).json({ error: '到期日期必须晚于当前时间。' });
        }
        pExpiresAt = new Date(parsedMs).toISOString();
      } else {
        return response.status(400).json({ error: '无效的有效期选项。' });
      }
    }

    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 240) : null;
    const rpcRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_admin_set_membership', {
      method: 'POST',
      body: {
        p_admin_username: session?.username || 'admin',
        p_user_id: userId,
        p_tier: tier,
        p_duration_days: pDurationDays,
        p_expires_at: pExpiresAt,
        p_permanent: pPermanent,
        p_note: cleanNote
      }
    });

    if (!rpcRes.ok) {
      const errText = await rpcRes.text().catch(() => '');
      if (rpcRes.status === 404 || /PGRST202|gpaway_admin_set_membership/i.test(errText)) {
        return response.status(503).json({
          error: '会员调整功能尚未激活，请先在 Supabase SQL Editor 执行 supabase/migrations/20261221190000_admin_members_and_perf.sql。'
        });
      }
      throw new Error('Membership update failed');
    }

    const result = await rpcRes.json();
    if (result?.error === 'missing') return response.status(404).json({ error: '未找到该账号。' });
    if (result?.error === 'invalid_expiry') return response.status(400).json({ error: '到期日期必须晚于当前时间。' });
    if (result?.error === 'invalid_duration' || result?.error === 'invalid') {
      return response.status(400).json({ error: '套餐参数无效。' });
    }

    return response.json({
      ok: true,
      membership: {
        ...result,
        expiresAtFormatted: result?.tier === 'free'
          ? null
          : (result?.is_permanent ? '永久有效' : formatFullTime(result?.expires_at)),
        updatedAtFormatted: result?.updated_at ? formatFullTime(result.updated_at) : null
      }
    });
  }

  return response.status(400).json({ error: '不支持的会员管理操作。' });
}

module.exports = { handleAdminMembers };
