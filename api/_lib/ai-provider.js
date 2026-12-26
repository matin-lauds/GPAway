'use strict'
const { randomUUID } = require('node:crypto')
const { estimateInput } = require('./ai-guard')
const { getModelRegistry, resolveCredentials, findFallbackModel } = require('./ai-models')
const { assertSafeOutboundUrl } = require('./ai-crypto')
const {
  reserveScnetBudget,
  settleScnetBudget,
  releaseScnetBudget,
  calculateCallCost,
  getFxRateCnyPerUsd
} = require('./ai-budget')

// 推理标记可能跨越多个事件。每次只暂存未完成的标记，不缓存推理文本。
function thinkingFilter() {
  let pending = '', depth = 0
  // 只交付标记外的正文，未闭合的推理块在流结束时直接丢弃。
  return function visible(text, final = false) {
    const source = pending + text
    pending = ''
    let start = 0, output = ''
    for (const match of source.matchAll(/<(\/?)think>/gi)) {
      if (!depth) output += source.slice(start, match.index)
      depth = match[1] ? Math.max(0, depth - 1) : depth + 1
      start = match.index + match[0].length
    }
    const last = source.lastIndexOf('<')
    if (!final && last >= start && source.length - last < 8) {
      const tag = source.slice(last).toLowerCase()
      if ('<think>'.startsWith(tag) || '</think>'.startsWith(tag)) pending = source.slice(last)
    }
    return depth ? output : output + source.slice(start, source.length - pending.length)
  }
}

// 移除推理标记。
function stripThinkingTags(text) {
  return thinkingFilter()(String(text || ''), true).trim()
}

/**
 * Map GPAway reasoning effort slider to provider-compatible parameters without exposing hidden CoT.
 */
// 构造推理参数。
function buildReasoningParams(modelEntry, requestedEffort) {
  const supported = Array.isArray(modelEntry?.capabilities?.reasoning_levels)
    ? modelEntry.capabilities.reasoning_levels
    : ['off']
  const effort = supported.includes(requestedEffort) ? requestedEffort : (supported.includes('off') ? 'off' : supported[0])
  if (modelEntry?.provider === 'deepseek') {
    if (effort === 'off') return { effort: 'off', params: { thinking: { type: 'disabled' } } }
    return { effort, params: { thinking: { type: 'enabled' }, reasoning_effort: effort } }
  }
  // OpenAI/SCNet compatible models
  if (effort === 'off') return { effort: 'off', params: {} }
  return { effort, params: { reasoning_effort: effort } }
}

// 判断响应状态是否允许切换备用模型。
function shouldFallbackStatus(status) {
  return status === 401 || status === 402 || status === 403 || status === 404 || status === 408 || status === 429 || status >= 500
}

// 提取令牌用量。
function extractUsage(u) {
  if (!u || typeof u !== 'object') return null
  const prompt_tokens = Math.max(0, Math.trunc(Number(u.prompt_tokens) || 0))
  const completion_tokens = Math.max(0, Math.trunc(Number(u.completion_tokens) || 0))
  const reasoning_tokens = Math.max(0, Math.trunc(Number(u.completion_tokens_details?.reasoning_tokens) || 0))
  const prompt_cache_hit_tokens = Math.max(0, Math.trunc(Number(u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens) || 0))
  const total_tokens = Math.max(0, Math.trunc(Number(u.total_tokens) || (prompt_tokens + completion_tokens)))
  return { prompt_tokens, completion_tokens, reasoning_tokens, prompt_cache_hit_tokens, total_tokens }
}

