/**
 * 用户端动态验证器（TOTP 2FA）、通行密钥（Passkey）与恢复码重置接口（GET / POST /api/user-totp）
 * - 设置/重置动态验证器与通行密钥均须先通过 6 位邮箱验证码校验，并发送对应三语自动化通知邮件。
 * - 登录二次验证不支持邮箱恢复；无法验证时仅可通过离线恢复码并强制重置通行密钥或动态验证器。
 * - 若均无法验证，引导用户发邮件至 support@gpaway.cn 说明情况。
 */
const { createHmac, randomBytes, randomInt, randomUUID } = require('node:crypto');
const QRCode = require('qrcode');
const { setPrivacyProof, privacyVerificationRequired } = require('./_lib/privacy-verification');
const { applyCors, isAllowedOrigin, getSupabaseEnv, getAuthenticatedUser, supabaseRest, formatBeijingTime, getClientIp } = require('./_lib/supabase');
const { checkBruteForce, clearFailedLogin } = require('./_lib/login-attempts');
const { sha256Hex } = require('./_lib/webauthn-common');
const {
  generateTotpSecret,
  encryptTotpSecret,
  decryptTotpSecret,
  verifyTotpCode,
  buildOtpAuthUri
} = require('./_lib/totp');
const {
  renderUserTotpBindCodeEmail,
  renderUserTotpResetCodeEmail,
  renderUserTotpDisableCodeEmail,
  renderUserTotpBoundNoticeEmail,
  renderUserTotpResetNoticeEmail,
  renderUserTotpDisabledNoticeEmail,
  renderUserTotpRemovedNoticeEmail,
  sendUserTotpEmail
} = require('./_lib/user-totp-email');
const {
  renderUserPasskeyBindCodeEmail,
  renderUserPasskeyResetCodeEmail,
  renderUserPasskeyDisableCodeEmail,
  renderUserPasskeyDeleteCodeEmail,
  renderUserPasskeyBoundNoticeEmail,
  renderUserPasskeyResetNoticeEmail,
  renderUserPasskeyDisabledNoticeEmail,
  renderUserPasskeyRemovedNoticeEmail
} = require('./_lib/user-passkey-email');
const { recordAccountActivity } = require('./_lib/account-activity');
const {
  getUserWebAuthnContext,
  verifyUserRegistrationResponse,
  verifyUserAuthenticationResponse,
  issueUserRecoveryCodes,
  consumeUserRecoveryCode,
  countUnusedRecoveryCodes,
  getUserPasskeyStatus,
  createChallengeRow,
  consumeChallengeRow,
  createRecoveryResetSession,
  peekRecoveryResetSession,
  consumeRecoveryResetSession,
  issueAuthProofToken,
  verifyAuthProofToken,
  getAuthUserById,
  generateMagicLinkTokenHash
} = require('./_lib/user-passkey');

const ALLOWED_PURPOSES = new Set(['bind', 'disable', 'passkey_bind', 'passkey_disable', 'passkey_delete', 'export']);
const MAX_AUTHENTICATORS = 10;
const LOGIN_FALLBACK_BLOCKED_MSG = '登录验证不支持通过邮箱恢复，请使用恢复码验证或发送邮件至 support@gpaway.cn 说明情况。';

// 计算动态验证邮件码摘要。
function hashUserTotpEmailCode(userId, purpose, code) {
  const secret = require('./_lib/keys')('TOTP_EMAIL');
  if (!secret) throw new Error('Missing HMAC secret');
  return createHmac('sha256', secret)
    .update(JSON.stringify(['user-totp-email', userId, purpose, code]))
    .digest('hex');
}

// 生成待绑定设备标签。
function pendingLabel(auth,purpose) {
  const claims=JSON.parse(Buffer.from(auth.bearer.split('.')[1],'base64url').toString())
  if (!claims.session_id || claims.sub !== auth.user.id) throw Error('Invalid session')
  return purpose+'|'+require('node:crypto').createHash('sha256').update(claims.session_id).digest('hex')
}

// 比对待绑定记录。
function pendingMatches(row,label) {
  return Boolean(row?.pending_secret && row.pending_label===label && Date.parse(row.pending_expires_at)>Date.now())
}

// 保存验证器。
async function saveAuthenticator(env,id,row,values) {
  const path='/rest/v1/gpaway_user_totp'
  const result=await supabaseRest(env,row ? path+'?user_id=eq.'+encodeURIComponent(id)+'&auth_revision=eq.'+row.auth_revision : path,{
    method:row?'PATCH':'POST', headers:{Prefer:'return=representation'},
    body:{...(row?{}:{user_id:id,enabled:false,totp_secrets:[]}),...values,updated_at:new Date().toISOString()}
  })
  if (!result.ok || (await result.json())?.length!==1) throw Error('Authenticator update failed or stale')
}

// 记录会话验证结果。
async function proveSession({bearer,env,user},proofKind='recovery') {
  const claims = JSON.parse(Buffer.from(bearer.split('.')[1],'base64url').toString())
  if (claims.sub !== user.id || !claims.session_id) throw Error('Invalid session')
  const result = await supabaseRest(env,'/rest/v1/gpaway_session_proofs',{
    method:'POST',headers:{Prefer:'resolution=merge-duplicates'},
    body:{user_id:user.id,session_id:claims.session_id,proof_kind:proofKind,verified_at:new Date().toISOString()}
  })
  if (!result.ok) throw Error('Cannot confirm session')
}

