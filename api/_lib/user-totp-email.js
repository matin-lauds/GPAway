/**
 * 用户端动态验证器（TOTP 2FA）邮件模板模块
 * 严格拆分首次绑定、重置、关闭、本人移除及管理员人工操作模板，禁止一模多用。
 */
const { wrapEmailLayout, sendRawTransactionalEmail, FROM_NO_REPLY, escapeHtml } = require('./email');

const SERIF_FONT = "'Times New Roman', Times, 'Songti SC', SimSun, STSong, 'Noto Serif SC', serif";

// 生成验证器绑定验证码邮件。
function renderUserTotpBindCodeEmail(email, token) {
  return wrapEmailLayout(
    '确认绑定动态验证器',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在为 GPAway 账号首次绑定动态验证器（支持 Okta Verify、Microsoft Authenticator、Google Authenticator 等）。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">请回到 GPAway 设置页面，输入下方验证码以继续生成绑定二维码：</td></tr>
    <tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:4px;">验证码</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">${escapeHtml(token)}</td></tr>`,
    {
      preheader: '请回到 GPAway 输入验证码以确认绑定动态验证器。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。GPAway 团队不会以任何方式向您索取密码或验证码。如果这不是您本人发起的请求，请忽略本邮件并尽快修改登录密码。'
    }
  );
}

// 生成验证器重置验证码邮件。
function renderUserTotpResetCodeEmail(email, token) {
  return wrapEmailLayout(
    '确认重置动态验证器',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在申请重置 GPAway 账号的动态验证器。完成后原有验证器将立即作废，并签发全新的备用恢复码。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">请回到 GPAway 设置页面，输入下方验证码以继续重置：</td></tr>
    <tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:4px;">验证码</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">${escapeHtml(token)}</td></tr>`,
    {
      preheader: '请回到 GPAway 输入验证码以确认重置动态验证器。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。如果这不是您本人发起的请求，请勿输入验证码并立即修改登录密码，同时联系 support@gpaway.cn。'
    }
  );
}

// 生成停用验证器验证码邮件。
function renderUserTotpDisableCodeEmail(email, token) {
  return wrapEmailLayout(
    '确认关闭登录动态验证',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在申请关闭 GPAway 账号的登录动态验证（2FA）保护。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">关闭后登录将不再校验动态验证码。如确认由您本人操作，请输入下方验证码：</td></tr>
    <tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:4px;">验证码</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">${escapeHtml(token)}</td></tr>`,
    {
      preheader: '请回到 GPAway 输入验证码以确认关闭登录动态验证。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。如果这不是您本人发起的请求，请勿输入验证码，您的动态验证保护不会关闭，同时请立即修改登录密码。'
    }
  );
}

// 生成备用登录验证码邮件。
function renderUserTotpLoginFallbackCodeEmail(email, token) {
  return wrapEmailLayout(
    '登录安全验证码',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在通过备用邮箱验证码完成 GPAway 账号登录验证。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">请回到 GPAway 登录页面，输入下方 6 位验证码以完成登录：</td></tr>
    <tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:4px;">登录验证码</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">${escapeHtml(token)}</td></tr>`,
    {
      preheader: '请回到 GPAway 输入备用邮箱验证码以完成登录。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。如果这不是您本人正在尝试登录，说明您的密码可能已泄露，请立即修改登录密码并检查账号安全。'
    }
  );
}

// 通知用户已绑定验证器。
function renderUserTotpBoundNoticeEmail(email, label, timeStr) {
  return wrapEmailLayout(
    '已绑定动态验证器',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号已成功绑定新的动态验证器，登录动态验证保护已开启。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">验证器名称：<strong>${escapeHtml(label)}</strong><br>绑定时间：${escapeHtml(timeStr)}<br>当前状态：登录动态验证已开启</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">请妥善离线保存系统签发的备用恢复码，您可在 GPAway「设置 → 动态验证器」中随时开启、关闭或重置。</td></tr>`,
    {
      preheader: '您的 GPAway 账号已成功绑定动态验证器。',
      securityNote: '如果这不是您本人进行的操作，请立即登录 GPAway 修改密码并移除该验证器，同时联系 support@gpaway.cn。'
    }
  );
}

// 通知用户已重置验证器。
function renderUserTotpResetNoticeEmail(email, label, timeStr) {
  return wrapEmailLayout(
    '动态验证器已重置',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号已成功重置动态验证器，原有验证器已全部作废。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">新验证器：<strong>${escapeHtml(label)}</strong><br>重置时间：${escapeHtml(timeStr)}<br>旧验证器：已全部作废</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">系统已为您重新签发离线备用恢复码，原有恢复码已同时失效。请妥善离线保存新恢复码。</td></tr>`,
    {
      preheader: '您的 GPAway 动态验证器已重置，旧验证器已作废。',
      securityNote: '如果这不是您本人进行的操作，说明您的账号存在安全风险，请立即修改登录密码并联系 support@gpaway.cn。'
    }
  );
}

