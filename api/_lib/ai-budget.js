'use strict'
const { randomUUID } = require('node:crypto')
const { supabaseRest } = require('./supabase')

const DEFAULT_FX_CNY_PER_USD = 7.25
const FX_CACHE_TTL_MS = 6 * 3600_000
let fxCache = { at: 0, rate: DEFAULT_FX_CNY_PER_USD, source: 'conservative_fallback' }

// 读取算力预算配置。
function getScnetBudgetEnv() {
  const rawLimit = Number(process.env.SCNET_BUDGET_LIMIT)
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 100
  const currency = String(process.env.SCNET_BUDGET_CURRENCY || 'USD').trim().toUpperCase() || 'USD'
  return { limit, currency }
}

/**
 * Fetch verifiable USD/CNY exchange rate with conservative fallback (never 0).
 */
// 获取美元兑人民币汇率。
async function getFxRateCnyPerUsd(env) {
  if (Date.now() - fxCache.at < FX_CACHE_TTL_MS && fxCache.source !== 'conservative_fallback') {
    return fxCache
  }
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(4000)
    })
    if (res.ok) {
      const data = await res.json()
      const cny = Number(data?.rates?.CNY)
      if (Number.isFinite(cny) && cny > 4 && cny < 15) {
        fxCache = { at: Date.now(), rate: Number(cny.toFixed(4)), source: 'open.er-api.com' }
        if (env?.serviceKey) {
          supabaseRest(env, '/rest/v1/gpaway_ai_provider_state?provider=eq.scnet', {
            method: 'PATCH',
            body: {
              fx_rate_cny_per_usd: fxCache.rate,
              fx_source: fxCache.source,
              fx_updated_at: new Date().toISOString()
            }
          }).catch(() => {})
        }
        return fxCache
      }
    }
  } catch {}
  // Read last persisted FX rate from DB if available
  if (env?.serviceKey) {
    try {
      const r = await supabaseRest(env, '/rest/v1/gpaway_ai_provider_state?provider=eq.scnet&select=fx_rate_cny_per_usd,fx_source,fx_updated_at')
      if (r.ok) {
        const [row] = await r.json()
        if (Number(row?.fx_rate_cny_per_usd) > 4 && Number(row?.fx_rate_cny_per_usd) < 15) {
          fxCache = { at: Date.now(), rate: Number(row.fx_rate_cny_per_usd), source: row.fx_source || 'db_cached' }
          return fxCache
        }
      }
    } catch {}
  }
  // Conservative rate: lower CNY-per-USD makes CNY charges convert to slightly HIGHER USD cost (safer budget cap)
  return { at: Date.now(), rate: 7.0, source: 'conservative_estimate_7.0' }
}

// Conservative fallback pricing per 1M tokens when upstream does not publish pricing (never zero!)
// 确定模型单价。
function resolveModelPricing(provider, modelId, capabilities = {}) {
  const custom = capabilities?.pricing
  if (custom && Number(custom.input_per_1m) >= 0 && Number(custom.output_per_1m) >= 0 &&
      (Number(custom.input_per_1m) > 0 || Number(custom.output_per_1m) > 0)) {
    return {
      currency: String(custom.currency || (provider === 'deepseek' ? 'CNY' : 'CNY')).toUpperCase(),
      inputPer1M: Number(custom.input_per_1m),
      cachedPer1M: Number(custom.cached_per_1m ?? custom.input_per_1m),
      outputPer1M: Number(custom.output_per_1m),
      source: 'admin_configured'
    }
  }
  const id = String(modelId || '').toLowerCase()
  if (provider === 'deepseek' || id.includes('deepseek-v4') || id.includes('deepseek-flash')) {
    if (id.includes('pro')) {
      return { currency: 'CNY', inputPer1M: 9, cachedPer1M: 0.3, outputPer1M: 27, source: 'official_rate_peak' }
    }
    if (id.includes('reasoner') || id.includes('r1')) {
      return { currency: 'CNY', inputPer1M: 4, cachedPer1M: 1, outputPer1M: 16, source: 'official_rate' }
    }
    if (id.includes('chat') || id.includes('v3') || id.includes('flash')) {
      return { currency: 'CNY', inputPer1M: 2, cachedPer1M: 0.04, outputPer1M: 8, source: 'official_rate_peak' }
    }
  }
  if (id.includes('embed') || id.includes('bge') || id.includes('text-embedding')) {
    return { currency: 'CNY', inputPer1M: 0.7, cachedPer1M: 0.7, outputPer1M: 0, source: 'conservative_estimate' }
  }
  if (id.includes('72b') || id.includes('671b') || id.includes('405b') || id.includes('pro') || id.includes('vl')) {
    return { currency: 'CNY', inputPer1M: 8, cachedPer1M: 2, outputPer1M: 24, source: 'conservative_estimate' }
  }
  return { currency: 'CNY', inputPer1M: 4, cachedPer1M: 1, outputPer1M: 12, source: 'conservative_estimate' }
}