// 解析流式回复事件。
async function parseSseCompletionStream(res, { onDelta, signal }) {
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let modelVersion = ''
  let usage = null
  let finishReason = null
  const toolCallsMap = new Map()
  const visible = thinkingFilter()
  // 流式回调和最终响应共享相同的过滤结果。
  function emit(text, final = false) {
    const piece = visible(text, final)
    if (!piece) return
    content += piece
    if (onDelta) onDelta(piece)
  }

  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {})
      throw Object.assign(new Error('generation_aborted'), { name: 'AbortError' })
    }
    const { value, done } = await reader.read()
    buffer += done ? decoder.decode() + '\n' : decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() || ''
    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line || !line.startsWith('data:')) continue
      const dataStr = line.slice(5).trim()
      if (dataStr === '[DONE]') continue
      let chunk
      try { chunk = JSON.parse(dataStr) } catch { continue }
      if (chunk.model && !modelVersion) modelVersion = chunk.model
      if (chunk.usage) usage = extractUsage(chunk.usage)
      const choice = chunk.choices?.[0]
      if (!choice) continue
      if (choice.finish_reason) finishReason = choice.finish_reason
      const delta = choice.delta || {}
      // NEVER forward delta.reasoning_content to the client!
      if (typeof delta.content === 'string' && delta.content) emit(delta.content)
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0
          const cur = toolCallsMap.get(idx) || { id: tc.id || `call_${idx}`, type: 'function', function: { name: '', arguments: '' } }
          if (tc.id) cur.id = tc.id
          if (tc.function?.name) cur.function.name += tc.function.name
          if (tc.function?.arguments) cur.function.arguments += tc.function.arguments
          toolCallsMap.set(idx, cur)
        }
      }
    }
    if (done) break
  }
  emit('', true)
  return {
    content,
    toolCalls: [...toolCallsMap.values()],
    usage,
    finishReason,
    modelVersion
  }
}

/**
 * Unified model invocation with SCNet-first priority, budget enforcement,
 * real streaming, capability checking, and DeepSeek official fallback.
 */
