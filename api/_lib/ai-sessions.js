'use strict'
const {cleanReply}=require('./ai-reply')
const { supabaseRest } = require('./supabase')
const { assertAiConsent } = require('./ai-consent')

const UUID_RE = require('./uuid')

// 查询会员等级。
async function getUserTier(env, userId) {
  try {
    const r = await supabaseRest(
      env,
      `/rest/v1/gpaway_subscriptions?select=tier&user_id=eq.${encodeURIComponent(userId)}&expires_at=gt.${encodeURIComponent(new Date().toISOString())}&limit=1`
    )
    if (!r.ok) return 'free'
    const [row] = await r.json()
    return ['plus', 'pro'].includes(row?.tier) ? row.tier : 'free'
  } catch {
    return 'free'
  }
}

// 计算会话保留截止时间。
function retentionExpiryIso(tier) {
  if (tier === 'pro') return null // Long-term
  if (tier === 'plus') return new Date(Date.now() + 365 * 86400_000).toISOString() // 1 year
  return new Date(Date.now() + 86400_000).toISOString() // 1 day
}

// 处理会话操作。
async function handleSessions(req, res, auth) {
  res.setHeader('Cache-Control', 'private, no-store')
  const op = String(req.query?.op || req.body?.op || 'list')
  const uid = auth.user.id
  const tier = await getUserTier(auth.env, uid)

  // List & search require login (do not strictly block viewing/deleting own history after withdrawal!)
  if (req.method === 'GET' && op === 'list') {
    if(req.query?.q)return res.status(400).json({error:'unsupported_query'})
    const offset=Number(req.query.offset||0)
    if(!Number.isSafeInteger(offset)||offset<0||offset>2147483647)return res.status(400).json({error:'无效查询'})
    if((offset&&req.query?.archived!=='1')&&tier!=='pro')return res.status(403).json({error:'需要 Pro'})
    const archived=req.query?.archived==='1'
    const includeDeleted = req.query?.includeDeleted === '1'
    const nowIso = new Date().toISOString()
    const filter = [
      "archived=eq."+archived,
      `user_id=eq.${encodeURIComponent(uid)}`,
      includeDeleted ? 'deleted_at=not.is.null' : 'deleted_at=is.null',
      `or=(expires_at.is.null,expires_at.gt.${encodeURIComponent(nowIso)})`
    ].join('&')
    const r = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_sessions?${filter}&order=pinned.desc,updated_at.desc,id.asc&limit=${tier==="pro"||archived?51:100}&offset=${offset}`
    )
    if (!r.ok) return res.status(503).json({ error: '无法读取历史对话。' })
    let sessions = await r.json()
    const hasMore=(tier==='pro'||archived) && sessions.length>50
    if(hasMore)sessions=sessions.slice(0,50)
    return res.json({ sessions, hasMore, tier, retentionDays: tier === 'pro' ? null : tier === 'plus' ? 365 : 1 })
  }

  if (req.method === 'GET' && op==='get') {
    const sessionId = String(req.query?.id || '').trim()
    if (!UUID_RE.test(sessionId)) return res.status(400).json({ error: '无效会话 ID。' })
    const nowIso = new Date().toISOString()
    const sr = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_sessions?id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(uid)}&deleted_at=is.null&or=(expires_at.is.null,expires_at.gt.${encodeURIComponent(nowIso)})&limit=1`
    )
    if (!sr.ok) return res.status(503).json({ error: '无法读取会话。' })
    const [session] = await sr.json()
    if (!session) return res.status(404).json({ error: '会话不存在或已超过保留期限。' })
    const messages=[]
    for(;;){
    const mr = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_messages?session_id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(uid)}&order=created_at.asc,id.asc&limit=200&offset=${messages.length}`
    )
    if(!mr.ok)return res.status(503).json({error:'无法读取对话'})
    const page=await mr.json()
    for (const message of page) {
      delete message.sources
      delete message.usage
      if (message.role==='assistant' && message.content) message.content=cleanReply(message.content)
      messages.push(message)
    }
    if(page.length<200)break
    }
    return res.json({ session, messages, tier })
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).end()
  }

  if (op === 'create') {
    const consentCheck = await assertAiConsent(auth)
    if (!consentCheck.ok) return res.status(consentCheck.status).json(consentCheck.body)
    const title = String(req.body?.title || '新对话').trim().slice(0, 120) || '新对话'
    const r = await supabaseRest(auth.env, '/rest/v1/gpaway_ai_sessions', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: {
        user_id: uid,
        title,
        expires_at: retentionExpiryIso(tier)
      }
    })
    if (!r.ok) return res.status(503).json({ error: '无法创建会话。' })
    const [session] = await r.json()
    return res.json({ session })
  }

  const sessionId = String(req.body?.id || '').trim()
  if (!UUID_RE.test(sessionId)) return res.status(400).json({ error: '无效会话 ID。' })

  if(['archived','pinned'].includes(op)){
    if(op==='pinned'&&tier!=='pro')return res.status(403).json({error:'需要 Pro'})
    if(typeof req.body.value!=='boolean')return res.status(400).json({error:'无效参数'})
    const r=await supabaseRest(auth.env,'/rest/v1/gpaway_ai_sessions?id=eq.'+sessionId+'&user_id=eq.'+uid+
      '&deleted_at=is.null&or=(expires_at.is.null,expires_at.gt.'+encodeURIComponent(new Date().toISOString())+')',
      {method:'PATCH',headers:{Prefer:'return=representation'},body:op==='archived'?{archived:req.body.value,pinned:false}:{pinned:req.body.value}})
    if(!r.ok)return res.status(503).json({error:'保存失败'})
    const [session]=await r.json()
    return session?res.json({session}):res.status(404).json({error:'会话不存在'})
  }
  if (op === 'rename') {
    const title = String(req.body?.title || '').trim().slice(0, 120)
    if (!title) return res.status(400).json({ error: '请输入有效的对话标题。' })
    const r = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_sessions?id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(uid)}&archived=eq.false`,
      { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { title, updated_at: new Date().toISOString() } }
    )
    if (!r.ok) return res.status(503).json({ error: '重命名失败。' })
    const [session] = await r.json()
    if (!session) return res.status(404).json({ error: '会话不存在。' })
    return res.json({ session })
  }

  if (op === 'delete') {
    const r = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_sessions?id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(uid)}`,
      { method: 'PATCH', headers:{Prefer:'return=representation'},body: { deleted_at: new Date().toISOString() } }
    )
    if (!r.ok) return res.status(503).json({ error: '删除失败。' })
    if ((await r.json()).length!==1)return res.status(404).json({error:'会话不存在。'})
    return res.json({ ok: true })
  }

  if (op === 'restore') {
    const nowIso = new Date().toISOString()
    const r = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_sessions?id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(uid)}&or=(expires_at.is.null,expires_at.gt.${encodeURIComponent(nowIso)})`,
      { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { deleted_at: null, updated_at: nowIso } }
    )
    if (!r.ok) return res.status(503).json({ error: '恢复失败。' })
    const [session] = await r.json()
    if (!session) return res.status(404).json({ error: '会话已超过保留期限，无法恢复。' })
    return res.json({ ok: true, session })
  }

  if (op === 'vote') {
    const msgId = String(req.body?.messageId || '').trim()
    const value = Number(req.body?.value)
    if (!UUID_RE.test(msgId) || ![1, -1, 0].includes(value)) return res.status(400).json({ error: '反馈参数无效。' })
    const voteVal = value === 0 ? null : value
    const hasReason = Object.prototype.hasOwnProperty.call(req.body || {}, 'reason')
    const hasNote = Object.prototype.hasOwnProperty.call(req.body || {}, 'note')
    const reason = String(req.body?.reason || '').trim().slice(0, 80) || null
    const note = String(req.body?.note || '').trim().slice(0, 500) || null
    const patchBody = voteVal === -1
      ? {
          vote: -1,
          ...(hasReason ? { feedback_reason: reason } : {}),
          ...(hasNote ? { feedback_note: note } : {})
        }
      : {
          vote: voteVal,
          feedback_reason: null,
          feedback_note: null
        }
    const r = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_messages?id=eq.${encodeURIComponent(msgId)}&user_id=eq.${encodeURIComponent(uid)}`,
      { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: patchBody }
    )
    if (!r.ok) return res.status(503).json({ error: '反馈保存失败。' })
    const [msg] = await r.json()
    if (!msg) return res.status(404).json({error:'消息不存在。'})
    if (msg.feedback_id) {
      await supabaseRest(auth.env, `/rest/v1/gpaway_ai_quality?id=eq.${encodeURIComponent(msg.feedback_id)}&session_id=eq.${encodeURIComponent(msg.session_id)}`, {
        method: 'PATCH',
        body: { voted: voteVal !== null, vote_value: voteVal }
      }).catch(() => {})
    }
    return res.json({
      ok: true,
      vote: voteVal,
      feedbackReason: msg?.feedback_reason ?? (voteVal === -1 ? reason : null),
      feedbackNote: msg?.feedback_note ?? (voteVal === -1 ? note : null)
    })
  }

  return res.status(400).json({ error: '不支持的会话操作。' })
}

module.exports = {
  getUserTier,
  retentionExpiryIso,
  handleSessions
}
