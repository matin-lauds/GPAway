/**
 * 账号状态查询与登录日志记录接口（GET / POST /api/account-status）
 * GET：返回当前登录用户的协议版本、暂停状态与最近申诉记录；
 * POST：通过后端 Service Role 记录登录/注册审计日志与城市级地理位置。
 */
const { applyCors, getAuthenticatedUser, supabaseRest, formatBeijingTime, getClientIp } = require('./_lib/supabase');

/**
 * 解析账号暂停原因字段，区分自动频繁换专业暂停与管理员人工暂停。
 * @param {string} rawReason 数据库中存储的原始暂停原因
 * @returns {{type: 'repeat_major_change'|'manual_admin', detail: string|null}}
 */
function parseSuspensionReason(rawReason) {
  const raw = String(rawReason || '');
  const reasons=require('./_lib/analysis-safety').reasons
  if(Object.hasOwn(reasons,raw)) return {type:raw,detail:reasons[raw]}
  if (raw === 'repeat_major_change') {
    return { type: 'repeat_major_change', detail: null };
  }
  if (raw.startsWith('manual_admin:')) {
    return { type: 'manual_admin', detail: raw.slice('manual_admin:'.length).trim() || null };
  }
  if (raw === 'manual_admin') {
    return { type: 'manual_admin', detail: null };
  }
  return { type: 'manual_admin', detail: raw || null };
}

/**
 * 识别当前用户的主要登录渠道（google / apple / microsoft / email）。
 * @param {object} user Supabase 用户对象
 * @returns {string} 登录方式标识
 */
function detectProvider(user) {
  const providers = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
  const primary = user.app_metadata?.provider || '';
  if (primary === 'google' || (providers.includes('google') && !providers.includes('email'))) return 'google';
  if (primary === 'apple') return 'apple';
  if (primary === 'azure') return 'microsoft';
  return 'email';
}

/**
 * 从 Vercel 边缘请求头提取国家、地区与城市信息作为地理位置兜底。
 * @param {object} request HTTP 请求对象
 * @returns {string} 拼接后的地理位置文本
 */
function formatVercelGeoHeader(request) {
  // 解码并容忍无效编码。
  const safeDecode = (v) => {
    if (!v) return '';
    try { return decodeURIComponent(String(v)).trim(); } catch { return String(v).trim(); }
  };
  const country = safeDecode(request.headers['x-vercel-ip-country']);
  const region = safeDecode(request.headers['x-vercel-ip-country-region']);
  const city = safeDecode(request.headers['x-vercel-ip-city']);
  const parts = [country, region, city].filter(Boolean);
  return parts.length ? parts.join(' · ') : '';
}

/**
 * 解析公网 IP 的中文城市级地理位置，超时或失败时降级使用 Vercel Geo 请求头。
 * @param {string} ip 客户端 IP
 * @param {object} request HTTP 请求对象
 * @returns {Promise<string|null>} 地理位置字符串或 null
 */
async function resolveCityLocation(ip,request) {
  return formatVercelGeoHeader(request)?.replace(/[^\p{L}\p{N} ·,.-]/gu,'').slice(0,120) || null
}

/**
 * 处理账号状态查询（GET）与登录审计日志写入（POST）。
 * @param {object} request HTTP 请求对象
 * @param {object} response HTTP 响应对象
 */
async function notifyTerms(env, user, lang) {
  if (!user.email_confirmed_at || !user.email) return;
  const res = await supabaseRest(env, '/rest/v1/gpaway_legal_documents?doc_key=eq.terms&email_notice=not.is.null&select=revision,updated_at,email_notice');
  if (!res.ok) throw new Error('Notice unavailable');
  const [doc] = await res.json();
  if (!doc || !(Date.parse(user.created_at) < Date.parse(doc.updated_at)) ||
      !(Date.now() < Date.parse(doc.email_notice.effective_date + 'T00:00:00+08:00'))) return;
  await require('./_lib/email').sendAutomatedEmail(env, {
    eventKey: 'terms_updated:' + doc.revision + ':' + user.id,
    lang, eventType: 'terms_updated', to: user.email, variables: doc.email_notice
  });
}

// 处理账号状态请求。
module.exports = async function accountStatus(request, response) {
  try {
    return await routeAccount(request,response);
  } catch {
    if (response.headersSent) return response.end();
    return response.status(503).json({error:'服务暂不可用，请稍后再试。'});
  }
};

