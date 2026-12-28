'use strict';

const { supabaseRest, getClientIp } = require('./supabase');

const CATEGORY_LABELS = {
  login: '登录',
  security: '安全验证',
  ai: 'Matins 授权',
  privacy: '隐私与数据'
};

const SOURCE_LABELS = {
  main: '主站',
  privacy: '隐私门户',
  admin: '管理后台',
  system: '系统'
};

const METHOD_LABELS = {
  password: '邮箱密码',
  email_code: '邮箱验证码',
  email: '邮箱登录',
  google: 'Google 登录',
  microsoft: 'Microsoft 登录',
  apple: 'Apple 登录',
  passkey: '通行密钥',
  recovery_code: '恢复码',
  sso: '主站会话快捷登录',
  totp: '动态口令'
};

const ALLOWED_LOGIN_METHODS = new Set([
  'password', 'email_code', 'email', 'google', 'microsoft', 'apple', 'passkey', 'recovery_code', 'sso'
]);

const ACTION_TITLES = {
  register: '主站注册并登录',
  totp_bind: '绑定动态验证器',
  totp_reset: '重置动态验证器',
  totp_enable: '开启登录动态验证',
  totp_disable: '关闭登录动态验证',
  totp_remove: '删除动态验证器',
  totp_verify: '通过动态验证',
  passkey_bind: '设置通行密钥',
  passkey_reset: '重置通行密钥',
  passkey_enable: '开启通行密钥登录',
  passkey_disable: '关闭通行密钥登录',
  passkey_delete: '删除通行密钥',
  recovery_login: '使用恢复码验证',
  password_changed: '修改登录密码',
  ai_consent_grant: '启用 Matins 授权',
  ai_consent_reconfirm: '重新确认 Matins 授权',
  ai_consent_update: '更新 Matins 图片与文件偏好',
  ai_consent_withdraw: '撤回 Matins 授权',
  ai_memory_enable: '开启 Matins 记忆',
  ai_memory_disable: '关闭 Matins 记忆',
  ai_memory_update: '更新 Matins 记忆摘要',
  ai_memory_clear: '清空 Matins 记忆摘要',
  export_request: '申请导出个人数据',
  export_download: '下载个人数据导出',
  delete_code_sent: '申请账号删除验证码'
};

function hostOf(value) {
  if (!value || typeof value !== 'string') return '';
  try {
    if (value.includes('://')) return new URL(value).hostname.toLowerCase();
    return value.split(':')[0].trim().toLowerCase();
  } catch {
    return '';
  }
}

function detectRequestSource(request) {
  const host = hostOf(request?.headers?.host);
  const originHost = hostOf(request?.headers?.origin);
  const picked = host || originHost;
  if (picked === 'privacy.gpaway.cn') return 'privacy';
  if (picked === 'admin.gpaway.cn') return 'admin';
  if (originHost === 'privacy.gpaway.cn') return 'privacy';
  if (originHost === 'admin.gpaway.cn') return 'admin';
  return 'main';
}

function resolveRequestLocation(request) {
  const headers = request?.headers || {};
  const safeDecode = (v) => {
    if (!v) return '';
    try { return decodeURIComponent(String(v)).trim(); } catch { return String(v).trim(); }
  };
  const country = safeDecode(headers['x-vercel-ip-country']);
  const region = safeDecode(headers['x-vercel-ip-country-region']);
  const city = safeDecode(headers['x-vercel-ip-city']);
  const parts = [country, region, city].filter(Boolean);
  if (!parts.length) return null;
  return parts.join(' · ').replace(/[^\p{L}\p{N} ·,.-]/gu, '').slice(0, 120) || null;
}

