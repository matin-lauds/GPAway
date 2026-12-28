const { sha256, sha256Hex, toB64u, fromB64u, safeEqualStr, safeEqualBuf, sanitizeTransports } = require('./webauthn-common');
const { createHmac, createPublicKey, randomInt, verify } = require('node:crypto');

const RP_ID = 'admin.gpaway.cn';
const RP_NAME = 'GPAway Admin';
const ORIGIN = 'https://admin.gpaway.cn';
const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

// 读取CBOR字段长度。
function readCborLength(buf, offset, ai) {
  if (ai < 24) return { length: ai, offset };
  if (ai === 24) {
    if (offset + 1 > buf.length) throw new Error('CBOR truncated uint8');
    return { length: buf[offset], offset: offset + 1 };
  }
  if (ai === 25) {
    if (offset + 2 > buf.length) throw new Error('CBOR truncated uint16');
    return { length: buf.readUInt16BE(offset), offset: offset + 2 };
  }
  if (ai === 26) {
    if (offset + 4 > buf.length) throw new Error('CBOR truncated uint32');
    return { length: buf.readUInt32BE(offset), offset: offset + 4 };
  }
  if (ai === 27) {
    if (offset + 8 > buf.length) throw new Error('CBOR truncated uint64');
    const big = buf.readBigUInt64BE(offset);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('CBOR integer overflow');
    return { length: Number(big), offset: offset + 8 };
  }
  throw new Error(`Unsupported CBOR additional info: ${ai}`);
}

// 解码CBOR结构。
function decodeCbor(buf, offset = 0, depth = 0) {
  if (depth > 24) throw new Error('CBOR nesting limit');
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (offset >= buf.length) throw new Error('CBOR unexpected EOF');
  const initial = buf[offset++];
  const major = initial >>> 5;
  const ai = initial & 0x1f;

  if (major === 0) {
    const r = readCborLength(buf, offset, ai);
    return { value: r.length, offset: r.offset };
  }
  if (major === 1) {
    const r = readCborLength(buf, offset, ai);
    return { value: -1 - r.length, offset: r.offset };
  }
  if (major === 2) {
    const r = readCborLength(buf, offset, ai);
    const end = r.offset + r.length;
    if (end > buf.length) throw new Error('CBOR truncated bytes');
    return { value: Buffer.from(buf.subarray(r.offset, end)), offset: end };
  }
  if (major === 3) {
    const r = readCborLength(buf, offset, ai);
    const end = r.offset + r.length;
    if (end > buf.length) throw new Error('CBOR truncated text');
    return { value: buf.subarray(r.offset, end).toString('utf8'), offset: end };
  }
  if (major === 4) {
    const r = readCborLength(buf, offset, ai);
    const arr = [];
    let cur = r.offset;
    for (let i = 0; i < r.length; i++) {
      const item = decodeCbor(buf, cur, depth + 1);
      arr.push(item.value);
      cur = item.offset;
    }
    return { value: arr, offset: cur };
  }
  if (major === 5) {
    const r = readCborLength(buf, offset, ai);
    const map = new Map();
    let cur = r.offset;
    for (let i = 0; i < r.length; i++) {
      const k = decodeCbor(buf, cur, depth + 1);
      const v = decodeCbor(buf, k.offset, depth + 1);
      if (map.has(k.value)) throw new Error('Duplicate CBOR key');
      map.set(k.value, v.value);
      cur = v.offset;
    }
    return { value: map, offset: cur };
  }
  if (major === 7) {
    if (ai === 20) return { value: false, offset };
    if (ai === 21) return { value: true, offset };
    if (ai === 22) return { value: null, offset };
    if (ai === 23) return { value: undefined, offset };
    throw new Error(`Unsupported CBOR simple value: ${ai}`);
  }
  throw new Error(`Unsupported CBOR major type: ${major}`);
}

// 将COSE公钥转换为SPKI。
function coseKeyToSpki(coseMap) {
  if (!(coseMap instanceof Map)) throw new Error('Invalid COSE key');
  const kty = coseMap.get(1);
  const alg = coseMap.get(3);

  let jwk;
  if (kty === 2 && alg === -7 && coseMap.get(-1) === 1) {
    const x = coseMap.get(-2);
    const y = coseMap.get(-3);
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) {
      throw new Error('Invalid ES256 coordinates');
    }
    jwk = { kty: 'EC', crv: 'P-256', x: toB64u(x), y: toB64u(y) };
  } else if (kty === 3 && alg === -257) {
    const n = coseMap.get(-1);
    const e = coseMap.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e) || n.length < 128) {
      throw new Error('Invalid RS256 parameters');
    }
    jwk = { kty: 'RSA', n: toB64u(n), e: toB64u(e) };
  } else if (kty === 1 && alg === -8 && coseMap.get(-1) === 6) {
    const x = coseMap.get(-2);
    if (!Buffer.isBuffer(x) || x.length !== 32) {
      throw new Error('Invalid Ed25519 key');
    }
    jwk = { kty: 'OKP', crv: 'Ed25519', x: toB64u(x) };
  } else {
    throw new Error('Unsupported COSE key algorithm');
  }

  const pubKey = createPublicKey({ key: jwk, format: 'jwk' });
  return {
    algorithm: alg,
    spki: pubKey.export({ type: 'spki', format: 'der' })
  };
}

