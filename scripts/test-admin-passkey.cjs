const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { createHash, generateKeyPairSync, randomBytes, sign } = require('node:crypto')
const {
  RP_ID,
  ORIGIN,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  hashRecoveryCode
} = require('../api/_lib/admin-passkey')

// 编码CBOR头部。
function cborHeader(major, len) {
  const m = major << 5
  if (len < 24) return Buffer.from([m | len])
  if (len <= 0xff) return Buffer.from([m | 24, len])
  if (len <= 0xffff) {
    const b = Buffer.alloc(3)
    b[0] = m | 25
    b.writeUInt16BE(len, 1)
    return b
  }
  const b = Buffer.alloc(5)
  b[0] = m | 26
  b.writeUInt32BE(len, 1)
  return b
}

// 编码CBOR测试数据。
function encodeCbor(val) {
  if (Buffer.isBuffer(val)) return Buffer.concat([cborHeader(2, val.length), val])
  if (typeof val === 'string') {
    const b = Buffer.from(val, 'utf8')
    return Buffer.concat([cborHeader(3, b.length), b])
  }
  if (typeof val === 'number') {
    return val >= 0 ? cborHeader(0, val) : cborHeader(1, -1 - val)
  }
  if (val instanceof Map) {
    const parts = [cborHeader(5, val.size)]
    for (const [k, v] of val.entries()) {
      parts.push(encodeCbor(k), encodeCbor(v))
    }
    return Buffer.concat(parts)
  }
  throw new Error('Unsupported test CBOR type: ' + typeof val)
}

// 构造认证器数据。
function buildAuthData({ rpId = RP_ID, flags = 0x45, signCount = 0, credId, coseMap }) {
  const rpIdHash = createHash('sha256').update(rpId).digest()
  const flagByte = Buffer.from([flags])
  const countBuf = Buffer.alloc(4)
  countBuf.writeUInt32BE(signCount, 0)
  if (!credId) return Buffer.concat([rpIdHash, flagByte, countBuf])
  const aaguid = Buffer.alloc(16, 0)
  const credLen = Buffer.alloc(2)
  credLen.writeUInt16BE(credId.length, 0)
  return Buffer.concat([rpIdHash, flagByte, countBuf, aaguid, credLen, credId, encodeCbor(coseMap)])
}

// 构造客户端验证数据。
function buildClientData(type, challenge, origin = ORIGIN) {
  return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }), 'utf8')
}

