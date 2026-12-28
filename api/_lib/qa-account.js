'use strict'

// 仅接收 Auth 用户查询结果。绝不依据请求正文、邮箱前缀或 user_metadata 单独放行。
function isQaAccount(user) {
  return typeof user?.id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(user.id)
    && !!user.email_confirmed_at && !user.deleted_at
    && typeof user.email === 'string' && /^test-[a-z]+@gpaway[.]cn$/.test(user.email)
    && user.app_metadata?.gpaway_qa_id === user.id
    && user.app_metadata.gpaway_qa_email === user.email
}

// 只在已验证的本人会话内交付操作凭据，保留原来的一次性消费、有效期和用途校验。
function inlineChallenge(auth) {
  return auth?.verified === true && !auth.suspended && isQaAccount(auth.user)
}

module.exports = { isQaAccount, inlineChallenge }
