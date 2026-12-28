/**
 * 专业更换验证与自动防滥用暂停接口（POST /api/major-change）
 */
const { createHmac, randomInt } = require('node:crypto');
const { applyCors, getAuthenticatedUser, supabaseRest, formatBeijingTime } = require('./_lib/supabase');
const { signAppealToken, sendAutomatedEmail, sendRawTransactionalEmail, renderMajorChangeCodeEmail } = require('./_lib/email');

// 处理主修专业变更。
module.exports = async function majorChange(request, response) {
  applyCors(request, response, 'POST, OPTIONS');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return response.status(405).end();
  }

  const secret = require('./_lib/keys')('MAJOR_CHANGE');

  const authResult = await getAuthenticatedUser(request);
  if (authResult.error) return response.status(authResult.status).json({ error: authResult.error });
  const { user, env } = authResult;
  const inline = require('./_lib/qa-account').inlineChallenge(authResult);
  if (!secret || (!inline && !require('./_lib/email').mailConfigured())) return response.status(503).json({ error: '服务暂不可用。' });
  if (!user.email_confirmed_at) {
    return response.status(403).json({ error: '请先验证账号邮箱。' });
  }

  const { step, major, code, next, revision } = request.body || {};
  const issue = step === 'code';
  if (typeof major !== 'string' || !/^[a-z0-9_-]{1,80}$/.test(major) ||
    (!issue && (step !== 'commit' || typeof code !== 'string' || !/^\d{6}$/.test(code) ||
      next?.major !== major || (revision !== null && !Number.isSafeInteger(revision))))) {
    return response.status(400).json({ error: '请检查专业和验证码。' });
  }

  try {
    const token = issue ? String(randomInt(1000000)).padStart(6, '0') : code;
    const proof = createHmac('sha256', secret)
      .update(JSON.stringify(['major-change', user.id, user.email, major, token])).digest('hex');
    const params = { account_id: user.id, address: user.email, proof };

    const change = await supabaseRest(
      env,
      '/rest/v1/rpc/' + (issue ? 'gpaway_issue_major_change_code' : 'gpaway_commit_verified_major_change'),
      {
        method: 'POST',
        body: issue
          ? { ...params, destination: major }
          : { ...params, next_state: next, expected_revision: revision }
      }
    );
    if (!change.ok) throw new Error('Major change RPC failed');
    const result = await change.json();

    if (!issue) {
      if (result?.status === 'suspended') {
        const suspensionId = result.suspensionId || `${user.id}-${Date.now()}`;
        const suspendedAtText = formatBeijingTime(result.suspendedAt || new Date().toISOString());
        const appealToken = result.suspensionId ? signAppealToken(user.id, result.suspensionId) : '';
        const appealUrl = appealToken
          ? `https://gpaway.cn/account/appeal#token=${encodeURIComponent(appealToken)}`
          : 'https://gpaway.cn/account/appeal';
        await sendAutomatedEmail(env, {
          lang: require('./_lib/mail-locale').requestLang(request),
          eventKey: `account_suspended_major_change:${suspensionId}`,
          eventType: 'account_suspended_major_change',
          to: user.email,
          variables: {
            email: user.email,
            suspended_at: suspendedAtText,
            reason: '1个月内频繁更换专业三次',
            suspended_url: 'https://gpaway.cn/account/suspended',
            appeal_url: appealUrl,
            terms_url: 'https://gpaway.cn/legal/terms'
          }
        }).catch(() => {});

        if (result.suspensionId) {
          await supabaseRest(env, `/rest/v1/gpaway_account_suspensions?id=eq.${encodeURIComponent(result.suspensionId)}`, {
            method: 'PATCH',
            body: { notification_sent_at: new Date().toISOString() }
          }).catch(() => {});
        }
      }
      return response.json(result);
    }

    if (result !== true) {
      return response.status(429).json({ error: '暂时无法发送验证码，请稍后重试。' });
    }

    if (inline) return response.json({ ok: true, inlineCode: token });
    await sendRawTransactionalEmail({
      to: user.email,
      subject: '确认更换专业',
      html: renderMajorChangeCodeEmail(user.email, token),
      ...require('./_lib/mail-copy').localized('MajorChangeCode', require('./_lib/mail-locale').requestLang(request), { email: user.email, code: token })
    });
    return response.json({ ok: true });
  } catch {
    return response.status(503).json({ error: '更换专业服务暂不可用，请稍后重试。' });
  }
};
