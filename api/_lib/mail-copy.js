// Full trilingual (en / zh-Hant) adapted email templates matching 1:1 with the Chinese layout.
// Zero em/en dashes in English copy; bulletproof no-underline CTA buttons everywhere.
const SERIF_FONT = "'Times New Roman', Times, 'Songti SC', SimSun, STSong, 'Noto Serif SC', serif";

const risks = {
  ai_input_risk: [
    'Your message in the AI academic assistant triggered a DeepSeek content safety block on independent review.',
    '智慧學業分析中，您提交的訊息在單獨複查時仍觸發 DeepSeek 輸入內容安全攔截。'
  ],
  ai_attachment_risk: [
    'Your message and attachment in the AI academic assistant triggered a DeepSeek content safety block on independent review.',
    '智慧學業分析中，您提交的訊息與附件在單獨複查時仍觸發 DeepSeek 輸入內容安全攔截。'
  ],
  ai_image_risk: [
    'An image you uploaded in the AI academic assistant was blocked by DeepSeek image safety checks.',
    '智慧學業分析中，您上傳的圖片遭到 DeepSeek 圖片安全檢查攔截。'
  ]
};

// 构造段落行。
function pRow(text, pad = '0 0 18px 0', color = '#4a3f32', size = 16, lh = 28) {
  return `<tr><td align="left" style="padding:${pad}; font-family:${SERIF_FONT}; font-size:${size}px; line-height:${lh}px; color:${color};">${text}</td></tr>`;
}

// 构造邮箱行。
function emailRow(pad = '0 0 22px 0') {
  return `<tr><td align="left" style="padding:${pad}; font-family:${SERIF_FONT}; font-size:16px; line-height:28px; color:#2a2118; word-break:break-all;">{{email}}</td></tr>`;
}

// 构造信息框。
function boxRow(linesHtml, color = '#4a3f32') {
  return `<tr><td align="left" style="padding:14px 18px; font-family:${SERIF_FONT}; font-size:14px; line-height:24px; color:${color}; background-color:#f4efe3; border-left:3px solid #7a2a25;">${linesHtml}</td></tr>`;
}

// 构造操作按钮。
function btnRow(href, label, pad = '0') {
  return `<tr><td align="left" style="padding:${pad};">${require('./email').renderEmailButton(href, label)}</td></tr>`;
}

// 构造验证码区块。
function codeBlock(label) {
  return `<tr><td align="left" style="padding:0 0 4px 0; font-family:${SERIF_FONT}; font-size:12px; line-height:20px; color:#8f7d5a; letter-spacing:3px;">${label}</td></tr>
    <tr><td align="left" style="padding:0; font-family:${SERIF_FONT}; font-size:38px; line-height:54px; color:#7a2a25; letter-spacing:6px;">{{code}}</td></tr>`;
}

const DEFAULT_NOTES = {
  en: 'The GPAway team will never ask for your password, verification code, or university portal credentials. If you did not request this action, please reset your password right away and contact support@gpaway.cn.',
  'zh-Hant': 'GPAway 團隊不會以任何方式向您索取密碼或驗證碼，也不會索取您的學校教務帳號或密碼。若這不是您本人的操作，請立即重設密碼並聯絡 support@gpaway.cn。'
};

const APPEAL_NOTES = {
  en: 'Please do not include any password or verification code in your appeal. The GPAway team will never ask for your password, verification code, or university portal credentials.',
  'zh-Hant': '申訴時請勿提供任何密碼或驗證碼。GPAway 團隊不會以任何方式向您索取密碼或驗證碼，也不會索取您的學校教務帳號或密碼。'
};

