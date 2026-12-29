'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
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
  const headers=JSON.parse(params.get('Headers'))
  assert.ok(headers['List-Unsubscribe'].includes(grant))
  assert.equal(headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click')
  assert.equal(log[0].state,'accepted')
  assert.equal(log[0].provider_id,'accepted-1')
  assert.equal((await request()).code,400)
  assert.equal(sent.length,1)
})
