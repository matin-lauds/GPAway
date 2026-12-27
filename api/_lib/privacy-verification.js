const { createHmac, timingSafeEqual } = require('node:crypto');
const { parseCookies, supabaseRest } = require('./supabase');

const cookieName = '__Host-gpaway-privacy';
const proofWindowMs = 10 * 60_000;

// 计算验证签名。
function signature(auth, expires) {
  const token = auth.bearer.slice(7);
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  return createHmac('sha256', require('./keys')('PRIVACY_PROOF'))
    .update(JSON.stringify(['privacy-totp', auth.user.id, claims.session_id || token, expires]))
    .digest('hex');
}

// 检查隐私门户凭证。
function hasPrivacyProof(request, auth) {
  const value = parseCookies(request.headers.cookie)[cookieName] || '';
  if (!/^\d+\.[a-f0-9]{64}$/.test(value)) return false;
  const [expires, digest] = value.split('.');
  if (Number(expires) <= Date.now() || Number(expires)>Date.now()+proofWindowMs) return false;
  try { return timingSafeEqual(Buffer.from(digest, 'hex'), Buffer.from(signature(auth, expires), 'hex')); }
  catch { return false; }
}

// 写入隐私验证凭证。
function setPrivacyProof(request, response, auth) {
  const expires = String(Date.now() + proofWindowMs);
  response.setHeader('Set-Cookie', `${cookieName}=${expires}.${signature(auth, expires)}; Path=/; HttpOnly; Secure; SameSite=Strict`);
}

// 仅复用已由服务端核验的同一会话最近一次真实动态口令，不签发新凭证或延长窗口。
async function hasRecentTotp(auth) {
  if (auth.verified !== true || auth.suspended) return false;
  let claims;
  try { claims = JSON.parse(Buffer.from(auth.bearer.split('.')[1], 'base64url').toString('utf8')); }
  catch { return false; }
  const sessionId = claims?.session_id;
  if (claims?.sub !== auth.user.id || typeof sessionId !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(sessionId)) return false;
  const result = await supabaseRest(auth.env,
    '/rest/v1/gpaway_session_proofs?select=user_id,session_id,proof_kind,verified_at' +
    '&user_id=eq.' + encodeURIComponent(auth.user.id) + '&session_id=eq.' + sessionId + '&proof_kind=eq.totp&limit=1');
  if (!result.ok) throw Error('Unable to check recent verification');
  const rows = await result.json();
  if (!Array.isArray(rows) || rows.length > 1) throw Error('Invalid verification record');
  const proof = rows[0];
  if (proof?.user_id !== auth.user.id || proof.session_id !== sessionId ||
      proof.proof_kind !== 'totp' || typeof proof.verified_at !== 'string') return false;
  const age = Date.now() - Date.parse(proof.verified_at);
  return age >= 0 && age < proofWindowMs;
}

// 判断是否需要额外验证。
async function privacyVerificationRequired(request, auth) {
  if (hasPrivacyProof(request, auth)) return false;
  const result = await supabaseRest(auth.env,
    '/rest/v1/gpaway_user_totp?select=enabled&user_id=eq.' + encodeURIComponent(auth.user.id) + '&limit=1');
  if (!result.ok) throw new Error('Unable to check dynamic verification');
  const rows = await result.json();
  if (!Array.isArray(rows) || (rows.length && typeof rows[0]?.enabled !== 'boolean')) throw Error('Invalid verification status');
  if (!rows[0]?.enabled) return false;
  return request.headers.host !== 'privacy.gpaway.cn' || !(await hasRecentTotp(auth));
}

module.exports = { setPrivacyProof, privacyVerificationRequired };
