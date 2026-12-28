const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')

test('Admin AI quota validation, RPC forwarding, and safety usage capture', async () => {
  const { review } = require('../api/_lib/analysis-safety')
  const meta = {}
  const mockProviderRes = {
    ok: true,
    // 返回JSON数据。
    json: async () => ({
      choices: [{ finish_reason: 'stop', message: { content: 'ok' } }],
      usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 }
    })
  }
  const choice = await review(mockProviderRes, '测试', null, fetch, meta)
  assert.equal(choice.message.content, 'ok')
  assert.equal(meta.usage.total_tokens, 165)

  const supabasePath = require.resolve('../api/_lib/supabase')
  const adminAiPath = require.resolve('../api/_lib/admin-ai')
  const savedSupabase = require.cache[supabasePath]
  const savedAdminAi = require.cache[adminAiPath]
  const realSupabase = require(supabasePath)
  const calls = []

  try {
    require.cache[supabasePath] = {
      exports: {
        ...realSupabase,
        // 模拟数据库请求。
        supabaseRest: async (env, path, opts) => {
          if(path.includes('gpaway_token_limits'))return Response.json([{free:150000,plus:500000,pro:1500000,monthly_free:1500000,monthly_plus:4500000,monthly_pro:12000000}])
          calls.push({ path, body: opts?.body })
          if (path === '/rest/v1/rpc/gpaway_admin_ai_summary') {
            return {
              ok: true,
              // 返回JSON数据。
              json: async () => ([
                { user_id: '00000000-0000-4000-8000-000000000001', email: 'free@example.com', subscription_tier: 'free', has_pro: false, unlimited: false, daily_limit: null, today_used: 4, today_pro_used: 1, today_pro_remaining: 2 },
                { user_id: '00000000-0000-4000-8000-000000000002', email: 'plus@example.com', subscription_tier: 'plus', has_pro: true, unlimited: false, daily_limit: null, today_used: 10, today_pro_used: 3, today_pro_remaining: 12 },
                { user_id: '00000000-0000-4000-8000-000000000003', email: 'pro@example.com', subscription_tier: 'pro', has_pro: true, unlimited: false, daily_limit: null, today_used: 20, today_pro_used: 5, today_pro_remaining: 45 }
              ])
            }
          }
          if (path.startsWith('/rest/v1/gpaway_analysis_logs?')) {
            return {
              ok: true,
              // 返回JSON数据。
              json: async () => ([
                { user_id: '00000000-0000-4000-8000-000000000001', cost_nano_cny: 12_340_000 }
              ])
            }
          }
          return {
            ok: true,
            // 返回JSON数据。
            json: async () => ({
              user_id: opts.body.p_user_id,
              mode: opts.body.p_mode,
              daily_limit: opts.body.p_daily_limit,
              unlimited: opts.body.p_mode === 'unlimited',
              updated_at: '2026-12-20T08:00:00.000Z'
            })
          }
        }
      }
    }
    delete require.cache[adminAiPath]
    const { handleAdminAi } = require(adminAiPath)

    // 创建模拟响应。
    const makeRes = () => ({
      code: 200,
      body: null,
      // 设置响应状态。
      status(n) { this.code = n; return this },
      // 返回JSON数据。
      json(d) { this.body = d; return d }
    })
    const uid = '00000000-0000-4000-8000-000000000001'
    const session = { username: 'admin' }

    // Shared daily token allowances
    const missingConfirmation=makeRes()
    await handleAdminAi({method:'POST',body:{}},missingConfirmation,{},session,'ai-reset-all')
    assert.equal(missingConfirmation.code,400)
    assert.equal(calls.length,0)
    const overviewRes = makeRes()
    await handleAdminAi({ method: 'GET', query: {} }, overviewRes, {}, session, 'ai-overview')
    assert.equal(overviewRes.code, 200)
    const byTier = Object.fromEntries(overviewRes.body.accounts.map(a => [a.subscriptionTier, a]))
    assert.equal(byTier.free.effectiveLimit,150000)
    assert.equal(byTier.free.todayRemaining,149996)
    assert.equal(byTier.plus.tierDefaultLimit,500000)
    assert.equal(byTier.pro.tierDefaultLimit,1500000)
    const invalid = makeRes()
    await handleAdminAi({method:'POST',body:{free:1,plus:-1,pro:5}},invalid,{},session,'ai-token-limits')
    assert.equal(invalid.code,400)
    assert.equal(byTier.free.costCny, 0.0123)
    calls.length = 0

    const badUserRes = makeRes()
    await handleAdminAi({ method: 'POST', body: { userId: 'bad', mode: 'default' } }, badUserRes, {}, session, 'ai-set-quota')
    assert.equal(badUserRes.code, 400)

    const badModeRes = makeRes()
    await handleAdminAi({ method: 'POST', body: { userId: uid, mode: 'other' } }, badModeRes, {}, session, 'ai-set-quota')
    assert.equal(badModeRes.code, 400)

    const lowLimitRes = makeRes()
    await handleAdminAi({ method: 'POST', body: { userId: uid, mode: 'custom', dailyLimit: -1 } }, lowLimitRes, {}, session, 'ai-set-quota')
    assert.equal(lowLimitRes.code, 400)

    const highLimitRes = makeRes()
    await handleAdminAi({ method: 'POST', body: { userId: uid, mode: 'custom', dailyLimit: 1000000001 } }, highLimitRes, {}, session, 'ai-set-quota')
    assert.equal(highLimitRes.code, 400)

    assert.equal(calls.length, 0)

    const unlimitedRes = makeRes()
    await handleAdminAi({ method: 'POST', body: { userId: uid, mode: 'unlimited' } }, unlimitedRes, {}, session, 'ai-set-quota')
    assert.equal(unlimitedRes.code, 200)
    assert.equal(unlimitedRes.body.ok, true)
    assert.equal(calls[0].path, '/rest/v1/rpc/gpaway_admin_set_ai_quota')
    assert.equal(calls[0].body.p_mode, 'unlimited')
    assert.equal(calls[0].body.p_daily_limit, null)

    const customRes = makeRes()
    await handleAdminAi(
      { method: 'POST', body: { userId: uid, mode: 'custom', dailyLimit: 25, resetToday: true, note: 'vip' } },
      customRes,
      {},
      session,
      'ai-set-quota'
    )
    assert.equal(customRes.code, 200)
    assert.equal(customRes.body.ok, true)
    assert.equal(calls[1].path, '/rest/v1/rpc/gpaway_admin_set_ai_quota')
    assert.equal(calls[1].body.p_mode, 'custom')
    assert.equal(calls[1].body.p_daily_limit, 25)
    assert.equal(calls[1].body.p_reset_today, true)
    assert.equal(calls[1].body.p_note, 'vip')
  } finally {
    if (savedSupabase) require.cache[supabasePath] = savedSupabase
    else delete require.cache[supabasePath]
    if (savedAdminAi) require.cache[adminAiPath] = savedAdminAi
    else delete require.cache[adminAiPath]
  }
})