/**
 * Calculate token cost in original currency, CNY nano-units, and USD micro-units.
 * Never returns 0 when tokens > 0!
 */
// 根据用量计算调用费。
function calculateCallCost({ provider, modelId, capabilities, promptTokens = 0, cacheHitTokens = 0, completionTokens = 0, fxRate = DEFAULT_FX_CNY_PER_USD, fxSource = 'conservative_estimate' }) {
  const p = resolveModelPricing(provider, modelId, capabilities)
  const inTok = Math.max(0, Number(promptTokens) || 0)
  const hitTok = Math.min(inTok, Math.max(0, Number(cacheHitTokens) || 0))
  const outTok = Math.max(0, Number(completionTokens) || 0)
  const originalCost = ((hitTok * p.cachedPer1M) + ((inTok - hitTok) * p.inputPer1M) + (outTok * p.outputPer1M)) / 1_000_000
  const safeOriginal = (inTok + outTok > 0 && originalCost <= 0) ? 0.0001 : originalCost
  const safeFx = Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 7.0
  let costUsd = safeOriginal
  let costCny = safeOriginal
  if (p.currency === 'CNY') {
    costUsd = safeOriginal / safeFx
    costCny = safeOriginal
  } else if (p.currency === 'USD') {
    costUsd = safeOriginal
    costCny = safeOriginal * safeFx
  } else {
    // Unknown currency: treat conservatively 1:1 with USD
    costUsd = safeOriginal
    costCny = safeOriginal * safeFx
  }
  return {
    originalCost: Number(safeOriginal.toFixed(8)),
    originalCurrency: p.currency,
    costUsdMicros: Math.max(inTok + outTok > 0 ? 1 : 0, Math.round(costUsd * 1_000_000)),
    costNanoCny: Math.max(inTok + outTok > 0 ? 1 : 0, Math.round(costCny * 1_000_000_000)),
    fxRate: safeFx,
    fxSource,
    pricingSource: p.source
  }
}

// 以微美元估计预留金额。
function estimateReserveUsdMicros(taskType = 'student_chat', maxTokens = 2000) {
  if (taskType === 'kb_embedding') return 5_000 // $0.005
  if (taskType === 'admin_test') return 5_000
  if (taskType === 'admin_archive') return 30_000 // $0.03
  return Math.max(10_000, Math.min(250_000, Math.round((Number(maxTokens) || 2000) * 12)))
}

// 读取服务商状态。
async function getProviderState(env, provider = 'scnet') {
  if (!env?.serviceKey) return null
  const r = await supabaseRest(env, `/rest/v1/gpaway_ai_provider_state?provider=eq.${encodeURIComponent(provider)}&limit=1`)
  if (!r.ok) return null
  const rows = await r.json()
  return rows?.[0] || null
}

// 预留本次请求预算。
async function reserveScnetBudget(env, { requestId = randomUUID(), taskType = 'student_chat', model = '', maxTokens = 2000, userId = null, admin = null }) {
  const budgetEnv = getScnetBudgetEnv()
  const fx = await getFxRateCnyPerUsd(env)
  let limitUsd = budgetEnv.limit
  if (budgetEnv.currency === 'CNY') limitUsd = budgetEnv.limit / fx.rate
  const limitMicros = Math.round(limitUsd * 1_000_000)
  const estMicros = estimateReserveUsdMicros(taskType, maxTokens)

  if (!env?.serviceKey) {
    return { allowed: true, reason: 'no_db_env', requestId, fx, limitUsd }
  }
  const res = await supabaseRest(env, '/rest/v1/rpc/gpaway_scnet_budget_reserve', {
    method: 'POST',
    body: {
      p_request_id: requestId,
      p_task_type: taskType,
      p_model: String(model || ''),
      p_estimated_usd_micros: estMicros,
      p_limit_usd_micros: limitMicros,
      p_user_id: userId,
      p_admin: admin
    }
  })
  if (!res.ok) {
    // 预算状态无法确认，当前请求不继续发送模型内容。
    return { allowed: false, reason: 'budget_check_unavailable', requestId, fx, limitUsd }
  }
  const data = await res.json()
  return { ...data, requestId, fx, limitUsd }
}

