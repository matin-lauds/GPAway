'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const kw=require('../api/_lib/keanwise-catalog')
const {createReader}=require('../api/_lib/keanwise-details')
const {readItems,canonicalCourse,classify,labels}=require('../api/_lib/keanwise-requisites')
const {facts,item}=require('./support/test-kw-requisites.cjs')

const course='FIN 3310',term='2027SPW',sectionId='32345',sectionNumber='W02'
const selected={course,term,sectionId,sectionNumber}
const prior='- Must be completed prior to taking this course.'
const either='- Must be taken either prior to or at the same time as this course.'
const line=(text,note=prior,id='3')=>({DisplayText:text,DisplayTextExtension:note,RequisiteId:id,
  IsRequired:true,ReferencesInvalidCourseOrSection:false})
const section={Id:sectionId,Number:sectionNumber,CourseName:'FIN*3310',TermId:term,Requisites:[],
  RequisiteItems:[line('ACCT*2200'),line('MATH*1044 or MATH*2400')],OverridesCourseRequisites:true}
const general={SubjectCode:'FIN',Number:'3310',CourseTitleDisplay:'FIN*3310',CourseRequisites:[line('ACCT*2200')]}
function reader(overrides={}) {
  return createReader({normalizeQuery:kw.normalizeQuery,ttl:180000,maxInFlight:12,
    postCatalog:async()=>({CourseFullModels:[general]}),postSection:async()=>section,
    searchCatalog:async()=>{throw Error('unexpected lookup')},...overrides})
}
test('course and section detail cannot exchange rules, including a deliberately empty override',async()=>{
  const log=[]
  const r=reader({
    postSection:async body=>{
      log.push(body)
      return body.sectionId===sectionId?section:{...section,Id:body.sectionId,Number:'W03',RequisiteItems:[]}
    },
    postCatalog:async body=>{log.push(body);return {CourseFullModels:[general]}}
  })
  const [a,b,c,d]=await Promise.all([
    r.getRequisites(selected),r.getRequisites({...selected,course:'FIN*3310'}),
    r.getRequisites({course,campus:'w'}),r.getRequisites({course,campus:'u'})
  ])
  assert.deepEqual(a,b);assert.deepEqual(c,d)
  assert.equal(log.length,2)
  assert.equal(log.find(row=>row.searchResultsView).keyword,'FIN*3310')
  assert.deepEqual(log.find(row=>row.sectionId),{sectionId,studentId:null})
  assert.equal(c.scope,'course')
  assert.equal(c.items.length,1)
  assert.equal(a.scope,'section')
  assert.equal(a.overridesCourse,true)
  assert.equal(a.items.length,2)
  assert.deepEqual(classify(a).alternatives,[{kind:'prerequisite',codes:['MATH 1044','MATH 2400']}])
  const no=await r.getRequisites({...selected,sectionId:'10003',sectionNumber:'W03'})
  assert.equal(no.status,'none')
  assert.equal(no.overridesCourse,true)
  assert.deepEqual(no.items,[])
  assert.equal((await r.getRequisites({course})).items.length,1)
})
test('saved extension section resolves only an exact, complete and fresh match',async()=>{
  const found={courseCode:course,termCode:term,sectionNumber,sectionId}
  let response,detailReads=0
  const r=reader({
    searchCatalog:async q=>{
      assert.equal(q.subject,'FIN')
      assert.equal(q.keyword,'FIN*3310')
      assert.equal(q.term,term)
      return response
    },postSection:async()=>{detailReads++;return section}
  })
  for(response of [{sections:[]},{sections:[found],stale:true},{sections:[found],totalPages:2},
    {sections:[found,{...found,sectionId:'12345'}]},{sections:[{...found,termCode:'2027SP'}]},
    {sections:[{...found,sectionNumber:'W07'}]}]){
    assert.equal((await r.getRequisites({course,term,sectionNumber})).status,'unavailable')
  }
  assert.equal(detailReads,0)
  response={sections:[found],totalPages:1,stale:false}
  const info=await r.getRequisites({course,term,sectionNumber})
  assert.equal(info.sectionId,sectionId)
  assert.equal(info.status,'listed')
  assert.equal(detailReads,1)
})
test('wrong campus, course, ID, or class number never leaks a requirement, even in a cached response',async()=>{
  const reader1=reader()
  await reader1.getRequisites(selected)
  for (const change of [{sectionNumber:'W99'},{course:'FIN 3311'},{term:'2027SP'},{sectionId:'123'}]) {
    const f=await reader1.getRequisites({...selected,...change})
    assert.equal(f.status,'unavailable')
    assert.equal(classify(f).verified,false)
    assert.deepEqual(f.items,[])
  }
  for(const q of [{course,term},{course,sectionId},{course,term,sectionId:'synthetic'},
    {course,term,sectionNumber,campus:'u'},{course,term:'tomorrow',sectionId},
    {course,term,sectionId:['33']},{course,campus:'other'},{course:'a name'},{}]){
    await assert.rejects(reader1.getRequisites(q),{status:400})
  }
  assert.equal(canonicalCourse(' math*2400 '),'MATH 2400')
  assert.equal(canonicalCourse('math*2400*W01'),'')
})
test('opaque IDs, unavailable pages, stale facts, conflicting or incomplete records cannot imply a waiver',async()=>{
  for(const raw of [{},{CourseRequisites:null},{CourseRequisites:[{}]},
    {CourseRequisites:[],Requisites:[{RequirementCode:'3091'}]},
    {CourseRequisites:[line('A'.repeat(2500))]}]) assert.equal(readItems(raw,'course'),null)
  const missing=reader({postCatalog:async()=>({CourseFullModels:[{...general,Number:'3311'}]})})
  const conflict=reader({postCatalog:async()=>({CourseFullModels:[general,{...general,CourseRequisites:[]}]})})
  for(const r of [missing,conflict])assert.equal((await r.getRequisites({course})).status,'unavailable')
  assert.equal(labels(facts(course,[],{stale:true})).requisiteStatus,'unavailable')
  assert.equal(labels(facts(course)).requisiteStatus,'none')
  const lines=[line('CPS*1234',either),line('MATH*0901 or equivalent'),line('ENG*1030 with a C or higher')]
  const items=readItems({RequisiteItems:lines},'section')
  assert.equal(items[0].kind,'either')
  const raw=facts(selected,[...items,item('CHEM*1000','prerequisite',{required:false}),item('BIO*1200','prerequisite',{invalid:true})])
  const result=classify(raw)
  assert.deepEqual(result.either,['CPS 1234'])
  assert.equal(result.review.length,4)
  assert.deepEqual(result.prior,[])
  assert.match(labels(raw).prereq,/or equivalent/)
})
test('batch queries include only public subject names, follow pagination and return only requested rows',async()=>{
  const r=reader({postCatalog:async body=>{
    assert.deepEqual(body.subjects,['ACCT','FIN'])
    assert.equal(body.keyword,null)
    assert.deepEqual(body.terms,[])
    return {TotalPages:2,CurrentPageIndex:body.pageNumber,CourseFullModels:body.pageNumber===1?[general]:[
      {SubjectCode:'ACCT',Number:'2210',CourseRequisites:[line('ACCT*2200')]},
      {SubjectCode:'FIN',Number:'3311',CourseRequisites:[line('FIN*3310')]}
    ]}
  }})
  const rows=await r.requisitesFor([course,course,'acct*2210','',{},'invalid'])
  assert.deepEqual([...rows.keys()],[course,'ACCT 2210'])
  const failed=reader({postCatalog:async()=>{throw Error('directory unavailable')}})
  assert.equal((await failed.requisitesFor([course])).size,0)
})
test('public route uses the guest details view and returns no unrelated upstream fields',async t=>{
  kw.resetRuntimeForTest()
  t.after(kw.resetRuntimeForTest)
  let calls=0
  t.mock.method(global,'fetch',async(url,opts)=>{
    assert.equal(new URL(url).origin,'https://kean-ss.colleague.elluciancloud.com')
    assert.equal(opts.redirect,'error')
    if(opts.method==='GET')return new Response('<input name="__RequestVerificationToken" value="public-guest">')
    assert.equal(new URL(url).pathname,'/Student/Courses/SectionDetails')
    assert.deepEqual(JSON.parse(opts.body),{sectionId,studentId:null})
    assert.equal(opts.headers.Authorization,undefined)
    calls++
    return Response.json({...section,InstructorItems:['not part of this view'],BooksCostRequired:'not part of this view'})
  })
  const req={method:'GET',headers:{host:'gpaway.cn'},query:{...selected,mode:'requisites',studentId:'ignored'}}
  const headers={}
  const res={status(n){this.code=n;return this},setHeader(k,v){headers[k]=v},json(v){this.body=v;return v}}
  await kw.handle(req,res)
  assert.equal(res.code,200)
  assert.equal(res.body.items.length,2)
  assert.equal(calls,1)
  assert.doesNotMatch(JSON.stringify(res.body),/not part of this view|studentId|InstructorItems/)
  assert.match(headers['Cache-Control'],/public, max-age=0, s-maxage=\d{1,2}, must-revalidate/)
  assert.doesNotMatch(headers['Cache-Control'],/stale-while-revalidate/)
})

