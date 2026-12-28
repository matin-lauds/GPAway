;(function () {
  'use strict'
  const $ = id => document.getElementById(id)
  const account = () => window.__gpawayActiveAccount?.keyId
  const lang = () => window.GPAwayI18n?.getLang?.() || document.documentElement.dataset.lang || 'zh'
  const t = (cn,tc,en) => lang()==='en' ? en : lang()==='zh-Hant' ? tc : cn
  const sections = {
    guide: () => t('课程导览','課程導覽','Course guide'),
    minor: () => t('辅修要求','輔修要求','Minor requirements'),
    plan: () => t('计划课程','計畫課程','Planned courses')
  }
  const feedbackLabel = () => t('问题反馈','問題回饋','Report an issue')
  const trigger = $('course-report-open')
  const shell = $('app-shell')
  let current, refreshing, nextCheck=0, previous='[]'
  const patches=new Map()

  async function request(owner,action,body) {
    if (!owner?.startsWith('cloud-') || account()!==owner) throw Error('account')
    const token=await window.__gpawayGetAccessToken()
    if (!token || account()!==owner) throw Error('account')
    const response=await fetch('/api/account-status?action='+action,{
      method:body?'POST':'GET',cache:'no-store',
      headers:{Authorization:'Bearer '+token,'X-GPAway-Account':owner.slice(6),...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)
    })
    if (!response.ok) throw Error(String(response.status))
    const result=await response.json()
    if (account()!==owner) throw Error('account')
    return result
  }

  // Fetch only when the courses screen is in use. A slow network never blocks opening a page.
  async function refresh() {
    const owner=account()
    if (!owner?.startsWith('cloud-') || refreshing || Date.now()<nextCheck) return
    refreshing=true
    try {
      const all=[]
      for (;;) {
        const part=await request(owner,'course-corrections&offset='+all.length)
        if (!Array.isArray(part.items) || (part.more && !part.items.length)) throw Error()
        all.push(...part.items)
        if (!part.more) break
      }
      if (account()!==owner) return
      nextCheck=Date.now()+45000
      const serial=JSON.stringify(all)
      if (serial===previous) return
      previous=serial
      patches.clear()
      for (const {target,fields} of all) patches.set(target,fields)
      window.dispatchEvent(new Event('gpaway:catalog-updated'))
    } catch { nextCheck=Date.now()+10000 }
    finally { refreshing=false }
  }

  function section(section,context) {
    current=section ? {section,context} : null
    trigger.hidden=!current
    trigger.setAttribute('aria-label',feedbackLabel())
    trigger.title=feedbackLabel()
    trigger.querySelector('span').textContent=t('反馈','回饋','Feedback')
    refresh()
  }
  function rewardText(info) {
    const tier=info.tier==='pro'?'Pro':'Plus'
    const used=info.used
    if (!Number.isInteger(used) || used<0 || used>7 || !['free','plus','pro'].includes(info.tier)) throw Error()
    if (used===7) return t(
      '本月已获 7 次奖励，达到上限。仍可提交反馈，本月再通过审核不再发奖。',
      '本月已獲 7 次獎勵，達到上限。仍可提交回饋，本月再通過審核不再發獎。',
      'You have received all 7 rewards this month. You can still report issues. Further approvals this month earn no reward.')
    return t(
      '审核通过可获 1 天 '+tier+'，以通过时的会员等级为准。每个账号每个自然月最多 7 次（北京时间），本月已获 '+used+' 次。',
      '審核通過可獲 1 天 '+tier+'，以通過時的會員等級為準。每個帳號每個自然月最多 7 次（北京時間），本月已獲 '+used+' 次。',
      'Earn 1 day of '+tier+' for an approved report. Your plan at approval determines the reward. This month you have received '+used+' of 7 rewards per account (Beijing time).')
  }

  function open({section,context,code=''}) {
    const owner=account()
    if (!owner?.startsWith('cloud-') || !sections[section] || $('course-report-dialog')) return
    const dialog=document.createElement('dialog')
    dialog.id='course-report-dialog'
    dialog.setAttribute('aria-labelledby','course-report-heading')
    dialog.setAttribute('translate','no')
    dialog.setAttribute('data-i18n-skip','')
    const node=(parent,tag,text,cls)=>{
      const el=document.createElement(tag)
      if (text) el.textContent=text
      if (cls) el.className=cls
      parent.append(el)
      return el
    }
    const form=node(dialog,'form')
    const header=node(form,'header','','dialog-head')
    const titles=node(header,'div')
    node(titles,'span',sections[section](),'kicker')
    node(titles,'h2',feedbackLabel()).id='course-report-heading'
    const close=node(header,'button','×','close')
    close.type='button'
    close.setAttribute('aria-label',t('关闭','關閉','Close'))
    const main=node(form,'div','','dialog-body')
    const location=String(context||sections[section]()).replace(/\s+/g,' ').trim().slice(0,180)
    node(main,'p',location,'cr-context')
    const codeWrap=node(main,'label',t('课程编号（选填）','課程編號（選填）','Course code (optional)'))
    const number=node(codeWrap,'input')
    number.value=code.slice(0,64)
    number.autocomplete='off'
    number.placeholder=t('例如 ACCT 2200','例如 ACCT 2200','e.g. ACCT 2200')
    number.maxLength=64
    const content=node(main,'label',t('哪里需要更正？','哪裡需要更正？','What needs correcting?'))
    const message=node(content,'textarea')
    message.required=true
    message.minLength=5
    message.maxLength=1500
    message.rows=4
    message.placeholder=t('请说明目前的内容、建议改法和参考依据。请勿填写个人信息。','請說明目前的內容、建議改法和參考依據。請勿填寫個人資訊。','Describe the issue, suggested correction and source. Omit personal information.')
    const count=node(main,'small','0 / 1500','cr-count')
    message.oninput=()=>{ count.textContent=message.value.length+' / 1500' }
    const reward=node(main,'p',t('正在读取本月奖励…','正在讀取本月獎勵…','Checking rewards…'),'cr-reward')
    reward.setAttribute('aria-live','polite')
    const footer=node(form,'div','','dialog-actions')
    const notice=node(footer,'span',null,'cr-notice')
    notice.setAttribute('role','status')
    const sendText=t('提交反馈','提交回饋','Submit report')
    const submit=node(footer,'button',sendText,'button primary')
    submit.type='submit'
    const dismiss=()=>window.__gpawayCloseDialog(dialog)
    close.onclick=dismiss
    dialog.oncancel=e=>{e.preventDefault();dismiss()}
    const watch=new MutationObserver(()=>{
      if (shell.hidden || account()!==owner) dialog.close()
    })
    // The software keyboard can shrink the visual viewport after the input has already focused.
    function keepFieldVisible() {
      const field=document.activeElement
      if (field!==number && field!==message) return
      const area=main.getBoundingClientRect(), box=field.getBoundingClientRect()
      if (box.bottom>area.bottom-6) main.scrollTop+=box.bottom-area.bottom+6
      else if (box.top<area.top+6) main.scrollTop-=area.top-box.top+6
    }
    const sizes=new ResizeObserver(keepFieldVisible)
    sizes.observe(main)
    main.addEventListener('focusin',keepFieldVisible)
    dialog.onclose=()=>{watch.disconnect();sizes.disconnect();dialog.remove()}
    shell.append(dialog)
    watch.observe(shell,{attributes:true,attributeFilter:['hidden']})
    window.__gpawayOpenDialog(dialog)
    request(owner,'course-feedback').then(info=>{reward.textContent=rewardText(info)}).catch(()=>{
      reward.textContent=t('按通过审核时的会员等级发奖，每个账号每月最多 7 次。','按通過審核時的會員等級發獎，每個帳號每月最多 7 次。','Rewards depend on your plan at approval, up to 7 per account each month.')
    })
    form.onsubmit=async e=>{
      e.preventDefault()
      if (submit.disabled) return
      if (Array.from(message.value.trim()).length<5) {
        notice.textContent=t('请填写至少 5 个字','請填寫至少 5 個字','Enter at least 5 characters.')
        message.focus()
        return
      }
      submit.disabled=true
      submit.textContent=t('提交中…','提交中…','Sending…')
      notice.textContent=''
      try {
        const result=await request(owner,'course-feedback',{
          section,context:location,code:number.value.trim(),message:message.value.trim(),language:lang()
        })
        if (!result.ok) throw Error()
        main.replaceChildren()
        node(main,'p',result.duplicate?t('这条反馈已提交，无需重复提交。','這條回饋已提交，無需重複提交。','This report has already been submitted.'):
          t('反馈已提交，感谢你帮助核对课程信息。奖励到账后，我们会通过邮件通知你。','回饋已提交，感謝你協助核對課程資訊。獎勵入帳後，我們會透過郵件通知你。','Thank you for helping us check course information. We will email you if you earn a reward.'),'cr-confirm').setAttribute('role','status')
        const done=node(footer,'button',t('完成','完成','Done'),'button primary')
        done.type='button'
        done.onclick=dismiss
        submit.remove()
        done.focus({preventScroll:true})
      } catch (error) {
        notice.textContent=error.message==='429' ? t('提交较频繁，请稍后再试。','提交較頻繁，請稍後再試。','Please wait before submitting again.') :
          t('提交失败，请稍后重试。','提交失敗，請稍後重試。','Unable to submit. Please try again.')
        submit.disabled=false
        submit.textContent=sendText
      }
    }
  }
  trigger.addEventListener('click',()=>{ if (current) open(current) })
  window.addEventListener('gpaway:langchange',()=>{if(current) section(current.section,current.context)})
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden && !$('courses-page')?.hidden && !shell.hidden && current) refresh()
  })
  window.GPAwayReports={section,open,refresh,patches,feedbackLabel}
})()