function formatExactBeijingTimestamp(isoString) {
  if (!isoString) return '未知时间';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  const hh = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day} ${hh}:${map.minute}:${map.second} (UTC+8)`;
}

function parseUserAgent(rawUa) {
  const ua = String(rawUa || '').trim();
  if (!ua) return { device: '未记录', browser: '未记录' };

  let device = '桌面设备';
  if (/iPhone/i.test(ua)) {
    const m = ua.match(/OS\s+(\d+)[._](\d+)/i);
    device = m ? `iPhone (iOS ${m[1]}.${m[2]})` : 'iPhone (iOS)';
  } else if (/iPad/i.test(ua)) {
    const m = ua.match(/OS\s+(\d+)[._](\d+)/i);
    device = m ? `iPad (iPadOS ${m[1]}.${m[2]})` : 'iPad (iPadOS)';
  } else if (/Android/i.test(ua)) {
    const ver = ua.match(/Android\s+([\d.]+)/i)?.[1];
    const modelMatch = ua.match(/;\s*([^;)]+?)\s+Build\//i);
    const model = modelMatch ? modelMatch[1].trim() : '';
    const isTablet = !/Mobile/i.test(ua);
    const base = model || (isTablet ? 'Android 平板' : 'Android 手机');
    device = ver ? `${base} (Android ${ver})` : base;
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    const m = ua.match(/Mac OS X\s+(\d+)[._](\d+)/i);
    device = m ? `Mac (macOS ${m[1]}.${m[2]})` : 'Mac (macOS)';
  } else if (/Windows NT 10\.0/i.test(ua)) {
    device = 'Windows 10/11 PC';
  } else if (/Windows NT 6\.3/i.test(ua)) {
    device = 'Windows 8.1 PC';
  } else if (/Windows NT 6\.1/i.test(ua)) {
    device = 'Windows 7 PC';
  } else if (/Windows/i.test(ua)) {
    device = 'Windows PC';
  } else if (/CrOS/i.test(ua)) {
    device = 'Chromebook';
  } else if (/Linux/i.test(ua)) {
    device = 'Linux 桌面';
  }

  let browser = '未知浏览器';
  const verOf = (re) => {
    const m = ua.match(re);
    return m ? m[1].split('.')[0] : '';
  };
  if (/MicroMessenger/i.test(ua)) {
    const v = verOf(/MicroMessenger\/([\d.]+)/i);
    browser = v ? `微信内置浏览器 ${v}` : '微信内置浏览器';
  } else if (/QQBrowser|MQQBrowser/i.test(ua)) {
    browser = 'QQ 浏览器';
  } else if (/Quark/i.test(ua)) {
    browser = '夸克浏览器';
  } else if (/UCBrowser/i.test(ua)) {
    browser = 'UC 浏览器';
  } else if (/EdgA?|EdgiOS/i.test(ua)) {
    const v = verOf(/Edg(?:A|iOS)?\/([\d.]+)/i);
    browser = v ? `Microsoft Edge ${v}` : 'Microsoft Edge';
  } else if (/OPR|Opera/i.test(ua)) {
    const v = verOf(/(?:OPR|Opera)\/([\d.]+)/i);
    browser = v ? `Opera ${v}` : 'Opera';
  } else if (/Firefox|FxiOS/i.test(ua)) {
    const v = verOf(/(?:Firefox|FxiOS)\/([\d.]+)/i);
    browser = v ? `Firefox ${v}` : 'Firefox';
  } else if (/CriOS/i.test(ua)) {
    const v = verOf(/CriOS\/([\d.]+)/i);
    browser = v ? `Google Chrome ${v}` : 'Google Chrome';
  } else if (/Chrome/i.test(ua) && !/Chromium/i.test(ua)) {
    const v = verOf(/Chrome\/([\d.]+)/i);
    browser = v ? `Google Chrome ${v}` : 'Google Chrome';
  } else if (/Safari/i.test(ua)) {
    const v = verOf(/Version\/([\d.]+)/i);
    browser = v ? `Safari ${v}` : 'Safari';
  }

  return { device, browser };
}

function eventTitleFor(action, source) {
  if (action === 'login') {
    if (source === 'privacy') return '隐私门户登录';
    if (source === 'admin') return '管理后台登录';
    return '主站登录';
  }
  return ACTION_TITLES[action] || '账号操作';
}

function formatDetailSummary(row) {
  const parts = [];
  const methodLabel = row.method ? (METHOD_LABELS[row.method] || String(row.method)) : '';
  if (methodLabel) parts.push(methodLabel);

  const detail = row.detail && typeof row.detail === 'object' ? row.detail : {};
  if (typeof detail.label === 'string' && detail.label.trim()) {
    parts.push(detail.label.trim().slice(0, 48));
  }
  if (typeof detail.allowVisionRawImage === 'boolean') {
    parts.push(detail.allowVisionRawImage ? '允许发送图片与文件原件' : '仅发送文本与摘要');
  }
  if (typeof detail.exportId === 'string' && detail.exportId.trim()) {
    parts.push('编号 ' + detail.exportId.trim().slice(0, 12));
  }
  if (Number.isFinite(detail.deletedCount) && detail.deletedCount > 0) {
    parts.push(`移除 ${detail.deletedCount} 个凭据`);
  }
  if (!parts.length) {
    if (row.action === 'ai_consent_withdraw') return '已停止后续 AI 数据处理';
    if (row.action === 'ai_consent_grant' || row.action === 'ai_consent_reconfirm') return '同意条款并启用服务';
    if (row.category === 'privacy') return '隐私门户自助操作';
    if (row.category === 'security') return '账号安全设置变更';
    return '未知方式';
  }
  return parts.join(' · ');
}

function formatActivityEntry(row) {
  const createdAt = row.created_at || new Date().toISOString();
  const category = CATEGORY_LABELS[row.category] ? row.category : 'security';
  const source = SOURCE_LABELS[row.source] ? row.source : 'main';
  const action = String(row.action || '');
  const ua = parseUserAgent(row.user_agent);
  return {
    timestamp: createdAt,
    time: formatExactBeijingTimestamp(createdAt),
    category,
    categoryLabel: CATEGORY_LABELS[category],
    action,
    source,
    sourceLabel: SOURCE_LABELS[source],
    event: eventTitleFor(action, source),
    provider: formatDetailSummary({ ...row, category, source, action }),
    ip: row.ip_address || null,
    city: row.location || null,
    ...ua
  };
}

function sanitizeDetail(detail) {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return {};
  const out = {};
  if (typeof detail.label === 'string') out.label = detail.label.slice(0, 48);
  if (typeof detail.allowVisionRawImage === 'boolean') out.allowVisionRawImage = detail.allowVisionRawImage;
  if (typeof detail.exportId === 'string') out.exportId = detail.exportId.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 12);
  if (Number.isFinite(detail.deletedCount)) out.deletedCount = Math.max(0, Math.floor(detail.deletedCount));
  return out;
}

async function recordAccountActivity(env, request, {
  userId,
  category = 'security',
  action,
  source,
  method = null,
  detail = {},
  createdAt
} = {}) {
  if (!env?.url || !env?.serviceKey || !userId || !action) return false;
  const safeCategory = CATEGORY_LABELS[category] ? category : 'security';
  const safeSource = SOURCE_LABELS[source] ? source : detectRequestSource(request);
  const safeMethod = method ? String(method).slice(0, 32) : null;
  const ipAddress = request ? (() => {
    try { return getClientIp(request); } catch { return null; }
  })() : null;
  const location = request ? resolveRequestLocation(request) : null;
  const userAgent = request?.headers?.['user-agent']
    ? String(request.headers['user-agent']).slice(0, 300)
    : null;

  try {
    const res = await supabaseRest(env, '/rest/v1/gpaway_account_activity_logs', {
      method: 'POST',
      body: {
        user_id: userId,
        category: safeCategory,
        action: String(action).slice(0, 64),
        source: safeSource,
        method: safeMethod,
        detail: sanitizeDetail(detail),
        ip_address: ipAddress && ipAddress !== 'unknown' ? ipAddress : null,
        location,
        user_agent: userAgent,
        ...(createdAt ? { created_at: createdAt } : {})
      }
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

module.exports = {
  CATEGORY_LABELS,
  SOURCE_LABELS,
  METHOD_LABELS,
  ALLOWED_LOGIN_METHODS,
  detectRequestSource,
  resolveRequestLocation,
  formatExactBeijingTimestamp,
  parseUserAgent,
  formatActivityEntry,
  recordAccountActivity
};