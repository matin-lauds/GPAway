'use strict'
const { getAuthenticatedUser, getSupabaseEnv, parseCookies, supabaseRest } = require('./supabase')
const ticket = require('./ticket')
const key = () => require('./keys')('BROWSER_RENEWAL')
const lifetime = 400 * 24 * 3600
const renewalCookie = '__Secure-gpaway-renew'
const renewalAttrs = '; Path=/api/account-status; Domain=.gpaway.cn; HttpOnly; Secure; SameSite=Strict; Max-Age='
const hintAttrs = '; Path=/; Domain=.gpaway.cn; Secure; SameSite=Lax; Max-Age='

// 可读标记只控制入口，不包含账号信息。长期凭据只发送到会话接口。
function clearRemembered() {
  return [renewalCookie + '=' + renewalAttrs + '0', 'gpaway_seen=' + hintAttrs + '0']
}

function claimsOf(token) {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) }
  catch { return null }
}

function remember(auth, refresh) {
  const claims = claimsOf(auth.bearer.slice(7))
  if (!auth.verified || auth.suspended || !claims?.session_id || claims.sub !== auth.user.id ||
      typeof refresh !== 'string' || !refresh || refresh.length > 1900 || refresh.startsWith('gpaway:')) {
    return [clearRemembered()[0], 'gpaway_seen=1' + hintAttrs + '3600']
  }
  const value = ticket.issueSso({uid:auth.user.id, sid:claims.session_id, refresh}, key(), Date.now(), lifetime * 1000)
  return [renewalCookie + '=' + value + renewalAttrs + lifetime, 'gpaway_seen=1' + hintAttrs + lifetime]
}

function readRemembered(cookies) {
  const raw = cookies[renewalCookie]
  const saved = raw && ticket.openSso(raw, key())
  return saved?.uid && saved.sid && saved.refresh ? saved : null
}

// 另一标签页可能已经完成登录。旧页的退出、清理和后台刷新只能操作原来的会话。
function matchesBrowserSession(request, owner, auth) {
  const cookies = parseCookies(request.headers.cookie)
  const current = claimsOf(cookies.gpaway_sso && ticket.openSso(cookies.gpaway_sso))
  const saved = readRemembered(cookies)
  const sessionId = auth ? claimsOf(auth.bearer.slice(7))?.session_id : request.body.expectedSession
  const matches = (id, sid) => id === owner && (!sessionId || sid === sessionId)
  if (current && !matches(current.sub, current.session_id)) return false
  if (saved && !matches(saved.uid, saved.sid)) return false
  return !auth || Boolean(sessionId && (current || saved))
}

// 续期只使用服务端封装的刷新令牌，同一账号、同一会话均须匹配。
async function renew(request, saved, privacyOnly = false) {
  const env = getSupabaseEnv()
  if (!env) return {status:503}
  const result = await fetch(new URL('/auth/v1/token?grant_type=refresh_token', env.url), {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(8000),
    headers:{apikey:env.publicKey, 'Content-Type':'application/json'},
    body:JSON.stringify({refresh_token:saved.refresh})
  })
  if (!result.ok) return {status:[400,401,403].includes(result.status) ? 401 : 503}
  const data = await result.json()
  const claims = claimsOf(data.access_token)
  if (!claims || claims.sub !== saved.uid || claims.session_id !== saved.sid ||
      data.user?.id !== saved.uid || !data.refresh_token) return {status:401}
  const headers = {...request.headers, authorization:'Bearer ' + data.access_token}
  const auth = await getAuthenticatedUser({method:'POST',headers},{allowSuspended:privacyOnly,allowHostTicket:false})
  if (auth.error) return {status:auth.status}
  if (auth.user.id !== saved.uid || !auth.verified || (auth.suspended && !privacyOnly)) return {status:403}
  return {auth, refresh:data.refresh_token}
}

