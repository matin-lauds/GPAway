'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const {readFileSync}=require('node:fs')
const accountStatus=require('../api/account-status')
const script=readFileSync('assets/oauth-request.js','utf8')
process.env.GPAWAY_KEY_ROOT='fixture'

// 用同源 HTTP 模型连接实际前后端代码，不访问供应商。
function fixture(host){
  let cookie='',body,last,unavailable=false
  const tabs=new Map()
  const window={}
  // 仅将 Cookie 写回模拟浏览器，校验回调返回给脚本的内容。
  async function fetch(path,opts){
    const req={method:'POST',query:{action:new URL(path,'https://'+host).searchParams.get('action')},body:JSON.parse(opts.body),headers:{origin:'https://'+host,host,cookie}}
    const response={code:200,headers:{},
      /* 记录响应头。 */ setHeader(k,v){this.headers[k]=v},
      /* 记录拒绝状态。 */ status(c){this.code=c;return this},
      /* 记录公开响应。 */ json(data){body=data},
      /* 结束空响应。 */ end(){}}
    body=undefined
    await accountStatus(req,response)
    last=response.headers['Set-Cookie']
    if(last)cookie=(Array.isArray(last)||last.includes('Max-Age=0'))?'':last.split(';')[0]
    return {ok:response.code===200,json:async()=>body}
  }
  vm.runInNewContext(script,{window,fetch,AbortSignal,sessionStorage:{
    /* 模拟禁用存储。 */ getItem(k){if(unavailable)throw Error('blocked');return tabs.get(k)},
    /* 只删除匹配的请求。 */ removeItem(k){tabs.delete(k)}
  }})
  return {window,tabs,fetch,
    /* 禁用本地存储。 */ disable(){unavailable=true},
    /* 获取上次结果。 */ state(){return {body,last,cookie}}}
}

for(const [host,scope,prefix] of [['gpaway.cn','gpaway_oauth_req','gpaway-google-'],['privacy.gpaway.cn','gpaway_portal_pkce','gpaway-portal-google-'],['privacy.gpaway.cn','gpaway_portal_pkce','']]){
  // 正常、不同标签页、禁用存储和明确退出分别检查。
  test('OAuth state lifetime on '+host+' '+(prefix||'azure'),async()=>{
    const f=fixture(host),state=prefix+'b'.repeat(64),other=prefix+'d'.repeat(64)
    const payload=JSON.stringify({state,verifier:'synthetic'})
    // 暂存当前测试请求。
    const save=()=>f.window.gpawayOAuthState(scope,state,payload)
    // 按回调 state 使用匹配的请求。
    const consume=s=>f.window.gpawayTakeOAuthState(scope,s,'pending')
    await save()
    f.tabs.set('pending',payload)
    assert.equal(await consume(other),null)
    assert.ok(f.state().cookie&&f.tabs.has('pending'))
    assert.equal((await consume(state)).state,state)
    assert.deepEqual(f.state().body,{ok:true})
    assert.match(f.state().last,/HttpOnly; Secure; SameSite=Lax; Max-Age=0/)
    assert.equal(f.tabs.size,0)
    assert.equal(await consume(state),null)
    await save()
    f.disable()
    assert.equal((await consume(state)).verifier,'synthetic')
    assert.equal(f.state().cookie,'')
    await f.fetch('/api/account-status',{body:JSON.stringify({ticket:'clear'})})
    assert.equal(f.state().last.some(v=>v.startsWith('__Host-'+scope+'=')),false)
    await f.fetch('/api/account-status',{body:JSON.stringify({ticket:'clear',forgetOAuth:true})})
    assert.ok(f.state().last.some(v=>v.startsWith('__Host-'+scope+'=;')&&v.endsWith('Max-Age=0')))
  })
}

for (const portal of [false,true]) {
  test('Google return validates the local request before exchange, consumes once and never waits on discard, portal='+portal,async()=>{
    const origin=portal?'https://privacy.gpaway.cn':'https://gpaway.cn'
    const state=(portal?'gpaway-portal-google-':'gpaway-google-')+'d'.repeat(64)
    const time=Date.now()
    const valid={state,google:true,verifier:'a'.repeat(64),nonce:'c'.repeat(64),startedAt:time,time}
    for(const [override,allowed] of [[{},true],[{state:'different'},false],[{time:1,startedAt:1},false],[{verifier:''},false]]){
      const window={}, requests=[]
      let cleaned=false
      const url=new URL((portal?'/login#portal-return&':'/app?')+'state='+state+'&code=synthetic',origin)
      const scope={window,location:url,document:{},history:{replaceState(_a,_b,dest){cleaned=!String(dest).includes('code')}},URL,URLSearchParams,AbortSignal,
        sessionStorage:{getItem:()=>JSON.stringify({...valid,...override}),removeItem(){}},
        fetch:async(path,opts)=>{
          const data=JSON.parse(opts.body)
          if(data.discard){assert.ok(opts.keepalive);return new Promise(()=>{})}
          if(path.includes('oauth-state'))return Response.json({})
          requests.push(path)
          assert.equal(data.code,'synthetic')
          assert.equal(data.verifier,valid.verifier)
          return Response.json({idToken:'test-token'})
        }}
      vm.runInNewContext(script,scope)
      const job=window.gpawayTakeLoginReturn()
      assert(!window.gpawayTakeLoginReturn())
      const result=await job
      assert.ok(cleaned)
      assert.equal(result?.idToken,allowed?'test-token':undefined)
      assert.deepEqual(requests,allowed?['/api/google-exchange']:[])
    }
  })
}
