'use strict'
const { randomUUID } = require('node:crypto')
const grant = require('./google-grant')
const ticket = require('./ticket')
const key = require('./keys')
const { getSupabaseEnv, parseCookies, supabaseRest } = require('./supabase')
const lifetime = 90000

// Google 的访问令牌只留在持有它的服务端请求中，不放入地址或日志。
async function revoke(token) {
  try {
    const result = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST', body: new URLSearchParams({ token }),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(5000), redirect: 'error'
    })
    return result.status === 200
  } catch { return false }
}

// 本站已完成删除。只使用与原绑定身份一致的本域令牌，外部错误不影响删除结果。
async function attempt(linked, token) {
  if (!linked) return { status: 'not_applicable', detail: '账号未绑定 Google 登录。' }
  if (!token) return { status: 'not_held_or_expired', detail: '当前域无匹配的有效 Google 票据。' }
  if (await revoke(token)) return { status: 'revoked', detail: 'Google 已受理撤权请求。' }
  return { status: 'failed', detail: '未能确认 Google 已撤销授权，请在 Google 账号中核对。' }
}

// 仅共享本次操作的短效回执。原始账号标识、第三方令牌和登录凭据均不跨域。
function proofCookie(id, value) {
  return '__Secure-gpaway-withdraw-' + id + '=' + value +
    '; Path=/api/google-exchange; Domain=gpaway.cn; HttpOnly; Secure; SameSite=Strict; Max-Age=' + (value ? lifetime / 1000 : 0)
}

// 主站只能处理删除确认前已签发的同一身份票据。若隐私门户已成功撤权，主站仅清除票据。
function prepareMain(subject, before, revoked) {
  const id = randomUUID()
  const value = ticket.issue({ id, before, revoked, until: Date.now() + lifetime },
    'withdraw:gpaway.cn:' + subject, key('GOOGLE_ERASURE'))
  return { id, cookie: proofCookie(id, value) }
}

// 在主站同源请求中校验独立回执。15 分钟内原子计数一次，覆盖回执的全部有效期。
async function finishMain(request, response) {
  const { host, origin, cookie } = request.headers
  const id = request.body?.requestId
  if (host !== 'gpaway.cn' || origin !== 'https://gpaway.cn' ||
      typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) {
    return response.status(403).end()
  }
  const cookies = parseCookies(cookie)
  const proof = cookies['__Secure-gpaway-withdraw-' + id]
  const local = cookies[grant.name] && ticket.open(cookies[grant.name], 'google:' + host)
  const receipt = proof && local?.subject && ticket.open(proof, 'withdraw:gpaway.cn:' + local.subject, key('GOOGLE_ERASURE'))
  if (!receipt || receipt.id !== id || !(receipt.until > Date.now()) || !local.token ||
      !Number.isSafeInteger(local.issuedAt) || !(local.issuedAt < receipt.before)) {
    return response.status(409).end()
  }
  response.setHeader('Set-Cookie', [proofCookie(id, ''), grant.cookie('')])
  if (receipt.revoked) return response.json({ status: 'cleared' })
  try {
    const claim = await supabaseRest(getSupabaseEnv(), '/rest/v1/rpc/gpaway_reserve_attempt', {
      method: 'POST', body: { p_key: 'google-erasure:' + id }
    })
    if (!claim.ok || await claim.json() !== 1 || Date.now() >= receipt.until) return response.status(409).end()
    return response.json({ status: await revoke(local.token) ? 'revoked' : 'failed' })
  } catch { return response.status(503).end() }
}

module.exports = { attempt, prepareMain, finishMain }
