'use strict'
const {getAuthenticatedUser, supabaseRest} = require('./supabase')
const version = encodeURIComponent(require('./consent-release.json').version)

// A failed lookup must never be interpreted as a missing signature.
async function checkAgreement(auth) {
  if (!auth?.user) return auth
  try {
    const result = await supabaseRest(auth.env, '/rest/v1/gpaway_agreement_consents?select=user_id&user_id=eq.' +
      encodeURIComponent(auth.user.id) + '&terms_version=eq.' + version + '&privacy_version=eq.' + version + '&limit=1')
    if (!result.ok) throw Error()
    const rows = await result.json()
    if (!Array.isArray(rows) || rows.length > 1 || (rows.length && rows[0]?.user_id !== auth.user.id)) throw Error()
    if (rows.length) return auth
    return {status:403, code:'agreement_required', error:'请先在 GPAway 主站确认当前版本的服务条款与隐私权政策。'}
  } catch {
    return {status:503, code:'agreement_unavailable', error:'暂时无法确认协议状态，请稍后重试。'}
  }
}
module.exports = async function portalUser(request, options) {
  return checkAgreement(await getAuthenticatedUser(request, options))
}
// Only the exact privacy origin may opt in to suspended-account access. A normal
// same-origin GET does not carry Origin; unsafe methods always require it.
function isPrivacyPortalRequest(request) {
  const {host,origin,'sec-fetch-site':site} = request.headers || {}
  return host === 'privacy.gpaway.cn' && (!site || site === 'same-origin') &&
    ((!origin && ['GET','HEAD'].includes(request.method)) || origin === 'https://privacy.gpaway.cn')
}
// Privacy rights cannot be made conditional on reaccepting terms in a suspended app.
// This exception is ONLY for explicit, authenticated privacy operations. Do not use it for app APIs.
async function privacyUser(request) {
  const privacy = isPrivacyPortalRequest(request)
  const auth = await getAuthenticatedUser(request,{allowSuspended:privacy,allowHostTicket:false})
  if (privacy && auth.suspended && auth.user) {
    if (request.headers['x-gpaway-account'] !== auth.user.id)
      return {status:409,error:'请刷新页面后确认当前登录账号。'}
    return auth
  }
  return checkAgreement(auth)
}
module.exports.checkAgreement = checkAgreement
module.exports.isPrivacyPortalRequest = isPrivacyPortalRequest
module.exports.privacyUser = privacyUser
