(() => {
  'use strict'

  const phoneLayout = window.matchMedia('(max-width: 760px), (max-height: 520px) and (pointer: coarse)')
  // One listener for the current account, including tablet split view changes.
  phoneLayout.addEventListener('change', () => {
    document.getElementById('analysis-page')?.firstElementChild?.syncShortcuts?.()
  })

  const ICONS = {
    sidebar: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>',
    newChat: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    overview: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>',
    send: '<svg viewBox="0 0 24 24"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M7 11v9H4v-9h3Zm3 9h7.5a2 2 0 0 0 2-1.6l1.1-5.4a2 2 0 0 0-2-2.4H14l.8-3.8a1.5 1.5 0 0 0-2.8-1L7 11"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="M17 13V4h3v9h-3Zm-3-9H6.5a2 2 0 0 0-2 1.6L3.4 11a2 2 0 0 0 2 2.4H10l-.8 3.8a1.5 1.5 0 0 0 2.8 1L17 13"/></svg>',
    regen: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    file: '<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/></svg>',
    alert: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    calc: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/></svg>',
    calendar: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>',
    checkCircle: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5L20 7"/></svg>',
    chevDown: '<svg class="gp-ai-chev" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4"/></svg>',
    chevRight: '<svg viewBox="0 0 16 16"><path d="m6 4 4 4-4 4"/></svg>',
    chevLeft: '<svg viewBox="0 0 16 16"><path d="m10 4-4 4 4 4"/></svg>',
    reset: '<svg viewBox="0 0 24 24"><path d="M3 5v6h6M3 11a9 9 0 1 1 2 7"/></svg>',
    cap: '<svg viewBox="0 0 24 24"><path d="M22 10 12 5 2 10l10 5 10-5Z"/><path d="M6 12v5c0 1.66 2.69 3 6 3s6-1.34 6-3v-5"/></svg>',
    database: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"/></svg>',
    image: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 15-5-5L5 19"/></svg>',
    shield: '<svg viewBox="0 0 24 24"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
    sliders: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/></svg>',
    book: '<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/></svg>',
    more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>',
    sparkle: '<svg viewBox="0 0 24 24"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
    archive: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M9 12h6"/></svg>',
    memory: '<svg viewBox="0 0 24 24"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M12 5v13"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m-9 0 1 14a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-14M10 11v6m4-6v6"/></svg>',
    // 生成额度环。
    quotaRing: (dPct, mPct) => {
      const dp = Number.isFinite(dPct) ? Math.max(0, Math.min(100, dPct)) : 0
      const mp = Number.isFinite(mPct) ? Math.max(0, Math.min(100, mPct)) : 0
      const dColor = dp <= 15 ? '#e55a52' : 'currentColor'
      const mColor = mp <= 15 ? '#e55a52' : 'currentColor'
      return `<svg viewBox="0 0 32 32" aria-hidden="true">
        <path class="gp-q-track" d="M4 10a13.4 13.4 0 0 1 24 0 M3 16a13 13 0 0 0 26 0"/>
        <path pathLength="100" d="M4 10a13.4 13.4 0 0 1 24 0" style="stroke:${dColor};stroke-dasharray:${dp} 100;opacity:${dp > 0 ? 1 : 0}"/>
        <path pathLength="100" d="M3 16a13 13 0 0 0 26 0" style="stroke:${mColor};stroke-dasharray:${mp} 100;opacity:${mp > 0 ? 1 : 0}"/>
        <rect class="gp-q-diamond" x="12" y="12" width="8" height="8" rx="1.5" transform="rotate(45 16 16)"/>
      </svg>`
    }
  }

  // 转义HTML特殊字符。
  function esc(s) {
    return String(s ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;')
  }

  // 检查链接协议。
  function safeUrl(raw) {
    try {
      const u = new URL(String(raw || ''))
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.href
    } catch {}
    return null
  }

  // 判断是否使用英文。
  function isEn() {
    return String(document.documentElement.lang || '').toLowerCase().startsWith('en')
  }

  // 翻译学年。
  function translateYear(label, en) {
    if (!en) return String(label || '')
    const map = { '大一': 'Freshman', '大二': 'Sophomore', '大三': 'Junior', '大四': 'Senior' }
    return map[String(label || '').trim()] || String(label || '')
  }

  // 翻译学期。
  function translateTerm(label, en) {
    if (!en || !label) return String(label || '')
    return String(label)
      .replaceAll('大一', 'Freshman')
      .replaceAll('大二', 'Sophomore')
      .replaceAll('大三', 'Junior')
      .replaceAll('大四', 'Senior')
      .replaceAll('秋季学期', 'Fall Semester')
      .replaceAll('春季学期', 'Spring Semester')
      .replaceAll('夏季学期', 'Summer Semester')
      .replaceAll('冬季学期', 'Winter Semester')
      .replaceAll('秋季', 'Fall Semester')
      .replaceAll('春季', 'Spring Semester')
      .replaceAll('夏季', 'Summer Semester')
      .replaceAll('冬季', 'Winter Semester')
      .replaceAll('·', ' · ')
      .replace(/\s{2,}/g, ' ')
      .trim()
  }

  // 生成等级文案。
  function tierDisplay(tier) {
    if (tier === 'pro') return 'Pro'
    if (tier === 'plus') return 'Plus'
    return 'Free'
  }

  // 格式化重置日期。
  function formatResetDate(iso, en) {
    const ms = Date.parse(iso || '')
    if (!Number.isFinite(ms)) return ''
    const d = new Date(ms)
    const mo = d.getMonth() + 1
    const day = d.getDate()
    const hh = String(d.getHours()).padStart(2, '0')
    const mm = String(d.getMinutes()).padStart(2, '0')
    if (en) return `${mo}/${day} ${hh}:${mm}`
    return `${mo}月${day}日 ${hh}:${mm}`
  }

  // 格式化倒计时。
  function formatCountdown(iso, fallbackHours, en) {
    const ts = Date.parse(iso || '')
    const ms = Number.isFinite(ts) ? Math.max(60_000, ts - Date.now()) : fallbackHours * 3600_000
    const hours = Math.floor(ms / 3600_000)
    const days = Math.floor(hours / 24)
    if (hours < 1) {
      const mins = Math.max(1, Math.min(59, Math.ceil(ms / 60_000)))
      return en ? `Resets in ${mins} min` : `${mins} 分钟后重置`
    }
    if (days >= 1) {
      const remH = hours - days * 24
      return en
        ? `Resets in ${days}d${remH ? ' ' + remH + 'h' : ''}`
        : `${days} 天${remH ? ' ' + remH + ' 小时' : ''}后重置`
    }
    return en ? `Resets in ${hours}h` : `${hours} 小时后重置`
  }

  // 选择本地化文本。
  function tr(en) {
    if (en) {
      return {
        newChat: 'New chat',
        overview: 'Academic Overview',
        overviewSub: 'Real-time progress across your United States and Chinese-side coursework.',
        backToChat: 'Back to chat',
        usTrack: 'United States Courses',
        cnTrack: 'Chinese-Side Courses',
        cumGpa: 'Cumulative GPA',
        earnedCredits: 'Earned Credits',
        inProgress: 'In-Progress Credits',
        remainingIncl: 'Remaining Credits',
        curTermGpa: 'Current Term GPA',
        setCurrentTerm: 'Set current semester',
        majorMinGpa: 'Major Minimum GPA',
        officialPlan: 'See official plan',
        creditsByYear: 'Credits by Academic Year',
        policyTitle: 'Situation and Policies',
        sessionsAttended: 'Sessions Attended',
        sessionsUnit: 'sessions',
        totalTime: 'Total Time',
        minutesUnit: 'minutes',
        // 说明未匹配规则。
        unmatchedRules: n => `${n} course(s) need GPA grading rules configured.`,
        manageCourses: 'Manage Courses',
        deepAnalyze: 'Analyze with AI',
        analyzeRisk: 'Analyze',
        // 构造学业概览提问。
        analyzeOverviewPrompt: track => track === 'China'
          ? 'Analyze my Chinese-side courses, remaining credits, and Situation and Policies progress.'
          : 'Analyze my current United States academic status, GPA, credits, and graduation progress.',
        recent: 'Recent',
        noHistory: 'No conversations yet',
        newChatTitle: 'New chat',
        renamePrompt: 'Rename conversation:',
        rename: 'Rename',
        renamePlaceholder: 'Conversation title',
        moreActions: 'More',
        del: 'Delete',
        deletedToast: 'Conversation deleted',
        restoreFail: 'Could not restore conversation',
        today: 'Today',
        yesterday: 'Yesterday',
        last7: 'Last 7 days',
        earlier: 'Earlier',
        sidebarAria: 'Navigation and conversation history',
        toggleSidebar: 'Toggle sidebar',
        newChatBtn: 'New chat',
        quotaBtnAria: 'Usage and quota',
        // 预览每日额度。
        previewDaily: p => `24-hour limit · ${p}% left`,
        // 预览每月额度。
        previewMonthly: p => `Monthly limit · ${p}% left`,
        previewPending: 'Loading usage…',
        // 生成额度耗尽标题。
        quotaTitleExhausted: dt => `Usage limit reached. Resets on ${dt}.`,
        // 生成套餐额度标题。
        quotaTitlePlan: tier => `Current plan: ${tier}`,
        quotaSubExhausted: 'Upgrade your subscription to get higher limits, or wait for your allowance to reset.',
        // 生成有效订阅说明。
        quotaSubActive: tier => tier === 'pro'
          ? 'You have our highest shared AI allowance and long-term history.'
          : 'Your shared allowance covers both 24-hour and monthly windows.',
        // 提示升级套餐。
        upgradePlan: tier => tier === 'free' ? 'Upgrade plan' : 'View subscription',
        dailyLimit: '24-hour limit',
        monthlyLimit: 'Monthly limit',
        // 计算剩余百分比。
        leftPct: p => `${p}% left`,
        feedbackTitle: 'Tell us what went wrong',
        feedbackReasons: ['Inaccurate', 'Wrong GPA or data', 'Missed instructions', 'Outdated info', 'Unclear formatting', 'Too slow / interrupted', 'Other'],
        feedbackPlaceholder: 'Add details (optional)…',
        feedbackSubmit: 'Submit feedback',
        feedbackSent: 'Thanks for your feedback',
        feedbackClose: 'Close',
        feedbackSavedBadge: 'Feedback submitted',
        // Onboarding — Continuous-morph 3-step copy (single 《》 agreement row, no dots/back/duplicate footer)
        bubbles: [
          'Hi!',
          'Need help planning your next term?',
          'Let’s map out your GPA goal.',
          'Checking degree and minor rules.',
          'Ready when you are.'
        ],
        pokeBubbles: [
          'Hey there!',
          'Ready when you are!',
          'Let’s boost your GPA!',
          'Got a course plan in mind?'
        ],
        backAria: 'Back',
        onboard1TitleRe: 'Updated terms for Matins',
        onboard1Title: 'Meet Matins',
        onboard1Lead: 'Your personal academic assistant, built around your courses, grades, and degree plan.',
        cap1Title: 'Grades and GPA analysis',
        cap1Desc: 'Calculates your current GPA, target grade requirements, and scenario impact.',
        cap2Title: 'Term-by-term course planning',
        cap2Desc: 'Considers degree requirements, prerequisites, and credit limits to draft schedules.',
        cap3Title: 'Graduation progress audit',
        cap3Desc: 'Reviews major, minor, and general education progress clearly.',
        cap4Title: 'Graduate admissions guidance',
        cap4Desc: 'Organizes program requirements, candidate prerequisite references, and checklists.',
        next: 'Continue',
        onboard2Title: 'How Matins helps you',
        onboard2Lead: 'Reads authorized academic records only when you ask, keeping everything strictly isolated.',
        onboard3Title: 'Confirm and get started',
        onboard3LeadHtml: 'You can adjust preferences or withdraw consent anytime in the <a class="gp-ai-inline-link" href="https://privacy.gpaway.cn/portal/ai" target="_blank" rel="noopener noreferrer" data-privacy-sso-link>Privacy Portal</a>.',
        visionToggleMain: 'Send original images and files for clearer analysis',
        visionToggleSub: 'Applies only when you upload images or documents to compatible models.',
        dataToggleMain: 'Authorize reading academic records and third-party processing',
        dataToggleSub: 'Allows Matins to read your saved courses, grades, and uploaded attachments when you ask and process them via third-party AI providers.',
        disclaimerToggleMain: 'I understand AI results are for reference only, not official determinations',
        disclaimerToggleSub: 'Course plans, GPA projections, degree audits, prerequisite matches, and admissions guidance may contain errors. Always verify with official university systems; academic and application decisions remain solely your responsibility.',
        acceptToggleHtml: 'I have read and agree to the <a class="gp-ai-inline-link" href="/legal/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> and <a class="gp-ai-inline-link" href="/legal/privacy" target="_blank" rel="noopener noreferrer">Privacy\u00a0Policy</a>.',
        acceptErr: 'Please enable all required confirmation toggles before continuing.',
        startAi: 'Start using Matins',
        startingAi: 'Starting…',
        // 判断模型额度是否耗尽。
        quotaModelExhausted: dt => `Usage limit reached. Resets on ${dt}.`,
        quotaModelExhaustedPlain: 'Usage limit reached. Please wait for reset or upgrade.',
        cancel: 'Cancel',
        confirmBtn: 'Confirm',
        withdrawTitle: 'Withdraw Matins consent',
        withdrawBtnText: 'Withdraw',
        savePlanTitle: 'Save planned courses',
        // Chat
        greetTitle: 'What would you like to plan today?',
        greetSub: 'Based on your course records, degree guides, and shared knowledge base.',
        quickPrompts: [
          'Analyze my current academic status.',
          'How can I raise my GPA effectively?',
          'Plan my courses for next semester.',
          'Audit my remaining graduation requirements.',
          'Check gaps for my target graduate programs.'
        ],
        customize: 'Customize',
        scTitle: 'Custom quick commands',
        scAddTitle: 'Add quick command',
        scEditTitle: 'Edit quick command',
        scLabelPh: 'Short label (e.g. Target GPA)',
        scPromptPh: 'Question to send when clicked...',
        scSave: 'Save',
        scCancel: 'Cancel',
        scFreeMsg: 'Custom quick commands are available on Plus (up to 10) and Pro (unlimited).',
        scEmpty: 'No custom quick commands yet.',
        // 判断算力额度是否超限。
        scLimitHit: n => `Plus supports up to ${n} custom quick commands. Upgrade to Pro for unlimited commands.`,
        memoryNav: 'Memory',
        memoryTitle: 'Memory',
        memorySub: 'Let Matins remember your lasting study preferences, goals, and background across conversations.',
        memoryToggleTitle: 'Enable Memory',
        memoryToggleSub: 'Off by default. When enabled, your saved summary below is included as context in new replies.',
        memoryStatusOn: 'Enabled',
        memoryStatusOff: 'Off',
        memoryLegalHtml: 'Turning on or editing memory means you understand how data is processed under the <a class="gp-ai-inline-link" href="/legal/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> and <a class="gp-ai-inline-link" href="/legal/privacy" target="_blank" rel="noopener noreferrer">Privacy\u00a0Policy</a>. Manage consent anytime in the <a class="gp-ai-inline-link" href="https://privacy.gpaway.cn/portal/ai" target="_blank" rel="noopener noreferrer" data-privacy-sso-link>Privacy Portal</a>.',
        memorySummaryTitle: 'Memory Summary',
        memorySummaryHint: 'Record preferences such as target graduate programs, preferred language, credit load habits, or planning priorities. Authoritative GPA and transcript data always come from your server records.',
        memoryPlaceholder: 'For example: Finance major planning a Math minor, aiming for Fall 2028 quantitative finance programs, prefer concise tables and step-by-step advice.',
        memorySave: 'Save summary',
        memorySaving: 'Saving…',
        memoryClear: 'Clear summary',
        memoryClearTitle: 'Clear memory summary',
        memoryClearConfirm: 'Clear your saved memory summary? This cannot be undone.',
        memoryClearOk: 'Memory summary cleared',
        memorySaveOk: 'Memory summary saved',
        memoryEnableOk: 'Memory enabled',
        memoryDisableOk: 'Memory turned off',
        memoryErr: 'Unable to save memory settings. Please try again.',
        memoryUpdated: dt => `Updated ${dt}`,
        memoryNotSaved: 'Not saved yet',
        memoryLoading: 'Loading memory settings…',
        composerPlaceholder: 'Ask an academic question',
        addAttachment: 'Add attachment',
        uploadImage: 'Upload image',
        uploadFile: 'Upload file',
        plusOnly: 'Plus+',
        proOnly: 'Pro',
        imgTitleOn: 'Upload an image for analysis',
        imgTitleOff: 'Available on Plus and Pro plans',
        fileTitleOn: 'Upload a document for analysis',
        fileTitleOff: 'Available on Pro plan',
        web: 'Auto search',
        webPriority: 'Prefer web',
        webTitle: 'Check public academic information when needed. Turn on to prioritize web checks. Your grades and files are excluded from web searches.',
        chooseModel: 'Select model',
        noModels: 'No available models',
        resetDefault: 'Reset to default',
        effortNa: 'Reasoning effort is not adjustable for this model.',
        effortFreeLocked: 'Free plan is locked to Fast mode.',
        effortUnlockCta: 'Upgrade to Plus to unlock',
        send: 'Send',
        stop: 'Stop',
        // 提示视觉识别限制。
        visionWarn: name => `${name} does not support image recognition. Sending will try a compatible model or prompt you to switch.`,
        statusReady: 'Ready',
        statusFailed: 'Failed',
        statusUploading: 'Uploading',
        remove: 'Remove',
        copy: 'Copy',
        copied: 'Copied to clipboard',
        like: 'Helpful',
        dislike: 'Not helpful',
        regen: 'Regenerate',
        // 生成步骤标签。
        stepsLabel: () => 'Completed',
        thinkingLabel: 'Preparing your answer…',
        // 生成来源标签。
        analyzing: 'Analyzing...',
        stopped: 'Generation stopped.',
        // 提示发送失败。
        sendFailed: msg => msg || 'Analysis could not complete. Your draft and attachments are preserved.',
        savePlanConfirm: 'Save the courses in this draft to your planned courses?',
        savePlanOk: 'Saved to your planned courses',
        savePlanFail: 'Failed to save plan',
        undoPlanOk: 'Plan change undone',
        undoPlanFail: 'Failed to undo',
        confirmSavePlan: 'Save to planned courses',
        undoSavePlan: 'Undo save',
        loginFirst: 'Please sign in to your GPAway account first.',
        imgTierToast: 'Image uploads are available on Plus and Pro plans',
        fileTierToast: 'File uploads are available on the Pro plan',
        sessionErr: 'Unable to load this conversation',
        uploadErr: 'Attachment upload failed',
        consentErrDefault: 'Unable to save consent. Please try again.',
        consentNeed: 'Please complete Matins confirmation first',
        reqFailed: 'Request failed; quota was not charged',
        effort: { off: 'Fast', low: 'Light', high: 'High', max: 'Max' },
        settingsConsentOk: 'Enabled · Withdraw anytime',
        settingsConsentRe: 'Updated terms require confirmation',
        settingsConsentOff: 'Not enabled or withdrawn',
        withdrawConfirm: 'Withdraw Matins consent? Future AI processing stops immediately while all other features remain available.',
        withdrawOk: 'Matins consent withdrawn',
        withdrawFail: 'Failed to withdraw consent',
        detTag: 'Calculated',
        curGpaLabel: 'Current GPA',
        gradedCredits: 'Graded Credits',
        targetGpa: 'Target GPA',
        // 计算所需平均分。
        avgNeeded: n => `Needed avg across ${n} credits`,
        auditTag: 'Live audit',
        metCourses: 'Met',
        inProgCourses: 'In progress',
        unmetCourses: 'Unmet',
        // 生成毕业要求标签。
        gradTitleTag: g => `GPA ${g}`,
        prereqHead: 'Suggested preparation courses',
        takenTag: 'Taken',
        workingTag: 'In progress',
        plannedTag: 'Planned',
        metTag: 'Met',
        unmetTag: 'Below threshold',
        targetImpossible: n => `Not achievable with ${n} additional credits`,
        targetAssumed: 'Example credit load',
        gpaTitle: 'GPA analysis',
        graduationNote: 'Formal graduation eligibility is determined by the university.',
        draftSaved: 'Saved to plan',
        draftPending: 'Draft pending confirmation',
        creditsShort: 'cr',
        scale4: '4.0 scale',
        userFallback: 'Account'
      }
    }
    return {
      newChat: '新聊天',
      overview: '学业看板',
      overviewSub: '实时汇总美方与中方学分进度、绩点及毕业核查情况。',
      backToChat: '返回对话',
      usTrack: '美方课程',
      cnTrack: '中方课程',
      cumGpa: '累计绩点',
      earnedCredits: '已获学分',
      inProgress: '在修学分',
      remainingIncl: '剩余学分',
      curTermGpa: '当前学期绩点',
      setCurrentTerm: '设置当前学期',
      majorMinGpa: '专业最低绩点',
      officialPlan: '见官方计划',
      creditsByYear: '各学年学分进度',
      policyTitle: '形势与政策',
      sessionsAttended: '参加次数',
      sessionsUnit: '次',
      totalTime: '累计时长',
      minutesUnit: '分钟',
      // 说明未匹配规则。
      unmatchedRules: n => `${n} 门课程的成绩待配置绩点规则。`,
      manageCourses: '管理课程',
      deepAnalyze: 'AI 深度分析',
      analyzeRisk: 'AI 分析',
      // 构造学业概览提问。
      analyzeOverviewPrompt: track => track === 'China'
        ? '分析我目前的中方课程进度、剩余学分及形势与政策完成情况。'
        : '分析我目前的美方学业情况、GPA、学分进度及毕业要求。',
      recent: '最近',
      noHistory: '暂无聊天',
      newChatTitle: '新对话',
      renamePrompt: '重命名对话：',
      rename: '重命名',
      renamePlaceholder: '输入对话标题',
      moreActions: '更多',
      del: '删除',
      deletedToast: '已删除对话',
      restoreFail: '恢复对话失败',
      today: '今天',
      yesterday: '昨天',
      last7: '最近 7 天',
      earlier: '更早',
      sidebarAria: '导航与最近对话',
      toggleSidebar: '展开或收起侧栏',
      newChatBtn: '新聊天',
      quotaBtnAria: '查看使用额度',
      // 预览每日额度。
      previewDaily: p => `24 小时使用限额 · 剩余 ${p}%`,
      // 预览每月额度。
      previewMonthly: p => `每月使用限额 · 剩余 ${p}%`,
      previewPending: '正在读取用量…',
      // 生成额度耗尽标题。
      quotaTitleExhausted: dt => `你的使用额度已用完，将于 ${dt} 重置`,
      // 生成套餐额度标题。
      quotaTitlePlan: tier => `当前套餐：${tier}`,
      quotaSubExhausted: '升级订阅即可立即获得更多用量，或等待额度重置。',
      // 生成有效订阅说明。
      quotaSubActive: tier => tier === 'pro'
        ? '你当前享有最高档共享 AI 额度与长期历史记录。'
        : '24 小时与每月额度共用同一套用量统计。',
      // 提示升级套餐。
      upgradePlan: tier => tier === 'free' ? '升级订阅' : '查看订阅方案',
      dailyLimit: '24 小时用量上限',
      monthlyLimit: '每月用量上限',
      // 计算剩余百分比。
      leftPct: p => `剩余 ${p}%`,
      feedbackTitle: '告诉我们哪里出了问题',
      feedbackReasons: ['内容不准确', '数据或计算有误', '未按要求回答', '课程或申请信息过时', '排版或表达不清晰', '响应太慢或中断', '其他'],
      feedbackPlaceholder: '补充具体说明（可选）…',
      feedbackSubmit: '提交反馈',
      feedbackSent: '感谢你的反馈',
      feedbackClose: '关闭',
      feedbackSavedBadge: '已提交反馈',
      // Onboarding — Continuous-morph 3-step copy (single 《》 agreement row, no dots/back/duplicate footer)
      bubbles: [
        '嗨！',
        '有什么学业规划需要我帮忙吗？',
        '一起算算下学期的目标 GPA',
        '核对主辅修与毕业进度',
        '准备好了随时开始'
      ],
      pokeBubbles: [
        '嘿嘿，我在呢！',
        '点我干嘛，快开始吧～',
        '随时准备帮你算 GPA！',
        '嗯哼？有选课问题找我！'
      ],
      backAria: '返回上一步',
      onboard1TitleRe: 'Matins 条款已更新',
      onboard1Title: '认识 Matins',
      onboard1Lead: '你的专属学业规划助手，结合课程记录与培养方案提供清晰分析。',
      cap1Title: '学业成绩与 GPA 分析',
      cap1Desc: '精准计算当前 GPA、目标所需成绩及不同方案的影响。',
      cap2Title: '分学期选课规划',
      cap2Desc: '结合培养方案、先修要求与学分上限，拟定可确认的选课安排。',
      cap3Title: '毕业要求核查',
      cap3Desc: '对照主修、辅修与通识要求，清晰呈现已完成学分与待修项目。',
      cap4Title: '研究生申请参考',
      cap4Desc: '整理目标项目申请门槛、先修课参考及准备建议。',
      next: '继续',
      onboard2Title: '让 Matins 了解你的学业',
      onboard2Lead: '仅在你发起对话时按需读取授权记录，个人资料与附件严格隔离。',
      onboard3Title: '确认并开始使用',
      onboard3LeadHtml: '你可随时在<a class="gp-ai-inline-link" href="https://privacy.gpaway.cn/portal/ai" target="_blank" rel="noopener noreferrer" data-privacy-sso-link>隐私门户</a>调整偏好或撤回授权。',
      visionToggleMain: '上传图片与文件时发送原始内容',
      visionToggleSub: '仅在你主动上传图片或文件时，向当前所选模型发送原图或文档内容以提升解析效果。',
      dataToggleMain: '授权读取学业记录并传输至第三方模型服务',
      dataToggleSub: '允许 Matins 在你发起对话时按需读取已保存的课程、成绩与主动上传的附件，并发送至第三方大模型接口完成分析。',
      disclaimerToggleMain: '我知晓 AI 分析仅供参考，不构成官方认定或录取承诺',
      disclaimerToggleSub: '选课建议、GPA 测算、毕业核查、先修课对照及申研评估可能存在偏差，最终请以学校教务系统与目标院校官网为准，相关学业与申请决策由本人自行承担责任。',
      acceptToggleHtml: '我已阅读并同意<a class="gp-ai-inline-link" href="/legal/terms" target="_blank" rel="noopener noreferrer">《服务条款》</a>和<a class="gp-ai-inline-link" href="/legal/privacy" target="_blank" rel="noopener noreferrer">《隐私权政策》</a>。',
      acceptErr: '请先开启所有必需的确认开关，再开始使用 Matins。',
      startAi: '开始使用 Matins',
      startingAi: '正在进入…',
      // 判断模型额度是否耗尽。
      quotaModelExhausted: dt => `你的使用额度已用尽，将于 ${dt} 恢复。`,
      quotaModelExhaustedPlain: '你的使用额度已用尽，请升级订阅或等待恢复。',
      cancel: '取消',
      confirmBtn: '确认',
      withdrawTitle: '撤回 Matins 授权',
      withdrawBtnText: '确认撤回',
      savePlanTitle: '保存选课计划',
      // Chat
      greetTitle: '今天想规划什么？',
      greetSub: '结合你的课程记录、培养方案与共享知识库，为你提供参考建议。',
      quickPrompts: [
        '分析我目前的学业情况。',
        '我应该如何提高 GPA？',
        '帮我规划下学期选课。',
        '检查我距离毕业还有哪些要求。',
        '分析我申请目标院校的条件缺口。'
      ],
      customize: '自定义',
      scTitle: '自定义快捷指令',
      scAddTitle: '新增快捷指令',
      scEditTitle: '编辑快捷指令',
      scLabelPh: '简称（如：目标 GPA 测算）',
      scPromptPh: '点击后发送的完整提问内容...',
      scSave: '保存',
      scCancel: '取消',
      scFreeMsg: '升级至 Plus 最多可保存 10 条快捷指令，升级 Pro 不限数量。',
      scEmpty: '还没有自定义快捷指令。',
      // 判断算力额度是否超限。
      scLimitHit: n => `Plus 方案最多可保存 ${n} 条快捷指令，升级 Pro 不限数量。`,
      memoryNav: '记忆',
      memoryTitle: '记忆',
      memorySub: '让 Matins 在跨对话时记住你的长期学习偏好、目标与背景。',
      memoryToggleTitle: '开启记忆功能',
      memoryToggleSub: '默认关闭。开启后，下方保存的记忆摘要会作为参考上下文参与后续回答。',
      memoryStatusOn: '已启用',
      memoryStatusOff: '未开启',
      memoryLegalHtml: '开启或使用记忆功能前，请查阅<a class="gp-ai-inline-link" href="/legal/terms" target="_blank" rel="noopener noreferrer">《服务条款》</a>和<a class="gp-ai-inline-link" href="/legal/privacy" target="_blank" rel="noopener noreferrer">《隐私权政策》</a>。你可随时在<a class="gp-ai-inline-link" href="https://privacy.gpaway.cn/portal/ai" target="_blank" rel="noopener noreferrer" data-privacy-sso-link>隐私门户</a>管理授权。',
      memorySummaryTitle: '记忆摘要',
      memorySummaryHint: '可记录目标申请方向、选课节奏偏好、期望回复风格等信息；正式 GPA、学分与成绩始终以系统记录为准。',
      memoryPlaceholder: '例如：金融学主修兼修数学辅修，计划申请 2028 秋季金融工程或量化金融硕士，偏好用简洁表格整理选课方案。',
      memorySave: '保存摘要',
      memorySaving: '保存中…',
      memoryClear: '清空摘要',
      memoryClearTitle: '清空记忆摘要',
      memoryClearConfirm: '确认清空当前保存的记忆摘要吗？清空后无法恢复。',
      memoryClearOk: '已清空记忆摘要',
      memorySaveOk: '已保存记忆摘要',
      memoryEnableOk: '已开启记忆功能',
      memoryDisableOk: '已关闭记忆功能',
      memoryErr: '保存记忆设置失败，请稍后重试。',
      memoryUpdated: dt => `更新于 ${dt}`,
      memoryNotSaved: '尚未保存',
      memoryLoading: '正在读取记忆设置…',
      composerPlaceholder: '输入你的学业问题',
      addAttachment: '添加附件',
      uploadImage: '上传图片',
      uploadFile: '上传文件',
      plusOnly: 'Plus+',
      proOnly: 'Pro',
      imgTitleOn: '上传图片进行分析',
      imgTitleOff: '仅 Plus 及 Pro 用户可用',
      fileTitleOn: '上传文档进行解析分析',
      fileTitleOff: '仅 Pro 用户可用',
      web: '按需联网',
      webPriority: '优先联网',
      webTitle: '资料不足时按需查询公开院校信息，开启后优先联网核对。搜索词不包含个人成绩和附件。',
      chooseModel: '选择模型',
      noModels: '暂无可用模型',
      resetDefault: '恢复默认设置',
      effortNa: '当前模型不支持调节推理强度',
      effortFreeLocked: '免费计划已锁定快速模式',
      effortUnlockCta: '升级 Plus 解锁全部档位',
      send: '发送',
      stop: '停止生成',
      // 提示视觉识别限制。
      visionWarn: name => `当前模型 ${name} 不支持图片识别，发送时将尝试切换至兼容模型或提示你更换。`,
      statusReady: '已解析',
      statusFailed: '解析失败',
      statusUploading: '上传中',
      remove: '移除',
      copy: '复制',
      copied: '已复制到剪贴板',
      like: '点赞',
      dislike: '点踩',
      regen: '重新生成',
      // 生成步骤标签。
      stepsLabel: () => '已完成',
      thinkingLabel: '正在准备回答…',
      // 生成来源标签。
      analyzing: '正在分析...',
      stopped: '已停止生成。',
      // 提示发送失败。
      sendFailed: msg => msg || '分析未能完成，已保留你的输入与附件。',
      savePlanConfirm: '确认将这份规划草案中的课程保存至你的正式计划课程吗？',
      savePlanOk: '已保存至个人计划课程',
      savePlanFail: '保存失败',
      undoPlanOk: '已撤销本次计划变更',
      undoPlanFail: '撤销失败',
      confirmSavePlan: '确认保存至计划',
      undoSavePlan: '撤销保存',
      loginFirst: '请先登录 GPAway 账号。',
      imgTierToast: '上传图片仅 Plus 及 Pro 用户可用',
      fileTierToast: '上传文件仅 Pro 用户可用',
      sessionErr: '无法读取该会话',
      uploadErr: '附件上传失败',
      consentErrDefault: '授权保存失败，请重试。',
      consentNeed: '请先完成 Matins 使用确认',
      reqFailed: '请求失败，未扣额度',
      effort: { off: '快速', low: '轻度', high: '高', max: '最高' },
      settingsConsentOk: '已启用 · 可随时撤回',
      settingsConsentRe: '条款已更新，需重新确认',
      settingsConsentOff: '尚未启用或已撤回',
      withdrawConfirm: '确认撤回 Matins 授权？撤回后将停止后续 AI 数据处理，但不影响其他功能。',
      withdrawOk: '已撤回 Matins 授权',
      withdrawFail: '撤回失败',
      detTag: '精准计算',
      curGpaLabel: '当前 GPA',
      gradedCredits: '已计入绩点学分',
      targetGpa: '目标 GPA',
      // 计算所需平均分。
      avgNeeded: n => `未来 ${n} 学分需均达`,
      auditTag: '实时核对',
      metCourses: '已满足课程',
      inProgCourses: '在修课程',
      unmetCourses: '尚未满足',
      // 生成毕业要求标签。
      gradTitleTag: g => `个人 GPA ${g}`,
      prereqHead: '建议准备课程',
      takenTag: '已修',
      workingTag: '在修',
      plannedTag: '已计划',
      metTag: '已满足',
      unmetTag: '未达门槛',
      targetImpossible: n => `按新增 ${n} 学分无法达到目标`,
      targetAssumed: '示例学分',
      gpaTitle: 'GPA 分析',
      graduationNote: '正式毕业以学校审核为准。',
      draftSaved: '已保存至计划',
      draftPending: '草案待确认',
      creditsShort: '学分',
      scale4: '4.0 换算',
      userFallback: '当前账号'
    }
  }

  // 渲染行内标记。
  function renderInline(text) {
    let s = esc(text)
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>')
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>')
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
      const safe = safeUrl(url.replaceAll('&amp;', '&'))
      return safe ? `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>` : label
    })
    return s
  }

  // 按区块解析Markdown。
  function renderMarkdownBlocks(raw) {
    const src = String(raw || '').replace(/\r\n/g, '\n').replace(/([。！？.!?:：])[ \t]+(#{1,4}\s+)/g, '$1\n\n$2')
    const lines = src.split('\n')
    const blocks = []
    let inCode = false
    let codeBuf = []
    let listType = null
    let listItems = []
    let tableRows = []

    // 结束列表结构。
    const closeLists = () => {
      if (listType) {
        blocks.push(`<${listType}>\n${listItems.join('\n')}\n</${listType}>`)
        listType = null
        listItems = []
      }
    }
    // 结束表格结构。
    const closeTable = () => {
      if (!tableRows.length) return
      const rows = tableRows.filter(r => !/^[\s|:-]+$/.test(r))
      if (rows.length) {
        const parts = ['<table>']
        rows.forEach((r, idx) => {
          const cells = r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
          const tag = idx === 0 ? 'th' : 'td'
          parts.push((idx === 0 ? '<thead>' : idx === 1 ? '<tbody>' : '') + '<tr>' + cells.map(c => `<${tag}>${renderInline(c)}</${tag}>`).join('') + '</tr>' + (idx === 0 ? '</thead>' : ''))
        })
        if (rows.length > 1) parts.push('</tbody>')
        parts.push('</table>')
        blocks.push(parts.join('\n'))
      }
      tableRows = []
    }

    for (const line of lines) {
      if (line.trim().startsWith('```')) {
        closeLists(); closeTable()
        if (!inCode) { inCode = true; codeBuf = [] }
        else { blocks.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`); inCode = false }
        continue
      }
      if (inCode) { codeBuf.push(line); continue }
      if (/^\s*\|.*\|\s*$/.test(line)) { closeLists(); tableRows.push(line); continue }
      closeTable()
      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { closeLists(); blocks.push('<hr>'); continue }
      const hm = line.match(/^(#{1,4})\s+(.*)$/)
      if (hm) { closeLists(); const lvl = Math.max(2, hm[1].length); blocks.push(`<h${lvl}>${renderInline(hm[2])}</h${lvl}>`); continue }
      const ulm = line.match(/^\s*[-*•]\s+(.*)$/)
      if (ulm) {
        if (listType !== 'ul') { closeLists(); listType = 'ul'; listItems = [] }
        listItems.push(`<li>${renderInline(ulm[1])}</li>`)
        continue
      }
      const olm = line.match(/^\s*\d+[.)]\s+(.*)$/)
      if (olm) {
        if (listType !== 'ol') { closeLists(); listType = 'ol'; listItems = [] }
        listItems.push(`<li>${renderInline(olm[1])}</li>`)
        continue
      }
      closeLists()
      if (!line.trim()) continue
      blocks.push(`<p>${renderInline(line)}</p>`)
    }
    if (inCode && codeBuf.length) blocks.push(`<pre><code>${esc(codeBuf.join('\n'))}</code></pre>`)
    closeLists(); closeTable()
    return blocks
  }

  // 渲染Markdown正文。
  function renderMarkdown(raw) {
    return renderMarkdownBlocks(raw).join('\n')
  }

  // 按时间分组会话。
  function renderRing(pct) {
    const p = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)))
    const r = 28
    const c = 2 * Math.PI * r
    const offset = c * (1 - p / 100)
    return `<div class="gp-ai-ring" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100">
      <svg viewBox="0 0 68 68" aria-hidden="true">
        <circle class="gp-ai-ring-track" cx="34" cy="34" r="${r}"/>
        <circle class="gp-ai-ring-fill" cx="34" cy="34" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>
      </svg>
      <span class="gp-ai-ring-val">${p}%</span>
    </div>`
  }

  // 读取概览数据。
  function getOverviewData(bridge) {
    if (typeof bridge.getAcademicOverview === 'function') {
      const ov = bridge.getAcademicOverview()
      if (ov && ov.us && ov.china) return ov
    }
    const snap = bridge.getSnapshot?.() || []
    // 提供备用结果。
    const fallback = (key) => {
      const s = snap.find(x => x.system === key) || {}
      const completed = Number(s.completed) || 0
      const remaining = Number(s.remaining) || 0
      const total = completed + remaining
      return {
        system: key,
        gpa: s.gpa ?? null,
        gpaText: s.gpa != null ? Number(s.gpa).toFixed(2) : '—',
        completed,
        total,
        percent: total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0,
        inProgress: Number(s.inProgress) || 0,
        remaining,
        unmatched: s.unmatched || 0,
        minimumGpa: s.minimum ?? null,
        years: [],
        policyVisits: 0,
        policyMinutes: 0
      }
    }
    return { majorName: '', us: fallback('US'), china: fallback('China') }
  }

  // 请求工作区接口。
  async function apiFetch(bridge, action, options = {}) {
    const token = await bridge.getAccessToken()
    const uid = bridge.getUserId()
    if (!token || !uid) throw new Error(tr(isEn()).loginFirst)
    const headers = new Headers(options.headers || {})
    headers.set('Authorization', 'Bearer ' + token)
    headers.set('X-GPAway-Account', uid)
    if (options.body && typeof options.body !== 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    const qs = options.query ? '&' + new URLSearchParams(options.query).toString() : ''
    return fetch(`/api/account-status?action=${encodeURIComponent(action)}${qs}`, {
      method: options.method || 'GET',
      credentials: 'include',
      headers,
      body: options.body ? (typeof options.body === 'string' ? options.body : JSON.stringify(options.body)) : undefined,
      signal: options.signal
    })
  }

  // 校验头像地址。
  function isSafeAvatar(raw) {
    const s = String(raw || '').trim()
    if (!s) return ''
    if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) return s
    return safeUrl(s) || ''
  }

  // 解析用户资料。
  function resolveUserProfile(bridge, t) {
    let info = {}
    if (typeof bridge.getUserProfile === 'function') {
      try { info = bridge.getUserProfile() || {} } catch {}
    }
    const acct = window.__gpawayActiveAccount || {}
    let localProf = {}
    try {
      const keyId = acct.keyId || 'guest'
      localProf = JSON.parse(localStorage.getItem('gpaway.profile.v1:' + keyId) || '{}') || {}
    } catch {}
    const displayName = String(info.displayName || localProf.displayName || '').trim()
    const username = String(info.username || acct.username || bridge.getUserLabel?.() || '').trim()
    const avatar = isSafeAvatar(info.avatar || localProf.avatar || '')
    const label = displayName || username || t.userFallback
    return { label, avatar, avatarChar: label.slice(0, 1).toUpperCase() }
  }

  // 挂载界面。
  function mount(host, owner, bridge) {
    if (host.firstElementChild?.studyOwner === owner) {
      host.firstElementChild.__refresh?.()
      return
    }

    const bootCacheKey = 'gpaway.ai.boot.v1:' + String(owner || 'anon')
    // 注销后即使账号切换或网络请求晚到，也不能恢复这个工作区的授权与对话摘要。
    const ownerErased = () => window.GPAwayAccountErased?.(String(owner).replace(/^cloud-/, ''))
    // 读取启动缓存。
    function readBootCache() {
      if (ownerErased()) { clearBootCache(); return null }
      try {
        const raw = sessionStorage.getItem(bootCacheKey)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object') return null
        if (Date.now() - Number(parsed.at || 0) > 10 * 60_000) return null
        return parsed
      } catch { return null }
    }
    // 更新启动缓存。
    function writeBootCache() {
      try {
        if (ownerErased() || !state.consentValid) { clearBootCache(); return }
        sessionStorage.setItem(bootCacheKey, JSON.stringify({
          at: Date.now(),
          consentValid: true,
          consentVersion: state.consentVersion,
          tier: state.tier,
          defaultChatSlug: state.defaultChatSlug,
          selectedModel: state.selectedModel,
          sessions: state.sessions.filter(x=>!x.archived),
          shortcuts: state.shortcuts,
          shortcutLimit: state.shortcutLimit,
          meter: state.meter
        }))
      } catch {}
    }
    // 清理启动缓存。
    function clearBootCache() {
      try { sessionStorage.removeItem(bootCacheKey) } catch {}
    }

    const cached = readBootCache()
    const state = {
      activeView: 'chat', // 'chat' | 'overview'
      sidebarOpen: window.innerWidth > 1080,
      consentLoaded: Boolean(cached?.consentValid),
      consentValid: Boolean(cached?.consentValid),
      requiresReconsent: false,
      consentVersion: cached?.consentVersion || 'ai-v1.0',
      onboardStep: 1,
      onboardDir: 0,
      enteringWorkspace: false,
      allowVisionRawImage: true,
      tier: cached?.tier || 'free',
      models: [],
      defaultChatSlug: cached?.defaultChatSlug || '',
      selectedModel: cached?.selectedModel || cached?.defaultChatSlug || '',
      effort: 'off',
      online: false,
      sessions: Array.isArray(cached?.sessions) ? cached.sessions : [],
      currentSessionId: null,
      messages: [],
      openSteps: new Set(),
      userToggledSteps: new Map(),
      drafts: new Map(),
      attachments: [],
      shortcuts: Array.isArray(cached?.shortcuts) ? cached.shortcuts : [],
      shortcutLimit: cached?.shortcutLimit === undefined ? 0 : cached?.shortcutLimit,
      customizing:false, presets:[],
      editingShortcut: null,
      shortcutError: '',
      risks: [],
      busy: false,
      abortCtrl: null,
      meter: cached?.meter || null,
      plusOpen: false,
      modelPopOpen: false,
      modelView: 'slider', // 'slider' | 'list'
      quotaPopOpen: false,
      quotaPlacement: null,
      openHistMenuId: null,
      editingSessionId: null,
      openFeedbackIdx: null,
      feedbackDraft: { reason: '', note: '' },
      memory: {
        loaded: false,
        enabled: false,
        summary: '',
        draft: '',
        updatedAt: null,
        saving: false,
        maxLength: 1500
      }
    }

    const root = document.createElement('div')
    root.className = 'gp-ai-shell is-onboarding'
    root.setAttribute('data-i18n-skip', '')
    root.studyOwner = owner
    host.replaceChildren(root)

    // In-place popover closers (NEVER re-render full DOM on outside click!)
    // 收起额度浮层。
    function closeQuotaPop() {
      state.quotaPopOpen = false
      state.quotaPlacement = null
      root.querySelectorAll('.gp-ai-quota-wrap.is-open').forEach(w => w.classList.remove('is-open'))
      root.querySelectorAll('.gp-ai-quota-pop').forEach(p => { p.hidden = true })
      root.querySelectorAll('[data-quota-toggle]').forEach(b => b.setAttribute('aria-expanded', 'false'))
    }

    // 关闭历史菜单。
    function closeHistMenu() {
      state.openHistMenuId = null
      const menu = root.querySelector('.gp-ai-hist-menu')
      if (menu) menu.hidden = true
      root.querySelectorAll('.gp-ai-hist-item.is-menu-open').forEach(el => el.classList.remove('is-menu-open'))
      root.querySelectorAll('[data-hist-menu-toggle]').forEach(b => b.setAttribute('aria-expanded', 'false'))
    }

    // 关闭添加菜单。
    function closePlusMenu() {
      state.plusOpen = false
      const menu = root.querySelector('.gp-ai-plus-menu')
      const btn = root.querySelector('[data-plus-toggle]')
      if (menu) menu.hidden = true
      if (btn) btn.setAttribute('aria-expanded', 'false')
    }

    // 清理模型浮层切换中的过渡状态。
    let modelPopTransitionCleanup = null
    function clearModelPopTransition(pop) {
      if (modelPopTransitionCleanup) {
        modelPopTransitionCleanup()
        modelPopTransitionCleanup = null
      }
      if (!pop) return
      pop.classList.remove('is-switching')
      pop.style.height = ''
      pop.querySelector('.gp-ai-model-main')?.classList.remove('is-enter-from-left')
      pop.querySelector('.gp-ai-model-versions')?.classList.remove('is-enter-from-right')
    }

    // 关闭模型浮层。
    function closeModelPop() {
      state.modelPopOpen = false
      state.modelView = 'slider'
      const pop = root.querySelector('.gp-ai-model-pop')
      const btn = root.querySelector('[data-model-toggle]')
      if (pop) {
        clearModelPopTransition(pop)
        delete pop.dataset.placement
        pop.hidden = true
      }
      if (btn) btn.setAttribute('aria-expanded', 'false')
      syncModelPopView()
    }

    // 关闭全部浮层。
    function closeAllPopovers() {
      closePlusMenu()
      closeModelPop()
      closeQuotaPop()
      closeHistMenu()
    }

    // 在输入框上方稳定展开（仅顶部空间极小时才向下展开），视图切换期间保持同侧不跳动。
    function placeComposerMenu(menu, { keepSide = false } = {}) {
      if (!menu || menu.hidden) return
      const stage = menu.closest('.gp-ai-stage').getBoundingClientRect()
      const anchor = menu.parentElement.getBoundingClientRect()
      const above = Math.max(0, anchor.top - stage.top - 14)
      const below = Math.max(0, stage.bottom - anchor.bottom - 14)
      const isModelPop = menu.classList.contains('gp-ai-model-pop')
      let down
      if (keepSide && menu.dataset.placement) {
        down = menu.dataset.placement === 'down'
      } else if (isModelPop) {
        down = above < 168 && below > above
      } else {
        down = below > above && above < menu.scrollHeight + 2
      }
      menu.dataset.placement = down ? 'down' : 'up'
      menu.style.top = down ? 'calc(100% + 10px)' : 'auto'
      menu.style.bottom = down ? 'auto' : 'calc(100% + 10px)'
      menu.style.transformOrigin = down ? 'top right' : 'bottom right'
      const avail = Math.max(120, Math.floor(down ? below : above))
      menu.style.maxHeight = avail + 'px'
      if (isModelPop) {
        menu.style.overflowY = 'hidden'
        const listEl = menu.querySelector('.gp-ai-model-list')
        if (listEl) listEl.style.maxHeight = Math.min(292, Math.max(104, avail - 62)) + 'px'
      } else {
        menu.style.overflowY = 'auto'
      }
    }

    // 同步模型列表状态，并在思考档位与模型列表切换时执行平滑高度与位移过渡。
    function syncModelPopView({ animate = false } = {}) {
      const mainView = root.querySelector('.gp-ai-model-main')
      const listView = root.querySelector('.gp-ai-model-versions')
      if (!mainView || !listView) return
      const pop = mainView.parentElement
      const showList = state.modelView === 'list'
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

      if (!animate || !state.modelPopOpen || !pop || pop.hidden || reducedMotion) {
        clearModelPopTransition(pop)
        mainView.hidden = showList
        listView.hidden = !showList
        if (state.modelPopOpen && pop) {
          placeComposerMenu(pop, { keepSide: Boolean(pop.dataset.placement) })
        }
        return
      }

      const fromHeight = pop.getBoundingClientRect().height
      clearModelPopTransition(pop)
      mainView.hidden = showList
      listView.hidden = !showList
      placeComposerMenu(pop, { keepSide: true })

      const maxH = parseFloat(pop.style.maxHeight)
      const toHeight = Number.isFinite(maxH) && maxH > 0 ? Math.min(pop.scrollHeight, maxH) : pop.scrollHeight

      const entering = showList ? listView : mainView
      const enterCls = showList ? 'is-enter-from-right' : 'is-enter-from-left'
      entering.classList.add(enterCls)

      if (fromHeight > 0 && Math.abs(toHeight - fromHeight) > 1) {
        pop.style.height = fromHeight + 'px'
        pop.classList.add('is-switching')
        void pop.offsetHeight
        pop.style.height = toHeight + 'px'
      }

      let done = false
      const finish = () => {
        if (done) return
        done = true
        pop.removeEventListener('transitionend', onEnd)
        clearTimeout(timer)
        pop.classList.remove('is-switching')
        pop.style.height = ''
        entering.classList.remove(enterCls)
        if (modelPopTransitionCleanup === finish) modelPopTransitionCleanup = null
      }
      const onEnd = e => { if (e.target === pop && e.propertyName === 'height') finish() }
      pop.addEventListener('transitionend', onEnd)
      const timer = setTimeout(finish, 260)
      modelPopTransitionCleanup = finish
    }

    // 获取当前模型。
    function currentModel() {
      return state.models.find(m => m.slug === state.selectedModel) || state.models[0] || null
    }

    // 检查可用额度。
    function isQuotaExhausted() {
      const m = state.meter || {}
      return m.remainingPercent === 0 || m.monthlyPercent === 0
    }

    // 打开确认框。
    function openConfirmModal({ title, message, confirmText, cancelText, danger = false }) {
      return new Promise(resolve => {
        const backdrop = document.createElement('div')
        backdrop.className = 'gp-ai-confirm-backdrop'
        backdrop.setAttribute('data-i18n-skip', '')
        backdrop.innerHTML = `<div class="gp-ai-confirm-modal" role="dialog" aria-modal="true">
          <h2>${esc(title)}</h2>
          <p>${esc(message)}</p>
          <div class="gp-ai-confirm-acts">
            <button type="button" class="gp-ai-btn gp-ai-btn-secondary" data-cm-cancel>${esc(cancelText)}</button>
            <button type="button" class="gp-ai-btn ${danger ? 'gp-ai-btn-danger' : 'gp-ai-btn-primary'}" data-cm-ok>${esc(confirmText)}</button>
          </div>
        </div>`
        // 完成收尾并返回结果。
        const finish = val => {
          document.removeEventListener('keydown', onKey)
          backdrop.remove()
          resolve(val)
        }
        // 处理按键。
        const onKey = e => { if (e.key === 'Escape') finish(false) }
        document.addEventListener('keydown', onKey)
        backdrop.addEventListener('click', e => { if (e.target === backdrop) finish(false) })
        backdrop.querySelector('[data-cm-cancel]')?.addEventListener('click', () => finish(false))
        backdrop.querySelector('[data-cm-ok]')?.addEventListener('click', () => finish(true))
        document.body.appendChild(backdrop)
      })
    }

    // 就地同步输入区控件。
    function syncComposerControlsInPlace() {
      const t = tr(isEn())
      const sel = currentModel()
      const exhausted = isQuotaExhausted()
      const effortLockedByTier = state.tier === 'free'
      const sliderLocked = exhausted || effortLockedByTier
      const levels = Array.isArray(sel?.capabilities?.reasoning_levels) && sel.capabilities.reasoning_levels.length
        ? sel.capabilities.reasoning_levels
        : ['off']
      if (effortLockedByTier) state.effort = levels.includes('off') ? 'off' : levels[0]
      else if (!levels.includes(state.effort)) state.effort = levels[0]
      const effortIdx = Math.max(0, levels.indexOf(state.effort))
      const effortLabel = t.effort[state.effort] || t.effort.off

      const triggerLabel = root.querySelector('[data-model-toggle] span')
      if (triggerLabel) triggerLabel.textContent = `${sel?.display_name || t.chooseModel} · ${effortLabel}`

      const verLabel = root.querySelector('[data-model-versions-open] span')
      if (verLabel) verLabel.textContent = sel?.display_name || t.chooseModel

      const levelHead = root.querySelector('.gp-ai-level-head')
      if (levelHead) levelHead.classList.toggle('is-muted', sliderLocked)
      const levelStrong = root.querySelector('.gp-ai-level-head strong')
      if (levelStrong) levelStrong.textContent = effortLabel

      const track = root.querySelector('.gp-ai-track')
      const slider = root.querySelector('[data-effort-slider]')
      const ticks = root.querySelector('.gp-ai-track-ticks')
      const na = root.querySelector('.gp-ai-effort-na')
      const lockNote = root.querySelector('.gp-ai-effort-lock-note')
      if (track && slider && na) {
        if (levels.length > 1 || sliderLocked) {
          track.hidden = false
          na.hidden = true
          track.classList.toggle('is-locked', sliderLocked)
          track.style.setProperty('--level', sliderLocked ? '0' : String(effortIdx))
          track.style.setProperty('--steps', String(Math.max(1, (levels.length > 1 ? levels : ['off', 'low', 'high', 'max']).length - 1)))
          slider.disabled = sliderLocked
          slider.max = String(Math.max(0, (levels.length > 1 ? levels : ['off', 'low', 'high', 'max']).length - 1))
          slider.value = sliderLocked ? '0' : String(effortIdx)
          slider.setAttribute('aria-valuetext', effortLabel)
          if (ticks) ticks.innerHTML = (levels.length > 1 ? levels : ['off', 'low', 'high', 'max']).map(() => '<i></i>').join('')
          const knob = track.querySelector('.gp-ai-thumb-knob')
          if (knob) knob.innerHTML = sliderLocked ? ICONS.lock : ''
        } else {
          track.hidden = true
          na.hidden = false
        }
      }
      if (lockNote) lockNote.hidden = !(effortLockedByTier && !exhausted)

      root.querySelectorAll('[data-pick-model]').forEach(opt => {
        const active = opt.dataset.pickModel === sel?.slug
        opt.setAttribute('aria-pressed', String(active))
        const checkSlot = opt.querySelector('.gp-ai-opt-check')
        if (checkSlot) checkSlot.innerHTML = active ? ICONS.check : ''
      })

      const ta = root.querySelector('[data-composer-input]')
      const sendBtn = root.querySelector('[data-send-or-stop]')
      if (sendBtn && !state.busy) {
        const hasText = Boolean(ta?.value.trim())
        const hasAtt = state.attachments.some(a => a.id)
        sendBtn.disabled = !hasText && !hasAtt
      }
    }

    // 渲染额度控件。
    function renderQuotaWidget(t, en, placement) {
      const m = state.meter || {}
      const rawD = Number.isFinite(m.remainingPercent) ? m.remainingPercent : null
      const rawMo = Number.isFinite(m.monthlyPercent) ? m.monthlyPercent : null
      // 取整数百分比。
      const toWholePct = v => (v === null ? null : v <= 0 ? 0 : v < 1 ? 1 : Math.min(100, Math.round(v)))
      const dPct = toWholePct(rawD)
      const moPct = toWholePct(rawMo)
      const exhaustedDaily = rawD === 0
      const exhaustedMonthly = rawMo === 0
      const exhausted = exhaustedDaily || exhaustedMonthly
      const resetIso = exhaustedMonthly ? m.monthlyRestoreAt : m.dailyRestoreAt
      const resetDateStr = formatResetDate(resetIso, en)
      const tierLabel = tierDisplay(m.tier || state.tier)
      const headText = exhausted && resetDateStr
        ? t.quotaTitleExhausted(resetDateStr)
        : t.quotaTitlePlan(tierLabel)
      const subText = exhausted
        ? t.quotaSubExhausted
        : t.quotaSubActive(m.tier || state.tier)
      const isOpen = state.quotaPopOpen && state.quotaPlacement === placement

      const triggerHtml = `<div class="gp-ai-quota-wrap is-${placement}${isOpen ? ' is-open' : ''}">
        <button type="button" class="gp-ai-quota-trigger" data-quota-toggle="${placement}" aria-expanded="${isOpen}" aria-label="${esc(t.quotaBtnAria)}">
          ${ICONS.quotaRing(dPct, moPct)}
        </button>
        <span class="gp-ai-quota-preview" role="tooltip">
          <span>${esc(dPct !== null ? t.previewDaily(dPct) : t.previewPending)}</span>
          ${moPct !== null ? `<span>${esc(t.previewMonthly(moPct))}</span>` : ''}
        </span>
      </div>`

      const popHtml = `<div class="gp-ai-quota-pop" data-quota-pop="${placement}" role="dialog" data-i18n-skip ${isOpen ? '' : 'hidden'}>
        <h3 class="gp-ai-quota-head">${esc(headText)}</h3>
        <p class="gp-ai-quota-sub">${esc(subText)}</p>
        <button type="button" class="gp-ai-quota-cta" data-quota-upgrade>${esc(t.upgradePlan(m.tier || state.tier))}</button>
        <div class="gp-ai-quota-div"></div>
        <div class="gp-ai-quota-rows">
          <div class="gp-ai-quota-row">
            <div class="gp-ai-quota-row-top">
              <span>${esc(t.dailyLimit)}</span>
              <strong class="${dPct !== null && dPct <= 15 ? 'is-low' : ''}">${esc(dPct !== null ? t.leftPct(dPct) : '—')}</strong>
            </div>
            <small>${esc(formatCountdown(m.dailyRestoreAt, 24, en))}</small>
          </div>
          <div class="gp-ai-quota-row">
            <div class="gp-ai-quota-row-top">
              <span>${esc(t.monthlyLimit)}</span>
              <strong class="${moPct !== null && moPct <= 15 ? 'is-low' : ''}">${esc(moPct !== null ? t.leftPct(moPct) : '—')}</strong>
            </div>
            <small>${esc(formatCountdown(m.monthlyRestoreAt, 720, en))}</small>
          </div>
        </div>
      </div>`

      return { triggerHtml, popHtml }
    }

    // 切换额度浮层。
    function toggleQuotaPop(placement) {
      if (state.quotaPopOpen && state.quotaPlacement === placement) {
        closeQuotaPop()
        return
      }
      closeQuotaPop()
      closePlusMenu()
      closeModelPop()
      closeHistMenu()
      const pop = root.querySelector(`[data-quota-pop="${placement}"]`)
      const btn = root.querySelector(`[data-quota-toggle="${placement}"]`)
      const wrap = btn?.closest('.gp-ai-quota-wrap')
      if (!pop || !btn) return
      pop.hidden = false
      wrap?.classList.add('is-open')
      btn.setAttribute('aria-expanded', 'true')
      state.quotaPopOpen = true
      state.quotaPlacement = placement
    }

    // 就地刷新用户标识。
    function syncUserChipInPlace() {
      const chip = root.querySelector('.gp-ai-user-chip')
      if (!chip) return
      const t = tr(isEn())
      const prof = resolveUserProfile(bridge, t)
      const cacheKey = prof.label + '|' + prof.avatar
      if (chip.__lastKey === cacheKey) return
      chip.__lastKey = cacheKey
      const avatarEl = chip.querySelector('.gp-ai-user-avatar')
      const nameEl = chip.querySelector('.gp-ai-user-copy strong')
      if (avatarEl) {
        avatarEl.innerHTML = prof.avatar ? `<img src="${esc(prof.avatar)}" alt="${esc(prof.label)}">` : esc(prof.avatarChar)
      }
      if (nameEl) nameEl.textContent = prof.label
    }

    // Bind global outside-click, Escape & profile-sync listeners ONCE per mounted root
    // 聚焦时同步状态。
    const onFocusSync = () => {
      syncUserChipInPlace()
      if (!state.consentValid && state.onboardStep === 3) warmSsoCookie()
    }
    // 处理页面指针按下。
    const onDocPointerDown = e => {
      if (!root.isConnected) {
        document.removeEventListener('pointerdown', onDocPointerDown, true)
        document.removeEventListener('keydown', onDocKeyDown)
        window.removeEventListener('storage', syncUserChipInPlace)
        window.removeEventListener('focus', onFocusSync)
        return
      }
      const target = e.target
      if (state.plusOpen && !target.closest('.gp-ai-add-wrap')) closePlusMenu()
      if (state.modelPopOpen && !target.closest('.gp-ai-model-wrap')) closeModelPop()
      if (state.quotaPopOpen && !target.closest('.gp-ai-quota-pop') && !target.closest('[data-quota-toggle]')) closeQuotaPop()
      if (state.openHistMenuId && !target.closest('.gp-ai-hist-menu') && !target.closest('[data-hist-menu-toggle]')) closeHistMenu()
    }
    // 处理页面按键。
    const onDocKeyDown = e => {
      if (!root.isConnected) return
      if (e.key === 'Escape') {
        if(state.customizing){state.customizing=false;state.editingShortcut=null;updateQuickPromptsInPlace()}
        else if (state.modelPopOpen && state.modelView === 'list') { state.modelView = 'slider'; syncModelPopView({ animate: true }) }
        else if (state.openFeedbackIdx !== null) { state.openFeedbackIdx = null; syncFeedbackBoxInPlace(Number(root.querySelector('[data-feedback-box]')?.dataset.feedbackBox ?? -1)) }
        else closeAllPopovers()
      }
    }
    document.addEventListener('pointerdown', onDocPointerDown, true)
    document.addEventListener('keydown', onDocKeyDown)
    window.addEventListener('storage', syncUserChipInPlace)
    window.addEventListener('focus', onFocusSync)

    // 渲染进度明细。
    function renderTrackDetails(trackData, isUS, t, en) {
      if (isUS) {
        const termHint = trackData.currentTermLabel
          ? esc(translateTerm(trackData.currentTermLabel, en))
          : `<button type="button" data-open-settings>${esc(t.setCurrentTerm)}</button>`
        const minText = trackData.minimumGpa != null ? Number(trackData.minimumGpa).toFixed(2) : esc(t.officialPlan)
        const yearsHtml = Array.isArray(trackData.years) && trackData.years.length
          ? `<div class="gp-ai-subhead">${esc(t.creditsByYear)}</div>
             ${trackData.years.map(y => {
               const tot = Number(y.total) || 0
               const comp = Number(y.completed) || 0
               const w = tot > 0 ? Math.min(100, Math.round((comp / tot) * 100)) : 0
               return `<div class="gp-ai-year-row">
                 <div class="gp-ai-year-top"><span>${esc(translateYear(y.year, en))}</span><span>${comp} / ${tot}</span></div>
                 <div class="gp-ai-bar"><span style="width:${w}%"></span></div>
               </div>`
             }).join('')}`
          : ''
        return `
          <div class="gp-ai-kv-row"><span>${esc(t.inProgress)}</span><strong>${trackData.inProgress}</strong></div>
          <div class="gp-ai-kv-row"><span>${esc(t.remainingIncl)}</span><strong>${trackData.remaining}</strong></div>
          <div class="gp-ai-kv-row"><span>${esc(t.curTermGpa)}</span><strong>${esc(trackData.currentTermGpaText || '—')}</strong></div>
          <div class="gp-ai-kv-hint">${termHint}</div>
          <div class="gp-ai-kv-row"><span>${esc(t.majorMinGpa)}</span><strong>${minText}</strong></div>
          ${yearsHtml}
          ${trackData.unmatched ? `<div class="gp-ai-kv-hint" style="margin-top:4px;">${esc(t.unmatchedRules(trackData.unmatched))}</div>` : ''}`
      }
      const visits = Number(trackData.policyVisits) || 0
      const mins = Number(trackData.policyMinutes) || 0
      return `
        <div class="gp-ai-kv-row"><span>${esc(t.inProgress)}</span><strong>${trackData.inProgress}</strong></div>
        <div class="gp-ai-kv-row"><span>${esc(t.remainingIncl)}</span><strong>${trackData.remaining}</strong></div>
        <div class="gp-ai-subhead">${esc(t.policyTitle)}</div>
        <div class="gp-ai-kv-row"><span>${esc(t.sessionsAttended)}</span><strong>${visits} / 12 ${esc(t.sessionsUnit)}</strong></div>
        <div class="gp-ai-kv-row"><span>${esc(t.totalTime)}</span><strong>${mins.toLocaleString(en ? 'en-US' : 'zh-CN')} / 1,350 ${esc(t.minutesUnit)}</strong></div>
        ${trackData.unmatched ? `<div class="gp-ai-kv-hint" style="margin-top:4px;">${esc(t.unmatchedRules(trackData.unmatched))}</div>` : ''}`
    }

    // 渲染概览页。
    function renderOverviewView(t, en) {
      const ov = getOverviewData(bridge)
      // 渲染概览卡片。
      const renderCardOv = (trackData, isUS) => `
        <section class="gp-ai-ov-card">
          <div class="gp-ai-ov-card-top">
            <h2>${esc(isUS ? t.usTrack : t.cnTrack)}</h2>
          </div>
          <div class="gp-ai-ov-hero">
            <div class="gp-ai-ov-kpis">
              <div class="gp-ai-ov-kpi">
                <small>${esc(t.cumGpa)}</small>
                <strong>${esc(trackData.gpaText || '—')}</strong>
              </div>
              <div class="gp-ai-ov-kpi">
                <small>${esc(t.earnedCredits)}</small>
                <strong>${trackData.completed} <span>/ ${trackData.total}</span></strong>
              </div>
            </div>
            ${renderRing(trackData.percent)}
          </div>
          <div class="gp-ai-ov-details">${renderTrackDetails(trackData, isUS, t, en)}</div>
          <div class="gp-ai-ov-actions">
            <button type="button" class="gp-ai-btn gp-ai-btn-secondary" data-open-courses="${isUS ? 'US' : 'China'}">${esc(t.manageCourses)}</button>
            <button type="button" class="gp-ai-btn gp-ai-btn-primary" data-analyze-overview="${isUS ? 'US' : 'China'}">${esc(t.deepAnalyze)}</button>
          </div>
        </section>`

      return `<div class="gp-ai-overview-view">
        <div class="gp-ai-ov-inner">
          <div class="gp-ai-ov-head">
            <div>
              <h1>${esc(t.overview)}</h1>
              ${ov.majorName ? `<p>${esc(ov.majorName)}</p>` : ''}
            </div>
          </div>
          <div class="gp-ai-ov-grid">
            ${renderCardOv(ov.us, true)}
            ${renderCardOv(ov.china, false)}
          </div>
        </div>
      </div>`
    }

    // 渲染记忆设置与摘要页。
    function renderMemoryView(t, en) {
      const mem = state.memory
      const maxLen = Number(mem.maxLength) || 1500
      const curLen = String(mem.draft || '').length
      const updatedLabel = mem.updatedAt ? t.memoryUpdated(formatResetDate(mem.updatedAt, en)) : t.memoryNotSaved
      const dirty = mem.draft !== mem.summary
      return `<div class="gp-ai-overview-view">
        <div class="gp-ai-memory-inner">
          <div class="gp-ai-ov-head">
            <div>
              <h1>${esc(t.memoryTitle)}</h1>
              <p>${esc(t.memorySub)}</p>
            </div>
          </div>
          <section class="gp-ai-ov-card gp-ai-memory-card">
            <label class="gp-ai-switch-row gp-ai-memory-toggle-row">
              <div class="gp-ai-switch-copy">
                <strong>${esc(t.memoryToggleTitle)}</strong>
                <span>${esc(t.memoryToggleSub)}</span>
              </div>
              <span class="gp-ai-switch">
                <input type="checkbox" data-memory-toggle ${mem.enabled ? 'checked' : ''} ${mem.saving || !mem.loaded ? 'disabled' : ''}>
                <span class="gp-ai-switch-track" aria-hidden="true"></span>
              </span>
            </label>
            <p class="gp-ai-memory-legal">${t.memoryLegalHtml}</p>
          </section>
          <section class="gp-ai-ov-card gp-ai-memory-card">
            <div class="gp-ai-memory-head">
              <h2>${esc(t.memorySummaryTitle)}</h2>
              <span class="gp-ai-memory-badge ${mem.enabled ? 'is-on' : 'is-off'}">${esc(mem.enabled ? t.memoryStatusOn : t.memoryStatusOff)}</span>
            </div>
            <p class="gp-ai-memory-hint">${esc(t.memorySummaryHint)}</p>
            ${mem.loaded ? `<textarea class="gp-ai-memory-textarea" data-memory-input maxlength="${maxLen}" placeholder="${esc(t.memoryPlaceholder)}" ${mem.saving ? 'disabled' : ''}>${esc(mem.draft)}</textarea>` : `<p class="gp-ai-memory-hint">${esc(t.memoryLoading)}</p>`}
            <div class="gp-ai-memory-foot">
              <div class="gp-ai-memory-meta">
                <span data-memory-count>${curLen} / ${maxLen}</span>
                <span>${esc(updatedLabel)}</span>
              </div>
              <div class="gp-ai-memory-actions">
                <button type="button" class="gp-ai-btn gp-ai-btn-secondary" data-memory-clear ${mem.saving || (!mem.summary && !mem.draft) ? 'disabled' : ''}>${esc(t.memoryClear)}</button>
                <button type="button" class="gp-ai-btn gp-ai-btn-primary" data-memory-save ${mem.saving || !mem.loaded || !dirty ? 'disabled' : ''}>${esc(mem.saving ? t.memorySaving : t.memorySave)}</button>
              </div>
            </div>
          </section>
        </div>
      </div>`
    }

    // 生成历史会话列表。
    function archiveText(zh,hant,en){
      return isEn()?en:/hant|tw|hk/i.test(document.documentElement.dataset.lang||document.documentElement.lang)?hant:zh
    }
    function renderHistoryListHtml(t) {
      const rows=state.sessions.filter(x=>!x.archived)
      const empty=archiveText('暂无内容','暫無內容','No content yet')
      const more=(archived)=>'<button class="gp-ai-btn" data-more-history="'+Number(archived)+'">'+archiveText('加载更多','載入更多','Load more')+'</button>'
      const groups=[
        ...(state.showArchive?[{label:'',items:state.sessions.filter(x=>x.archived),archived:true}]:[]),
        {label:archiveText('置顶','置頂','Pinned'),items:rows.filter(x=>x.pinned)},
        {label:t.recent,items:rows.filter(x=>!x.pinned)}
      ]
      return groups.map(g => `
            ${g.label?'<div class="gp-ai-hist-group">'+esc(g.label)+'</div>':''}
            ${g.items.length?'':'<div class="gp-ai-hist-empty">'+esc(g.archived&&state.loadingArchive?t.loading||'…':empty)+'</div>'}
            ${g.items.map(s => {
              const activeCls = state.activeView === 'chat' && s.id === state.currentSessionId ? 'is-active' : ''
              if (state.editingSessionId === s.id) {
                return `<div class="gp-ai-hist-item is-editing ${activeCls}" data-hist-row="${esc(s.id)}">
                  <input type="text" class="gp-ai-hist-rename-input" data-rename-input="${esc(s.id)}" value="${esc(s.title || '')}" maxlength="120" placeholder="${esc(t.renamePlaceholder)}" aria-label="${esc(t.rename)}">
                </div>`
              }
              const menuOpen = state.openHistMenuId === s.id
              return `<div class="gp-ai-hist-item ${activeCls} ${menuOpen ? 'is-menu-open' : ''}" data-hist-row="${esc(s.id)}">
                <button type="button" class="gp-ai-hist-title" data-open-session="${esc(s.id)}" title="${esc(s.title)}">${esc(s.title || t.newChatTitle)}</button>
                <button type="button" class="gp-ai-hist-more" data-hist-menu-toggle="${esc(s.id)}" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-label="${esc(t.moreActions)}" title="${esc(t.moreActions)}">${ICONS.more}</button>
              </div>`
            }).join('')}
            ${g.archived&&state.archiveMore?more(true):''}
          `).join('')+(state.hasMore?more(false):'')
    }

    // 渲染侧栏。
    function renderSidebar(t, en) {
      const listHtml = renderHistoryListHtml(t)
      const prof = resolveUserProfile(bridge, t)
      const tierLabel = tierDisplay(state.meter?.tier || state.tier)
      const quota = renderQuotaWidget(t, en, 'sidebar')

      return `<aside class="gp-ai-sidebar" aria-label="${esc(t.sidebarAria)}">
        <div class="gp-ai-sidebar-inner">
          <div class="gp-ai-side-nav">
            <button type="button" class="gp-ai-nav-item ${state.activeView === 'chat' && !state.currentSessionId && !state.messages.length ? 'is-active' : ''}" data-nav-chat>
              ${ICONS.newChat}
              <span class="gp-ai-nav-label">${esc(t.newChat)}</span>
            </button>
            <button type="button" class="gp-ai-nav-item ${state.activeView === 'overview' ? 'is-active' : ''}" data-nav-overview>
              ${ICONS.overview}
              <span class="gp-ai-nav-label">${esc(t.overview)}</span>
            </button>
            <button type="button" class="gp-ai-nav-item" data-chat-archive aria-expanded="${!!state.showArchive}">
              ${ICONS.archive}
              <span class="gp-ai-nav-label">${archiveText('归档聊天','歸檔聊天','Archived chats')}</span>
              <span aria-hidden="true">${state.showArchive?'⌄':'›'}</span>
            </button>
            <button type="button" class="gp-ai-nav-item ${state.activeView === 'memory' ? 'is-active' : ''}" data-nav-memory>
              ${ICONS.memory}
              <span class="gp-ai-nav-label">${esc(t.memoryNav)}</span>
            </button>
          </div>
          <div class="gp-ai-hist-list">${listHtml}</div>
          <div class="gp-ai-sidebar-foot">
            <button type="button" class="gp-ai-user-chip" data-open-settings title="${esc(prof.label)}">
              <span class="gp-ai-user-avatar" aria-hidden="true">${prof.avatar ? `<img src="${esc(prof.avatar)}" alt="${esc(prof.label)}">` : esc(prof.avatarChar)}</span>
              <span class="gp-ai-user-copy">
                <strong>${esc(prof.label)}</strong>
                <small>${esc(tierLabel)}</small>
              </span>
            </button>
            ${quota.triggerHtml}
            ${quota.popHtml}
          </div>
        </div>
        <div class="gp-ai-hist-menu" role="menu" hidden></div>
      </aside>
      <div class="gp-ai-sidebar-backdrop" data-close-sidebar ${state.sidebarOpen && window.innerWidth <= 960 ? '' : 'hidden'}></div>`
    }

    // 就地更新历史会话。
    function updateHistoryListInPlace() {
      const list = root.querySelector('.gp-ai-hist-list')
      if (!list) return
      const t = tr(isEn())
      list.innerHTML = renderHistoryListHtml(t)
      bindHistoryItemEvents(t)
    }

    let bubbleTimer = 0
    let bubbleIdx = 0
    let pokeIdx = 0
    let pokeTimer = 0
    let onboardTransitioning = false
    let openingTimer = 0
    let ssoWarmupAt = 0

    // 预热单点登录凭据。
    function warmSsoCookie() {
      if (Date.now() - ssoWarmupAt < 60_000) return
      ssoWarmupAt = Date.now()
      Promise.resolve(bridge.getAccessToken?.()).then(tok => {
        if (!tok) return
        fetch('/api/account-status', {
          method: 'POST',
          credentials: 'same-origin',
          keepalive: true,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
          body: JSON.stringify({ ticket: 'issue' })
        }).catch(() => {})
      }).catch(() => {})
    }

    // 停止气泡轮播。
    function stopBubbleCycle() {
      if (bubbleTimer) { clearInterval(bubbleTimer); bubbleTimer = 0 }
    }

    // 启动气泡轮播。
    function startBubbleCycle(t) {
      stopBubbleCycle()
      if (state.onboardStep !== 1 || !Array.isArray(t.bubbles) || t.bubbles.length < 2) return
      bubbleIdx = 0
      bubbleTimer = setInterval(() => {
        if (!root.isConnected || state.consentValid || state.onboardStep !== 1) {
          stopBubbleCycle()
          return
        }
        const b = root.querySelector('[data-onboard-bubble]')
        if (!b) return
        bubbleIdx = (bubbleIdx + 1) % t.bubbles.length
        b.classList.add('is-swapping')
        setTimeout(() => {
          if (!b.isConnected || state.onboardStep !== 1) return
          b.textContent = t.bubbles[bubbleIdx]
          b.classList.remove('is-swapping')
        }, 220)
      }, 2600)
    }

    // 渲染引导步骤内容。
    function renderOnboardStepContent(t) {
      const step = state.onboardStep
      if (step === 1) {
        return `<div class="gp-ai-onboard-hero">
          <h1 class="gp-ai-onboard-title">${esc(state.requiresReconsent ? t.onboard1TitleRe : t.onboard1Title)}</h1>
          <p class="gp-ai-onboard-lead">${esc(t.onboard1Lead)}</p>
        </div>
        <div class="gp-ai-onboard-cta-stack">
          <button type="button" class="gp-ai-btn gp-ai-btn-primary gp-ai-onboard-cta" data-onboard-next>${esc(t.next)}</button>
        </div>`
      }
      if (step === 2) {
        return `<div class="gp-ai-onboard-hero">
          <h1 class="gp-ai-onboard-title">${esc(t.onboard2Title)}</h1>
          <p class="gp-ai-onboard-lead">${esc(t.onboard2Lead)}</p>
        </div>
        <div class="gp-ai-onboard-sheet">
          <div class="gp-ai-onboard-row"><div class="gp-ai-row-icon" aria-hidden="true">${ICONS.calc}</div><div class="gp-ai-row-copy"><strong>${esc(t.cap1Title)}</strong><span>${esc(t.cap1Desc)}</span></div></div>
          <div class="gp-ai-onboard-row"><div class="gp-ai-row-icon" aria-hidden="true">${ICONS.calendar}</div><div class="gp-ai-row-copy"><strong>${esc(t.cap2Title)}</strong><span>${esc(t.cap2Desc)}</span></div></div>
          <div class="gp-ai-onboard-row"><div class="gp-ai-row-icon" aria-hidden="true">${ICONS.checkCircle}</div><div class="gp-ai-row-copy"><strong>${esc(t.cap3Title)}</strong><span>${esc(t.cap3Desc)}</span></div></div>
          <div class="gp-ai-onboard-row"><div class="gp-ai-row-icon" aria-hidden="true">${ICONS.cap}</div><div class="gp-ai-row-copy"><strong>${esc(t.cap4Title)}</strong><span>${esc(t.cap4Desc)}</span></div></div>
        </div>
        <div class="gp-ai-onboard-cta-stack">
          <button type="button" class="gp-ai-btn gp-ai-btn-primary gp-ai-onboard-cta" data-onboard-next>${esc(t.next)}</button>
        </div>`
      }
      return `<div class="gp-ai-onboard-hero">
        <h1 class="gp-ai-onboard-title">${esc(t.onboard3Title)}</h1>
        <p class="gp-ai-onboard-lead">${t.onboard3LeadHtml}</p>
      </div>
      <div class="gp-ai-onboard-sheet">
        <label class="gp-ai-switch-row">
          <div class="gp-ai-switch-copy">
            <strong>${esc(t.visionToggleMain)}</strong>
            <span>${esc(t.visionToggleSub)}</span>
          </div>
          <span class="gp-ai-switch">
            <input type="checkbox" id="gp-ai-vision-toggle" ${state.allowVisionRawImage ? 'checked' : ''}>
            <span class="gp-ai-switch-track" aria-hidden="true"></span>
          </span>
        </label>
        <div class="gp-ai-switch-row" data-switch-row="gp-ai-data-check">
          <div class="gp-ai-switch-copy">
            <strong>${esc(t.dataToggleMain)}</strong>
            <span>${esc(t.dataToggleSub)}</span>
          </div>
          <span class="gp-ai-switch">
            <input type="checkbox" id="gp-ai-data-check">
            <span class="gp-ai-switch-track" aria-hidden="true"></span>
          </span>
        </div>
        <div class="gp-ai-switch-row" data-switch-row="gp-ai-disclaimer-check">
          <div class="gp-ai-switch-copy">
            <strong>${esc(t.disclaimerToggleMain)}</strong>
            <span>${esc(t.disclaimerToggleSub)}</span>
          </div>
          <span class="gp-ai-switch">
            <input type="checkbox" id="gp-ai-disclaimer-check">
            <span class="gp-ai-switch-track" aria-hidden="true"></span>
          </span>
        </div>
        <div class="gp-ai-switch-row" data-switch-row="gp-ai-accept-check">
          <div class="gp-ai-switch-copy">
            <strong>${t.acceptToggleHtml}</strong>
          </div>
          <span class="gp-ai-switch">
            <input type="checkbox" id="gp-ai-accept-check">
            <span class="gp-ai-switch-track" aria-hidden="true"></span>
          </span>
        </div>
      </div>
      <p id="gp-ai-consent-err" class="gp-ai-consent-err" hidden></p>
      <div class="gp-ai-onboard-cta-stack">
        <button type="button" class="gp-ai-btn gp-ai-btn-primary gp-ai-onboard-cta" data-consent-submit>${esc(t.startAi)}</button>
      </div>`
    }

    // 渲染引导外框。
    function renderOnboardingShell(t) {
      const step = state.onboardStep
      const firstBubble = Array.isArray(t.bubbles) && t.bubbles[0] ? t.bubbles[0] : ''
      return `<div class="gp-ob-scroll is-opening" data-step="${step}">
        <div class="gp-ob-aura" aria-hidden="true"></div>
        <button type="button" class="gp-ob-back" data-onboard-back aria-label="${esc(t.backAria)}" title="${esc(t.backAria)}">${ICONS.chevLeft}</button>
        <div class="gp-ob-stage">
          <div class="gp-ob-visual">
            <span class="gp-ob-bubble" data-onboard-bubble aria-hidden="true">${esc(firstBubble)}</span>
            <div class="gp-ob-orb-zone">
              <span class="gp-ob-orbit is-1" aria-hidden="true">${ICONS.calc}</span>
              <span class="gp-ob-orbit is-2" aria-hidden="true">${ICONS.calendar}</span>
              <span class="gp-ob-orbit is-3" aria-hidden="true">${ICONS.checkCircle}</span>
              <span class="gp-ob-orbit is-4" aria-hidden="true">${ICONS.cap}</span>
              <div class="gp-ob-core-float">
                <div class="gp-ob-core" role="button" tabindex="0" aria-label="Matins" data-ob-mascot>
                  <span class="gp-ob-ripple" aria-hidden="true"></span>
                  <span class="gp-ob-ring" aria-hidden="true"></span>
                  <span class="gp-ob-eyes" aria-hidden="true"><i></i><i></i></span>
                  <div class="gp-ob-card-face" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/><path class="gp-ob-check" d="m9 12 2 2 4-4"/></svg>
                    <div class="gp-ob-skel"><span></span><span></span><span></span></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div class="gp-ob-content">${renderOnboardStepContent(t)}</div>
        </div>
      </div>`
    }

    // 绑定引导外框事件。
    function bindOnboardShellEvents(scrollEl, t) {
      if (!scrollEl) return
      const backBtn = scrollEl.querySelector('[data-onboard-back]')
      backBtn?.addEventListener('click', () => {
        if (state.onboardStep > 1) {
          transitionOnboardStep(Math.max(1, state.onboardStep - 1), t)
        }
      })
      const mascot = scrollEl.querySelector('[data-ob-mascot]')
      // 触发吉祥物互动。
      const pokeMascot = () => {
        if (!mascot || state.onboardStep === 3) return
        mascot.classList.remove('is-poked')
        void mascot.offsetWidth
        mascot.classList.add('is-poked')
        if (pokeTimer) clearTimeout(pokeTimer)
        pokeTimer = setTimeout(() => mascot.classList.remove('is-poked'), 640)
        if (state.onboardStep === 1 && Array.isArray(t.pokeBubbles) && t.pokeBubbles.length) {
          const b = scrollEl.querySelector('[data-onboard-bubble]')
          if (b) {
            const msg = t.pokeBubbles[pokeIdx % t.pokeBubbles.length]
            pokeIdx++
            b.classList.add('is-swapping')
            setTimeout(() => {
              if (!b.isConnected || state.onboardStep !== 1) return
              b.textContent = msg
              b.classList.remove('is-swapping')
            }, 140)
            startBubbleCycle(t)
          }
        }
      }
      mascot?.addEventListener('click', pokeMascot)
      mascot?.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          pokeMascot()
        }
      })
      if (openingTimer) clearTimeout(openingTimer)
      openingTimer = setTimeout(() => {
        scrollEl.classList.remove('is-opening')
      }, 1050)
    }

    // 在引导步骤间执行过渡。
    function transitionOnboardStep(nextStep, t) {
      if (onboardTransitioning) return
      const scrollEl = root.querySelector('.gp-ob-scroll')
      const contentEl = root.querySelector('.gp-ob-content')
      const orbZone = root.querySelector('.gp-ob-orb-zone') || root.querySelector('.gp-ob-visual')
      if (!scrollEl || !contentEl) {
        state.onboardStep = nextStep
        render()
        return
      }
      onboardTransitioning = true
      scrollEl.classList.remove('is-opening')
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      const prevStep = state.onboardStep
      const bubbleEl = scrollEl.querySelector('[data-onboard-bubble]')
      if (prevStep === 1 && nextStep !== 1) {
        stopBubbleCycle()
        bubbleEl?.classList.add('is-fading-out')
      }
      contentEl.classList.remove('is-staged', 'is-revealing')
      contentEl.classList.add('is-leaving')
      // 替换当前内容。
      const swap = () => {
        const beforeRect = (!reduced && orbZone) ? orbZone.getBoundingClientRect() : null
        const beforeCenterY = beforeRect ? beforeRect.top + beforeRect.height / 2 : null
        state.onboardStep = nextStep
        scrollEl.dataset.step = String(nextStep)
        bubbleEl?.classList.remove('is-fading-out')
        if (nextStep === 1) startBubbleCycle(t)
        else stopBubbleCycle()
        if (nextStep === 3) warmSsoCookie()
        contentEl.classList.remove('is-leaving')
        contentEl.classList.add('is-staged')
        contentEl.innerHTML = renderOnboardStepContent(t)
        bindOnboardContentEvents(contentEl, t)
        let deltaY = 0
        if (!reduced && orbZone && beforeCenterY !== null) {
          const afterRect = orbZone.getBoundingClientRect()
          const afterCenterY = afterRect.top + afterRect.height / 2
          deltaY = beforeCenterY - afterCenterY
          if (Math.abs(deltaY) > 1) {
            orbZone.style.transition = 'none'
            orbZone.style.transform = `translate3d(0, ${deltaY}px, 0)`
            void orbZone.offsetHeight
            orbZone.style.transition = 'transform 560ms cubic-bezier(0.22, 1, 0.36, 1)'
            orbZone.style.transform = 'translate3d(0, 0, 0)'
          }
        }
        const contentDelay = reduced ? 0 : (deltaY > 24 ? 270 : 90)
        // 显示目标内容。
        const reveal = () => {
          void contentEl.offsetHeight
          contentEl.classList.remove('is-staged')
          contentEl.classList.add('is-revealing')
        }
        if (contentDelay === 0) reveal()
        else setTimeout(reveal, contentDelay)
        setTimeout(() => {
          contentEl.classList.remove('is-revealing')
          if (orbZone) {
            orbZone.style.transition = ''
            orbZone.style.transform = ''
          }
          onboardTransitioning = false
        }, reduced ? 20 : Math.max(580, contentDelay + 460))
      }
      if (reduced) {
        swap()
      } else {
        setTimeout(swap, 220)
      }
    }

    // 绑定引导内容事件。
    function bindOnboardContentEvents(container, t) {
      if (!container) return
      container.querySelector('[data-onboard-next]')?.addEventListener('click', () => {
        const next = Math.min(3, state.onboardStep + 1)
        if (next !== state.onboardStep) transitionOnboardStep(next, t)
      })
      container.querySelector('[data-privacy-sso-link]')?.addEventListener('click', () => {
        warmSsoCookie()
      })
      container.querySelectorAll('[data-switch-row]').forEach(row => {
        row.addEventListener('click', e => {
          if (e.target.closest('a, input, .gp-ai-switch')) return
          const cb = document.getElementById(row.dataset.switchRow)
          if (cb) { cb.checked = !cb.checked }
        })
      })
      container.querySelector('[data-consent-submit]')?.addEventListener('click', async e => {
        const btn = e.currentTarget
        const dataOk = Boolean(root.querySelector('#gp-ai-data-check')?.checked)
        const disclaimerOk = Boolean(root.querySelector('#gp-ai-disclaimer-check')?.checked)
        const accepted = Boolean(root.querySelector('#gp-ai-accept-check')?.checked)
        const errEl = root.querySelector('#gp-ai-consent-err')
        if (!dataOk || !disclaimerOk || !accepted) {
          if (errEl) { errEl.textContent = t.acceptErr; errEl.hidden = false }
          return
        }
        if (errEl) errEl.hidden = true
        const allowVision = root.querySelector('#gp-ai-vision-toggle')?.checked === true
        btn.disabled = true
        btn.innerHTML = '<span class="gp-ob-btn-spinner" aria-hidden="true"></span>'
        try {
          const [r] = await Promise.all([
            apiFetch(bridge, 'ai-consent', {
              method: 'POST',
              body: {
                op: 'grant',
                version: state.consentVersion,
                accepted: true,
                allowVisionRawImage: allowVision,
                scopes: {
                  data_transfer_accepted: true,
                  disclaimer_accepted: true,
                  original_media_upload: allowVision
                }
              }
            }),
            new Promise(resolve => { setTimeout(resolve, 600) })
          ])
          const d = await r.json().catch(() => ({}))
          if (!r.ok || d.consentValid!==true || d.record?.allowVisionRawImage!==allowVision) throw new Error(d.error || t.consentErrDefault)
          state.consentValid = Boolean(d.consentValid)
          state.requiresReconsent = false
          state.allowVisionRawImage = allowVision
          state.enteringWorkspace = true
          state.sidebarOpen = window.innerWidth > 1080
          stopBubbleCycle()
          const stage = root.querySelector('.gp-ob-stage')
          if (stage && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            stage.classList.add('is-exiting')
            await new Promise(resolve => { setTimeout(resolve, 260) })
          }
          render()
          refreshWorkspace()
        } catch (err) {
          btn.disabled = false
          btn.textContent = t.startAi
          if (errEl) { errEl.textContent = err.message; errEl.hidden = false }
        }
      })
    }

    // 渲染卡片。
    function renderCard(card, msgIdx, cardIdx, t) {
      if (!card || typeof card !== 'object') return ''
      const lang=window.GPAwayI18n?.getLang?.()||(isEn()?'en':document.documentElement.lang==='zh-Hant'?'zh-Hant':'zh')
      const local=s=>lang==='zh-Hant'&&window.GPAwayI18n?.toTraditional?window.GPAwayI18n.toTraditional(String(s||'')):String(s??'')
      if (card.type === 'gpa_analysis') {
        const comps = Array.isArray(card.comparisons) && card.comparisons.length
          ? `<div style="display:grid;gap:5px;">${card.comparisons.map(c => `<div class="gp-ai-plan-course"><span>${esc(c.label)} (+${c.extraCredits} ${esc(t.creditsShort)})</span><strong>${c.projectedGpa != null ? c.projectedGpa.toFixed(2) : '—'}${c.delta != null ? ` (${c.delta >= 0 ? '+' : ''}${c.delta.toFixed(2)})` : ''}</strong></div>`).join('')}</div>` : ''
        return `<div class="gp-ai-card">
          <div class="gp-ai-card-head"><strong>${esc(local(t.gpaTitle))}</strong></div>
          <div class="gp-ai-card-grid">
            <div class="gp-ai-kv"><small>${esc(t.curGpaLabel)}</small><b>${card.currentGpa != null ? card.currentGpa.toFixed(2) : '—'}</b></div>
            <div class="gp-ai-kv"><small>${esc(t.gradedCredits)}</small><b>${card.gradedCredits ?? 0}</b></div>
            ${card.targetGpa != null ? `<div class="gp-ai-kv"><small>${esc(t.targetGpa)}</small><b>${card.targetGpa.toFixed(2)}</b></div>` : ''}
            ${card.achievable===false ? `<div class="gp-ai-kv"><small>${esc(local(t.targetImpossible(card.plannedCredits)))}</small><b style="font-size:14px;">${card.requiredAvg!=null?esc(Number(card.requiredAvg).toFixed(2)):''}</b></div>` : card.requiredLetter ? `<div class="gp-ai-kv"><small>${esc(local(t.avgNeeded(card.plannedCredits)))}</small><b style="font-size:14px;">${esc(local(card.requiredLetter))}</b></div>` : ''}
            ${card.targetGpa!=null&&card.plannedCreditsAssumed ? `<div class="gp-ai-kv"><small>${esc(local(t.targetAssumed))}</small><b>${esc(card.plannedCredits)} ${esc(local(t.creditsShort))}</b></div>` : ''}
          </div>
          ${comps}
        </div>`
      }
      if (card.type === 'graduation_audit') {
        return `<div class="gp-ai-card">
          <div class="gp-ai-card-head"><strong>${esc(local(card.title))}</strong></div>
          <div class="gp-ai-card-grid">
            <div class="gp-ai-kv"><small>${esc(t.metCourses)}</small><b>${card.metCount ?? 0}</b></div>
            <div class="gp-ai-kv"><small>${esc(t.inProgCourses)}</small><b>${card.inProgressCount ?? 0}</b></div>
            <div class="gp-ai-kv"><small>${esc(t.unmetCourses)}</small><b>${card.unmetCount ?? 0}</b></div>
          </div>
          <div style="font-size:11.5px;color:var(--ink-secondary);">${esc(local(t.graduationNote))}</div>
        </div>`
      }
      if (card.type === 'grad_admissions') {
        const meaningful=s=>typeof s==='string'&&s.trim()&&!/^(?:[-—]|尚未核实|待核实|未收录|暂无法确认|未知|无法确认|unknown|unverified|n\/a)/i.test(s.trim())
        const usedReq=new Set()
        const reqs=(card.hardRequirements||[]).filter(r=>(!card.program||!r.program||r.program===card.program)&&meaningful(r.gpaRaw)&&!usedReq.has(r.gpaRaw)&&usedReq.add(r.gpaRaw)).slice(0,3).map(r=>{
          const actionable=r.gpa4Scale!=null&&['met','unmet'].includes(r.status)
          return `<div class="gp-ai-plan-course"><span>${esc(local(r.gpaRaw))}${r.gpa4Scale!=null?` · GPA ≥ ${esc(Number(r.gpa4Scale).toFixed(2))}`:''}</span>
            ${actionable?`<span class="gp-ai-card-tag ${r.status==='met'?'is-ok':'is-miss'}">${esc(local(r.status==='met'?t.metTag:t.unmetTag))}</span>`:''}</div>`
        }).join('')
        const seen=new Set()
        const prereqs=(card.prereqMappings||[]).filter(p=>p.wkuCode&&!seen.has(p.wkuCode)&&seen.add(p.wkuCode)).slice(0,5).map(p=>{
          const name=lang==='en'?(p.wkuEn||p.wkuCn):(p.wkuCn||p.wkuEn)
          const status=p.standing==='passed'||p.taken===true?t.takenTag:p.standing==='active'?t.workingTag:p.standing==='planned'?t.plannedTag:''
          const reason=p.reason?.[lang]||p.reason?.zh||''
          return `<div class="gp-ai-plan-course"><span><strong>${esc(p.wkuCode)}</strong> ${esc(local(name))}
            ${p.credits!=null?` · ${esc(p.credits)} ${esc(local(t.creditsShort))}`:''}
            ${reason?`<br><small style="color:var(--ink-secondary);">${esc(local(reason))}</small>`:''}
            ${meaningful(p.wkuPrerequisite)&&!/^(?:无|無|none|n\/a)$/i.test(p.wkuPrerequisite)?`<br><small style="color:var(--ink-secondary);">${esc(lang==='en'?'WKU prerequisite: ':lang==='zh-Hant'?'溫肯先修：':'温肯先修：')}${esc(local(p.wkuPrerequisite))}</small>`:''}
            </span>${status?`<span class="gp-ai-card-tag ${p.taken===true?'is-ok':''}">${esc(local(status))}</span>`:''}</div>`
        }).join('')
        if(!reqs&&!prereqs)return ''
        const institution=lang==='en'?(card.institutionEn||card.institution):card.institution
        const title=[institution,card.program].filter(Boolean).join(' · ')||String(card.title||'').replace(/^研究生申请匹配\s*·\s*/,'')
        const gpa=card.studentGpa!=null&&Number.isFinite(Number(card.studentGpa))?
          `<span class="gp-ai-card-tag">${esc(card.gpaHypothetical?(lang==='en'?'Example GPA ':lang==='zh-Hant'?'假設 GPA ':'假设 GPA ')+Number(card.studentGpa).toFixed(2):local(t.gradTitleTag(Number(card.studentGpa).toFixed(2))))}</span>`:''
        return `<div class="gp-ai-card">
          <div class="gp-ai-card-head"><strong>${esc(local(title))}</strong>${gpa}</div>
          ${reqs}
          ${prereqs?`<div style="font-size:12.5px;font-weight:700;color:var(--ink-strong);">${esc(local(t.prereqHead))}</div>${prereqs}`:''}
        </div>`
      }
      if (card.type === 'plan_draft') {
        const termsHtml = (card.terms || []).map((tm, ti) => `
          <div>
            <div style="font-size:12.5px;font-weight:700;margin-bottom:4px;">${esc(tm.term)} · ${tm.totalCredits} ${esc(t.creditsShort)}</div>
            <div style="display:grid;gap:4px;">
              ${(tm.courses || []).map((c, ci) => `
                <div class="gp-ai-plan-course">
                  <span><strong>${esc(c.code)}</strong> ${esc(c.cn)} · ${c.credits} ${esc(t.creditsShort)} · <small style="color:var(--ink-secondary);">${esc([c.offeringLabel,c.conflict].filter(Boolean).join(' · '))}</small></span>
                  ${card.confirmed ? '' : `<button type="button" data-remove-plan-course="${msgIdx}:${cardIdx}:${ti}:${ci}" title="${esc(t.remove)}" aria-label="${esc(t.remove)}">${ICONS.close}</button>`}
                </div>`).join('')}
            </div>
          </div>`).join('')
        return `<div class="gp-ai-card">
          <div class="gp-ai-card-head"><strong>${esc(card.title)}</strong><span class="gp-ai-card-tag ${card.confirmed ? 'is-ok' : 'is-warn'}">${esc(card.confirmed ? t.draftSaved : t.draftPending)}</span></div>
          ${termsHtml}
          <div class="gp-ai-plan-actions">
            <span style="font-size:11.5px;color:var(--ink-secondary);margin-right:auto;">${esc(card.note || '')}</span>
            ${card.snapshotId ? `<button type="button" class="gp-ai-btn gp-ai-btn-secondary" data-undo-plan="${esc(card.snapshotId)}" data-msg-card="${msgIdx}:${cardIdx}">${esc(t.undoSavePlan)}</button>` : ''}
            ${card.confirmed ? '' : `<button type="button" class="gp-ai-btn gp-ai-btn-primary" data-apply-plan="${msgIdx}:${cardIdx}">${esc(t.confirmSavePlan)}</button>`}
          </div>
        </div>`
      }
      return ''
    }

    // 生成反馈框。
    function renderFeedbackBoxHtml(idx, t) {
      return `<div class="gp-ai-feedback-box" data-feedback-box="${idx}">
        <div class="gp-ai-feedback-head">
          <strong>${esc(t.feedbackTitle)}</strong>
          <button type="button" class="gp-ai-act-btn" data-feedback-close="${idx}" aria-label="${esc(t.feedbackClose)}" title="${esc(t.feedbackClose)}">${ICONS.close}</button>
        </div>
        <div class="gp-ai-feedback-chips">
          ${t.feedbackReasons.map(r => `<button type="button" class="gp-ai-feedback-chip" data-feedback-reason="${esc(r)}" aria-pressed="${state.feedbackDraft.reason === r}">${esc(r)}</button>`).join('')}
        </div>
        <div class="gp-ai-feedback-foot">
          <input type="text" class="gp-ai-feedback-input" data-feedback-note maxlength="500" placeholder="${esc(t.feedbackPlaceholder)}" value="${esc(state.feedbackDraft.note || '')}">
          <button type="button" class="gp-ai-btn gp-ai-btn-primary gp-ai-feedback-submit" data-feedback-submit="${idx}">${esc(t.feedbackSubmit)}</button>
        </div>
      </div>`
    }

    // 绑定反馈事件。
    function bindFeedbackBoxEvents(container, idx, t) {
      if (!container) return
      container.querySelector('[data-feedback-close]')?.addEventListener('click', () => {
        state.openFeedbackIdx = null
        syncFeedbackBoxInPlace(idx)
      })
      container.querySelectorAll('[data-feedback-reason]').forEach(btn => btn.addEventListener('click', () => {
        const val = btn.dataset.feedbackReason
        state.feedbackDraft.reason = state.feedbackDraft.reason === val ? '' : val
        container.querySelectorAll('[data-feedback-reason]').forEach(x => {
          x.setAttribute('aria-pressed', String(x.dataset.feedbackReason === state.feedbackDraft.reason))
        })
      }))
      const noteInput = container.querySelector('[data-feedback-note]')
      noteInput?.addEventListener('input', () => { state.feedbackDraft.note = noteInput.value })
      noteInput?.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault()
          container.querySelector('[data-feedback-submit]')?.click()
        }
      })
      container.querySelector('[data-feedback-submit]')?.addEventListener('click', async () => {
        const msg = state.messages[idx]
        if (!msg) return
        const t2 = tr(isEn())
        const fallbackOther = t2.feedbackReasons[t2.feedbackReasons.length - 1]
        const reason = state.feedbackDraft.reason || fallbackOther
        const note = String(state.feedbackDraft.note || '').trim()
        msg.feedback_reason = reason
        msg.feedback_note = note || null
        state.openFeedbackIdx = null
        syncFeedbackBoxInPlace(idx)
        bridge.toast(t2.feedbackSent)
        if (msg.id) {
          await apiFetch(bridge, 'ai-sessions', {
            method: 'POST',
            body: { op: 'vote', id: state.currentSessionId, messageId: msg.id, value: -1, reason, note }
          }).catch(() => {})
        }
      })
    }

    // 就地同步反馈框。
    function syncFeedbackBoxInPlace(idx) {
      if (idx < 0) return
      const msgEl = root.querySelector(`[data-assistant-idx="${idx}"]`)
      if (!msgEl) return
      const t = tr(isEn())
      const msg = state.messages[idx]
      msgEl.querySelector('.gp-ai-feedback-box')?.remove()
      msgEl.querySelector('.gp-ai-feedback-saved')?.remove()
      if (state.openFeedbackIdx === idx && msg && !msg.streaming) {
        const wrap = document.createElement('div')
        wrap.innerHTML = renderFeedbackBoxHtml(idx, t)
        const box = wrap.firstElementChild
        msgEl.appendChild(box)
        bindFeedbackBoxEvents(box, idx, t)
      } else if (msg?.vote === -1 && msg.feedback_reason) {
        const saved = document.createElement('span')
        saved.className = 'gp-ai-feedback-saved'
        saved.textContent = `${t.feedbackSavedBadge} · ${msg.feedback_reason}`
        msgEl.querySelector('.gp-ai-actions')?.appendChild(saved)
      }
    }

    // 生成消息信息栏。
    function renderMetaBarHtml(m, idx, t) {
      const hasSteps = Boolean(m.streaming || m.steps?.length)
      if (!hasSteps) return ''
      const userOverride = state.userToggledSteps.has(idx) ? state.userToggledSteps.get(idx) : null
      const stepsOpen = userOverride !== null ? userOverride : (m.streaming ? true : state.openSteps.has(idx))
      const lastStep = m.steps?.length ? m.steps[m.steps.length - 1] : null
      const thinkLabel = m.streaming
        ? t.thinkingLabel
        : t.stepsLabel(m.steps?.length || 0)
      const stepRowsHtml = (m.steps || []).map(s => {
        const running = s.status === 'running'
        return `<li class="gp-ai-step-item${running ? ' is-running' : ''}">
          ${running ? '<span class="gp-ai-step-spin" aria-hidden="true"></span>' : `<span class="gp-ai-step-check" aria-hidden="true">${ICONS.check}</span>`}
          <span>${esc(s.label)}</span>
        </li>`
      }).join('')

      return `<div class="gp-ai-msg-meta-bar">
        <div class="gp-ai-meta-pills">
          ${hasSteps ? `<button type="button" class="gp-ai-think-toggle" data-toggle-steps="${idx}" aria-expanded="${stepsOpen}">
            ${m.streaming
              ? '<span class="gp-ai-think-dots" aria-hidden="true"><span></span><span></span><span></span></span>'
              : `<span class="gp-ai-think-done-icon" aria-hidden="true">${ICONS.checkCircle}</span>`}
            <span class="gp-ai-think-label${m.streaming ? ' gp-ai-think-shimmer' : ''}">${esc(thinkLabel)}</span>
            ${ICONS.chevDown}
          </button>` : ''}
        </div>
        ${hasSteps ? `<div class="gp-ai-think-collapse" data-steps-panel="${idx}" data-open="${stepsOpen}">
          <div class="gp-ai-think-collapse-inner">
            ${stepRowsHtml ? `<ul class="gp-ai-think-rail">${stepRowsHtml}</ul>` : ''}
          </div>
        </div>` : ''}
      </div>`
    }

    // 生成助手操作区。
    function renderAssistantActionsHtml(m, idx, t) {
      if (m.streaming) return ''
      const savedFbHtml = m.vote === -1 && m.feedback_reason && state.openFeedbackIdx !== idx
        ? `<span class="gp-ai-feedback-saved">${esc(t.feedbackSavedBadge)} · ${esc(m.feedback_reason)}</span>` : ''
      const fbBoxHtml = state.openFeedbackIdx === idx ? renderFeedbackBoxHtml(idx, t) : ''
      return `<div class="gp-ai-actions">
        <button type="button" class="gp-ai-act-btn" data-copy-msg="${idx}" title="${esc(t.copy)}" aria-label="${esc(t.copy)}">${ICONS.copy}</button>
        <button type="button" class="gp-ai-act-btn" data-vote-msg="${idx}:1" aria-pressed="${m.vote === 1}" title="${esc(t.like)}" aria-label="${esc(t.like)}">${ICONS.up}</button>
        <button type="button" class="gp-ai-act-btn" data-vote-msg="${idx}:-1" aria-pressed="${m.vote === -1}" title="${esc(t.dislike)}" aria-label="${esc(t.dislike)}">${ICONS.down}</button>
        <button type="button" class="gp-ai-act-btn" data-regen-msg="${idx}" title="${esc(t.regen)}" aria-label="${esc(t.regen)}">${ICONS.regen}</button>
        ${savedFbHtml}
      </div>${fbBoxHtml}`
    }

    // 生成单条用户消息。
    function renderSingleUserMsgHtml(m) {
      const thumbs = (m.attachments || []).filter(a => a.kind === 'image' && a.previewUrl)
      const files = (m.attachments || []).filter(a => a.kind === 'file')
      const thumbsHtml = thumbs.length ? `<div class="gp-ai-msg-thumbs">${thumbs.map(th => `<img src="${esc(th.previewUrl)}" alt="${esc(th.fileName)}" data-lightbox="${esc(th.previewUrl)}">`).join('')}</div>` : ''
      const filesHtml = files.length ? `<div class="gp-ai-msg-files">${files.map(f => `<span class="gp-ai-card-tag"><span class="gp-ai-inline-icon">${ICONS.file}</span>${esc(f.fileName)}</span>`).join('')}</div>` : ''
      return `<div class="gp-ai-msg-user">${thumbsHtml}${filesHtml}<div class="gp-ai-msg-user-text">${esc(m.content)}</div></div>`
    }

    // 生成单条助手回复。
    function renderSingleAssistantMsgHtml(m, idx, t) {
      const fallbackHtml = m.fallbackInfo?.message && !m.fallbackInfo?.silent
        ? `<div class="gp-ai-fallback-note">${esc(m.fallbackInfo.message)}</div>` : ''
      const cardsHtml = (m.cards || []).map((c, ci) => renderCard(c, idx, ci, t)).join('')
      const bodyHtml = m.isError
        ? `<div class="gp-ai-fallback-note" style="display:flex;align-items:center;gap:6px;"><span class="gp-ai-inline-icon">${ICONS.alert}</span><span>${esc(m.content)}</span></div>`
        : `<div class="gp-ai-prose">${m.content ? renderMarkdown(m.content) : ''}</div>`
      return `<div class="gp-ai-msg-assistant" data-assistant-idx="${idx}">
        <div class="gp-ai-fallback-slot">${fallbackHtml}</div>
        ${renderMetaBarHtml(m, idx, t)}
        ${bodyHtml}
        <div class="gp-ai-cards-slot">${cardsHtml}</div>
        ${renderAssistantActionsHtml(m, idx, t)}
      </div>`
    }

    // 渲染对话消息。
    function renderMessages(t) {
      return state.messages.map((m, idx) =>
        m.role === 'user' ? renderSingleUserMsgHtml(m) : renderSingleAssistantMsgHtml(m, idx, t)
      ).join('')
    }

    const sharedTemplate = document.createElement('template')
    // 增量更新正文节点。
    function patchProseNodes(proseEl, blocks) {
      if (!proseEl) return
      const nextBlocks = Array.isArray(blocks) ? blocks : []
      const prevBlocks = Array.isArray(proseEl.__blocks) ? proseEl.__blocks : null
      if (!prevBlocks && proseEl.children.length) {
        proseEl.__blocks = renderMarkdownBlocks(proseEl.__lastRaw || '')
      }
      const prev = proseEl.__blocks || []
      const curNodes = proseEl.children
      const curLen = curNodes.length
      if (!curLen && !prev.length && nextBlocks.length) {
        sharedTemplate.innerHTML = nextBlocks.join('\n')
        const frag = sharedTemplate.content
        for (const el of frag.children) el.classList.add('gp-ai-block-in')
        proseEl.appendChild(frag)
        proseEl.__blocks = nextBlocks
        return
      }
      const shared = Math.min(prev.length, nextBlocks.length, curLen)
      let i = 0
      while (i < shared && prev[i] === nextBlocks[i]) i++
      while (curNodes.length > nextBlocks.length) {
        proseEl.lastElementChild?.remove()
      }
      for (; i < nextBlocks.length; i++) {
        sharedTemplate.innerHTML = nextBlocks[i]
        const nextNode = sharedTemplate.content.firstElementChild
        if (!nextNode) continue
        if (i < proseEl.children.length) {
          proseEl.children[i].replaceWith(nextNode)
        } else {
          nextNode.classList.add('gp-ai-block-in')
          proseEl.appendChild(nextNode)
        }
      }
      proseEl.__blocks = nextBlocks
    }

    // 绑定信息栏展开事件。
    function bindMetaToggleEvents(scope) {
      scope.querySelectorAll('[data-toggle-steps]').forEach(b => b.addEventListener('click', () => {
        const idx = Number(b.dataset.toggleSteps)
        const panel = root.querySelector(`[data-steps-panel="${idx}"]`)
        const currentlyOpen = panel ? panel.dataset.open === 'true' : state.openSteps.has(idx)
        const nextOpen = !currentlyOpen
        state.userToggledSteps.set(idx, nextOpen)
        if (nextOpen) state.openSteps.add(idx)
        else state.openSteps.delete(idx)
        b.setAttribute('aria-expanded', String(nextOpen))
        if (panel) panel.dataset.open = String(nextOpen)
      }))
    }

    // 就地刷新信息栏。
    function updateMetaBarInPlace(msgEl, idx, msg, t) {
      const nextHtml = renderMetaBarHtml(msg, idx, t)
      const prevBar = msgEl.querySelector('.gp-ai-msg-meta-bar')
      if (!nextHtml) {
        prevBar?.remove()
        return
      }
      const wrap = document.createElement('div')
      wrap.innerHTML = nextHtml
      const nextBar = wrap.firstElementChild
      if (prevBar) {
        const prevRail = prevBar.querySelector('.gp-ai-think-rail')
        const nextRail = nextBar.querySelector('.gp-ai-think-rail')
        const prevToggle = prevBar.querySelector('.gp-ai-think-toggle')
        const nextToggle = nextBar.querySelector('.gp-ai-think-toggle')
        const prevCollapse = prevBar.querySelector('.gp-ai-think-collapse')
        const nextCollapse = nextBar.querySelector('.gp-ai-think-collapse')
        if (prevToggle && nextToggle) {
          prevToggle.setAttribute('aria-expanded', nextToggle.getAttribute('aria-expanded') || 'false')
          if (prevToggle.innerHTML !== nextToggle.innerHTML) prevToggle.innerHTML = nextToggle.innerHTML
          if (prevCollapse && nextCollapse) {
            prevCollapse.dataset.open = nextCollapse.dataset.open
            if (prevRail && nextRail) {
              if (prevRail.innerHTML !== nextRail.innerHTML) prevRail.innerHTML = nextRail.innerHTML
            } else if (!prevRail && nextRail) {
              prevCollapse.querySelector('.gp-ai-think-collapse-inner')?.appendChild(nextRail)
            }
          }
          return
        }
        prevBar.replaceWith(nextBar)
      } else {
        const fbSlot = msgEl.querySelector('.gp-ai-fallback-slot')
        if (fbSlot) fbSlot.after(nextBar)
        else msgEl.prepend(nextBar)
      }
      bindMetaToggleEvents(nextBar)
    }

    // 增量更新流式回复。
    function updateStreamingAssistantInPlace(idx, msg, t, dirty) {
      const msgEl = root.querySelector(`[data-assistant-idx="${idx}"]`)
      if (!msgEl) return
      const all = !dirty
      if (all || dirty.fallback) {
        const fbSlot = msgEl.querySelector('.gp-ai-fallback-slot')
        if (fbSlot) {
          const fbHtml = msg.fallbackInfo?.message && !msg.fallbackInfo?.silent
            ? `<div class="gp-ai-fallback-note">${esc(msg.fallbackInfo.message)}</div>` : ''
          if (fbSlot.innerHTML !== fbHtml) fbSlot.innerHTML = fbHtml
        }
      }
      if (all || dirty.meta) {
        updateMetaBarInPlace(msgEl, idx, msg, t)
      }
      if (all || dirty.prose) {
        const prose = msgEl.querySelector('.gp-ai-prose')
        if (prose && msg.content) {
          prose.__lastRaw = msg.content
          patchProseNodes(prose, renderMarkdownBlocks(msg.content))
        }
      }
      if (all || dirty.cards) {
        const cardsSlot = msgEl.querySelector('.gp-ai-cards-slot')
        if (cardsSlot) {
          const nextCount = (msg.cards || []).length
          if (cardsSlot.children.length < nextCount) {
            for (let ci = cardsSlot.children.length; ci < nextCount; ci++) {
              const w = document.createElement('div')
              w.innerHTML = renderCard(msg.cards[ci], idx, ci, t)
              const cardNode = w.firstElementChild
              if (cardNode) {
                cardNode.classList.add('gp-ai-block-in')
                cardsSlot.appendChild(cardNode)
                bindPlanCardEvents(cardNode)
              }
            }
          }
        }
      }
    }

    // 完成流式回复展示。
    function finalizeStreamingAssistantInPlace(idx, msg, t) {
      const msgEl = root.querySelector(`[data-assistant-idx="${idx}"]`)
      if (!msgEl) return
      if (!state.userToggledSteps.has(idx)) state.openSteps.delete(idx)
      updateMetaBarInPlace(msgEl, idx, msg, t)
      const fbSlot = msgEl.querySelector('.gp-ai-fallback-slot')
      if (fbSlot) {
        const fbHtml = msg.fallbackInfo?.message && !msg.fallbackInfo?.silent
          ? `<div class="gp-ai-fallback-note">${esc(msg.fallbackInfo.message)}</div>` : ''
        if (fbSlot.innerHTML !== fbHtml) fbSlot.innerHTML = fbHtml
      }
      if (msg.isError) {
        const prose = msgEl.querySelector('.gp-ai-prose')
        if (prose) {
          const errDiv = document.createElement('div')
          errDiv.className = 'gp-ai-fallback-note'
          errDiv.style.cssText = 'display:flex;align-items:center;gap:6px;'
          errDiv.innerHTML = `<span class="gp-ai-inline-icon">${ICONS.alert}</span><span>${esc(msg.content)}</span>`
          prose.replaceWith(errDiv)
        }
      } else {
        const prose = msgEl.querySelector('.gp-ai-prose')
        if (prose) {
          prose.__lastRaw = msg.content || ''
          patchProseNodes(prose, renderMarkdownBlocks(msg.content || ''))
        }
      }
      const cardsSlot = msgEl.querySelector('.gp-ai-cards-slot')
      if (cardsSlot) {
        const nextCardsHtml = (msg.cards || []).map((c, ci) => renderCard(c, idx, ci, t)).join('')
        if (cardsSlot.innerHTML !== nextCardsHtml) {
          cardsSlot.innerHTML = nextCardsHtml
          bindPlanCardEvents(cardsSlot)
        }
      }
      msgEl.querySelector('.gp-ai-actions')?.remove()
      const actWrap = document.createElement('div')
      actWrap.innerHTML = renderAssistantActionsHtml(msg, idx, t)
      const actEl = actWrap.firstElementChild
      if (actEl) {
        actEl.classList.add('gp-ai-actions-in')
        msgEl.appendChild(actEl)
        bindAssistantActionEvents(actEl, t)
      }
      syncSendButtonInPlace()
      updateQuotaWidgetInPlace()
    }

    // 同步发送按钮。
    function syncSendButtonInPlace() {
      const t = tr(isEn())
      const sendBtn = root.querySelector('[data-send-or-stop]')
      if (!sendBtn) return
      const ta = root.querySelector('[data-composer-input]')
      if (state.busy) {
        sendBtn.classList.add('is-stop')
        sendBtn.disabled = false
        sendBtn.setAttribute('aria-label', t.stop)
        sendBtn.innerHTML = ICONS.stop
      } else {
        sendBtn.classList.remove('is-stop')
        sendBtn.disabled = !ta?.value.trim() && !state.attachments.some(a => a.id)
        sendBtn.setAttribute('aria-label', t.send)
        sendBtn.innerHTML = ICONS.send
      }
    }

    // 同步额度显示。
    function updateQuotaWidgetInPlace() {
      const foot = root.querySelector('.gp-ai-sidebar-foot')
      if (!foot) return
      const en = isEn()
      const t = tr(en)
      const oldWrap = foot.querySelector('.gp-ai-quota-wrap')
      const oldPop = foot.querySelector('.gp-ai-quota-pop')
      const quota = renderQuotaWidget(t, en, 'sidebar')
      const tmp = document.createElement('div')
      tmp.innerHTML = quota.triggerHtml + quota.popHtml
      const nextWrap = tmp.firstElementChild
      const nextPop = tmp.lastElementChild
      if (oldWrap && nextWrap) oldWrap.replaceWith(nextWrap)
      if (oldPop && nextPop) oldPop.replaceWith(nextPop)
      foot.querySelectorAll('[data-quota-toggle]').forEach(btn => btn.addEventListener('click', e => {
        e.stopPropagation()
        toggleQuotaPop(btn.dataset.quotaToggle)
      }))
      foot.querySelectorAll('[data-quota-upgrade]').forEach(btn => btn.addEventListener('click', () => {
        closeQuotaPop()
        bridge.openSubscription?.()
      }))
      const tierEl = foot.querySelector('.gp-ai-user-copy small')
      if (tierEl) tierEl.textContent = tierDisplay(state.meter?.tier || state.tier)
    }

    // 获取草稿存储键。
    function currentDraftKey() { return state.currentSessionId || '__new__' }

    // 渲染快捷提问。
    function promptItems(t){
      const defaults=t.quickPrompts.map((prompt,position)=>({
        position,title:prompt,prompt,...state.presets.find(p=>p.position===position)
      })).filter(p=>!p.hidden)
      return [...state.shortcuts,...defaults]
    }
    function renderQuickPrompts(t){
      if (phoneLayout.matches) return ''
      const items=promptItems(t)
      const free=state.tier==='free'
      const edit=state.customizing&&!free
      const draft=state.editingShortcut
      const label=archiveText('快捷指令','快捷指令','Quick command')
      const add=archiveText('新增快捷指令','新增快捷指令','Add quick command')
      function input(){
        return `<input data-key-input maxlength="40" autocomplete="off" aria-label="${label}" placeholder="${label}" value="${esc(draft.title)}">`
      }
      const buttons=items.map((p,i)=>{
        if(!edit)return `<button type="button" class="gp-ai-quick-btn" data-quick="${esc(p.prompt)}" title="${esc(p.prompt)}">${esc(p.title)}</button>`
        const active=draft?.index===i
        return `<span class="gp-key-chip">
          ${active?`<span class="gp-ai-quick-btn is-writing">${input()}</span>`:
            `<button type="button" class="gp-ai-quick-btn" data-edit-key="${i}">${ICONS.edit}${esc(p.title)}</button>`}
          <button type="button" data-remove-key="${i}" aria-label="${esc(t.del+' '+p.title)}">×</button>
        </span>`
      }).join('')
      return `<div class="gp-ai-quick-prompts">${buttons}
        ${edit?(draft?.index===-1?`<span class="gp-ai-quick-btn is-writing">${input()}</span>`:`<button type="button" class="gp-ai-quick-btn" data-add-key>＋ ${add}</button>`):''}
        <button type="button" class="gp-ai-quick-btn is-custom-manage" data-open-shortcuts aria-expanded="${!!state.customizing}">
          ${ICONS.sliders}${edit?archiveText('完成','完成','Done'):esc(t.customize)}
        </button>
        ${free&&state.customizing?`<p role="status">${esc(t.scFreeMsg)}</p>`:''}</div>`
    }

    // 生成模型列表。
    function renderModelListHtml(selected, t) {
      if (!state.models.length) {
        return `<div style="font-size:12.5px;color:#6b7686;padding:10px;text-align:center;">${esc(t.noModels)}</div>`
      }
      let prevFam = null
      return state.models.map(m => {
        const fam = m.family || ''
        const sep = prevFam !== null && fam && fam !== prevFam ? '<div class="gp-ai-model-sep" role="separator"></div>' : ''
        prevFam = fam
        const active = m.slug === selected?.slug
        return `${sep}<button type="button" class="gp-ai-model-opt" data-pick-model="${esc(m.slug)}" aria-pressed="${active}">
          <span>${esc(m.display_name)}</span>
          <span class="gp-ai-opt-check" aria-hidden="true" style="flex:none;display:inline-flex;">${active ? ICONS.check : ''}</span>
        </button>`
      }).join('')
    }

    let modelCheck=0
    async function refreshAvailableModels(preferred){
      const seq=++modelCheck
      const selected=state.selectedModel
      try{
        const r=await apiFetch(bridge,'ai-models')
        if(!r.ok)return
        const data=await r.json()
        if(seq!==modelCheck||!root.isConnected||!Array.isArray(data.models))return
        state.models=data.models
        state.defaultChatSlug=data.defaults?.chat||state.models[0]?.slug||''
        if(!state.models.some(m=>m.slug===state.selectedModel)){
          state.selectedModel=(selected===state.selectedModel&&state.models.find(m=>m.slug===preferred)?.slug)||state.defaultChatSlug
        }
        syncComposerControlsInPlace()
        updateModelListInPlace()
        writeBootCache()
      }catch{ /* 保留已加载的列表 */ }
    }

    // 就地刷新模型列表。
    function updateModelListInPlace() {
      const list = root.querySelector('.gp-ai-model-list')
      if (!list) return
      const t = tr(isEn())
      list.innerHTML = renderModelListHtml(currentModel(), t)
      list.querySelectorAll('[data-pick-model]').forEach(b => b.addEventListener('click', () => {
        state.selectedModel = b.dataset.pickModel
        const sel = currentModel()
        const levels = sel?.capabilities?.reasoning_levels || ['off']
        if (!levels.includes(state.effort)) state.effort = levels[0]
        state.modelView = 'slider'
        syncComposerControlsInPlace()
        syncModelPopView({ animate: true })
      }))
    }

    // 渲染消息输入区。
    function renderComposer(t) {
      if(state.readOnly)return '<p class="gp-ai-hist-empty">'+archiveText('已归档 · 仅供查看','已歸檔 · 僅供查看','Archived · Read only')+'</p>'
      const en = isEn()
      const selected = currentModel()
      const exhausted = isQuotaExhausted()
      const effortLockedByTier = state.tier === 'free'
      const sliderLocked = exhausted || effortLockedByTier
      const m = state.meter || {}
      const resetIso = m.monthlyPercent === 0 ? m.monthlyRestoreAt : m.dailyRestoreAt
      const resetStr = formatResetDate(resetIso, en)
      const draft = state.drafts.get(currentDraftKey()) || ''
      const supportedEfforts = Array.isArray(selected?.capabilities?.reasoning_levels) && selected.capabilities.reasoning_levels.length
        ? selected.capabilities.reasoning_levels
        : ['off']
      if (effortLockedByTier) state.effort = supportedEfforts.includes('off') ? 'off' : supportedEfforts[0]
      else if (!supportedEfforts.includes(state.effort)) state.effort = supportedEfforts[0]
      const effortIdx = Math.max(0, supportedEfforts.indexOf(state.effort))
      const canImage = ['plus', 'pro'].includes(state.tier)
      const canFile = state.tier === 'pro'
      const hasImageAttached = state.attachments.some(a => a.kind === 'image')
      const visionWarning = hasImageAttached && selected && !selected.capabilities?.vision
        ? `<div class="gp-ai-fallback-note">${esc(t.visionWarn(selected.display_name))}</div>` : ''
      const sendDisabled = !state.busy && !draft.trim() && !state.attachments.some(a => a.id)
      const trackLevels = supportedEfforts.length > 1 ? supportedEfforts : ['off', 'low', 'high', 'max']

      return `<div class="gp-ai-composer-wrap">
        <div class="gp-ai-composer">
          ${visionWarning}
          ${state.attachments.length ? `<div class="gp-ai-attach-strip">
            ${state.attachments.map((a, i) => a.kind === 'image' && a.previewUrl
              ? `<div class="gp-ai-thumb"><img src="${esc(a.previewUrl)}" alt="${esc(a.fileName)}"><button type="button" data-rm-att="${i}" aria-label="${esc(t.remove)}">×</button></div>`
              : `<div class="gp-ai-file-chip">${ICONS.file}<span>${esc(a.fileName)} · ${esc(a.parseStatus === 'ready' ? t.statusReady : a.parseStatus === 'failed' ? t.statusFailed : t.statusUploading)}</span><button type="button" data-rm-att="${i}" aria-label="${esc(t.remove)}">×</button></div>`
            ).join('')}
          </div>` : ''}
          <textarea rows="1" placeholder="${esc(t.composerPlaceholder)}" data-composer-input>${esc(draft)}</textarea>
          <div class="gp-ai-toolbar">
            <div class="gp-ai-add-wrap">
              <input type="file" id="gp-ai-img-input" accept="image/png,image/jpeg,image/webp" hidden>
              <input type="file" id="gp-ai-file-input" accept=".pdf,.docx,.xlsx,.csv,.txt,.md,.json" hidden>
              <button type="button" class="gp-ai-tool-pill" data-plus-toggle aria-expanded="${state.plusOpen}" aria-label="${esc(t.addAttachment)}" title="${esc(t.addAttachment)}">${ICONS.plus}</button>
              <div class="gp-ai-plus-menu" ${state.plusOpen ? '' : 'hidden'}>
                <button type="button" data-upload-image class="${canImage ? '' : 'is-locked'}" title="${esc(canImage ? t.imgTitleOn : t.imgTitleOff)}">
                  <span class="gp-ai-menu-left">${ICONS.image}<span>${esc(t.uploadImage)}</span></span>
                  ${canImage ? '' : `<span class="gp-ai-menu-right">${ICONS.lock}<span class="gp-ai-tier-badge">${esc(t.plusOnly)}</span></span>`}
                </button>
                <button type="button" data-upload-file class="${canFile ? '' : 'is-locked'}" title="${esc(canFile ? t.fileTitleOn : t.fileTitleOff)}">
                  <span class="gp-ai-menu-left">${ICONS.file}<span>${esc(t.uploadFile)}</span></span>
                  ${canFile ? '' : `<span class="gp-ai-menu-right">${ICONS.lock}<span class="gp-ai-tier-badge">${esc(t.proOnly)}</span></span>`}
                </button>
              </div>
            </div>
            <button type="button" class="gp-ai-tool-pill" data-web-toggle aria-label="${esc(state.online ? t.webPriority : t.web)}" aria-pressed="${state.online}" title="${esc(t.webTitle)}">${ICONS.globe}<span>${esc(state.online ? t.webPriority : t.web)}</span></button>
            <span class="gp-ai-spacer"></span>
            <div class="gp-ai-model-wrap">
              <button type="button" class="gp-ai-tool-pill gp-ai-model-trigger" data-model-toggle aria-expanded="${state.modelPopOpen}">
                <span>${esc(selected?.display_name || t.chooseModel)} · ${esc(t.effort[state.effort] || t.effort.off)}</span>
                ${ICONS.chevDown}
              </button>
              <div class="gp-ai-model-pop" ${state.modelPopOpen ? '' : 'hidden'}>
                <div class="gp-ai-model-main" ${state.modelView === 'list' ? 'hidden' : ''}>
                  ${exhausted ? `<div class="gp-ai-model-exhausted">
                    <p>${esc(resetStr ? t.quotaModelExhausted(resetStr) : t.quotaModelExhaustedPlain)}</p>
                    <button type="button" class="gp-ai-model-upgrade-btn" data-model-upgrade>${ICONS.sparkle}<span>${esc(t.upgradePlan(m.tier || state.tier))}</span></button>
                  </div>` : ''}
                  <div class="gp-ai-level-head${sliderLocked ? ' is-muted' : ''}">
                    <strong>${esc(t.effort[state.effort] || t.effort.off)}</strong>
                    <button type="button" class="gp-ai-level-reset" data-effort-reset aria-label="${esc(t.resetDefault)}" title="${esc(t.resetDefault)}">${ICONS.reset}</button>
                  </div>
                  <button type="button" class="gp-ai-version-btn" data-model-versions-open>
                    <span>${esc(selected?.display_name || t.chooseModel)}</span>
                    ${ICONS.chevRight}
                  </button>
                  <div class="gp-ai-track${sliderLocked ? ' is-locked' : ''}" style="--level:${sliderLocked ? 0 : effortIdx};--steps:${Math.max(1, trackLevels.length - 1)}" ${supportedEfforts.length > 1 || sliderLocked ? '' : 'hidden'}>
                    <div class="gp-ai-track-ticks" aria-hidden="true">${trackLevels.map(() => '<i></i>').join('')}</div>
                    <span class="gp-ai-thumb-knob" aria-hidden="true">${sliderLocked ? ICONS.lock : ''}</span>
                    <input type="range" min="0" max="${Math.max(0, trackLevels.length - 1)}" step="1" value="${sliderLocked ? 0 : effortIdx}" ${sliderLocked ? 'disabled' : ''} data-effort-slider aria-valuetext="${esc(t.effort[state.effort] || t.effort.off)}">
                  </div>
                  <div class="gp-ai-effort-lock-note" ${effortLockedByTier && !exhausted ? '' : 'hidden'}>
                    <span>${esc(t.effortFreeLocked)}</span>
                    <button type="button" class="gp-ai-effort-unlock-link" data-model-upgrade>${esc(t.effortUnlockCta)}</button>
                  </div>
                  <div class="gp-ai-effort-na" ${supportedEfforts.length > 1 || sliderLocked ? 'hidden' : ''}>${esc(t.effortNa)}</div>
                </div>
                <div class="gp-ai-model-versions" ${state.modelView === 'list' ? '' : 'hidden'}>
                  <button type="button" class="gp-ai-versions-back" data-model-versions-back>${ICONS.chevLeft}<span>${esc(t.chooseModel)}</span></button>
                  <div class="gp-ai-model-list">${renderModelListHtml(selected, t)}</div>
                </div>
              </div>
            </div>
            <button type="button" class="gp-ai-send-btn ${state.busy ? 'is-stop' : ''}" data-send-or-stop aria-label="${esc(state.busy ? t.stop : t.send)}" ${sendDisabled ? 'disabled' : ''}>${state.busy ? ICONS.stop : ICONS.send}</button>
          </div>
        </div>
      </div>`
    }

    // 更新快捷提问。
    function updateQuickPromptsInPlace() {
      const wrap = root.querySelector('.gp-ai-quick-prompts')
      if (!wrap) return
      const t = tr(isEn())
      wrap.outerHTML = renderQuickPrompts(t)
      bindQuickPromptEvents()
    }

    // 渲染当前视图。
    let renderedLanguage
    function render() {
      renderedLanguage = document.documentElement.lang
      const en = isEn()
      const t = tr(en)
      const prevScroller = root.querySelector('.gp-ai-scroll')
      const prevSessionKey = root.dataset.sessionKey || ''
      const nextSessionKey = state.activeView === 'chat' ? (state.currentSessionId || '__new__') : state.activeView === 'memory' ? '__memory__' : '__overview__'
      const prevScrollTop = (prevScroller && prevSessionKey === nextSessionKey) ? prevScroller.scrollTop : null
      state.quotaPopOpen = false
      state.quotaPlacement = null
      state.openHistMenuId = null
      root.dataset.sessionKey = nextSessionKey

      if (!state.consentLoaded) {
        stopBubbleCycle()
        root.className = 'gp-ai-shell is-onboarding'
        root.innerHTML = `<div class="gp-ai-main"><div class="gp-ob-scroll" data-step="1"><div class="gp-ob-stage"><span class="gp-ai-spinner" aria-label="Loading"></span></div></div></div>`
        return
      }

      if (!state.consentValid) {
        root.className = 'gp-ai-shell is-onboarding'
        const existingOb = root.querySelector('.gp-ob-scroll')
        if (!existingOb || !root.querySelector('.gp-ob-core')) {
          root.innerHTML = `<div class="gp-ai-main">${renderOnboardingShell(t)}</div>`
          bindOnboardShellEvents(root.querySelector('.gp-ob-scroll'), t)
          bindOnboardContentEvents(root.querySelector('.gp-ob-content'), t)
        } else {
          existingOb.dataset.step = String(state.onboardStep)
          const contentEl = existingOb.querySelector('.gp-ob-content')
          if (contentEl) {
            contentEl.innerHTML = renderOnboardStepContent(t)
            bindOnboardContentEvents(contentEl, t)
          }
        }
        if (state.onboardStep === 1) startBubbleCycle(t)
        else stopBubbleCycle()
        if (state.onboardStep === 3) warmSsoCookie()
        return
      }
      stopBubbleCycle()

      const isNew = !state.readOnly && !state.messages.length
      const enterCls = state.enteringWorkspace ? ' is-entering' : ''
      state.enteringWorkspace = false
      root.className = 'gp-ai-shell' + (state.sidebarOpen ? ' sidebar-open' : '')

      const mainBodyHtml = state.activeView === 'overview'
        ? renderOverviewView(t, en)
        : state.activeView === 'memory'
          ? renderMemoryView(t, en)
          : isNew
          ? `<div class="gp-ai-stage is-empty${enterCls}">
              <div class="gp-ai-greeting">
                <h1>${esc(t.greetTitle)}</h1>
              </div>
              ${renderComposer(t)}
              ${renderQuickPrompts(t)}
            </div>`
          : `<div class="gp-ai-stage${enterCls}" data-readonly="${!!state.readOnly}">
              <div class="gp-ai-scroll" role="log">
                <div class="gp-ai-log">${renderMessages(t)}</div>
              </div>
              ${renderComposer(t)}
            </div>`

      root.innerHTML = `
        ${renderSidebar(t, en)}
        <div class="gp-ai-main">
          <div class="gp-ai-topbar">
            <div class="gp-ai-topbar-left">
              <button type="button" class="gp-ai-circle-btn" data-toggle-sidebar aria-label="${esc(t.toggleSidebar)}" title="${esc(t.toggleSidebar)}">${ICONS.sidebar}</button>
              <button type="button" class="gp-ai-circle-btn" data-new-chat aria-label="${esc(t.newChatBtn)}" title="${esc(t.newChatBtn)}">${ICONS.newChat}</button>
            </div>
            <div class="gp-ai-topbar-right"></div>
          </div>
          ${mainBodyHtml}
        </div>`

      bindEvents(t)
      autosizeTextarea()
      if (prevScrollTop !== null) {
        const nextScroller = root.querySelector('.gp-ai-scroll')
        if (nextScroller) nextScroller.scrollTop = prevScrollTop
      }
    }

    let autosizeRaf = 0
    // 根据内容调整输入高度。
    function autosizeTextarea() {
      const ta = root.querySelector('[data-composer-input]')
      if (!ta) return
      const v = ta.value
      if (!v.includes('\n') && v.length < (window.innerWidth <= 760 ? 10 : 36)) {
        if (ta.style.height !== '24px') ta.style.height = '24px'
        if (ta.style.overflowY !== 'hidden') ta.style.overflowY = 'hidden'
        return
      }
      ta.style.height = 'auto'
      const contentHeight = ta.scrollHeight
      const nextH = Math.min(180, Math.max(24, contentHeight))
      ta.style.height = nextH + 'px'
      ta.style.overflowY = contentHeight > 180 || host.hasAttribute('data-keyboard') ? 'auto' : 'hidden'
    }
    // 安排输入框尺寸更新。
    function scheduleAutosize() {
      if (autosizeRaf) return
      autosizeRaf = requestAnimationFrame(() => {
        autosizeRaf = 0
        autosizeTextarea()
      })
    }

    // 绑定快捷提问事件。
    function bindQuickPromptEvents() {
      root.querySelectorAll('[data-quick]').forEach(b => b.addEventListener('click', () => sendMessage(b.dataset.quick)))
      const t=tr(isEn())
      const wrap=root.querySelector('.gp-ai-quick-prompts')
      if(!wrap)return
      const input=wrap.querySelector('[data-key-input]')
      const items=promptItems(t)
      const draft=state.editingShortcut
      function choose(index){
        state.editingShortcut=index==null?null:{...items[index],index,title:items[index]?.title||''}
        updateQuickPromptsInPlace()
        root.querySelector('[data-key-input]')?.select()
      }
      async function persist(item,hidden=false){
        const title=item.title.trim()
        if(!hidden&&(!title||title===items[item.index]?.title))return true
        const prompt=title
        const body=item.position!=null?{op:'preset',position:item.position,hidden,title,prompt}:
          {op:hidden?'delete':item.id?'update':'create',id:item.id,title,prompt}
        const r=await apiFetch(bridge,'ai-shortcuts',{method:'POST',body})
        const data=await r.json()
        if(!r.ok)throw Error(data.error||t.reqFailed)
        if(data.preset)state.presets=[...state.presets.filter(x=>x.position!==item.position),data.preset]
        else state.shortcuts=data.shortcuts
        writeBootCache()
      }
      async function commit(next=null,remove=null,done=false){
        if(state.savingKey)return
        state.savingKey=true
        if(input)input.readOnly=true
        try{
          if(draft&&draft.index!==remove)await persist(draft)
          if(remove!=null)await persist(items[remove],true)
          if(done)state.customizing=!state.customizing
          if(next!=null&&next>=0){
            const selected=items[next]
            next=promptItems(t).findIndex(p=>selected.id?p.id===selected.id:p.position===selected.position)
          }
          choose(next)
        }catch(e){bridge.toast(e.message||t.reqFailed);input?.focus()}
        finally{state.savingKey=false;if(input)input.readOnly=false}
      }
      wrap.querySelector('[data-open-shortcuts]').onclick=()=>commit(null,null,true)
      wrap.querySelectorAll('[data-edit-key]').forEach(b=>b.onclick=()=>commit(Number(b.dataset.editKey)))
      wrap.querySelectorAll('[data-remove-key]').forEach(b=>b.onclick=()=>commit(null,Number(b.dataset.removeKey)))
      wrap.querySelector('[data-add-key]')?.addEventListener('click',()=>commit(-1))
      if(!input)return
      input.oninput=()=>{draft.title=input.value}
      input.onkeydown=e=>{
        if(e.isComposing||e.keyCode===229)return
        if(e.key==='Enter'||e.key==='Escape'){
          e.preventDefault()
          e.stopPropagation()
          if(e.key==='Enter')commit()
          else choose(null)
        }
      }
      wrap.onpointerdown=e=>{if(e.target.closest('button'))e.preventDefault()}
      input.onblur=e=>{if(!wrap.contains(e.relatedTarget)&&input.isConnected&&state.editingShortcut===draft)commit()}
    }

    // 按编号删除会话。
    async function deleteSessionById(id, t) {
      const removed = state.sessions.find(s => s.id === id)
      state.sessions = state.sessions.filter(s => s.id !== id)
      if (state.currentSessionId === id) {
        state.currentSessionId = null
        state.readOnly=false
        state.messages = []
        render()
      } else {
        updateHistoryListInPlace()
      }
      await apiFetch(bridge, 'ai-sessions', { method: 'POST', body: { op: 'delete', id } }).catch(() => {})
      bridge.toast(t.deletedToast, async () => {
        try {
          const r = await apiFetch(bridge, 'ai-sessions', { method: 'POST', body: { op: 'restore', id } })
          if (!r.ok) { bridge.toast(t.restoreFail); return }
          if (removed) state.sessions.unshift(removed)
          await loadSessions()
        } catch { bridge.toast(t.restoreFail) }
      })
    }

    // 打开指定会话菜单。
    function openHistMenuFor(id, btn, t) {
      const menu = root.querySelector('.gp-ai-hist-menu')
      const sidebar = root.querySelector('.gp-ai-sidebar')
      const list = root.querySelector('.gp-ai-hist-list')
      const row = btn.closest('.gp-ai-hist-item')
      if (!menu || !sidebar || !list || !row) return

      if (state.openHistMenuId === id) {
        closeHistMenu()
        return
      }
      closeAllPopovers()
      state.openHistMenuId = id
      row.classList.add('is-menu-open')
      btn.setAttribute('aria-expanded', 'true')

      const item=state.sessions.find(x=>x.id===id)
      const actions={}
      if(!item.archived&&state.tier==='pro')actions.pinned=item.pinned?archiveText('取消置顶','取消置頂','Unpin'):archiveText('置顶','置頂','Pin')
      actions.archived=item.archived?archiveText('取消归档','取消歸檔','Unarchive'):archiveText('归档','歸檔','Archive')
      menu.innerHTML = `
        ${Object.entries(actions).map(([op,label])=>`<button type="button" role="menuitem" class="gp-ai-hist-menu-item" data-archive="${op}">${op === 'pinned' ? ICONS.pin : ICONS.archive}<span>${esc(label)}</span></button>`).join('')}
        <button type="button" role="menuitem" class="gp-ai-hist-menu-item" data-menu-rename="${esc(id)}">${ICONS.edit}<span>${esc(t.rename)}</span></button>
        <button type="button" role="menuitem" class="gp-ai-hist-menu-item is-danger" data-menu-delete="${esc(id)}">${ICONS.trash}<span>${esc(t.del)}</span></button>
      `
      if(item.archived)menu.querySelector('[data-menu-rename]').hidden=true
      menu.hidden = false
      const menuH = menu.offsetHeight || 84
      const rowTop = (row.offsetParent === list ? list.offsetTop + row.offsetTop : row.offsetTop) - list.scrollTop
      let top = rowTop + row.offsetHeight + 4
      if (top + menuH > sidebar.clientHeight - 58) {
        top = rowTop - menuH - 4
      }
      menu.style.top = `${Math.max(8, Math.round(top))}px`

      menu.querySelectorAll('[data-archive]').forEach(b=>b.onclick=async()=>{
        closeHistMenu()
        const op=b.dataset.archive
        try{
          if(state.busy) return bridge.toast(t.sessionErr)
          const r=await apiFetch(bridge,'ai-sessions',{method:'POST',body:{op,id,value:!item[op]}})
          if(!r.ok)throw Error()
          if(op==='archived'&&state.currentSessionId===id)state.readOnly=!item.archived
          await loadSessions()
          if(state.showArchive)await loadSessions(false,true)
          render()
        }catch{bridge.toast(t.sessionErr)}
      })
      menu.querySelector('[data-menu-rename]')?.addEventListener('click', e => {
        e.stopPropagation()
        closeHistMenu()
        state.editingSessionId = id
        updateHistoryListInPlace()
      })
      menu.querySelector('[data-menu-delete]')?.addEventListener('click', async e => {
        e.stopPropagation()
        closeHistMenu()
        await deleteSessionById(id, t)
      })
    }

    // 绑定历史条目事件。
    function bindHistoryItemEvents(t) {
      root.querySelectorAll('[data-more-history]').forEach(b=>b.onclick=async()=>{
        b.disabled=true
        await loadSessions(true,b.dataset.moreHistory==='1')
        b.disabled=false
      })
      root.querySelectorAll('[data-open-session]').forEach(b => b.addEventListener('click', () => openSession(b.dataset.openSession, t)))
      root.querySelectorAll('[data-hist-menu-toggle]').forEach(b => b.addEventListener('click', e => {
        e.stopPropagation()
        openHistMenuFor(b.dataset.histMenuToggle, b, t)
      }))
      root.querySelectorAll('[data-rename-input]').forEach(input => {
        const id = input.dataset.renameInput
        let done = false
        // 取消当前操作。
        const cancel = () => {
          if (done) return
          done = true
          state.editingSessionId = null
          updateHistoryListInPlace()
        }
        // 提交当前变更。
        const commit = async () => {
          if (done) return
          done = true
          const nextTitle = input.value.trim().slice(0, 120)
          const item = state.sessions.find(s => s.id === id)
          state.editingSessionId = null
          if (!nextTitle || !item || nextTitle === item.title) {
            updateHistoryListInPlace()
            return
          }
          const prevTitle = item.title
          item.title = nextTitle
          updateHistoryListInPlace()
          try {
            const r = await apiFetch(bridge, 'ai-sessions', { method: 'POST', body: { op: 'rename', id, title: nextTitle } })
            if (!r.ok) { item.title = prevTitle; updateHistoryListInPlace() }
          } catch {
            item.title = prevTitle
            updateHistoryListInPlace()
          }
        }
        input.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commit() }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() }
        })
        input.addEventListener('blur', commit)
        requestAnimationFrame(() => {
          input.focus()
          input.select()
        })
      })
    }

    // 绑定交互事件。
    function bindEvents(t) {
      root.querySelector('[data-chat-archive]')?.addEventListener('click',async()=>{
        state.showArchive=!state.showArchive
        const button=root.querySelector('[data-chat-archive]')
        button.setAttribute('aria-expanded',String(state.showArchive))
        button.lastElementChild.textContent=state.showArchive?'⌄':'›'
        state.loadingArchive=state.showArchive
        updateHistoryListInPlace()
        if(state.showArchive)await loadSessions(false,true)
      })
      root.querySelector('[data-toggle-sidebar]')?.addEventListener('click', () => {
        state.sidebarOpen = !state.sidebarOpen
        closeAllPopovers()
        root.classList.toggle('sidebar-open', state.sidebarOpen)
        const bd = root.querySelector('.gp-ai-sidebar-backdrop')
        if (bd) bd.hidden = !(state.sidebarOpen && window.innerWidth <= 960)
      })
      root.querySelector('[data-close-sidebar]')?.addEventListener('click', () => {
        state.sidebarOpen = false
        closeAllPopovers()
        root.classList.remove('sidebar-open')
        const bd = root.querySelector('.gp-ai-sidebar-backdrop')
        if (bd) bd.hidden = true
      })
      // 新建对话。
      const startNewChat = () => {
        state.activeView = 'chat'
        state.currentSessionId = null
        state.readOnly=false
        state.messages = []
        state.attachments = []
        state.openSteps.clear()
        state.userToggledSteps.clear()
        state.openFeedbackIdx = null
        state.openHistMenuId = null
        state.editingSessionId = null
        if (window.innerWidth <= 960) state.sidebarOpen = false
        render()
      }
      root.querySelector('[data-new-chat]')?.addEventListener('click', startNewChat)
      root.querySelector('[data-nav-chat]')?.addEventListener('click', startNewChat)
      root.querySelector('[data-nav-overview]')?.addEventListener('click', () => {
        state.activeView = 'overview'
        if (window.innerWidth <= 960) state.sidebarOpen = false
        render()
      })
      root.querySelector('[data-nav-memory]')?.addEventListener('click', () => {
        state.activeView = 'memory'
        if (window.innerWidth <= 960) state.sidebarOpen = false
        warmSsoCookie()
        render()
        if (!state.memory.loaded) loadMemory().then(() => { if (state.activeView === 'memory') render() })
      })
      root.querySelectorAll('[data-privacy-sso-link]').forEach(a => a.addEventListener('pointerdown', warmSsoCookie))
      root.querySelector('[data-memory-toggle]')?.addEventListener('change', async e => {
        const nextEnabled = Boolean(e.currentTarget.checked)
        const prev = state.memory.enabled
        const prevSummary = state.memory.summary
        state.memory.enabled = nextEnabled
        state.memory.saving = true
        render()
        try {
          const r = await apiFetch(bridge, 'ai-memory', { method: 'POST', body: { enabled: nextEnabled } })
          const d = await r.json().catch(() => ({}))
          if (!r.ok) throw new Error(d.error || t.memoryErr)
          const wasDirty = state.memory.draft !== prevSummary
          state.memory.enabled = Boolean(d.enabled)
          state.memory.summary = String(d.summary || '')
          if (!wasDirty) state.memory.draft = state.memory.summary
          state.memory.updatedAt = d.updatedAt || state.memory.updatedAt
          state.memory.maxLength = Number(d.maxLength) || state.memory.maxLength
          state.memory.loaded = true
          bridge.toast(state.memory.enabled ? t.memoryEnableOk : t.memoryDisableOk)
        } catch (err) {
          state.memory.enabled = prev
          bridge.toast(err?.message || t.memoryErr)
        } finally {
          state.memory.saving = false
          if (state.activeView === 'memory') render()
        }
      })
      root.querySelector('[data-memory-input]')?.addEventListener('input', e => {
        const val = e.currentTarget.value
        state.memory.draft = val
        const countEl = root.querySelector('[data-memory-count]')
        if (countEl) countEl.textContent = `${val.length} / ${state.memory.maxLength || 1500}`
        const saveBtn = root.querySelector('[data-memory-save]')
        if (saveBtn) saveBtn.disabled = state.memory.saving || !state.memory.loaded || val === state.memory.summary
        const clearBtn = root.querySelector('[data-memory-clear]')
        if (clearBtn) clearBtn.disabled = state.memory.saving || (!state.memory.summary && !val)
      })
      root.querySelector('[data-memory-save]')?.addEventListener('click', async () => {
        if (state.memory.saving) return
        state.memory.saving = true
        render()
        try {
          const r = await apiFetch(bridge, 'ai-memory', { method: 'POST', body: { summary: state.memory.draft } })
          const d = await r.json().catch(() => ({}))
          if (!r.ok) throw new Error(d.error || t.memoryErr)
          state.memory.enabled = Boolean(d.enabled)
          state.memory.summary = String(d.summary || '')
          state.memory.draft = state.memory.summary
          state.memory.updatedAt = d.updatedAt || new Date().toISOString()
          state.memory.maxLength = Number(d.maxLength) || state.memory.maxLength
          state.memory.loaded = true
          bridge.toast(t.memorySaveOk)
        } catch (err) {
          bridge.toast(err?.message || t.memoryErr)
        } finally {
          state.memory.saving = false
          if (state.activeView === 'memory') render()
        }
      })
      root.querySelector('[data-memory-clear]')?.addEventListener('click', async () => {
        if (state.memory.saving) return
        const ok = await openConfirmModal({
          title: t.memoryClearTitle,
          message: t.memoryClearConfirm,
          confirmText: t.confirmBtn,
          cancelText: t.cancel
        })
        if (!ok) return
        state.memory.saving = true
        render()
        try {
          const r = await apiFetch(bridge, 'ai-memory', { method: 'POST', body: { op: 'clear' } })
          const d = await r.json().catch(() => ({}))
          if (!r.ok) throw new Error(d.error || t.memoryErr)
          state.memory.summary = ''
          state.memory.draft = ''
          state.memory.updatedAt = d.updatedAt || new Date().toISOString()
          bridge.toast(t.memoryClearOk)
        } catch (err) {
          bridge.toast(err?.message || t.memoryErr)
        } finally {
          state.memory.saving = false
          if (state.activeView === 'memory') render()
        }
      })

      // Quota triggers (sidebar footer & collapsed topbar)
      root.querySelectorAll('[data-quota-toggle]').forEach(btn => btn.addEventListener('click', e => {
        e.stopPropagation()
        toggleQuotaPop(btn.dataset.quotaToggle)
      }))
      root.querySelectorAll('[data-quota-upgrade]').forEach(btn => btn.addEventListener('click', () => {
        closeQuotaPop()
        bridge.openSubscription?.()
      }))
      root.querySelectorAll('[data-model-upgrade]').forEach(btn => btn.addEventListener('click', () => {
        closeModelPop()
        bridge.openSubscription?.()
      }))
      root.querySelector('.gp-ai-hist-list')?.addEventListener('scroll', () => {
        if (state.openHistMenuId) closeHistMenu()
      })

      // Academic Overview actions
      root.querySelectorAll('[data-open-courses]').forEach(b => b.addEventListener('click', () => bridge.openCourses?.(b.dataset.openCourses)))
      root.querySelectorAll('[data-open-settings]').forEach(b => b.addEventListener('click', () => bridge.openSettings?.()))
      root.querySelectorAll('[data-analyze-overview]').forEach(b => b.addEventListener('click', () => {
        if (!state.consentValid) return
        const q = t.analyzeOverviewPrompt(b.dataset.analyzeOverview)
        state.activeView = 'chat'
        state.currentSessionId = null
        state.readOnly=false
        state.messages = []
        if (window.innerWidth <= 960) state.sidebarOpen = false
        sendMessage(q)
      }))

      bindHistoryItemEvents(t)
      bindMetaToggleEvents(root)
      bindQuickPromptEvents()

      // Composer in-place handlers (ZERO full re-renders -> zero jumping headings!)
      const ta = root.querySelector('[data-composer-input]')
      if (ta) {
        ta.addEventListener('input', () => {
          state.drafts.set(currentDraftKey(), ta.value)
          scheduleAutosize()
          const sendBtn = root.querySelector('[data-send-or-stop]')
          if (sendBtn && !state.busy) {
            sendBtn.disabled = !ta.value.trim() && !state.attachments.some(a => a.id)
          }
        })
        ta.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault()
            if (!state.busy && (ta.value.trim() || state.attachments.some(a => a.id))) sendMessage(ta.value)
          }
        })
      }
      root.querySelector('[data-send-or-stop]')?.addEventListener('click', () => {
        if (state.busy) { state.abortCtrl?.abort(); return }
        sendMessage(ta?.value || '')
      })
      root.querySelector('[data-web-toggle]')?.addEventListener('click', e => {
        state.online = !state.online
        e.currentTarget.setAttribute('aria-pressed', String(state.online))
        const label=state.online ? t.webPriority : t.web
        e.currentTarget.setAttribute('aria-label',label)
        e.currentTarget.querySelector('span').textContent = label
      })
      root.querySelector('[data-plus-toggle]')?.addEventListener('click', e => {
        e.stopPropagation()
        closeModelPop()
        closeQuotaPop()
        closeHistMenu()
        state.plusOpen = !state.plusOpen
        const menu = root.querySelector('.gp-ai-plus-menu')
        if (menu) menu.hidden = !state.plusOpen
        if (state.plusOpen) placeComposerMenu(menu)
        e.currentTarget.setAttribute('aria-expanded', String(state.plusOpen))
      })
      root.querySelector('[data-model-toggle]')?.addEventListener('click', e => {
        e.stopPropagation()
        closePlusMenu()
        closeQuotaPop()
        closeHistMenu()
        state.modelPopOpen = !state.modelPopOpen
        if (!state.modelPopOpen) state.modelView = 'slider'
        const pop = root.querySelector('.gp-ai-model-pop')
        if (pop) {
          clearModelPopTransition(pop)
          delete pop.dataset.placement
          pop.hidden = !state.modelPopOpen
        }
        e.currentTarget.setAttribute('aria-expanded', String(state.modelPopOpen))
        syncModelPopView()
      })
      root.querySelector('[data-model-versions-open]')?.addEventListener('click', () => {
        state.modelView = 'list'
        syncModelPopView({ animate: true })
        refreshAvailableModels()
      })
      root.querySelector('[data-model-versions-back]')?.addEventListener('click', () => {
        state.modelView = 'slider'
        syncModelPopView({ animate: true })
      })
      root.querySelector('[data-effort-reset]')?.addEventListener('click', () => {
        if (state.defaultChatSlug && state.models.some(m => m.slug === state.defaultChatSlug)) {
          state.selectedModel = state.defaultChatSlug
        }
        const sel = currentModel()
        const levels = sel?.capabilities?.reasoning_levels || ['off']
        state.effort = levels.includes('off') ? 'off' : levels[0]
        syncComposerControlsInPlace()
      })
      root.querySelectorAll('[data-pick-model]').forEach(b => b.addEventListener('click', () => {
        state.selectedModel = b.dataset.pickModel
        const sel = currentModel()
        const levels = sel?.capabilities?.reasoning_levels || ['off']
        if (!levels.includes(state.effort)) state.effort = levels[0]
        state.modelView = 'slider'
        syncComposerControlsInPlace()
        syncModelPopView({ animate: true })
      }))
      const range=root.querySelector('[data-effort-slider]')
      if(range){
        const track=range.closest('.gp-ai-track')
        const drag=e=>{
          const rect=track.getBoundingClientRect()
          const fraction=Math.max(0,Math.min(1,(e.clientX-rect.left-15)/(rect.width-30)))
          track.style.setProperty('--study-progress',fraction)
          const next=String(Math.round(fraction*Number(range.max)))
          if(range.value!==next){range.value=next;range.dispatchEvent(new Event('input'))}
        }
        range.onpointerdown=e=>{
          if(range.disabled||e.button!==0)return
          e.preventDefault()
          range.setPointerCapture(e.pointerId)
          track.classList.add('dragging')
          drag(e)
        }
        range.onpointermove=e=>{if(range.hasPointerCapture(e.pointerId))drag(e)}
        range.onlostpointercapture=()=>{
          track.classList.remove('dragging')
          track.style.removeProperty('--study-progress')
        }
      }
      root.querySelector('[data-effort-slider]')?.addEventListener('input', e => {
        if (state.tier === 'free') { state.effort = 'off'; syncComposerControlsInPlace(); return }
        const sel = currentModel()
        const levels = sel?.capabilities?.reasoning_levels || ['off']
        state.effort = levels[Number(e.target.value)] || 'off'
        syncComposerControlsInPlace()
      })

      // Uploads
      root.querySelector('[data-upload-image]')?.addEventListener('click', () => {
        closePlusMenu()
        if (!['plus', 'pro'].includes(state.tier)) { bridge.toast(t.imgTierToast); return }
        root.querySelector('#gp-ai-img-input')?.click()
      })
      root.querySelector('[data-upload-file]')?.addEventListener('click', () => {
        closePlusMenu()
        if (state.tier !== 'pro') { bridge.toast(t.fileTierToast); return }
        root.querySelector('#gp-ai-file-input')?.click()
      })
      root.querySelector('#gp-ai-img-input')?.addEventListener('change', e => handleUpload(e.target.files?.[0], 'image', t))
      root.querySelector('#gp-ai-file-input')?.addEventListener('change', e => handleUpload(e.target.files?.[0], 'file', t))
      root.querySelectorAll('[data-rm-att]').forEach(b => b.addEventListener('click', () => {
        const [removed]=state.attachments.splice(Number(b.dataset.rmAtt), 1)
        if(removed?.id)apiFetch(bridge,'ai-attachments',{method:'POST',body:{op:'delete',id:removed.id}})
          .then(r=>{if(!r.ok)throw Error()}).catch(()=>bridge.toast(t.sessionErr))
        render()
      }))

      // Message actions & lightbox
      root.querySelectorAll('[data-lightbox]').forEach(img => img.addEventListener('click', () => {
        const lb = document.createElement('div')
        lb.className = 'gp-ai-lightbox'
        lb.innerHTML = `<img src="${esc(img.dataset.lightbox)}" alt="Preview">`
        // 关闭图片预览。
        lb.onclick = () => lb.remove()
        document.body.appendChild(lb)
      }))
      bindAssistantActionEvents(root, t)
      bindPlanCardEvents(root)
    }

    // 绑定助手消息操作。
    function bindAssistantActionEvents(scope, t) {
      scope.querySelectorAll('[data-copy-msg]').forEach(b => b.addEventListener('click', async () => {
        const msg = state.messages[Number(b.dataset.copyMsg)]
        if (!msg) return
        await navigator.clipboard?.writeText(msg.content || '').catch(() => {})
        bridge.toast(t.copied)
      }))
      scope.querySelectorAll('[data-vote-msg]').forEach(b => b.addEventListener('click', async () => {
        const [idxStr, valStr] = b.dataset.voteMsg.split(':')
        const idx = Number(idxStr)
        const val = Number(valStr)
        const msg = state.messages[idx]
        if (!msg) return
        const nextVal = msg.vote === val ? 0 : val
        msg.vote = nextVal === 0 ? null : nextVal
        if (nextVal !== -1) {
          msg.feedback_reason = null
          msg.feedback_note = null
          if (state.openFeedbackIdx === idx) state.openFeedbackIdx = null
        } else {
          state.openFeedbackIdx = idx
          state.feedbackDraft = { reason: msg.feedback_reason || '', note: msg.feedback_note || '' }
        }
        root.querySelectorAll(`[data-vote-msg^="${idxStr}:"]`).forEach(btn => {
          btn.setAttribute('aria-pressed', String(msg.vote === Number(btn.dataset.voteMsg.split(':')[1])))
        })
        syncFeedbackBoxInPlace(idx)
        if (msg.id) {
          await apiFetch(bridge, 'ai-sessions', { method: 'POST', body: { op: 'vote', id: state.currentSessionId, messageId: msg.id, value: nextVal } }).catch(() => {})
        }
      }))
      scope.querySelectorAll('[data-feedback-box]').forEach(box => {
        bindFeedbackBoxEvents(box, Number(box.dataset.feedbackBox), t)
      })
      scope.querySelectorAll('[data-regen-msg]').forEach(b => b.addEventListener('click', () => {
        const idx = Number(b.dataset.regenMsg)
        const prevUser = state.messages.slice(0, idx).reverse().find(m => m.role === 'user')
        if (prevUser?.content && !state.busy) sendMessage(prevUser.content)
      }))
    }

    // 绑定方案卡片操作。
    function bindPlanCardEvents(scope) {
      const t = tr(isEn())
      scope.querySelectorAll('[data-remove-plan-course]').forEach(b => b.addEventListener('click', () => {
        const [mi, ci, ti, pi] = b.dataset.removePlanCourse.split(':').map(Number)
        const term = state.messages[mi]?.cards?.[ci]?.terms?.[ti]
        if (!term) return
        term.courses.splice(pi, 1)
        term.totalCredits = term.courses.reduce((s, c) => s + (Number(c.credits) || 0), 0)
        render()
      }))
      scope.querySelectorAll('[data-apply-plan]').forEach(b => b.addEventListener('click', async () => {
        const [mi, ci] = b.dataset.applyPlan.split(':').map(Number)
        const card = state.messages[mi]?.cards?.[ci]
        if (!card) return
        const sync=await bridge.flushNow().catch(()=>null)
        if(!sync?.synced)return bridge.toast(t.savePlanFail)
        const terms = structuredClone(card.terms)
        const preview = await apiFetch(bridge, 'ai-plan-apply', {method:'POST', body:{op:'preview',terms}})
        const review = await preview.json().catch(()=>({}))
        if (!preview.ok) return bridge.toast(review.error || t.savePlanFail)
        if(sync.revision!==review.revision)return bridge.toast(t.savePlanFail)
        const ok = await openConfirmModal({
          title: t.savePlanTitle,
          message: [t.savePlanConfirm, ...review.warnings].join('\n'),
          confirmText: t.confirmBtn,
          cancelText: t.cancel
        })
        if (!ok) return
        const r = await apiFetch(bridge, 'ai-plan-apply', {
          method: 'POST',
          body: { op: 'apply', confirmed: true, terms, reviewed:true, revision:review.revision }
        })
        const d = await r.json().catch(() => ({}))
        if (!r.ok) { bridge.toast(d.error || t.savePlanFail); return }
        card.confirmed = true
        card.snapshotId = d.snapshotId
        if(!bridge.refreshState(d))return bridge.toast(archiveText('云端已更新，请刷新','雲端已更新，請重新整理','Cloud updated. Reload to sync.'))
        bridge.toast(t.savePlanOk)
        render()
      }))
      scope.querySelectorAll('[data-undo-plan]').forEach(b => b.addEventListener('click', async () => {
        const sync=await bridge.flushNow().catch(()=>null)
        if(!sync?.synced)return bridge.toast(t.undoPlanFail)
        const [mi, ci] = b.dataset.msgCard.split(':').map(Number)
        const r = await apiFetch(bridge, 'ai-plan-apply', { method: 'POST', body: { op: 'undo', snapshotId: b.dataset.undoPlan } })
        const d = await r.json().catch(() => ({}))
        if (!r.ok) { bridge.toast(d.error || t.undoPlanFail); return }
        const card = state.messages[mi]?.cards?.[ci]
        if (card) { card.confirmed = false; card.snapshotId = null }
        if(!bridge.refreshState(d))return bridge.toast(archiveText('云端已更新，请刷新','雲端已更新，請重新整理','Cloud updated. Reload to sync.'))
        bridge.toast(t.undoPlanOk)
        render()
      }))
    }

    // 处理文件上传。
    async function handleUpload(file, kind, t) {
      if (!file) return
      const reader = new FileReader()
      // 处理加载完成事件。
      reader.onload = async () => {
        const dataUrl = String(reader.result || '')
        const temp = { id: null, kind, fileName: file.name, mimeType: file.type, fileSize: file.size, parseStatus: 'uploading', previewUrl: kind === 'image' ? dataUrl : null }
        state.attachments.push(temp)
        render()
        try {
          const info={kind,fileName:file.name,mimeType:file.type,fileSize:file.size}
          const pre=await apiFetch(bridge,'ai-attachments',{method:'POST',body:{...info,op:'prepare'}})
          const ticket=await pre.json()
          if(!pre.ok)throw Error(ticket.error||t.uploadErr)
          const up=await fetch(ticket.url,{method:'PUT',body:file,credentials:'omit',headers:{'Content-Type':ticket.mimeType||file.type||'application/octet-stream','x-upsert':'false'}})
          if(!up.ok)throw Error(t.uploadErr)
          const r=await apiFetch(bridge,'ai-attachments',{method:'POST',body:{...info,op:'complete',id:ticket.id}})
          const d = await r.json().catch(() => ({}))
          if (!r.ok) throw new Error(d.error || t.uploadErr)
          Object.assign(temp, d.attachment)
        } catch (err) {
          temp.parseStatus = 'failed'
          bridge.toast(err.message || t.uploadErr)
        }
        render()
      }
      reader.readAsDataURL(file)
    }

    // 发送对话消息。
    async function sendMessage(rawText) {
      if(state.readOnly)return
      const t = tr(isEn())
      const text = String(rawText || '').trim()
      if (!text || state.busy || !state.consentValid) return
      const wasEmpty = state.activeView !== 'chat' || !state.messages.length
      state.activeView = 'chat'
      const sentAtts = state.attachments.filter(a => a.id)
      const prevDraft = state.drafts.get(currentDraftKey()) || ''
      state.drafts.set(currentDraftKey(), '')
      state.attachments = []
      state.busy = true
      closeAllPopovers()
      state.abortCtrl = new AbortController()

      const userMsg = { role: 'user', content: text, attachments: sentAtts }
      const assistantMsg = { role: 'assistant', content: '', steps: [], cards: [], streaming: true }
      state.messages.push(userMsg)
      state.messages.push(assistantMsg)
      const assistantIdx = state.messages.length - 1

      if (wasEmpty) {
        const prevComposerTop = root.querySelector('.gp-ai-composer-wrap')?.getBoundingClientRect().top ?? null
        render()
        const newComposerWrap = root.querySelector('.gp-ai-composer-wrap')
        if (newComposerWrap && prevComposerTop !== null && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          const nextTop = newComposerWrap.getBoundingClientRect().top
          const deltaY = prevComposerTop - nextTop
          if (Math.abs(deltaY) > 12) {
            newComposerWrap.style.transform = `translateY(${deltaY}px)`
            newComposerWrap.style.transition = 'none'
            requestAnimationFrame(() => {
              newComposerWrap.style.transition = 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)'
              newComposerWrap.style.transform = 'translateY(0)'
              setTimeout(() => { newComposerWrap.style.transition = ''; newComposerWrap.style.transform = '' }, 360)
            })
          }
        }
      } else {
        const logEl = root.querySelector('.gp-ai-log')
        if (logEl) {
          const uWrap = document.createElement('div')
          uWrap.innerHTML = renderSingleUserMsgHtml(userMsg)
          const uEl = uWrap.firstElementChild
          if (uEl) {
            logEl.appendChild(uEl)
            uEl.querySelectorAll('[data-lightbox]').forEach(img => img.addEventListener('click', () => {
              const lb = document.createElement('div')
              lb.className = 'gp-ai-lightbox'
              lb.innerHTML = `<img src="${esc(img.dataset.lightbox)}" alt="Preview">`
              // 关闭图片预览。
              lb.onclick = () => lb.remove()
              document.body.appendChild(lb)
            }))
          }
          const aWrap = document.createElement('div')
          aWrap.innerHTML = renderSingleAssistantMsgHtml(assistantMsg, assistantIdx, t)
          const aEl = aWrap.firstElementChild
          if (aEl) {
            logEl.appendChild(aEl)
            bindMetaToggleEvents(aEl)
          }
        }
        const ta = root.querySelector('[data-composer-input]')
        if (ta) { ta.value = ''; autosizeTextarea() }
        root.querySelector('.gp-ai-attach-strip')?.remove()
        syncSendButtonInPlace()
      }

      const scroller = root.querySelector('.gp-ai-scroll')
      let autoFollow = true
      // 处理滚动。
      const onScroll = () => {
        if (!scroller) return
        const distFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
        if (distFromBottom > 110) autoFollow = false
        else if (distFromBottom < 48) autoFollow = true
      }
      if (scroller) {
        scroller.scrollTop = scroller.scrollHeight
        scroller.addEventListener('scroll', onScroll, { passive: true })
      }

      const dirty = { meta: false, prose: false, cards: false, fallback: false }
      let rafPending = false
      let deltaTimer = 0
      // 立即应用待处理更新。
      const flushPatch = () => {
        rafPending = false
        if (!dirty.meta && !dirty.prose && !dirty.cards && !dirty.fallback) return
        const snap = { ...dirty }
        dirty.meta = dirty.prose = dirty.cards = dirty.fallback = false
        updateStreamingAssistantInPlace(assistantIdx, assistantMsg, t, snap)
        if (scroller && autoFollow) scroller.scrollTop = scroller.scrollHeight
      }
      // 安排立即刷新。
      const scheduleImmediate = () => {
        if (rafPending) return
        rafPending = true
        requestAnimationFrame(flushPatch)
      }
      // 安排增量刷新。
      const scheduleDelta = () => {
        if (deltaTimer || rafPending) return
        deltaTimer = setTimeout(() => {
          deltaTimer = 0
          scheduleImmediate()
        }, 45)
      }

      try {
        await bridge.flushNow?.().catch(() => null)
        const res = await apiFetch(bridge, 'analysis', {
          method: 'POST',
          query: { stream: '1' },
          body: {
            stream: true,
            question: text,
            sessionId: state.currentSessionId,
            model: state.selectedModel,
            effort: state.effort,
            online: state.online,
            lang: document.documentElement.lang,
            attachmentIds: sentAtts.map(a => a.id)
          },
          signal: state.abortCtrl.signal
        })

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}))
          if (res.status === 403 && errData.consentRequired) {
            state.consentValid = false
            state.requiresReconsent = Boolean(errData.requiresReconsent)
            throw new Error(errData.message || t.consentNeed)
          }
          throw new Error(errData.error || t.reqFailed)
        }

        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buf = ''
        let evtName = 'message'

        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buf += decoder.decode(value, { stream: true })
          const lines = buf.split(/\r?\n/)
          buf = lines.pop() || ''
          for (const line of lines) {
            if (line.startsWith('event:')) { evtName = line.slice(6).trim(); continue }
            if (!line.startsWith('data:')) continue
            let data
            try { data = JSON.parse(line.slice(5).trim()) } catch { continue }
            if (evtName === 'meta' && data.sessionId) {
              if (!state.currentSessionId) {
                const pendingDraft = state.drafts.get('__new__')
                if (pendingDraft) {
                  state.drafts.set(data.sessionId, pendingDraft)
                  state.drafts.delete('__new__')
                }
              }
              state.currentSessionId = data.sessionId
              root.dataset.sessionKey = data.sessionId
            } else if (evtName === 'progress') { assistantMsg.steps = data.steps || []; dirty.meta = true; scheduleImmediate() }
            else if (evtName === 'delta') { assistantMsg.content += data.text || ''; dirty.prose = true; scheduleDelta() }
            else if (evtName === 'card' && data.card) { assistantMsg.cards.push(data.card); dirty.cards = true; scheduleImmediate() }
            else if (evtName === 'fallback') { assistantMsg.fallbackInfo = data; dirty.fallback = true; scheduleImmediate() }
            else if (evtName === 'done') {
              assistantMsg.id = data.messageId
              if(data.fallbackInfo)refreshAvailableModels(data.modelSlug)
              assistantMsg.fallbackInfo = data.fallbackInfo || assistantMsg.fallbackInfo
              assistantMsg.steps = data.steps || assistantMsg.steps
              assistantMsg.cards = data.cards?.length ? data.cards : assistantMsg.cards
              if (data.sessionTitle && data.sessionId) {
                const match = state.sessions.find(s => s.id === data.sessionId)
                if (match) match.title = data.sessionTitle
              }
              if (data.meter) state.meter = data.meter
            } else if (evtName === 'error') {
              throw new Error(data.error || t.reqFailed)
            }
          }
        }
      } catch (err) {
        if (err?.name === 'AbortError') {
          assistantMsg.content = assistantMsg.content || t.stopped
        } else {
          if (!state.drafts.get(currentDraftKey())) {
            state.drafts.set(currentDraftKey(), prevDraft || text)
          }
          state.attachments = sentAtts
          assistantMsg.isError = true
          refreshAvailableModels()
          assistantMsg.content = t.sendFailed(err?.message)
        }
      } finally {
        if (deltaTimer) { clearTimeout(deltaTimer); deltaTimer = 0 }
        if (scroller) scroller.removeEventListener('scroll', onScroll)
        assistantMsg.streaming = false
        state.busy = false
        state.abortCtrl = null
        finalizeStreamingAssistantInPlace(assistantIdx, assistantMsg, t)
        if (scroller && autoFollow) scroller.scrollTop = scroller.scrollHeight
        loadSessions()
        if (!state.consentValid) render()
      }
    }

    // 加载会话列表。
    const historyRequest=[0,0]
    async function loadSessions(append=false,archived=false) {
      const key=Number(archived),token=++historyRequest[key]
      const matches=s=>!!s.archived===archived
      const existing=state.sessions.filter(matches)
      try {
        const query={op:'list',archived:String(key),offset:append?existing.length:0}
        const r=await apiFetch(bridge,'ai-sessions',{query})
        if(!r.ok)throw Error()
        const d=await r.json()
        if(token!==historyRequest[key])return
        state[archived?'archiveMore':'hasMore']=d.hasMore
        const incoming=append?[...existing,...d.sessions]:d.sessions
        const ids=new Set(incoming.map(s=>s.id))
        state.sessions=[...state.sessions.filter(s=>!matches(s)&&!ids.has(s.id)),...new Map(incoming.map(s=>[s.id,s])).values()]
        if(d.tier)state.tier=d.tier
        writeBootCache()
      }catch{bridge.toast(tr(isEn()).sessionErr)}
      finally{
        if(archived)state.loadingArchive=false
        if(state.consentValid&&!state.busy)updateHistoryListInPlace()
      }
    }

    async function openSession(id, t) {
      try {
        const r = await apiFetch(bridge, 'ai-sessions', { query: { op: 'get', id } })
        if (!r.ok) { bridge.toast(t.sessionErr); return }
        const d = await r.json()
        state.activeView = 'chat'
        state.currentSessionId = id
        state.readOnly=!!d.session.archived
        state.messages = d.messages || []
        state.attachments = []
        state.openSteps.clear()
        state.userToggledSteps.clear()
        state.openFeedbackIdx = null
        state.openHistMenuId = null
        state.editingSessionId = null
        if (window.innerWidth <= 960) state.sidebarOpen = false
        render()
        const scroller = root.querySelector('.gp-ai-scroll')
        if (scroller) scroller.scrollTop = scroller.scrollHeight
      } catch {}
    }

    // 加载模型与会话。
    let refreshing = null
    let refreshedAt = 0
    function refreshWorkspace() {
      if (refreshing || !state.consentValid || !root.isConnected) return
      refreshing = Promise.all([loadSessions(), loadWorkspaceData()])
        .catch(() => {})
        .finally(() => { refreshing = null })
    }

    async function loadWorkspaceData() {
      const [mRes, aRes, sRes] = await Promise.all([
        apiFetch(bridge, 'ai-models').catch(() => null),
        apiFetch(bridge, 'analysis').catch(() => null),
        phoneLayout.matches ? null : apiFetch(bridge, 'ai-shortcuts').catch(() => null)
      ])
      if (!root.isConnected || !state.consentValid) return
      if (mRes?.ok) {
        const md = await mRes.json()
        state.models = md.models || []
        state.tier = md.tier || state.tier
        state.defaultChatSlug = md.defaults?.chat || state.models[0]?.slug || ''
        if (!state.selectedModel || !state.models.some(m => m.slug === state.selectedModel)) {
          state.selectedModel = state.defaultChatSlug
        }
      }
      if (aRes?.ok) {
        state.meter = await aRes.json()
        if (state.meter?.tier) state.tier = state.meter.tier
      }
      if (sRes?.ok) {
        const sd = await sRes.json()
        state.presets=sd.presets||[]; state.shortcuts = sd.shortcuts || []
        state.shortcutLimit = sd.limit === undefined ? (state.tier === 'pro' ? null : state.tier === 'plus' ? 10 : 0) : sd.limit
      }
      if (mRes?.ok && aRes?.ok && (phoneLayout.matches || sRes?.ok)) refreshedAt = Date.now()
      writeBootCache()
      if (state.busy) return
      updateModelListInPlace()
      syncComposerControlsInPlace()
      updateQuotaWidgetInPlace()
      if (!state.customizing) updateQuickPromptsInPlace()
    }

    // 读取用户记忆设置与摘要。
    async function loadMemory() {
      try {
        const r = await apiFetch(bridge, 'ai-memory')
        if (!r.ok) throw new Error('memory_load_failed')
        const d = await r.json()
        const wasDirty = state.memory.loaded && state.memory.draft !== state.memory.summary
        state.memory.enabled = Boolean(d.enabled)
        state.memory.summary = String(d.summary || '')
        if (!wasDirty) state.memory.draft = state.memory.summary
        state.memory.updatedAt = d.updatedAt || null
        state.memory.maxLength = Number(d.maxLength) || 1500
        state.memory.loaded = true
      } catch {
        state.memory.loaded = true
      }
    }

    // 初始化工作区。
    async function bootstrap() {
      try {
        const cRes = await apiFetch(bridge, 'ai-consent')
        if (!root.isConnected) return
        if (cRes?.ok) {
          const cd = await cRes.json()
          const prevValid = state.consentValid
          state.consentValid = Boolean(cd.consentValid)
          state.requiresReconsent = Boolean(cd.requiresReconsent)
          state.consentVersion = cd.currentVersion || 'ai-v1.0'
          state.consentLoaded = true
          if (!state.consentValid) {
            clearBootCache()
            render()
            return
          }
          if (!prevValid) render()
        } else {
          state.consentLoaded = true
          if (!state.consentValid) { render(); return }
        }

        refreshWorkspace()
      } catch {
        if (!root.isConnected) return
        state.consentLoaded = true
        render()
      }
    }

    // Rotate or resize without replacing the composer or discarding saved desktop prompts.
    root.syncShortcuts = () => {
      const stage = root.querySelector('.gp-ai-stage.is-empty')
      if (phoneLayout.matches) {
        stage?.querySelector('.gp-ai-quick-prompts')?.remove()
      } else if (state.consentValid) {
        if (stage && !stage.querySelector('.gp-ai-quick-prompts')) {
          stage.insertAdjacentHTML('beforeend', renderQuickPrompts(tr(isEn())))
          bindQuickPromptEvents()
        }
        if (refreshing) refreshing.then(() => { if (!phoneLayout.matches) refreshWorkspace() })
        else refreshWorkspace()
      }
      scheduleAutosize()
    }

    // 请求刷新工作区。
    root.__refresh = () => {
      // Keep focus, drafts, scroll position and the live stream when switching tabs.
      if (state.busy) return
      if (renderedLanguage !== document.documentElement.lang || state.activeView === 'overview') render()
      else syncUserChipInPlace()
      if (state.consentValid && Date.now() - refreshedAt >= 30000) refreshWorkspace()
    }

    render()
    bootstrap()
  }

  window.GPAwayAiWorkspace = { mount }
})()
