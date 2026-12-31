'use strict'
const { createHash } = require('node:crypto')
const { supabaseRest, getClientIp, formatBeijingTime } = require('./supabase')
const { sendAutomatedEmail } = require('./email')
const { requestLang } = require('./mail-locale')

const CURRENT_AI_CONSENT_VERSION = 'ai-v1.1'

const AI_CONSENT_POLICY = {
  version: CURRENT_AI_CONSENT_VERSION,
  effectiveDate: '2026-12-31',
  providers: [
    { id: 'scnet', name: 'SCNet 超算互联网模型服务', purpose: '授权的对话分析、文档处理与知识检索', policyUrl: 'https://www.scnet.cn/' },
    { id: 'deepseek', name: 'DeepSeek 官方模型服务', purpose: '授权的对话分析、按需查询公开院校信息与安全检查', policyUrl: 'https://cdn.deepseek.com/policies/zh-CN/deepseek-privacy-policy.html' }
  ],
  links: {
    terms: 'https://gpaway.cn/legal/terms',
    privacy: 'https://gpaway.cn/legal/privacy',
    portal: 'https://privacy.gpaway.cn/portal/ai'
  }
}

// 生成IP摘要。
function hashIp(ip) {
  if (!ip || ip === 'unknown') return null
  return createHash('sha256').update('gpaway-consent-ip:' + ip).digest('hex').slice(0, 24)
}

// 查询授权状态。
async function getConsentStatus(env, userId) {
  if (!env?.serviceKey || !userId) {
    return {
      consentValid: false,
      requiresReconsent: false,
      status: 'none',
      currentVersion: CURRENT_AI_CONSENT_VERSION,
      record: null,
      policy: AI_CONSENT_POLICY
    }
  }
  const r = await supabaseRest(
    env,
    `/rest/v1/gpaway_ai_consents?user_id=eq.${encodeURIComponent(userId)}&limit=1`
  )
  if (!r.ok) throw new Error('ai_consent_lookup_failed')
  const [row] = await r.json()
  if (!row) {
    return {
      consentValid: false,
      requiresReconsent: false,
      status: 'none',
      currentVersion: CURRENT_AI_CONSENT_VERSION,
      record: null,
      policy: AI_CONSENT_POLICY
    }
  }
  const versionCurrent = row.consent_version === CURRENT_AI_CONSENT_VERSION
  const granted = row.status === 'granted'
  const consentValid = granted && versionCurrent
  return {
    consentValid,
    requiresReconsent: granted && !versionCurrent,
    status: row.status,
    currentVersion: CURRENT_AI_CONSENT_VERSION,
    record: {
      consentVersion: row.consent_version,
      status: row.status,
      scopes: row.scopes || {},
      allowVisionRawImage: consentValid && row.allow_vision_raw_image === true,
      authorizedProviders: row.authorized_providers || ['scnet', 'deepseek'],
      grantedAt: row.granted_at,
      withdrawnAt: row.withdrawn_at,
      updatedAt: row.updated_at
    },
    policy: AI_CONSENT_POLICY
  }
}

/**
 * Server-side gate: MUST be called by every student AI endpoint before any model call,
 * attachment upload, or automated academic analysis.
 */
// 确认授权有效后才允许处理。
async function assertAiConsent(auth) {
  const state = await getConsentStatus(auth.env, auth.user.id)
  if (!state.consentValid) {
    return {
      ok: false,
      status: 403,
      body: {
        error: state.requiresReconsent ? 'ai_reconsent_required' : 'ai_consent_required',
        message: state.requiresReconsent
          ? 'AI 使用条款或第三方服务方式已更新，请重新确认授权后继续使用。'
          : '请先完成 Matins 首次启用授权后再使用此功能。',
        consentRequired: true,
        requiresReconsent: state.requiresReconsent,
        currentVersion: CURRENT_AI_CONSENT_VERSION
      }
    }
  }
  return { ok: true, consent: state.record }
}