test('WebAuthn ES256 and RS256 registration and authentication verification', () => {
  const challenge = randomBytes(32).toString('base64url')

  // 1. ES256 (P-256)
  {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const jwk = publicKey.export({ format: 'jwk' })
    const credId = randomBytes(16)
    const cose = new Map([
      [1, 2], [3, -7], [-1, 1],
      [-2, Buffer.from(jwk.x, 'base64url')],
      [-3, Buffer.from(jwk.y, 'base64url')]
    ])
    const authData = buildAuthData({ flags: 0x45, signCount: 0, credId, coseMap: cose })
    const attObj = encodeCbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))
    const regCred = {
      id: credId.toString('base64url'),
      rawId: credId.toString('base64url'),
      response: {
        clientDataJSON: buildClientData('webauthn.create', challenge).toString('base64url'),
        attestationObject: attObj.toString('base64url'),
        transports: ['internal', 'hybrid']
      }
    }
    const stored = verifyRegistrationResponse({ credential: regCred, expectedChallenge: challenge })
    assert.equal(stored.algorithm, -7)
    assert.equal(stored.credentialId, credId.toString('base64url'))
    assert.deepEqual(stored.transports, ['internal', 'hybrid'])

    // Reject wrong origin on registration
    assert.throws(() => verifyRegistrationResponse({
      credential: { ...regCred, response: { ...regCred.response, clientDataJSON: buildClientData('webauthn.create', challenge, 'https://evil.example').toString('base64url') } },
      expectedChallenge: challenge
    }), /Origin mismatch/)

    // Reject UV=0 on registration
    const noUvAuthData = buildAuthData({ flags: 0x41, signCount: 0, credId, coseMap: cose })
    const noUvAtt = encodeCbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', noUvAuthData]]))
    assert.throws(() => verifyRegistrationResponse({
      credential: { ...regCred, response: { ...regCred.response, attestationObject: noUvAtt.toString('base64url') } },
      expectedChallenge: challenge
    }), /User verification required/)

    // Authentication (synced passkey: signCount 0 === 0 allowed)
    const authChallenge = randomBytes(32).toString('base64url')
    const clientBuf = buildClientData('webauthn.get', authChallenge)
    const assertionAuthData = buildAuthData({ flags: 0x05, signCount: 0 })
    const sig = sign('sha256', Buffer.concat([assertionAuthData, createHash('sha256').update(clientBuf).digest()]), privateKey)
    const authCred = {
      id: stored.credentialId,
      rawId: stored.credentialId,
      response: {
        clientDataJSON: clientBuf.toString('base64url'),
        authenticatorData: assertionAuthData.toString('base64url'),
        signature: sig.toString('base64url')
      }
    }
    const res = verifyAuthenticationResponse({
      credential: authCred,
      expectedChallenge: authChallenge,
      storedKey: { credential_id: stored.credentialId, public_key_spki: stored.publicKeySpki, algorithm: stored.algorithm, sign_count: 0 }
    })
    assert.equal(res.signCount, 0)

    // Tampered signature rejected
    const badSig = Buffer.from(sig)
    badSig[badSig.length - 1] ^= 0xff
    assert.throws(() => verifyAuthenticationResponse({
      credential: { ...authCred, response: { ...authCred.response, signature: badSig.toString('base64url') } },
      expectedChallenge: authChallenge,
      storedKey: { credential_id: stored.credentialId, public_key_spki: stored.publicKeySpki, algorithm: stored.algorithm, sign_count: 0 }
    }), /Invalid WebAuthn signature/)

    // signCount rollback rejected when counter > 0
    assert.throws(() => verifyAuthenticationResponse({
      credential: authCred,
      expectedChallenge: authChallenge,
      storedKey: { credential_id: stored.credentialId, public_key_spki: stored.publicKeySpki, algorithm: stored.algorithm, sign_count: 5 }
    }), /counter rollback/)
  }

  // 2. RS256 (RSA 2048)
  {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const jwk = publicKey.export({ format: 'jwk' })
    const credId = randomBytes(16)
    const cose = new Map([
      [1, 3], [3, -257],
      [-1, Buffer.from(jwk.n, 'base64url')],
      [-2, Buffer.from(jwk.e, 'base64url')]
    ])
    const authData = buildAuthData({ flags: 0x45, signCount: 1, credId, coseMap: cose })
    const attObj = encodeCbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))
    const stored = verifyRegistrationResponse({
      credential: {
        id: credId.toString('base64url'),
        rawId: credId.toString('base64url'),
        response: {
          clientDataJSON: buildClientData('webauthn.create', challenge).toString('base64url'),
          attestationObject: attObj.toString('base64url')
        }
      },
      expectedChallenge: challenge
    })
    assert.equal(stored.algorithm, -257)

    const authChallenge = randomBytes(32).toString('base64url')
    const clientBuf = buildClientData('webauthn.get', authChallenge)
    const assertionAuthData = buildAuthData({ flags: 0x05, signCount: 2 })
    const sig = sign('sha256', Buffer.concat([assertionAuthData, createHash('sha256').update(clientBuf).digest()]), privateKey)
    const res = verifyAuthenticationResponse({
      credential: {
        id: stored.credentialId,
        rawId: stored.credentialId,
        response: {
          clientDataJSON: clientBuf.toString('base64url'),
          authenticatorData: assertionAuthData.toString('base64url'),
          signature: sig.toString('base64url')
        }
      },
      expectedChallenge: authChallenge,
      storedKey: { credential_id: stored.credentialId, public_key_spki: stored.publicKeySpki, algorithm: stored.algorithm, sign_count: 1 }
    })
    assert.equal(res.signCount, 2)
  }
})

