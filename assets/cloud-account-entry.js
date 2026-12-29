import { createClient } from '@supabase/supabase-js';

const table = 'gpaway_account_state';
let client;
let active;
let pushTimer;
let saveInFlight;
let pendingUser, recoveryClient;
let profileWrites = Promise.resolve();
const pendingKey = 'gpaway.pending-email-verification';
const pending2faKey = 'gpaway.pending-2fa';
const microsoftRequestKey = 'gpaway.microsoft-oauth';
import release from '../api/_lib/consent-release.json';
const agreementVersion = release.version;
const privacyVersion = release.version;
const googleRequestKey = 'gpaway.google-login';
const googleStatePrefix = 'gpaway-google-';
const cloudConfigCacheKey = 'gpaway.cloud-config.v1';

// 仅保留 Supabase 登录凭据。第三方令牌无需供本站读取，已注销账号的会话不得恢复。
function sessionValue(key, raw) {
  if (raw === null || !/^sb-.*-auth-token$/.test(key)) return raw;
  let session;
  try { session = JSON.parse(raw); } catch { return null; }
  if (!session || typeof session !== 'object' || Array.isArray(session)) return null;
  if (window.GPAwayAccountErased?.(session.user?.id)) return null;
  if (!('provider_token' in session || 'provider_refresh_token' in session)) return raw;
  delete session.provider_token;
  delete session.provider_refresh_token;
  return JSON.stringify(session);
}

// 浏览器禁止访问标签页存储时仅在本页记住清理后的值，不向其他存储转移凭据。
function createTabStorage() {
  const memory = new Map();
  // 存储写入失败时尽量移除旧副本，避免旧凭据在下次加载时再次出现。
  function save(key, value) {
    try {
      if (value === null) window.sessionStorage.removeItem(key);
      else window.sessionStorage.setItem(key, value);
      memory.delete(key);
    } catch {
      memory.set(key, value);
      try { window.sessionStorage.removeItem(key); } catch {}
    }
  }
  return {
    // 登出时仍能枚举学业及 AI 缓存，避免只枚举到适配器的方法。
    listKeys() {
      const keys = new Set(memory.keys());
      try { for (const key of Object.keys(window.sessionStorage)) keys.add(key); } catch {}
      return keys;
    },
    // 读取旧版登录记录时同步移除提供商令牌。
    getItem(key) {
      let raw;
      try { raw = memory.has(key) ? memory.get(key) : window.sessionStorage.getItem(key); }
      catch { return null; }
      const value = sessionValue(key, raw);
      if (value !== raw) save(key, value);
      return value;
    },
    // 丢弃已注销账号迟到的刷新结果，保留同标签页新账号的有效会话。
    setItem(key, raw) {
      const value = sessionValue(key, raw);
      if (value !== null) save(key, value);
    },
    // 删除时同步覆盖内存回退值。
    removeItem(key) { save(key, null); }
  };
}
const sessionStorage = createTabStorage();

/** 判断当前域名是否属于 gpaway.cn（用于跨子域 Cookie Domain 设置）。 */
function isGpawayDomain() {
  return location.hostname === 'gpaway.cn' || location.hostname.endsWith('.gpaway.cn');
}

