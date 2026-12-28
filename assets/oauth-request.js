// 用同源 HttpOnly 票据保留跨标签页回调，禁止把 PKCE 校验串放进共享明文 Cookie。
window.gpawayOAuthState=async function(scope,state,payload,discard=false){
  const res=await fetch('/api/account-status?action=oauth-state',{method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({scope,state,payload,discard}),
    redirect:'error',keepalive:discard,signal:AbortSignal.timeout(8000)});
  if(!res.ok)return null
  return (await res.json()).payload||null
}
// 只消费与回调 state 一致的请求。同标签页已保留校验串时只请服务器清除备用票据。
window.gpawayTakeOAuthState=async function(scope,state,key){
  let pending=null
  if(!state)return null
  try{
    const local=JSON.parse(sessionStorage.getItem(key)||'null')
    if(local?.state===state){
      pending=local
      sessionStorage.removeItem(key)
    }
  }catch{}
  if(pending){
    // 清理备用票据无需挡住同一页签的授权码交换。
    void window.gpawayOAuthState(scope,state,undefined,true).catch(()=>null)
    return pending
  }
  const backup=await window.gpawayOAuthState(scope,state).catch(()=>null)
  try{
    const parsed=JSON.parse(backup||'null')
    return parsed?.state===state?parsed:null
  }catch{return null}
}
// 构造授权请求。
window.gpawayOAuthRequest=async function(cfg,google,prefix){
  // 生成随机十六进制串。
  function randomHex() {
    return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
  }

  /** 计算字符串的 SHA-256 哈希字节数组（用于 PKCE code_challenge）。 */
  async function sha256Bytes(value) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  }

  const verifier=randomHex(), nonce=randomHex();
  const state=prefix+randomHex();
  const challenge=btoa(String.fromCharCode(...await sha256Bytes(verifier))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const url=google?new URL('https://accounts.google.com/o/oauth2/v2/auth'):new URL('/auth/v1/authorize',cfg.url);
  const params=google?{client_id:cfg.googleClientId,redirect_uri:cfg.googleRedirectUri,response_type:'code',scope:'openid email',state,nonce:Array.from(await sha256Bytes(nonce),b=>b.toString(16).padStart(2,'0')).join('')}:{provider:'azure',scopes:'email',redirect_to:'https://gpaway.cn/'};
  url.search=new URLSearchParams({...params,prompt:'select_account',code_challenge:challenge,code_challenge_method:google?'S256':'s256'});
  return {url,verifier,state,nonce}
}

// 回调优先于界面脚本开始校验。授权参数只由当前页面领取一次。
;(() => {
  if (typeof location === 'undefined') return
  const portal = location.origin === 'https://privacy.gpaway.cn' && location.hash.startsWith('#portal-return&')
  const url = new URL(location.href)
  const params = portal ? new URLSearchParams(location.hash.slice(1)) : url.searchParams
  const state = params.get('state')
  if (!portal && (url.origin !== 'https://gpaway.cn' || !state?.startsWith('gpaway-google-'))) return
  const code = params.get('code')
  const cancelled = params.has('error') || !code || params.getAll('code').length !== 1 || params.getAll('state').length !== 1
  if (portal) history.replaceState(null, '', '/login')
  else {
    for (const key of ['state','code','scope','authuser','prompt','error','error_description','hd']) params.delete(key)
    history.replaceState(history.state, '', url)
  }
  const scope = portal ? 'gpaway_portal_pkce' : 'gpaway_oauth_req'
  // 仅同一 state、时限以内的请求可启动身份提供方交换。
  async function prepare() {
    const pending = await window.gpawayTakeOAuthState(scope, state, portal ? 'portal.pkce' : 'gpaway.google-login')
    document.cookie = scope + '=; Domain=.gpaway.cn; Path=/; Secure; SameSite=Lax; Max-Age=0'
    const time = portal ? pending?.time : pending?.startedAt
    const google = !portal || pending?.google === true
    const prefix = google ? (portal ? 'gpaway-portal-google-' : 'gpaway-google-') : ''
    const validHex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
    if (!pending || pending.state !== state || !state?.startsWith(prefix) || !validHex(state.slice(prefix.length)) ||
        !Number.isFinite(time) || Math.abs(Date.now() - time) > 600000 ||
        !validHex(pending.verifier) || (google && !validHex(pending.nonce))) return null
    const {next,returnTo,appPath} = pending
    const dest = {next,returnTo,appPath}
    if (cancelled) return dest
    if (!google) return {...dest, google, code, verifier:pending.verifier}
    try {
      const response = await fetch('/api/google-exchange', {
        method:'POST', credentials:'same-origin', redirect:'error',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({code,verifier:pending.verifier}), signal:AbortSignal.timeout(16000)
      })
      if (response.ok) {
        const {idToken} = await response.json()
        if (idToken) return {...dest,google,idToken,nonce:pending.nonce}
      }
    } catch {}
    return dest
  }
  let pendingJob = prepare().catch(() => null)
  window.gpawayTakeLoginReturn = () => {
    const job = pendingJob
    pendingJob = null
    return job
  }
})()
