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
module.exports.checkAgreement = checkAgreement