// 生成邮件模板集。
function buildTemplates() {
  // 创建模板。
  const mk = (enTitle, enPre, enRows, enNote, tcTitle, tcPre, tcRows, tcNote) => ({
    en: { title: enTitle, preheader: enPre, rows: enRows, securityNote: enNote || DEFAULT_NOTES.en },
    'zh-Hant': { title: tcTitle, preheader: tcPre, rows: tcRows, securityNote: tcNote || DEFAULT_NOTES['zh-Hant'] }
  });

  return {
    course_feedback_reward: mk(
      'Course feedback approved',
      'Thank you for helping us keep course information accurate.',
      pRow('We approved your feedback and added 1 day of {{reward_tier}} to the account {{email}}.') +
      pRow('This is reward {{reward_number}} of 7 for this account this calendar month, based on Beijing time.') +
      btnRow('https://gpaway.cn/app#subscription', 'View membership'),
      'The GPAway team will never ask for your password or verification code.',
      '課程回饋已採納',
      '感謝您協助核對課程資訊，會員獎勵已入帳。',
      pRow('您的回饋已通過審核，我們已為帳號 {{email}} 增加了 1 天 {{reward_tier}} 會員時長。') +
      pRow('這是您本月獲得的第 {{reward_number}} 次回饋獎勵。每個帳號每個自然月最多獲得 7 次，以北京時間為準。') +
      btnRow('https://gpaway.cn/app#subscription', '查看會員權益'),
      'GPAway 團隊不會向您索取密碼或驗證碼。您可以在設定中查看會員權益。'
    ),
    password_changed: mk(
      'Password updated',
      'Your GPAway sign-in password has been changed.',
      pRow('Your GPAway account password was successfully updated. Account email:', '0 0 6px 0') +
      emailRow('0 0 20px 0') +
      pRow('If you made this change, no further action is needed. If not, please reset your password immediately and contact support@gpaway.cn.', '0'),
      DEFAULT_NOTES.en,
      '密碼已更新',
      '您的 GPAway 登入密碼已變更。',
      pRow('您的 GPAway 帳號登入密碼已成功變更。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 20px 0') +
      pRow('若這是由您本人操作，無需採取其他動作。若非本人操作，請立即重設密碼並聯絡 support@gpaway.cn。', '0'),
      DEFAULT_NOTES['zh-Hant']
    ),
    account_suspended_manual: mk(
      'Your account has been suspended',
      'Following a manual review by the GPAway team, your account has been suspended. You may submit an appeal.',
      pRow('Following a manual review by the GPAway team, your account has been suspended due to a violation of the Terms of Service or a security concern. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Suspended at: {{suspended_at}}<br>Action type: Manual review by the GPAway team<br>Details: {{reason_note}}') +
      pRow('While suspended, you cannot access main planning features, but your saved courses and grade data remain safe and will not be automatically deleted. If you believe this decision is in error or wish to provide context, submit an appeal below:', '22px 0 22px 0') +
      btnRow('{{appeal_url}}', 'Submit an appeal'),
      APPEAL_NOTES.en,
      '您的帳號已被暫停',
      '經 GPAway 團隊人工核查，您的帳號已被暫停，如有異議可提交申訴。',
      pRow('經 GPAway 團隊人工核查，您的帳號存在違反《服務條款》的使用行為或安全風險，現已暫停存取權限。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('暫停時間：{{suspended_at}}<br>處理方式：GPAway 團隊人工核查<br>原因說明：{{reason_note}}') +
      pRow('暫停期間您將暫時無法使用主站學業規劃功能，但原有儲存的雲端課程與成績資料依然安全，不會被自動刪除。若您認為此次暫停存在誤判，或希望作出說明，請點擊下方按鈕提交帳號申訴：', '22px 0 22px 0') +
      btnRow('{{appeal_url}}', '提交帳號申訴'),
      APPEAL_NOTES['zh-Hant']
    ),
    account_suspended_major_change: mk(
      'Your account has been suspended',
      'Your account was automatically suspended after 3 major changes within 1 month.',
      pRow('Our automated protection system detected 3 major changes on your account within 1 month, triggering the abuse-prevention safeguard in our Terms of Service. Your account access has been paused. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Suspended at: {{suspended_at}}<br>Reason: 3 major changes within 1 month<br>Action type: Automated safeguard') +
      pRow('Your cloud courses and grade records remain safe and will not be automatically deleted. If these changes were made by mistake or for legitimate planning reasons, submit an appeal below to request a manual review:', '22px 0 22px 0') +
      btnRow('{{appeal_url}}', 'Submit an appeal'),
      APPEAL_NOTES.en,
      '您的帳號已被暫停',
      '偵測到 1 個月內頻繁更換主修 3 次，您的帳號已被保護性暫停。',
      pRow('我們的自動化保護系統偵測到您的帳號在 1 個月內頻繁更換了主修 3 次，觸發了《服務條款》中的防濫用保護機制，現已暫停存取權限。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('暫停時間：{{suspended_at}}<br>觸發原因：1 個月內頻繁更換主修 3 次<br>處理方式：自動化保護機制') +
      pRow('暫停期間您的雲端課程與成績資料依然安全，不會被自動刪除。若確係學習規劃需要或誤操作，請點擊下方按鈕提交申訴並說明情況：', '22px 0 22px 0') +
      btnRow('{{appeal_url}}', '提交帳號申訴'),
      APPEAL_NOTES['zh-Hant']
    ),
    account_suspended_ai: mk(
      'Your account has been suspended',
      'Your account was automatically suspended after an AI content safety block.',
      pRow('An AI content safety review triggered a security block, and your GPAway account access has been automatically suspended. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Suspended at: {{suspended_at}}<br>Reason: {{ai_reason_resolved}}<br>Action type: Automated AI safety block') +
      pRow('Your cloud courses and grade records remain safe and will not be automatically deleted. If you believe this block was triggered in error, submit an appeal below with context for your request:', '22px 0 22px 0') +
      btnRow('{{appeal_url}}', 'Submit an appeal'),
      APPEAL_NOTES.en,
      '您的帳號已被暫停',
      '您的 GPAway 帳號因 AI 內容安全攔截被暫停，如有異議可申請人工複核。',
      pRow('Matins 內容安全檢測機制在複核後觸發了安全攔截，系統已自動暫停您的帳號存取權限。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('暫停時間：{{suspended_at}}<br>觸發原因：{{ai_reason_resolved}}<br>處理方式：AI 內容安全自動攔截') +
      pRow('暫停期間您的雲端課程與成績資料依然安全，不會被自動刪除。若您認為此次攔截存在誤判，請點擊下方按鈕說明提問背景並申請人工複核：', '22px 0 22px 0') +
      btnRow('{{appeal_url}}', '提交帳號申訴'),
      APPEAL_NOTES['zh-Hant']
    ),
    account_suspended: mk(
      'Your account has been suspended',
      'Your GPAway account has been suspended. You may submit an appeal.',
      pRow('Your GPAway account has been suspended. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      pRow('Our automated system detected usage that violated the GPAway Terms of Service. While suspended, you cannot access related services.', '0 0 22px 0') +
      pRow('If you believe this was a mistake, you can request a review using the button below:', '0 0 22px 0') +
      btnRow('{{appeal_url}}', 'Submit an appeal'),
      APPEAL_NOTES.en,
      '您的帳號已被暫停',
      '您的 GPAway 帳號已被暫停，如有異議可提交申訴。',
      pRow('您的 GPAway 帳號已被暫停。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      pRow('我們的自動化程序偵測到該帳號的使用行為違反了 GPAway 的使用者協議。帳號暫停期間，您將無法繼續使用相關服務。', '0 0 22px 0') +
      pRow('若您認為這是誤判，可以提交申訴。請點擊下方按鈕，在申訴頁面填寫帳號電子郵件與申訴理由：', '0 0 22px 0') +
      btnRow('{{appeal_url}}', '提交申訴'),
      APPEAL_NOTES['zh-Hant']
    ),
    appeal_submitted: mk(
      'Appeal received',
      'We have received your account appeal and will email you the outcome.',
      pRow('We have received your appeal for the following GPAway account:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Appeal ID: {{appeal_id}}<br>Submitted at: {{submitted_at}}<br>Estimated review time: about 3 days') +
      pRow('A member of the GPAway team will review your appeal alongside your account activity and email the decision to this address. Your account remains suspended during the review, and you do not need to submit another appeal.', '22px 0 22px 0') +
      pRow('If you did not submit this appeal, please email support@gpaway.cn.', '0'),
      DEFAULT_NOTES.en,
      '已收到您的申訴',
      '我們已收到您的帳號申訴，處理結果將透過電子郵件通知。',
      pRow('我們已收到您對以下 GPAway 帳號提交的申訴請求：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('申訴編號：{{appeal_id}}<br>提交時間：{{submitted_at}}<br>預計審核週期：約 3 天') +
      pRow('GPAway 團隊將結合您的申訴說明與帳號活動紀錄進行人工複核，處理結果將傳送至此信箱。複核期間帳號將保持暫停狀態，您無需重複提交。', '22px 0 22px 0') +
      pRow('若您沒有提交過申訴，請傳送郵件至 support@gpaway.cn。', '0'),
      DEFAULT_NOTES['zh-Hant']
    ),
    appeal_approved: mk(
      'Appeal approved',
      'Your account appeal has been approved and the suspension has been lifted.',
      pRow('After manual review, we have approved your appeal for the following GPAway account:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Appeal ID: {{appeal_id}}<br>Reviewed at: {{reviewed_at}}<br>Review note: {{decision_note}}') +
      pRow('The previous suspension has been overturned. You will receive a separate confirmation once full access is restored. We apologize for the inconvenience.', '22px 0 0 0'),
      DEFAULT_NOTES.en,
      '申訴已通過',
      '您的帳號申訴已通過審核，此前的暫停決定已被撤銷。',
      pRow('經人工複核，我們已通過您對以下 GPAway 帳號提交的申訴：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('申訴編號：{{appeal_id}}<br>審核時間：{{reviewed_at}}<br>審核意見：{{decision_note}}') +
      pRow('此前的暫停決定已被撤銷。帳號恢復後，我們會另發郵件通知您。對此帶來的困擾，我們深表歉意。', '22px 0 0 0'),
      DEFAULT_NOTES['zh-Hant']
    ),
    appeal_rejected: mk(
      'Appeal declined',
      'Your account appeal was declined and your account remains suspended.',
      pRow('After manual review, your appeal for the following GPAway account was declined:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Appeal ID: {{appeal_id}}<br>Reviewed at: {{reviewed_at}}<br>Review note: {{decision_reason}}') +
      pRow('The previous suspension decision remains in effect.', '22px 0 22px 0') +
      pRow('If you have new context or supporting details, please email support@gpaway.cn and include your account email.', '0'),
      APPEAL_NOTES.en,
      '申訴未通過',
      '您的帳號申訴未通過，帳號將繼續保持暫停。',
      pRow('經人工複核，您對以下 GPAway 帳號提交的申訴未獲通過：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('申訴編號：{{appeal_id}}<br>審核時間：{{reviewed_at}}<br>審核說明：{{decision_reason}}') +
      pRow('我們維持此前的暫停決定，該帳號將繼續保持暫停狀態。', '22px 0 22px 0') +
      pRow('若您有新的情況或補充資料，可以傳送郵件至 support@gpaway.cn，並寫明帳號電子郵件。', '0'),
      APPEAL_NOTES['zh-Hant']
    ),
    account_restored_manual: mk(
      'Your account has been restored',
      'Following a manual review by the GPAway team, your account access has been restored.',
      pRow('Following a manual review by the GPAway team, we have manually lifted the suspension and restored normal access to your account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Restored at: {{restored_at}}<br>Action type: Manual restoration by the GPAway team<br>Details: {{reason_note}}') +
      pRow('You can now sign back in to GPAway and continue managing your courses and degree plan:', '22px 0 22px 0') +
      btnRow('https://gpaway.cn/app', 'Return to GPAway'),
      DEFAULT_NOTES.en,
      '您的帳號已恢復正常',
      '經 GPAway 團隊人工核查，您的帳號已恢復正常使用。',
      pRow('經 GPAway 團隊人工核查，我們已為您手動解除暫停狀態，恢復帳號的正常存取權限。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('恢復時間：{{restored_at}}<br>處理方式：GPAway 團隊人工恢復<br>說明：{{reason_note}}') +
      pRow('您現在可以重新登入 GPAway 繼續規劃課程與學業進度：', '22px 0 22px 0') +
      btnRow('https://gpaway.cn/app', '返回 GPAway'),
      DEFAULT_NOTES['zh-Hant']
    ),
    account_restored: mk(
      'Account restored',
      'Your GPAway account has been restored following your approved appeal.',
      pRow('Your GPAway account has been restored after your appeal was approved. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Restored at: {{restored_at}}<br>Status: Normal access restored') +
      pRow('You can now sign back in and continue using GPAway:', '22px 0 22px 0') +
      btnRow('https://gpaway.cn/app', 'Return to GPAway'),
      DEFAULT_NOTES.en,
      '帳號已恢復',
      '您的 GPAway 帳號已恢復正常。',
      pRow('您的 GPAway 帳號申訴通過後已恢復正常使用。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('恢復時間：{{restored_at}}<br>目前狀態：已恢復正常存取') +
      pRow('您現在可以重新登入並繼續使用 GPAway：', '22px 0 22px 0') +
      btnRow('https://gpaway.cn/app', '返回 GPAway'),
      DEFAULT_NOTES['zh-Hant']
    ),
    export_completed: mk(
      'Data export ready',
      'Your approved GPAway data export is ready to download.',
      pRow('Your GPAway data export request has been approved and is ready to download. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Export ID: {{export_id}}<br>Available until: {{expires_at}} (UTC+8)') +
      pRow('Use the button below to open the Privacy Portal and generate a secure download link:', '22px 0 22px 0') +
      btnRow('{{download_url}}', 'Download data') +
      pRow('Each signed download link remains valid for up to 15 minutes, and the export file expires on {{expires_at}} (UTC+8).', '14px 0 0 0', '#7a6e5a', 13, 24),
      'Your export archive contains personal data. Store it safely and do not forward the download link. If you did not request this export, change your password right away and contact support@gpaway.cn.',
      '資料匯出已完成',
      '您的資料匯出檔案已準備就緒，請在有效期內下載。',
      pRow('您申請匯出的 GPAway 帳號資料已通過審核並準備就緒。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('匯出編號：{{export_id}}<br>有效期至：{{expires_at}}（UTC+8）') +
      pRow('請點擊下方按鈕前往隱私門戶簽發安全下載連結：', '22px 0 22px 0') +
      btnRow('{{download_url}}', '下載資料') +
      pRow('單次簽名下載連結最長有效 15 分鐘，且匯出檔案將於 {{expires_at}} 失效。', '14px 0 0 0', '#7a6e5a', 13, 24),
      '匯出檔案包含您的個人資料，請妥善保管，請勿轉發下載連結。若這不是您本人的操作，請立即修改密碼，並傳送郵件至 support@gpaway.cn。GPAway 團隊不會以任何方式向您索取密碼或驗證碼。'
    ),
    export_failed: mk(
      'Data export failed',
      'We could not complete your data export. Please try again shortly.',
      pRow('We were unable to generate the data export archive for your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Export ID: {{export_id}}<br>Failed at: {{failed_at}}<br>Details: {{error_message}}', '#7a2a25') +
      pRow('This may be caused by a temporary issue. Please return to the Privacy Portal and submit a new export request:', '22px 0 22px 0') +
      btnRow('https://privacy.gpaway.cn/portal/export', 'Open Privacy Portal', '0 0 22px 0') +
      pRow('If this continues to fail, please email support@gpaway.cn with your account email and export ID.', '0'),
      DEFAULT_NOTES.en,
      '資料匯出失敗',
      '您的資料匯出未能完成，請稍後重試。',
      pRow('您申請匯出的 GPAway 帳號資料未能成功產生。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('匯出編號：{{export_id}}<br>失敗時間：{{failed_at}}<br>說明：{{error_message}}', '#7a2a25') +
      pRow('這可能是系統暫時異常導致的。請稍後回到隱私門戶重新發起匯出申請：', '22px 0 22px 0') +
      btnRow('https://privacy.gpaway.cn/portal/export', '前往隱私門戶', '0 0 22px 0') +
      pRow('若多次失敗，請傳送郵件至 support@gpaway.cn，並寫明帳號電子郵件與匯出編號。', '0'),
      DEFAULT_NOTES['zh-Hant']
    ),
    account_deleted: mk(
      'Account deleted',
      'Your GPAway account and associated cloud data have been permanently deleted.',
      pRow('Your GPAway account and associated cloud data have been permanently deleted at your request. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Deleted at: {{deleted_at}}<br>{{google_revoke_note}}') +
      pRow('This action cannot be undone. You may register a new account using the same email address in the future, but previously deleted data cannot be recovered.', '22px 0 22px 0') +
      pRow('For data and privacy questions, please email privacy@gpaway.cn.', '0'),
      'If you did not request account deletion, please contact support@gpaway.cn immediately. The GPAway team will never ask for your password, verification code, or university portal credentials.',
      '帳號已刪除',
      '您的 GPAway 帳號及雲端資料已永久刪除。',
      pRow('您的 GPAway 帳號及關聯雲端資料已按您的請求永久刪除。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('刪除時間：{{deleted_at}}<br>{{google_revoke_note}}') +
      pRow('此操作無法撤銷。如需繼續使用 GPAway，您可以使用同一電子郵件重新註冊新帳號，但無法找回已刪除的資料。', '22px 0 22px 0') +
      pRow('資料與隱私相關問題，請傳送郵件至 privacy@gpaway.cn。', '0'),
      '若這不是您本人的操作，請立即傳送郵件至 support@gpaway.cn。GPAway 團隊不會以任何方式向您索取密碼或驗證碼，也不會索取您的學校教務帳號或密碼。'
    ),
    terms_updated: mk(
      'Updated terms and policies',
      'GPAway has updated its Terms of Service and Privacy Policy.',
      pRow('We have updated the GPAway Terms of Service and Privacy Policy. The updated documents take effect on {{effective_date}}.', '0 0 12px 0') +
      boxRow('Key updates: {{summary}}') +
      pRow('Please review the full documents before the effective date:', '22px 0 22px 0') +
      btnRow('https://gpaway.cn/legal/terms', 'Review full terms') +
      pRow('Continuing to use GPAway after the effective date means you accept the updated terms. If you do not agree, you can delete your account in the Privacy Portal.', '22px 0 0 0', '#7a6e5a', 13, 24),
      DEFAULT_NOTES.en,
      '重要條款更新',
      'GPAway 的服務條款與隱私權政策即將更新，請查閱。',
      pRow('我們更新了 GPAway 的服務條款與隱私權政策，新條款將於 {{effective_date}} 生效。', '0 0 12px 0') +
      boxRow('主要變更：{{summary}}') +
      pRow('請在生效前查閱完整條款：', '22px 0 22px 0') +
      btnRow('https://gpaway.cn/legal/terms', '查看完整條款') +
      pRow('生效日期之後繼續使用 GPAway，即表示您同意更新後的條款。若您不同意，可以在隱私門戶中刪除帳號。', '22px 0 0 0', '#7a6e5a', 13, 24),
      DEFAULT_NOTES['zh-Hant']
    ),
    MajorChangeCode: mk(
      'Confirm your change of major',
      'Enter this verification code in GPAway to confirm changing your major.',
      pRow('You requested to change the major on your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('Return to GPAway and enter the verification code below to confirm this change:', '0 0 36px 0') +
      codeBlock('VERIFICATION CODE'),
      'This code expires in 5 minutes. Do not share it with anyone. If you did not request this change, ignore this email and your major will remain unchanged.',
      '確認更換主修',
      '請回到 GPAway 輸入驗證碼以確認更換主修。',
      pRow('您正在更換 GPAway 帳號的主修。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('請回到 GPAway，輸入下方驗證碼以確認此次更換：', '0 0 36px 0') +
      codeBlock('驗證碼'),
      '驗證碼 5 分鐘內有效，請勿將驗證碼轉發或告知任何人。若這不是您本人發起的請求，請忽略本郵件，您的主修不會被更改。'
    ),
    DeleteAccountCode: mk(
      'Confirm permanent account deletion',
      'Enter this code to confirm permanent deletion of your GPAway account. This cannot be undone.',
      pRow('You are about to permanently delete your GPAway account and all cloud data. This action cannot be undone. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('Your account is still active. Only enter this code in the Privacy Portal if you want to confirm permanent deletion.', '0 0 36px 0') +
      codeBlock('VERIFICATION CODE'),
      'This code expires in 5 minutes. Do not share it with anyone. If you did not request deletion, do not enter this code, change your password right away, and contact support@gpaway.cn.',
      '確認永久刪除帳號',
      '請回到 GPAway 輸入驗證碼以確認刪除帳號。此操作無法撤銷。',
      pRow('您正在刪除 GPAway 帳號，帳號及雲端資料將被永久刪除，此操作無法撤銷。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('帳號尚未刪除。請僅在隱私入口網站輸入下方驗證碼，並確認永久刪除。', '0 0 36px 0') +
      codeBlock('驗證碼'),
      '驗證碼 5 分鐘內有效，請勿將驗證碼轉發或告知任何人。若這不是您本人發起的請求，請勿輸入驗證碼，立即修改密碼並聯絡 support@gpaway.cn。'
    ),
    AdminAuthorizeCode: mk(
      'Administrator authorization',
      'Use this verification code only to authorize administrator authenticator setup.',
      pRow('You are creating an authorization in the GPAway Admin Console. Administrator email:', '0 0 6px 0') +
      emailRow('0 0 18px 0') +
      boxRow('<strong>Administrator action</strong>. This code is strictly for administrator confirmation.', '#7a2a25') +
      pRow('Return to the Admin Console and enter the code below to confirm:', '22px 0 36px 0') +
      codeBlock('ADMIN CODE'),
      'This code expires in 5 minutes. Never share it with anyone. If you did not initiate this request, ignore this email and review your account security.',
      '管理員操作確認',
      '管理員操作：請輸入驗證碼以確認建立授權。',
      pRow('您正在 GPAway 管理後台建立授權。管理員電子郵件：', '0 0 6px 0') +
      emailRow('0 0 18px 0') +
      boxRow('<strong>管理員操作</strong>　此操作僅限管理員本人確認', '#7a2a25') +
      pRow('請回到管理後台，輸入下方驗證碼以確認此次操作：', '22px 0 36px 0') +
      codeBlock('管理員驗證碼'),
      '驗證碼 5 分鐘內有效，請勿將驗證碼轉發或告知任何人。若這不是您本人發起的請求，請忽略本郵件並留意帳號安全。'
    ),
    UserTotpBindCode: mk(
      'Confirm authenticator setup',
      'Enter this code in GPAway to set up a new authenticator app.',
      pRow('You are setting up an authenticator app (such as Okta Verify, Microsoft Authenticator, or Google Authenticator) for the first time on your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('Return to GPAway Settings and enter the verification code below to continue generating your QR code:', '0 0 36px 0') +
      codeBlock('VERIFICATION CODE'),
      DEFAULT_NOTES.en,
      '確認綁定動態驗證器',
      '請回到 GPAway 輸入驗證碼以確認綁定動態驗證器。',
      pRow('您正在為 GPAway 帳號首次綁定動態驗證器（支援 Okta Verify、Microsoft Authenticator、Google Authenticator 等）。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('請回到 GPAway 設定頁面，輸入下方驗證碼以繼續產生綁定 QR Code：', '0 0 36px 0') +
      codeBlock('驗證碼'),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserTotpResetCode: mk(
      'Confirm authenticator reset',
      'Enter this code in GPAway to reset your authenticator app.',
      pRow('You requested to reset the authenticator app on your GPAway account. Once completed, your previous authenticator will be invalidated and new recovery codes will be issued. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('Return to GPAway Settings and enter the verification code below to continue resetting:', '0 0 36px 0') +
      codeBlock('VERIFICATION CODE'),
      DEFAULT_NOTES.en,
      '確認重設動態驗證器',
      '請回到 GPAway 輸入驗證碼以確認重設動態驗證器。',
      pRow('您正在申請重設 GPAway 帳號的動態驗證器。完成後原有驗證器將立即作廢，並簽發全新的備用復原碼。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('請回到 GPAway 設定頁面，輸入下方驗證碼以繼續重設：', '0 0 36px 0') +
      codeBlock('驗證碼'),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserTotpDisableCode: mk(
      'Confirm disabling two-factor authentication',
      'Enter this code in GPAway to turn off two-factor authentication.',
      pRow('You requested to turn off two-factor authentication (2FA) on your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('After turning it off, signing in will no longer require a one-time code. Enter the code below to confirm:', '0 0 36px 0') +
      codeBlock('VERIFICATION CODE'),
      'This code expires in 5 minutes. If you did not make this request, do not enter the code. Your protection remains enabled, and you should change your password immediately.',
      '確認關閉登入動態驗證',
      '請回到 GPAway 輸入驗證碼以確認關閉登入動態驗證。',
      pRow('您正在申請關閉 GPAway 帳號的登入動態驗證（2FA）保護。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('關閉後登入將不再校驗動態驗證碼。若確認由您本人操作，請輸入下方驗證碼：', '0 0 36px 0') +
      codeBlock('驗證碼'),
      '驗證碼 5 分鐘內有效，請勿將驗證碼轉發或告知任何人。若這不是您本人發起的請求，請勿輸入驗證碼，您的動態驗證保護不會關閉，同時請立即修改登入密碼。'
    ),
    UserTotpLoginFallbackCode: mk(
      'Sign-in verification code',
      'Enter this backup verification code to finish signing in to GPAway.',
      pRow('You are signing in to your GPAway account with a backup email verification code. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('Return to the GPAway sign-in page and enter this 6-digit code:', '0 0 36px 0') +
      codeBlock('SIGN-IN CODE'),
      'This code expires in 5 minutes. If you did not try to sign in, someone may have your password. Please change your password immediately.',
      '登入安全驗證碼',
      '請回到 GPAway 輸入備用信箱驗證碼以完成登入。',
      pRow('您正在透過備用信箱驗證碼完成 GPAway 帳號登入驗證。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('請回到 GPAway 登入頁面，輸入下方 6 位驗證碼以完成登入：', '0 0 36px 0') +
      codeBlock('登入驗證碼'),
      '驗證碼 5 分鐘內有效，請勿將驗證碼轉發或告知任何人。若這不是您本人正在嘗試登入，請立即修改登入密碼並檢查帳號安全。'
    ),
    UserTotpBoundNotice: mk(
      'Authenticator added',
      'A new authenticator app has been added to your GPAway account.',
      pRow('A new authenticator app has been bound to your GPAway account, and two-factor authentication is now enabled. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Authenticator: <strong>{{label}}</strong><br>Added at: {{time}} (UTC+8)<br>Status: Two-factor authentication enabled') +
      pRow('Please keep your offline backup recovery codes in a safe place. You can toggle or reset your authenticator anytime in Settings.', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES.en,
      '已綁定動態驗證器',
      '您的 GPAway 帳號已成功綁定動態驗證器。',
      pRow('您的 GPAway 帳號已成功綁定新的動態驗證器，登入動態驗證保護已開啟。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('驗證器名稱：<strong>{{label}}</strong><br>綁定時間：{{time}}（UTC+8）<br>目前狀態：登入動態驗證已開啟') +
      pRow('請妥善離線保存系統簽發的備用復原碼，您可在 GPAway「設定 → 動態驗證器」中隨時開啟、關閉或重設。', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserTotpResetNotice: mk(
      'Authenticator reset',
      'Your GPAway authenticator app has been reset and previous authenticators are invalid.',
      pRow('Your GPAway authenticator app has been reset, and all previous authenticators have been invalidated. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('New authenticator: <strong>{{label}}</strong><br>Reset at: {{time}} (UTC+8)<br>Previous authenticators: Invalidated') +
      pRow('Fresh offline recovery codes have been issued, and all older recovery codes are no longer valid. Keep the new codes somewhere safe offline.', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES.en,
      '動態驗證器已重設',
      '您的 GPAway 動態驗證器已重設，舊驗證器已作廢。',
      pRow('您的 GPAway 帳號已成功重設動態驗證器，原有驗證器已全部作廢。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('新驗證器：<strong>{{label}}</strong><br>重設時間：{{time}}（UTC+8）<br>舊驗證器：已全部作廢') +
      pRow('系統已為您重新簽發離線備用復原碼，原有復原碼已同時失效。請妥善離線保存新復原碼。', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserTotpDisabledNotice: mk(
      'Two-factor authentication disabled',
      'Two-factor authentication has been turned off on your GPAway account.',
      pRow('Two-factor authentication (2FA) has been disabled on your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Disabled at: {{time}} (UTC+8)<br>Status: Two-factor authentication disabled', '#7a2a25') +
      pRow('Your bound authenticator remains saved in Settings so you can re-enable protection anytime with one click.', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES.en,
      '登入動態驗證已關閉',
      '您的 GPAway 帳號已關閉登入動態驗證功能。',
      pRow('您的 GPAway 帳號已關閉登入動態驗證（2FA）功能。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('操作時間：{{time}}（UTC+8）<br>目前狀態：登入動態驗證已關閉', '#7a2a25') +
      pRow('您已綁定的驗證器仍保留在設定中，如需重新啟用保護，可在「設定 → 動態驗證器」中隨時一鍵開啟。', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserTotpRemovedNotice: mk(
      'Authenticator removed',
      'An authenticator app has been removed from your GPAway account.',
      pRow('An authenticator app was manually removed from your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Removed at: {{time}} (UTC+8)<br>Change: Authenticator app removed', '#7a2a25') +
      pRow('If that was your last authenticator app, two-factor authentication has also been turned off. You can bind a new authenticator anytime in Settings.', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES.en,
      '動態驗證器已移除',
      '您的 GPAway 帳號已移除一個動態驗證器。',
      pRow('您的 GPAway 帳號已手動移除一個動態驗證器。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('操作時間：{{time}}（UTC+8）<br>變更內容：已移除動態驗證器', '#7a2a25') +
      pRow('若移除的是最後一個驗證器，登入動態驗證保護已同步關閉。您可在「設定 → 動態驗證器」中隨時重新綁定並開啟保護。', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES['zh-Hant']
    ),
    AdminTotpRemovedNotice: mk(
      'Authenticator removed by administrator',
      'An administrator manually removed an authenticator app from your GPAway account.',
      pRow('The GPAway team has manually removed an authenticator app from your account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Removed at: {{time}} (UTC+8)<br>Action type: Manual review by the GPAway team<br>Details: {{reason}}', '#7a2a25') +
      pRow('If that was your last authenticator app, two-factor authentication has also been turned off. You can bind a new authenticator anytime in Settings to restore two-factor protection.', '20px 0 0 0', '#4a3f32', 15, 26),
      'If you did not request assistance from GPAway or have any questions about this action, please change your password right away and contact support@gpaway.cn.',
      '動態驗證器已由管理員移除',
      '您的 GPAway 動態驗證器已由管理員人工移除。',
      pRow('GPAway 團隊已透過人工核查與處理，為您移除了帳號下的一個動態驗證器。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('操作時間：{{time}}（UTC+8）<br>處理方式：GPAway 團隊人工核查處理<br>操作說明：{{reason}}', '#7a2a25') +
      pRow('若移除的是最後一個動態驗證器，您的登入動態驗證保護已同步關閉。您可以隨時前往「設定 → 動態驗證器」重新綁定驗證器以恢復雙重保護。', '20px 0 0 0', '#4a3f32', 15, 26),
      '若您未向 GPAway 申請協助或對此操作存在疑問，請立即修改登入密碼並傳送郵件至 support@gpaway.cn 說明情況。'
    ),
    AdminTotpDisabledNotice: mk(
      'Two-factor authentication disabled by administrator',
      'An administrator manually turned off two-factor authentication on your GPAway account.',
      pRow('The GPAway team has manually turned off two-factor authentication (2FA) on your account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Disabled at: {{time}} (UTC+8)<br>Action type: Manual review by the GPAway team<br>Details: {{reason}}', '#7a2a25') +
      pRow('Your bound authenticator remains saved in Settings so you can re-enable two-factor protection anytime with one click.', '20px 0 0 0', '#4a3f32', 15, 26),
      'If you did not request assistance from GPAway or have any questions about this action, please change your password right away and contact support@gpaway.cn.',
      '登入動態驗證已由管理員關閉',
      '您的 GPAway 登入動態驗證已由管理員人工關閉。',
      pRow('GPAway 團隊已透過人工核查與處理，為您關閉了帳號的登入動態驗證（2FA）功能。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('操作時間：{{time}}（UTC+8）<br>處理方式：GPAway 團隊人工核查處理<br>操作說明：{{reason}}', '#7a2a25') +
      pRow('您已綁定的驗證器仍保留在設定中，如需重新啟用雙重保護，可隨時在「設定 → 動態驗證器」中一鍵開啟。', '20px 0 0 0', '#4a3f32', 15, 26),
      '若您未向 GPAway 申請協助或對此操作存在疑問，請立即修改登入密碼並傳送郵件至 support@gpaway.cn 說明情況。'
    ),
    UserPasskeyBindCode: mk(
      'Confirm passkey setup',
      'Enter this verification code in GPAway to set up a passkey.',
      pRow('You are setting up a passkey for the first time on your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('Return to GPAway Settings and enter the verification code below to continue creating your passkey:', '0 0 36px 0') +
      codeBlock('VERIFICATION CODE'),
      DEFAULT_NOTES.en,
      '確認設定通行密鑰',
      '請回到 GPAway 輸入驗證碼以確認設定通行密鑰。',
      pRow('您正在為 GPAway 帳號首次設定通行密鑰。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('請回到 GPAway 設定頁面，輸入下方驗證碼以繼續建立通行密鑰：', '0 0 36px 0') +
      codeBlock('驗證碼'),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserPasskeyResetCode: mk(
      'Confirm passkey reset',
      'Enter this verification code in GPAway to reset your passkey.',
      pRow('You requested to reset the passkey on your GPAway account. Once completed, your previous passkey will stop working and new recovery codes will be issued. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('Return to GPAway Settings and enter the verification code below to continue resetting your passkey:', '0 0 36px 0') +
      codeBlock('VERIFICATION CODE'),
      DEFAULT_NOTES.en,
      '確認重設通行密鑰',
      '請回到 GPAway 輸入驗證碼以確認重設通行密鑰。',
      pRow('您正在申請重設 GPAway 帳號的通行密鑰。完成後原有通行密鑰將立即失效，並重新簽發備用復原碼。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('請回到 GPAway 設定頁面，輸入下方驗證碼以繼續重設通行密鑰：', '0 0 36px 0') +
      codeBlock('驗證碼'),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserPasskeyDisableCode: mk(
      'Confirm disabling passkey sign-in',
      'Enter this code in GPAway to disable passkey sign-in.',
      pRow('You requested to disable passkey sign-in on your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('After disabling it, passkey sign-in will no longer be accepted. Enter the verification code below to confirm:', '0 0 36px 0') +
      codeBlock('VERIFICATION CODE'),
      DEFAULT_NOTES.en,
      '確認關閉通行密鑰登入',
      '請回到 GPAway 輸入驗證碼以確認關閉通行密鑰登入。',
      pRow('您正在申請關閉 GPAway 帳號的通行密鑰登入功能。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('關閉後將無法使用通行密鑰快捷登入。若確認由您本人操作，請輸入下方驗證碼：', '0 0 36px 0') +
      codeBlock('驗證碼'),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserPasskeyBoundNotice: mk(
      'Passkey configured',
      'A passkey has been configured on your GPAway account.',
      pRow('A passkey has been set up on your GPAway account and passkey sign-in is now active. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Configured at: {{time}} (UTC+8)<br>Status: Passkey sign-in enabled') +
      pRow('Please store your offline recovery codes safely in case you need to regain access later. You can enable, disable, or reset your passkey anytime in Settings.', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES.en,
      '已設定通行密鑰',
      '您的 GPAway 帳號已成功設定通行密鑰。',
      pRow('您的 GPAway 帳號已成功設定通行密鑰，登入保護已生效。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('設定時間：{{time}}（UTC+8）<br>目前狀態：通行密鑰登入已開啟') +
      pRow('請務必妥善離線保存系統簽發的備用復原碼，以便在無法驗證時恢復存取。您可在 GPAway「設定 → 通行密鑰」中隨時開啟、關閉或重設。', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserPasskeyResetNotice: mk(
      'Passkey reset',
      'Your GPAway passkey has been reset and previous passkeys are no longer valid.',
      pRow('Your GPAway passkey has been reset, and your previous passkey has been revoked. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Reset at: {{time}} (UTC+8)<br>Previous passkeys: Revoked<br>Status: Passkey sign-in enabled') +
      pRow('New offline recovery codes have been issued, and all previous recovery codes are invalid. Please keep the new codes safely offline.', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES.en,
      '通行密鑰已重設',
      '您的 GPAway 通行密鑰已重設，原有通行密鑰已失效。',
      pRow('您的 GPAway 帳號已成功重設通行密鑰，原有通行密鑰已同時失效。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('重設時間：{{time}}（UTC+8）<br>舊通行密鑰：已全部失效<br>目前狀態：通行密鑰登入已開啟') +
      pRow('系統已為您重新簽發離線備用復原碼，原有復原碼已同時作廢。請妥善離線保存新復原碼。', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserPasskeyDisabledNotice: mk(
      'Passkey sign-in disabled',
      'Passkey sign-in has been disabled on your GPAway account.',
      pRow('Passkey sign-in has been disabled on your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Disabled at: {{time}} (UTC+8)<br>Status: Passkey sign-in disabled', '#7a2a25') +
      pRow('Your configured passkey remains saved in Settings, and you can re-enable it anytime with one click.', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES.en,
      '通行密鑰登入已關閉',
      '您的 GPAway 帳號已關閉通行密鑰登入功能。',
      pRow('您的 GPAway 帳號已關閉通行密鑰登入功能。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('操作時間：{{time}}（UTC+8）<br>目前狀態：通行密鑰登入已關閉', '#7a2a25') +
      pRow('您已設定的通行密鑰仍保留在設定中，如需重新啟用保護，可在「設定 → 通行密鑰」中隨時一鍵開啟。', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserPasskeyDeleteCode: mk(
      'Confirm passkey deletion',
      'Enter this verification code in GPAway to permanently delete your passkey.',
      pRow('You requested to permanently delete a passkey from your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('Once deleted, this passkey can no longer be used to sign in. Enter the verification code below to confirm:', '0 0 36px 0') +
      codeBlock('VERIFICATION CODE'),
      DEFAULT_NOTES.en,
      '確認刪除通行密鑰',
      '請回到 GPAway 輸入驗證碼以確認永久刪除通行密鑰。',
      pRow('您正在申請永久刪除 GPAway 帳號下的通行密鑰憑據。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 6px 0') +
      pRow('刪除後該通行密鑰將永久失效，無法再用於登入。若確認由您本人操作，請輸入下方驗證碼：', '0 0 36px 0') +
      codeBlock('驗證碼'),
      DEFAULT_NOTES['zh-Hant']
    ),
    UserPasskeyRemovedNotice: mk(
      'Passkey deleted',
      'A passkey has been deleted from your GPAway account.',
      pRow('A passkey credential was deleted from your GPAway account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Deleted at: {{time}} (UTC+8)<br>Change: Passkey credential deleted', '#7a2a25') +
      pRow('The deleted passkey can no longer be used to sign in. You can add a new passkey anytime in the Privacy Portal or Settings.', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES.en,
      '通行密鑰已刪除',
      '您的 GPAway 帳號已刪除通行密鑰憑據。',
      pRow('您的 GPAway 帳號已刪除通行密鑰憑據。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('操作時間：{{time}}（UTC+8）<br>變更內容：已刪除通行密鑰', '#7a2a25') +
      pRow('被刪除的通行密鑰已永久失效。如需繼續使用通行密鑰快捷登入，您可隨時在 GPAway 隱私門戶或設定中重新新增。', '20px 0 0 0', '#4a3f32', 15, 26),
      DEFAULT_NOTES['zh-Hant']
    ),
    AdminPasskeyRemovedNotice: mk(
      'Passkey removed by administrator',
      'An administrator manually removed a passkey from your GPAway account.',
      pRow('The GPAway team has manually removed a passkey credential from your account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Removed at: {{time}} (UTC+8)<br>Action type: Manual review by the GPAway team<br>Details: {{reason}}', '#7a2a25') +
      pRow('The removed passkey can no longer be used to sign in. You can set up a new passkey anytime in Settings.', '20px 0 0 0', '#4a3f32', 15, 26),
      'If you did not request assistance from GPAway or have any questions about this action, please change your password right away and contact support@gpaway.cn.',
      '通行密鑰已由管理員刪除',
      '您的 GPAway 通行密鑰已由管理員人工刪除。',
      pRow('GPAway 團隊已透過人工核查與處理，為您刪除了帳號下的通行密鑰憑據。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('操作時間：{{time}}（UTC+8）<br>處理方式：GPAway 團隊人工核查處理<br>操作說明：{{reason}}', '#7a2a25') +
      pRow('被刪除的通行密鑰已失效。如需繼續使用通行密鑰登入，您可隨時前往「設定 → 通行密鑰」重新設定。', '20px 0 0 0', '#4a3f32', 15, 26),
      '若您未向 GPAway 申請協助或對此操作存在疑問，請立即修改登入密碼並傳送郵件至 support@gpaway.cn 說明情況。'
    ),
    AdminPasskeyDisabledNotice: mk(
      'Passkey sign-in disabled by administrator',
      'An administrator manually disabled passkey sign-in on your GPAway account.',
      pRow('The GPAway team has manually disabled passkey sign-in on your account. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Disabled at: {{time}} (UTC+8)<br>Action type: Manual review by the GPAway team<br>Details: {{reason}}', '#7a2a25') +
      pRow('Your configured passkey remains saved in Settings, and you can re-enable passkey sign-in anytime with one click.', '20px 0 0 0', '#4a3f32', 15, 26),
      'If you did not request assistance from GPAway or have any questions about this action, please change your password right away and contact support@gpaway.cn.',
      '通行密鑰登入已由管理員關閉',
      '您的 GPAway 通行密鑰登入已由管理員人工關閉。',
      pRow('GPAway 團隊已透過人工核查與處理，為您關閉了帳號的通行密鑰登入功能。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('操作時間：{{time}}（UTC+8）<br>處理方式：GPAway 團隊人工核查處理<br>操作說明：{{reason}}', '#7a2a25') +
      pRow('您已綁定的通行密鑰仍保留在設定中，如需重新啟用保護，可隨時在「設定 → 通行密鑰」中一鍵開啟。', '20px 0 0 0', '#4a3f32', 15, 26),
      '若您未向 GPAway 申請協助或對此操作存在疑問，請立即修改登入密碼並傳送郵件至 support@gpaway.cn 說明情況。'
    ),
    ai_consent_granted: mk(
      'Matins enabled',
      'You have accepted the terms and enabled Matins.',
      pRow('You have accepted the Terms of Service and Privacy Policy, and Matins is now enabled. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Enabled at: {{consented_at}}') +
      pRow('Matins reads your authorized courses, grades, and degree plan only when you start a conversation, and keeps your personal records and attachments strictly isolated. You can manage or withdraw consent anytime in the Privacy Portal:', '22px 0 22px 0') +
      btnRow('{{portal_url}}', 'Manage AI consent'),
      'If you did not perform this action, withdraw Matins consent in the Privacy Portal and update your password, then contact support@gpaway.cn.',
      '已啟用 Matins',
      '您已同意相關條款並啟用 Matins。',
      pRow('您已同意《服務條款》和《隱私權政策》，Matins 已為您啟用。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('啟用時間：{{consented_at}}') +
      pRow('Matins 僅在您主動發起對話時讀取授權的課程、成績與培養方案，個人記錄與附件均嚴格隔離。您可隨時在隱私入口網站管理或撤回授權：', '22px 0 22px 0') +
      btnRow('{{portal_url}}', '管理 AI 授權'),
      '若這不是您本人的操作，請登入隱私入口網站撤回 Matins 授權並變更密碼，如有疑問請聯絡 support@gpaway.cn。'
    ),
    ai_consent_withdrawn: mk(
      'Matins consent withdrawn',
      'Your Matins consent has been withdrawn and further AI processing has stopped.',
      pRow('Your Matins consent has been withdrawn. Further AI data processing has stopped, while course management and GPA calculation remain unaffected. Account email:', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('Withdrawn at: {{withdrawn_at}}') +
      pRow('Whenever you want to use Matins again, you can re-enable it inside GPAway:', '22px 0 22px 0') +
      btnRow('https://gpaway.cn/app', 'Open GPAway'),
      'If you did not perform this action, please change your password right away and contact support@gpaway.cn.',
      '已撤回 Matins 授權',
      '您已撤回 Matins 授權，後續 AI 資料處理已停止。',
      pRow('您已撤回 Matins 授權，後續 AI 資料處理已停止，課程管理與績點計算等其他功能不受影響。帳號電子郵件：', '0 0 6px 0') +
      emailRow('0 0 22px 0') +
      boxRow('撤回時間：{{withdrawn_at}}') +
      pRow('如需重新啟用，可隨時登入 GPAway 完成授權確認：', '22px 0 22px 0') +
      btnRow('https://gpaway.cn/app', '前往 GPAway'),
      '若這不是您本人的操作，請立即變更密碼並聯絡 support@gpaway.cn。'
    )
  };
}

let cachedMessages = null;
// 读取本地化消息。
function getMessages() {
  if (!cachedMessages) cachedMessages = buildTemplates();
  return cachedMessages;
}

const messages = new Proxy({}, {
  // 获取对应属性。
  get(_, prop) { return getMessages()[prop]; },
  // 检查属性是否存在。
  has(_, prop) { return Object.hasOwn(getMessages(), prop); },
  // 列举自有属性。
  ownKeys() { return Reflect.ownKeys(getMessages()); },
  // 返回属性描述符。
  getOwnPropertyDescriptor(_, prop) {
    const m = getMessages();
    return Object.hasOwn(m, prop) ? { enumerable: true, configurable: true, value: m[prop] } : undefined;
  }
});

// 生成邮件布局。
function layout(lang, title, body, securityNote, brandLogo = false) {
  const en = lang === 'en';
  return require('./email').wrapEmailLayout(title, body, {
    lang,
    brandLogo,
    rawBody: !String(body || '').trimStart().startsWith('<tr'),
    greeting: en ? 'Hello,' : '尊敬的使用者：',
    securityNote: securityNote || (en ? DEFAULT_NOTES.en : DEFAULT_NOTES['zh-Hant'])
  });
}

const deletionCopy = {
  zh: {
    consent: 'GPAway 不再依据原账号的授权使用您的个人信息。若重新注册，需重新征得您的同意。',
    revoked: 'Google 已受理撤权请求，生效可能需要一些时间。',
    pending: 'GPAway 主站可能仍在尝试撤销 Google 授权。',
    unconfirmed: 'GPAway 未能确认 Google 已撤销授权。',
    google: '请在 Google 账号中核对 GPAway 的连接，如仍有授权，请手动移除。',
    microsoft: '请在 Microsoft 个人账号中手动移除 GPAway 的应用权限。'
  },
  'zh-Hant': {
    consent: 'GPAway 不再依據原帳號的授權使用您的個人資料。若重新註冊，需重新徵得您的同意。',
    revoked: 'Google 已受理撤銷授權的請求，生效可能需要一些時間。',
    pending: 'GPAway 主站可能仍在嘗試撤銷 Google 授權。',
    unconfirmed: 'GPAway 未能確認 Google 已撤銷授權。',
    google: '請在 Google 帳號中確認 GPAway 的連結，如仍有授權，請手動移除。',
    microsoft: '請在 Microsoft 個人帳號中手動移除 GPAway 的應用程式權限。'
  },
  en: {
    consent: 'GPAway will no longer use your personal information under the consent you gave for this account. If you register again, we will ask for your consent again.',
    revoked: 'Google has accepted the revocation request. The change may take a little time to appear.',
    pending: 'The GPAway main site may still be requesting revocation from Google.',
    unconfirmed: 'GPAway could not confirm that Google has revoked access.',
    google: 'Check your Google Account and remove GPAway if it still has access.',
    microsoft: 'Please remove GPAway’s app permissions from your personal Microsoft account.'
  }
};

// 沿用数据库模板的 google_revoke_note 文本变量，只列出已绑定的身份，不将待处理或未知结果写成成功。
function deletionNotice({ googleLinked, googleStatus, microsoftLinked } = {}, lang = 'zh') {
  const copy = Object.hasOwn(deletionCopy, lang) ? deletionCopy[lang] : deletionCopy.zh;
  const parts = [copy.consent];
  if (googleLinked === true) {
    const result = googleStatus === 'revoked' ? copy.revoked : googleStatus === 'pending_main' ? copy.pending : copy.unconfirmed;
    parts.push(result, copy.google, 'https://myaccount.google.com/connections');
  }
  if (microsoftLinked === true) parts.push(copy.microsoft, 'https://account.live.com/consent/Manage');
  return parts.join(' ');
}

// 选择本地化文案。
function localized(kind, lang, vars = {}) {
  const all = getMessages();
  if (!['en', 'zh-Hant'].includes(lang) || !Object.hasOwn(all, kind)) return {};
  const en = lang === 'en';
  const tpl = all[kind][lang];
  const merged = {
    appeal_url: 'https://gpaway.cn/account/appeal',
    consented_at: vars.consented_at || '2026/12/25 16:00:00',
    withdrawn_at: vars.withdrawn_at || '2026/12/25 16:10:00',
    reason: en ? 'Handled manually by the GPAway team.' : '經 GPAway 團隊人工核查處理。',
    reason_note: en ? 'Reviewed manually by the GPAway team.' : '經 GPAway 團隊人工核查處理。',
    decision_note: en ? 'Appeal approved after manual review.' : '經人工核實，申訴通過。',
    decision_reason: en ? 'The suspension decision remains in effect after manual review.' : '經人工覆核，維持暫停決定。',
    error_message: en ? 'Unable to package export archive.' : '匯出檔案打包失敗。',
    ...vars,
    vision_mode_resolved: vars.allow_vision_raw_image === false
      ? (en ? 'Text and redacted analysis only' : '僅文字與去識別化處理')
      : (en ? 'Send original images when supported' : '支援視覺識別時傳送原圖'),
    ai_reason_resolved: risks[vars.risk]?.[en ? 0 : 1] || (en ? 'Content safety check triggered a block.' : (vars.ai_reason || '內容安全檢查觸發攔截。')),
    google_revoke_note: vars.google_revoke_note || (kind === 'account_deleted' ? deletionNotice({}, lang) : '')
  };
  const emailMod = require('./email');
  const html = emailMod.wrapEmailLayout(tpl.title, tpl.rows, {
    lang,
    preheader: tpl.preheader,
    greeting: en ? 'Hello,' : '尊敬的使用者：',
    securityNote: tpl.securityNote
  });
  return {
    subject: 'GPAway · ' + tpl.title,
    html: renderBody(kind, html, merged, lang)
  };
}

// 只给已绑定且需要操作的服务商生成固定官方入口。普通变量始终按纯文本转义。
function renderBody(kind, html, vars, lang) {
  const { renderTemplateString, renderEmailButton, escapeHtml } = require('./email');
  // 通知仅包含固定站内入口。下载签名须登录门户后单独申请，申诉专用链接独立保留。
  if (kind !== 'account_deleted' || !vars.deletion) return renderTemplateString(html, {
    ...vars,
    download_url: 'https://privacy.gpaway.cn/portal/history',
    portal_url: 'https://privacy.gpaway.cn/portal/ai',
    export_url: 'https://privacy.gpaway.cn/portal/export',
    login_url: 'https://gpaway.cn/app'
  });
  const { googleLinked, googleStatus, microsoftLinked } = vars.deletion;
  const copy = deletionCopy[lang] || deletionCopy.zh;
  const labels = lang === 'en' ? ['Manage Google access', 'Manage Microsoft access']
    : lang === 'zh-Hant' ? ['管理 Google 授權', '管理 Microsoft 授權'] : ['管理 Google 授权', '管理 Microsoft 授权'];
  // 在原信纸内按纵向排版，保留邮件客户端可识别的表格按钮。
  function row(text, link, label) {
    const action = link ? '<div style="padding-top:12px">' + renderEmailButton(link, label) + '</div>' : '';
    return `<tr><td style="padding:18px 0 0;font-family:${SERIF_FONT};font-size:15px;line-height:25px;color:#4a3f32;letter-spacing:0;word-break:normal">${escapeHtml(text)}${action}</td></tr>`;
  }
  const parts = [row(copy.consent)];
  if (googleLinked === true) {
    if (googleStatus === 'revoked') parts.push(row(copy.revoked));
    else parts.push(row(copy.google, 'https://myaccount.google.com/connections', labels[0]));
  }
  if (microsoftLinked === true) parts.push(row(copy.microsoft, 'https://account.live.com/consent/Manage', labels[1]));
  const block = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + parts.join('') + '</table>';
  return renderTemplateString(html.replace(/(?:<br\s*\/?>\s*)*\{\{\s*google_revoke_note\s*\}\}/g, () => block), vars);
}

module.exports = { renderBody, localized, layout, messages, deletionNotice };