// 可选首屏数据使用用户自己的权限读取。网络异常时回到原客户端读取路径。
async function bootstrap(auth, {interactive = false} = {}) {
  if (!auth.verified || auth.suspended) return undefined
  const uid = encodeURIComponent(auth.user.id)
  const {version,confirmation} = require('./consent-release.json')
  const headers = {apikey:auth.env.publicKey, Authorization:auth.bearer}
  const query = async path => {
    const r = await supabaseRest(auth.env, '/rest/v1/' + path, {headers})
    if (!r.ok) throw Error('Bootstrap unavailable')
    const rows = await r.json()
    if (!Array.isArray(rows) || rows.length > 1) throw Error('Invalid bootstrap')
    return rows[0]
  }
  const accepted = v => query('gpaway_agreement_consents?select=user_id&user_id=eq.'+uid+
    '&terms_version=eq.'+encodeURIComponent(v)+'&privacy_version=eq.'+encodeURIComponent(v)+'&limit=1')
  const [consent, state, renewal] = await Promise.all([
    accepted(version),
    query('gpaway_account_state?select=user_id,state,revision&user_id=eq.'+uid+'&limit=1'),
    interactive ? accepted(confirmation) : null
  ])
  // 明确未签署时只返回空值。查询或身份异常则省略字段，由浏览器重新核对。
  if (!consent || (interactive && !renewal)) return null
  if ([consent, state, renewal].some(row => row && row.user_id !== auth.user.id)) return undefined
  if (state && (!Number.isSafeInteger(state.revision) || state.revision < 1 ||
      !state.state || typeof state.state !== 'object' || Array.isArray(state.state))) return undefined
  const initial = {version, ...(interactive ? {confirmation} : {}), cloud:state ? {state:state.state,revision:state.revision} : null}
  return Buffer.byteLength(JSON.stringify(initial)) <= 512 * 1024 ? initial : undefined
}

async function resume(request, response, {cookiesOnly = false} = {}) {
  const h = request.headers
  if (cookiesOnly && !require('./portal-user').isPrivacyPortalRequest(request))
    return response.status(403).json({ok:false})
  const cookies = parseCookies(h.cookie)
  const saved = readRemembered(cookies)
  const prior = claimsOf(cookies.gpaway_sso && ticket.openSso(cookies.gpaway_sso))
  const expected = h['x-gpaway-account']
  const matches = saved && (!prior || (prior.session_id === saved.sid && prior.sub === saved.uid))
  const shouldRenew = matches && (!prior || prior.exp * 1000 < Date.now() + 120000)
  if (shouldRenew && expected && saved.uid !== expected) return response.status(409).json({ok:false})
  try {
    const current = shouldRenew ? await renew(request, saved, cookiesOnly) : {auth:await getAuthenticatedUser(request,{allowSuspended:cookiesOnly,allowHostTicket:false})}
    const auth = current.auth
    if (!auth || auth.error) {
      const status = current.status || auth?.status || 503
      if (status === 401 && (shouldRenew || !saved) && cookies.gpaway_seen) response.setHeader('Set-Cookie',clearRemembered())
      return response.status(status).json({ok:false})
    }
    const token = auth.bearer.slice(7)
    const claims = claimsOf(token)
    if (!claims?.session_id || claims.sub !== auth.user.id || !Number.isSafeInteger(claims.exp) ||
        claims.exp * 1000 <= Date.now() + 30000) return response.status(401).json({ok:false})
    if (current.refresh) {
      const sealed = ticket.issueSso(token)
      if (sealed.length > 4000) return response.status(413).json({ok:false})
      response.setHeader('Set-Cookie',[
        'gpaway_sso='+sealed+'; Path=/; Domain=.gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=3600',
        ...remember(auth,current.refresh)
      ])
    }
    // The portal receives only HttpOnly cookies and must separately pass its TOTP and agreement checks.
    if (cookiesOnly || h.host !== 'gpaway.cn') return response.json({ok:true})
    const {id,email,app_metadata,user_metadata,identities} = auth.user
    const initial = request.body?.bootstrap === true ? await bootstrap(auth).catch(()=>undefined) : undefined
    return response.json({access_token:token, expires_at:claims.exp, renewable:Boolean(matches), initial,
      user:{id,email,app_metadata,user_metadata,identities:identities?.map(({provider})=>({provider}))}})
  } catch { return response.status(503).json({ok:false}) }
}

module.exports = {remember,clearRemembered,resume,bootstrap,matchesBrowserSession}
