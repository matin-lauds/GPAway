'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHmac, randomBytes, randomUUID } = require('node:crypto')
const grant = require('../api/_lib/google-grant')
const ticket = require('../api/_lib/ticket')
const key = require('../api/_lib/keys')
const mail = require('../api/_lib/email')
const host = 'privacy.gpaway.cn'
const origin = 'https://' + host
const database = 'https://deletion.invalid'
const email = 'deletion@example.invalid'
const code = '000000'

// 每次运行仅使用当前测试进程生成的密钥和模拟服务地址。
Object.assign(process.env, {
  GPAWAY_KEY_ROOT: randomBytes(32).toString('hex'),
  GPAWAY_SUPABASE_URL: database,
  GPAWAY_SUPABASE_SERVICE_ROLE_KEY: 'fixture',
  GPAWAY_SUPABASE_PUBLISHABLE_KEY: 'fixture'
})
for (const purpose of ['DELETE_ACCOUNT', 'DELETION_RECEIPT', 'SESSION_TICKET', 'GOOGLE_ERASURE']) {
  process.env['GPAWAY_' + purpose + '_KEY'] = randomBytes(32).toString('hex')
}

// 用真实票据模块生成本域、异域、不同主体及已过期的模拟凭据。
function googleCookie(mode, subject, token) {
  if (mode === 'missing') return ''
  if (mode === 'expired') return ticket.issue({ subject, token }, 'google:' + host, key('SESSION_TICKET'), Date.now() - 601000)
  return grant.seal(token, mode === 'other-account' ? randomUUID() : subject, mode === 'other-host' ? 'gpaway.cn' : host)
}

