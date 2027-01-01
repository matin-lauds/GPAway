'use strict'

// An invented account and catalog for exercising the complete analysis handler.
// Only the HTTP boundaries, the public catalog and the provider are replaced.
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {brotliCompressSync}=require('node:zlib')
const planner=require('../../assets/term-planner-store')
const catalog=require('../../api/_lib/keanwise-catalog')
const {grades}=require('../../api/_lib/study-public.json')
const {fixture}=require('./test-db.cjs')
const {prepare}=require('./test-matins.cjs')
const {connect}=require('./test-routes.cjs')
const {facts}=require('./test-kw-requisites.cjs')

const term='2027SPW'
function section(code,id,number,days,startMin,credits=3,instructor='A. Vale'){
  return {termCode:term,courseCode:code,sectionId:String(id),sectionNumber:number,credits,
    available:8,faculty:[instructor],meetings:[{days,startMin,endMin:startMin+75}]}
}
function student(){
  // 45 earned, 39 GPA credits. 33 A credits and 6 A- credits yield 154.2 points.
  const registrations={
    '0-秋季':['ENG 1300','GE 1000','ECON 1020','MATH 1054'],
    '0-春季':['ENG 1430','ECON 1021','MATH 2415','COMM 1402'],
    '1-秋季':['ACCT 2200','MGS 2150','GE 2023','MKT 2500','MGS 2030']
  }
  const records=Object.fromEntries(Object.values(registrations).flat().map(code=>[code,{
    status:2,confirmed:true,grade:['ECON 1020','ACCT 2200'].includes(code)?'A-':'A',credit:0,
    requirement:'',notes:'fixture-private-note',minutes:0,visits:0
  }]))
  const state={version:1,enrollmentYear:2025,currentTerm:'1-秋季',major:'finance',registrations,
    US:{records,rules:grades.US},China:{records:{},rules:grades.China}}
  const registered=[
    section('ACCT 2210',101,'W01',[1,3],480),
    section('MATH 2416',102,'W01',[1,3],690,4,'TBA'),
    section('FIN 3310',103,'W01',[2,4],570),
    section('ECON 3020',104,'W01',[2,4],660),
    section('MGS 3040',105,'W01',[2,4],750)
  ]
  for(const s of registered)planner.registerSection(state,s)
  const sections=[...registered,section('ACCT 2210',106,'W02',[1,3],600),section('FIN 3311',107,'W03',[5],600)]
  return {state,sections}
}

// Use the real compressed directory format, including program-course mappings.
const name='Master of Science in Financial Technology'
const url='https://vale.example/program/fintech'
function directory(){
  const dict=[],index=v=>dict.push(v)-1
  const fields=[name,'MSc','','September 2029','','','2026-11-01','','','','Bachelor’s degree or equivalent','Programming preferred'].map(index)
  const links=[[index('program'),index(url)]]
  const wku={'CPS 1231':['计算机科学基础','Fundamentals of CS',4],'CPS 2231':['计算机程序设计','Computer Programming',4],
    'MATH 2415':['微积分 I','Calculus I',4],'MATH 2416':['微积分 II','Calculus II',4]}
  const maps=Object.keys(wku).map(code=>[code,'academic preparation','','','published'].map(index))
  const pages={schools:[[1,1,'谷地大学','University of Vale (UOV)','Test','','',1,['vale.example']]],wku,
    's-1':[[[name,'MSc','',0,0]],[]],'p-1-0':[dict,maps,[[fields,links,maps.map((_,i)=>i),[],[]]]]}
  return ({p_parts})=>p_parts.filter(part=>pages[part]).map(part=>({part,bundle:'b'.repeat(64),
    payload:brotliCompressSync(Buffer.from(JSON.stringify(pages[part]))).toString('base64')}))
}
function verify({program}){
  if(program.name!==name||!program.references.some(r=>r.url===url))return {verified:false,sources:[]}
  return {verified:true,asOf:'2026-12-19',required:['A bachelor’s degree is required.','Minimum GPA of 3.2 on a 4.0 scale.'],
    preferred:['Programming experience is preferred.'],curriculum:['Statistical computing'],
    sources:[{title:name,url}]}
}