// 解析认证器数据。
function parseAuthenticatorData(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 37) throw new Error('authenticatorData too short');
  const rpIdHash = Buffer.from(buf.subarray(0, 32));
  const flags = buf[32];
  const up = Boolean(flags & 0x01);
  const uv = Boolean(flags & 0x04);
  const at = Boolean(flags & 0x40);
  const signCount = buf.readUInt32BE(33);

  let credentialId = null;
  let cosePublicKey = null;
  if (at) {
    if (buf.length < 55) throw new Error('Attested credential data truncated');
    const credIdLen = buf.readUInt16BE(53);
    const credEnd = 55 + credIdLen;
    if (credIdLen === 0 || credEnd >= buf.length) throw new Error('Invalid credentialId length');
    credentialId = Buffer.from(buf.subarray(55, credEnd));
    const decoded = decodeCbor(buf, credEnd);
    cosePublicKey = decoded.value;
  }

  return { rpIdHash, flags, up, uv, at, signCount, credentialId, cosePublicKey };
}

// 校验客户端来源及挑战值。
function verifyClientData(clientDataJSONB64, expectedType, expectedChallengeB64) {
  const clientDataBuf = fromB64u(clientDataJSONB64);
  let data;
  try {
    data = JSON.parse(clientDataBuf.toString('utf8'));
  } catch {
    throw new Error('Invalid clientDataJSON');
  }
  if (!data || data.type !== expectedType) throw new Error('Unexpected clientData type');
  if (!safeEqualStr(data.challenge, expectedChallengeB64)) throw new Error('Challenge mismatch');
  if (data.origin !== ORIGIN) throw new Error('Origin mismatch');
  if (data.crossOrigin === true) throw new Error('Cross-origin credential rejected');
  return { clientDataBuf, clientData: data };
}

// 校验通行密钥注册响应。
function verifyRegistrationResponse({ credential, expectedChallenge }) {
  if (!credential || typeof credential !== 'object' || !credential.response) {
    throw new Error('Missing registration credential');
  }
  verifyClientData(credential.response.clientDataJSON, 'webauthn.create', expectedChallenge);

  const attBuf = fromB64u(credential.response.attestationObject);
  const { value: attObj } = decodeCbor(attBuf, 0);
  if (!(attObj instanceof Map)) throw new Error('Invalid attestationObject');
  const authDataBuf = attObj.get('authData');
  if (!Buffer.isBuffer(authDataBuf)) throw new Error('Missing authData');

  const authData = parseAuthenticatorData(authDataBuf);
  if (!safeEqualBuf(authData.rpIdHash, sha256(RP_ID))) throw new Error('rpIdHash mismatch');
  if (!authData.up) throw new Error('User presence required');
  if (!authData.uv) throw new Error('User verification required');
  if (!authData.at || !authData.credentialId || !authData.cosePublicKey) {
    throw new Error('Attested credential data missing');
  }

  const expectedCredIdB64 = toB64u(authData.credentialId);
  const rawIdB64 = credential.rawId || credential.id;
  if (!safeEqualStr(rawIdB64, expectedCredIdB64)) throw new Error('Credential ID mismatch');

  const { algorithm, spki } = coseKeyToSpki(authData.cosePublicKey);
  return {
    credentialId: expectedCredIdB64,
    publicKeySpki: spki.toString('base64'),
    algorithm,
    signCount: authData.signCount,
    transports: sanitizeTransports(credential.response.transports)
  };
}

// 验证登录签名和认证器状态。
function verifyAuthenticationResponse({ credential, expectedChallenge, storedKey }) {
  if (!credential || typeof credential !== 'object' || !credential.response || !storedKey) {
    throw new Error('Missing authentication credential');
  }
  if (!safeEqualStr(credential.rawId || credential.id, storedKey.credential_id)) {
    throw new Error('Credential ID mismatch');
  }

  const { clientDataBuf } = verifyClientData(credential.response.clientDataJSON, 'webauthn.get', expectedChallenge);
  const authDataBuf = fromB64u(credential.response.authenticatorData);
  const sigBuf = fromB64u(credential.response.signature);

  const authData = parseAuthenticatorData(authDataBuf);
  if (!safeEqualBuf(authData.rpIdHash, sha256(RP_ID))) throw new Error('rpIdHash mismatch');
  if (!authData.up) throw new Error('User presence required');
  if (!authData.uv) throw new Error('User verification required');

  const storedCount = Number(storedKey.sign_count || 0);
  if (storedCount > 0 || authData.signCount > 0) {
    if (authData.signCount <= storedCount) throw new Error('Authenticator counter rollback');
  }

  const signedData = Buffer.concat([authDataBuf, sha256(clientDataBuf)]);
  const pubKey = createPublicKey({
    key: Buffer.from(storedKey.public_key_spki, 'base64'),
    format: 'der',
    type: 'spki'
  });
  const alg = Number(storedKey.algorithm);
  const digestAlg = alg === -8 ? null : 'sha256';
  const ok = verify(digestAlg, signedData, pubKey, sigBuf);
  if (!ok) throw new Error('Invalid WebAuthn signature');

  return { signCount: authData.signCount };
}

// 生成一次性恢复码。
function generateRecoveryCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    let raw = '';
    for (let j = 0; j < 16; j++) {
      raw += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`);
  }
  return codes;
}

// 统一恢复码格式。
function normalizeRecoveryCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
}

// 计算恢复码摘要。
function hashRecoveryCode(adminId, rawCode) {
  const normalized = normalizeRecoveryCode(rawCode);
  if (normalized.length !== 16) return '';
  const key = require('./keys')('ADMIN_RECOVERY');
  return createHmac('sha256', key).update(`${adminId}:${normalized}`).digest('hex');
}

module.exports = {
  RP_ID,
  RP_NAME,
  ORIGIN,
  sha256Hex,
  decodeCbor,
  coseKeyToSpki,
  parseAuthenticatorData,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  hashRecoveryCode
};
