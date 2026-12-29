const { randomUUID } = require('node:crypto');
const { applyCors, getSupabaseEnv, supabaseRest, formatBeijingTime, getClientIp } = require('./_lib/supabase');
const {
  escapeHtml,
  FROM_SUPPORT,
  FROM_PRIVACY,
  wrapEmailLayout,
  sendAutomatedEmail,
  signAppealToken
} = require('./_lib/email');
const {
  getAdminSession,
  checkBruteForce,
} = require('./_lib/admin-auth');

const UUID_RE = require('./_lib/uuid');
const INBOX_MAILBOXES = ['support@gpaway.cn', 'privacy@gpaway.cn'];
const SERIF_FONT = "'Times New Roman', Times, 'Songti SC', SimSun, STSong, 'Noto Serif SC', serif";
const INBOX_CACHE_TTL_MS = 30_000;
let resendInboxCache = { at: 0, items: null };

// 使收件箱缓存失效。
function invalidateResendInboxCache() {
  resendInboxCache = { at: 0, items: null };
}

// 获取管理员动态验证器列表。
function getAdminTotpEntries(admin) {
  const rawList = Array.isArray(admin?.totp_secrets) ? admin.totp_secrets : [];
  const entries = rawList
    .filter(e => e && typeof e.secret === 'string' && e.secret)
    .map(e => ({
      id: e.id || randomUUID(),
      secret: e.secret,
      last_step: e.last_step ?? null,
      created_at: e.created_at || admin?.created_at || new Date().toISOString()
    }));
  if (admin?.totp_secret && !entries.some(e => e.secret === admin.totp_secret)) {
    entries.unshift({
      id: 'primary',
      secret: admin.totp_secret,
      last_step: admin.totp_last_step ?? null,
      created_at: admin.created_at || new Date().toISOString()
    });
  }
  return entries;
}

// 识别设备和浏览器。
function parseUserAgent(rawUa) {
  const ua = String(rawUa || '').trim();
  if (!ua) return { device: '未记录', browser: '未记录' };

  let device = '桌面设备';
  if (/iPhone/i.test(ua)) {
    const m = ua.match(/OS\s+(\d+)[._](\d+)/i);
    device = m ? `iPhone (iOS ${m[1]}.${m[2]})` : 'iPhone (iOS)';
  } else if (/iPad/i.test(ua)) {
    const m = ua.match(/OS\s+(\d+)[._](\d+)/i);
    device = m ? `iPad (iPadOS ${m[1]}.${m[2]})` : 'iPad (iPadOS)';
  } else if (/Android/i.test(ua)) {
    const ver = ua.match(/Android\s+([\d.]+)/i)?.[1];
    const modelMatch = ua.match(/;\s*([^;)]+?)\s+Build\//i);
    const model = modelMatch ? modelMatch[1].trim() : '';
    const isTablet = !/Mobile/i.test(ua);
    const base = model || (isTablet ? 'Android 平板' : 'Android 手机');
    device = ver ? `${base} (Android ${ver})` : base;
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    const m = ua.match(/Mac OS X\s+(\d+)[._](\d+)/i);
    device = m ? `Mac (macOS ${m[1]}.${m[2]})` : 'Mac (macOS)';
  } else if (/Windows NT 10\.0/i.test(ua)) {
    device = 'Windows 10/11 PC';
  } else if (/Windows NT 6\.3/i.test(ua)) {
    device = 'Windows 8.1 PC';
  } else if (/Windows NT 6\.1/i.test(ua)) {
    device = 'Windows 7 PC';
  } else if (/Windows/i.test(ua)) {
    device = 'Windows PC';
  } else if (/CrOS/i.test(ua)) {
    device = 'Chromebook';
  } else if (/Linux/i.test(ua)) {
    device = 'Linux 桌面';
  }

  let browser = '未知浏览器';
  // 提取版本号。
  const verOf = (re) => {
    const m = ua.match(re);
    return m ? m[1].split('.')[0] : '';
  };
  if (/MicroMessenger/i.test(ua)) {
    const v = verOf(/MicroMessenger\/([\d.]+)/i);
    browser = v ? `微信内置浏览器 ${v}` : '微信内置浏览器';
  } else if (/QQBrowser|MQQBrowser/i.test(ua)) {
    browser = 'QQ 浏览器';
  } else if (/Quark/i.test(ua)) {
    browser = '夸克浏览器';
  } else if (/UCBrowser/i.test(ua)) {
    browser = 'UC 浏览器';
  } else if (/EdgA?|EdgiOS/i.test(ua)) {
    const v = verOf(/Edg(?:A|iOS)?\/([\d.]+)/i);
    browser = v ? `Microsoft Edge ${v}` : 'Microsoft Edge';
  } else if (/OPR|Opera/i.test(ua)) {
    const v = verOf(/(?:OPR|Opera)\/([\d.]+)/i);
    browser = v ? `Opera ${v}` : 'Opera';
  } else if (/Firefox|FxiOS/i.test(ua)) {
    const v = verOf(/(?:Firefox|FxiOS)\/([\d.]+)/i);
    browser = v ? `Firefox ${v}` : 'Firefox';
  } else if (/CriOS/i.test(ua)) {
    const v = verOf(/CriOS\/([\d.]+)/i);
    browser = v ? `Google Chrome ${v}` : 'Google Chrome';
  } else if (/Chrome/i.test(ua) && !/Chromium/i.test(ua)) {
    const v = verOf(/Chrome\/([\d.]+)/i);
    browser = v ? `Google Chrome ${v}` : 'Google Chrome';
  } else if (/Safari/i.test(ua)) {
    const v = verOf(/Version\/([\d.]+)/i);
    browser = v ? `Safari ${v}` : 'Safari';
  }

  return { device, browser };
}

