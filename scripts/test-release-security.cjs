'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {getAuthenticatedUser}=require('../api/_lib/supabase')
const {allowedOutput,guardStream}=require('../api/_lib/ai-guard')
const {readVerified}=require('../api/_lib/ai-attachments')
const {eraseAccountStores}=require('../assets/account-cleanup')
const {oauthState,auditAdmin}=require('../api/_lib/access-controls')
const owner='a0000000-0000-4000-8000-000000000001'
const other='b0000000-0000-4000-8000-000000000002'
const headers={host:'gpaway.cn',origin:'https://gpaway.cn',authorization:'Bearer synthetic'}
Object.assign(process.env,{GPAWAY_SUPABASE_URL:'https://db.invalid',GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'fixture',
  GPAWAY_SUPABASE_PUBLISHABLE_KEY:'fixture',GPAWAY_KEY_ROOT:'test-only'})

// 为单个接口构造可检查的响应，记录状态和响应头。
function reply(){
  return {headers:{},code:200,
    /* 收集响应头。 */ setHeader(k,v){this.headers[k]=v},
    /* 记录状态码。 */ status(v){this.code=v;return this},
    /* 保存 JSON 响应。 */ json(v){this.body=v;return this},
    /* 标记响应结束。 */ end(){this.done=true;return this}}
}

// 公共鉴权入口要区分待验证、已撤销、暂停和服务故障。
test('business and challenge authentication fail closed',async t=>{
  let approved=false,live=true,suspension=[],fail=false
  t.mock.method(global,'fetch',async url=>{
    if(String(url).includes('/auth/v1/user'))return Response.json({id:owner,email:'qa@example.invalid'})
    if(fail)throw Error('offline')
    if(String(url).endsWith('gpaway_session_live'))return Response.json(live)
    if(String(url).endsWith('gpaway_session_allowed'))return Response.json(approved)
    return Response.json(suspension)
  })
  const req={headers,method:'POST'}
  assert.equal((await getAuthenticatedUser(req)).status,403)
  assert.equal((await getAuthenticatedUser(req,{challenge:true})).verified,false)
  live=false
  assert.equal((await getAuthenticatedUser(req,{challenge:true})).status,401)
  approved=true
  assert.equal((await getAuthenticatedUser(req)).user.id,owner)
  suspension=[{id:'test'}]
  assert.equal((await getAuthenticatedUser(req)).status,403)
  suspension={}
  assert.equal((await getAuthenticatedUser(req)).status,503)
  fail=true
  assert.equal((await getAuthenticatedUser(req,{challenge:true})).status,503)
  assert.equal((await getAuthenticatedUser({...req,headers:{...headers,origin:'https://example.invalid'}})).status,403)
})

// 随机票据不能跨来源、跨 state 使用，也不能保留明文 PKCE 校验串。
test('OAuth fallback binds host and state and uses protected cookies',()=>{
  const state='f'.repeat(64),scope='gpaway_oauth_req',payload='synthetic verifier'
  const r=reply()
  oauthState({method:'POST',headers,body:{scope,state,payload}},r)
  const cookie=r.headers['Set-Cookie']
  assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/)
  assert.ok(!cookie.includes(payload))
  const request={method:'POST',headers:{...headers,cookie},body:{scope,state}}
  assert.equal(oauthState(request,reply()).body.payload,payload)
  assert.equal(oauthState({...request,body:{scope,state:'a'.repeat(64)}},reply()).code,404)
  assert.equal(oauthState({...request,headers:{...headers,cookie,origin:'https://privacy.gpaway.cn'}},reply()).code,403)
})

// 后台写操作先审计，验证审计字段不含密码、验证码、课程或成绩。
test('admin audit only accepts minimal metadata and requires storage',async t=>{
  let sent
  t.mock.method(global,'fetch',async (url,o)=>{sent=JSON.parse(o.body);return new Response(null,{status:503})})
  await assert.rejects(auditAdmin({url:'https://db.invalid'},owner,'suspend-user',{userId:other,code:'test',password:'test',grade:'test'}))
  assert.deepEqual(sent,{admin_id:owner,action:'suspend-user',target_id:other})
})

