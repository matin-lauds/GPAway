'use strict'
const { supabaseRest } = require('./supabase')
const { getUserTier } = require('./ai-sessions')

const UUID_RE = require('./uuid')

// 获取当前等级的快捷指令上限。
function getShortcutLimit(tier) {
  if (tier === 'pro') return null // unlimited
  if (tier === 'plus') return 10
  return 0 // free
}

// 查询个人快捷指令。
async function listUserShortcuts(env, userId) {
  const all=[]
  for(;;){
  const r = await supabaseRest(
    env,
    `/rest/v1/gpaway_ai_shortcuts?user_id=eq.${encodeURIComponent(userId)}&order=sort_order.asc,created_at.asc,id.asc&limit=200&offset=${all.length}`
  )
  if (!r.ok) throw new Error('shortcuts_unavailable')
  const rows = await r.json()
  all.push(...rows)
  if(rows.length<200)return all
  }
}

// 处理快捷指令操作。
async function handleShortcuts(req, res, auth) {
  res.setHeader('Cache-Control', 'private, no-store')
  const uid = auth.user.id
  const tier = await getUserTier(auth.env, uid)
  const limit = getShortcutLimit(tier)
  const table='/rest/v1/gpaway_ai_prompt_presets'

  if (req.method === 'GET') {
    try {
      const shortcuts = await listUserShortcuts(auth.env, uid)
      const r=limit===0?null:await supabaseRest(auth.env,table+'?select=position,title,prompt,hidden&user_id=eq.'+encodeURIComponent(uid))
      if(r&&!r.ok)throw Error('presets_unavailable')
      return res.json({ shortcuts:limit===0?[]:shortcuts, presets:r?await r.json():[], tier, limit })
    } catch {
      return res.status(503).json({ error: '暂时无法读取自定义快捷指令。' })
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).end()
  }

  const op = String(req.body?.op || '').trim()

  if (op === 'delete') {
    const id = String(req.body?.id || '').trim()
    if (!UUID_RE.test(id)) return res.status(400).json({ error: '无效的快捷指令 ID。' })
    const delRes = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_shortcuts?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(uid)}`,
      { method: 'DELETE' }
    )
    if (!delRes.ok) return res.status(503).json({ error: '删除快捷指令失败。' })
    const shortcuts = await listUserShortcuts(auth.env, uid)
    return res.json({ ok: true, shortcuts, tier, limit })
  }

  if (limit === 0) {
    return res.status(403).json({
      error: '升级至 Plus 或 Pro 后即可自定义快捷指令',
      code: 'upgrade_required',
      tier,
      limit
    })
  }

  const title = String(req.body?.title || '').trim()
  const prompt = String(req.body?.prompt || '').trim()
  if(op==='preset'){
    const {position,hidden}=req.body
    if(!Number.isInteger(position)||position<0||position>4||typeof hidden!=='boolean'||
       (!hidden&&(!title||title.length>40||!prompt||prompt.length>500)))
      return res.status(400).json({error:'无效的预设提问'})
    const preset={position,hidden,title:hidden?'':title,prompt:hidden?'':prompt}
    const r=await supabaseRest(auth.env,table+'?on_conflict=user_id,position',{
      method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:{user_id:uid,...preset}
    })
    if(!r.ok)return res.status(503).json({error:'保存失败'})
    return res.json({preset})
  }
  if (!title || title.length > 40) {
    return res.status(400).json({ error: '请输入 1 到 40 字以内的快捷指令名称。' })
  }
  if (!prompt || prompt.length > 500) {
    return res.status(400).json({ error: '请输入 1 到 500 字以内的提问内容。' })
  }

  if (op === 'create') {
    const existing = await listUserShortcuts(auth.env, uid)
    if (limit !== null && existing.length >= limit) {
      return res.status(403).json({
        error: `Plus 方案最多可保存 ${limit} 条快捷指令，升级 Pro 不限数量`,
        code: 'shortcut_limit_reached',
        tier,
        limit
      })
    }
    const maxOrder = existing.reduce((m, s) => Math.max(m, Number(s.sort_order) || 0), 0)
    const createRes = await supabaseRest(auth.env, '/rest/v1/gpaway_ai_shortcuts', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: {
        user_id: uid,
        title,
        prompt,
        sort_order: maxOrder + 1
      }
    })
    if (!createRes.ok) return res.status(503).json({ error: '保存快捷指令失败。' })
    const [created] = await createRes.json()
    const shortcuts = await listUserShortcuts(auth.env, uid)
    return res.json({ ok: true, shortcut: created, shortcuts, tier, limit })
  }

  if (op === 'update') {
    const id = String(req.body?.id || '').trim()
    if (!UUID_RE.test(id)) return res.status(400).json({ error: '无效的快捷指令 ID。' })
    const patchRes = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_shortcuts?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(uid)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: { title, prompt, updated_at: new Date().toISOString() }
      }
    )
    if (!patchRes.ok) return res.status(503).json({ error: '更新快捷指令失败。' })
    const [updated] = await patchRes.json()
    if (!updated) return res.status(404).json({ error: '未找到该快捷指令。' })
    const shortcuts = await listUserShortcuts(auth.env, uid)
    return res.json({ ok: true, shortcut: updated, shortcuts, tier, limit })
  }

  return res.status(400).json({ error: '不支持的快捷指令操作。' })
}

module.exports = {
  getShortcutLimit,
  handleShortcuts
}