// 写入后只认数据库实际返回的本人记录，避免权限或并发变化时误报成功。
async function consentSaved(response, userId, status, allowVisionRawImage) {
  if (!response.ok) return false
  const rows = await response.json().catch(() => null)
  if (!Array.isArray(rows) || rows.length !== 1) return false
  const row = rows[0]
  return row?.user_id === userId && row.status === status &&
    row.consent_version === CURRENT_AI_CONSENT_VERSION && row.allow_vision_raw_image === allowVisionRawImage
}

// 处理授权和撤回。
async function handleConsent(req, res, auth) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method === 'GET') {
    const status = await getConsentStatus(auth.env, auth.user.id)
    return res.json(status)
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).end()
  }
  const op = String(req.body?.op || '')
  const ua = String(req.headers['user-agent'] || '').slice(0, 300)
  const ipHash = hashIp(getClientIp(req))
  const nowIso = new Date().toISOString()

  if (op === 'grant') {
    const { accepted, version, allowVisionRawImage = false, scopes } = req.body || {}
    if (typeof allowVisionRawImage !== 'boolean' ||
        (allowVisionRawImage && (scopes?.original_media_upload === false || scopes?.vision_raw_image === false))) {
      return res.status(400).json({ error: '请确认原图分析授权选项。' })
    }
    if (accepted !== true) {
      return res.status(400).json({ error: '请先勾选明确同意选项。' })
    }
    if (version !== CURRENT_AI_CONSENT_VERSION) {
      return res.status(409).json({ error: '条款版本已更新，请刷新后重新阅读确认。', currentVersion: CURRENT_AI_CONSENT_VERSION })
    }
    if (scopes?.data_transfer_accepted !== true || scopes.disclaimer_accepted !== true ||
        (allowVisionRawImage && scopes.original_media_upload !== true)) {
      return res.status(400).json({ error: '请先开启所有必需的确认开关。' })
    }
    const cleanScopes = {
      academic_context: true,
      shared_kb_search: true,
      attachment_processing: true,
      third_party_providers: true,
      data_transfer_accepted: true,
      disclaimer_accepted: true,
      original_media_upload: allowVisionRawImage,
      vision_raw_image: allowVisionRawImage,
      public_research: 'automatic',
      account_changes: 'confirm_before_save'
    }
    const existing = await getConsentStatus(auth.env, auth.user.id)
    const auditAction = existing.record && existing.record.status === 'granted' ? 'reconfirm' : 'grant'

    const upRes = await supabaseRest(auth.env, '/rest/v1/gpaway_ai_consents', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: {
        user_id: auth.user.id,
        consent_version: CURRENT_AI_CONSENT_VERSION,
        status: 'granted',
        scopes: cleanScopes,
        allow_vision_raw_image: allowVisionRawImage,
        authorized_providers: ['scnet', 'deepseek'],
        granted_at: nowIso,
        withdrawn_at: null,
        updated_at: nowIso
      }
    })
    if (!await consentSaved(upRes, auth.user.id, 'granted', allowVisionRawImage)) return res.status(503).json({ error: '无法保存授权记录，请重试。' })
    await supabaseRest(auth.env, '/rest/v1/gpaway_ai_consent_audit', {
      method: 'POST',
      body: {
        user_id: auth.user.id,
        action: auditAction,
        consent_version: CURRENT_AI_CONSENT_VERSION,
        scopes: cleanScopes,
        user_agent: ua,
        ip_hash: ipHash
      }
    }).catch(() => {})
    await require('./account-activity').recordAccountActivity(auth.env, req, {
      userId: auth.user.id,
      category: 'ai',
      action: auditAction === 'reconfirm' ? 'ai_consent_reconfirm' : 'ai_consent_grant',
      detail: { allowVisionRawImage },
      createdAt: nowIso
    }).catch(() => {})
    if (auth.user?.email && !require('./qa-account').isQaAccount(auth.user)) {
      await sendAutomatedEmail(auth.env, {
        eventKey: `ai_consent_granted:${auth.user.id}:${CURRENT_AI_CONSENT_VERSION}:${nowIso}`,
        eventType: 'ai_consent_granted',
        to: auth.user.email,
        lang: requestLang(req),
        variables: {
          email: auth.user.email,
          consented_at: formatBeijingTime(nowIso),
          portal_url: 'https://privacy.gpaway.cn/portal/ai'
        }
      }).catch(() => {})
    }
    return res.json(await getConsentStatus(auth.env, auth.user.id))
  }

  if (op === 'withdraw') {
    const upRes = await supabaseRest(auth.env, '/rest/v1/gpaway_ai_consents', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: {
        user_id: auth.user.id,
        consent_version: CURRENT_AI_CONSENT_VERSION,
        status: 'withdrawn',
        allow_vision_raw_image: false,
        withdrawn_at: nowIso,
        updated_at: nowIso
      }
    })
    if (!await consentSaved(upRes, auth.user.id, 'withdrawn', false)) return res.status(503).json({ error: '撤回授权失败，请重试。' })
    await supabaseRest(auth.env, '/rest/v1/gpaway_ai_consent_audit', {
      method: 'POST',
      body: {
        user_id: auth.user.id,
        action: 'withdraw',
        consent_version: CURRENT_AI_CONSENT_VERSION,
        scopes: {},
        user_agent: ua,
        ip_hash: ipHash
      }
    }).catch(() => {})
    await require('./account-activity').recordAccountActivity(auth.env, req, {
      userId: auth.user.id,
      category: 'ai',
      action: 'ai_consent_withdraw',
      createdAt: nowIso
    }).catch(() => {})
    if (auth.user?.email && !require('./qa-account').isQaAccount(auth.user)) {
      await sendAutomatedEmail(auth.env, {
        eventKey: `ai_consent_withdrawn:${auth.user.id}:${nowIso}`,
        eventType: 'ai_consent_withdrawn',
        to: auth.user.email,
        lang: requestLang(req),
        variables: {
          email: auth.user.email,
          withdrawn_at: formatBeijingTime(nowIso),
          portal_url: 'https://privacy.gpaway.cn/portal/ai'
        }
      }).catch(() => {})
    }
    return res.json(await getConsentStatus(auth.env, auth.user.id))
  }

  if (op === 'update-privacy') {
    const allowVisionRawImage = req.body?.allowVisionRawImage
    if (typeof allowVisionRawImage !== 'boolean') return res.status(400).json({ error: '请确认原图分析授权选项。' })
    const cur = await getConsentStatus(auth.env, auth.user.id)
    if (!cur.consentValid) return res.status(403).json({ error: '尚未启用 Matins 授权。' })
    const nextScopes = { ...(cur.record?.scopes || {}), original_media_upload: allowVisionRawImage, vision_raw_image: allowVisionRawImage }
    const upRes = await supabaseRest(auth.env, `/rest/v1/gpaway_ai_consents?user_id=eq.${encodeURIComponent(auth.user.id)}&status=eq.granted&consent_version=eq.${encodeURIComponent(CURRENT_AI_CONSENT_VERSION)}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: { allow_vision_raw_image: allowVisionRawImage, scopes: nextScopes, updated_at: nowIso }
    })
    if (!await consentSaved(upRes, auth.user.id, 'granted', allowVisionRawImage)) return res.status(503).json({ error: '无法保存隐私设置，请重试。' })
    await require('./account-activity').recordAccountActivity(auth.env, req, {
      userId: auth.user.id,
      category: 'ai',
      action: 'ai_consent_update',
      detail: { allowVisionRawImage },
      createdAt: nowIso
    }).catch(() => {})
    return res.json(await getConsentStatus(auth.env, auth.user.id))
  }

  return res.status(400).json({ error: '不支持的授权操作。' })
}

module.exports = {
  CURRENT_AI_CONSENT_VERSION,
  AI_CONSENT_POLICY,
  getConsentStatus,
  assertAiConsent,
  handleConsent
}
