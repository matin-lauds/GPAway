const {supabaseRest}=require('./supabase')
const periods={monthly:1,semester:5,annual:12}
const TIER_RANK={free:0,plus:1,pro:2}
const plans=[
  {id:'free',name:['免费计划','免費方案','Free Plan'],prices:[0,0,0],features:['courses','backup','standard','calendar','search','dayHistory']},
  {id:'plus',name:['Plus','Plus','Plus'],prices:[6,24,54],shortcutLimit:10,features:['free','more','calendar','yearHistory','savedCourses','shortcuts','images','thinking','context','priority','early']},
  {id:'pro',featured:true,name:['Pro','Pro','Pro'],prices:[15,60,135],shortcutLimit:null,features:['plus','triple','calendar','permanent','archive','shortcuts','files','beta','alerts','support']}
]
const budgets={plus:4,pro:10}
// Peak CNY per million tokens, cache hit / miss / output.
const rates={'deepseek-flash':[.04,2,8],'deepseek-v4-pro':[.30,9,27]}
// 计算费用。
function cost(model,input,hits,output,now=Date.now()){
  const time=new Date(now+8*3600000)
  const h=time.getUTCHours()
  const holiday=(process.env.DEEPSEEK_HOLIDAYS||'').split(',').includes(time.toISOString().slice(0,10))
  const peak=!holiday&&time.getUTCDay()%6!==0&&((h>=9&&h<12)||(h>=14&&h<18))
  const [cached,normal,out]=rates[model]
  const used=Math.min(input,hits)
  return Math.round((used*cached+(input-used)*normal+output*out)*(peak?1000:500))
}
// 判断是否受限。
async function limited(auth,read=supabaseRest){
  const r=await read(auth.env,'/rest/v1/rpc/gpaway_monthly_usage',{method:'POST',body:{p_user:auth.user.id}})
  if(!r.ok)throw Error('Budget unavailable')
  const usage=await r.json()
  return !!usage&&Number(usage.spent)>=budgets[usage.tier]*1e9
}
// 分派请求。
async function handle(req,res,{env,user},read=supabaseRest){
  res.setHeader('Cache-Control','private, no-store')
  const {operation,tier,language,expectedJoinedAt}=req.body
  if(!req.headers.authorization||!user.email)return res.status(403).json({error:'account_required'})
  if(req.headers['x-gpaway-account']!==user.id)return res.status(409).json({error:'account_changed'})
  if(operation==='checkout')return res.status(403).json({error:'not_open'})
  const changed=()=>res.status(409).json({error:'waitlist_changed',message:'等待名单已变更，请刷新后重试。'})
  const timestamp=typeof expectedJoinedAt==='string'&&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(expectedJoinedAt)&&
    Number.isFinite(Date.parse(expectedJoinedAt))
  if(operation==='cancel'&&(!timestamp||!['plus','pro'].includes(tier)))return changed()
  if(Object.keys(req.body).some(k=>!['ticket','operation','tier','language','expectedJoinedAt'].includes(k))||
    !['status','join','cancel'].includes(operation)||
    (expectedJoinedAt!==undefined&&(!timestamp||operation==='status'))||
    (operation==='join'&&(!['plus','pro'].includes(tier)||!['zh','zh-Hant','en'].includes(language))))
    return res.status(400).json({error:'invalid_request'})
  try{
    const r=await read(env,'/rest/v1/rpc/gpaway_subscription_state',{method:'POST',body:{
      p_user:user.id,p_action:operation,p_tier:operation==='status'?null:tier,p_language:operation==='join'?language:null,
      // Preserve Postgres microseconds when matching this specific waitlist registration.
      ...(operation==='status'?{}:{p_expected_joined_at:expectedJoinedAt??null})}})
    if(!r.ok)throw Error()
    const state=await r.json()
    if(state?.error==='waitlist_changed')return changed()
    if(state?.error==='already_included'||(operation==='join'&&TIER_RANK[tier]<=TIER_RANK[state?.current])){
      return res.status(400).json({error:'already_included',message:'当前计划已包含该档位权益，无需加入等待名单'})
    }
    if(!plans.some(p=>p.id===state.current)||(operation==='join'&&(state.waitlist?.tier!==tier||state.waitlist.status!=='waiting')))throw Error()
    const catalog=plans.map(p=>{
      const {multiple,years}=state.allowances[p.id]
      if(!Number.isSafeInteger(years)||years<0)throw Error()
      return {...p,multiple:Number.isSafeInteger(multiple)&&multiple>0?multiple:null,years}
    })
    return res.json({current:state.current,waitlist:state.waitlist,email:user.email,plans:catalog,periods})
  }catch{return res.status(503).json({error:'retry'})}
}
// Render only after checking the current row at notification time. No sender in preview.
// 处理上线通知。
function launchNotice(row){
  if(row?.status!=='waiting'||!['plus','pro'].includes(row.tier))return null
  const lang=row.language, name=plans.find(p=>p.id===row.tier).name[0]
  const email=require('./email')
  const [title,body,link,greeting,note]=lang==='en'?
    [name+' is available','You can now review the plan details in Settings. No subscription has been activated automatically.','Review Plan in Settings','Hello,','We will never ask for your password or verification code. If you did not join the waitlist, you can ignore this email.']:
    lang==='zh-Hant'?[name+' 已上線','您現在可以前往設定查看方案詳情。系統不會自動開通任何訂閱或扣款。','前往設定查看方案','您好：','GPAway 團隊不會以任何方式向您索取密碼或驗證碼。如非本人加入等候名單，請忽略此郵件。']:
    [name+' 已上线','您现在可以前往设置查看计划详情。系统不会自动开通任何订阅或扣费。','前往设置查看计划','尊敬的用户：','GPAway 团队不会以任何方式向您索取密码或验证码。如非本人加入等待名单，请忽略此邮件。']
  const rows=`<tr><td align="left" style="padding:0 0 22px 0; font-family:'Tinos','Noto Serif SC',serif; font-size:16px; line-height:28px; color:#4a3f32;">${email.escapeHtml(body)}</td></tr>
    <tr><td align="left" style="padding:0;">${email.renderEmailButton('https://gpaway.cn/app#subscription',link)}</td></tr>`
  return {subject:'GPAway · '+title,html:email.wrapEmailLayout(title,rows,{lang,greeting,preheader:title,securityNote:note})}
}
module.exports={plans,periods,cost,limited,handle,launchNotice,TIER_RANK}
