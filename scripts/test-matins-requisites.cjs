'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const prompt=require('../api/_lib/matins-requisites')
const kw=require('../api/_lib/keanwise-catalog')
const {facts,item}=require('./support/test-kw-requisites.cjs')
const lookup=code=>['FIN 3310','MATH 2400','CPS 1032'].includes(code)?{code,pre:'OLD 0000'}:null

test('a direct question and its follow-up use the course, then the actual class overrides',async t=>{
  const calls=[]
  t.mock.method(kw,'getRequisites',async q=>{
    calls.push(q)
    return q.sectionNumber?facts({...q,sectionId:'23'},[],{overridesCourse:true}):
      facts(q,['ACCT*2200','ECON*1020 or ECON*1021',item('CPS*1032','either')])
  })
  const q='FIN 3310 的先修和同修是什么？'
  const standard=await prompt.answer(q,[],'2027SPW','zh',lookup)
  assert.match(standard.reply,/KeanWISE.*FIN 3310.*课程通用/)
  assert.match(standard.reply,/ECON 1020 或 ECON 1021/)
  assert.match(standard.reply,/可先修或同修.*CPS 1032/)
  assert.doesNotMatch(standard.reply,/OLD 0000/)
  const history=[{role:'user',content:q},{role:'assistant',content:'MATH 2400'}]
  const w02=await prompt.answer('那 W02 呢？',history,'2027SPW','zh',lookup)
  assert.match(w02.reply,/W02.*2027SPW/)
  assert.match(w02.reply,/单独设置/)
  assert.match(w02.reply,/未列出/)
  assert.doesNotMatch(w02.reply,/ECON|ACCT|CPS|无先修/)
  assert.deepEqual(calls,[{course:'FIN 3310'},{course:'FIN 3310',term:'2027SPW',sectionNumber:'W02'}])
})
test('explicit terms outrank the open tab, failures are not exemptions, and unrelated prompts stay out',async t=>{
  const calls=[]
  t.mock.method(kw,'getRequisites',async q=>{
    calls.push(q)
    if(q.sectionNumber==='W06')throw Error('upstream offline')
    return facts({...q,sectionId:'123',term:'2027SP'},['MATH*1044'])
  })
  for(const q of ['帮我排 MATH 2400 并核对先修','我能选 MATH 2400 吗，满足先修吗？','What are the prerequisites for a graduate major?',
    '这两门 MATH 2400、FIN 3310 的先修一样吗？','DOES 2345 的先修课是什么？','查一下成绩','那 W02 呢？']){
    assert.equal(await prompt.answer(q,[],'2027SPW','zh',lookup),null,q)
  }
  const unclear=await prompt.answer('MATH 2400 W05 的先修是什么？',[],'','zh',lookup)
  assert.match(unclear.reply,/哪个学期/)
  assert.equal(calls.length,0)
  const wrong=await prompt.answer('2027SPW MATH*2400*W05 先修課？',[],'2026FAW','zh-Hant',lookup)
  assert.match(wrong.reply,/無法核實/)
  assert.doesNotMatch(wrong.reply,/1044|未列出/)
  const lost=await prompt.answer('MATH*2400*W06 prerequisites in Spring 2027?',[],'2026FAW','en',lookup)
  assert.match(lost.reply,/cannot verify/)
  assert.deepEqual(calls.map(c=>c.term),['2027SPW','2027SPW'])
})

test('an authenticated Matins turn reads only public codes, without a model or student transcript',async t=>{
  const {fixture}=require('./support/test-db.cjs')
  const {prepare}=require('./support/test-matins.cjs')
  const {connect}=require('./support/test-routes.cjs')
  const f=await fixture({currentTerm:'0-秋季',enrollmentYear:2026,US:{records:{}},China:{records:{}}},['matins_schedule'])
  t.after(f.close)
  const mat=await prepare(f)
  const api=connect(f,mat.rest)
  t.after(api.restore)
  const calls=[]
  t.mock.method(kw,'getRequisites',async q=>{
    calls.push(q)
    return q.sectionNumber?facts({...q,sectionId:'10'},['MATH*1044 or MATH*1054']):facts(q,['ACCT*2200'])
  })
  t.mock.method(require('../api/_lib/ai-provider'),'invokeChatModel',async()=>assert.fail('No AI needed for the public detail'))
  const account=require('../api/account-status')
  async function turn(question){
    const r=await api.request(account,{query:{action:'analysis'},body:{stream:true,question,lang:'zh',
      browsingTerm:'2027SPW',sessionId:mat.session}})
    assert.equal(r.code,200)
    assert.match(r.body,/event: done/)
    return r.body.trim().split('\n\n').map(x=>JSON.parse(x.split('\ndata: ')[1]).text||'').join('')
  }
  assert.match(await turn('FIN 3310 有哪些先修课？'),/ACCT 2200/)
  assert.match(await turn('那 W02 呢？'),/MATH 1044 或 MATH 1054/)
  assert.deepEqual(calls,[{course:'FIN 3310'},{course:'FIN 3310',term:'2027SPW',sectionNumber:'W02'}])
  assert.deepEqual(mat.charges.map(c=>c.p_action),['reserve','cancel','reserve','cancel'])
})