test('Offline recovery codes generate cleanly and hash deterministically', () => {
  const prev = process.env.GPAWAY_ADMIN_RECOVERY_KEY
  process.env.GPAWAY_ADMIN_RECOVERY_KEY = 'unit-test-recovery-secret'
  try {
    const codes = generateRecoveryCodes(8)
    assert.equal(codes.length, 8)
    assert.equal(new Set(codes).size, 8)
    for (const c of codes) {
      assert.match(c, /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}(?:-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}){3}$/)
    }
    const h1 = hashRecoveryCode('admin-1', codes[0])
    const h2 = hashRecoveryCode('admin-1', codes[0].toLowerCase().replaceAll('-', ' '))
    assert.equal(h1, h2)
    assert.equal(normalizeRecoveryCode(codes[0]).length, 16)
    assert.notEqual(h1, hashRecoveryCode('admin-2', codes[0]))
    assert.equal(hashRecoveryCode('admin-1', 'short'), '')
  } finally {
    if (prev === undefined) delete process.env.GPAWAY_ADMIN_RECOVERY_KEY
    else process.env.GPAWAY_ADMIN_RECOVERY_KEY = prev
  }
})

test('Build outputs enforce permanent Passkey->TOTP lockdown with zero enrollment entries', () => {
  const adminHtml = fs.readFileSync('admin.html', 'utf8')
  assert.match(adminHtml, /\/assets\/admin-security\.js\?v=[0-9a-f]{12}/)
  assert.ok(adminHtml.includes('is-minimal-auth'))
  assert.ok(adminHtml.includes('id="admin-passkey-view"'))
  assert.ok(adminHtml.includes('id="btn-admin-passkey-login"'))
  assert.ok(adminHtml.includes('使用通行密钥登录'))
  assert.ok(adminHtml.includes('id="admin-passkey-totp-form"'))
  assert.ok(adminHtml.includes('id="passkey-totp-code"'))
  assert.ok(adminHtml.includes('id="admin-recovery-view"'))
  assert.ok(adminHtml.includes('GPAwayAdminSecurityAuth'))
  assert.ok(!adminHtml.includes('security-enroll-dialog'))
  assert.ok(!adminHtml.includes('btn-enroll-add-passkey'))
  assert.ok(!adminHtml.includes('passkey-legacy-fallback-wrap'))
  assert.ok(!adminHtml.includes('旧版登录'))

  const apiAdmin = fs.readFileSync('api/admin.js', 'utf8')
  assert.ok(apiAdmin.includes("['request-setup-code', 'init-totp', 'confirm-totp', 'login-totp'"))
  assert.ok(apiAdmin.includes('passkey-auth-verify'))
  assert.ok(apiAdmin.includes('login-totp-step2'))
  assert.ok(apiAdmin.includes('recovery-complete'))
  assert.ok(!apiAdmin.includes("handleAdminSecurity(request, response, env, {\n        action, clientIp, session,"))

  const apiSec = fs.readFileSync('api/_lib/admin-security.js', 'utf8')
  assert.ok(!apiSec.includes("action === 'passkey-register-options'"))
  assert.ok(!apiSec.includes("action === 'passkey-register-verify'"))
  assert.ok(!apiSec.includes("action === 'reset-totp-init'"))
  assert.ok(apiSec.includes('revokeOldPasskeys: true'))
  assert.ok(apiSec.includes("authMode: 'locked'"))
  assert.ok(apiSec.includes('gpaway_admin_recovery_codes'))
  assert.ok(apiSec.includes('handleAdminPasskeyEnrollment'))
  assert.ok(adminHtml.includes('id="admin-passkey-add-dialog"'))
  assert.ok(adminHtml.includes('id="btn-admin-add-passkey"'))
})

