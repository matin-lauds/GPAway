(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const modal = $('cal-subscription')
  const content = $('cal-sub-content')
  const message = $('cal-sub-message')
  let owner, term = '', state, pending

  const words = {
    title:['订阅日历','訂閱日曆','Subscribe to calendar'],
    close:['关闭','關閉','Close'],
    sync:['正在同步课表…','正在同步課表…','Syncing your schedule…'],
    busy:['正在处理…','處理中…','Working…'],
    open:['启用订阅','啟用訂閱','Activate link'],
    reissue:['重新启用链接','重新啟用連結','Reactivate link'],
    renew:['续订日历','續訂日曆','Renew calendar'],
    extend:['使用新权益','使用新權益','Apply new benefits'],
    period:['有效至 #','有效至 #','Valid through #'],
    expired:['链接已到期','連結已到期','Link expired'],
    revoked:['订阅已删除。请在日历 App 内移除旧订阅。','訂閱已刪除。請在日曆 App 內移除舊訂閱。','Subscription deleted. Remove it in your calendar app too. '],
    reinstated:['重新启用将生成新链接，原有效期不变。','重新啟用將產生新連結，原有效期不變。','Reactivating creates a new link with the original expiry date.'],
    free:['免费版仅限首次选择的一个学期，启用后不能换学期。','免費版僅限首次選擇的一個學期，啟用後無法更換學期。','Free covers one semester. Your selection is fixed once activated.'],
    paid:['一条链接有效 # 年，自动包含当前和未来的学期。','一條連結有效 # 年，自動包含目前和未來的學期。','One link for # years, including current and future terms.'],
    privacy:['持有链接的人可查看上课时间、教师和教室，请勿公开。','持有連結的人可查看上課時間、教師和教室，請勿公開。','Anyone with the link can see your timetable, instructors and rooms. Keep it private.'],
    refresh:['在日历 App 中选择“订阅日历”并粘贴链接。课表随站内更改更新，刷新时间由日历 App 决定。','在日曆 App 中選擇「訂閱日曆」並貼上連結。課表隨站內變更更新，重新整理時間由日曆 App 決定。','Paste the link into your calendar app’s subscription settings. Your app decides when to refresh changes.'],
    url:['只读订阅链接','唯讀訂閱連結','Read-only calendar link'],
    copy:['复制链接','複製連結','Copy link'],
    copied:['已复制','已複製','Copied'],
    manual:['已选中链接，请手动复制。','已選取連結，請手動複製。','The link is selected. Please copy it manually.'],
    rotate:['重置链接','重設連結','Reset link'],
    revoke:['删除订阅','刪除訂閱','Delete subscription'],
    rotateQuestion:['旧链接将立即失效，需在日历 App 中替换为新链接。有效期不变。继续吗？','舊連結將立即失效，需在日曆 App 中換成新連結。有效期不變。要繼續嗎？','This invalidates the old link immediately. Replace it in your app. Expiry stays the same. Continue?'],
    revokeQuestion:['删除整条订阅并清除学期设置？旧链接立即失效，站内课程不变。请另在日历 App 里移除旧订阅。','刪除整條訂閱並清除學期設定？舊連結立即失效，站內課程不變。請另在日曆 App 中移除舊訂閱。','Delete this subscription and its term settings? The link stops working immediately. Your GPAway courses stay intact. Remove the subscription in your calendar app too.'],
    remove:['移除','移除','Remove'],
    removeQuestion:['将 # 移出订阅？日历 App 下次刷新后会移除该学期的日程。站内课程不变。','將 # 移出訂閱？日曆 App 下次更新後會移除這學期的行程。站內課程不變。','Remove # from this subscription? Events will disappear after the next refresh. Your GPAway courses stay intact.'],
    removed:['已移除的学期（#）','已移除的學期（#）','Removed terms (#)'],
    addBack:['重新添加','重新加入','Add back'],
    noTerms:['订阅中没有学期。','訂閱中沒有學期。','No terms included.'],
    extendQuestion:['原链接将包含当前和未来的学期，已暂停的学期保持暂停。继续吗？','原連結將包含目前和未來的學期，已暫停的學期保持暫停。要繼續嗎？','The link will include current and future terms. Paused terms stay paused. Continue?'],
    terms:['订阅学期','訂閱學期','Included terms'],
    pause:['暂停','暫停','Pause'],
    resume:['恢复','恢復','Resume'],
    active:['正在订阅','訂閱中','Subscribed'],
    paused:['已暂停','已暫停','Paused'],
    past:['已结束，自动暂停','已結束，自動暫停','Ended, paused automatically'],
    locked:['不在当前链接的订阅范围内','不在目前連結的訂閱範圍內','Outside this link’s coverage'],
    emptyFeed:['暂无课程。添加班级后，日历会自动更新。','暫無課程。加入班級後，日曆會自動更新。','No classes yet. The link will update when you add sections.'],
    empty:['请先添加已确定日期和上课时间的班级。','請先加入已確定日期和上課時間的班級。','Add a section with confirmed dates and times first.'],
    no_state:['课表尚未同步，请稍后再试。','課表尚未同步，請稍後再試。','Your schedule has not synced yet. Try again shortly.'],
    invalid_term:['请选择尚未结束的学期。','請選擇尚未結束的學期。','Select a current or upcoming term.'],
    account_required:['请重新登录后再管理日历。','請重新登入後再管理日曆。','Sign in again to manage your calendar.'],
    conflict:['课表或链接已变更，请刷新后重试。','課表或連結已變更，請重新整理後再試。','Your schedule or link changed. Refresh and try again.'],
    unavailable:['日历服务暂不可用，请稍后重试。','日曆服務暫時無法使用，請稍後重試。','Calendar service unavailable. Try again shortly.'],
    retry:['刷新','重新整理','Refresh']
  }
  const lang = () => document.documentElement.dataset.lang
  const t = (key,value) => (words[key] || words.unavailable)[lang()==='en'?2:lang()==='zh-Hant'?1:0].replace('#',()=>value)
  const node = (tag,cls,text) => {
    const el = document.createElement(tag)
    if (cls) el.className = cls
    if (text !== undefined) el.textContent = text
    return el
  }
  const note = text => node('p','muted',text)
  const row = (...children) => {
    const el = node('div','cal-sub-row')
    el.append(...children)
    return el
  }
  function button(label,op,code,kind = 'secondary') {
    const el = node('button','button kw-btn-sm ' + kind,t(label))
    el.type = 'button'
    el.dataset.subAction = op
    if (code) el.dataset.subTerm = code
    el.onclick = () => request(op,code,el)
    return el
  }
  function current() {
    return owner && owner === window.__gpawayActiveAccount && modal.open && !modal.dataset.closing
  }
  // 操作区等待时会变成 inert，重建后原按钮也会离开 DOM。不要抢走用户已移走的焦点。
  function restoreFocus(target,previous) {
    if (!current() || !target?.isConnected) return false
    const active = document.activeElement
    if (active !== previous && active !== document.body && active !== modal && active !== target) return false
    if (active !== target) target.focus()
    return true
  }
  function nextControl(op,code) {
    if (['pause','resume','auto','remove'].includes(op)) {
      const control = Array.from(content.querySelectorAll('.cal-sub-term [data-sub-term]'))
        .find(el => el.dataset.subTerm === code && el.dataset.subAction !== 'remove')
      if (control) return control
      const removed = content.querySelector('.cal-sub-removed summary')
      if (removed) return removed
    }
    return content.querySelector('[data-sub-action="copy"], [data-sub-action="open"]') || modal.querySelector('.close')
  }
  function reset() {
    pending?.abort()
    owner = state = pending = undefined
    term = ''
    content.replaceChildren()
    message.replaceChildren()
    if (modal.open) modal.close()
  }

  function linkControls(path) {
    const field = node('input')
    field.type = 'text'
    field.id = 'cal-sub-url'
    field.autocomplete = 'off'
    field.readOnly = true
    field.spellcheck = false
    field.setAttribute('aria-label',t('url'))
    field.value = location.origin + path
    field.onclick = () => field.select()
    const copy = button('copy','copy',null,'primary')
    copy.onclick = async () => {
      if (!current() || !field.isConnected) return
      const previous = document.activeElement
      try {
        await navigator.clipboard.writeText(field.value)
        if (current() && field.isConnected) {
          copy.textContent = t('copied')
          restoreFocus(copy,previous)
          setTimeout(()=>{ if (copy.isConnected) copy.textContent = t('copy') },1800)
        }
      } catch {
        if (!restoreFocus(field,previous)) return
        field.select()
        message.textContent = t('manual')
      }
    }
    return row(field,copy)
  }

  function render() {
    $('cal-sub-title').textContent = t('title')
    modal.querySelector('.close').ariaLabel = t('close')
    content.replaceChildren()
    if (!state) return
    const {terms,years,issuedTier,firstTerm,expired,validUntil,path} = state
    const selected = terms.find(item => item.code === term)
    const label = selected?.label || term
    const date = validUntil && new Intl.DateTimeFormat(lang() || 'zh', {
      dateStyle:'medium', timeZone:firstTerm?.endsWith('W')?'Asia/Shanghai':'America/New_York'
    }).format(Date.parse(validUntil)-1)
    const active = issuedTier && !expired
    const canExtend = active && (issuedTier === 'free' && years || issuedTier === 'plus' && years===4)
    const area = node('section','cal-sub-group')
    if (active) {
      const scope = issuedTier === 'free' ? terms.find(item=>item.code===firstTerm)?.label || firstTerm : issuedTier==='pro'?'Pro':'Plus'
      area.append(node('strong','',scope + ' · ' + t('period',date)))
    }
    if (path) {
      area.append(linkControls(path), note(t('refresh')), note(t('privacy')))
      const controls = row(button('rotate','rotate'),button('revoke','revoke',null,'danger-soft'))
      area.append(controls)
    } else {
      if (expired) area.append(node('strong','',t('expired')))
      if (active) area.append(note(t('revoked') + t('reinstated')))
      if ((active || selected) && (!expired || years)) {
        if (!active) area.append(node('strong','',label),note(years?t('paid',years):t('free')))
        if (!active && !years && selected.past) area.append(note(t('invalid_term')))
        else area.append(note(t('privacy')),button(active?'reissue':expired?'renew':'open','open',active?firstTerm:term,'primary'))
      } else if (!selected) area.append(note(t('empty')))
    }
    if (canExtend && selected) area.append(row(note(t('paid',years)),button('extend','extend',term)))
    content.append(area)
    if (path) {
      const list = node('section','cal-sub-group')
      list.append(node('strong','',t('terms')))
      const removed = terms.filter(item => item.allowed && item.removed)
      const visible = terms.filter(item => !item.removed && (item.allowed || item.code === term))
      if (!visible.some(item => item.allowed)) list.append(note(t(removed.length?'noTerms':'emptyFeed')))
      for (const item of visible) {
        const caption = node('div')
        const status = !item.allowed ? 'locked' : item.enabled ? 'active' : item.past && !item.manual ? 'past' : 'paused'
        caption.append(node('span','',item.label),note(t(status)))
        const line = row(caption)
        if (item.allowed) {
          const op = item.enabled?'pause':item.past?'resume':'auto'
          const control = button(item.enabled?'pause':'resume',op,item.code)
          control.setAttribute('aria-label',control.textContent+' '+item.label)
          const remove = button('remove','remove',item.code,'danger-soft')
          remove.setAttribute('aria-label',t('remove')+' '+item.label)
          const controls = row(control,remove)
          line.classList.add('cal-sub-term')
          line.append(controls)
        }
        list.append(line)
      }
      if (removed.length) {
        const hidden = node('details','cal-sub-removed')
        hidden.append(node('summary','',t('removed',removed.length)))
        for (const item of removed) {
          const add = button('addBack',item.past?'resume':'auto',item.code)
          add.setAttribute('aria-label',t('addBack')+' '+item.label)
          hidden.append(row(node('span','',item.label),add))
        }
        list.append(hidden)
      }
      content.append(list)
    }
  }

  async function request(op,code,trigger,origin = {op,code}) {
    if (!current() || pending) return
    const previous = document.activeElement
    if (['revoke','rotate','extend','remove'].includes(op) &&
        !window.confirm(t(op+'Question',state?.terms.find(t=>t.code===code)?.label||code))) {
      restoreFocus(trigger,previous)
      return
    }
    let target
    const controller = pending = new AbortController()
    const live = () => current() && pending === controller
    const sync = ['open','extend'].includes(op)
    const requestBody = {op,term:code,id:state?.id}
    content.inert = true
    content.setAttribute('aria-busy','true')
    message.textContent = t(sync || op==='list'?'sync':'busy')
    try {
      const token = await window.__gpawayGetAccessToken?.()
      if (!live()) return
      if (!token || !owner.keyId?.startsWith('cloud-')) throw Error('account_required')
      let synced = true
      if (sync || op==='list') {
        if (window.GPAwayCalendarPlanner?.waitForSync) {
          await window.GPAwayCalendarPlanner.waitForSync(owner)
          if (!live()) return
        }
        const status = await window.__gpawayCloud?.flushNow?.().catch(()=>null)
        if (!live()) return
        synced = status?.synced && Number.isSafeInteger(status.revision)
        if (sync && !synced) throw Error(status?.error==='conflict'?'conflict':'no_state')
        if (sync) requestBody.revision = status.revision
      }
      const timeout = setTimeout(()=>controller.abort(),18000)
      let result
      try {
        const response = await fetch('/api/calendar',{
          method:'POST',cache:'no-store',redirect:'error',signal:controller.signal,
          headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'X-GPAway-Account':owner.keyId.slice(6)},
          body:JSON.stringify(requestBody)
        })
        result = await response.json()
        if (!response.ok || !result.ok) throw Error(result.error || 'unavailable')
      } finally { clearTimeout(timeout) }
      if (!live()) return
      if (!Array.isArray(result.terms) || (result.path && !/^\/api\/calendar\/feed\?key=[0-9a-f-]{36}\.[\w-]{43}$/.test(result.path))) throw Error('unavailable')
      const labels = window.GPAwayCalendarPlanner?.termDisplayLabels?.(result.terms.map(item => [item.code,item.label]))
      state = labels ? {...result,terms:result.terms.map(item => ({...item,label:labels.get(item.code)}))} : result
      render()
      message.textContent = synced?'':t('no_state')
      if (trigger) target = nextControl(origin.op,origin.code)
    } catch (error) {
      if (!live()) return
      const key = Object.hasOwn(words,error.message)?error.message:'unavailable'
      if (['conflict','account_required','expired'].includes(key)) { state = null; render() }
      target = button('retry','list')
      target.onclick = () => request('list',undefined,target,origin)
      message.replaceChildren(document.createTextNode(t(key)+' '),target)
    } finally {
      if (pending === controller) {
        pending = undefined
        content.inert = false
        content.removeAttribute('aria-busy')
        if (!current()) reset()
        else restoreFocus(target,previous)
      }
    }
  }
  function open(selectedTerm) {
    reset()
    owner = window.__gpawayActiveAccount
    term = window.GPAwayTermPlanner.canonicalTerm(selectedTerm)
    render()
    window.__gpawayOpenDialog(modal)
    request('list')
  }
  modal.addEventListener('close',()=>{if(!modal.open)reset()})
  window.addEventListener('gpaway:langchange',()=>{if(current())render()})
  window.GPAwayCalendarSubscription = { open, reset }
})()
