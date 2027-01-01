(() => {
  'use strict'
  const panel = document.getElementById('panel-ai-db')
  if (!panel) return

  const toastEl = document.getElementById('ad-toast')
  let toastTimer = null
  // 显示临时提示。
  const showToast = (msg, isErr = false) => {
    if (!toastEl || !msg) return
    toastEl.textContent = msg
    toastEl.classList.toggle('is-error', isErr)
    toastEl.classList.add('is-visible')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 3200)
  }
  // 转义HTML特殊字符。
  const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

  const DOC_TYPE_LABELS = {
    all: '全部类型',
    university_ranking: '大学排名',
    grad_program: '研究生项目',
    admission_requirement: '申请条件',
    prerequisite_map: '先修对照',
    syllabus: '课程大纲',
    curriculum_plan: '培养方案',
    policy: '政策通知',
    general: '通用资料'
  }
  const STATUS_TABS = [
    ['all', '全部'],
    ['published', '已发布'],
    ['pending_review', '待审核'],
    ['draft', '草稿']
  ]

  let state = {
    docs: [],
    rules: {},
    q: '',
    docType: 'all',
    reviewStatus: 'all',
    selected: new Set(),
    uploading: false
  }

  const {confirmDialog} = window.GPAwayAdminUI;

  // 请求服务端接口。
  async function api(action, opts = {}) {
    const qs = opts.query ? '&' + new URLSearchParams(opts.query).toString() : ''
    const res = await fetch(`/api/admin?action=${encodeURIComponent(action)}${qs}`, {
      method: opts.method || 'GET',
      credentials: 'include',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(90_000)
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok || json.ok===false) throw new Error(json.error || json.result?.error || `请求失败 (HTTP ${res.status})`)
    return json
  }

  // 加载当前数据。
  async function load() {
    window.GPAwayAdminSetPanelLoading?.(panel, true)
    try {
      const data = await api('ai-db-list', { query: { q: state.q, docType: state.docType, reviewStatus: state.reviewStatus } })
      state.docs = data.documents || []
      state.rules = data.rules || {}
      render()
    } catch (err) {
      showToast(err.message, true)
    } finally {
      window.GPAwayAdminSetPanelLoading?.(panel, false)
    }
  }

  // 生成状态标签。
  function statusPill(doc) {
    if (doc.status === 'failed') return '<span class="ad-pill-box ad-pill-red">解析失败</span>'
    if (doc.status === 'processing' || doc.status === 'uploaded') return '<span class="ad-pill-box ad-pill-amber">处理中</span>'
    if (doc.review_status === 'published') return '<span class="ad-pill-box ad-pill-green">已发布</span>'
    if (doc.review_status === 'pending_review') return '<span class="ad-pill-box ad-pill-amber">待审核</span>'
    if (doc.review_status === 'rejected') return '<span class="ad-pill-box ad-pill-red">已拒绝</span>'
    return '<span class="ad-pill-box ad-pill-neutral">草稿</span>'
  }

  // 挂载对话框。
  function mountModal(id, cls, titleHtml, bodyHtml, footHtml) {
    const prev = document.getElementById(id)
    if (prev) prev.remove()
    const dlg = document.createElement('dialog')
    dlg.id = id
    dlg.className = `ad-modal ${cls}`
    dlg.innerHTML = `
      <div class="ad-modal-head"><h2>${titleHtml}</h2></div>
      <div class="ad-modal-body ad-form-grid">${bodyHtml}</div>
      <div class="ad-modal-foot">${footHtml}</div>
    `
    document.body.appendChild(dlg)
    // 关闭当前界面。
    const close = () => { dlg.close(); dlg.remove() }
    dlg.addEventListener('click', e => { if (e.target === dlg) close() })
    dlg.addEventListener('cancel', e => { e.preventDefault(); close() })
    dlg.showModal()
    return { dlg, close }
  }

  // 打开文本编辑框。
  function openTextModal() {
    const { dlg, close } = mountModal(
      'kb-text-dialog',
      'ad-modal-wide',
      '录入文字资料',
      `
        <label class="ad-field">资料标题
          <input id="kb-t-title" class="ad-field-input" placeholder="如：HKU MSc Finance 2026 申请要求">
        </label>
        <div class="ad-form-row-2">
          <label class="ad-field">适用年份
            <input id="kb-t-year" class="ad-field-input" placeholder="如 2026">
          </label>
          <label class="ad-field">官方来源链接（可选）
            <input id="kb-t-url" class="ad-field-input" placeholder="https://...">
          </label>
        </div>
        <label class="ad-field">正文内容
          <textarea id="kb-t-body" class="ad-field-textarea" rows="8" placeholder="粘贴院校申请要求、先修课映射、培养方案或排名说明..."></textarea>
        </label>
      `,
      `
        <button type="button" class="ad-modal-btn" id="kb-t-cancel">取消</button>
        <button type="button" class="ad-modal-btn ad-modal-btn-primary" id="kb-t-submit">提交并归档</button>
      `
    )
    dlg.querySelector('#kb-t-cancel').addEventListener('click', close)
    dlg.querySelector('#kb-t-submit').addEventListener('click', async () => {
      const btn = dlg.querySelector('#kb-t-submit')
      btn.disabled = true
      try {
        await api('ai-db-text', {
          method: 'POST',
          body: {
            title: dlg.querySelector('#kb-t-title').value.trim(),
            applicableYear: dlg.querySelector('#kb-t-year').value.trim(),
            sourceUrl: dlg.querySelector('#kb-t-url').value.trim(),
            text: dlg.querySelector('#kb-t-body').value
          }
        })
        close()
        showToast('已录入并自动归档索引')
        load()
      } catch (err) {
        showToast(err.message, true)
        btn.disabled = false
      }
    })
  }

  // 打开规则设置。
  function openRulesModal() {
    const embedLine = state.rules.active_embedding_model
      ? `<p class="ad-form-hint">当前向量模型：${esc(state.rules.active_embedding_model)}${state.rules.active_embedding_dim ? `（维度 ${esc(state.rules.active_embedding_dim)}）` : ''}</p>`
      : ''
    const { dlg, close } = mountModal(
      'kb-rules-dialog',
      'ad-modal-wide',
      '自动归档与审核规则',
      `
        <label class="ad-check-row"><input type="checkbox" id="kb-r-auto" ${state.rules.auto_archive !== false ? 'checked' : ''}><span>上传后自动调用统一 AI 识别分类、摘要与结构化字段</span></label>
        <label class="ad-check-row"><input type="checkbox" id="kb-r-publow" ${state.rules.auto_publish_low_risk ? 'checked' : ''}><span>允许低风险且无冲突资料自动发布</span></label>
        <label class="ad-check-row"><input type="checkbox" id="kb-r-conflict" ${state.rules.require_review_on_conflict !== false ? 'checked' : ''}><span>检测到重复、冲突或过期资料时强制人工审核</span></label>
        <label class="ad-check-row"><input type="checkbox" id="kb-r-privacy" ${state.rules.require_review_on_privacy !== false ? 'checked' : ''}><span>检测到疑似隐私字段时强制人工审核</span></label>
        ${embedLine}
      `,
      `
        <button type="button" class="ad-modal-btn" id="kb-r-cancel">取消</button>
        <button type="button" class="ad-modal-btn ad-modal-btn-primary" id="kb-r-save">保存规则</button>
      `
    )
    dlg.querySelector('#kb-r-cancel').addEventListener('click', close)
    dlg.querySelector('#kb-r-save').addEventListener('click', async () => {
      try {
        await api('ai-db-rules', {
          method: 'POST',
          body: {
            auto_archive: dlg.querySelector('#kb-r-auto').checked,
            auto_publish_low_risk: dlg.querySelector('#kb-r-publow').checked,
            require_review_on_conflict: dlg.querySelector('#kb-r-conflict').checked,
            require_review_on_privacy: dlg.querySelector('#kb-r-privacy').checked
          }
        })
        close()
        showToast('已保存归档与审核规则')
        load()
      } catch (err) { showToast(err.message, true) }
    })
  }

  // 打开详情弹窗。
function archiveLabel(doc) {
    const data=doc.metadata
    const number=v=>Number.isSafeInteger(v)?v.toLocaleString('zh-CN'):'—'
    if(data?.format==='graduate-v1')return [number(data.institutions)+' 所院校',number(data.programs)+' 个项目',number(data.course_candidates)+' 条先修课候选对照'].join(' · ')
    if(doc.referenceOnly)return '归档文件 · 不参与回答'
    return doc.file_name || '文本录入'
  }

  function showPreview(dlg,doc) {
    const host=dlg.querySelector('#kb-preview')
    if(!host)return
    if(doc.metadata?.format!=='graduate-v1'||doc.review_status!=='published')return
    const form=document.createElement('form')
    form.className='ad-form-grid'
    form.innerHTML='<label class="ad-field">检索已发布项目<input class="ad-field-input" aria-label="院校和项目" placeholder="例如 UNSW 数据科学硕士" maxlength="180" required></label><button type="submit" class="ad-btn ad-btn-sm">查看申请条件与先修课</button>'
    const results=document.createElement('div')
    results.setAttribute('aria-live','polite')
    results.style.overflowWrap='anywhere'
    host.append(form,results)
    function text(parent,tag,content,cls){
      const el=document.createElement(tag)
      el.textContent=content
      if(cls)el.className=cls
      parent.appendChild(el)
      return el
    }
    form.onsubmit=async e=>{
      e.preventDefault()
      const submit=form.querySelector('button')
      const query=form.querySelector('input').value.trim()
      if(!query||submit.disabled)return
      submit.disabled=true
      results.textContent='正在检索…'
      try{
        const data=await api('ai-db-lookup',{method:'POST',body:{id:doc.id,query}})
        results.replaceChildren()
        if(!data.programs.length)text(results,'p',data.schools.length?'已匹配 '+data.schools.join('、')+'，请补充项目全名。':'暂未匹配到院校，请核对正式名称。','ad-form-hint')
        for(const [i,p] of data.programs.entries()){
          const box=document.createElement('details')
          box.open=i===0
          text(box,'summary',p.school+' · '+p.program,'ad-cell-primary')
          const fields={degree:'学位',intake:'入学批次',checked:'核对日期',academic:'学术要求',prerequisites:'先修要求',deadline:'截止时间',ielts:'雅思',toefl:'托福',gre:'GRE',gmat:'GMAT',experience:'经历',other:'其他要求',notes:'说明'}
          for(const [k,label] of Object.entries(fields))if(p[k])text(box,'p',label+'　'+p[k],'ad-form-hint')
          if(p.fee)text(box,'p','学费　'+[p.fee,p.currency,p.feeBasis].filter(Boolean).join(' · '),'ad-form-hint')
          for(const entry of p.supplements)text(box,'p',[entry.year,entry.fact].filter(Boolean).join(' · '),'ad-form-hint')
          if(p.candidates.length)text(box,'h4','温肯课程候选对照')
          for(const c of p.candidates)text(box,'p',[c.code,c.cn,c.en,c.credits?c.credits+' 学分':'',c.requirement,c.strength,c.reason].filter(Boolean).join(' · '),'ad-form-hint')
          const links=new Set()
          for(const r of [...p.references,...p.supplements]){
            let url
            try{url=new URL(r.url)}catch{continue}
            if(url.protocol!=='https:'||url.username||url.password||links.has(url.href))continue
            links.add(url.href)
            const a=text(box,'a',[r.role,url.hostname].filter(Boolean).join(' · '),'ad-form-hint')
            a.href=url.href
            a.target='_blank'
            a.rel='noopener noreferrer'
            a.style.display='block'
          }
          results.append(box)
        }
        if(dlg.open)host.scrollIntoView({block:'start'})
      }catch(err){results.textContent=err.message}
      finally{submit.disabled=false}
    }
  }

  function openDetailModal(detail) {
    const doc = detail.document
    const graduate=doc.metadata?.format==='graduate-v1'
    const description=graduate||doc.referenceOnly?archiveLabel(doc):'结构化记录 '+(doc.metadata?.structuredCount??detail.structuredRecords?.length??0)+' 条 · 索引分片 '+(doc.metadata?.chunkCount??detail.chunks?.length??0)+' 个 · 历史版本 '+(detail.versions?.length||0)+' 版'
    const notes=[doc.metadata?.lastError,...(Array.isArray(doc.metadata?.warnings)?doc.metadata.warnings:[])].filter(Boolean)
    const warnHtml = doc.conflict_flags?.length
      ? `<div class="ad-warn-box"><strong>待审核提示：</strong>${doc.conflict_flags.map(f => esc(f.detail || f.type)).join('；')}</div>`
      : ''
    const versionsHtml = detail.versions?.length > 1
      ? `<div class="ad-version-row">${detail.versions.map(v => `<button type="button" class="ad-btn ad-btn-sm" data-kb-rollback="${v.version_no}" ${v.version_no === doc.current_version ? 'disabled' : ''}>回滚至 v${v.version_no}</button>`).join('')}</div>`
      : ''
    const { dlg, close } = mountModal(
      'kb-detail-dialog',
      'ad-modal-lg',
      `资料详情 · v${doc.current_version}`,
      `
        <label class="ad-field">资料标题
          <input id="kb-d-title" class="ad-field-input" value="${esc(doc.title)}">
        </label>
        <div class="ad-form-row-3">
          <label class="ad-field">分类
            <select id="kb-d-type" class="ad-field-input">
              ${Object.entries(DOC_TYPE_LABELS).filter(([k]) => k !== 'all').map(([k, v]) => `<option value="${k}" ${doc.doc_type === k ? 'selected' : ''}>${v}</option>`).join('')}
            </select>
          </label>
          <label class="ad-field">适用年份
            <input id="kb-d-year" class="ad-field-input" placeholder="如 2026" value="${esc(doc.applicable_year || '')}">
          </label>
          <label class="ad-field">来源链接
            <input id="kb-d-url" class="ad-field-input" placeholder="https://..." value="${esc(doc.source_url || '')}">
          </label>
        </div>
        <label class="ad-field">摘要
          <textarea id="kb-d-summary" class="ad-field-textarea" rows="4" placeholder="摘要">${esc(doc.summary || '')}</textarea>
        </label>
        ${warnHtml}
        <p class="ad-form-hint">${esc(description)}</p>
        ${notes.length ? '<p class="ad-warn-box">'+esc(notes.join(" · "))+"</p>":""}
        <div id="kb-preview"></div>
        ${versionsHtml}
      `,
      `
        <button type="button" class="ad-modal-btn" id="kb-d-close">关闭</button>
        <button type="button" class="ad-modal-btn" id="kb-d-save">保存编辑</button>
        <button type="button" class="ad-modal-btn ad-modal-btn-primary" id="kb-d-publish">审核并发布</button>
      `
    )
    if(graduate)dlg.querySelector('#kb-d-type').disabled=true
    if(doc.status!=='indexed')dlg.querySelector('#kb-d-publish').disabled=true
    showPreview(dlg,doc)
    dlg.querySelector('#kb-d-close').addEventListener('click', close)
    dlg.querySelector('#kb-d-save').addEventListener('click', async () => {
      try {
        await api('ai-db-update', {
          method: 'POST',
          body: {
            id: doc.id,
            title: dlg.querySelector('#kb-d-title').value.trim(),
            docType: dlg.querySelector('#kb-d-type').value,
            applicableYear: dlg.querySelector('#kb-d-year').value.trim(),
            sourceUrl: dlg.querySelector('#kb-d-url').value.trim(),
            summary: dlg.querySelector('#kb-d-summary').value.trim()
          }
        })
        showToast('已保存编辑')
        close()
        load()
      } catch (err) { showToast(err.message, true) }
    })
    dlg.querySelector('#kb-d-publish').addEventListener('click', async () => {
      try {
        await api('ai-db-publish', { method: 'POST', body: { id: doc.id, decision: 'publish' } })
        showToast('已审核并发布最新版本')
        close()
        load()
      } catch (err) { showToast(err.message, true) }
    })
    dlg.querySelectorAll('[data-kb-rollback]').forEach(b => b.addEventListener('click', async () => {
      const ok = await confirmDialog('回滚版本', `确认回滚至 v${b.dataset.kbRollback}？`, '确认回滚', false)
      if (!ok) return
      try {
        await api('ai-db-rollback', { method: 'POST', body: { id: doc.id, versionNo: Number(b.dataset.kbRollback) } })
        showToast(`已回滚至 v${b.dataset.kbRollback}`)
        close()
        load()
      } catch (err) { showToast(err.message, true) }
    }))
  }

  // 渲染当前视图。
  function render() {
    const rows = state.docs.map(d => `
      <tr>
        <td class="aim-chk-cell"><input type="checkbox" class="ad-check" data-kb-chk="${esc(d.id)}" ${state.selected.has(d.id) ? 'checked' : ''}></td>
        <td>
          <div class="ad-cell-primary" data-i18n-skip>${esc(d.title)} <span class="aim-ver">v${d.current_version || 1}</span></div>
          <div class="ad-cell-sub"><span ${d.file_name && !d.referenceOnly && d.metadata?.format !== 'graduate-v1' ? 'data-i18n-skip' : ''}>${esc(archiveLabel(d))}</span>${d.applicable_year ? ' · ' + esc(d.applicable_year) : ''}${d.conflict_flags?.length ? ` · <span class="aim-flag">${d.conflict_flags.length} 项待核</span>` : ''}</div>
        </td>
        <td><span class="ad-pill-box ad-pill-neutral">${esc(DOC_TYPE_LABELS[d.doc_type] || d.doc_type)}</span></td>
        <td class="aim-date-cell">${esc(d.updatedAtFormatted || '—')}</td>
        <td>${statusPill(d)}</td>
        <td class="aim-act-cell">
          <div class="ad-table-actions">
            <button type="button" class="ad-btn ad-btn-sm" data-kb-open="${esc(d.id)}">编辑</button>
            ${d.status === 'failed' ? `<button type="button" class="ad-btn ad-btn-sm" data-kb-retry="${esc(d.id)}">重试</button>` : ''}
            ${d.status === 'indexed' && d.review_status !== 'published' ? `<button type="button" class="ad-btn ad-btn-sm ad-btn-primary" data-kb-pub="${esc(d.id)}">发布</button>` : ''}
            <button type="button" class="ad-btn ad-btn-sm ad-btn-danger" data-kb-del="${esc(d.id)}">删除</button>
          </div>
        </td>
      </tr>`).join('')

    panel.innerHTML = `
      <header class="ad-page-head ad-page-head-row">
        <div class="ad-page-head-left">
          <h1>Matins 数据库管理</h1>
          ${state.docs.length ? `<span class="ad-head-sub">共 ${state.docs.length} 份</span>` : ''}
        </div>
        <div class="ad-head-actions">
          <input type="file" id="kb-file-input" multiple accept=".pdf,.docx,.doc,.xlsx,.xls,.csv,.txt,.md,.json" hidden>
          <button type="button" class="ad-btn ad-btn-sm ad-btn-primary" id="kb-upload-btn" ${state.uploading ? 'disabled' : ''}>${state.uploading ? '上传解析中…' : '上传资料'}</button>
          <button type="button" class="ad-btn ad-btn-sm" id="kb-text-btn">文字录入</button>
          ${state.docs.length ? '<button type="button" class="ad-btn ad-btn-sm" id="kb-reindex-btn">重索引</button>' : ''}
          <button type="button" class="ad-btn ad-btn-sm" id="kb-rules-btn">归档规则</button>
        </div>
      </header>

      <div class="ad-toolbar">
        <div class="ad-seg">
          ${STATUS_TABS.map(([k, v]) => `<button type="button" class="ad-filter-btn${state.reviewStatus === k ? ' is-active' : ''}" data-kb-status="${k}">${v}</button>`).join('')}
        </div>
        <div class="ai-toolbar-right">
          ${state.selected.size ? `
            <button type="button" class="ad-btn ad-btn-sm ad-btn-primary" id="kb-batch-pub">发布 (${state.selected.size})</button>
            <button type="button" class="ad-btn ad-btn-sm ad-btn-danger" id="kb-batch-del">删除</button>
          ` : ''}
          <select id="kb-filter-type" class="ad-select">
            ${Object.entries(DOC_TYPE_LABELS).map(([k, v]) => `<option value="${k}" ${state.docType === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
          <input type="search" id="kb-search" class="ad-search" placeholder="搜索资料名称 / 标签" value="${esc(state.q)}">
        </div>
      </div>

      <div class="ad-card">
        ${rows ? `<div class="ad-table-wrap">
          <table class="ad-table">
            <thead><tr><th class="aim-chk-cell"></th><th>资料名称 / 版本</th><th>分类</th><th>更新时间</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>` : '<div class="ad-empty">暂无共享知识库资料</div>'}
      </div>
    `

    panel.querySelector('#kb-upload-btn')?.addEventListener('click', () => panel.querySelector('#kb-file-input')?.click())
    panel.querySelector('#kb-file-input')?.addEventListener('change', async e => {
      const files = [...(e.target.files || [])]
      if (!files.length) return
      state.uploading = true; render()
      let okCount = 0, lastFailure = null
      for (const f of files) {
        try {
          const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            // 处理加载完成事件。
            reader.onload = () => resolve(String(reader.result || ''))
            // 处理加载错误。
            reader.onerror = () => reject(new Error('读取文件失败'))
            reader.readAsDataURL(f)
          })
          await api('ai-db-upload', { method: 'POST', body: { fileName: f.name, mimeType: f.type, base64, idempotencyKey: `${f.name}:${f.size}:${f.lastModified}` } })
          okCount++
        } catch (err) {
          lastFailure=f.name+' · '+err.message
        }
      }
      state.uploading = false
      showToast('已处理 '+okCount+'/'+files.length+' 份文件'+(lastFailure?'。'+lastFailure:''),!!lastFailure)
      load()
    })
    panel.querySelector('#kb-text-btn')?.addEventListener('click', openTextModal)
    panel.querySelector('#kb-rules-btn')?.addEventListener('click', openRulesModal)
    panel.querySelector('#kb-reindex-btn')?.addEventListener('click', async () => {
      const ok = await confirmDialog('重索引全部向量', '确认使用当前向量模型重新索引全部共享知识库分片？', '开始重索引', false)
      if (!ok) return
      try {
        const res = await api('ai-db-reindex', { method: 'POST', body: {} })
        showToast(res.ok ? `重索引完成：${res.result?.reindexed || 0} 个分片` : (res.result?.error || '重索引失败'), !res.ok)
        load()
      } catch (err) { showToast(err.message, true) }
    })
    panel.querySelectorAll('[data-kb-status]').forEach(btn => btn.addEventListener('click', () => {
      state.reviewStatus = btn.dataset.kbStatus
      load()
    }))
    panel.querySelector('#kb-filter-type')?.addEventListener('change', e => { state.docType = e.target.value; load() })
    panel.querySelector('#kb-search')?.addEventListener('input', e => { state.q = e.target.value; clearTimeout(panel._st); panel._st = setTimeout(load, 260) })
    panel.querySelectorAll('[data-kb-chk]').forEach(c => c.addEventListener('change', () => {
      if (c.checked) state.selected.add(c.dataset.kbChk); else state.selected.delete(c.dataset.kbChk)
      render()
    }))
    panel.querySelector('#kb-batch-pub')?.addEventListener('click', async () => {
      await api('ai-db-publish', { method: 'POST', body: { ids: [...state.selected], decision: 'publish' } })
      state.selected.clear(); showToast('已批量发布'); load()
    })
    panel.querySelector('#kb-batch-del')?.addEventListener('click', async () => {
      const ok = await confirmDialog('批量删除资料', '确认批量删除选中的资料？删除后旧资料立即停止参与 AI 回答。', '批量删除', true)
      if (!ok) return
      await api('ai-db-delete', { method: 'POST', body: { ids: [...state.selected] } })
      state.selected.clear(); showToast('已删除'); load()
    })
    panel.querySelectorAll('[data-kb-open]').forEach(b => b.addEventListener('click', async () => {
      try {
        const detail = await api('ai-db-detail', { query: { id: b.dataset.kbOpen } })
        openDetailModal(detail)
      } catch (err) { showToast(err.message, true) }
    }))
    panel.querySelectorAll('[data-kb-pub]').forEach(b => b.addEventListener('click', async () => {
      try { await api('ai-db-publish', { method: 'POST', body: { id: b.dataset.kbPub, decision: 'publish' } }); showToast('已发布至共享知识库'); load() } catch (err) { showToast(err.message, true) }
    }))
    panel.querySelectorAll('[data-kb-retry]').forEach(b => b.addEventListener('click', async () => {
      try { await api('ai-db-retry', { method: 'POST', body: { id: b.dataset.kbRetry } }); showToast('已重试处理'); load() } catch (err) { showToast(err.message, true) }
    }))
    panel.querySelectorAll('[data-kb-del]').forEach(b => b.addEventListener('click', async () => {
      const ok = await confirmDialog('删除资料', '确认删除此资料？删除后将不再参与 AI 回答。', '删除', true)
      if (!ok) return
      try { await api('ai-db-delete', { method: 'POST', body: { id: b.dataset.kbDel } }); showToast('已删除'); load() } catch (err) { showToast(err.message, true) }
    }))
  }

  window.GPAwayAdminAiDbLoad = load
})()