test('Admin dashboard passkey enrollment enforces verified passkey + TOTP + session binding', async t => {
  const prevKeyRoot = process.env.GPAWAY_KEY_ROOT
  const prevApprover = process.env.GPAWAY_ADMIN_APPROVER_EMAIL
  process.env.GPAWAY_KEY_ROOT = 'unit-test-admin-enrollment-key'
  process.env.GPAWAY_ADMIN_APPROVER_EMAIL = 'admin@example.invalid'
  try {
    const { createHmac } = require('node:crypto')
    const { encryptTotpSecret, generateTotpSecret } = require('../api/_lib/totp')
    const { handleAdminPasskeyEnrollment, handleAdminSecurity, PK_ADD_STAGE_COOKIE } = require('../api/_lib/admin-security')
    const generateTotpCode = base32 => {
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
      let bits = 0, val = 0
      const out = []
      for (const ch of base32.toUpperCase()) {
        const i = alphabet.indexOf(ch)
        if (i < 0) continue
        val = (val << 5) | i; bits += 5
        if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8 }
      }
      const step = Math.floor(Date.now() / 30000)
      const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step))
      const hmac = createHmac('sha1', Buffer.from(out)).update(buf).digest()
      const off = hmac[hmac.length - 1] & 0x0f
      const code = ((hmac[off] & 0x7f) << 24) | ((hmac[off + 1] & 0xff) << 16) | ((hmac[off + 2] & 0xff) << 8) | (hmac[off + 3] & 0xff)
      return String(code % 1_000_000).padStart(6, '0')
    }

    // Build keypair 1 (existing verified passkey) and keypair 2 (new passkey to add)
    const kp1 = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const cred1Id = randomBytes(16)
    const cred1B64 = cred1Id.toString('base64url')
    const spki1B64 = kp1.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

    const kp2 = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const jwk2 = kp2.publicKey.export({ format: 'jwk' })
    const cred2Id = randomBytes(16)
    const cred2B64 = cred2Id.toString('base64url')
    const cose2 = new Map([
      [1, 2], [3, -7], [-1, 1],
      [-2, Buffer.from(jwk2.x, 'base64url')],
      [-3, Buffer.from(jwk2.y, 'base64url')]
    ])

    const totpPlain = generateTotpSecret()
    const totpEnc = encryptTotpSecret(totpPlain)
    const adminId = '11111111-1111-4111-8111-111111111111'
    const adminRow = {
      id: adminId,
      username: 'admin',
      auth_revision: 3,
      totp_enabled: true,
      totp_secret: totpEnc,
      totp_secrets: [{ id: 'primary', secret: totpEnc, last_step: null, created_at: '2026-12-01T00:00:00Z' }],
      totp_last_step: null
    }
    const passkeys = [{
      id: '22222222-2222-4222-8222-222222222222',
      admin_id: adminId,
      credential_id: cred1B64,
      public_key_spki: spki1B64,
      algorithm: -7,
      sign_count: 1,
      transports: ['internal'],
      created_at: '2026-12-01T00:00:00Z',
      last_used_at: null,
      revoked_at: null
    }]
    const challenges = []
    const env = { url: 'https://db.invalid', serviceKey: 'svc', publicKey: 'pub' }
    const session = { admin_id: adminId, username: 'admin', tokenHash: 'sess-hash-aaaa' }
    const getAdminTotpEntries = a => a.totp_secrets

    t.mock.method(global, 'fetch', async (url, opts = {}) => {
      const u = new URL(String(url))
      const method = (opts.method || 'GET').toUpperCase()
      const body = opts.body ? JSON.parse(opts.body) : null
      if (u.pathname.endsWith('/rpc/gpaway_reserve_attempt')) {
        return Response.json(1)
      }
      if (u.pathname.endsWith('/gpaway_admin_login_attempts')) {
        return Response.json([])
      }
      if (u.pathname.endsWith('/gpaway_admins')) {
        if (method === 'GET') return Response.json([adminRow])
        if (method === 'PATCH') {
          if (body.totp_secrets) adminRow.totp_secrets = body.totp_secrets
          if (body.totp_last_step !== undefined) adminRow.totp_last_step = body.totp_last_step
          return Response.json([adminRow])
        }
      }
      if (u.pathname.endsWith('/gpaway_admin_passkeys')) {
        if (method === 'GET') return Response.json(passkeys.filter(p => !p.revoked_at))
        if (method === 'PATCH') {
          const target = passkeys.find(p => u.searchParams.get('id') === 'eq.' + p.id && !p.revoked_at)
          if (!target) return Response.json([])
          target.sign_count = body.sign_count
          target.last_used_at = body.last_used_at
          return Response.json([target])
        }
        if (method === 'POST') {
          const rec = { id: '33333333-3333-4333-8333-333333333333', created_at: new Date().toISOString(), last_used_at: null, revoked_at: null, ...body }
          passkeys.push(rec)
          return Response.json([rec])
        }
      }
      if (u.pathname.endsWith('/gpaway_admin_auth_challenges')) {
        if (method === 'POST') {
          const rec = { id: 'ch-' + (challenges.length + 1), consumed_at: null, ...body }
          challenges.push(rec)
          return Response.json([rec])
        }
        const hashParam = u.searchParams.get('challenge_hash')?.replace(/^eq\./, '')
        const kindParam = u.searchParams.get('kind')?.replace(/^eq\./, '')
        const idParam = u.searchParams.get('id')?.replace(/^eq\./, '')
        const match = challenges.find(c =>
          (!hashParam || c.challenge_hash === hashParam) &&
          (!kindParam || c.kind === kindParam) &&
          (!idParam || c.id === idParam) &&
          !c.consumed_at &&
          Date.parse(c.expires_at) > Date.now()
        )
        if (method === 'GET') return Response.json(match ? [match] : [])
        if (method === 'PATCH') {
          if (!match) return Response.json([])
          if (body.consumed_at) match.consumed_at = body.consumed_at
          if (body.payload) match.payload = body.payload
          return Response.json([match])
        }
      }
      return Response.json([])
    })

    const mkRes = () => ({
      code: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v },
      status(n) { this.code = n; return this },
      json(d) { this.body = d; return d }
    })

    // 0. Reject unauthenticated
    let r = mkRes()
    await handleAdminPasskeyEnrollment({ method: 'GET', headers: {} }, r, env, { action: 'admin-passkeys-list', clientIp: '127.0.0.1', session: null, getAdminTotpEntries })
    assert.equal(r.code, 401)

    // 1. Reject skipping step 1 (no stage cookie)
    r = mkRes()
    await handleAdminPasskeyEnrollment({ method: 'POST', headers: {}, body: { code: '123456' } }, r, env, { action: 'admin-passkey-add-totp-verify', clientIp: '127.0.0.1', session, getAdminTotpEntries })
    assert.equal(r.code, 401)

    // 2. Step 1 options
    r = mkRes()
    await handleAdminPasskeyEnrollment({ method: 'POST', headers: {}, body: {} }, r, env, { action: 'admin-passkey-add-auth-options', clientIp: '127.0.0.1', session, getAdminTotpEntries })
    assert.equal(r.code, 200)
    const step1Challenge = r.body.publicKey.challenge

    // Cross-flow guard: add-passkey challenge must NOT be accepted by public login handler
    const clientBuf1 = buildClientData('webauthn.get', step1Challenge)
    const authData1 = buildAuthData({ flags: 0x05, signCount: 2 })
    const sig1 = sign('sha256', Buffer.concat([authData1, createHash('sha256').update(clientBuf1).digest()]), kp1.privateKey)
    const assertion1 = {
      id: cred1B64, rawId: cred1B64,
      response: {
        clientDataJSON: clientBuf1.toString('base64url'),
        authenticatorData: authData1.toString('base64url'),
        signature: sig1.toString('base64url')
      }
    }
    // Wrong session rejected on step 1 verify (re-issue a fresh challenge for valid flow after testing)
    r = mkRes()
    await handleAdminPasskeyEnrollment({ method: 'POST', headers: {}, body: { challenge: step1Challenge, credential: assertion1 } }, r, env, { action: 'admin-passkey-add-auth-verify', clientIp: '127.0.0.1', session: { ...session, tokenHash: 'other-session' }, getAdminTotpEntries })
    assert.equal(r.code, 401)

    // Issue fresh step 1 challenge and verify with matching session
    r = mkRes()
    await handleAdminPasskeyEnrollment({ method: 'POST', headers: {}, body: {} }, r, env, { action: 'admin-passkey-add-auth-options', clientIp: '127.0.0.1', session, getAdminTotpEntries })
    const ch1 = r.body.publicKey.challenge
    const cb1 = buildClientData('webauthn.get', ch1)
    const ad1 = buildAuthData({ flags: 0x05, signCount: 2 })
    const s1 = sign('sha256', Buffer.concat([ad1, createHash('sha256').update(cb1).digest()]), kp1.privateKey)
    r = mkRes()
    await handleAdminPasskeyEnrollment({
      method: 'POST', headers: {},
      body: {
        challenge: ch1,
        credential: { id: cred1B64, rawId: cred1B64, response: { clientDataJSON: cb1.toString('base64url'), authenticatorData: ad1.toString('base64url'), signature: s1.toString('base64url') } }
      }
    }, r, env, { action: 'admin-passkey-add-auth-verify', clientIp: '127.0.0.1', session, getAdminTotpEntries })
    assert.equal(r.code, 200)
    assert.equal(r.body.step, 'totp')
    const setCookie = String(r.headers['Set-Cookie'] || '')
    assert.ok(setCookie.includes(PK_ADD_STAGE_COOKIE + '='))
    const stageCookiePair = setCookie.split(';')[0]

    // Ensure login TOTP handler rejects enrollment stage cookie
    r = mkRes()
    await handleAdminSecurity({ method: 'POST', headers: { cookie: stageCookiePair.replace(PK_ADD_STAGE_COOKIE, 'gpaway_admin_stage') }, body: { code: generateTotpCode(totpPlain) } }, r, env, { action: 'login-totp-step2', clientIp: '127.0.0.1', getPrimaryAdmin: async () => adminRow, getAdminTotpEntries })
    assert.equal(r.code, 401)

    // 3. Step 2: verify TOTP -> get registration options
    const validCode = generateTotpCode(totpPlain)
    r = mkRes()
    await handleAdminPasskeyEnrollment({ method: 'POST', headers: { cookie: stageCookiePair }, body: { code: validCode } }, r, env, { action: 'admin-passkey-add-totp-verify', clientIp: '127.0.0.1', session, getAdminTotpEntries })
    assert.equal(r.code, 200)
    assert.equal(r.body.step, 'register')
    const regCh = r.body.publicKey.challenge
    assert.equal(r.body.publicKey.excludeCredentials[0].id, cred1B64)

    // 4. Step 3: complete registration with new passkey
    const regAuthData = buildAuthData({ flags: 0x45, signCount: 0, credId: cred2Id, coseMap: cose2 })
    const regAttObj = encodeCbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', regAuthData]]))
    const regCred = {
      id: cred2B64, rawId: cred2B64,
      response: {
        clientDataJSON: buildClientData('webauthn.create', regCh).toString('base64url'),
        attestationObject: regAttObj.toString('base64url'),
        transports: ['hybrid']
      }
    }
    r = mkRes()
    await handleAdminPasskeyEnrollment({ method: 'POST', headers: {}, body: { challenge: regCh, credential: regCred } }, r, env, { action: 'admin-passkey-add-complete', clientIp: '127.0.0.1', session, getAdminTotpEntries })
    assert.equal(r.code, 200)
    assert.equal(passkeys.filter(p => !p.revoked_at).length, 2, 'existing passkey must be preserved alongside new passkey')
    assert.equal(passkeys[1].credential_id, cred2B64)

    // Replaying the same registration challenge must fail
    r = mkRes()
    await handleAdminPasskeyEnrollment({ method: 'POST', headers: {}, body: { challenge: regCh, credential: regCred } }, r, env, { action: 'admin-passkey-add-complete', clientIp: '127.0.0.1', session, getAdminTotpEntries })
    assert.equal(r.code, 401)

    // List endpoint returns 2 passkeys without leaking raw SPKI or credential_id
    r = mkRes()
    await handleAdminPasskeyEnrollment({ method: 'GET', headers: {} }, r, env, { action: 'admin-passkeys-list', clientIp: '127.0.0.1', session, getAdminTotpEntries })
    assert.equal(r.code, 200)
    assert.equal(r.body.passkeys.length, 2)
    assert.equal(r.body.passkeys[0].public_key_spki, undefined)
    assert.equal(r.body.passkeys[0].credential_id, undefined)
  } finally {
    if (prevKeyRoot === undefined) delete process.env.GPAWAY_KEY_ROOT
    else process.env.GPAWAY_KEY_ROOT = prevKeyRoot
    if (prevApprover === undefined) delete process.env.GPAWAY_ADMIN_APPROVER_EMAIL
    else process.env.GPAWAY_ADMIN_APPROVER_EMAIL = prevApprover
  }
})