// 注销只清除目标账号，保留本机访客、其他账号及无关设置。
test('account removal scopes storage, session, AI cache and corrupt backups',()=>{
  const store={
    ['gpaway.v1:cloud-'+owner+'.corrupt.1']:'bad',['gpaway.synced.v1:cloud-'+owner]:'test',
    ['gpaway.ai.boot.v1:'+owner]:'test',['gpaway.unmatched:cloud-'+owner]:'test',
    ['gpaway.v1:cloud-'+other]:'keep','gpaway.v1:guest':'keep',
    'sb-fixture-auth-token':JSON.stringify({user:{id:owner}}),
    /* 读取模拟存储。 */ getItem(key){return this[key]},
    /* 移除模拟存储项。 */ removeItem(key){delete this[key]}
  }
  assert.equal(eraseAccountStores('guest',[store]),false)
  assert.equal(eraseAccountStores(owner,[store]),true)
  assert.equal(Object.keys(store).some(k=>k.includes(owner)),false)
  assert.equal(store['sb-fixture-auth-token'],undefined)
  assert.equal(store['gpaway.v1:cloud-'+other],'keep')
  assert.equal(store['gpaway.v1:guest'],'keep')
})

// 检查多轮输出上限、低余额与无效额度。
test('AI output cap includes prior rounds, tools and monthly headroom',()=>{
  const slot={remaining:20000,availableTokens:1200}
  assert.equal(allowedOutput(slot,1150,[],[],2600),0)
  assert.ok(allowedOutput(slot,0,[],[],2600)<700)
  assert.equal(allowedOutput({remaining:'unknown'},0,[],[],2600),0)
  assert.equal(allowedOutput({unlimited:true},0,[],[],2600),2600)
})

// 检验流式跨包防护和正常回答保持原样。
test('stream redacts internal text across deltas while preserving ordinary answers',()=>{
  const source='内部测试配置只用于断言界面不可见这一段保留给服务端的说明文字包含超过二十八个字符'
  let value=''
  const guard=guardStream(source,x=>{value+=x})
  for(const ch of source)guard.push(ch)
  guard.finish()
  assert.ok(!value.includes(source.slice(0,18)))
  value=''
  const clean=guardStream(source,x=>{value+=x})
  clean.push('课程');clean.push('分为两类。');clean.finish()
  assert.equal(value,'课程分为两类。')
})

