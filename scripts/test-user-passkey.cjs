const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('passkey login reaches the normal authenticator gate without issuing recovery proof', async () => {
  const api = fs.readFileSync('api/user-totp.js', 'utf8');
  const login = api.slice(api.indexOf("if (action === 'passkey-login-verify')"), api.indexOf("if (action === 'login-with-recovery')"));
  assert.match(login, /generateMagicLinkTokenHash/);
  assert.doesNotMatch(login, /issueAuthProofToken|proveSession\(|setPrivacyProof\(/);
  assert.doesNotMatch(fs.readFileSync('assets/subpage-auth.js','utf8'), /prove-auth-session/);
  const src = fs.readFileSync('assets/cloud-account-entry.js','utf8');
  const method = src.slice(src.indexOf('async passkeyLogin()'),src.indexOf('async finishRecoveryResetLogin('));
  const gate = src.slice(src.indexOf('async function enforceTotpIfEnabled'),src.indexOf('async function attach('));
  assert.match(src, /if \(!await enforceTotpIfEnabled\(user,activeSession\)\) \{[^}]*throw Error\('请完成动态验证'\)/);
  for (const enabled of [true, false]) {
    const events = [];
    const env = {
      atob, btoa, AbortSignal, pending2faKey:'pending', sessionStorage:new Map(),
      // 清除共享凭据。
      clearSharedCookie(){}, window:{PublicKeyCredential:true, /* 模拟动态验证挑战 */ __gpawayPromptTotpChallenge:async()=>{events.push('challenge');return true}},
      navigator:{credentials:{/* 获取对应属性 */ get:async()=>({response:{}})}},
      client:{auth:{/* 模拟一次性口令校验 */ verifyOtp:async()=>({data:{user:{id:'test'},session:{access_token:'test'}}})}},
      // 发起网络请求。
      fetch:async(url,opts)=>{
        const action = opts.body ? JSON.parse(opts.body).action : 'status';
        events.push(action);
        return {ok:true,/* 返回JSON数据 */ json:async()=>({ok:true,options:{challenge:'YQ'},tokenHash:'test',enabled,verified:!enabled})};
      }
    };
    env.sessionStorage.setItem = env.sessionStorage.set;
    env.sessionStorage.removeItem = env.sessionStorage.delete;
    await vm.runInNewContext(gate+'\nconst attach=enforceTotpIfEnabled; ({'+method+'}).passkeyLogin()',env);
    assert.deepEqual(events,['passkey-login-options','passkey-login-verify','status',...(enabled?['challenge']:[])]);
    assert.equal(env.sessionStorage.size,0);
  }
});
const { createHash, generateKeyPairSync, sign } = require('node:crypto');

process.env.GPAWAY_KEY_ROOT = 'test-user-passkey-key-root-0123456789';

const {
  verifyUserRegistrationResponse,
  verifyUserAuthenticationResponse,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  hashUserRecoveryCode,
  issueAuthProofToken,
  verifyAuthProofToken
} = require('../api/_lib/user-passkey');
const passkeyEmails = require('../api/_lib/user-passkey-email');
const totpEmails = require('../api/_lib/user-totp-email');
const mailCopy = require('../api/_lib/mail-copy');

// 编码CBOR数据。
function cborEncode(val) {
  if (val instanceof Map) {
    const parts = [Buffer.from([0xa0 + val.size])];
    for (const [k, v] of val.entries()) {
      parts.push(cborEncode(k), cborEncode(v));
    }
    return Buffer.concat(parts);
  }
  if (Buffer.isBuffer(val)) {
    const len = val.length;
    if (len < 24) return Buffer.concat([Buffer.from([0x40 + len]), val]);
    if (len < 256) return Buffer.concat([Buffer.from([0x58, len]), val]);
    const h = Buffer.alloc(3);
    h[0] = 0x59;
    h.writeUInt16BE(len, 1);
    return Buffer.concat([h, val]);
  }
  if (typeof val === 'string') {
    const b = Buffer.from(val, 'utf8');
    if (b.length < 24) return Buffer.concat([Buffer.from([0x60 + b.length]), b]);
    return Buffer.concat([Buffer.from([0x78, b.length]), b]);
  }
  if (typeof val === 'number') {
    if (val >= 0 && val < 24) return Buffer.from([val]);
    if (val >= 24 && val < 256) return Buffer.from([0x18, val]);
    if (val < 0 && val >= -24) return Buffer.from([0x20 + (-1 - val)]);
    if (val < 0 && val >= -256) return Buffer.from([0x38, -1 - val]);
  }
  throw new Error('Unsupported test CBOR value: ' + typeof val);
}

test('user-passkey verifies ES256 registration and authentication across gpaway.cn origins', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x, 'base64url');
  const y = Buffer.from(jwk.y, 'base64url');
  const coseKey = new Map([[1, 2], [3, -7], [-1, 1], [-2, x], [-3, y]]);
  const coseBuf = cborEncode(coseKey);
  const credId = Buffer.from('user-passkey-cred-id-01');
  const rpId = 'gpaway.cn';
  const rpIdHash = createHash('sha256').update(rpId).digest();
  const flags = Buffer.from([0x45]);
  const signCount = Buffer.alloc(4);
  const aaguid = Buffer.alloc(16);
  const credLen = Buffer.alloc(2);
  credLen.writeUInt16BE(credId.length, 0);
  const authData = Buffer.concat([rpIdHash, flags, signCount, aaguid, credLen, credId, coseBuf]);
  const attObj = cborEncode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
  const challenge = Buffer.from('challenge-reg-01').toString('base64url');
  const allowedOrigins = new Set(['https://gpaway.cn', 'https://privacy.gpaway.cn']);
  const clientData = Buffer.from(JSON.stringify({
    type: 'webauthn.create', challenge, origin: 'https://gpaway.cn', crossOrigin: false
  })).toString('base64url');

  const reg = verifyUserRegistrationResponse({
    credential: {
      id: credId.toString('base64url'), rawId: credId.toString('base64url'),
      response: { clientDataJSON: clientData, attestationObject: attObj.toString('base64url'), transports: ['internal', 'hybrid'] }
    },
    expectedChallenge: challenge, rpId, allowedOrigins
  });
  assert.equal(reg.credentialId, credId.toString('base64url'));
  assert.equal(reg.algorithm, -7);

  const getChallenge = Buffer.from('challenge-get-01').toString('base64url');
  const getClientDataBuf = Buffer.from(JSON.stringify({
    type: 'webauthn.get', challenge: getChallenge, origin: 'https://privacy.gpaway.cn', crossOrigin: false
  }));
  const getAuthData = Buffer.concat([rpIdHash, Buffer.from([0x05]), Buffer.alloc(4)]);
  const sig = sign('sha256', Buffer.concat([getAuthData, createHash('sha256').update(getClientDataBuf).digest()]), privateKey);

  const authRes = verifyUserAuthenticationResponse({
    credential: {
      id: reg.credentialId, rawId: reg.credentialId,
      response: { clientDataJSON: getClientDataBuf.toString('base64url'), authenticatorData: getAuthData.toString('base64url'), signature: sig.toString('base64url') }
    },
    expectedChallenge: getChallenge,
    storedKey: { credential_id: reg.credentialId, public_key_spki: reg.publicKeySpki, algorithm: reg.algorithm, sign_count: 0 },
    rpId, allowedOrigins
  });
  assert.equal(authRes.signCount, 0);

  assert.throws(() => verifyUserAuthenticationResponse({
    credential: {
      id: reg.credentialId, rawId: reg.credentialId,
      response: { clientDataJSON: getClientDataBuf.toString('base64url'), authenticatorData: getAuthData.toString('base64url'), signature: sig.toString('base64url') }
    },
    expectedChallenge: getChallenge,
    storedKey: { credential_id: reg.credentialId, public_key_spki: reg.publicKeySpki, algorithm: reg.algorithm, sign_count: 5 },
    rpId, allowedOrigins
  }), /rollback/i);
});

