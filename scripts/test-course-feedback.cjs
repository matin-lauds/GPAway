'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {handle,feedback}=require('../api/_lib/course-feedback')
const {buildCatalog,cleanChanges}=require('../api/_lib/course-catalog')
const admin=require('../api/_lib/admin-courses')
const display=require('../assets/course-corrections')
const env={url:'https://example.invalid',serviceKey:'dummy'}
const user={id:randomUUID(),email:'fixture@example.invalid'}
const session={admin_id:randomUUID()}
const report={section:'plan',context:'温肯',code:'ACT 1000',message:'请核对课程目录中的学分',language:'zh'}
const id=randomUUID()
function response() {
  return {code:200,setHeader(){},status(value){this.code=value;return this},json(data){this.data=data;return this},end(){return this}}
}
async function moderate(body,auth=session) {
  return admin.handle({method:'POST',body},response(),env,auth,'course-feedback-review')
}

test('feedback accepts only the visible report fields and rejects identity or award inputs',()=>{
  for (const changes of [{tier:'pro'},{email:'fake@example.invalid'},{user_id:user.id},{message:'   abc'},
    {code:'x'.repeat(65)},{section:'free'},{message:'a'.repeat(1501)},{language:'de'},{context:'\ninvalid'}])
    assert.equal(feedback({...report,...changes}),null)
  assert.equal(feedback(report).p_message,report.message)
})

test('account route uses the verified identity, disallows cross-site requests and handles rate limits',async t=>{
  let calls=0
  t.mock.method(global,'fetch',async (url,opts)=>{
    assert.equal(url.pathname,'/rest/v1/rpc/gpaway_submit_course_feedback')
    const input=JSON.parse(opts.body)
    assert.equal(input.p_user,user.id)
    assert.equal(input.p_section,'plan')
    calls++
    return Response.json(calls===1?{id}:{error:'rate_limited'})
  })
  const request={headers:{host:'gpaway.cn',origin:'https://gpaway.cn'},method:'POST',query:{action:'course-feedback'},body:report}
  const send=req=>handle(req,response(),{env,user})
  assert.equal((await send({...request,headers:{...request.headers,origin:'https://other.invalid'}})).code,403)
  assert.equal((await send({...request,body:{...report,award:1}})).code,400)
  assert.equal((await send(request)).data.id,id)
  assert.equal((await send(request)).code,429)
  assert.equal(calls,2)
})

test('the published feed exposes no reviewers or version history',async t=>{
  t.mock.method(global,'fetch',async url=>{
    assert.equal(url.searchParams.get('select'),'target,fields')
    return Response.json([{target:'guide|w|ACT 1000',fields:{cn:'新课名'},updated_by:session.admin_id}])
  })
  const res=await handle({method:'GET',headers:{},query:{action:'course-corrections'}},response(),{env,user})
  assert.deepEqual(res.data,{items:[{target:'guide|w|ACT 1000',fields:{cn:'新课名'}}],more:false})
})

test('review is admin-only, rejects injected rewards, and sends no reward mail on rejection, repeat or monthly cap',async t=>{
  const decision={id,decision:'approved'}
  let calls=0
  t.mock.method(global,'fetch',async(url,opts)=>{
    assert.equal(url.pathname,'/rest/v1/rpc/gpaway_review_course_feedback')
    const input=JSON.parse(opts.body)
    assert.equal(input.p_admin,session.admin_id)
    calls++
    return Response.json(calls===3?{error:'already_reviewed'}:{status:input.p_decision,reward_slot:null})
  })
  assert.equal((await moderate(decision,{})).code,401)
  assert.equal((await moderate({...decision,reward_tier:'pro'})).code,400)
  assert.equal((await moderate({...decision,userId:user.id})).code,400)
  assert.equal((await moderate({...decision,decision:'rejected'})).data.mail_status,'none')
  assert.equal((await moderate(decision)).data.mail_status,'none')
  assert.equal((await moderate(decision)).code,409)
  assert.equal(calls,3)
})

test('failed mail retries only the notification for the verified recipient, never the membership RPC',async t=>{
  const mail=require('../api/_lib/email')
  let grants=0, attempts=0
  const row={user_id:user.id,reward_tier:'pro',reward_slot:4,mail_status:'pending',language:'zh-Hant'}
  t.mock.method(mail,'sendAutomatedEmail',async(_,info)=>{
    assert.equal(info.eventKey,'course_feedback_reward:'+id)
    assert.equal(info.variables.reward_tier,'Pro')
    assert.equal(info.variables.reward_number,4)
    assert.equal(info.to,user.email)
    assert.equal(info.lang,'zh-Hant')
    return {sent:++attempts>1}
  })
  t.mock.method(global,'fetch',async(url,opts)=>{
    if (url.pathname.includes('/rpc/')) {
      grants++
      return Response.json({status:'approved',reward_slot:4,reward_tier:'pro'})
    }
    if (url.pathname==='/auth/v1/admin/users/'+user.id) return Response.json({...user,email_confirmed_at:'2026-01-01'})
    if (url.pathname.endsWith('/gpaway_email_events')) return Response.json([{status:'failed'}])
    assert.equal(url.pathname,'/rest/v1/gpaway_course_feedback')
    if (opts.method==='PATCH') row.mail_status=JSON.parse(opts.body).mail_status
    return Response.json([row])
  })
  const first=await moderate({id,decision:'approved'})
  assert.equal(first.data.mail_status,'failed')
  const retry=()=>admin.handle({method:'POST',body:{id}},response(),env,session,'course-feedback-mail')
  assert.equal((await retry()).data.mail_status,'sent')
  assert.equal((await retry()).data.mail_status,'sent')
  assert.equal(attempts,2)
  assert.equal(grants,1)
})

