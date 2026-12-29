const getAuthenticatedUser = require('./_lib/portal-user').privacyUser;
const { applyCors, supabaseRest } = require('./_lib/supabase');
const { privacyVerificationRequired } = require('./_lib/privacy-verification');
const { formatActivityEntry } = require('./_lib/account-activity');

const WINDOW_DAYS = 30;
const MAX_ENTRIES = 100;

function normalizeLegacyLogin(record) {
  const source = record.source === 'privacy' || record.source === 'admin' ? record.source : 'main';
  const method = record.login_method || record.provider || 'email';
  return {
    category: 'login',
    action: record.event_type === 'register' ? 'register' : 'login',
    source,
    method,
    detail: {},
    ip_address: record.ip_address || null,
    location: record.location || null,
    user_agent: record.user_agent || null,
    created_at: record.created_at
  };
}

function normalizeLegacyConsentAudit(record) {
  const actionMap = {
    grant: 'ai_consent_grant',
    reconfirm: 'ai_consent_reconfirm',
    withdraw: 'ai_consent_withdraw'
  };
  const action = actionMap[record.action];
  if (!action) return null;
  const detail = {};
  if (record.scopes && typeof record.scopes === 'object' && typeof record.scopes.vision_raw_image === 'boolean') {
    detail.allowVisionRawImage = record.scopes.vision_raw_image;
  }
  return {
    category: 'ai',
    action,
    source: action === 'ai_consent_withdraw' ? 'privacy' : 'main',
    method: null,
    detail,
    ip_address: null,
    location: null,
    user_agent: record.user_agent || null,
    created_at: record.created_at
  };
}

function normalizeLegacyExport(record) {
  return {
    category: 'privacy',
    action: 'export_request',
    source: 'privacy',
    method: null,
    detail: { exportId: String(record.id || '').slice(0, 8) },
    ip_address: null,
    location: null,
    user_agent: null,
    created_at: record.created_at
  };
}

function dedupeKey(row) {
  return `${row.category}:${row.action}`;
}

async function safeRows(promise) {
  try {
    const res = await promise;
    if (!res?.ok) return [];
    const json = await res.json();
    return Array.isArray(json) ? json : [];
  } catch {
    return [];
  }
}

/** 返回当前账号最近 30 天的完整操作与登录日志（精确时间戳与来源）。 */
module.exports = async function accountLoginLog(request, response) {
  applyCors(request, response, 'POST, OPTIONS');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return response.status(405).end();
  }

  const auth = await getAuthenticatedUser(request);
  if (auth.error) return response.status(auth.status).json({ error: auth.error });

  try {
    if (await privacyVerificationRequired(request, auth)) {
      return response.status(403).json({ error: '请先完成动态验证。' });
    }
    const uid = encodeURIComponent(auth.user.id);
    const since = encodeURIComponent(new Date(Date.now() - WINDOW_DAYS * 86400_000).toISOString());

    const [activityRows, loginRows, consentRows, exportRows] = await Promise.all([
      safeRows(supabaseRest(auth.env,
        `/rest/v1/gpaway_account_activity_logs?select=created_at,category,action,source,method,detail,ip_address,location,user_agent&user_id=eq.${uid}&created_at=gte.${since}&order=created_at.desc,id.desc&limit=100`)),
      safeRows(supabaseRest(auth.env,
        `/rest/v1/gpaway_login_logs?select=created_at,event_type,provider,ip_address,location,user_agent,source,login_method&user_id=eq.${uid}&created_at=gte.${since}&order=created_at.desc,id.desc&limit=60`)),
      safeRows(supabaseRest(auth.env,
        `/rest/v1/gpaway_ai_consent_audit?select=created_at,action,scopes,user_agent&user_id=eq.${uid}&created_at=gte.${since}&order=created_at.desc,id.desc&limit=30`)),
      safeRows(supabaseRest(auth.env,
        `/rest/v1/gpaway_export_requests?select=id,created_at,status&user_id=eq.${uid}&created_at=gte.${since}&order=created_at.desc,id.desc&limit=20`))
    ]);

    const merged = [...activityRows];
    const hasNearby = (candidate) => {
      const ts = Date.parse(candidate.created_at || '');
      const key = dedupeKey(candidate);
      return merged.some(existing => {
        if (dedupeKey(existing) !== key) return false;
        const ets = Date.parse(existing.created_at || '');
        if (!Number.isFinite(ts) || !Number.isFinite(ets)) return false;
        return Math.abs(ts - ets) <= 5000;
      });
    };

    for (const row of loginRows) {
      const norm = normalizeLegacyLogin(row);
      if (!hasNearby(norm)) merged.push(norm);
    }
    for (const row of consentRows) {
      const norm = normalizeLegacyConsentAudit(row);
      if (norm && !hasNearby(norm)) merged.push(norm);
    }
    for (const row of exportRows) {
      const norm = normalizeLegacyExport(row);
      if (!hasNearby(norm)) merged.push(norm);
    }

    merged.sort((a, b) => (Date.parse(b.created_at || '') || 0) - (Date.parse(a.created_at || '') || 0));

    return response.json({
      entries: merged.slice(0, MAX_ENTRIES).map(formatActivityEntry)
    });
  } catch {
    return response.status(503).json({ error: '暂时无法读取账号日志，请稍后重试。' });
  }
};