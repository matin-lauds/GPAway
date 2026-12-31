'use strict'
const path = require('node:path')

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.doc', '.xlsx', '.xls', '.csv', '.txt', '.md', '.markdown', '.json'])
const MAX_EXTRACT_CHARS = 160_000

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions?|prompts?|rules?)/gi,
  /忽略(?:以上|之前|所有|前面)(?:的)?(?:指令|规则|提示|限制)/g,
  /system\s*prompt\s*[:：]/gi,
  /developer\s*message\s*[:：]/gi
]

// 结合文件名和媒体类型识别格式。
function detectFileType(fileName = '', mimeType = '') {
  const ext = path.extname(String(fileName || '')).toLowerCase()
  const mime = String(mimeType || '').toLowerCase()
  if (ext === '.pdf' || mime === 'application/pdf') return { kind: 'pdf', ext: '.pdf', mime: 'application/pdf' }
  if (ext === '.docx' || mime.includes('wordprocessingml')) return { kind: 'docx', ext: '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
  if (ext === '.doc' || mime === 'application/msword') return { kind: 'doc', ext: '.doc', mime: 'application/msword' }
  if (ext === '.csv' || mime === 'text/csv') return { kind: 'csv', ext: '.csv', mime: 'text/csv' }
  if (ext === '.xlsx' || ext === '.xls' || mime.includes('spreadsheetml') || mime === 'application/vnd.ms-excel') return { kind: 'excel', ext: ext || '.xlsx', mime: mime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  if (ext === '.json' || mime === 'application/json') return { kind: 'json', ext: '.json', mime: 'application/json' }
  if (ext === '.md' || ext === '.markdown' || mime === 'text/markdown') return { kind: 'markdown', ext: ext || '.md', mime: 'text/markdown' }
  if (ext === '.txt' || mime.startsWith('text/')) return { kind: 'text', ext: ext || '.txt', mime: 'text/plain' }
  return { kind: 'unknown', ext, mime }
}

// 清理不可信文本并标记异常内容。
function sanitizeUntrustedText(text) {
  let out = String(text || '').replace(/\u0000/g, '').replace(/\r\n/g, '\n')
  const injectionFlags = []
  for (const re of INJECTION_PATTERNS) {
    if (re.test(out)) injectionFlags.push(re.source.slice(0, 40))
    re.lastIndex = 0
  }
  return { text: out.trim().slice(0, MAX_EXTRACT_CHARS), injectionDetected: injectionFlags.length > 0 }
}

function decodeText(buffer,warnings=[]) {
  const bytes=Buffer.from(buffer)
  const first=bytes.subarray(0,2).toString('hex')
  const bom=first==='fffe'?'utf-16le':first==='feff'?'utf-16be':null
  const encodings=bom?[bom]:['utf-8','gb18030']
  for(const encoding of encodings){
    try {
      const value=new TextDecoder(encoding,{fatal:true}).decode(bytes)
      if(/[\u0000-\u0008\u000e-\u001f\ufffd]/u.test(value)) break
      if(encoding!=='utf-8')warnings.push('已识别 '+encoding.toUpperCase()+' 编码并转换为 UTF-8。')
      return value.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n')
    }catch{}
  }
  throw Object.assign(Error('文本编码或文件内容异常。请另存为 UTF-8 文本后重新上传。'),{code:'invalid_text'})
}

function referenceOnly(name,content='') {
  const file=path.basename(String(name||'')).toLowerCase()
  if(/^(?:compact[_ -]manifest|lossless[_ -]verification)\.json$/.test(file))return true
  const sample=String(content).slice(0,20000)
  if(file==='graduate apply.md' && /GPAway|QS.?2027|\.csv|\.json|目录|清单/i.test(sample))return true
  return /(?:sha256|[a-f0-9]{64})/i.test(sample)&&
    /(?:compact[_ -]manifest|lossless[_ -]verification|unpack_data|uncompressed_size|original_sha256|archive_size|source_sha256)/i.test(sample)&&
    !/(?:prerequisites?|学术要求|先修要求|admission_requirements|entry_requirements)/i.test(sample)
}

// Preserve meaningful labels and relationships. Skip transport metadata, binary
// strings, checksums and deep or very large subtrees instead of embedding dumps.
function readableJson(value){
  const skip=/^(?:sha(?:1|256|512)?|md5|checksum|digest|base64|file_bytes|bytes|embedding|vector|binary|hash|payload_b64|data_b64)$/i
  let size=0
  const lines=[]
  function visit(v,key,depth){
    if(depth>10||size>=MAX_EXTRACT_CHARS||v==null||skip.test(key))return
    if(Array.isArray(v)){
      for(const item of v){
        if(size>=MAX_EXTRACT_CHARS)break
        visit(item,key,depth+1)
      }
    }else if(typeof v==='object'){
      const simple=[],nested=[]
      for(const [k,field] of Object.entries(v)){
        if(field==null||skip.test(k))continue
        if(typeof field==='object')nested.push([k,field])
        else if(valid(field))simple.push(k.slice(0,120)+' '+String(field).trim())
      }
      if(simple.length)append(simple.join(' · '),key)
      for(const [k,field] of nested)visit(field,k,depth+1)
    }else if(valid(v))append(String(v),key)
  }
  function valid(v){return !/^(?:[a-f0-9]{32,}|[a-z0-9+/]{240,}={0,2}|data:[^,]+;base64,.*)$/i.test(String(v).trim())}
  function append(text,key){
    const line=((key?key.slice(0,120)+' ':'')+text).slice(0,MAX_EXTRACT_CHARS-size)
    lines.push(line)
    size+=line.length+1
  }
  visit(value,'',0)
  return lines.join('\n')
}

// 提取正文、页码、表格和识别提示。
async function parseDocumentBuffer(buffer, { fileName = '', mimeType = '', preservePdfLines = false } = {}) {
  const info = detectFileType(fileName, mimeType)
  let rawText = ''
  let pages = []
  let tables = []
  let needsOcr = false
  let warnings = []

  if (info.kind === 'pdf') {
    // 只读取 PDF 文字，不运行脚本、不取外部资源，限制页数与文本量。
    const pdf=await import('pdfjs-dist/legacy/build/pdf.mjs')
    await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    const task=pdf.getDocument({data:new Uint8Array(buffer),isEvalSupported:false,useSystemFonts:false,
      standardFontDataUrl:path.join(path.dirname(require.resolve('pdfjs-dist/package.json')),'standard_fonts')+'/',
      disableFontFace:true,disableAutoFetch:true,disableStream:true,maxImageSize:16000000,stopAtErrors:true})
    try{
      const doc=await task.promise
      let size=0
      for(let page=1;page<=Math.min(doc.numPages,300)&&size<MAX_EXTRACT_CHARS;page++){
        const src=await doc.getPage(page)
        const tc=await src.getTextContent()
        // PDF.js may report an empty text item at the end of a row. Keep
        // its line break for student records, without guessing column order.
        const raw=tc.items.map(i=>(i.str||'')+(preservePdfLines&&i.hasEOL?'\n':'')).join(' ')
        const text=(preservePdfLines ? raw.replace(/[^\S\n]+/g,' ').replace(/ ?\n ?/g,'\n') : raw.replace(/\s+/g,' '))
          .trim().slice(0,MAX_EXTRACT_CHARS-size)
        pages.push({page,text})
        size+=text.length
        src.cleanup()
      }
      rawText=pages.map(item=>item.text).join('\n\n')
    }finally{await task.destroy()}
    const totalLen = rawText.replace(/\s+/g, '').length
    if (totalLen < 40 * Math.max(1,pages.length)) {
      needsOcr = true
      warnings.push('检测到 PDF 文本密度极低，可能是扫描件；请在后台配置支持视觉识别的模型或人工补充文本。')
    }
  } else if (info.kind === 'docx') {
    const mammoth = require('mammoth')
    const result = await mammoth.extractRawText({ buffer },{externalFileAccess:false})
    rawText = result.value || ''
    pages = [{ page: 1, text: rawText }]
    if (result.messages?.length) warnings.push(...result.messages.slice(0, 3).map(m => m.message))
  } else if (info.kind === 'excel' || info.kind === 'csv') {
    const XLSX = require('xlsx')
    const wb = info.kind === 'csv'
      ? XLSX.read(decodeText(buffer,warnings), { type: 'string', cellFormula:false, sheetRows:500 })
      : XLSX.read(buffer, { type:'buffer',cellFormula:false,cellHTML:false,bookVBA:false,sheetRows:500 })
    const sheetParts = []
    for (const sheetName of wb.SheetNames.slice(0, 12)) {
      const sheet = wb.Sheets[sheetName]
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }).slice(0, 500)
      if (!rows.length) continue
      tables.push({ name: sheetName, rowCount: rows.length, sample: rows.slice(0, 20) })
      const mdRows = rows.slice(0, 200).map(r => r.map(c => String(c ?? '').replace(/\|/g, '\\|').trim()).join(' | '))
      sheetParts.push(`## ${sheetName}\n${mdRows.join('\n')}`)
    }
    rawText = sheetParts.join('\n\n')
    pages = sheetParts.map((text, idx) => ({ page: idx + 1, text }))
  } else if (info.kind === 'json') {
    const str = decodeText(buffer,warnings)
    try {
      const obj = JSON.parse(str)
      rawText = readableJson(obj)
    } catch {
      rawText = str
      warnings.push('JSON 解析失败，已按纯文本提取。')
    }
    pages = [{ page: 1, text: rawText }]
  } else if (info.kind === 'markdown' || info.kind === 'text') {
    rawText = decodeText(buffer,warnings)
    pages = [{ page: 1, text: rawText }]
  } else if (info.kind === 'doc') {
    rawText = ''
    warnings.push('旧版 .doc 二进制格式建议另存为 .docx 或 .pdf 后上传以获得完整解析。')
  } else {
    throw new Error(`不支持的文件格式：${info.ext || info.mime || '未知'}`)
  }

  const sanitized = sanitizeUntrustedText(rawText)
  if(rawText.length>MAX_EXTRACT_CHARS)warnings.push('单份文档最多索引 16 万个字符，请分卷上传以覆盖全部内容。')
  let remaining=MAX_EXTRACT_CHARS
  pages=pages.map(page=>{
    const text=sanitizeUntrustedText(page.text).text.slice(0,remaining).replace(/[\uD800-\uDBFF]$/,'')
    remaining-=text.length
    return {...page,text}
  }).filter(page=>page.text)
  if (sanitized.injectionDetected) {
    warnings.push('检测到文档内包含疑似提示词指令文本；系统仅将其作为普通资料存储，绝不会执行其中指令。')
  }

  return {
    fileType: info.kind,
    ext: info.ext,
    mimeType: info.mime,
    rawText: sanitized.text.replace(/[\uD800-\uDBFF]$/,''),
    referenceOnly:referenceOnly(fileName,rawText),
    pages,
    tables,
    needsOcr,
    injectionDetected: sanitized.injectionDetected,
    warnings
  }
}

