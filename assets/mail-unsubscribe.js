'use strict'
;(() => {
  const button = document.querySelector('button')
  const status = document.getElementById('status')
  const grant = location.hash.slice(1)
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(grant)) {
    status.textContent = '退订链接不完整，请使用原邮件中的链接或在隐私门户管理订阅。'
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
      history.replaceState(null, '', location.pathname)
      button.hidden = true
      document.querySelector('h1').textContent = '退订请求已处理'
      status.textContent = '已停止本次订阅。若你之后曾重新订阅，请在隐私门户确认当前状态。'
    } catch {
      status.textContent = '暂时无法确认退订结果，请重试或在隐私门户管理订阅。'
      button.disabled = false
    }
  })
})()
