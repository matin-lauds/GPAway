'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const standardMail=require('../api/_lib/email')
const {render,normalize}=require('../assets/admin-mail-template')
const campaigns=require('../api/_lib/admin-campaigns')
const preferences=require('../api/_lib/mail-preferences')

const env={url:'https://fixture.supabase.co',serviceKey:'fake'}
const admin={admin_id:randomUUID()}
const content={kind:'updates',subject:'选课助手更新',title:'新的课程工具',body:'第一行\n第二行\n\n<example>'}
function response(){
  return {code:200,headers:{},setHeader(k,v){this.headers[k]=v},status(c){this.code=c;return this},
    json(data){this.data=data;return this},end(){return this}}
}
test('Update letters have one subscription link, safer HTML and distinct service notices',()=>{
  const grant=randomUUID()
  const mail=render(content,{grant})
  assert.equal(mail.subject,'[AD] '+content.subject)
  assert.ok(mail.html.includes('&lt;example&gt;')&&!mail.html.includes('<example>'))
  assert.ok(mail.html.includes('#'+grant)&&mail.text.includes('#'+grant))
  assert.match(mail.html,/第一行<br>第二行/)
  assert.throws(()=>render(content))
  assert.match(render(content,{test:true}).html,/privacy\.gpaway\.cn\/portal\/email/)
  const service=render({...content,kind:'service'})
  assert.equal(service.subject,content.subject)
  assert.ok(!service.html.includes('mail-unsubscribe'))
  for(const extra of [{subject:'a\r\nBcc: person@example.invalid'},{button:'点此',url:'javascript:alert(1)'},
      {button:'点此',url:'https://somebody@host.invalid/'},{body:''},{recipient:'a@example.invalid'}])
    assert.throws(()=>normalize({...content,...extra}))
})
test('Campaigns reuse transactional brand chrome, CTA and the real admin iframe preview',()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8')
  const html=read('admin.html')
  const scripts=[...html.matchAll(/<script\b[^>]*src="\/assets\/(mail-layout|admin-mail-template|admin-campaigns)\.js(?:\?[^"]*)?"/g)].map(match=>match[1])
  assert.deepEqual(scripts,['mail-layout','admin-mail-template','admin-campaigns'])
  assert.match(html,/<iframe id="mc-paper" sandbox=""[^>]*>/)
  const fixture={...content,button:'查看 <详情>',url:'https://gpaway.cn/app?a=1&b=2',
    subject:'更新 <通知>',summary:'摘要 <script>alert(1)</script>'}
  const grant=randomUUID()
  const delivered=render(fixture,{grant})
  const standard=standardMail.DEFAULT_TEMPLATES.course_feedback_reward.html_body
  for(const brandMark of ['max-width:500px','font-family:Palatino','font-size:38px; line-height:46px',
    'background-color:#fcf9f2','background-color:#f4efe3','gp-cta-btn','padding:7px 15px','未获校方授权或背书','请勿直接回复']) {
    assert.ok(standard.includes(brandMark),brandMark)
    assert.ok(delivered.html.includes(brandMark),brandMark)
  }
  assert.ok(delivered.html.includes('a=1&amp;b=2'))
  assert.ok(delivered.html.includes('查看 &lt;详情&gt;'))
  assert.ok(delivered.html.includes('rel="noopener noreferrer"'))
  assert.doesNotMatch(delivered.html,/<script\b/)
  assert.match(delivered.html,/您已订阅 GPAway 产品动态与活动通知/)
  assert.equal(delivered.html.split('#'+grant).length,2)
  assert.match(delivered.text,/未获校方授权或背书/)
  const nodes=new Map([...html.matchAll(/\bid="(mc-[^"]+|panel-campaigns)"/g)].map(match=>[match[1],{}]))
  nodes.get('mc-compose').elements={kind:{value:fixture.kind},scope:{value:'all'}}
  for(const [key,val] of Object.entries(fixture)) if(nodes.has('mc-'+key)) nodes.get('mc-'+key).value=val
  const sandbox={document:{getElementById:id=>nodes.get(id)},URL,URLSearchParams,
    setTimeout:fn=>{fn();return 1},clearTimeout:()=>{},
    GPAwayAdminUI:{showToast(){},confirmDialog(){throw Error('Unexpected action')}},
    fetch(){throw Error('Preview must not send network requests')}}
  sandbox.window=sandbox
  vm.createContext(sandbox)
  for(const script of scripts) vm.runInContext(read('assets/'+script+'.js'),sandbox,{filename:script+'.js'})
  // Actual admin composer triggers preview on input, without touching the provider.
  nodes.get('mc-compose').oninput()
  const preview=render(fixture,{preview:true})
  assert.equal(nodes.get('mc-preview-subject').textContent,preview.subject)
  assert.equal(nodes.get('mc-preview-summary').textContent,preview.summary)
  assert.equal(nodes.get('mc-paper').srcdoc,preview.html.replace('</head>','<style>a{pointer-events:none}</style></head>'))
  assert.equal(delivered.html.replace('https://gpaway.cn/assets/mail-unsubscribe.html#'+grant,'https://privacy.gpaway.cn/portal/email'),preview.html)
  const service=render({...fixture,kind:'service'})
  assert.match(service.html,/涉及本次服务公告/)
  assert.doesNotMatch(service.html,/退订此类邮件|mail-unsubscribe|\/portal\/email/)
  const blank=render({kind:'service'},{preview:true})
  assert.match(blank.html,/邮件正文将在此处显示/)
  assert.doesNotMatch(blank.html,/<a class="gp-cta-btn"/)
})
test('Subscription GET, wrong hosts, malformed POST and stale campaign input are inert',async t=>{
  let calls=0
  t.mock.method(global,'fetch',async()=>{calls++;throw Error('Unexpected request')})
  const grant=randomUUID()
  const req={method:'GET',headers:{host:'gpaway.cn'},query:{action:'mail-unsubscribe',grant}}
  const redirect=await preferences.handle(req,response())
  assert.equal(redirect.code,303)
  assert.equal(redirect.headers.Location,'/assets/mail-unsubscribe.html#'+grant)
  assert.equal((await preferences.handle({...req,method:'POST',body:{grant}},response())).code,403)
  assert.equal((await preferences.handle({...req,headers:{host:'elsewhere.invalid'}},response())).code,403)
  const id=randomUUID()
  const msg={method:'POST',headers:{'content-type':'application/json'},body:{id,content,revision:0,selection:[id,id]}}
  assert.equal((await campaigns.handle(msg,response(),env,admin,'campaign-save')).code,400)
  assert.equal((await campaigns.handle(msg,response(),env,{},'campaign-save')).code,401)
  assert.equal(calls,0)
})
test('An approved campaign uses Alibaba Cloud one address at a time, only after the final claim',async t=>{
  const job={id:randomUUID(),revision:4,content,selected_only:true,selected_ids:[randomUUID()]}
  const fingerprint='a'.repeat(64), grant=randomUUID(),attempt=randomUUID()
  const body={id:job.id,revision:4,kind:'updates',selectedOnly:true,count:1,fingerprint,confirm:true,serviceOnly:false}
  const request=values=>campaigns.handle({method:'POST',headers:{'content-type':'application/json'},body:{...body,...values}},response(),env,admin,'campaign-start')
  const saved={...process.env}
  t.after(()=>{for(const k of Object.keys(process.env))if(!Object.hasOwn(saved,k))delete process.env[k];Object.assign(process.env,saved)})
  Object.assign(process.env,{GPAWAY_ALIYUN_DM_ACCESS_KEY_ID:'fixture',GPAWAY_ALIYUN_DM_ACCESS_KEY_SECRET:'fixture',
    GPAWAY_ALIYUN_DM_REGION:'cn-hangzhou',GPAWAY_ALIYUN_DM_FROM_ADDRESS:'different@example.invalid'})
  const sent=[],log=[],unknown=[]
  let started=false,claimed=false
  t.mock.method(global,'fetch',async (input,opts)=>{
    const url=new URL(input)
    if(url.hostname.endsWith('.aliyuncs.com')){
      sent.push(new URLSearchParams(opts.body))
      return Response.json({RequestId:'ok',EnvId:'accepted-1'})
    }
    const path=url.pathname.split('/').pop()
    if(path==='gpaway_mail_overview')return Response.json([{...job,started_at:started?'now':null}])
    if(path==='gpaway_mail_directory')return Response.json([])
    if(path==='gpaway_mail_audience')return Response.json({updates:{count:1,fingerprint}})
    if(path==='gpaway_mail_start'){started=true;return Response.json({size:1})}
    if(path==='gpaway_mail_claim'&&started){
      if(claimed)return Response.json({})
      claimed=true
      return Response.json({attempt,to:'person@example.invalid',user:job.selected_ids[0],grant})
    }
    if(opts.method==='PATCH'&&url.searchParams.get('attempt_id')==='eq.'+attempt){
      log.push(JSON.parse(opts.body))
      return Response.json([{state:'accepted'}])
    }
    unknown.push(path)
    return Response.json({},{status:400})
  })
  assert.equal((await request({confirm:false})).code,400)
  assert.equal((await request({fingerprint:'b'.repeat(64)})).code,409)
  assert.equal((await request({revision:3})).code,409)
  assert.equal(sent.length,0)
  assert.equal((await request()).code,200)
  assert.deepEqual(unknown,[])
  assert.equal(sent.length,1)
  const [params]=sent
  assert.equal(params.get('AccountName'),'no-reply@gpaway.cn')
  assert.equal(params.get('ToAddress'),'person@example.invalid')
  assert.equal(params.get('ClickTrace'),'0')
  const expected=render(content,{grant})
  assert.equal(params.get('HtmlBody'),expected.html)
  assert.equal(params.get('TextBody'),expected.text)
  assert.equal(params.get('Subject'),expected.subject)
  const headers=JSON.parse(params.get('Headers'))
  assert.ok(headers['List-Unsubscribe'].includes(grant))
  assert.equal(headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click')
  assert.equal(log[0].state,'accepted')
  assert.equal(log[0].provider_id,'accepted-1')
  assert.equal((await request()).code,400)
  assert.equal(sent.length,1)
})