// 读取动态验证记录。
async function getUserTotpRow(env, userId) {
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_user_totp?user_id=eq.${encodeURIComponent(userId)}&limit=1`
  );
  if (!res.ok) throw Error('Authenticator unavailable')
  const rows = await res.json();
  if (!Array.isArray(rows) || (rows.length && typeof rows[0]?.enabled !== 'boolean')) throw Error('Invalid authenticator state')
  return rows?.[0] || null;
}

// 统一验证器条目格式。
function getNormalizedEntries(row) {
  const list = Array.isArray(row?.totp_secrets) ? row.totp_secrets : [];
  return list
    .filter(item => item && typeof item.secret === 'string' && item.secret)
    .map(item => ({
      id: item.id || randomUUID(),
      label: String(item.label || '动态验证器').slice(0, 48),
      provider: String(item.provider || 'other').slice(0, 32),
      secret: item.secret,
      last_step: item.last_step ?? null,
      created_at: item.created_at || null
    }));
}

// 筛选可公开的验证器字段。
function toPublicAuthenticators(entries) {
  return entries.map(e => ({
    id: e.id,
    label: e.label,
    provider: e.provider,
    createdAt: e.created_at,
    createdAtFormatted: e.created_at ? formatBeijingTime(e.created_at) : '已绑定'
  }));
}

// 匹配已绑定验证器的动态口令。
function matchBoundTotpCode(entries, rawCode) {
  const cleanCode = String(rawCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return { matchedIndex: -1, matchedStep: null };
  for (let i = 0; i < entries.length; i++) {
    const plain = decryptTotpSecret(entries[i].secret);
    if (!plain) continue;
    const result = verifyTotpCode(plain, cleanCode, entries[i].last_step, 1);
    if (result.valid) {
      return { matchedIndex: i, matchedStep: result.step };
    }
  }
  return { matchedIndex: -1, matchedStep: null };
}

// 校验邮箱验证码。
async function verifyUserEmailCode(env, userId, purpose, rawCode) {
  const cleanCode = String(rawCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, status: 400, error: '请输入 6 位数字邮箱验证码。' };
  }
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_user_totp_codes?user_id=eq.${encodeURIComponent(userId)}&purpose=eq.${encodeURIComponent(purpose)}&order=issued_at.desc&limit=1`
  );
  if (!res.ok) throw Error('Code check unavailable');
  const latest = (await res.json())?.[0];
  if (!latest || latest.consumed!==false || latest.attempts >= 5 || !(Date.parse(latest.issued_at) > Date.now()-300000 && Date.parse(latest.issued_at)<=Date.now()+5000)) {
    return { ok: false, status: 400, error: '邮箱验证码无效或已过期，请重新发送。' };
  }
  const digest = hashUserTotpEmailCode(userId, purpose, cleanCode);
  if (digest !== latest.digest) {
    const checked = await supabaseRest(env, `/rest/v1/gpaway_user_totp_codes?id=eq.${encodeURIComponent(latest.id)}&consumed=eq.false&attempts=eq.${latest.attempts}&issued_at=eq.${encodeURIComponent(latest.issued_at)}`, {
      method:"PATCH", headers:{Prefer:"return=representation"},body:{ attempts: latest.attempts+1 }
    })
    if(!checked.ok || !(await checked.json()).length) throw Error("Code already used or changed")
    return { ok: false, status: 400, error: '邮箱验证码不正确，请重新输入。' };
  }
  const checked = await supabaseRest(env, `/rest/v1/gpaway_user_totp_codes?id=eq.${encodeURIComponent(latest.id)}&consumed=eq.false&attempts=eq.${latest.attempts}&issued_at=eq.${encodeURIComponent(latest.issued_at)}`, {
      method:"PATCH", headers:{Prefer:"return=representation"},body:{ consumed: true }
    })
    if(!checked.ok || !(await checked.json()).length) throw Error("Code already used or changed")
  return { ok: true };
}

// 生成设备名称。
function gpDeviceName(request){
  const name=request.body?.deviceName
  if(typeof name!=='string')return '动态验证器'
  return Array.from(name.normalize('NFC').replace(/[^\p{L}\p{N}\p{M} ._()（）-]/gu,'').trim()).slice(0,32).join('')||'动态验证器'
}

const PUBLIC_POST_ACTIONS = new Set([
  'passkey-login-options',
  'passkey-login-verify',
  'login-with-recovery',
  'recovery-reset-totp-init',
  'recovery-reset-totp-confirm',
  'recovery-reset-passkey-options',
  'recovery-reset-passkey-verify'
]);

