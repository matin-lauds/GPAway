'use strict'

const {guideKey, planKey, minorKey} = require('../../assets/course-corrections')
const definitions = {
  cn: ['中文名', 200], en: ['英文名', 240], code: ['显示课号', 80],
  credit: ['学分或范围', 36], pre: ['先修条件', 1200], co: ['同修条件', 800],
  terms: ['排课学期', 300], original: ['先修条件原文', 1200],
  title: ['课程或要求名称', 250], credits: ['学分', 180], note: ['说明', 1600],
  name: ['辅修名称', 180], grade: ['成绩要求', 300], minimum: ['最低等级', 3],
  creditNote: ['学分说明', 1600], rule: ['选课要求', 1600]
}
const normalize = value => String(value).toLowerCase().replace(/[\s*–—-]+/g,'')
let registry

// The same bundled sources and target keys are used by the site and the editor.
function buildCatalog(study, guides, kean) {
  const items = new Map()
  const english = new Map(guides.map(row => [row.id, row.w?.en || row.u?.en || '']))
  function add(target, context, values, required = []) {
    if (items.has(target) || target.length>280) throw Error('Invalid catalog key '+target)
    const base = {}
    const controls = []
    for (const [key, value] of Object.entries(values)) {
      const [label,max] = definitions[key]
      const numeric = key==='credits' && typeof value!=='string'
      controls.push({key,label,max,numeric,required:required.includes(key)})
      base[key] = value ?? (numeric ? null : '')
    }
    const section = target.split('|',1)[0]
    const name = values.title || values.cn || values.en || values.name || values.code
    const search = normalize([context,...Object.values(base)].join(' '))
    items.set(target,{target,section,context,name,controls,base,search})
  }
  for (const [side, campus] of [['w','温州肯恩大学'],['u','美国肯恩大学'],['cn','中方课程']]) {
    for (const row of side==='cn' ? study.china : guides) {
      const r = row[side==='cn' ? 'w' : side]
      if (!r) continue
      const {cn,en,credit,pre,co,original,terms}=r
      add(guideKey(side,row),campus+' · '+row.subject,{code:row.id,cn,en,credit,terms,
        ...(side==='cn' ? {} : {pre,co,original})},row.id ? ['code'] : [])
    }
  }
  for (const [major,m] of Object.entries(study.majors)) {
    for (const [term,rows] of Object.entries(m.terms)) {
      rows.forEach(([code,title,credits],i) => {
        const label = term.endsWith('预备') ? '入学前' : '第'+(Number(term[0])+1)+'学年'+term.slice(2)
        add(planKey(major,term,i,code),m.name+' · '+label,{code,title,en:english.get(code),credits,note:''},['title','credits'])
      })
    }
  }
  for (const [category,rows] of study.chinaPlan) {
    for (const [id,title,credits] of rows)
      add(planKey('china','',0,id),'中方课程 · '+category,{code:study.chinaCodes[id]?.code,title,credits,note:''},['title','credits'])
  }
  for (const [campus,all] of [['wku',study.minors],['kean',kean]]) {
    const w = campus==='wku'
    for (const m of all) {
      const label = (w ? '温肯' : '美肯')+' · '+m.name
      add(minorKey(campus,m),label+' · 总要求',{name:m.name,credits:m.credits,
        ...(w ? {minimum:m.minimum,creditNote:m.creditNote} : {grade:m.grade,note:m.note})},['name'])
      m.groups.forEach((g,i)=>{
        const group = label+' · '+g.title
        add(minorKey(campus,m,i),label+' · 分组要求',{title:g.title,...(w ? {note:g.note} : {rule:g.rule,credits:g.credits})},['title'])
        const rows=(w ? g.courses : g.rows) || []
        rows.forEach(([code,title,credits,note,pre],j)=>{
          if (!code && ['或','且'].includes(title)) return
          add(minorKey(campus,m,i,j),group,{...(code ? {code,en:english.get(code)} : {}),title,credits,note,...(w || !code ? {} : {pre})},['title'])
        })
      })
    }
  }
  return items
}

function catalog() {
  return registry ??= buildCatalog(require('./study-public.json'), require('../../assets/course-data.json'), require('../../assets/kean-minors.json'))
}

// Accept a sparse set of typed display overrides, never URLs, identifiers, HTML or calculation rules.
function cleanChanges(item,fields) {
  if (!item || !fields || typeof fields!=='object' || Array.isArray(fields)) return null
  const patch={}
  for (const [key,raw] of Object.entries(fields)) {
    const control = item.controls.find(c=>c.key===key)
    if (!control) return null
    let value=raw
    if (control.numeric) {
      if (raw===null && !control.required) value=null
      else if (!Number.isFinite(raw) || raw<0 || raw>control.max || Number(raw.toFixed(2))!==raw) return null
    } else {
      if (typeof raw!=='string') return null
      value=raw.trim()
      if (value.length>control.max || /[<>\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) return null
      if (key==='minimum' && value && !/^(?:[ABCDF][+-]?|P)$/.test(value)) return null
    }
    if (control.required && (value==='' || value==null)) return null
    if (value!==item.base[key]) patch[key]=value
  }
  if (item.section==='guide' && (item.base.en || item.base.cn) && !(patch.en??item.base.en) && !(patch.cn??item.base.cn)) return null
  return patch
}
module.exports = {catalog,buildCatalog,cleanChanges,normalize}
