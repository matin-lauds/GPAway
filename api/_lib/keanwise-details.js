'use strict'

const {canonicalCourse,readItems}=require('./keanwise-requisites')

// Local to one server instance. Course rules and section overrides never
// share keys. Only the public requirement text survives the read.
function createReader({postCatalog,postSection,searchCatalog,normalizeQuery,ttl,maxInFlight}) {
  const cache=new Map(),pending=new Map()
  function reset(){cache.clear();pending.clear()}
  function remember(key,facts) {
    if (facts.status==='unavailable') return
    cache.delete(key)
    cache.set(key,{facts,until:Date.now()+ttl})
    while (cache.size>1600) cache.delete(cache.keys().next().value)
  }
  function read(key) {
    const entry=cache.get(key)
    if (!entry) return
    if (entry.until>Date.now()) return entry.facts
    cache.delete(key)
  }
  function once(key,load) {
    if (pending.has(key)) return pending.get(key)
    if (pending.size>=maxInFlight) throw Object.assign(new Error('KEANWISE_BUSY'),{status:429,retryAfterSeconds:5})
    const task=load().finally(()=>pending.delete(key))
    pending.set(key,task)
    return task
  }
  function makeFacts(query,row) {
    const {courseCode,termCode='',sectionNumber='',sectionId=''}=query
    const scope=termCode?'section':'course'
    const items=readItems(row,scope)
    return {ok:true,source:'KeanWISE',scope,courseCode,termCode,sectionNumber,sectionId,
      overridesCourse:scope==='section' && row?.OverridesCourseRequisites===true,
      status:items==null?'unavailable':items.length?'listed':'none',items:items||[],
      stale:false,cachedAt:new Date().toISOString()}
  }
  function parse(query) {
    const courseCode=canonicalCourse(query?.course)
    const fail=()=>{throw Object.assign(new Error('KEANWISE_INVALID_DETAIL'),{status:400})}
    for (const key of ['term','campus','sectionNumber','sectionId']) {
      if (query?.[key]!=null && typeof query[key]!=='string') fail()
    }
    const campus=query?.campus||''
    if (!courseCode || !['','w','u'].includes(campus)) fail()
    // CatalogListing is the common catalog. A section, in contrast, is
    // meaningful only within its exact academic term and campus.
    const termCode=normalizeQuery({term:query.term}).term
    const sectionNumber=(query.sectionNumber||'').trim().toUpperCase()
    const sectionId=(query.sectionId||'').trim()
    if (Boolean(sectionNumber||sectionId)!==Boolean(termCode) ||
        (sectionNumber && !/^[A-Z0-9][A-Z0-9-]{0,15}$/.test(sectionNumber)) ||
        (sectionId && !/^\d{1,16}$/.test(sectionId)) ||
        (termCode && campus && /WZ?$/.test(termCode)!==(campus==='w'))) fail()
    return {courseCode,termCode,sectionNumber,sectionId}
  }

  async function sectionFacts(query,opts) {
    const {termCode,courseCode,sectionNumber}=query
    let {sectionId}=query
    if (!sectionId) {
      // Hand-entered, saved and extension sections can have synthetic IDs.
      // Do not substitute another section on a keyword or campus match.
      const [subject,courseNumber]=courseCode.split(' ')
      const result=await searchCatalog({term:termCode,subject,courseNumber,sectionNumber,
        keyword:courseCode.replace(' ','*'),pageSize:100},opts)
      const rows=result.sections.filter(s=>s.courseCode===courseCode && s.sectionNumber===sectionNumber && s.termCode===termCode)
      if (result.stale || result.totalPages>1 || rows.length!==1 || !/^\d{1,16}$/.test(rows[0].sectionId)) return makeFacts(query)
      sectionId=rows[0].sectionId
    }
    const key=['section',termCode,courseCode,sectionId].join('|')
    const facts=read(key)||await once(key,async()=>{
      const row=await postSection({sectionId,studentId:null},opts.fetchImpl)
      const number=String(row?.Number||'').trim().toUpperCase()
      if (String(row?.Id)!==sectionId || row?.TermId!==termCode ||
          canonicalCourse(row?.CourseName)!==courseCode || !/^[A-Z0-9][A-Z0-9-]{0,15}$/.test(number)) return makeFacts({...query,sectionNumber:''})
      const result=makeFacts({termCode,courseCode,sectionId,sectionNumber:number},row)
      remember(key,result)
      return result
    })
    return sectionNumber && facts.sectionNumber!==sectionNumber ? makeFacts(query) : facts
  }

  // Read the catalog's formatted requirements (not the search row's opaque
  // IDs). Term-free queries intentionally never consume section overrides.
  async function courses(codes,opts) {
    const singles=codes.length===1
    const subjects=[...new Set(codes.map(code=>code.split(' ')[0]))].sort()
    const key=singles?'course|'+codes[0]:'subjects|'+subjects.join(',')
    return once(key,async()=>{
      const rules=new Map()
      const started=Date.now()
      let pages=1
      for (let page=1;page<=pages && page<=12;page++) {
        if (page>1 && Date.now()-started>8500) break
        const result=await postCatalog({
          keyword:singles?codes[0].replace(' ','*'):null,terms:[],subjects:singles?[]:subjects,
          academicLevels:['UG'],faculty:[],locations:[],openSections:null,pageNumber:page,
          quantityPerPage:100,sortOn:'None',sortDirection:'Ascending',searchResultsView:'CatalogListing'
        },opts.fetchImpl)
        if (!Array.isArray(result?.CourseFullModels) ||
            (result.CurrentPageIndex!=null && Number(result.CurrentPageIndex)!==page)) throw new Error('KEANWISE_INVALID_COURSES')
        pages=Number(result.TotalPages)||1
        for (const row of result.CourseFullModels) {
          const code=canonicalCourse(String(row?.SubjectCode||'')+' '+String(row?.Number||''))
          if (!code || !subjects.includes(code.split(' ')[0]) || (singles && codes[0]!==code)) continue
          if (row.CourseTitleDisplay && canonicalCourse(row.CourseTitleDisplay)!==code) continue
          const facts=makeFacts({courseCode:code},row)
          const prev=rules.get(code)
          // Conflicting catalog records require a section lookup.
          const conflict=prev && (prev.status!==facts.status || JSON.stringify(prev.items)!==JSON.stringify(facts.items))
          rules.set(code,conflict?makeFacts({courseCode:code}):facts)
        }
        if (!result.CourseFullModels.length) break
      }
      // No negative cache. An upstream delay or an unlisted course never
      // becomes an assertion that a prerequisite is absent.
      for (const [code,facts] of rules) remember('course|'+code,facts)
      return rules
    })
  }
  async function getRequisites(raw,opts={}) {
    const query=parse(raw)
    if (query.termCode) return sectionFacts(query,opts)
    const code=query.courseCode
    return read('course|'+code) || (await courses([code],opts)).get(code) || makeFacts(query)
  }
  async function requisitesFor(input,opts={}) {
    // Send public course keys or subjects only. Never send student identifiers,
    // grades, chat messages, plans, credentials or enrollment status.
    const codes=[...new Set(input.map(canonicalCourse).filter(Boolean))].slice(0,80)
    const result=new Map(),missing=[]
    for (const code of codes) {
      const hit=read('course|'+code)
      if (hit) result.set(code,hit)
      else missing.push(code)
    }
    if (!missing.length) return result
    try {
      const rows=await courses(missing,opts)
      for (const code of missing) {
        const facts=rows.get(code)
        if (facts && facts.status!=='unavailable') result.set(code,facts)
      }
    } catch {
      // Scheduling will flag every missing entry for review.
    }
    return result
  }
  return {getRequisites,requisitesFor,reset}
}

module.exports={createReader}
