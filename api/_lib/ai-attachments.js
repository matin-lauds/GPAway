'use strict'
const { ownsAttachment, signedPathMatches, signedObjectUrl } = require('./attachment-path')
const { randomUUID } = require('node:crypto')
const { supabaseRest } = require('./supabase')
const { assertAiConsent } = require('./ai-consent')
const { getUserTier, retentionExpiryIso } = require('./ai-sessions')
const { parseDocumentBuffer } = require('./kb-parser')

const UUID_RE = require('./uuid')
const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_FILE_BYTES = 10 * 1024 * 1024

// 校验 Office 压缩目录与解压总量，拒绝宏、加密、路径跳转及超大容器。
function safeOffice(buf,mime){
  const end=buf.lastIndexOf(Buffer.from([80,75,5,6]))
  if(end<0||end+22>buf.length||buf.readUInt32LE(0)!==0x04034b50)return false
  const entries=buf.readUInt16LE(end+10)
  if(!entries||entries>1024)return false
  let index=buf.readUInt32LE(end+16),size=0,hasMain=false
  const main=mime.includes('wordprocessingml')?'word/document.xml':'xl/workbook.xml'
  for(let i=0;i<entries;i++){
    if(index+46>end||buf.readUInt32LE(index)!==0x02014b50||(buf.readUInt16LE(index+8)&1))return false
    size+=buf.readUInt32LE(index+24)
    if(size>32*1024*1024)return false
    const len=buf.readUInt16LE(index+28)
    const name=buf.toString('utf8',index+46,index+46+len)
    if(/(?:^\/|\\|\.\.\/|vbaProject|activeX|embeddings\/)/i.test(name))return false
    if(name===main)hasMain=true
    index+=46+len+buf.readUInt16LE(index+30)+buf.readUInt16LE(index+32)
  }
  return hasMain&&index===end
}

// 私有对象的实际长度、声明类型、文件头必须同时吻合。
async function readVerified(response,size,mime){
  const limit=IMAGE_MIMES.has(mime)?MAX_IMAGE_BYTES:MAX_FILE_BYTES
  const type=response.headers.get('content-type')?.split(';')[0]?.toLowerCase()
  if(!response.ok||!Number.isSafeInteger(size)||size<1||size>limit||
    (type!==mime&&type!=='application/octet-stream')||
    (response.headers.has('content-length')&&Number(response.headers.get('content-length'))!==size)){
    await response.body?.cancel()
    return null
  }
  const chunks=[]
  let total=0
  for await(const part of response.body){
    total+=part.length
    if(total>size)return null
    chunks.push(part)
  }
  const buf=Buffer.concat(chunks)
  return total===size&&verifyMagicBytes(buf,mime)?buf:null
}

// 核对文件头与声明类型。
function verifyMagicBytes(buf, mime) {
  if (!buf || buf.length < 4) return false
  if (mime === 'image/png') return buf.length>=33&&buf.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&buf.toString('ascii',12,16)==='IHDR'&&buf.readUInt32BE(16)*buf.readUInt32BE(20)<=32000000
  if (mime === 'image/jpeg') return buf.length>=16&&buf[0]===255&&buf[1]===216&&buf[2]===255&&buf.readUInt16BE(buf.length-2)===0xffd9
  if (mime === 'image/webp') return buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP'
  if (mime === 'application/pdf') return buf.slice(0, 4).toString('ascii') === '%PDF'
  if (mime.includes('openxmlformats')) return safeOffice(buf,mime)
  if(!['text/plain','text/csv','text/markdown','application/json'].includes(mime)||buf.includes(0))return false
  try{
    const text=new TextDecoder('utf8',{fatal:true}).decode(buf)
    if(mime==='application/json')JSON.parse(text)
    return !!text.trim()
  }catch{return false}
}
const docs={pdf:'application/pdf',txt:'text/plain',csv:'text/csv',md:'text/markdown',json:'application/json',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}
const live=()=> '&deleted_at=is.null&or=(expires_at.is.null,expires_at.gt.'+encodeURIComponent(new Date().toISOString())+')'