test('plain comma lists with a final or are single choices, while equivalent and mixed conditions stay intact',()=>{
  const list='MATH*1000, MATH*1010, MATH*1016 or MATH*1030'
  const result=classify(facts('CPS 1032',[list,'ENG*1030 or equivalent']))
  assert.deepEqual(result.alternatives,[{kind:'prerequisite',codes:['MATH 1000','MATH 1010','MATH 1016','MATH 1030']}])
  assert.deepEqual(result.prior,[])
  assert.equal(result.review.length,1)
  assert.match(result.review[0],/ENG\*1030 or equivalent/)
  const oxford=classify(facts('CPS 1032',[list.replace(' or',', or')]))
  assert.deepEqual(oxford.alternatives,result.alternatives)
  for(const text of ['MATH*1000, MATH*1010','ACCT*2200 or ACCT*2210, MATH*1000 or MATH*1010',
    'ACCT*2200 or MATH*1000, MATH*1010','ACCT*2200 and MATH*1000 or MATH*1010',
    'MATH*1000,, MATH*1010 or MATH*1016','MATH*1000, MATH*1010 or instructor consent']){
    const parsed=classify(facts('CPS 1032',[text]))
    assert.equal(parsed.review.length,1,text)
    assert.deepEqual(parsed.alternatives,[],text)
  }
})
