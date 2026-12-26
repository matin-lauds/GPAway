const getAuthenticatedUser=require('./_lib/portal-user');
/**
 * 账号永久删除接口（POST /api/delete-account）
 * 采用 6 位邮箱验证码 + 主动二次确认机制，删除前清理导出存储文件并尝试撤销 Google OAuth 授权，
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

/**
 * 若账号绑定了 Google 登录且当前会话持有短期 OAuth 令牌，则调用 Google 官方接口撤销授权。
 * @param {boolean} googleLinked 是否绑定 Google
 * @param {Record<string, string>} cookies 解析后的请求 Cookie
 * @returns {Promise<{status: string, detail: string}>} 撤销结果与说明
 */
const grant = require('./_lib/google-grant');
// 尝试撤销Google授权。
async function attemptGoogleRevocation(googleLinked, cookies, host, subject) {
  if (!googleLinked) {
    return { status: 'not_applicable', detail: '账号未绑定 Google 登录。' };
  }
  const googleAccessToken = grant.read(cookies[grant.name],host,subject);
  if (!googleAccessToken) {
    return {
      status: 'not_held_or_expired',
      detail: 'GPAway 不长期存储 Google OAuth 令牌，当前会话无可用的 Google 令牌，请前往 Google 账号第三方应用授权页面手动移除。'
    };
  }
  try {
    const res = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: googleAccessToken }),
      signal: AbortSignal.timeout(10000)
    });
    if (res.ok) {
      return { status: 'revoked', detail: '已通过 Google 官方 Token Revocation 接口成功撤销授权。' };
    }
    const text = await res.text().catch(() => '');
    return {
      status: 'failed',
      detail: `Google 撤销接口返回状态 ${res.status}${text ? '（令牌可能已过期）' : ''}，建议前往 Google 账号设置手动确认移除。`
    };
  } catch {
    return {
      status: 'failed',
      detail: '连接 Google 撤销接口超时或失败，请前往 Google 账号第三方应用授权页面手动移除。'
    };
  }
}

/**
 * 删除用户在 Supabase Storage（gpaway-exports 桶）中残留的所有历史导出文件。
 * @param {object} env Supabase 环境配置
 * @param {string} userId 用户 UUID
 */
