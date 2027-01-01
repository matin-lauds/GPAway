(() => {
  'use strict'
  const $=id=>document.getElementById(id)
  const {showToast,confirmDialog}=window.GPAwayAdminUI
  const sections={guide:'课程导览',minor:'辅修要求',plan:'计划课程'}
  const mail={none:'',sent:'奖励邮件已发送',failed:'邮件发送失败',pending:'邮件待确认',unknown:'邮件结果待核对'}
  const time=value=>new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})
  const date=value=>time(value).replace(/:\d\d$/,'')
  const note=(area,text)=>{ $(area+'-status').textContent=text }
  function add(parent,tag,text,cls) {
    const el=document.createElement(tag)
    if (text!=null) el.textContent=text
    if (cls) el.className=cls
    parent.append(el)
    return el
  }
  function button(parent,title,click,cls='') {
    const el=add(parent,'button',title,'ad-btn ad-btn-sm '+cls)
    el.type='button'
    el.onclick=click
    return el
  }
  async function api(action,params={},body) {
    const url='/api/admin?'+new URLSearchParams({action,...params})
    const response=await fetch(url,{
      method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',
      headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined
    })
    const data=await response.json().catch(()=>({}))
    if (!response.ok) throw Error(data.error || '请求失败，请刷新重试')
    return data
  }
  function pages(prefix,offset,size,more,move) {
    const box=$(prefix+'-pages')
    box.replaceChildren()
    if (!more && !offset) return
    button(box,'上一页',()=>move(offset-size)).disabled=offset===0
    add(box,'span','第 '+(1+offset/size)+' 页')
    button(box,'下一页',()=>move(offset+size)).disabled=!more
  }

  let status='pending',start=0,listSeq=0
  function outcome(row) {
    if (row.status==='rejected') return '未通过'
    if (!row.reward_slot) return '已通过 · 本月已达 7 次，未发奖'
    return '已发 1 天 '+(row.reward_tier==='pro'?'Pro':'Plus')+' · 当月第 '+row.reward_slot+' 次 · '+mail[row.mail_status]
  }
  async function decide(row,decision,noteField,actions) {
    const approve=decision==='approved'
    const ok=await confirmDialog(approve?'通过这条反馈？':'不采纳这条反馈？',approve?
      '通过后系统将按当时的会员等级和月度上限发奖并通知用户。课程资料需要另外保存。':'此操作不会发放会员奖励。',approve?'确认通过':'确认不采纳',!approve)
    if (!ok || !actions.isConnected) return
    const buttons=actions.querySelectorAll('button')
    for (const b of buttons) b.disabled=true
    try {
      const result=await api('course-feedback-review',{}, {id:row.id,decision,note:noteField.value})
      showToast(outcome(result),result.mail_status==='failed')
      await loadFeedback()
    } catch (error) {
      showToast(error.message,true)
      for (const b of buttons) b.disabled=false
    }
  }
  async function retryMail(row,btn) {
    btn.disabled=true
    try {
      const result=await api('course-feedback-mail',{}, {id:row.id})
      showToast(mail[result.mail_status]||'未发现奖励记录',result.mail_status!=='sent')
      await loadFeedback()
    } catch (error) { showToast(error.message,true) }
    finally { btn.disabled=false }
  }
  function report(row) {
    const card=add($('cf-items'),'article',null,'ad-card cf-entry')
    const top=add(card,'div',null,'cf-meta')
    add(top,'strong',[sections[row.section],row.course_code].filter(Boolean).join(' · '))
    add(top,'span',window.GPAwayFormatUserId(row.user_id)+' · '+date(row.submitted_at))
    add(card,'p',row.context,'ca-hint').setAttribute('data-i18n-skip','')
    add(card,'p',row.message,'cf-message').setAttribute('data-i18n-skip','')
    let review
    if (row.status==='pending') {
      review=add(card,'textarea')
      review.rows=2
      review.maxLength=300
      review.placeholder='内部审核备注（选填）'
      review.setAttribute('aria-label','内部审核备注')
    } else {
      add(card,'p',outcome(row)+' · '+date(row.reviewed_at),row.mail_status==='failed'?'ca-error':'ca-hint')
      if (row.review_note) {
        const note=add(card,'p',null,'cf-message')
        add(note,'span','审核备注')
        add(note,'span',' · '+row.review_note).setAttribute('data-i18n-skip','')
      }
    }
    const actions=add(card,'div',null,'ca-buttons')
    button(actions,'编辑相关资料',async()=>{
      if (!await discard()) return
      resetSelection()
      $('cc-section').value=row.section
      $('cc-query').value=row.course_code || (row.section==='minor'||row.section==='plan' ? row.context.split(' · ').at(-1) : '')
      $('cc-changed').checked=false
      window.GPAwayAdminSwitchTab('course-editor')
    })
    if (row.status==='pending') {
      button(actions,'不采纳',()=>decide(row,'rejected',review,actions))
      button(actions,'通过',()=>decide(row,'approved',review,actions),'ad-btn-primary')
    } else if (['pending','failed','unknown'].includes(row.mail_status)) {
      const btn=button(actions,row.mail_status==='failed'?'重发奖励邮件':'核对邮件状态',()=>retryMail(row,btn))
    }
  }
  async function loadFeedback(offset=start) {
    const seq=++listSeq
    start=offset
    note('cf','正在读取反馈…')
    $('cf-pages').replaceChildren()
    $('cf-items').replaceChildren()
    try {
      const {items,more}=await api('course-feedback-list',{status,offset})
      if (seq!==listSeq) return
      if (!items.length && offset) return loadFeedback(offset-15)
      note('cf',items.length?'':'这一栏暂时没有反馈。')
      items.forEach(report)
      pages('cf',offset,15,more,loadFeedback)
    } catch (error) { if (seq===listSeq) note('cf',error.message) }
  }
  $('cf-reload').onclick=()=>loadFeedback()
  for (const filter of $('cf-filter').children) filter.onclick=()=>{
    status=filter.dataset.review
    for (const b of $('cf-filter').children) {
      b.classList.toggle('is-active',b===filter)
      b.setAttribute('aria-pressed',String(b===filter))
    }
    loadFeedback(0)
  }

  const draft=$('cc-draft')
  let dirty=false, saving=false, selected='', detailSeq=0, searchSeq=0, from=0
  let appliedFilters
  async function discard() {
    if (saving) return false
    return !dirty || await confirmDialog('放弃未保存的修改？','当前编辑内容还没有发布。','放弃修改',true)
  }
  function resetSelection() {
    ++detailSeq
    dirty=false
    selected=''
    draft.replaceChildren()
    add(draft,'p','选择左侧资料查看详情和修改记录。','ca-hint')
  }
  async function find(offset=0) {
    const seq=++searchSeq
    from=offset
    const section=$('cc-section').value
    const q=$('cc-query').value.trim()
    const changed=$('cc-changed').checked?'1':'0'
    appliedFilters={section,changed}
    const list=$('cc-items')
    list.replaceChildren()
    $('cc-pages').replaceChildren()
    note('cc','正在检索…')
    try {
      const {items,total}=await api('course-catalog',{section,q,offset,changed})
      if (seq!==searchSeq) return
      if (!items.length && offset) return find(Math.max(0,offset-20))
      note('cc',total?'共 '+total+' 条资料':'没有匹配的资料，试试其他关键词。')
      for (const item of items) {
        const b=add(list,'button',null,'cc-hit')
        b.type='button'
        b.setAttribute('aria-pressed',String(selected===item.target))
        b.dataset.target=item.target
        add(b,'strong',[item.code,item.name].filter(Boolean).join(' · '))
        const context=add(b,'span')
        add(context,'span',item.context).setAttribute('data-i18n-skip','')
        if (item.changed) context.append(' · 已修改')
        b.onclick=async()=>{ if (await discard()) select(item.target,true) }
      }
      pages('cc',offset,20,total>offset+20,find)
    } catch (error) { if (seq===searchSeq) note('cc',error.message) }
  }
  async function select(target,focus=false) {
    const seq=++detailSeq
    dirty=false
    selected=target
    draft.textContent='正在读取资料…'
    for (const b of $('cc-items').children) b.setAttribute('aria-pressed',String(b.dataset.target===target))
    try {
      const item=await api('course-catalog',{target})
      if (seq!==detailSeq) return
      drawForm(item)
      if (focus) {
        draft.focus({preventScroll:true})
        if (draft.getBoundingClientRect().top<0 || draft.getBoundingClientRect().top>innerHeight*.6)
          draft.scrollIntoView({block:'start'})
      }
    } catch (error) { if (seq===detailSeq) draft.textContent=error.message }
  }

  function drawForm(item) {
    const {target,revision,base,fields,controls}=item
    draft.replaceChildren()
    add(draft,'h2',item.name||base.code,'cc-heading')
    const context=add(draft,'p',null,'ca-hint')
    add(context,'span',item.context).setAttribute('data-i18n-skip','')
    context.append(' · '+(revision?'版本 '+revision+' · '+date(item.updated):'原始资料'))
    const form=add(draft,'form',null,'cc-form')
    form.autocomplete='off'
    const inputs=new Map()
    for (const control of controls) {
      const {key,label,numeric,max,required}=control
      const wrap=add(form,'label')
      add(wrap,'span',label)
      const f=add(wrap,!numeric && max>260?'textarea':'input')
      f.name=key
      f.required=required
      if (numeric) {
        f.type='number'
        f.min='0'
        f.max=String(max)
        f.step='0.01'
      } else {
        f.maxLength=max
        if (f.tagName==='TEXTAREA') f.rows=3
      }
      if (key==='minimum') f.placeholder='例如 C 或 B+'
      f.value=(Object.hasOwn(fields,key)?fields[key]:base[key])??''
      if (Object.hasOwn(fields,key)) {
        const original=add(wrap,'small','原值','ca-hint')
        const value=add(original,'span',' · '+(base[key]||'空'))
        if (base[key]) value.setAttribute('data-i18n-skip','')
      }
      inputs.set(key,f)
    }
    form.oninput=()=>{dirty=true}
    const errorBox=add(form,'div',null,'ca-error')
    errorBox.setAttribute('role','alert')
    const actions=add(form,'div',null,'ca-buttons')
    const reload=button(actions,'重新载入',async()=>{ if (await discard()) select(target) })
    reload.title='载入最新资料，放弃本地修改'
    button(actions,'恢复原始资料',()=>fill({})).disabled=!Object.keys(fields).length
    const save=button(actions,'保存并发布',null,'ad-btn-primary')
    save.type='submit'
    function fill(patch) {
      for (const [key,input] of inputs) input.value=(Object.hasOwn(patch,key)?patch[key]:base[key])??''
      dirty=true
      errorBox.textContent='已载入草稿，确认无误后保存才会发布。'
    }
    form.onsubmit=async event=>{
      event.preventDefault()
      if (saving) return
      const patch={}
      for (const [key,input] of inputs) {
        const value=input.type==='number'?(input.value===''?null:input.valueAsNumber):input.value.trim()
        if (value!==base[key]) patch[key]=value
      }
      if (Object.keys(patch).length===Object.keys(fields).length && Object.keys(patch).every(k=>fields[k]===patch[k])) {
        errorBox.textContent='没有需要保存的修改。'
        return
      }
      const ok=await confirmDialog('确认发布修改？','将更新“'+(item.name||item.base.code)+'”的公开资料，并保留历史版本。','保存并发布',false)
      if (!ok || !form.isConnected) return
      saving=true
      for (const el of form.elements) el.disabled=true
      try {
        await api('course-catalog-save',{}, {target,revision,fields:patch})
        showToast('课程资料已保存')
        await Promise.all([select(target),find(from)])
      } catch (error) {
        errorBox.textContent=error.message
        for (const el of form.elements) el.disabled=false
      } finally { saving=false }
    }
    if (revision) {
      const history=add(draft,'details',null,'cc-history')
      add(history,'summary','修改记录')
      const list=add(history,'div')
      history.ontoggle=async()=>{
        if (!history.open || list.children.length) return
        list.textContent='正在读取…'
        try {
          const result=await api('course-catalog-history',{target})
          list.replaceChildren()
          for (const version of result.items) {
            const row=add(list,'div')
            add(row,'p','版本 '+version.revision+' · '+time(version.updated_at),'ca-hint')
            if (!Object.keys(version.fields).length) add(row,'p','恢复原始资料')
            for (const [k,value] of Object.entries(version.fields)) {
              const field=add(row,'p',controls.find(c=>c.key===k)?.label||k)
              const text=add(field,'span',' · '+(value??'空'))
              if (value!=null) text.setAttribute('data-i18n-skip','')
            }
            if (version.revision!==revision) button(row,'载入此版本',async()=>{
              if (await discard()) { fill(version.fields); form.scrollIntoView({block:'start'}) }
            })
          }
        } catch (error) { list.textContent=error.message }
      }
    }
  }
  async function search() {
    if (!await discard()) {
      if (appliedFilters) {
        $('cc-section').value=appliedFilters.section
        $('cc-changed').checked=appliedFilters.changed==='1'
      }
      return
    }
    resetSelection()
    await find()
  }
  $('cc-search').onsubmit=event=>{event.preventDefault();search()}
  $('cc-section').onchange=search
  $('cc-changed').onchange=search
  window.GPAwayAdminCoursesLoad=tab=>{
    if (tab==='feedback') loadFeedback()
    else {
      if (!dirty && !saving) resetSelection()
      find()
    }
  }
})()