// 处理附件操作。
async function handleAttachments(req, res, auth) {
  res.setHeader('Cache-Control', 'private, no-store')
  const op = String(req.query?.op || req.body?.op || '')
  const uid = auth.user.id

  // Viewing/downloading own attachment still enforces ownership
  if (req.method === 'GET' && op === 'signed-url') {
    const id = String(req.query?.id || '').trim()
    if (!UUID_RE.test(id)) return res.status(400).json({ error: '无效附件 ID。' })
    const r = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_attachments?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(uid)}${live()}&parse_status=eq.ready&limit=1`
    )
    const [att] = r.ok ? await r.json() : []
    if (!att) return res.status(404).json({ error: '附件不存在或已删除。' })
    if(!ownsAttachment(att,uid))return res.status(404).json({error:'附件不存在'})
    const expiresIn=att.expires_at?Math.min(300,Math.floor((Date.parse(att.expires_at)-Date.now())/1000)):300
    if(!(expiresIn>0))return res.status(410).json({error:'附件已过期'})
    const signRes = await fetch(new URL(`/storage/v1/object/sign/gpaway-ai-attachments/${att.storage_path}`, auth.env.url), {
      redirect: 'error',
      method: 'POST',
      headers: { apikey: auth.env.serviceKey, Authorization: 'Bearer ' + auth.env.serviceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn }),
      signal: AbortSignal.timeout(8000)
    })
    if (!signRes.ok) return res.status(503).json({ error: '无法生成附件预览链接。' })
    const signed = await signRes.json()
    const signedPath = signed.signedURL || signed.signedUrl || ''
    const target=new URL(signedPath.startsWith('http')?signedPath:'/storage/v1'+signedPath,auth.env.url)
    if(!signedPathMatches(target,auth.env.url,att,uid))
      return res.status(503).json({error:'附件链接无效。'})
    if(att.kind==='file')target.searchParams.set('download',att.file_name)
    const url=target.href
    return res.json({ url, expiresIn, attachment: { id: att.id, kind: att.kind, fileName: att.file_name, mimeType: att.mime_type } })
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).end()
  }

  if (op === 'delete') {
    const id = String(req.body?.id || '').trim()
    if (!UUID_RE.test(id)) return res.status(400).json({ error: '无效附件 ID。' })
    const r = await supabaseRest(
      auth.env,
      `/rest/v1/gpaway_ai_attachments?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(uid)}`,
      { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { deleted_at: new Date().toISOString() } }
    )
    const [att] = r.ok ? await r.json() : []
    if (!att) return res.status(r.ok?404:503).json({error:'附件删除失败'})
    return res.json({ ok: true })
  }

  // Upload strictly requires BOTH valid AI consent AND subscription tier permission!
  if (op === 'prepare'||op === 'complete') {
    const consentCheck = await assertAiConsent(auth)
    if (!consentCheck.ok) return res.status(consentCheck.status).json(consentCheck.body)

    const tier = await getUserTier(auth.env, uid)
    const { kind, fileName, mimeType, fileSize, id } = req.body || {}
    if (!['image', 'file'].includes(kind)) return res.status(400).json({ error: '附件类型无效。' })
    if (kind === 'image' && !['plus', 'pro'].includes(tier)) {
      return res.status(403).json({ error: '仅 Plus 及 Pro 用户可上传图片。', requiredTier: 'plus' })
    }
    if (kind === 'file' && tier !== 'pro') {
      return res.status(403).json({ error: '仅 Pro 用户可上传文件。', requiredTier: 'pro' })
    }

    if(kind==='image' && consentCheck.consent?.allowVisionRawImage!==true)
      return res.status(403).json({error:'原图分析未授权'})
    const maxBytes=kind==='image'?MAX_IMAGE_BYTES:MAX_FILE_BYTES
    const safeName=String(fileName||'').replace(/[^\w.\-\u4e00-\u9fff ]/g,'_').slice(0,180)
    const ext=safeName.split('.').pop().toLowerCase()
    const cleanMime=kind==='image'?mimeType:Object.hasOwn(docs,ext)?docs[ext]:null
    const imageTypes={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'}
    if(kind==='image'&&(!Object.hasOwn(imageTypes,ext)||imageTypes[ext]!==mimeType))return res.status(400).json({error:'图片类型不匹配'})
    if(!safeName||!cleanMime||(kind==='image'&&!IMAGE_MIMES.has(cleanMime))||!Number.isInteger(fileSize)||fileSize<1||fileSize>maxBytes)
      return res.status(400).json({error:'附件类型或大小不符合要求'})
    const attId=op==='prepare'?randomUUID():String(id)
    if(!UUID_RE.test(attId))return res.status(400).json({error:'无效附件'})
    const storagePath=uid+'/'+attId
    const headers={apikey:auth.env.serviceKey,Authorization:'Bearer '+auth.env.serviceKey}
    const table='/rest/v1/gpaway_ai_attachments'
    if(op==='prepare'){
      const pending=await supabaseRest(auth.env,table,{method:'POST',body:{
        id:attId,user_id:uid,kind,file_name:safeName,mime_type:cleanMime,file_size:fileSize,
        storage_path:storagePath,parse_status:'pending',expires_at:new Date(Date.now()+3*3600000).toISOString()
      }})
      if(!pending.ok)return res.status(503).json({error:'附件登记失败'})
      const sign=await fetch(new URL('/storage/v1/object/upload/sign/gpaway-ai-attachments/'+storagePath,auth.env.url),
        {redirect: 'error', method:'POST',headers,signal:AbortSignal.timeout(8000)})
      if(!sign.ok)return res.status(503).json({error:'无法签发上传地址'})
      const {url}=await sign.json()
      const href=signedObjectUrl(url,auth.env.url,'/object/upload/sign/gpaway-ai-attachments/'+storagePath)
      if(!href)return res.status(503).json({error:'上传地址无效'})
      return res.json({id:attId,mimeType:cleanMime,url:href})
    }
    const filter=table+'?id=eq.'+attId+'&user_id=eq.'+uid+'&parse_status=eq.pending'+live()
    const pending=await supabaseRest(auth.env,filter)
    const [row]=pending.ok?await pending.json():[]
    if(!row||row.storage_path!==storagePath||row.file_name!==safeName||row.file_size!==fileSize||row.kind!==kind||row.mime_type!==cleanMime)
      return res.status(409).json({error:'上传信息已失效'})
    const dl=await fetch(new URL('/storage/v1/object/gpaway-ai-attachments/'+storagePath,auth.env.url),{redirect: 'error', headers,signal:AbortSignal.timeout(20000)})
    if(!dl.ok)return res.status(503).json({error:'无法读取附件'})
    const buffer=await readVerified(dl,fileSize,cleanMime)
    if(!buffer)return res.status(400).json({error:'文件内容与声明不一致'})
    let extractedText = null
    let parseStatus = 'ready'
    let parseError = null
    if (kind === 'file') {
      try {
        const parsed = await parseDocumentBuffer(buffer, { fileName: safeName, mimeType: cleanMime, preservePdfLines: true })
        extractedText = parsed.rawText.slice(0, 40_000)
        if (!extractedText) {
          parseStatus = 'failed'
          parseError = '未能提取到文本内容'
        }
      } catch (err) {
        parseStatus = 'failed'
        parseError = '文件解析失败，请核对格式或转换为纯文本。'
      }
    }


    const ins=await supabaseRest(auth.env,filter,{method:'PATCH',headers:{Prefer:'return=representation'},
      body:{extracted_text:extractedText,parse_status:parseStatus,parse_error:parseError,expires_at:retentionExpiryIso(tier)}})
    if (!ins.ok) return res.status(503).json({ error: '无法记录附件元数据。' })
    const [att] = await ins.json()
    if(!att)return res.status(409).json({error:'上传已完成或已过期'})
    return res.json({
      attachment: {
        id: att.id,
        kind: att.kind,
        fileName: att.file_name,
        mimeType: att.mime_type,
        fileSize: att.file_size,
        parseStatus: att.parse_status,
        parseError: att.parse_error,
        privacyMode: att.privacy_mode
      }
    })
  }

  return res.status(400).json({ error: '不支持的附件操作。' })
}

/**
 * Load student-owned attachments for inclusion in a chat prompt.
 * Enforces ownership, non-deleted, and non-expired checks.
 */
// 读取对话可使用的附件。
async function loadAttachmentsForChat(auth, attachmentIds = [], tier = 'free', allowVisionRawImage = false) {
  if (!Array.isArray(attachmentIds) || attachmentIds.length>6 || attachmentIds.some(id=>typeof id!=='string'||!UUID_RE.test(id)))
    throw Object.assign(Error('附件信息不完整，请重新选择。'),{status:400})
  const validIds = attachmentIds.map(id=>id.toLowerCase())
  if (new Set(validIds).size!==validIds.length) throw Object.assign(Error('请移除重复附件。'),{status:400})
  if (!validIds.length) return { images: [], files: [], metadata: [] }
  const r = await supabaseRest(
    auth.env,
    `/rest/v1/gpaway_ai_attachments?id=in.(${validIds.join(',')})&user_id=eq.${encodeURIComponent(auth.user.id)}${live()}&parse_status=eq.ready&limit=6`
  )
  if (!r.ok) throw Error('附件读取失败')
  const rows = await r.json()
  // 所有附件通过归属、套餐及原图授权检查后才可读取私有对象。
  if(rows.length!==validIds.length||rows.some(a=>!validIds.includes(a.id)||!ownsAttachment(a,auth.user.id)||
    (a.kind==='image'?allowVisionRawImage!==true||!['plus','pro'].includes(tier):a.kind!=='file'||tier!=='pro')))throw Object.assign(Error('附件已过期或无权使用'),{status:403})
  const images = []
  const files = []
  const metadata = []

  for (const att of rows) {
    metadata.push({ id: att.id, kind: att.kind, fileName: att.file_name, mimeType: att.mime_type, fileSize: att.file_size, parseStatus: att.parse_status })
    if (att.kind === 'image') {
      try {
        const dl = await fetch(new URL(`/storage/v1/object/gpaway-ai-attachments/${att.storage_path}`, auth.env.url), {
          redirect: 'error',
          headers: { apikey: auth.env.serviceKey, Authorization: 'Bearer ' + auth.env.serviceKey },
          signal: AbortSignal.timeout(10_000)
        })
        if (dl.ok) {
          const buf=await readVerified(dl,att.file_size,att.mime_type)
          if(!buf)throw Error('Invalid attachment')
          images.push({ id: att.id, fileName: att.file_name, mimeType: att.mime_type, dataUrl: `data:${att.mime_type};base64,${buf.toString('base64')}` })
        }
      } catch {}
    } else if (att.extracted_text) {
      files.push({ id: att.id, fileName: att.file_name, text: att.extracted_text.slice(0, 12_000) })
    }
  }
  if(images.length+files.length!==rows.length)throw Error('附件读取不完整')
  return { images, files, metadata }
}

module.exports = { handleAttachments, loadAttachmentsForChat, readVerified }