// 获取收件接口凭据。
function getResendInboxKey() {
  return process.env.GPAWAY_RESEND_INBOX_API_KEY || process.env.GPAWAY_RESEND_API_KEY || '';
}

// 提取邮件地址。
function extractEmailAddress(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/<([^>]+)>/);
  return (m ? m[1] : s).trim().toLowerCase();
}

// 判断目标邮箱。
function detectTargetMailbox(emailObj) {
  const recipients = [
    ...(Array.isArray(emailObj?.to) ? emailObj.to : (emailObj?.to ? [emailObj.to] : [])),
    ...(Array.isArray(emailObj?.cc) ? emailObj.cc : (emailObj?.cc ? [emailObj.cc] : []))
  ].map(extractEmailAddress);
  for (const box of INBOX_MAILBOXES) {
    if (recipients.includes(box)) return box;
  }
  return null;
}

// 生成回复邮件正文。
function renderInboxReplyHtml(title, replyText, mailbox) {
  const paragraphs = String(replyText || '')
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map(p => p.trim())
    .filter(Boolean);

  const bodyRowsHtml = paragraphs
    .map((p, idx) => {
      const padBottom = idx === paragraphs.length - 1 ? 0 : 18;
      const htmlLines = escapeHtml(p).replace(/\n/g, '<br>');
      return `<tr><td align="left" style="padding:0 0 ${padBottom}px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32; word-break:break-word;">${htmlLines}</td></tr>`;
    })
    .join('\n');

  const html = wrapEmailLayout(title, bodyRowsHtml, {
    preheader: paragraphs[0] ? paragraphs[0].slice(0, 90) : title
  });

  return html.replace(
    '此邮件由系统自动发送（no-reply@gpaway.cn），请勿直接回复。',
    `如需进一步沟通，请直接回复此邮件（${escapeHtml(mailbox)}）。`
  );
}

// 获取收件列表。
async function fetchResendReceivedList(force = false) {
  if (!force && resendInboxCache.items && Date.now() - resendInboxCache.at < INBOX_CACHE_TTL_MS) {
    return resendInboxCache.items;
  }
  const mailKey = getResendInboxKey();
  if (!mailKey) return [];
  const res = await fetch('https://api.resend.com/emails/receiving?limit=100', {
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + mailKey },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) return resendInboxCache.items || [];
  const payload = await res.json().catch(() => ({}));
  const list = Array.isArray(payload?.data) ? payload.data : [];
  const parsed = list
    .map(item => {
      const mailbox = detectTargetMailbox(item);
      if (!mailbox) return null;
      return {
        id: item.id,
        mailbox,
        from: item.from || '',
        fromEmail: extractEmailAddress(item.from),
        to: Array.isArray(item.to) ? item.to : [],
        subject: item.subject || '（无主题）',
        messageId: item.message_id || null,
        createdAt: item.created_at || null,
        createdAtFormatted: item.created_at ? formatBeijingTime(item.created_at) : '—'
      };
    })
    .filter(Boolean);
  resendInboxCache = { at: Date.now(), items: parsed };
  return parsed;
}

// 补全收件箱展示信息。
async function loadDecoratedInbox(env, page, force = false) {
  const [inboxList, repliesRes, hiddenInboxRes] = await Promise.all([
    fetchResendReceivedList(force).catch(() => []),
    supabaseRest(env, '/rest/v1/gpaway_inbox_replies?select=received_email_id,created_at&order=created_at.desc&limit=500'),
    supabaseRest(env, '/rest/v1/gpaway_hidden_inbox_emails?select=received_email_id&limit=1000')
  ]);
  const allReplies = repliesRes.ok ? await repliesRes.json() : [];
  const hiddenRows = hiddenInboxRes.ok ? await hiddenInboxRes.json() : [];
  const hiddenIds = new Set(hiddenRows.map(r => r.received_email_id));
  const replyCountByEmail = new Map();
  for (const r of allReplies) {
    replyCountByEmail.set(r.received_email_id, (replyCountByEmail.get(r.received_email_id) || 0) + 1);
  }
  const all = inboxList
    .filter(m => !hiddenIds.has(m.id))
    .map(m => ({
      ...m,
      replyCount: replyCountByEmail.get(m.id) || 0,
      replied: (replyCountByEmail.get(m.id) || 0) > 0
    }));
  return {
    items: all.slice(page * 25, page * 25 + 25),
    total: all.length,
    unrepliedCount: all.filter(m => !m.replied).length,
    hasMore: all.length > (page + 1) * 25
  };
}

// 格式化服务商名称。
function formatProviderLabel(user) {
  const providers = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
  const primary = user.app_metadata?.provider || '';
  const all = new Set([...providers, primary].filter(Boolean));
  if (all.has('google') && all.has('email')) return '邮箱 + Google';
  if (all.has('google')) return 'Google 登录';
  if (all.has('apple')) return 'Apple 登录';
  if (all.has('azure')) return 'Microsoft 登录';
  return '邮箱注册';
}

// 格式化日志中的登录方式。
function formatLogProvider(p) {
  if (p === 'google') return 'Google 登录';
  if (p === 'apple') return 'Apple 登录';
  if (p === 'microsoft') return 'Microsoft 登录';
  if (p === 'passkey') return '通行密钥登录';
  return '邮箱登录';
}

// 格式化暂停原因。
function formatSuspensionReasonLabel(raw) {
  const s = String(raw || '');
  if (s === 'ai_input_risk') return '学业助手消息单独复核仍触发内容安全拦截';
  if (s === 'ai_attachment_risk') return '学业助手消息和附件单独复核仍触发内容安全拦截';
  if (s === 'ai_image_risk') return '学业助手上传图片触发图片安全拦截';
  if (s === 'repeat_major_change') return '1个月内频繁更换专业三次（自动）';
  if (s.startsWith('manual_admin:')) {
    const detail = s.slice('manual_admin:'.length).trim();
    return detail ? `管理员暂停：${detail}` : '管理员暂停';
  }
  if (s === 'manual_admin') return '管理员暂停';
  return s || '违规暂停';
}