// 隔离邮件和网络，保留处理器、身份检查、验证码核销以及附件清理的实际代码路径。
test('account deletion and third-party consent', async t => {
  let events, notice
  // 允许模拟邮件服务接收删除通知。
  t.mock.method(mail, 'mailConfigured', () => true)
  // 捕获模板变量，禁止实际发信。
  t.mock.method(mail, 'sendAutomatedEmail', async (_env, message) => {
    events.push('mail')
    notice = message.variables
  })
  const handle = require('../api/delete-account')
  const requests = new Set()
  for (const [mode, expected] of [
    ['portal', 'revoked'], ['other-host', 'not_held_or_expired'], ['expired', 'not_held_or_expired'],
    ['other-account', 'not_held_or_expired'], ['missing', 'not_held_or_expired'], ['azure', 'not_applicable'],
    ['both', 'revoked'], ['no-provider', 'not_applicable'], ['metadata-only', 'not_held_or_expired'],
    ['provider-error', 'failed'], ['timeout', 'failed'],
    ['delete-error', null], ['cleanup-error', null], ['invalid-attachments', null],
    ['confirm-conflict', null], ['invalid-confirmation', null]
  ]) {
    // 每条路径使用不同的账号、Google 身份和随机令牌，避免上一次调用污染断言。
    await t.test(mode, async subtest => {
      events = []
      notice = undefined
      const owner = randomUUID(), subject = randomUUID(), token = randomBytes(24).toString('hex')
      const cookie = googleCookie(mode, subject, token)
      const digest = createHmac('sha256', key('DELETE_ACCOUNT'))
        .update(JSON.stringify(['delete-account', owner, email, code])).digest('hex')
      const googleLinked = !['azure', 'no-provider'].includes(mode)
      const microsoftLinked = ['azure', 'both', 'metadata-only'].includes(mode)
      // 只有服务商名称时可展示撤权指引，但不能据此推断 Google 身份。
      const metadataOnly = mode === 'metadata-only'
      const app_metadata = metadataOnly ? { providers: ['google', 'azure'] } : {}
      const identities = []
      if (googleLinked && !metadataOnly) identities.push({ provider: 'google', identity_data: { sub: subject } })
      if (microsoftLinked && !metadataOnly) identities.push({ provider: 'azure', id: randomUUID() })
      let audit
      // 拒绝全部未声明请求，先记录意外调用，避免业务层捕获异常后测试误通过。
      subtest.mock.method(global, 'fetch', async (url, options = {}) => {
        const target = new URL(url)
        if (target.href === 'https://oauth2.googleapis.com/revoke') {
          const valid = options.method === 'POST' && new URLSearchParams(options.body).get('token') === token
          events.push(valid ? 'google' : 'wrong-grant')
          if (mode === 'timeout') throw new DOMException('fixture', 'TimeoutError')
          return new Response(null, { status: mode === 'provider-error' ? 400 : 200 })
        }
        if (target.origin === database) {
          switch (target.pathname) {
            case '/auth/v1/user': return Response.json({ id: owner, email, identities, app_metadata })
            case '/rest/v1/rpc/gpaway_session_allowed': return Response.json(true)
            case '/rest/v1/gpaway_account_suspensions':
            case '/rest/v1/gpaway_user_totp': return Response.json([])
            case '/rest/v1/gpaway_agreement_consents': return Response.json([{ user_id: owner }])
            case '/rest/v1/gpaway_deletion_codes':
              if (options.method === 'GET') return Response.json([{ user_id: owner, issued_at: new Date().toISOString(), digest, attempts: 0, consumed: false }])
              events.push(options.method === 'PATCH' && JSON.parse(options.body).consumed ? 'confirm' : 'wrong-confirmation')
              if (mode === 'invalid-confirmation') return Response.json([{}])
              return Response.json(mode === 'confirm-conflict' ? [] : [{ user_id: owner }])
            case '/rest/v1/gpaway_ai_attachments':
              events.push('attachments')
              return Response.json(mode === 'invalid-attachments' ? {error:'partial'} : [])
            case '/storage/v1/object/list/gpaway-exports':
              events.push('exports')
              return Response.json([], { status: mode === 'cleanup-error' ? 503 : 200 })
            case '/auth/v1/admin/users/' + owner:
              events.push(options.method === 'DELETE' ? 'delete' : 'wrong-method')
              return new Response(null, { status: mode === 'delete-error' ? 503 : 200 })
            case '/rest/v1/gpaway_deletion_audit':
              events.push('audit')
              audit = JSON.parse(options.body)
              return Response.json([])
          }
        }
        events.push('unexpected-request')
        throw Error('Request outside the deletion fixture')
      })
      const res = {
        code: 200,
        // 不输出或保存认证 Cookie。
        setHeader() {},
        // 捕获 HTTP 状态。
        status(value) { this.code = value; return this },
        // 仅在内存保留响应，以核对状态与脱敏。
        json(payload) { this.payload = payload; return this }
      }
      await handle({
        method: 'POST',
        headers: { host, origin, authorization: 'Bearer fixture', 'x-gpaway-account': owner, cookie: grant.name + '=' + cookie },
        body: { step: 'confirm', confirmed: true, code }
      }, res)
      const sequence = ['confirm']
      if (!['confirm-conflict','invalid-confirmation'].includes(mode)) {
        sequence.push('attachments')
        if (mode !== 'invalid-attachments') {
          sequence.push('exports')
          if (mode !== 'cleanup-error') sequence.push('delete')
        }
      }
      if (expected === 'revoked' || expected === 'failed') sequence.push('google')
      if (expected) sequence.push('audit', 'mail')
      assert.deepEqual(events, sequence)
      const visible = JSON.stringify([res.payload, notice, audit])
      for (const secret of [token, subject, digest, cookie]) {
        if (secret) assert.ok(!visible.includes(secret), 'external credentials must stay private')
      }
      if (!expected) {
        assert.equal(res.code, 503)
        assert.notEqual(res.payload?.ok, true)
        assert.ok(!res.payload?.mainRequest)
        return
      }
      assert.equal(res.code, 200)
      const data = res.payload
      assert.equal(data.ok, true)
      assert.ok(Number.isFinite(Date.parse(data.deletedAt)))
      assert.equal(data.googleLinked, googleLinked)
      assert.equal(data.microsoftLinked, microsoftLinked)
      assert.equal(data.googleRevoke.status, expected)
      assert.equal(audit.google_revoke_status, expected)
      assert.equal(notice.google_revoke_note.includes('Google'), googleLinked)
      assert.equal(notice.google_revoke_note.includes('Microsoft'), microsoftLinked)
      if (googleLinked && !metadataOnly) {
        assert.ok(typeof data.mainRequest === 'string' && data.mainRequest.length > 0)
        assert.ok(!requests.has(data.mainRequest))
        assert.ok(!JSON.stringify([notice, audit]).includes(data.mainRequest))
        requests.add(data.mainRequest)
      } else assert.ok(!data.mainRequest)
    })
  }
})