// 进入子路由前统一校验来源，所有异常由上层转换成安全响应。
async function routeAccount(request, response) {
  applyCors(request, response, 'GET, POST, OPTIONS');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST, OPTIONS');
    return response.status(405).end();
  }

  // 独立于登录票据的注销回执，不接受调用方传入的账号标识。
  if (request.method==='GET' && request.query?.action==='deletion-receipt') {
    if(request.headers.host!=='gpaway.cn' || (request.headers.origin && request.headers.origin!=='https://gpaway.cn'))
      return response.status(403).end()
    const receipt=require('./_lib/supabase').parseCookies(request.headers.cookie)['__Secure-gpaway-deleted']
    const id=receipt && require('./_lib/ticket').openSso(receipt,require('./_lib/keys')('DELETION_RECEIPT'))
    if(!id)return response.status(404).end()
    response.setHeader('Clear-Site-Data','"cache"')
    return response.json({id})
  }
  if (['mail-preference','mail-unsubscribe'].includes(request.query?.action))
    return require('./_lib/mail-preferences').handle(request,response)
  if (request.query?.action==='oauth-state')return require('./_lib/access-controls').oauthState(request,response)
  if (request.query?.action==='auth-attempt')return require('./_lib/access-controls').reserveAuth(request,response)
  if (request.query?.action === 'analysis') return require('./_lib/analysis').handle(request,response)
  if (['course-feedback','course-corrections','course-notes','ai-consent','ai-models','ai-sessions','ai-attachments','ai-plan-apply','ai-risks','ai-shortcuts','ai-memory'].includes(request.query?.action)) {
    const portalUser = require('./_lib/portal-user')
    if (request.query.action !== 'ai-consent' && !request.headers.authorization?.startsWith('Bearer ')) return response.status(401).json({ error: '请先登录' })
    const a = request.query.action
    const privacyConsent = a === 'ai-consent' && portalUser.isPrivacyPortalRequest(request)
    const auth = privacyConsent ? await portalUser.privacyUser(request) : await portalUser(request)
    if (auth.error) return response.status(auth.status).json({ error: auth.error })
    if (request.headers['x-gpaway-account'] !== auth.user.id) return response.status(409).json({ error: '请刷新页面后确认当前登录账号。' })
    if (privacyConsent && auth.suspended) {
      const allowed = request.method === 'GET' || (request.method === 'POST' &&
        (request.body?.op === 'withdraw' || (request.body?.op === 'update-privacy' && request.body?.allowVisionRawImage === false)))
      if (!allowed) return response.status(403).json({error:'暂停期间仅可查看或减少 AI 授权。'})
      if (await require('./_lib/privacy-verification').privacyVerificationRequired(request,auth))
        return response.status(403).json({code:'totp_required',error:'请先完成动态验证。'})
    }
    if (a === 'course-feedback' || a === 'course-corrections') return require('./_lib/course-feedback').handle(request,response,auth)
    if (a === 'course-notes') return require('./_lib/course-notes').handle(request,response,auth)
    if (a === 'ai-consent') return require('./_lib/ai-consent').handleConsent(request, response, auth)
    if (a === 'ai-sessions') return require('./_lib/ai-sessions').handleSessions(request, response, auth)
    if (a === 'ai-attachments') return require('./_lib/ai-attachments').handleAttachments(request, response, auth)
    if (a === 'ai-plan-apply') return require('./_lib/ai-plan-apply').handlePlanApply(request, response, auth)
    if (a === 'ai-shortcuts') return require('./_lib/ai-shortcuts').handleShortcuts(request, response, auth)
    if (a === 'ai-memory') return require('./_lib/ai-memory').handleMemory(request, response, auth)
    if (a === 'ai-risks') {
      try {
        return response.json(await require('./_lib/ai-risks').detectAcademicRisks(auth))
      } catch {
        return response.status(503).json({ error: '暂时无法读取学业风险指标。' })
      }
    }
    if (a === 'ai-models') {
      const reg = await require('./_lib/ai-models').getModelRegistry(auth.env)
      const tier = await require('./_lib/ai-sessions').getUserTier(auth.env, auth.user.id)
      const consent = await require('./_lib/ai-consent').getConsentStatus(auth.env, auth.user.id)
      return response.json({
        models: reg.models.filter(m => m.capabilities?.type === 'chat' && m.effective_enabled),
        defaults: reg.defaults,
        discovery: {scnetSource:reg.discovery?.scnetSource,scnetCount:reg.discovery?.scnetCount},
        tier,
        consentValid: consent.consentValid,
        requiresReconsent: consent.requiresReconsent,
        currentConsentVersion: consent.currentVersion
      })
    }
  }
  const ticket = request.method === 'POST' && request.body?.ticket
  // 恢复仅供主站自身使用，不接受请求体中的凭据、跨站请求或管理员会话。
  if (ticket === 'portal-renew') {
    const h = request.headers;
    if (h.host !== 'privacy.gpaway.cn' || h.origin !== 'https://privacy.gpaway.cn' || h.authorization ||
        h['x-gpaway-session'] !== '1' || (h['sec-fetch-site'] && h['sec-fetch-site'] !== 'same-origin') ||
        Object.keys(request.body).length !== 1) return response.status(403).json({ok:false});
    return require('./_lib/browser-session').resume(request,response,{cookiesOnly:true});
  }
  if (ticket === 'resume' || ticket === 'probe') {
    const h = request.headers;
    if (h.host !== 'gpaway.cn' || h.origin !== 'https://gpaway.cn' || h.authorization ||
        h['x-gpaway-session'] !== '1' || (h['sec-fetch-site'] && h['sec-fetch-site'] !== 'same-origin')) {
      return response.status(403).json({ok:false});
    }
    if (ticket === 'resume') return require('./_lib/browser-session').resume(request,response);
    const auth = await getAuthenticatedUser(request);
    if (auth.error) return response.status(auth.status).json({ok:false});
    return response.json({ok:true});
  }
  if (ticket === 'clear' && request.headers.origin === 'https://' + request.headers.host) {
    const owner = request.headers['x-gpaway-account'];
    if (owner && !require('./_lib/browser-session').matchesBrowserSession(request,owner))
      return response.status(409).json({ok:false});
    // 隐私门户没有主站 SDK，主动退出时撤销同一会话，防止旧标签页再将它恢复。
    if (request.headers.host === 'privacy.gpaway.cn' && request.body.forgetOAuth === true && !request.headers.authorization &&
        require('./_lib/supabase').parseCookies(request.headers.cookie).gpaway_sso) {
      const auth = await getAuthenticatedUser(request,{allowSuspended:require('./_lib/portal-user').isPrivacyPortalRequest(request),allowHostTicket:false});
      if (auth.status === 503 || auth.status === 409) return response.status(auth.status).json({ok:false});
      if (auth.user) {
        const result = await fetch(new URL('/auth/v1/logout?scope=local',auth.env.url), {
          method:'POST', headers:{apikey:auth.env.publicKey,Authorization:auth.bearer},
          redirect:'error',signal:AbortSignal.timeout(5000)
        });
        if (!result.ok && result.status !== 401 && result.status !== 404) return response.status(503).json({ok:false});
      }
    }
    response.setHeader('Set-Cookie',[
      ...require('./_lib/browser-session').clearRemembered(),
      // 主动退出清除当前站点的备用 OAuth 凭据，会话恢复时的票据刷新不干扰其他标签页。
      ...(request.body?.forgetOAuth===true?['__Host-gpaway_oauth_req','__Host-gpaway_portal_pkce'].map(name=>name+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'):[]),
      ...['__Host-gpaway','__Host-gpaway-privacy','__Host-gpaway-google'].map(name=>name+'=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'),
      ...['gpaway_google_at','gpaway_privacy_verified','gpaway_sso'].map(name=>name+'=; Path=/; Domain=.gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=0')
    ])
    return response.json({ok:true})
  }
  // Upgrade a still-live suspension-page session left by an older deployment.
  // The same-origin POST cannot switch to a stale account or issue a refresh credential.
  if (ticket === 'privacy-handoff') {
    const h = request.headers;
    if (h.host !== 'gpaway.cn' || h.origin !== 'https://gpaway.cn' || h['x-gpaway-session'] !== '1' ||
        !h['x-gpaway-account'] || (h['sec-fetch-site'] && h['sec-fetch-site'] !== 'same-origin') ||
        Object.keys(request.body).length !== 1) return response.status(403).json({ok:false});
    const cookies = require('./_lib/supabase').parseCookies(h.cookie);
    const headers = {...h};
    // A fallback token from the current tab must never displace an existing shared identity.
    if (cookies.gpaway_sso || cookies['__Host-gpaway']) delete headers.authorization;
    const auth = await getAuthenticatedUser({method:'POST',headers},{allowSuspended:true});
    if (auth.error || !auth.suspended || !auth.verified) return response.status(auth.status || 403).json({ok:false});
    const shared = require('./_lib/ticket').issueSso(auth.bearer.slice(7));
    if (shared.length > 4000) return response.status(413).json({ok:false});
    response.setHeader('Set-Cookie',[
      '__Host-gpaway=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
      ...require('./_lib/browser-session').remember(auth),
      'gpaway_sso='+shared+'; Path=/; Domain=.gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=3600'
    ]);
    return response.json({ok:true});
  }
  const portalStatus = request.method === 'GET' && !request.query?.action &&
    require('./_lib/portal-user').isPrivacyPortalRequest(request);
  const legacySuspension = request.method==='GET' && request.query?.view==='suspension';
  const authResult = await getAuthenticatedUser(request,{allowSuspended:ticket==='issue' || legacySuspension || portalStatus,
    allowHostTicket:ticket==='issue' || legacySuspension});
  if (authResult.error) return response.status(authResult.status).json({ error: authResult.error });
  if (ticket === 'subscription') return require('./_lib/subscriptions').handle(request,response,authResult);
  const { user, env } = authResult;
  const {requestLang,remember} = require('./_lib/mail-locale');
  const lang = requestLang(request);
  if (ticket === 'mail-locale') {
    if (!request.headers.authorization || request.headers.origin !== 'https://' + request.headers.host)
      return response.status(403).json({ok:false});
    const selected = request.body.language;
    const ok = await remember(env,user,['zh','zh-Hant','en'].includes(selected)?selected:lang);
    return response.status(ok?200:503).json({ok});
  }
  if (ticket==='password-changed') {
    const changed=Date.parse(user.updated_at)
    if (!(changed>Date.now()-120000) || !request.headers.authorization) return response.status(403).json({ok:false})
    const limit=await require('./_lib/login-attempts').checkBruteForce(env,'password-notice:'+user.id)
    if (limit.blocked) return response.status(429).json({ok:false})
    const result=await require('./_lib/email').sendAutomatedEmail(env,{
      lang, eventType:'password_changed',eventKey:'password_changed:'+user.id+':'+changed,to:user.email,variables:{email:user.email}
    })
    const { recordAccountActivity, detectRequestSource } = require('./_lib/account-activity')
    await recordAccountActivity(env, request, {
      userId: user.id,
      category: 'security',
      action: 'password_changed',
      source: detectRequestSource(request),
      method: 'password'
    }).catch(() => {})
    return response.status(result.sent || result.skipped?200:503).json({ok:result.sent || result.skipped})
  }
  if (ticket === 'issue') {
    if (!request.headers.authorization || request.headers.origin !== 'https://' + request.headers.host)
      return response.status(403).json({ok:false})
    const ticketLib = require('./_lib/ticket');
    const cookies = [];
    const provider = request.body?.callbackProvider;
    if (request.body?.refreshOnly === true && !require('./_lib/browser-session').matchesBrowserSession(request,user.id,authResult))
      return response.status(409).json({ok:false});
    let initial;
    // Interactive sign-ins can load the first screen with a verified, owner-bound session.
    if (provider !== undefined) {
      if (request.headers.host !== 'gpaway.cn' || request.headers['x-gpaway-account'] !== user.id ||
          !['google','azure','email'].includes(provider) || !user.identities?.some(row => row.provider === provider) ||
          !authResult.verified || authResult.suspended) return response.status(403).json({ok:false});
      initial = await require('./_lib/browser-session').bootstrap(authResult, {interactive:true}).catch(() => undefined);
      // Do not issue any cookies until the current agreements are confirmed.
      if (!initial) return response.json({ok:true, userId:user.id, initial, issued:false});
    }
    if (authResult.verified === true && ['gpaway.cn','privacy.gpaway.cn'].includes(request.headers.host)) {
      const shared = ticketLib.issueSso(authResult.bearer.slice(7));
      if (shared.length > 4000) return response.status(413).json({ok:false});
      cookies.push('__Host-gpaway=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');
      cookies.push(...require('./_lib/browser-session').remember(authResult,request.body?.refresh));
      cookies.push('gpaway_sso='+shared+'; Path=/; Domain=.gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=3600');
    } else {
      cookies.push('__Host-gpaway='+ticketLib.issue(authResult.bearer.slice(7),request.headers.host)+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=600');
      if (authResult.suspended) cookies.push(...require('./_lib/browser-session').clearRemembered());
      if (authResult.suspended && ['gpaway.cn','privacy.gpaway.cn'].includes(request.headers.host))
        cookies.push('gpaway_sso=; Path=/; Domain=.gpaway.cn; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    }
    response.setHeader('Set-Cookie', cookies.length === 1 ? cookies[0] : cookies);
    return response.json(provider ? {ok:true, userId:user.id, initial, issued:true} : {ok:true})
  }

  if (request.method === 'POST') {
    try {
      const requested = request.body?.eventType === 'register' ? 'register' : 'login';
      const ipAddress = getClientIp(request);
      const userAgent = String(request.headers['user-agent'] || '').slice(0, 300);
      const location = await resolveCityLocation(ipAddress, request);
      const { ALLOWED_LOGIN_METHODS, detectRequestSource, recordAccountActivity } = require('./_lib/account-activity');
      const source = detectRequestSource(request);
      const rawMethod = typeof request.body?.loginMethod === 'string' ? request.body.loginMethod.trim().toLowerCase() : '';
      const loginMethod = ALLOWED_LOGIN_METHODS.has(rawMethod) ? rawMethod : detectProvider(user);

      const rpcRes = await supabaseRest(env, '/rest/v1/rpc/gpaway_record_login_log', {
        method: 'POST',
        body: {
          p_user_id: user.id,
          p_email: user.email,
          p_event_type: requested,
          p_provider: detectProvider(user),
          p_ip_address: ipAddress,
          p_location: location,
          p_user_agent: userAgent,
          p_source: source,
          p_login_method: loginMethod
        }
      });
      if (!rpcRes.ok) throw new Error('Login log unavailable');
      const inserted = await rpcRes.json();
      if (typeof inserted !== 'boolean') throw new Error('Invalid login log response');
      if (inserted) {
        await recordAccountActivity(env, request, {
          userId: user.id,
          category: 'login',
          action: requested,
          source,
          method: loginMethod
        }).catch(() => {});
        await notifyTerms(env, user, lang).catch(() => console.warn('terms notice unavailable'));
      }
      return response.json({ ok: true, deduped: !inserted });
    } catch {
      console.warn('login log unavailable');
      return response.status(503).json({ ok: false, error: 'login_log_unavailable' });
    }
  }

  try {
    const [suspRes, appealRes] = await Promise.all([
      supabaseRest(
        env,
        `/rest/v1/gpaway_account_suspensions?user_id=eq.${encodeURIComponent(user.id)}&released_at=is.null&order=suspended_at.desc&limit=1`
      ),
      request.query?.view === 'suspension' ? null : supabaseRest(
        env,
        `/rest/v1/gpaway_appeals?select=id,status,created_at,handled_at,decision_reason&user_id=eq.${encodeURIComponent(user.id)}&order=created_at.desc&limit=5`
      )
    ]);

    if (!suspRes.ok) return response.status(503).json({ error: '暂时无法查询账号状态。' });
    const suspensions = await suspRes.json();
    if (!Array.isArray(suspensions)) throw Error('Invalid account status');
    const activeSuspension = suspensions[0] || null;
    const appeals = appealRes?.ok ? await appealRes.json() : [];
    const latestAppeal = Array.isArray(appeals) ? appeals[0] || null : null;
    const googleLinked = Boolean(user.identities?.some(item => item.provider === 'google'));

    const parsed = activeSuspension ? parseSuspensionReason(activeSuspension.reason) : null;

    return response.json({
      user: {
        id: user.id,
        email: user.email,
        googleLinked
      },
      suspension: activeSuspension
        ? {
            suspended: true,
            id: activeSuspension.id,
            type: parsed.type,
            ...(parsed.type.startsWith('ai_')&&{reason:parsed.detail}),
            suspendedAt: activeSuspension.suspended_at,
            suspendedAtFormatted: formatBeijingTime(activeSuspension.suspended_at)
          }
        : { suspended: false },
      latestAppeal
    });
  } catch {
    return response.status(503).json({ error: '无法读取账号状态，请稍后重试。' });
  }
};
