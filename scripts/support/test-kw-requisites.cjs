'use strict'

// Synthetic catalog responses only. Pass an exact section query or a
// course code. No seats, academic records or external calls are needed.
function item(text,kind='prerequisite',overrides={}){
  const note={
    prerequisite:'Must be completed prior to taking this course.',
    corequisite:'Must be taken at the same time as this course.',
    either:'Must be completed prior to or at the same time as this course.'
  }[kind]||''
  return {kind,text,note,required:true,invalid:false,...overrides}
}
function facts(query,items=[],overrides={}){
  const {course,term='',sectionId='',sectionNumber=''}=typeof query==='string'?{course:query}:query
  return {
    ok:true,source:'KeanWISE',scope:sectionId?'section':'course',courseCode:course,
    termCode:term,sectionId,sectionNumber,stale:false,cachedAt:'2026-12-31T00:00:00.000Z',
    status:items.length?'listed':'none',items:items.map(i=>typeof i==='string'?item(i):i),...overrides
  }
}
// Omitted courses explicitly have no requirements. Set a course to null to
// simulate a missing response, or change its array between preview and apply.
function courseResolver(rules={}){
  return async codes=>new Map(codes.filter(c=>rules[c]!==null).map(c=>[c,facts(c,rules[c])]))
}
module.exports={item,facts,courseResolver}
