const test=require('node:test')
const assert=require('node:assert/strict')
const {plans,periods,cost,limited,handle,launchNotice}=require('../api/_lib/subscriptions')
const auth={user:{id:'synthetic',email:'student@example.invalid'},env:{}}
// 调用订阅接口。
async function call(body,headers={authorization:'Bearer synthetic','x-gpaway-account':'synthetic'},currentTier='free'){
  const res={/* 设置响应头 */ setHeader(){},/* 设置响应状态 */ status(n){this.code=n;return this},/* 返回JSON数据 */ json(data){return {data,status:this.code||200}}}
  return handle({headers,body:{ticket:'subscription',...body}},res,auth,async (env,path,{body:b})=>{
    assert.equal(b.p_user,auth.user.id)
    assert.ok(!JSON.stringify(b).includes('@'))
    const allowances={
      free:{multiple:1,years:0},
      plus:{multiple:7,years:2},
      pro:{multiple:21,years:4}
    }
    return Response.json({current:currentTier,allowances,waitlist:{status:'waiting',tier:b.p_tier,language:b.p_language}})
  })
}
test('catalog has display prices and features without monthly costs',async()=>{
  const {data}=await call({operation:'status'})
  assert.deepEqual(data.plans.map(p=>p.prices),[[0,0,0],[6,24,54],[15,60,135]])
  assert.ok(data.plans.every(p=>p.features.includes('calendar')&&!p.features.includes('exports')&&!('exports' in p)))
  assert.deepEqual(data.plans.map(p=>[p.multiple,p.years]),[[1,0],[7,2],[21,4]])
  assert.ok(data.plans.every(p=>!('daily' in p)&&!('monthly' in p)))
  assert.deepEqual(Object.values(periods),[1,5,12])
  assert.deepEqual(plans.map(p=>p.features.find(k=>['standard','more','triple'].includes(k))),['standard','more','triple'])
  assert.doesNotMatch(JSON.stringify(data),/budget|spent|cost/i)
})
test('credentials, account isolation, server email, lower-tier block, and closed checkout',async()=>{
  const join={operation:'join',tier:'plus',language:'zh-Hant'}
  assert.equal((await call(join,{})).status,403)
  assert.equal((await call(join,{authorization:'Bearer synthetic','x-gpaway-account':'other'})).status,409)
  for(const bad of [{email:'fake@example.invalid'},{user_id:'other'},{tier:'free'},{language:'de'},{operation:'upgrade'}])
    assert.equal((await call({...join,...bad})).status,400)
  assert.equal((await call(join,undefined,'pro')).status,400)
  assert.equal((await call({...join,tier:'pro'},undefined,'pro')).status,400)
  assert.equal((await call(join,undefined,'plus')).status,400)
  assert.equal((await call({...join,tier:'pro'},undefined,'plus')).status,200)
  const {data}=await call(join)
  assert.equal(data.email,auth.user.email)
  assert.equal(data.current,'free')
  assert.equal(data.waitlist.language,'zh-Hant')
  assert.equal((await call({operation:'checkout'})).data.error,'not_open')
})
test('cancel requires the displayed tier and forwards the exact timestamp without truncating it',async()=>{
  const expectedJoinedAt='2026-03-21T01:02:03.123456+00:00'
  const cancel={operation:'cancel',tier:'plus',expectedJoinedAt}
  const headers={authorization:'Bearer synthetic','x-gpaway-account':'synthetic'}
  for(const body of [{operation:'cancel'},{...cancel,tier:undefined},{...cancel,expectedJoinedAt:null},{...cancel,expectedJoinedAt:'invalid'}]){
    const {status,data}=await call(body)
    assert.equal(status,409)
    assert.equal(data.error,'waitlist_changed')
  }
  const res={setHeader(){},status(n){this.code=n;return this},json(body){return {code:this.code,body}}}
  const result=await handle({headers,body:cancel},res,auth,async(_,path,{body})=>{
    assert.equal(body.p_tier,'plus')
    assert.equal(body.p_expected_joined_at,expectedJoinedAt)
    return Response.json({error:'waitlist_changed'})
  })
  assert.equal(result.code,409)
  assert.equal((await call({operation:'join',language:'en',tier:'pro',expectedJoinedAt:'bad'})).status,400)
})
test('launch notice only for waiting users and uses bulletproof no-underline button',()=>{
  for(const language of ['zh','en','zh-Hant']){
    const html=launchNotice({tier:'plus',language,status:'waiting'}).html
    assert.match(html,/app#subscription/)
    assert.match(html,/gp-cta-btn/)
    assert.match(html,/text-decoration:none/)
    assert.equal(launchNotice({tier:'pro',language,status:'cancelled'}),null)
  }
})
test('cached, uncached, output and peak billing in nano CNY',()=>{
  const monday=Date.parse('2026-12-21T02:00Z')
  assert.equal(cost('deepseek-flash',100,50,10,monday),182000)
  assert.equal(cost('deepseek-v4-pro',100,50,10,monday),735000)
  assert.equal(cost('deepseek-v4-pro',100,50,10,monday-86400000),367500)
})
test('monthly threshold reflects paid entitlement only',async()=>{
  for(const [tier,cap] of [['plus',4],['pro',10]]){
    for(const n of [-1,0,1])assert.equal(await limited(auth,async()=>Response.json({tier,spent:cap*1e9+n})),n>=0)
  }
  assert.equal(await limited(auth,async()=>Response.json(null)),false)
})
test('preview tiers distinguish retention, reminders and attachments',()=>{
  const [free,plus,pro]=plans.map(p=>p.features)
  assert.ok(free.includes('dayHistory')&&!free.includes('alerts'))
  assert.ok(plus.includes('yearHistory')&&plus.includes('images')&&!plus.includes('files'))
  assert.ok(pro.includes('permanent')&&pro.includes('archive')&&pro.includes('files'))
  assert.ok(pro.includes('plus'))
  assert.ok(plans.every(p=>!p.features.includes('gradeAlerts')))
  for(const key of ['alerts','beta'])assert.ok(pro.includes(key)&&!plus.includes(key)&&!free.includes(key))
  for(const key of ['early','priority'])assert.ok(plus.includes(key)&&!pro.includes(key))
})
test('Plus includes saved courses and ten AI shortcuts, Pro inherits courses and lifts the limit',()=>{
  const [free,plus,pro]=plans
  assert.ok(!free.features.includes('shortcuts')&&!free.features.includes('savedCourses'))
  assert.ok(plus.features.includes('savedCourses')&&pro.features.includes('plus'))
  assert.ok([plus,pro].every(plan=>plan.features.includes('shortcuts')))
  assert.equal(plus.shortcutLimit,10)
  assert.equal(pro.shortcutLimit,null)
})
