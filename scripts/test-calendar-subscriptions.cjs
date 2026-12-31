'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { fixture } = require('./support/test-db.cjs')
const { connect } = require('./support/test-routes.cjs')
const route = require('../api/export-data')
const { buildCalendar } = require('../api/_lib/calendar-format')

function term(termCode, name, startDate, endDate) {
  const section = {
    termCode, sectionId:termCode+'-101', courseCode:'TEST 1001', sectionNumber:'01',
    title:name, startDate, endDate, faculty:['Test, Teacher'], credits:3,
    meetings:[{days:[2,4],startMin:600,endMin:675,room:'Room 12'}]
  }
  return {termCode,termLabel:termCode,activePlanId:'main',plans:[
    {id:'main',sections:[section]}, {id:'backup',sections:[{...section,title:'Private alternative'}]}
  ]}
}

test('calendar links are owner-scoped, revocable, read-only, and use server-enforced allowances', async t => {
  const now = new Date()
  const early = now.getUTCMonth()<6
  const year = now.getUTCFullYear()+(early?0:1)
  const code = year+(early?'FAW':'SPW')
  const other = year+(early?'FA':'SP')
  const past = (year-2)+'FAW'
  const start = year+(early?'-09-02':'-02-15')
  const end = year+(early?'-12-20':'-06-12')
  const plans = {
    [code]:term(code,'Current',start,end),
    [other]:term(other,'Other',start,end),
    [past]:term(past,'Archive',(year-2)+'-09-01',(year-2)+'-12-23')
  }
  const data = {termPlans:plans,grades:'private grade',notes:'private notes'}
  const f = await fixture(data,['calendar_subscriptions'])
  t.after(f.close)
  const api = connect(f)
  t.after(api.restore)
  const manage = (op,params={},headers={}) => api.request(route,{headers,query:{action:'calendar'},body:{op,...params}})
  const url = path => new URL(path,'https://gpaway.cn')
  const feed = (path,method='GET',headers={}) => api.request(route,{
    headers:{authorization:'','x-gpaway-account':'',...headers}, method,
    query:{action:'calendar-feed',key:url(path).searchParams.get('key')}
  })
  const update = async () => (await f.db.query('update gpaway_account_state set state=$1 where user_id=$2 returning revision',
    [JSON.stringify(data),f.uid])).rows[0].revision
  const post = async (op,args) => {
    const result = await manage(op,args)
    assert.equal(result.code,200,JSON.stringify(result.body).slice(0,100))
    return result.body
  }
  for (const role of ['anon','authenticated']) {
    await assert.rejects(f.rpc('gpaway_read_calendar',{p_id:randomUUID()},role),/permission denied/)
    await assert.rejects(f.rpc('gpaway_manage_calendar',{p_user:f.uid,p_action:'list'},role),/permission denied/)
  }
  assert.equal((await manage('list',{},{origin:'https://invalid.example'})).code,403)
  assert.equal((await manage('list',{},{'x-gpaway-account':randomUUID()})).code,409)
  assert.equal((await manage('list',{},{authorization:''})).code,400)
  assert.equal((await manage('list',{tier:'pro'})).code,400)
  assert.equal((await manage('open',{term:past,revision:1})).code,422)
  assert.equal((await manage('open',{term:code,revision:99})).code,409)
  const initial = await post('list')
  assert.doesNotMatch(JSON.stringify(initial),/exportLimit|used|ics/)
  assert.equal((await manage('export',{term:code,revision:1})).code,400)
  await assert.rejects(f.rpc('gpaway_manage_calendar',{p_user:f.uid,p_action:'export',p_term:code,p_revision:1}),/Invalid calendar operation/)
  assert.ok(!initial.path)
  assert.doesNotMatch(JSON.stringify(initial),/Private|private|teacher|Room 12/)
  const first = await post('open',{term:code,revision:1})
  assert.equal(Date.parse(first.validUntil),Date.parse(early?year+'-12-31T16:00:00Z':year+'-06-30T16:00:00Z'))
  assert.ok(first.path && !first.path.includes(f.uid))
  assert.equal((await manage('open',{term:other,revision:1})).code,409)
  assert.equal((await manage('resume',{term:other,id:first.id})).code,422)
  const read = await feed(first.path)
  assert.equal(read.code,200)
  assert.match(read.headers['content-type'],/^text\/calendar/)
  assert.match(read.headers['cache-control'],/no-store/)
  assert.match(read.body,/Current/)
  assert.equal(read.headers['content-disposition'],'inline')
  assert.match(first.path,/^\/api\/calendar\/feed\?key=/)
  const navigation=await feed(first.path,'GET',{'sec-fetch-mode':'navigate'})
  assert.equal(navigation.code,403)
  assert.doesNotMatch(navigation.body,/VEVENT|Current/)
  for (const headers of [{accept:'text/html,application/xhtml+xml,*/*;q=0.8'},{accept:'Application/Xhtml+Xml;charset=utf-8'},
    {accept:'text/calendar;q=0, text/html'},{'sec-fetch-dest':'iframe'},{'sec-fetch-mode':'navigate',accept:'text/calendar'}]){
    const page=await feed(first.path,'GET',headers)
    assert.equal(page.code,403)
    assert.match(page.headers['content-type'],/^text\/plain/)
    assert.doesNotMatch(page.body,/VCALENDAR|VEVENT|Current/)
    assert.equal((await feed(first.path,'HEAD',headers)).body,undefined)
  }
  for (const accept of ['*/*','text/calendar','TEXT/CALENDAR; charset=utf-8, text/html','application/octet-stream',
    'text/html;q=0, */*', 'text/html, text/calendar', '*/*, text/html;q=0.2']){
    const client=await feed(first.path,'GET',{accept})
    assert.equal(client.code,200)
    assert.equal(client.body,read.body)
    assert.equal(Number(client.headers['content-length']),Buffer.byteLength(client.body))
  }
  assert.doesNotMatch(read.body,/Private|private|Other|Archive/)
  assert.equal((await feed(first.path,'HEAD')).body,undefined)
  assert.equal((await feed(first.path,'PUT')).code,405)
  assert.equal((await feed(first.path+'x')).code,404)
  const conditional = {'if-none-match':read.headers.etag}
  assert.equal((await feed(first.path,'GET',conditional)).code,304)
  const cached = {'if-none-match':'"previous", W/'+read.headers.etag}
  for (const method of ['GET','HEAD']) {
    for (const headers of [cached,{'if-none-match':'*'},{'if-none-match':'W/'+read.headers.etag}]) {
      const hit=await feed(first.path,method,headers)
      assert.equal(hit.code,304)
      assert.equal(hit.body,undefined)
      assert.equal(hit.headers.etag,read.headers.etag)
    }
  }
  const second = randomUUID()
  await f.insert(second,data)
  api.select(second)
  assert.equal((await manage('revoke',{id:first.id})).code,409)
  assert.ok(!(await post('list')).path)
  api.select(f.uid)
  const paused=await post('pause',{id:first.id,term:code})
  assert.equal(paused.path, first.path)
  assert.notEqual(paused.id, first.id)
  assert.equal((await manage('rotate',{id:first.id})).code,409)
  assert.doesNotMatch((await feed(first.path,'GET',conditional)).body,/BEGIN:VEVENT/)
  const empty=await feed(first.path,'GET',cached)
  assert.equal(empty.code,200)
  assert.notEqual(empty.headers.etag,read.headers.etag)
  assert.match(empty.body,/BEGIN:VCALENDAR/)
  assert.doesNotMatch(empty.body,/BEGIN:VEVENT|Current/)
  const rotated = await post('rotate',{id:paused.id})
  assert.notEqual(rotated.path,first.path)
  assert.equal(rotated.validUntil,first.validUntil)
  assert.equal((await feed(first.path,'GET',conditional)).code,404)
  assert.doesNotMatch((await feed(rotated.path)).body,/BEGIN:VEVENT/)
  const active=await post('resume',{id:rotated.id,term:code})
  assert.match((await feed(rotated.path)).body,/BEGIN:VEVENT/)
  assert.equal((await feed(rotated.path,'GET',{'if-none-match':empty.headers.etag})).code,200)
  const removed=await post('remove',{term:code,id:active.id})
  assert.equal(removed.terms.find(t=>t.code===code).removed,true)
  assert.doesNotMatch((await feed(rotated.path)).body,/BEGIN:VEVENT/)
  // A second tab removed the term. A stale "resume" must not publish it again.
  assert.equal((await manage('auto',{term:code,id:active.id})).code,409)
  assert.equal((await manage('resume',{term:code,id:rotated.id})).code,409)
  assert.doesNotMatch((await feed(removed.path)).body,/BEGIN:VEVENT/)
  const added=await post('auto',{term:code,id:removed.id})
  assert.match((await feed(rotated.path)).body,/Current/)
  const off=await post('pause',{term:code,id:added.id})
  const deleted=await post('revoke',{id:off.id})
  assert.equal((await feed(rotated.path)).code,404)
  assert.equal((await feed(rotated.path,'GET',cached)).code,404)
  assert.equal((await feed(rotated.path,'HEAD',{'if-none-match':'*'})).code,404)
  assert.equal((await manage('open',{term:other,revision:1})).code,409)
  const resumed = await post('open',{term:other,id:deleted.id,revision:1})
  assert.equal(resumed.firstTerm,code)
  assert.equal(resumed.validUntil,first.validUntil)
  assert.doesNotMatch((await feed(resumed.path)).body,/Other/)
  assert.match((await feed(resumed.path)).body,/Current/)
  const sec = plans[code].plans[0].sections[0]
  sec.title='Updated'
  await update()
  assert.match((await feed(resumed.path)).body,/Updated/)
  sec.meetings[0].isTbd=true
  await update()
  assert.doesNotMatch((await feed(resumed.path)).body,/BEGIN:VEVENT/)
  sec.meetings[0].isTbd=false
  const nextRevision=await update()
  await f.tier('plus')
  const plus = await post('extend',{term:code,id:resumed.id,revision:nextRevision})
  assert.equal(plus.path,resumed.path)
  assert.equal(new Date(plus.validUntil).getUTCFullYear(),now.getUTCFullYear()+2)
  assert.doesNotMatch((await feed(plus.path)).body,/Archive/)
  assert.match((await feed(plus.path)).body,/Other/)
  assert.equal((await manage('extend',{term:code,id:plus.id,revision:nextRevision})).code,409)
  const withPast=await post('resume',{term:past,id:plus.id})
  assert.match((await feed(plus.path)).body,/Archive/)
  const automatic=await post('auto',{term:past,id:withPast.id})
  assert.doesNotMatch((await feed(plus.path)).body,/Archive/)
  const selected=await post('pause',{term:other,id:automatic.id})
  await f.tier('pro')
  const pro=await post('extend',{term:code,id:selected.id,revision:nextRevision})
  assert.equal(new Date(pro.validUntil).getUTCFullYear(),now.getUTCFullYear()+4)
  await f.tier('free')
  assert.equal((await post('list')).issuedTier,'pro')
  assert.doesNotMatch((await feed(pro.path)).body,/Other/)
  await f.db.query('insert into gpaway_account_suspensions values ($1,null)',[f.uid])
  assert.equal((await feed(pro.path)).code,404)
  assert.equal((await manage('list')).code,403)
  await f.db.exec('update gpaway_account_suspensions set released_at=now()')
  data.termPlans={}
  const emptyRevision=await update()
  assert.doesNotMatch((await feed(pro.path)).body,/BEGIN:VEVENT/)
  await f.db.exec("update gpaway_calendar_subscriptions set activated_at=now()-interval '5 years',valid_until=now()")
  assert.equal((await feed(pro.path)).code,404)
  assert.equal((await feed(pro.path,'GET',{'if-none-match':'W/'+empty.headers.etag})).code,404)
  assert.equal((await feed(pro.path,'HEAD',{'if-none-match':'*'})).code,404)
  assert.equal((await post('list')).path,undefined)
  assert.equal((await manage('rotate',{id:pro.id})).code,410)
  data.termPlans=plans
  await update()
  assert.equal((await manage('open',{term:code,id:pro.id,revision:emptyRevision+1})).code,410)
  await f.tier('plus')
  const renewed = await post('open',{term:code,id:pro.id,revision:emptyRevision+1})
  assert.notEqual(renewed.path,pro.path)
  assert.equal((await feed(pro.path)).code,404)
  await f.db.query('delete from auth.users where id=$1',[f.uid])
  assert.equal((await feed(renewed.path)).code,404)
})