// 分派动态验证请求。
module.exports = async function userTotpHandler(request, response) {
  applyCors(request, response, 'GET, POST, OPTIONS');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST, OPTIONS');
    return response.status(405).end();
  }

  const action = request.method === 'GET' ? (request.query?.action || 'status') : request.body?.action;

  // Hard-block email fallback during login regardless of auth state
  if (request.method === 'POST' && (
    (action === 'send-code' && request.body?.purpose === 'login_fallback') ||
    action === 'verify-login-email' ||
    action === 'confirm-rebind-login'
  )) {
    return response.status(403).json({ error: LOGIN_FALLBACK_BLOCKED_MSG });
  }

  // Unauthenticated Passkey login & recovery-reset flows
  if (request.method === 'POST' && PUBLIC_POST_ACTIONS.has(action)) {
    if (!isAllowedOrigin(request.headers.origin)) {
      return response.status(403).json({ error: '来源无效' });
    }
    const env = getSupabaseEnv();
    if (!env) return response.status(503).json({ error: '服务配置暂不可用。' });
    const ip = getClientIp(request);

    try {
      if (action === 'passkey-login-options') {
        const ctx = getUserWebAuthnContext(request);
        const challenge = randomBytes(32).toString('base64url');
        const row = await createChallengeRow(env, {
          userId: null,
          purpose: 'login',
          challenge,
          ip,
          ttlMs: 5 * 60_000
        });
        return response.json({
          ok: true,
          challengeId: row.id,
          options: {
            challenge,
            rpId: ctx.rpId,
            timeout: 60000,
            userVerification: 'required'
          }
        });
      }

      if (action === 'passkey-login-verify') {
        const pkLoginKey = 'user-pk-login:' + ip;
        const pkLoginBf = await checkBruteForce(env, pkLoginKey);
        if (pkLoginBf.blocked) {
          return response.status(429).json({ error: '通行密钥验证尝试次数过多，请稍后再试或使用恢复码验证。' });
        }
        const { challengeId, credential } = request.body || {};
        const ctx = getUserWebAuthnContext(request);
        const chRow = await consumeChallengeRow(env, { challengeId, purpose: 'login' });
        if (!chRow) {
          return response.status(400).json({ error: '验证请求已过期，请重试。' });
        }
        const credId = String(credential?.rawId || credential?.id || '');
        if (!credId) {
          return response.status(401).json({ error: '通行密钥验证失败，请重试或使用恢复码验证。' });
        }
        const keyRes = await supabaseRest(
          env,
          `/rest/v1/gpaway_user_passkeys?credential_id=eq.${encodeURIComponent(credId)}&revoked_at=is.null&limit=1`
        );
        const storedKey = keyRes.ok ? (await keyRes.json())?.[0] : null;
        if (!storedKey) {
          return response.status(401).json({ error: '未找到有效的通行密钥，请使用恢复码验证或联系 support@gpaway.cn。' });
        }
        if (storedKey.enabled !== true) {
          return response.status(401).json({ error: '该账号已关闭通行密钥登录，请使用其他方式登录或开启通行密钥。' });
        }
        let verified;
        try {
          verified = verifyUserAuthenticationResponse({
            credential,
            expectedChallenge: chRow.challenge,
            storedKey,
            rpId: ctx.rpId,
            allowedOrigins: ctx.allowedOrigins
          });
        } catch {
          return response.status(401).json({ error: '通行密钥签名校验失败，请重试或使用恢复码验证。' });
        }

        const nowIso = new Date().toISOString();
        // 只确认仍属于该用户且尚未撤销、计数未变化的密钥。
        const touched = await supabaseRest(
          env,
          `/rest/v1/gpaway_user_passkeys?id=eq.${encodeURIComponent(storedKey.id)}&user_id=eq.${encodeURIComponent(storedKey.user_id)}&enabled=eq.true&revoked_at=is.null&sign_count=eq.${Number(storedKey.sign_count)}`,
          { method:'PATCH', headers:{Prefer:'return=representation'}, body:{sign_count:verified.signCount,last_used_at:nowIso} }
        );
        if (!touched.ok || (await touched.json()).length!==1) throw Error('Passkey state changed');
        const user = await getAuthUserById(env, storedKey.user_id);
        if (!user) throw new Error('User unavailable');
        const tokenHash = await generateMagicLinkTokenHash(env, user.email);
        // A passkey authenticates the first factor only. Session proof requires
        // the authenticator challenge or a completed recovery reset.
        await clearFailedLogin(env, pkLoginKey);
        return response.json({ ok: true, tokenHash });
      }

      if (action === 'login-with-recovery') {
        const email = String(request.body?.email || '').trim().toLowerCase();
        const recoveryCode = String(request.body?.recoveryCode || '').trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !recoveryCode) {
          return response.status(400).json({ error: '请输入有效的邮箱地址和恢复码。' });
        }
        const recIpKey = 'user-rec-ip:' + ip;
        const recKey = 'user-recovery:' + sha256Hex(email);
        const [recIpBf, recBf] = await Promise.all([
          checkBruteForce(env, recIpKey),
          checkBruteForce(env, recKey)
        ]);
        if (recIpBf.blocked || recBf.blocked) {
          return response.status(429).json({ error: '恢复码尝试次数过多，请稍后再试或发送邮件至 support@gpaway.cn 说明情况。' });
        }

        const lookupRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_lookup_auth_user_by_email', {
          method: 'POST',
          body: { p_email: email }
        });
        const lookupRows = lookupRes.ok ? await lookupRes.json() : [];
        const target = Array.isArray(lookupRows) ? lookupRows[0] : null;
        if (!target?.id) {
          return response.status(401).json({ error: '邮箱或恢复码不正确，请检查后重试。如无法验证，请发送邮件至 support@gpaway.cn 说明情况。' });
        }

        const check = await consumeUserRecoveryCode(env, target.id, recoveryCode);
        if (!check.ok) {
          return response.status(401).json({ error: '邮箱或恢复码不正确，请检查后重试。如无法验证，请发送邮件至 support@gpaway.cn 说明情况。' });
        }

        await Promise.all([clearFailedLogin(env, recIpKey), clearFailedLogin(env, recKey)]);
        await recordAccountActivity(env, request, {
          userId: target.id,
          category: 'security',
          action: 'recovery_login',
          method: 'recovery_code'
        }).catch(() => {});
        const recoveryResetToken = await createRecoveryResetSession(env, target.id, ip);
        const [totpRow, pkStatus] = await Promise.all([
          getUserTotpRow(env, target.id),
          getUserPasskeyStatus(env, target.id)
        ]);
        const hasTotp = Boolean(totpRow?.enabled || getNormalizedEntries(totpRow).length > 0);
        return response.json({
          ok: true,
          resetRequired: true,
          recoveryResetToken,
          hasTotp,
          hasPasskey: pkStatus.hasPasskey
        });
      }

      if (action === 'recovery-reset-totp-init') {
        const { recoveryResetToken } = request.body || {};
        const session = await peekRecoveryResetSession(env, recoveryResetToken);
        if (!session) {
          return response.status(401).json({ error: '恢复重置会话已失效，请重新验证恢复码。' });
        }
        const user = await getAuthUserById(env, session.userId);
        if (!user) throw new Error('User unavailable');
        const existingRow = await getUserTotpRow(env, session.userId);
        const plainSecret = generateTotpSecret();
        const encryptedSecret = encryptTotpSecret(plainSecret);
        const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
        const label = 'recovery_reset|' + sha256Hex(session.id);

        await saveAuthenticator(env, session.userId, existingRow, {
          pending_secret: encryptedSecret,
          pending_label: label,
          pending_expires_at: expiresAt
        });

        const otpauthUri = buildOtpAuthUri({
          issuer: 'GPAway',
          account: user.email,
          secret: plainSecret
        });
        const qrSvg = await QRCode.toString(otpauthUri, {
          type: 'svg',
          margin: 1,
          width: 184,
          color: { dark: '#1a1c20', light: '#ffffff' }
        });
        return response.json({ ok: true, qrSvg, secret: plainSecret });
      }

      if (action === 'recovery-reset-totp-confirm') {
        const { recoveryResetToken, totpCode } = request.body || {};
        const session = await peekRecoveryResetSession(env, recoveryResetToken);
        if (!session) {
          return response.status(401).json({ error: '恢复重置会话已失效，请重新验证恢复码。' });
        }
        const resetKey = 'user-rec-reset:' + session.userId;
        if ((await checkBruteForce(env, resetKey)).blocked) {
          return response.status(429).json({ error: '重置验证尝试次数过多，请稍后再试。' });
        }
        const row = await getUserTotpRow(env, session.userId);
        const expectedLabel = 'recovery_reset|' + sha256Hex(session.id);
        if (!pendingMatches(row, expectedLabel)) {
          return response.status(400).json({ error: '二维码已过期，请重新生成。' });
        }
        const plainSecret = decryptTotpSecret(row.pending_secret);
        if (!plainSecret) return response.status(500).json({ error: '无法解析临时密钥，请重试。' });
        const check = verifyTotpCode(plainSecret, totpCode, null, 1);
        if (!check.valid) {
          return response.status(400).json({ error: '6 位动态验证码不正确，请重试。' });
        }
        const consumed = await consumeRecoveryResetSession(env, recoveryResetToken);
        if (!consumed) {
          return response.status(401).json({ error: '恢复重置会话已使用或已过期。' });
        }

        const nowIso = new Date().toISOString();
        const nextEntries = [{
          id: randomUUID(),
          label: '动态验证器',
          provider: 'device',
          secret: row.pending_secret,
          last_step: check.step,
          created_at: nowIso
        }];
        const patchRes = await supabaseRest(
          env,
          '/rest/v1/gpaway_user_totp?user_id=eq.' + encodeURIComponent(session.userId) + '&auth_revision=eq.' + row.auth_revision,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: {
              enabled: true,
              totp_secrets: nextEntries,
              pending_secret: null,
              pending_label: null,
              pending_expires_at: null,
              updated_at: nowIso
            }
          }
        );
        if (!patchRes.ok || (await patchRes.json()).length !== 1) throw new Error('Failed to save reset TOTP');

        const recoveryCodes = await issueUserRecoveryCodes(env, session.userId, 'totp');
        const user = await getAuthUserById(env, session.userId);
        if (user?.email) {
          await sendUserTotpEmail({
            to: user.email,
            subject: '动态验证器已重置',
            html: renderUserTotpResetNoticeEmail(user.email, '动态验证器', formatBeijingTime(nowIso)),
            ...require('./_lib/mail-copy').localized('UserTotpResetNotice', require('./_lib/mail-locale').requestLang(request), { email: user.email, time: formatBeijingTime(nowIso), label: '动态验证器' })
          }).catch(() => {});
        }
        await Promise.all([
          clearFailedLogin(env, resetKey),
          clearFailedLogin(env, `user-totp:${session.userId}`)
        ]);
        await recordAccountActivity(env, request, {
          userId: session.userId,
          category: 'security',
          action: 'totp_reset',
          method: 'recovery_code',
          detail: { label: '动态验证器' },
          createdAt: nowIso
        }).catch(() => {});

        if (request.headers.authorization?.startsWith('Bearer ')) {
          const authCheck = await baseAuth(request, { challenge: true });
          if (!authCheck.error && authCheck.user?.id === session.userId) {
            await proveSession(authCheck);
            setPrivacyProof(request, response, authCheck);
            return response.json({
              ok: true,
              enabled: true,
              count: nextEntries.length,
              recoveryCodes,
              recoveryCodeCount: recoveryCodes.length
            });
          }
        }
        if (!user) throw new Error('User unavailable');
        const tokenHash = await generateMagicLinkTokenHash(env, user.email);
        const proofToken = issueAuthProofToken(user.id);
        return response.json({
          ok: true,
          enabled: true,
          count: nextEntries.length,
          tokenHash,
          proofToken,
          recoveryCodes,
          recoveryCodeCount: recoveryCodes.length
        });
      }

      if (action === 'recovery-reset-passkey-options') {
        const { recoveryResetToken } = request.body || {};
        const session = await peekRecoveryResetSession(env, recoveryResetToken);
        if (!session) {
          return response.status(401).json({ error: '恢复重置会话已失效，请重新验证恢复码。' });
        }
        const ctx = getUserWebAuthnContext(request);
        const user = await getAuthUserById(env, session.userId);
        if (!user) throw new Error('User unavailable');
        const challenge = randomBytes(32).toString('base64url');
        const row = await createChallengeRow(env, {
          userId: session.userId,
          purpose: 'register',
          challenge,
          ip,
          ttlMs: 5 * 60_000
        });
        return response.json({
          ok: true,
          challengeId: row.id,
          options: {
            challenge,
            rp: { id: ctx.rpId, name: ctx.rpName },
            user: {
              id: Buffer.from(user.id, 'utf8').toString('base64url'),
              name: user.email,
              displayName: user.user_metadata?.gpaway_display_name || user.email
            },
            pubKeyCredParams: [
              { type: 'public-key', alg: -7 },
              { type: 'public-key', alg: -257 },
              { type: 'public-key', alg: -8 }
            ],
            authenticatorSelection: {
              residentKey: 'required',
              requireResidentKey: true,
              userVerification: 'required'
            },
            timeout: 60000,
            attestation: 'none'
          }
        });
      }

      if (action === 'recovery-reset-passkey-verify') {
        const { recoveryResetToken, challengeId, credential } = request.body || {};
        const session = await peekRecoveryResetSession(env, recoveryResetToken);
        if (!session) {
          return response.status(401).json({ error: '恢复重置会话已失效，请重新验证恢复码。' });
        }
        const resetKey = 'user-rec-reset:' + session.userId;
        if ((await checkBruteForce(env, resetKey)).blocked) {
          return response.status(429).json({ error: '重置验证尝试次数过多，请稍后再试。' });
        }
        const ctx = getUserWebAuthnContext(request);
        const chRow = await consumeChallengeRow(env, {
          challengeId,
          purpose: 'register',
          userId: session.userId
        });
        if (!chRow) {
          return response.status(400).json({ error: '注册请求已过期，请重试。' });
        }
        let parsed;
        try {
          parsed = verifyUserRegistrationResponse({
            credential,
            expectedChallenge: chRow.challenge,
            rpId: ctx.rpId,
            allowedOrigins: ctx.allowedOrigins
          });
        } catch {
          return response.status(400).json({ error: '通行密钥校验失败，请重试。' });
        }
        const consumed = await consumeRecoveryResetSession(env, recoveryResetToken);
        if (!consumed) {
          return response.status(401).json({ error: '恢复重置会话已使用或已过期。' });
        }

        const nowIso = new Date().toISOString();
        await supabaseRest(
          env,
          `/rest/v1/gpaway_user_passkeys?user_id=eq.${encodeURIComponent(session.userId)}&revoked_at=is.null`,
          { method: 'PATCH', body: { revoked_at: nowIso } }
        );
        const insRes = await supabaseRest(env, '/rest/v1/gpaway_user_passkeys', {
          method: 'POST',
          body: {
            user_id: session.userId,
            credential_id: parsed.credentialId,
            public_key_spki: parsed.publicKeySpki,
            algorithm: parsed.algorithm,
            sign_count: parsed.signCount,
            transports: parsed.transports,
            enabled: true,
            created_at: nowIso
          }
        });
        if (!insRes.ok) throw new Error('Failed to store reset passkey');

        const recoveryCodes = await issueUserRecoveryCodes(env, session.userId, 'passkey');
        const user = await getAuthUserById(env, session.userId);
        if (user?.email) {
          await sendUserTotpEmail({
            to: user.email,
            subject: '通行密钥已重置',
            html: renderUserPasskeyResetNoticeEmail(user.email, formatBeijingTime(nowIso)),
            ...require('./_lib/mail-copy').localized('UserPasskeyResetNotice', require('./_lib/mail-locale').requestLang(request), { email: user.email, time: formatBeijingTime(nowIso) })
          }).catch(() => {});
        }
        await Promise.all([
          clearFailedLogin(env, resetKey),
          clearFailedLogin(env, `user-totp:${session.userId}`)
        ]);
        await recordAccountActivity(env, request, {
          userId: session.userId,
          category: 'security',
          action: 'passkey_reset',
          method: 'recovery_code',
          createdAt: nowIso
        }).catch(() => {});

        if (request.headers.authorization?.startsWith('Bearer ')) {
          const authCheck = await baseAuth(request, { challenge: true });
          if (!authCheck.error && authCheck.user?.id === session.userId) {
            await proveSession(authCheck);
            setPrivacyProof(request, response, authCheck);
            return response.json({
              ok: true,
              hasPasskey: true,
              passkeyEnabled: true,
              passkeyCount: 1,
              recoveryCodes,
              recoveryCodeCount: recoveryCodes.length
            });
          }
        }
        if (!user) throw new Error('User unavailable');
        const tokenHash = await generateMagicLinkTokenHash(env, user.email);
        const proofToken = issueAuthProofToken(user.id);
        return response.json({
          ok: true,
          hasPasskey: true,
          passkeyEnabled: true,
          passkeyCount: 1,
          tokenHash,
          proofToken,
          recoveryCodes,
          recoveryCodeCount: recoveryCodes.length
        });
      }
    } catch {
      return response.status(503).json({ error: '安全验证服务暂不可用，请稍后重试。' });
    }
  }

  const challenge = request.method === 'GET' ? ['status','privacy-status'].includes(request.query?.action || 'status') :
    ['verify-login','verify-login-recovery','prove-auth-session'].includes(request.body?.action)
  const portal = require('./_lib/portal-user').isPrivacyPortalRequest(request);
  const privacyStatus = request.method === 'GET' && action === 'privacy-status' && portal;
  const privacyExportCode = request.method === 'POST' && action === 'send-code' && request.body?.purpose === 'export' && portal;
  const authResult = await getAuthenticatedUser(request,{challenge,
    allowSuspended:(challenge && action!=='privacy-status') || privacyStatus || privacyExportCode,
    allowHostTicket:challenge && !portal && action!=='privacy-status'});
  if (authResult.error) return response.status(authResult.status).json({ error: authResult.error, code:authResult.code });
  const { user, env } = authResult;

  try {
    if (request.method === 'GET' && action === 'privacy-status') {
      const required = !authResult.verified || await privacyVerificationRequired(request, authResult);
      if (required) return response.json({required:true, email:user.email});
      const consent = authResult.suspended && privacyStatus ? authResult :
        await require('./_lib/portal-user').checkAgreement(authResult);
      if (consent.error) return response.status(consent.status).json({code:consent.code, error:consent.error});
      return response.json({required:false, email:user.email, user:{id:user.id, email:user.email, suspended:authResult.suspended === true, googleLinked:Boolean(user.identities?.some(row => row.provider === 'google'))}});
    }

    if (request.method === 'GET' && action === 'status') {
      const row = await getUserTotpRow(env, user.id);
      const entries = getNormalizedEntries(row);
      const enabled = Boolean(row?.enabled);
      if (enabled && !entries.length) throw Error('Missing authenticators')
      if (!enabled && !authResult.verified) return response.status(401).json({error:'请重新登录'})
      if (!authResult.verified) return response.json({ok:true,enabled,verified:false})
      if (authResult.suspended) return response.json({ok:true,enabled,verified:true,suspended:true})
      const [pkStatus, recoveryCodeCount] = await Promise.all([
        getUserPasskeyStatus(env, user.id),
        countUnusedRecoveryCodes(env, user.id)
      ]);
      return response.json({
        ok: true,
        enabled,
        verified:authResult.verified,
        count: entries.length,
        hasPasskey: pkStatus.hasPasskey,
        passkeyEnabled: pkStatus.passkeyEnabled,
        passkeyCount: pkStatus.passkeyCount,
        passkeys: pkStatus.passkeys || [],
        recoveryCodeCount,
        authenticators: toPublicAuthenticators(entries)
      });
    }

    if (request.method !== 'POST') {
      return response.status(400).json({ error: '无效的请求操作。' });
    }

    if (
      request.headers?.host === 'privacy.gpaway.cn' &&
      !['verify-login', 'verify-login-recovery', 'prove-auth-session'].includes(action)
    ) {
      if (await privacyVerificationRequired(request, authResult)) {
        return response.status(403).json({ code: 'totp_required', error: '请先完成动态验证。' });
      }
    }

    if (action === 'prove-auth-session') {
      const proofToken = String(request.body?.proofToken || '');
      if (!verifyAuthProofToken(proofToken, user.id)) {
        return response.status(401).json({ error: '安全会话凭证无效或已过期。' });
      }
      // 恢复凭据通过唯一摘要兑换一次，重复提交和写入失败均拒绝。
      const claimed=await supabaseRest(env,'/rest/v1/gpaway_link_claims',{
        method:'POST',body:{digest:sha256Hex('recovery-proof:'+proofToken)}
      });
      if (!claimed.ok) return response.status(claimed.status===409?401:503).json({error:'安全会话凭证已使用或不可用。'});
      await proveSession(authResult);
      setPrivacyProof(request, response, authResult);
      return response.json({ ok: true });
    }

    if (action === 'send-code') {
      if (authResult.suspended && (!privacyExportCode || request.headers['x-gpaway-account'] !== user.id))
        return response.status(403).json({error:'请在隐私门户确认当前登录账号。'});
      const purpose = String(request.body?.purpose || '');
      if (!ALLOWED_PURPOSES.has(purpose)) {
        return response.status(400).json({ error: '无效的验证码用途。' });
      }
      const inline = require('./_lib/qa-account').inlineChallenge(authResult);
      if (!inline && !require('./_lib/email').mailConfigured()) {
        return response.status(503).json({ error: '邮件服务暂不可用，请稍后重试。' });
      }

      const recentRes = await supabaseRest(
        env,
        `/rest/v1/gpaway_user_totp_codes?user_id=eq.${encodeURIComponent(user.id)}&purpose=eq.${encodeURIComponent(purpose)}&order=issued_at.desc&limit=15`
      );
      if (!recentRes.ok) throw Error('Rate check unavailable');
      const recentList = await recentRes.json();
      if (!Array.isArray(recentList)) throw Error('Invalid rate data');
      const now = Date.now();
      if (recentList[0] && now - new Date(recentList[0].issued_at).getTime() < 60_000) {
        return response.status(429).json({ error: '验证码发送过于频繁，请 60 秒后再试。' });
      }
      const withinHour = recentList.filter(r => now - new Date(r.issued_at).getTime() < 3600_000);
      if (withinHour.length >= 15) {
        return response.status(429).json({ error: '1 小时内发送次数已达上限，请稍后再试。' });
      }

      const token = String(randomInt(1000000)).padStart(6, '0');
      const digest = hashUserTotpEmailCode(user.id, purpose, token);

      const insRes = await supabaseRest(env, '/rest/v1/gpaway_user_totp_codes', {
        method: 'POST',
        body: {
          user_id: user.id,
          purpose,
          digest,
          issued_at: new Date(now).toISOString(),
          attempts: 0,
          consumed: false
        }
      });
      if (!insRes.ok) throw new Error('Failed to store verification code');
      if (inline) return response.json({ ok: true, inlineCode: token });

      const lang = require('./_lib/mail-locale').requestLang(request);
      try {
        if (purpose === 'export') {
          const subject=lang==='en'?'Verify your GPAway data export':lang==='zh-Hant'?'確認匯出個人學業資料':'确认导出个人学业数据';
          const note=lang==='en'?'This code expires in 5 minutes. Do not share it.':lang==='zh-Hant'?'驗證碼 5 分鐘內有效。請勿轉傳，若非本人操作請忽略。':'验证码 5 分钟内有效。请勿转发，非本人操作请忽略。';
          await sendUserTotpEmail({to:user.email,subject,html:require('./_lib/email').wrapEmailLayout(subject,
            "<div style='font-size:36px;letter-spacing:5px;color:#7a2a25'>"+token+"</div>",{lang,rawBody:true,securityNote:note})});
        } else if (purpose === 'bind') {
          const existingTotpRow = await getUserTotpRow(env, user.id);
          const isTotpReset = getNormalizedEntries(existingTotpRow).length > 0;
          await sendUserTotpEmail({
            to: user.email,
            subject: isTotpReset ? '确认重置动态验证器' : '确认添加动态验证器',
            html: isTotpReset
              ? renderUserTotpResetCodeEmail(user.email, token)
              : renderUserTotpBindCodeEmail(user.email, token),
            ...require('./_lib/mail-copy').localized(isTotpReset ? 'UserTotpResetCode' : 'UserTotpBindCode', lang, { email: user.email, code: token })
          });
        } else if (purpose === 'disable') {
          await sendUserTotpEmail({
            to: user.email,
            subject: '确认关闭登录动态验证',
            html: renderUserTotpDisableCodeEmail(user.email, token),
            ...require('./_lib/mail-copy').localized('UserTotpDisableCode', lang, { email: user.email, code: token })
          });
        } else if (purpose === 'passkey_bind') {
          const pkStatus = await getUserPasskeyStatus(env, user.id);
          const isPasskeyReset = pkStatus.hasPasskey;
          await sendUserTotpEmail({
            to: user.email,
            subject: isPasskeyReset ? '确认重置通行密钥' : '确认设置通行密钥',
            html: isPasskeyReset
              ? renderUserPasskeyResetCodeEmail(user.email, token)
              : renderUserPasskeyBindCodeEmail(user.email, token),
            ...require('./_lib/mail-copy').localized(isPasskeyReset ? 'UserPasskeyResetCode' : 'UserPasskeyBindCode', lang, { email: user.email, code: token })
          });
        } else if (purpose === 'passkey_delete') {
          await sendUserTotpEmail({
            to: user.email,
            subject: '确认删除通行密钥',
            html: renderUserPasskeyDeleteCodeEmail(user.email, token),
            ...require('./_lib/mail-copy').localized('UserPasskeyDeleteCode', lang, { email: user.email, code: token })
          });
        } else {
          await sendUserTotpEmail({
            to: user.email,
            subject: '确认关闭通行密钥登录',
            html: renderUserPasskeyDisableCodeEmail(user.email, token),
            ...require('./_lib/mail-copy').localized('UserPasskeyDisableCode', lang, { email: user.email, code: token })
          });
        }
      } catch {
        return response.status(503).json({ error: '验证码邮件发送失败，请稍后重试。' });
      }

      return response.json({ ok: true });
    }

    if (action === 'init-bind') {
      const { emailCode } = request.body || {};
      const existingRow = await getUserTotpRow(env, user.id);
      const entries = getNormalizedEntries(existingRow);
      if (entries.length >= MAX_AUTHENTICATORS) {
        return response.status(400).json({ error: `最多支持同时绑定 ${MAX_AUTHENTICATORS} 个动态验证器。` });
      }

      const codeCheck = await verifyUserEmailCode(env, user.id, 'bind', emailCode);
      if (!codeCheck.ok) {
        return response.status(codeCheck.status).json({ error: codeCheck.error });
      }

      const deviceLabel = gpDeviceName(request);
      const plainSecret = generateTotpSecret();
      const encryptedSecret = encryptTotpSecret(plainSecret);
      const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

      await saveAuthenticator(env,user.id,existingRow,{
        pending_secret:encryptedSecret,pending_label:pendingLabel(authResult,'device'),pending_expires_at:expiresAt
      })

      const otpauthUri = buildOtpAuthUri({
        issuer: 'GPAway',
        account: user.email,
        secret: plainSecret
      });
      const qrSvg = await QRCode.toString(otpauthUri, {
        type: 'svg',
        margin: 1,
        width: 200,
        color: { dark: '#1a1c20', light: '#ffffff' }
      });

      return response.json({
        ok: true,
        secret: plainSecret,
        qrSvg,
        label: deviceLabel
      });
    }

    if (action === 'confirm-bind') {
      const totpSetKey = 'user-totp-set:' + user.id;
      if ((await checkBruteForce(env, totpSetKey)).blocked) {
        return response.status(429).json({ error: '验证尝试次数过多，请稍后再试。' });
      }
      const { totpCode } = request.body || {};
      const row = await getUserTotpRow(env, user.id);
      if (!pendingMatches(row,pendingLabel(authResult,'device'))) {
        return response.status(400).json({ error: '绑定会话已过期，请重新发送邮箱验证码并扫码。' });
      }
      const plainSecret = decryptTotpSecret(row.pending_secret);
      if (!plainSecret) {
        return response.status(500).json({ error: '无法解析临时验证器密钥，请重新生成二维码。' });
      }
      const check = verifyTotpCode(plainSecret, totpCode, null, 1);
      if (!check.valid) {
        return response.status(400).json({ error: '6 位动态验证码不正确，请确认手机时间已同步后重试。' });
      }

      const finalLabel = gpDeviceName(request);
      const nowIso = new Date().toISOString();
      const hadExistingTotp = getNormalizedEntries(row).length > 0;
      // Replace existing entries so resetting TOTP cleanly invalidates previous authenticators
      const entries = [{
        id: randomUUID(),
        label: finalLabel,
        provider: 'device',
        secret: row.pending_secret,
        last_step: check.step,
        created_at: nowIso
      }];

      const patchRes = await supabaseRest(env,'/rest/v1/gpaway_user_totp?user_id=eq.'+encodeURIComponent(user.id)+'&auth_revision=eq.'+row.auth_revision,{
        method: 'PATCH', headers:{Prefer:'return=representation'},
        body: {
          enabled: true,
          totp_secrets: entries,
          pending_secret: null,
          pending_label: null,
          pending_expires_at: null,
          updated_at: nowIso
        }
      });
      if (!patchRes.ok || (await patchRes.json()).length!==1) throw new Error('Failed to save bound TOTP');
      await clearFailedLogin(env, totpSetKey);
      await proveSession(authResult,'totp')
      const [recoveryCodes, pkStatus] = await Promise.all([
        issueUserRecoveryCodes(env, user.id, 'totp'),
        getUserPasskeyStatus(env, user.id)
      ]);

      await sendUserTotpEmail({
        to: user.email,
        subject: hadExistingTotp ? '动态验证器已重置' : '已绑定新的动态验证器',
        html: hadExistingTotp
          ? renderUserTotpResetNoticeEmail(user.email, finalLabel, formatBeijingTime(nowIso))
          : renderUserTotpBoundNoticeEmail(user.email, finalLabel, formatBeijingTime(nowIso)),
        ...require('./_lib/mail-copy').localized(hadExistingTotp ? 'UserTotpResetNotice' : 'UserTotpBoundNotice', require('./_lib/mail-locale').requestLang(request), {email:user.email, time:formatBeijingTime(nowIso), label:finalLabel})
      }).catch(() => {});
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: hadExistingTotp ? 'totp_reset' : 'totp_bind',
        method: 'email_code',
        detail: { label: finalLabel },
        createdAt: nowIso
      }).catch(() => {});

      return response.json({
        ok: true,
        enabled: true,
        count: entries.length,
        hasPasskey: pkStatus.hasPasskey,
        passkeyEnabled: pkStatus.passkeyEnabled,
        passkeyCount: pkStatus.passkeyCount,
        recoveryCodes,
        recoveryCodeCount: recoveryCodes.length,
        authenticators: toPublicAuthenticators(entries)
      });
    }

    if (action === 'passkey-register-options') {
      const { emailCode } = request.body || {};
      const codeCheck = await verifyUserEmailCode(env, user.id, 'passkey_bind', emailCode);
      if (!codeCheck.ok) {
        return response.status(codeCheck.status).json({ error: codeCheck.error });
      }
      const ctx = getUserWebAuthnContext(request);
      const challenge = randomBytes(32).toString('base64url');
      const chRow = await createChallengeRow(env, {
        userId: user.id,
        purpose: 'register',
        challenge,
        ip: getClientIp(request),
        ttlMs: 5 * 60_000
      });
      return response.json({
        ok: true,
        challengeId: chRow.id,
        options: {
          challenge,
          rp: { id: ctx.rpId, name: ctx.rpName },
          user: {
            id: Buffer.from(user.id, 'utf8').toString('base64url'),
            name: user.email,
            displayName: user.user_metadata?.gpaway_display_name || user.email
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
            { type: 'public-key', alg: -8 }
          ],
          authenticatorSelection: {
            residentKey: 'required',
            requireResidentKey: true,
            userVerification: 'required'
          },
          timeout: 60000,
          attestation: 'none'
        }
      });
    }

    if (action === 'passkey-register-verify') {
      const { challengeId, credential } = request.body || {};
      const ctx = getUserWebAuthnContext(request);
      const chRow = await consumeChallengeRow(env, {
        challengeId,
        purpose: 'register',
        userId: user.id
      });
      if (!chRow) {
        return response.status(400).json({ error: '注册请求已过期，请重试。' });
      }
      let parsed;
      try {
        parsed = verifyUserRegistrationResponse({
          credential,
          expectedChallenge: chRow.challenge,
          rpId: ctx.rpId,
          allowedOrigins: ctx.allowedOrigins
        });
      } catch {
        return response.status(400).json({ error: '通行密钥校验失败，请重试。' });
      }

      const nowIso = new Date().toISOString();
      const pkBefore = await getUserPasskeyStatus(env, user.id);
      await supabaseRest(
        env,
        `/rest/v1/gpaway_user_passkeys?user_id=eq.${encodeURIComponent(user.id)}&revoked_at=is.null`,
        { method: 'PATCH', body: { revoked_at: nowIso } }
      );
      const insRes = await supabaseRest(env, '/rest/v1/gpaway_user_passkeys', {
        method: 'POST',
        body: {
          user_id: user.id,
          credential_id: parsed.credentialId,
          public_key_spki: parsed.publicKeySpki,
          algorithm: parsed.algorithm,
          sign_count: parsed.signCount,
          transports: parsed.transports,
          enabled: true,
          created_at: nowIso
        }
      });
      if (!insRes.ok) throw new Error('Failed to store user passkey');

      const recoveryCodes = await issueUserRecoveryCodes(env, user.id, 'passkey');
      await sendUserTotpEmail({
        to: user.email,
        subject: pkBefore.hasPasskey ? '通行密钥已重置' : '已设置新的通行密钥',
        html: pkBefore.hasPasskey
          ? renderUserPasskeyResetNoticeEmail(user.email, formatBeijingTime(nowIso))
          : renderUserPasskeyBoundNoticeEmail(user.email, formatBeijingTime(nowIso)),
        ...require('./_lib/mail-copy').localized(pkBefore.hasPasskey ? 'UserPasskeyResetNotice' : 'UserPasskeyBoundNotice', require('./_lib/mail-locale').requestLang(request), { email: user.email, time: formatBeijingTime(nowIso) })
      }).catch(() => {});
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: pkBefore.hasPasskey ? 'passkey_reset' : 'passkey_bind',
        method: 'passkey',
        createdAt: nowIso
      }).catch(() => {});
      const pkAfter = await getUserPasskeyStatus(env, user.id);

      return response.json({
        ok: true,
        hasPasskey: true,
        passkeyEnabled: true,
        passkeyCount: pkAfter.passkeyCount || 1,
        passkeys: pkAfter.passkeys || [],
        recoveryCodes,
        recoveryCodeCount: recoveryCodes.length
      });
    }

    if (action === 'passkey-enable') {
      const pkStatus = await getUserPasskeyStatus(env, user.id);
      if (!pkStatus.hasPasskey) {
        return response.status(400).json({ error: '请先设置通行密钥后再开启。' });
      }
      const patchRes = await supabaseRest(
        env,
        `/rest/v1/gpaway_user_passkeys?user_id=eq.${encodeURIComponent(user.id)}&revoked_at=is.null`,
        { method: 'PATCH', body: { enabled: true } }
      );
      if (!patchRes.ok) throw new Error('Failed to enable passkey');
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: 'passkey_enable',
        method: 'passkey'
      }).catch(() => {});
      const pkAfter = await getUserPasskeyStatus(env, user.id);
      return response.json({
        ok: true,
        hasPasskey: true,
        passkeyEnabled: true,
        passkeyCount: pkAfter.passkeyCount,
        passkeys: pkAfter.passkeys || []
      });
    }

    if (action === 'passkey-disable') {
      const { emailCode } = request.body || {};
      const codeCheck = await verifyUserEmailCode(env, user.id, 'passkey_disable', emailCode);
      if (!codeCheck.ok) {
        return response.status(codeCheck.status).json({ error: codeCheck.error });
      }
      const pkStatus = await getUserPasskeyStatus(env, user.id);
      if (pkStatus.hasPasskey) {
        const patchRes = await supabaseRest(
          env,
          `/rest/v1/gpaway_user_passkeys?user_id=eq.${encodeURIComponent(user.id)}&revoked_at=is.null`,
          { method: 'PATCH', body: { enabled: false } }
        );
        if (!patchRes.ok) throw new Error('Failed to disable passkey');
      }
      const nowIso = new Date().toISOString();
      await sendUserTotpEmail({
        to: user.email,
        subject: '通行密钥登录已关闭',
        html: renderUserPasskeyDisabledNoticeEmail(user.email, formatBeijingTime(nowIso)),
        ...require('./_lib/mail-copy').localized('UserPasskeyDisabledNotice', require('./_lib/mail-locale').requestLang(request), { email: user.email, time: formatBeijingTime(nowIso) })
      }).catch(() => {});
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: 'passkey_disable',
        method: 'email_code',
        createdAt: nowIso
      }).catch(() => {});
      const pkAfter = await getUserPasskeyStatus(env, user.id);
      return response.json({
        ok: true,
        hasPasskey: pkAfter.hasPasskey,
        passkeyEnabled: false,
        passkeyCount: pkAfter.passkeyCount,
        passkeys: pkAfter.passkeys || []
      });
    }

    if (action === 'passkey-delete') {
      const { id, emailCode } = request.body || {};
      if (id !== undefined && id !== null && id !== '') {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id))) {
          return response.status(400).json({ error: '通行密钥编号无效。' });
        }
      }
      const codeCheck = await verifyUserEmailCode(env, user.id, 'passkey_delete', emailCode);
      if (!codeCheck.ok) {
        return response.status(codeCheck.status).json({ error: codeCheck.error });
      }
      const nowIso = new Date().toISOString();
      const targetFilter = id
        ? `&id=eq.${encodeURIComponent(String(id))}`
        : '';
      const delRes = await supabaseRest(
        env,
        `/rest/v1/gpaway_user_passkeys?user_id=eq.${encodeURIComponent(user.id)}&revoked_at=is.null${targetFilter}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: { revoked_at: nowIso, enabled: false }
        }
      );
      if (!delRes.ok) throw new Error('Failed to delete passkey');
      const deletedRows = await delRes.json();
      if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
        return response.status(404).json({ error: '未找到有效的通行密钥记录。' });
      }
      await sendUserTotpEmail({
        to: user.email,
        subject: '通行密钥已删除',
        html: renderUserPasskeyRemovedNoticeEmail(user.email, formatBeijingTime(nowIso)),
        ...require('./_lib/mail-copy').localized('UserPasskeyRemovedNotice', require('./_lib/mail-locale').requestLang(request), { email: user.email, time: formatBeijingTime(nowIso) })
      }).catch(() => {});
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: 'passkey_delete',
        method: 'email_code',
        detail: { deletedCount: deletedRows.length },
        createdAt: nowIso
      }).catch(() => {});
      const pkAfter = await getUserPasskeyStatus(env, user.id);
      return response.json({
        ok: true,
        hasPasskey: pkAfter.hasPasskey,
        passkeyEnabled: pkAfter.passkeyEnabled,
        passkeyCount: pkAfter.passkeyCount,
        passkeys: pkAfter.passkeys || []
      });
    }

    if (action === 'enable') {
      const row = await getUserTotpRow(env, user.id);
      const entries = getNormalizedEntries(row);
      if (!entries.length) {
        return response.status(400).json({ error: '请先添加至少一个动态验证器后再开启登录动态验证。' });
      }
      await saveAuthenticator(env,user.id,row,{enabled:true})
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: 'totp_enable',
        method: 'totp'
      }).catch(() => {});
      return response.json({ ok: true, enabled: true, count: entries.length, authenticators: toPublicAuthenticators(entries) });
    }

    if (action === 'disable') {
      const { totpCode, emailCode } = request.body || {};
      const row = await getUserTotpRow(env, user.id);
      const entries = getNormalizedEntries(row);

      if (typeof totpCode === 'string' && totpCode.trim()) {
        const totpSetKey = 'user-totp-set:' + user.id;
        if ((await checkBruteForce(env, totpSetKey)).blocked) {
          return response.status(429).json({ error: '验证尝试次数过多，请稍后再试。' });
        }
        const { matchedIndex, matchedStep } = matchBoundTotpCode(entries, totpCode);
        if (matchedIndex < 0) {
          return response.status(400).json({ error: '6 位动态验证码不正确或已失效，请重试或改用邮箱验证码。' });
        }
        entries[matchedIndex].last_step = matchedStep;
        await clearFailedLogin(env, totpSetKey);
      } else if (typeof emailCode === 'string' && emailCode.trim()) {
        const codeCheck = await verifyUserEmailCode(env, user.id, 'disable', emailCode);
        if (!codeCheck.ok) {
          return response.status(codeCheck.status).json({ error: codeCheck.error });
        }
      } else {
        return response.status(400).json({ error: '请输入 6 位动态验证码或邮箱验证码。' });
      }

      const nowIso = new Date().toISOString();
      if (row) {
        await saveAuthenticator(env,user.id,row,{enabled:false,totp_secrets:entries,pending_secret:null,pending_label:null,pending_expires_at:null})
      }
      const usedMethod = typeof totpCode === 'string' && totpCode.trim() ? 'totp' : 'email_code';
      await sendUserTotpEmail({
        to: user.email,
        subject: '登录动态验证已关闭',
        html: renderUserTotpDisabledNoticeEmail(user.email, formatBeijingTime(nowIso)),
        ...require('./_lib/mail-copy').localized('UserTotpDisabledNotice', require('./_lib/mail-locale').requestLang(request), {email:user.email, time:formatBeijingTime(nowIso)})
      }).catch(() => {});
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: 'totp_disable',
        method: usedMethod,
        createdAt: nowIso
      }).catch(() => {});
      return response.json({ ok: true, enabled: false, count: entries.length, authenticators: toPublicAuthenticators(entries) });
    }

    if (action === 'remove') {
      const { id, emailCode } = request.body || {};
      const row = await getUserTotpRow(env, user.id);
      const entries = getNormalizedEntries(row);
      const nextEntries = entries.filter(e => e.id !== id);
      if (nextEntries.length === entries.length) {
        return response.status(404).json({ error: '未找到对应的动态验证器记录。' });
      }
      let nextEnabled = Boolean(row?.enabled);
      if (nextEntries.length === 0 && nextEnabled) {
        if (!emailCode) {
          return response.status(403).json({ error: '请先验证并关闭登录动态验证后再移除最后一个验证器。' });
        }
        const codeCheck = await verifyUserEmailCode(env, user.id, 'disable', emailCode);
        if (!codeCheck.ok) {
          return response.status(codeCheck.status).json({ error: codeCheck.error });
        }
        nextEnabled = false;
      }
      const nowIso = new Date().toISOString();
      await saveAuthenticator(env,user.id,row,{totp_secrets:nextEntries,enabled:nextEnabled,pending_secret:null,pending_label:null,pending_expires_at:null});
      const removedEntry = entries.find(e => e.id === id);
      await sendUserTotpEmail({
        to: user.email,
        subject: '动态验证器已移除',
        html: renderUserTotpRemovedNoticeEmail(user.email, formatBeijingTime(nowIso)),
        ...require('./_lib/mail-copy').localized('UserTotpRemovedNotice', require('./_lib/mail-locale').requestLang(request), { email: user.email, time: formatBeijingTime(nowIso) })
      }).catch(() => {});
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: 'totp_remove',
        method: emailCode ? 'email_code' : 'totp',
        detail: removedEntry?.label ? { label: removedEntry.label } : {},
        createdAt: nowIso
      }).catch(() => {});
      return response.json({
        ok: true,
        enabled: nextEnabled,
        count: nextEntries.length,
        authenticators: toPublicAuthenticators(nextEntries)
      });
    }

    if (action === 'verify-login') {
      const bfKey = `user-totp:${user.id}`;
      const bf = await checkBruteForce(env, bfKey);
      if (bf.blocked) {
        return response.status(429).json({ error: `动态验证失败次数过多，请 ${bf.minutes} 分钟后再试，或使用恢复码验证。` });
      }
      const row = await getUserTotpRow(env, user.id);
      const entries = getNormalizedEntries(row);
      if (row?.enabled && !entries.length) throw Error('Missing authenticators')
      if (!row?.enabled) {
        return response.json({ ok: true });
      }
      const { matchedIndex, matchedStep } = matchBoundTotpCode(entries, request.body?.code);
      if (matchedIndex < 0) {
        const remain = Math.max(0, 5 - bf.row.attempts);
        return response.status(401).json({
          error: remain > 0
            ? `动态验证码不正确或已失效，还可尝试 ${remain} 次。`
            : '验证失败次数过多，请使用恢复码验证或发送邮件至 support@gpaway.cn 说明情况。'
        });
      }
      entries[matchedIndex].last_step = matchedStep;
      const used=await supabaseRest(env,'/rest/v1/gpaway_user_totp?user_id=eq.'+encodeURIComponent(user.id)+'&auth_revision=eq.'+row.auth_revision,{
        method:'PATCH',headers:{Prefer:'return=representation'},body:{totp_secrets:entries,updated_at:new Date().toISOString()}
      })
      if (!used.ok || (await used.json()).length!==1) throw Error('Authenticator changed')
      await clearFailedLogin(env, bfKey);
      await proveSession(authResult,'totp')
      setPrivacyProof(request, response, authResult);
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: 'totp_verify',
        method: 'totp'
      }).catch(() => {});
      return response.json({ ok: true });
    }

    if (action === 'verify-login-recovery') {
      const bfKey = `user-totp:${user.id}`;
      const bf = await checkBruteForce(env, bfKey);
      if (bf.blocked) {
        return response.status(429).json({ error: '验证失败次数过多，请稍后再试或发送邮件至 support@gpaway.cn 说明情况。' });
      }
      const check = await consumeUserRecoveryCode(env, user.id, request.body?.recoveryCode);
      if (!check.ok) {
        return response.status(401).json({ error: '恢复码不正确或已被使用。如无法验证，请发送邮件至 support@gpaway.cn 说明情况。' });
      }
      await clearFailedLogin(env, bfKey);
      await recordAccountActivity(env, request, {
        userId: user.id,
        category: 'security',
        action: 'recovery_login',
        method: 'recovery_code'
      }).catch(() => {});
      const recoveryResetToken = await createRecoveryResetSession(env, user.id, getClientIp(request));
      const [row, pkStatus] = await Promise.all([
        getUserTotpRow(env, user.id),
        getUserPasskeyStatus(env, user.id)
      ]);
      const hasTotp = Boolean(row?.enabled || getNormalizedEntries(row).length > 0);
      return response.json({
        ok: true,
        resetRequired: true,
        recoveryResetToken,
        hasTotp,
        hasPasskey: pkStatus.hasPasskey
      });
    }

    return response.status(400).json({ error: '未知的安全验证操作。' });
  } catch {
    const isPasskeyAction = String(action || '').startsWith('passkey-') ||
      (action === 'send-code' && String(request.body?.purpose || '').startsWith('passkey_'));
    return response.status(503).json({
      error: isPasskeyAction
        ? '通行密钥服务暂不可用，请稍后重试。'
        : '安全验证服务暂不可用，请稍后重试。'
    });
  }
};

// 限定导出操作只能消费本人的导出专用邮件码。
module.exports.consumeExportCode=(env,id,code)=>verifyUserEmailCode(env,id,'export',code);
