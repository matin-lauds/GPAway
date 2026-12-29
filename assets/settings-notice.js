// 显示设置提示与应用内统一弹窗。
(function settingsNotice(){
  const toast=document.getElementById('toast')
  if(toast){
    const home=toast.parentNode
    // 更新当前视图。
    function update(){
      const modal=document.querySelector('dialog:modal')
      if(!toast.showPopover){
        const target=modal && toast.hasChildNodes() ? modal : home
        if(toast.parentNode!==target) target.append(toast)
        return
      }
      if(modal && toast.hasChildNodes()){
        toast.popover='manual'
        if(!toast.matches(':popover-open')) toast.showPopover()
      }else if(toast.hasAttribute('popover')){
        toast.hidePopover()
        toast.removeAttribute('popover')
      }
    }
    new MutationObserver(update).observe(toast,{childList:true})
    new MutationObserver(update).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']})
  }

  const DIALOG_EN = {
    '提示': 'Notice',
    '确认操作': 'Confirm Action',
    '我知道了': 'Got it',
    '确认': 'Confirm',
    '取消': 'Cancel',
    '关闭弹窗': 'Close dialog',
    '云端同步': 'Cloud Sync',
    '检测到云端更新': 'Newer Cloud Data Found',
    '下载备份并继续': 'Download Backup and Continue',
    '保留本机数据': 'Keep Local Data',
    '确认备份已保存': 'Confirm Backup Saved',
    '载入云端记录': 'Load Cloud Records',
    '暂不载入': 'Not Now',
    '账号安全': 'Account Security',
    '仍有未同步的数据': 'Unsynced Changes Remain',
    '确认退出': 'Sign Out',
    '课程导入': 'Course Import',
    '部分课程未自动写入': 'Some Courses Were Not Imported',
    '以下课程未自动写入，已暂存至本机，请在退出前核对并手动录入。': 'The following courses were not imported automatically and have been held locally. Review and enter them manually before signing out.'
  }

  function translateLabel(text) {
    const raw = String(text ?? '')
    if (!raw) return ''
    const i18n = window.GPAwayI18n
    if (i18n?.isEn?.()) {
      if (Object.hasOwn(DIALOG_EN, raw)) return DIALOG_EN[raw]
      return i18n.translateText ? i18n.translateText(raw) : raw
    }
    if (i18n?.isZhHant?.() && i18n.toTraditional) return i18n.toTraditional(raw)
    return raw
  }

  function normalizeAlertOptions(input) {
    if (typeof input !== 'string') return { ...input, mode: 'alert' }
    const text = String(input)
    const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    if (lines.length > 1 && lines[0].startsWith('以下课程未自动写入')) {
      return {
        mode: 'alert',
        kicker: '课程导入',
        title: '部分课程未自动写入',
        message: lines[0],
        detailList: lines.slice(1).map(row => {
          const parts = row.split(/\s+/)
          const code = parts.length >= 2 && /^[A-Z]{2,5}$/i.test(parts[0]) && /^\d{3,4}[A-Z]?$/i.test(parts[1])
            ? parts.slice(0, 2).join(' ')
            : parts[0]
          const rest = row.slice(code.length).trim()
          return rest ? [code, rest] : [code]
        }),
        okText: '我知道了'
      }
    }
    return { mode: 'alert', title: '提示', message: text, okText: '我知道了' }
  }

  function openAppDialog(options = {}) {
    const {
      mode = 'alert',
      kicker = '',
      title = '',
      message = '',
      detailList = [],
      okText = '我知道了',
      confirmText = '确认',
      cancelText = '取消',
      danger = false
    } = options
    return new Promise(resolve => {
      const shell = document.getElementById('app-shell')
      const host = (shell && !shell.hidden) ? shell : document.body
      const dialog = document.createElement('dialog')
      dialog.className = detailList.length ? 'gp-app-dialog gp-app-dialog-wide' : 'gp-app-dialog'
      const titleId = 'gp-app-dialog-title-' + Math.random().toString(36).slice(2, 8)
      dialog.setAttribute('aria-labelledby', titleId)

      const head = document.createElement('header')
      head.className = 'dialog-head'
      const headCopy = document.createElement('div')
      if (kicker) {
        const k = document.createElement('p')
        k.className = 'kicker'
        k.textContent = translateLabel(kicker)
        headCopy.append(k)
      }
      const h2 = document.createElement('h2')
      h2.id = titleId
      h2.textContent = translateLabel(title || (mode === 'confirm' ? '确认操作' : '提示'))
      headCopy.append(h2)
      const closeBtn = document.createElement('button')
      closeBtn.type = 'button'
      closeBtn.className = 'close'
      closeBtn.textContent = '×'
      closeBtn.setAttribute('aria-label', translateLabel('关闭弹窗'))
      head.append(headCopy, closeBtn)

      const body = document.createElement('div')
      body.className = 'dialog-body'
      const section = document.createElement('section')
      section.className = 'form-section'
      if (message) {
        const p = document.createElement('p')
        p.className = 'gp-app-dialog-msg'
        p.textContent = translateLabel(message)
        section.append(p)
      }
      if (detailList.length) {
        const ul = document.createElement('ul')
        ul.className = 'gp-app-dialog-list'
        for (const item of detailList) {
          const li = document.createElement('li')
          if (Array.isArray(item)) {
            const left = document.createElement('strong')
            left.textContent = String(item[0] ?? '')
            li.append(left)
            if (item[1]) {
              const right = document.createElement('span')
              right.textContent = String(item[1])
              li.append(right)
            }
          } else {
            li.textContent = String(item ?? '')
          }
          ul.append(li)
        }
        section.append(ul)
      }
      body.append(section)

      const actions = document.createElement('div')
      actions.className = 'dialog-actions'
      let settled = false
      async function finish(result) {
        if (settled) return
        settled = true
        try {
          if (dialog.open) {
            if (typeof window.__gpawayCloseDialog === 'function') await window.__gpawayCloseDialog(dialog)
            else dialog.close()
          }
        } catch {
          try { if (dialog.open) dialog.close() } catch {}
        }
        dialog.remove()
        resolve(mode === 'confirm' ? Boolean(result) : undefined)
      }

      if (mode === 'confirm') {
        const cancelBtn = document.createElement('button')
        cancelBtn.type = 'button'
        cancelBtn.className = 'button secondary'
        cancelBtn.textContent = translateLabel(cancelText)
        cancelBtn.addEventListener('click', () => finish(false))

        const okBtn = document.createElement('button')
        okBtn.type = 'button'
        okBtn.className = danger ? 'button remove-label' : 'button primary'
        okBtn.textContent = translateLabel(confirmText)
        okBtn.addEventListener('click', () => finish(true))
        actions.append(cancelBtn, okBtn)
      } else {
        const okBtn = document.createElement('button')
        okBtn.type = 'button'
        okBtn.className = 'button primary'
        okBtn.textContent = translateLabel(okText)
        okBtn.addEventListener('click', () => finish(true))
        actions.append(okBtn)
      }

      closeBtn.addEventListener('click', () => finish(false))
      dialog.addEventListener('cancel', e => { e.preventDefault(); finish(false) })
      dialog.addEventListener('click', e => {
        if (e.target !== dialog) return
        const b = dialog.getBoundingClientRect()
        if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) finish(false)
      })

      dialog.append(head, body, actions)
      host.append(dialog)
      if (host === shell && typeof window.__gpawayOpenDialog === 'function') window.__gpawayOpenDialog(dialog)
      else dialog.showModal()
    })
  }

  window.__gpawayDialog = {
    open: openAppDialog,
    alert: options => openAppDialog(normalizeAlertOptions(options)),
    confirm: options => openAppDialog({ ...(typeof options === 'string' ? { message: options } : options), mode: 'confirm' })
  }
})();
