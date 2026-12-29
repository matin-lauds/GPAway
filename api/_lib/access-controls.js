'use strict'
const {createHmac}=require('node:crypto')
const {getSupabaseEnv,getClientIp,supabaseRest,isAllowedOrigin}=require('./supabase')

// 仅保存管理员标识、操作类型和 UUID，审计写入失败时不执行敏感操作。
async function auditAdmin(env,id,action,body={}){
  if(typeof action!=='string'||!/^[a-z0-9_-]{1,72}$/.test(action))throw Error('Invalid action')
  const target=[body?.userId,body?.id,body?.appealId,body?.exportId].find(v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v))
  const r=await supabaseRest(env,'/rest/v1/gpaway_admin_action_log',{
    method:'POST',body:{admin_id:id,action,target_id:target||null}
  })
  if(!r.ok)throw Error('Audit unavailable')
}

// 与 Auth 内置限流叠加，保留分动作的匿名化账号计数，不接收或记录密码和验证码。
async function reserveAuth(req,res){
  if(req.method!=='POST'||!isAllowedOrigin(req.headers.origin)||req.headers.origin!=='https://'+req.headers.host)
    return res.status(403).end()
  const {kind,email}=req.body||{}
  if(!['signin','signup','send','verify','recovery'].includes(kind)||typeof email!=='string'||email.length>320||!email.trim())return res.status(400).end()
  try{
    const env=getSupabaseEnv()
    const key=require('./keys')('AUTH_LIMIT')
    const {checkBruteForce}=require('./login-attempts')
    // 使用独立用途的摘要，避免共用 IP 下的不同账号互相锁定。
    const tag=value=>createHmac('sha256',key).update(value).digest('hex')
    const address=tag(email.normalize('NFKC').trim().toLowerCase())
    const client=tag(getClientIp(req))
    const row=await checkBruteForce(env,'auth:'+kind+':'+address)
    if(!row.blocked){
      const ip=await checkBruteForce(env,'auth-ip:'+kind+':'+client+':'+address.slice(0,1))
      if(!ip.blocked)return res.json({ok:true})
    }
    res.setHeader('Retry-After','900')
    return res.status(429).json({error:'操作过于频繁，请稍后再试。'})
  }catch{return res.status(503).json({error:'暂时无法校验请求，请稍后再试。'})}
}
// 暂存 OAuth PKCE 备用参数，密文仅限签发主机和指定 state 读取。
function oauthState(req,res){
  const host=req.headers.host
  if(req.method!=='POST'||!isAllowedOrigin(req.headers.origin)||req.headers.origin!=='https://'+host)return res.status(403).end()
  const {state,payload,scope}=req.body||{}
  const portal=host==='privacy.gpaway.cn'
  const name=portal?'gpaway_portal_pkce':'gpaway_oauth_req'
  if(scope!==name||typeof state!=='string'||!/^(?:gpaway-(?:portal-)?google-)?[0-9a-f]{64}$/.test(state))return res.status(400).end()
  const prefix='__Host-'+name
  const cookie='; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='
  const ticket=require('./ticket')
  const key=require('./keys')('OAUTH_STATE')
  if(typeof payload==='string'){
    if(Buffer.byteLength(payload)>1400)return res.status(400).end()
    const sealed=ticket.issue(payload,host+'/'+state,key)
    res.setHeader('Set-Cookie',prefix+'='+sealed+cookie+'600')
    return res.json({ok:true})
  }
  const raw=require('./supabase').parseCookies(req.headers.cookie)[prefix]
  const value=raw&&ticket.open(raw,host+'/'+state,key)
  if(!value)return res.status(404).end()
  res.setHeader('Set-Cookie',prefix+'='+cookie+'0')
  return res.json(req.body.discard===true?{ok:true}:{payload:value})
}
module.exports={auditAdmin,reserveAuth,oauthState}
