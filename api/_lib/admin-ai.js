const { supabaseRest, formatBeijingTime } = require('./supabase');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MODEL_LABELS = {
  'deepseek-flash': 'DeepSeek V4.1 Flash',
  'deepseek-v4-pro': 'DeepSeek V4 Pro'
};

const EFFORT_LABELS = {
  off: '关闭',
  low: '低',
  high: '高',
  max: '最高'
};

const STATUS_LABELS = {
  ok: '成功',
  notice: '提示',
  filtered: '安全拦截',
  timeout: '超时',
  funds: '额度不足',
  error: '异常'
};

const tiers = ['free','plus','pro','monthly_free','monthly_plus','monthly_pro'];
// 校验额度范围。
const validLimit = n => Number.isInteger(n) && n >= 0 && n <= 1000000000;
const limitsPath = '/rest/v1/gpaway_token_limits?singleton=eq.true&select=free,plus,pro,monthly_free,monthly_plus,monthly_pro';
// 整理令牌上限。
async function tokenLimits(env, options) {
  const res = await supabaseRest(env, limitsPath, options);
  if (!res.ok) throw Error('Token limits unavailable');
  const [limits] = await res.json();
  if (!tiers.every(t => validLimit(limits?.[t]))) throw Error('Invalid limits');
  return limits;
}

// 转为有效数字。
function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// 按上海时区生成日期键。
function getShanghaiDayKey(value = new Date()) {
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
}

// 格式化账号行。
function formatAccountRow(row, limits, costNanoCny = 0) {
  const tier = ['pro', 'plus'].includes(row.subscription_tier) ? row.subscription_tier : 'free';
  const tierDefault = limits[tier];
  const unlimited = row.unlimited === true;
  const dailyLimit = unlimited ? null : (Number.isInteger(row.daily_limit) ? row.daily_limit : null);
  const effectiveLimit = unlimited ? null : (dailyLimit !== null ? dailyLimit : tierDefault);
  const quotaMode = unlimited ? 'unlimited' : (dailyLimit !== null ? 'custom' : 'default');
  const todayUsed = Math.max(0, toNum(row.today_used));
  const todayRemaining = unlimited ? null : Math.max(0, effectiveLimit - todayUsed);

  const costCny = Number((Math.max(0, toNum(costNanoCny)) / 1e9).toFixed(4));

  return {
    userId: row.user_id,
    email: row.email || '（无邮箱）',
    accountCreatedAt: row.account_created_at || null,
    accountCreatedAtFormatted: row.account_created_at ? formatBeijingTime(row.account_created_at) : '—',
    lastSignInAt: row.last_sign_in_at || null,
    lastSignInFormatted: row.last_sign_in_at ? formatBeijingTime(row.last_sign_in_at) : '尚未登录',
    hasPro: row.has_pro === true || tier !== 'free',
    subscriptionTier: tier,
    tierDefaultLimit: tierDefault,

    unlimited,
    dailyLimit,
    effectiveLimit,
    quotaMode,
    quotaUpdatedBy: row.quota_updated_by || null,
    quotaUpdatedAt: row.quota_updated_at || null,
    quotaUpdatedAtFormatted: row.quota_updated_at ? formatBeijingTime(row.quota_updated_at) : null,
    quotaNote: row.quota_note || null,
    todayUsed,
    todayRemaining,
    todayCalls: toNum(row.today_calls),
    totalCalls: toNum(row.total_calls),
    successCalls: toNum(row.success_calls),
    errorCalls: toNum(row.error_calls),
    flashCalls: toNum(row.flash_calls),
    proCalls: toNum(row.pro_calls),
    promptTokens: toNum(row.prompt_tokens),
    completionTokens: toNum(row.completion_tokens),
    reasoningTokens: toNum(row.reasoning_tokens),
    cacheHitTokens: toNum(row.cache_hit_tokens),
    totalTokens: toNum(row.total_tokens),
    costCny,
    firstCallAt: row.first_call_at || null,
    firstCallAtFormatted: row.first_call_at ? formatBeijingTime(row.first_call_at) : '—',
    lastCallAt: row.last_call_at || null,
    lastCallAtFormatted: row.last_call_at ? formatBeijingTime(row.last_call_at) : '暂未调用'
  };
}

