/* A transcript preview is untrusted input. Resolve course identities against
 * the current account and prepare a complete copy before a single save. */
;(function (factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else window.GPAwayTranscript = api
})(function () {
  'use strict'
  const grade = /^(?:[A-D][+-]?|F|P|NP|W|I|100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)$/
  const validCode = /^[A-Z]{2,7} \d{4}[A-Z]?$/

  function prepare(data, input, tools) {
    const {retakes, planner, lookup, record} = tools
    if (!Array.isArray(input) || input.length>24 || !input.length) throw Error('rows')
    const used = new Set()
    const rows = input.map(({code,grade:mark,term})=>{
      if (!validCode.test(code) || typeof mark!=='string' || !grade.test(mark)) throw Error('row')
      const hit = lookup(code,used)
      const explicit = typeof term==='string' && /^20\d{2}(?:SP|WI|FA|SU)W$/.test(term)
      const key = explicit ? planner.mapToGpawayTermKey(term,'',data.enrollmentYear) : ''
      const row = {code,mark,term:key || '',sourceTerm:explicit?term:'',existing:'',reason:''}
      if (!hit || !['US','China'].includes(hit.system) || !hit.id) return {...row,reason:'unknown'}
      const {system,id} = hit
      if(system==='China') used.add(id)
      const saved=record(data,system,id)
      const registered=system==='US' ? retakes.terms.filter(k=>data.registrations?.[k]?.includes(id)) : []
      const attempts=retakes.history(saved)
      const terms=new Set([...registered,...attempts.map(a=>a.term)].filter(Boolean))
      if(!explicit && !attempts.length) row.term=registered[0] || saved.syncTerm || ''
      Object.assign(row,{id,system,name:hit.name,credits:hit.credits,locked:terms.size>0 || !!saved.syncTerm})
      if(explicit && !key && Number.isInteger(data.enrollmentYear)) row.reason='outside'
      else if(attempts.length && (!key || !terms.has(key))) row.reason='retake'
      else if(registered.length && !registered.includes(row.term)) row.reason='registered'
      else if(saved.syncTerm && row.term && saved.syncTerm!==row.term && !attempts.length) row.reason='registered'
      const current=retakes.view(saved,row.term)
      row.existing=String(current.score || current.letterGrade || current.grade || '')
      return row
    })
    for (const row of rows) {
      row.duplicate=!!row.id && rows.some(other=>other!==row && row.id===other.id && row.system===other.system)
    }
    return {rows,terms:retakes.terms.slice(),year:data.enrollmentYear}
  }

  function apply(data, preview, selected, tools) {
    if (!Array.isArray(selected) || !selected.length || selected.length>preview.rows.length) throw Error('empty')
    const {retakes,record,convert} = tools
    const next = structuredClone(data)
    const touched = new Set()
    for(const {index,mark,term} of selected) {
      const row=preview.rows[index]
      if (!Number.isInteger(index) || !row?.id || row.reason || typeof mark!=='string' || !grade.test(mark)) throw Error('row')
      if (!retakes.terms.includes(term) || (row.locked && term!==row.term)) throw Error('term')
      const {system,id}=row
      const unique=system+'/'+id
      if (touched.has(unique)) throw Error('duplicate')
      touched.add(unique)
      const old=record(next,system,id)
      const draft={...old,...convert(mark,system),status:2,confirmed:true}
      // This is a student edit. A later plugin sync must not overwrite it.
      delete draft.syncTerm
      delete draft.standaloneGrade
      delete draft.unlinkedGrade
      if(system==='US') {
        next.registrations ||= {}
        const ids=next.registrations[term] ||= []
        if(!ids.includes(id))ids.push(id)
        if(id===row.code && !next.kwCourseMeta?.[id] && !tools.hasCourse(id)){
          const meta=tools.planner.courseMetadata(id,{title:row.name,credits:row.credits})
          if(!meta) throw Error('metadata')
          next.kwCourseMeta ||= {}
          next.kwCourseMeta[id]=meta
        }
      }else if(/^(pe|art)\d+$/.test(id)) draft.courseCode=row.code
      retakes.save(next,id,term,draft,system)
    }
    return next
  }

  async function grayscale(file) {
    const bitmap=await createImageBitmap(file)
    try{
      const scale=Math.min(1,2000/Math.max(bitmap.width,bitmap.height),Math.sqrt(1500000/(bitmap.width*bitmap.height)))
      const canvas=document.createElement('canvas')
      const width=canvas.width=Math.floor(bitmap.width*scale)
      const height=canvas.height=Math.floor(bitmap.height*scale)
      if(Math.min(width,height)<16) throw Error('请裁剪到清晰的课号和等级区域')
      const paint=canvas.getContext('2d')
      paint.fillStyle='white'
      paint.fillRect(0,0,width,height)
      paint.drawImage(bitmap,0,0,width,height)
      const rgba=paint.getImageData(0,0,width,height).data
      const pixels=new Uint8Array(width*height)
      for(let i=0;i<pixels.length;i++) pixels[i]=(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])>>2
      let binary=''
      for(let i=0;i<pixels.length;i+=8192) binary+=String.fromCharCode(...pixels.subarray(i,i+8192))
      return {width,height,gray:btoa(binary)}
    }finally{bitmap.close()}
  }
  return {grade,prepare,apply,grayscale}
})
