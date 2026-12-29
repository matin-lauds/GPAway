const { randomBytes, randomUUID } = require('node:crypto');
const QRCode = require('qrcode');
const { parseCookies, supabaseRest } = require('./supabase');
const {
  createAdminSession,
  checkBruteForce,
  clearFailedLogin
} = require('./admin-auth');
const {
  generateTotpSecret,
  encryptTotpSecret,
  decryptTotpSecret,
  verifyTotpCode,
  buildOtpAuthUri
} = require('./totp');
const {
  RP_ID,
  RP_NAME,
  sha256Hex,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
  generateRecoveryCodes,
  hashRecoveryCode
} = require('./admin-passkey');

const SESSION_COOKIE = 'gpaway_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 8;
const STAGE_COOKIE = 'gpaway_admin_stage';
const STAGE_TTL_SECONDS = 120;
const RECOVERY_COOKIE = 'gpaway_admin_recovery';
const RECOVERY_TTL_SECONDS = 600;
const CHALLENGE_TTL_MS = 3 * 60 * 1000;
const MAX_STAGE_FAILURES = 3;

// 拼接Cookie及其属性。
function buildCookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

// 写入多个Cookie。
function setCookies(response, list) {
  response.setHeader('Set-Cookie', list.length === 1 ? list[0] : list);
}

// 清除分阶段认证凭据。
function clearStageCookieHeader() {
  return buildCookie(STAGE_COOKIE, '', 0);
}

// 清除恢复会话凭据。
function clearRecoveryCookieHeader() {
  return buildCookie(RECOVERY_COOKIE, '', 0);
}

// 查询有效通行密钥。
async function listActivePasskeys(env, adminId) {
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_admin_passkeys?admin_id=eq.${encodeURIComponent(adminId)}&revoked_at=is.null&order=created_at.asc&limit=20`
  );
  if (!res.ok) throw new Error('Passkey lookup failed');
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

// 签发限时挑战。
async function issueChallenge(env, adminId, kind, ttlMs, payload = {}) {
  const raw = randomBytes(32).toString('base64url');
  const res = await supabaseRest(env, '/rest/v1/gpaway_admin_auth_challenges', {
    method: 'POST',
    body: {
      admin_id: adminId,
      kind,
      challenge_hash: sha256Hex(raw),
      payload,
      expires_at: new Date(Date.now() + ttlMs).toISOString()
    }
  });
  if (!res.ok) throw new Error('Failed to issue challenge');
  return raw;
}

// 读取挑战而不消费。
async function peekChallenge(env, rawToken, kind) {
  if (typeof rawToken !== 'string' || rawToken.length < 20) return null;
  const nowIso = encodeURIComponent(new Date().toISOString());
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_admin_auth_challenges?challenge_hash=eq.${encodeURIComponent(sha256Hex(rawToken))}&kind=eq.${encodeURIComponent(kind)}&consumed_at=is.null&expires_at=gt.${nowIso}&limit=1`
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return rows?.[0] || null;
}

// 校验并消费一次性挑战。
async function consumeChallenge(env, rawToken, kind, adminId = null) {
  if (typeof rawToken !== 'string' || rawToken.length < 20) return null;
  const nowIso = new Date().toISOString();
  const adminFilter = adminId ? `&admin_id=eq.${encodeURIComponent(adminId)}` : '';
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_admin_auth_challenges?challenge_hash=eq.${encodeURIComponent(sha256Hex(rawToken))}&kind=eq.${encodeURIComponent(kind)}${adminFilter}&consumed_at=is.null&expires_at=gt.${encodeURIComponent(nowIso)}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: { consumed_at: nowIso }
    }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return rows?.[0] || null;
}

// 更新挑战关联数据。
async function updateChallengePayload(env, id, payload) {
  const res = await supabaseRest(
    env,
    `/rest/v1/gpaway_admin_auth_challenges?id=eq.${encodeURIComponent(id)}&consumed_at=is.null`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: { payload }
    }
  );
  return res.ok && (await res.json()).length===1;
}