test('another section can follow the first one, with no carryover across an unrelated question',async t=>{
  const q='2027SPW CPS 1032 需要先修哪门课？'
  const past=[q,'那 W02 呢？','W03?'].map(content=>({role:'user',content}))
  const reads=[]
  t.mock.method(kw,'getRequisites',async query=>{
    reads.push(query)
    return facts(query,['MATH*1000, MATH*1010, MATH*1016 or MATH*1030','ENG*1030 or equivalent'])
  })
  const r=await prompt.answer('课程级要求',past,'2026FAW','zh',lookup)
  assert.match(r.reply,/MATH 1000 或 MATH 1010 或 MATH 1016 或 MATH 1030/)
  assert.match(r.reply,/ENG\*1030 or equivalent/)
  assert.deepEqual(prompt.request('那 W05 呢',past),{term:'2027SPW',course:'CPS 1032',sectionNumber:'W05'})
  assert.equal(prompt.request('那 W05 呢',[...past,{role:'user',content:'帮我看看成绩'}]),null)
  for(const ask of ['我应该先修哪门，还是直接上 CPS 1032？','建議先修讀 CPS 1032 嗎？','Should I take CPS 1032 as a prerequisite?']){
    assert.equal(await prompt.answer(ask,[],'2027SPW','zh',lookup),null)
  }
  assert.deepEqual(reads,[{course:'CPS 1032'}])
})

test('Matins keeps KeanWISE asterisks in replies, saved threads, tables and emphasized links',()=>{
  const fs=require('node:fs'),vm=require('node:vm')
  const src=fs.readFileSync(require.resolve('../assets/ai-workspace.js'),'utf8')
  const section=(a,b)=>src.slice(src.indexOf('  function '+a+'('),src.indexOf('  function '+b+'('))
  const render=vm.runInNewContext([section('esc','isEn'),section('renderInline','renderRing'),'renderMarkdown'].join('\n'),{URL})
  assert.equal(render('这个班 ACCT*2210*W13 需要先修 ACCT 2200。'),'<p>这个班 ACCT*2210*W13 需要先修 ACCT&nbsp;2200。</p>')
  assert.equal(render('**FIN*3310*W02** · *CPS*1032*'),'<p><strong>FIN*3310*W02</strong> · <em>CPS*1032</em></p>')
  assert.equal(render('ENG*1030 or equivalent and MATH*1000'),'<p>ENG*1030 or equivalent and MATH*1000</p>')
  assert.equal(render('请看 `ACCT*2200*01` 与 math*2400*W05'),'<p>请看 <code>ACCT*2200*01</code> 与 math*2400*W05</p>')
  const txt=render('| **课程** | 先修 |\n| --- | --- |\n| FIN*3310*W02 | ECON*1020 or ECON*1021 |')
  assert.match(txt,/<td>FIN\*3310\*W02<\/td><td>ECON\*1020 or ECON\*1021<\/td>/)
  const linked=render('[**FIN*3310*W02**](https://gpaway.cn/?course=FIN*3310*W02&ui=zh)')
  assert.match(linked,/href="https:\/\/gpaway.cn\/\?course=FIN\*3310\*W02&amp;ui=zh"/)
  assert.match(linked,/<strong>FIN\*3310\*W02<\/strong>/)
  assert.equal(render('<CPS*1032> 和 *普通强调* &#42;'),'<p>&lt;CPS*1032&gt; 和 <em>普通强调</em> &amp;#42;</p>')
})
