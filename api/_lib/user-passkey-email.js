/**
 * 用户端通行密钥（Passkey）自动化事务邮件模板模块
 * 严格拆分首次设置、重置、关闭及管理员人工操作模板，禁止一模多用。
 */
const { wrapEmailLayout, escapeHtml } = require('./email');

const SERIF_FONT = "'Times New Roman', Times, 'Songti SC', SimSun, STSong, 'Noto Serif SC', serif";

// 生成通行密钥绑定验证码邮件。
function renderUserPasskeyBindCodeEmail(email, token) {
  return wrapEmailLayout(
    '确认设置通行密钥',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在为 GPAway 账号首次设置通行密钥。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">请回到 GPAway 设置页面，输入下方验证码以继续创建通行密钥：</td></tr>
    <tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:4px;">验证码</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">${escapeHtml(token)}</td></tr>`,
    {
      preheader: '请回到 GPAway 输入验证码以确认设置通行密钥。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。如果这不是您本人发起的请求，请忽略本邮件并尽快修改登录密码，同时联系 support@gpaway.cn。'
    }
  );
}

// 生成通行密钥重置验证码邮件。
function renderUserPasskeyResetCodeEmail(email, token) {
  return wrapEmailLayout(
    '确认重置通行密钥',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在申请重置 GPAway 账号的通行密钥。完成后原有通行密钥将立即失效，并重新签发备用恢复码。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">请回到 GPAway 设置页面，输入下方验证码以继续重置通行密钥：</td></tr>
    <tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:4px;">验证码</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">${escapeHtml(token)}</td></tr>`,
    {
      preheader: '请回到 GPAway 输入验证码以确认重置通行密钥。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。如果这不是您本人发起的请求，请勿输入验证码并尽快修改登录密码，同时联系 support@gpaway.cn。'
    }
  );
}

// 生成停用通行密钥验证码邮件。
function renderUserPasskeyDisableCodeEmail(email, token) {
  return wrapEmailLayout(
    '确认关闭通行密钥登录',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在申请关闭 GPAway 账号的通行密钥登录功能。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">关闭后将无法使用通行密钥快捷登录。如确认由您本人操作，请输入下方验证码：</td></tr>
    <tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:4px;">验证码</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">${escapeHtml(token)}</td></tr>`,
    {
      preheader: '请回到 GPAway 输入验证码以确认关闭通行密钥登录。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。如果这不是您本人发起的请求，请勿输入验证码并尽快修改登录密码。'
    }
  );
}

// 通知用户已绑定通行密钥。
function renderUserPasskeyBoundNoticeEmail(email, timeStr) {
  return wrapEmailLayout(
    '已设置通行密钥',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号已成功设置通行密钥，登录保护已生效。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">设置时间：${escapeHtml(timeStr)}<br>当前状态：通行密钥登录已开启</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">请务必妥善离线保存系统签发的备用恢复码，以便在无法验证时恢复访问。您可在 GPAway「设置 → 通行密钥」中随时开启、关闭或重置。</td></tr>`,
    {
      preheader: '您的 GPAway 账号已成功设置通行密钥。',
      securityNote: '如果这不是您本人进行的操作，请立即登录 GPAway 修改密码并联系 support@gpaway.cn 说明情况。'
    }
  );
}

// 通知用户已重置通行密钥。
function renderUserPasskeyResetNoticeEmail(email, timeStr) {
  return wrapEmailLayout(
    '通行密钥已重置',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号已成功重置通行密钥，原有通行密钥已同时失效。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#4a3f32; background-color:#f4efe3; border-left:3px solid #7a2a25;">重置时间：${escapeHtml(timeStr)}<br>旧通行密钥：已全部失效<br>当前状态：通行密钥登录已开启</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">系统已为您重新签发离线备用恢复码，原有恢复码已同时作废。请妥善离线保存新恢复码。</td></tr>`,
    {
      preheader: '您的 GPAway 通行密钥已重置，原有通行密钥已失效。',
      securityNote: '如果这不是您本人进行的操作，说明您的账号存在安全风险，请立即修改登录密码并联系 support@gpaway.cn。'
    }
  );
}

