;(() => {
  'use strict'
  const $ = id => document.getElementById('mc-' + id)
  const panel = document.getElementById('panel-campaigns')
  const {showToast, confirmDialog} = window.GPAwayAdminUI
  const {limits, render, normalize, languages, localeNames} = window.GPAwayCampaignMail
  const form = $('compose')
  const kind = () => form.elements.kind.value
  const specific = () => form.elements.scope.value === 'selected'
  const typeName = value => value === 'service' ? '服务公告' : '产品动态'
  const stamp = value => new Date(value).toLocaleString('zh-CN', {hour12:false, timeZone:'Asia/Shanghai'}).replace(/:\d\d$/, '')
  const ref = ({id, revision}) => ({id, revision})
  const note = message => { $('status').textContent = message }
  const eligible = user => kind() === 'service' || user.subscribed
  const selected = new Map()
  let session = 0, busy = false, dirty = false, running = false, stopping = false
  let job, config, review, draftPick, page = 0, contactsRequest = 0, previewTimer, searchTimer
  let activeLang = 'zh', versions = {}

  function add(parent, tag, text, cls) {
    const el = document.createElement(tag)
    if (cls) el.className = cls
    if (text != null) el.textContent = text
    parent.append(el)
    return el
  }
  function button(parent, text, fn, cls = '') {
    const el = add(parent, 'button', text, 'ad-btn ad-btn-sm ' + cls)
    el.type = 'button'
    el.onclick = fn
    return el
  }
  function pages(el, offset, size, more, move) {
    el.replaceChildren()
    if (!offset && !more) return
    button(el, '上一页', () => move(offset-size)).disabled = !offset
    add(el, 'span', '第 ' + (offset/size+1) + ' 页')
    button(el, '下一页', () => move(offset+size)).disabled = !more
  }
  async function api(action, body, params = {}) {
    const current = session
    const url = '/api/admin?' + new URLSearchParams({action:'campaign-' + action, ...params})
    const response = await fetch(url, {method:body ? 'POST' : 'GET', credentials:'same-origin', cache:'no-store',
      redirect:'error', signal:AbortSignal.timeout(body ? 120000 : 25000),
      ...(body ? {headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {})})
    const data = await response.json()
    if (session !== current) throw Error('管理会话已结束。')
    if (!response.ok) throw Error(data.error || '请求失败，请刷新重试。')
    return data
  }
  function controls() {
    $('fields').disabled = $('language').disabled = busy
    $('history').disabled = $('new').disabled = $('refresh').disabled = busy || stopping
    $('rows').inert = $('pages').inert = busy
    $('test').disabled = !config?.ready || !config.canTest
    $('review').disabled = !config?.ready || (specific() && !selected.size)
    $('reload').disabled = $('continue').disabled = busy || stopping
    $('stop').disabled = stopping || (busy && !running)
    $('send').disabled = busy || !review || (review.job.content.kind === 'service' && !$('service-only').checked)
  }
  async function run(fn) {
    if (busy) return
    const current = session
    busy = true
    controls()
    note('')
    try { await fn() }
    catch (error) {
      if (current === session) {
        const reason = error.name === 'Error' ? error.message : '暂时无法确认结果，请刷新邮件记录核对。'
        note(reason)
        showToast(reason, true)
      }
    } finally {
      if (current === session) { busy = false; controls() }
    }
  }
  function view(mode) {
    $('work').hidden = mode === 'history'
    $('list').hidden = $('refresh').hidden = mode !== 'history'
    $('history').hidden = mode === 'history'
    $('new').hidden = mode === 'editor'
    $('compose').hidden = mode !== 'editor'
    $('result').hidden = mode !== 'result'
    if (!config?.ready) note('阿里云邮件推送暂不可用，仍可编辑和保存草稿。')
  }
  for (const [name, limit] of Object.entries(limits)) $(name).maxLength = limit
  const fieldsOf = source => Object.fromEntries(Object.keys(limits).map(name => [name, source?.[name] || '']))
  const fieldsFromForm = () => Object.fromEntries(Object.keys(limits).map(name => [name, $(name).value || '']))
  function cacheVersion() { versions[activeLang] = fieldsFromForm() }
  function loadVersion(lang) {
    activeLang = languages.includes(lang) ? lang : 'zh'
    $('language').value = activeLang
    const fields = fieldsOf(versions[activeLang])
    for (const name of Object.keys(limits)) $(name).value = fields[name]
    $('link').open = !!(fields.url || fields.button)
  }
  function restoreVersions(content,lang='zh') {
    versions = {zh:fieldsOf(content)}
    for (const other of ['zh-Hant','en']) versions[other] = fieldsOf(content?.translations?.[other])
    loadVersion(lang)
  }
  $('language').onchange = event => {
    cacheVersion()
    loadVersion(event.target.value)
    preview()
  }
  function input() {
    cacheVersion()
    return {kind:kind(), ...(kind()==='updates' ? {classification:$('classification').value} : {}),
      ...fieldsOf(versions.zh), translations:Object.fromEntries(['zh-Hant','en'].map(lang=>[lang,fieldsOf(versions[lang])]))}
  }
  function preview() {
    clearTimeout(previewTimer)
    const value = input()
    const current = fieldsFromForm()
    let sample
    try { sample = render(value, {preview:true,lang:activeLang}) }
    catch {
      const withoutUrl={...value,url:'',translations:Object.fromEntries(
        Object.entries(value.translations).map(([lang,fields])=>[lang,{...fields,url:''}]))}
      try { sample = render(withoutUrl, {preview:true,lang:activeLang}) } catch { return }
    }
    $('length').textContent = current.body.length + ' / ' + limits.body
    const incomplete = !current.subject.trim() || !current.body.trim() || !!current.button.trim()!==!!current.url.trim()
    const empty = !Object.values(current).some(text=>text.trim())
    $('version-note').textContent = activeLang==='zh'
      ? '简体中文为必填版本。未编辑的选填语言将使用简体中文邮件。'
      : (empty ? localeNames[activeLang]+'尚未编辑，发送时将使用完整简体中文版本。'
        : incomplete || sample.language!==activeLang ? localeNames[activeLang]+'尚未填写完整，将使用简体中文整版；补齐主题、正文与成对按钮后才发送对应语言。链接格式错误仍需修正。'
          : '已填写 '+localeNames[activeLang]+'，对应语言的收件人将收到此版本。')
    $('preview-language').textContent = sample.language===activeLang
      ? '当前显示 '+localeNames[sample.language]
      : localeNames[activeLang]+'未完成，当前显示简体中文回退版本'
    $('preview-subject').textContent = sample.subject
    $('preview-summary').textContent = sample.summary
    $('paper').srcdoc = sample.html.replace('</head>', '<style>a{pointer-events:none}</style></head>')
  }
  function markDirty() {
    dirty = true
    $('saved').textContent = '尚未保存'
    clearTimeout(previewTimer)
    previewTimer = setTimeout(preview, 200)
  }
  function recipients() {
    const all = config?.counts[kind()] ?? 0
    $('all').textContent = '全部用户 · ' + all
    $('picked').textContent = '指定用户' + (specific() ? ' · ' + selected.size : '')
    $('classification-row').hidden = kind() !== 'updates'
    $('rule').textContent = kind() === 'updates'
      ? ($('classification').value === 'notice' ? '仅发送给已订阅用户；非商业功能更新不添加广告标识。'
        : '仅发送给已订阅用户；商业推广主题自动添加【广告】。')
      : '仅用于必要的服务通知，收件人可包含未订阅用户。'
    $('specific').hidden = !specific()
    $('chips').replaceChildren()
    for (const person of selected.values()) {
      const chip = button($('chips'), person.email + '  ×', () => {
        selected.delete(person.id)
        markDirty()
        recipients()
      })
      chip.setAttribute('aria-label', '移除 ' + person.email)
    }
    controls()
  }
  function open(data) {
    const item = data?.job
    job = item || {id:crypto.randomUUID(), revision:0}
    dirty = false
    selected.clear()
    form.reset()
    const content = item?.content || {kind:'updates'}
    form.elements.kind.value = content.kind
    $('classification').value = content.classification === 'notice' ? 'notice' : 'advertising'
    form.elements.scope.value = item?.selected_only ? 'selected' : 'all'
    restoreVersions(content)
    $('saved').textContent = item?.started_at ? stamp(item.started_at) : item ? '草稿已保存' : ''
    preview()
    if (item?.started_at) {
      view('result')
      report(item)
    } else {
      view('editor')
      for (const member of data?.members || []) if (eligible(member)) selected.set(member.id, member)
      if (item?.selected_only && selected.size !== item.selected_ids.length) note('已移除不符合接收条件的用户，请重新核对收件人。')
      recipients()
    }
  }
  form.onsubmit = event => event.preventDefault()
  form.oninput = markDirty
  form.onchange = event => {
    if (event.target.name === 'classification') { markDirty(); recipients(); return }
    if (!['kind','scope'].includes(event.target.name)) return
    for (const [id, member] of selected) if (!eligible(member)) selected.delete(id)
    recipients()
    if (event.target.name === 'scope' && specific() && !selected.size) choose()
  }

  function updatePick() {
    $('chosen').textContent = '已选 ' + draftPick.size + ' 人'
    for (const box of $('contacts').querySelectorAll('input')) {
      box.disabled = box.dataset.ineligible === 'true' || (!box.checked && draftPick.size >= 200)
    }
    if (draftPick.size >= 200) $('chosen').textContent += '（已达上限）'
  }
  async function contacts(offset) {
    const seq = ++contactsRequest
    const list = $('contacts')
    list.textContent = '正在查找用户…'
    $('contact-pages').replaceChildren()
    try {
      const result = await api('contacts', {query:$('query').value.trim(), offset})
      if (seq !== contactsRequest || !$('picker').open) return
      list.replaceChildren()
      if (!result.items.length) add(list, 'p', '未找到匹配的用户。', 'mc-note')
      for (const user of result.items) {
        const row = add(list, 'label', null, 'mc-contact')
        const check = add(row, 'input')
        check.type = 'checkbox'
        check.value = user.id
        check.dataset.ineligible = String(!eligible(user))
        if (!eligible(user)) draftPick.delete(user.id)
        check.checked = draftPick.has(user.id)
        check.onchange = () => {
          if (check.checked) draftPick.set(user.id, user)
          else draftPick.delete(user.id)
          updatePick()
        }
        const details = add(row, 'span')
        add(details, 'b', user.name || user.email)
        add(details, 'small', user.email)
        add(row, 'small', user.subscribed ? '已订阅' : '未订阅')
      }
      list.scrollTop = 0
      updatePick()
      pages($('contact-pages'), offset, 20, result.more, contacts)
    } catch {
      if (seq !== contactsRequest) return
      list.replaceChildren()
      button(list, '加载失败，重新加载', () => contacts(offset))
    }
  }
  function choose() {
    draftPick = new Map(selected)
    $('query').value = ''
    $('picker').showModal()
    updatePick()
    void contacts(0)
  }
  $('choose').onclick = choose
  $('query').oninput = () => {
    clearTimeout(searchTimer)
    contactsRequest++
    $('contacts').textContent = '正在查找用户…'
    $('contact-pages').replaceChildren()
    searchTimer = setTimeout(() => contacts(0), 260)
  }
  $('cancel').onclick = () => $('picker').close()
  $('picker').onclose = () => {
    contactsRequest++
    clearTimeout(searchTimer)
    $('contacts').replaceChildren()
    $('contact-pages').replaceChildren()
    $('query').value = ''
    draftPick = null
  }
  $('apply').onclick = () => {
    selected.clear()
    for (const [id, user] of draftPick) selected.set(id, user)
    $('picker').close()
    markDirty()
    recipients()
  }

  async function save(final) {
    const content = normalize(input(), !final)
    const selection = specific() ? [...selected.keys()] : null
    const data = await api('save', {...ref(job), content, selection})
    if (data.job.started_at || data.job.revision !== job.revision+1 || data.job.selected_only !== (selection !== null)) {
      throw Error('草稿已变更，请重新打开邮件记录。')
    }
    job = data.job
    restoreVersions(job.content,activeLang)
    dirty = false
    if (selection === null) config.counts[content.kind] = data.audience.count
    $('saved').textContent = '草稿已保存'
    recipients()
    preview()
    return data
  }
  $('save').onclick = () => run(async () => {
    await save(false)
    showToast('已保存草稿')
  })
  $('test').onclick = () => run(async () => {
    const sample=render(normalize(input()),{preview:true,lang:activeLang})
    if (!await confirmDialog('发送测试邮件', '仅发送一封'+localeNames[sample.language]+'预览至管理员验证邮箱，不会发送给所选用户。', '发送测试', false)) return
    await save(true)
    await api('test', {...ref(job),lang:activeLang})
    showToast('阿里云已受理，请查看管理员验证邮箱。')
  })
  $('review').onclick = () => run(async () => {
    const data = await save(true)
    const {job:item, members, audience} = data
    const service = item.content.kind === 'service'
    if (!audience.count) throw Error('当前没有符合条件的收件人。')
    if (item.selected_only && (members.length !== selected.size || audience.count !== selected.size ||
      members.some(user => !selected.has(user.id) || selected.get(user.id).email !== user.email))) {
      throw Error('收件人信息已变更，请重新选择。')
    }
    if (panel.hidden) return
    const box = $('recap')
    box.replaceChildren()
    add(box, 'b', render(item.content, {preview:true}).subject)
    for (const lang of languages) {
      const sample=render(item.content,{preview:true,lang})
      const row=add(box,'p',localeNames[lang]+'：'+(sample.language===lang ? sample.subject : '未填写完整，将使用简体中文版本'), 'mc-note')
      if (sample.language===lang) row.setAttribute('data-i18n-skip','')
    }
    if (!service) add(box, 'p', item.content.classification === 'notice'
      ? '产品更新（非商业广告）：仅可发送客观的功能更新，不得包含商业推广。'
      : '商业推广（广告）', 'mc-note')
    add(box, 'p', typeName(item.content.kind) + ' · ' +
      (item.selected_only ? '指定用户' : service ? '全部符合条件的用户' : '全部已订阅用户') + ' · ' + audience.count + ' 人')
    if (item.selected_only) {
      const names = add(box, 'ul')
      for (const person of members) add(names, 'li', person.email)
    }
    add(box, 'p', '将通过 no-reply@gpaway.cn 逐一发送。已提交的邮件无法撤回，请保持本页打开至发送完成。', 'mc-note')
    $('service-only').checked = false
    $('attest').hidden = !service
    $('send').textContent = '确认发送给 ' + audience.count + ' 人'
    review = data
    $('confirm').showModal()
  })
  $('back').onclick = () => $('confirm').close()
  $('service-only').onchange = controls
  $('confirm').onclose = () => { review = null; $('recap').replaceChildren() }
  $('send').onclick = () => {
    if (!review || busy || $('send').disabled) return
    const {job:item, audience} = review
    const body = {...ref(item), kind:item.content.kind, selectedOnly:item.selected_only,
      count:audience.count, fingerprint:audience.fingerprint, confirm:true, serviceOnly:$('service-only').checked}
    $('confirm').close()
    void run(() => deliver(body))
  }

  function label(item) {
    if (!item.started_at) return '草稿'
    if (item.stopped_at) return '已停止'
    if (item.sending) return '发送中'
    if (item.pending) return '待继续'
    if (item.uncertain) return '待核对'
    if (item.rejected) return '有未受理邮件'
    return '已完成'
  }
  function report(item) {
    const box = $('report')
    box.replaceChildren()
    const active = running && (item.pending || !item.started_at) && !item.stopped_at
    const headline = active ? '正在发送' : label(item)
    add(box, 'h2', headline)
    if (item.started_at) add(box, 'p', '历史预览由已保存的邮件内容及当前模板生成，并非当时发送的邮件原件。', 'mc-note')
    add(box, 'p', typeName(item.content.kind) + ' · ' + (item.selected_only ? '指定用户' : '全部用户') + ' · ' + item.audience_size + ' 人')
    const progress = add(box, 'progress')
    progress.setAttribute('aria-label', '发送进度')
    progress.max = item.audience_size || 1
    if (item.started_at) progress.value = item.audience_size - item.pending - item.sending
    const counts = add(box, 'dl')
    for (const [key, name] of Object.entries({
      accepted:'阿里云已受理', sending:'发送中', pending:'等待发送', skipped:'已跳过', rejected:'未受理', uncertain:'待核对'
    })) {
      add(counts, 'dt', name)
      add(counts, 'dd', item[key] || 0)
    }
    add(box, 'p', '受理数量不代表实际送达。发送前撤回授权或已无法接收的用户会被跳过。', 'mc-note')
    if (item.uncertain || item.rejected) add(box, 'p', '请在阿里云核对投递记录。系统不会自动重发结果不明或未受理的邮件。', 'mc-alert')
    if (active) add(box, 'p', '请保持当前页面打开。中断后可在发送记录中继续。', 'mc-note')
    $('stop').hidden = !!item.stopped_at || (!active && !item.pending)
    $('continue').hidden = running || !item.started_at || !item.pending || !!item.stopped_at
    $('reload').hidden = running
    controls()
  }
  async function reload() {
    open(await api('detail', null, {id:job.id}))
  }
  async function deliver(start) {
    const current = session
    running = true
    view('result')
    $('saved').textContent = ''
    if (start) job = {...job, audience_size:start.count, pending:start.count}
    report(job)
    try {
      let result = start ? await api('start', start) : await api('continue', ref(job))
      while (result.job) {
        if (current !== session) return
        if (job.revision <= result.job.revision) job = result.job
        if (result.paused) note('连续多次发送异常，已暂停。请先检查阿里云配置或额度。')
        report(job)
        if (result.paused || !job.pending || job.stopped_at || stopping || panel.hidden) break
        const pending = job.pending
        result = await api('continue', ref(job))
        if (result.job.pending >= pending) {
          job = result.job
          note('进度暂未更新，请刷新邮件记录核对。')
          break
        }
      }
    } catch (error) {
      if (current !== session) return
      try { await reload() } catch {
        if (current === session) view('history')
      }
      throw error
    } finally {
      if (current === session) {
        running = false
        if (job?.started_at) report(job)
      }
    }
  }
  $('reload').onclick = () => run(reload)
  $('continue').onclick = () => run(async () => {
    if (await confirmDialog('继续发送', '将继续处理这封邮件剩余的 ' + job.pending + ' 位收件人。', '继续发送', false)) {
      await deliver()
    }
  })
  // The stop request must be able to interrupt a batch even while its fetch is still open.
  $('stop').onclick = async () => {
    if (stopping || !job) return
    const current = session
    const id = job.id
    stopping = true
    controls()
    try {
      if (!await confirmDialog('停止发送', '所有未提交的邮件都将跳过，停止后无法继续。', '停止发送')) return
      if (current !== session || job?.id !== id) return
      const item = job.started_at ? job : (await api('detail', null, {id})).job
      if (!item.started_at) throw Error('正在提交名单，请刷新后核实状态。')
      if (!item.pending) { job = item; report(job); return }
      const result = await api('stop', ref(item))
      job = result.job
      report(job)
      showToast('已停止后续发送')
    } catch (error) {
      if (current === session) note(error.message)
    } finally {
      if (current === session) {
        stopping = false
        controls()
      }
    }
  }
  function historyRows(data) {
    const rows = $('rows')
    rows.replaceChildren()
    if (!data.items.length) add(rows, 'p', '暂无邮件记录。', 'ad-card-pad mc-note')
    for (const item of data.items) {
      const row = add(rows, 'div', null, 'mc-row')
      const text = add(row, 'div')
      add(text, 'b', item.subject || '无主题')
      add(text, 'div', [typeName(item.kind), item.selected_only ? '指定用户' : '全部用户',
        item.started_at ? '已受理 ' + item.accepted + ' / ' + item.audience_size : null, stamp(item.updated_at)].filter(Boolean).join(' · '), 'mc-note')
      add(row, 'span', label(item))
      const actions = add(row, 'div', null, 'mc-actions')
      if (!item.started_at) button(actions, '删除', () => run(async () => {
        if (!await confirmDialog('删除草稿', '确定删除这封未发送的邮件吗？', '删除')) return
        await api('delete', ref(item))
        await history(page && data.items.length === 1 ? page-12 : page)
      }), 'ad-btn-ghost')
      button(actions, item.started_at ? '查看' : '编辑', () => run(async () => open(await api('detail', null, {id:item.id}))))
    }
    pages($('pages'), page, 12, data.more, offset => run(() => history(offset)))
  }
  async function history(offset = 0, initial = false) {
    if (dirty && !await confirmDialog('放弃未保存的修改', '打开邮件记录后，尚未保存的编辑将丢失。', '放弃修改')) return
    const data = await api('list', null, {offset})
    config = data
    page = offset
    dirty = false
    historyRows(data)
    if (initial) open()
    else view('history')
  }
  $('history').onclick = () => run(() => history())
  $('new').onclick = () => { note(''); open() }
  $('refresh').onclick = () => run(() => history(page))

  function switchPanel(active) {
    if (!active) {
      $('picker').close()
      $('confirm').close()
    } else if (!config && !busy) {
      view('history')
      $('new').hidden = true
      void run(() => history(0, true))
    }
  }
  function reset() {
    session++
    switchPanel(false)
    clearTimeout(searchTimer)
    clearTimeout(previewTimer)
    config = job = review = draftPick = null
    dirty = running = busy = stopping = false
    page = 0
    selected.clear()
    form.reset()
    activeLang='zh'; versions={}; $('language').value='zh'
    $('paper').removeAttribute('srcdoc')
    for (const id of ['contacts','contact-pages','recap','rows','pages','report','status','chips',
      'preview-subject','preview-summary','preview-language','version-note','saved','chosen']) $(id).replaceChildren()
    $('work').hidden = $('list').hidden = true
  }
  window.GPAwayAdminCampaigns = Object.freeze({switchPanel, reset})
})()