// 通知用户已停用验证器。
function renderUserTotpDisabledNoticeEmail(email, timeStr) {
  return wrapEmailLayout(
    '登录动态验证已关闭',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号已关闭登录动态验证（2FA）功能。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;">操作时间：${escapeHtml(timeStr)}<br>当前状态：登录动态验证已关闭</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">您已绑定的验证器仍保留在设置中，如需重新启用保护，可在「设置 → 动态验证器」中随时一键开启。</td></tr>`,
    {
      preheader: '您的 GPAway 账号已关闭登录动态验证功能。',
      securityNote: '如果这不是您本人进行的操作，请立即修改登录密码并重新开启登录动态验证，如有疑问请联系 support@gpaway.cn。'
    }
  );
}

// 通知用户已移除验证器。
function renderUserTotpRemovedNoticeEmail(email, timeStr) {
  return wrapEmailLayout(
    '动态验证器已移除',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号已手动移除一个动态验证器。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;">操作时间：${escapeHtml(timeStr)}<br>变更内容：已移除动态验证器</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">若移除的是最后一个验证器，登录动态验证保护已同步关闭。您可在「设置 → 动态验证器」中随时重新绑定并开启保护。</td></tr>`,
    {
      preheader: '您的 GPAway 账号已移除一个动态验证器。',
      securityNote: '如果这不是您本人进行的操作，请立即修改登录密码并检查账号安全，同时联系 support@gpaway.cn。'
    }
  );
}

// 生成管理员移除验证器通知。
function renderAdminTotpRemovedNoticeEmail(email, timeStr, reason) {
  const safeReason = escapeHtml(reason || '经 GPAway 团队人工核查处理');
  return wrapEmailLayout(
    '动态验证器已由管理员移除',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">GPAway 团队已通过人工处理为您移除了账号下的一个动态验证器。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;">操作时间：${escapeHtml(timeStr)}<br>处理方式：GPAway 团队人工处理<br>操作说明：${safeReason}</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">若移除的是最后一个动态验证器，您的登录动态验证保护已同步关闭。您可以随时前往「设置 → 动态验证器」重新绑定验证器以恢复双重保护。</td></tr>`,
    {
      preheader: '您的 GPAway 动态验证器已由管理员人工移除。',
      securityNote: '如果您未向 GPAway 申请协助或对此操作存在疑问，请立即修改登录密码并发送邮件至 support@gpaway.cn 说明情况。'
    }
  );
}

// 生成管理员停用验证器通知。
function renderAdminTotpDisabledNoticeEmail(email, timeStr, reason) {
  const safeReason = escapeHtml(reason || '经 GPAway 团队人工核查处理');
  return wrapEmailLayout(
    '登录动态验证已由管理员关闭',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">GPAway 团队已通过人工处理为您关闭了账号的登录动态验证（2FA）功能。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;">操作时间：${escapeHtml(timeStr)}<br>处理方式：GPAway 团队人工处理<br>操作说明：${safeReason}</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">您已绑定的验证器仍保留在设置中，如需重新启用双重保护，可随时在「设置 → 动态验证器」中一键开启。</td></tr>`,
    {
      preheader: '您的 GPAway 登录动态验证已由管理员人工关闭。',
      securityNote: '如果您未向 GPAway 申请协助或对此操作存在疑问，请立即修改登录密码并发送邮件至 support@gpaway.cn 说明情况。'
    }
  );
}

// 发送动态验证邮件。
async function sendUserTotpEmail({ to, subject, html }) {
  return sendRawTransactionalEmail({
    to,
    from: FROM_NO_REPLY,
    subject,
    html
  });
}

module.exports = {
  renderUserTotpBindCodeEmail,
  renderUserTotpResetCodeEmail,
  renderUserTotpDisableCodeEmail,
  renderUserTotpLoginFallbackCodeEmail,
  renderUserTotpBoundNoticeEmail,
  renderUserTotpResetNoticeEmail,
  renderUserTotpDisabledNoticeEmail,
  renderUserTotpRemovedNoticeEmail,
  renderAdminTotpRemovedNoticeEmail,
  renderAdminTotpDisabledNoticeEmail,
  sendUserTotpEmail
};
