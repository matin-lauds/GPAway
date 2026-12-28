const { sha256, sha256Hex, toB64u, fromB64u, safeEqualStr, safeEqualBuf, sanitizeTransports } = require('./webauthn-common');
const { createHmac, createPublicKey, randomBytes, verify } = require('node:crypto');
const { isAllowedOrigin, supabaseRest, formatBeijingTime } = require('./supabase');
const {
  decodeCbor,
  coseKeyToSpki,
  parseAuthenticatorData,
  generateRecoveryCodes,
  normalizeRecoveryCode
} = require('./admin-passkey');

const SHARED_DOMAIN_ORIGINS = new Set([
  'https://gpaway.cn',
  'https://www.gpaway.cn',
  'https://privacy.gpaway.cn'
]);

const UUID_RE = require('./uuid');

// 获取用户认证上下文。
function getUserWebAuthnContext(request) {
  const origin = request.headers?.origin || (request.headers?.host ? `https://${request.headers.host}` : '');
  if (!isAllowedOrigin(origin)) {
    throw new Error('Disallowed WebAuthn origin');
  }
  const parsed = new URL(origin);
  if (parsed.hostname === 'gpaway.cn' || parsed.hostname === 'www.gpaway.cn' || parsed.hostname === 'privacy.gpaway.cn') {
    return {
      rpId: 'gpaway.cn',
      rpName: 'GPAway',
      allowedOrigins: SHARED_DOMAIN_ORIGINS
    };
  }
  return {
    rpId: parsed.hostname,
    rpName: 'GPAway',
    allowedOrigins: new Set([origin])
  };
}

// 校验用户端认证数据。
function verifyUserClientData(clientDataJSONB64, expectedType, expectedChallengeB64, allowedOrigins) {
  const clientDataBuf = fromB64u(clientDataJSONB64);
  let data;
  try {
    data = JSON.parse(clientDataBuf.toString('utf8'));
  } catch {
    throw new Error('Invalid clientDataJSON');
  }
  if (!data || data.type !== expectedType) throw new Error('Unexpected clientData type');
  if (!safeEqualStr(data.challenge, expectedChallengeB64)) throw new Error('Challenge mismatch');
  if (!allowedOrigins || !allowedOrigins.has(data.origin)) throw new Error('Origin mismatch');
  if (data.crossOrigin === true) throw new Error('Cross-origin credential rejected');
  return { clientDataBuf, clientData: data };
}

// 验证用户注册响应。
function verifyUserRegistrationResponse({ credential, expectedChallenge, rpId, allowedOrigins }) {
  if (!credential || typeof credential !== 'object' || !credential.response) {
    throw new Error('Missing registration credential');
  }
  verifyUserClientData(credential.response.clientDataJSON, 'webauthn.create', expectedChallenge, allowedOrigins);

  const attBuf = fromB64u(credential.response.attestationObject);
  const { value: attObj } = decodeCbor(attBuf, 0);
  if (!(attObj instanceof Map)) throw new Error('Invalid attestationObject');
  const authDataBuf = attObj.get('authData');
  if (!Buffer.isBuffer(authDataBuf)) throw new Error('Missing authData');

  const authData = parseAuthenticatorData(authDataBuf);
  if (!safeEqualBuf(authData.rpIdHash, sha256(rpId))) throw new Error('rpIdHash mismatch');
  if (!authData.up) throw new Error('User presence required');
  if (!authData.uv) throw new Error('User verification required');
  if (!authData.at || !authData.credentialId || !authData.cosePublicKey) {
    throw new Error('Attested credential data missing');
  }

  const expectedCredIdB64 = toB64u(authData.credentialId);
  const rawIdB64 = credential.rawId || credential.id;
  if (!safeEqualStr(rawIdB64, expectedCredIdB64)) throw new Error('Credential ID mismatch');

  const { algorithm, spki } = coseKeyToSpki(authData.cosePublicKey);
  return {
    credentialId: expectedCredIdB64,
    publicKeySpki: spki.toString('base64'),
    algorithm,
    signCount: authData.signCount,
    transports: sanitizeTransports(credential.response.transports)
  };
}

