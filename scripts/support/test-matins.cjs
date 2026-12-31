'use strict'

const assert = require('node:assert/strict')
const {CURRENT_AI_CONSENT_VERSION} = require('../../api/_lib/ai-consent')

async function prepare(f) {
  await f.db.query("insert into gpaway_ai_consents(user_id,consent_version,status) values ($1,$2,'granted')",[f.uid,CURRENT_AI_CONSENT_VERSION])
  const session = (await f.db.query('insert into gpaway_ai_sessions(user_id) values ($1) returning id',[f.uid])).rows[0].id
  async function addCard(card, uid=f.uid) {
    const result=await f.db.query("insert into gpaway_ai_messages (user_id,session_id,role,content,cards) values ($1,$2,'assistant','Draft',$3) returning id",
      [uid,session,JSON.stringify([card])])
    return result.rows[0].id
  }
  const charges=[]
  async function rest(url,opts,user) {
    const read = (sql,values=[user]) => f.db.query(sql,values).then(r=>Response.json(r.rows))
    const id = name=>url.searchParams.get(name)?.slice(3)
    const route = url.pathname.split('/').at(-1)
    if (route==='gpaway_agreement_consents') return Response.json([{user_id:user}])
    if (route==='gpaway_subscriptions' || route==='gpaway_ai_memories' || route==='gpaway_analysis_pro') return Response.json([])
    if (['gpaway_ai_quality','gpaway_analysis_logs'].includes(route)) return new Response(null,{status:204})
    if (route==='gpaway_analysis_quota') {
      charges.push(JSON.parse(opts.body))
      return Response.json({status:'ok',tier:'free',unlimited:true,remaining:1,limit:1,monthlyPercent:100})
    }
    if (opts.method==='POST' && ['gpaway_ai_sessions','gpaway_ai_messages'].includes(route)) {
      const body = JSON.parse(opts.body)
      assert.equal(body.user_id,user)
      if (route==='gpaway_ai_sessions') return read('insert into gpaway_ai_sessions(user_id,title,expires_at) values ($1,$2,$3) returning *',[user,body.title,body.expires_at])
      return read('insert into gpaway_ai_messages(user_id,session_id,role,content,cards,steps) values ($1,$2,$3,$4,$5,$6) returning *',
        [user,body.session_id,body.role,body.content,JSON.stringify(body.cards||[]),JSON.stringify(body.steps||[])])
    }
    if (!['gpaway_ai_consents','gpaway_account_state','gpaway_ai_messages','gpaway_ai_sessions'].includes(route)) return
    assert.equal(id('user_id'),user)
    if (route==='gpaway_ai_consents') return read('select * from gpaway_ai_consents where user_id=$1')
    if (route==='gpaway_account_state') {
      assert.equal(opts.headers.Authorization,'Bearer test-token')
      return read('select state,revision from gpaway_account_state where user_id=$1')
    }
    if (route==='gpaway_ai_sessions' && opts.method==='PATCH') return new Response(null,{status:204})
    if (route==='gpaway_ai_sessions' && !id('id')) return read('select * from gpaway_ai_sessions where user_id=$1 order by created_at desc')
    if (route==='gpaway_ai_messages' && id('session_id')) {
      const order=url.searchParams.get('order')?.includes('desc')?'desc':'asc'
      return read('select * from gpaway_ai_messages where user_id=$1 and session_id=$2 order by created_at '+order,[user,id('session_id')])
    }
    if (route==='gpaway_ai_messages') return read("select cards,session_id from gpaway_ai_messages where user_id=$1 and id=$2 and role='assistant'",[user,id('id')])
    if (route==='gpaway_ai_sessions') return read('select id from gpaway_ai_sessions where user_id=$1 and id=$2 and deleted_at is null and not archived and (expires_at is null or expires_at>now())',[user,id('id')])
  }
  return {session,addCard,rest,charges}
}
module.exports={prepare}
