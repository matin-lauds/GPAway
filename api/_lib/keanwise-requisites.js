'use strict'

// Only the public KeanWISE detail views carry the display terms. RequisiteId
// and RequirementCode are opaque keys, not course numbers.
const separator = /^([A-Z]{2,10})[ *-]?(\d{3,4}[A-Z]?)$/
function canonicalCourse(value) {
  if (typeof value !== 'string' || value.length > 36) return ''
  const match = separator.exec(value.trim().toUpperCase())
  return match ? match[1]+' '+match[2] : ''
}

const orders = new Map([
  ['Previous','prerequisite'],['Concurrent','corequisite'],['PreviousOrConcurrent','either']
])
function noteKind(note) {
  if (/^Must be completed prior to taking this course\.?$/i.test(note)) return 'prerequisite'
  if (/^Must be taken (?:at the same time as|concurrently with) this course\.?$/i.test(note)) return 'corequisite'
  if (/^Must be (?:taken either|completed) prior to or at the same time as this course\.?$/i.test(note)) return 'either'
  return 'other'
}
function clean(value, limit) {
  if (typeof value !== 'string' || value.length>limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) return ''
  return value.trim().replace(/\s+/g,' ')
}

function readItems(row, scope) {
  const list = scope==='section' ? row?.RequisiteItems : row?.CourseRequisites
  const raw = Array.isArray(row?.Requisites) ? row.Requisites : []
  if (!Array.isArray(list) || list.length>64 || raw.length>list.length) return null
  const items=[]
  for (const item of list) {
    const text = clean(item?.DisplayText,2400)
    const note = clean(item?.DisplayTextExtension,600).replace(/^[-–—]\s*/,'')
    // Losing even a trailing "or equivalent" could make a condition stricter.
    if (!text || (item.DisplayTextExtension!=null && !note && String(item.DisplayTextExtension).trim())) return null
    const key = item.RequisiteId
    const detail = key!=null && raw.find(r=>r?.RequirementCode!=null && String(r.RequirementCode)===String(key))
    const kindFromOrder = orders.get(detail?.CompletionOrder)
    const kindFromNote = noteKind(note)
    const mismatch = Boolean(kindFromOrder && kindFromNote!=='other' && kindFromNote!==kindFromOrder)
    const required = typeof item.IsRequired==='boolean' ? item.IsRequired : null
    const invalid = item.ReferencesInvalidCourseOrSection===true || mismatch ||
      (typeof detail?.IsRequired==='boolean' && detail.IsRequired!==required)
    items.push({kind:mismatch?'other':kindFromOrder||kindFromNote, text, note, required, invalid})
  }
  return items
}

function known(facts) {
  return facts?.source==='KeanWISE' && facts.ok===true && !facts.stale &&
    ['section','course'].includes(facts.scope) && !!facts.courseCode && canonicalCourse(facts.courseCode)===facts.courseCode &&
    Array.isArray(facts.items) && facts.status===(facts.items.length?'listed':'none')
}
const phrase = item => [item.text,item.note].filter(Boolean).join(' — ')

// KeanWISE uses both "A or B or C" and "A, B or C". Accept only a
// complete list of course codes, with an explicit final "or". A bare
// comma, mixed groups, grades and equivalencies need the original text.
function courseChoices(text) {
  if (typeof text!=='string') return null
  let parts=text.split(/\s+or\s+/i)
  if (text.includes(',')) {
    if (parts.length!==2 || parts[1].includes(',')) return null
    parts=[...parts[0].replace(/,$/,'').split(','),parts[1]]
  }
  const codes=parts.map(canonicalCourse)
  return codes.every(Boolean) ? codes : null
}

// Treat each returned line as a separate rule. Only an exact course or
// homogeneous "A or B" group is machine-checkable. Keep minimum grades,
// equivalency, consent, placement and other prose intact for human review.
function classify(facts) {
  const out={prior:[],concurrent:[],either:[],alternatives:[],review:[],verified:known(facts)}
  if (!out.verified) return out
  for (const item of facts.items) {
    const group = item.kind==='prerequisite'?out.prior:item.kind==='corequisite'?out.concurrent:item.kind==='either'?out.either:null
    const codes=courseChoices(item.text)
    if (!group || item.invalid || item.required!==true || !codes ||
        (item.note && noteKind(item.note)!==item.kind)) {
      out.review.push(phrase(item))
    } else if (codes.length===1) {
      if (!group.includes(codes[0])) group.push(codes[0])
    } else out.alternatives.push({kind:item.kind,codes:[...new Set(codes)]})
  }
  return out
}

// Keep the descriptive notes, especially "previous OR concurrent". The
// strings here are display values and must never be parsed as eligibility.
function labels(facts) {
  if (!known(facts)) return {prereq:null,coreq:null,requisiteStatus:'unavailable'}
  const format = list=>list.map(item=>phrase(item)).join(' / ')||null
  return {
    prereq:format(facts.items.filter(i=>i.kind!=='corequisite')),
    coreq:format(facts.items.filter(i=>i.kind==='corequisite')),
    requisiteStatus:facts.status
  }
}

module.exports={canonicalCourse,readItems,courseChoices,classify,labels}