// 验证用户登录响应。
function verifyUserAuthenticationResponse({ credential, expectedChallenge, storedKey, rpId, allowedOrigins }) {
  if (!credential || typeof credential !== 'object' || !credential.response || !storedKey) {
    throw new Error('Missing authentication credential');
  }
  if (!safeEqualStr(credential.rawId || credential.id, storedKey.credential_id)) {
    throw new Error('Credential ID mismatch');
  }

  const { clientDataBuf } = verifyUserClientData(
    credential.response.clientDataJSON,
    'webauthn.get',
    expectedChallenge,
    allowedOrigins
  );
  const authDataBuf = fromB64u(credential.response.authenticatorData);
  const sigBuf = fromB64u(credential.response.signature);

  const authData = parseAuthenticatorData(authDataBuf);
  if (!safeEqualBuf(authData.rpIdHash, sha256(rpId))) throw new Error('rpIdHash mismatch');
  if (!authData.up) throw new Error('User presence required');
  if (!authData.uv) throw new Error('User verification required');

  const storedCount = Number(storedKey.sign_count || 0);
  if (storedCount > 0 || authData.signCount > 0) {
    if (authData.signCount <= storedCount) throw new Error('Authenticator counter rollback');
  }

  const signedData = Buffer.concat([authDataBuf, sha256(clientDataBuf)]);
  const pubKey = createPublicKey({
    key: Buffer.from(storedKey.public_key_spki, 'base64'),
    format: 'der',
    type: 'spki'
  });
  const alg = Number(storedKey.algorithm);
  const digestAlg = alg === -8 ? null : 'sha256';
  const ok = verify(digestAlg, signedData, pubKey, sigBuf);
  if (!ok) throw new Error('Invalid WebAuthn signature');

  return { signCount: authData.signCount };
}

// 计算用户恢复码摘要。
function hashUserRecoveryCode(userId, rawCode) {
  const normalized = normalizeRecoveryCode(rawCode);
  if (normalized.length !== 16) return '';
  const key = require('./keys')('USER_RECOVERY');
  return createHmac('sha256', key).update(`${userId}:${normalized}`).digest('hex');
}

// 签发用户恢复码。
async function issueUserRecoveryCodes(env, userId, source = 'totp') {
  const delRes = await supabaseRest(
    env,
    `/rest/v1/gpaway_user_recovery_codes?user_id=eq.${encodeURIComponent(userId)}&used_at=is.null`,
    { method: 'DELETE' }
  );
  if (!delRes.ok) throw new Error('Failed to rotate recovery codes');

  const codes = generateRecoveryCodes(8);
  const safeSource = source === 'passkey' ? 'passkey' : 'totp';
  const rows = codes.map(code => ({
    user_id: userId,
    code_hash: hashUserRecoveryCode(userId, code),
    source: safeSource
  }));
  const insRes = await supabaseRest(env, '/rest/v1/gpaway_user_recovery_codes', {
    method: 'POST',
    body: rows
  });
  if (!insRes.ok) throw new Error('Failed to store recovery codes');
  return codes;
}

// 统计可用恢复码。
async function countUnusedRecoveryCodes(env, userId) {
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_user_recovery_codes?select=id&user_id=eq.${encodeURIComponent(userId)}&used_at=is.null`
  );
  if (!res.ok) return 0;
  const rows = await res.json();
  return Array.isArray(rows) ? rows.length : 0;
}

// 查询通行密钥状态。
async function getUserPasskeyStatus(env, userId) {
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_user_passkeys?select=id,enabled,transports,created_at,last_used_at,algorithm&user_id=eq.${encodeURIComponent(userId)}&revoked_at=is.null&order=created_at.desc`
  );
  if (!res.ok) return { passkeyCount: 0, hasPasskey: false, passkeyEnabled: false, passkeys: [] };
  const rows = await res.json();
  const list = Array.isArray(rows) ? rows : [];
  return {
    passkeyCount: list.length,
    hasPasskey: list.length > 0,
    passkeyEnabled: list.some(r => r.enabled === true),
    passkeys: list.map((r, idx) => ({
      id: r.id,
      label: list.length > 1 ? `通行密钥 ${idx + 1}` : '通行密钥',
      enabled: r.enabled !== false,
      transports: Array.isArray(r.transports) ? r.transports : [],
      createdAt: r.created_at || null,
      createdAtFormatted: r.created_at ? formatBeijingTime(r.created_at) : '已设置',
      lastUsedAt: r.last_used_at || null,
      lastUsedAtFormatted: r.last_used_at ? formatBeijingTime(r.last_used_at) : null
    }))
  };
}