// 构造通行密钥注册选项。
function buildCreationOptions(admin, challenge, excludeKeys = []) {
  return {
    challenge,
    rp: { id: RP_ID, name: RP_NAME },
    user: {
      id: Buffer.from(String(admin.id), 'utf8').toString('base64url'),
      name: admin.username || 'admin',
      displayName: admin.username || 'GPAway Admin'
    },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 },
      { type: 'public-key', alg: -8 }
    ],
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'required'
    },
    timeout: CHALLENGE_TTL_MS,
    attestation: 'none',
    excludeCredentials: excludeKeys.map(k => ({
      id: k.credential_id,
      type: 'public-key',
      ...(Array.isArray(k.transports) && k.transports.length ? { transports: k.transports } : {})
    }))
  };
}

// 暂存待确认的动态口令密钥。
async function stageNewTotp(env, admin) {
  const secret = generateTotpSecret();
  const encryptedSecret = encryptTotpSecret(secret);
  const patchRes = await supabaseRest(
    env,
    `/rest/v1/gpaway_admins?id=eq.${encodeURIComponent(admin.id)}&auth_revision=eq.${admin.auth_revision}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: {
        totp_pending_secret: encryptedSecret,
        totp_pending_expires_at: new Date(Date.now() + 10 * 60_000).toISOString()
      }
    }
  );
  if (!patchRes.ok || !(await patchRes.json()).length) {
    throw new Error('TOTP pending save failed');
  }
  const otpauthUri = buildOtpAuthUri({
    issuer: RP_NAME,
    account: admin.username,
    secret
  });
  const qrSvg = await QRCode.toString(otpauthUri, {
    type: 'svg',
    margin: 2,
    width: 200,
    color: { dark: '#141415', light: '#FFFFFF' }
  });
  return { qrSvg, secret };
}

// 替换动态验证器并颁发恢复码。
async function replaceTotpAndIssueRecovery(env, admin, encryptedSecret, verifiedStep, { revokeOldPasskeys, newPasskey }) {
  const nowIso = new Date().toISOString();

  if (revokeOldPasskeys) {
    const revRes = await supabaseRest(
      env,
      `/rest/v1/gpaway_admin_passkeys?admin_id=eq.${encodeURIComponent(admin.id)}&revoked_at=is.null`,
      {
        method: 'PATCH',
        body: { revoked_at: nowIso }
      }
    );
    if (!revRes.ok) throw new Error('Failed to revoke old passkeys');
  }

  if (newPasskey) {
    const insPk = await supabaseRest(env, '/rest/v1/gpaway_admin_passkeys', {
      method: 'POST',
      body: {
        admin_id: admin.id,
        credential_id: newPasskey.credentialId,
        public_key_spki: newPasskey.publicKeySpki,
        algorithm: newPasskey.algorithm,
        sign_count: newPasskey.signCount || 0,
        transports: newPasskey.transports || []
      }
    });
    if (!insPk.ok) throw new Error('Failed to store replacement passkey');
  }

  const newEntries = [{
    id: randomUUID(),
    secret: encryptedSecret,
    last_step: verifiedStep,
    created_at: nowIso
  }];
  const nextRevision = Number(admin.auth_revision || 0) + 1;

  const patchRes = await supabaseRest(
    env,
    `/rest/v1/gpaway_admins?id=eq.${encodeURIComponent(admin.id)}&auth_revision=eq.${admin.auth_revision}&totp_pending_expires_at=eq.${encodeURIComponent(admin.totp_pending_expires_at)}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: {
        auth_mode: 'locked',
        passkey_setup_allowed: false,
        totp_secret: encryptedSecret,
        totp_secrets: newEntries,
        totp_pending_secret: null,
        totp_pending_expires_at: null,
        totp_enabled: true,
        totp_last_step: verifiedStep,
        auth_revision: nextRevision,
        last_login_at: nowIso
      }
    }
  );
  if (!patchRes.ok || !(await patchRes.json()).length) {
    throw new Error('Failed to update administrator TOTP');
  }

  await Promise.all([
    supabaseRest(env, `/rest/v1/gpaway_admin_sessions?admin_id=eq.${encodeURIComponent(admin.id)}`, { method: 'DELETE' }),
    supabaseRest(env, `/rest/v1/gpaway_admin_recovery_codes?admin_id=eq.${encodeURIComponent(admin.id)}&used_at=is.null`, { method: 'DELETE' })
  ]);

  const recoveryCodes = generateRecoveryCodes(8);
  const rows = recoveryCodes.map(code => ({
    admin_id: admin.id,
    code_hash: hashRecoveryCode(admin.id, code)
  }));
  const insRc = await supabaseRest(env, '/rest/v1/gpaway_admin_recovery_codes', {
    method: 'POST',
    body: rows
  });
  if (!insRc.ok) throw new Error('Failed to store recovery codes');

  return recoveryCodes;
}