// 调用对话模型。
async function invokeChatModel(env, {
  authorizedProviders = null,
  onEmptyUsage = null,
  tokenCap = null,
  requestedSlug,
  useCase = 'chat',
  taskType = 'student_chat',
  messages,
  tools = null,
  toolChoice = undefined,
  effort = 'off',
  maxTokens = 2400,
  requireVision = false,
  stream = false,
  onDelta = null,
  signal = null,
  userId = null,
  admin = null,
  requestId = randomUUID()
}) {
  const registry = await getModelRegistry(env)
  const rawModels = registry._rawModels.filter(m=>m.effective_enabled && m.capabilities?.type==='chat' && (!authorizedProviders || authorizedProviders.includes(m.provider)))
  if(!rawModels.length) throw Object.assign(Error('已授权的模型暂不可用，请稍后重试'),{status:503})
  const requireTools = Array.isArray(tools) && tools.length > 0

  // Resolve requested model or default for useCase
  let primary = rawModels.find(m => m.slug === requestedSlug || m.model_id === requestedSlug)
  const missing=!!requestedSlug&&!primary
  if (!primary) {
    const defSlug = registry.defaults[useCase] || registry.defaults.chat
    primary = rawModels.find(m => m.slug === defSlug)
  }
  if (!primary) {
    primary = rawModels.find(m => m.capabilities?.type === 'chat' && m.effective_enabled)
  }

  let fallbackInfo = missing?{reason:'model_unavailable',message:'所选模型暂不可用，已切换至 '+primary.display_name}:null
  let selected = primary

  // Validate capability of primary model
  if (selected && requireVision && !selected.capabilities?.vision) {
    const altVision = rawModels.find(m => m.effective_enabled && m.capabilities?.type === 'chat' && m.capabilities?.vision && (!requireTools || m.capabilities?.tools))
    if (altVision) {
      fallbackInfo = {
        fromProvider: selected.provider,
        fromModel: selected.model_id,
        reason: 'selected_model_no_vision',
        message: `${selected.display_name} 不支持图片视觉分析，已自动切换至 ${altVision.display_name}。`
      }
      selected = altVision
    } else {
      throw Object.assign(new Error('当前可用模型不支持图片视觉识别，未静默丢弃图片。请在管理员后台启用支持视觉的模型后再试。'), { status: 400, code: 'vision_unsupported' })
    }
  }

  // 尝试单次模型请求。
  async function attemptCall(modelEntry, attemptRequestId, stripOptional = null) {
    const callLimit=tokenCap?Math.min(maxTokens,tokenCap()):maxTokens
    if(!Number.isSafeInteger(callLimit)||callLimit<128)throw Object.assign(Error('quota'),{code:'quota'})
    const creds = resolveCredentials(modelEntry)
    if (!creds) throw Object.assign(new Error('provider_key_missing'), { status: 503, canFallback: true })
    if (modelEntry.provider === 'custom') {
      await assertSafeOutboundUrl(creds.baseUrl)
    }

    let reservation = null
    if (modelEntry.provider === 'scnet') {
      reservation = await reserveScnetBudget(env, {
        requestId: attemptRequestId,
        taskType,
        model: modelEntry.model_id,
        maxTokens:callLimit,
        userId,
        admin
      })
      if (reservation?.allowed !== true || reservation.reason === 'no_db_env') {
        // 只有明确的额度耗尽才能降级，预算校验失败时禁止向任何供应商发送内容。
        const reason = reservation?.reason
        if (reservation?.allowed === false && ['budget_limit_reached','voucher_exhausted'].includes(reason)) {
          throw Object.assign(Error('quota'), { status: 402, code: 'quota', canFallback: true, reason })
        }
        const canFallback = reservation?.allowed === false && ['provider_disabled','voucher_expired'].includes(reason)
        throw Object.assign(Error('budget_unavailable'), { status: 503, canFallback, reason })
      }
    }

    const { effort: appliedEffort, params: reasoningParams } = stripOptional?.has('reasoning')
      ? { effort: 'off', params: {} }
      : buildReasoningParams(modelEntry, effort)
    const allowTools = requireTools && modelEntry.capabilities?.tools
    const useStream=stream && modelEntry.capabilities.streaming!==false && !stripOptional?.has('stream')
    const body = {
      model: modelEntry.model_id,
      messages,
      max_tokens: callLimit,
      ...reasoningParams,
      ...(allowTools ? { tools, ...(toolChoice ? { tool_choice: toolChoice } : {}) } : {}),
      ...(useStream ? {stream:true,...(stripOptional?.has('usage')?{}:{stream_options:{include_usage:true}})} : {})
    }

    const timeoutSignal = AbortSignal.timeout(maxTokens > 2500 ? 85_000 : 55_000)
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal

    let res
    try {
      res = await fetch(creds.baseUrl + '/chat/completions', {
        method: 'POST',
        redirect: 'error',
        signal: combinedSignal,
        headers: {
          Authorization: 'Bearer ' + creds.apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      })
    } catch (err) {
      if (reservation) await releaseScnetBudget(env, attemptRequestId).catch(() => {})
      if (signal?.aborted) throw Object.assign(new Error('generation_aborted'), { name: 'AbortError' })
      throw Object.assign(new Error(err?.message || 'network_error'), { status: 504, canFallback: true })
    }

    if (!res.ok) {
      if (reservation) await releaseScnetBudget(env, attemptRequestId).catch(() => {})
      const errText = await res.text().catch(() => '')
      const isRisk = /Content Exists Risk|content_filter|content_policy_violation|safety_violation|sensitive content/i.test(errText)
      if (isRisk) {
        throw Object.assign(new Error('filtered'), { status: 400, isRisk: true, rawError: errText })
      }
      await require('./model-health').recordFailure(env,modelEntry,res.status)
      if ([400,422].includes(res.status)) {
        const omit=new Set(stripOptional)
        if(/reasoning_effort|thinking/i.test(errText)&&Object.keys(reasoningParams).length)omit.add('reasoning')
        if(useStream&&/stream_options|include_usage/i.test(errText))omit.add('usage')
        else if(useStream&&/stream/i.test(errText))omit.add('stream')
        if(allowTools&&/tools?|tool_choice|function.?call/i.test(errText))
          throw Object.assign(Error('模型不支持工具调用'),{status:res.status,canFallback:true})
        if(omit.size>(stripOptional?.size||0))return attemptCall(modelEntry,randomUUID(),omit)
      }
      throw Object.assign(new Error(`HTTP ${res.status}`), {
        status: res.status,
        canFallback: shouldFallbackStatus(res.status),
        detail: errText.slice(0, 200)
      })
    }

    const fx = reservation?.fx || await getFxRateCnyPerUsd(env)
    let result
    if (stream && (res.headers.get('content-type') || '').includes('text/event-stream')) {
      result = await parseSseCompletionStream(res, { onDelta, signal: combinedSignal })
    } else {
      const data = await res.json()
      const choice = data?.choices?.[0]
      if (!choice) {
        if (reservation) await releaseScnetBudget(env, attemptRequestId).catch(() => {})
        throw Object.assign(new Error('empty_choices'), { status: 502, canFallback: true })
      }
      if (choice.finish_reason === 'content_filter') {
        if (reservation) await releaseScnetBudget(env, attemptRequestId).catch(() => {})
        throw Object.assign(new Error('filtered'), { status: 400, isRisk: true })
      }
      const rawContent = typeof choice.message?.content === 'string' ? choice.message.content : ''
      const content = stripThinkingTags(rawContent)
      if (stream && content && onDelta) onDelta(content)
      result = {
        content,
        toolCalls: Array.isArray(choice.message?.tool_calls) ? choice.message.tool_calls : [],
        usage: extractUsage(data.usage),
        finishReason: choice.finish_reason,
        modelVersion: data.model || modelEntry.model_id
      }
    }

    if(result.finishReason==='content_filter'){
      if(reservation)await releaseScnetBudget(env,attemptRequestId).catch(()=>{})
      throw Object.assign(Error('filtered'),{isRisk:true,status:400})
    }
    const usage = result.usage?.total_tokens > 0 ? result.usage : {
      prompt_tokens: estimateInput(messages, body.tools || null, true),
      completion_tokens: Math.ceil((result.content || '').length / 3),
      reasoning_tokens: 0,
      prompt_cache_hit_tokens: 0,
      total_tokens: 0
    }
    if (!usage.total_tokens) usage.total_tokens = usage.prompt_tokens + usage.completion_tokens

    const costInfo = calculateCallCost({
      provider: modelEntry.provider,
      modelId: modelEntry.model_id,
      capabilities: modelEntry.capabilities,
      promptTokens: usage.prompt_tokens,
      cacheHitTokens: usage.prompt_cache_hit_tokens,
      completionTokens: usage.completion_tokens,
      fxRate: fx.rate,
      fxSource: fx.source
    })

    if (reservation) {
      await settleScnetBudget(env, attemptRequestId, costInfo, usage).catch(() => {})
    }

    if(!result.content?.trim()&&!result.toolCalls?.length){
      onEmptyUsage?.(usage,costInfo)
      throw Object.assign(Error('模型未返回有效内容'),{status:502,canFallback:true})
    }
    return {
      ...result,
      usage,
      costInfo,
      provider: modelEntry.provider,
      model: modelEntry.model_id,
      modelSlug: modelEntry.slug,
      modelLabel: modelEntry.display_name,
      modelVersion: modelEntry.version_label || result.modelVersion || modelEntry.model_id,
      effort: appliedEffort,
      fallbackInfo
    }
  }

  if (!selected) {
    throw Object.assign(new Error('暂无可用模型，请检查服务端 SCNET_API_KEY 或 DEEPSEEK_API_KEY 配置。'), { status: 503 })
  }

  const compatible=m=>(!requireVision||m.capabilities.vision)&&(!requireTools||m.capabilities.tools)
  if(requireTools&&!selected.capabilities.tools){
    const replacement=rawModels.find(m=>compatible(m)&&m.family===selected.family)||rawModels.find(compatible)
    if(!replacement)throw Object.assign(Error('当前没有支持此任务的工具模型'),{status:503})
    fallbackInfo={fromModel:selected.model_id,reason:'tools_unsupported',message:'此任务需要工具调用，已切换至 '+replacement.display_name}
    selected=replacement
  }
  const alternatives=rawModels.filter(m=>m.slug!==selected.slug&&compatible(m))
  const exact=alternatives.find(m=>m.slug===selected._fallback_slug)
  const siblings=alternatives.filter(m=>m.provider===selected.provider&&m.family===selected.family&&m.family!=='Other')
  const official=findFallbackModel(alternatives,{requireVision,requireTools,
    preferredTier:/pro|72b|671b|405b|large/i.test(selected.model_id)?'pro':'flash'}).model
  const backup=alternatives.find(m=>m.provider==='scnet'&&m.family==='DeepSeek')
  const candidates=[...new Set([selected,exact,...siblings.slice(0,2),official,backup].filter(Boolean))]
  let firstError
  let onlyQuota = true
  for(const candidate of candidates){
    if(signal?.aborted)throw Object.assign(Error('generation_aborted'),{name:'AbortError'})
    if(firstError){
      fallbackInfo={fromProvider:selected.provider,fromModel:selected.model_id,fromLabel:selected.display_name,
        reason:firstError.reason||('HTTP '+firstError.status),silent:false,
        message:selected.display_name+' 暂不可用，已切换至 '+candidate.display_name+'。'}
    }
    try{
      return await attemptCall(candidate,firstError?randomUUID():requestId)
    }catch(err){
      if(err.name==='AbortError'||err.isRisk||!err.canFallback)throw err
      if(err.code!=='quota')onlyQuota=false
      firstError??=err
    }
  }
  if(onlyQuota && firstError?.code==='quota')throw firstError
  throw Object.assign(Error('当前没有可用的兼容模型，请稍后重试。'),{status:503,code:'models_unavailable'})
}

module.exports = {
  invokeChatModel,
  stripThinkingTags,
  buildReasoningParams,
  extractUsage
}