// 统计有效密钥。
async function countActiveUserPasskeys(env, userId) {
  const st = await getUserPasskeyStatus(env, userId);
  return st.passkeyCount;
}

// 消费一次性恢复码。
async function consumeUserRecoveryCode(env, userId, rawCode) {
  const codeHash = hashUserRecoveryCode(userId, rawCode);
  if (!codeHash) return { ok: false, remaining: 0 };
  const patchRes = await supabaseRest(
    env,
    `/rest/v1/gpaway_user_recovery_codes?user_id=eq.${encodeURIComponent(userId)}&code_hash=eq.${codeHash}&used_at=is.null`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: { used_at: new Date().toISOString() }
    }
  );
  if (!patchRes.ok) throw new Error('Failed to verify recovery code');
  const updated = await patchRes.json();
  if (!Array.isArray(updated) || updated.length !== 1) {
    return { ok: false, remaining: 0 };
  }
  const remaining = await countUnusedRecoveryCodes(env, userId);
  return { ok: true, remaining };
}

// 创建挑战记录。
async function createChallengeRow(env, { userId = null, purpose, challenge, ip = '', ttlMs = 5 * 60_000 }) {
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  const res = await supabaseRest(env, '/rest/v1/gpaway_user_passkey_challenges', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: {
      user_id: userId,
      purpose,
      challenge,
      ip: String(ip || '').slice(0, 80),
      expires_at: expiresAt
    }
  });
  if (!res.ok) throw new Error('Failed to create challenge');
  const rows = await res.json();
  if (!rows?.[0]?.id) throw new Error('Missing challenge id');
  return rows[0];
}

// 消费挑战记录。
async function consumeChallengeRow(env, { challengeId, purpose, userId = null }) {
  if (!UUID_RE.test(String(challengeId || ''))) return null;
  const userFilter = userId ? `&user_id=eq.${encodeURIComponent(userId)}` : '';
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_user_passkey_challenges?id=eq.${encodeURIComponent(challengeId)}&purpose=eq.${encodeURIComponent(purpose)}&consumed_at=is.null${userFilter}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: { consumed_at: new Date().toISOString() }
    }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  const row = rows?.[0];
  if (!row || !(Date.parse(row.expires_at) > Date.now())) return null;
  return row;
}

// 创建恢复会话。
async function createRecoveryResetSession(env, userId, ip = '') {
  const secret = randomBytes(24).toString('base64url');
  const hash = sha256Hex(secret);
  const row = await createChallengeRow(env, {
    userId,
    purpose: 'recovery_reset',
    challenge: hash,
    ip,
    ttlMs: 15 * 60_000
  });
  return `${row.id}.${secret}`;
}

// 解析恢复令牌。
function parseRecoveryResetToken(rawToken) {
  if (typeof rawToken !== 'string') return null;
  const dot = rawToken.indexOf('.');
  if (dot < 0) return null;
  const id = rawToken.slice(0, dot);
  const secret = rawToken.slice(dot + 1);
  if (!UUID_RE.test(id) || secret.length < 16) return null;
  return { id, secret, hash: sha256Hex(secret) };
}