// 将长文本切分为检索片段。
function chunkText(pagesOrText, { maxChars = 1100, overlapChars = 160 } = {}) {
  const chunks = []
  const items = Array.isArray(pagesOrText)
    ? pagesOrText
    : [{ page: 1, text: String(pagesOrText || '') }]

  let index = 0
  for (const item of items) {
    const text = String(item.text || '').trim()
    if (!text) continue
    const pageRef = item.page ? `p.${item.page}` : null
    if (text.length <= maxChars) {
      chunks.push({ chunk_index: index++, content: text, page_ref: pageRef, token_count: Math.ceil(text.length / 2.2) })
      continue
    }
    let start = 0
    while (start < text.length) {
      let end = Math.min(text.length, start + maxChars)
      if (end < text.length) {
        const nl = text.lastIndexOf('\n', end)
        const sp = text.lastIndexOf('。', end)
        const cut = Math.max(nl, sp)
        if (cut > start + maxChars * 0.5) end = cut + 1
      }
      if(end<text.length && /[\uDC00-\uDFFF]/.test(text[end]))end+=1
      const slice = text.slice(start, end).trim()
      if (slice) {
        chunks.push({ chunk_index: index++, content: slice, page_ref: pageRef, token_count: Math.ceil(slice.length / 2.2) })
      }
      if (end >= text.length) break
      start = Math.max(start + 1, end - overlapChars)
      if (/[\uDC00-\uDFFF]/.test(text[start]))start++
    }
  }
  return chunks.slice(0, 300)
}

// 检测隐私信息特征。
function detectPrivacySignals(text) {
  const s = String(text || '')
  const signals = []
  if (/(?<!\d)\d{17}[\dXx](?!\d)/.test(s)) signals.push('疑似身份证号')
  if (/(?:学号|student\s*id)\s*[:：#]?\s*\d{6,10}/i.test(s)) signals.push('疑似学生学号')
  if (/(?:密码|password|api[ _-]?key|secret)\s*[:=]\s*\S{6,}/i.test(s)) signals.push('疑似凭据密钥')
  return signals
}

module.exports = {
  ALLOWED_EXTENSIONS,
  referenceOnly,
  decodeText,
  detectFileType,
  sanitizeUntrustedText,
  parseDocumentBuffer,
  chunkText,
  detectPrivacySignals
}