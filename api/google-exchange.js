/**
 * Google OAuth 2.0 PKCE 授权码换取接口（POST /api/google-exchange）
 * 严格校验请求 Origin，用授权码和 PKCE verifier 换取 id_token，并将短期 access_token 写入 HttpOnly Cookie。
 */
const grant = require('./_lib/google-grant');
const { applyCors, parseCookies } = require('./_lib/supabase');

const redirectUri = 'https://gpaway.cn/';

/**
 * 处理前端 Google 登录回调后的授权码兑换请求。
 * @param {object} request HTTP 请求对象
 * @param {object} response HTTP 响应对象
 */
module.exports = async function googleExchange(request, response) {
  applyCors(request, response, 'POST, OPTIONS');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, OPTIONS');
    return response.status(405).end();
  }
  if (request.headers.origin !== new URL(redirectUri).origin && request.headers.origin !== 'https://privacy.gpaway.cn') return response.status(403).end();

  response.setHeader('Cache-Control', 'no-store');
  // 注销后的清理只消费主站同源的专用回执，不复用取消登录的操作。
  if (request.body?.action === 'after-deletion') {
    return require('./_lib/google-erasure').finishMain(request, response);
  }
  if (request.body?.action === 'revoke') {
    const token = grant.current(parseCookies(request.headers.cookie)[grant.name],request.headers.host);
    response.setHeader('Set-Cookie', grant.cookie(''));
    if (!token) return response.status(409).end();
    try {
      const result = await fetch('https://oauth2.googleapis.com/revoke', {
        redirect: 'error',
        method: 'POST',
        body: new URLSearchParams({ token }),
        signal: AbortSignal.timeout(5000)
      });
      return response.status(result.ok ? 204 : 502).end();
    } catch {
      return response.status(502).end();
    }
  }

  const clientId = process.env.GPAWAY_GOOGLE_WEB_CLIENT_ID;
  const clientSecret = process.env.GPAWAY_GOOGLE_WEB_CLIENT_SECRET;
  if (!clientId || !clientSecret) return response.status(503).end();

  const { code, verifier } = request.body || {};
  if (typeof code !== 'string' || !code || code.length > 2048 ||
      typeof verifier !== 'string' || !/^[\w~-]{43,128}$/.test(verifier)) {
    return response.status(400).end();
  }

  try {
    const result = await fetch('https://oauth2.googleapis.com/token', {
      redirect: 'error',
      method: 'POST',
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      }),
      signal: AbortSignal.timeout(12000)
    });
    if (!result.ok) return response.status(400).end();
    const payload = await result.json();
    const idToken = payload?.id_token;
    const accessToken = payload?.access_token;
    if (typeof idToken !== 'string' || !idToken) return response.status(502).end();

    if (typeof accessToken === 'string' && accessToken.length > 10 && accessToken.length < 4096) {
      const subject = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).sub;
      const sealed = grant.seal(accessToken,subject,request.headers.host);
      response.setHeader('Set-Cookie', [grant.cookie(sealed.length < 3800 ? sealed : ''),
        'gpaway_google_at=; Path=/; Domain=.gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=0']);
    }

    else {
      response.setHeader('Set-Cookie', grant.cookie(''));
    }
    return response.json({ idToken });
  } catch {
    return response.status(502).end();
  }
};