// 检查恢复会话但不消费。
async function peekRecoveryResetSession(env, rawToken) {
  const parsed = parseRecoveryResetToken(rawToken);
  if (!parsed) return null;
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_user_passkey_challenges?id=eq.${encodeURIComponent(parsed.id)}&purpose=eq.recovery_reset&consumed_at=is.null&limit=1`
  );
  if (!res.ok) return null;
  const row = (await res.json())?.[0];
  if (!row || !row.user_id || !(Date.parse(row.expires_at) > Date.now())) return null;
  if (!safeEqualStr(row.challenge, parsed.hash)) return null;
  return { id: row.id, userId: row.user_id, challenge: row.challenge };
}

// 消费恢复会话。
async function consumeRecoveryResetSession(env, rawToken) {
  const parsed = parseRecoveryResetToken(rawToken);
  if (!parsed) return null;
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_user_passkey_challenges?id=eq.${encodeURIComponent(parsed.id)}&purpose=eq.recovery_reset&challenge=eq.${encodeURIComponent(parsed.hash)}&consumed_at=is.null`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: { consumed_at: new Date().toISOString() }
    }
  );
  if (!res.ok) return null;
  const row = (await res.json())?.[0];
  if (!row || !row.user_id || !(Date.parse(row.expires_at) > Date.now())) return null;
  return { id: row.id, userId: row.user_id };
}

// 签发认证证明。
function issueAuthProofToken(userId) {
  const expires = String(Date.now() + 90_000);
  const nonce = randomBytes(12).toString('base64url');
  const payload = `${userId}.${expires}.${nonce}`;
  const key = require('./keys')('USER_PASSKEY_PROOF');
  const sig = createHmac('sha256', key).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

// 校验认证证明。
function verifyAuthProofToken(token, expectedUserId) {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [userId, expires, nonce, sig] = parts;
  if (!expectedUserId || userId !== expectedUserId) return false;
  const expMs = Number(expires);
  if (!Number.isFinite(expMs) || expMs <= Date.now() || !nonce) return false;
  if (!/^[a-f0-9]{64}$/.test(sig)) return false;
  const payload = `${userId}.${expires}.${nonce}`;
  const key = require('./keys')('USER_PASSKEY_PROOF');
  const expectedSig = createHmac('sha256', key).update(payload).digest('hex');
  return safeEqualBuf(Buffer.from(sig, 'hex'), Buffer.from(expectedSig, 'hex'));
}

// 按编号读取认证用户。
async function getAuthUserById(env, userId) {
  const res = await fetch(new URL(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, env.url), {
    redirect: 'error',
    headers: {
      apikey: env.serviceKey,
      Authorization: 'Bearer ' + env.serviceKey
    },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) return null;
  const user = await res.json();
  return user?.id && user?.email ? user : null;
}

// 生成登录链接令牌摘要。
async function generateMagicLinkTokenHash(env, email) {
  const res = await fetch(new URL('/auth/v1/admin/generate_link', env.url), {
    redirect: 'error',
    method: 'POST',
    headers: {
      apikey: env.serviceKey,
      Authorization: 'Bearer ' + env.serviceKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ type: 'magiclink', email }),
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error('Failed to mint login link');
  const data = await res.json();
  const tokenHash = data?.properties?.hashed_token || data?.hashed_token;
  if (!tokenHash) throw new Error('Missing login token hash');
  return tokenHash;
}

module.exports = {
  getUserWebAuthnContext,
  verifyUserRegistrationResponse,
  verifyUserAuthenticationResponse,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  hashUserRecoveryCode,
  issueUserRecoveryCodes,
  consumeUserRecoveryCode,
  countUnusedRecoveryCodes,
  getUserPasskeyStatus,
  countActiveUserPasskeys,
  createChallengeRow,
  consumeChallengeRow,
  createRecoveryResetSession,
  peekRecoveryResetSession,
  consumeRecoveryResetSession,
  issueAuthProofToken,
  verifyAuthProofToken,
  getAuthUserById,
  generateMagicLinkTokenHash,
  decodeCbor,
  coseKeyToSpki,
  parseAuthenticatorData
};