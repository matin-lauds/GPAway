'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID,randomBytes}=require('node:crypto')
const api=require('../api/google-exchange')
const erasure=require('../api/_lib/google-erasure')
const grant=require('../api/_lib/google-grant')
const host='gpaway.cn', origin='https://gpaway.cn'
const clock=Date.now()
const principal=randomUUID(), token=randomUUID()
Object.assign(process.env,{GPAWAY_KEY_ROOT:randomBytes(32).toString('hex'),GPAWAY_SUPABASE_URL:'https://database.invalid',
  GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'fixture',GPAWAY_SUPABASE_PUBLISHABLE_KEY:'fixture'})

// 调用真实处理器，只保留状态和是否清理主站票据。
async function submit(receipt,local,headers={},requestId=receipt.id){
  const response={code:200,
    // 收集回执清理，不输出任何 Cookie 值。
    setHeader(name,value){if(name==='Set-Cookie')this.clears=value.some(v=>v.startsWith(grant.name+'=;'))},
    // 保存状态码。
    status(n){this.code=n;return this},
    // 无内容响应。
    end(){},
    // 仅存公开结果。
    json(body){this.body=body}
  }
  const cookie=receipt.cookie.split(';')[0]+'; '+grant.name+'='+local
  await api({method:'POST',headers:{host,origin,cookie,...headers},body:{action:'after-deletion',requestId}},response)
  return response
}

// 数据库原子占用和 Google 调用均在内存模拟。所有异常均需停止继续调用。
test('Google account cleanup is restricted to one matching pre-deletion grant',async t=>{
  let now=clock,claims=0,calls=0,fault=false
  t.mock.method(Date,'now',()=>now)
  // 限定允许的模拟调用，验证原始令牌未被写入 URL 或占用记录。
  t.mock.method(global,'fetch',async(url,options)=>{
    const target=new URL(url)
    if(target.hostname==='database.invalid'&&target.pathname==='/rest/v1/rpc/gpaway_reserve_attempt'){
      claims++
      assert.equal(JSON.parse(options.body).p_key,'google-erasure:'+receipt.id)
      return fault?new Response(null,{status:503}):Response.json(claims)
    }
    assert.equal(target.href,'https://oauth2.googleapis.com/revoke')
    assert.equal(options.method,'POST')
    assert.ok(options.body.get('token')===token)
    calls++
    return new Response(null,{status:200})
  })
  const local=grant.seal(token,principal,host)
  now+=250
  const receipt=erasure.prepareMain(principal,now,false)
  assert.match(receipt.cookie,/Path=\/api\/google-exchange; Domain=gpaway.cn; HttpOnly; Secure; SameSite=Strict; Max-Age=90$/)
  for(const secret of [principal,token])assert.ok(!JSON.stringify(receipt).includes(secret))
  const other=erasure.prepareMain(randomUUID(),now,false)
  const cleared=erasure.prepareMain(principal,now,true)
  now+=100
  for(const r of [
    await submit(receipt,local,{origin:'https://privacy.gpaway.cn'}),
    await submit(receipt,local,{host:'privacy.gpaway.cn'}),
    await submit(receipt,local,{},randomUUID()),
    await submit(other,local),await submit(receipt,''),
    await submit(receipt,grant.seal(token,principal,host))
  ]){
    assert.ok([403,409].includes(r.code))
    assert.ok(!r.clears)
  }
  const noDuplicate=await submit(cleared,local)
  assert.equal(noDuplicate.body.status,'cleared')
  assert.equal(noDuplicate.clears,true)
  assert.equal(claims,0)
  assert.equal(calls,0)
  const results=await Promise.all([submit(receipt,local),submit(receipt,local)])
  assert.deepEqual(results.map(r=>r.code).sort(),[200,409])
  assert.deepEqual(results.find(r=>r.code===200).body,{status:'revoked'})
  assert.equal(calls,1)
  fault=true
  assert.equal((await submit(receipt,local)).code,409)
  assert.equal(claims,3)
  now+=90000
  assert.equal((await submit(receipt,local)).code,409)
  assert.equal(claims,3)
  assert.equal(calls,1)
})
