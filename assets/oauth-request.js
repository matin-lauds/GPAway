// 用同源 HttpOnly 票据保留跨标签页回调，禁止把 PKCE 校验串放进共享明文 Cookie。
window.gpawayOAuthState=async function(scope,state,payload,discard=false){
  const res=await fetch('/api/account-status?action=oauth-state',{method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({scope,state,payload,discard}),
    redirect:'error',signal:AbortSignal.timeout(8000)});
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
  const backup=await window.gpawayOAuthState(scope,state,undefined,!!pending).catch(()=>null)
  if(pending)return pending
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
