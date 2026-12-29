/**
 * Supabase 与服务端通用工具模块
 * 提供白名单 CORS 校验、Cookie 解析、用户身份鉴权、Service Role REST 调用与北京时间格式化。
 */
const ALLOWED_HOSTS = new Set([
  'gpaway.cn',
  'www.gpaway.cn',
  'privacy.gpaway.cn',
  'admin.gpaway.cn'
]);

/**
 * 校验请求来源 Origin 是否属于 GPAway 合法域名或预览域名。
 * @param {string|undefined} origin 请求头中的 Origin
 * @returns {boolean} 是否允许跨域访问
 */
function isAllowedOrigin(origin) {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin || parsed.protocol !== 'https:') return false;
    if (ALLOWED_HOSTS.has(parsed.host)) return true;
    return [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].includes(parsed.host);
  } catch {
    return false;
  }
}

/**
 * 为 API 响应设置禁止缓存头与白名单 CORS 响应头。
 * @param {object} request HTTP 请求对象
 * @param {object} response HTTP 响应对象
 * @param {string} methods 允许的 HTTP 方法列表
 */
function applyCors(request, response, methods = 'GET, POST, OPTIONS') {
  response.setHeader('Cache-Control', 'no-store');
  const origin = request.headers.origin;
  response.setHeader('Vary', 'Origin');
  if (isAllowedOrigin(origin)) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  response.setHeader('Access-Control-Allow-Methods', methods);
}

/**
 * 解析 HTTP 请求头中的 Cookie 字符串为键值对象。
 * @param {string|undefined} cookieHeader 原始 Cookie 请求头
 * @returns {Record<string, string>} 解析后的 Cookie 映射表
 */
function parseCookies(cookieHeader) {
  const result = Object.create(null);
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

/**
 * 读取服务端必需的 Supabase 环境变量配置。
 * @returns {{url: string, serviceKey: string, publicKey: string}|null} 配置对象或 null
 */
function getSupabaseEnv() {
  const url = process.env.GPAWAY_SUPABASE_URL;
  const serviceKey = process.env.GPAWAY_SUPABASE_SERVICE_ROLE_KEY;
  const publicKey = process.env.GPAWAY_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !serviceKey || !publicKey) return null;
  return { url, serviceKey, publicKey };
}

/**
 * 校验当前请求携带的 Bearer Token 或共享 Cookie，并返回已认证的 Supabase 用户信息。
 * @param {object} request HTTP 请求对象
 * @returns {Promise<{user?: object, env?: object, bearer?: string, error?: string, status?: number}>}
 */