// 格式化日志行。
function formatLogRow(row) {
  const model = String(row.model || '');
  const effort = String(row.effort || 'off');
  const status = String(row.status || 'error');
  const provider = String(row.provider || 'deepseek');
  return {
    id: row.id,
    requestId: row.request_id,
    userId: row.user_id || null,
    email: row.email || (row.task_type === 'admin_archive' || row.task_type === 'kb_embedding' ? '管理员后台任务' : null),
    provider,
    taskType: row.task_type || 'student_chat',
    model,
    modelVersion: row.model_version || null,
    modelLabel: MODEL_LABELS[model] || model || '未知模型',
    effort,
    effortLabel: EFFORT_LABELS[effort] || effort,
    online: row.online === true,
    hasScan: row.has_scan === true,
    hasAttachment: row.has_attachment === true,
    status,
    statusLabel: STATUS_LABELS[status] || status,
    fallbackFrom: row.fallback_from || null,
    fallbackReason: row.fallback_reason || null,
    toolCalls: Array.isArray(row.tool_calls) ? row.tool_calls : [],
    promptTokens: toNum(row.prompt_tokens),
    completionTokens: toNum(row.completion_tokens),
    reasoningTokens: toNum(row.reasoning_tokens),
    cacheHitTokens: toNum(row.cache_hit_tokens),
    totalTokens: toNum(row.total_tokens),
    costCny: Number((Math.max(0, toNum(row.cost_nano_cny)) / 1e9).toFixed(4)),
    costUsd: Number((Math.max(0, toNum(row.cost_usd_micros)) / 1e6).toFixed(6)),
    originalCost: row.original_cost != null ? Number(row.original_cost) : null,
    originalCurrency: row.original_currency || 'CNY',
    pricingSource: row.pricing_source || 'official_rate',
    latencyMs: row.latency_ms === null || row.latency_ms === undefined ? null : Math.max(0, toNum(row.latency_ms)),
    createdAt: row.created_at || null,
    createdAtFormatted: row.created_at ? formatBeijingTime(row.created_at) : '—'
  };
}

// 查询用户摘要。
async function fetchUserSummaryFast(env, userId) {
  const fastRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_admin_ai_user_summary', {
    method: 'POST',
    body: { p_user_id: userId }
  });
  if (fastRes.ok) {
    const rows = await fastRes.json();
    return Array.isArray(rows) ? rows[0] || null : null;
  }
  const fallbackRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_admin_ai_summary', { method: 'POST', body: {} });
  if (!fallbackRes.ok) throw new Error('AI summary lookup failed');
  const rawAccounts = await fallbackRes.json();
  return Array.isArray(rawAccounts) ? rawAccounts.find(r => r.user_id === userId) || null : null;
}

// 按用户汇总费用。
async function fetchUserCostMap(env, userId = null) {
  const filter = userId ? `&user_id=eq.${encodeURIComponent(userId)}` : '';
  const res = await supabaseRest(env, `/rest/v1/gpaway_analysis_logs?select=user_id,cost_nano_cny${filter}&limit=5000`);
  const map = new Map();
  if (!res || !res.ok) return map;
  const rows = await res.json().catch(() => []);
  if (!Array.isArray(rows)) return map;
  for (const r of rows) {
    if (!r?.user_id) continue;
    map.set(r.user_id, (map.get(r.user_id) || 0) + toNum(r.cost_nano_cny));
  }
  return map;
}

