(() => {
  'use strict'
  const root = document.getElementById('ai-models-config-root')
  if (!root) return

  const toastEl = document.getElementById('ad-toast')
  let toastTimer = null
  // 显示临时提示。
  const showToast = (msg, isErr = false) => {
    if (!toastEl || !msg) return
    toastEl.textContent = msg
    toastEl.classList.toggle('is-error', isErr)
    toastEl.classList.add('is-visible')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 3000)
  }
  // 转义HTML特殊字符。
  const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

  let data = { models: [], defaults: {}, providerStates: {}, scnetBudgetEnv: { limit: 100, currency: 'USD' }, scnetStatus: {}, fx: {} }
  let editing = null

  // 请求服务端接口。
  async function api(action, opts = {}) {
    const res = await fetch(`/api/admin?action=${encodeURIComponent(action)}`, {
      method: opts.method || 'GET',
      credentials: 'include',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(25_000)
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.error || `请求失败 (HTTP ${res.status})`)
    return json
  }

  const {confirmDialog} = window.GPAwayAdminUI;

  // 获取服务商显示名。
  function providerLabel(p) {
    if (p === 'scnet') return 'SCNet'
    if (p === 'deepseek') return 'DeepSeek'
    return '自定义'
  }

  // 加载当前数据。
  async function load(refresh = false) {
    try {
      data = await api(refresh ? 'ai-models-refresh' : 'ai-models-list')
      render()
    } catch (err) {
      root.innerHTML = `<div class="ad-card aim-table-card"><div class="ad-empty">模型服务配置加载失败：${esc(err.message)}</div></div>`
    }
  }

  // 打开模型配置。
  function openModelDialog(model) {
    editing = model || null
    let dlg = document.getElementById('aim-model-dialog')
    if (dlg) dlg.remove()
    dlg = document.createElement('dialog')
    dlg.id = 'aim-model-dialog'
    dlg.className = 'ad-modal ad-modal-wide'
    dlg.setAttribute('aria-labelledby', 'aim-model-dialog-title')
    dlg.innerHTML = `
      <div class="ad-modal-head">
        <h2 id="aim-model-dialog-title">${editing ? '配置模型' : '新增自定义模型'}</h2>
      </div>
      <div class="ad-modal-body ad-form-grid">
        <p class="ad-form-hint">测试连通性成功后生效；凭证仅在服务端加密保存。</p>
        <label class="ad-field">显示名称
          <input id="aim-f-name" class="ad-field-input" placeholder="如 DeepSeek V4.1 Flash" value="${esc(editing?.display_name || '')}">
        </label>
        <div class="ad-form-row-2">
          <label class="ad-field">提供商
            <select id="aim-f-provider" class="ad-field-input">
              <option value="scnet" ${editing?.provider === 'scnet' ? 'selected' : ''}>SCNet</option>
              <option value="deepseek" ${editing?.provider === 'deepseek' ? 'selected' : ''}>DeepSeek</option>
              <option value="custom" ${!editing || editing?.provider === 'custom' ? 'selected' : ''}>自定义 HTTPS 接口</option>
            </select>
          </label>
          <label class="ad-field">用途
            <select id="aim-f-usecase" class="ad-field-input">
              <option value="chat" ${!editing || editing?.use_case === 'chat' ? 'selected' : ''}>对话模型</option>
              <option value="admin_archive" ${editing?.use_case === 'admin_archive' ? 'selected' : ''}>管理员归档</option>
              <option value="embedding" ${editing?.use_case === 'embedding' ? 'selected' : ''}>向量模型</option>
            </select>
          </label>
        </div>
        <label class="ad-field">API 地址（仅 HTTPS）
          <input id="aim-f-url" class="ad-field-input" placeholder="https://api.scnet.ai/api/llm/v1" value="${esc(editing?.base_url || '')}">
        </label>
        <div class="ad-form-row-2">
          <label class="ad-field">模型 ID
            <input id="aim-f-model" class="ad-field-input" placeholder="实际模型标识" value="${esc(editing?.model_id || '')}">
          </label>
          <label class="ad-field">版本标签（可选）
            <input id="aim-f-version" class="ad-field-input" placeholder="如 FT-v2026.12" value="${esc(editing?.version_label || '')}">
          </label>
        </div>
        <label class="ad-field">API Key（留空保留现有密钥或环境变量）
          <input id="aim-f-key" class="ad-field-input" type="password" autocomplete="new-password" placeholder="留空不修改">
        </label>
        <div class="ad-check-group">
          <label class="ad-check-row"><input type="checkbox" id="aim-f-vision" ${editing?.capabilities?.vision ? 'checked' : ''}><span>支持图片视觉</span></label>
          <label class="ad-check-row"><input type="checkbox" id="aim-f-tools" ${editing?.capabilities?.tools !== false ? 'checked' : ''}><span>支持工具调用</span></label>
        </div>
      </div>
      <div class="ad-modal-foot">
        <button type="button" class="ad-modal-btn" id="aim-m-cancel">取消</button>
        <button type="button" class="ad-modal-btn ad-modal-btn-primary" id="aim-m-save">测试并保存</button>
      </div>
    `
    document.body.appendChild(dlg)
    // 关闭当前界面。
    const close = () => { dlg.close(); dlg.remove() }
    dlg.addEventListener('click', e => { if (e.target === dlg) close() })
    dlg.addEventListener('cancel', e => { e.preventDefault(); close() })
    dlg.querySelector('#aim-m-cancel').addEventListener('click', close)
    dlg.querySelector('#aim-m-save').addEventListener('click', async () => {
      const saveBtn = dlg.querySelector('#aim-m-save')
      saveBtn.disabled = true
      try {
        const res = await api('ai-model-save', {
          method: 'POST',
          body: {
            slug: editing?.slug,
            overrideOf: editing && editing.source !== 'custom' ? editing.slug : null,
            displayName: dlg.querySelector('#aim-f-name').value.trim(),
            provider: dlg.querySelector('#aim-f-provider').value,
            useCase: dlg.querySelector('#aim-f-usecase').value,
            baseUrl: dlg.querySelector('#aim-f-url').value.trim(),
            modelId: dlg.querySelector('#aim-f-model').value.trim(),
            versionLabel: dlg.querySelector('#aim-f-version').value.trim(),
            apiKey: dlg.querySelector('#aim-f-key').value.trim(),
            capabilities: {
              type: dlg.querySelector('#aim-f-usecase').value === 'embedding' ? 'embedding' : 'chat',
              vision: dlg.querySelector('#aim-f-vision').checked,
              tools: dlg.querySelector('#aim-f-tools').checked,
              streaming: true,
              ...(dlg.querySelector('#aim-f-usecase').value === 'embedding' ? {} : {
                reasoning_levels: Array.isArray(editing?.capabilities?.reasoning_levels) && editing.capabilities.reasoning_levels.length
                  ? editing.capabilities.reasoning_levels
                  : ['off', 'low', 'high', 'max']
              })
            }
          }
        })
        showToast('测试通过并已生效：' + (res.model?.display_name || ''))
        close()
        load(false)
      } catch (err) {
        showToast(err.message, true)
        saveBtn.disabled = false
      }
    })
    dlg.showModal()
  }

  // 渲染当前视图。
  function render() {
    const scnet = data.providerStates?.scnet || {}
    const spentNum = Number(scnet.spent_usd_micros || 0) / 1e6
    const limitUsd = Number(data.scnetBudgetEnv?.limit || scnet.budget_limit_usd || 100)
    const scnetCurrency = data.scnetBudgetEnv?.currency || 'USD'
    const scnetActive = Boolean(data.scnetStatus?.available || spentNum > 0)
    const chatModels = (data.models || []).filter(m => (m.capabilities?.type || 'chat') === 'chat')
    const embedModels = (data.models || []).filter(m => m.capabilities?.type === 'embedding' || m.use_case === 'embedding')

    const statusOutput = scnetActive
      ? `SCNet $${spentNum.toFixed(4)} / $${limitUsd} ${esc(scnetCurrency)}`
      : ''

    const voucherField = scnetActive
      ? `<label class="aim-field">SCNet 代金券状态
          <select id="aim-voucher-status" class="aim-select">
            <option value="unverified" ${scnet.voucher_status === 'unverified' ? 'selected' : ''}>默认限额控制</option>
            <option value="active" ${scnet.voucher_status === 'active' ? 'selected' : ''}>有效可用</option>
            <option value="exhausted" ${scnet.voucher_status === 'exhausted' ? 'selected' : ''}>已耗尽（自动回退）</option>
            <option value="expired" ${scnet.voucher_status === 'expired' ? 'selected' : ''}>已到期（自动回退）</option>
          </select>
        </label>`
      : ''

    const rows = (data.models || []).map(m => {
      const caps = m.capabilities || {}
      const badges = [
        caps.type === 'embedding' ? '向量' : '对话',
        caps.context_window ? Math.round(caps.context_window / 1000) + 'K' : '',
        caps.vision ? '视觉' : '',
        caps.tools ? '工具' : ''
      ].filter(Boolean).join(' · ')
      return `<tr>
        <td>
          <div class="ad-cell-primary">${esc(m.display_name)}</div>
          <div class="ad-cell-sub">${esc(m.model_id)}${m.version_label ? ' · ' + esc(m.version_label) : ''}</div>
        </td>
        <td><span class="ad-pill-box ad-pill-neutral">${esc(providerLabel(m.provider))}</span></td>
        <td class="aim-cap-cell">${esc(badges)}${m.has_custom_key ? ' · 自定义密钥' : ''}</td>
        <td><span class="ad-pill-box ${m.enabled ? 'ad-pill-green' : 'ad-pill-red'}">${m.enabled ? '启用' : '停用'}</span></td>
        <td class="aim-act-cell">
          <div class="ad-table-actions">
            ${m.temporarily_unavailable?`<button type="button" class="ad-btn ad-btn-sm" data-recheck="${esc(m.slug)}">暂时隐藏 · 重新检测</button>`:''}
            <button type="button" class="ad-btn ad-btn-sm" data-m-edit="${esc(m.slug)}">配置</button>
            <button type="button" class="ad-btn ad-btn-sm" data-m-toggle="${esc(m.slug)}" data-m-next="${!m.enabled}">${m.enabled ? '停用' : '启用'}</button>
            ${m.source === 'custom' || m.source === 'override' ? `<button type="button" class="ad-btn ad-btn-sm ad-btn-danger" data-m-del="${esc(m.slug)}">删除</button>` : ''}
          </div>
        </td>
      </tr>`
    }).join('')

    root.innerHTML = `
      <div class="aim-box">
        <div class="aim-head">
          <strong>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9z"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>
            模型服务与路由
          </strong>
          <output aria-live="polite">${statusOutput}</output>
          <button type="button" class="ad-btn ad-btn-sm" id="aim-refresh-btn">刷新模型</button>
          <button type="button" class="ad-btn ad-btn-sm" id="aim-add-btn">新增模型</button>
          <button type="button" class="ad-btn ad-btn-sm ad-btn-primary" id="aim-save-defaults">保存策略</button>
        </div>
        <div class="aim-grid${scnetActive ? ' is-four' : ''}">
          <label class="aim-field">学生聊天默认模型
            <select id="aim-def-chat" class="aim-select">
              ${chatModels.map(m => `<option value="${esc(m.slug)}" ${data.defaults?.chat === m.slug ? 'selected' : ''}>${esc(m.display_name)} · ${esc(providerLabel(m.provider))}</option>`).join('')}
            </select>
          </label>
          <label class="aim-field">管理员归档模型
            <select id="aim-def-archive" class="aim-select">
              ${chatModels.map(m => `<option value="${esc(m.slug)}" ${data.defaults?.admin_archive === m.slug ? 'selected' : ''}>${esc(m.display_name)} · ${esc(providerLabel(m.provider))}</option>`).join('')}
            </select>
          </label>
          <label class="aim-field">知识库向量模型
            <select id="aim-def-embed" class="aim-select">
              <option value="">自动 / 仅关键词</option>
              ${embedModels.map(m => `<option value="${esc(m.slug)}" ${data.defaults?.embedding === m.slug ? 'selected' : ''}>${esc(m.display_name)} · ${esc(providerLabel(m.provider))}</option>`).join('')}
            </select>
          </label>
          ${voucherField}
        </div>
      </div>

      <div class="ad-card aim-table-card">
        ${rows ? `<div class="ad-table-wrap">
          <table class="ad-table">
            <thead><tr><th>模型名称 / ID</th><th>提供商</th><th>能力</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>` : '<div class="ad-empty">暂无可用模型</div>'}
      </div>
    `

    root.querySelector('#aim-refresh-btn')?.addEventListener('click', () => load(true))
    root.querySelector('#aim-add-btn')?.addEventListener('click', () => openModelDialog(null))
    root.querySelector('#aim-save-defaults')?.addEventListener('click', async () => {
      try {
        const body = {
          provider: 'scnet',
          defaultChatModel: root.querySelector('#aim-def-chat')?.value || '',
          defaultArchiveModel: root.querySelector('#aim-def-archive')?.value || '',
          defaultEmbeddingModel: root.querySelector('#aim-def-embed')?.value || ''
        }
        const vSel = root.querySelector('#aim-voucher-status')
        if (vSel) body.voucherStatus = vSel.value
        await api('ai-provider-settings', { method: 'POST', body })
        showToast('已保存模型路由策略')
        load(false)
      } catch (err) { showToast(err.message, true) }
    })
    root.querySelectorAll('[data-m-edit]').forEach(b => b.addEventListener('click', () => {
      const m = data.models.find(x => x.slug === b.dataset.mEdit)
      if (m) openModelDialog(m)
    }))
    root.querySelectorAll('[data-recheck]').forEach(b=>b.onclick=async()=>{
      const m=data.models.find(x=>x.slug===b.dataset.recheck)
      b.disabled=true
      try{
        const result=await api('ai-model-test',{method:'POST',body:{slug:m.slug,modelId:m.model_id,recheck:true}})
        if(!result.ok)throw Error(result.error||'检测失败，继续隐藏')
        showToast('连通性检测通过，已解除临时隐藏')
        await load(false)
      }catch(err){showToast(err.message,true)}
      finally{b.disabled=false}
    })
    root.querySelectorAll('[data-m-toggle]').forEach(b => b.addEventListener('click', async () => {
      const m = data.models.find(x => x.slug === b.dataset.mToggle)
      try {
        await api('ai-model-toggle', { method: 'POST', body: { slug: b.dataset.mToggle, enabled: b.dataset.mNext === 'true', displayName: m?.display_name, provider: m?.provider, modelId: m?.model_id, useCase: m?.use_case } })
        showToast('已更新模型启停状态')
        load(false)
      } catch (err) { showToast(err.message, true) }
    }))
    root.querySelectorAll('[data-m-del]').forEach(b => b.addEventListener('click', async () => {
      const ok = await confirmDialog('删除模型配置', '确认删除此自定义/覆盖配置？', '删除', true)
      if (!ok) return
      try {
        await api('ai-model-delete', { method: 'POST', body: { slug: b.dataset.mDel } })
        showToast('已删除配置')
        load(false)
      } catch (err) { showToast(err.message, true) }
    }))
  }

  // 加载管理端模型列表。
  window.GPAwayAdminAiModelsLoad = () => load(false)
})()