/** 清除主域与子域共享的指定 Cookie。 */
let ticketQueue = Promise.resolve();
// 将票据加入队列。
function queueTicket(ticket, accessToken, forgetOAuth=false, userId, refresh, callbackProvider) {
  ticketQueue = ticketQueue.then(() => withSessionLock(async () => {
    if (userId && window.GPAwayAccountErased?.(userId)) return false;
    const headers = {'Content-Type':'application/json'};
    if (accessToken) headers.Authorization = 'Bearer '+accessToken;
    if (callbackProvider) headers['X-GPAway-Account'] = userId;
    const result = await fetch('/api/account-status',{
      method:'POST',headers,redirect:'error',body:JSON.stringify({ticket,forgetOAuth,refresh,callbackProvider}),
      keepalive:true,signal:AbortSignal.timeout(8000)
    });
    return callbackProvider && result.ok ? result.json() : result.ok;
  })).catch(()=>false);
  return ticketQueue;
}
// 清除共享凭据。
function clearSharedCookie(name, forgetOAuth=false) {
  const cleared = name==='gpaway_at' ? queueTicket('clear',undefined,forgetOAuth) : undefined;
  const domainAttr = isGpawayDomain() ? '; Domain=.gpaway.cn' : '';
  const secureAttr = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=; Path=/${domainAttr}${secureAttr}; SameSite=Lax; Max-Age=0`;
  return cleared;
}

// 同步会话凭据。
async function syncSessionCookie(session) {
  if (!session?.access_token) return false;
  // 恢复页只消费共享会话，不能反过来延长它或覆盖另一个账号的新登录。
  if (session.refresh_token === '' || session.refresh_token?.startsWith('gpaway:')) return true;
  const ok = await queueTicket('issue',session.access_token,false,session.user?.id,session.refresh_token);
  if (ok) retainSessionHandle(session);
  return ok;
}

// 登录票据已落地时移除页签内的原始刷新凭据。
function retainSessionHandle(session) {
  // 票据写入成功后，SDK 只保留会话标识。刷新由同源接口完成，多个页签不各自轮换令牌。
  if (window.location?.origin === 'https://gpaway.cn' && session.refresh_token && session.user?.id &&
      window.GPAwaySessionRequests.remembered()) {
    const sid = sessionId(session.access_token);
    if (sid) {
      for (const key of sessionStorage.listKeys()) {
        if (!/^sb-.*-auth-token$/.test(key)) continue;
        const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
        if (saved?.access_token === session.access_token && saved.user?.id === session.user.id) {
          sessionStorage.setItem(key, JSON.stringify({...saved, refresh_token:browserHandle(saved)}));
        }
      }
    }
  }
}

// 只接收与本次身份匹配的服务端验证结果。挑战、停用、网络异常均走完整登录验证。
async function attachProvider(data, provider) {
  const {user, session} = data;
  if (!user?.id || session?.user?.id !== user.id || !session.access_token ||
      !user.identities?.some(item => item.provider === provider)) throw Error('登录身份不匹配');
  let verified;
  if (location.origin === 'https://gpaway.cn' && !window.GPAwayAccountErased?.(user.id)) {
    const result = await queueTicket('issue',session.access_token,false,user.id,session.refresh_token,provider);
    if (result?.ok && result.userId === user.id && typeof result.issued === 'boolean') {
      if (result.issued) retainSessionHandle(session);
      verified = {user, access_token:session.access_token, initial:result.initial, issued:result.issued};
    }
  }
  const method = provider === 'azure' ? 'microsoft' : 'google';
  return attach(user,session,false,method,method,verified);
}

/** 向 /api/account-status 上报登录或注册审计事件（同会话去重）。 */
function recordLoginEvent(user, explicitType, accessToken, loginMethod) {
  try {
    const token = accessToken || '';
    if (!token) return;
    const createdMs = Date.parse(user?.created_at || '');
    const eventType = explicitType || (Number.isFinite(createdMs) && Date.now() - createdMs < 120_000 ? 'register' : 'login');
    fetch('/api/account-status', {
      keepalive: true,
      method: 'POST',
      redirect: 'error',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ eventType, ...(loginMethod ? { loginMethod } : {}) })
    }).catch(() => {});
  } catch {}
}

/** 判断用户是否通过第三方 OAuth（Google/Apple/Azure）登录。 */
function isThirdPartyAuthUser(user) {
  if (!user) return false;
  const primaryProvider = user.app_metadata?.provider || '';
  if (primaryProvider && primaryProvider !== 'email') return true;
  const providers = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
  if (providers.some(p => p && p !== 'email') && !providers.includes('email')) return true;
  const identities = Array.isArray(user.identities) ? user.identities : [];
  return identities.length > 0 && !identities.some(i => i.provider === 'email');
}

/** 向主站全局 Toast/提示组件发送状态消息。 */
function notify(message) {
  window.__gpawayAnnounce?.(message);
}

/** 检测到账号被暂停时立即跳转至 /account/suspended 说明页。 */
function redirectToSuspended() {
  try { sessionStorage.setItem('gpaway_tab_alive', '1'); } catch {}
  location.replace('/account/suspended');
}

/** 从云端 gpaway_account_state 表读取当前用户的课程与 GPA 规划数据。 */
async function readState(userId) {
  const { data, error } = await client.from(table).select('state,revision').eq('user_id',userId).maybeSingle();
  if (error) throw error;
  return data;
}

/** 防抖调度云端数据保存任务，避免高频写入。 */
function queueSave() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void flushSave(), 400);
}

/** 提交原生 Auth 请求前在服务端登记本次尝试，密码和验证码只传给 Auth。 */
async function reserveAttempt(kind,email){
  const r=await fetch('/api/account-status?action=auth-attempt',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,email}),signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Object.assign(Error(r.status===429?'操作过于频繁，请稍后再试。':'暂时无法验证请求。'),{status:r.status});
}

/** 变更前取一次性许可，未通过近期身份核验的请求不会提交到 Auth。 */
async function credentialPermit(target,action) {
  const {data,error}=await target.rpc('gpaway_prepare_credential',{p_action:action});
  if (error || typeof data!=='string' || !data) throw Error('请重新登录并完成验证后再试。');
  return {gpaway_permit:data};
}

/** 仅在 Auth 确认变更后发送安全通知。 */
async function notifyPasswordChange(target) {
  const {data:{session}}=await target.auth.getSession()
  const response=await fetch('/api/account-status',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({ticket:'password-changed'})}).catch(()=>null)
  if(!response?.ok) notify('密码已更改，安全提醒邮件暂未确认送达')
}
// 清除本地账号数据。
function clearLocalAccount(account) {
  for (const storage of [localStorage,sessionStorage]) {
    for (const key of typeof storage.listKeys === 'function' ? storage.listKeys() : Object.keys(storage)) {
      const base = key.split('.corrupt.')[0];
      if (key.startsWith('gpaway.') && (base.endsWith(':guest') || base.endsWith(':cloud-'+account.id))) storage.removeItem(key);
    }
  }
}
// 处理同步冲突。
function resolveConflict(account) {
  account.conflict=true;
  if (conflictDialogOpen) return;
  conflictDialogOpen=true;
  (async () => {
    try {
      const ok = await confirmInApp({
        kicker: '云端同步',
        title: '检测到云端更新',
        message: '云端已有更新。下载本机备份并重新载入云端版本？取消将保留本机数据并暂停同步。',
        confirmText: '下载备份并继续',
        cancelText: '保留本机数据'
      });
      if (!ok) return;
      const raw=localStorage.getItem(account.storageKey);
      if (!raw) return;
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
      link.download='gpaway-backup.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      const saved = await confirmInApp({
        kicker: '云端同步',
        title: '确认备份已保存',
        message: '请确认备份已保存。继续后将载入云端记录。',
        confirmText: '载入云端记录',
        cancelText: '暂不载入'
      });
      if (!saved) return;
      if (account!==active || localStorage.getItem(account.storageKey)!==raw) return;
      localStorage.removeItem(account.storageKey);
      localStorage.removeItem(account.syncKey);
      location.reload();
    } finally {
      conflictDialogOpen=false;
    }
  })();
}
let conflictDialogOpen = false;
// 在应用内显示确认对话框，不使用浏览器原生弹窗。
function confirmInApp(options) {
  if (typeof window !== 'undefined' && typeof window.__gpawayDialog?.confirm === 'function') {
    return window.__gpawayDialog.confirm(options);
  }
  if (typeof document === 'undefined') return Promise.resolve(false);
  const tr = text => window.GPAwayI18n?.translateText?.(String(text ?? '')) ?? String(text ?? '');
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'gp-app-dialog';
    const head = document.createElement('header');
    head.className = 'dialog-head';
    const h2 = document.createElement('h2');
    h2.textContent = tr(options.title || '确认操作');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', tr('关闭弹窗'));
    head.append(h2, closeBtn);
    const body = document.createElement('div');
    body.className = 'dialog-body';
    const p = document.createElement('p');
    p.className = 'gp-app-dialog-msg';
    p.textContent = tr(options.message || '');
    body.append(p);
    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'button secondary';
    cancelBtn.textContent = tr(options.cancelText || '取消');
    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = options.danger ? 'button remove-label' : 'button primary';
    okBtn.textContent = tr(options.confirmText || '确认');
    actions.append(cancelBtn, okBtn);
    dialog.append(head, body, actions);
    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      try { if (dialog.open) dialog.close(); } catch {}
      dialog.remove();
      resolve(Boolean(result));
    };
    cancelBtn.addEventListener('click', () => finish(false));
    closeBtn.addEventListener('click', () => finish(false));
    okBtn.addEventListener('click', () => finish(true));
    dialog.addEventListener('cancel', e => { e.preventDefault(); finish(false); });
    dialog.addEventListener('click', e => {
      if (e.target !== dialog) return;
      const b = dialog.getBoundingClientRect();
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) finish(false);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
// 提交待保存数据。
async function flushSave() {
  const account = active;
  if (!account || account.conflict) return;
  if (saveInFlight) return saveInFlight;
  saveInFlight = (async () => {
    // A debounce timer can expire during a slow write. Drain newer snapshots in order.
    while (active === account && !account.conflict) {
      const raw = localStorage.getItem(account.storageKey);
      if (!raw || raw === account.synced) return;
      try {
        const payload = { state: JSON.parse(raw) };
        const query = account.revision === null
          ? client.from(table).insert({...payload,user_id:account.id})
          : client.from(table).update(payload).eq('user_id',account.id).eq('revision', account.revision);
        const { data, error } = await query.select('revision').maybeSingle();
        if (error && error.code !== '23505') throw error;
        if (!data) {
          account.conflict=true;
          if (active===account && typeof window!=='undefined') resolveConflict(account);
          return;
        }
        account.revision = data.revision;
        account.synced = raw;
        if (active===account) localStorage.setItem(account.syncKey, raw);
      } catch {
        notify('云端同步失败，本机记录已保存。');
        return;
      }
    }
  })();
  try { await saveInFlight; } finally { saveInFlight = undefined; }
}

/** 调用服务端 RPC 记录用户对当前版本服务条款与隐私政策的同意凭证。 */
async function recordServerConsent() {
  const { error: rpcError } = await client.rpc('gpaway_record_agreement_consent', {
    p_terms_version: release.confirmation,
    p_privacy_version: release.confirmation,
    p_user_agent: navigator.userAgent || ''
  });
  if (rpcError) throw rpcError;
}

/** 检查已认证会话是否开启了动态验证器，若已开启则在独立界面完成二次核验。 */
async function enforceTotpIfEnabled(user, session) {
  const token = session?.access_token;
  if (!token) throw Error('请重新登录');
  let needTotp = false;
  try {
    const res = await fetch('/api/user-totp?action=status', {
      method: 'GET',
      credentials: 'include',
      headers: { Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error('动态验证状态暂不可用');
    const info = await res.json();
    if (info?.ok !== true || typeof info.enabled !== 'boolean') throw new Error('动态验证状态无效');
    if (window.GPAwayAccountErased?.(user?.id)) return false;
    window.__gpawayHydrateUserTotp?.(info);
    needTotp = info.enabled && info.verified !== true;
  } catch {
    if (window.GPAwayAccountErased?.(user?.id)) return false;
    // 只读恢复页遇到网络错误时拒绝进入，不能顺带登出原登录页。
    if (session.refresh_token !== '' && !session.refresh_token?.startsWith('gpaway:')) {
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      clearSharedCookie('gpaway_at');
    }
    sessionStorage.removeItem(pending2faKey);
    throw new Error('动态验证状态检查失败，请重新登录');
  }

  if (!needTotp) {
    sessionStorage.removeItem(pending2faKey);
    return true;
  }

  clearSharedCookie('gpaway_at');
  window.__gpawaySetAuthBootLoading?.(false);
  window.__gpawayRevealAuthPage?.();
  const verified = await window.__gpawayPromptTotpChallenge?.(user?.email || '', token);
  if (window.GPAwayAccountErased?.(user?.id)) return false;
  sessionStorage.removeItem(pending2faKey);
  if (!verified) {
    window.__gpawayFinishTotpPanel?.();
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
    clearSharedCookie('gpaway_at');
    return false;
  }
  return true;
}

/** 完成登录后核验暂停状态与协议版本，并并行加载云端个人资料与学业数据（TOTP 状态后台静默预热，不阻塞首屏）。 */

async function attach(user, session, consentBeforeRegistration = false, oauthProvider, loginMethod, restored) {
  if (!user) return;
  let activeSession = session;
  if (!activeSession) {
    const { data } = await client.auth.getSession();
    activeSession = data?.session || null;
  }
  // 仅信任本次同源会话恢复或登录签发返回的验证结果。
  const resumed = !!restored && restored.access_token === activeSession?.access_token && restored.user.id === user.id;
  if (!resumed) {
    if (!await enforceTotpIfEnabled(user,activeSession)) {
      if (loginMethod === 'password' || loginMethod === 'google') return false;
      throw Error('请完成动态验证');
    }
  }
  if (active?.id===user.id) return;
  // 与资料读取并行，在界面可跳转前等待票据落地。
  const issued = resumed && restored.issued ? Promise.resolve(true) :
    !oauthProvider && activeSession ? syncSessionCookie(activeSession) : null;
  if (!oauthProvider) {
    recordLoginEvent(user, undefined, activeSession?.access_token, loginMethod);
  }

  const initial = resumed && restored.initial?.version === agreementVersion ? restored.initial : null;
  let needsAgreement = resumed && restored.initial === null;
  if (!initial && !needsAgreement) {
    const consent = await client.from('gpaway_agreement_consents').select('user_id')
      .eq('user_id',user.id).eq('terms_version',agreementVersion).eq('privacy_version',privacyVersion).limit(1);
    if (consent.error) throw consent.error;
    needsAgreement = !consent.data.length;
  }
  const statePromise = needsAgreement ? null : initial ? Promise.resolve(initial.cloud) : readState(user.id);
  statePromise?.catch(() => {});
  const { data: rpcSuspended, error: suspensionError } = resumed ? {data:false} : await client
    .rpc('gpaway_is_suspended')
    .abortSignal(AbortSignal.timeout(6000));
  let suspended = rpcSuspended;
  if (suspensionError || typeof suspended !== 'boolean') {
    if (!activeSession?.access_token) throw new Error('缺少登录会话');
    const result = await fetch('/api/account-status?view=suspension', {
      headers: { Authorization: 'Bearer ' + activeSession.access_token },
      credentials: 'same-origin',
      signal: AbortSignal.timeout(8000)
    });
    const status = result.ok ? (await result.json()).suspension?.suspended : undefined;
    if (typeof status !== 'boolean') throw new Error('暂时无法确认账号状态，请重试');
    suspended = status;
  }
  if (window.GPAwayAccountErased?.(user.id)) throw Error('当前账号已注销。');
  if (suspended) {
    await (issued || syncSessionCookie(activeSession));
    try { sessionStorage.setItem('gpaway.suspension-confirmed-at', String(Date.now())); } catch {}
    redirectToSuspended();
    return;
  }

  // Never interrupt an already active session merely because a confirmation round started.
  // All explicit sign-in methods (including OAuth with a validated bootstrap) carry loginMethod.
  if (!needsAgreement && loginMethod) {
    const renewal = await client.from('gpaway_agreement_consents').select('user_id')
      .eq('user_id',user.id).eq('terms_version',release.confirmation).eq('privacy_version',release.confirmation).limit(1);
    if (renewal.error) throw renewal.error;
    needsAgreement = !renewal.data.length;
  }
  if (needsAgreement) {
    window.__gpawaySetAuthBootLoading?.(false);
    if (!consentBeforeRegistration) window.__gpawayFinishTotpPanel?.();
    let pref=null;
    if (!consentBeforeRegistration && activeSession?.access_token) {
      // A failed read is not "never subscribed". Leave the optional switch disabled instead.
      try {
        const response=await fetch('/api/account-status?action=mail-preference',{
          credentials:'same-origin', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(4500),
          headers:{Authorization:'Bearer '+activeSession.access_token,'X-GPAway-Account':user.id}
        });
        if (response.ok) pref=await response.json();
      } catch {}
    }
    const agreed = consentBeforeRegistration || await window.__gpawayReadCloudAgreement(user.email,pref);
    if (window.GPAwayAccountErased?.(user.id)) throw Error('当前账号已注销。');
    if (!agreed) {
      const revokeGoogle = oauthProvider === 'google' && fetch('/api/google-exchange', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke' }),
        signal: AbortSignal.timeout(6500)
      }).then(response => response.ok).catch(() => false);
      clearSharedCookie('gpaway_at');
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      window.__gpawayFinishTotpPanel?.();
      window.__gpawayRevealAuthPage?.();
      window.__gpawayShowAuthError?.('未同意协议，已取消登录。');
      if (revokeGoogle && !await revokeGoogle) {
        window.__gpawayShowAuthError?.('未同意协议，已取消登录。请在 Google 账号的第三方连接中移除 GPAway 授权。');
      }
      return;
    }
    window.__gpawaySetAuthBootLoading?.(true, '正在保存协议并登录');
    await recordServerConsent();
    const refreshed = await client.auth.getUser();
    if (window.GPAwayAccountErased?.(user.id) || (refreshed.data?.user && refreshed.data.user.id !== user.id)) throw Error('登录账号已更换。');
    if (refreshed.data?.user) user = refreshed.data.user;
  }

  if (needsAgreement || consentBeforeRegistration) {
    const choice = window.__gpawayTakeMailChoice?.(user.email);
    if (choice && activeSession?.access_token) {
      // Optional preferences never hold up an authenticated login.
      void fetch('/api/account-status?action=mail-preference', {
        method: 'POST', redirect: 'error', credentials: 'same-origin', keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + activeSession.access_token, 'X-GPAway-Account': user.id },
        body: JSON.stringify(choice), signal: AbortSignal.timeout(10000)
      }).then(async response => {
        if (!response.ok || (await response.json()).subscribed !== choice.subscribed) throw Error();
      }).catch(() => notify('请前往隐私门户确认邮件订阅状态。'));
    }
  }
  const shared = await (issued || syncSessionCookie(activeSession));
  if (window.GPAwayAccountErased?.(user.id)) throw Error('当前账号已注销。');
  if (!shared) notify('登录成功，但暂时无法在其他页面同步登录。');
  if (oauthProvider) {
    recordLoginEvent(user, undefined, activeSession?.access_token, loginMethod || oauthProvider);
  }
  const destination = new URLSearchParams(location.search).get('privacyReturn');
  if (shared && /^\/portal\/(?:export|delete|history|account-log|authenticator|passkeys|ai|email)$/.test(destination)) {
    location.replace('https://privacy.gpaway.cn' + destination + '?agreementChecked=1');
    return;
  }
  const keyId = 'cloud-' + user.id;
  const profileKey = 'gpaway.profile.v1:' + keyId;
  const metadata = user.user_metadata || {};
  if ('gpaway_display_name' in metadata || 'gpaway_avatar' in metadata) {
    localStorage.setItem(profileKey, JSON.stringify({
      displayName: metadata.gpaway_display_name || '',
      avatar: metadata.gpaway_avatar || ''
    }));
  }
  const storageKey = 'gpaway.v1:' + keyId;
  const syncKey = 'gpaway.synced.v1:' + keyId;
  const local = localStorage.getItem(storageKey);
  const synced = localStorage.getItem(syncKey);
  const cloud = await (statePromise || readState(user.id));
  if (window.GPAwayAccountErased?.(user.id)) throw Error('当前账号已注销。');
  const remote = cloud ? JSON.stringify(cloud.state) : null;
  const dirty = local !== null && local !== synced;
  let equivalent = false;
  if (remote && synced) {
    try { equivalent = sameState(cloud.state,JSON.parse(synced)); }
    catch { notify('上次同步的缓存无法读取，已保留本机和云端记录。'); }
  }
  active = {
    id: user.id,
    isThirdParty: isThirdPartyAuthUser(user),
    storageKey,
    syncKey,
    synced,
    revision: cloud?.revision ?? null,
    conflict: Boolean(dirty && cloud && !equivalent)
  };
  if (!dirty && remote !== null) {
    localStorage.setItem(storageKey, remote);
    localStorage.setItem(syncKey, remote);
    active.synced = remote;
  }
  window.__gpawayEnterCloud({ keyId, username: user.email || '云端账号', cloud: true });
  window.__gpawayFinishTotpPanel?.();
  window.__gpawaySyncThirdPartyEmailUI?.(active.isThirdParty);
  window.__gpawaySetAuthBootLoading?.(false);
  // 直接登录在动态验证时已经加载过状态，仅共享会话恢复需要后台预热。
  if (resumed && activeSession?.access_token) {
    fetch('/api/user-totp?action=status', {
      redirect: 'error', signal: AbortSignal.timeout(8000),
      method: 'GET',
      credentials: 'include',
      headers: { Authorization: 'Bearer ' + activeSession.access_token }
    }).then(r => (r.ok ? r.json() : null)).then(info => {
      if (active?.id===user.id && info?.ok) window.__gpawayHydrateUserTotp?.(info);
      else window.__gpawayRefreshUserTotp?.();
    }).catch(() => {});
  }
  if (!('gpaway_display_name' in metadata || 'gpaway_avatar' in metadata)) {
    let profile;
    try { profile = JSON.parse(localStorage.getItem(profileKey) || '{}') || {}; }
    catch { profile = {}; notify('本机个人资料缓存无法读取，请在设置中重新保存。'); }
    if (profile.displayName || profile.avatar) window.__gpawayCloud.saveProfile(profile);
  }
  if (active.conflict) resolveConflict(active);
  else if (dirty) queueSave();
}

/** 深度比对两份学业规划状态对象是否一致，避免冗余保存。 */
function sameState(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && sameState(left[key], right[key]));
}

/** 校验 OAuth 登录回跳地址是否属于 GPAway 合法域名，防止开放重定向漏洞。 */
function isAllowedReturnTarget(raw) {
  if (typeof raw !== 'string' || !raw) return false;
  if (/^\/account\/(appeal|suspended)$/.test(raw)) return true;
  try {
    const parsed = new URL(raw);
    return parsed.origin === 'https://privacy.gpaway.cn' && !parsed.username && !parsed.password &&
      /^\/(?:portal(?:\/(?:export|delete|history|account-log|authenticator|passkeys|ai|email))?)?$/.test(parsed.pathname);
  } catch {
    return false;
  }
}

/** 领取同一回调已完成的交换结果，继续账号验证。 */
async function finishGoogleLogin(callback) {
  if (!callback.idToken) throw new Error('登录失败');
  sessionStorage.setItem(pending2faKey, '1');
  const { idToken } = callback;
  const { data, error } = await client.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
    nonce: callback.nonce
  });
  if (error || !data?.user || !data?.session) {
    sessionStorage.removeItem(pending2faKey);
    throw error || new Error('登录失败');
  }

  // 返回其他页面时不会经过 attach，必须先在这里验证。
  if (callback.returnTo) {
    if (!await enforceTotpIfEnabled(data.user, data.session)) return;
    if (!await syncSessionCookie(data.session)) throw Error('无法同步登录状态');
    recordLoginEvent(data.user, undefined, data.session?.access_token, 'google');
    const sep = callback.returnTo.includes('?') ? '&' : '?';
    location.replace(callback.returnTo + sep + '_from_auth=1');
    return;
  }
  try {
    if (await attachProvider(data, 'google') === false) return;
    window.__gpawayRestoreAppDestination?.(callback.appPath);
  } finally {
    sessionStorage.removeItem(pending2faKey);
  }
}

let _resolveCloudReady;
window.__gpawayCloudReady = new Promise(resolve => { _resolveCloudReady = resolve; });
// 仅比较已存在会话是否一致，登录权限始终由服务端重新判断。
function sessionId(token) {
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id;
  } catch { return null; }
}

const {withSessionLock, sharedSession} = window.GPAwaySessionRequests;

function browserHandle(session) {
  return 'gpaway:' + session.user.id + ':' + sessionId(session.access_token);
}

// SDK 通过不含令牌的句柄请求续期。切号、退出和会话撤销时不接收其他会话。
async function refreshBrowserSession(handle) {
  const [,owner] = handle.split(':');
  const result = await sharedSession('resume',owner);
  if (result.status >= 500) return Response.json({message:'暂时无法恢复登录'}, {status:503});
  const session = result.ok ? await result.json() : null;
  if (!session?.renewable || !session.user?.id || browserHandle(session) !== handle ||
      window.GPAwayAccountErased?.(owner)) {
    return Response.json({message:'会话已结束',error_code:'refresh_token_not_found'}, {status:400});
  }
  return Response.json({user:session.user, access_token:session.access_token, token_type:'bearer',
    refresh_token:handle, expires_at:session.expires_at, expires_in:session.expires_at - Math.floor(Date.now()/1000)});
}

// 首次恢复与配置读取并行。不要把首屏数据或验证状态写入 SDK 缓存。
async function restoreSharedSession(key, pending) {
  const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
  const result = await (pending || sharedSession('resume', undefined, true));
  if (!result) throw Error('暂时无法恢复登录');
  if (!result.ok) {
    if (saved?.refresh_token === '' || saved?.refresh_token?.startsWith('gpaway:')) sessionStorage.removeItem(key);
    if (result.status >= 500) throw Error('暂时无法恢复登录');
    return;
  }
  const session = await result.json();
  if (!session.user?.id || !session.access_token || !sessionId(session.access_token) ||
      window.GPAwayAccountErased?.(session.user.id)) throw Error('会话不可用');
  const original = saved?.refresh_token && !saved.refresh_token.startsWith('gpaway:') &&
    saved.user?.id === session.user.id && sessionId(saved.access_token) === sessionId(session.access_token);
  if (!original || session.renewable) {
    const {access_token, expires_at, user} = session;
    sessionStorage.setItem(key,JSON.stringify({access_token,expires_at,user,token_type:'bearer',
      refresh_token:session.renewable ? browserHandle(session) : ''}));
  }
  return session;
}

/** 初始化主站云端账号模块、恢复会话并绑定登录/注册/登出与数据同步钩子。 */
async function initialize() {
  if (!window.__gpawayEnterCloud) return;
  const googleReturn = window.gpawayTakeLoginReturn?.();
  const callbackUrl = new URL(location.href);
  const microsoftReturn = !googleReturn && sessionStorage.getItem(microsoftRequestKey);
  let microsoftCode;
  if (microsoftReturn) {
    const p = callbackUrl.searchParams;
    if (!p.has('error') && p.getAll('code').length === 1) microsoftCode = p.get('code');
    for (const name of ['code','error','error_code','error_description','state']) p.delete(name);
    if (callbackUrl.hash.startsWith('#error=')) callbackUrl.hash = '';
    history.replaceState(history.state, '', callbackUrl);
  }
  if (googleReturn || microsoftReturn) window.__gpawaySetAuthBootLoading?.(true, '正在完成登录验证');
  const pendingResume = googleReturn || microsoftReturn ? null : window.GPAwaySessionRequests.takeInitial();
  let restored;
  // Only the same-origin configuration endpoint may choose the authentication server.
  try { localStorage.removeItem(cloudConfigCacheKey); } catch {}
  const response = await window.gpawayCloudConfigRequest ||
    await fetch('/api/cloud-config', {redirect:'error',signal:AbortSignal.timeout(12000)});
  delete window.gpawayCloudConfigRequest;
  if (!response.ok) throw Error('登录配置暂不可用');
  const config = await response.json();
  if (!config?.key || new URL(config.url).protocol !== 'https:') throw Error('登录配置无效');
  const authOrigin = new URL(config.url).origin;
  try {
    for (const key of Object.keys(localStorage)) if (/^sb-.*-auth-token$/.test(key)) localStorage.removeItem(key);
  } catch {}
  const storageKey = 'sb-' + new URL(config.url).hostname.split('.')[0] + '-auth-token';
  if (window.__gpawayDirectLogin) {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    if (saved?.refresh_token === '' || saved?.refresh_token?.startsWith('gpaway:')) sessionStorage.removeItem(storageKey);
  }
  if (pendingResume) {
    try { restored = await restoreSharedSession(storageKey, pendingResume); }
    catch {
      // 恢复失败仍保留登录入口；无独立刷新凭据的页签不能沿用上一次的临时副本。
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      if (saved?.refresh_token === '' || saved?.refresh_token?.startsWith('gpaway:')) sessionStorage.removeItem(storageKey);
    }
  }
  client = createClient(config.url, config.key, {
    auth: {
      flowType: 'pkce',
      storage: sessionStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: !googleReturn && !microsoftReturn
    },
    global: {
      // 发起网络请求。
      fetch(input, options) {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin === authOrigin && url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
          const handle = JSON.parse(options?.body || '{}').refresh_token;
          if (typeof handle === 'string' && handle.startsWith('gpaway:')) return refreshBrowserSession(handle);
        }
        if (url.origin !== authOrigin || !url.pathname.startsWith('/auth/v1/') || !AbortSignal.any) {
          return fetch(input, options);
        }
        const timeout = AbortSignal.timeout(15000);
        const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
        return fetch(input, { ...options, redirect:'error', signal });
      }
    }
  });

  // 获取访问令牌。
  window.__gpawayGetAccessToken = async () => {
    const { data } = await client.auth.getSession();
    if (window.GPAwayAccountErased?.(data?.session?.user?.id)) return '';
    return data?.session?.access_token || '';
  };

  // 确定邮件语言。
  const mailLanguage = () => window.GPAwayI18n?.getLang?.() || 'zh';
  // 构造邮件跳转地址。
  const mailRedirect = () => redirect + '?lang=' + mailLanguage();
  let localeQueue = Promise.resolve(), lastLocale;
  // 同步邮件语言。
  function syncMailLanguage(session) {
    if (!session?.access_token || window.GPAwayAccountErased?.(session.user?.id) || sessionStorage.getItem(pending2faKey) === '1') return;
    const language = mailLanguage();
    const key = sessionId(session.access_token) + ':' + session.user?.id + ':' + language;
    if (lastLocale === key) return;
    lastLocale = key;
    localeQueue = localeQueue.then(() => fetch('/api/account-status', {
      method:'POST', keepalive:true, redirect:'error', signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
      body:JSON.stringify({ticket:'mail-locale', language})
    })).then(response => {
      if (!response.ok && lastLocale === key) lastLocale = undefined;
    }).catch(() => { if (lastLocale === key) lastLocale = undefined; });
  }
  window.addEventListener('gpaway:langchange', () => {
    client.auth.getSession().then(({data})=>syncMailLanguage(data.session)).catch(()=>{});
  });
  client.auth.onAuthStateChange((event, session) => {
    if (sessionStorage.getItem(microsoftRequestKey)) return;
    if (sessionStorage.getItem(pending2faKey) === '1') return;
    if ((event === 'INITIAL_SESSION' || event === 'SIGNED_IN') && session?.access_token &&
        JSON.parse(sessionStorage.getItem(storageKey) || 'null')?.access_token === session.access_token) syncMailLanguage(session);
    // 其他标签页也会广播登录和退出，仅本标签实际刷新的凭据可以同步。
    if (event === 'TOKEN_REFRESHED' && active?.id === session?.user?.id && session?.access_token &&
        JSON.parse(sessionStorage.getItem(storageKey) || 'null')?.access_token === session.access_token) syncSessionCookie(session);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !active || sessionStorage.getItem(pending2faKey) === '1' || location.origin !== 'https://gpaway.cn') return;
    const owner = active.id;
    sharedSession('probe', owner).then(async result => {
      if (active?.id !== owner) return;
      if (result.status === 409) {
        sessionStorage.removeItem(storageKey);
        location.reload();
      } else if (result.status === 401 || result.status === 403) {
        // 门户已主动退出时移除失效标签会话，避免旧页面再次签发票据。
        const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
        if (saved?.user?.id !== owner) return;
        const check = await fetch('/api/account-status', {headers:{Authorization:'Bearer '+saved.access_token},cache:'no-store',signal:AbortSignal.timeout(8000)});
        if (active?.id === owner && (check.status === 401 || check.status === 403) && saved.expires_at*1000 > Date.now()) {
          sessionStorage.removeItem(storageKey);
          location.reload();
        }
      } else if (result.ok) {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
        if (saved?.refresh_token === '' && saved.expires_at*1000 < Date.now()+90000) await restoreSharedSession(storageKey);
      }
    }).catch(() => {});
  });

  /** 调用 /api/major-change 发送换专业验证码或提交经验证的专业变更。 */
  async function requestMajorChange(payload, account) {
    const { data, error } = await client.auth.getSession();
    if (error || !account || active !== account || data.session?.user?.id !== account.id) {
      throw new Error('请重新登录云端账号。');
    }
    const response = await fetch('/api/major-change', {
      method: 'POST',
      credentials: 'include',
      headers: { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(result.error || '更换专业服务暂不可用。'), { status: response.status });
    return result;
  }

  const redirect = location.origin + location.pathname;
  window.__gpawayCloud = {
    // 发送邮箱验证码。
    async sendEmailCode(email) {
      await reserveAttempt('send',email);
      const { error } = await client.auth.signInWithOtp({
        email, options: { shouldCreateUser: false, emailRedirectTo: mailRedirect() }
      });
      if (error && (error.status===429 || !error.status || error.status>=500)) throw error;
    },
    // 重发注册验证码。
    async resendRegistrationCode(email) {
      await reserveAttempt('signup',email);
      const { error } = await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: mailRedirect() } });
      if (error) throw error;
    },
    // 发送注册验证码。
    async sendRegistrationCode(email, password) {
      await reserveAttempt('signup',email);
      const settings = await fetch(new URL('/auth/v1/settings', config.url), {
        headers: { apikey: config.key }, signal: AbortSignal.timeout(10000)
      });
      if (!settings.ok || (await settings.json()).mailer_autoconfirm !== false) {
        throw new Error('Email confirmation is unavailable');
      }
      const { error } = await client.auth.signUp({
        email, password, options: { data: {gpaway_lang:mailLanguage()}, emailRedirectTo: mailRedirect() }
      });
      if (error && !['user_already_exists', 'email_exists'].includes(error.code)) throw error;
    },
    // 发送恢复验证码。
    async sendRecoveryCode(email) {
      await reserveAttempt('recovery',email);
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: mailRedirect() });
      if (error) throw error;
    },
    // 验证邮箱验证码。
    async verifyEmailCode(email, token, type = 'email') {
      await reserveAttempt('verify',email);
      sessionStorage.setItem(pendingKey, 'true');
      recoveryClient = type==='recovery' ? createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'reset-only'}}) : undefined;
      const { data, error } = await (recoveryClient || client).auth.verifyOtp({ email, token, type });
      if (error || !data?.user || !data.session) {
        sessionStorage.removeItem(pendingKey);
        throw error || new Error('Missing verified user');
      }
      if (!await enforceTotpIfEnabled(data.user,data.session)) throw Error('请完成动态验证')
      pendingUser = data.user;
      if (!recoveryClient) syncSessionCookie(data.session);
    },
    // 完成邮箱登录。
    async finishEmailLogin(consentBeforeRegistration = false) {
      if (recoveryClient) throw Error('请先设置密码');
      const user = pendingUser;
      if (!user) throw new Error('Missing verified user');
      await attach(user, undefined, consentBeforeRegistration, undefined, 'email_code');
      pendingUser = undefined;
      sessionStorage.removeItem(pendingKey);
    },
    // 清除待处理状态。
    async discardPending() {
      if (recoveryClient) { await recoveryClient.auth.signOut({scope:'local'}); recoveryClient=undefined; }
      pendingUser = undefined;
      const { error } = await client.auth.signOut({ scope: 'local' });
      clearSharedCookie('gpaway_at');
      if (error) throw error;
      sessionStorage.removeItem(pendingKey);
    },
    // 验证后设置密码。
    async setVerifiedPassword(password) {
      if (!pendingUser) throw new Error('Missing verified user');
      const target = recoveryClient || client;
      const permit=await credentialPermit(target,'password');
      const { data, error } = await target.auth.updateUser({ password,data:permit });
      if (error) throw error;
      const revoked = await target.auth.signOut({scope: 'others'});
      if (revoked.error) throw revoked.error;
      if (recoveryClient) await notifyPasswordChange(target);
      if (recoveryClient) {
        const {data:{session}} = await target.auth.getSession();
        const restored = await client.auth.setSession(session);
        if (restored.error) throw restored.error;
        recoveryClient=undefined;
      }
      pendingUser = data.user;
    },
    // 使用密码登录。
    async passwordLogin(email, password) {
      await reserveAttempt('signin',email);
      sessionStorage.setItem(pending2faKey, '1');
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error || !data?.session?.access_token) {
        sessionStorage.removeItem(pending2faKey);
        throw error || new Error('登录失败');
      }
      try {
        await attach(data.user, data.session, false, undefined, 'password');
      } finally {
        window.__gpawayFinishTotpPanel?.();
      }
    },
    // 保存个人资料。
    saveProfile(profile) {
      const account = active;
      profileWrites = profileWrites.then(async () => {
        if (!account || account !== active) return;
        const { error } = await client.auth.updateUser({
          data: {
            gpaway_display_name: profile.displayName || '',
            gpaway_avatar: profile.avatar || ''
          }
        });
        if (error) throw error;
      }).catch(() => notify('资料尚未同步到云端，请重试保存。'));
    },
    // 修改密码。
    async changePassword(currentPassword, password) {
      const account = active;
      const email = await this.currentEmail();
      if (!account || !email) throw new Error('Missing active account');
      await reserveAttempt('signin',email);
      const { data, error } = await client.auth.signInWithPassword({ email, password: currentPassword });
      if (error || data.user?.id !== account.id) throw error || new Error('Account mismatch');
      if (!await enforceTotpIfEnabled(data.user,data.session)) throw Error('请完成动态验证');
      const permit=await credentialPermit(client,'password');
      const result = await client.auth.updateUser({ password,data:permit });
      if (result.error) throw result.error;
      const revoked=await client.auth.signOut({scope: 'others'});
      if (revoked.error) throw revoked.error;
      await syncSessionCookie(data.session);
      await notifyPasswordChange(client);
    },
    // 申请变更邮箱。
    async requestEmailChange(email) {
      if (active?.isThirdParty) {
        throw new Error('第三方登录账号不支持直接修改邮箱。');
      }
      const permit=await credentialPermit(client,'email');
      const { data, error } = await client.auth.updateUser({ email,data:permit }, { emailRedirectTo: mailRedirect() });
      if (error) throw error;
      return Date.parse(data.user?.email_change_sent_at) || Date.now();
    },
    // 读取待变更邮箱。
    async pendingEmailChange() {
      const { data, error } = await client.auth.getUser();
      if (error || !active || data.user?.id !== active.id) throw error || new Error('Missing active account');
      const user = data.user;
      const sentAt = Date.parse(user.email_change_sent_at);
      return user.new_email && Number.isFinite(sentAt)
        ? { original: user.email, requested: user.new_email, sentAt } : null;
    },
    // 确认邮箱变更。
    async verifyEmailChange(email, token) {
      await reserveAttempt('verify',email);
      const { data, error } = await client.auth.verifyOtp({ email, token, type: 'email_change' });
      if (error) throw error;
      if (data.session && data.user?.id === active?.id) await syncSessionCookie(data.session);
    },
    // 获取当前邮箱。
    async currentEmail() {
      const { data, error } = await client.auth.getUser();
      if (error) throw error;
      return data.user?.email;
    },
    // 生成Google登录地址。
    async googleLoginUrl(returnTo = '') {
      if (!config.googleClientId || !config.googleRedirectUri || !window.crypto?.subtle) {
        throw new Error('Google sign-in unavailable');
      }
      const {url,verifier,state,nonce}=await window.gpawayOAuthRequest(config,true,googleStatePrefix);
      const reqPayload = JSON.stringify({ verifier, nonce, state, returnTo, appPath:returnTo ? '' : window.__gpawayCurrentAppDestination?.(), startedAt: Date.now() });
      try { sessionStorage.setItem(googleRequestKey, reqPayload); } catch {}
      await window.gpawayOAuthState('gpaway_oauth_req',state,reqPayload).catch(()=>null);
      return url.href;
    },
    // 生成第三方登录地址。
    async socialLoginUrl(provider) {
      if (provider !== 'azure') {
        const response = await fetch(new URL('/auth/v1/settings', config.url), {
          headers: { apikey: config.key }, signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error('Cannot check social sign-in');
        const settings = await response.json();
        if (!settings.external?.[provider]) {
          throw Object.assign(new Error('This sign-in provider has not been enabled'), { code: 'provider_disabled' });
        }
      }
      const { data, error } = await client.auth.signInWithOAuth({
        provider,
        options: { scopes: 'email', redirectTo: provider === 'azure' ? location.origin + '/' : redirect, skipBrowserRedirect: true,
          ...(provider === 'azure' ? { queryParams: { prompt: 'select_account' } } : {}) }
      });
      if (error || !data?.url) throw error || new Error('Social authorization unavailable');
      if (provider === 'azure') sessionStorage.setItem(microsoftRequestKey, window.__gpawayCurrentAppDestination?.() || '1');
      return data.url;
    },
    // 使用通行密钥登录。
    async passkeyLogin() {
      // 将Base64URL解码为字节。
      const b64uToBytes = (str) => {
        const pad = '='.repeat((4 - (str.length % 4)) % 4);
        const raw = atob((String(str || '').replace(/-/g, '+').replace(/_/g, '/')) + pad);
        const out = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
      };
      // 将字节编码为Base64URL。
      const bytesToB64u = (buf) => {
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
      };
      if (!window.PublicKeyCredential || !navigator.credentials?.get) {
        throw Object.assign(new Error('当前浏览器不支持通行密钥。'), { code: 'unsupported' });
      }
      const optRes = await fetch('/api/user-totp', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'passkey-login-options' })
      });
      const optData = await optRes.json().catch(() => ({}));
      if (!optRes.ok || !optData?.ok || !optData?.options) {
        throw new Error(optData.error || '无法启动通行密钥验证。');
      }
      const cred = await navigator.credentials.get({
        publicKey: {
          challenge: b64uToBytes(optData.options.challenge),
          rpId: optData.options.rpId,
          timeout: optData.options.timeout || 60000,
          userVerification: optData.options.userVerification || 'required'
        }
      });
      if (!cred) throw Object.assign(new Error('已取消通行密钥验证。'), { name: 'NotAllowedError' });
      const verRes = await fetch('/api/user-totp', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'passkey-login-verify',
          challengeId: optData.challengeId,
          credential: {
            id: cred.id,
            rawId: bytesToB64u(cred.rawId),
            type: cred.type,
            response: {
              clientDataJSON: bytesToB64u(cred.response.clientDataJSON),
              authenticatorData: bytesToB64u(cred.response.authenticatorData),
              signature: bytesToB64u(cred.response.signature),
              userHandle: cred.response.userHandle ? bytesToB64u(cred.response.userHandle) : null
            }
          }
        })
      });
      const verData = await verRes.json().catch(() => ({}));
      if (!verRes.ok || !verData?.ok || !verData?.tokenHash) {
        throw new Error(verData.error || '通行密钥验证失败。');
      }
      sessionStorage.setItem(pending2faKey, '1');
      try {
        const { data, error } = await client.auth.verifyOtp({ token_hash: verData.tokenHash, type: 'magiclink' });
        if (error || !data?.user || !data?.session?.access_token) {
          throw error || new Error('登录会话创建失败。');
        }
        // attach checks the server's TOTP status before opening the app.
        await attach(data.user, data.session, false, undefined, 'passkey');
      } catch (err) {
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
        clearSharedCookie('gpaway_at');
        throw err;
      } finally {
        sessionStorage.removeItem(pending2faKey);
      }
    },
    // 完成恢复后的登录。
    async finishRecoveryResetLogin(tokenHash, proofToken) {
      sessionStorage.setItem(pending2faKey, '1');
      try {
        const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
        if (error || !data?.user || !data?.session?.access_token) {
          throw error || new Error('登录会话创建失败。');
        }
        const pr = await fetch('/api/user-totp', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + data.session.access_token
          },
          body: JSON.stringify({ action: 'prove-auth-session', proofToken })
        });
        if (!pr.ok) throw new Error('安全会话确认失败。');
        await attach(data.user, data.session, false, undefined, 'recovery_code');
      } catch (err) {
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
        clearSharedCookie('gpaway_at');
        throw err;
      } finally {
        sessionStorage.removeItem(pending2faKey);
      }
    },
    save: queueSave,
    // 立即提交变更。
    acceptPlan(owner, revision, apply) {
      const account=active
      if (!account || account.id!==owner || account.conflict || saveInFlight ||
          account.revision+1!==revision || localStorage.getItem(account.storageKey)!==account.synced) return false
      apply()
      account.synced=localStorage.getItem(account.storageKey)
      account.revision=revision
      return true
    },
    async flushNow() {
      clearTimeout(pushTimer);
      await saveInFlight;
      await flushSave();
      const account = active;
      if (!account) return { synced: false, error: 'not_logged_in' };
      if (account.conflict) return { synced: false, error: 'conflict' };
      const raw = localStorage.getItem(account.storageKey);
      return { synced: !raw || raw === account.synced, revision: account.revision };
    },
    // 发送转专业验证码。
    async sendMajorChangeCode(major) {
      return requestMajorChange({ step: 'code', major }, active);
    },
    // 提交专业变更。
    async commitMajorChange(next, code) {
      const account = active;
      if (!account) throw new Error('请重新登录云端账号。');
      clearTimeout(pushTimer);
      await saveInFlight;
      await flushSave();
      const raw = localStorage.getItem(account.storageKey);
      if (account !== active || account.conflict || (raw && raw !== account.synced)) {
        throw new Error('云端记录尚未同步，请同步后再试。');
      }
      const data = await requestMajorChange({
        step: 'commit', major: next.major, next, revision: account.revision, code
      }, account);
      if (data?.status === 'invalid_code') throw new Error('验证码不正确、已过期，或与所选专业不匹配，请重新发送。');
      if (data?.status === 'suspended') {
        active = undefined;
        try { sessionStorage.setItem('gpaway.suspension-confirmed-at', String(Date.now())); } catch {}
        redirectToSuspended();
        return 'suspended';
      }
      if (data?.status !== 'saved') throw new Error('云端记录已变更，请重新登录后重试。');
      account.revision = data.revision;
      return 'saved';
    },
    // 退出登录。
    async logout() {
      clearTimeout(pushTimer);
      await saveInFlight;
      await profileWrites;
      await flushSave();
      const account=active;
      if (account && (account.conflict || (localStorage.getItem(account.storageKey) && localStorage.getItem(account.storageKey)!==account.synced))) {
        const ok = await confirmInApp({
          kicker: '账号安全',
          title: '仍有未同步的数据',
          message: '仍有未同步的数据。继续退出会清除本机记录，请先备份。确定退出？',
          confirmText: '确认退出',
          cancelText: '取消',
          danger: true
        });
        if (!ok) throw Error('Cancelled');
      }
      window.__gpawayClearUserTotpCache?.();
      if (!await clearSharedCookie('gpaway_at',true)) throw Error('会话清理失败');
      try { sessionStorage.removeItem(googleRequestKey); } catch {}
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      if (account) clearLocalAccount(account);
      active = undefined;
    }
  };

  _resolveCloudReady?.(true);
  if (sessionStorage.getItem(pendingKey)) {
    await window.__gpawayCloud.discardPending().catch(() => {});
  }
  if (sessionStorage.getItem(pending2faKey) === '1') {
    sessionStorage.removeItem(pending2faKey);
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
    clearSharedCookie('gpaway_at');
  }
  // 其他标签页注销当前账号后，停止排队的同步任务并清空内存身份。
  window.addEventListener('gpaway:erased',event=>{
    if (event.detail===pendingUser?.id) pendingUser=undefined;
    if (event.detail!==active?.id) return;
    clearTimeout(pushTimer);
    active=undefined;
    window.__gpawayClearUserTotpCache?.(event.detail);
  });
  window.addEventListener('online', queueSave);

  try {
    if (googleReturn) {
      const googleCallback = await googleReturn || {};
      if (!isAllowedReturnTarget(googleCallback.returnTo)) googleCallback.returnTo = '';
      try {
        await finishGoogleLogin(googleCallback);
      } catch (error) {
        window.__gpawayFinishTotpPanel?.();
        if (googleCallback.returnTo) {
          const sep = googleCallback.returnTo.includes('?') ? '&' : '?';
          location.replace(googleCallback.returnTo + sep + 'auth_error=login_failed');
          return;
        }
        window.__gpawaySetAuthBootLoading?.(false);
        window.__gpawayRevealAuthPage?.();
        window.__gpawayShowAuthError?.('登录失败');
      }
      return;
    }

    if (microsoftReturn) {
      try {
        if (!microsoftCode) throw new Error('Microsoft login cancelled');
        const {data, error} = await client.auth.exchangeCodeForSession(microsoftCode);
        if (error) throw error;
        if (await attachProvider(data, 'azure') === false) return;
        window.__gpawayRestoreAppDestination?.(microsoftReturn);
      } catch {
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
        clearSharedCookie('gpaway_at');
        window.__gpawayFinishTotpPanel?.();
        window.__gpawaySetAuthBootLoading?.(false);
        window.__gpawayRevealAuthPage?.();
        window.__gpawayShowAuthError?.('Microsoft 登录未完成，请重试。');
      } finally {
        sessionStorage.removeItem(microsoftRequestKey);
      }
      return;
    }
    const {data: sessionData} = await client.auth.getSession();
    if (sessionData?.session) {
      window.__gpawaySetAuthBootLoading?.(true, '正在恢复登录状态…');
      const expiresAtMs = Number(sessionData.session.expires_at || 0) * 1000;
      const isFresh = expiresAtMs > Date.now() + 30_000;
      if (isFresh && sessionData.session.user) {
        try {
          await attach(sessionData.session.user, sessionData.session, false, undefined, undefined, restored);
          return;
        } catch {}
      }
      if (!sessionData.session.refresh_token) throw Error('暂时无法恢复此登录');
      const { data: refreshed, error: refreshErr } = await client.auth.refreshSession();
      if (!refreshErr && refreshed?.session?.user) {
        await attach(refreshed.session.user, refreshed.session);
        return;
      }
      // 处理授权失效。
      const authRevoked = (err) => {
        const st = Number(err?.status || 0);
        const code = String(err?.code || '').toLowerCase();
        return st === 401 || st === 403 || code.includes('refresh_token') || code.includes('invalid_grant') || code.includes('user_not_found');
      };
      if (sessionData.session.user && !authRevoked(refreshErr)) {
        await attach(sessionData.session.user, sessionData.session);
        return;
      }
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
    }

    window.__gpawaySetAuthBootLoading?.(false);
    window.__gpawayRevealAuthPage?.();
  } catch {
    window.__gpawaySetAuthBootLoading?.(false);
    window.__gpawayRevealAuthPage?.();
    notify('登录状态检查失败，请重新登录。');
  }
}

initialize().catch(() => {
  _resolveCloudReady?.(false);
  window.__gpawaySetAuthBootLoading?.(false);
  window.__gpawayRevealAuthPage?.();
  notify('云端账号暂不可用。请稍后重试。');
});