// 分派管理员安全操作。
async function handleAdminSecurity(request, response, env, { action, clientIp, getPrimaryAdmin, getAdminTotpEntries }) {
  const cookies = parseCookies(request.headers.cookie);

  // 1. Public auth-status (locked mode, never leaks secrets/emails/credentials)
  if (request.method === 'GET' && action === 'auth-status') {
    const admin = await getPrimaryAdmin(env);
    const entries = getAdminTotpEntries(admin);
    let passkeys = [];
    if (admin) {
      passkeys = await listActivePasskeys(env, admin.id).catch(() => []);
    }
    const stage = await peekChallenge(env, cookies[STAGE_COOKIE], 'totp_stage');
    const hasStage = Boolean(stage && admin && stage.admin_id === admin.id && Number(stage.payload?.auth_revision) === Number(admin.auth_revision));
    return response.json({
      ok: true,
      authMode: 'locked',
      hasPasskey: passkeys.length > 0,
      totpEnabled: Boolean(admin?.totp_enabled && entries.length > 0),
      hasStage
    });
  }

  // 2. Step 1: Passkey auth options
  if (request.method === 'POST' && action === 'passkey-auth-options') {
    const bf = await checkBruteForce(env, `passkey-auth-opts:${clientIp}`);
    if (bf.blocked) return response.status(429).json({ error: '请求过于频繁，请稍后再试。' });
    const admin = await getPrimaryAdmin(env);
    if (!admin) return response.status(404).json({ error: '验证失败。' });
    const passkeys = await listActivePasskeys(env, admin.id);
    if (!passkeys.length) return response.status(403).json({ error: '通行密钥不可用。' });

    const challenge = await issueChallenge(env, admin.id, 'passkey_auth', CHALLENGE_TTL_MS, {
      auth_revision: Number(admin.auth_revision || 0)
    });
    return response.json({
      ok: true,
      publicKey: {
        challenge,
        rpId: RP_ID,
        timeout: CHALLENGE_TTL_MS,
        userVerification: 'required',
        allowCredentials: passkeys.map(k => ({
          id: k.credential_id,
          type: 'public-key',
          ...(Array.isArray(k.transports) && k.transports.length ? { transports: k.transports } : {})
        }))
      }
    });
  }

  // 3. Step 1: Passkey assertion verification -> sets 120s stage cookie for step 2 TOTP
  if (request.method === 'POST' && action === 'passkey-auth-verify') {
    const bfKey = `passkey-auth:${clientIp}`;
    const [bfIp, bfAcc] = await Promise.all([
      checkBruteForce(env, bfKey),
      checkBruteForce(env, 'admin-account:passkey-auth')
    ]);
    if (bfIp.blocked || bfAcc.blocked) return response.status(429).json({ error: '验证失败次数过多，请稍后再试。' });

    const { challenge, credential } = request.body || {};
    const admin = await getPrimaryAdmin(env);
    if (!admin) return response.status(401).json({ error: '验证失败。' });

    const chRow = await consumeChallenge(env, challenge, 'passkey_auth', admin.id);
    if (!chRow || Number(chRow.payload?.auth_revision) !== Number(admin.auth_revision)) {
      return response.status(401).json({ error: '验证已过期，请重试。' });
    }

    const passkeys = await listActivePasskeys(env, admin.id);
    const credId = credential?.rawId || credential?.id || '';
    const storedKey = passkeys.find(k => k.credential_id === credId);
    if (!storedKey) {
      return response.status(401).json({ error: '通行密钥验证失败。' });
    }

    let verified;
    try {
      verified = verifyAuthenticationResponse({ credential, expectedChallenge: challenge, storedKey });
    } catch {
      return response.status(401).json({ error: '通行密钥验证失败。' });
    }

    await clearFailedLogin(env, bfKey);
    await clearFailedLogin(env, 'admin-account:passkey-auth');
    const touched=await supabaseRest(env, `/rest/v1/gpaway_admin_passkeys?id=eq.${encodeURIComponent(storedKey.id)}&admin_id=eq.${encodeURIComponent(admin.id)}&revoked_at=is.null&sign_count=eq.${Number(storedKey.sign_count)}`, {
      method:'PATCH',headers:{Prefer:'return=representation'},
      body: {
        sign_count: verified.signCount,
        last_used_at: new Date().toISOString()
      }
    });
    if(!touched.ok || (await touched.json()).length!==1)throw Error('Passkey changed');

    const stageToken = await issueChallenge(env, admin.id, 'totp_stage', STAGE_TTL_SECONDS * 1000, {
      auth_revision: Number(admin.auth_revision || 0),
      passkey_id: storedKey.id,
      failed: 0
    });
    setCookies(response, [buildCookie(STAGE_COOKIE, stageToken, STAGE_TTL_SECONDS)]);
    return response.json({ ok: true, step: 'totp' });
  }

  // 4. Step 2: TOTP verification (ONLY reachable with valid Passkey stage cookie)
  if (request.method === 'POST' && action === 'login-totp-step2') {
    const bfKey = `login-totp-step2:${clientIp}`;
    const [bfIp, bfAcc] = await Promise.all([
      checkBruteForce(env, bfKey),
      checkBruteForce(env, 'admin-account:login-totp-step2')
    ]);
    if (bfIp.blocked || bfAcc.blocked) return response.status(429).json({ error: '验证失败次数过多，请稍后再试。' });

    const stageToken = cookies[STAGE_COOKIE];
    const stageRow = await peekChallenge(env, stageToken, 'totp_stage');
    const admin = await getPrimaryAdmin(env);
    if (
      !stageRow ||
      !admin ||
      stageRow.admin_id !== admin.id ||
      Number(stageRow.payload?.auth_revision) !== Number(admin.auth_revision)
    ) {
      setCookies(response, [clearStageCookieHeader()]);
      return response.status(401).json({ error: '验证已过期，请重新验证通行密钥。' });
    }

    const entries = getAdminTotpEntries(admin);
    if (!admin.totp_enabled || !entries.length) {
      setCookies(response, [clearStageCookieHeader()]);
      return response.status(403).json({ error: '验证不可用。' });
    }

    const { code } = request.body || {};
    let matchedIndex = -1;
    let matchedStep = null;
    for (let i = 0; i < entries.length; i++) {
      const plain = decryptTotpSecret(entries[i].secret);
      if (!plain) continue;
      const check = verifyTotpCode(plain, code, entries[i].last_step, 1);
      if (check.valid) {
        matchedIndex = i;
        matchedStep = check.step;
        break;
      }
    }

    if (matchedIndex === -1) {
      const nextFailed = Number(stageRow.payload?.failed || 0) + 1;
      if (nextFailed >= MAX_STAGE_FAILURES) {
        await consumeChallenge(env, stageToken, 'totp_stage', admin.id);
        setCookies(response, [clearStageCookieHeader()]);
        return response.status(401).json({ error: '验证失败，请重新验证通行密钥。', restart: true });
      }
      await updateChallengePayload(env, stageRow.id, { ...stageRow.payload, failed: nextFailed });
      return response.status(401).json({ error: '动态验证码不正确。' });
    }

    const consumed = await consumeChallenge(env, stageToken, 'totp_stage', admin.id);
    if (!consumed) {
      setCookies(response, [clearStageCookieHeader()]);
      return response.status(401).json({ error: '验证已过期，请重新验证通行密钥。', restart: true });
    }

    entries[matchedIndex] = { ...entries[matchedIndex], last_step: matchedStep };
    await clearFailedLogin(env, bfKey);
    await clearFailedLogin(env, 'admin-account:login-totp-step2');

    const used = await supabaseRest(
      env,
      `/rest/v1/gpaway_admins?id=eq.${encodeURIComponent(admin.id)}&auth_revision=eq.${admin.auth_revision}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: {
          totp_secrets: entries,
          totp_last_step: matchedStep,
          last_login_at: new Date().toISOString()
        }
      }
    );
    if (!used.ok || (await used.json()).length !== 1) throw new Error('Authenticator changed');

    await require('./access-controls').auditAdmin(env,admin.id,'login-totp-step2');
    const sessionToken = await createAdminSession(env, admin);
    setCookies(response, [
      buildCookie(SESSION_COOKIE, sessionToken, SESSION_TTL_SECONDS),
      clearStageCookieHeader()
    ]);
    return response.json({ ok: true, admin: { username: admin.username } });
  }

  // 5. Offline recovery reset flow (only way to reset locked admin)
  if (request.method === 'POST' && action === 'recovery-verify-code') {
    const bfKey = `recovery:${clientIp}`;
    const [bfIp, bfAcc] = await Promise.all([
      checkBruteForce(env, bfKey),
      checkBruteForce(env, 'admin-account:recovery')
    ]);
    if (bfIp.blocked || bfAcc.blocked) return response.status(429).json({ error: '尝试次数过多，请稍后再试。' });

    const admin = await getPrimaryAdmin(env);
    if (!admin) return response.status(401).json({ error: '恢复码无效。' });

    const digest = hashRecoveryCode(admin.id, request.body?.code);
    if (!digest) {
      return response.status(400).json({ error: '恢复码格式不正确。' });
    }

    const nowIso = new Date().toISOString();
    const useRes = await supabaseRest(
      env,
      `/rest/v1/gpaway_admin_recovery_codes?admin_id=eq.${encodeURIComponent(admin.id)}&code_hash=eq.${encodeURIComponent(digest)}&used_at=is.null`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: { used_at: nowIso }
      }
    );
    const usedRows = useRes.ok ? await useRes.json() : [];
    if (!Array.isArray(usedRows) || usedRows.length !== 1) {
      return response.status(401).json({ error: '恢复码无效或已使用。' });
    }

    await clearFailedLogin(env, bfKey);
    await clearFailedLogin(env, 'admin-account:recovery');

    const recToken = await issueChallenge(env, admin.id, 'recovery_stage', RECOVERY_TTL_SECONDS * 1000, {
      auth_revision: Number(admin.auth_revision || 0)
    });
    setCookies(response, [buildCookie(RECOVERY_COOKIE, recToken, RECOVERY_TTL_SECONDS)]);
    return response.json({ ok: true, step: 'passkey' });
  }

  if (request.method === 'POST' && action === 'recovery-passkey-options') {
    const recRow = await peekChallenge(env, cookies[RECOVERY_COOKIE], 'recovery_stage');
    const admin = await getPrimaryAdmin(env);
    if (!recRow || !admin || recRow.admin_id !== admin.id) {
      return response.status(401).json({ error: '恢复会话已过期，请重新输入恢复码。' });
    }
    const challenge = await issueChallenge(env, admin.id, 'passkey_reg', CHALLENGE_TTL_MS, { forRecovery: true, recoveryId:recRow.id });
    return response.json({ ok: true, publicKey: buildCreationOptions(admin, challenge, []) });
  }

  if (request.method === 'POST' && action === 'recovery-passkey-verify') {
    const recRow = await peekChallenge(env, cookies[RECOVERY_COOKIE], 'recovery_stage');
    const admin = await getPrimaryAdmin(env);
    if (!recRow || !admin || recRow.admin_id !== admin.id) {
      return response.status(401).json({ error: '恢复会话已过期，请重新输入恢复码。' });
    }
    const { challenge, credential } = request.body || {};
    const chRow = await consumeChallenge(env, challenge, 'passkey_reg', admin.id);
    if (!chRow || chRow.payload?.forRecovery !== true || chRow.payload.recoveryId!==recRow.id) {
      return response.status(401).json({ error: '注册会话已过期，请重试。' });
    }
    let verified;
    try {
      verified = verifyRegistrationResponse({ credential, expectedChallenge: challenge });
    } catch {
      return response.status(400).json({ error: '通行密钥验证失败，请重试。' });
    }
    if(!await updateChallengePayload(env, recRow.id, { ...recRow.payload, newPasskey: verified })) throw Error('Recovery changed');
    return response.json({ ok: true, step: 'totp' });
  }

  if (request.method === 'POST' && action === 'recovery-totp-init') {
    const recRow = await peekChallenge(env, cookies[RECOVERY_COOKIE], 'recovery_stage');
    const admin = await getPrimaryAdmin(env);
    if (!recRow || !admin || recRow.admin_id !== admin.id || !recRow.payload?.newPasskey) {
      return response.status(401).json({ error: '请先完成新通行密钥绑定。' });
    }
    const staged = await stageNewTotp(env, admin);
    if(!await updateChallengePayload(env,recRow.id,{...recRow.payload,pendingRevision:Number(admin.auth_revision)+1}))throw Error('Recovery changed');
    return response.json({ ok: true, qrSvg: staged.qrSvg, secret: staged.secret });
  }

  if (request.method === 'POST' && action === 'recovery-complete') {
    const recToken = cookies[RECOVERY_COOKIE];
    const recRow = await peekChallenge(env, recToken, 'recovery_stage');
    const admin = await getPrimaryAdmin(env);
    if (!recRow || !admin || recRow.admin_id !== admin.id || !recRow.payload?.newPasskey) {
      return response.status(401).json({ error: '恢复会话无效，请重新开始。' });
    }
    if(recRow.payload.pendingRevision!==Number(admin.auth_revision))return response.status(401).json({error:'请重新验证。'});
    const limit=await checkBruteForce(env,'admin-recovery-totp:'+recRow.id);
    if(limit.blocked)return response.status(429).json({error:'验证尝试次数过多。'});
    const candidateEncrypted = Date.parse(admin.totp_pending_expires_at) > Date.now() ? admin.totp_pending_secret : null;
    if (!candidateEncrypted) {
      return response.status(403).json({ error: '请先生成新的动态验证器二维码。' });
    }
    const secret = decryptTotpSecret(candidateEncrypted);
    if (!secret) return response.status(500).json({ error: '验证器密钥读取失败。' });
    const check = verifyTotpCode(secret, request.body?.code, null, 1);
    if (!check.valid) return response.status(400).json({ error: '动态验证码不正确。' });

    const consumed = await consumeChallenge(env, recToken, 'recovery_stage', admin.id);
    if (!consumed) return response.status(401).json({ error: '恢复会话已过期。' });

    await require('./access-controls').auditAdmin(env,admin.id,'recovery-complete');
    const recoveryCodes = await replaceTotpAndIssueRecovery(env, admin, candidateEncrypted, check.step, {
      revokeOldPasskeys: true,
      newPasskey: recRow.payload.newPasskey
    });

    const sessionToken = await createAdminSession(env, admin);
    setCookies(response, [
      buildCookie(SESSION_COOKIE, sessionToken, SESSION_TTL_SECONDS),
      clearRecoveryCookieHeader(),
      clearStageCookieHeader()
    ]);
    return response.json({ ok: true, admin: { username: admin.username }, recoveryCodes });
  }

  return response.status(403).json({ error: '已锁定，请使用离线恢复码重置。' });
}

module.exports = {
  STAGE_COOKIE,
  RECOVERY_COOKIE,
  clearStageCookieHeader,
  clearRecoveryCookieHeader,
  handleAdminSecurity
};
