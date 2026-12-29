'use strict'
const { randomUUID } = require('node:crypto')
const { supabaseRest, formatBeijingTime } = require('./supabase')
const { processDocumentJob, reindexAllChunks, getKbRules, DOC_TYPES } = require('./kb-pipeline')
const { ALLOWED_EXTENSIONS, detectFileType, referenceOnly } = require('./kb-parser')
const path = require('node:path')

const UUID_RE = require('./uuid')

// 显示名和解析用的文件名保存在资料记录中。对象键仅使用服务端标识和已知扩展名。
function kbStoragePath(documentId, version, fileName) {
  const ext = path.extname(fileName).toLowerCase()
  return `docs/${documentId}/v${version}-${randomUUID()}${ALLOWED_EXTENSIONS.has(ext) ? ext : ''}`
}

// 将文件写入知识库存储桶。
async function uploadBufferToKbBucket(env, storagePath, buffer, mimeType) {
  const res = await fetch(new URL(`/storage/v1/object/gpaway-ai-kb/${storagePath}`, env.url), {
    redirect: 'error',
    method: 'POST',
    headers: {
      apikey: env.serviceKey,
      Authorization: 'Bearer ' + env.serviceKey,
      'Content-Type': mimeType || 'application/octet-stream',
      'x-upsert': 'true'
    },
    body: buffer,
    signal: AbortSignal.timeout(25_000)
  })
  if (!res.ok) throw new Error(`上传至存储桶失败 (HTTP ${res.status})`)
}

// 处理知识库管理请求。
async function handleAdminAiDb(req, res, env, session, action) {
  res.setHeader('Cache-Control', 'no-store')
  const adminName = session?.username || 'admin'

  if (req.method === 'GET' && action === 'ai-db-list') {
    const q = String(req.query?.q || '').trim().toLowerCase()
    const docType = String(req.query?.docType || '').trim()
    const reviewStatus = String(req.query?.reviewStatus || '').trim()
    const filters = ['deleted_at=is.null']
    if (docType && docType !== 'all') filters.push(`doc_type=eq.${encodeURIComponent(docType)}`)
    if (reviewStatus && reviewStatus !== 'all') filters.push(`review_status=eq.${encodeURIComponent(reviewStatus)}`)
    const [docsRes, rules] = await Promise.all([
      supabaseRest(env, `/rest/v1/gpaway_kb_documents?${filters.join('&')}&order=updated_at.desc&limit=200`),
      getKbRules(env)
    ])
    if (!docsRes.ok) return res.status(503).json({ error: '无法读取知识库列表。' })
    let docs = await docsRes.json()
    if (q) {
      docs = docs.filter(d => `${d.title || ''} ${d.file_name || ''} ${d.category || ''} ${(d.tags || []).join(' ')} ${d.summary || ''}`.toLowerCase().includes(q))
    }
    return res.json({
      ok: true,
      documents: docs.map(d => ({
        ...d,
        referenceOnly:referenceOnly(d.file_name,d.summary)||d.file_name==='Graduate Apply.md',
        createdAtFormatted: formatBeijingTime(d.created_at),
        updatedAtFormatted: formatBeijingTime(d.updated_at),
        publishedAtFormatted: d.published_at ? formatBeijingTime(d.published_at) : null
      })),
      rules
    })
  }

  if (req.method === 'GET' && action === 'ai-db-detail') {
    const id = String(req.query?.id || '').trim()
    if (!UUID_RE.test(id)) return res.status(400).json({ error: '无效资料 ID。' })
    const [docRes, verRes, structRes, chunkRes, jobRes] = await Promise.all([
      supabaseRest(env, `/rest/v1/gpaway_kb_documents?id=eq.${encodeURIComponent(id)}&limit=1`),
      supabaseRest(env, `/rest/v1/gpaway_kb_versions?document_id=eq.${encodeURIComponent(id)}&order=version_no.desc&limit=20`),
      supabaseRest(env, `/rest/v1/gpaway_kb_structured_records?document_id=eq.${encodeURIComponent(id)}&order=created_at.desc&limit=100`),
      supabaseRest(env, `/rest/v1/gpaway_kb_chunks?document_id=eq.${encodeURIComponent(id)}&select=id,version_no,chunk_index,content,page_ref,embedding_model,embedding_dim,published&order=version_no.desc,chunk_index.asc&limit=100`),
      supabaseRest(env, `/rest/v1/gpaway_kb_jobs?document_id=eq.${encodeURIComponent(id)}&order=created_at.desc&limit=10`)
    ])
    const [doc] = docRes.ok ? await docRes.json() : []
    if (!doc) return res.status(404).json({ error: '资料不存在。' })
    return res.json({
      ok: true,
      document: {...doc,referenceOnly:referenceOnly(doc.file_name,doc.summary)||doc.file_name==='Graduate Apply.md'},
      versions: verRes.ok ? await verRes.json() : [],
      structuredRecords: structRes.ok ? await structRes.json() : [],
      chunks: chunkRes.ok ? await chunkRes.json() : [],
      jobs: jobRes.ok ? await jobRes.json() : []
    })
  }

  if (req.method === 'GET' && action === 'ai-db-jobs') {
    const r = await supabaseRest(env, '/rest/v1/gpaway_kb_jobs?order=created_at.desc&limit=50')
    return res.json({ ok: true, jobs: r.ok ? await r.json() : [] })
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).end()
  }

