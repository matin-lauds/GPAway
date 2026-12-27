'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {renderBody,localized}=require('../api/_lib/mail-copy')
const {resolveTemplate}=require('../api/_lib/email')
// 自定义邮件与默认模板均仅显示仍需操作的官方按钮。
test('deletion receipt has actionable consent links and no export prompt',async t=>{
  t.mock.method(global,'fetch',async()=>Response.json([{html_body:'<head><title>duplicate</title></head><p>{{email}}<br>{{google_revoke_note}}</p>'}]))
  const tpl=await resolveTemplate({url:'https://db.invalid'},'account_deleted')
  assert.ok(!tpl.html_body.includes('duplicate'))
  for(const lang of ['zh','zh-Hant','en'])for(const googleStatus of ['revoked','pending_main','failed','not_applicable'])for(const microsoftLinked of [true,false]){
    const vars={email:'<test>',deletion:{googleLinked:googleStatus!=='not_applicable',googleStatus,microsoftLinked}}
    const html=localized('account_deleted',lang,vars).html||renderBody('account_deleted',tpl.html_body,vars,lang)
    assert.match(html,/&lt;test&gt;/)
    assert.doesNotMatch(html,/导出|匯出|export|Tinos|{{/)
    assert.equal(html.includes('href="https://account.live.com/consent/Manage"'),microsoftLinked)
    assert.equal(html.includes('href="https://myaccount.google.com/connections"'),['pending_main','failed'].includes(googleStatus))
  }
})

// 数据库自定义按钮与代码生成的按钮必须一致。
test('mail actions share compact spacing across templates',async t=>{
  const legacy='<a class="gp-cta-btn" href="https://gpaway.cn/app" style="padding:12px 26px; line-height:22px">GPAway</a>'
  t.mock.method(global,'fetch',async()=>Response.json([{html_body:legacy}]))
  const tpl=await resolveTemplate({url:'https://db.invalid'},'account_restored_manual')
  for(const html of [tpl.html_body,require('../api/_lib/email').renderEmailButton('https://gpaway.cn/app','GPAway')]){
    assert.match(html,/padding:7px 15px/)
    assert.match(html,/line-height:20px/)
  }
})
