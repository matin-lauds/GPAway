const { createHash, createHmac, randomUUID, timingSafeEqual } = require('node:crypto');
const { supabaseRest } = require('./supabase');

const FROM_NO_REPLY = 'GPAway <no-reply@gpaway.cn>';
const FROM_SUPPORT = 'GPAway 支持 <support@gpaway.cn>';
const FROM_PRIVACY = 'GPAway 隐私事务 <privacy@gpaway.cn>';

const SERIF_FONT = "'Times New Roman', Times, 'Songti SC', SimSun, STSong, 'Noto Serif SC', serif";
const DEFAULT_SECURITY_NOTE = 'GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。';

const ALIYUN_DM_ENDPOINTS = {
  'cn-hangzhou': 'https://dm.aliyuncs.com/',
  'ap-southeast-1': 'https://dm.ap-southeast-1.aliyuncs.com/',
  'ap-southeast-2': 'https://dm.ap-southeast-2.aliyuncs.com/',
  'us-east-1': 'https://dm.us-east-1.aliyuncs.com/',
  'eu-central-1': 'https://dm.eu-central-1.aliyuncs.com/'
};

/** 读取为申诉和导出令牌签名的服务端密钥。 */
function getAppealTokenSecret() {
  return require('./keys')('APPEAL');
}