if (action === 'ai-db-lookup') {
    const {id,query}=req.body||{}
    if(!UUID_RE.test(id||'')||typeof query!=='string'||!query.trim()||query.length>180)
      return res.status(400).json({error:'请输入院校和项目名称。'})
    const dr=await supabaseRest(env,'/rest/v1/gpaway_kb_documents?id=eq.'+id+
      '&review_status=eq.published&status=eq.indexed&deleted_at=is.null&select=metadata&limit=1')
    if(!dr.ok)return res.status(503).json({error:'暂时无法核对资料。'})
    const [doc]=await dr.json()
    if(doc?.metadata?.format!=='graduate-v1'||!/^[a-f0-9]{64}$/.test(doc.metadata.bundle))
      return res.status(409).json({error:'此索引尚未发布或版本已变更，请刷新列表。'})
    const {schools,programs}=await require('./graduate-index').graduateSearch(env,{
      query:query.trim(),limit:3,requiredBundle:doc.metadata.bundle
    })
    return res.json({ok:true,schools:schools.map(s=>s.name),programs:programs.map(p=>({
      school:p.school,program:p.name,degree:p.degree,intake:p.intake,checked:p.checked,
      academic:p.academic,prerequisites:p.prerequisites,deadline:p.deadline,fee:p.fee,currency:p.currency,feeBasis:p.feeBasis,
      gre:p.gre,gmat:p.gmat,ielts:p.ielts,toefl:p.toefl,experience:p.experience,other:p.other,notes:p.notes,
      supplements:p.supplements.slice(0,6),references:p.references.slice(0,10),
      candidates:p.candidates.slice(0,16).map(({code,cn,en,credits,reason,strength,requirement})=>({code,cn,en,credits,reason,strength,requirement}))
    }))})
  }

  if (action === 'ai-db-upload') {
    const { fileName, mimeType, base64, title, sourceUrl, applicableYear, docType, idempotencyKey } = req.body || {}
    if (!fileName || typeof base64 !== 'string' || !base64.length) {
      return res.status(400).json({ error: '请选择有效的文件。' })
    }
    if(referenceOnly(fileName))return res.status(400).json({error:'这是清单或校验文件。请上传包含申请要求的正文或表格。'})
    const ext = path.extname(String(fileName)).toLowerCase()
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return res.status(400).json({ error: `不支持的格式 ${ext}，支持 PDF、DOCX、XLSX、CSV、TXT、Markdown、JSON。` })
    }
    const cleanBase64 = base64.replace(/^data:[^;]+;base64,/, '')
    const buffer = Buffer.from(cleanBase64, 'base64')
    if (!buffer.length || buffer.length > 20 * 1024 * 1024) {
      return res.status(400).json({ error: '文件大小必须在 1 字节至 20 MB 之间。' })
    }
    const typeInfo = detectFileType(fileName, mimeType)
    const docId = randomUUID()
    const safeName = String(fileName).replace(/[^\w.\-\u4e00-\u9fff ]/g, '_').slice(0, 180)
    const storagePath = kbStoragePath(docId, 1, safeName)

    await uploadBufferToKbBucket(env, storagePath, buffer, typeInfo.mime)

    const docIns = await supabaseRest(env, '/rest/v1/gpaway_kb_documents', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: {
        id: docId,
        title: String(title || safeName.replace(/\.[^.]+$/, '')).slice(0, 220),
        doc_type: DOC_TYPES.includes(docType) ? docType : 'general',
        file_name: safeName,
        mime_type: typeInfo.mime,
        file_size: buffer.length,
        storage_path: storagePath,
        source_url: sourceUrl && /^https?:\/\//i.test(sourceUrl) ? sourceUrl : null,
        applicable_year: applicableYear ? String(applicableYear).slice(0, 32) : null,
        status: 'uploaded',
        review_status: 'pending_review',
        current_version: 1,
        created_by: adminName,
        updated_by: adminName
      }
    })
    if (!docIns.ok) return res.status(503).json({ error: '创建资料记录失败。' })

    const jobId = randomUUID()
    const idem = idempotencyKey ? String(idempotencyKey).slice(0, 120) : `ingest:${docId}:v1`
    await supabaseRest(env, '/rest/v1/gpaway_kb_jobs', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates' },
      body: {
        id: jobId,
        document_id: docId,
        idempotency_key: idem,
        job_type: 'ingest',
        status: 'queued',
        progress_pct: 5,
        stage: 'queued',
        stage_message: '已接收文件，准备解析归档'
      }
    })

    const result = await processDocumentJob(env, {
      documentId: docId,
      versionNo: 1,
      buffer,
      fileName: safeName,
      mimeType: typeInfo.mime,
      storagePath,
      admin: adminName,
      jobId
    })
    return res.json({ ok: result.ok, documentId: docId, jobId, result })
  }

  if (action === 'ai-db-text') {
    const { title, text, sourceUrl, applicableYear, docType, category, tags } = req.body || {}
    if (!String(text || '').trim()) return res.status(400).json({ error: '请输入资料正文内容。' })
    const docId = randomUUID()
    const cleanTitle = String(title || '文本录入资料').trim().slice(0, 220)
    await supabaseRest(env, '/rest/v1/gpaway_kb_documents', {
      method: 'POST',
      body: {
        id: docId,
        title: cleanTitle,
        doc_type: DOC_TYPES.includes(docType) ? docType : 'general',
        category: category ? String(category).slice(0, 60) : '文本录入',
        file_name: 'manual-entry.txt',
        mime_type: 'text/plain',
        file_size: Buffer.byteLength(String(text), 'utf8'),
        source_url: sourceUrl && /^https?:\/\//i.test(sourceUrl) ? sourceUrl : null,
        applicable_year: applicableYear ? String(applicableYear).slice(0, 32) : null,
        tags: Array.isArray(tags) ? tags.map(String).slice(0, 12) : [],
        status: 'uploaded',
        review_status: 'pending_review',
        current_version: 1,
        created_by: adminName,
        updated_by: adminName
      }
    })
    const jobId = randomUUID()
    await supabaseRest(env, '/rest/v1/gpaway_kb_jobs', {
      method: 'POST',
      body: { id: jobId, document_id: docId, idempotency_key: `text:${docId}:v1`, job_type: 'ingest', status: 'queued', progress_pct: 5, stage: 'queued', stage_message: '准备自动识别并建立索引' }
    })
    const result = await processDocumentJob(env, {
      documentId: docId,
      versionNo: 1,
      rawTextOverride: String(text),
      fileName: 'manual-entry.txt',
      admin: adminName,
      jobId
    })
    return res.json({ ok: result.ok, documentId: docId, jobId, result })
  }

  if (action === 'ai-db-update') {
    const { id, title, docType, category, summary, tags, applicableYear, sourceUrl, structuredRecords } = req.body || {}
    if (!UUID_RE.test(id || '')) return res.status(400).json({ error: '无效资料 ID。' })
    const patch = { updated_by: adminName, updated_at: new Date().toISOString() }
    if (title !== undefined) patch.title = String(title).trim().slice(0, 220)
    if (docType && DOC_TYPES.includes(docType)) patch.doc_type = docType
    if (category !== undefined) patch.category = String(category).trim().slice(0, 60)
    if (summary !== undefined) patch.summary = String(summary).trim().slice(0, 800)
    if (Array.isArray(tags)) patch.tags = tags.map(t => String(t).trim()).filter(Boolean).slice(0, 12)
    if (applicableYear !== undefined) patch.applicable_year = applicableYear ? String(applicableYear).slice(0, 32) : null
    if (sourceUrl !== undefined) patch.source_url = sourceUrl && /^https?:\/\//i.test(sourceUrl) ? sourceUrl : null

    const r = await supabaseRest(env, `/rest/v1/gpaway_kb_documents?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: patch
    })
    if (!r.ok) return res.status(503).json({ error: '保存修改失败。' })
    if (Array.isArray(structuredRecords)) {
      for (const rec of structuredRecords) {
        if (!UUID_RE.test(rec?.id || '')) continue
        await supabaseRest(env, `/rest/v1/gpaway_kb_structured_records?id=eq.${encodeURIComponent(rec.id)}&document_id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: {
            institution: rec.institution ?? null,
            program_name: rec.program_name ?? null,
            applicable_year: rec.applicable_year ?? null,
            gpa_requirement_raw: rec.gpa_requirement_raw ?? null,
            gpa_4_scale: rec.gpa_4_scale ?? null,
            gpa_conversion_source: rec.gpa_conversion_source ?? null,
            wku_candidate_code: rec.wku_candidate_code ?? null,
            verification_status: ['verified', 'pending_review', 'unverified', 'conflict'].includes(rec.verification_status) ? rec.verification_status : 'verified'
          }
        }).catch(() => {})
      }
    }
    return res.json({ ok: true })
  }

  if (action === 'ai-db-replace') {
    const { id, fileName, mimeType, base64, rawText } = req.body || {}
    if (!UUID_RE.test(id || '')) return res.status(400).json({ error: '无效资料 ID。' })
    const curRes = await supabaseRest(env, `/rest/v1/gpaway_kb_documents?id=eq.${encodeURIComponent(id)}&limit=1`)
    const [doc] = curRes.ok ? await curRes.json() : []
    if (!doc) return res.status(404).json({ error: '资料不存在。' })
    if (doc.metadata?.format==='graduate-v1') return res.status(409).json({error:'请另行导入文档，已校验的项目索引不能用普通文件覆盖。'})
    const nextVer = (Number(doc.current_version) || 1) + 1
    let buffer = null
    let storagePath = null
    if (typeof base64 === 'string' && base64.length) {
      buffer = Buffer.from(base64.replace(/^data:[^;]+;base64,/, ''), 'base64')
      const safeName = String(fileName || doc.file_name || 'file').replace(/[^\w.\-\u4e00-\u9fff ]/g, '_').slice(0, 180)
      storagePath = kbStoragePath(id, nextVer, safeName)
      await uploadBufferToKbBucket(env, storagePath, buffer, detectFileType(safeName, mimeType).mime)
    }
    const jobId = randomUUID()
    await supabaseRest(env, '/rest/v1/gpaway_kb_jobs', {
      method: 'POST',
      body: { id: jobId, document_id: id, idempotency_key: `replace:${id}:v${nextVer}`, job_type: 'replace', status: 'queued', progress_pct: 5, stage: 'queued', stage_message: `准备处理新版本 v${nextVer}` }
    })
    const result = await processDocumentJob(env, {
      documentId: id,
      versionNo: nextVer,
      buffer,
      rawTextOverride: buffer ? null : String(rawText || ''),
      fileName: fileName || doc.file_name,
      mimeType: mimeType || doc.mime_type,
      storagePath,
      admin: adminName,
      jobId
    })
    return res.json({ ok: result.ok, versionNo: nextVer, result })
  }

  if (action === 'ai-db-publish' || action === 'ai-db-review') {
    const { ids, id, decision = 'publish' } = req.body || {}
    const targets = (Array.isArray(ids) ? ids : id ? [id] : []).filter(x => UUID_RE.test(String(x || '')))
    if (!targets.length) return res.status(400).json({ error: '请选择至少一条资料。' })
    const nowIso = new Date().toISOString()
    for (const docId of targets) {
      const dr = await supabaseRest(env, `/rest/v1/gpaway_kb_documents?id=eq.${encodeURIComponent(docId)}&limit=1`)
      const [doc] = dr.ok ? await dr.json() : []
      if (!doc) continue
      const publishFlag = decision === 'publish' || decision === 'approve'
      if(publishFlag && doc.status!=='indexed')return res.status(409).json({error:'资料尚未成功建立索引，请先检查解析结果。'})
      await supabaseRest(env, `/rest/v1/gpaway_kb_documents?id=eq.${encodeURIComponent(docId)}`, {
        method: 'PATCH',
        body: {
          review_status: publishFlag ? 'published' : decision === 'reject' ? 'rejected' : 'draft',
          ...(publishFlag ? { published_at: nowIso } : {}),
          updated_by: adminName,
          updated_at: nowIso
        }
      })
      // Strictly ensure ONLY current_version is published
      await supabaseRest(env, `/rest/v1/gpaway_kb_chunks?document_id=eq.${encodeURIComponent(docId)}`, {
        method: 'PATCH',
        body: { published: false }
      })
      await supabaseRest(env, `/rest/v1/gpaway_kb_structured_records?document_id=eq.${encodeURIComponent(docId)}`, {
        method: 'PATCH',
        body: { published: false }
      })
      if (publishFlag) {
        await supabaseRest(env, `/rest/v1/gpaway_kb_chunks?document_id=eq.${encodeURIComponent(docId)}&version_no=eq.${doc.current_version}`, {
          method: 'PATCH',
          body: { published: true }
        })
        await supabaseRest(env, `/rest/v1/gpaway_kb_structured_records?document_id=eq.${encodeURIComponent(docId)}&version_no=eq.${doc.current_version}`, {
          method: 'PATCH',
          body: { published: true, verification_status: 'verified' }
        })
      }
    }
    return res.json({ ok: true, count: targets.length })
  }

  if (action === 'ai-db-delete') {
    const { ids, id } = req.body || {}
    const targets = (Array.isArray(ids) ? ids : id ? [id] : []).filter(x => UUID_RE.test(String(x || '')))
    if (!targets.length) return res.status(400).json({ error: '请选择至少一条资料。' })
    const nowIso = new Date().toISOString()
    for (const docId of targets) {
      await supabaseRest(env, `/rest/v1/gpaway_kb_documents?id=eq.${encodeURIComponent(docId)}`, {
        method: 'PATCH', body: { deleted_at: nowIso, review_status: 'draft', updated_by: adminName, updated_at: nowIso }
      })
      await supabaseRest(env, `/rest/v1/gpaway_kb_chunks?document_id=eq.${encodeURIComponent(docId)}`, {
        method: 'PATCH', body: { published: false }
      })
      await supabaseRest(env, `/rest/v1/gpaway_kb_structured_records?document_id=eq.${encodeURIComponent(docId)}`, {
        method: 'PATCH', body: { published: false }
      })
    }
    return res.json({ ok: true, count: targets.length })
  }

  if (action === 'ai-db-rollback') {
    const { id, versionNo } = req.body || {}
    if (!UUID_RE.test(id || '') || !Number.isInteger(Number(versionNo))) return res.status(400).json({ error: '参数无效。' })
    const vr = await supabaseRest(env, `/rest/v1/gpaway_kb_versions?document_id=eq.${encodeURIComponent(id)}&version_no=eq.${Number(versionNo)}&limit=1`)
    const [ver] = vr.ok ? await vr.json() : []
    if (!ver) return res.status(404).json({ error: '目标历史版本不存在。' })
    await supabaseRest(env, `/rest/v1/gpaway_kb_documents?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { current_version: Number(versionNo), summary: ver.summary, updated_by: adminName, updated_at: new Date().toISOString() }
    })
    await supabaseRest(env, `/rest/v1/gpaway_kb_chunks?document_id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: { published: false } })
    await supabaseRest(env, `/rest/v1/gpaway_kb_chunks?document_id=eq.${encodeURIComponent(id)}&version_no=eq.${Number(versionNo)}`, { method: 'PATCH', body: { published: true } })
    await supabaseRest(env, `/rest/v1/gpaway_kb_structured_records?document_id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: { published: false } })
    await supabaseRest(env, `/rest/v1/gpaway_kb_structured_records?document_id=eq.${encodeURIComponent(id)}&version_no=eq.${Number(versionNo)}`, { method: 'PATCH', body: { published: true } })
    return res.json({ ok: true, currentVersion: Number(versionNo) })
  }

  if (action === 'ai-db-retry') {
    const { id } = req.body || {}
    if (!UUID_RE.test(id || '')) return res.status(400).json({ error: '无效资料 ID。' })
    const dr = await supabaseRest(env, `/rest/v1/gpaway_kb_documents?id=eq.${encodeURIComponent(id)}&limit=1`)
    const [doc] = dr.ok ? await dr.json() : []
    if (!doc) return res.status(404).json({ error: '资料不存在。' })
    if(doc.status!=='failed'||doc.metadata?.format==='graduate-v1')return res.status(409).json({error:'仅失败的普通文档可重试。'})
    const jobId = randomUUID()
    await supabaseRest(env, '/rest/v1/gpaway_kb_jobs', {
      method: 'POST',
      body: { id: jobId, document_id: id, idempotency_key: `retry:${id}:${Date.now()}`, job_type: 'reparse', status: 'queued', progress_pct: 5, stage: 'queued', stage_message: '正在重试解析与索引' }
    })
    const result = await processDocumentJob(env, {
      documentId: id,
      versionNo: doc.current_version || 1,
      storagePath: doc.storage_path,
      fileName: doc.file_name,
      mimeType: doc.mime_type,
      admin: adminName,
      jobId
    })
    return res.json({ ok: result.ok, result })
  }

  if (action === 'ai-db-reindex') {
    const jobId = randomUUID()
    await supabaseRest(env, '/rest/v1/gpaway_kb_jobs', {
      method: 'POST',
      body: { id: jobId, job_type: 'reindex_all', status: 'queued', progress_pct: 5, stage: 'queued', stage_message: '正在启动全局向量重新索引' }
    })
    const result = await reindexAllChunks(env, { admin: adminName, jobId })
    return res.json({ ok: result.ok, jobId, result })
  }

  if (action === 'ai-db-rules') {
    const { auto_archive, auto_publish_low_risk, require_review_categories, require_review_on_conflict, require_review_on_privacy } = req.body || {}
    const patch = { updated_by: adminName, updated_at: new Date().toISOString() }
    if (typeof auto_archive === 'boolean') patch.auto_archive = auto_archive
    if (typeof auto_publish_low_risk === 'boolean') patch.auto_publish_low_risk = auto_publish_low_risk
    if (Array.isArray(require_review_categories)) patch.require_review_categories = require_review_categories.filter(c => DOC_TYPES.includes(c))
    if (typeof require_review_on_conflict === 'boolean') patch.require_review_on_conflict = require_review_on_conflict
    if (typeof require_review_on_privacy === 'boolean') patch.require_review_on_privacy = require_review_on_privacy
    const r = await supabaseRest(env, '/rest/v1/gpaway_kb_rules?singleton=eq.true', {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: patch
    })
    if (!r.ok) return res.status(503).json({ error: '规则保存失败。' })
    const [rules] = await r.json()
    return res.json({ ok: true, rules })
  }

  return res.status(400).json({ error: '不支持的 AI 数据库管理操作。' })
}

module.exports = { handleAdminAiDb }