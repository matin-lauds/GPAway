'use strict'
const { createHash, timingSafeEqual } = require('node:crypto')

// 计算SHA256摘要。
function sha256(buf) {
  return createHash('sha256').update(buf).digest();
}

// 返回十六进制摘要。
function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

// 编码为Base64URL。
function toB64u(buf) {
  return Buffer.from(buf).toString('base64url');
}

// 解码Base64URL。
function fromB64u(str) {
  if (typeof str !== 'string' || !str || str.length > 131072 || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('Invalid base64url');
  }
  const bytes = Buffer.from(str, 'base64url');
  if (toB64u(bytes) !== str) throw new Error('Invalid base64url');
  return bytes;
}

// 等长时以恒定时间比较字符串。
function safeEqualStr(a, b) {
  const ab = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ab.length === bb.length && ab.length > 0 && timingSafeEqual(ab, bb);
}

// 等长时以恒定时间比较字节。
function safeEqualBuf(a, b) {
  return Buffer.isBuffer(a) && Buffer.isBuffer(b) && a.length === b.length && timingSafeEqual(a, b);
}

// 筛选允许的传输方式。
function sanitizeTransports(raw) {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set(['usb', 'nfc', 'ble', 'internal', 'hybrid', 'smart-card']);
  return [...new Set(raw.filter(v => typeof v === 'string' && allowed.has(v)))].slice(0, 6);
}

module.exports = { sha256, sha256Hex, toB64u, fromB64u, safeEqualStr, safeEqualBuf, sanitizeTransports }