test('private exports contain only the requesting account’s feedback with no internal notes',async t=>{
  const {archive}=require('../api/_lib/course-feedback')
  let owner=user.id
  t.mock.method(global,'fetch',async url=>{
    assert.equal(url.searchParams.get('user_id'),'eq.'+user.id)
    assert.doesNotMatch(url.searchParams.get('select'),/review_note|reviewed_by/)
    return Response.json([{user_id:owner,message:'课程反馈',review_note:'internal',reviewed_by:session.admin_id}])
  })
  const [row]=await archive(env,user.id)
  assert.equal(row.message,'课程反馈')
  assert.ok(!('review_note' in row) && !('reviewed_by' in row))
  owner=randomUUID()
  await assert.rejects(()=>archive(env,user.id),/owner/)
})

test('localized reward emails use only the issued tier and a first-party membership link',()=>{
  const {DEFAULT_TEMPLATES}=require('../api/_lib/email')
  const {localized,renderBody}=require('../api/_lib/mail-copy')
  const event='course_feedback_reward'
  for (const tier of ['Pro','Plus']) for (const lang of ['zh','zh-Hant','en']) {
    const vars={email:user.email,reward_tier:tier,reward_number:2}
    const html=localized(event,lang,vars).html || renderBody(event,DEFAULT_TEMPLATES[event].html_body,vars,lang)
    assert.ok(html.includes(tier))
    assert.ok(html.includes('https://gpaway.cn/app#subscription'))
    assert.ok(html.includes(user.email))
    assert.doesNotMatch(html,/\{\{/)
  }
})

test('catalog keys resolve on both campuses, support uncoded China entries and reject unsafe changes',()=>{
  const guide={id:'ACT 1000',subject:'ACT',w:{cn:'原名',en:'Class',credit:'2'},u:{cn:'美肯课程',en:'Class',credit:'3'}}
  const china=[{id:'',subject:'体育',w:{cn:'羽毛球'}},{id:'',subject:'体育',w:{cn:'网球'}}]
  const study={majors:{finance:{name:'金融',terms:{'0-秋季':[['ACT 1000','原名',2]]}}},minors:[],chinaPlan:[],china}
  const map=buildCatalog(study,[guide],[])
  assert.equal(map.size,5)
  const entry=map.get(display.guideKey('w',guide))
  for (const patch of [{pre:'ACT 1010'},{co:'BIO 1234'},{original:'override'},{cn:'<b>name</b>'},{source:'https://other.invalid'},{cn:'',en:''},JSON.parse('{"__proto__":{}}')])
    assert.equal(cleanChanges(entry,patch),null)
  assert.deepEqual(cleanChanges(entry,{cn:'原名',credit:' 3 '}),{credit:'3'})
  const plan=map.get(display.planKey('finance','0-秋季',0,guide.id))
  for(const credits of [-1,'3',Infinity,null,1000,1.234]) assert.equal(cleanChanges(plan,{credits}),null)
  assert.deepEqual(cleanChanges(plan,{credits:3.5}),{credits:3.5})
})

test('reference edits update names, searches, credit totals and minor rows without mutating source or personal records',()=>{
  const act={id:'ACT 1000',w:{cn:'原名',key:'old',review:'未列先修'},u:{cn:'另一校区'}}
  const minor={source:'Act',groups:[{title:'必修',courses:[[act.id,'原名',2]]}]}
  const courses=[{system:'US',term:0,credits:2,countedCredits:2},{system:'US',term:0,credits:3,countsCredits:false,countedCredits:0}]
  const initial=JSON.stringify({act,minor,courses})
  const changes=new Map([
    [display.guideKey('w',act),{cn:'更新',pre:'ENG 1234'}],
    [display.planKey('finance','0-秋季',0,act.id),{credits:4}],
    [display.planKey('finance','0-秋季',1,'ESL 1234'),{credits:6}],
    [display.minorKey('wku',minor,0),{title:'选修'}],
    [display.minorKey('wku',minor,0,0),{title:'更新',credits:4}]
  ])
  const [guide]=display.guide([act],false,changes,s=>s)
  assert.match(guide.w.key,/更新/)
  assert.equal(guide.w.original,undefined)
  assert.equal(guide.w.pre,undefined)
  assert.equal(guide.w.review,undefined)
  assert.deepEqual(display.displayFields({cn:'A',pre:'B',co:'C',original:'D',review:'E'}),{cn:'A'})
  assert.equal(guide.u.cn,'另一校区')
  const rows=display.plan(courses,'finance',{'0-秋季':[[act.id],['ESL 1234']]},changes)
  assert.equal(rows[0].countedCredits,4)
  assert.equal(rows[1].countedCredits,0)
  const [group]=display.minor('wku',minor,changes).groups
  assert.equal(group.title,'选修')
  assert.equal(group.courses[0][1],'更新')
  assert.equal(group.courses[0][2],4)
  assert.equal(JSON.stringify({act,minor,courses}),initial)
})
