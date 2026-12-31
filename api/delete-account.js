const getAuthenticatedUser=require('./_lib/portal-user').privacyUser;
/**
 * 账号永久删除接口（POST /api/delete-account）
 * 采用 6 位邮箱验证码 + 主动二次确认机制，先清理存储并删除用户，再尝试撤销对应的 Google 授权，
 * 完成后写入脱敏审计记录并发送删除确认邮件。
 */
const { privacyVerificationRequired } = require('./_lib/privacy-verification');
const { createHmac, randomInt } = require('node:crypto');
const { applyCors, parseCookies, supabaseRest, formatBeijingTime } = require('./_lib/supabase');
const { sendAutomatedEmail, sendRawTransactionalEmail, renderDeleteAccountCodeEmail } = require('./_lib/email');

const BUCKET = 'gpaway-exports';

/**
 * 对账号删除 6 位验证码生成 HMAC-SHA256 摘要，避免明文存库。
 * @param {string} secret 服务端 HMAC 密钥
 * @param {string} userId 用户 UUID
 * @param {string} email 用户邮箱
 * @param {string} code 6 位数字验证码
 * @returns {string} 十六进制摘要
 */
function hashDeleteCode(secret, userId, email, code) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['delete-account', userId, email.toLowerCase(), code]))
    .digest('hex');
}

const grant = require('./_lib/google-grant');
const erasure = require('./_lib/google-erasure');

/**
 * 删除用户在 Supabase Storage（gpaway-exports 桶）中残留的所有历史导出文件。
 * @param {object} env Supabase 环境配置
 * @param {string} userId 用户 UUID
 */
async function cleanupUserExportFiles(env, userId) {
  for (;;) {
    const listRes = await fetch(new URL(`/storage/v1/object/list/${BUCKET}`, env.url), {
      redirect: 'error',
      method: 'POST',
      headers: {
        apikey: env.serviceKey,
        Authorization: 'Bearer ' + env.serviceKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ prefix: `${userId}/`, limit: 100 }),
      signal: AbortSignal.timeout(8000)
    });
    if (!listRes.ok) throw Error('Cannot list exports')
    const files = await listRes.json();
    if (!Array.isArray(files)) throw Error('Invalid export listing')
    if (!files.length) return;
    if (files.some(f=>!f?.name || /[\\/]/.test(f.name) || f.name==='.' || f.name==='..')) throw Error('Invalid export path');
    const paths = files.map(f => `${userId}/${f.name}`);
    const deleted = await fetch(new URL(`/storage/v1/object/${BUCKET}`, env.url), {
      redirect: 'error',
      method: 'DELETE',
      headers: {
        apikey: env.serviceKey,
        Authorization: 'Bearer ' + env.serviceKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ prefixes: paths }),
      signal: AbortSignal.timeout(8000)
    })
    if (!deleted.ok) throw Error('Cannot clean exports')
  }
}

/**
 * 处理账号删除验证码发送（step='send-code'）与永久删除确认（step='confirm'）。
 * @param {object} request HTTP 请求对象
 * @param {object} response HTTP 响应对象
 */