test('a calendar reader expands both campuses correctly across a US DST change',async()=>{
  const {default:ICAL}=await import('ical.js')
  for (const code of ['2027SP','2027SPW']) {
    const item=term(code,'中文'.repeat(70),'2027-03-01','2027-04-15')
    const {ics}=buildCalendar(item,item.plans[0])
    const calendar=new ICAL.Component(ICAL.parse(ics))
    const event=new ICAL.Event(calendar.getFirstSubcomponent('vevent'))
    const iterator=event.iterator()
    const dates=[]
    let next
    while ((next=iterator.next()) && dates.length<100) dates.push(next.toJSDate().toISOString())
    assert.equal(dates.length,14)
    assert.equal(dates[0],code.endsWith('W')?'2027-03-02T02:00:00.000Z':'2027-03-02T15:00:00.000Z')
    assert.equal(dates.at(-1),code.endsWith('W')?'2027-04-15T02:00:00.000Z':'2027-04-15T14:00:00.000Z')
    assert.ok(event.summary.endsWith('中文'.repeat(70)))
  }
})

test('legacy winter labels, year boundaries, short summer terms and multi-year links use the correct campus calendar',async t=>{
  const {default:ICAL}=await import('ical.js')
  const year=new Date().getUTCFullYear()+1
  const winter=String(year).slice(-2)+'/WBWZ'
  const canonical=year+'WIW'
  const early=year+'S1',late=year+'S2W'
  const plans={
    [winter]:term(winter,'Winter',year-1+'-12-28',year+'-01-06'),
    [early]:term(early,'Summer One',year+'-06-01',year+'-06-30'),
    [late]:term(late,'Summer Two',year+'-07-01',year+'-07-31')
  }
  const daily={days:[0,1,2,3,4,5,6],startMin:1200,endMin:1275}
  plans[winter].plans[0].sections[0].meetings=[daily]
  plans[early].plans[0].sections[0].meetings=[{...daily,startDate:year+'-06-05',endDate:year+'-06-08'}]
  plans[late].plans[0].sections[0].meetings=[{...daily,startDate:year+'-07-31',endDate:year+'-08-02'}]
  const f=await fixture({termPlans:plans},['calendar_subscriptions'])
  t.after(f.close)
  const api=connect(f)
  t.after(api.restore)
  const action=(op,params={})=>api.request(route,{query:{action:'calendar'},body:{op,...params}})
  const post=async(op,params)=>{
    const response=await action(op,params)
    assert.equal(response.code,200)
    return response.body
  }
  const read=async link=>{
    const key=new URL(link.path,'https://gpaway.cn').searchParams.get('key')
    const feed=await api.request(route,{method:'GET',headers:{authorization:'','x-gpaway-account':'',accept:'text/calendar'},
      query:{action:'calendar-feed',key}})
    assert.equal(feed.code,200)
    const calendar=new ICAL.Component(ICAL.parse(feed.body))
    const events=calendar.getAllSubcomponents('vevent').map(row=>new ICAL.Event(row))
    assert.equal(new Set(events.map(event=>event.uid)).size,events.length)
    return events
  }
  const dates=event=>{
    const iterator=event.iterator(),result=[]
    let next
    while((next=iterator.next()) && result.length<50)result.push(next.toJSDate().toISOString())
    return result
  }
  for (const [suffix,when] of [['WI','03-01T05:00:00Z'],['WIW','03-01T00:00:00+08:00'],
    ['S1','09-01T04:00:00Z'],['S2W','09-01T00:00:00+08:00'],['SUW','09-01T00:00:00+08:00']]) {
    const deadline=await f.rpc('gpaway_calendar_term_end',{p_term:year+suffix})
    assert.equal(Date.parse(deadline),Date.parse(year+'-'+when))
  }
  const free=await post('open',{term:winter,revision:1})
  assert.equal(free.firstTerm,canonical)
  assert.equal(Date.parse(free.validUntil),Date.parse(year+'-03-01T00:00:00+08:00'))
  assert.equal((await action('resume',{term:early,id:free.id})).code,422)
  const start=await read(free)
  assert.equal(start.length,1)
  const crossing=dates(start[0])
  assert.equal(crossing.length,10)
  assert.equal(crossing[0],year-1+'-12-28T12:00:00.000Z')
  assert.equal(crossing.at(-1),year+'-01-06T12:00:00.000Z')
  const hidden=await post('remove',{id:free.id,term:winter})
  await f.tier('plus')
  const paid=await post('extend',{term:early,id:hidden.id,revision:1})
  assert.equal(paid.path,free.path)
  assert.equal((await f.db.query("select valid_until=activated_at+interval '2 years' as exact from gpaway_calendar_subscriptions")).rows[0].exact,true)
  const summer=await read(paid)
  assert.equal(summer.length,2)
  const us=dates(summer.find(event=>event.summary.includes('Summer One')))
  assert.equal(us.length,4)
  assert.equal(us.at(-1),year+'-06-09T00:00:00.000Z')
  assert.deepEqual(dates(summer.find(event=>event.summary.includes('Summer Two'))),[year+'-07-31T12:00:00.000Z'])
  const onePaused=await post('pause',{id:paid.id,term:late})
  await f.tier('pro')
  const pro=await post('extend',{term:late,id:onePaused.id,revision:1})
  assert.equal((await f.db.query("select valid_until=activated_at+interval '4 years' as exact from gpaway_calendar_subscriptions")).rows[0].exact,true)
  assert.equal((await read(pro)).length,1)
  await post('auto',{id:pro.id,term:canonical})
  const restored=await read(pro)
  assert.equal(restored.length,2)
  assert.ok(restored.some(event=>event.uid===start[0].uid))
})
