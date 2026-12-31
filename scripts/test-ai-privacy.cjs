'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {CURRENT_AI_CONSENT_VERSION:version,handleConsent,getConsentStatus}=require('../api/_lib/ai-consent')
const {loadAttachmentsForChat}=require('../api/_lib/ai-attachments')
const uid=randomUUID()
const auth={user:{id:uid},env:{url:'https://database.invalid',serviceKey:'fixture'}}
const granted={user_id:uid,status:'granted',consent_version:version}

// 模拟提交授权设置，记录应交给客户端的状态与内容。
async function submit(body) {
  const res={code:200,
    /* 接收测试响应头。 */ setHeader(){},
    /* 保存状态。 */ status(code){this.code=code;return this},
    /* 保存响应。 */ json(value){this.body=value;return value}}
  await handleConsent({method:'POST',headers:{},body},res,auth)
  return res
}

// 文本授权可独立开启，只有明确的布尔值 true 才能授权原图。
test('AI consent keeps text separate from explicit image permission',async t=>{
  let row, writes=0
  t.mock.method(global,'fetch',async (url,opts)=>{
    if(url.pathname!=='/rest/v1/gpaway_ai_consents')return Response.json([])
    if(opts.method!=='GET'){
      writes++
      row={...row,...JSON.parse(opts.body)}
    }
    return Response.json(row?[row]:[])
  })
  const scopes={data_transfer_accepted:true,disclaimer_accepted:true}
  const grant={op:'grant',version,accepted:true,scopes}
  for(const value of [undefined,null,{}, {...scopes,disclaimer_accepted:false},{...scopes,data_transfer_accepted:'true'}]){
    assert.equal((await submit({...grant,scopes:value})).code,400)
  }
  assert.equal((await submit({...grant,allowVisionRawImage:true})).code,400)
  for(const value of [null,'false',1,{}]){
    assert.equal((await submit({...grant,allowVisionRawImage:value})).code,400)
    assert.equal((await submit({op:'update-privacy',allowVisionRawImage:value})).code,400)
    row={...granted,allow_vision_raw_image:value}
    assert.equal((await getConsentStatus(auth.env,uid)).record.allowVisionRawImage,false)
  }
  assert.equal(writes,0)
  const text=await submit(grant)
  assert.equal(text.body.consentValid,true)
  assert.equal(row.scopes.public_research,'automatic')
  assert.equal(row.scopes.account_changes,'confirm_before_save')
  assert.equal(Object.hasOwn(row.scopes,'web_search_opt_in'),false)
  assert.equal(text.body.record.allowVisionRawImage,false)
  for(const value of [true,false]){
    const changed=await submit({op:'update-privacy',allowVisionRawImage:value})
    assert.equal(changed.code,200)
    assert.equal(changed.body.record.allowVisionRawImage,value)
    assert.equal(row.scopes.original_media_upload,value)
    assert.equal(row.scopes.vision_raw_image,value)
  }
  assert.equal((await submit({...grant,allowVisionRawImage:true,scopes:{...scopes,original_media_upload:true}})).body.record.allowVisionRawImage,true)
  const withdrawn=await submit({op:'withdraw'})
  assert.equal(withdrawn.body.consentValid,false)
  assert.equal(withdrawn.body.record.allowVisionRawImage,false)
})

// 授权更新未写入、数据库故障或返回内容不符时，不能记录成功或发出成功响应。
test('AI privacy changes require a confirmed write for the same user',async t=>{
  let response,otherWrites=0
  t.mock.method(global,'fetch',async (url,opts)=>{
    if(url.pathname!=='/rest/v1/gpaway_ai_consents'){otherWrites++;return Response.json([])}
    if(opts.method==='GET')return Response.json([{...granted,allow_vision_raw_image:true}])
    assert.match(opts.headers.Prefer,/return=representation/)
    if(opts.method==='PATCH'){
      assert.equal(url.searchParams.get('user_id'),'eq.'+uid)
      assert.equal(url.searchParams.get('status'),'eq.granted')
      assert.equal(url.searchParams.get('consent_version'),'eq.'+version)
    }
    return response
  })
  for(const op of ['grant','withdraw','update-privacy']){
    for(response of [new Response(null,{status:503}),Response.json([]),Response.json([{...granted,user_id:randomUUID(),allow_vision_raw_image:false}]),Response.json([{...granted,allow_vision_raw_image:true}])]){
      assert.equal((await submit({op,version,accepted:true,allowVisionRawImage:false,scopes:{data_transfer_accepted:true,disclaimer_accepted:true}})).code,503)
    }
  }
  assert.equal(otherWrites,0)
})

// 任何一张图片未获授权时，绝不发出对象读取请求，文本附件仍可使用。
test('chat checks image consent and attachment ownership before fetching private bytes',async t=>{
  const id=randomUUID()
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a34YAAAAASUVORK5CYII=','base64')
  const item={user_id:uid,id,storage_path:uid+'/'+id,kind:'image',mime_type:'image/png',file_size:image.length}
  let row=item,downloads=0
  t.mock.method(global,'fetch',async url=>{
    if(url.pathname==='/rest/v1/gpaway_ai_attachments'){
      assert.equal(url.searchParams.get('user_id'),'eq.'+uid)
      assert.equal(url.searchParams.get('parse_status'),'eq.ready')
      return Response.json([row])
    }
    downloads++
    return new Response(image,{headers:{'Content-Type':'image/png'}})
  })
  for(const value of [undefined,false,'true',1])await assert.rejects(loadAttachmentsForChat(auth,[id],'plus',value),{status:403})
  row={...item,user_id:randomUUID()}
  await assert.rejects(loadAttachmentsForChat(auth,[id],'plus',true),{status:403})
  row={...item,kind:'file',extracted_text:'course notes'}
  assert.equal((await loadAttachmentsForChat(auth,[id],'pro',false)).files.length,1)
  assert.equal(downloads,0)
  row=item
  assert.equal((await loadAttachmentsForChat(auth,[id],'plus',true)).images.length,1)
  assert.equal(downloads,1)
})
