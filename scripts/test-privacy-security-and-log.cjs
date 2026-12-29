'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const {
  detectRequestSource,
  formatExactBeijingTimestamp,
  formatActivityEntry
} = require('../api/_lib/account-activity');

test('account-activity detects main vs privacy vs admin origin accurately and formats exact Beijing timestamps', () => {
  assert.equal(detectRequestSource({ headers: { host: 'gpaway.cn' } }), 'main');
  assert.equal(detectRequestSource({ headers: { host: 'privacy.gpaway.cn' } }), 'privacy');
  assert.equal(detectRequestSource({ headers: { host: 'admin.gpaway.cn' } }), 'admin');
  assert.equal(detectRequestSource({ headers: { origin: 'https://privacy.gpaway.cn' } }), 'privacy');
  assert.equal(detectRequestSource({ headers: {} }), 'main');

  assert.equal(formatExactBeijingTimestamp('2026-12-26T04:05:09.123Z'), '2026-12-26 12:05:09 (UTC+8)');
  assert.equal(formatExactBeijingTimestamp('2026-12-25T16:00:00.000Z'), '2026-12-26 00:00:00 (UTC+8)');

  const mainLogin = formatActivityEntry({
    created_at: '2026-12-26T04:05:09.000Z',
    category: 'login',
    action: 'login',
    source: 'main',
    method: 'google',
    ip_address: '1.2.3.4',
    location: 'CN · ZJ · Wenzhou',
    user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0'
  });
  assert.equal(mainLogin.event, '主站登录');
  assert.equal(mainLogin.sourceLabel, '主站');
  assert.equal(mainLogin.time, '2026-12-26 12:05:09 (UTC+8)');
  assert.equal(mainLogin.provider, 'Google 登录');
  assert.equal(mainLogin.device, 'Windows 10/11 PC');

  const portalLogin = formatActivityEntry({
    created_at: '2026-12-26T04:06:00.000Z',
    category: 'login',
    action: 'login',
    source: 'privacy',
    method: 'sso'
  });
  assert.equal(portalLogin.event, '隐私门户登录');
  assert.equal(portalLogin.sourceLabel, '隐私门户');
  assert.equal(portalLogin.provider, '主站会话快捷登录');

  const consent = formatActivityEntry({
    created_at: '2026-12-26T04:10:00.000Z',
    category: 'ai',
    action: 'ai_consent_grant',
    source: 'main',
    detail: { allowVisionRawImage: true }
  });
  assert.equal(consent.event, '启用 Matins 授权');
  assert.match(consent.provider, /允许发送图片与文件原件/);

  const pkDel = formatActivityEntry({
    created_at: '2026-12-26T04:12:00.000Z',
    category: 'security',
    action: 'passkey_delete',
    source: 'privacy',
    method: 'email_code',
    detail: { deletedCount: 1 }
  });
  assert.equal(pkDel.event, '删除通行密钥');
  assert.match(pkDel.provider, /邮箱验证码.*移除 1 个凭据/);
});

test('account-login-log merges activity logs and legacy records, deduplicates, and enforces verification', async t => {
  const portalUserPath = require.resolve('../api/_lib/portal-user');
  const supabaseMod = require('../api/_lib/supabase');
  const privMod = require('../api/_lib/privacy-verification');
  const savedPortalUser = require.cache[portalUserPath];
  const handlerPath = require.resolve('../api/account-login-log');

  try {
    require.cache[portalUserPath] = {
      exports: { privacyUser: async () => ({
        user: { id: 'u-1', email: 'u@example.invalid' },
        env: { url: 'https://db.invalid', serviceKey: 'svc' },
        bearer: 'Bearer tok',
        verified: true
      }) }
    };
    let requireVerify = false;
    t.mock.method(supabaseMod, 'applyCors', () => {});
    t.mock.method(privMod, 'privacyVerificationRequired', async () => requireVerify);
    t.mock.method(supabaseMod, 'supabaseRest', async (_, url) => {
      if (url.includes('gpaway_account_activity_logs')) {
        return Response.json([
          {
            created_at: '2026-12-26T05:00:00.000Z',
            category: 'security',
            action: 'passkey_delete',
            source: 'privacy',
            method: 'email_code',
            detail: { deletedCount: 1 }
          },
          {
            created_at: '2026-12-26T04:00:00.000Z',
            category: 'login',
            action: 'login',
            source: 'privacy',
            method: 'passkey'
          }
        ]);
      }
      if (url.includes('gpaway_login_logs')) {
        return Response.json([
          {
            created_at: '2026-12-26T04:00:02.000Z',
            event_type: 'login',
            provider: 'email',
            source: 'privacy',
            login_method: 'passkey'
          },
          {
            created_at: '2026-12-25T10:00:00.000Z',
            event_type: 'login',
            provider: 'google',
            source: 'main',
            login_method: 'google'
          }
        ]);
      }
      if (url.includes('gpaway_ai_consent_audit')) {
        return Response.json([
          {
            created_at: '2026-12-25T12:00:00.000Z',
            action: 'grant',
            scopes: { vision_raw_image: false }
          }
        ]);
      }
      if (url.includes('gpaway_export_requests')) {
        return Response.json([
          {
            id: 'abcdef12-0000-0000-0000-000000000000',
            created_at: '2026-12-25T11:00:00.000Z',
            status: 'completed'
          }
        ]);
      }
      return Response.json([]);
    });

    delete require.cache[handlerPath];
    const handler = require(handlerPath);

    const mkRes = () => ({
      code: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(n) { this.code = n; return this; },
      json(body) { this.body = body; return this; }
    });

    requireVerify = true;
    const denied = mkRes();
    await handler({ method: 'POST', headers: {} }, denied);
    assert.equal(denied.code, 403);

    requireVerify = false;
    const ok = mkRes();
    await handler({ method: 'POST', headers: {} }, ok);
    assert.equal(ok.code, 200);
    assert.equal(ok.body.entries.length, 5);
    assert.deepEqual(
      ok.body.entries.map(e => e.event),
      ['删除通行密钥', '隐私门户登录', '启用 Matins 授权', '申请导出个人数据', '主站登录']
    );
    assert.equal(ok.body.entries[0].sourceLabel, '隐私门户');
    assert.equal(ok.body.entries[4].sourceLabel, '主站');
    assert.match(ok.body.entries[0].time, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \(UTC\+8\)$/);
  } finally {
    require.cache[portalUserPath] = savedPortalUser;
  }
});