// 按实际用量结算。
async function settleScnetBudget(env, requestId, costInfo, usage = {}) {
  if (!env?.serviceKey || !requestId) return { ok: false }
  const prompt = Math.max(0, Math.trunc(Number(usage.prompt_tokens) || 0))
  const completion = Math.max(0, Math.trunc(Number(usage.completion_tokens) || 0))
  const reasoning = Math.max(0, Math.trunc(Number(usage.reasoning_tokens ?? usage.completion_tokens_details?.reasoning_tokens) || 0))
  const cacheHit = Math.max(0, Math.trunc(Number(usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens) || 0))
  const total = Math.max(0, Math.trunc(Number(usage.total_tokens) || (prompt + completion)))

  const res = await supabaseRest(env, '/rest/v1/rpc/gpaway_scnet_budget_settle', {
    method: 'POST',
    body: {
      p_request_id: requestId,
      p_actual_usd_micros: costInfo.costUsdMicros,
      p_original_cost: costInfo.originalCost,
      p_original_currency: costInfo.originalCurrency,
      p_fx_rate: costInfo.fxRate,
      p_fx_source: costInfo.fxSource,
      p_pricing_source: costInfo.pricingSource,
      p_prompt: prompt,
      p_completion: completion,
      p_reasoning: reasoning,
      p_cache: cacheHit,
      p_total: total
    }
  })
  if (!res.ok) return { ok: false }
  return res.json().catch(() => ({ ok: false }))
}

// 释放未使用的预留预算。
async function releaseScnetBudget(env, requestId) {
  if (!env?.serviceKey || !requestId) return { ok: false }
  const res = await supabaseRest(env, '/rest/v1/rpc/gpaway_scnet_budget_release', {
    method: 'POST',
    body: { p_request_id: requestId }
  })
  if (!res.ok) return { ok: false }
  return res.json().catch(() => ({ ok: false }))
}

/**
 * Check SCNet official balance only when an officially documented endpoint responds.
 * Never fabricates official balance or voucher status.
 */
// 查询算力平台状态。
async function fetchScnetOfficialStatus() {
  const apiKey = process.env.SCNET_API_KEY?.trim()
  if (!apiKey) {
    return { configured: false, available: false, voucherStatus: 'unverified', note: '未配置 SCNET_API_KEY' }
  }
  const candidates = process.env.SCNET_BASE_URL?.trim()
    ? [process.env.SCNET_BASE_URL.trim().replace(/\/+$/, '')]
    : ['https://api.scnet.ai/api/llm/v1', 'https://api.scnet.cn/api/llm/v1']
  let lastStatus = null
  for (const baseUrl of candidates) {
    try {
      const res = await fetch(baseUrl + '/models', {
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(6000)
      })
      if (res.ok) {
        return {
          configured: true,
          available: true,
          httpStatus: res.status,
          baseUrl,
          officialBalanceAvailable: false,
          voucherStatus: 'unverified',
          note: 'SCNet API 连接正常。SCNet 当前公开 API 未返回官方代金券余额，系统按累计预算上限进行保守估算与预留控制。'
        }
      }
      lastStatus = res.status
    } catch {
      // 仅报告连通性，服务端异常可能包含请求地址或凭据。
    }
  }
  return {
    configured: true,
    available: false,
    ...(lastStatus !== null ? { httpStatus: lastStatus } : {}),
    officialBalanceAvailable: false,
    voucherStatus: 'unverified',
    note: lastStatus !== null
      ? `SCNet API 响应异常 (HTTP ${lastStatus})`
      : 'SCNet 连接超时或网络不可用。'
  }
}

module.exports = {
  getScnetBudgetEnv,
  getFxRateCnyPerUsd,
  resolveModelPricing,
  calculateCallCost,
  getProviderState,
  reserveScnetBudget,
  settleScnetBudget,
  releaseScnetBudget,
  fetchScnetOfficialStatus
}