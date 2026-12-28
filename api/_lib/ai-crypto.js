'use strict'
const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto')
const net = require('node:net')
const dns = require('node:dns').promises
const purposeKey = require('./keys')

/**
 * Encrypt an upstream API key with AES-256-GCM using a domain-separated key.
 * Format: ak1$<iv_b64url>$<tag_b64url>$<cipher_b64url>
 */
// 加密保存接口密钥。
function encryptApiKey(plain) {
  const s = String(plain || '').trim()
  if (!s) return null
  const key = purposeKey('AI_PROVIDER_KEY')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  const enc = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `ak1$${iv.toString('base64url')}$${tag.toString('base64url')}$${enc.toString('base64url')}`
}

// 解密调用所需的密钥。
function decryptApiKey(stored) {
  if (typeof stored !== 'string' || !stored.startsWith('ak1$')) return null
  const parts = stored.split('$')
  if (parts.length !== 4) return null
  try {
    const key = purposeKey('AI_PROVIDER_KEY')
    const iv = Buffer.from(parts[1], 'base64url')
    const tag = Buffer.from(parts[2], 'base64url')
    const enc = Buffer.from(parts[3], 'base64url')
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

// 隐藏密钥敏感部分。
function maskApiKey(stored) {
  if (!stored) return null
  const plain = decryptApiKey(stored)
  if (!plain) return '已加密存储'
  if (plain.length <= 8) return '••••'
  return plain.slice(0, 4) + '••••' + plain.slice(-4)
}

// 判断是否属于内网或保留地址。
function isPrivateOrReservedIp(ip) {
  const addr = String(ip || '').trim().toLowerCase()
  if (!addr) return true
  // IPv4-mapped IPv6
  const canonical = net.isIPv6(addr) && !addr.includes('%')
    ? new URL('https://[' + addr + ']').hostname.slice(1,-1) : addr
  const mapped = canonical.match(/^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/)
  const v4 = mapped ? mapped.slice(1).flatMap(hex => {
    const n = parseInt(hex, 16)
    return [n >>> 8, n & 255]
  }).join('.') : addr
  if (net.isIPv4(v4)) {
    const parts = v4.split('.').map(Number)
    const [a, b] = parts
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && (b === 168 || (b === 0 && parts[2] <= 2))) return true
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && parts[2] === 100))) return true
    if (a === 203 && b === 0 && parts[2] === 113) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a >= 224) return true
    return false
  }
  if (net.isIPv6(canonical)) {
    // 仅接受全局单播，排除过渡、文档及带接口作用域的地址。
    return canonical.includes('%') || !/^[23][a-f0-9]{3}:/.test(canonical)
      || /^(?:2001:(?:0|db8)|2002):/.test(canonical)
  }
  return true
}

const BLOCKED_HOSTS = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.internal',
  '169.254.169.254'
])

/**
 * Validate custom upstream API base URL to prevent SSRF / insecure transport.
 */
// 校验自定义服务地址。
function validateCustomBaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, error: '请输入有效的 HTTPS API 地址。' }
  }
  let u
  try {
    u = new URL(rawUrl.trim())
  } catch {
    return { ok: false, error: 'API 地址格式不正确。' }
  }
  if (u.protocol !== 'https:') {
    return { ok: false, error: '仅允许 HTTPS 安全地址。' }
  }
  if (u.username || u.password) {
    return { ok: false, error: 'API 地址不得包含嵌入凭据。' }
  }
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return { ok: false, error: '不允许访问本地或内网地址。' }
  }
  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    return { ok: false, error: '不允许访问私有、回环或保留 IP 地址。' }
  }
  if (u.port && u.port !== '443') {
    return { ok: false, error: '自定义 API 地址仅允许默认 HTTPS 端口（443）。' }
  }
  const normalized = u.origin + u.pathname.replace(/\/+$/, '')
  return { ok: true, url: normalized, hostname: host }
}

/**
 * Runtime DNS check immediately prior to outbound fetch to prevent DNS rebinding SSRF.
 */
// 检查出站请求目标。
async function assertSafeOutboundUrl(rawUrl) {
  const checked = validateCustomBaseUrl(rawUrl)
  if (!checked.ok) throw Object.assign(new Error(checked.error), { status: 400 })
  if (net.isIP(checked.hostname)) return checked.url
  const records = await dns.lookup(checked.hostname, { all: true, verbatim: true })
  if (!records || !records.length) {
    throw Object.assign(new Error('无法解析上游 API 域名。'), { status: 400 })
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw Object.assign(new Error('上游 API 域名解析到受限内网地址，已阻止请求。'), { status: 403 })
    }
  }
  return checked.url
}

module.exports = {
  encryptApiKey,
  decryptApiKey,
  maskApiKey,
  isPrivateOrReservedIp,
  validateCustomBaseUrl,
  assertSafeOutboundUrl
}