async function open(t,options={}){
  const {state,sections}=options.student||student()
  const f=await fixture(state,['matins_schedule'])
  t.after(f.close)
  await f.tier('pro')
  const matins=await prepare(f)
  const attachmentId=randomUUID()
  const transcript='Test transcript\nFall 2026\nACCT*2200*W01 3.00 A-\nMGS 2150 4.00 A'
  const pages=options.graduatePages||directory()
  const publicQueries=[],verifyRequests=[]
  const api=connect(f,async (u,opts,uid)=>{
    if(u.pathname==='/rest/v1/gpaway_account_state')assert.equal(opts.method||'GET','GET')
    if(options.busy&&u.pathname.endsWith('/gpaway_analysis_quota')){
      const body=JSON.parse(opts.body)
      matins.charges.push(body)
      return Response.json({status:'busy',remaining:10,limit:10})
    }
    if(u.pathname==='/rest/v1/gpaway_subscriptions'){
      assert.equal(u.searchParams.get('user_id'),'eq.'+uid)
      return Response.json((await f.db.query('select tier from gpaway_subscriptions where user_id=$1 and expires_at>now()',[uid])).rows)
    }
    if(u.pathname==='/rest/v1/gpaway_ai_attachments'){
      assert.equal(u.searchParams.get('user_id'),'eq.'+uid)
      if(u.searchParams.get('id')!=='in.('+attachmentId+')')return Response.json([])
      return Response.json([{id:attachmentId,user_id:uid,session_id:matins.session,storage_path:uid+'/'+attachmentId,
        file_name:'fixture-grades.pdf',mime_type:'application/pdf',kind:'file',file_size:1024,parse_status:'ready',extracted_text:transcript}])
    }
    if(u.pathname==='/rest/v1/rpc/gpaway_graduate_pages'){
      const body=JSON.parse(opts.body)
      publicQueries.push(body)
      const rows=await pages(body)
      return rows instanceof Response?rows:Response.json(rows)
    }
    return matins.rest(u,opts,uid)
  })
  t.after(api.restore)
  t.mock.method(catalog,'searchCatalog',async query=>{
    publicQueries.push(query)
    const {term,subject,courseNumber}=query
    return {totalPages:1,stale:false,sections:sections.filter(s=>s.termCode===term&&s.courseCode.startsWith(subject+' ')&&
      (!courseNumber||s.courseCode===subject+' '+courseNumber))}
  })
  t.mock.method(catalog,'getRequisites',async query=>{
    publicQueries.push(query)
    const exact=sections.find(s=>s.termCode===query.term&&s.courseCode===query.course&&
      s.sectionNumber===query.sectionNumber&&(!query.sectionId||query.sectionId===s.sectionId))
    if(query.sectionNumber&&!exact)return null
    const target=exact?{...query,sectionId:exact.sectionId}:query
    const required=/^FIN 331[01]$/.test(query.course)?['ACCT*2200']:[]
    if(exact?.courseCode==='FIN 3311')required.push('FIN*3310')
    return facts(target,required)
  })
  t.mock.method(require('../../api/_lib/matins-official-evidence'),'verify',async input=>{
    verifyRequests.push(input)
    return (options.verify||verify)(input)
  })
  const provider=t.mock.method(require('../../api/_lib/ai-provider'),'invokeChatModel',options.writer|| (async()=>assert.fail('Unexpected model request')))
  // The orchestrator captures the provider on import. Each simulated account
  // must see its own mock, including the no-provider assertion.
  delete require.cache[require.resolve('../../api/_lib/ai-orchestrator')]
  const account=require('../../api/account-status')
  async function stream(question,lang,params={}){
    const r=await api.request(account,{query:{action:'analysis'},body:{...params,stream:true,question,lang,sessionId:matins.session}})
    if(!options.writer)assert.equal(provider.mock.callCount(),0,question)
    assert.equal(r.code,200,question)
    return r.body.trim().split('\n\n')
  }
  async function ask(question,lang='en',extras={}){
    const before=matins.charges.length
    const {transcript:attach,...params}=extras
    if(attach)params.attachmentIds=[attachmentId]
    const events=await stream(question,lang,params)
    assert.match(events.at(-1),/^event: done/,question)
    const data=events.map(event=>JSON.parse(event.split('\ndata: ')[1]))
    const done=data.at(-1)
    assert.equal(done.sessionId,matins.session)
    assert.ok(done.messageId)
    assert.ok(!done.aborted&&!done.degraded&&!done.provider)
    assert.deepEqual(data.filter(d=>d.card).map(d=>d.card),done.cards)
    assert.deepEqual(matins.charges.slice(before).map(c=>c.p_action),['reserve','cancel'])
    const saved=await f.db.query('select state,revision from gpaway_account_state where user_id=$1',[f.uid])
    assert.deepEqual(saved.rows,[{state,revision:1}])
    if(attach){
      if(done.cards.some(c=>c.reviewOnly)){
        const savedPreview=await f.db.query('select cards from gpaway_ai_messages where id=$1',[done.messageId])
        assert.deepEqual(savedPreview.rows[0].cards,[])
      }
      const savedChat=await f.db.query('select content from gpaway_ai_messages where session_id=$1',[matins.session])
      assert.doesNotMatch(JSON.stringify(savedChat.rows),/Test transcript|fixture-grades\.pdf|ACCT\*2200\*W01 3\.00/)
    }
    return {...done,text:data.map(d=>d.text).join('')}
  }
  return {ask,stream,state,attachmentId,charges:matins.charges,publicQueries,verifyRequests}
}

module.exports={open}