// 处理Matins管理请求。
async function handleAdminAi(request, response, env, session, action) {
  // === Dynamic Multi-Model & Provider Configuration ===
  if (request.method === 'GET' && (action === 'ai-models-list' || action === 'ai-models-refresh')) {
    const { getModelRegistry } = require('./ai-models');
    const { getScnetBudgetEnv, fetchScnetOfficialStatus, getFxRateCnyPerUsd } = require('./ai-budget');
    const [reg, scnetStatus, fx] = await Promise.all([
      getModelRegistry(env, { forceRefresh: action === 'ai-models-refresh', includeDisabled: true, forAdmin: true }),
      fetchScnetOfficialStatus().catch(() => ({ configured: false, available: false })),
      getFxRateCnyPerUsd(env).catch(() => ({ rate: 7.0, source: 'conservative_estimate' }))
    ]);
    return response.json({
      ok: true,
      models: reg.models,
      defaults: reg.defaults,
      discovery: reg.discovery,
      providerStates: reg.providerStates,
      scnetBudgetEnv: getScnetBudgetEnv(),
      scnetStatus,
      fx
    });
  }

  if (request.method === 'POST' && action === 'ai-model-test') {
    const { provider = 'custom', baseUrl, modelId, apiKey, slug, useCase = 'chat' } = request.body || {};
    if (!modelId) return response.status(400).json({ error: '请填写模型 ID。' });
    let testKey = typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : null;
    if (!testKey && slug) {
      const { getModelRegistry } = require('./ai-models');
      const reg = await getModelRegistry(env, { includeDisabled: true, forAdmin: false });
      const existing = reg._rawModels.find(m => m.slug === slug);
      const configured=existing && require('./ai-models').resolveCredentials(existing)
      if(request.body.recheck===true){
        if(!configured||existing.model_id!==modelId||existing.capabilities?.type!=='chat')
          return response.status(400).json({error:'模型或密钥未配置'})
        const result=await require('./ai-models').testModelConfig({
          provider:existing.provider,baseUrl:configured.baseUrl,modelId:existing.model_id,apiKey:configured.apiKey,useCase:'chat'
        })
        if(result.ok)await require('./model-health').clearFailure(env,existing.slug)
        return response.json(result)
      }
      if (existing?._api_key_enc) {
        if(!configured || existing.provider !== provider || require('./ai-models').providerEndpoint(provider,baseUrl) !== configured.baseUrl)return response.status(400).json({error:'请使用已保存的模型地址'})
        testKey = configured.apiKey
      }
    }
    const result = await require('./ai-models').testModelConfig({ provider, baseUrl, modelId, apiKey: testKey, useCase });
    return response.json(result);
  }

  if (request.method === 'POST' && action === 'ai-model-save') {
    const { slug, displayName, provider = 'custom', baseUrl, modelId, apiKey, useCase = 'chat', versionLabel, overrideOf, capabilities, enabled = true, skipTest = false } = request.body || {};
    if (!displayName || !modelId || !['scnet', 'deepseek', 'custom'].includes(provider) || !['chat', 'admin_archive', 'embedding'].includes(useCase)) {
      return response.status(400).json({ error: '模型配置参数不完整。' });
    }
    const { validateCustomBaseUrl, encryptApiKey, decryptApiKey } = require('./ai-crypto');
    let cleanBaseUrl = null;
    if (provider === 'custom' || (baseUrl && String(baseUrl).trim())) {
      const checked = validateCustomBaseUrl(baseUrl);
      if (!checked.ok) return response.status(400).json({ error: checked.error });
      cleanBaseUrl = checked.url;
    }
    const cleanSlug = String(slug || `${provider}:${modelId}`).replace(/[^a-zA-Z0-9:_./-]/g, '-').slice(0, 100);
    const targetSlug = overrideOf ? 'override:' + String(overrideOf).trim() : cleanSlug;
    if (!/^[a-zA-Z0-9:_./-]{2,100}$/.test(targetSlug)) return response.status(400).json({ error: '无效的模型标识。' });
    const { providerEndpoint } = require('./ai-models');
    const endpoint = providerEndpoint(provider, cleanBaseUrl);
    if (!endpoint) return response.status(400).json({ error: '请核对供应商和模型地址。' });
    let keyToUse = typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : null;
    let encryptedKey = keyToUse ? encryptApiKey(keyToUse) : null;
    if (!encryptedKey) {
      const existingRes = await supabaseRest(env, `/rest/v1/gpaway_ai_model_configs?slug=eq.${encodeURIComponent(targetSlug)}&limit=1`);
      if (!existingRes.ok) throw Error('Model lookup unavailable');
      const rows = await existingRes.json();
      if (!Array.isArray(rows) || (rows.length && rows[0]?.slug !== targetSlug)) throw Error('Invalid model lookup');
      const [ex] = rows;
      if (ex?.api_key_enc) {
        if (ex.provider !== provider || providerEndpoint(ex.provider, ex.base_url) !== endpoint)
          return response.status(400).json({ error: '变更供应商或地址时请重新填写密钥。' });
        encryptedKey = ex.api_key_enc;
        keyToUse = decryptApiKey(ex.api_key_enc);
      }
    }
    if (provider === 'custom' && !keyToUse) return response.status(400).json({ error: '请填写自定义模型密钥。' });
    let testResult = { ok: true };
    if (!skipTest) {
      testResult = await require('./ai-models').testModelConfig({ provider, baseUrl: cleanBaseUrl, modelId, apiKey: keyToUse, useCase });
      if (!testResult.ok) {
        return response.status(400).json({ error: '模型连通性测试未通过，已保留原有有效配置：' + (testResult.error || '未知错误'), testResult });
      }
    }
    const nowIso = new Date().toISOString();
    const row = {
      slug: targetSlug,
      display_name: String(displayName).trim().slice(0, 120),
      provider,
      base_url: cleanBaseUrl,
      model_id: String(modelId).trim().slice(0, 160),
      use_case: useCase,
      enabled: enabled !== false,
      capabilities: capabilities && typeof capabilities === 'object' ? capabilities : {},
      version_label: versionLabel ? String(versionLabel).trim().slice(0, 80) : (testResult.modelVersion || modelId),
      override_of: overrideOf ? String(overrideOf).trim().slice(0, 100) : null,
      last_test_ok: testResult.ok,
      last_tested_at: nowIso,
      last_test_error: testResult.ok ? null : (testResult.error || null),
      updated_by: session?.username || 'admin',
      updated_at: nowIso
    };
    row.api_key_enc = encryptedKey;

    const saveRes = await supabaseRest(env, '/rest/v1/gpaway_ai_model_configs?on_conflict=slug', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: row
    });
    if (!saveRes.ok) throw new Error('Model config save failed');
    const [saved] = await saveRes.json();
    delete saved.api_key_enc;
    return response.json({ ok: true, model: saved, testResult });
  }

  if (request.method === 'POST' && action === 'ai-model-toggle') {
    const { slug, enabled, displayName, provider = 'scnet', modelId, useCase = 'chat' } = request.body || {};
    if (!slug || typeof enabled !== 'boolean') return response.status(400).json({ error: '参数无效。' });
    const row = {
      slug: String(slug).slice(0, 100),
      display_name: String(displayName || slug).slice(0, 120),
      provider: ['scnet', 'deepseek', 'custom'].includes(provider) ? provider : 'scnet',
      model_id: String(modelId || slug).slice(0, 160),
      use_case: ['chat', 'admin_archive', 'embedding'].includes(useCase) ? useCase : 'chat',
      enabled,
      updated_by: session?.username || 'admin',
      updated_at: new Date().toISOString()
    };
    const toggleRes = await supabaseRest(env, '/rest/v1/gpaway_ai_model_configs?on_conflict=slug', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: row
    });
    if (!toggleRes.ok) throw Error('Model toggle failed');
    return response.json({ ok: true, slug, enabled });
  }

  if (request.method === 'POST' && action === 'ai-model-delete') {
    const { slug } = request.body || {};
    if (typeof slug !== 'string' || !/^[a-zA-Z0-9:_./-]{2,100}$/.test(slug)) return response.status(400).json({ error: '无效的模型标识。' });
    const deleteRes = await supabaseRest(env, `/rest/v1/gpaway_ai_model_configs?or=(slug.eq.${encodeURIComponent(slug)},override_of.eq.${encodeURIComponent(slug)})`, {
      method: 'DELETE'
    });
    if (!deleteRes.ok) throw Error('Model delete failed');
    return response.json({ ok: true });
  }

  if (request.method === 'POST' && action === 'ai-provider-settings') {
    const { provider = 'scnet', enabled, budgetLimitUsd, autoStopOnBudget, voucherStatus, voucherNote, voucherExpiresAt, defaultChatModel, defaultArchiveModel, defaultEmbeddingModel } = request.body || {};
    if (!['scnet', 'deepseek', 'custom'].includes(provider)) return response.status(400).json({ error: '无效提供商。' });
    const patch = { updated_by: session?.username || 'admin', updated_at: new Date().toISOString() };
    if (typeof enabled === 'boolean') patch.enabled = enabled;
    if (budgetLimitUsd !== undefined && Number.isFinite(Number(budgetLimitUsd)) && Number(budgetLimitUsd) >= 0) patch.budget_limit_usd = Number(budgetLimitUsd);
    if (typeof autoStopOnBudget === 'boolean') patch.auto_stop_on_budget = autoStopOnBudget;
    if (voucherStatus && ['unverified', 'active', 'exhausted', 'expired'].includes(voucherStatus)) patch.voucher_status = voucherStatus;
    if (voucherNote !== undefined) patch.voucher_note = String(voucherNote || '').slice(0, 300);
    if (voucherExpiresAt !== undefined) patch.voucher_expires_at = voucherExpiresAt || null;
    if (defaultChatModel !== undefined) patch.default_chat_model = defaultChatModel || null;
    if (defaultArchiveModel !== undefined) patch.default_archive_model = defaultArchiveModel || null;
    if (defaultEmbeddingModel !== undefined) patch.default_embedding_model = defaultEmbeddingModel || null;
    const r = await supabaseRest(env, `/rest/v1/gpaway_ai_provider_state?provider=eq.${encodeURIComponent(provider)}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: patch
    });
    if (!r.ok) return response.status(503).json({ error: '保存提供商配置失败。' });
    const [state] = await r.json();
    return response.json({ ok: true, state });
  }

  if (request.method === 'POST' && action === 'ai-reset-all') {
    if (!session?.username || request.body?.confirm !== 'reset-all-usage') return response.status(400).json({error:'请确认重置全员额度'});
    const result = await supabaseRest(env,'/rest/v1/rpc/gpaway_reset_all_ai_usage',{
      method:'POST',body:{p_admin:session.username}
    });
    if(!result.ok || !await result.json()) throw Error('Quota reset failed');
    return response.json({ok:true});
  }
  if (request.method === 'POST' && action === 'ai-token-limits') {
    const values = request.body || {};
    if (!tiers.every(t => validLimit(values[t]))) return response.status(400).json({error:'请输入 0 至 10 亿之间的整数 Token 额度。'});
    const settings = Object.fromEntries(tiers.map(t=>[t,values[t]]));
    const limits = await tokenLimits(env, {
      method:'PATCH', headers:{Prefer:'return=representation'},
      body:{...settings,updated_by:session.username,updated_at:new Date().toISOString()}
    });
    return response.json({ok:true,limits});
  }
  if (request.method === 'GET' && action === 'ai-overview') {
    const includeLogs = request.query?.includeLogs === '1';
    const [summaryRes, logsRes, costMap, limits] = await Promise.all([
      supabaseRest(env, '/rest/v1/rpc/gpaway_admin_ai_summary', { method: 'POST', body: {} }),
      includeLogs
        ? supabaseRest(env, '/rest/v1/rpc/gpaway_admin_ai_recent_logs', { method: 'POST', body: { p_limit: 50 } })
        : Promise.resolve(null),
      fetchUserCostMap(env).catch(() => new Map()), tokenLimits(env)
    ]);
    if (!summaryRes.ok) throw new Error('AI summary lookup failed');
    const rawAccounts = await summaryRes.json();
    const rawLogs = logsRes && logsRes.ok ? await logsRes.json() : [];

    const accounts = Array.isArray(rawAccounts) ? rawAccounts.map(row => formatAccountRow(row, limits, costMap.get(row.user_id) || 0)) : [];
    const recentLogs = Array.isArray(rawLogs) ? rawLogs.map(formatLogRow) : [];
    const todayKey = getShanghaiDayKey();

    let totalCalls = 0;
    let todayCalls = 0;
    let successCalls = 0;
    let errorCalls = 0;
    let totalTokens = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let reasoningTokens = 0;
    let cacheHitTokens = 0;
    let activeAccounts = 0;
    let unlimitedAccounts = 0;
    let customAccounts = 0;
    let proAccounts = 0;

    for (const acc of accounts) {
      totalCalls += acc.totalCalls;
      todayCalls += acc.todayCalls;
      successCalls += acc.successCalls;
      errorCalls += acc.errorCalls;
      totalTokens += acc.totalTokens;
      promptTokens += acc.promptTokens;
      completionTokens += acc.completionTokens;
      reasoningTokens += acc.reasoningTokens;
      cacheHitTokens += acc.cacheHitTokens;
      if (acc.totalCalls > 0) activeAccounts++;
      if (acc.unlimited) unlimitedAccounts++;
      else if (acc.dailyLimit !== null) customAccounts++;
      if (acc.hasPro) proAccounts++;
    }

    if (includeLogs) {
      const recentTodayCalls = recentLogs.filter(l => l.createdAt && getShanghaiDayKey(l.createdAt) === todayKey).length;
      if (recentTodayCalls > todayCalls) todayCalls = recentTodayCalls;
    }

    return response.json({
      ok: true,
      totals: {
        totalCalls,
        todayCalls,
        successCalls,
        errorCalls,
        totalTokens,
        promptTokens,
        completionTokens,
        reasoningTokens,
        cacheHitTokens,
        activeAccounts,
        totalAccounts: accounts.length,
        unlimitedAccounts,
        customAccounts,
        proAccounts
      },
      limits, accounts,
      recentLogs,
      logsLoaded: includeLogs
    });
  }

  if (request.method === 'GET' && action === 'ai-recent-logs') {
    const rawLimit = parseInt(request.query?.limit, 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 50;
    const logsRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_admin_ai_recent_logs', {
      method: 'POST',
      body: { p_limit: limit }
    });
    if (!logsRes.ok) throw new Error('AI logs lookup failed');
    const rawLogs = await logsRes.json();
    return response.json({
      ok: true,
      recentLogs: Array.isArray(rawLogs) ? rawLogs.map(formatLogRow) : []
    });
  }

  if (request.method === 'GET' && action === 'ai-user-detail') {
    const userId = String(request.query?.userId || '').trim();
    if (!UUID_RE.test(userId)) {
      return response.status(400).json({ error: '无效的用户 ID。' });
    }
    const [match, logsRes, costMap, limits] = await Promise.all([
      fetchUserSummaryFast(env, userId),
      supabaseRest(env, '/rest/v1/rpc/gpaway_admin_ai_user_logs', {
        method: 'POST',
        body: { p_user_id: userId, p_limit: 120 }
      }),
      fetchUserCostMap(env, userId).catch(() => new Map()), tokenLimits(env)
    ]);
    if (!match) {
      return response.status(404).json({ error: '未找到该账号记录。' });
    }
    const rawLogs = logsRes.ok ? await logsRes.json() : [];
    const logs = Array.isArray(rawLogs) ? rawLogs.map(formatLogRow) : [];
    return response.json({ ok: true, account: formatAccountRow(match, limits, costMap.get(userId) || 0), logs });
  }

  if (request.method === 'POST' && action === 'ai-set-quota') {
    const { userId, mode, dailyLimit, resetToday, note } = request.body || {};
    if (typeof userId !== 'string' || !UUID_RE.test(userId)) {
      return response.status(400).json({ error: '无效的用户 ID。' });
    }
    if (!['default', 'custom', 'unlimited'].includes(mode)) {
      return response.status(400).json({ error: '无效的配额模式。' });
    }
    let parsedLimit = null;
    if (mode === 'custom') {
      const num = dailyLimit;
      if (!validLimit(num)) {
        return response.status(400).json({ error: '请输入 0 至 10 亿之间的整数 Token 额度。' });
      }
      parsedLimit = num;
    }
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 240) : null;

    const rpcRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_admin_set_ai_quota', {
      method: 'POST',
      body: {
        p_admin_username: session?.username || 'admin',
        p_user_id: userId,
        p_mode: mode,
        p_daily_limit: parsedLimit,
        p_reset_today: resetToday === true,
        p_note: cleanNote
      }
    });
    if (!rpcRes.ok) throw new Error('AI quota update failed');
    const result = await rpcRes.json();
    if (result?.error === 'missing') return response.status(404).json({ error: '未找到该账号。' });
    if (result?.error === 'invalid') return response.status(400).json({ error: '配额参数无效。' });
    return response.json({
      ok: true,
      quota: {
        ...result,
        updatedAtFormatted: result?.updated_at ? formatBeijingTime(result.updated_at) : null
      }
    });
  }

  return response.status(400).json({ error: '不支持的 AI 管理操作。' });
}

module.exports = { handleAdminAi };