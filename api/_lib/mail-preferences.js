'use strict'
const {supabaseRest,getSupabaseEnv}=require('./supabase')
const uuid=require('./uuid')

async function read(env,path,opts) {
  const response=await supabaseRest(env,'/rest/v1/'+path,opts)
  if (!response.ok) throw Error('Mail storage unavailable')
  return response.json()
}
const rpc=(env,name,body)=>read(env,'rpc/gpaway_mail_'+name,{method:'POST',body})

async function archive(env,user) {
  return rpc(env,'preference',{p_user:user.id,p_address:user.email,p_choice:null,p_source:null})
}

// A one-click POST or the link in the message can only revoke that particular subscription.
// GET requests from inbox scanners never change a user's preferences.
async function handle(req,res) {
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  const {host,origin}=req.headers
  if (req.query.action==='mail-unsubscribe') {
    if (host!=='gpaway.cn') return res.status(403).end()
    const grant=req.query.grant || req.body?.grant
    if (typeof grant!=='string' || !uuid.test(grant)) return res.status(400).json({error:'无效链接'})
    if (req.method==='GET') {
      res.setHeader('Location','/assets/mail-unsubscribe.html#'+grant)
      return res.status(303).end()
    }
    const oneClick=req.body?.['List-Unsubscribe']==='One-Click' ||
      (typeof req.body==='string' && new URLSearchParams(req.body).get('List-Unsubscribe')==='One-Click')
    if (req.method!=='POST' || (!oneClick && (origin!=='https://gpaway.cn' || req.body?.grant!==grant)))
      return res.status(403).end()
    if (await rpc(getSupabaseEnv(),'unsubscribe',{p_grant:grant})!==true) throw Error('Unsubscribe not saved')
    return res.json({ok:true})
  }

  if (!['gpaway.cn','privacy.gpaway.cn'].includes(host) ||
      ((req.method==='POST' || origin) && origin!=='https://'+host)) return res.status(403).end()
  const auth=await require('./portal-user').privacyUser(req)
  if (auth.error) return res.status(auth.status).json({error:auth.error})
  if (auth.user.id!==req.headers['x-gpaway-account']) return res.status(409).json({error:'请确认当前登录账号。'})
  if (host==='privacy.gpaway.cn' && await require('./privacy-verification').privacyVerificationRequired(req,auth))
    return res.status(403).json({code:'totp_required',error:'请先完成动态验证。'})
  let choice=null
  if (req.method==='POST') {
    if (typeof req.body?.subscribed!=='boolean' || Object.keys(req.body).length!==1)
      return res.status(400).json({error:'请确认订阅选择。'})
    choice=req.body.subscribed
  }
  const result=await rpc(auth.env,'preference',{p_user:auth.user.id,p_address:auth.user.email,p_choice:choice,
    p_source:host==='privacy.gpaway.cn'?'portal':'agreement'})
  if (typeof result?.subscribed!=='boolean') return res.status(409).json({error:'请确认邮箱已经验证。'})
  return res.json(result)
}
module.exports={handle,archive,rpc,read}
