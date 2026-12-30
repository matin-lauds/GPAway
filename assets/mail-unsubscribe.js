'use strict'
;(() => {
  const button = document.querySelector('button')
  const status = document.getElementById('status')
  const requested = new URLSearchParams(location.search||'').get('lang')
  // 邮件正文带语言，邮件客户端的退订入口可能只带授权片段。本页仅读语言偏好，不改链接和站点设置。
  function language(tag) {
    const value = String(tag || '').trim().toLowerCase().replace(/_/g, '-')
    if (/^en(?:-|$)/.test(value)) return 'en'
    if (/^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(value) || value==='tc' || value==='hant') return 'zh-Hant'
    if (/^zh(?:-|$)/.test(value) || value==='sc' || value==='hans') return 'zh'
  }
  function preferredLanguage() {
    const explicit = language(requested)
    if (explicit) return explicit
    try {
      const saved = language(localStorage.getItem('gpaway_lang'))
      if (saved) return saved
    } catch { /* 邮件客户端可能禁用本地存储，继续读取浏览器语言。 */ }
    if (typeof navigator === 'undefined') return 'zh'
    return [...(navigator.languages || []), navigator.language].map(language).find(Boolean) || 'en'
  }
  const lang = preferredLanguage()
  const copies={
    zh:{title:'退订产品动态与活动通知',intro:'退订后，你将不再收到新功能介绍、活动邀请及会员优惠信息。必要的服务公告与账号安全通知仍会正常发送。',
      confirm:'确认退订',manage:'在隐私门户管理邮件订阅',invalid:'退订链接不完整，请使用原邮件中的链接或在隐私门户管理订阅。',
      done:'退订请求已处理',success:'已停止本次订阅。若你之后曾重新订阅，请在隐私门户确认当前状态。',
      fail:'暂时无法确认退订结果，请重试或在隐私门户管理订阅。'},
    'zh-Hant':{title:'取消訂閱產品動態與活動通知',intro:'取消訂閱後，你將不再收到新功能介紹、活動邀請及會員優惠資訊。必要的服務公告與帳號安全通知仍會正常傳送。',
      confirm:'確認取消訂閱',manage:'在隱私門戶管理郵件訂閱',invalid:'取消訂閱連結不完整，請使用原郵件中的連結或在隱私門戶管理訂閱。',
      done:'取消訂閱請求已處理',success:'已停止本次訂閱。若你之後曾重新訂閱，請在隱私門戶確認目前狀態。',
      fail:'暫時無法確認取消訂閱結果，請重試或在隱私門戶管理訂閱。'},
    en:{title:'Unsubscribe from product updates and event notifications',intro:'After unsubscribing, you will no longer receive new feature announcements, event invitations or membership offers. Essential service notices and account security emails will still be sent.',
      confirm:'Confirm unsubscribe',manage:'Manage email subscriptions in the Privacy Portal',invalid:'This unsubscribe link is incomplete. Use the link in the original email or manage your subscription in the Privacy Portal.',
      done:'Unsubscribe request processed',success:'This subscription has been stopped. If you later subscribed again, check the Privacy Portal for your current status.',
      fail:'We could not confirm the unsubscribe result. Please try again or manage your subscription in the Privacy Portal.'}
  }
  const copy=copies[lang]
  document.documentElement.lang=lang==='zh'?'zh-CN':lang
  document.title=copy.title+' · GPAway'
  document.querySelector('h1').textContent=copy.title
  status.textContent=copy.intro
  button.textContent=copy.confirm
  const manage=document.getElementById('manage') || document.querySelector('footer a')
  if (manage) manage.textContent=copy.manage
  const grant = location.hash.slice(1)
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(grant)) {
    status.textContent = copy.invalid
    button.hidden = true
    return
  }
  button.disabled = false
  button.addEventListener('click', async () => {
    button.disabled = true
    try {
      const res = await fetch('/api/account-status?action=mail-unsubscribe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({grant}),
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(12000)
      })
      if (!res.ok || (await res.json()).ok !== true) throw Error()
      history.replaceState(null, '', location.pathname+(lang==='zh'?'':'?lang='+lang))
      button.hidden = true
      document.querySelector('h1').textContent = copy.done
      status.textContent = copy.success
    } catch {
      status.textContent = copy.fail
      button.disabled = false
    }
  })
})()
