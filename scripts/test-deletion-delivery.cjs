'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const mail=require('../api/_lib/email')
const to='synthetic@example.invalid'
process.env.GPAWAY_RESEND_INBOX_API_KEY='fixture'
process.env.GPAWAY_ALIYUN_DM_ACCESS_KEY_ID='fixture'
process.env.GPAWAY_ALIYUN_DM_ACCESS_KEY_SECRET='fixture'

// 使用内存发信服务检查两类注销邮件路由，其他验证码仍走原通道。
test('deletion OTP and confirmation use verified transactional mail with provider acceptance',async t=>{
  const calls=[]
  let mode='ok'
  // 模拟受理、明确拒绝以及没有受理编号的成功响应。
  t.mock.method(global,'fetch',async (url,options)=>{
    const target=new URL(url)
    calls.push(target.hostname)
    if(target.hostname==='dm.aliyuncs.com')return Response.json({RequestId:'other'})
    assert.equal(target.href,'https://api.resend.com/emails')
    const body=JSON.parse(options.body)
    assert.deepEqual(body.to,[to])
    assert.equal(body.from,mail.FROM_NO_REPLY)
    assert.ok(body.subject&&body.html)
    if(mode==='reject')return Response.json({message:'private failure'},{status:403})
    return Response.json(mode==='ok'?{id:'accepted'}:{})
  })
  const msg={to,subject:'GPAway',html:'test'}
  const first=await mail.sendRawTransactionalEmail({...msg,purpose:'delete_code'})
  assert.equal(first.id,'accepted')
  const done=await mail.sendAutomatedEmail(null,{eventType:'account_deleted',lang:'zh',to,variables:{email:to}})
  assert.equal(done.sent,true)
  assert.equal(done.provider,'resend')
  await mail.sendRawTransactionalEmail(msg)
  mode='reject'
  await assert.rejects(mail.sendRawTransactionalEmail({...msg,purpose:'delete_code'}),{code:'resend_http_403'})
  mode='unconfirmed'
  const failed=await mail.sendAutomatedEmail(null,{eventType:'account_deleted',lang:'zh',to,variables:{email:to}})
  assert.equal(failed.sent,false)
  assert.deepEqual(calls,['api.resend.com','api.resend.com','dm.aliyuncs.com','api.resend.com','api.resend.com'])
})
