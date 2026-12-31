/**
 * 前端云端配置下发接口（GET /api/cloud-config）
 * 仅返回可公开的 Supabase URL、Publishable Key、Google OAuth Client ID 与当前协议版本号。
 */
const { applyCors } = require('./_lib/supabase');

/**
 * 返回前端初始化云端登录与协议核验所需的公开配置。
 * @param {object} request HTTP 请求对象
 * @param {object} response HTTP 响应对象
 */
module.exports = function cloudConfig(request, response) {
  applyCors(request, response, 'GET, OPTIONS');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET, OPTIONS');
    return response.status(405).end();
  }
  // A UI preview without the account backend cannot finish authentication.
  // Do not start a partial sign-in against another environment.
  if (process.env.VERCEL_ENV === 'preview' && !process.env.GPAWAY_SUPABASE_SERVICE_ROLE_KEY) {
    response.setHeader('Cache-Control', 'private, no-store');
    return response.json({ previewOnly: true });
  }
  const url = process.env.GPAWAY_SUPABASE_URL;
  const key = process.env.GPAWAY_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key?.startsWith('sb_publishable_')) return response.status(404).end();
  const googleClientId = process.env.GPAWAY_GOOGLE_WEB_CLIENT_ID;
  const googleRedirectUri = googleClientId && process.env.GPAWAY_GOOGLE_WEB_CLIENT_SECRET
    ? 'https://gpaway.cn/' : undefined;
  response.setHeader('Cache-Control', 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400');
  return response.json({
    url,
    key,
    googleClientId,
    googleRedirectUri,
    agreementVersion: require('./_lib/consent-release.json').version,
    privacyVersion: require('./_lib/consent-release.json').version
  });
};