test('recovery codes and auth proof tokens validate strictly', () => {
  const codes = generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);
  const h1 = hashUserRecoveryCode('user-1', codes[0]);
  const h2 = hashUserRecoveryCode('user-1', normalizeRecoveryCode(codes[0]).toLowerCase());
  assert.equal(h1, h2);
  assert.notEqual(h1, hashUserRecoveryCode('user-2', codes[0]));
  const token = issueAuthProofToken('user-abc');
  assert.equal(verifyAuthProofToken(token, 'user-abc'), true);
  assert.equal(verifyAuthProofToken(token, 'user-xyz'), false);
  assert.equal(verifyAuthProofToken(token + '0', 'user-abc'), false);
});

test('trilingual passkey and authenticator removal/disable automated emails render cleanly', () => {
  const zhBodies = [
    passkeyEmails.renderUserPasskeyBindCodeEmail('u@example.invalid', '654321'),
    passkeyEmails.renderUserPasskeyResetCodeEmail('u@example.invalid', '654321'),
    passkeyEmails.renderUserPasskeyDisableCodeEmail('u@example.invalid', '654321'),
    passkeyEmails.renderUserPasskeyDeleteCodeEmail('u@example.invalid', '654321'),
    passkeyEmails.renderUserPasskeyBoundNoticeEmail('u@example.invalid', '2026/12/21 20:30:00 (UTC+8)'),
    passkeyEmails.renderUserPasskeyResetNoticeEmail('u@example.invalid', '2026/12/21 20:30:00 (UTC+8)'),
    passkeyEmails.renderUserPasskeyDisabledNoticeEmail('u@example.invalid', '2026/12/21 20:30:00 (UTC+8)'),
    passkeyEmails.renderUserPasskeyRemovedNoticeEmail('u@example.invalid', '2026/12/21 20:30:00 (UTC+8)'),
    passkeyEmails.renderAdminPasskeyRemovedNoticeEmail('u@example.invalid', '2026/12/22 01:00:00 (UTC+8)', '用户申请重置'),
    passkeyEmails.renderAdminPasskeyDisabledNoticeEmail('u@example.invalid', '2026/12/22 01:00:00 (UTC+8)', '用户申请协助'),
    totpEmails.renderUserTotpRemovedNoticeEmail('u@example.invalid', '2026/12/22 01:00:00 (UTC+8)'),
    totpEmails.renderAdminTotpRemovedNoticeEmail('u@example.invalid', '2026/12/22 01:00:00 (UTC+8)', '用户申请重置'),
    totpEmails.renderAdminTotpDisabledNoticeEmail('u@example.invalid', '2026/12/22 01:00:00 (UTC+8)', '用户申请协助')
  ];
  for (const html of zhBodies) {
    assert.match(html, /#fcf9f2/);
    assert.match(html, /no-reply@gpaway\.cn/);
  }
  assert.match(zhBodies[0], /首次设置/);
  assert.match(zhBodies[1], /重置/);
  assert.match(zhBodies[3], /永久删除/);
  assert.match(zhBodies[5], /已重置/);
  assert.match(zhBodies[7], /已删除通行密钥/);
  assert.match(zhBodies[8], /人工处理/);
  assert.match(zhBodies[9], /人工处理/);
  assert.match(zhBodies[10], /已移除/);
  assert.match(zhBodies[11], /人工处理/);
  assert.match(zhBodies[12], /人工处理/);

  const pkKinds = [
    'UserPasskeyBindCode', 'UserPasskeyResetCode', 'UserPasskeyDisableCode', 'UserPasskeyDeleteCode',
    'UserPasskeyBoundNotice', 'UserPasskeyResetNotice', 'UserPasskeyDisabledNotice', 'UserPasskeyRemovedNotice',
    'AdminPasskeyRemovedNotice', 'AdminPasskeyDisabledNotice'
  ];
  const totpKinds = [
    'UserTotpRemovedNotice', 'AdminTotpRemovedNotice', 'AdminTotpDisabledNotice'
  ];
  for (const kind of [...pkKinds, ...totpKinds]) {
    const en = mailCopy.localized(kind, 'en', { email: 'u@example.invalid', code: '654321', time: '2026/12/21 20:30:00', reason: 'Manual support request' });
    const tc = mailCopy.localized(kind, 'zh-Hant', { email: 'u@example.invalid', code: '654321', time: '2026/12/21 20:30:00', reason: '使用者申請協助' });
    assert.ok(en.subject && en.html && !/[\u4e00-\u9fff]/.test(en.subject + en.html), `CJK leaked in EN email ${kind}`);
    assert.ok(!/[\u2013\u2014]/.test(en.subject + en.html), `Dash leaked in EN email ${kind}`);
    assert.match(en.html, /#fcf9f2/);
    if (pkKinds.includes(kind)) {
      assert.ok(tc.subject && tc.html && tc.html.includes('通行密鑰'), `Missing zh-Hant copy in ${kind}`);
    } else {
      assert.ok(tc.subject && tc.html && tc.html.includes('動態驗證器'), `Missing zh-Hant copy in ${kind}`);
    }
  }
});

test('frosted glass modal rendering preserved, true lag fixes applied, CTA renamed, toggle & email gates enforced', () => {
  const styles = fs.readFileSync('assets/styles.css', 'utf8');
  assert.ok(styles.includes('--glass-dialog-material: rgb(250 251 253 / 61%);'));
  assert.ok(styles.includes('backdrop-filter: var(--glass-dialog-page-filter);'));
  assert.ok(!styles.includes('#app-shell:has(dialog:modal:not(.lg-dialog)) > :is(.masthead, main, .mobile-dock)'));
  assert.ok(styles.includes('#plan-dialog:modal::backdrop'));
  assert.ok(styles.includes('.dialog-body { contain: layout style; }'));
  assert.ok(styles.includes('.auth-passkey-sketch'));

  const overrides = fs.readFileSync('assets/compliance-overrides.css', 'utf8');
  assert.ok(!overrides.includes('body:has(#agreement-dialog:modal) #app-shell'));
  assert.ok(overrides.includes('backdrop-filter: blur(8px);'));
  assert.ok(overrides.includes('.gp-sec-reset-btn'));
  assert.ok(overrides.includes('.gp-recovery-grid'));

  const lga = fs.readFileSync('assets/liquid-glass-auth.js', 'utf8');
  assert.ok(lga.includes("if (!el || !el.isConnected || reduceTransp.matches || document.querySelector('dialog[open]')) return;"));
  assert.ok(lga.includes("if (!pointer || document.querySelector('dialog[open]'))"));
  assert.ok(!lga.includes('dialog[open]:not(.lg-dialog), .mobile-dock'));
  assert.ok(lga.includes("if (provider === 'passkey')"));

  const coreApp = fs.readFileSync('assets/core-app.js', 'utf8');
  assert.ok(coreApp.indexOf("const animation = exit(dialog, motionNumber('dialog-exit-duration')") < coreApp.indexOf("dialog.dataset.closing = 'true'"));

  const siteI18n = fs.readFileSync('assets/site-i18n.js', 'utf8');
  assert.ok(!siteI18n.includes("t.querySelector?.('header.auth-topbar, header.terms-topbar')"));
  assert.ok(siteI18n.includes('Continue with Passkey'));
  assert.ok(siteI18n.includes('使用通行密鑰繼續'));

  const indexHtml = fs.readFileSync('index.html', 'utf8');
  assert.equal((indexHtml.match(/data-auth-provider="passkey"/g) || []).length, 2);
  assert.equal((indexHtml.match(/使用通行密钥继续/g) || []).length, 2);
  assert.ok(!indexHtml.includes('使用通行密钥登录'));

  const subpageAuth = fs.readFileSync('assets/subpage-auth.js', 'utf8');
  assert.ok(subpageAuth.includes('sub-passkey-login'));
  assert.ok(subpageAuth.includes('使用通行密钥继续'));
  assert.ok(!subpageAuth.includes('使用通行密钥登录'));

  const migrationSql = fs.readFileSync('supabase/migrations/20261221214500_user_totp_codes_passkey_purposes.sql', 'utf8');
  assert.ok(migrationSql.includes("'passkey_bind'"));
  assert.ok(migrationSql.includes("'passkey_disable'"));

  const userTotpApi = fs.readFileSync('api/user-totp.js', 'utf8');
  assert.ok(userTotpApi.includes("ALLOWED_PURPOSES = new Set(['bind', 'disable', 'passkey_bind', 'passkey_disable', 'passkey_delete', 'export'])"));
  assert.ok(userTotpApi.includes("verifyUserEmailCode(env, user.id, 'passkey_bind', emailCode)"));
  assert.ok(userTotpApi.includes("verifyUserEmailCode(env, user.id, 'passkey_disable', emailCode)"));
  assert.ok(userTotpApi.includes("verifyUserEmailCode(env, user.id, 'passkey_delete', emailCode)"));
  assert.ok(userTotpApi.includes("action === 'passkey-delete'"));
  assert.ok(userTotpApi.includes("action === 'passkey-enable'"));
  assert.ok(userTotpApi.includes("action === 'passkey-disable'"));
  assert.ok(userTotpApi.includes('storedKey.enabled !== true'));
  assert.ok(userTotpApi.includes('enabled=eq.true&revoked_at=is.null&sign_count=eq.'));
  assert.ok(userTotpApi.includes('!touched.ok || (await touched.json()).length!==1'));
  assert.ok(userTotpApi.includes('UserPasskeyBoundNotice'));
  assert.ok(userTotpApi.includes('UserPasskeyResetNotice'));
  assert.ok(userTotpApi.includes('UserPasskeyDisabledNotice'));
  assert.ok(userTotpApi.includes('UserTotpRemovedNotice'));
  assert.ok(!userTotpApi.includes('动态验证器服务暂不可用'));
  assert.ok(userTotpApi.includes('通行密钥服务暂不可用，请稍后重试。'));
  assert.ok(userTotpApi.includes('安全验证服务暂不可用，请稍后重试。'));
  assert.ok(userTotpApi.includes("'user-pk-login:'"));
  assert.ok(userTotpApi.includes('clearFailedLogin(env, pkLoginKey)'));

  const adminAuthApi = fs.readFileSync('api/admin-authenticators.js', 'utf8');
  assert.ok(adminAuthApi.includes('AdminPasskeyRemovedNotice'));
  assert.ok(adminAuthApi.includes('AdminPasskeyDisabledNotice'));
  assert.ok(adminAuthApi.includes('AdminTotpRemovedNotice'));
  assert.ok(adminAuthApi.includes('AdminTotpDisabledNotice'));
  assert.ok(adminAuthApi.includes('recipientLang'));

  const userTotpUi = fs.readFileSync('assets/user-totp.js', 'utf8');
  const security = fs.readFileSync('index.html','utf8');
  assert.ok(security.includes('登录时输入验证器的 6 位动态码'));
  assert.ok(security.includes('用指纹、面容或设备解锁码登录'));
  assert.ok(security.includes('aria-controls="settings-security-methods"'));
  assert.ok(userTotpUi.includes("disclosure.setAttribute('aria-expanded'"));
  assert.ok(userTotpUi.includes('gp-passkey-toggle'));
  assert.equal((security.match(/role="switch" id="gp-(?:totp|passkey)-toggle"/g)||[]).length,2);
  assert.ok(userTotpUi.includes('gp-pk-email-code'));
  assert.ok(userTotpUi.includes('gp-pk-send-code'));
  assert.ok(userTotpUi.includes('gp-pk-create'));
  assert.ok(userTotpUi.includes('gp-pk-step1-hint'));
  assert.ok(userTotpUi.includes('gp-pk-step2-hint'));
  assert.ok(userTotpUi.includes('gp-pk-disable-email-code'));
  assert.ok(userTotpUi.includes('support@gpaway.cn'));
  assert.ok(!userTotpUi.includes('gp-totp-list'));
  assert.ok(!userTotpUi.includes('gp-login-use-email'));
});
test('configured security actions move beside the desktop switch and retain focus across resizes', () => {
  const ui = fs.readFileSync('assets/user-totp.js','utf8');
  const snippet = ui.slice(ui.indexOf('function renderMethodAction('),ui.indexOf('function renderTotpCard('));
  const compactSettings = {matches:false};
  const document = {activeElement:null};
  const render = vm.runInNewContext(snippet + '\nrenderMethodAction',{compactSettings,document});
  const toggle = {};
  const slot = firstChild => ({firstChild,insertBefore(node,before){
    assert.equal(before,firstChild);
    node.parentElement = this;
    document.activeElement = null;
  }});
  const actions = slot(toggle), copy = slot(null);
  const card = {querySelector:s=>({'.gp-totp-copy':copy,'.gp-totp-head-actions':actions})[s]};
  const label = {};
  const button = {parentElement:actions,querySelector:s=>s==='span'?label:null,focus(){document.activeElement=this}};
  for (const name of ['动态验证器','通行密钥']) {
    const show = configured => render(card,button,configured,'重置'+name,'添加'+name);
    document.activeElement=button;
    show(true);
    assert.equal(button.textContent,'重置');
    assert.equal(button.className,'button danger-soft');
    assert.equal(button.parentElement,actions);
    compactSettings.matches=true;
    show(true);
    assert.equal(button.parentElement,copy);
    assert.equal(button.className,'gp-sec-reset-btn');
    assert.equal(label.textContent,'重置'+name);
    assert.equal(document.activeElement,button);
    compactSettings.matches=false;
    show(true);
    assert.equal(button.parentElement,actions);
    assert.equal(document.activeElement,button);
    show(false);
    assert.equal(button.textContent,'添加'+name);
    assert.equal(button.className,'button secondary');
  }
});
