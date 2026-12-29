'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const accountStatus=require('../api/account-status')
const exportData=require('../api/export-data')

Object.assign(process.env,{GPAWAY_SUPABASE_URL:'https://db.invalid',
  GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'fixture',GPAWAY_SUPABASE_PUBLISHABLE_KEY:'fixture'})
const owner='a0000000-0000-4000-8000-000000000001'
const identity='/auth/v1/user'
const gate='/rest/v1/rpc/gpaway_session_allowed'
const suspension='/rest/v1/gpaway_account_suspensions'

// 逐一通过实际业务入口验证，拒绝后连协议、业务表、存储和外部服务都不应访问。
for(const [name,handler,request] of [
  ['AI sessions',accountStatus,{method:'GET',query:{action:'ai-sessions',op:'list'}}],
  ['waitlist',accountStatus,{method:'POST',body:{ticket:'subscription',operation:'join',tier:'plus',language:'zh'}}],
  ['data export',exportData,{method:'POST',body:{}}]
]){
  test(name+' stops before business calls on failed session checks',async t=>{
    const host=handler===exportData?'privacy.gpaway.cn':'gpaway.cn'
    const headers={host,origin:'https://'+host,authorization:'Bearer synthetic','x-gpaway-account':owner}
    let mode
    const paths=[]
    // 所有请求都留在内存中，记录每一步以识别被上层捕获的多余调用。
    t.mock.method(global,'fetch',async url=>{
      const path=new URL(url).pathname
      paths.push(path)
      if(path===identity)return mode==='revoked'?new Response(null,{status:401}):Response.json({id:owner,email:'qa@example.invalid'})
      if(path===gate)return mode==='offline'?new Response(null,{status:503}):Response.json(mode!=='pending')
      if(path===suspension)return Response.json([{id:'fixture'}])
      if(path==='/rest/v1/gpaway_user_totp' && handler===exportData && mode==='suspended')
        return Response.json([{enabled:true}]) // no fresh portal proof for this synthetic token
      throw Error('Unexpected business request')
    })
    for(const [scenario,status,expected] of [
      ['revoked',401,[identity]],['pending',403,[identity,gate]],
      ['offline',503,[identity,gate]],['suspended',403,[identity,gate,suspension,
        ...(handler===exportData?['/rest/v1/gpaway_user_totp']:[])]]
    ]){
      mode=scenario
      paths.length=0
      const res={
        // 接口可照常设置响应头。
        setHeader(){},
        // 捕获实际拒绝状态。
        status(code){this.code=code;return this},
        // 保留返回内容，确保只包含错误消息。
        json(body){this.body=body}
      }
      await handler({...request,headers},res)
      assert.deepEqual(paths,expected,mode)
      assert.equal(res.code,status,mode)
      if(handler===exportData && mode==='suspended') {
        assert.equal(res.body.code,'totp_required')
        assert.deepEqual(Object.keys(res.body).sort(),['code','error'])
        // The same suspended identity cannot use the privacy exception on the main origin.
        const denied={setHeader(){},status(code){this.code=code;return this},json(body){this.body=body}}
        paths.length=0
        await handler({...request,headers:{...headers,host:'gpaway.cn',origin:'https://gpaway.cn'}},denied)
        assert.equal(denied.code,403)
        assert.deepEqual(paths,[identity,gate,suspension])
        assert.deepEqual(Object.keys(denied.body),['error'])
      } else assert.deepEqual(Object.keys(res.body),['error'],mode)
    }
  })
}