async function getAuthenticatedUser(request, {challenge = false, allowSuspended = false, allowHostTicket = allowSuspended} = {}) {
  if (!['GET','HEAD'].includes(request.method) && !isAllowedOrigin(request.headers.origin)) return {status:403,error:'来源无效'}
  const env = getSupabaseEnv();
  if (!env) return { error: '服务配置暂不可用。', status: 503 };
  let bearer = request.headers.authorization;
  if (!bearer?.startsWith('Bearer ')) {
    if (request.headers.origin && request.headers.origin !== 'https://'+request.headers.host)
      return {status:403,error:'请在当前站点重新登录。'}
    const cookies = parseCookies(request.headers.cookie);
    const ticketLib = require('./ticket');
    // 两站只认当前共享身份。退出或换号后，旧的站点票据不能代替共享凭据。
    const shared = ['gpaway.cn','privacy.gpaway.cn'].includes(request.headers.host);
    const ticket = shared && cookies['gpaway_sso']
      ? ticketLib.openSso(cookies['gpaway_sso'])
      : (!shared || allowHostTicket) && cookies['__Host-gpaway'] && ticketLib.open(cookies['__Host-gpaway'],request.headers.host);
    if (ticket) bearer = 'Bearer ' + ticket;
  }
  if (!bearer?.startsWith('Bearer ')) {
    return { error: '请先登录 GPAway 账号。', status: 401 };
  }
  try {
    const res = await fetch(new URL('/auth/v1/user', env.url), {
      headers: { apikey: env.publicKey, Authorization: bearer },
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    });
    if (res.status >= 500 || res.status === 429) throw Error('Auth unavailable');
    if (!res.ok) return { error: '登录会话已失效，请重新登录。', status: 401 };
    const user = await res.json();
    if (!user?.id || !user?.email || user.is_anonymous === true || user.deleted_at) {
      return { error: '无法验证当前账号身份。', status: 401 };
    }
    const expected = request.headers['x-gpaway-account']
    if (expected && expected !== user.id) return {status:409,error:'登录账号已更换，请刷新页面。'}
    const gate = await supabaseRest(env, '/rest/v1/rpc/gpaway_session_allowed', {
      method:'POST', body:{}, headers:{apikey:env.publicKey, Authorization:bearer}
    })
    if (!gate.ok) throw Error('Session check unavailable')
    const verified = await gate.json()
    if (typeof verified !== 'boolean') throw Error('Invalid session response')
    if (!verified && !challenge) return {error:'请先完成动态验证。',status:403}
    // 只有待完成二次验证的有效登录会话才能进入挑战流程。
    if (!verified) {
      const live=await supabaseRest(env,'/rest/v1/rpc/gpaway_session_live',{
        method:'POST',body:{},headers:{apikey:env.publicKey,Authorization:bearer}
      })
      if (!live.ok) throw Error('Session unavailable')
      if (await live.json() !== true) return {status:401,error:'登录会话已失效，请重新登录。'}
    }
    let suspended=false
    {
      const check = await supabaseRest(env, '/rest/v1/gpaway_account_suspensions?select=id&released_at=is.null&user_id=eq.'+encodeURIComponent(user.id)+'&limit=1')
      if (!check.ok) throw Error('Suspension check unavailable')
      const rows=await check.json()
      if (!Array.isArray(rows)) throw Error('Invalid suspension status')
      suspended=rows.length>0
      if (suspended && !allowSuspended) return {status:403,code:'suspended',error:'账号当前不可用'}
    }
    return { user, env, bearer, verified, suspended };
  } catch {
    return { error: '身份验证服务暂不可用，请稍后重试。', status: 503 };
  }
}

/**
 * 使用 Supabase Service Role 密钥发起 PostgREST / RPC 请求。
 * @param {{url: string, serviceKey: string}} env Supabase 环境配置
 * @param {string} path 请求路径（含查询参数）
 * @param {{method?: string, body?: any, headers?: Record<string, string>}} options 请求选项
 * @returns {Promise<Response>} Fetch 响应对象
 */
async function supabaseRest(env, path, options = {}) {
  const { method = 'GET', body, headers = {} } = options;
  const target = new URL(path, env.url);
  if (target.origin !== new URL(env.url).origin || !target.pathname.startsWith('/rest/v1/') || target.username || target.password) {
    throw new Error('Invalid Supabase REST target');
  }
  return fetch(target, {
    method, redirect: 'error',
    headers: {
      apikey: env.serviceKey,
      Authorization: 'Bearer ' + env.serviceKey,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10000)
  });
}

/**
 * 将 ISO 时间字符串格式化为北京时间（Asia/Shanghai，UTC+8）。
 * @param {string|null|undefined} isoString ISO 时间字符串
 * @returns {string} 格式化后的中文时间字符串
 */
function formatBeijingTime(isoString) {
  if (!isoString) return '未知时间';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString);
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(date) + ' (UTC+8)';
}

/**
 * 从反向代理请求头中提取客户端真实 IP 地址。
 * @param {object} request HTTP 请求对象
 * @returns {string} 客户端 IP 或 'unknown'
 */
function getClientIp(request) {
  const ip = request.headers['x-vercel-forwarded-for']
  return process.env.VERCEL && require('node:net').isIP(ip) ? ip : request.socket?.remoteAddress || 'unknown'
}

module.exports = {
  ALLOWED_HOSTS,
  isAllowedOrigin,
  applyCors,
  parseCookies,
  getSupabaseEnv,
  getAuthenticatedUser,
  supabaseRest,
  formatBeijingTime,
  getClientIp
};