async function cleanupUserExportFiles(env, userId) {
  for (;;) {
    const listRes = await fetch(new URL(`/storage/v1/object/list/${BUCKET}`, env.url), {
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
  if (!secret || !require('./_lib/email').mailConfigured()) return response.status(503).json({ error: '账号删除服务暂不可用。' });

  const authResult = await getAuthenticatedUser(request);
  if (authResult.error) return response.status(authResult.status).json({ error: authResult.error });
  const { user, env } = authResult;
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

      await sendRawTransactionalEmail({
        to: user.email,
        subject: '确认删除账号',
        html: renderDeleteAccountCodeEmail(user.email, token),
        ...require('./_lib/mail-copy').localized('DeleteAccountCode', require('./_lib/mail-locale').requestLang(request), {email:user.email, code:token})
      });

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
      `/rest/v1/gpaway_deletion_codes?user_id=eq.${encodeURIComponent(user.id)}&limit=1`
    );
    const challenge = codeRes.ok ? (await codeRes.json())?.[0] : null;
    if (!challenge || challenge.consumed || challenge.attempts >= 5 ||
        !(Date.parse(challenge.issued_at)>now-300000 && Date.parse(challenge.issued_at)<=now+5000)) {
      return response.status(400).json({ error: '验证码无效或已过期，请重新发送。' });
    }

    const submittedDigest = hashDeleteCode(secret, user.id, user.email, code.trim());
    if (submittedDigest !== challenge.digest) {
      const checked = await supabaseRest(env, `/rest/v1/gpaway_deletion_codes?user_id=eq.${encodeURIComponent(user.id)}&consumed=eq.false&attempts=eq.${challenge.attempts}&issued_at=eq.${encodeURIComponent(challenge.issued_at)}`, {
      method:"PATCH", headers:{Prefer:"return=representation"},body:{ attempts: challenge.attempts+1 }
    })
    if(!checked.ok || !(await checked.json()).length) throw Error("Code already used or changed")
      return response.status(400).json({ error: '验证码不正确，请重新输入。' });
    }

    const checked = await supabaseRest(env, `/rest/v1/gpaway_deletion_codes?user_id=eq.${encodeURIComponent(user.id)}&consumed=eq.false&attempts=eq.${challenge.attempts}&issued_at=eq.${encodeURIComponent(challenge.issued_at)}`, {
      method:"PATCH", headers:{Prefer:"return=representation"},body:{ consumed: true }
    })
    if(!checked.ok || !(await checked.json()).length) throw Error("Code already used or changed")

    const googleLinked = Boolean(user.identities?.some(i => i.provider === 'google'));
    const identity = user.identities?.find(i=>i.provider==='google');
    const googleRevoke = await attemptGoogleRevocation(googleLinked, cookies, request.headers.host, identity?.identity_data?.sub || identity?.id);

    await require('./_lib/ai-lifecycle').cleanup(env,user.id);
    await cleanupUserExportFiles(env, user.id);

    const delRes = await fetch(new URL(`/auth/v1/admin/users/${encodeURIComponent(user.id)}`, env.url), {
      method: 'DELETE',
      headers: {
        apikey: env.serviceKey,
        Authorization: 'Bearer ' + env.serviceKey
      },
      signal: AbortSignal.timeout(10000)
    });
    if (!delRes.ok) throw new Error('User deletion failed');

    const deletedAt = new Date().toISOString();

    await supabaseRest(env, '/rest/v1/gpaway_deletion_audit', {
      method: 'POST',
      body: {
        deleted_at: deletedAt,
        google_linked: googleLinked,
        google_revoke_status: googleRevoke.status,
        google_revoke_detail: googleRevoke.detail
      }
    }).catch(() => {});

    // 注销确认后由主域验证加密回执，清理该账号跨子域的缓存。
    const receipt=require('./_lib/ticket').issueSso(user.id,require('./_lib/keys')('DELETION_RECEIPT'),Date.now(),604800000);
    response.setHeader('Set-Cookie', [
      '__Secure-gpaway-deleted='+receipt+'; Path=/; Domain=gpaway.cn; HttpOnly; Secure; SameSite=Strict; Max-Age=604800',
      'gpaway_cleanup=1; Path=/; Domain=gpaway.cn; Secure; SameSite=Strict; Max-Age=604800',
      '__Host-gpaway-privacy=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
      'gpaway_sso=; Path=/; Domain=gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      grant.cookie(''),
      '__Host-gpaway=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
      'gpaway_google_at=; Path=/; Domain=.gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      'gpaway_at=; Path=/; Domain=.gpaway.cn; Secure; SameSite=Lax; Max-Age=0'
    ]);

    let googleRevokeNote = '您的账号未绑定 Google 登录。';
    if (googleLinked) {
      googleRevokeNote = googleRevoke.status === 'revoked'
        ? '我们已通过 Google 官方接口自动撤销 GPAway 的 Google OAuth 授权。您也可随时访问 https://myaccount.google.com/connections 确认。'
        : '由于 GPAway 不长期保存 Google OAuth 令牌，未能自动撤销 Google 第三方应用授权（仅退出 GPAway 不等同于撤销 Google 授权）。请前往 Google 账号第三方应用管理页面手动移除 GPAway：https://myaccount.google.com/connections';
    }

    await sendAutomatedEmail(env, {
        lang: require('./_lib/mail-locale').requestLang(request),
      eventKey: `account_deleted:${user.id}`,
      eventType: 'account_deleted',
      to: user.email,
      variables: {
        email: user.email,
        deleted_at: formatBeijingTime(deletedAt),
        google_revoke_note: googleRevokeNote
      }
    }).catch(() => {});

    return response.json({
      ok: true,
      deletedAt,
      googleLinked,
      googleRevoke
    });
  } catch {
    return response.status(503).json({ error: '账号删除过程中出现异常，请稍后重试。' });
  }
};