test('Admin members overview fallback, RPC, and plan update validation', async () => {
  const supabasePath = require.resolve('../api/_lib/supabase')
  const adminMembersPath = require.resolve('../api/_lib/admin-members')
  const savedSupabase = require.cache[supabasePath]
  const savedAdminMembers = require.cache[adminMembersPath]
  const savedFetch = global.fetch
  const realSupabase = require(supabasePath)

  const env = { url: 'https://example.supabase.co', serviceKey: 'svc-key' }
  const session = { username: 'admin' }
  const uid1 = '00000000-0000-4000-8000-000000000001'
  const uid2 = '00000000-0000-4000-8000-000000000002'
  const futureIso = new Date(Date.now() + 30 * 86400_000).toISOString()

  // 创建模拟响应。
  const makeRes = () => ({
    code: 200,
    body: null,
    // 设置响应状态。
    status(n) { this.code = n; return this },
    // 返回JSON数据。
    json(d) { this.body = d; return d }
  })

  try {
    let rpcMissing = true
    const calls = []

    // 发起网络请求。
    global.fetch = async (url) => {
      if (String(url).includes('/auth/v1/admin/users')) {
        return {
          ok: true,
          // 返回JSON数据。
          json: async () => ({
            users: [
              { id: uid1, email: 'pro@example.com', created_at: '2026-10-01T00:00:00Z', email_confirmed_at: '2026-10-01T00:00:00Z', last_sign_in_at: '2026-12-20T00:00:00Z' },
              { id: uid2, email: 'wait@example.com', created_at: '2026-11-01T00:00:00Z', email_confirmed_at: '2026-11-01T00:00:00Z', last_sign_in_at: '2026-12-19T00:00:00Z' }
            ]
          })
        }
      }
      throw new Error('Unexpected fetch ' + url)
    }

    require.cache[supabasePath] = {
      exports: {
        ...realSupabase,
        // 模拟数据库请求。
        supabaseRest: async (_env, path, opts) => {
          calls.push({ path, body: opts?.body })
          if (path === '/rest/v1/rpc/gpaway_admin_members_summary') {
            if (rpcMissing) return { ok: false, status: 404, /* 返回文本内容 */ text: async () => 'PGRST202' }
            return {
              ok: true,
              // 返回JSON数据。
              json: async () => [
                {
                  user_id: uid1,
                  email: 'pro@example.com',
                  account_created_at: '2026-10-01T00:00:00Z',
                  last_sign_in_at: '2026-12-20T00:00:00Z',
                  tier: 'pro',
                  expires_at: futureIso,
                  is_permanent: false,
                  monthly_spent_nano_cny: 1_500_000_000
                }
              ]
            }
          }
          if (path.startsWith('/rest/v1/gpaway_subscriptions?')) {
            return { ok: true, /* 返回JSON数据 */ json: async () => [{ user_id: uid1, tier: 'pro', expires_at: futureIso }] }
          }
          if (path.startsWith('/rest/v1/gpaway_subscription_waitlist?')) {
            return { ok: true, /* 返回JSON数据 */ json: async () => [{ user_id: uid2, tier: 'plus', status: 'waiting', joined_at: '2026-12-10T00:00:00Z' }] }
          }
          if (path.startsWith('/rest/v1/gpaway_analysis_logs?')) {
            return { ok: true, /* 返回JSON数据 */ json: async () => [{ user_id: uid1, cost_nano_cny: 2_340_000_000 }] }
          }
          if (path === '/rest/v1/rpc/gpaway_admin_set_membership') {
            if (rpcMissing) return { ok: false, status: 404, /* 返回文本内容 */ text: async () => 'Could not find the function public.gpaway_admin_set_membership (PGRST202)' }
            return {
              ok: true,
              // 返回JSON数据。
              json: async () => ({
                user_id: opts.body.p_user_id,
                tier: opts.body.p_tier,
                expires_at: opts.body.p_permanent ? '2099-12-31T23:59:59Z' : (opts.body.p_expires_at || futureIso),
                is_permanent: opts.body.p_permanent === true,
                updated_at: '2026-12-21T10:00:00Z'
              })
            }
          }
          return { ok: false, status: 404, /* 返回文本内容 */ text: async () => 'not mocked' }
        }
      }
    }

    delete require.cache[adminMembersPath]
    const { handleAdminMembers } = require(adminMembersPath)

    // 1. Fallback overview when RPC is missing
    const fbRes = makeRes()
    await handleAdminMembers({ method: 'GET' }, fbRes, env, session, 'members-overview')
    assert.equal(fbRes.code, 200)
    assert.equal(fbRes.body.ok, true)
    assert.equal(fbRes.body.migrationPending, true)
    assert.equal(fbRes.body.totals.proCount, 1)
    assert.equal(fbRes.body.totals.freeCount, 1)
    assert.equal(fbRes.body.totals.waitlistCount, 1)
    assert.equal(fbRes.body.members[0].userId, uid1)
    assert.equal(fbRes.body.members[0].monthlySpentCny, 2.34)
    assert.equal(fbRes.body.members[0].monthlyBudgetCny, 24)
    assert.equal(fbRes.body.members[1].waitlistStatus, 'waiting')

    // 2. Missing RPC on set-plan returns 503 with migration guidance
    const missingRpcRes = makeRes()
    await handleAdminMembers(
      { method: 'POST', body: { userId: uid2, tier: 'plus', durationMode: '30d' } },
      missingRpcRes,
      env,
      session,
      'members-set-plan'
    )
    assert.equal(missingRpcRes.code, 503)
    assert.ok(missingRpcRes.body.error.includes('20261221190000_admin_members_and_perf.sql'))

    // 3. RPC active overview
    rpcMissing = false
    const rpcRes = makeRes()
    await handleAdminMembers({ method: 'GET' }, rpcRes, env, session, 'members-overview')
    assert.equal(rpcRes.code, 200)
    assert.equal(rpcRes.body.migrationPending, false)
    assert.equal(rpcRes.body.totals.proCount, 1)
    assert.equal(rpcRes.body.members[0].monthlySpentCny, 1.5)

    // 4. Input validation (0 additional RPC calls)
    const beforeValidation = calls.length
    const badCases = [
      { userId: 'bad-id', tier: 'plus', durationMode: '30d' },
      { userId: uid1, tier: 'enterprise', durationMode: '30d' },
      { userId: uid1, tier: 'plus', durationMode: '999d' },
      { userId: uid1, tier: 'plus', durationMode: 'custom_date', expiresAt: '' },
      { userId: uid1, tier: 'plus', durationMode: 'custom_date', expiresAt: '2020-01-01' }
    ]
    for (const body of badCases) {
      const r = makeRes()
      await handleAdminMembers({ method: 'POST', body }, r, env, session, 'members-set-plan')
      assert.equal(r.code, 400, JSON.stringify(body))
    }
    assert.equal(calls.length, beforeValidation)

    // 5. Valid plan updates
    const freeRes = makeRes()
    await handleAdminMembers({ method: 'POST', body: { userId: uid1, tier: 'free', note: 'reset' } }, freeRes, env, session, 'members-set-plan')
    assert.equal(freeRes.code, 200)
    assert.equal(calls.at(-1).body.p_tier, 'free')
    assert.equal(calls.at(-1).body.p_duration_days, null)
    assert.equal(calls.at(-1).body.p_permanent, false)

    for (const [mode, days] of [['30d', 30], ['150d', 150], ['365d', 365]]) {
      const r = makeRes()
      await handleAdminMembers({ method: 'POST', body: { userId: uid2, tier: 'plus', durationMode: mode } }, r, env, session, 'members-set-plan')
      assert.equal(r.code, 200)
      assert.equal(calls.at(-1).body.p_tier, 'plus')
      assert.equal(calls.at(-1).body.p_duration_days, days)
    }

    const permRes = makeRes()
    await handleAdminMembers({ method: 'POST', body: { userId: uid2, tier: 'pro', durationMode: 'permanent', note: 'founder' } }, permRes, env, session, 'members-set-plan')
    assert.equal(permRes.code, 200)
    assert.equal(calls.at(-1).body.p_tier, 'pro')
    assert.equal(calls.at(-1).body.p_permanent, true)
    assert.equal(permRes.body.membership.expiresAtFormatted, '永久有效')

    const customDateRes = makeRes()
    await handleAdminMembers({ method: 'POST', body: { userId: uid2, tier: 'plus', durationMode: 'custom_date', expiresAt: '2090-06-30' } }, customDateRes, env, session, 'members-set-plan')
    assert.equal(customDateRes.code, 200)
    assert.equal(calls.at(-1).body.p_duration_days, null)
    assert.ok(calls.at(-1).body.p_expires_at.startsWith('2090-06-30T15:59:59'))
  } finally {
    global.fetch = savedFetch
    if (savedSupabase) require.cache[supabasePath] = savedSupabase
    else delete require.cache[supabasePath]
    if (savedAdminMembers) require.cache[adminMembersPath] = savedAdminMembers
    else delete require.cache[adminMembersPath]
  }
})

