/* GPAway's email layout: shared by transactional mail, campaigns and the sandboxed browser preview.
 * Only trusted callers may supply HTML rows. Escape untrusted content before calling these helpers.
 */
;(function (root) {
'use strict'
const SERIF_FONT = "'Times New Roman', Times, 'Songti SC', SimSun, STSong, 'Noto Serif SC', serif";
const DEFAULT_SECURITY_NOTE = 'GPAway 团队不会以任何方式向您索取密码或验证码，也不会索取您的学校教务账号或密码。';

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
function renderEmailButton(href, label, { external = false } = {}) {
  const safeHref = escapeHtml(href);
  const safeLabel = escapeHtml(label);
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;"><tr><td align="center" bgcolor="#7a2a25" style="background-color:#7a2a25; border-radius:4px;"><a class="gp-cta-btn" href="${safeHref}" target="_blank"${external ? ' rel="noopener noreferrer"' : ''} style="display:inline-block; padding:7px 15px; font-family:${SERIF_FONT}; font-size:15px; line-height:20px; color:#fcf9f2; text-decoration:none; border-bottom:0; letter-spacing:1px;"><span style="color:#fcf9f2; text-decoration:none; border-bottom:0;">${safeLabel}</span></a></td></tr></table>`;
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
<title>${escapeHtml(options.documentTitle || title)}</title>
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
        ${options.omitGreeting ? '' : `<tr>
          <td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">
            ${escapeHtml(greeting)}
          </td>
        </tr>`}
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
        ${options.omitAutoSenderNote ? '' : `<tr>
          <td align="left" style="padding:8px 0 0 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#6f634b;">
            ${en ? 'This automated email was sent by no-reply@gpaway.cn. Please do not reply.' : tc ? '此郵件由系統自動傳送（no-reply@gpaway.cn），請勿直接回覆。' : '此邮件由系统自动发送（no-reply@gpaway.cn），请勿直接回复。'}
          </td>
        </tr>`}${options.footerRowsHtml || ''}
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
const api = { SERIF_FONT, DEFAULT_SECURITY_NOTE, escapeHtml, renderEmailButton, wrapEmailLayout };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.GPAwayEmailLayout = api;
})(globalThis)
