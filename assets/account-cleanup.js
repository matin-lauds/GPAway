'use strict'
const erasedAccounts=new Set()

// 仅接受格式正确的回执账号，拒绝空值和非字符串。
function validErasureId(id){
  return typeof id==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)
}

// 本地存储和会话存储可能分别被浏览器禁用，独立获取仍可访问的实例。
function availableStores(){
  const stores=[]
  for(const name of ['localStorage','sessionStorage']){
    try{stores.push(window[name])}catch{}
  }
  return stores
}

// 逐项清除回执对应的账号，某一存储发生异常也继续处理其他存储。
function eraseAccountStores(id,stores=availableStores()){
  if(!validErasureId(id))return false
  for(const store of stores){
    let keys
    try{keys=Object.keys(store)}catch{continue}
    for(const key of keys){
      try{
        const base=key.split('.corrupt.')[0]
        let owned=key.startsWith('gpaway.') && (base.endsWith(':cloud-'+id)||base.endsWith(':'+id))
        if(/^sb-.*-auth-token$/.test(key))owned=JSON.parse(store.getItem(key))?.user?.id===id
        if(key==='gpaway.totp-cache.v1')owned=JSON.parse(store.getItem(key))?.uid==='cloud-'+id
        if(key==='gpaway_portal_sso_logged')owned=store.getItem(key)===id
        if(owned)store.removeItem(key)
      }catch{ /* 独立处理损坏记录及浏览器存储异常。 */ }
    }
  }
  return true
}

// 仅清理目标账号及当前站点的私有 API 缓存，跳过单个不可读缓存。
async function eraseAccountCaches(id){
  if(!validErasureId(id)||!globalThis.caches)return
  for(const name of await caches.keys()){
    try{
      const cache=await caches.open(name)
      for(const req of await cache.keys()){
        const url=new URL(req.url)
        if(url.href.includes(id)||(url.origin===location.origin&&url.pathname.startsWith('/api/')))
          await cache.delete(req).catch(()=>{})
      }
    }catch{}
  }
}

// 只有服务器签发的回执才能撤销当前页面账号，后台清理失败不能阻止退出。
async function processAccountDeletion(){
  if(location.hostname!=='gpaway.cn')return
  let id
  try{
    if(!document.cookie.split(';').some(v=>v.trim()==='gpaway_cleanup=1'))return
    const r=await fetch('/api/account-status?action=deletion-receipt',{
      cache:'no-store',redirect:'error',credentials:'same-origin',signal:AbortSignal.timeout(8000)
    })
    if(!r.ok)return
    id=(await r.json()).id
  }catch{return}
  if(!validErasureId(id))return
  erasedAccounts.add(id)
  const active=window.__gpawayActiveAccount?.keyId==='cloud-'+id
  if(active)window.__gpawayActiveAccount=null
  window.dispatchEvent(new CustomEvent('gpaway:erased',{detail:id}))
  eraseAccountStores(id)
  // 缓存操作卡住时仍按时退出，期间切换到其他账号则保留新会话。
  let leaving=false
  function leaveErasedAccount(){
    if(leaving||!active||window.__gpawayActiveAccount)return
    leaving=true
    location.replace('/app')
  }
  const timer=active&&setTimeout(leaveErasedAccount,1500)
  try{await eraseAccountCaches(id)}catch{}finally{
    if(active){clearTimeout(timer);leaveErasedAccount()}
  }
}

// 隐私门户只传操作编号。主站在自己域内核验 HttpOnly 回执，外层页面只能收到结果。
async function processGoogleWithdrawal(event){
  if(event.origin!=='https://privacy.gpaway.cn'||event.source!==window.parent||event.data?.type!=='gpaway:withdraw')return
  const {requestId}=event.data
  if(!validErasureId(requestId))return
  window.removeEventListener('message',processGoogleWithdrawal)
  let accepted=false
  try{
    const r=await fetch('/api/google-exchange',{method:'POST',credentials:'same-origin',redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'after-deletion',requestId}),
      signal:AbortSignal.timeout(16500)})
    accepted=r.ok&&(await r.json()).status==='revoked'
  }catch{}
  window.parent.postMessage({type:'gpaway:withdraw-result',requestId,accepted},event.origin)
}

if(typeof window!=='undefined'){
  window.GPAwayEraseAccount=eraseAccountStores
  window.GPAwayEraseCaches=eraseAccountCaches
  // 防止晚到的云端快照重新写回已注销的学业状态。
  window.GPAwayAccountErased=id=>erasedAccounts.has(id)
  if(location.hostname==='gpaway.cn'){
    if(window.parent!==window&&location.pathname==='/assets/account-cleanup.html')
      window.addEventListener('message',processGoogleWithdrawal)
    window.addEventListener('pageshow',event=>{if(event.persisted)void processAccountDeletion()})
    window.addEventListener('online',processAccountDeletion)
    window.addEventListener('storage',e=>{
      if(e.key?.startsWith('gpaway.v1:cloud-')&&e.newValue===null)void processAccountDeletion()
    })
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)void processAccountDeletion()})
    void processAccountDeletion()
  }
}
if(typeof module!=='undefined')module.exports={eraseAccountStores,eraseAccountCaches,processAccountDeletion}