test('Build outputs wire Admin AI panel, members center, cost dashboard, passkeys, aligned logs, dual quotas, and homepage hero fade-in', () => {
  const adminHtml = fs.readFileSync('admin.html', 'utf8')
  assert.match(adminHtml, /data-dash-tab="ai"/)
  assert.match(adminHtml, /id="panel-ai"/)
  assert.match(adminHtml, /id="ai-quota-dialog"/)
  assert.match(adminHtml, /\/assets\/admin-ai\.js\?v=[0-9a-f]{12}/)
  assert.ok(adminHtml.includes('#ai-quota-dialog .ad-seg'))
  assert.ok(adminHtml.includes('#ai-modal-error:empty'))
  assert.ok(adminHtml.includes('ad-nav-divider'))
  assert.match(adminHtml, /dialog\.ad-modal::backdrop[\s\S]{0,120}backdrop-filter:\s*none/)
  assert.ok(adminHtml.includes('syncAdminStylesheets'))

  // Membership center, cost dashboard, passkeys, standardized UID, restored logs/IP/device/browser/timestamps
  assert.match(adminHtml, /data-dash-tab="members"/)
  assert.match(adminHtml, /id="panel-members"/)
  assert.match(adminHtml, /id="member-plan-dialog"/)
  assert.match(adminHtml, /\/assets\/admin-members\.js\?v=[0-9a-f]{12}/)
  assert.ok(adminHtml.includes('GPAwayFormatUserId'))
  assert.ok(adminHtml.includes('GPAwayAdminSetPanelLoading'))
  assert.ok(adminHtml.includes('ad-pill-box'))
  assert.ok(adminHtml.includes('ad-note-chip'))
  assert.ok(adminHtml.includes('member-duration-grid'))
  assert.ok(!adminHtml.includes('id="ai-quota-form"'))
  assert.match(adminHtml, /data-dash-tab="passkeys">\s*<svg/)
  assert.ok(adminHtml.includes('inbox-list'))
  assert.ok(adminHtml.includes('dashboard&page='))
  assert.ok(adminHtml.includes('paidMembersCount'))
  assert.ok(adminHtml.includes('注册设备'))
  assert.ok(adminHtml.includes('设备与浏览器'))
  assert.ok(adminHtml.includes('IP 与城市'))
  assert.ok(adminHtml.includes('注册 IP：'))
  assert.ok(adminHtml.includes('ad-uid-inline'))
  assert.ok(adminHtml.includes('id="cost-dashboard-body"'))
  assert.match(adminHtml, /data-dash-tab="passkeys"/)
  assert.match(adminHtml, /id="panel-passkeys"/)
  assert.match(adminHtml, /id="member-detail-dialog"/)
  assert.match(adminHtml, /id="passkey-detail-dialog"/)
  assert.match(adminHtml, /\/assets\/admin-dashboard\.js\?v=[0-9a-f]{12}/)
  assert.match(adminHtml, /\/assets\/admin-passkeys\.js\?v=[0-9a-f]{12}/)
  assert.ok(!adminHtml.includes('id="members-kpi-pro"'))
  assert.ok(!adminHtml.includes('id="ai-kpi-calls"'))
  const adminApi = fs.readFileSync('api/admin.js', 'utf8')
  assert.ok(adminApi.includes('ip_address,location,user_agent'))
  assert.ok(adminApi.includes('cost-dashboard'))
  const metricsApi = fs.readFileSync('api/_lib/admin-metrics.js', 'utf8')
  assert.ok(metricsApi.includes('/v1/observability/metrics'))
  assert.ok(metricsApi.includes('/v1/billing/charges'))
  assert.ok(!metricsApi.includes('/v1/usage'))
  const adminAuthApi = fs.readFileSync('api/admin-authenticators.js', 'utf8')
  assert.ok(adminAuthApi.includes('gpaway_admin_list_passkeys'))
  assert.ok(adminAuthApi.includes('gpaway_admin_manage_passkey'))
  assert.ok(adminHtml.includes('ad-col-provider'))
  assert.ok(!adminHtml.includes('hasLogMeta'))
  assert.ok(!adminHtml.includes('shortTime'))

  const adminAiJs = fs.readFileSync('assets/admin-ai.js', 'utf8')
  assert.ok(!adminAiJs.includes('AI 质量周报与待评测池'))
  assert.ok(!adminAiJs.includes('ai-quality'))
  assert.ok(!adminAiJs.includes('shortTime'))
  assert.ok(adminAiJs.includes('ai-recent-logs'))
  assert.ok(adminAiJs.includes('GPAwayFormatUserId'))
  assert.ok(adminAiJs.includes('GPAwayAdminAiInvalidate'))

  const coreBundle = fs.readFileSync('assets/core-bundle.js', 'utf8')
  assert.ok(coreBundle.includes('study-meter'))
  assert.ok(!coreBundle.includes('proRemaining'))
  assert.ok(adminHtml.includes('id="ai-token-limits"'))

  const welcomeHtml = fs.readFileSync('welcome.html', 'utf8')
  assert.ok(welcomeHtml.includes('revealHero'))
  assert.ok(welcomeHtml.includes('class="hero-copy"'))
  assert.ok(welcomeHtml.includes('class="header-nav"'))
  assert.ok(welcomeHtml.includes('hero-headline-sub'))
  assert.ok(!welcomeHtml.includes('温肯学业规划'))
  assert.ok(welcomeHtml.includes('min-height:var(--desktop-height,100dvh)'))
  assert.ok(welcomeHtml.includes('现阶段仅面向温州肯恩大学推出'))
  assert.ok(welcomeHtml.includes('grid-template-columns:1fr auto 1fr'))
  assert.ok(welcomeHtml.includes('min-width:132px'))
  assert.doesNotMatch(welcomeHtml, /function (?:refractionProfile|buildMaps|attach)\(/)
  assert.ok(!welcomeHtml.includes('.shell-scene.is-ready img'))
})