// 通知用户已停用通行密钥。
function renderUserPasskeyDisabledNoticeEmail(email, timeStr) {
  return wrapEmailLayout(
    '通行密钥登录已关闭',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号已关闭通行密钥登录功能。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;">操作时间：${escapeHtml(timeStr)}<br>当前状态：通行密钥登录已关闭</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">您已设置的通行密钥仍保留在设置中，如需重新启用保护，可在「设置 → 通行密钥」中随时一键开启。</td></tr>`,
    {
      preheader: '您的 GPAway 账号已关闭通行密钥登录功能。',
      securityNote: '如果这不是您本人进行的操作，请立即修改登录密码并重新开启通行密钥登录，如有疑问请联系 support@gpaway.cn。'
    }
  );
}

// 生成删除通行密钥验证码邮件。
function renderUserPasskeyDeleteCodeEmail(email, token) {
  return wrapEmailLayout(
    '确认删除通行密钥',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您正在申请永久删除 GPAway 账号下的通行密钥凭据。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:0 0 36px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">删除后该通行密钥将永久失效，无法再用于登录。如确认由您本人操作，请输入下方验证码：</td></tr>
    <tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:4px;">验证码</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">${escapeHtml(token)}</td></tr>`,
    {
      preheader: '请回到 GPAway 输入验证码以确认永久删除通行密钥。',
      securityNote: '验证码 5 分钟内有效，请勿将验证码转发或告知任何人。如果这不是您本人发起的请求，请勿输入验证码并尽快修改登录密码，同时联系 support@gpaway.cn。'
    }
  );
}

// 通知用户已删除通行密钥。
function renderUserPasskeyRemovedNoticeEmail(email, timeStr) {
  return wrapEmailLayout(
    '通行密钥已删除',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">您的 GPAway 账号已删除通行密钥凭据。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;">操作时间：${escapeHtml(timeStr)}<br>变更内容：已删除通行密钥</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">被删除的通行密钥已永久失效。如需继续使用通行密钥快捷登录，您可随时在 GPAway 隐私门户或设置中重新添加。</td></tr>`,
    {
      preheader: '您的 GPAway 账号已删除通行密钥凭据。',
      securityNote: '如果这不是您本人进行的操作，请立即修改登录密码并检查账号安全，同时联系 support@gpaway.cn。'
    }
  );
}

// 生成管理员移除密钥通知。
function renderAdminPasskeyRemovedNoticeEmail(email, timeStr, reason) {
  const safeReason = escapeHtml(reason || '经 GPAway 团队人工核查处理');
  return wrapEmailLayout(
    '通行密钥已由管理员删除',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">GPAway 团队已通过人工处理为您删除了账号下的通行密钥凭据。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;">操作时间：${escapeHtml(timeStr)}<br>处理方式：GPAway 团队人工处理<br>操作说明：${safeReason}</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">被删除的通行密钥已失效。如需继续使用通行密钥登录，您可随时前往「设置 → 通行密钥」重新设置。</td></tr>`,
    {
      preheader: '您的 GPAway 通行密钥已由管理员人工删除。',
      securityNote: '如果您未向 GPAway 申请协助或对此操作存在疑问，请立即修改登录密码并发送邮件至 support@gpaway.cn 说明情况。'
    }
  );
}

// 生成管理员停用密钥通知。
function renderAdminPasskeyDisabledNoticeEmail(email, timeStr, reason) {
  const safeReason = escapeHtml(reason || '经 GPAway 团队人工核查处理');
  return wrapEmailLayout(
    '通行密钥登录已由管理员关闭',
    `<tr><td align="left" style="padding:0 0 6px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#4a3f32;">GPAway 团队已通过人工处理为您关闭了账号的通行密钥登录功能。账号邮箱：</td></tr>
    <tr><td align="left" style="padding:0 0 22px 0; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">${escapeHtml(email)}</td></tr>
    <tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:#7a2a25; background-color:#f4efe3; border-left:3px solid #7a2a25;">操作时间：${escapeHtml(timeStr)}<br>处理方式：GPAway 团队人工处理<br>操作说明：${safeReason}</td></tr>
    <tr><td align="left" style="padding:20px 0 0 0; font-family:${SERIF_FONT}; font-size:15px; line-height:26px; color:#4a3f32;">您已绑定的通行密钥仍保留在设置中，如需重新启用保护，可随时在「设置 → 通行密钥」中一键开启。</td></tr>`,
    {
      preheader: '您的 GPAway 通行密钥登录已由管理员人工关闭。',
      securityNote: '如果您未向 GPAway 申请协助或对此操作存在疑问，请立即修改登录密码并发送邮件至 support@gpaway.cn 说明情况。'
    }
  );
}

module.exports = {
  renderUserPasskeyBindCodeEmail,
  renderUserPasskeyResetCodeEmail,
  renderUserPasskeyDisableCodeEmail,
  renderUserPasskeyDeleteCodeEmail,
  renderUserPasskeyBoundNoticeEmail,
  renderUserPasskeyResetNoticeEmail,
  renderUserPasskeyDisabledNoticeEmail,
  renderUserPasskeyRemovedNoticeEmail,
  renderAdminPasskeyRemovedNoticeEmail,
  renderAdminPasskeyDisabledNoticeEmail
};