/** 签发绑定申诉记录和有效期的令牌。 */
function signAppealToken(userId, suspensionId, ttlMs = 15 * 60 * 1000) {
  const secret = getAppealTokenSecret();
  if (!secret || !userId || !suspensionId) return '';
  const payload = Buffer.from(JSON.stringify({ nonce: randomUUID(), uid: userId, sid: suspensionId, exp: Date.now() + ttlMs }), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update('appeal:' + payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** 校验申诉令牌的完整性和有效期。 */
function verifyAppealToken(token) {
  const secret = getAppealTokenSecret();
  if (!secret || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', secret).update('appeal:' + payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed?.uid || !parsed?.sid || !parsed?.exp || Date.now() > Number(parsed.exp)) return null;
    return { userId: String(parsed.uid), suspensionId: String(parsed.sid) };
  } catch {
    return null;
  }
}

/** 转义插入邮件模板的文本。 */
function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** 输出全邮件客户端兼容的无下划线 bulletproof CTA 按钮。 */
function renderEmailButton(href, label) {
  const safeHref = escapeHtml(href);
  const safeLabel = escapeHtml(label);
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;"><tr><td align="center" bgcolor="#7a2a25" style="background-color:#7a2a25; border-radius:4px;"><a class="gp-cta-btn" href="${safeHref}" target="_blank" style="display:inline-block; padding:7px 15px; font-family:${SERIF_FONT}; font-size:15px; line-height:20px; color:#fcf9f2; text-decoration:none; border-bottom:0; letter-spacing:1px;"><span style="color:#fcf9f2; text-decoration:none; border-bottom:0;">${safeLabel}</span></a></td></tr></table>`;
}

// 按阿里云规则编码参数。
function aliyunPercentEncode(value) {
  return encodeURIComponent(String(value ?? ''))
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A');
}

// 解析发件人字段。
function parseFromHeader(fromHeader) {
  const raw = String(fromHeader || FROM_NO_REPLY).trim();
  const match = raw.match(/^(.*?)\s*<([^>]+)>$/);
  if (match) {
    return {
      alias: match[1].trim().replace(/^["']|["']$/g, '') || 'GPAway',
      address: match[2].trim().toLowerCase()
    };
  }
  return { alias: 'GPAway', address: raw.toLowerCase() };
}

// 注销事务优先使用本站已验证的 Resend 发信域名，不跨服务重复提交同一封邮件。
function resendKey() {
  return process.env.GPAWAY_RESEND_INBOX_API_KEY?.trim() || process.env.GPAWAY_RESEND_API_KEY?.trim() || '';
}

// 限定注销验证码和完成通知的发信路由，其他通知维持原配置。
function useDeletionMail(purpose) {
  return (purpose === 'delete_code' || purpose === 'account_deleted') && Boolean(resendKey());
}

// 检查对应邮件服务的配置。
function mailConfigured(purpose) {
  if (useDeletionMail(purpose)) return true;
  return Boolean(process.env.GPAWAY_ALIYUN_DM_ACCESS_KEY_ID?.trim() &&
    process.env.GPAWAY_ALIYUN_DM_ACCESS_KEY_SECRET?.trim());
}

// 判断是否为免回复地址。
function isNoReplyAddress(fromHeader) {
  const { address } = parseFromHeader(fromHeader);
  const configured = String(process.env.GPAWAY_ALIYUN_DM_FROM_ADDRESS || 'no-reply@gpaway.cn').trim().toLowerCase();
  return address === 'no-reply@gpaway.cn' || address === configured;
}

// 提交邮件发送请求。
async function submitMail({ to, from = FROM_NO_REPLY, replyTo, subject, html, text, campaign = false, unsubscribeGrant }) {
  const accessKeyId = process.env.GPAWAY_ALIYUN_DM_ACCESS_KEY_ID?.trim() || '';
  const accessKeySecret = process.env.GPAWAY_ALIYUN_DM_ACCESS_KEY_SECRET?.trim() || '';
  if (!accessKeyId || !accessKeySecret) {
    throw new Error('Missing Aliyun DirectMail credentials');
  }
  const region = (process.env.GPAWAY_ALIYUN_DM_REGION || 'cn-hangzhou').trim();
  const endpoint = ALIYUN_DM_ENDPOINTS[region] || ALIYUN_DM_ENDPOINTS['cn-hangzhou'];
  const parsedFrom = parseFromHeader(from);
  const accountName = campaign ? 'no-reply@gpaway.cn' : (process.env.GPAWAY_ALIYUN_DM_FROM_ADDRESS || parsedFrom.address || 'no-reply@gpaway.cn').trim().toLowerCase();

  const params = {
    AccessKeyId: accessKeyId,
    AccountName: accountName,
    Action: 'SingleSendMail',
    AddressType: '1',
    Format: 'JSON',
    FromAlias: parsedFrom.alias || 'GPAway',
    ReplyToAddress: replyTo === true ? 'true' : 'false',
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: randomUUID().replaceAll('-', ''),
    SignatureVersion: '1.0',
    Subject: String(subject || ''),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    ToAddress: Array.isArray(to) ? to.join(',') : String(to || ''),
    Version: '2015-11-23'
  };
  if (campaign) {
    if (from !== FROM_NO_REPLY || typeof to !== 'string' || !/^[^\s@,;<>]+@[^\s@,;<>]+[.][^\s@,;<>]+$/.test(to)) throw Error('Invalid campaign envelope');
    params.ClickTrace = '0';
    if (unsubscribeGrant) {
      if (!require('./uuid').test(unsubscribeGrant)) throw Error('Invalid unsubscribe grant');
      const url = 'https://gpaway.cn/api/account-status?action=mail-unsubscribe&grant=' + unsubscribeGrant;
      params.Headers = JSON.stringify({'List-Unsubscribe':'<' + url + '>', 'List-Unsubscribe-Post':'List-Unsubscribe=One-Click'});
      params.UnSubscribeFilterLevel = 'mailfrom';
    }
  }
  if (html) params.HtmlBody = String(html);
  if (text) params.TextBody = String(text);
  if (typeof replyTo === 'string' && replyTo.includes('@')) {
    params.ReplyAddress = replyTo.trim();
  }

  const canonical = Object.keys(params)
    .sort()
    .map(key => `${aliyunPercentEncode(key)}=${aliyunPercentEncode(params[key])}`)
    .join('&');
  const stringToSign = `POST&%2F&${aliyunPercentEncode(canonical)}`;
  const signature = createHmac('sha1', `${accessKeySecret}&`).update(stringToSign).digest('base64');
  const body = `Signature=${aliyunPercentEncode(signature)}&${canonical}`;

  const res = await fetch(endpoint, {
    redirect: 'error',
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
    body,
    signal: AbortSignal.timeout(10000)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.Code || !(data?.RequestId || data?.EnvId)) {
    const err = new Error(data?.Message || data?.Code || `Aliyun DirectMail HTTP ${res.status}`);
    err.status = res.ok ? 502 : res.status;
    err.rejected = Boolean(data?.Code) || (res.status >= 400 && res.status < 500);
    err.code = data?.Code || null;
    throw err;
  }
  return {
    id: data.EnvId || data.RequestId || null,
    envId: data.EnvId || null,
    requestId: data.RequestId || null,
    provider: 'aliyun-dm'
  };
}

// 套用统一邮件版式。
function wrapEmailLayout(title, bodyRowsHtml, options = {}) {
  const en = options.lang === 'en', tc = options.lang === 'zh-Hant';
  const preheader = options.preheader || title;
  const greeting = options.greeting || (en ? 'Hello,' : tc ? '尊敬的使用者：' : '尊敬的用户：');
  const securityNote = options.securityNote || (en
    ? 'The GPAway team will never ask for your password, verification code, or university portal credentials.'
    : tc
      ? 'GPAway 團隊不會以任何方式向您索取密碼或驗證碼，也不會索取您的學校教務帳號或密碼。'
      : DEFAULT_SECURITY_NOTE);
  const rawBody = options.rawBody === true;
  const innerRows = rawBody
    ? `<tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">${bodyRowsHtml}</td></tr>`
    : bodyRowsHtml;

  return `<!DOCTYPE html>
<html lang="${en ? 'en' : tc ? 'zh-Hant' : 'zh-CN'}" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(title)}</title>
<style>a.gp-cta-btn,a.gp-cta-btn:visited,a.gp-cta-btn:hover,a.gp-cta-btn span{text-decoration:none!important;border-bottom:0!important;}</style>
<!--[if mso]>
<xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml>
<![endif]-->
</head>
<body style="margin:0; padding:0; width:100%; background-color:#f4efe3; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%;">

<div style="display:none; font-size:1px; line-height:1px; max-height:0; max-width:0; opacity:0; overflow:hidden; mso-hide:all;">
  ${escapeHtml(preheader)}
</div>

<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; background-color:#fcf9f2;">
  <tr>
    <td align="center" style="padding:52px 24px 48px 24px; background-color:#fcf9f2;">
      <!--[if mso]>
      <table role="presentation" width="500" align="center" border="0" cellspacing="0" cellpadding="0"><tr><td>
      <![endif]-->
      <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; max-width:500px;">
        <tr>
          <td align="left" style="padding:0 0 40px 0; font-family:Palatino, 'Palatino Linotype', 'Book Antiqua', Baskerville, Georgia, 'Times New Roman', Times, serif; font-size:38px; line-height:46px; font-weight:normal; letter-spacing:0; color:#2a2118; mso-line-height-rule:exactly;">
            ${options.brandLogo ? '<img src="https://gpaway.cn/assets/gpaway-email-wordmark.png" width="151" height="47" alt="GPAway" style="display:block;border:0">' : 'GPAway'}
          </td>
        </tr>
        <tr>
          <td align="left" style="padding:0 0 18px 0; font-family:${SERIF_FONT}; font-size:24px; line-height:34px; color:#2a2118; font-weight:normal; letter-spacing:${en ? '0.5px' : '3px'};">
            ${escapeHtml(title)}
          </td>
        </tr>
        <tr>
          <td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">
            ${escapeHtml(greeting)}
          </td>
        </tr>
        ${innerRows}
        <tr>
          <td align="left" style="padding:36px 0 40px 0; font-family:${SERIF_FONT}; font-size:14px; line-height:26px; color:#5c5040;">
            ${escapeHtml(securityNote)}
          </td>
        </tr>
        <tr>
          <td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; letter-spacing:${en ? '0.2px' : '1px'};">
            ${en ? 'The GPAway team' : tc ? 'GPAway 團隊' : 'GPAway 团队'}
          </td>
        </tr>
      </table>
      <!--[if mso]>
      </td></tr></table>
      <![endif]-->
    </td>
  </tr>
</table>

<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; background-color:#f4efe3;">
  <tr>
    <td align="center" style="padding:26px 24px 34px 24px; background-color:#f4efe3;">
      <!--[if mso]>
      <table role="presentation" width="500" align="center" border="0" cellspacing="0" cellpadding="0"><tr><td>
      <![endif]-->
      <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; max-width:500px;">
        <tr>
          <td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#6f634b;">
            ${en ? 'GPAway is an independent academic planning tool built by Wenzhou-Kean University students. It is not affiliated with or endorsed by Wenzhou-Kean University or Kean University.' : tc ? 'GPAway 是由溫州肯恩大學學生開發的獨立學業管理工具，與溫州肯恩大學及美國肯恩大學無隸屬關係，未獲校方授權或背書。' : 'GPAway 是由温州肯恩大学学生构建、面向本校学生的独立学业管理工具，与温州肯恩大学及美国肯恩大学无隶属关系，未获校方授权或背书。'}
          </td>
        </tr>
        <tr>
          <td align="left" style="padding:8px 0 0 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#6f634b;">
            ${en ? 'This automated email was sent by no-reply@gpaway.cn. Please do not reply.' : tc ? '此郵件由系統自動傳送（no-reply@gpaway.cn），請勿直接回覆。' : '此邮件由系统自动发送（no-reply@gpaway.cn），请勿直接回复。'}
          </td>
        </tr>
      </table>
      <!--[if mso]>
      </td></tr></table>
      <![endif]-->
    </td>
  </tr>
</table>

</body>
</html>`;
}

// 构造验证码内容行。
function codeRows(token, label = '验证码') {
  return `<tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:4px;">${escapeHtml(label)}</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">${escapeHtml(token)}</td></tr>`;
}

// 生成转专业验证码邮件。
function renderMajorChangeCodeEmail(email, token) {
  return wrapEmailLayout(
    '确认更换专业',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在更换 GPAway 账号的专业。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">请回到 GPAway，输入下方验证码以确认此次更换：</td></tr>
    ${codeRows(token)}`,
    {
      preheader: '请回到 GPAway 输入验证码以确认更换专业。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。如果这不是您本人发起的请求，请忽略本邮件，您的专业不会被更改，同时请留意账号安全。'
    }
  );
}

// 生成注销验证码邮件。
function renderDeleteAccountCodeEmail(email, token) {
  return wrapEmailLayout(
    '确认删除账号',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您申请了注销以下 GPAway 账号。确认后，账号及云端数据将永久删除，无法恢复。</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">账号尚未删除。请仅在隐私门户输入下方验证码，并确认永久删除。</td></tr>
    ${codeRows(token)}`,
    {
      preheader: '请回到 GPAway 输入验证码以确认删除账号。此操作无法撤销。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。如果这不是您本人发起的请求，请不要输入验证码，您的账号不会被删除。请立即修改密码，并发送邮件至 support@gpaway.cn。'
    }
  );
}

// 生成管理员授权邮件。
function renderAdminAuthorizeCodeEmail(email, token) {
  return wrapEmailLayout(
    '管理员操作确认',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在 GPAway 管理后台创建授权。管理员邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 18px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;"><strong>管理员操作</strong>　此操作仅限管理员本人确认</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:1px; line-height:1px; color:#4a3f32;"></td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">请回到管理后台，输入下方验证码以确认此次操作：</td></tr>
    ${codeRows(token, '管理员验证码')}`,
    {
      preheader: '管理员操作：请输入验证码以确认创建授权。',
      greeting: '尊敬的管理员：',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。GPAway 团队不会以任何方式向您索取验证码。如果这不是您本人发起的请求，请忽略本邮件，同时请留意账号安全。'
    }
  );
}

const DEFAULT_TEMPLATES = {
  course_feedback_reward: {
    display_name: '课程反馈奖励通知',
    from_address: FROM_NO_REPLY,
    subject: 'GPAway · 课程反馈已采纳',
    variables: ['email', 'reward_tier', 'reward_number'],
    html_body: wrapEmailLayout(
      '课程反馈已采纳',
      `<tr><td align="left" style="padding:0 0 18px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">感谢您帮助我们核对课程信息。您的反馈已通过审核，我们已为账号 {{email}} 增加了 1 天 {{reward_tier}} 会员时长。</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">这是您本月获得的第 {{reward_number}} 次反馈奖励。每个账号每个自然月最多获得 7 次，以北京时间为准。</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('https://gpaway.cn/app#subscription', '查看会员权益')}</td></tr>`,
      { preheader: '感谢您帮助我们核对课程信息，会员奖励已到账。', securityNote: 'GPAway 团队不会向您索取密码或验证码。您可以在设置中查看会员权益。' }
    )
  },
  password_changed: {
    display_name: '密码修改通知',
    from_address: FROM_NO_REPLY,
    subject: 'GPAway 密码已更新',
    variables: ['email'],
    html_body: wrapEmailLayout(
      '密码已更新',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号登录密码已成功更改。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">如为您本人操作，无需进一步处理。如非本人操作，请立即重置密码并联系 support@gpaway.cn。</td></tr>`,
      { preheader: '您的 GPAway 登录密码已更新。' }
    )
  },
  account_suspended_manual: {
    display_name: '账号手动暂停通知',
    from_address: FROM_NO_REPLY,
    subject: '您的账号已被暂停',
    variables: ['email', 'suspended_at', 'reason_note', 'appeal_url'],
    html_body: wrapEmailLayout(
      '您的账号已被暂停',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">经 GPAway 团队人工核查，您的账号存在违反《服务条款》的使用行为或安全风险，现已暂停访问权限。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">暂停时间：{{suspended_at}}<br>处理方式：GPAway 团队人工核查<br>原因说明：{{reason_note}}</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">暂停期间您将暂时无法使用主站学业规划功能，但原有保存的云端课程与成绩数据依然安全，不会被自动删除。如您认为此次暂停存在误判，或希望作出说明，请点击下方按钮提交账号申诉：</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('{{appeal_url}}', '提交账号申诉')}</td></tr>`,
      {
        preheader: '经 GPAway 团队人工核查，您的账号已被暂停，如有异议可提交申诉。',
        securityNote: '申诉时请勿提供任何密码或验证码。GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。'
      }
    )
  },
  account_suspended_major_change: {
    display_name: '频繁更换专业自动暂停通知',
    from_address: FROM_NO_REPLY,
    subject: '您的账号已被暂停',
    variables: ['email', 'suspended_at', 'appeal_url'],
    html_body: wrapEmailLayout(
      '您的账号已被暂停',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">我们的自动化保护系统检测到您的账号在 1 个月内频繁更换了专业 3 次，触发了《服务条款》中的防滥用保护机制，现已暂停访问权限。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">暂停时间：{{suspended_at}}<br>触发原因：1 个月内频繁更换专业 3 次<br>处理方式：自动化保护机制</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">暂停期间您的云端课程与成绩数据依然安全，不会被自动删除。如确系学习规划需要或误操作，请点击下方按钮提交申诉并说明情况：</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('{{appeal_url}}', '提交账号申诉')}</td></tr>`,
      {
        preheader: '检测到 1 个月内频繁更换专业 3 次，您的账号已被保护性暂停。',
        securityNote: '申诉时请勿提供任何密码或验证码。GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。'
      }
    )
  },
  account_suspended_ai: {
    display_name: 'AI 内容安全拦截自动暂停通知',
    from_address: FROM_NO_REPLY,
    subject: '您的账号已被暂停',
    variables: ['email', 'suspended_at', 'ai_reason', 'appeal_url'],
    html_body: wrapEmailLayout(
      '您的账号已被暂停',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">Matins 内容安全检测机制在复核后触发了安全拦截，系统已自动暂停您的账号访问权限。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">暂停时间：{{suspended_at}}<br>触发原因：{{ai_reason}}<br>处理方式：AI 内容安全自动拦截</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">暂停期间您的云端课程与成绩数据依然安全，不会被自动删除。如您认为此次拦截存在误判，请点击下方按钮说明提问背景并申请人工复核：</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('{{appeal_url}}', '提交账号申诉')}</td></tr>`,
      {
        preheader: '您的 GPAway 账号因 AI 内容安全拦截被暂停，如有异议可申请人工复核。',
        securityNote: '申诉时请勿提供任何密码或验证码。GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。'
      }
    )
  },
  account_suspended: {
    display_name: '账号暂停通知（兼容保留）',
    from_address: FROM_NO_REPLY,
    subject: '您的账号已被暂停',
    variables: ['email', 'appeal_url'],
    html_body: wrapEmailLayout(
      '您的账号已被暂停',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号已被暂停。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">我们的自动化程序检测到该账号的使用行为违反了 GPAway 的用户协议。账号暂停期间，您将无法继续使用相关服务。</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">如果您认为这是误判，可以提交申诉。请点击下方按钮，在申诉页面填写账号邮箱和申诉理由。</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('{{appeal_url}}', '提交申诉')}</td></tr>`,
      {
        preheader: '您的 GPAway 账号已被暂停，如有异议可提交申诉。',
        securityNote: '申诉时请勿提供任何密码或验证码。GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。'
      }
    )
  },
  appeal_submitted: {
    display_name: '申诉提交通知',
    from_address: FROM_NO_REPLY,
    subject: '已收到您的申诉',
    variables: ['email', 'appeal_id', 'submitted_at'],
    html_body: wrapEmailLayout(
      '已收到您的申诉',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">我们已收到您对以下 GPAway 账号提交的申诉请求：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">申诉编号：{{appeal_id}}<br>提交时间：{{submitted_at}}<br>预计审核周期：约 3 天</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">GPAway 团队将结合您的申诉说明与账号活动记录进行人工复核，处理结果将发送到此邮箱。复核期间账号将保持暂停状态，您无需重复提交。</td></tr>
      <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">如果您没有提交过申诉，请发送邮件至 support@gpaway.cn。</td></tr>`,
      { preheader: '我们已收到您的账号申诉，处理结果将通过邮件通知。' }
    )
  },
  appeal_approved: {
    display_name: '申诉通过通知',
    from_address: FROM_NO_REPLY,
    subject: '申诉已通过',
    variables: ['email', 'appeal_id', 'reviewed_at', 'decision_note'],
    html_body: wrapEmailLayout(
      '申诉已通过',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">经人工复核，我们已通过您对以下 GPAway 账号提交的申诉：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">申诉编号：{{appeal_id}}<br>审核时间：{{reviewed_at}}<br>审核意见：{{decision_note}}</td></tr>
      <tr><td align="left" style="padding:22px 0 0 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">此前的暂停决定已被撤销。账号恢复后，我们会另发邮件通知您。对此给您带来的不便，我们深表歉意。</td></tr>`,
      { preheader: '您的账号申诉已通过审核，此前的暂停决定已被撤销。' }
    )
  },
  appeal_rejected: {
    display_name: '申诉拒绝通知',
    from_address: FROM_NO_REPLY,
    subject: '申诉未通过',
    variables: ['email', 'appeal_id', 'reviewed_at', 'decision_reason'],
    html_body: wrapEmailLayout(
      '申诉未通过',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">经人工复核，您对以下 GPAway 账号提交的申诉未获通过：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">申诉编号：{{appeal_id}}<br>审核时间：{{reviewed_at}}<br>审核说明：{{decision_reason}}</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">我们维持此前的暂停决定，该账号将继续保持暂停状态。</td></tr>
      <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">如果您有新的情况或补充材料，可以发送邮件至 support@gpaway.cn，并写明账号邮箱。</td></tr>`,
      {
        preheader: '您的账号申诉未通过，账号将继续保持暂停。',
        securityNote: '申诉时请勿提供任何密码或验证码。GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。'
      }
    )
  },
  account_restored_manual: {
    display_name: '账号手动恢复通知',
    from_address: FROM_NO_REPLY,
    subject: '您的账号已恢复正常',
    variables: ['email', 'restored_at', 'reason_note'],
    html_body: wrapEmailLayout(
      '您的账号已恢复正常',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">经 GPAway 团队人工核查，我们已为您手动解除暂停状态，恢复账号的正常访问权限。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">恢复时间：{{restored_at}}<br>处理方式：GPAway 团队人工恢复<br>说明：{{reason_note}}</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您现在可以重新登录 GPAway 继续规划课程与学业进度：</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('https://gpaway.cn/app', '返回 GPAway')}</td></tr>`,
      { preheader: '经 GPAway 团队人工核查，您的账号已恢复正常使用。' }
    )
  },
  account_restored: {
    display_name: '账号恢复通知（申诉通过）',
    from_address: FROM_NO_REPLY,
    subject: '账号已恢复',
    variables: ['email', 'restored_at'],
    html_body: wrapEmailLayout(
      '账号已恢复',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号申诉通过后已恢复正常使用。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">恢复时间：{{restored_at}}<br>当前状态：已恢复正常访问</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您现在可以重新登录并继续使用 GPAway：</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('https://gpaway.cn/app', '返回 GPAway')}</td></tr>`,
      { preheader: '您的 GPAway 账号已恢复正常。' }
    )
  },
  export_completed: {
    display_name: '数据导出完成通知',
    from_address: FROM_NO_REPLY,
    subject: '数据导出已完成',
    variables: ['email', 'export_id', 'expires_at', 'download_url'],
    html_body: wrapEmailLayout(
      '数据导出已完成',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您申请导出的 GPAway 账号数据已通过审核并准备就绪。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">导出编号：{{export_id}}<br>有效期至：{{expires_at}}（北京时间）</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">请点击下方按钮前往隐私门户签发安全下载链接：</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('{{download_url}}', '下载数据')}</td></tr>
      <tr><td align="left" style="padding:14px 0 0 0; font-family:${SERIF_FONT}; font-size:13px; line-height:24px; color:#7a6e5a; word-break:break-all;">单次签名下载链接最长有效 15 分钟，且导出文件将于 {{expires_at}} 失效。</td></tr>`,
      {
        preheader: '您的数据导出文件已准备好，请在有效期内下载。',
        securityNote: '导出文件包含您的个人数据，请妥善保管，请勿转发下载链接。如果这不是您本人的操作，请立即修改密码，并发送邮件至 support@gpaway.cn。GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。'
      }
    )
  },
  export_failed: {
    display_name: '数据导出失败通知',
    from_address: FROM_NO_REPLY,
    subject: '数据导出失败',
    variables: ['email', 'export_id', 'failed_at', 'error_message'],
    html_body: wrapEmailLayout(
      '数据导出失败',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您申请导出的 GPAway 账号数据未能成功生成。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;">导出编号：{{export_id}}<br>失败时间：{{failed_at}}<br>说明：{{error_message}}</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">这可能是系统临时异常导致的。请稍后回到隐私门户重新发起导出申请：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0;">${renderEmailButton('https://privacy.gpaway.cn/portal/export', '前往隐私门户')}</td></tr>
      <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">如果多次失败，请发送邮件至 support@gpaway.cn，并写明账号邮箱与导出编号。</td></tr>`,
      { preheader: '您的数据导出未能完成，请稍后重试。' }
    )
  },
  account_deleted: {
    display_name: '账号删除完成通知',
    from_address: FROM_NO_REPLY,
    subject: '账号已删除',
    variables: ['email', 'deleted_at', 'google_revoke_note'],
    html_body: wrapEmailLayout(
      '账号已删除',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号及关联云端数据已按您的请求永久删除。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">删除时间：{{deleted_at}}<br>{{google_revoke_note}}</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">此操作无法撤销。如需继续使用 GPAway，您可以使用同一邮箱重新注册新账号，但无法找回已删除的数据。</td></tr>
      <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">数据与隐私相关问题，请发送邮件至 privacy@gpaway.cn。</td></tr>`,
      {
        preheader: '您的 GPAway 账号及云端数据已永久删除。',
        securityNote: '如果这不是您本人的操作，请立即发送邮件至 support@gpaway.cn。GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。'
      }
    )
  },
  terms_updated: {
    display_name: '重要协议更新通知',
    from_address: FROM_NO_REPLY,
    subject: '重要协议更新',
    variables: ['effective_date', 'summary'],
    html_body: wrapEmailLayout(
      '重要协议更新',
      `<tr><td align="left" style="padding:0 0 12px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">我们更新了 GPAway 的服务条款和隐私权政策，新条款将于 {{effective_date}} 生效。</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">主要变更：{{summary}}</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">请在生效前查阅完整条款：</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('https://gpaway.cn/legal/terms', '查看完整条款')}</td></tr>
      <tr><td align="left" style="padding:22px 0 0 0; font-family:${SERIF_FONT}; font-size:13px; line-height:24px; color:#7a6e5a;">生效日期之后继续使用 GPAway，即表示您同意更新后的条款。如果您不同意，可以在隐私门户中删除账号。</td></tr>`,
      { preheader: 'GPAway 的服务条款和隐私权政策即将更新，请查阅。' }
    )
  },
  ai_consent_granted: {
    display_name: 'Matins 启用授权通知',
    from_address: FROM_NO_REPLY,
    subject: '已启用 Matins',
    variables: ['email', 'consented_at', 'portal_url'],
    html_body: wrapEmailLayout(
      '已启用 Matins',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您已同意《服务条款》和《隐私权政策》，Matins 已为您启用。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">启用时间：{{consented_at}}</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">Matins 仅在您主动发起对话时读取授权的课程、成绩与培养方案，个人记录和附件均严格隔离。您可随时在隐私门户管理或撤回授权：</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('{{portal_url}}', '管理 AI 授权')}</td></tr>`,
      {
        preheader: '您已同意相关条款并启用 Matins。',
        securityNote: '如果这不是您本人进行的操作，请登录隐私门户撤回 Matins 授权并修改账号密码，如有疑问请联系 support@gpaway.cn。'
      }
    )
  },
  ai_consent_withdrawn: {
    display_name: 'Matins 撤回授权通知',
    from_address: FROM_NO_REPLY,
    subject: '已撤回 Matins 授权',
    variables: ['email', 'withdrawn_at', 'portal_url'],
    html_body: wrapEmailLayout(
      '已撤回 Matins 授权',
      `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您已撤回 Matins 授权，后续 AI 数据处理已停止，课程管理与绩点计算等其他功能不受影响。账号邮箱：</td></tr>
      <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>
      <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">撤回时间：{{withdrawn_at}}</td></tr>
      <tr><td align="left" style="padding:22px 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">如需重新启用，可随时登录 GPAway 完成授权确认：</td></tr>
      <tr><td align="left" style="padding:0;">${renderEmailButton('https://gpaway.cn/app', '前往 GPAway')}</td></tr>`,
      {
        preheader: '您已撤回 Matins 授权，后续 AI 数据处理已停止。',
        securityNote: '如果这不是您本人进行的操作，请立即修改账号密码并联系 support@gpaway.cn。'
      }
    )
  }
};

// 填充模板变量。
function renderTemplateString(template, variables = {}) {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    if (!Object.hasOwn(variables, key)) return '';
    return escapeHtml(variables[key]);
  });
}

// 兼容旧模板中已迁移到隐私门户的入口和历史字体。
function normalizeMailTemplate(html, eventType) {
  // 旧版导出完成通知将文件的有效期误写成了下载链接的有效期。
  if (eventType === 'export_completed') {
    html = html.replaceAll('请在下方下载导出文件：', '请在隐私门户的「数据导出记录」中下载文件：')
      .replaceAll('下载链接将于', '导出文件将于');
  }
  return html.replace(/<head\b[^>]*>[\s\S]*?<\/head>/i, '').replace(/'Tinos',\s*'Noto Serif SC',\s*serif/g,SERIF_FONT)
    // 只压缩历史邮件按钮，不影响正文、验证码及各段的留白。
    .replace(/<a\b[^>]*\bgp-cta-btn\b[^>]*>/gi, tag => tag.replace(/padding:\s*12px\s+26px/g, 'padding:7px 15px').replace(/line-height:\s*22px/g, 'line-height:20px'))
    .replaceAll('在「设置」中重新申请导出','在隐私门户重新申请导出')
    .replaceAll('在「设置」中删除账号','在隐私门户注销账号');
}

// 选择邮件模板。
async function resolveTemplate(env, eventType) {
  const fallback = DEFAULT_TEMPLATES[eventType];
  if (!fallback) throw new Error('Unknown email event type: ' + eventType);
  if (!env) return fallback;
  try {
    const res = await supabaseRest(
      env,
      `/rest/v1/gpaway_email_templates?event_type=eq.${encodeURIComponent(eventType)}&limit=1`
    );
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows[0]) {
        // 保留自定义文案和版式。旧版缺失主按钮或向暂停账号推荐受限操作时使用内置正文。
        const action = {
          account_restored: 'https://gpaway.cn/app',
          account_restored_manual: 'https://gpaway.cn/app',
          export_failed: 'https://privacy.gpaway.cn/portal/export',
          export_completed: '{{download_url}}',
          ai_consent_granted: '{{portal_url}}',
          ai_consent_withdrawn: 'https://gpaway.cn/app'
        }[eventType];
        let custom = normalizeMailTemplate(rows[0].html_body || '', eventType);
        // 沿用旧版简体中文的自定义正文，在原有的操作提示下补上缺失的入口。
        if (action && !/<a\b/i.test(custom)) {
          if (eventType === 'account_restored') custom = custom.replace('您现在可以重新登录并继续使用 GPAway。',
            '您现在可以继续使用 GPAway。' + renderEmailButton(action, '返回 GPAway'));
          if (eventType === 'export_failed') custom = custom.replace('在隐私门户重新申请导出。',
            '在隐私门户重新申请导出。' + renderEmailButton(action, '前往隐私门户'));
        }
        if ((action && !/<a\b[^>]*\bgp-cta-btn\b/i.test(custom)) ||
            (eventType === 'appeal_rejected' && /隐私门户|privacy\.gpaway\.cn|<a\b/i.test(custom))) {
          return { ...fallback, subject: rows[0].subject || fallback.subject };
        }
        const styleKeys = [
          'font-size', 'letter-spacing', 'line-height', 'padding', 'margin',
          'color', 'background-color', 'font-family', 'font-weight', 'text-align',
          'display', 'width', 'max-width', 'border-radius', 'text-decoration',
          'border-bottom', 'border', 'border-left', 'border-collapse', 'word-break'
        ];
        return {
          ...fallback,
          from_address: fallback.from_address,
          subject: rows[0].subject || fallback.subject,
          html_body: custom ? require('./legal-sanitizer.cjs')(custom, {
            allowedTags: ['p', 'table', 'tbody', 'tr', 'th', 'td', 'a', 'img', 'br', 'strong', 'div', 'span', 'h1', 'h2', 'b', 'em', 'code'],
            allowedAttributes: {
              a: ['href', 'class', 'target'],
              table: ['role'],
              img: ['src', 'alt', 'width', 'height'],
              '*': ['align', 'bgcolor', 'width', 'height', 'cellpadding', 'cellspacing', 'border', 'style']
            },
            allowedStyles: { '*': { ...Object.fromEntries(styleKeys.map(k => [k, [/^[\w\s#.,%'"!-]+$/]])) } },
            transformTags: {
              // 仅保留站内安全链接和已登记的邮件链接占位符。
              a: (tagName, attribs) => ({
                tagName,
                attribs: {
                  ...attribs,
                  href: action && /\bgp-cta-btn\b/.test(attribs.class || '') ? action :
                    /^(?:https:\/\/(?:privacy\.)?gpaway\.cn\/|\{\{(?:appeal_url|download_url|portal_url)\}\}$)/.test(attribs.href || '') ? attribs.href : ''
                }
              })
            },
            allowedSchemes: ['https'],
            allowProtocolRelative: false,
            allowedIframeHostnames: []
          }) : fallback.html_body
        };
      }
    }
  } catch {
    // Fall back to built-in template
  }
  return fallback;
}

// 整理邮件错误。
function mailError(error) {
  return /^[a-zA-Z0-9_.-]{1,80}$/.test(error?.code || '') ? error.code : 'unconfirmed';
}

// 通过阿里云直邮发送。
async function sendViaAliyunDirectMail(message) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await submitMail(message);
    } catch (error) {
      const transient = error.rejected && (error.status === 429 ||
        ['ServiceUnavailable', 'Throttling', 'Throttling.User'].includes(error.code));
      console.warn('aliyun-dm', mailError(error), error.status || 0, attempt + 1);
      if (!transient || attempt >= 2) throw error;
      await new Promise(resolve => { setTimeout(resolve, 500 * (2 ** attempt) + Math.random() * 300) });
    }
  }
}

// 发送自动通知。
async function sendAutomatedEmail(env, { eventKey, eventType, to, variables = {}, replyTo, lang }) {
  if (!mailConfigured(eventType) || !to) {
    console.error('aliyun-dm configuration missing', eventType);
    return { sent: false, skipped: false, error: 'Missing Aliyun DirectMail configuration' };
  }
  const recipientHash = createHash('sha256').update(String(to).trim().toLowerCase()).digest('hex');
  const table = '/rest/v1/gpaway_email_events';
  const row = table + '?event_key=eq.' + encodeURIComponent(eventKey) + '&recipient_hash=eq.' + recipientHash;
  const tracked = env && eventKey;
  // 完成收尾并返回结果。
  async function finish(body) {
    if (!tracked) return;
    try {
      const res = await supabaseRest(env, row + '&status=eq.sending', {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body
      });
      if (!res.ok || !(await res.json()).length) throw new Error();
    } catch {
      console.error('mail event status not saved', eventType, body.status);
    }
  }
  if (tracked) {
    try {
      const claim = await supabaseRest(env, table + '?on_conflict=event_key', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: { event_key: eventKey, event_type: eventType, recipient_hash: recipientHash, status: 'sending' }
      });
      if (!claim.ok) throw new Error();
      if (!(await claim.json()).length) {
        const retry = await supabaseRest(env, row + '&status=eq.failed', {
          method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { status: 'sending' }
        });
        if (!retry.ok) throw new Error();
        if (!(await retry.json()).length) return { sent: false, skipped: true };
      }
    } catch {
      console.error('mail event claim unavailable', eventType);
      return { sent: false, skipped: false, error: 'Mail event claim unavailable' };
    }
  }
  let submitted = false;
  try {
    const resolvedType = (eventType === 'account_suspended' && variables.ai_reason) ? 'account_suspended_ai' : eventType;
    const tpl = await resolveTemplate(env, resolvedType);
    const vars = {
      appeal_url: 'https://gpaway.cn/account/appeal',
      reason_note: '经 GPAway 团队人工核查处理',
      ...variables
    };
    const message = {
      to,
      from: tpl.from_address || FROM_NO_REPLY,
      replyTo,
      subject: renderTemplateString(tpl.subject, vars),
      html: require('./mail-copy').renderBody(resolvedType, tpl.html_body, vars, 'zh'),
      ...require('./mail-copy').localized(resolvedType, lang || await require('./mail-locale').recipientLang(env, to), vars)
    };
    submitted = true;
    const useResend = useDeletionMail(eventType);
    const data = useResend ? await sendRawTransactionalEmail({ ...message, purpose: eventType })
      : await sendViaAliyunDirectMail(message);
    await finish({ status: 'sent', resend_id: data.id });
    return { sent: true, skipped: false, id: data.id, provider: useResend ? 'resend' : 'aliyun-dm' };
  } catch (err) {
    const status = !submitted || err.rejected ? 'failed' : 'unknown';
    await finish({ status });
    console.error('mail event', eventType, status, mailError(err));
    return { sent: false, skipped: false, status: err?.status || 502, error: mailError(err) };
  }
}

// 发送事务邮件。
async function sendRawTransactionalEmail({ to, from = FROM_NO_REPLY, replyTo, subject, html, text, purpose }) {
  if (isNoReplyAddress(from) && !useDeletionMail(purpose)) {
    return sendViaAliyunDirectMail({ to, from, replyTo, subject, html, text });
  }
  const mailKey = resendKey();
  if (!mailKey) throw new Error('Missing Resend inbox API key');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + mailKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from,
      to: [to],
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject,
      ...(html ? { html } : {}),
      ...(text ? { text } : {})
    }),
    signal: AbortSignal.timeout(10000)
  });
  const result = await res.json().catch(() => null);
  // 发信服务必须返回受理编号。仅记录 HTTP 状态，不保留收件人、验证码或服务商正文。
  if (!res.ok || typeof result?.id !== 'string' || !result.id.trim()) {
    const error = new Error('Mail not confirmed');
    error.code = 'resend_http_' + res.status;
    error.status = res.status;
    error.rejected = res.status >= 400 && res.status < 500;
    throw error;
  }
  return { id: result.id };
}

module.exports = {
  FROM_NO_REPLY,
  FROM_SUPPORT,
  FROM_PRIVACY,
  DEFAULT_TEMPLATES,
  escapeHtml,
  renderEmailButton,
  mailConfigured,
  signAppealToken,
  verifyAppealToken,
  wrapEmailLayout,
  renderMajorChangeCodeEmail,
  renderDeleteAccountCodeEmail,
  renderAdminAuthorizeCodeEmail,
  renderTemplateString,
  resolveTemplate,
  sendViaAliyunDirectMail,
  sendAutomatedEmail,
  sendRawTransactionalEmail
};
