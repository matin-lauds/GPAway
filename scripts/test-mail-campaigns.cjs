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
  assert.equal(mail.subject,'【广告】'+content.subject)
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
test('Subscribed notices have no forced prefix, greeting or automated-mail signoff; ads retain a Chinese label and contact',()=>{
  const grant=randomUUID()
  const notice={...content,classification:'notice'}
  const mail=render(notice,{grant})
  assert.equal(normalize(content).classification,'advertising')
  assert.equal(normalize(notice).classification,'notice')
  assert.equal(mail.subject,content.subject)
  assert.equal(render(notice,{test:true}).subject,'[测试] '+content.subject)
  for(const output of [mail.html,mail.text]) {
    assert.doesNotMatch(output,/您好！|此邮件由系统自动发送|请勿直接回复|如需帮助，请联系|support@gpaway\.cn/)
    assert.match(output,/您已订阅 GPAway 产品动态与活动通知/)
    assert.match(output,/未获校方授权或背书/)
    assert.ok(output.includes('#'+grant))
  }
  const ad=render({...content,subject:'[AD] 【广告】 '+content.subject},{grant})
  assert.equal(ad.subject,'【广告】'+content.subject)
  assert.equal(render({...content,subject:'【广告】'+content.subject},{test:true}).subject,'【广告】[测试] '+content.subject)
  for(const output of [ad.html,ad.text]) {
    assert.doesNotMatch(output,/您好！|此邮件由系统自动发送|请勿直接回复|如需帮助，请联系/)
    assert.match(output,/support@gpaway\.cn/)
    assert.ok(output.includes('#'+grant))
  }
  assert.throws(()=>normalize({...content,classification:'wrong'}))
  assert.throws(()=>normalize({...content,classification:null}))
  assert.throws(()=>normalize({...notice,kind:'service'}))
  const service=render({...content,kind:'service'})
  assert.match(service.html,/您好！/)
  assert.match(service.html,/此邮件由系统自动发送/)
  assert.match(service.html,/如需帮助，请联系/)
  assert.match(service.text,/您好！/)
  assert.match(service.text,/请勿直接回复/)
})
test('Complete language versions render independently; empty optional languages fall back; safe partial drafts fall back to Simplified Chinese',()=>{
  const grant=randomUUID()
  const zh={...content,classification:'notice',button:'中文按钮',url:'https://gpaway.cn/app'}
  const localized={...zh,translations:{'zh-Hant':{subject:'新功能報告',title:'繁體標題',summary:'繁體摘要',body:'繁體正文'},
    en:{subject:'Product updates',title:'English title',summary:'English summary',body:'English body',button:'Open GPAway',url:'https://gpaway.cn/app'}}}
  const en=render(localized,{grant,lang:'en'})
  assert.equal(en.language,'en')
  assert.equal(en.subject,'Product updates')
  assert.equal(en.summary,'English summary')
  assert.match(en.html,/lang="en"/)
  assert.match(en.html,/Unsubscribe from these emails/)
  assert.match(en.html,/Open GPAway/)
  assert.doesNotMatch(en.html+en.text,/[\u4e00-\u9fff]|support@gpaway\.cn|Please do not reply/)
  assert.ok(en.html.includes('?lang=en#'+grant))
  const hant=render(localized,{grant,lang:'zh-Hant'})
  assert.equal(hant.language,'zh-Hant')
  assert.match(hant.html,/lang="zh-Hant"/)
  assert.match(hant.html,/取消訂閱此類郵件/)
  assert.match(hant.html,/繁體標題/)
  assert.doesNotMatch(hant.html,/中文按钮|English body|请勿直接回复|如需帮助/)
  assert.ok(hant.html.includes('?lang=zh-Hant#'+grant))
  assert.deepEqual(render(zh,{grant,lang:'en'}),render(zh,{grant,lang:'zh'}))
  const blank={...zh,translations:{en:{subject:'  ',body:''}}}
  assert.deepEqual(render(blank,{grant,lang:'en'}),render(zh,{grant,lang:'zh'}))
  const partial={...zh,translations:{en:{subject:'Partial'}}}
  assert.equal(normalize(partial,true).translations.en.subject,'Partial')
  assert.deepEqual(render(partial,{grant,lang:'en'}),render(zh,{grant}))
  assert.deepEqual(render({...zh,translations:{en:{subject:'Title',body:'Body',button:'Open'}}},{grant,lang:'en'}),render(zh,{grant}))
  assert.throws(()=>render({...zh,translations:{en:{subject:'Title',body:'Body',url:'javascript:alert(1)'}}},{grant}),/English/)
  assert.throws(()=>normalize({...zh,translations:{en:{subject:'Title\nBcc: x@example.invalid'}}}))
  assert.throws(()=>normalize({...zh,translations:{jp:{subject:'x',body:'y'}}}))
  assert.throws(()=>normalize({...zh,translations:{en:{subject:'x',body:'y',recipient:'x@y.invalid'}}}))
  assert.throws(()=>normalize({...zh,subject:'',translations:localized.translations}))
  const ad=render({...localized,classification:'advertising'},{grant,lang:'en'})
  assert.equal(ad.subject,'【广告】Product updates')
  assert.match(ad.html,/Advertisement\./)
  assert.match(ad.text,/support@gpaway\.cn/)
  assert.equal(render({...localized,classification:'advertising'},{test:true,lang:'en'}).subject,'【广告】[Test] Product updates')
  const {classification,...notice}=localized
  const service=render({...notice,kind:'service'},{lang:'en'})
  assert.match(service.html,/Dear GPAway user,/)
  assert.match(service.html,/Please do not reply/)
  assert.doesNotMatch(service.html,/Unsubscribe from these emails|Advertisement\./)
})
test('Campaign save and reload retain the explicit classification; invalid classification never reaches Supabase',async t=>{
  const id=randomUUID()
  let saved,callCount=0
  t.mock.method(global,'fetch',async (input,opts)=>{
    callCount++
    const url=new URL(input)
    const route=url.pathname.split('/').pop()
    if(route==='gpaway_mail_save') {
      saved=JSON.parse(opts.body)
      assert.equal(saved.p_content.kind,'updates')
      assert.equal(saved.p_content.classification,'notice')
      assert.equal(saved.p_content.translations.en.body,'English body')
      return Response.json({revision:1})
    }
    if(route==='gpaway_mail_overview')return Response.json([{id,revision:1,selected_only:false,content:saved.p_content}])
    if(route==='gpaway_mail_audience')return Response.json({updates:{count:1,fingerprint:'a'.repeat(64)}})
    throw Error('Unexpected '+route)
  })
  const post=classification=>campaigns.handle({method:'POST',headers:{'content-type':'application/json'},
    body:{id,revision:0,content:{...content,classification,translations:{en:{subject:'English',body:'English body'}}},selection:null}},response(),env,admin,'campaign-save')
  assert.equal((await post('wrong')).code,400)
  assert.equal(callCount,0)
  const result=await post('notice')
  assert.equal(result.code,200)
  assert.equal(result.data.job.content.classification,'notice')
  const loaded=await campaigns.handle({method:'GET',headers:{},query:{id}},response(),env,admin,'campaign-detail')
  assert.equal(loaded.code,200)
  assert.equal(loaded.data.job.content.classification,'notice')
  assert.equal(render(loaded.data.job.content,{preview:true}).subject,content.subject)
  assert.equal(render(loaded.data.job.content,{preview:true,lang:'en'}).subject,'English')
})
test('Unsubscribe landing page uses the official SVG wordmark and serif text in all states; only explicit confirmation posts',async()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8')
  const html=read('assets/mail-unsubscribe.html')
  assert.match(html,/<img src="\/assets\/gpaway-logo\.svg"[^>]*alt="GPAway"/)
  assert.match(read('assets/gpaway-logo.svg'),/viewBox="0 0 1453 370"/)
  assert.match(html,/body \{[^}]*"Songti SC",SimSun,STSong,"Noto Serif SC","Noto Serif CJK SC",serif/)
  assert.match(html,/button \{[^}]*font: inherit/)
  assert.match(html,/footer \{[^}]*font: inherit/)
  assert.doesNotMatch(html,/sans-serif|Georgia/)
  const grant=randomUUID()
  const execute=(hash,ok,lang='zh')=>{
    const button={disabled:true,hidden:false,addEventListener(event,fn){assert.equal(event,'click');this.click=fn}}
    const h1={textContent:'退订产品动态与活动通知'}
    const status={textContent:'初始文案'}
    const requests=[],history=[],manage={}
    const document={documentElement:{},querySelector:q=>q==='button'?button:h1,getElementById:id=>id==='status'?status:manage}
    const sandbox={document,location:{hash,pathname:'/assets/mail-unsubscribe.html',search:'?lang='+lang},
      history:{replaceState:(...args)=>history.push(args)},AbortSignal,URLSearchParams,
      fetch:async (url,opts)=>{requests.push({url,opts});return {ok,json:async()=>({ok})}}}
    vm.runInNewContext(read('assets/mail-unsubscribe.js'),sandbox)
    return {button,h1,status,requests,history,manage,document}
  }
  const invalid=execute('#not-a-token',true)
  assert.equal(invalid.button.hidden,true)
  assert.match(invalid.status.textContent,/退订链接不完整/)
  assert.equal(invalid.requests.length,0)
  const success=execute('#'+grant,true)
  assert.equal(success.button.disabled,false)
  assert.equal(success.requests.length,0)
  await success.button.click()
  assert.equal(success.requests.length,1)
  assert.equal(success.requests[0].url,'/api/account-status?action=mail-unsubscribe')
  assert.deepEqual(JSON.parse(success.requests[0].opts.body),{grant})
  assert.equal(success.requests[0].opts.credentials,'omit')
  assert.equal(success.button.hidden,true)
  assert.match(success.h1.textContent,/退订请求已处理/)
  assert.equal(success.history.length,1)
  const failure=execute('#'+grant,false)
  assert.equal(failure.requests.length,0)
  await failure.button.click()
  assert.match(failure.status.textContent,/暂时无法确认/)
  assert.equal(failure.button.disabled,false)
  assert.equal(failure.history.length,0)
  for(const [lang,title,done,invalidText,failText] of [
    ['en',/Unsubscribe from/,/request processed/,/link is incomplete/,/could not confirm/],
    ['zh-Hant',/取消訂閱產品動態/,/請求已處理/,/連結不完整/,/暫時無法確認/]
  ]) {
    const good=execute('#'+grant,true,lang)
    assert.equal(good.document.documentElement.lang,lang)
    assert.match(good.h1.textContent,title)
    assert.equal(good.requests.length,0)
    await good.button.click()
    assert.match(good.h1.textContent,done)
    assert.equal(good.history[0][2],'/assets/mail-unsubscribe.html?lang='+lang)
    const bad=execute('#bad',true,lang)
    assert.match(bad.status.textContent,invalidText)
    assert.equal(bad.requests.length,0)
    const oops=execute('#'+grant,false,lang)
    await oops.button.click()
    assert.match(oops.status.textContent,failText)
    assert.equal(oops.button.disabled,false)
  }
})
test('Campaigns reuse transactional brand chrome, CTA and the real admin iframe preview',()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8')
  const html=read('admin.html')
  const scripts=[...html.matchAll(/<script\b[^>]*src="\/assets\/(mail-layout|admin-mail-template|admin-campaigns)\.js(?:\?[^"]*)?"/g)].map(match=>match[1])
  assert.deepEqual(scripts,['mail-layout','admin-mail-template','admin-campaigns'])
  assert.match(html,/<iframe id="mc-paper" sandbox=""[^>]*>/)
  const fixture={...content,classification:'notice',button:'查看 <详情>',url:'https://gpaway.cn/app?a=1&b=2',
    subject:'更新 <通知>',summary:'摘要 <script>alert(1)</script>'}
  const grant=randomUUID()
  const delivered=render(fixture,{grant})
  const standard=standardMail.DEFAULT_TEMPLATES.course_feedback_reward.html_body
  for(const brandMark of ['max-width:500px','font-family:Palatino','font-size:38px; line-height:46px',
    'background-color:#fcf9f2','background-color:#f4efe3','gp-cta-btn','padding:7px 15px','未获校方授权或背书']) {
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
  const nodes=new Map([...html.matchAll(/\bid="(mc-[^"]+|panel-campaigns)"/g)].map(match=>[match[1],{replaceChildren(){}}]))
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
  nodes.get('mc-classification').value='advertising'
  nodes.get('mc-compose').onchange({target:{name:'classification'}})
  assert.equal(nodes.get('mc-preview-subject').textContent,'【广告】'+fixture.subject)
  nodes.get('mc-language').onchange({target:{value:'en'}})
  assert.equal(nodes.get('mc-subject').value,'')
  assert.match(nodes.get('mc-preview-language').textContent,/未完成/)
  nodes.get('mc-subject').value='English subject'
  nodes.get('mc-compose').oninput()
  assert.equal(nodes.get('mc-preview-subject').textContent,'【广告】'+fixture.subject)
  assert.match(nodes.get('mc-version-note').textContent,/尚未填写完整/)
  nodes.get('mc-body').value='English body'
  nodes.get('mc-compose').oninput()
  assert.equal(nodes.get('mc-preview-subject').textContent,'【广告】English subject')
  assert.match(nodes.get('mc-paper').srcdoc,/lang="en"/)
  nodes.get('mc-language').onchange({target:{value:'zh'}})
  assert.equal(nodes.get('mc-subject').value,fixture.subject)
  nodes.get('mc-language').onchange({target:{value:'en'}})
  assert.equal(nodes.get('mc-body').value,'English body')
  nodes.get('mc-language').onchange({target:{value:'zh-Hant'}})
  assert.equal(nodes.get('mc-subject').value,'')
  assert.match(nodes.get('mc-preview-language').textContent,/简体中文回退/)

  const {classification,...serviceFixture}=fixture
  const service=render({...serviceFixture,kind:'service'})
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
for(const [classification,preferred,actual] of [['advertising','zh-Hant','zh-Hant'],['notice','en','en'],['notice',null,'zh'],['notice','en','zh']]) test('An approved campaign uses Alibaba Cloud only after the final claim: '+classification+' '+preferred+' to '+actual,async t=>{
  const translations={'zh-Hant':{subject:'繁體主旨',body:'繁體正文'},...(preferred==='en' && actual==='zh'?{}:{en:{subject:'English subject',body:'English body'}})}
  const job={id:randomUUID(),revision:4,content:{...content,classification,translations},selected_only:true,selected_ids:[randomUUID()]}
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
    if(path==='gpaway_mail_locale') {
      assert.equal(claimed,true)
      assert.equal(url.searchParams.get('user_id'),'eq.'+job.selected_ids[0])
      assert.match(url.searchParams.get('recipient_hash'),/^eq\.[a-f0-9]{64}$/)
      return Response.json(preferred?[{language:preferred}]:[])
    }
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
  const expected=render(job.content,{grant,lang:actual})
  assert.equal(expected.language,actual)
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

test('Testing a campaign requests only the explicitly selected language; existing test callers still use Simplified Chinese',async t=>{
  const id=randomUUID()
  const job={id,revision:1,started_at:null,content:{...content,classification:'notice',
    translations:{en:{subject:'English language test',body:'Only English'}}}}
  const testBody={id,revision:1}
  const saved={...process.env}
  t.after(()=>{for(const k of Object.keys(process.env))if(!Object.hasOwn(saved,k))delete process.env[k];Object.assign(process.env,saved)})
  Object.assign(process.env,{GPAWAY_ALIYUN_DM_ACCESS_KEY_ID:'fixture',GPAWAY_ALIYUN_DM_ACCESS_KEY_SECRET:'fixture',
    GPAWAY_ALIYUN_DM_REGION:'cn-hangzhou',GPAWAY_ADMIN_APPROVER_EMAIL:'approver@example.invalid'})
  const sent=[]
  t.mock.method(global,'fetch',async (input,opts)=>{
    const url=new URL(input)
    if(url.hostname.endsWith('.aliyuncs.com')) {sent.push(new URLSearchParams(opts.body));return Response.json({RequestId:'ok'})}
    const table=url.pathname.split('/').pop()
    if(table==='gpaway_mail_overview')return Response.json([job])
    if(table==='gpaway_mail_campaigns'&&opts.method==='PATCH')return Response.json([{id}])
    throw Error('Unexpected request: '+table)
  })
  const send=body=>campaigns.handle({method:'POST',headers:{'content-type':'application/json'},body},response(),env,admin,'campaign-test')
  assert.equal((await send({...testBody,lang:'invalid'})).code,400)
  assert.equal(sent.length,0)
  assert.equal((await send({...testBody,lang:'en'})).code,200)
  assert.equal(sent[0].get('Subject'),'[Test] English language test')
  assert.equal(sent[0].get('HtmlBody'),render(job.content,{test:true,lang:'en'}).html)
  assert.equal((await send({...testBody,lang:'zh-Hant'})).code,200)
  assert.equal(sent[1].get('Subject'),'[测试] '+content.subject)
  assert.equal((await send(testBody)).code,200)
  assert.equal(sent[2].get('Subject'),'[测试] '+content.subject)
})