// 分页查询认证用户。
async function listAuthPage(env, page) {
  const res = await fetch(new URL('/auth/v1/admin/users?page=' + (page + 1) + '&per_page=25', env.url), {
    redirect: 'error',
    headers: { apikey: env.serviceKey, Authorization: 'Bearer ' + env.serviceKey },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw Error('Account list unavailable');
  const data = await res.json();
  const rows = Array.isArray(data) ? data : data.users;
  return { more: rows.length === 25, users: rows.filter(u => u?.id && !u.deleted_at && (u.email_confirmed_at || u.last_sign_in_at)) };
}

// 查询首个管理员。
async function getPrimaryAdmin(env) {
  const res = await supabaseRest(env, '/rest/v1/gpaway_admins?order=created_at.asc&limit=1');
  if (!res.ok) throw Error('Administrator lookup failed');
  const rows = await res.json();
  if (!Array.isArray(rows) || (rows[0]?.totp_enabled && !getAdminTotpEntries(rows[0]).length)) throw Error('Invalid administrator configuration');
  return rows[0] || null;
}

// 分派后台管理请求。
module.exports = async function adminHandler(request, response) {
  if (request.headers.host !== 'admin.gpaway.cn' ||
      ((request.method !== 'GET' || request.headers.origin) && request.headers.origin !== 'https://admin.gpaway.cn')) {
    return response.status(403).json({ error: '来源无效' });
  }
  applyCors(request, response, 'GET, POST, OPTIONS');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST, OPTIONS');
    return response.status(405).end();
  }

  const env = getSupabaseEnv();
  if (!env) return response.status(503).json({ error: '管理员服务配置未就绪。' });

  const action = request.query?.action || request.body?.action || '';
  const clientIp = getClientIp(request);

  try {
    const PUBLIC_SECURITY_ACTIONS = [
      'auth-status', 'passkey-auth-options', 'passkey-auth-verify', 'login-totp-step2',
      'recovery-verify-code', 'recovery-passkey-options', 'recovery-passkey-verify',
      'recovery-totp-init', 'recovery-complete'
    ];
    if (PUBLIC_SECURITY_ACTIONS.includes(action)) {
      return require('./_lib/admin-security').handleAdminSecurity(request, response, env, {
        action, clientIp, session: null, getPrimaryAdmin, getAdminTotpEntries
      });
    }

    if (['request-setup-code', 'init-totp', 'confirm-totp', 'login-totp', 'security-status', 'passkey-register-options', 'passkey-register-verify', 'reset-totp-init', 'reset-totp-confirm'].includes(action)) {
      return response.status(403).json({
        error: action === 'login-totp'
          ? '请使用通行密钥和动态验证码登录。'
          : '已锁定，请使用离线恢复码重置。'
      });
    }

    if (request.method === 'POST' && action === 'logout') {
      const session = await getAdminSession(env, request);
      if (session) {
        await supabaseRest(env, `/rest/v1/gpaway_admin_sessions?token_hash=eq.${encodeURIComponent(session.tokenHash)}`, {
          method: 'DELETE'
        }).catch(() => {});
      }
      response.setHeader('Set-Cookie', [
        'gpaway_admin_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
        require('./_lib/admin-security').clearStageCookieHeader(),
        require('./_lib/admin-security').clearPkAddStageCookieHeader()
      ]);
      return response.json({ ok: true });
    }

    const session = await getAdminSession(env, request);
    if (!session) {
      return response.status(401).json({ error: '请先使用通行密钥和动态验证码登录。' });
    }

    if (request.method==='POST' || ['user-detail','inbox-detail','course-feedback-list'].includes(action))
      await require('./_lib/access-controls').auditAdmin(env,session.admin_id,action,request.method==='POST'?request.body:request.query);

    if (typeof action==='string' && action.startsWith('campaign-'))
      return require('./_lib/admin-campaigns').handle(request,response,env,session,action);

    if (['course-feedback-list','course-feedback-review','course-feedback-mail','course-catalog','course-catalog-save','course-catalog-history'].includes(action))
      return require('./_lib/admin-courses').handle(request,response,env,session,action);

    if (['admin-passkeys-list', 'admin-passkey-add-auth-options', 'admin-passkey-add-auth-verify', 'admin-passkey-add-totp-verify', 'admin-passkey-add-complete'].includes(action)) {
      return require('./_lib/admin-security').handleAdminPasskeyEnrollment(request, response, env, {
        action, clientIp, session, getAdminTotpEntries
      });
    }

    if (request.method === 'GET' && action === 'me') {
      return response.json({ ok: true, admin: { username: session.username } });
    }

    if (request.method === 'GET' && action === 'cost-dashboard') {
      const metrics = await require('./_lib/admin-metrics').getAdminCostDashboard(env, {
        force: request.query?.refresh === '1'
      });
      return response.json(metrics);
    }

    if (action === 'ai-quality') return require('./_lib/ai-quality').admin(request, response, env);

    if (['ai-overview', 'ai-recent-logs', 'ai-user-detail', 'ai-set-quota', 'ai-token-limits', 'ai-reset-all',
         'ai-models-list', 'ai-models-refresh', 'ai-model-save', 'ai-model-test', 'ai-model-toggle', 'ai-model-delete', 'ai-provider-settings'].includes(action)) {
      return require('./_lib/admin-ai').handleAdminAi(request, response, env, session, action);
    }

    if (action && action.startsWith('ai-db-')) {
      return require('./_lib/admin-ai-db').handleAdminAiDb(request, response, env, session, action);
    }

    if (['members-overview', 'members-set-plan'].includes(action)) {
      return require('./_lib/admin-members').handleAdminMembers(request, response, env, session, action);
    }

    if (request.method === 'GET' && action === 'inbox-list') {
      const page = Math.max(0, parseInt(request.query.page, 10) || 0);
      const force = request.query.refresh === '1';
      const data = await loadDecoratedInbox(env, page, force);
      return response.json({ ok: true, page, inbox: data.items, total: data.total, unrepliedCount: data.unrepliedCount, hasMore: data.hasMore });
    }

    if (request.method === 'GET' && action === 'inbox-detail') {
      const emailId = String(request.query?.emailId || '').trim();
      if (!emailId || !/^[a-zA-Z0-9_-]{8,100}$/.test(emailId)) {
        return response.status(400).json({ error: '无效的邮件编号。' });
      }
      const mailKey = getResendInboxKey();
      if (!mailKey) return response.status(503).json({ error: '邮件服务未配置。' });

      const [emailRes, repliesRes] = await Promise.all([
        fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
          redirect: 'error',
          headers: { Authorization: 'Bearer ' + mailKey },
          signal: AbortSignal.timeout(10000)
        }),
        supabaseRest(
          env,
          `/rest/v1/gpaway_inbox_replies?received_email_id=eq.${encodeURIComponent(emailId)}&order=created_at.asc&limit=50`
        )
      ]);
      if (!emailRes.ok) return response.status(404).json({ error: '未找到该封邮件。' });
      const email = await emailRes.json();
      const mailbox = detectTargetMailbox(email);
      if (!mailbox) return response.status(404).json({ error: '该邮件不属于 support 或 privacy 收件箱。' });

      const replies = repliesRes.ok ? await repliesRes.json() : [];
      const replyToList = Array.isArray(email.reply_to) ? email.reply_to : (email.reply_to ? [email.reply_to] : []);
      const replyTarget = extractEmailAddress(replyToList[0] || email.from);

      return response.json({
        ok: true,
        email: {
          id: email.id,
          mailbox,
          from: email.from || '',
          fromEmail: replyTarget,
          to: Array.isArray(email.to) ? email.to : [],
          subject: email.subject || '（无主题）',
          messageId: email.message_id || null,
          text: email.text || '',
          html: email.html || '',
          createdAtFormatted: email.created_at ? formatBeijingTime(email.created_at) : '—',
          replies: replies.map(r => ({
            id: r.id,
            mailbox: r.mailbox,
            recipientEmail: r.recipient_email,
            subject: r.subject,
            bodyText: r.body_text,
            repliedBy: r.replied_by,
            createdAtFormatted: formatBeijingTime(r.created_at)
          }))
        }
      });
    }

    if (request.method === 'POST' && action === 'delete-inbox-reply') {
      const { replyId } = request.body || {};
      if (typeof replyId !== 'string' || !UUID_RE.test(replyId)) {
        return response.status(400).json({ error: '无效的回复记录编号。' });
      }
      const delRes = await supabaseRest(env, `/rest/v1/gpaway_inbox_replies?id=eq.${encodeURIComponent(replyId)}`, {
        method: 'DELETE'
      });
      if (!delRes.ok) throw new Error('Delete inbox reply failed');
      invalidateResendInboxCache();
      return response.json({ ok: true });
    }

    if (request.method === 'POST' && action === 'delete-inbox-email') {
      const { emailId } = request.body || {};
      const cleanId = typeof emailId === 'string' ? emailId.trim() : '';
      if (!cleanId || !/^[a-zA-Z0-9_-]{8,100}$/.test(cleanId)) {
        return response.status(400).json({ error: '无效的邮件编号。' });
      }
      await supabaseRest(env, `/rest/v1/gpaway_inbox_replies?received_email_id=eq.${encodeURIComponent(cleanId)}`, {
        method: 'DELETE'
      }).catch(() => {});
      const hideRes = await supabaseRest(env, '/rest/v1/gpaway_hidden_inbox_emails', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: {
          received_email_id: cleanId,
          deleted_by: session.username,
          deleted_at: new Date().toISOString()
        }
      });
      if (!hideRes.ok) throw new Error('Hide inbox email failed');
      invalidateResendInboxCache();
      return response.json({ ok: true });
    }

    if (request.method === 'POST' && action === 'inbox-reply') {
      const { emailId, subject, templateTitle, bodyText } = request.body || {};
      const cleanId = typeof emailId === 'string' ? emailId.trim() : '';
      if (!cleanId || !/^[a-zA-Z0-9_-]{8,100}$/.test(cleanId)) {
        return response.status(400).json({ error: '无效的邮件编号。' });
      }
      const cleanTitle = typeof templateTitle === 'string' ? templateTitle.trim().slice(0, 120) : '';
      if (!cleanTitle) {
        return response.status(400).json({ error: '请填写邮件正文大标题。' });
      }
      const cleanBody = typeof bodyText === 'string' ? bodyText.trim() : '';
      if (!cleanBody || cleanBody.length > 10000) {
        return response.status(400).json({ error: '请填写回复正文内容（不超过 10000 字）。' });
      }

      const inboxKey = getResendInboxKey();
      const sendKey = process.env.GPAWAY_RESEND_API_KEY || inboxKey;
      if (!inboxKey || !sendKey) return response.status(503).json({ error: '邮件服务未配置。' });

      const emailRes = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(cleanId)}`, {
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + inboxKey },
        signal: AbortSignal.timeout(10000)
      });
      if (!emailRes.ok) return response.status(404).json({ error: '原邮件不存在或无法读取。' });
      const orig = await emailRes.json();
      const mailbox = detectTargetMailbox(orig);
      if (!mailbox) return response.status(400).json({ error: '仅支持回复发送至 support@gpaway.cn 或 privacy@gpaway.cn 的邮件。' });

      const recipientEmail = extractEmailAddress(orig.from);
      const limit = await checkBruteForce(env, 'reply:' + session.admin_id);
      if (limit.blocked) return response.status(429).json({ error: '请稍后再试' });
      if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipientEmail)) {
        return response.status(400).json({ error: '无法识别原发件人邮箱地址。' });
      }

      const origSubject = String(orig.subject || '您的来信').trim();
      const defaultSubject = /^re:/i.test(origSubject) ? origSubject : `Re: ${origSubject}`;
      const finalSubject = (typeof subject === 'string' && subject.trim()) ? subject.trim().slice(0, 200) : defaultSubject;
      const fromAddress = mailbox === 'privacy@gpaway.cn' ? FROM_PRIVACY : FROM_SUPPORT;
      const html = renderInboxReplyHtml(cleanTitle, cleanBody, mailbox);

      const sendRes = await fetch('https://api.resend.com/emails', {
        redirect: 'error',
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + sendKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [recipientEmail],
          reply_to: mailbox,
          subject: finalSubject,
          html,
          ...(orig.message_id ? { headers: { 'In-Reply-To': orig.message_id, References: orig.message_id } } : {})
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!sendRes.ok) {
        return response.status(502).json({ error: '回复邮件发送失败，请稍后重试。' });
      }
      const sentData = await sendRes.json().catch(() => ({}));

      await supabaseRest(env, '/rest/v1/gpaway_inbox_replies', {
        method: 'POST',
        body: {
          received_email_id: cleanId,
          mailbox,
          recipient_email: recipientEmail,
          subject: `${cleanTitle}（主题：${finalSubject}）`,
          body_text: cleanBody,
          replied_by: session.username,
          resend_email_id: sentData?.id || null
        }
      }).catch(() => {});

      invalidateResendInboxCache();
      return response.json({ ok: true, id: sentData?.id || null });
    }

    if (request.method === 'GET' && action === 'user-detail') {
      const userId = request.query?.userId;
      if (typeof userId !== 'string' || !UUID_RE.test(userId)) {
        return response.status(400).json({ error: '无效的用户 ID。' });
      }
      const nowIso = encodeURIComponent(new Date().toISOString());
      const [userRes, suspRes, logsRes, subRes] = await Promise.all([
        fetch(new URL(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, env.url), {
          redirect: 'error',
          headers: { apikey: env.serviceKey, Authorization: 'Bearer ' + env.serviceKey },
          signal: AbortSignal.timeout(8000)
        }),
        supabaseRest(
          env,
          `/rest/v1/gpaway_account_suspensions?user_id=eq.${encodeURIComponent(userId)}&released_at=is.null&order=suspended_at.desc&limit=1`
        ),
        supabaseRest(
          env,
          `/rest/v1/gpaway_login_logs?select=id,event_type,provider,ip_address,location,user_agent,created_at&user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=15`
        ),
        supabaseRest(
          env,
          `/rest/v1/gpaway_subscriptions?select=tier,expires_at&user_id=eq.${encodeURIComponent(userId)}&expires_at=gt.${nowIso}&limit=1`
        )
      ]);
      if (!userRes.ok) return response.status(404).json({ error: '未找到该用户账号。' });
      const u = await userRes.json();
      const susp = suspRes.ok ? (await suspRes.json())?.[0] || null : null;
      const logs = logsRes.ok ? await logsRes.json() : [];
      const subRow = subRes.ok ? (await subRes.json())?.[0] || null : null;
      const tier = subRow && ['plus', 'pro'].includes(subRow.tier) ? subRow.tier : 'free';

      const resolvedMap = new Map();
      const enrichedLogs = logs.map(l => {
        const parsedUa = parseUserAgent(l.user_agent);
        const ipClean = String(l.ip_address || '').trim();
        const location = l.location || resolvedMap.get(ipClean) || (ipClean ? '未知归属地' : '未记录');
        return {
          id: l.id,
          eventType: l.event_type === 'register' ? '注册并登录' : '账号登录',
          provider: formatLogProvider(l.provider),
          ipAddress: ipClean || '未知 IP',
          location,
          device: parsedUa.device,
          browser: parsedUa.browser,
          userAgent: l.user_agent || '',
          createdAtFormatted: formatBeijingTime(l.created_at)
        };
      });

      const regLog = [...enrichedLogs].reverse().find(l => l.eventType === '注册并登录') || enrichedLogs[enrichedLogs.length - 1] || null;

      return response.json({
        ok: true,
        user: {
          id: u.id,
          email: u.email || '（无邮箱）',
          tier,
          tierExpiresAtFormatted: subRow?.expires_at
            ? (Date.parse(subRow.expires_at) >= Date.parse('2090-01-01T00:00:00Z') ? '永久有效' : formatBeijingTime(subRow.expires_at))
            : null,
          provider: formatProviderLabel(u),
          createdAtFormatted: u.created_at ? formatBeijingTime(u.created_at) : '—',
          lastSignInFormatted: u.last_sign_in_at ? formatBeijingTime(u.last_sign_in_at) : '尚未登录',
          registerIp: regLog?.ipAddress || '未记录',
          registerLocation: regLog?.location || '未记录',
          registerDevice: regLog?.device || '未记录',
          registerBrowser: regLog?.browser || '未记录',
          suspended: Boolean(susp),
          suspensionId: susp?.id || null,
          suspensionReasonLabel: susp ? formatSuspensionReasonLabel(susp.reason) : null,
          suspendedAtFormatted: susp?.suspended_at ? formatBeijingTime(susp.suspended_at) : null,
          loginLogs: enrichedLogs
        }
      });
    }

    if (request.method === 'GET' && action === 'dashboard') {
      const page = Math.max(0, parseInt(request.query.page, 10) || 0);
      const fast = request.query.fast === '1';
      const range = 'order=created_at.desc,id.desc&limit=26&offset=' + page * 25;
      const nowIso = encodeURIComponent(new Date().toISOString());
      const [appealsRes, exportsRes, activityRes, activeSuspRes, authPage, subsRes, inboxData] = await Promise.all([
        supabaseRest(env, '/rest/v1/gpaway_appeals?' + range),
        supabaseRest(env, '/rest/v1/gpaway_export_requests?select=id,user_id,email,status,error_message,handled_status,handled_by,handled_at,handled_note,created_at,completed_at,expires_at&' + range),
        supabaseRest(env, '/rest/v1/gpaway_major_change_activity?limit=200'),
        supabaseRest(env, '/rest/v1/gpaway_account_suspensions?released_at=is.null&order=suspended_at.desc&limit=500'),
        listAuthPage(env, page),
        supabaseRest(env, `/rest/v1/gpaway_subscriptions?select=user_id,tier,expires_at&expires_at=gt.${nowIso}&limit=500`),
        fast ? Promise.resolve(null) : loadDecoratedInbox(env, page, false)
      ]);

      const appeals = appealsRes.ok ? await appealsRes.json() : [];
      const exportsList = exportsRes.ok ? await exportsRes.json() : [];
      const activities = activityRes.ok ? await activityRes.json() : [];
      const activeSuspensions = activeSuspRes.ok ? await activeSuspRes.json() : [];
      const activeSubs = subsRes.ok ? await subsRes.json() : [];

      const activityByUser = new Map(activities.map(a => [a.user_id, a]));
      const suspByUser = new Map();
      for (const s of activeSuspensions) {
        if (!suspByUser.has(s.user_id)) suspByUser.set(s.user_id, s);
      }
      const subByUser = new Map();
      if (Array.isArray(activeSubs)) {
        for (const s of activeSubs) {
          if (['plus', 'pro'].includes(s.tier)) subByUser.set(s.user_id, s.tier);
        }
      }

      const users = authPage.users
        .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
        .map(u => {
          const susp = suspByUser.get(u.id) || null;
          return {
            id: u.id,
            email: u.email || '（无邮箱）',
            tier: subByUser.get(u.id) || 'free',
            provider: formatProviderLabel(u),
            lastSignInFormatted: u.last_sign_in_at ? formatBeijingTime(u.last_sign_in_at) : '尚未登录',
            suspended: Boolean(susp),
            suspensionId: susp?.id || null
          };
        });

      const inbox = inboxData ? inboxData.items : [];
      const hasMoreInbox = inboxData ? inboxData.hasMore : false;

      return response.json({
        ok: true,
        admin: { username: session.username },
        page,
        inboxDeferred: fast,
        paidMembersCount: subByUser.size,
        hasMore: authPage.more || hasMoreInbox || appeals.length > 25 || exportsList.length > 25,
        users, inbox,
        appeals: appeals.slice(0, 25).map(a => {
          const act = activityByUser.get(a.user_id);
          return {
            id: a.id,
            suspensionId: a.suspension_id,
            userId: a.user_id,
            email: a.email,
            requestType: '申诉请求',
            suspensionReason: a.suspension_reason,
            suspensionReasonLabel: formatSuspensionReasonLabel(a.suspension_reason),
            suspendedAt: a.suspended_at,
            suspendedAtFormatted: formatBeijingTime(a.suspended_at),
            appealReason: a.appeal_reason,
            status: a.status,
            handledStatus: a.handled_status,
            handledBy: a.handled_by,
            handledAt: a.handled_at ? formatBeijingTime(a.handled_at) : null,
            decisionReason: a.decision_reason,
            createdAt: a.created_at,
            createdAtFormatted: formatBeijingTime(a.created_at),
            activitySummary: act
              ? {
                  previousChangeAt: act.previous_change_at ? formatBeijingTime(act.previous_change_at) : null,
                  lastChangeAt: act.last_change_at ? formatBeijingTime(act.last_change_at) : null
                }
              : null
          };
        }),
        exports: exportsList.slice(0, 25).map(e => ({
          id: e.id,
          userId: e.user_id,
          email: e.email,
          requestType: '数据导出请求',
          taskStatus: e.status,
          errorMessage: e.error_message || null,
          handledStatus: e.handled_status,
          handledBy: e.handled_by,
          handledAt: e.handled_at ? formatBeijingTime(e.handled_at) : null,
          handledNote: e.handled_note || null,
          createdAt: e.created_at,
          createdAtFormatted: formatBeijingTime(e.created_at),
          completedAtFormatted: e.completed_at ? formatBeijingTime(e.completed_at) : null,
          expiresAtFormatted: e.expires_at ? formatBeijingTime(e.expires_at) : null
        }))
      });
    }

    if (request.method === 'POST' && action === 'suspend-user') {
      const { userId, reason } = request.body || {};
      if (typeof userId !== 'string' || !UUID_RE.test(userId)) {
        return response.status(400).json({ error: '无效的用户 ID。' });
      }
      const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 300) : '';

      const userRes = await fetch(new URL(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, env.url), {
        redirect: 'error',
        headers: { apikey: env.serviceKey, Authorization: 'Bearer ' + env.serviceKey },
        signal: AbortSignal.timeout(8000)
      });
      if (!userRes.ok) return response.status(404).json({ error: '该用户账号不存在。' });
      const targetUser = await userRes.json();
      if (!targetUser?.id || !targetUser?.email) {
        return response.status(404).json({ error: '无法读取该用户的邮箱信息。' });
      }

      if (require('./_lib/qa-account').isQaAccount(targetUser)) {
        return response.status(409).json({ error: '测试账号不支持暂停。' });
      }
      const existingRes = await supabaseRest(
        env,
        `/rest/v1/gpaway_account_suspensions?user_id=eq.${encodeURIComponent(userId)}&released_at=is.null&limit=1`
      );
      const existing = existingRes.ok ? (await existingRes.json())?.[0] : null;
      if (existing) {
        return response.status(409).json({ error: '该账号当前已处于暂停状态。' });
      }

      const nowIso = new Date().toISOString();
      const insRes = await supabaseRest(env, '/rest/v1/gpaway_account_suspensions', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: {
          user_id: targetUser.id,
          email: targetUser.email,
          reason: cleanReason ? `manual_admin:${cleanReason}` : 'manual_admin',
          suspended_at: nowIso,
          appeal_reference: `admin_suspend:${session.username}`,
          notification_sent_at: nowIso
        }
      });
      if (!insRes.ok) throw new Error('Manual suspend insert failed');
      const created = (await insRes.json())?.[0];

      const appealToken = created?.id ? signAppealToken(targetUser.id, created.id) : '';
      const appealUrl = appealToken
        ? `https://gpaway.cn/account/appeal#token=${encodeURIComponent(appealToken)}`
        : 'https://gpaway.cn/account/appeal';
      const userLang = ['zh', 'zh-Hant', 'en'].includes(targetUser.user_metadata?.gpaway_lang)
        ? targetUser.user_metadata.gpaway_lang
        : undefined;

      const mailRes = await sendAutomatedEmail(env, {
        lang: userLang,
        eventKey: `account_suspended_manual:${created?.id || targetUser.id + '-' + Date.now()}`,
        eventType: 'account_suspended_manual',
        to: targetUser.email,
        replyTo: 'support@gpaway.cn',
        variables: {
          email: targetUser.email,
          suspended_at: formatBeijingTime(nowIso),
          reason_note: cleanReason || '经 GPAway 团队人工核查，触发服务条款保护机制。',
          suspended_url: 'https://gpaway.cn/account/suspended',
          appeal_url: appealUrl,
          terms_url: 'https://gpaway.cn/legal/terms'
        }
      }).catch(() => ({ sent: false }));

      return response.json({ ok: true, emailSent: Boolean(mailRes?.sent) });
    }

    if (request.method === 'POST' && action === 'unsuspend-user') {
      const { userId, suspensionId } = request.body || {};
      if (typeof userId !== 'string' || !UUID_RE.test(userId)) {
        return response.status(400).json({ error: '无效的用户 ID。' });
      }
      const lookupRes = await supabaseRest(
        env,
        `/rest/v1/gpaway_account_suspensions?user_id=eq.${encodeURIComponent(userId)}&released_at=is.null&order=suspended_at.desc&limit=1`
      );
      const activeSusp = lookupRes.ok ? (await lookupRes.json())?.[0] : null;
      const targetSuspId = (typeof suspensionId === 'string' && UUID_RE.test(suspensionId)) ? suspensionId : activeSusp?.id;
      if (!targetSuspId || targetSuspId !== activeSusp?.id) {
        return response.status(404).json({ error: '该账号当前未处于暂停状态。' });
      }

      const relRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_release_suspension', {
        method: 'POST',
        body: { suspension_id: targetSuspId, reviewed_appeal: `admin_manual_restore:${session.username}` }
      });
      if (!relRes.ok) throw new Error('Release suspension RPC failed');

      if (activeSusp?.email) {
        await sendAutomatedEmail(env, {
          eventKey: `account_restored_manual:${targetSuspId}`,
          eventType: 'account_restored_manual',
          to: activeSusp.email,
          replyTo: 'support@gpaway.cn',
          variables: {
            email: activeSusp.email,
            restored_at: formatBeijingTime(new Date().toISOString()),
            reason_note: '经 GPAway 团队人工核查，已解除暂停状态。',
            login_url: 'https://gpaway.cn/app'
          }
        }).catch(() => {});
      }

      return response.json({ ok: true });
    }

    if (request.method === 'POST' && action === 'review-appeal') {
      const { appealId, decision, note = '' } = request.body || {};
      if (typeof appealId !== 'string' || !UUID_RE.test(appealId)) {
        return response.status(400).json({ error: '无效的申诉编号。' });
      }
      if (!['approve', 'reject'].includes(decision)) {
        return response.status(400).json({ error: '无效的审核操作。' });
      }
      const cleanNote = typeof note === 'string' ? note.trim().slice(0, 2000) : '';
      if (decision === 'reject' && !cleanNote) {
        return response.status(400).json({ error: '拒绝申诉时必须填写拒绝原因。' });
      }

      const lookup = await supabaseRest(env, `/rest/v1/gpaway_appeals?id=eq.${encodeURIComponent(appealId)}&limit=1`);
      const appeal = lookup.ok ? (await lookup.json())?.[0] : null;
      if (!appeal) return response.status(404).json({ error: '申诉记录不存在。' });

      const nowIso = new Date().toISOString();
      const decisionRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_decide_appeal', {
        method: 'POST', body: { p_id: appeal.id, p_approve: decision === 'approve', p_actor: session.username, p_reason: cleanNote || '经人工核实，申诉通过，账号已恢复。' }
      });
      if (!decisionRes.ok) throw Error('Decision unavailable');
      if (await decisionRes.json() !== true) return response.status(409).json({ error: '申诉状态已改变' });
      if (decision === 'approve') {
        await sendAutomatedEmail(env, {
          eventKey: `appeal_approved:${appeal.id}`,
          eventType: 'appeal_approved',
          to: appeal.email,
          replyTo: 'support@gpaway.cn',
          variables: {
            email: appeal.email,
            appeal_id: appeal.id,
            reviewed_at: formatBeijingTime(nowIso),
            decision_note: cleanNote || '经人工核实，申诉通过，账号已恢复正常使用。',
            login_url: 'https://gpaway.cn/app'
          }
        }).catch(() => {});

        await sendAutomatedEmail(env, {
          eventKey: `account_restored:${appeal.suspension_id}`,
          eventType: 'account_restored',
          to: appeal.email,
          replyTo: 'support@gpaway.cn',
          variables: {
            email: appeal.email,
            restored_at: formatBeijingTime(nowIso),
            login_url: 'https://gpaway.cn/app'
          }
        }).catch(() => {});

        return response.json({ ok: true, status: 'approved' });
      }

      await sendAutomatedEmail(env, {
        eventKey: `appeal_rejected:${appeal.id}`,
        eventType: 'appeal_rejected',
        to: appeal.email,
        replyTo: 'support@gpaway.cn',
        variables: {
          email: appeal.email,
          appeal_id: appeal.id,
          reviewed_at: formatBeijingTime(nowIso),
          decision_reason: cleanNote,
          export_url: 'https://privacy.gpaway.cn/portal/export',
          delete_url: 'https://privacy.gpaway.cn/portal/delete'
        }
      }).catch(() => {});

      return response.json({ ok: true, status: 'rejected' });
    }

    if (request.method === 'POST' && action === 'delete-appeal-record') {
      const { appealId } = request.body || {};
      if (typeof appealId !== 'string' || !UUID_RE.test(appealId)) {
        return response.status(400).json({ error: '无效的申诉记录编号。' });
      }
      const lookup = await supabaseRest(env, `/rest/v1/gpaway_appeals?id=eq.${encodeURIComponent(appealId)}&limit=1`);
      const appeal = lookup.ok ? (await lookup.json())?.[0] : null;
      if (!appeal) return response.status(404).json({ error: '该申诉记录不存在或已被删除。' });
      if (appeal.handled_status !== 'processed') {
        return response.status(409).json({ error: '仅已审批完成的申诉记录允许手动删除。' });
      }
      const delRes = await supabaseRest(env, `/rest/v1/gpaway_appeals?id=eq.${encodeURIComponent(appealId)}`, {
        method: 'DELETE'
      });
      if (!delRes.ok) throw new Error('Delete appeal record failed');
      return response.json({ ok: true });
    }

    if (request.method === 'POST' && action === 'delete-export-record') {
      const { exportId } = request.body || {};
      if (typeof exportId !== 'string' || !UUID_RE.test(exportId)) {
        return response.status(400).json({ error: '无效的导出记录编号。' });
      }
      const lookup = await supabaseRest(env, `/rest/v1/gpaway_export_requests?id=eq.${encodeURIComponent(exportId)}&limit=1`);
      const exp = lookup.ok ? (await lookup.json())?.[0] : null;
      if (!exp) return response.status(404).json({ error: '该导出记录不存在或已被删除。' });
      if (exp.handled_status !== 'processed') {
        return response.status(409).json({ error: '仅已处理的导出记录允许手动删除。' });
      }
      const delRes = await supabaseRest(env, `/rest/v1/gpaway_export_requests?id=eq.${encodeURIComponent(exportId)}`, {
        method: 'DELETE'
      });
      if (!delRes.ok) throw new Error('Delete export record failed');
      return response.json({ ok: true });
    }

    if (request.method === 'POST' && action === 'handle-export') {
      const { exportId, decision } = request.body || {};
      if (typeof exportId !== 'string' || !UUID_RE.test(exportId)) {
        return response.status(400).json({ error: '无效的导出请求编号。' });
      }
      if (!['approve', 'reject'].includes(decision)) {
        return response.status(400).json({ error: '无效的审核操作。' });
      }
      const nowIso = new Date().toISOString();

      const filter = decision === 'approve'
        ? `&status=eq.completed&storage_path=not.is.null&expires_at=gt.${encodeURIComponent(nowIso)}`
        : '';
      const patchRes = await supabaseRest(env, `/rest/v1/gpaway_export_requests?id=eq.${encodeURIComponent(exportId)}&handled_status=eq.unprocessed${filter}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: {
          handled_status: 'processed',
          handled_by: session.username,
          handled_at: nowIso,
          handled_note: decision === 'approve' ? 'approved' : 'rejected'
        }
      });
      if (!patchRes.ok) throw new Error('Export update failed');
      const [item] = await patchRes.json();
      if (!item) return response.status(409).json({ error: '导出记录不存在、尚未生成完成或已过期。' });

      if (decision === 'approve') {
        // 仅在原申请人仍存在且已验证邮箱未变化时发送下载通知。
        const current = await fetch(new URL('/auth/v1/admin/users/' + encodeURIComponent(item.user_id), env.url), {
          redirect: 'error',
          headers: { apikey: env.serviceKey, Authorization: 'Bearer ' + env.serviceKey },
          signal: AbortSignal.timeout(8000)
        }).then(r => r.ok ? r.json() : null).catch(() => null);
        if (!current?.email_confirmed_at || current.deleted_at || current.id !== item.user_id ||
            !current.email || current.email.toLowerCase() !== item.email?.toLowerCase()) {
          return response.json({ ok: true, decision, emailSent: false });
        }
        await sendAutomatedEmail(env, {
          eventKey: `export_completed:${item.id}`,
          eventType: 'export_completed',
          to: item.email,
          variables: {
            email: item.email,
            export_id: item.id,
            completed_at: formatBeijingTime(item.completed_at),
            expires_at: formatBeijingTime(item.expires_at),
            download_url: 'https://privacy.gpaway.cn/portal/history',
            export_url: 'https://privacy.gpaway.cn/portal/export'
          }
        }).catch(() => {});
      }
      return response.json({ ok: true, decision });
    }

    return response.status(400).json({ error: '不支持的操作类型。' });
  } catch {
    return response.status(503).json({ error: '管理员服务暂不可用，请稍后重试。' });
  }
};