module.exports = async function deleteAccountHandler(request, response) {
  applyCors(request, response, 'POST, OPTIONS');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return response.status(405).end();
  }

  const secret = require('./_lib/keys')('DELETE_ACCOUNT');

  const authResult = await getAuthenticatedUser(request);
  if (authResult.error) return response.status(authResult.status).json({ error: authResult.error });
  const { user, env } = authResult;
  const inline = require('./_lib/qa-account').inlineChallenge(authResult);
  if (!secret || (!inline && !require('./_lib/email').mailConfigured('delete_code'))) return response.status(503).json({ error: '账号删除服务暂不可用。' });
  try {
    if (await privacyVerificationRequired(request, authResult)) {
      return response.status(403).json({ code: 'totp_required', error: '请先完成动态验证。' });
    }
  } catch {
    return response.status(503).json({ error: '动态验证服务暂不可用，请稍后重试。' });
  }

  const cookies = parseCookies(request.headers.cookie);

  const { step, code, confirmed } = request.body || {};
  const now = Date.now();

  try {
    if (step === 'send-code') {
      const existingRes = await supabaseRest(
        env,
        `/rest/v1/gpaway_deletion_codes?user_id=eq.${encodeURIComponent(user.id)}&select=issued_at,window_start,sent_count&limit=1`
      );
      if (!existingRes.ok) throw Error('Rate check unavailable');
      const rows = await existingRes.json();
      if (!Array.isArray(rows) || rows.length>1) throw Error('Invalid rate response');
      const [existing] = rows;
      if (rows.length) {
        if (!Number.isFinite(Date.parse(existing?.issued_at)) ||
            !Number.isFinite(Date.parse(existing?.window_start)) ||
            !Number.isSafeInteger(existing?.sent_count) || existing.sent_count<1) throw Error('Invalid rate record');
        const lastIssued = new Date(existing.issued_at).getTime();
        if (now - lastIssued < 60_000) {
          return response.status(429).json({ error: '验证码发送过于频繁，请 60 秒后重试。' });
        }
        const winStart = new Date(existing.window_start).getTime();
        if (now - winStart < 3600_000 && existing.sent_count >= 5) {
          return response.status(429).json({ error: '1 小时内发送次数已达上限，请稍后重试。' });
        }
      }

      const token = String(randomInt(1000000)).padStart(6, '0');
      const digest = hashDeleteCode(secret, user.id, user.email, token);
      const withinHour = existing && (now - new Date(existing.window_start).getTime()) < 3600_000;

      // 首次签发由用户主键裁决，重发只更新刚读取的版本，只有成功写入者可以寄信。
      const table='/rest/v1/gpaway_deletion_codes?select=user_id';
      const filter=existing ? '&user_id=eq.'+encodeURIComponent(user.id)+'&issued_at=eq.'+encodeURIComponent(existing.issued_at) : '';
      const upsertRes = await supabaseRest(env,table+filter, {
        method: existing ? 'PATCH' : 'POST',
        headers: { Prefer: existing ? 'return=representation' : 'resolution=ignore-duplicates,return=representation' },
        body: {
          ...(existing ? {} : {user_id:user.id}),
          email: user.email,
          digest,
          issued_at: new Date(now).toISOString(),
          window_start: withinHour ? existing.window_start : new Date(now).toISOString(),
          sent_count: withinHour ? (existing.sent_count || 0) + 1 : 1,
          attempts: 0,
          consumed: false
        }
      });
      if (!upsertRes.ok) throw new Error('Code persistence failed');
      const issued=await upsertRes.json();
      if (Array.isArray(issued) && issued.length===0)
        return response.status(429).json({error:'验证码发送过于频繁，请 60 秒后重试。'});
      if (!Array.isArray(issued) || issued.length!==1 || issued[0]?.user_id!==user.id)
        throw Error('Code persistence not confirmed');

      if (inline) return response.json({ ok: true, inlineCode: token });
      try {
        const sent = await sendRawTransactionalEmail({
          purpose: 'delete_code', to: user.email,
          subject: 'GPAway 账号注销验证码',
          html: renderDeleteAccountCodeEmail(user.email, token),
          ...require('./_lib/mail-copy').localized('DeleteAccountCode', require('./_lib/mail-locale').requestLang(request), {email:user.email, code:token})
        });
        if (!sent?.id) throw Error('Mail not confirmed');
      } catch (error) {
        // 只使本轮未确认投递的验证码失效，不覆盖后续签发，也不重置限流计数。
        const failed = '/rest/v1/gpaway_deletion_codes?user_id=eq.' + encodeURIComponent(user.id)
          + '&issued_at=eq.' + encodeURIComponent(new Date(now).toISOString()) + '&consumed=eq.false';
        const disabled = await supabaseRest(env, failed, { method: 'PATCH', body: { consumed: true } }).catch(() => null);
        console.warn('deletion mail unconfirmed', Number(error?.status) || 0, Boolean(disabled?.ok));
        return response.status(503).json({ error: '注销验证码邮件未能确认发送，账号未删除。请等待 60 秒后重试。' });
      }

      await require('./_lib/account-activity').recordAccountActivity(env, request, {
        userId: user.id,
        category: 'privacy',
        action: 'delete_code_sent',
        method: 'email_code'
      }).catch(() => {});

      return response.json({ ok: true });
    }

    if (step !== 'confirm') {
      return response.status(400).json({ error: '无效的操作步骤。' });
    }
    if (confirmed !== true) {
      return response.status(400).json({ error: '请先主动二次确认永久删除账号。' });
    }
    if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) {
      return response.status(400).json({ error: '请输入 6 位数字邮箱验证码。' });
    }

    const codeRes = await supabaseRest(
      env,
      `/rest/v1/gpaway_deletion_codes?user_id=eq.${encodeURIComponent(user.id)}&select=user_id,issued_at,digest,consumed,attempts&limit=1`
    );
    // 读取故障不代表验证码失效。保留原验证码和尝试次数，允许网络恢复后重试。
    if (!codeRes.ok) throw Error('Code lookup unavailable');
    const rows = await codeRes.json();
    if (!Array.isArray(rows) || rows.length > 1) throw Error('Invalid code lookup');
    const [challenge] = rows;
    const issuedAt = Date.parse(challenge?.issued_at);
    if (rows.length && (challenge?.user_id !== user.id || typeof challenge.consumed !== 'boolean' ||
        !Number.isSafeInteger(challenge.attempts) || challenge.attempts < 0 ||
        typeof challenge.issued_at !== 'string' || !Number.isFinite(issuedAt) ||
        typeof challenge.digest !== 'string' || !/^[a-f0-9]{64}$/.test(challenge.digest))) {
      throw Error('Invalid code record');
    }
    if (!challenge || challenge.consumed || challenge.attempts >= 5 ||
        issuedAt <= now - 300000 || issuedAt > now + 5000) {
      return response.status(400).json({ error: '验证码无效或已过期，请重新发送。' });
    }

    const submittedDigest = hashDeleteCode(secret, user.id, user.email, code.trim());
    const matches = submittedDigest === challenge.digest;
    const checked = await supabaseRest(env, `/rest/v1/gpaway_deletion_codes?user_id=eq.${encodeURIComponent(user.id)}&consumed=eq.false&attempts=eq.${challenge.attempts}&issued_at=eq.${encodeURIComponent(challenge.issued_at)}&select=user_id`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: matches ? { consumed: true } : { attempts: challenge.attempts + 1 }
    });
    const updated = checked.ok ? await checked.json() : null;
    if (!Array.isArray(updated) || updated.length !== 1 || updated[0]?.user_id !== user.id)
      throw Error('Code already used or changed');
    if (!matches) {
      return response.status(400).json({ error: '验证码不正确，请重新输入。' });
    }

    // 在删除前从已验证的身份记录核对绑定；既不根据邮箱猜测，也不信任前端传入的身份。
    const identities = Array.isArray(user.identities) ? user.identities : [];
    const providers = new Set([user.app_metadata?.provider, ...(Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : []),
      ...identities.map(i => i.provider)]);
    const microsoftLinked = providers.has('azure') || providers.has('microsoft');
    const googleLinked = providers.has('google');
    const identity = identities.find(i => i.provider === 'google');
    const subject = identity?.identity_data?.sub || identity?.id;
    const localGrant = grant.read(cookies[grant.name], request.headers.host, subject);
    const receiptKey = require('./_lib/keys')('DELETION_RECEIPT');

    await require('./_lib/ai-lifecycle').cleanup(env,user.id);
    await cleanupUserExportFiles(env, user.id);

    const delRes = await fetch(new URL(`/auth/v1/admin/users/${encodeURIComponent(user.id)}`, env.url), {
      redirect: 'error',
      method: 'DELETE',
      headers: {
        apikey: env.serviceKey,
        Authorization: 'Bearer ' + env.serviceKey
      },
      signal: AbortSignal.timeout(10000)
    });
    if (!delRes.ok) throw new Error('User deletion failed');

    // Auth 删除会级联清除原身份、会话、协议及 AI 同意。第三方异常不得把成功注销显示为失败。
    const deletedAt = new Date().toISOString();
    const googleRevoke = await erasure.attempt(googleLinked, localGrant);
    let main = null;
    if (request.headers.host === 'privacy.gpaway.cn' && typeof subject === 'string' && subject) {
      try { main = erasure.prepareMain(subject, now, googleRevoke.status === 'revoked'); } catch {}
    }

    await supabaseRest(env, '/rest/v1/gpaway_deletion_audit', {
      method: 'POST',
      body: {
        deleted_at: deletedAt,
        google_linked: googleLinked,
        google_revoke_status: googleRevoke.status,
        google_revoke_detail: googleRevoke.detail + (main && googleRevoke.status !== 'revoked' ? ' 已安排主站核对。' : '')
      }
    }).catch(() => {});

    // 注销确认后由主域验证加密回执，清理该账号跨子域的缓存。
    const receipt=require('./_lib/ticket').issueSso(user.id,receiptKey,Date.now(),604800000);
    response.setHeader('Set-Cookie', [
      '__Secure-gpaway-deleted='+receipt+'; Path=/; Domain=gpaway.cn; HttpOnly; Secure; SameSite=Strict; Max-Age=604800',
      'gpaway_cleanup=1; Path=/; Domain=gpaway.cn; Secure; SameSite=Strict; Max-Age=604800',
      '__Host-gpaway-privacy=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
      ...require('./_lib/browser-session').clearRemembered(),
      'gpaway_sso=; Path=/; Domain=gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      ...(localGrant ? [grant.cookie('')] : []),
      ...(main ? [main.cookie] : []),
      '__Host-gpaway=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
      'gpaway_google_at=; Path=/; Domain=.gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      'gpaway_at=; Path=/; Domain=.gpaway.cn; Secure; SameSite=Lax; Max-Age=0'
    ]);

    const lang = require('./_lib/mail-locale').requestLang(request);
    const googleStatus = main && googleRevoke.status !== 'revoked' ? 'pending_main' : googleRevoke.status;
    const googleRevokeNote = require('./_lib/mail-copy').deletionNotice({ googleLinked, googleStatus, microsoftLinked }, lang);

    // 验证码已原子核销，删除确认信不再按旧用户 ID 新建邮件跟踪记录。
    const confirmation = inline ? null : await sendAutomatedEmail(env, {
      lang, eventType: 'account_deleted',
      to: user.email,
      variables: {
        email: user.email,
        deleted_at: formatBeijingTime(deletedAt),
        google_revoke_note: googleRevokeNote,
        deletion: { googleLinked, googleStatus, microsoftLinked }
      }
    }).catch(() => null);

    return response.json({
      ok: true,
      confirmationSent: confirmation?.sent === true,
      deletedAt,
      googleLinked,
      googleRevoke,
      microsoftLinked,
      mainRequest: main?.id || null
    });
  } catch {
    return response.status(503).json({ error: '账号删除过程中出现异常，请稍后重试。' });
  }
};