test('privacy.html and vercel.json expose categorized sidebar, authenticator, passkeys, and complete account log', () => {
  const html = fs.readFileSync('privacy.html', 'utf8');
  const css = fs.readFileSync('assets/privacy-portal.css', 'utf8');
  const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));

  assert.ok(vercel.routes.some(r => String(r.src).includes('authenticator|passkeys')));
  assert.ok(html.includes('privacy-nav-group'));
  assert.ok(html.includes('隐私与数据'));
  assert.ok(html.includes('账号安全'));
  assert.ok(html.includes('智能助手'));
  assert.ok(html.includes('id="btn-nav-authenticator"'));
  assert.ok(html.includes('id="btn-nav-passkeys"'));
  assert.ok(html.includes('id="view-authenticator"'));
  assert.ok(html.includes('id="view-passkeys"'));
  assert.ok(html.includes('id="portal-totp-dialog"'));
  assert.ok(html.includes('id="portal-passkey-dialog"'));
  assert.ok(html.includes('data-log-filter="security"'));
  assert.ok(html.includes('data-log-filter="ai"'));
  assert.ok(html.includes('data-log-filter="privacy"'));
  assert.ok(html.includes('<th scope="col">时间戳</th>'));
  assert.ok(html.includes('<th scope="col">操作与来源</th>'));
  assert.ok(html.includes('passkey-delete'));
  assert.ok(html.includes('passkey_delete'));
  assert.ok(css.includes('.privacy-nav-heading'));
  assert.ok(css.includes('.log-source-pill'));

  const navBlock = html.slice(html.indexOf('<nav class="privacy-topbar-actions"'), html.indexOf('</nav>', html.indexOf('<nav class="privacy-topbar-actions"')));
  const svgs = navBlock.match(/<svg[^>]*>/g) || [];
  assert.ok(navBlock.includes('href="/portal/email" id="btn-nav-email"'));
  assert.ok(html.includes('id="view-email"'));
  assert.equal(svgs.length, 8);
  for (const tag of svgs) {
    assert.match(tag, /fill="none"/);
    assert.match(tag, /stroke="currentColor"/);
    assert.match(tag, /stroke-width="1\.5"/);
  }
});

test('user-passkey status returns public passkey metadata without leaking public_key_spki or credential_id', async () => {
  const passkeyMod = require('../api/_lib/user-passkey');
  const origFetch = global.fetch;
  try {
    global.fetch = async (url) => {
      assert.doesNotMatch(String(url), /public_key_spki|credential_id/);
      return Response.json([
        {
          id: '11111111-1111-4111-8111-111111111111',
          enabled: true,
          transports: ['internal', 'hybrid'],
          created_at: '2026-12-26T01:00:00.000Z',
          last_used_at: '2026-12-26T02:00:00.000Z',
          algorithm: -7
        }
      ]);
    };
    const st = await passkeyMod.getUserPasskeyStatus({ url: 'https://db.invalid', serviceKey: 'svc' }, 'u-1');
    assert.equal(st.hasPasskey, true);
    assert.equal(st.passkeyEnabled, true);
    assert.equal(st.passkeyCount, 1);
    assert.equal(st.passkeys.length, 1);
    assert.equal('public_key_spki' in st.passkeys[0], false);
    assert.equal('credential_id' in st.passkeys[0], false);
    assert.deepEqual(st.passkeys[0].transports, ['internal', 'hybrid']);
  } finally {
    global.fetch = origFetch;
  }
});