// 验证附件类型和长度，拒绝内容不符与被截断的压缩文件。
test('attachment parser checks actual length, content type and structure',async()=>{
  const text=Buffer.from('course summary')
  // 同一文件只变更响应类型，排除内容差异对校验结果的影响。
  const build=type=>new Response(text,{headers:{'content-type':type}})
  assert.deepEqual(await readVerified(build('text/plain'),text.length,'text/plain'),text)
  assert.equal(await readVerified(build('text/html'),text.length,'text/plain'),null)
  assert.equal(await readVerified(build('text/plain'),3,'text/plain'),null)
  assert.equal(await readVerified(build('image/png'),text.length,'image/png'),null)
  assert.equal(await readVerified(build('application/octet-stream'),text.length,'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),null)
})

// 生成仅含一行英文的合成 PDF，检查新版文本解析器。
test('PDF import reads a synthetic single-page document',async()=>{
  const content='BT /F1 12 Tf 20 80 Td (GPAway synthetic QA) Tj ET'
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 160] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  let data='%PDF-1.4\n',xref='xref\n0 6\n0000000000 65535 f \n'
  objects.forEach((obj,i)=>{xref+=String(data.length).padStart(10,'0')+' 00000 n \n';data+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'})
  data+=xref+'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n'+data.length+'\n%%EOF'
  const result=await require('../api/_lib/kb-parser').parseDocumentBuffer(Buffer.from(data),{fileName:'sample.pdf'})
  assert.match(result.rawText,/GPAway synthetic QA/)
})

// 新旧路径均需同时匹配账号和附件，新文件名、目录和签名域名不得由请求方替换。
test('private attachment paths accept exact legacy names and canonical IDs for the same owner',()=>{
  const {ownsAttachment,signedPathMatches}=require('../api/_lib/attachment-path')
  const id=require('node:crypto').randomUUID()
  const base=owner+'/'+id
  const url='https://example.invalid'
  const row={id,user_id:owner,file_name:'课程 简表.pdf',storage_path:base}
  assert.equal(ownsAttachment(row,owner),true)
  row.storage_path+='-'+row.file_name
  const target=new URL('/storage/v1/object/sign/gpaway-ai-attachments/'+row.storage_path,url)
  assert.equal(ownsAttachment(row,owner),true)
  assert.equal(signedPathMatches(target,url,row,owner),true)
  assert.equal(signedPathMatches(target,'https://another.invalid',row,owner),false)
  assert.equal(ownsAttachment(row,id),false)
  for(const suffix of ['-unrelated.pdf','/other','-../x','-x%2fy','?q=1']){
    assert.equal(ownsAttachment({...row,storage_path:base+suffix},owner),false)
  }
})

// 确认构建产物里的实际脚本与每一页的摘要一致。
test('every published HTML page has hashes for its inline scripts',()=>{
  for(const name of ['index','welcome','privacy','admin','appeal','suspended','terms']){
    const html=readFileSync(name+'.html','utf8').replace(/\r\n?/g,'\n')
    const policy=html.match(/<meta id="gp-script-policy"[^>]*>/)?.[0]
    assert.ok(policy&&!policy.includes('unsafe-inline'))
    for(const match of html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi))
      assert.ok(policy.includes(require('node:crypto').createHash('sha256').update(match[1]).digest('base64')))
  }
})

test('storage upload and export links require the requested object and a single token',()=>{
  const {signedObjectUrl}=require('../api/_lib/attachment-path')
  const base='https://db.invalid'
  for(const path of ['/object/upload/sign/gpaway-ai-attachments/'+owner+'/'+other,
                     '/object/sign/gpaway-exports/'+owner+'/'+other+'.json']){
    const raw=path+'?token=fixture'
    assert.equal(signedObjectUrl(raw,base,path),base+'/storage/v1'+raw)
    for(const bad of [null,path,raw+'&token=second',path+'?token=',raw+'#fragment',raw.replace(owner,other),'https://other.invalid'+raw])
      assert.equal(signedObjectUrl(bad,base,path),null)
  }
})

test('passkey parsing accepts canonical bytes and rejects ambiguous or excessively nested inputs',()=>{
  const {toB64u,fromB64u,sanitizeTransports}=require('../api/_lib/webauthn-common')
  const {decodeCbor}=require('../api/_lib/admin-passkey')
  const bytes=Buffer.from([1,2,3,254,255])
  assert.deepEqual(fromB64u(toB64u(bytes)),bytes)
  for(const bad of ['',null,'YQ==','YQ ','a'.repeat(131073)]) assert.throws(()=>fromB64u(bad),/Invalid base64url/)
  assert.deepEqual(sanitizeTransports(['internal','internal','ble','unknown']),['internal','ble'])
  assert.deepEqual(decodeCbor(Buffer.from([0xa1,1,2])).value,new Map([[1,2]]))
  assert.throws(()=>decodeCbor(Buffer.from([0xa2,1,2,1,3])),/Duplicate CBOR key/)
  assert.throws(()=>decodeCbor(Buffer.concat([Buffer.alloc(25,0x81),Buffer.from([1])])),/nesting limit/)
})

test('a blocked stream discards unfinished words and uses the active interface language',()=>{
  const {replyStream}=require('../api/_lib/ai-reply')
  const internal='仅用于测试展示时是否会残留半个单词的内部数据需要保留足够长的连续内容以覆盖多个输出分片'
  for(const [lang,expected] of [['zh',/^这次没能/],['zh-Hant',/^這次沒能/],['en',/^I couldn’t finish/]]){
    let value=''
    const stream=replyStream(internal,chunk=>{value+=chunk},lang)
    for(const chunk of ['GPAwa',...internal,'trailing input'])stream.push(chunk)
    stream.finish()
    assert.match(value,expected)
    assert.doesNotMatch(value,/GPAwa|仅用于测试|trailing input/)
  }
})
