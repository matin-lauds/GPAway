// Stable identifiers for public catalog entries. Do not use corrected text as a record ID.
;(function () {
  'use strict'
  function guideKey(campus, row) {
    return ['guide', campus, row.id || row.subject + ':' + row.w.cn].join('|')
  }
  function planKey(major, term, index, code) {
    return ['plan', major, term, index, code].join('|')
  }
  function minorKey(campus, minor, group, row) {
    const key = ['minor', campus, campus === 'wku' ? minor.source : minor.english]
    if (group != null) key.push(group)
    if (row != null) {
      const g = minor.groups[group]
      const r = (g.courses || g.rows)[row]
      key.push(row, r[0] || 'rule')
    }
    return key.join('|')
  }

  // Prerequisites belong to the live directory. Ignore old correction
  // payloads without discarding unrelated edits from the same record.
  function displayFields(fields) {
    const { pre, co, original, review, ...rest } = fields || {}
    return rest
  }

  function guide(rows, china, patches, normalize) {
    if (!patches?.size) return rows
    const campuses = china ? ['cn'] : ['w', 'u']
    return rows.map(original => {
      let row = original
      for (const side of campuses) {
        const prop = side === 'cn' ? 'w' : side
        const patch = patches.get(guideKey(side, original))
        if (!patch || !original[prop]) continue
        const view = { ...displayFields(original[prop]), ...displayFields(patch) }
        view.key = normalize([view.code, view.cn, view.en, original[prop].key].join('|'))
        row = { ...row, [prop]: view }
      }
      return row
    })
  }

  // Only clone rows used for the reference plan. Never rewrite saved registrations or grades.
  function plan(courses, major, terms, patches) {
    if (!patches?.size) return courses
    const keys = Object.keys(terms)
    const positions = new Map()
    return courses.map(course => {
      let key
      if (course.system === 'China') key = planKey('china', '', 0, course.id)
      else {
        const term = typeof course.term === 'number' ? keys[course.term] : course.term
        const index = positions.get(term) || 0
        positions.set(term, index + 1)
        const source = terms[term]?.[index]
        if (!source) return course
        key = planKey(major, term, index, source[0])
      }
      const patch = patches.get(key)
      if (!patch) return course
      const credits = patch.credits ?? course.credits
      return { ...course, correction: patch, credits, countedCredits: course.countsCredits===false ? 0 : credits }
    })
  }

  function minor(campus, source, patches) {
    if (!source || !patches?.size) return source
    const view = { ...source, ...patches.get(minorKey(campus, source)) }
    const prop = campus === 'wku' ? 'courses' : 'rows'
    view.groups = source.groups.map((g, i) => {
      const group = { ...g, ...patches.get(minorKey(campus, source, i)) }
      if (g[prop]) group[prop] = g[prop].map((row, j) => {
        const patch = patches.get(minorKey(campus, source, i, j))
        if (!patch) return row
        const [code, title, credits, note] = row
        return [code, patch.title ?? title, patch.credits ?? credits, patch.note ?? note, undefined, displayFields(patch)]
      })
      return group
    })
    return view
  }

  const api = { guideKey, planKey, minorKey, guide, plan, minor, displayFields }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else window.GPAwayCorrections = api
})()
