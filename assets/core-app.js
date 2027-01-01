// 判断是否符合Kean课程编号格式。
function isKeanCourse(code) {
  return typeof code === 'string' && /^[A-Z]+\s+\d{3,4}[A-Z]*$/i.test(code)
}



// The original grade stays on the record. Each later attempt owns only its grade fields.
const Retakes = (() => {
  const terms = [0,1,2,3].flatMap(y => ['秋季','冬季','春季','夏季'].map(s => y + '-' + s))
  // 读取重修历史。
  const history = record => record?.retakes || []
  // 获取最近一次重修。
  const latest = record => history(record).at(-1)
  // 判断是否已录入成绩。
  const graded = attempt => Boolean(attempt?.grade?.trim())
  // 选择学期对应的成绩视图。
  function view(record, term) {
    const attempts = history(record)
    const attempt = term ? attempts.find(item => item.term === term) : attempts.findLast(item=>graded(item) && !/^(P|W|NP|I)$/i.test(item.grade.trim()))
    if (!attempt) return record
    return { ...record, grade:attempt.grade, credit:attempt.credit, score:attempt.score,
      letterGrade:attempt.letterGrade, gradeMode:attempt.gradeMode, retakeTerm:attempt.term, status: graded(attempt) ? 2 : 1 }
  }
  // 判断重修资格。
  function eligible(record, rules, match) {
    const raw = String(record.letterGrade || record.grade || '').trim().toUpperCase()
    if (record.status !== 2 || !raw) return false
    if (/^(C[+-]?|D[+-]?|F)$/.test(raw)) return true
    if (!/^\d+(?:\.\d+)?$/.test(raw)) return false
    const point = match(rules, raw)?.point
    return point != null && point <= (match(rules, 'C+')?.point ?? 2.3)
  }
  // 生成可选项。
  function options(data, id, from, system = 'US') {
    if (system === 'China') {
      const last = latest(data.China.records[id])
      if (last && (!graded(last) || last.term !== from)) return []
      return terms.slice(last ? terms.indexOf(last.term) + 1 : 0)
    }
    const registered = terms.filter(t => data.registrations?.[t]?.includes(id))
    if (!from || registered.at(-1) !== from) return []
    return terms.slice(terms.indexOf(from) + 1)
  }
  // 安排后续操作。
  function schedule(data, id, from, target, system = 'US') {
    const record = data[system].records[id]
    if (!record || !graded(view(record, from)) || !options(data,id,from,system).includes(target)) {
      throw new Error('请重新选择重修学期')
    }
    record.retakes ||= []
    record.retakes.push({term:target, grade:'', credit:0})
    if (system === 'China') return
    data.registrations[target] ||= []
    data.registrations[target].push(id)
  }
  // 保存当前数据。
  function save(data, id, term, draft, system = 'US') {
    const original = data[system].records[id]
    const entry = history(original).find(item => item.term === term)
    // 出勤是整门课的累计值。仅同步成绩时不改出勤，编辑任一次修读都要保留其他已修记录的门槛。
    if (system === 'China' && id === 'policy' && draft.visits != null && draft.minutes != null) {
      const completed = draft.status === 2 || graded(draft) || (entry && (original.status === 2 || graded(original))) ||
        history(original).some(item => item !== entry && graded(item))
      if (completed && (draft.visits < 12 || draft.minutes < 1350)) {
        throw new Error('形势与政策需完成 12 次、累计 1350 分钟')
      }
      if (entry) Object.assign(original, {visits:draft.visits, minutes:draft.minutes})
    }
    if (!entry) {
      data[system].records[id] = draft
      return
    }
    const {grade,score,letterGrade,gradeMode,credit,syncTerm} = draft
    Object.assign(entry,{grade,score,letterGrade,gradeMode,credit,syncTerm})
  }
  return {terms, history, latest, graded, view, eligible, options, schedule, save}
})()

// 判断是否允许同步重修记录。
function canSyncAttempt(attempt,term) {
  return Boolean(term && attempt?.term === term && (!attempt.grade || attempt.syncTerm === term))
}

// 读取同步成绩。
function syncedGrade(raw,convert) {
  const input = String(raw).trim().toUpperCase()
  if (!/^\d+(?:\.\d+)?$/.test(input)) {
    return {grade:input,letterGrade:input,gradeMode:'letter',score:''}
  }
  const {grade,configured}=convert(input)
  return {grade:configured ? input : grade || input,score:input,letterGrade:grade,gradeMode:'score'}
}

// 同步当前路由。
function syncRoute(record,term,state,registered) {
  if (registered && term && registered !== term) return 'hold'
  if (state === 'dropped') return term && record.syncTerm === term && record.status !== 2 && !record.retakes?.length ? 'remove' : 'hold'
  if (record.grade && (!term || record.syncTerm !== term || state !== 'COMPLETED')) return 'hold'
  return 'update'
}

// 计算课程标记。
function courseFlags(course) {
  const code=String(course.courseCode || course.code || course.id || '').replace(/\s/g,'').toUpperCase()
  if (/^ESL\d/.test(code)) return {countsCredits:false,countsGpa:false}
  if (code==='ENG1300') return {countsCredits:true,countsGpa:false}
  return {countsCredits:course.countsCredits!==false,countsGpa:course.countsGpa!==false}
}

// 班级学分属于本次修读，不能覆盖手填学分、固定组合课，或借用其他学期的班级。
function enrolledCredits(data, course, record, term) {
  if (course.fixedCredits) return course.credits
  if (Number.isFinite(record.courseCredits)) return record.courseCredits
  if (course.system !== 'US' || (!data.termPlans && !data.kwCourseMeta) || typeof GPAwayTermPlanner === 'undefined') return
  const key = term || record.retakeTerm || Retakes.terms.find(t => data.registrations?.[t]?.includes(course.id))
  if (!data.registrations?.[key]?.includes(course.id)) return
  const code = GPAwayTermPlanner.normalizeCourseCode(record.courseCode || course.code || course.id)
  return GPAwayTermPlanner.scheduledCredits(data, code, key)
}
const Core = (() => {
  const plan = (() => {
    const module = { exports: {} }
    const years = ['大一', '大二', '大三', '大四']
const terms = Object.values(GPAwayMajors.finance.terms)
const chinaGroups = [
  ['国情课', [
    ['critical', '辨与思', 3],
    ['society', '我与社会', 3],
    ['history', '古与今', 3],
    ['culture', '文化传承与国际化', 3],
    ['thought', '习近平新时代中国特色社会主义思想概论', 3],
    ['policy', '形势与政策', 2],
    ['security', '国家安全教育', 1]
  ]],
  ['体育课', [
    ['pe1', '体育 · 第1门', 1],
    ['pe2', '体育 · 第2门', 1],
    ['pe3', '体育 · 第3门', 1],
    ['pe4', '体育 · 第4门', 1]
  ]],
  ['艺术课', [
    ['art1', '艺术 · 第1门', 1],
    ['art2', '艺术 · 第2门', 1]
  ]]
]

const semesters = terms.map((rows, index) => ({
  index,
  year: years[Math.floor(index / 2)],
  season: index % 2 ? '春季学期' : '秋季学期',
  credits: rows.reduce((total, row) => total + row[2], 0)
}))
const US = [].concat(...terms.map((rows, index) => rows.map(([code, name, credits, category, geGroup]) => ({
  id: code, code, name, credits, category: category || '', system: 'US',
  plannedElective: category === '通识选修' || category === '自由选修',
  geGroup,
  ...courseFlags({code}),
  term: index, year: semesters[index].year, semester: semesters[index].season
}))))
const China = [].concat(...chinaGroups.map(([category, rows]) => rows.map(([id, name, credits]) => ({
  id, code: '', name, credits, category, system: 'China', term: null, year: null, semester: null
}))))

module.exports = { US, China, years, semesters, categories: chinaGroups.map(group => group[0]) }
    return module.exports
  })()
  const courseMetadata = {
    "US": {
      "ENG 1300": {
        "category": "英语与学术写作",
        "code": "ENG 1300",
        "countsCredits": true
      },
      "ESL 0303": {
        "category": "英语与学术写作",
        "code": "ESL 0303",
        "countsCredits": false
      },
      "ESL 0305": {
        "category": "英语与学术写作",
        "code": "ESL 0305",
        "countsCredits": false
      },
      "ENG 1430": {
        "category": "英语与学术写作",
        "code": "ENG 1430",
        "countsCredits": true
      },
      "ESL 0403": {
        "category": "英语与学术写作",
        "code": "ESL 0403",
        "countsCredits": false
      },
      "ESL 0405": {
        "category": "英语与学术写作",
        "code": "ESL 0405",
        "countsCredits": false
      },
      "GE 1000": {
        "category": "通识课",
        "code": "GE 1000",
        "countsCredits": true
      },
      "GE 2021": {
        "category": "通识课",
        "code": "GE 2021",
        "countsCredits": true
      },
      "GE Humanities Elective": {
        "category": "通识课",
        "code": "GE Humanities Elective",
        "countsCredits": true
      },
      "ENG 2403": {
        "category": "通识课",
        "code": "ENG 2403",
        "countsCredits": true
      },
      "HIST 1062": {
        "category": "通识课",
        "code": "HIST 1062",
        "countsCredits": true
      },
      "GE Laboratory Science": {
        "category": "通识课",
        "code": "GE Laboratory Science",
        "countsCredits": true
      },
      "GE Social Science Elective": {
        "category": "通识课",
        "code": "GE Social Science Elective",
        "countsCredits": true
      },
      "COMM 1402": {
        "category": "沟通与写作",
        "code": "COMM 1402",
        "countsCredits": true
      },
      "COMM 3590": {
        "category": "沟通与写作",
        "code": "COMM 3590",
        "countsCredits": true
      },
      "ENG 3090": {
        "category": "沟通与写作",
        "code": "ENG 3090",
        "countsCredits": true
      },
      "MATH 2400": {
        "category": "数学、统计与计算机",
        "code": "MATH 2400",
        "countsCredits": true
      },
      "CPS 1032": {
        "category": "数学、统计与计算机",
        "code": "CPS 1032",
        "countsCredits": true
      },
      "MGS 2150": {
        "category": "数学、统计与计算机",
        "code": "MGS 2150",
        "countsCredits": true
      },
      "ECON 3200": {
        "category": "数学、统计与计算机",
        "code": "ECON 3200",
        "countsCredits": true
      },
      "ECON 1020": {
        "category": "经济学",
        "code": "ECON 1020",
        "countsCredits": true
      },
      "ECON 1021": {
        "category": "经济学",
        "code": "ECON 1021",
        "countsCredits": true
      },
      "ECON 3020": {
        "category": "经济学",
        "code": "ECON 3020",
        "countsCredits": true
      },
      "ECON 3021": {
        "category": "经济学",
        "code": "ECON 3021",
        "countsCredits": true
      },
      "ACCT 2200": {
        "category": "会计与商科核心",
        "code": "ACCT 2200",
        "countsCredits": true
      },
      "ACCT 2210": {
        "category": "会计与商科核心",
        "code": "ACCT 2210",
        "countsCredits": true
      },
      "MGS 2030": {
        "category": "会计与商科核心",
        "code": "MGS 2030",
        "countsCredits": true
      },
      "MGS 3520": {
        "category": "会计与商科核心",
        "code": "MGS 3520",
        "countsCredits": true
      },
      "MKT 2500": {
        "category": "会计与商科核心",
        "code": "MKT 2500",
        "countsCredits": true
      },
      "MGS 3040": {
        "category": "会计与商科核心",
        "code": "MGS 3040",
        "countsCredits": true
      },
      "MGS 3100": {
        "category": "会计与商科核心",
        "code": "MGS 3100",
        "countsCredits": true
      },
      "BLAW 2051": {
        "category": "会计与商科核心",
        "code": "BLAW 2051",
        "countsCredits": true
      },
      "MGS 4999": {
        "category": "会计与商科核心",
        "code": "MGS 4999",
        "countsCredits": true
      },
      "FIN 3310": {
        "category": "金融专业课",
        "code": "FIN 3310",
        "countsCredits": true
      },
      "FIN 3311": {
        "category": "金融专业课",
        "code": "FIN 3311",
        "countsCredits": true
      },
      "FIN 3380": {
        "category": "金融专业课",
        "code": "FIN 3380",
        "countsCredits": true
      },
      "FIN 3320": {
        "category": "金融专业课",
        "code": "FIN 3320",
        "countsCredits": true
      },
      "FIN 4300": {
        "category": "金融专业课",
        "code": "FIN 4300",
        "countsCredits": true
      },
      "FIN 3350": {
        "category": "金融专业课",
        "code": "FIN 3350",
        "countsCredits": true
      },
      "FIN 4998": {
        "category": "金融专业课",
        "code": "FIN 4998",
        "countsCredits": true
      },
      "FIN 4310": {
        "category": "金融专业课",
        "code": "FIN 4310",
        "countsCredits": true
      },
      "Free Electives": {
        "category": "自由选修",
        "code": "Free Electives",
        "countsCredits": true
      }
    },
    "China": {
      "critical": {
        "category": "国情课",
        "code": "CNCC 2501",
        "countsCredits": true
      },
      "society": {
        "category": "国情课",
        "code": "CNCC 2502",
        "countsCredits": true
      },
      "history": {
        "category": "国情课",
        "code": "CNCC 2503",
        "countsCredits": true
      },
      "culture": {
        "category": "国情课",
        "code": "CNCC 2504",
        "countsCredits": true
      },
      "thought": {
        "category": "国情课",
        "code": "CNCC 2505",
        "countsCredits": true
      },
      "policy": {
        "category": "国情课",
        "code": "CNCC 2506",
        "countsCredits": true
      },
      "security": {
        "category": "国情课",
        "code": "CNCC 2507",
        "countsCredits": true
      },
      "pe1": {
        "category": "体育课",
        "code": "",
        "countsCredits": true
      },
      "pe2": {
        "category": "体育课",
        "code": "",
        "countsCredits": true
      },
      "pe3": {
        "category": "体育课",
        "code": "",
        "countsCredits": true
      },
      "pe4": {
        "category": "体育课",
        "code": "",
        "countsCredits": true
      },
      "art1": {
        "category": "艺术课",
        "code": "",
        "countsCredits": true
      },
      "art2": {
        "category": "艺术课",
        "code": "",
        "countsCredits": true
      }
    }
  }
  for (const system of ['US', 'China']) {
    plan[system].forEach(course => Object.assign(course, courseMetadata[system][course.id], { automaticCredit: true }))
  }
  const programs = new Map([['finance', {
    US: plan.US, semesters: plan.semesters
  }]])
  // 获取当前专业。
  const getMajor = id => Object.hasOwn(GPAwayMajors, id) ? GPAwayMajors[id] : GPAwayMajors.finance
  let activeMajor = 'finance'

  // 读取培养方案。
  function getProgram(majorId) {
    if (programs.has(majorId)) return programs.get(majorId)
    const major = getMajor(majorId)
    const used = new Set()
    const semesters = Object.keys(major.terms).map(index => ({
      index, year: plan.years[Number(index[0])], season: index.endsWith('预备') ? '入学前课程' : index.slice(2) + '学期'
    }))
    const formerEconomicsIds = new Map()
    const US = semesters.flatMap(term => major.terms[term.index].map(([code, name, credits, group, requirement, formerEconomics], index) => {
      const alternatives = code.includes(' / ') ? code.split(' / ') : undefined
      const fixedCode = /^[A-Z]+ \d{4}[A-Z]?$/.test(code)
      const slotId = 'major:' + term.index + ':' + index
      const id = fixedCode && !used.has(code) ? code : slotId
      used.add(id)
      const course = {
        id, code: alternatives ? '' : code, alternatives, name, credits, system: 'US',
        category: group || '', geGroup: group && group !== 'elective' ? group : undefined,
        plannedElective: Boolean(group), requirement: requirement || '',
        ...courseFlags({code}), automaticCredit: true,
        term: term.index, year: term.year, semester: term.season
      }
      if (formerEconomics) formerEconomicsIds.set(slotId, course)
      return course
    }))
    const program = { US, semesters, formerEconomicsIds }
    programs.set(majorId, program)
    return program
  }

  // 切换主修方案。
  function useMajor(majorId) {
    activeMajor = Object.hasOwn(GPAwayMajors, majorId) ? majorId : 'finance'
    Object.assign(plan, getProgram(activeMajor))
  }

  // Subject, minimum number, optional exclusive upper bound.
  const minorRules = {
    Accounting: ['ACCT', 3000, 5000], 'Computer Science': ['CPS', 3000],
    Economics: ['ECON', 3000, 5000], Management: ['MGS', 3000, 5000],
    Mathematics: ['MATH', 2000], Finance: ['FIN', 1000],
    Marketing: ['MKT', 3000, 5000], Communication: ['COMM', 3000, 5000],
    History: ['HIST', 3000, 5000], 'Art History': ['AH', 3000, 5000],
    English: ['ENG', 1000], 'Political Science': ['PS', 1000, 5000],
    'Sustainability Science': ['ID ENV ES SUST', 3000],
    Chemistry: ['CHEM', 3000, 5000], Biology: ['BIO', 1000]
  }
  const catalogById = new Map(minorCatalog.map(({code, title, credits}) =>
    [code, {id: code, code, name: title, credits: credits ?? undefined, system: 'US', category: ''}]))
  plan.minorCourses = new Map()
  for (const minor of minorPlans) {
    for (const [groupIndex, group] of minor.groups.entries()) {
      if (group.slots) {
        const [subjects, min, max = Infinity] = minorRules[minor.source]
        const required = new Set(minor.groups.flatMap(g => (g.courses || []).map(([id]) => id)))
        group.choices = minorCatalog.filter(({ code, subject, credits, campus }) => {
          if (campus === '美肯') return false
          const number = Number(code.match(/\d+/)?.[0])
          return subjects.split(' ').includes(subject) && number >= min && number < max &&
            !required.has(code) && (!group.slotCredits || credits === group.slotCredits || group.maxSlots) &&
            (minor.source !== 'Sustainability Science' || credits >= 3)
        })
      }
      group.slotIds = Array.from({ length: group.maxSlots || group.slots || 0 }, (_, index) => {
        const id = 'minor-elective:' + minor.source + ':' + groupIndex + ':' + index
        plan.minorCourses.set(id, {
          id, name: '待选择', code: '', credits: group.slotCredits, system: 'US',
          minorElective: true, choices: group.choices, requirement: group.note, fixedCredits: group.fixedSlotCredits === true
        })
        return id
      })
      if (group.reference) continue
      for (const [code, name, credits] of group.courses || []) {
        plan.minorCourses.set(code, { id: code, code, name: name || code, credits, system: 'US', category: '' })
      }
    }
  }
  for (const minor of keanMinors) {
    for (const group of minor.groups) {
      for (const [code, name, credits] of group.rows) {
        if (!isKeanCourse(code) || plan.minorCourses.has(code)) continue
        plan.minorCourses.set(code, { id: code, code, name, credits: Number.isFinite(credits) ? credits : undefined, system: 'US', category: '' })
      }
    }
  }
  // 确定选修课程分组。
  function electiveComponent(id, majorId = activeMajor) {
    const [slotId, code] = id.split('::')
    if (!code) return
    const slot = getProgram(majorId).US.find(course => course.id === slotId)
    const part = GPAwayGE.find(code)
    if (!part?.pair || slot?.geGroup !== part.group || id !== slotId + '::' + code) return
    return { ...slot, id, slotId, name: part.title, code, credits: part.credits, fixedCredits: true }
  }

  // 按编号查找课程。
  let accountCourses = {}
  function useCourseMeta(state) {
    accountCourses = state?.kwCourseMeta || {}
  }
  function findCourse(system, id, majorId = activeMajor, extras = accountCourses) {
    if (system === 'China') return plan.China.find(course => course.id === id)
    const retained = /^retained:([^:~]+)(?:~\d+)?:(.+)$/.exec(id)
    if (retained) {
      const [, originalMajor, originalId] = retained
      if (!Object.hasOwn(GPAwayMajors, originalMajor) || originalId.startsWith('retained:')) return
      const original = findCourse('US', originalId, originalMajor, extras)
      return original && { ...original, id }
    }
    const { US, formerEconomicsIds } = getProgram(majorId)
    const former = formerEconomicsIds?.get(id)
    return US.find(course => course.id === id) ||
      (former && { ...former, id }) || electiveComponent(id, majorId) || plan.minorCourses.get(id) || catalogById.get(id) ||
      (Object.hasOwn(extras, id) ? extras[id] : undefined)
  }

  // 迁移经济学专业旧数据。
  function migrateEconomics(data, majorId) {
    const former = getProgram(majorId).formerEconomicsIds
    const records = data.US?.records
    if (!former?.size || !records || typeof records !== 'object' || Array.isArray(records)) return false
    const registrations = Object.values(data.registrations || {}).filter(Array.isArray)
    const registered = new Set(registrations.flat())
    const active = [...former].filter(([id]) => Object.hasOwn(records, id) || registered.has(id))
    const newIds = new Map()
    const canonicalCodes = new Set([...former.values()].map(course => course.code))
    const occupied = new Set([...Object.keys(records), ...registered].filter(id => canonicalCodes.has(id)))
    // 判断是否已申请。
    const requested = id => {
      const value = records[id]?.courseCode
      if (typeof value !== 'string') return ''
      return value.trim().toUpperCase().replace(/^ECO(N)?[\s*-]*(102[01])$/, 'ECON $2')
    }
    // Prefer an explicitly recorded course code over the old interchangeable slot.
    for (const [id] of active) {
      const code = requested(id)
      if (!canonicalCodes.has(code) || occupied.has(code)) continue
      newIds.set(id, code)
      occupied.add(code)
    }
    for (const [id, course] of active) {
      if (newIds.has(id) || canonicalCodes.has(requested(id))) continue
      const next = [course.code, ...canonicalCodes].find(code => !occupied.has(code))
      if (!next) continue
      newIds.set(id, next)
      occupied.add(next)
    }
    for (const [before, after] of newIds) {
      if (Object.hasOwn(records, before)) {
        records[after] = records[before]
        delete records[before]
      }
    }
    for (const ids of registrations) {
      ids.forEach((id, index) => { if (newIds.has(id)) ids[index] = newIds.get(id) })
    }
    return newIds.size > 0
  }

  // 列出选修组课程。
  function electiveMembers(state, slotId) {
    const ids = new Set(Object.values(state.registrations || {}).flat())
    return [...ids].flatMap(id => {
      const code = id === slotId ? state.US.records[id]?.courseCode :
        id.startsWith(slotId + '::') ? electiveComponent(id)?.code : undefined
      const course = code && GPAwayGE.find(code)
      return course?.pair ? [{ id, course }] : []
    })
  }

  const rules = (() => {
    const module = { exports: {} }
    // 规范化输入。
    function normalize(value) {
  return value.trim().toUpperCase().replace(/[−–－]/g, '-')
}

// 解析成绩规则。
function parseRules(source) {
  // 与备份解码的长度上限保持一致，避免保存后下一次打开账号无法读取。
  if (source.length > 4000) throw new Error('绩点规则不能超过 4000 个字符')
  const rules = []
  source.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return
    // 处理失败情况。
    const fail = message => { throw new Error('第 ' + (index + 1) + ' 行：' + message) }
    const parts = line.split('|').map(part => part.trim())
    if (parts.length !== 3) fail('请使用「成绩 | 绩点 | 学分」格式')
    const [raw, point, credit] = parts
    const key = normalize(raw)
    if (!key || key.length > 32) fail('请填写 1–32 字符的成绩')
    if (credit !== '是' && credit !== '否') fail('学分列只能填「是」或「否」')
    if (point !== '-' && (!/^\d+(?:\.\d+)?$/.test(point) || Number(point)>4 || !Number.isFinite(Number(point)))) {
      fail('绩点请填写 0–4 之间的数字，或填 - 排除该成绩')
    }
    const match = /^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/.exec(key)
    const lessThan = /^<(\d+(?:\.\d+)?)$/.exec(key)
    const range = match ? [Number(match[1]), Number(match[2])] : null
    const upperExclusive = lessThan ? Number(lessThan[1]) : null
    if (upperExclusive !== null && (upperExclusive <= 0 || upperExclusive > 100)) fail('分数上限必须在 0–100 内')
    if (range && (range[0] > range[1] || range[1] > 100)) fail('区间应从低到高，且在 0–100 内')
    if (rules.some(rule => rule.key === key || (range && rule.range &&
        range[0] <= rule.range[1] && range[1] >= rule.range[0]))) {
      fail('成绩重复或区间重叠')
    }
    if (rules.some(rule =>
      (upperExclusive !== null && (rule.upperExclusive !== null || (rule.range && rule.range[0] < upperExclusive))) ||
      (range && rule.upperExclusive !== null && range[0] < rule.upperExclusive)
    )) fail('分数区间重叠')
    rules.push({ key, range, upperExclusive, point: point === '-' || ['P','W','I','NP'].includes(key) ? null : Number(point), earnsCredit: credit === '是' })
  })
  return rules
}

// 匹配成绩区间。
function matchGrade(rules, grade) {
  const key = normalize(grade)
  const exact = rules.find(rule => !rule.range && rule.upperExclusive == null && rule.key === key)
  if (exact) return exact
  if (!/^\d+(?:\.\d+)?$/.test(key)) return null
  const score = Number(key)
  const direct=rules.find(rule =>
    (rule.range && score >= rule.range[0] && score <= rule.range[1]) ||
    (rule.upperExclusive !== null && score >= 0 && score < rule.upperExclusive)
  )
  if (direct) return direct
  return rules.find(r=>r.range && score>r.range[1] && score<Math.ceil(r.range[1]) &&
    Number.isInteger(r.range[1]+0.1) && rules.some(next=>next.range?.[0]===Math.ceil(r.range[1]))) || null
}

module.exports = { parseRules, matchGrade }
    return module.exports
  })()
  const policy = (() => {
    const module = { exports: {} }
    // 根据用户提供的两张成绩对照表录入，两个体系分别保存。
const letterPoints = [
  ['A', 4], ['A-', 3.7], ['B+', 3.3], ['B', 3],
  ['B-', 2.7], ['C+', 2.3], ['C', 2], ['D', 1], ['F', 0]
]
const scoreRanges = [
  ['93-100', 4], ['90-92.9', 3.7], ['87-89.9', 3.3],
  ['83-86.9', 3], ['80-82.9', 2.7], ['77-79.9', 2.3],
  ['70-76.9', 2], ['60-69.9', 1], ['<60', 0]
]
// 格式化输出。
const format = ([grade, points]) => grade + ' | ' + points + ' | ' + (points > 0 ? '是' : '否')
const specialGrades = ['P | - | 是', 'W | - | 否']
const referenceRules = {
  US: letterPoints.concat(scoreRanges).map(format).concat(specialGrades).join('\n'),
  China: letterPoints.map(format).concat(specialGrades).join('\n')
}

// 导入修读进度。
function importProgress(data, snapshot) {
  for (const system of ['US', 'China']) {
    data[system].records = JSON.parse(JSON.stringify(snapshot[system].records))
  }
  return data
}

// 创建初始状态。
function initialState(snapshot) {
  return importProgress({
    version: 1,
    currentTerm: null,
    US: { records: {}, rules: referenceRules.US },
    China: { records: {}, rules: referenceRules.China }
  }, snapshot)
}

module.exports = { referenceRules, initialState, importProgress }
    return module.exports
  })()
  // 创建空白账号状态。
  const blankAccountState = () => ({
    version: 1,
    currentTerm: null,
    registrations: {},
    US: { records: {}, rules: policy.referenceRules.US },
    China: { records: {}, rules: policy.referenceRules.China }
  })
  // 识别当前账号。
  const activeAccount = () => window.__gpawayActiveAccount || null
  // 按账号隔离存储键。
  const scopedStorageKey = key => {
    const acct = activeAccount()
    return acct ? key + ':' + acct.keyId : key + ':guest'
  }
  const storage = {
    loadedSnapshot:null,
    readFailed: false,
    repairSaveFailed: false,
    isCurrent(key) {
      try {
        return !this.readFailed && this.loadedSnapshot === localStorage.getItem(scopedStorageKey(key))
      } catch { return false }
    },
    // 同步读取本地存储。
    getStorageSync(key) {
      const targetKey = scopedStorageKey(key)
      this.readFailed = false
      this.repairSaveFailed = false
      try {
        const source = localStorage.getItem(targetKey)
        this.loadedSnapshot=source
        if (source === null) return blankAccountState()
        const decoded = store.decode(source, (repaired, discarded) => {
          try {
            if (localStorage.getItem(targetKey) !== source) throw Error('记录已变更')
            if (discarded) localStorage.setItem(targetKey + '.corrupt.' + Date.now(), source)
            localStorage.setItem(targetKey, JSON.stringify(repaired))
            this.loadedSnapshot = localStorage.getItem(targetKey)
          }
          catch { this.repairSaveFailed = true }
        })
        if (!decoded.registrations) decoded.registrations = {}
        return decoded
      } catch {
        this.readFailed = true
        this.corruptKey = null
        try {
          const source = localStorage.getItem(targetKey)
          if (source !== null) {
            const backup = targetKey + '.corrupt.' + Date.now()
            localStorage.setItem(backup,source)
            this.corruptKey = backup
          }
        } catch { /* leave the original untouched */ }
        return blankAccountState()
      }
    },
    // 恢复已有数据。
    recover(next) {
      const backup = this.corruptKey
      const target = backup?.split('.corrupt.')[0]
      if (!target || !target.endsWith(':' + (activeAccount()?.keyId || 'guest')) ||
          !localStorage.getItem(backup) || localStorage.getItem(backup) !== localStorage.getItem(target)) {
        throw Error('原始数据已变更或无法备份，请刷新后重试')
      }
      localStorage.setItem(target,JSON.stringify(next))
      this.loadedSnapshot=localStorage.getItem(target)
      this.readFailed = false
    },
    // 同步写入本地存储。
    setStorageSync(key, data, expectedMajorChange) {
      if (this.readFailed) throw Error('本地数据损坏，请从设置恢复备份')
      const targetKey = scopedStorageKey(key)
      if(this.loadedSnapshot!==localStorage.getItem(targetKey)){
        const error=Error('其他页面已更新记录，请刷新后再试')
        error.name='MajorChangedError'
        throw error
      }
      if (expectedMajorChange !== undefined) {
        const stored = JSON.parse(localStorage.getItem(targetKey) || 'null')
        if ((stored?.majorChange || '') !== expectedMajorChange) {
          const error = new Error('专业已在另一个页面更换，请刷新后继续。')
          error.name = 'MajorChangedError'
          throw error
        }
      }
      const snapshot=JSON.stringify(data)
      localStorage.setItem(targetKey, snapshot)
      this.loadedSnapshot=snapshot
    }
  }
  const store = ((require, wx) => {
    const module = { exports: {} }
const { parseRules, matchGrade } = require('./rules')
const referenceScoreRules = parseRules(policy.referenceRules.US)
const KEY = 'gpaway.v1'
const statuses = ['未修', '在修', '已完成']
const creditOptions = ['按成绩规则或修读状态', '计入学分', '不计入学分']

// 创建空课程记录。
function emptyRecord() {
  return { status: 0, grade: '', requirement: '', notes: '', credit: 0, confirmed: false, visits: 0, minutes: 0 }
}

// 填充默认值。
function defaults() {
  return { version: 1, currentTerm: null, US: { records: {}, rules: '' }, China: { records: {}, rules: '' } }
}

// 加载当前数据。
function load() {
  const loaded = wx.getStorageSync(KEY) || defaults()
  useCourseMeta(loaded)
  return loaded
}

// 保存当前数据。
function save(data, expectedMajorChange) {
  wx.setStorageSync(KEY, data, expectedMajorChange)
}

// 读取课程记录。
function getRecord(data, system, id) {
  return Object.assign(emptyRecord(), data[system].records[id])
}

// 判断课程标识能否编辑。
function canEditCourseIdentity(course) {
  return course.minorElective === true ||
    (isPlannedElective(course) && !course.alternatives?.length) ||
    (course.system === 'China' && ['体育课', '艺术课'].includes(course.category))
}

// 判断是否为计划内选修。
function isPlannedElective(course) {
  return course.plannedElective === true
}

// 校验课程记录。
function recordValid(record) {
  return record && [0, 1, 2].includes(record.status) && [0, 1, 2].includes(record.credit) &&
    typeof record.confirmed === 'boolean' && Number.isSafeInteger(record.visits) && record.visits >= 0 &&
    Number.isSafeInteger(record.minutes) && record.minutes >= 0 &&
    ['grade', 'requirement', 'notes'].every(key => typeof record[key] === 'string') &&
    record.grade.length <= 32 && record.requirement.length <= 120 && record.notes.length <= 300
}

// 提取成绩字段。
function gradeFields(record) {
  const fields = { grade: record.grade, credit: record.credit }
  if (typeof record.score === 'string' && /^\d+(?:\.\d+)?$/.test(record.score) && Number(record.score) <= 100) {
    fields.score = record.score
  }
  if (typeof record.letterGrade === 'string') fields.letterGrade = record.letterGrade.slice(0, 32)
  if (record.gradeMode === 'score') fields.gradeMode = 'score'
  return fields
}

// 编辑、恢复备份和更换规则使用同一套分数换算。中方只有等第规则时，沿用参考分数线。
function convertScore(score, system, source, rules) {
  if (!/^\d+(?:\.\d+)?$/.test(score) || Number(score) > 100) return { grade: '', configured: false }
  const configured = matchGrade(rules, score)
  const usesReference = source === policy.referenceRules[system] ||
    system === 'China' && !rules.some(rule => rule.range || rule.upperExclusive !== null)
  const reference = usesReference && matchGrade(referenceScoreRules, String(Math.floor(Number(score) * 10) / 10))
  const rule = configured || reference
  const letters = configured ? rules : referenceScoreRules
  const letter = rule && letters.find(item => /^[A-F][+-]?$/.test(item.key) && item.point === rule.point)
  return { grade: letter ? letter.key : '', configured: !!configured }
}

function applyGradeRules(entry, system, source) {
  const rules = parseRules(source)
  const convert = score => convertScore(score, system, source, rules)
  for (const record of Object.values(entry.records)) {
    for (const attempt of [record, ...Retakes.history(record), record.unlinkedGrade]) {
      // 只有按分数自动换算的等第才随规则变化。手选等第时也可保留原始分数。
      if (!attempt || attempt.gradeMode !== 'score') continue
      const score = attempt.score || attempt.grade
      if (/^\d+(?:\.\d+)?$/.test(score) && Number(score) <= 100) {
        Object.assign(attempt, syncedGrade(score, convert))
      }
    }
  }
  entry.rules = source
}

// 清空课程成绩。
function clearCourseGrade(record) {
  record.status = 0
  record.grade = ''
  record.credit = 0
  delete record.score
  delete record.letterGrade
  delete record.gradeMode
  delete record.standaloneGrade
  delete record.unlinkedGrade
}

// 解码已保存的数据。
function decode(source, persistRepair) {
  const data = JSON.parse(source)
  if (!data || data.version !== 1) throw new Error('请粘贴有效的学业数据备份')
  const validSeason = typeof data.currentTerm === 'string' && /^[0-3]-(秋季|冬季|春季|夏季)$/.test(data.currentTerm)
  const legacyTerm = Number.isInteger(data.currentTerm) && data.currentTerm >= 0 && data.currentTerm < 8
  if (data.currentTerm !== null && !validSeason && !legacyTerm) {
    throw new Error('备份中的当前学期无效')
  }
  const majorId = data.major ?? 'finance'
  if (!Object.hasOwn(GPAwayMajors, majorId)) throw new Error('备份中的专业无效')
  let repaired = migrateEconomics(data, majorId)
  const restored = defaults()
  if (data.major) restored.major = majorId
  if (typeof data.majorChange === 'string') restored.majorChange = data.majorChange
  if (Number.isInteger(data.enrollmentYear)) restored.enrollmentYear = data.enrollmentYear
  if (typeof data.followWkuCalendar === 'boolean') restored.followWkuCalendar = data.followWkuCalendar
  if (Number.isInteger(data.studyYear) && data.studyYear >= 0 && data.studyYear <= 3) restored.studyYear = data.studyYear
  // 备份解码只读当前副本，不能借用另一个账号的目录外课号，也不能改动正在展示的账号。
  const planner = typeof GPAwayTermPlanner === 'undefined' ? null : GPAwayTermPlanner
  const extras = {}
  let discarded = false
  if (planner) {
    if (data.kwCourseMeta && typeof data.kwCourseMeta === 'object' && !Array.isArray(data.kwCourseMeta)) {
      for (const [id, value] of Object.entries(data.kwCourseMeta)) {
        const entry = planner.courseMetadata(id, value || {})
        if (entry) extras[id] = entry
      }
    }
    const approvals = planner.sanitizeApprovals(data.advisorApprovals)
    if (Object.keys(approvals).length) restored.advisorApprovals = approvals
    if (Array.isArray(data.kwPendingCourses)) {
      const pending = data.kwPendingCourses.slice(0,250).map(planner.pendingCourse)
        .filter(row => row && planner.resolveTermKey(restored,row.termCode))
      if (pending.length) restored.kwPendingCourses = pending
    }
    if (data.termPlans) {
      restored.termPlans = planner.sanitizeTermPlans(data.termPlans)
      for (const bucket of Object.values(restored.termPlans)) {
        bucket.gpawayTermKey = planner.resolveTermKey(restored, bucket.termCode)
      }
    }
    if (data.kwStarredSections || data.starredSections) {
      restored.kwStarredSections = planner.sanitizeFavorites(data.kwStarredSections, data.starredSections)
    }
  }
  // 旧版本转回原专业后，原来的选修位置仍可能带有专业前缀。
  // 若学生已在相同位置另选课程，保留现有选择，历史记录独立存放。
  // 组合通识课的两门成员共用一个位置，不能只比较单个成员的完整编号。
  const residentSlots = new Set([...Object.keys(data.US?.records || {}),
    ...Object.values(data.registrations || {}).filter(Array.isArray).flat()]
    .filter(id => typeof id === 'string').map(id => id.split('::')[0]))
  const prefix = 'retained:' + majorId + ':'
  function resolveCourseId(id) {
    if (typeof id !== 'string') return null
    if (id.startsWith(prefix) && findCourse('US', id, majorId, extras)) {
      const slot = id.slice(prefix.length)
      const base = slot.split('::')[0]
      if (!residentSlots.has(base)) return slot
      let n = 1
      while (residentSlots.has('retained:' + majorId + '~' + n + ':' + base)) n++
      return 'retained:' + majorId + '~' + n + ':' + slot
    }
    if (findCourse('US', id, majorId, extras)) return id
    if (!planner) return null
    const code = planner.normalizeCourseCode(id)
    const meta = planner.courseMetadata(code)
    if (!meta) return null
    if (!findCourse('US', code, majorId, extras)) {
      const sections = Object.values(restored.termPlans || {}).flatMap(t => planner.getActivePlan(restored, t.termCode)?.sections || [])
      extras[code] = planner.courseMetadata(code, sections.find(s => s.courseCode === code))
    }
    repaired = true
    return code
  }
  if (data.registrations) {
    restored.registrations = {}
    for (const [term, ids] of Object.entries(data.registrations)) {
      if (!/^[0-3]-(春季|秋季|夏季|冬季)$/.test(term) || !Array.isArray(ids)) {
        if (persistRepair) { discarded = repaired = true; continue }
        throw new Error('注册课程备份无效')
      }
      const validIds = []
      for (const rawId of ids) {
        const id = resolveCourseId(rawId)
        if (id) validIds.push(id)
        else if (persistRepair) discarded = repaired = true
        else throw new Error('注册课程备份无效')
      }
      restored.registrations[term] = [...new Set(validIds)]
    }
  }
  const registered = new Set(Object.values(restored.registrations || {}).flat())
  restored.currentTerm = data.currentTerm
  for (const system of ['US', 'China']) {
    const entry = data[system]
    if (!entry || typeof entry.rules !== 'string' || entry.rules.length > 4000 ||
        !entry.records || typeof entry.records !== 'object' || Array.isArray(entry.records)) {
      throw new Error(system + ' 备份结构无效')
    }
    for (const [rawId, record] of Object.entries(entry.records)) {
      // Older imports may lack attendance counters. Missing means zero, never completed hours.
      if (record && typeof record === 'object' && !Array.isArray(record)) {
        for (const field of ['visits', 'minutes']) {
          if (!Object.hasOwn(record, field)) { record[field] = 0; repaired = true }
        }
      }
      if (record && record.status === 3) { record.status = 0; repaired = true }
      const id = system === 'US' ? resolveCourseId(rawId) : rawId
      const course = id && findCourse(system, id, majorId, extras)
      if (!course || !recordValid(record) || Object.hasOwn(restored[system].records, id)) {
        if (persistRepair) { discarded = repaired = true; continue }
        throw new Error(system + ' 课程记录无效：' + rawId)
      }
      const clean = emptyRecord()
      Object.keys(clean).forEach(key => { clean[key] = record[key] })
      if (canEditCourseIdentity(course) || course.alternatives?.length) {
        for (const [field, limit] of [['courseName', 80], ['courseCode', 32]]) {
          if (typeof record[field] === 'string') clean[field] = record[field].trim().slice(0, limit)
        }
      }
      if (canEditCourseIdentity(course) && Number.isFinite(record.courseCredits) &&
          record.courseCredits >= 1 && record.courseCredits <= 12) {
        clean.courseCredits = record.courseCredits
      }
      Object.assign(clean, gradeFields(record))
      if (Retakes.terms.includes(record.syncTerm)) clean.syncTerm = record.syncTerm
      if (system === 'US') {
        if (clean.syncTerm && record.scheduleLookup) {
          const hint = planner?.pluginScheduleHint(record.scheduleLookup)
          if (hint && (!hint.termCode || planner.resolveTermKey(restored, hint.termCode) === clean.syncTerm)) {
            if (!clean.grade && clean.status !== 2) clean.scheduleLookup = hint
            else if (hint.termCode) clean.scheduleLookup = {courseCode:hint.courseCode,termCode:hint.termCode}
          }
        }
        const saved = record.unlinkedGrade
        if (saved && typeof saved.grade === 'string' && saved.grade.length <= 32 && [0, 1, 2].includes(saved.credit)) {
          clean.unlinkedGrade = gradeFields(saved)
        }
        if (hasCourseGrade(clean) && !registered.has(id)) {
          if (!restored.registrations || record.standaloneGrade === true) {
            // Transcript-only backups predate registration lists.
            clean.standaloneGrade = true
          } else {
            // Old removals left the grade behind. Preserve it separately because
            // older backups also allowed a minor grade to be entered independently.
            const archived = gradeFields(clean)
            clearCourseGrade(clean)
            clean.unlinkedGrade = archived
            clearCourseGrade(record)
            record.unlinkedGrade = archived
            repaired = true
          }
        }
      }
      if (record.retakes != null) {
        const registeredTerms = Retakes.terms.filter(t => restored.registrations?.[t]?.includes(id))
        if (!Array.isArray(record.retakes) || (system === 'US' && record.retakes.length >= registeredTerms.length)) {
          throw new Error('重修记录与注册学期不符')
        }
        clean.retakes = record.retakes.map((item,i) => {
          if (!item || !Retakes.terms.includes(item.term) ||
              (i && Retakes.terms.indexOf(item.term) <= Retakes.terms.indexOf(record.retakes[i-1].term)) ||
              (system === 'US' && item.term !== registeredTerms[registeredTerms.length - record.retakes.length + i]) ||
              typeof item.grade !== 'string' || item.grade.length > 32 || ![0,1,2].includes(item.credit)) {
            throw new Error('重修记录无效')
          }
          return { term:item.term, ...gradeFields(item), ...(item.syncTerm===item.term ? {syncTerm:item.term} : {}) }
        })
      }
      restored[system].records[id] = clean
    }
    applyGradeRules(restored[system], system, entry.rules)
  }
  if (planner && restored.termPlans) {
    for (const bucket of Object.values(restored.termPlans)) {
      const ids = restored.registrations?.[bucket.gpawayTermKey] || []
      const registered = new Map(ids.map(id => [planner.normalizeCourseCode(
        restored.US.records[id]?.courseCode || findCourse('US', id, majorId, extras)?.code || id), id]))
      for (const plan of bucket.plans) for (const sec of plan.sections) {
        const id = registered.get(sec.courseCode)
        if (id) sec.registrationId = id
        else delete sec.registrationId
      }
    }
  }
  if (Object.keys(extras).length) restored.kwCourseMeta = extras
  if (repaired) persistRepair?.(restored, discarded)
  return restored
}

// 换专业保留所有修读、选修草稿与归档记录。不同方案里的通用位置不能按相同编号直接合并。
function forMajor(source, major, majorChange) {
  // 先还原旧备份中的重名选修位置，再生成新专业的登记键，避免同名键相互覆盖。
  const data = decode(JSON.stringify(source))
  const originalMajor = data.major || 'finance'
  if (!Object.hasOwn(GPAwayMajors, major) || major === originalMajor) throw new Error('请选择不同的专业。')
  const extras = data.kwCourseMeta || {}
  const registrations = data.registrations || {}
  const ids = new Map()
  for (const id of new Set([...Object.values(registrations).flat(), ...Object.keys(data.US.records)])) {
    const original = findCourse('US', id, originalMajor, extras)
    const replacement = findCourse('US', id, major, extras)
    const shared = replacement && (replacement === original ||
      (original?.code === id && replacement.code === id && !original.plannedElective && !replacement.plannedElective))
    ids.set(id, id.startsWith('retained:') || shared ? id : 'retained:' + originalMajor + ':' + id)
  }
  const records = Object.fromEntries(Object.entries(data.US.records).map(([id, record]) => [ids.get(id), record]))
  const next = { ...data, major, majorChange, US: { ...data.US, records },
    registrations: Object.fromEntries(Object.entries(registrations).map(([term, list]) => [term, list.map(id => ids.get(id))])) }
  // 与备份恢复共用映射逻辑，立即更新转回专业的选修位置和课表中的登记 ID。
  return decode(JSON.stringify(next))
}

module.exports = { statuses, creditOptions, getRecord, load, save, decode, forMajor, clearCourseGrade, canEditCourseIdentity, isPlannedElective, convertScore, applyGradeRules,
  courseDataCurrent: () => wx.isCurrent(KEY) }
    return module.exports
  })((name => name === '../data/plan' ? plan : rules), storage)
  const readRecord = store.getRecord
  // 判断是否已有成绩。
  const hasCourseGrade = record =>
    [record.score, record.letterGrade, record.grade].some(value => typeof value === 'string' && value.trim() !== '')
  // 获取当前学期标识。
  const currentTermKey = data => typeof data.currentTerm === 'number'
    ? Math.floor(data.currentTerm / 2) + (data.currentTerm % 2 ? '-春季' : '-秋季')
    : data.currentTerm
  // 确定修读状态。
  const courseStatus = (data, system, id, record) => {
    if (system === 'China') {
      if (id === 'policy' && !(record.visits >= 12 && record.minutes >= 1350)) return record.status ? 1 : 0
      return hasCourseGrade(record) ? 2 : record.status
    }
    if (hasCourseGrade(record)) return 2
    const term = data.registrations
      ? Object.keys(data.registrations).find(key => data.registrations[key].includes(id))
      : data.US.records[id]?.status === 1 ? '0-秋季' : undefined
    if (!term) return 0
    if (term !== currentTermKey(data)) return 3
    // A Timeline plan and a registered class that has not started are both planned.
    const planner = typeof window !== 'undefined' && window.GPAwayTermPlanner
    const original = data.US?.records?.[id]
    if (original?.syncTerm === term && planner?.plannedInCurrentTerm) {
      const sections = planner.scheduledFor(data,term).flatMap(p => p.sections)
        .filter(s => (s.registrationId || s.courseCode) === id)
      if (sections.length && sections.every(s => planner.plannedInCurrentTerm(s,original,term))) return 3
    }
    return 1
  }
  store.statuses[2] = '已修'
  store.statuses[3] = '计划中'
  // 读取课程记录。
  store.getRecord = (data, system, id, term) => {
    const raw = readRecord(data, system, id)
    const record = Retakes.view(raw, term)
    if (term && record.retakeTerm === term && !hasCourseGrade(record)) {
      return { ...record, status: term === currentTermKey(data) ? 1 : 3, confirmed:true }
    }
    return { ...record, status: courseStatus(data, system, id, record), confirmed: true }
  }
  const dependencies = { '../data/plan': plan, './store': store, './rules': rules }
  const progress = ((require) => {
    const module = { exports: {} }
    const plan = require('../data/plan')
const { getRecord, statuses } = require('./store')
const { parseRules, matchGrade } = require('./rules')

// 获取已记录分数。
function recordedScore(record) {
  return [record.score, record.grade].find(value =>
    /^\d+(?:\.\d+)?$/.test(value) && Number(value) <= 100
  ) || ''
}

// 计算课程结果。
function courseResult(record, rules, course = {}) {
  course={...course,...courseFlags({...course,courseCode:record.courseCode || course.courseCode})}
  const grade = record.status === 2 ? String(record.grade || '').trim().toUpperCase() : ''
  const rule = grade ? matchGrade(rules, grade) : null
  const order = ['F','D-','D','D+','C-','C','C+','B-','B','B+','A-','A','A+']
  const letter = rule && /^\d/.test(grade)
    ? rules.find(r => order.includes(r.key) && r.point === rule.point)?.key : grade
  const minimum = String(course.minimum || course.requirement || record.requirement || '').match(/^(?:≥|>=)?\s*([A-D][+-]?)$/)?.[1]
  const policyOK = course.id !== 'policy' || (record.visits >= 12 && record.minutes >= 1350)
  const valid = Boolean(grade && (rule || ['D-','D+','C-'].includes(grade)))
  const passed = valid && !['F','W','NP','I'].includes(grade) && letter !== 'F' && rule?.earnsCredit !== false
  const requirementMet = passed && policyOK && ((course.minimum || course.requirement || record.requirement) !== 'P' || letter === 'P') && (!minimum || order.indexOf(letter) >= order.indexOf(minimum))
  return {
    point: course.countsCredits === false || course.countsGpa === false || ['P','W','NP','I'].includes(grade) ? null : rule?.point ?? null,
    earnsCredit: course.countsCredits !== false && passed && policyOK,
    requirementMet,
    needsRetake: Boolean(grade && (Retakes.eligible(record,rules,matchGrade) || (passed && !requirementMet))),
    unmatched: Boolean(grade && !rule && course.countsGpa !== false)
  }
}

// 构建课程展示数据。
function courseViews(data, system) {
  const rules = parseRules(data[system].rules)
  return plan[system].map(course => {
    const members = course.geGroup ? electiveMembers(data, course.id) : []
    if (members.length) {
      const { pair } = members[0].course
      const parts = pair.courses.map(part => {
        const member = members.find(item => item.course.code === part.code)
        const record = member && getRecord(data, system, member.id)
        return {
          credits: part.credits,
          code: part.code,
          status: record?.status ?? 0,
          score: record?.status === 2 ? recordedScore(record) : '',
          letter: record?.status === 2 ? (record.letterGrade || record.grade) : '',
          ...(record ? courseResult({ ...record, credit: 0 }, rules, { ...course, automaticCredit: false }) :
            { point: null, earnsCredit: false, unmatched: false })
        }
      })
      const completed = parts.every(part => part.earnsCredit)
      const requirementMet = parts.every(part => part.requirementMet)
      const status = parts.some(p => p.status === 1) ? 1 : parts.some(p => p.status === 3) ? 3 :
        parts.every(p => p.status === 2) ? 2 : 0
      const unmet = !requirementMet && (status === 2 || (status === 0 && parts.some(p => p.status === 2)))
      return {
        ...course, confirmed: true, courseName: pair.title,
        courseCodes: pair.courses.map(part => part.code),
        credits: pair.credits, countedCredits: pair.credits, status, statusText: unmet ? '未满足' : statuses[status],
        earnsCredit: completed, requirementMet, point: null, pointText: '—', gradeParts: parts
      }
    }
    const record = getRecord(data, system, course.id)
    const result = courseResult(record, rules, course)
    const credits = enrolledCredits(data, course, record) ?? course.credits
    const flags=courseFlags({...course, ...record})
    return Object.assign({}, course, record, result, flags, {
      credits,
      requirement: course.requirement || record.requirement,
      countedCredits: flags.countsCredits === false ? 0 : credits,
      statusText: result.needsRetake ? '重修' : record.confirmed ? statuses[record.status] : '待核对',
      pointText: result.point === null ? '—' : result.point.toFixed(2)
    })
  })
}

// 汇总统计。
function summarize(courses, gradeTotals) {
  let total = 0
  let completed = 0
  let fulfilled = 0
  let inProgress = 0
  let weighted = 0
  let gpaCredits = 0
  let unmatched = 0
  const seen=new Set()
  let plannedTotal = 0
  courses.forEach(course => {
    const credits = course.countedCredits === undefined ? course.credits : course.countedCredits
    if (![credits,course.credits].every(v=>Number.isFinite(v)&&v>=0)) { unmatched++; return }
    const code=String(course.courseCode || course.code || '').toUpperCase().replace(/\s/g,'')
    if (/^[A-Z]+\d{4}[A-Z]?$/.test(code)) {
      if (seen.has(code)) return
      seen.add(code)
    }
    plannedTotal += course.credits
    total += credits
    if (course.earnsCredit) completed += credits
    if (course.requirementMet ?? course.earnsCredit) fulfilled += credits
    if (course.status === 1) inProgress += course.gradeParts
      ? course.gradeParts.reduce((sum, part) => sum + (part.status === 1 ? part.credits : 0), 0) : credits
    for (const part of course.gradeParts || [{ ...course, credits }]) {
      if (!Number.isFinite(part.credits) || part.credits<0) { unmatched++; continue }
      if (Number.isFinite(part.point)) {
        gpaCredits += part.credits
        weighted += part.point * part.credits
      }
      if (part.unmatched) unmatched += 1
    }
  })
  const gpa = gpaCredits ? weighted / gpaCredits : null
  if (gradeTotals) Object.assign(gradeTotals, { qualityPoints: weighted, gradedCredits: gpaCredits, gpa })
  return {
    total, completed, inProgress, gpa, unmatched, plannedTotal,
    remaining: Math.max(0,total - fulfilled),
    percent: total ? Math.min(100,Math.round(fulfilled / total * 100)) : 0,
    gpaText: gpa === null ? '—' : gpa.toFixed(2)
  }
}

module.exports = { courseViews, courseResult, summarize, recordedScore }
    return module.exports
  })(name => dependencies[name])
  return { plan, useMajor, getMajor, useCourseMeta, findCourse, electiveComponent, electiveMembers, ...rules, ...store, ...progress, storage, unmodifiedRecord:readRecord, hasCourseGrade, courseStatus, currentTermKey, referenceRules: policy.referenceRules }
})();
(() => {
  'use strict'

  const { plan, findCourse, electiveComponent, electiveMembers, courseViews, summarize, recordedScore, getRecord, parseRules, decode, canEditCourseIdentity, isPlannedElective } = Core
  const systems = { US: '美方', China: '中方' }
  const registrationSeasonGroups = [
    { name: '大学期', seasons: ['秋季', '春季'] },
    { name: '小学期', seasons: ['冬季', '夏季'] }
  ]
  // 统一课程编号。
  const normalizeCode = value => String(value || '').toUpperCase().replace(/\s+/g, '')
  // 生成课程索引键。
  const courseKey = code => normalizeCode(code).replace(/^ECO(?=\d)/, 'ECON')
  const catalogByCode = new Map(Object.entries(courseCatalog).map(([code, entry]) => [courseKey(code), entry]))
  const majorCourseByCode = new Map(Object.values(GPAwayMajors).flatMap(major =>
    Object.values(major.terms || {}).flat().filter(([code]) => /^[A-Z]+ \d{4}[A-Z]?$/.test(code))
      .map(([code, name]) => [courseKey(code), name])))
  const minorCourseByCode = new Map(minorPlans.flatMap(minor => minor.groups.flatMap(group =>
    (group.courses || []).map(([code, name, credits]) => [courseKey(code), [name, credits]]))))
  // 查询页面元素。
  const $ = id => document.getElementById(id)
  // 移动端只重置当前内容区，切换视图时不滑动整个页面。
  function resetPageScroll() {
    if (!phoneLayout.matches) return window.scrollTo(0, 0)
    const pane = page === 'courses'
      ? ($('course-list').hidden ? $('course-search-results') : $('course-list'))
      : document.querySelector('#app-shell > main')
    if (pane) pane.scrollTop = 0
  }
  // 读取当前搜索条件。
  const currentSearch = () => $(system === 'China' ? 'china-course-search' : 'course-search')
  // 转义显示文本。
  const escape = value => String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character])
  // 映射状态样式。
  const statusClass = status => ['', ' in-progress', ' complete', ' scheduled'][status] || ''
  const disclosureLabel = '<span class="expand-label" aria-hidden="true"><span class="when-closed">展开</span><span class="when-open">收起</span></span>'
  // 生成单行内容。
  const line = (label, value) => `<div class="line-item"><span>${label}</span><strong>${value}</strong></div>`
  // 格式化学期名称。
  const termLabel = term => term.year + ' · ' + term.season
  const defaultGroups = {
    // 计算美方成绩。
    get US() { return [...plan.years.map((_, index) => 'year-' + index), ...plan.semesters.map(term => 'term-' + term.index)] },
    China: plan.categories.map((_, index) => 'category-' + index)
  }
  const courseDisclosure = { US: new Set(defaultGroups.US), China: new Set(defaultGroups.China) }
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const phoneLayout = matchMedia('(max-width: 760px)')
  const folding = new WeakMap()

  let data = Core.load()
  Core.useMajor(data.major)
  courseDisclosure.US = new Set(defaultGroups.US)
  const appPages = ['home', 'courses', 'analysis', 'favorites', 'settings', 'calendar', 'keanwise']
  let page = 'analysis'
  let system = 'US', chinaGuide = false
  let activeCourse = null
  let editTerm
  let identityOnly = false
  let gradeMode = 'letter'
  let activeRules = null
  let pendingImport = null
  let importSequence = 0
  let registrationTerm = Core.currentTermKey(data) || '0-秋季'
  // Browsing a semester is shared by the three screens, independent of the student's current academic term.
  let browsingTerm = ''
  function selectPlanningTerm(value) {
    const planner=window.GPAwayTermPlanner
    if(!planner || !value || typeof value!=='string')return
    const relative=value.replace(/^REG:/,'')
    const key=Retakes.terms.includes(relative)?relative:planner.resolveTermKey(data,value)
    if(!key)return
    registrationTerm=key
    browsingTerm=planner.calendarTermCode(data,key,planner.canonicalTerm(value)||browsingTerm)||'REG:'+key
    window.GPAwayCalendarPlanner?.selectTerm?.(browsingTerm)
  }
  window.__gpawaySelectPlanningTerm=selectPlanningTerm
  window.__gpawayPlanningTerm=()=>browsingTerm
  let usView = 'registered'
  let selectedMinor = ''
  let pendingRemoval
  const selectedRegistrations = new Set()
  const selectedElectives = new Map()
  const removalWords = ['amber', 'breeze', 'cedar', 'coral', 'fern', 'harbor', 'maple', 'pearl', 'river', 'willow']
  let toastTimer
  let toastVersion = 0
  const revealing = new WeakMap()
  const closing = new WeakMap()
  const motionTokens = new Map()
  // 读取动画配置。
  function readMotionTokens() {
    const style = getComputedStyle(document.documentElement)
    for (const token of ['ease-out', 'ease-in', 'dialog-enter-scale', 'dialog-exit-scale',
      'dialog-enter-duration', 'dialog-exit-duration', 'page-enter-duration', 'page-enter-offset']) {
      motionTokens.set(token, style.getPropertyValue('--' + token).trim())
    }
  }
  readMotionTokens()
  for (const query of ['(max-width: 760px)', '(max-width: 1180px)', '(max-width: 1400px) and (any-pointer: coarse)']) {
    matchMedia(query).addEventListener('change', readMotionTokens)
  }
  // 读取动画属性。
  const motionValue = name => motionTokens.get(name)
  // 将动画参数转为数值。
  const motionNumber = name => parseFloat(motionValue(name))
  const preparedPages = new Set()
  const registrationTemplates = new Map()
  const catalogTemplates = new Map()
  let mountedRegistrationTemplate
  let warmPending = false

  // 执行进入过渡。
  function enter(element, distance = 12) {
    const previous = revealing.get(element)
    const live = previous?.playState === 'running' ? getComputedStyle(element) : null
    const start = live && { opacity: live.opacity, translate: live.translate, scale: live.scale }
    previous?.cancel()
    if (reducedMotion.matches) return
    const sheet = element instanceof HTMLDialogElement
    const translation = Math.min(distance, motionNumber('page-enter-offset'))
    const startFrame = sheet
      ? { opacity: .58, scale: motionValue('dialog-enter-scale') }
      : { opacity: distance ? .83 : .65, translate: `0 ${translation}px` }
    const endFrame = sheet ? { opacity: 1, scale: 1 } : { opacity: 1, translate: '0 0' }
    const animation = element.animate([start || startFrame, endFrame], {
      duration: motionNumber(sheet ? 'dialog-enter-duration' : 'page-enter-duration'), easing: motionValue('ease-out')
    })
    revealing.set(element, animation)
    return animation
  }

  // 执行退出过渡。
  function exit(element, duration, frame) {
    const visual = getComputedStyle(element)
    const start = { opacity: visual.opacity, translate: visual.translate, scale: visual.scale }
    revealing.get(element)?.cancel()
    if (reducedMotion.matches) return
    return element.animate([start, frame], { duration, easing: motionValue('ease-in'), fill: 'forwards' })
  }

  // 关闭对话框。
  function closeDialog(dialog) {
    if (!dialog?.open) return
    const settingsTransition = window.__gpawayCloseSettingsDetail?.(dialog)
    if (settingsTransition) return settingsTransition
    if (closing.has(dialog)) return closing.get(dialog)
    if (reducedMotion.matches) {
      revealing.get(dialog)?.cancel()
      dialog.close()
      return
    }
    const animation = exit(dialog, motionNumber('dialog-exit-duration'), { opacity: 0, scale: motionValue('dialog-exit-scale') })
    dialog.dataset.closing = 'true'
    const done = animation.finished.catch(() => {}).then(() => {
      if (dialog.open) dialog.close()
      animation.cancel()
      delete dialog.dataset.closing
      closing.delete(dialog)
    })
    closing.set(dialog, done)
    return done
  }

  // 关闭动画期间可能已退出或更换账号，不能把上次操作的提示和撤销动作带入新页面。
  async function closeForCurrentAccount(dialog) {
    const account = window.__gpawayActiveAccount
    await closeDialog(dialog)
    return account === window.__gpawayActiveAccount
  }

  // 播放课程完成动效。
  function celebrateCourseCompletion() {
    if (reducedMotion.matches) return
    document.querySelector('.course-confetti')?.remove()
    const confetti = document.createElement('canvas')
    const context = confetti.getContext('2d')
    if (!context) return
    confetti.className = 'course-confetti'
    confetti.setAttribute('aria-hidden', 'true')
    document.body.append(confetti)
    const { width, height } = confetti.getBoundingClientRect()
    const density = Math.min(devicePixelRatio, 1.5)
    confetti.width = Math.round(width * density)
    confetti.height = Math.round(height * density)
    context.scale(density, density)

    // Simulate in viewport units so the two bursts reach the center on wide and narrow screens.
    const particles = Array.from({ length: 96 }, (_, index) => {
      const right = index % 2
      const angle = .35 + Math.random() * .9
      const speed = 1.45 + Math.random() * 1.25
      return {
        x: right ? 1 : 0,
        y: .81 + Math.random() * .085,
        vx: (right ? -1 : 1) * Math.cos(angle) * speed,
        vy: -Math.sin(angle) * speed,
        delay: Math.random() ** 2 * .25,
        drag: .36 + Math.random() * .42,
        phase: Math.random() * Math.PI * 2,
        spin: (Math.random() - .5) * 12,
        flutter: 7 + Math.random() * 10,
        size: 3 + Math.random() * 5,
        front: ['#333', '#707070', '#b5b5b5', '#f4f4f4'][index % 4]
      }
    })
    const start = performance.now()
    let previousTime = start
    // 处理当前帧。
    function frame(now) {
      if (!confetti.isConnected) return
      const elapsed = (now - start) / 1000
      const dt = Math.min((now - previousTime) / 1000, .033)
      previousTime = now
      context.clearRect(0, 0, width, height)
      let active = false
      for (const piece of particles) {
        const age = elapsed - piece.delay
        if (piece.y > 1.04 && piece.vy > 0) continue
        active = true
        if (age < 0) continue

        // Gravity and quadratic drag, with projected area changing as the paper flips.
        const flip = Math.cos(piece.phase + age * piece.flutter)
        const air = piece.drag * (.65 + Math.abs(flip) * .7) * Math.hypot(piece.vx, piece.vy)
        const sway = Math.sin(piece.phase + age * piece.flutter * .8) * .38
        piece.vx += (sway - air * piece.vx) * dt
        piece.vy += (1.02 - air * piece.vy) * dt
        piece.x += piece.vx * dt
        piece.y += piece.vy * dt

        context.save()
        context.translate(piece.x * width, piece.y * height)
        context.rotate(piece.phase + piece.spin * age)
        context.scale(Math.max(.12, Math.abs(flip)), 1)
        context.fillStyle = flip < 0 ? '#969696' : piece.front
        context.fillRect(-piece.size / 2, -piece.size * .75, piece.size, piece.size * 1.5)
        context.restore()
      }
      if (active && elapsed < 4.5) requestAnimationFrame(frame)
      else confetti.remove()
    }
    requestAnimationFrame(frame)
  }

  // 切换详情显示。
  function toggleDetails(details) {
    const opening = !(folding.get(details)?.opening ?? details.open)
    if (opening && (details.dataset.overview || details.classList.contains('registration-year'))) {
      const peers = details.dataset.overview ? document.querySelectorAll('[data-overview]') : details.parentElement.children
      for (const other of peers) {
        if (other !== details && (folding.get(other)?.opening ?? other.open)) {
          animateDetails(other, false)
        }
      }
    }
    animateDetails(details, opening)
  }

  // 执行详情动画。
  function animateDetails(details, opening) {
    const height = details.getBoundingClientRect().height
    const previous = folding.get(details)
    previous?.animation.cancel()
    if (reducedMotion.matches) {
      details.open = opening
      details.removeAttribute('data-folding-closed')
      details.style.overflow = ''
      folding.delete(details)
      return
    }
    details.open = true
    details.style.overflow = 'hidden'
    const target = opening ? details.getBoundingClientRect().height :
      details.querySelector('summary').getBoundingClientRect().height +
      parseFloat(getComputedStyle(details).borderTopWidth) + parseFloat(getComputedStyle(details).borderBottomWidth)
    details.toggleAttribute('data-folding-closed', !opening)
    const animation = details.animate([{ height: height + 'px' }, { height: target + 'px' }], {
      duration: motionNumber('page-enter-duration') + 60, easing: motionValue('ease-out')
    })
    folding.set(details, { opening, animation })
    // 处理动画结束。
    animation.onfinish = () => {
      if (folding.get(details)?.animation !== animation) return
      details.open = opening
      details.removeAttribute('data-folding-closed')
      details.style.overflow = ''
      folding.delete(details)
    }
  }

  // 打开课程视图。
  function startCourses(key) {
    if (page === 'courses') rememberGroups()
    system = key
    chinaGuide = false
    chinaForecast = false
    if (key === 'US') {
      usView = 'registered'
      if(!browsingTerm) registrationTerm = Core.currentTermKey(data) || '0-秋季'
      currentSearch().value = ''
    }
    courseDisclosure[key] = new Set(defaultGroups[key])
    if (page === 'courses') renderCourses(true)
    else openPage('courses')
    window.__gpawaySetAppPath?.(key === 'China' ? '/app/courses/china' : '/app/courses/us/registered')
    window.__gpawaySafeFocus?.(currentSearch(), { preventScroll: true })
  }

  // 生成提示信息。
  function message(id, text) {
    const element = $(id)
    const appearing = element.hidden && text
    element.textContent = text
    element.hidden = !text
    if (appearing) enter(element, 4)
  }

  // 渲染临时提示。
  function renderToast(text, undo) {
    if (window.__gpawayRenderToast) {
      window.__gpawayRenderToast(text, undo)
      return
    }
    const toast = $('toast')
    toast.textContent = text
    if (undo) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'toast-undo'
      button.textContent = '撤销'
      button.addEventListener('click', undo, { once: true })
      toast.append(button)
    }
  }

  // 以实际显示的语言估算阅读时间。短提示仍停留 2.4 秒，长提示最多 8 秒。
  function toastDuration(message) {
    const text = String(message || '')
    const ideographs = text.match(/[\u3400-\u9fff]/g)?.length || 0
    return Math.min(8000, Math.max(2400, text.length * 50 + ideographs * 100))
  }

  function dismissToast() {
    toastVersion++
    clearTimeout(toastTimer)
    renderToast('')
    $('toast').classList.remove('is-entering', 'is-leaving')
  }

  // 输入框与普通提示相交时，继续输入即可看清内容。保留需要用户操作的撤销按钮。
  function uncoverField({target}) {
    if (!target.matches?.('input, textarea, select, [contenteditable]')) return
    const toast = $('toast')
    if (!toast?.firstChild || toast.querySelector('button')) return
    const field = target.getBoundingClientRect(), notice = toast.getBoundingClientRect()
    if (field.top < notice.bottom && field.bottom > notice.top &&
        field.left < notice.right && field.right > notice.left) dismissToast()
  }
  document.addEventListener('focusin', uncoverField)
  document.addEventListener('beforeinput', uncoverField)

  // 播报状态变化。
  function announce(text, undo) {
    clearTimeout(toastTimer)
    const toast = $('toast')
    const version = ++toastVersion
    const account = window.__gpawayActiveAccount
    const message = window.GPAwayI18n?.translateText?.(text) ?? text
    renderToast(message, undo && (() => {
      if (version !== toastVersion || account !== window.__gpawayActiveAccount) return
      dismissToast()
      undo()
    }))
    toast.classList.remove('is-leaving', 'is-entering')
    void toast.offsetWidth
    toast.classList.add('is-entering')
    toastTimer = setTimeout(() => {
      toast.classList.replace('is-entering', 'is-leaving')
      toastTimer = setTimeout(dismissToast, reducedMotion.matches ? 0 : 180)
    }, undo ? 8000 : toastDuration(message))
  }

  // 校验课程编号。
  function validateCodes(state, changedUSCode = '') {
    for (const system of ['US','China']) {
      const codes=new Set()
      const ids=new Set(Object.keys(state[system].records))
      if(system==='US') for(const id of Object.values(state.registrations || {}).flat()) ids.add(id)
      for(const id of ids) {
        const record=state[system].records[id]
        const code=courseKey(record?.courseCode || findCourse(system,id,state.major,state.kwCourseMeta || {})?.code)
        if (!/^[A-Z]+\d{4}[A-Z]?$/.test(code)) continue
        // 旧选修位置允许保留原有重复成绩，但新填写的课号仍要与历史课号核对。
        if (system === 'US' && code !== changedUSCode && /^retained:[^:]+~\d+:/.test(id)) continue
        if (codes.has(code)) throw Error('课程编号重复，请核对 '+code)
        codes.add(code)
      }
    }
  }
  // 保存学业数据。
  window.__gpawayAcceptPlan=(owner,result)=>{
    try {
      const accepted = window.__gpawayCloud?.acceptPlan(owner,result.revision,()=>saveData(result.state,true))
      if (accepted) window.GPAwayPlannerBridge?.notifyDataChanged()
      return accepted
    } catch { return false }
  }
  function saveData(next, fromServer=false) {
    try {
      Core.save(next, data.majorChange || '')
      if (!fromServer && window.__gpawayActiveAccount?.cloud) window.__gpawayCloud?.save()
    } catch (error) {
      if (error.name === 'MajorChangedError') throw error
      throw new Error('浏览器无法保存记录。请检查本地存储权限或空间。')
    }
    if (next.major !== data.major) {
      Core.useMajor(next.major)
      courseDisclosure.US = new Set(defaultGroups.US)
      selectedMinor = ''
      resetCourseDrafts()
    }
    data = next
    Core.useCourseMeta(data)
    preparedPages.clear()
    registrationTemplates.clear()
    catalogTemplates.clear()
    searchIndex = undefined
    message('storage-warning', '')
  }

  // 更新学业数据。
  function updateData(change) {
    const next = JSON.parse(JSON.stringify(data))
    change(next)
    saveData(next)
  }

  // 打开指定页面。
  function openPage(next, termCode) {
    if (!appPages.includes(next)) return
    if (next === 'home') next = 'analysis'
    if (page === next && !termCode) return
    if(page==='analysis') $('analysis-page').firstElementChild?.closePicker?.()
    if (page === 'courses') rememberGroups()
    page = next
    for (const name of appPages) {
      $(name + '-page').hidden = name !== next
    }
    if (next === 'calendar' && termCode) {selectPlanningTerm(termCode);window.GPAwayCalendarPlanner?.selectTerm(termCode)}
    render(termCode)
    if (['calendar','keanwise','favorites','settings'].includes(next)) window.__gpawaySetAppPath?.('/app/' + next)
    for (const button of document.querySelectorAll('nav [data-page]')) {
      if (button.dataset.page === next) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    }
    $('course-navigation').toggleAttribute('data-active', page === 'courses')
    if (page !== 'courses') {
      $('course-navigation').querySelector('[aria-current="page"]')?.removeAttribute('aria-current')
    }
    resetPageScroll()
    if (next !== 'analysis') enter($(next + '-page'))
  }

  // Include completed registrations in GPA only. Degree progress stays plan-based.
  // 合并注册课程成绩。
  function withRegisteredGrades(system, courses) {
    if (system !== 'US') return courses
    const rules = parseRules(data.US.rules)
    const seen = new Set(courses.map(c => c.id))
    for (const c of courses) {
      if (c.gradeParts) for (const member of electiveMembers(data, c.id)) seen.add(member.id)
    }
    const result = courses.slice()
    for (const id of new Set([...Object.values(data.registrations || {}).flat(), ...Object.keys(data.US.records || {}).filter(id=>data.US.records[id].standaloneGrade)])) {
      if (seen.has(id)) continue
      seen.add(id)
      const c = registrationCourse(id)
      if (!c || c.status !== 2 || !courseFlags(c).countsCredits) continue
      const identity=String(c.courseCode || c.code || id).replace(/\s/g,'').toUpperCase()
      const empty=courses.findIndex(p=>!p.grade && String(p.courseCode || p.code || '').replace(/\s/g,'').toUpperCase()===identity)
      const extra={...c,...Core.courseResult(c,rules,c)}
      if(empty>=0) result[empty]=extra
      else result.push(extra)
    }
    return result
  }

  // 构建概览卡片。
  function overviewCard(key, courses, open) {
    const planStats = summarize(courses)
    const title = systems[key] + '课程'
    const isUS = key === 'US'
    const current = Core.currentTermKey(data)
    const currentIds = isUS && current ? registrationData()[current] || [] : []
    const graded = withRegisteredGrades(key, courses)
    const combined=summarize(graded)
    const stats={...planStats,completed:combined.completed,unmatched:combined.unmatched}
    // Term GPA uses each attempt from this term, including individual paired electives.
    const termRules = isUS && current ? parseRules(data.US.rules) : []
    const currentCourses = [...new Set(currentIds)].map(id => registrationCourse(id,current))
      .filter(Boolean).map(c => ({...c,...Core.courseResult(c,termRules,c)}))
    const policy = getRecord(data, 'China', 'policy')
    const detail = isUS ? `
      ${line('当前学期绩点', summarize(currentCourses).gpaText)}
      <p class="field-hint">${current ? escape(registrationTermLabel(current)) : '<button class="inline-link" data-page="settings">设置当前学期</button>'}</p>
      ${line('专业最低绩点', Core.getMajor(data.major).minimum?.toFixed(2) || '见官方计划')}
      <div class="detail-block">
        <h3>各学年学分进度</h3>
        ${plan.years.map(year => {
          const yearly = summarize(courses.filter(course => course.year === year))
          return `<div class="year-line"><div class="year-label"><span>${year}</span><span>${yearly.completed} / ${yearly.total}</span></div>
            <progress value="${yearly.completed}" max="${yearly.total}" aria-label="${year}学分进度"></progress></div>`
        }).join('')}
      </div>` : `
      <div class="detail-block">
        <h3>形势与政策</h3>
        ${line('参加次数', policy.visits + ' / 12 次')}
        ${line('累计时长', policy.minutes + ' / 1350 分钟')}
      </div>`

    return `<section class="card overview-card${isUS ? '' : ' china'}">
      <header class="card-head">
        <h2>${title}</h2>
        <button class="button manage-courses" data-start="${key}" aria-label="管理${title}">管理课程</button>
      </header>
      <div class="overview-content">
        <div class="metrics">
          <div><p class="metric-label">累计绩点</p><p class="metric-value">${summarize(graded).gpaText}</p></div>
          <div><p class="metric-label">已获学分</p><p class="metric-value">${stats.completed} <small>/ ${stats.total}</small></p></div>
        </div>
        <div class="overview-progress" role="progressbar" aria-label="${title}学分完成率"
          aria-valuenow="${Math.min(100, stats.percent)}" aria-valuetext="${stats.percent}%"
          style="--progress: ${Math.min(100, stats.percent)}%">
          <strong>${stats.percent}%</strong><span>完成率</span>
        </div>
      </div>
      <details class="disclosure" data-overview="${key}"${open ? ' open' : ''}>
        <summary><span>学分与学期详情</span><span class="disclosure-control">${disclosureLabel}</span></summary>
        <div class="detail-body">
          ${line('在修学分', stats.inProgress)}
          ${line('剩余学分（含在修）', stats.remaining)}
          ${detail}
          ${stats.unmatched ? `<p class="field-hint">${stats.unmatched} 门课程的成绩待配置绩点规则。</p>` : ''}
        </div>
      </details>
    </section>`
  }

  // 使用本地学业数据回答问题。
  function studyLocalAnswer(question,rows,lang) {
    const credit=globalThis.GPAwayCreator?.creatorReply(question,lang)
    if(credit)return credit
    const q=question.replace(/[\s，。？！?!]/g,'')
    const intent=q.replace(/^(?:你好|您好|嗨)?(?:请问一下|请问|想问一下)?/,'').replace(/[呀啊呢嘛吧~～]+$/,'')
    if(/^(你好|您好|嗨|哈喽|早上好|晚上好|hi|hello)[呀啊~～]*$/i.test(q))
      return '你好，我是 Matins。今天想查课程，还是看看自己的学业进度？'
    if(/^(你是谁|你叫什么名字?|你是什么|你是不是AI|介绍一下你自己|自我介绍一下|你是哪个AI|whoareyou)$/i.test(intent))
      return '我是 Matins，你的学业助手。我可以帮你查课程、解读绩点，也可以根据你的修读记录一起规划下学期的选课。'
    if(/^(你会什么|你(?:都)?(?:能|可以|会)(?:帮我)?(?:做|干|查)什么|你有哪些功能|你有什么用|怎么用你)$/i.test(intent))
      return '我可以帮你核对学分进度、查看课程的先修要求、分析绩点，还能对照培养方案给出选课建议。你可以试着问我：“下学期想修微积分，需要先上哪些课？”'
    if(/^(?:介绍一下GPAway|什么是GPAway|(?:GPAway|这个平台|你们平台|你们|你)(?:平台)?(?:是什么(?:平台)?|是做什么的|是(?:由)?(?:温州肯恩大学|温肯|学校|校方)?(?:官方)?(?:开发|运营|推出|提供)?的?(?:平台|系统|网站|教务系统)?吗|是不是(?:学校|校方)?官方的?(?:平台|系统)?))$/i.test(intent))
      return 'GPAway 是由温州肯恩大学学生个人开发的独立学业规划平台，方便你管理课程、查看绩点和规划学业。GPAway 并非学校官方平台，成绩和毕业资格以学校公布的结果为准。'
    if(/^(?:GPAway)?(?:隐私(?:问题|相关问题|保护|政策)?|个人信息|数据删除|个人数据)(?:怎么处理|找谁|联系谁|怎么联系|如何联系|联系邮箱|邮箱|邮箱是什么|如何反馈|怎么反馈)?$/i.test(intent))
      return '如需咨询隐私问题，或申请查阅、更正、删除个人数据，请发邮件至 privacy@gpaway.cn。请勿在邮件中提供密码或验证码。'
    if(/^(?:GPAway的?)?(?:(?:我想|我要|可以)?(?:如何|怎么|怎样)?(?:联系|找到)(?:GPAway)?(?:平台|你们|你|开发者|作者|客服|技术支持|Amireux|@?matin-lauds)(?:的)?(?:方式|邮箱)?|(?:你们的|开发者的|客服的|技术支持的)?(?:联系方式|联系邮箱|客服邮箱|支持邮箱|客服|技术支持)(?:是什么|是多少)?|(?:如何|怎么|在哪|我要)?(?:反馈问题|反馈Bug|提交建议|报告错误|反馈)|遇到问题找谁)$/i.test(intent))
      return '联系 GPAway 开发者或反馈问题，请发邮件至 support@gpaway.cn。'
    if(/^(?:请问|帮我查一下|列出)?(?:我|本人|当前账号)(?:的)?(?:已)?注册(?:了|的)?(?:课程|课|科目)?(?:有|是)?(?:哪些|什么|哪几门)?(?:课程|课|科目)?$/.test(q)) return '当前账号的注册课程'
    if(!/^(?:请问|帮我查一下|列出)?(?:我|现在|目前|本学期|这学期|的|正在|在|修读|修|上|选了|选修|有|哪些|什么|了|着|都|课程|科目|课|是|哪几门|美方|中方)+$/.test(q) ||
       !/(?:课程|科目|课)$/.test(q) || !/(在修|在上|现在|目前|学期|正在|我的)/.test(q)) return ''
    const groups=['美方','中方'].filter(k=>!/[美中]方/.test(q)||q.includes(k)).map(k=>{
      const list=rows.filter(c=>c.side===k&&c.status===1)
      return list.length ? k+'在修课程（'+list.length+' 门）\n'+list.map(c=>
        [c.name,c.code,c.credits!=null?c.credits+' 学分':''].filter(Boolean).join(' · ')).join('\n') : ''
    })
    return groups.filter(Boolean).join('\n\n') || '暂时没有标记为在修的课程。可以在「注册课程」或中方「课程记录」里核对修读状态。'
  }

  // 生成学业卡片组。
  function studyCardGroup(reply,title,courses){
    if(!courses.length) return
    const group=document.createElement('section')
    group.className='study-courses'
    if(title){
      const h=document.createElement('h3')
      h.textContent=title
      group.append(h)
    }
    for(const c of courses){
      const card=document.createElement('div')
      card.className='study-course-card'
      const body=document.createElement('span')
      const name=document.createElement('strong')
      name.textContent=c.name||c.code
      body.append(name)
      if(c.code){
        const badge=document.createElement('span')
        badge.textContent=c.code
        body.append(badge)
      }
      if(c.credits!=null) body.append(document.createTextNode(' '+c.credits+' 学分'))
      card.append(body)
      group.append(card)
    }
    reply.append(group)
  }

  const studyCatalog=new Map(minorCatalog.map(c=>[courseKey(c.code),[c.title,c.credits,c.en]]))
  // 生成课程摘要行。
  function studyCourseLine(line,rows){
    const match=line.match(/\b([A-Z]{2,6})[\s*-]*(\d{3,4}[A-Z]?)\b/i)
    if(!match) return null
    const key=courseKey(match[1]+match[2])
    const code=key.replace(/^([A-Z]+)(\d)/,'$1 $2')
    const own=rows.find(c=>courseKey(c.code)===key)
    const entry=catalogByCode.get(key)
    const guide=studyCatalog.get(key)
    const minor=minorCourseByCode.get(key)
    const names=[own?.name,entry?.[0],guide?.[0],minor?.[0],majorCourseByCode.get(key),entry?.[2],guide?.[2]].filter(Boolean)
    if(!names.length&&!guide) return null
    // 清理文本。
    const clean=s=>s.replace(/[\s·：:，,。.;；()（）\-*【】「」\x60[\]]/g,'').toUpperCase()
    const rest=clean(line.replace(match[0],'').replace(/^\s*\d+[.、)]/,'').replace(/\d+(?:\.\d+)?\s*学分/g,''))
    if(rest&&!names.some(name=>clean(name)===rest)) return null
    const credits=own?.credits??entry?.[1]??guide?.[1]??minor?.[1]
    return {code,name:names[0]||'课程名称待核实',credits:Number.isFinite(credits)?credits:null}
  }

  // Only interpret emphasis in AI output. Keep model text out of the HTML parser.
  // 追加学业说明。
  function appendStudyText(paragraph,line){
    const text=line.replace(/(?:\\\*){2}/g,'**')
    const parts=/`[^`]+`|(\*{2,4})([^*]+?)\1|\*{4,}/g
    let start=0
    for(const match of text.matchAll(parts)){
      paragraph.append(text.slice(start,match.index))
      if(match[0].startsWith('`')) paragraph.append(match[0])
      else if(match[2]?.trim()){
        const bold=document.createElement('strong')
        bold.textContent=match[2]
        paragraph.append(bold)
      }
      start=match.index+match[0].length
    }
    paragraph.append(text.slice(start))
  }

  // 整理学业分析行。
  function studyRows() {
    const rows=[]
    // 添加当前条目。
    function add(side,c,term){
      if(!c || ![1,2,3].includes(c.status)) return
      const flags=courseFlags(c)
      rows.push({side,status:c.status,name:c.courseName||c.name,code:c.courseCode||c.code,
        credits:c.credits,id:c.id,term,countsCredits:flags.countsCredits,countsGpa:flags.countsGpa,
        grade:c.status===2?(c.letterGrade || c.grade || c.score):undefined})
    }
    for(const [term,ids] of Object.entries(registrationData()))
      for(const id of new Set(ids)) add('美方',registrationCourse(id,term),term)
    for(const c of courseViews(data,'China')) add('中方',c)
    return rows
  }

  function createTranscriptBridge(owner) {
    const service=window.GPAwayTranscript
    const active=()=>window.__gpawayActiveAccount?.keyId===owner
    const tools={
      retakes:Retakes, planner:window.GPAwayTermPlanner, record:Core.unmodifiedRecord,
      hasCourse:id=>!!findCourse('US',id),
      convert:(mark,system)=>syncedGrade(mark,score=>scoreConversion(score,system)),
      lookup(code,used){
        if (/^(CNCC|PE|AE) /.test(code)) return window.__gpawayChinaLookup(code,used)
        const known=window.__gpawayCatalogLookup(code)
        if(known) return known
        const extra=studyCourseLine(code,[])
        return extra && extra.credits!=null ? {...extra,id:extra.code,system:'US'} : null
      }
    }
    // A preview and its undo apply only to this workspace and unchanged local state.
    const bases=new WeakMap()
    let last=null
    return {
      preview(rows){
        if(!active()) throw Error('account')
        const result=service.prepare(data,rows,tools)
        bases.set(result,data)
        return result
      },
      apply(preview,selection){
        if(!active() || bases.get(preview)!==data) throw Error('stale')
        const before=data
        const next=service.apply(data,preview,selection,tools)
        saveData(next)
        last={before,next,preview}
        window.GPAwayPlannerBridge?.notifyDataChanged()
      },
      undo(preview){
        if(!active() || !last || last.preview!==preview || data!==last.next) throw Error('stale')
        saveData(last.before)
        last=null
        window.GPAwayPlannerBridge?.notifyDataChanged()
      }
    }
  }

  // 渲染学业分析。
  function renderStudyAnalysis() {
    const host=$('analysis-page')
    const account=window.__gpawayActiveAccount
    const owner=account?.keyId
    if(!owner?.startsWith('cloud-')) {
      host.textContent='请先登录后使用 Matins'
      return
    }
    if(window.GPAwayAiWorkspace?.mount) {
      // 计算学业概览。
      const computeAcademicOverview = () => {
        // 按指定精度取整。
        const round = n => Number.isFinite(n) ? Number(n.toFixed(2)) : null
        // 构造单侧学业统计。
        const buildSide = key => {
          const isUS = key === 'US'
          const courses = courseViews(data, key)
          const planStats = summarize(courses)
          const graded = withRegisteredGrades(key, courses)
          const combined = summarize(graded)
          const stats = { ...planStats, completed: combined.completed, unmatched: combined.unmatched }
          if (isUS) {
            const current = Core.currentTermKey(data)
            const currentIds = current ? registrationData()[current] || [] : []
            const termRules = current ? parseRules(data.US.rules) : []
            const currentCourses = [...new Set(currentIds)].map(id => registrationCourse(id, current))
              .filter(Boolean).map(c => ({ ...c, ...Core.courseResult(c, termRules, c) }))
            const curStats = summarize(currentCourses)
            const major = Core.getMajor(data.major)
            return {
              system: 'US',
              gpa: round(combined.gpa),
              gpaText: combined.gpaText,
              completed: round(stats.completed) ?? 0,
              total: round(stats.total) ?? 0,
              percent: Math.max(0, Math.min(100, Number(stats.percent) || 0)),
              inProgress: round(stats.inProgress) ?? 0,
              remaining: round(stats.remaining) ?? 0,
              unmatched: stats.unmatched || 0,
              currentTermKey: current || null,
              currentTermLabel: current ? registrationTermLabel(current) : null,
              currentTermGpaText: curStats.gpaText,
              minimumGpa: major?.minimum != null ? round(major.minimum) : null,
              minimum: major?.minimum != null ? round(major.minimum) : null,
              years: plan.years.map(year => {
                const yearly = summarize(courses.filter(course => course.year === year))
                return { year, completed: round(yearly.completed) ?? 0, total: round(yearly.total) ?? 0 }
              })
            }
          }
          const policy = getRecord(data, 'China', 'policy') || {}
          return {
            system: 'China',
            gpa: round(combined.gpa),
            gpaText: combined.gpaText,
            completed: round(stats.completed) ?? 0,
            total: round(stats.total) ?? 0,
            percent: Math.max(0, Math.min(100, Number(stats.percent) || 0)),
            inProgress: round(stats.inProgress) ?? 0,
            remaining: round(stats.remaining) ?? 0,
            unmatched: stats.unmatched || 0,
            policyVisits: Number(policy.visits) || 0,
            policyMinutes: Number(policy.minutes) || 0,
            minimum: null
          }
        }
        return {
          majorName: Core.getMajor(data.major)?.name || '',
          us: buildSide('US'),
          china: buildSide('China')
        }
      }
      window.GPAwayAiWorkspace.mount(host, owner, {
        // 获取登录令牌。
        getAccessToken: async () => {
          try { await window.__gpawayCloudReady } catch {}
          return (await window.__gpawayGetAccessToken?.()) || ''
        },
        // 读取用户标识。
        getUserId: () => window.__gpawayActiveAccount?.keyId === owner ? owner.slice(6) : '',
        // 立即提交变更。
        flushNow: () => window.__gpawayCloud?.flushNow?.() || Promise.resolve({ synced: true }),
        openSiteDestination: card => openMatinsDestination(card,owner),
        getPlanningTerm: () => window.__gpawayActiveAccount?.keyId === owner ? browsingTerm : '',
        transcript: createTranscriptBridge(owner),
        getAcademicOverview: computeAcademicOverview,
        // 获取学业快照。
        getSnapshot: () => {
          const ov = computeAcademicOverview()
          return [ov.us, ov.china]
        },
        openCalendar: term => openPage('calendar',term),
        // 打开课程页。
        openCourses: sys => startCourses(sys === 'China' ? 'China' : 'US'),
        // 打开设置。
        openSettings: () => openPage('settings'),
        // 打开订阅页。
        openSubscription: () => {
          const btn = document.getElementById('plan-open')
          if (btn) btn.click()
          else openPage('settings')
        },
        // 获取用户资料。
        getUserProfile: () => {
          const acct = window.__gpawayActiveAccount || {}
          const keyId = acct.keyId || 'guest'
          let prof = {}
          try { prof = JSON.parse(localStorage.getItem('gpaway.profile.v1:' + keyId) || '{}') || {} } catch {}
          return {
            displayName: String(prof.displayName || '').trim(),
            username: String(acct.username || '').trim(),
            avatar: String(prof.avatar || '').trim()
          }
        },
        // 获取当前语言。
        getLang: () => document.documentElement.lang || 'zh-CN',
        // 显示短提示。
        toast: (msg, undo) => {
          if (window.__gpawayActiveAccount === account) announce(msg, undo)
        },
        // 刷新学业状态。
        refreshState: result => {
          const accepted=window.__gpawayAcceptPlan(owner.replace(/^cloud-/,''),result)
          if(accepted)render()
          return accepted
        }
      })
      return
    }
    if(host.firstElementChild?.studyOwner===owner) {
      host.firstElementChild.refresh() // Background only, keep the composer interactive.
      return
    }
    host.innerHTML=`<div class="study-chat">
      <header><h1 id="study-title">Matins</h1></header>
      <div class="study-log" role="log" aria-label="学业对话">
        <div class="study-intro"><strong>今天想了解什么？</strong>
        <button type="button">分析学分进度</button><button type="button">解读当前绩点</button><button type="button">规划下一步</button></div>
      </div>
      <form><div class="study-compose"><textarea rows="1" maxlength="500" aria-label="学业问题" placeholder="输入你的学业问题…"></textarea>
      <div class="study-file" role="status" hidden><span></span><button type="button" aria-label="移除附件">×</button></div>
      <div class="study-tools">
        <input type="file" hidden accept=".txt,.md,.csv,image/png,image/jpeg,image/webp">
        <button type="button" class="study-add" aria-label="添加文本或课程成绩图片" title="添加文本或课程成绩图片">＋</button>
        <div class="study-model">
          <button type="button" aria-expanded="false" aria-controls="study-options"><span>DeepSeek Flash · 快速</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button>
          <div id="study-options" hidden>
            <div class="study-level">
              <strong>快速</strong>
              <button type="button" data-default aria-label="恢复默认设置" title="恢复默认设置"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5v6h6M3 11a9 9 0 1 1 2 7"/></svg></button>
            </div>
            <button type="button" class="study-version" aria-expanded="false" aria-controls="study-versions"><span>DeepSeek V4.1 Flash</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4"/></svg></button>
            <div id="study-versions" hidden role="group" aria-label="选择模型">
              <button type="button" data-back aria-label="返回推理强度"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10 4-4 4 4 4"/></svg>选择模型</button>
              <button type="button" value="flash">DeepSeek V4.1 Flash</button>
              <button type="button" value="pro" disabled>DeepSeek V4 Pro</button>
            </div>
            <div class="study-track"><span class="study-thumb" aria-hidden="true"></span>
              <input type="range" aria-label="推理强度" min="0" max="3" value="0" step="1">
            </div>
          </div>
        </div>
        <details class="study-meter" data-i18n-skip>
          <summary><svg aria-hidden="true" viewBox="0 0 32 32">
            <path d="M4 10a13.4 13.4 0 0 1 24 0 M3 16a13 13 0 0 0 26 0"/>
            <path pathLength="100" d="M4 10a13.4 13.4 0 0 1 24 0"/>
            <path pathLength="100" d="M3 16a13 13 0 0 0 26 0"/>
            <rect x="12" y="12" width="8" height="8" rx="1.5" transform="rotate(45 16 16)"/>
          </svg><span class="study-meter-preview" aria-hidden="true"><span></span><span></span></span></summary>
          <div class="meter-panel">
            <header></header>
            <button type="button" aria-describedby="restore-day"><span></span><b></b><small id="restore-day" role="tooltip"></small></button>
            <button type="button" aria-describedby="restore-month"><span></span><b></b><small id="restore-month" role="tooltip"></small></button>
          </div>
        </details>
        <button type="submit" class="button primary" aria-label="发送" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7"/></svg></button>
      </div></div>
      <p class="study-notice"><span class="notice-full">使用 AI 即同意 DeepSeek 处理脱敏问题、近两轮对话和学业摘要。请勿发送个人信息。</span><span class="notice-short">请勿发送个人信息。</span><a href="https://cdn.deepseek.com/policies/zh-CN/deepseek-open-platform-privacy-policy.html" target="_blank" rel="noopener noreferrer">数据处理说明</a></p></form>
    </div>`
    const panel=host.firstElementChild
    panel.studyOwner=owner
    // 查找匹配项。
    const find=s=>panel.querySelector(s)
    const field=find('textarea'),log=find('.study-log'),send=find('button[type=submit]'),meter=find('.study-meter')
    find('.study-intro').append(find('.study-notice'))
    const policyNote=document.querySelector('#plan-dialog .data-policy-note')
    if(policyNote)find('.study-intro').append(policyNote.cloneNode(true))
    if(matchMedia('(max-width: 760px)').matches && window.visualViewport) {
      const vv=window.visualViewport
      // 设置知识库选项。
      const setKb=()=>{
        const kb=panel.isConnected?Math.max(0,innerHeight-vv.height-vv.offsetTop):0
        panel.style.setProperty('--kb',kb+'px')
        panel.classList.toggle('kb-open',kb>80)
        document.body.classList.toggle('study-typing',kb>80)
      }
      vv.addEventListener('resize',setKb);vv.addEventListener('scroll',setKb)
    }
    // 读取当前状态。
    const current=()=>panel.isConnected && owner===window.__gpawayActiveAccount?.keyId
    const picker=find('.study-model'),toggle=find('.study-model > button'),menu=find('#study-options')
    const model=find('.study-version'),versions=find('#study-versions'),slider=find('.study-track input')
    const models=Array.from(versions.querySelectorAll('button[value]'))
    const levels=window.GPAwayI18n?.isEn()?['Fast','Light','High','Maximum']:['快速','轻度','高','最高']
    // 读取推理强度。
    const effort=()=>['off','low','high','max'][slider.valueAsNumber]
    model.value='flash'
    // 展开模型版本。
    function expandVersions(open){
      if(open===!versions.hidden) return
      if(!menu.hidden) toggle.focus({preventScroll:true})
      versions.hidden=!open
      for(const part of menu.children) if(part!==versions) part.hidden=open
      if(!menu.hidden){
        if(open) find('[data-back]').focus({preventScroll:true})
        else model.focus({preventScroll:true})
        if(!reducedMotion.matches) menu.animate([{opacity:.6,transform:'translateX('+(open?6:-6)+'px)'},{opacity:1,transform:'none'}],{duration:160,easing:'ease-out'})
      }
      model.setAttribute('aria-expanded',String(open))
    }
    // 更新选择器。
    function updatePicker(){
      const label=levels[slider.valueAsNumber]
      const name=model.value==='flash'?'DeepSeek V4.1 Flash':'DeepSeek V4 Pro'
      find('.study-level strong').textContent=label
      slider.parentElement.style.setProperty('--level',slider.value)
      slider.setAttribute('aria-valuetext',label)
      model.querySelector('span').textContent=name
      toggle.querySelector('span').textContent=name+' · '+label
      toggle.setAttribute('aria-label',name+(window.GPAwayI18n?.isEn()?', reasoning level: ':'，推理强度')+label)
      models.forEach(b=>b.setAttribute('aria-pressed',String(b.value===model.value)))
    }
    slider.oninput=updatePicker
    // 展开或收起模型版本。
    model.onclick=()=>expandVersions(versions.hidden)
    for(const b of models) /* 切换模型并刷新额度 */ b.onclick=()=>{
      model.value=b.value
      updatePicker()
      expandVersions(false)
      sync()
    }
    // 返回模型列表。
    find('[data-back]').onclick=()=>expandVersions(false)
    // 恢复默认模型与推理强度。
    find('[data-default]').onclick=()=>{model.value='flash';slider.value='0';updatePicker();expandVersions(false);sync()}
    const input=find('input[type=file]'),add=find('.study-add'),chip=find('.study-file')
    let file=null,reading=false,pro=false
    // 设置专业版状态。
    function setPro(enabled){
      pro=enabled
      models[1].disabled=!enabled
      models[1].textContent='DeepSeek V4 Pro'+(!enabled?' · 未开放':'')
      if(models[1].disabled) model.value='flash'
      updatePicker()
    }
    let menuAnimation
    // 处理区域外点击。
    function outside(e){
      if(!picker.contains(e.target)) showModels(false)
    }
    // 显示模型选择界面。
    function showModels(open){
      if(open===(toggle.getAttribute('aria-expanded')==='true')) return
      menuAnimation?.cancel()
      toggle.setAttribute('aria-expanded',String(open))
      if(open){
        menu.hidden=false
        toggle.focus({preventScroll:true})
        document.addEventListener('pointerdown',outside,true)
        document.addEventListener('focusin',outside,true)
      }else{
        document.removeEventListener('pointerdown',outside,true)
        document.removeEventListener('focusin',outside,true)
      }
      // 完成收尾并返回结果。
      const finish=()=>{
        if(!open){menu.hidden=true;expandVersions(false)}
      }
      if(reducedMotion.matches) return finish()
      menuAnimation=menu.animate([{opacity:0,transform:'translateY(5px) scale(.97)'},{opacity:1,transform:'none'}],
        {duration:open?170:120,direction:open?'normal':'reverse',easing:'ease-out'})
      menuAnimation.onfinish=finish
    }
    // 关闭选择器。
    panel.closePicker=()=>showModels(false)
    // 切换模型选择器。
    toggle.onclick=()=>showModels(toggle.getAttribute('aria-expanded')!=='true')
    updatePicker()
    // 处理鼠标按下。
    picker.onmousedown=e=>{if(e.target.closest('button')) e.preventDefault()}
    // 响应键盘事件。
    picker.onkeydown=e=>{if(e.key==='Escape'){if(!versions.hidden) expandVersions(false);else {showModels(false);toggle.focus({preventScroll:true})}}}
    // 清除所选文件。
    function clearFile(){
      file=null
      chip.hidden=true
      input.value=''
      setPro(pro)
      sync()
    }
    chip.querySelector('button').onclick=clearFile
    // 打开附件选择器。
    add.onclick=()=>input.click()
    // 响应选择变化。
    input.onchange=async()=>{
      const f=input.files[0]
      if(!f||busy) return
      reading=true
      clearFile()
      let note=f.name
      try{
        if(['image/png','image/jpeg','image/webp'].includes(f.type)){
          if(f.size>4194304) throw Error('请选择 4 MB 以内的课程成绩截图')
          file={scan:await window.GPAwayTranscript.grayscale(f)}
          note='图片由本站识别，仅发送课号和等级。请先裁去个人信息'
        }else{
        if(!/\\.(txt|md|csv)$/i.test(f.name)||f.size>48000) throw Error('仅支持 TXT、MD、CSV，在本地提取课号')
        const codes=[...new Set(((await f.text()).match(/[a-z]{2,8}[\s-]*\d{3,4}[a-z]?(?!\d)/gi)||[])
          .map(c=>courseKey(c.replace(/-/g,''))).filter(c=>studyCatalog.has(c)||catalogByCode.has(c)))]
        if(!codes.length||codes.length>24) throw Error('请提供包含 1 至 24 个可识别课号的文本')
        file={codes}
        note='仅发送课号 · '+codes.join('、')
        }
      }catch(e){note=e.message}
      reading=false
      chip.hidden=false
      chip.querySelector('span').textContent=note
      setPro(pro)
      sync()
    }
    const prompts=panel.querySelectorAll('.study-intro button')
    const history=[],scopeHistory=[]
    let busy=false,remaining=null,usage=null
    // 显示额度余额。
    function renderBalance(){
      const lang=document.documentElement.lang
      // 选择目标项。
      const pick=(zh,tw,en)=>lang.startsWith('en')?en:lang==='zh-Hant'?tw:zh
      const tier=({free:pick('免费','免費','Free'),plus:'Plus',pro:'Pro'})[usage?.tier]||'—'
      meter.querySelector('header').textContent=pick('额度来源 · '+tier+' 套餐','額度來源 · '+tier+' 方案','Usage limits · '+tier+' plan')
      const labels=[pick('24 小时使用限额','24 小時使用限額','24-hour limit'),pick('每月使用限额','每月使用限額','Monthly limit')]
      const names=[]
      meter.querySelectorAll('button').forEach((row,i)=>{
        const pct=i?usage?.monthlyPercent:usage?.remainingPercent
        const value=Number.isFinite(pct)?pick('剩余 ','剩餘 ','Left ')+pct+'%':'—'
        names.push(labels[i]+' · '+value)
        meter.querySelectorAll('.study-meter-preview span')[i].textContent=names[i]
        row.querySelector('span').textContent=labels[i]
        row.querySelector('b').textContent=value
        const arc=meter.querySelectorAll('[pathLength]')[i]
        arc.style.strokeDasharray=(pct||0)+' 100'
        arc.style.stroke=pct<=15?'#e55a52':'currentColor'
        arc.style.opacity=pct?1:0
        const time=Date.parse(i?usage?.monthlyRestoreAt:usage?.dailyRestoreAt)
        const ms=Number.isFinite(time)?Math.max(1,time-Date.now()):(i?720:24)*3600000
        const hours=Math.floor(ms/3600000)
        const days=i?Math.floor(hours/24):0
        // 格式化单位。
        const unit=(n,zh,tw,en)=>n+pick(' '+zh,' '+tw,' '+en+(n===1?'':'s'))
        const duration=hours<1?unit(Math.min(59,Math.ceil(ms/60000)),'分钟','分鐘','minute'):
          [days&&unit(days,'天','天','day'),(hours-days*24)&&unit(hours-days*24,'小时','小時','hour')].filter(Boolean).join(' ')
        row.querySelector('small').textContent=pick(duration+'后重置',duration+'後重置','Resets in '+duration)
      })
      meter.querySelector('summary').setAttribute('aria-label',names.join(' · '))
    }
    // 指针进入时更新状态。
    meter.onpointerenter=()=>{if(!meter.open) request('')}
    // 响应展开状态变化。
    meter.ontoggle=()=>{
      clearInterval(meter.clock)
      if(!meter.open)return
      lastStatus=0
      request('')
      renderBalance()
      meter.clock=setInterval(()=>{
        if(!current()||!meter.open){clearInterval(meter.clock);return}
        request('')
        renderBalance()
      },60000)
    }
    for(const row of meter.querySelectorAll('button'))/* 将焦点移至额度条目 */ row.onclick=()=>row.focus()
    // 响应键盘事件。
    meter.onkeydown=e=>{if(e.key==='Escape'){meter.open=false;meter.querySelector('summary').focus()}}
    // 焦点移出时更新界面。
    meter.onfocusout=e=>{if(e.relatedTarget&&!meter.contains(e.relatedTarget))meter.open=false}
    panel.addEventListener('pointerdown',e=>{if(!meter.contains(e.target))meter.open=false})
    field.addEventListener('focus',()=>{if(remaining===0)request('')})
    let statusPending=false,lastStatus=0,revision=0,draftVersion=0
    // 生成供服务端构建脚本提取的成绩预测快照。
    function snapshot(gradeTotals){
      const summaries=['US','China'].map(key=>{
        const courses=courseViews(data,key)
        const planStats=summarize(courses)
        const totals={}
        const stats=summarize(withRegisteredGrades(key,courses),totals)
        if(gradeTotals) gradeTotals[key]=totals
        // 按指定精度取整。
        const round=n=>Number.isFinite(n)?Number(n.toFixed(2)):null
        return {system:key,gpa:round(stats.gpa),minimum:key==='US'?round(Core.getMajor(data.major).minimum):null,
          completed:round(stats.completed),remaining:round(planStats.remaining),inProgress:round(planStats.inProgress),unmatched:stats.unmatched}
      })
      return summaries
    }
    // 同步当前状态。
    function sync(){
      send.disabled=busy||reading||(!file&&!field.value.trim())||remaining===0
      toggle.disabled=slider.disabled=add.disabled=chip.querySelector('button').disabled=busy||reading
      model.disabled=busy
      for(const prompt of prompts) prompt.disabled=busy || reading || remaining===0
      renderBalance()
    }
    // 构造消息气泡。
    function bubble(text,kind){
      const el=document.createElement('div')
      el.className='study-'+kind
      el.textContent=text
      log.append(el)
      return el
    }
    // 发送请求。
    async function request(question,shortcut=false){
      if(!current()||busy) return
      if(!question && (statusPending || Date.now()-lastStatus<60000)) return
      if(question) revision++
      const version=revision,submittedDraft=draftVersion
      const account=window.__gpawayActiveAccount
      const language=document.documentElement.lang||'zh'
      const scope=question?GPAwayQuestion.resolveQuestion(question,{
        user_metadata:{gpaway_display_name:account?.username},email:account?.email
      },scopeHistory,language.startsWith('en')?'en':language==='zh-Hant'?'zh-Hant':'zh'):{}
      const scoped=scope.text||question
      const privacyReply=scope.reply||(/@|学号|學號/.test(scoped)?'':studyPrivacyReply(scoped))
      const rows=question&&!privacyReply?studyRows():[]
      const local=privacyReply||(!file&&question&&studyLocalAnswer(scoped,rows,language.startsWith('en')?'en':language==='zh-Hant'?'zh-Hant':'zh'))
      if(question&&remaining===0) return
      const scenario={minor:selectedMinor,US:[...forecasts.US],China:[...forecasts.China]}
      if(question) busy=true
      else statusPending=true
      sync()
      let reply,mine,slowTimer,success=false,waitingScroll=0
      if(question){
        const form=find('form')
        const top=form.getBoundingClientRect().top
        find('.study-intro').hidden=true
        if(!shortcut) field.style.height='auto'
        mine=bubble((file?(file.scan?'已附课程图片':file.codes.join('、'))+'\n':'')+question,'mine')
        reply=bubble(local?'正在整理课程':effort()!=='off'?'正在思考':'正在分析','reply')
        reply.dataset.pending=''
        for(let i=0;i<3;i++) reply.append(document.createElement('i'))
        if(!shortcut){
          field.value=''
          if(!window.__gpawayIsMobile?.()) field.focus({preventScroll:true})
        }
        log.scrollTop=log.scrollHeight
        waitingScroll=log.scrollTop
        const dy=top-form.getBoundingClientRect().top
        if(dy && !window.matchMedia('(prefers-reduced-motion: reduce)').matches){
          form.animate([{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}],
            {duration:380,easing:'cubic-bezier(.2,.75,.25,1)'})
        }
      }
      try {
        if(question){
          // Keep introductions and clarification turns only in this account's open view.
          scopeHistory.push({role:'user',content:question})
          if(scope.reply)scopeHistory.push({role:'assistant',content:scope.reply})
          if(scopeHistory.length>16)scopeHistory.splice(0,scopeHistory.length-16)
          question=scoped
        }
        if(local){
          if(/^[美中]方在修课程（|^暂时没有标记|^当前账号的注册课程/.test(local)){
            await new Promise(resolve=>{setTimeout(resolve,720)})
            if(!current()) return
          }
          success=true
          reply.replaceChildren()
          if(local==='当前账号的注册课程'){
            history.push({question,answer:'已展示当前账号的注册课程，详见本次个人记录。'})
            for(const side of ['美方','中方']) for(const status of [1,2,3]){
              const courses=rows.filter(c=>c.side===side&&c.status===status)
              studyCardGroup(reply,side+['','在修','已修','计划'][status]+'课程（'+courses.length+' 门）',courses)
            }
            if(!rows.length) reply.textContent='当前账号暂无注册课程。'
          }else if(/^[美中]方在修课程（/.test(local)){
            history.push({question,answer:'已展示在修课程，具体清单以本次个人课程记录为准。'})
            for(const side of ['美方','中方']){
              if(!local.includes(side+'在修课程（')) continue
              const courses=rows.filter(c=>c.status===1&&c.side===side)
              studyCardGroup(reply,side+'在修课程（'+courses.length+' 门）',courses)
            }
          }else{
            const p=document.createElement('p')
            appendStudyText(p,local)
            reply.append(p)
          }
          return
        }
        const token=await window.__gpawayGetAccessToken?.()
        if(!current()) return
        if(!token) throw Error()
        const saved=question?await window.__gpawayCloud.flushNow():null
        if(!current()) return
        if(question&&!saved?.synced){
          reply.textContent='学业记录还未同步，请等同步完成后再试。'
          return
        }
        // 提交学业分析。
        const submitAnalysis=confirmedPairs=>fetch('/api/account-status?action=analysis',{
          method:question?'POST':'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(question?110000:42000),
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-GPAway-Account':owner.slice(6)},
          body:question?JSON.stringify({consent:true,lang:document.documentElement.lang,model:model.value,effort:effort(),scenario,revision:saved?.revision,scan:file?.scan,confirmedPairs,question:file?.codes?question+' '+file.codes.join(' '):question,history:history.slice(-2).map(t=>({question:t.question,answer:t.answer?.slice(0,1200)}))}):undefined
        })
        if(question) slowTimer=setTimeout(()=>{
          if(!current()||!reply?.querySelector('i'))return
          const lang=document.documentElement.lang
          reply.firstChild.textContent=lang.startsWith('en')?'Still working on your answer':lang==='zh-Hant'?'仍在生成回答，請稍候':'仍在生成回答，请稍候'
        },18000)
        let response=await submitAnalysis()
        let result=await response.json()
        if(!current()) return
        if(result.preview){
          const list=result.preview.map(([c,g])=>c+'   '+g).join('\n')
          if(!confirm('请核对图片识别结果。确认后仅将以下课号和等级发给 AI，不修改正式成绩。\n\n'+list+'\n\n有误请取消并重新裁剪。')){
            reply.textContent='已取消，未发送给 AI，未扣额度。'
            return
          }
          if(!current()) return
          response=await submitAnalysis(result.preview)
          result=await response.json()
          if(!current()) return
          if(result.preview){reply.textContent='识别结果有变化，已停止发送，请重新核对。';return}
        }
        if(response.status===403&&result.suspended===true){
          try{sessionStorage.setItem('gpaway.suspension-confirmed-at',String(Date.now()))}catch{}
          location.replace('/account/suspended')
          return
        }
        if(!question && version!==revision){
          if(response.ok) setPro(result.pro===true)
          return
        }
        if(response.ok) lastStatus=Date.now()
        if((!question && response.ok) || response.status===403) setPro(result.pro===true)
        if(Number.isFinite(result.remainingPercent)){
          usage={tier:result.tier,remainingPercent:result.remainingPercent,monthlyPercent:result.monthlyPercent,
            dailyRestoreAt:result.dailyRestoreAt,monthlyRestoreAt:result.monthlyRestoreAt}
          remaining=Math.min(result.remainingPercent,result.monthlyPercent??100)
          clearTimeout(meter.refreshTimer)
          const restores=[usage.dailyRestoreAt,usage.monthlyRestoreAt].map(Date.parse).filter(t=>t>Date.now())
          if(remaining===0||restores.length){
            const delay=Math.min(remaining===0?60000:2147483647,Math.min(...restores)-Date.now()+500)
            meter.refreshTimer=setTimeout(()=>{if(current()){lastStatus=0;request('')}},delay)
          }
        }
        if(!response.ok||question&&!result.answer) {
          if(reply) reply.textContent=result.error||'暂时无法分析，请重试'
          return
        }
        if(question){
          success=true
          reply.replaceChildren()
          let cards=[]
          if(result.budgetLimited||result.privacyMode||result.layer==='general'){
            const hint=document.createElement('small')
            const lang=document.documentElement.lang
            const en=lang.startsWith('en'),trad=lang==='zh-Hant'
            hint.textContent=[result.budgetLimited&&(en?'Using Flash for now. Local answers remain available.':trad?'目前改用 Flash，仍可使用站內回答。':'目前改用 Flash，仍可使用站内回答。'),result.privacyMode&&(en?'Privacy mode applied':trad?'本次已按隱私保護模式處理':'本次已按隐私保护模式处理'),result.layer==='general'&&(en?'AI-generated, for reference only':trad?'AI 生成，僅供參考':'AI 生成，仅供参考')].filter(Boolean).join(' · ')
            reply.append(hint)
          }
          result.answer.trim().split(/\n+/).forEach((line,index)=>{
            if(!line.trim()) return
            const single=studyCourseLine(line,rows)
            if(single){cards.push(single);return}
            const courses=line.split(/[、，,;；]/).filter(s=>s.trim()).map(s=>studyCourseLine(s,rows))
            if(courses.length&&courses.every(Boolean)){cards.push(...courses);return}
            studyCardGroup(reply,'',cards)
            cards=[]
            const heading=line.match(/^\s*(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/)
            const bullet=line.match(/^\s*[-+*•]\s+(.+)/)
            if(bullet){
              let list=reply.lastElementChild
              if(list?.tagName!=='UL'){
                list=document.createElement('ul')
                reply.append(list)
              }
              const item=document.createElement('li')
              appendStudyText(item,bullet[1])
              list.append(item)
              return
            }
            const paragraph=document.createElement(heading?'h'+Math.min(6,heading[1].length+1):'p')
            appendStudyText(paragraph,heading?heading[2]:line)
            paragraph.style.animationDelay=Math.min(6,index)*90+'ms'
            reply.append(paragraph)
          })
          studyCardGroup(reply,'',cards)
          if(result.feedbackId){
            const vote=document.createElement('button')
            vote.type='button'
            vote.className='study-sources'
            vote.textContent='没帮助'
            // 提交本条回复的评价。
            vote.onclick=async()=>{
              if(!current()) return
              vote.disabled=true
              try{
                const r=await fetch('/api/account-status?action=analysis',{
                  method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-GPAway-Account':owner.slice(6)},
                  body:JSON.stringify({feedbackId:result.feedbackId})
                })
                if(!r.ok) throw Error()
                vote.textContent='已反馈'
              }catch{vote.disabled=false;vote.textContent='重试反馈'}
            }
            reply.append(vote)
          }
          if(file) clearFile()
          history.push({question,answer:result.answer.slice(0,1200)})
        }
      } catch {
        if(reply) reply.textContent='连接失败，请稍后重试'
      } finally {
        clearTimeout(slowTimer)
        if(reply){
          delete reply.dataset.pending
          if(!success){
            if(!field.value&&submittedDraft===draftVersion){
              field.value=question
              mine.remove()
              field.oninput()
            }
          }
          if(success && !host.hidden && Math.abs(log.scrollTop-waitingScroll)<8) {
            log.scrollTo({top:Math.max(0,mine.offsetTop-12),behavior:reducedMotion.matches?'instant':'smooth'})
          }
        }
        if(question) busy=false
        else statusPending=false
        sync()
      }
    }
    // 响应输入变化。
    field.oninput=()=>{
      draftVersion++
      field.style.height='auto'
      field.style.height=Math.min(140,field.scrollHeight)+'px'
      sync()
    }
    // 响应键盘事件。
    field.onkeydown=e=>{
      if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
        e.preventDefault()
        if(!send.disabled) request(field.value.trim()||"请分析附件中的学业信息")
      }
    }
    // 处理表单提交。
    find('form').onsubmit=e=>{e.preventDefault();if(!send.disabled) request(field.value.trim()||"请分析附件中的学业信息")}
    for(const b of prompts) /* 发送选中的示例问题 */ b.onclick=()=>request(b.textContent,true)
    // 刷新当前数据。
    panel.refresh=()=>request('')
    sync()
    panel.refresh()
  }

  // 渲染首页。
  function renderHome() {
    const open = new Set(Array.from($('overview').querySelectorAll('details[open]'), item => item.dataset.overview))
    const us = courseViews(data, 'US')
    const china = courseViews(data, 'China')
    $('overview').innerHTML = overviewCard('US', us, open.has('US')) + overviewCard('China', china, open.has('China'))
    $('getting-started').hidden = us.concat(china).some(c => c.status > 0) ||
      Object.values(data.registrations || {}).some(ids => ids.length > 0)
  }

  // 读取官方课程名。
  function officialCourseTitle(code) {
    const key = courseKey(code)
    if (!key) return undefined
    const formatted = key.replace(/^([A-Z]+)(\d{3,4}[A-Z]?)$/, '$1 $2')
    return catalogByCode.get(key)?.[0] || GPAwayMajorOptions[formatted] ||
      GPAwayGE.find(formatted)?.title || minorCourseByCode.get(key)?.[0] || majorCourseByCode.get(key)
  }

  // 生成备用课程名。
  function alternativeTitle(code) {
    return GPAwayMajorOptions[code] || officialCourseTitle(code) || '选修课程'
  }

  // 整理课程标识。
  function courseIdentity(course, record) {
    if (course.alternatives?.length) {
      const code = course.alternatives.find(candidate => normalizeCode(candidate) === normalizeCode(record.courseCode))
      return { name: code ? alternativeTitle(code) : course.name, code: code || '' }
    }
    if (!canEditCourseIdentity(course)) return { name: course.name, code: course.code }
    const code = record.courseCode ?? (course.geGroup && !course.slotId ? '' : course.code)
    const officialName = course.system === 'US' && officialCourseTitle(record.courseCode)
    const name = (officialName || record.courseName || course.name).replace(/^(体育|艺术)\s*[：·]\s*/, '')
    return { name: /^第\s*\d+\s*门$/.test(name) ? '待注册' : name, code }
  }

  // 生成学分说明。
  function courseCreditNote(course) {
    course=courseFlags(course)
    if (course.countsCredits === false) return '不计入毕业学分和绩点'
    return course.countsGpa === false ? '不计入绩点' : ''
  }

  // 汇总成绩。
  function gradeSummary(scoreLabel, score, letter, point) {
    const text = `${scoreLabel} ${score || '—'} · 等第 ${letter || '—'} · 绩点 ${point || '—'}`
    return `<span class="course-grade-summary">${escape(text)}</span>`
  }

  // 汇总选修成绩。
  function electiveGradeSummary(course) {
    const graded = course.gradeParts.filter(part => part.score !== '' || part.letter)
    if (!graded.length) return ''
    const rules = parseRules(data[course.system].rules)
    if (graded.length > 1 && graded.every(part => part.score !== '')) {
      const mean = graded.reduce((sum, part) => sum + Number(part.score), 0) / graded.length
      const score = String(Number(mean.toFixed(2)))
      const { grade } = scoreConversion(score, course.system, rules)
      const point = (Core.matchGrade(rules, score) || Core.matchGrade(rules, grade))?.point
      return gradeSummary('均分', score, grade, point?.toFixed(2))
    }

    const withScore = graded.find(part => part.score !== '')
    const results = graded.map(part => {
      const letter = part.letter && !recordedScore({ grade: part.letter })
        ? part.letter : scoreConversion(part.score, course.system, rules).grade
      const point = part.point ?? Core.matchGrade(rules, letter)?.point
      const prefix = graded.length > 1 ? part.code + ' ' : ''
      return {
        letter: prefix + (letter || '—'),
        point: prefix + (point?.toFixed(2) || '—')
      }
    })
    return gradeSummary('成绩', withScore?.score, results.map(result => result.letter).join('、'),
      results.map(result => result.point).join('、'))
  }

  // 仅覆盖参考资料的显示，保留注册 ID 和已保存的成绩。
  function referenceIdentity(course) {
    const { name, code } = courseIdentity(course, course)
    const title = window.GPAwayI18n?.isEn?.() && course.correction?.en || course.correction?.title
    return { name:title ?? name, code:course.correction?.code ?? code }
  }
  function courseSummary(course, showGrade = false, showCodeBlocks = false, note = "") {
    const { name, code } = referenceIdentity(course)
    const creditNote = courseCreditNote(course)
    const credits = Number.isFinite(course.credits) ? course.credits + ' 学分' : ''
    const codes = course.courseCodes || [code !== name ? code : ''].filter(Boolean)
    const boxed = showCodeBlocks && codes.length > 0
    const meta = boxed
      ? codes.map(number => `<span class="course-code-block">${escape(number)}</span>`).join(' ') +
        (credits ? ` <span class="course-pair-credits">${escape(credits)}</span>` : '')
      : escape([codes.join(' / '), credits].filter(Boolean).join(' · '))
    let gradeLine = showGrade && course.gradeParts ? electiveGradeSummary(course) : ''
    if (showGrade && !course.gradeParts && (course.grade || course.score || course.letterGrade)) {
      const raw = course.grade || ''
      const legacyScore = /^\d+(?:\.\d+)?$/.test(raw)
      const score = recordedScore(course)
      const rules = parseRules(data[course.system].rules)
      const conversion = scoreConversion(score, course.system, rules)
      const letter = course.letterGrade ?? (legacyScore ? conversion.grade : raw)
      const effective = legacyScore && !conversion.configured ? conversion.grade : raw
      const point = Core.matchGrade(rules, effective)?.point
      const displayedPoint = creditNote || letter === 'P' ? '—' : point == null ? (effective && !['W','NP','I'].includes(letter) ? '未匹配绩点规则' : '—') : point.toFixed(2)
      gradeLine = gradeSummary('成绩', score, letter, displayedPoint)
    }
    return `<span><span class="course-title">${escape(name).replace(/([（(][^）)]*学分[^）)]*[）)])/g, '<span class="credit-paren">$1</span>')}</span><span class="course-meta${boxed ? ' course-meta-paired' : ''}">${meta}
      ${creditNote ? `<span class="course-credit-note">${creditNote}</span>` : ''}</span>${gradeLine}${note ? '<span class="course-meta">' + escape(note) + '</span>' : ''}</span>`
  }

  // Mobile-only course row summary (hidden on desktop by CSS): code, English
  // name, Chinese name, grade, status badge and credits, matching the
  // academic-planning space layout. Desktop markup below is unchanged.
  // 生成移动端课程行。
  function mobileCourseRow(course, label, badgeClass, note) {
    const { name, code } = referenceIdentity(course)
    const catalog = catalogByCode.get(courseKey(code)) || []
    // 清理英文名称。
    const cleanEnglish = value => String(value || '')
      .replace(/\([^)]*\)/g, '')
      .replace(/\s+/g, ' ')
      .replace(/\s*&\s*/g, ' and ')
      .replace(/\b(I{1,3}|IV|V)\s+\1$/, '$1')
      .trim()
    let english = cleanEnglish(catalog[2])
    let chinese = catalog[0] || majorCourseByCode.get(courseKey(code)) || ''
    if (!english && !/[㐀-鿿]/.test(name)) english = cleanEnglish(name)
    if (!chinese && /[㐀-鿿]/.test(name)) chinese = name
    if (course.correction?.title) {
      if (/[㐀-鿿]/.test(name)) chinese = name
      else english = name
    }
    if (course.correction?.en != null) english = cleanEnglish(course.correction.en)
    const heading = code || name
    if (english === heading || english === chinese) english = ''
    if (chinese === heading || (english && window.GPAwayI18n?.isEn?.())) chinese = ''
    let grade = ''
    const rules = parseRules(data[course.system].rules)
    if (course.gradeParts?.length) {
      grade = course.gradeParts.map(part => part.letter ||
        (part.score !== '' && part.score != null ? scoreConversion(part.score, course.system, rules).grade : ''))
        .filter(Boolean).join('、')
    } else if (course.letterGrade || course.grade || course.score) {
      const raw = course.grade || ''
      grade = course.letterGrade ?? (/^\d+(?:\.\d+)?$/.test(raw)
        ? scoreConversion(recordedScore(course), course.system, rules).grade : raw)
    }
    return `<span class="course-mobile"><span class="course-mobile-main">` +
      `<span class="course-mobile-code">${escape(heading)}</span>` +
      (english ? `<span class="course-mobile-english">${escape(english)}</span>` : '') +
      (chinese ? `<span class="course-mobile-chinese">${escape(chinese)}</span>` : '') +
      (note ? '<span class="course-mobile-note">' + escape(note) + '</span>' : '') +
      `</span><span class="course-mobile-grade">${escape(grade)}</span>` +
      (label ? `<span class="badge course-mobile-badge${badgeClass}">${escape(label)}</span>` : '<span></span>') +
      `<span class="course-mobile-credits">${Number.isFinite(course.credits) ? escape(course.credits) : ''}</span></span>`
  }

  // 生成重修选项。
  function retakeOptions(course) {
    if (!course || (!/^(W|NP)$/i.test(course.grade || '') && !Core.courseResult(course, parseRules(data[course.system].rules), course).needsRetake)) return []
    const from = course.system === 'China' ? course.retakeTerm : registrationTerm
    return Retakes.options(data, course.id, from, course.system)
  }

  let pendingRetake
  // 确定原修课程。
  function retakeSource(id, key) {
    return key === 'China' ? courseViews(data, key).find(c => c.id === id) : registrationCourse(id, registrationTerm)
  }
  // 打开重修界面。
  function openRetake(id) {
    const course = retakeSource(id, system)
    const options = retakeOptions(course)
    if (!options.length) return
    const from = system === 'China' ? course.retakeTerm : registrationTerm
    pendingRetake = {id, key:system, from, account:window.__gpawayActiveAccount?.keyId}
    const select = $('retake-term')
    select.replaceChildren(...options.map(key => new Option(registrationTermLabel(key),key)))
    const current = Core.currentTermKey(data)
    if (options.includes(current)) select.value = current
    const {name, code} = courseIdentity(course,course)
    $('retake-course').textContent = name
    $('retake-meta').textContent = [code !== name ? code : '', from && registrationTermLabel(from),
      '原成绩 ' + (course.letterGrade || course.grade)].filter(Boolean).join(' · ')
    $('retake-note').textContent = courseCreditNote(course)
      ? '原成绩将保留，本课程重修后仍不计入绩点。'
      : '录入重修成绩后，累计绩点将按新成绩计算。原成绩保留在修读记录中。'
    message('retake-error','')
    openDialog($('retake-dialog'))
  }

  $('retake-form').addEventListener('submit', window.gpAction(async event => {
    event.preventDefault()
    if (!pendingRetake || !$('retake-dialog').open || $('retake-dialog').dataset.closing) return
    const {id,from,account,key} = pendingRetake
    const target = $('retake-term').value
    try {
      if (account !== window.__gpawayActiveAccount?.keyId || system !== key ||
          (key === "US" && registrationTerm !== from) || !retakeOptions(retakeSource(id,key)).includes(target)) throw new Error('课程已变更，请重新选择')
      updateData(next => Retakes.schedule(next,id,from,target,key))
    } catch (error) {
      message('retake-error',error.message)
      return
    }
    pendingRetake = null
    if (key === 'US') selectPlanningTerm(target)
    if (!(await closeForCurrentAccount($('retake-dialog')))) return
    renderCourses(true)
    announce('重修课程已添加至' + registrationTermLabel(target))
  }))

  // 生成中方课程行。
  function chinaCourseRows(course) {
    const attempts = Retakes.history(course)
    if (!attempts.length) return courseRow(course)
    return ['original', ...attempts.map(item => item.term)].map(term => {
      const record = getRecord(data, 'China', course.id, term)
      return courseRow({...course, ...record, retakeTerm:record.retakeTerm,
        statusText:Core.statuses[record.status]}, false, term)
    }).join('')
  }

  // 生成课程行。
  function courseRow(course, readOnly = false, attempt = '') {
    const badge = statusClass(course.status)
    const latest = Retakes.latest(course)
    const retakeNote = attempt ? (attempt === 'original' ? '首次修读' : '重修 · ' + registrationTermLabel(attempt)) :
      latest && !readOnly
      ? (course.retakeTerm === latest.term ? '重修' :
        (Retakes.graded(latest) ? '已重修 · ' : '已安排重修 · ') + registrationTermLabel(latest.term)) : ''
    const note = [retakeNote,course.correction?.note,!Number.isFinite(course.credits) && '学分待核对'].filter(Boolean).join(' · ')
    // 外部课程行一律仅展示等第（不单独展示分数与绩点条），并将等第直接置于修读状态左侧
    const content = courseSummary(course, false, false, note)
    const rulesForRow = parseRules(data[course.system].rules)
    const rawGradeVal = course.grade || ''
    const isNumGrade = /^\d+(?:\.\d+)?$/.test(rawGradeVal)
    const scoreVal = recordedScore(course)
    const convVal = scoreConversion(scoreVal, course.system, rulesForRow)
    const letterText = course.gradeParts
      ? course.gradeParts.map(p => p.letter || p.grade || '').filter(Boolean).join('/')
      : (course.letterGrade ?? (isNumGrade ? convVal.grade : rawGradeVal))
    const gradeBadge = letterText ? `<span class="badge course-letter-badge">${escape(letterText)}</span>` : ''
    const retry = !readOnly && retakeOptions(course).length
      ? '<button type="button" class="badge retake-action" data-retake="' + escape(course.id) + '">重修</button>' : ''
    const label = Core.courseResult(course, rulesForRow, course).needsRetake ? '重修' : course.statusText
    const status = `<span class="badge${badge}">${label}</span>`
    const mobile = mobileCourseRow(course, label, badge, note)
    const attributes = `data-course="${escape(course.id)}" data-curriculum="${course.system}"`
    if (readOnly) {
      return `<div class="course-button course-row planned-course" ${attributes}>${mobile}${content}<span class="course-actions">${gradeBadge}${status}</span></div>`
    }
    if (course.system === 'US') {
      return `<div class="course-button course-row registered-course" ${attributes}>${mobile}${content}
        <div class="course-actions">
          <button class="edit-label" data-course="${escape(course.id)}" data-curriculum="US">编辑</button>
          ${gradeBadge}${retry || status}
          <button class="remove-label" data-unregister="${escape(course.id)}">移除</button>
        </div>
      </div>`
    }
    if (retry || attempt) {
      const cancel = course.retakeTerm && latest?.term === attempt && !Retakes.graded(latest)
        ? '<button type="button" class="remove-label" data-cancel-retry="' + escape(course.id) + '">取消重修</button>' : ''
      return '<div class="course-button course-row">' + mobile + content + '<div class="course-actions">' + gradeBadge + (retry || status) +
        '<button class="edit-label" ' + attributes + ' data-attempt="' + escape(attempt) + '">编辑</button>' + cancel + '</div></div>'
    }
    return `<button class="course-button course-row" ${attributes}>${mobile}${content}<span class="course-actions"><span class="edit-label">编辑</span>${gradeBadge}${status}</span></button>`
  }

  // Mobile only: tapping a course row opens an action popup (edit / retake /
  // delete) instead of showing those buttons inline. Each option reuses the
  // row's original button, so desktop behaviour and flows are unchanged.
  let pendingCourseActions = []
  // 打开课程操作菜单。
  function openCourseActions(row) {
    const edit = row.matches('button[data-course]') ? row : row.querySelector('button.edit-label[data-course]')
    const options = []
    if (edit) options.push({ label: '编辑课程', target: edit })
    const retry = row.querySelector('button[data-retake]')
    if (retry) options.push({ label: '安排重修', target: retry })
    const cancelRetry = row.querySelector('button[data-cancel-retry]')
    if (cancelRetry) options.push({ label: '取消重修', target: cancelRetry, danger: true })
    const remove = row.querySelector('button[data-unregister]')
    if (remove) options.push({ label: '删除课程', target: remove, danger: true })
    if (!options.length) return false
    pendingCourseActions = options
    $('course-action-title').textContent = row.querySelector('.course-mobile-code')?.textContent || '课程操作'
    $('course-action-meta').textContent = [
      row.querySelector('.course-mobile-english')?.textContent,
      row.querySelector('.course-mobile-chinese')?.textContent
    ].filter(Boolean).join(' · ')
    $('course-action-list').innerHTML = options.map((option, index) =>
      `<button type="button" class="course-action-option${option.danger ? ' danger' : ''}" data-course-action="${index}">${option.label}</button>`).join('')
    openDialog($('course-action-dialog'))
    return true
  }
  $('course-action-list').addEventListener('click', async event => {
    const option = event.target.closest('[data-course-action]')
    if (!option) return
    const target = pendingCourseActions[Number(option.dataset.courseAction)]?.target
    pendingCourseActions = []
    if (!(await closeForCurrentAccount($('course-action-dialog')))) return
    target?.click()
  })
  // iOS WebKit needs a click listener below document for taps on non-button
  // rows. The list stays mounted when term changes replace its contents.
  $('course-list').addEventListener('click', event => {
    if (!event.isTrusted || !phoneLayout.matches) return
    const row = event.target.closest('.course-row')
    if (!row || row.classList.contains('planned-course')) return
    if (openCourseActions(row)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }, true)

  // 整理分组。
  function group(key, title, credits, contents) {
    return `<details class="card group" data-group="${key}">
      <summary><span class="group-title">${title}</span><span class="group-meta"><span>${credits} 学分</span> ${disclosureLabel}</span></summary>
      <div class="group-body">${contents}</div>
    </details>`
  }

  // 保存分组状态。
  function rememberGroups() {
    if (system === 'US' && usView !== 'planned') return
    if (currentSearch().value.trim()) return
    const groups = Array.from($('course-list').querySelectorAll('details[data-group]'))
    courseDisclosure[system] = new Set(groups.filter(item => folding.get(item)?.opening ?? item.open).map(item => item.dataset.group))
  }

  // 生成目录模板。
  function catalogTemplate(curriculum) {
    // 试算时只显示一条有效成绩，避免把预设控件放进中方课程的编辑按钮。
    const readOnlyChina = curriculum === 'China' && inlineForecastMode.China
    const cacheKey = readOnlyChina ? 'China:forecast' : curriculum
    if (catalogTemplates.has(cacheKey)) return catalogTemplates.get(cacheKey)
    const template = document.createElement('template')
    const original = courseViews(data, curriculum)
    const major = data.major || 'finance'
    const courses = window.GPAwayCorrections?.plan(original,major,GPAwayMajors[major].terms,window.GPAwayReports?.patches) || original
    template.innerHTML = curriculum === 'US' ? plan.years.map((year, index) => {
      const yearly = courses.filter(course => course.year === year)
      const terms = plan.semesters.filter(term => term.year === year).map(term => {
        const semester = yearly.filter(course => course.term === term.index)
        const stats = summarize(semester)
        const key = 'term-' + term.index
        return `<details class="term" data-group="${key}">
          <summary><span class="term-label">${term.season}<span class="term-meta">${stats.total} 学分 · 计划学期绩点 ${stats.gpaText}</span></span><span class="disclosure-control">${disclosureLabel}</span></summary>
          ${semester.map(course => courseRow(course, true)).join('')}
        </details>`
      }).join('')
      return group('year-' + index, year, summarize(yearly).total, terms)
    }).join('') : plan.categories.map((category, index) => {
      const list = courses.filter(course => course.category === category)
      const rows = readOnlyChina ? list.map(c => courseRow(c, true)) : list.map(chinaCourseRows)
      return group('category-' + index, category, summarize(list).total, rows.join(''))
    }).join('')
    catalogTemplates.set(cacheKey, template)
    return template
  }

  // 显示预测分数。
  function displayForecastScore(output, value) {
    const previous = output.getAttribute('aria-label')
    if (previous === value) return
    output.setAttribute('aria-label', value)
    const animate = previous && !matchMedia('(prefers-reduced-motion: reduce)').matches && output.animate
    if (value === "—") {
      output.textContent = output.dataset.empty
      return
    }
    const offset = Number(value) > Number(previous) ? 100 : -100
    output.replaceChildren(...Array.from(value, (digit, i) => {
      if (digit === '.') return digit
      const slot = document.createElement('span')
      slot.className = 'forecast-digit'
      slot.setAttribute('aria-hidden', 'true')
      const current = document.createElement('i')
      current.textContent = digit
      slot.append(current)
      if (animate && previous[i] !== digit) {
        const old = document.createElement('i')
        old.dataset.previous = previous === '—' ? '' : previous[i]
        slot.append(old)
        const timing = {duration:560, delay:i*42, fill:'both', easing:'cubic-bezier(.16,1,.3,1)'}
        current.animate([{transform:'translateY('+offset+'%)'}, {transform:'translateY(0)'}], timing)
        // 处理动画结束。
        old.animate([{transform:'translateY(0)'}, {transform:'translateY('+(-offset)+'%)'}], timing).onfinish = () => old.remove()
      }
      return slot
    }))
  }

  // Session-only projections. Never write hypothetical grades to course records.
  const forecasts = { US: new Map(), China: new Map() }
  const inlineForecastMode = { US: false, China: false }
  let chinaForecast = false

  // 页面与服务端共用试算规则。所有变化仅落在 courseViews 生成的临时副本上。
  function forecastModel(system, forecastGrades, includePlan = false) {
    const registrations = system === 'US' ? data.registrations || {} : {}
    const rules = parseRules(data[system].rules)
    const letters = rules.filter(r => !r.range && r.upperExclusive === null && (r.point != null || ['P','W'].includes(r.key)))
    const planned = courseViews(data, system)
    const courses = withRegisteredGrades(system, planned)
    const registered = new Set(Object.values(registrations).flat())
    const covered = new Set(courses.map(c => c.id))
    const rows = []
    function add(course, part, rowId, id, code, status) {
      const retry = Retakes.latest(data[system].records[id])
      const pending = retry && !Retakes.graded(retry)
      const retryCourse = pending && system === 'US' && data.kwCourseMeta?.[id] ? registrationCourse(id,retry.term) : null
      if (pending) status = retry.term === Core.currentTermKey(data) ? 1 : 3
      if (status === 0) status = 3
      if (![1,3].includes(status) || courseCreditNote({...course,courseCode:code}) || !((retryCourse?.credits ?? part.credits) > 0)) return
      // 单独标识未注册的计划课程，撤课后不再沿用原有注册学期的预设。
      const planOnly = system === 'US' && !registered.has(id)
      const key = JSON.stringify([data.major,id,code,pending ? retry.term : planOnly ? 'planned' : null])
      if (planOnly && !includePlan && !forecastGrades.has(key)) return
      const display = retryCourse ? { ...course, name:retryCourse.name, credits:retryCourse.credits } : course
      rows.push({ course:display, part, rowId, original:part.point, key, status:status === 1 ? 1 : 0,
        ...(retryCourse ? { originalCredits:part.credits } : {}),
        code, retryTerm:pending ? retry.term : null })
    }
    for (const [index,c] of courses.entries()) {
      const rowId = planned[index]?.id ?? c.id
      if (c.gradeParts) {
        const members = electiveMembers(data,c.id)
        for (const part of c.gradeParts) {
          const member = members.find(m => m.course.code === part.code)
          if (member) covered.add(member.id)
          const status = member ? getRecord(data,'US',member.id).status : 0
          add(c,part,rowId,member?.id || c.id,part.code,status)
        }
      } else {
        add(c,c,rowId,c.id,courseIdentity(c,c).code,c.status)
      }
    }
    // 计划外的在修课程（含辅修）同样可以参与累计绩点试算。
    for (const id of registered) {
      if (covered.has(id)) continue
      const c = registrationCourse(id)
      if (!c || c.status === 2) continue
      const part = {...c,point:null}
      courses.push(part)
      add(c,part,c.id,id,courseIdentity(c,c).code,c.status)
    }
    const baseStats = summarize(courses)
    function calculate() {
      let count = 0
      for (const r of rows) {
        const selected = letters.find(l => l.key === forecastGrades.get(r.key))
        r.part.point = selected?.point ?? r.original ?? null
        if (r.originalCredits != null) r.part.credits = selected?.point != null ? r.course.credits : r.originalCredits
        if (selected && (!r.retryTerm || selected.point != null)) count++
      }
      const estimate = summarize(courses)
      return { count, value:estimate.gpaText, estimate }
    }
    return { rows, letters, baseStats, calculate }
  }

  function applyInlineForecastMode(list, sys) {
    const forecastGrades = forecasts[sys]
    const { rows, letters, baseStats, calculate } = forecastModel(sys, forecastGrades, true)
    const current = baseStats.gpaText
    const bar = document.createElement('section')
    bar.className = 'card forecast-total inline-forecast-bar'
    bar.innerHTML = `
      <div class="inline-forecast-main">
        <div>
          <div class="forecast-label">预计累计绩点</div>
          <div class="forecast-result"><output data-empty="${rows.length ? '选择字母成绩后即可试算' : '暂无可预设的课程'}" aria-live="polite" aria-atomic="true"></output><span class="forecast-delta" hidden></span></div>
          <div class="forecast-base">${current === '—' ? '' : '当前绩点 ' + current + ' · '}<span></span></div>
        </div>
        <div class="inline-forecast-btns">
          <button type="button" class="button secondary" data-inline-fc-reset disabled>清空预设</button>
          <button type="button" class="button primary" data-inline-fc-exit>完成预设</button>
        </div>
      </div>
      <p class="field-hint" style="margin:6px 0 0">${letters.some(r => r.point != null) ? '仅计入已出成绩和已预设的课程。刷新后清空，不影响正式成绩。' : '请先在设置中添加字母成绩对应的绩点规则。'}</p>`
    list.prepend(bar)

    const targets = new Map(Array.from(list.querySelectorAll('.course-row[data-course]'), row => [row.dataset.course, row]))
    const extra = rows.filter(r => !targets.has(r.rowId))
    if (extra.length) {
      const panel = document.createElement('section')
      panel.className = 'card forecast-group'
      panel.innerHTML = '<h2>计划外注册课程</h2>' + extra.map(r => courseRow(r.course, true)).join('')
      list.append(panel)
      panel.querySelectorAll('[data-course]').forEach(row => targets.set(row.dataset.course, row))
    }
    const controls = []
    for (const item of rows) {
      const row = targets.get(item.rowId)
      const actions = row?.querySelector('.course-actions')
      if (!actions) continue
      let grades = actions.querySelector('.inline-forecast-grades')
      if (!grades) {
        row.classList.add('inline-forecast-row')
        // Replace only the grade. The original status belongs to the actual
        // attempt, not to the projected grade or the term in the degree plan.
        grades = document.createElement('span')
        grades.className = 'inline-forecast-grades'
        actions.querySelector('.course-letter-badge')?.remove()
        actions.prepend(grades)
        for (const part of item.course.gradeParts || []) {
          if (!part.letter && !part.score) continue
          const previous = document.createElement('span')
          previous.className = 'course-meta'
          previous.textContent = part.code + ' · ' + (part.letter || part.score)
          grades.append(previous)
        }
      }
      const control = document.createElement('label')
      const sel = document.createElement('select')
      sel.className = 'inline-forecast-select'
      const { name } = courseIdentity(item.course, item.course)
      const label = item.code || name
      sel.setAttribute('aria-label', label + ' 预设成绩')
      if (item.course.gradeParts) control.append(item.code)
      if (item.retryTerm) {
        if (!item.course.gradeParts) control.append('原成绩 ' + (item.course.letterGrade || item.course.grade))
        const term = document.createElement('span')
        term.textContent = '重修 · ' + registrationTermLabel(item.retryTerm)
        control.append(term)
      }
      sel.add(new Option('未预设',''))
      for (const grade of letters) {
        if (!item.retryTerm || grade.point != null) sel.add(new Option(grade.key, grade.key))
      }
      sel.disabled = sel.options.length < 2
      sel.value = forecastGrades.get(item.key) || ''
      if (sel.selectedIndex < 0) sel.selectedIndex = 0
      sel.addEventListener('change', () => {
        if (sel.value) forecastGrades.set(item.key, sel.value)
        else forecastGrades.delete(item.key)
        updateInline()
      })
      control.append(sel)
      grades.append(control)
      controls.push(sel)
    }

    const resetBtn = bar.querySelector('[data-inline-fc-reset]')
    function updateInline() {
      const { count, estimate } = calculate()
      displayForecastScore(bar.querySelector('output'), estimate.gpaText)
      const delta = bar.querySelector('.forecast-delta')
      const diff = estimate.gpa == null || baseStats.gpa == null ? NaN : estimate.gpa - baseStats.gpa
      delta.hidden = !Number.isFinite(diff) || Math.abs(diff) < .005
      delta.textContent = delta.hidden ? '' : '较当前 ' + (diff > 0 ? '+' : '') + diff.toFixed(2)
      bar.querySelector('.forecast-base span').textContent = '已预设 ' + count + ' 门'
      bar.querySelector('.forecast-label').textContent = !count && current !== '—' ? '当前累计绩点' : '预计累计绩点'
      bar.querySelector('.forecast-base').hidden = !count
      resetBtn.disabled = !count
    }
    resetBtn.onclick = () => {
      forecastGrades.clear()
      controls.forEach(sel => { sel.selectedIndex = 0 })
      updateInline()
    }
    bar.querySelector('[data-inline-fc-exit]').onclick = () => {
      inlineForecastMode[sys] = false
      renderCourses(false)
    }
    updateInline()
  }

  // 渲染课程页面。
  function minorReference(campus, source) {
    return window.GPAwayCorrections?.minor(campus,source,window.GPAwayReports?.patches) || source
  }
  window.addEventListener('gpaway:catalog-updated', () => {
    catalogTemplates.clear()
    registrationTemplates.clear()
    if (page !== 'courses') return
    const selected = $('course-list').dataset.keanIndex
    rememberGroups()
    renderCourses()
    if (selected != null && usView==='minor') {
      $('course-list').querySelector('[data-campus="kean"][data-minor-index="'+selected+'"]')?.click()
    }
  })
  function renderCourses(animated = false) {
    const list = $('course-list')
    list.dataset.system = system
    $('course-search').closest('.course-search').hidden = system !== 'US'
    $('china-course-search').closest('.course-search').hidden = system !== 'China'
    if (system === 'US' && usView === 'forecast') {
      usView = 'planned'
      inlineForecastMode.US = true
    }
    if (system === 'China' && (chinaForecast || chinaGuide)) {
      if (chinaForecast) inlineForecastMode.China = true
      chinaForecast = false
      chinaGuide = false
    }

    const showingMinor = system === 'US' && usView === 'minor'
    delete list.dataset.keanIndex
    const section = system==='China' ? 'plan'
      : showingMinor ? 'minor' : usView==='guide' ? 'guide' : usView==='planned' ? 'plan' : null
    const en = window.GPAwayI18n?.isEn?.()
    const context = system==='China' ? (en ? 'Chinese curriculum' : '中方课程')
      : section==='plan' ? GPAwayMajors[data.major || 'finance'].name : (en ? 'US curriculum' : '美方课程')
    window.GPAwayReports?.section(section,context)
    const navigation = $('course-navigation')
    for (const button of navigation.querySelectorAll('[data-system="China"], [data-us-root], [data-usview]')) {
      const active = system === 'China'
        ? button.dataset.system === 'China'
        : Boolean(button.dataset.usRoot) || button.dataset.usview === usView
      if (active) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    }
    const usDock = $('us-course-dock')
    if (usDock) {
      const showUsDock = system === 'US'
      usDock.hidden = !showUsDock
      usDock.style.display = showUsDock ? '' : 'none'
      for (const tab of usDock.querySelectorAll('[data-usview]')) {
        const isAct = showUsDock && tab.dataset.usview === usView
        tab.setAttribute('aria-selected', String(isAct))
        if (isAct) tab.setAttribute('aria-current', 'page')
        else tab.removeAttribute('aria-current')
      }
    }
    const mUsWrap = $('m-us-subpills-wrap')
    if (mUsWrap) {
      mUsWrap.hidden = system !== 'US'
      mUsWrap.classList.toggle('is-collapsed', system !== 'US')
    }
    const viewTitles = { registered: '注册课程', planned: '计划课程', guide: '课程导览', minor: '辅修课程要求' }
    $('courses-title').textContent = system === 'China' ? '中方课程' : (viewTitles[usView] || '美方课程')
    $('ge-catalog-open').hidden = system !== 'US' || usView !== 'planned'
    const fcToggle = $('inline-forecast-toggle')
    if (fcToggle) {
      const canForecast = (system === 'US' && usView === 'planned') || system === 'China'
      fcToggle.hidden = !canForecast
      const isOn = canForecast && Boolean(inlineForecastMode[system])
      fcToggle.setAttribute('aria-pressed', String(isOn))
      fcToggle.classList.toggle('is-active', isOn)
      fcToggle.textContent = isOn ? '退出预设成绩' : '预设成绩'
    }
    $('cg-cn-mobile').hidden = true
    // 固定美方课程搜索框：课程导览复用顶部统一搜索框，不隐藏不移位
    if(system === 'China' ? chinaGuide : usView === 'guide'){
      $('china-search-wrap').hidden = system !== 'China'
      $('us-search-wrap').hidden = system !== 'US'
      $('course-search-results').hidden = true
      $('course-feedback').textContent = ''
      list.hidden = false
      window.renderCourseGuide(list, system === 'China', currentSearch()?.value || '', { hideInnerSearch: true })
      return
    }
    if (showingMinor) {
      renderMinorCatalog(list)
      filterCourses()
      if (animated) enter(list.hidden ? $('course-search-results') : list, 6)
      return
    }
    if (system === 'US' && usView === 'registered') {
      renderRegistration()
    } else {
      const content = catalogTemplate(system).content.cloneNode(true)
      for (const details of content.querySelectorAll('[data-group]')) {
        details.open = inlineForecastMode[system] ? true : courseDisclosure[system].has(details.dataset.group)
      }
      list.replaceChildren(content)
      if (inlineForecastMode[system] && ((system === 'US' && usView === 'planned') || system === 'China')) {
        applyInlineForecastMode(list, system)
      }
    }
    list.querySelectorAll('.course-main strong, .course-name').forEach(el => {
      if (el.textContent.includes('习近平')) el.classList.add('is-allow-wrap')
    })
    filterCourses()
    if (animated) {
      const surface = list.hidden ? $('course-search-results') :
        list.querySelector('.registration-list') || (phoneLayout.matches && list.firstElementChild) || list
      if (!surface.hidden) enter(surface, 6)
    }
  }


  // 读取注册数据。
  function registrationData() {
    if (!data.registrations) {
      data.registrations = { '0-秋季': plan.US.filter(c => data.US.records[c.id]?.status === 1).map(c => c.id) }
    }
    return data.registrations
  }

  // 解析注册课程。
  function registrationCourse(id, term, source = data) {
    const course = findCourse('US', id, source.major, source.kwCourseMeta || {})
    if (!course) return undefined
    const record = getRecord(source, 'US', id, term)
    // 目录外课程的学分可能逐次变化。累计绩点使用和成绩相同的那次修读。
    let details = course
    if (course === source.kwCourseMeta?.[id]) {
      const key = term || record.retakeTerm || Retakes.terms.find(t => source.registrations?.[t]?.includes(id))
      details = GPAwayTermPlanner.termCourseDetails(source, id, key) || course
    }
    const pairPart = course.geGroup && GPAwayGE.find(course.slotId ? course.code : record.courseCode)
    const credits = pairPart?.pair ? pairPart.credits : enrolledCredits(source, course, record, term) ?? details.credits
    return { ...course, ...record, name: details.name, credits,
      requirement: course.requirement || record.requirement, statusText: Core.statuses[record.status] }
  }

  // 获取待定选修。
  function pendingElectives(slotId) {
    return [...selectedElectives].filter(([id]) => id === slotId || electiveComponent(id)?.slotId === slotId)
  }

  // 生成辅修目录内容。
  function minorCatalogMarkup() {
    // 构造卡片列表。
    const cards = (plans, campus) => plans.map((source, index) => {
      const plan = minorReference(campus,source)
      const units = campus === 'kean' && plan.credits != null ? plan.credits + ' 学分' : plan.credits
      return `<button type="button" class="ge-entry cg-tile" data-campus="${campus}" data-minor-index="${index}">
        <strong>${escape(plan.name)}</strong>
        <span class="ge-course-meta">${escape(units || '总学分未公布')}</span>
      </button>`
    }).join('')
    return `
      <div class="minor-campuses">
        <section class="cg"><h3>温州肯恩大学辅修</h3>
          <div class="ge-grid">${cards(minorPlans, 'wku')}</div>
        </section>
        <section class="cg"><h3>美国肯恩大学辅修</h3>
          <div class="ge-grid">${cards(keanMinors, 'kean')}</div>
        </section>
      </div>
    `
  }

  // 显示辅修目录。
  function renderMinorCatalog(list) {
    list.innerHTML = `${minorCatalogMarkup()}
      <div class="minor-credit-heading" hidden>
        <button type="button" class="button">返回辅修列表</button><h3></h3>
      </div>
      <div id="minor-requirements" hidden></div>
      <div id="kean-requirements" hidden></div>`
    const catalog = list.querySelector('.minor-campuses')
    const heading = list.querySelector('.minor-credit-heading')
    const back = heading.querySelector('button')
    // 打开辅修详情。
    function showMinor(button, interactive) {
      const kean = button.dataset.campus === 'kean'
      const minor = minorReference(button.dataset.campus,(kean ? keanMinors : minorPlans)[button.dataset.minorIndex])
      if (kean) list.dataset.keanIndex = button.dataset.minorIndex
      const en = window.GPAwayI18n?.isEn?.()
      const campus = kean ? (en ? 'Kean' : '美肯') : (en ? 'WKU' : '温肯')
      window.GPAwayReports?.section('minor',campus+' · '+minor.name)
      selectedMinor = kean ? '' : minor.source
      catalog.hidden = true
      heading.hidden = false
      heading.querySelector('h3').textContent = minor.name
      if (kean) renderKeanMinor(minor, $('kean-requirements'))
      else renderMinorRequirements(interactive)
      if (interactive) {
        enter(kean ? $('kean-requirements') : $('minor-requirements'), 0)
        back.focus({ preventScroll: true })
        resetPageScroll()
      }
      // 返回辅修目录。
      back.onclick = () => {
        delete list.dataset.keanIndex
        window.GPAwayReports?.section('minor', en?'US curriculum':'美方课程')
        selectedMinor = ''
        for (const output of [$('minor-requirements'), $('kean-requirements')]) {
          output.hidden = true
          output.replaceChildren()
        }
        heading.hidden = true
        catalog.hidden = false
        enter(catalog)
        button.focus()
      }
    }
    // 处理目录内的课程选择。
    catalog.onclick = event => {
      const button = event.target.closest('[data-minor-index]')
      if (button) showMinor(button, true)
    }
    const index = minorPlans.findIndex(plan => plan.source === selectedMinor)
    if (index >= 0) showMinor(catalog.querySelectorAll('[data-campus="wku"]')[index], false)
  }

  // 辅修清单保留方案和成绩要求。具体课程的先修条件只在点开时查询 KeanWISE。
  function minorCourseRow(campus, code, contents) {
    const classes = 'course-button minor-course course-row'
    if (!isKeanCourse(code)) return `<div class="${classes}">${contents}</div>`
    return `<button type="button" class="${classes}" data-minor-requisites="${escape(code)}"
      data-minor-campus="${campus}" aria-haspopup="dialog">${contents}</button>`
  }

  // 展示Kean辅修方案。
  function renderKeanMinor(minor, output) {
    output.hidden = false
    // 统计学分。
    const credits = value => value == null ? '' : value + ' 学分'
    const statuses = new Map()
    for (const { course } of courseSearchIndex()) {
      const { code } = courseIdentity(course, course)
      if (code && course.status) statuses.set(courseKey(code), course.status)
    }
    // 生成数据行。
    const row = ([code, title, units, note, , correction]) => {
      if (!code && !units) return `<div class="minor-rule">${escape(title)}${note ? ' · ' + escape(note) : ''}</div>`
      const status = isKeanCourse(code) ? statuses.get(courseKey(code)) || 0 : null
      const meta = [correction?.code ?? code, credits(units)].filter(Boolean).join(' · ')
      return minorCourseRow('u', correction?.code ?? code, `
        ${mobileCourseRow({code, name:title, credits:units, system:'US', correction}, status == null ? '' : Core.statuses[status], statusClass(status), note)}
        <span><span class="course-title">${escape(title)}</span>
          ${meta ? `<span class="course-meta">${escape(meta)}</span>` : ''}
          ${note ? `<span class="course-meta">${escape(note)}</span>` : ''}
        </span>
        ${status == null ? '' : `<span class="course-actions"><span class="badge${statusClass(status)}">${escape(Core.statuses[status])}</span></span>`}
      `)
    }
    // 构造要求区块。
    function requirementBlocks(rows, title, rule) {
      // 生成条件连接符。
      const connector = r => !r[0] && ['或', '且'].includes(r[1])
      if (!rows.some(connector)) return rows.map(row).join('')
      if (!title.includes('必修') && !rule.includes('每组各选')) {
        return rows.filter(r => !connector(r)).map(row).join('')
      }
      const blocks = []
      for (let i = 0; i < rows.length; i++) {
        if (connector(rows[i]) || rows[i][1] === '从后续指定清单选1门') continue
        const courses = [rows[i]]
        while (rows[i+2] && connector(rows[i+1]) && rows[i+1][1] === '或') {
          courses.push(rows[i+2])
          i += 2
        }
        if (courses.length === 1 && blocks.at(-1)?.fixed) blocks.at(-1).courses.push(...courses)
        else blocks.push({ courses, fixed: courses.length === 1 })
      }
      return blocks.map(({courses, fixed}, i) => {
        const topic = { 'ID 1400': '入门课程', 'CPS 2800': '核心课程', 'CPS 3830': '机器学习' }[courses[0][0]]
        const label = fixed ? (courses.length > 1 ? '全部必修' : '必修') : courses.length + ' 选 1'
        return `<section class="minor-block"><h4>${topic || '第 ' + (i+1) + ' 组'}<span>${label}</span></h4>
          <div>${courses.map(row).join('')}</div></section>`
      }).join('')
    }
    // 整理分组。
    const group = ({ title, credits: units, rule, rows }) => {
      const fixed = !rule && rows.length && rows.every(([code,, value]) => isKeanCourse(code) && Number.isFinite(value)) &&
        rows.reduce((total, row) => total + row[2], 0) === units
      const label = [title, fixed ? rows.length + ' 门' : '', credits(units)].filter(Boolean).join(' · ')
      const heading = `<span>${escape(label)}${rule ? `<small class="minor-note">${escape(rule)}</small>` : ''}</span>`
      if (!rows.length) return `<section class="card registration-header">${heading}</section>`
      return `<details class="card minor-group" open>
        <summary>${heading}<span class="disclosure-control">${disclosureLabel}</span></summary>
        <div class="registration-list">${requirementBlocks(rows, title, rule)}</div>
      </details>`
    }
    output.innerHTML = `
      <section class="card registration-header minor-overview">
        <div class="minor-credit-heading">
          <div class="minor-credit-title"><h3>学分要求</h3><strong>${escape(credits(minor.credits) || '总学分未公布')}</strong></div>
          ${minor.document
            ? ''
            : `<a class="doc-download-pill" href="${escape(minor.officialUrl)}" target="_blank" rel="noopener">前往官网查看</a>` }
        </div>
        <p class="course-meta minor-credit-note">${escape(minor.english)}</p>
        <p class="course-meta minor-credit-note">最低成绩要求 ${escape(minor.grade)}</p>
        <p class="course-meta minor-credit-note">${escape(minor.note)}</p>
        <p class="course-meta minor-credit-note">校级通则：通常至少 15 学分，其中至少 6 学分为 3000–4000 级。转入学分通常不超过总学分的一半，辅修不得与主修同专业。</p>
      </section>
      <div class="minor-groups">${minor.groups.map(group).join('')}</div>`
    enter(output)
  }

  // 渲染辅修要求。
  function renderMinorRequirements(animated = false) {
    const container = $('minor-requirements')
    const minor = minorReference('wku',minorPlans.find(item => item.source === selectedMinor))
    container.hidden = !minor
    if (!minor) {
      container.replaceChildren()
      return
    }
    const majorCourses = new Map(courseViews(data, 'US').map(course => [course.id, course]))
    const satisfied=new Set()
    // 渲染辅修课程行。
    const renderMinorCourseRows = (group, rows) => rows.length ? `<div class="registration-list">${rows.map(([code, title, credits, note, , correction]) => {
      const major = majorCourses.get(code)
      const course = major || plan.minorCourses.get(code) || { id: code, code, system: 'US' }
      const record = getRecord(data, 'US', code)
      const displayedCredits = correction?.credits ?? (course.fixedCredits ? course.credits : record.courseCredits ?? credits ?? course.credits)
      const badge = statusClass(record.status)
      const outcome = Core.courseResult(record,parseRules(data.US.rules),{...course,minimum:minor.minimum})
      if (outcome.requirementMet) satisfied.add(courseKey(record.courseCode || code))
      const statusText = outcome.needsRetake ? '重修' : record.status === 2 && !outcome.requirementMet ? '未满足' : Core.statuses[record.status]
      const detail = [major && '包含在四年计划里', group.choice && record.status === 0 && '待选择',
        !course.minorElective && !Number.isFinite(displayedCredits) && '学分待核对', note].filter(Boolean).join(' · ')
      const reference = {...course, ...record, name:title, credits:displayedCredits, correction}
      return minorCourseRow('w', referenceIdentity(reference).code, `
        ${mobileCourseRow(reference, statusText, badge, detail)}
        <span>${courseSummary(reference)}
          ${major ? '<span class="course-credit-note minor-plan-note">包含在四年计划里</span>' : ''}
          ${group.choice && record.status === 0 ? '<span class="course-credit-note minor-plan-note">待选择</span>' : ''}
          ${!course.minorElective && !Number.isFinite(displayedCredits) ? '<span class="course-credit-note minor-plan-note">学分待核对</span>' : ''}
          ${note ? `<span class="course-meta">${escape(note)}</span>` : ''}
        </span>
        <span class="course-actions">
          <span class="badge ${badge}">${statusText}</span>
        </span>
      `)
    }).join('')}</div>` : ''

    // 对课程行分组。
    const groupRows = g => {
      let visibleSlots = g.slots || 0
      if (g.maxSlots) {
        const lastFilled = g.slotIds.findLastIndex(id => {
          const record = data.US.records[id]
          return record?.courseName || record?.courseCode || record?.grade || record?.score
        })
        visibleSlots = Math.max(visibleSlots, lastFilled + 2)
      }
      const ids = g.slotIds.filter((id, index) => index < visibleSlots || Object.hasOwn(data.US.records, id))
      return [...(g.courses || []), ...ids.map(id => [id, '待选择'])]
    }

    const blocks = []
    for (let i = 0; i < minor.groups.length; i++) {
      const group = minor.groups[i]
      const rows = groupRows(group)
      if (!rows.length && i + 1 < minor.groups.length && minor.groups[i + 1].choice) {
        const subs = []
        while (i + 1 < minor.groups.length && minor.groups[i + 1].choice) {
          i++
          const sub = minor.groups[i]
          subs.push(`<details class="minor-subgroup" open>
            <summary><span>${escape(sub.title)}${sub.note ? `<small class="minor-note">${escape(sub.note)}</small>` : ''}</span><span class="disclosure-control">${disclosureLabel}</span></summary>
            ${renderMinorCourseRows(sub, groupRows(sub))}
          </details>`)
        }
        blocks.push(`<details class="card minor-group" open>
          <summary><span>${escape(group.title)}${group.note ? `<small class="minor-note">${escape(group.note)}</small>` : ''}</span><span class="disclosure-control">${disclosureLabel}</span></summary>
          <div class="minor-subgroups">${subs.join('')}</div>
        </details>`)
      } else {
        blocks.push(`<details class="card minor-group"${group.reference ? '' : ' open'}>
          <summary><span>${escape(group.title)}${group.note ? `<small class="minor-note">${escape(group.note)}</small>` : ''}</span><span class="disclosure-control">${disclosureLabel}</span></summary>
          ${renderMinorCourseRows(group, rows)}
        </details>`)
      }
    }

    container.innerHTML = `
      <section class="card registration-header minor-overview">
        <div class="minor-credit-heading">
          <div class="minor-credit-title"><h3>学分要求</h3><strong>${escape(minor.credits || '总学分未注明')} · 已达最低成绩要求 ${satisfied.size} 门</strong></div>
        </div>
        ${minor.minimum ? `<p class="course-meta minor-credit-note">最低成绩要求 ${escape(minor.minimum)}${minor.letterGrade ? '（等级制）' : ''}</p>` : ''}
        ${minor.creditNote ? `<p class="course-meta minor-credit-note">${escape(minor.creditNote)}</p>` : ''}
      </section>
      <div class="minor-groups">${blocks.join('')}</div>
    `
    if (animated) enter(container)
  }
  function requestRegistrationRemoval(id, fromMatins=false) {
    const course = registrationCourse(id, registrationTerm)
    if (!course || !registrationData()[registrationTerm]?.includes(course.id)) return
    if (course.retakes?.length && Retakes.latest(course).term !== registrationTerm) {
      announce('请先移除后续学期的重修记录')
      return
    }
    $('remove-dialog').querySelector('.muted').textContent = course.retakeTerm
      ? '移除本次重修及其成绩后，将恢复上一次成绩。'
      : '要从当前学期移除这门课程吗？若没有其他学期的注册记录，已录入的成绩也会一并清除。'
    pendingRemoval = { term: registrationTerm, id: course.id, account:window.__gpawayActiveAccount?.keyId, before:data }
    $('remove-course-summary').innerHTML = courseSummary(course, fromMatins, false, fromMatins ? registrationTermLabel(registrationTerm) : '')
    $('remove-confirmation').value = ''
    $('remove-word').textContent = ''
    $('remove-verification').hidden = true
    $('remove-submit').textContent = '确认删除'
    $('remove-submit').disabled = false
    message('remove-error', '')
    openDialog($('remove-dialog'))
  }
  // Site links can only open a native screen. A removal still needs the
  // registered course, the account's current data and both confirmation steps.
  function openMatinsDestination(card, owner) {
    if (window.__gpawayActiveAccount?.keyId!==owner || page!=='analysis' || card?.type!=='site_navigation') return
    if (card.target==='settings' && card.section==='sync') {
      openPage('settings')
      document.querySelector('[data-settings-open="sync"]')?.click()
      return
    }
    if (card.target==='settings' || card.target==='favorites') return openPage(card.target)
    if (!['removal','registered','calendar','catalog','subscription'].includes(card.target)) return
    const planner=window.GPAwayTermPlanner
    const current=Core.currentTermKey(data)
    const idx=Retakes.terms.indexOf(current)
    const next=idx>=0 && Retakes.terms.slice(idx+1).find(key=>/秋季|春季/.test(key))
    const term=card.term==='current'?current:card.term==='next'?next:planner.canonicalTerm(card.term)
    if (card.term && (!term || (!Retakes.terms.includes(term)&&!planner.resolveTermKey(data,term)))) {
      const needsCurrent = idx < 0 && (card.term === 'current' || card.term === 'next')
      announce(needsCurrent ? '请先到「设置 → 学期设置」选择当前学期。' : planner.termResolutionMessage(data, card.term))
      return
    }
    if (term) selectPlanningTerm(term)
    if (card.target==='catalog') return openPage('keanwise',term?browsingTerm:undefined)
    if (card.target==='calendar'||card.target==='subscription') {
      openPage('calendar',term?browsingTerm:undefined)
      if(card.target==='subscription')window.GPAwayCalendarSubscription?.open(browsingTerm)
      return
    }
    startCourses('US')
    if(card.target!=='removal'||!card.course)return
    const matches=(registrationData()[registrationTerm]||[]).filter(id=>{
      const row=registrationCourse(id,registrationTerm)
      return row && planner.normalizeCourseCode(row.courseCode||row.code||id)===card.course
    })
    if(matches.length===1)requestRegistrationRemoval(matches[0],true)
    else announce('请在注册课程中核对学期和课号。')
  }

  // 生成注册学期标签。
  function registrationTermLabel(key) {
    if (!key) return '暂未设置'
    const [year, season] = key.split('-')
    return plan.years[Number(year)] + ' · ' + season + '学期'
  }

  // 构造学期选择器。
  function termPicker(id, label, selected, optional = false) {
    const seasons = index => registrationSeasonGroups.map(({ name, seasons }) => `
          <div class="registration-season-group" role="group" aria-label="${name}">
            <p class="registration-season-heading">${name}</p>
            ${seasons.map(season => {
              const value = index + '-' + season
              return `<button type="button" data-term-choice="${value}" aria-pressed="${value === selected}">${season}学期</button>`
            }).join('')}
          </div>`).join('')
    const options = optional ? seasons(data.studyYear ?? selected?.split('-')[0] ?? 0) : plan.years.map((year, index) => `
      <details class="registration-year">
        <summary><span>${escape(year)}</span><span class="disclosure-control">${disclosureLabel}</span></summary>
        <div class="registration-seasons">${seasons(index)}</div>
      </details>`).join('')
    const title = optional && selected ? selected.split('-')[1] + '学期' : registrationTermLabel(selected)
    return `<div class="registration-term-field">
      <label for="${id}">${label}</label>
      <button id="${id}" class="term-picker-trigger" type="button" popovertarget="${id}-menu">
        <span>${escape(title)}</span><span class="picker-action" aria-hidden="true">选择</span>
      </button>
      <div id="${id}-menu" class="term-picker-menu" popover aria-label="${label}">
        ${optional ? `<div class="registration-season-group"><button type="button" data-term-choice="" aria-pressed="${!selected}">暂未设置</button></div>` : ''}
        ${options}
      </div>
    </div>`
  }

  // 显示注册课程。
  function registrationRows(key, rows, addition) {
    // 以加入后的登记副本预检，换班或给已有登记补班时与保存后的学分完全相同。
    const source = addition ? structuredClone(data) : data
    if (addition) window.GPAwayTermPlanner.registerSection(source, addition.section, addition)
    const courses = rows || (source.registrations?.[key] || []).map(id => registrationCourse(id, key, source)).filter(Boolean)
    return courses.map(c => ({
      id:c.id, code:c.courseCode || c.code || c.id,
      // 注册上限按实际选课学分计算，含不计入毕业学分的 ESL。
      credits:c.credits
    }))
  }

  function registrationLoad(key, rows) {
    const planner = window.GPAwayTermPlanner
    const sections = planner.scheduledFor(data, key).flatMap(plan => plan.sections)
    return planner.termWorkload(data, key, registrationRows(key, rows), sections)
  }

  function advisorNotice(key, load) {
    if (!key) return ''
    const { cap, credits, needsApproval, pending, creditBreakdown } = load || registrationLoad(key)
    const note = pending?.length ? `<div class="kw-banner kw-banner-warn" role="status"><span>学分待核对</span> · <span data-i18n-skip>${escape(pending.join(', '))}</span></div>` : ''
    if (!needsApproval) return note
    return note + `<div class="kw-banner kw-banner-warn cal-advisor-row" role="status">
      <span>${creditBreakdown?.plannedCredits ? '若全部注册，本学期共' : '本学期共'} <strong>${credits} 学分</strong>，超出 ${cap} 学分上限，需要 Advisor 批准。</span>
      <button class="button secondary kw-btn-sm" type="button" data-advisor-approved="${escape(key)}" title="仅在 GPAway 记录本学期的批准学分">已获批准</button>
    </div>`
  }

  window.__gpawayRegistrationRows = registrationRows
  // 仅在选班通过目录的学分与冲突检查后，与正式登记同一次保存。
  window.__gpawayResolvePendingCourse = (next, outcome, pending) => {
    const {section,termKey} = outcome
    const code = window.GPAwayTermPlanner.canonicalTerm(section.termCode)
    const rows = next.kwPendingCourses || []
    const index = rows.findIndex(row => row.termCode === code && row.title === pending.title)
    if (index < 0 || code !== pending.termCode) throw new Error('账号或课表已变更，请重新选择。')
    const id = section.registrationId
    const record = Core.getRecord(next,'US',id,'original')
    if (record.grade || record.status === 2 || record.retakes?.length || (record.syncTerm && record.syncTerm !== termKey)) {
      throw new Error('该课程已有其他学期的记录，请先在注册课程中核对或安排重修。')
    }
    record.confirmed = true
    record.status = rows[index].state === 'IN_PROGRESS' ? 1 : 0
    record.syncTerm = termKey
    Retakes.save(next,id,termKey,record)
    section.pluginRegistered = true
    if (record.status === 0 && termKey === Core.currentTermKey(next)) section.pluginNotStarted = true
    section.pluginSourceTitle = rows[index].title
    rows.splice(index,1)
    if (!rows.length) delete next.kwPendingCourses
  }
  window.__gpawayAdvisorNotice = advisorNotice

  function renderRegistration() {
    const list = $('course-list')
    const ids = registrationData()[registrationTerm] || []
    const rows = ids.map(id => registrationCourse(id, registrationTerm)).filter(Boolean)
    const load = registrationLoad(registrationTerm, rows)
    const { credits, cap, pending, creditBreakdown } = load
    const registeredCredits = creditBreakdown?.registeredCredits ?? credits
    const extraFee = Math.max(0, registeredCredits - cap) * 2030
    const allGraded = rows.length > 0 && rows.every(c => Boolean(c.grade || c.score || c.letterGrade || c.status === 2))
    let termGpaText = '—'
    let totalGpaText = '—'
    if (allGraded) {
      const usRules = parseRules(data.US.rules)
      const termViews = rows.map(c => ({ ...c, point: Core.courseResult(c, usRules, c).point }))
      termGpaText = summarize(termViews).gpaText
      totalGpaText = summarize(withRegisteredGrades('US', courseViews(data, 'US'))).gpaText
    }
    list.innerHTML = `
      <section class="card registration-panel">
        <header class="registration-header">
          <div class="registration-toolbar">
            ${termPicker('registration-term', '注册学期', registrationTerm)}
            <button class="button primary" id="add-registration">＋ 添加注册课程</button>
          </div>
          <div class="registration-stats">
            <span>学分上限 <strong>${cap}</strong></span>
            <span>本学期已注册学分 <strong>${registeredCredits}${pending?.length ? ' + ?' : ''}</strong></span>
            ${creditBreakdown?.plannedCredits ? `<span>计划中学分 <strong>${creditBreakdown.plannedCredits}</strong></span>` : ''}
            ${allGraded ? `<span>学期绩点 <strong>${termGpaText}</strong></span><span>总绩点 <strong>${totalGpaText}</strong></span>` : ''}
            ${extraFee ? `<span>需要额外缴纳的费用 <strong>${extraFee.toLocaleString('zh-CN')} 元</strong></span>` : ''}
          </div>
          ${advisorNotice(registrationTerm, load)}
        </header>
        <div class="registration-list">${rows.map(course => courseRow(course)).join('') || '<p class="registration-empty">本学期暂无注册课程。</p>'}</div>
      </section>`
  }
  document.addEventListener('click', event => {
    const b=event.target.closest('button'); if(!b)return
    if ('advisorApproved' in b.dataset) {
      const key = b.dataset.advisorApproved
      if (!Retakes.terms.includes(key)) return
      const { needsApproval, credits, approvalKey } = registrationLoad(key)
      if (needsApproval) window.GPAwayPlannerBridge?.updateData(next => {
        (next.advisorApprovals ||= {})[approvalKey] = credits
      })
      return
    }
    if ('termChoice' in b.dataset) {
      const menu = b.closest('.term-picker-menu')
      const value = b.dataset.termChoice
      menu.hidePopover()
      if (menu.id === 'current-term-menu') {
        try {
          updateData(next => {
            next.currentTerm = value || null
            next.followWkuCalendar = false
          })
          if (value) selectPlanningTerm(value)
          announce('当前学期已保存')
        } catch (error) {
          announce(error.message)
        }
        render()
        window.__gpawaySafeFocus?.($('current-term'), { preventScroll: true })
      } else {
        selectPlanningTerm(value)
        renderCourses(true)
        window.__gpawaySafeFocus?.($('registration-term'), { preventScroll: true })
      }
    }
    if (b.id === 'inline-forecast-toggle') {
      currentSearch().value = ''
      inlineForecastMode[system] = !inlineForecastMode[system]
      renderCourses(false)
      resetPageScroll()
      return
    }
    if (b.dataset.usview) {
      const nextView = b.dataset.usRoot && page === 'courses' && !$('courses-page').hidden && system === 'US' ? usView : b.dataset.usview
      system = 'US'
      if (nextView === 'minor' && usView !== 'minor') selectedMinor = ''
      usView = nextView
      if (usView === 'planned') courseDisclosure.US = new Set(defaultGroups.US)
      if (page !== 'courses' || $('courses-page').hidden) openPage('courses')
      else {
        renderCourses(true)
        resetPageScroll()
      }
    }
    if (b.dataset.retake) openRetake(b.dataset.retake)
    if (b.dataset.cancelRetry && system === 'China') {
      const id = b.dataset.cancelRetry
      const last = Retakes.latest(data.China.records[id])
      if (!last || Retakes.graded(last)) return
      updateData(next => next.China.records[id].retakes.pop())
      renderCourses(true)
      announce('已取消重修')
    }
    if (b.dataset.unregister) requestRegistrationRemoval(b.dataset.unregister)
    if (b.dataset.registrationSource) renderRegistrationOptions(b.dataset.registrationSource, true)
    if (b.dataset.geSelect) {
      const slotId = b.dataset.geSelect
      const slot = findCourse('US', slotId)
      if (!slot?.minorElective && !slot?.geGroup && !slot?.alternatives?.length) return
      const members = electiveMembers(data, slotId).map(member => member.course)
      const pending = pendingElectives(slotId).map(([, choice]) => choice)
      const pair = members[0]?.pair || pending.find(choice => choice.pair)?.pair
      const selected = new Set(pair ? [...members, ...pending].map(course => course.code) : [])
      GPAwayGE.openPicker(slot.geGroup, {
        currentCode: selectedElectives.get(slotId)?.code || registrationCourse(slotId).courseCode,
        pair, selected, title: slot.minorElective ? "选择辅修课程" : slot.name, requirement: slot.requirement,
        alternatives: slot.choices || slot.alternatives?.map(code => ({
          code, title: alternativeTitle(code), credits: slot.credits
        }))
      }, b, choice => {
        const id = choice.pair ? slotId + '::' + choice.code : slotId
        validateElective(data, id, choice)
        if (choice.pair && selectedElectives.has(slotId)) {
          selectedElectives.delete(slotId)
          selectedRegistrations.delete(slotId)
        }
        selectedElectives.set(id, choice)
        selectedRegistrations.add(id)
        syncRegistrationSelection()
        message('registration-error', '')
      })
    }
    if (b.dataset.geClear) {
      for (const [id] of pendingElectives(b.dataset.geClear)) {
        selectedElectives.delete(id)
        selectedRegistrations.delete(id)
      }
      syncRegistrationSelection()
    }
    if (b.id === 'add-registration') openRegistration(b)
  })

  async function openRegistration(button) {
    if (button.disabled) return
    const term=registrationTerm
    const owner=window.__gpawayActiveAccount?.keyId
    const active=()=>button.isConnected && page==='courses' && term===registrationTerm &&
      owner===window.__gpawayActiveAccount?.keyId && !document.querySelector('dialog[open]')
    const target=window.GPAwayTermPlanner.calendarTermCode(data,term,browsingTerm)
    button.disabled=true
    button.setAttribute('aria-busy','true')
    try {
      if (target && await window.GPAwayKeanwiseCatalog?.openForTerm?.(target,active)) return
    } finally {
      button.disabled=false
      button.removeAttribute('aria-busy')
    }
    if (!active()) return
    // Past, unpublished and temporarily unavailable terms cannot be silently replaced by another semester.
    selectedRegistrations.clear()
    selectedElectives.clear()
    renderRegistrationOptions('plan')
    $('registration-fallback-term').textContent=registrationTermLabel(term)
    openDialog($('registration-dialog'))
  }

  // 挂载全部课程。
  function mountAllCourses(list) {
    const search = list.querySelector('[data-all-search]')
    const results = list.querySelector('[data-all-results]')
    const planned = new Map(plan.US.filter(c => c.code && !c.geGroup && !c.alternatives?.length)
      .map(c => [courseKey(c.code), c.id]))
    const registered = new Set(Object.values(registrationData()).flat().flatMap(id => {
      const c = registrationCourse(id)
      return [id, courseKey(c?.courseCode || c?.code || id)]
    }))
    // 规范化输入。
    const normalize = s => s.toLowerCase().replace(/\s/g, '')
    const entries = minorCatalog.map(c => ({
      ...c, id: planned.get(courseKey(c.code)) || c.code,
      key: normalize([c.code, c.title, c.en, c.alias].join(' '))
    }))
    let matches, cursor
    // 追加内容。
    function append() {
      const batch = matches.slice(cursor, cursor + 60)
      cursor += batch.length
      results.querySelector('[data-more]')?.remove()
      results.insertAdjacentHTML('beforeend', batch.map(c => {
        const taken = registered.has(c.id) || registered.has(courseKey(c.code))
        return `<label class="ge-entry ge-choice">
          <input type="checkbox" name="registration-course" value="${escape(c.id)}" ${taken ? 'disabled' : ''}>
          <span class="ge-choice-copy"><strong>${escape(c.title)}</strong>
          <span class="ge-course-meta"><span class="course-code-block">${escape(c.code)}</span>
          ${Number.isFinite(c.credits) ? c.credits + ' 学分' : ''}${taken ? ' · 已注册' : ''}</span></span></label>`
      }).join(''))
      if (cursor < matches.length) results.insertAdjacentHTML('beforeend', '<button type="button" class="button secondary" data-more>加载更多</button>')
      syncRegistrationSelection()
    }
    // 筛选当前条目。
    function filter() {
      const query = normalize(search.value)
      matches = entries.filter(c => c.key.includes(query))
      cursor = 0
      results.innerHTML = matches.length ? '' : '<p>未找到匹配课程</p>'
      append()
      enter(results, 0)
    }
    search.addEventListener('input', filter)
    search.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault() })
    // 加载更多搜索结果。
    results.onclick = e => { if (e.target.closest('[data-more]')) append() }
    filter()
  }

  // 生成注册页模板。
  function registrationTemplate(source) {
    if (registrationTemplates.has(source)) return registrationTemplates.get(source)
    const registered = new Set(Object.values(registrationData()).flat())
    // 获取可用选项。
    const optionsFor = ids => [...new Set(ids)].map(id => registrationCourse(id))
      .filter(course => {
        if (!course) return false
        const members = course.geGroup ? electiveMembers(data, course.id) : []
        if (members.length) return members.length < members[0].course.pair.courses.length
        return !registered.has(course.id)
      })
      .map(course => course.minorElective || course.geGroup || course.alternatives?.length ? `<div class="registration-option registration-elective">
        <button type="button" class="registration-elective-choice" data-ge-select="${escape(course.id)}" aria-haspopup="dialog">
          <span class="registration-elective-mark" aria-hidden="true"></span>
          <span data-elective-summary>${courseSummary(course, false, true)}</span><span class="link-meta" data-elective-action>选择</span>
        </button>
        <button type="button" class="button secondary" data-ge-clear="${escape(course.id)}" hidden>取消选择</button>
      </div>` : `<label class="registration-option">
        <input type="checkbox" name="registration-course" value="${escape(course.id)}">
        ${courseSummary(course, false, true)}
      </label>`).join('')
    let groups
    if (source === 'all') {
      groups = '<input type="search" data-all-search placeholder="搜索课程名称或课号" aria-label="搜索全部课程"><div data-all-results></div>'
    } else if (source === 'minor') {
      groups = minorCatalogMarkup()
    } else if (source.startsWith('minor:')) {
      const [, campus, index] = source.split(':')
      const kean = campus === 'kean'
      const minor = (kean ? keanMinors : minorPlans)[index]
      const ids = kean
        ? minor.groups.flatMap(group => group.rows.map(row => row[0]).filter(isKeanCourse))
        : minor.groups.filter(group => !group.reference)
          .flatMap(group => [...(group.courses || []).map(([id]) => id), ...group.slotIds.slice(0, Math.max(group.slots || 0, group.slotIds.findLastIndex(id => registered.has(id)) + 2))])
      groups = `<div class="minor-credit-heading">
        <button type="button" class="button secondary" data-minor-back>返回辅修列表</button>
        <h3>${escape(minor.name)}</h3></div>
        <section class="registration-option-group">
          ${optionsFor(ids) || '<p class="registration-empty">暂无可添加的课程。</p>'}
        </section>`
    } else {
      groups = plan.semesters.map(term => {
        const options = optionsFor(plan.US.filter(course => course.term === term.index).map(course => course.id))
        return options ? `<section class="registration-option-group"><h3>${escape(termLabel(term))}</h3>${options}</section>` : ''
      }).join('')
    }
    const template = document.createElement('template')
    template.innerHTML = groups || '<p>暂无可添加的计划课程。</p>'
    if (source === 'plan') {
      // Thirteen 48px rows cover the scroll area of even the tallest phone picker.
      let rows = 0
      for (const group of template.content.querySelectorAll('section')) {
        if (rows >= 13) group.dataset.laterTerm = ''
        rows += group.querySelectorAll('input').length
      }
    }
    registrationTemplates.set(source, template)
    return template
  }

  // 显示注册选项。
  function renderRegistrationOptions(source, animated = false) {
    const template = registrationTemplate(source)
    for (const button of $('registration-form').querySelectorAll('[data-registration-source]')) {
      const active = button.dataset.registrationSource === source.split(':')[0]
      button.classList.toggle('primary', active)
      button.classList.toggle('secondary', !active)
      button.setAttribute('aria-pressed', String(active))
    }
    const list = $('registration-options')
    if (mountedRegistrationTemplate === template && animated) return
    if (mountedRegistrationTemplate !== template) {
      list.replaceChildren(template.content.cloneNode(true))
      mountedRegistrationTemplate = template
      if (source === 'all') mountAllCourses(list)
    }
    list.scrollTop = 0
    syncRegistrationSelection()
    message('registration-error', '')
    if (animated) enter(list, 0)
  }
  $('registration-options').addEventListener('click', event => {
    const card = event.target.closest('[data-minor-index]')
    if (card) {
      renderRegistrationOptions('minor:' + card.dataset.campus + ':' + card.dataset.minorIndex, true)
      $('registration-options').querySelector('[data-minor-back]').focus()
    } else if (event.target.closest('[data-minor-back]')) {
      renderRegistrationOptions('minor', true)
    }
  })

  // 打开完整选择器。
  function showFullPicker() {
    $('registration-dialog').removeAttribute('data-first-screen')
  }
  $('registration-options').addEventListener('scroll', showFullPicker, { passive: true })
  $('registration-dialog').addEventListener('keydown', showFullPicker)

  // 同步注册选择。
  function syncRegistrationSelection() {
    for (const option of $('registration-options').querySelectorAll('input[name="registration-course"]')) {
      const checked = selectedRegistrations.has(option.value)
      if (option.checked !== checked) option.checked = checked
    }
    for (const button of $('registration-options').querySelectorAll('[data-ge-select]')) {
      const id = button.dataset.geSelect
      const pending = pendingElectives(id)
      const members = electiveMembers(data, id)
      const pair = members[0]?.course.pair || pending[0]?.[1].pair
      const row = button.closest('.registration-elective')
      row.toggleAttribute('data-selected', pending.length > 0)
      const base = registrationCourse(id)
      const codes = [...members.map(({ course }) => course.code), ...pending.map(([, course]) => course.code)]
      const selectedCredits = pending.reduce((total, [, course]) => total + course.credits, 0)
      const summary = pair ? {
        ...base, courseName: pair.title, courseCodes: codes,
        credits: pending.length ? selectedCredits : base.credits
      } : pending.length ? {
        ...base, credits: pending[0][1].credits ?? base.credits, courseName: pending[0][1].title, courseCode: pending[0][1].code
      } : base
      row.querySelector('[data-elective-summary]').innerHTML = courseSummary(summary, false, true)
      button.disabled = !!pair && codes.length >= pair.courses.length
      button.querySelector('[data-elective-action]').textContent = pair && codes.length ?
        (button.disabled ? '已选齐' : '选择另一门') : pending.length ? '更改' : '选择'
      row.querySelector('[data-ge-clear]').hidden = pending.length === 0
    }
    const count = selectedRegistrations.size
    $('registration-count').textContent = count ? `已选 ${count} 门` : ''
    $('registration-submit').disabled = !count
  }

  $('registration-options').addEventListener('change', event => {
    const input = event.target
    if (input.name !== 'registration-course') return
    if (input.checked) selectedRegistrations.add(input.value)
    else selectedRegistrations.delete(input.value)
    syncRegistrationSelection()
    message('registration-error', '')
  })
  $('remove-confirmation').addEventListener('input', () => {
    $('remove-submit').disabled = $('remove-confirmation').value.trim().toLowerCase() !== pendingRemoval?.word
  })
  $('remove-form').addEventListener('submit', window.gpAction(async event => {
    event.preventDefault()
    const dialog = $('remove-dialog')
    if (!dialog.open || dialog.dataset.closing || !pendingRemoval) return
    if (pendingRemoval.account!==window.__gpawayActiveAccount?.keyId || pendingRemoval.before!==data || pendingRemoval.term!==registrationTerm) {
      pendingRemoval=null
      if (!(await closeForCurrentAccount(dialog))) return
      announce('账号或课表已变更，请重新选择。')
      return
    }
    if (!pendingRemoval.word) {
      pendingRemoval.word = removalWords[Math.floor(Math.random() * removalWords.length)]
      $('remove-word').textContent = pendingRemoval.word
      $('remove-verification').hidden = false
      $('remove-submit').textContent = '验证并删除'
      $('remove-submit').disabled = true
      enter($('remove-verification'), 4)
      window.__gpawaySafeFocus?.($('remove-confirmation'))
      return
    }
    if ($('remove-confirmation').value.trim().toLowerCase() !== pendingRemoval.word) return
    const { term, id } = pendingRemoval
    const index = registrationData()[term]?.indexOf(id) ?? -1
    if (index < 0) return
    const recordBefore = data.US.records[id]
    const removalMajor = data.major
    const removalOwner = window.__gpawayActiveAccount?.keyId
    let detached = []
    const removesLastRegistration = !Object.entries(registrationData()).some(
      ([key, ids]) => key !== term && ids.includes(id)
    )
    try {
      updateData(next => {
        const code = recordBefore?.courseCode || findCourse('US', id)?.code || id
        detached = window.GPAwayTermPlanner.detachCourse(next, term, id, code)
        next.registrations[term] = next.registrations[term].filter(courseId => courseId !== id)
        if (Retakes.latest(recordBefore)?.term === term) {
          const record = next.US.records[id]
          record.retakes.pop()
          if (!record.retakes.length) delete record.retakes
        }
        if (recordBefore && removesLastRegistration) {
          const record = next.US.records[id]
          Core.clearCourseGrade(record)
          record.confirmed = false
          delete record.syncTerm
            delete record.scheduleLookup
          record.status = 0
          const course = findCourse('US', id)
          if (course?.geGroup || course?.alternatives?.length) {
            delete record.courseName
            delete record.courseCode
            delete record.courseCredits
          }
        }
      })
    } catch (error) {
      message('remove-error', error.message)
      return
    }
    pendingRemoval = undefined
    if (!(await closeForCurrentAccount(dialog))) return
    window.GPAwayPlannerBridge?.notifyDataChanged()
    renderCourses(true)
    window.__gpawaySafeFocus?.($('add-registration'))
    // 撤销移除操作。
    function undoRemoval() {
      if (data.major !== removalMajor || window.__gpawayActiveAccount?.keyId !== removalOwner) return
      if (registrationData()[term]?.includes(id) || (removesLastRegistration && Object.values(registrationData()).some(ids => ids.includes(id)))) {
        announce('课程已在注册列表中')
        return
      }
      try {
        updateData(next => {
          const ids = next.registrations[term] ||= []
          ids.splice(index, 0, id)
          window.GPAwayTermPlanner.restoreSections(next, detached)
          if (recordBefore && removesLastRegistration) next.US.records[id] = { ...recordBefore }
          if (Retakes.latest(recordBefore)?.term === term) {
            const record = next.US.records[id]
            record.retakes = [...Retakes.history(record), Retakes.latest(recordBefore)]
          }
        })
      } catch (error) {
        announce(error.message, undoRemoval)
        return
      }
      window.GPAwayPlannerBridge?.notifyDataChanged()
      render()
      announce('已撤销移除')
    }
    announce('已移除注册课程', undoRemoval)
  }));
  // 校验选修课程。
  function validateElective(state, id, { code, pair }) {
    const record = getRecord(state, 'US', id)
    const slotId = electiveComponent(id)?.slotId || id
    // 生成标准形式。
    const normalized = value => normalizeCode(value).replace(/^ECO(?=\d)/, 'ECON')
    if (Core.hasCourseGrade(record) && normalized(record.courseCode) !== normalized(code)) {
      throw new Error('该课程已有成绩，请先处理原成绩。')
    }
    const members = electiveMembers(state, slotId)
    if (members.some(member => member.course.pair !== pair || member.course.code === code)) {
      throw new Error('请选择该系列中尚未注册的另一门课程。')
    }
    const slot = plan.minorCourses.get(id)
    if (slot?.minorElective && !slot.choices.some(choice => choice.code === code)) {
      throw new Error('请选择符合辅修要求的课程。')
    }
    const ids = slot?.minorElective ? new Set([...Object.values(state.registrations || {}).flat(), ...selectedRegistrations]) : []
    for (const other of ids) {
      if (other === id) continue
      const otherCode = selectedElectives.get(other)?.code || state.US.records[other]?.courseCode || other
      if (normalized(otherCode) === normalized(code)) throw new Error('该课程已注册或已选择。')
    }
    const duplicate = plan.US.some(course => {
      if (course.id === slotId) return false
      const existing = selectedElectives.get(course.id)?.code ||
        courseIdentity(course, getRecord(state, 'US', course.id)).code
      return normalized(existing) === normalized(code) ||
        electiveMembers(state, course.id).some(member => normalized(member.course.code) === normalized(code))
    })
    if (duplicate) throw new Error('该课程已在计划中，请选择其他课程。')
  }

  $('registration-form').addEventListener('submit', window.gpAction(async event => {
    event.preventDefault()
    const dialog = $('registration-dialog')
    if (!dialog.open || dialog.dataset.closing || !selectedRegistrations.size) return
    const registered = new Set(Object.values(registrationData()).flat())
    const ids = [...selectedRegistrations].filter(id => !registered.has(id) && registrationCourse(id))
    if (ids.length !== selectedRegistrations.size) {
      for (const id of selectedRegistrations) {
        if (!ids.includes(id)) {
          selectedRegistrations.delete(id)
          selectedElectives.delete(id)
        }
      }
      syncRegistrationSelection()
      message('registration-error', '部分课程已注册或不可用，请核对后再添加。')
      return
    }
    const term = registrationTerm
    try {
      updateData(next => {
        for (const id of ids) {
          const choice = selectedElectives.get(id)
          if (!choice) continue
          validateElective(next, id, choice)
          const component = electiveComponent(id)
          const oldChoice = component && next.US.records[component.slotId]
          if (oldChoice && !registered.has(component.slotId)) {
            delete oldChoice.courseName
            delete oldChoice.courseCode
            delete oldChoice.courseCredits
          }
          next.US.records[id] = {
            ...getRecord(next, 'US', id), courseCode: choice.code, courseName: choice.title,
            ...(Number.isFinite(choice.credits) ? { courseCredits: choice.credits } : {})
          }
        }
        const termIds = next.registrations[term] ||= []
        termIds.push(...ids)
      })
    } catch (error) {
      message('registration-error', error.message)
      return
    }
    selectedRegistrations.clear()
    selectedElectives.clear()
    const submit = $('registration-submit')
    submit.disabled = true
    selectPlanningTerm(term)
    if (!(await closeForCurrentAccount(dialog))) return
    renderCourses(true)
    window.GPAwayPlannerBridge?.notifyDataChanged()
    window.__gpawaySafeFocus?.($('add-registration'))
    announce(`已添加 ${ids.length} 门注册课程`)
  }));

  let searchIndex
  // 建立课程检索索引。
  function courseSearchIndex() {
    if (searchIndex?.data === data && searchIndex.system === system) return searchIndex.entries
    const registered = new Set(Object.values(registrationData()).flat())
    const entries = new Map()
    for (const course of courseViews(data, system)) {
      const identity = courseIdentity(course, course)
      if (identity.name === '待注册' && !identity.code) continue
      if (isPlannedElective(course) && !course.alternatives?.length &&
          !course.courseName && !course.courseCode && !registered.has(course.id)) continue
      if (course.gradeParts) {
        for (const member of electiveMembers(data, course.id)) {
          entries.set(member.id, { course: registrationCourse(member.id), sources: ['注册课程', '计划课程'], editable: true })
        }
        continue
      }
      const sources = system === 'China' ? ['中方课程'] : ['计划课程']
      if (system === 'US' && registered.has(course.id)) sources.unshift('注册课程')
      entries.set(course.id, { course, sources, editable: system === 'China' || registered.has(course.id) ||
        (isPlannedElective(course) && !course.geGroup && !course.alternatives?.length) })
    }
    for (const minor of system === 'US' ? minorPlans : []) {
      for (const group of minor.groups) {
        if (group.reference) continue
        const courses = (group.courses || []).map(([id, name, credits]) => ({ id, name, credits }))
        for (const id of group.slotIds) {
          const record = getRecord(data, 'US', id)
          if (record.courseName || record.courseCode) courses.push({ id })
        }
        for (const item of courses) {
          const key = item.id
          let entry = entries.get(key)
          if (!entry) {
            const base = plan.minorCourses.get(item.id)
            const record = getRecord(data, 'US', item.id)
            const credits = base.fixedCredits ? base.credits : record.courseCredits ?? item.credits ?? base.credits
            entry = { course: { ...base, ...record, credits, statusText: Core.statuses[record.status] },
              sources: registered.has(item.id) ? ['注册课程'] : [] }
            entries.set(key, entry)
          }
          entry.sources.push(minor.name + '辅修')
          entry.minor ||= minor.source
          entry.editable = true
        }
      }
    }
    if (system === 'US') {
      for (const id of registered) {
        if (entries.has(id)) continue
        const course = registrationCourse(id)
        if (course) entries.set(id, { course, sources: ['注册课程'], editable: true })
      }
    }
    const searchable = [...entries.values()].map(entry => {
      const { course } = entry
      const { name, code } = courseIdentity(course, course)
      const english = catalogByCode.get(courseKey(code))?.[2]
      return { ...entry, terms: [name, code, english, course.courseName, ...(course.alternatives || [])].map(normalizeCode) }
    })
    searchIndex = { data, system, entries: searchable }
    return searchable
  }

  // 按条件筛选课程。
  function filterCourses() {
    if (system === 'China' ? (chinaGuide || chinaForecast) : usView === 'forecast') return
    if (system === 'US' && usView === 'guide') {
      $('course-search-results').hidden = true
      $('course-list').hidden = false
      $('course-feedback').textContent = ''
      window.renderCourseGuide($('course-list'), false, currentSearch().value, { hideInnerSearch: true })
      return
    }
    const query = normalizeCode(currentSearch().value)
    const results = $('course-search-results')
    const list = $('course-list')
    if (list.querySelector('.inline-forecast-bar')) {
      // Keep the actual controls and the whole GPA model while filtering.
      // The course guide normally used for search has neither.
      results.hidden = true
      list.hidden = false
      const needle = query.replace(/\*/g,'')
      let matches = 0
      for (const row of list.querySelectorAll('.course-row[data-course]')) {
        const text = [row.dataset.course,row.querySelector('.course-title')?.textContent,
          row.querySelector('.course-mobile-main')?.textContent]
        row.hidden = !!needle && !text.some(value => normalizeCode(value).replace(/\*/g,'').includes(needle))
        if (!row.hidden) matches++
      }
      for (const group of list.querySelectorAll('details[data-group],.forecast-group')) {
        group.hidden = !!needle && !group.querySelector('.course-row:not([hidden])')
        if (needle && !group.hidden && group.tagName === 'DETAILS') group.open = true
      }
      $('course-feedback').textContent = needle && !matches ? '未找到匹配课程' : ''
      return
    }
    $('course-list').hidden = !!query
    if (!query) {
      results.hidden = true
      $('course-feedback').textContent = ''
      return
    }
    results.hidden = false
    $('course-feedback').textContent = ''
    window.renderCourseGuide(results, system === 'China', currentSearch().value, { chinaPlan: system === 'China' ? plan.China : null })
  }
  // 显示未关联成绩。
  function renderUnlinkedGrades() {
    const rows = Object.entries(data.US.records).filter(([, record]) => record.unlinkedGrade && !Core.hasCourseGrade(record))
    $('unlinked-grades').hidden = !rows.length
    $('unlinked-grade-list').innerHTML = rows.map(([id, record]) => {
      const course = registrationCourse(id)
      const { name, code } = courseIdentity(course, record)
      const saved = record.unlinkedGrade
      const grade = [...new Set([saved.score, saved.letterGrade, saved.grade].filter(Boolean))].join(' / ')
      return `<div class="line-item"><span>${escape(name)} · ${escape(code)} · ${escape(grade)}</span>
        <button type="button" class="button secondary" data-restore-grade="${escape(id)}">恢复成绩</button></div>`
    }).join('')
  }
  $('unlinked-grade-list').addEventListener('click', event => {
    const button = event.target.closest('[data-restore-grade]')
    if (!button) return
    const id = button.dataset.restoreGrade
    try {
      updateData(next => {
        const record = next.US.records[id]
        if (!record?.unlinkedGrade || Core.hasCourseGrade(record)) return
        Object.assign(record, record.unlinkedGrade, { status: 2 })
        delete record.unlinkedGrade
        if (!Object.values(next.registrations || {}).some(ids => ids.includes(id))) record.standaloneGrade = true
      })
    } catch (error) {
      announce(error.message)
      return
    }
    render()
    announce('成绩已恢复')
  })

  // 准备页面数据。
  function preparePage(target) {
    if (preparedPages.has(target)) return
    if (target === 'home') renderHome()
    else {
      renderUnlinkedGrades()
      const major = Core.getMajor(data.major)
      $('settings-major-name').textContent = major.name
      const activeTerm = Core.currentTermKey(data)
      $('current-study-year').value = String(data.studyYear ?? activeTerm?.split('-')[0] ?? 0)
      $('current-term-picker').innerHTML = termPicker('current-term', '美方当前学期', activeTerm, true)
      $('wku-term-auto').checked = window.GPAwayTermPlanner.followsWkuCalendar(data)
      $('rules-us-state').textContent = data.US.rules.trim() ? '已配置' : '待配置'
      $('rules-china-state').textContent = data.China.rules.trim() ? '已配置' : '待配置'
    }
    preparedPages.add(target)
  }

  // 预加载页面。
  function warmPages() {
    // Avoid building hidden catalog and registration views during phone navigation.
    if (!window.__gpawayActiveAccount || warmPending || phoneLayout.matches) return
    warmPending = true
    const jobs = [
      () => { if (!$('analysis-page').firstElementChild && window.__gpawayActiveAccount?.keyId?.startsWith('cloud-')) renderStudyAnalysis() },
      () => preparePage('home'),
      () => preparePage('settings'),
      () => {
        if (!$('registration-dialog').open && mountedRegistrationTemplate !== registrationTemplate('plan')) {
          renderRegistrationOptions('plan')
        }
      },
      () => catalogTemplate('US'),
      () => registrationTemplate('minor'),
      () => catalogTemplate('China')
    ]
    // 运行下一项。
    function runNext() {
      if (!window.__gpawayActiveAccount || !jobs.length) {
        warmPending = false
        return
      }
      jobs.shift()()
      scheduleNext()
    }
    // 安排下一项。
    function scheduleNext() {
      if (window.requestIdleCallback) requestIdleCallback(runNext, { timeout: 450 })
      else setTimeout(runNext, 65)
    }
    scheduleNext()
  }

  // 渲染当前视图。
  function render(termCode) {
    if (page === 'keanwise') return window.GPAwayKeanwiseCatalog?.render(typeof termCode === 'string' ? termCode : undefined)
    if (page === 'calendar') return window.GPAwayCalendarPlanner?.render()
    if (page === 'favorites') return window.renderCourseFavorites()
    if (page === 'analysis') return renderStudyAnalysis()
    if (page === 'courses') renderCourses()
    else preparePage(page)
    warmPages()
    window.__gpawayCheckCurrentTerm?.(120)
  }

  // 打开课程详情。
  function openCourse(key, id, searchMinor, selectedTerm) {
    if (key === 'US' && (usView === 'planned' || usView === 'minor')) return
    const minorSource = searchMinor ?? (key === 'US' && usView === 'minor' ? selectedMinor : '')
    const registeredMinor = key === 'US' && !minorSource && plan.minorCourses.has(id) &&
      !plan.US.some(course => course.id === id) && Object.values(registrationData()).some(ids => ids.includes(id))
    const minor = minorPlans.find(item => item.source === minorSource || (registeredMinor &&
      item.groups.some(group => group.slotIds.includes(id) || group.courses?.some(([code]) => code === id))))
    activeCourse = findCourse(key, id)
    if (!activeCourse) return
    const registered = key === 'US' && Object.values(registrationData()).some(ids => ids.includes(id))
    if ((activeCourse.geGroup || activeCourse.alternatives?.length) && !registered) return
    identityOnly = searchMinor === '' && isPlannedElective(activeCourse) && !registered
    $('edit-course-grades').hidden = identityOnly
    $('edit-status-auto').hidden = key === 'China'
    $('edit-status-manual').hidden = key !== 'China'
    $('edit-score').disabled = identityOnly
    editTerm = key === 'US' && registrationData()[registrationTerm]?.includes(id)
      ? registrationTerm : key === 'US' ? Retakes.history(data.US.records[id]).findLast(Retakes.graded)?.term : undefined
    if (key === 'China') editTerm = selectedTerm || Retakes.latest(data.China.records[id])?.term
    const record = getRecord(data, key, id, editTerm)
    if (record.retakeTerm) $('edit-status-manual').hidden = true
    $('edit-china-status').value = String(record.status)
    const minorEntry = minor?.groups.flatMap(group => group.courses || []).find(([code]) => code === id)
    if (minorEntry) {
      activeCourse = { ...activeCourse, name: minorEntry[1], credits: minorEntry[2] ?? activeCourse.credits }
    }
    const { name, code } = courseIdentity(activeCourse, record)
    const credits = activeCourse.geGroup ? registrationCourse(id, editTerm).credits :
      enrolledCredits(data, activeCourse, record, editTerm) ?? activeCourse.credits
    $('edit-course-identity').hidden = Boolean(record.retakeTerm) || !canEditCourseIdentity(activeCourse) || !!activeCourse.geGroup
    $('edit-course-name').value = activeCourse.minorElective && !record.courseName && !record.courseCode ? '' : name
    $('edit-course-code').value = code || ''
    $('edit-course-credits-field').hidden = Boolean(record.retakeTerm) || !canEditCourseIdentity(activeCourse) || isPlannedElective(activeCourse)
    $('edit-course-credits').readOnly = Boolean(activeCourse.fixedCredits)
    $('edit-course-credits').value = canEditCourseIdentity(activeCourse) && Number.isFinite(credits) ? credits : ''
    $('edit-system').textContent = minor ? '辅修课程' : systems[key] + '课程'
    $('edit-title').textContent = name + (record.retakeTerm ? ' · 重修' : '')
    $('edit-meta').textContent = [
      code, Number.isFinite(credits) ? credits + ' 学分' : registered ? '学分待核对' : ''
    ].filter(Boolean).join(' · ')
    const grades = parseRules(data[key].rules).filter(rule => !rule.range && rule.upperExclusive === null).map(rule => rule.key)
    $('edit-grade').replaceChildren(new Option('暂未录入', ''), ...grades.map(grade => new Option(grade, grade)), new Option('其他成绩', '__custom__'))
    const oldScore = /^\d+(?:\.\d+)?$/.test(record.grade) && Number(record.grade) <= 100
    $('edit-score').value = record.score ?? (oldScore ? record.grade : '')
    gradeMode = record.gradeMode === 'score' || oldScore && record.letterGrade === undefined ? 'score' : 'letter'
    const letter = record.letterGrade ?? (oldScore ? '' : record.grade)
    $('edit-grade').value = letter && !grades.includes(letter) ? '__custom__' : letter
    $('edit-custom-grade').value = letter && !grades.includes(letter) ? letter : ''
    if (gradeMode === 'score') fillGradeFromScore()
    $('edit-requirement').textContent = (minor ? minor.minimum :
      activeCourse.minimum || activeCourse.requirement || record.requirement) || '未设置'
    $('edit-requirement-section').hidden = key === 'China'
    for (const field of ['visits', 'minutes']) {
      $('edit-' + field).value = record[field]
    }
    message('edit-credit-note', courseCreditNote(activeCourse))
    $('policy-fields').hidden = id !== 'policy'
    message('edit-error', '')
    updateCoursePreview()
    openDialog($('course-dialog'))
    window.__gpawaySafeFocus?.($(identityOnly ? 'edit-course-name' : 'edit-score'))
  }

  // 创建课程草稿。
  function courseDraft() {
    const record = getRecord(data, activeCourse.system, activeCourse.id, editTerm)
    if (canEditCourseIdentity(activeCourse) && !activeCourse.geGroup) {
      record.courseName = $('edit-course-name').value.trim()
      record.courseCode = $('edit-course-code').value.trim()
    }
    if (identityOnly) return record
    if (canEditCourseIdentity(activeCourse) && !isPlannedElective(activeCourse)) {
      const credits = activeCourse.fixedCredits ? activeCourse.credits : $('edit-course-credits').valueAsNumber
      if (Number.isFinite(credits)) record.courseCredits = credits
      else delete record.courseCredits
    }
    const letterGrade = $('edit-grade').value === '__custom__' ? $('edit-custom-grade').value.trim() : $('edit-grade').value
    const score = enteredScore()
    const { configured, grade } = scoreConversion(score)
    return {
      ...record,
      syncTerm: undefined,
      status: activeCourse.system === 'China' ? Number($('edit-china-status').value) :
        Core.courseStatus(data, activeCourse.system, activeCourse.id, { score, letterGrade }),
      score,
      letterGrade,
      gradeMode,
      grade: gradeMode === 'score' ? (configured ? score : grade || score) : letterGrade,
      credit: activeCourse.countsCredits === false ? 2 : 0,
      confirmed: true,
      visits: Number($('edit-visits').value),
      minutes: Number($('edit-minutes').value)
    }
  }

  // 转换分数。
  function scoreConversion(score, key = activeCourse.system, rules = parseRules(data[key].rules)) {
    return Core.convertScore(score, key, data[key].rules, rules)
  }

  // 读取输入分数。
  function enteredScore() {
    const field = $('edit-score')
    return field.value !== '' && field.validity.valid ? String(field.valueAsNumber) : ''
  }

  // 由分数回填成绩。
  function fillGradeFromScore() {
    const { grade } = scoreConversion(enteredScore())
    $('edit-grade').value = grade
    $('edit-custom-grade').value = ''
  }

  // 刷新课程预览。
  function updateCoursePreview() {
    const field = $('edit-custom-grade-field')
    const appearing = field.hidden && $('edit-grade').value === '__custom__'
    field.hidden = $('edit-grade').value !== '__custom__'
    if (appearing) enter(field, 4)
    const record = courseDraft()
    $('edit-status').value = window.GPAwayI18n?.isEn() ? ['Planned','In Progress','Completed'][record.status] : Core.statuses[record.status]
    const rule = Core.matchGrade(parseRules(data[activeCourse.system].rules), record.grade)
    const point = courseCreditNote({...activeCourse,...record}) ? null : rule?.point
    $('edit-gpa').textContent = point == null ? '—' : point.toFixed(2)
  }

  // 打开规则编辑器。
  function openRules(key) {
    activeRules = key
    $('rules-title').textContent = systems[key] + '绩点规则'
    renderRuleRows(data[key].rules)
    message('rules-error', '')
    window.__gpawayOpenDialog($('rules-dialog'))
  }

  // 添加规则行。
  function addRuleRow(grade = '', point = '', credit = '是') {
    const row = document.createElement('div')
    row.className = 'rule-row'
    row.innerHTML = `<label>成绩或分数区间<input class="rule-grade" maxlength="32" placeholder="按学校规定填写" value="${escape(grade)}"></label>
      <label>绩点<input class="rule-point" placeholder="数字或 -" value="${escape(point)}"></label>
      <label>取得学分<select class="rule-credit"><option value="是">是</option><option value="否">否</option></select></label>
      <button type="button" class="remove-rule" aria-label="删除这条规则">删除</button>`
    row.querySelector('select').value = credit
    $('rule-rows').append(row)
  }

  // 渲染规则列表。
  function renderRuleRows(source) {
    $('rule-rows').replaceChildren()
    for (const line of source.split(/\r?\n/).filter(line => line.trim())) {
      const parts = line.split('|').map(part => part.trim())
      addRuleRow(parts[0], parts[1], parts[2])
    }
    if (!$('rule-rows').children.length) addRuleRow()
  }

  // 收集规则输入。
  function collectRules() {
    return Array.from($('rule-rows').children).filter(row =>
      row.querySelector('.rule-grade').value.trim() || row.querySelector('.rule-point').value.trim()
    ).map(row => [
      row.querySelector('.rule-grade').value.trim(), row.querySelector('.rule-point').value.trim(),
      row.querySelector('.rule-credit').value
    ].join(' | ')).join('\n')
  }

  // 重置导入状态。
  function resetImport() {
    pendingImport = null
    $('import-source').removeAttribute('aria-busy')
    message('import-preview', '')
    message('import-error', '')
    $('import-submit').textContent = '检查备份'
  }

  // 打开导入面板。
  function openImport() {
    $('import-form').reset()
    resetImport()
    $('import-submit').disabled = false
    window.__gpawayOpenDialog($('import-dialog'))
  }

  document.addEventListener('click', event => {
    const summary = event.target.closest('summary')
    if (summary) {
      event.preventDefault()
      toggleDetails(summary.parentElement)
      return
    }
    const button = event.target.closest('button')
    if (!button) return
    const action = button.dataset
    if (action.minorRequisites) {
      window.GPAwayKeanwiseCatalog?.openCourseRequirements(action.minorRequisites, action.minorCampus,
        button.querySelector('.course-title')?.textContent)
      return
    }
    if (action.start) startCourses(action.start)
    if (action.page) openPage(action.page)
    if (action.system) {
      chinaForecast = false
      chinaGuide = false
      if (page === 'courses') rememberGroups()
      system = action.system
      courseDisclosure[system] = new Set(defaultGroups[system])
      if (page !== 'courses' || $('courses-page').hidden) openPage('courses')
      else {
        renderCourses(true)
        resetPageScroll()
      }
    }
    if (action.course) openCourse(action.curriculum, action.course, action.searchMinor, action.attempt)
    if (action.rules) openRules(action.rules)
    if ('close' in action) closeDialog(button.closest('dialog'))
  })

  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('cancel', event => {
      event.preventDefault()
      if (dialog.id === 'onboarding-dialog') return
      if (dialog.id === 'registration-dialog' && GPAwayGE.back()) return
      closeDialog(dialog)
    })
  }
  for (const id of ['course-search', 'china-course-search']) {
    $(id).addEventListener('input', () => filterCourses())
  }
  $('add-rule').addEventListener('click', () => {
    addRuleRow()
    const row = $('rule-rows').lastElementChild
    enter(row)
    window.__gpawaySafeFocus?.(row.querySelector('input'))
  })
  $('rule-rows').addEventListener('click', event => {
    if (event.target.closest('.remove-rule')) {
      event.target.closest('.rule-row').remove()
    }
  })


  $('course-form').addEventListener('input', event => {
    if (event.target.id === 'edit-course-code') {
      const key = courseKey(event.target.value)
      const [, credits] = catalogByCode.get(key) || []
      const [, minorCredits] = minorCourseByCode.get(key) || []
      const courses = activeCourse.system === 'China' ? plan.China : plan.US
      const planned = key && courses.find(course => courseKey(course.code) === key)
      const courseName = activeCourse.system === 'China' ? planned?.name : officialCourseTitle(key)
      const courseCredits = credits ?? minorCredits ?? planned?.credits
      if (courseName) $('edit-course-name').value = courseName
      if (!activeCourse.fixedCredits && Number.isFinite(courseCredits)) $('edit-course-credits').value = courseCredits
    }
    if (event.target.id === 'edit-score') {
      gradeMode = 'score'
      fillGradeFromScore()
    }
    if (['edit-grade', 'edit-custom-grade'].includes(event.target.id)) gradeMode = 'letter'
    // “暂未录入”表示清空成绩，不能留下让课程继续显示为已修的旧分数。
    if (event.target.id === 'edit-grade' && !event.target.value) $('edit-score').value = ''
    if (activeCourse.system === 'China' && ['edit-score', 'edit-grade', 'edit-custom-grade'].includes(event.target.id) &&
        Core.hasCourseGrade(courseDraft())) {
      $('edit-china-status').value = '2'
    }
    updateCoursePreview()
  })
  $('course-form').addEventListener('submit', window.gpAction(async event => {
    event.preventDefault()
    if ($('course-dialog').dataset.closing) return
    const record = courseDraft()
    if (!identityOnly && $('edit-grade').value === '__custom__' && !record.letterGrade) {
      message('edit-error','请填写其他等第，或选择暂未录入')
      return
    }
    if (!identityOnly && record.gradeMode === 'score' && record.score && !Core.matchGrade(parseRules(data[activeCourse.system].rules), record.grade)) {
      message('edit-error','当前规则无法换算此分数，请补充规则或选择字母成绩')
      return
    }
    if (activeCourse.system === 'China' && !record.retakeTerm && record.grade && record.status !== 2) {
      message('edit-error','已有成绩，请选择已修或先清空成绩')
      return
    }
    if (activeCourse.system==='China' && record.grade) record.status=2
    if (record.status === 3) record.status = 1
    if (record.retakeTerm && !courseCreditNote(activeCourse) && record.grade && Core.matchGrade(parseRules(data[activeCourse.system].rules), record.grade)?.point == null) {
      message('edit-error','请选择可计入绩点的重修成绩，或留空以保留原绩点')
      return
    }
    const { id, system: key } = activeCourse
    if (key === 'US' && !identityOnly) {
      delete record.unlinkedGrade
      delete record.standaloneGrade
      if (Core.hasCourseGrade(record) && !Object.values(registrationData()).some(ids => ids.includes(id))) {
        record.standaloneGrade = true
      }
    }
    const wasComplete = getRecord(data, key, id, editTerm).status === 2
    try {
      updateData(next => {
        Retakes.save(next,id,editTerm,record,key)
        const changed = key === 'US' && record.courseCode !== data.US.records[id]?.courseCode
        validateCodes(next, changed ? courseKey(record.courseCode) : '')
      })
    } catch (error) {
      message('edit-error', error.message)
      return
    }
    if (!(await closeForCurrentAccount($('course-dialog')))) return
    rememberGroups()
    if (page === 'courses') renderCourses(true)
    else render()
    const visibleList = currentSearch().value.trim() ? $('course-search-results') : $('course-list')
    Array.from(visibleList.querySelectorAll('button[data-course]')).find(button => button.dataset.course === id)?.focus()
    const completed = !wasComplete && getRecord(data, key, id, editTerm).status === 2
    if (completed) celebrateCourseCompletion()
    announce(completed ? '课程已修，记录已保存' : '课程记录已保存')
  }));

  $('rules-form').addEventListener('submit', window.gpAction(async event => {
    event.preventDefault()
    if ($('rules-dialog').dataset.closing) return
    const source = collectRules()
    try {
      updateData(next => Core.applyGradeRules(next[activeRules], activeRules, source))
    } catch (error) {
      message('rules-error', error.message)
      return
    }
    if (!(await closeForCurrentAccount($('rules-dialog')))) return
    render()
    announce('绩点规则已保存')
  }));

  $('export').addEventListener('click', () => {
    const backup = JSON.stringify(data, null, 2) + '\n'
    $('export-source').value = backup
    $('download-backup').href = 'data:application/json;charset=utf-8,' + encodeURIComponent(backup)
    $('copy-backup').textContent = '复制文本'
    $('export-message').textContent = '下载文件，或把完整文本保存到你选择的位置。'
    window.__gpawayOpenDialog($('export-dialog'))
  })

  $('copy-backup').addEventListener('click', window.gpAction(async () => {
    try {
      await navigator.clipboard.writeText($('export-source').value)
      $('copy-backup').textContent = '已复制 ✓'
      $('export-message').textContent = '备份文本已复制。'
    } catch {
      window.__gpawaySafeFocus?.($('export-source'))
      $('export-source').select()
      $('export-message').textContent = '已选中备份文本，请使用浏览器的复制命令。'
    }
  }));
  $('import').addEventListener('click', openImport)
  $('import-source').addEventListener('input', () => {
    importSequence += 1
    $('import-submit').disabled = false
    resetImport()
  })
  $('import-file').addEventListener('change', async event => {
    const sequence = ++importSequence
    resetImport()
    const file = event.target.files[0]
    if (!file) { $('import-submit').disabled = false; return }
    $('import-source').value = ''
    $('import-submit').disabled = true
    $('import-source').setAttribute('aria-busy', 'true')
    try {
      if (file.size > 1024 * 1024) throw new Error('备份文件超过 1 MB。')
      const source = await file.text()
      if (sequence === importSequence) $('import-source').value = source
    } catch (error) {
      if (sequence === importSequence) message('import-error', '无法读取备份文件。' + error.message)
    } finally {
      if (sequence === importSequence) {
        $('import-submit').disabled = false
        $('import-source').removeAttribute('aria-busy')
      }
    }
  })
  $('import-dialog').addEventListener('close', () => { importSequence += 1 })
  $('import-form').addEventListener('submit', window.gpAction(async event => {
    event.preventDefault()
    if ($('import-dialog').dataset.closing) return
    if (pendingImport) {
      try {
        if (Core.storage.readFailed) Core.storage.recover(pendingImport)
        saveData(pendingImport)
      } catch (error) {
        message('import-error', error.message)
        return
      }
      resetCourseDrafts()
      registrationTerm = Core.currentTermKey(data) || '0-秋季'
      $('course-search').value = $('china-course-search').value = ''
      window.GPAwayPlannerBridge?.notifyDataChanged()
      if (!(await closeForCurrentAccount($('import-dialog')))) return
      render()
      announce('备份已恢复')
      return
    }
    try {
      const backup = decode($('import-source').value.trim())
      if ((backup.major || 'finance') !== (data.major || 'finance')) {
        throw new Error('备份所属专业与当前专业不同。请先在设置中更换专业。')
      }
      const candidate={ ...backup, major:data.major,majorChange:data.majorChange }
      validateCodes(candidate)
      pendingImport=candidate
      const count = Object.keys(pendingImport.US.records).length + Object.keys(pendingImport.China.records).length
      message('import-error', '')
      message('import-preview', `已读取 ${count} 条课程记录。确认恢复后将替换当前记录和设置。`)
      $('import-submit').textContent = '确认恢复'
    } catch (error) {
      message('import-error', error instanceof SyntaxError ? '请选择或粘贴完整的备份数据。' : error.message)
    }
  }));

  // “计划中”由美方注册学期推算，不是可保存的中方修读状态。
  Core.statuses.slice(0,3).forEach((label, index) => $('edit-china-status').add(new Option(label, String(index))))
  // 报告存储状态。
  function reportStorageState() {
    message('storage-warning', Core.storage.readFailed
      ? (Core.storage.corruptKey ? '本地数据损坏，已保留原始副本。请在设置中导入有效备份。' : '无法读取本地数据，已暂停写入。请检查浏览器存储空间后刷新。')
      : Core.storage.repairSaveFailed ? '本地数据修复未保存，请导出备份。' : '')
  }
  reportStorageState()
  // 账号、专业或整份备份替换后，清除上个方案的临时选择。
  function resetCourseDrafts() {
    forecasts.US.clear()
    forecasts.China.clear()
    inlineForecastMode.US = inlineForecastMode.China = false
    selectedRegistrations.clear()
    selectedElectives.clear()
    pendingRemoval = pendingImport = null
    pendingRetake = null
    browsingTerm = ''
  }
  // 重新加载账号。
  window.__gpawayReloadAccount = () => {
    dismissToast()
    resetCourseDrafts()
    window.GPAwayCalendarPlanner?.reset?.()
    window.GPAwayKeanwiseCatalog?.reset?.()
    data = Core.load()
    Core.useMajor(data.major)
    reportStorageState()
    preparedPages.clear()
    registrationTemplates.clear()
    catalogTemplates.clear()
    registrationTerm = Core.currentTermKey(data) || '0-秋季'
    system = 'US'
    chinaGuide = false
    chinaForecast = false
    usView = 'registered'
    selectedMinor = ''
    searchIndex = undefined
    courseDisclosure.US = new Set(defaultGroups.US)
    courseDisclosure.China = new Set(defaultGroups.China)
    if ($('course-search')) $('course-search').value = ''
    if ($('china-course-search')) $('china-course-search').value = ''
    $('analysis-page').firstElementChild?.closePicker?.()
    $('analysis-page').firstElementChild?.dispose?.()
    $('analysis-page').replaceChildren()
    page = 'analysis'
    for (const name of appPages) {
      $(name + '-page').hidden = name !== page
    }
    for (const button of document.querySelectorAll('nav [data-page]')) {
      if (button.dataset.page === page) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    }
    $('course-navigation').toggleAttribute('data-active', false)
    $('course-navigation').querySelector('[aria-current="page"]')?.removeAttribute('aria-current')
    render()
    resetPageScroll()
  }
  // 判断是否为移动端。
  window.__gpawayIsMobile = () => window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 760
  // 安全设置焦点。
  window.__gpawaySafeFocus = (el, opts) => {
    if (!el || window.__gpawayIsMobile()) return
    try { el.focus(opts) } catch {}
  }
  // 打开对话框。
  function openDialog(dialog) {
    if (!dialog || dialog.open || window.__gpawayOpenSettingsDetail?.(dialog)) return
    dialog.showModal()
    if (window.__gpawayIsMobile() && document.activeElement?.matches('input, textarea, select')) {
      document.activeElement.blur()
    }
    return enter(dialog)
  }

  window.__gpawayOpenDialog = openDialog
  window.__gpawayRevealPanel = enter
  // 退出面板。
  window.__gpawayExitPanel = element => exit(element, Math.round(motionNumber('page-enter-duration') * .72),
    { opacity: 0, translate: `0 ${motionNumber('page-enter-offset')}px` })
  // 打开退出确认框。
  window.__gpawayOpenLogoutDialog = () => {
    const dlg = $('logout-dialog')
    if (!dlg || dlg.open) return
    const acct = window.__gpawayActiveAccount
    $('logout-account-label').textContent = acct ? acct.username : ''
    openDialog(dlg)
  }
  window.__gpawayCloseDialog = closeDialog
  window.__gpawayAnnounce = announce
  window.__gpawayDismissToast = dismissToast
  // 获取当前学期。
  window.__gpawayGetCurrentTerm = () => Core.currentTermKey(data)
  // The local academic calendar never contacts KeanWISE. Browsing another
  // semester is independent of advancing the student's current term.
  function syncWkuTerm() {
    const owner = window.__gpawayActiveAccount
    const planner = window.GPAwayTermPlanner
    if (!owner || owner.needsSetup || !planner?.followsWkuCalendar(data) ||
        document.hidden || $('app-shell').hidden || !window.__gpawayCloud?.canSyncTerm?.(owner)) return
    const key = planner.wkuTermKey(data,new Date(),!Core.currentTermKey(data))
    if (!key || key === Core.currentTermKey(data)) return
    try {
      updateData(next => { next.currentTerm = key })
      if (!browsingTerm) registrationTerm = key
      render()
    } catch (error) { announce(error.message) }
  }
  window.__gpawaySyncWkuTerm = syncWkuTerm
  document.addEventListener('visibilitychange', syncWkuTerm)
  function scheduleWkuMidnight() {
    // Mainland China stays at UTC+8. Re-check locally when a tab spans midnight.
    const delay = 86400000 - (Date.now() + 8 * 3600000) % 86400000
    setTimeout(() => { syncWkuTerm(); scheduleWkuMidnight() }, delay + 50)
  }
  scheduleWkuMidnight()
  $('current-study-year').addEventListener('change', event => {
    const year = Number(event.target.value)
    if (!Number.isInteger(year) || year < 0 || year > 3) return
    const previous = Core.currentTermKey(data)
    const official = window.GPAwayTermPlanner.wkuTermKey({enrollmentYear:data.enrollmentYear},new Date(),true)
    const season = (previous || (window.GPAwayTermPlanner.followsWkuCalendar(data) && official) || '').split('-')[1]
    const term = season && year + '-' + season
    try {
      updateData(next => {
        if (official && year === Number(official.split('-')[0])) delete next.studyYear
        else next.studyYear = year
        if (term) next.currentTerm = term
      })
      if (term) selectPlanningTerm(term)
      render()
      announce('学期设置已保存')
    } catch (error) {
      event.target.value = String(data.studyYear ?? previous?.split('-')[0] ?? 0)
      announce(error.message)
    }
  })
  $('wku-term-auto').addEventListener('change', event => {
    const enabled = event.target.checked
    const key = enabled && window.GPAwayTermPlanner.wkuTermKey(data)
    try {
      updateData(next => {
        next.followWkuCalendar = enabled
        if (key) next.currentTerm = key
      })
      if (key) selectPlanningTerm(key)
      render()
      announce('学期设置已保存')
    } catch (error) {
      event.target.checked = !enabled
      announce(error.message)
    }
  })
  // 读取主修专业。
  window.__gpawayGetMajor = () => data.major || 'finance'
  // 判断是否需要选择专业。
  window.__gpawayNeedsMajor = () => !data.major && !Object.keys(data.US.records).length &&
    !Object.values(data.registrations || {}).some(ids => ids.length)
  // 完成初始设置。
  window.__gpawayCompleteSetup = (major, cohort) => {
    if (!Number.isInteger(cohort) || cohort < 2018 || cohort > 2035) {
      throw new Error('请选择入学年份。')
    }
    if (!Object.hasOwn(GPAwayMajors, major)) {
      throw new Error('请选择学院和专业。')
    }
    const term = window.GPAwayTermPlanner.wkuTermKey({enrollmentYear:cohort},new Date(),true)
    const selected = window.__gpawayNeedsMajor() ? major : data.major || 'finance'
    // Persist a single, validated academic profile, including on the first
    // login after an interrupted setup. Never publish a partial cohort change.
    updateData(next => {
      next.major = selected
      next.currentTerm = term
      next.enrollmentYear = cohort
      next.followWkuCalendar = true
      delete next.studyYear
    })
    selectPlanningTerm(term)
    render()
  }
  // 更改专业。
  window.__gpawayChangeMajor = async (major, code) => {
    const account = window.__gpawayActiveAccount
    const target = Core.forMajor({ ...data, registrations:registrationData() }, major, crypto.randomUUID())
    validateCodes(target)
    const result = await window.__gpawayCloud.commitMajorChange(target, code)
    if (account !== window.__gpawayActiveAccount) return
    if (result === 'suspended') return result
    saveData(target)
    dismissToast()
    resetImport()
    registrationTerm = Core.currentTermKey(data) || '0-秋季'
    $('course-search').value = ''
    render()
  }
  // 设置当前学期。
  window.__gpawaySetCurrentTerm = termKey => {
    if (!termKey) return
    data.currentTerm = termKey
    selectPlanningTerm(termKey)
    saveData(data)
    render()
  }
  // 读取内存快照不会刷新 storage.loadedSnapshot，跨标签页的并发写入仍会被拦截。
  window.__gpawayReadCoreData = () => data
  window.__gpawayCourseDataCurrent = Core.courseDataCurrent
  window.__gpawayOfficialTitle = code => officialCourseTitle(code) || ''
  window.__gpawayWriteCoreData = (mutator, targetTermKey) => {
    if (!window.__gpawayActiveAccount?.keyId) throw new Error('请先登录 GPAway')
    updateData(mutator)
    if (targetTermKey) selectPlanningTerm(targetTermKey)
    if (page === 'courses' && !$('courses-page').hidden) renderCourses(false)
  }
  window.__gpawayNavigatePage = openPage
  // 跳转课程页。
  window.__gpawayNavigateCourses = (sys, view) => {
    const nextSystem = sys === 'China' ? 'China' : 'US'
    const nextView = (view === 'planned' || view === 'minor' || view === 'guide' || view === 'forecast') ? view : 'registered'
    if (page === 'courses' && system === nextSystem && (nextSystem === 'China' ? !chinaForecast && nextView !== 'forecast' : usView === nextView)) return
    if (page === 'courses') rememberGroups()
    system = nextSystem
    if (system === 'US') usView = nextView
    else { chinaGuide = false; chinaForecast = nextView === 'forecast' }
    if (page !== 'courses') openPage('courses')
    else {
      renderCourses(true)
      resetPageScroll()
    }
  }
  // 检索课程目录。
  window.__gpawayCatalogLookup = code => {
    const norm = String(code || '').toUpperCase().replace(/[\s*-]+/g, ' ').trim()
    // 匹配候选项。
    const match = c => (c.code || '').toUpperCase().replace(/\s+/g, ' ').trim() === norm || (c.id || '').toUpperCase() === norm
    const catalogEntry = GPAwayGE.find(norm)
    if (catalogEntry?.pair) {
      const slot = plan.US.find(course => course.geGroup === catalogEntry.group &&
        electiveMembers(data, course.id).some(member => member.course.pair === catalogEntry.pair))
      if (slot) {
        const member = electiveMembers(data, slot.id).find(item => item.course.code === norm)
        return { system: 'US', id: member?.id || slot.id + '::' + norm,
          code: norm, name: catalogEntry.title, credits: catalogEntry.credits }
      }
    }
    const chosen = plan.US.find(course => course.alternatives?.includes(norm) &&
      courseIdentity(course, getRecord(data, 'US', course.id)).code === norm)
    if (chosen) return { system: 'US', id: chosen.id, code: norm,
      name: courseIdentity(chosen, getRecord(data, 'US', chosen.id)).name, credits: chosen.credits }
    const us = plan.US.find(match)
    if (us) return { system: 'US', id: us.id, code: us.code, name: us.name, credits: us.credits }
    const cn = plan.China.find(match)
    if (cn) return { system: 'China', id: cn.id, code: cn.code || norm, name: cn.name, credits: cn.credits }
    for (const [id, mc] of plan.minorCourses.entries()) {
      if ((mc.code || '').toUpperCase().replace(/\s+/g, ' ').trim() === norm || id.toUpperCase() === norm) {
        return { system: 'US', id, code: mc.code || norm, name: mc.name, credits: mc.credits, minor: true }
      }
    }
    const extra=findCourse('US',norm)
    return extra ? {system:'US',id:extra.id,code:norm,name:extra.name,credits:extra.credits} : null
  }
  // 检索中方课程。
  window.__gpawayChinaLookup = (rawName, usedIds = new Set()) => {
    const t = String(rawName || '').trim()
    if (!t) return null
    const rules = [
      ['critical', /CNCC\s*2[45]01\b|Arguing\s+and\s+Thinking|辨与思|马克思主义基本原理/i],
      ['society', /CNCC\s*2[45]02\b|Social\s+Concerns|我与社会|思想道德/i],
      ['history', /CNCC\s*2[45]03\b|Approaching\s+History|古与今|中国近现代史/i],
      ['culture', /CNCC\s*2[45]04\b|Inheritance|Cultural\s+Heritage|文化传承|毛泽东思想/i],
      ['thought', /CNCC\s*2[45]05\b|Xi\s+Jinping|习近平新时代|习思想/i],
      ['policy', /CNCC\s*2[45]06\b|Situation\s+and\s+Polic|形势与政策/i],
      ['security', /CNCC\s*2[45]07|National\s+Security|国家安全/i]
    ]
    for (const [id, re] of rules) {
      if (re.test(t) && !usedIds.has(id)) {
        const cn = plan.China.find(c => c.id === id)
        if (cn) return { system: 'China', id: cn.id, code: t, name: cn.name, credits: cn.credits }
      }
    }
    if (/^3210(?:0[1-9]|1[0-35-9]|20)\b|^PE\s*\d{4}\b|Physical\s+Education|Tai\s*Chi|Basketball|Volleyball|Soccer|Tennis|Badminton|Yoga|Aerobics|Baseball|Swimming|Orienteering|体育|太极拳|羽毛球|篮球|网球|乒乓球|足球|游泳|瑜伽|健美操|排球|健身|体能/i.test(t)) {
      const slots = ['pe1', 'pe2', 'pe3', 'pe4']
      const key = t.toUpperCase().replace(/\s/g,'')
      const previous = slots.find(id => data.China.records[id]?.courseCode?.toUpperCase().replace(/\s/g,'') === key)
      const slot = previous || slots.find(id => !usedIds.has(id) && !data.China.records[id]?.courseCode && !data.China.records[id]?.status)
      if (!slot || usedIds.has(slot)) return null
      if (slot) {
        const cn = plan.China.find(c => c.id === slot)
        if (cn) return { system: 'China', id: cn.id, code: t, name: cn.name, credits: cn.credits }
      }
    }
    if (/^AE\s*\d{4}\b|Art\s+Courses|Music\s+Appreciation|Painting|Calligraphy|Fine\s+Arts|Chorus|Guitar|Piano|Drama|Dance|艺术|音乐|美术|美育|书法|戏剧|影视|舞蹈/i.test(t)) {
      const slot = ['art1', 'art2'].find(id => !usedIds.has(id))
      if (slot) {
        const cn = plan.China.find(c => c.id === slot)
        if (cn) return { system: 'China', id: cn.id, code: t, name: cn.name, credits: cn.credits }
      }
    }
    const direct = plan.China.find(c => !usedIds.has(c.id) && (c.name === t || t.includes(c.name) || c.name.includes(t)))
    if (direct) return { system: 'China', id: direct.id, code: t, name: direct.name, credits: direct.credits }
    return null
  }
  const seasonRank = { '秋季': 0, '冬季': 1, '春季': 2, '夏季': 3 }
  // 解析教务系统学期。
  const parseKeanwiseTerm = raw => {
    const str = String(raw || '').trim()
    let m = str.match(/\b(20\d{2})\s*(Fall|Spring|Summer|Winter|FA|SP|SU|WI|秋季|冬季|春季|夏季)\b/i)
    let yr, s
    if (m) {
      yr = parseInt(m[1], 10)
      s = m[2].toUpperCase()
    } else {
      m = str.match(/\b(Fall|Spring|Summer|Winter|FA|SP|SU|WI|秋季|冬季|春季|夏季)\s*(20\d{2})\b/i)
      if (!m) return null
      s = m[1].toUpperCase()
      yr = parseInt(m[2], 10)
    }
    if (s.startsWith('FA') || s === '秋季') return { acadYear: yr, season: '秋季', rank: 0 }
    if (s.startsWith('WI') || s === '冬季') return { acadYear: yr - 1, season: '冬季', rank: 1 }
    if (s.startsWith('SP') || s === '春季') return { acadYear: yr - 1, season: '春季', rank: 2 }
    if (s.startsWith('SU') || s === '夏季') return { acadYear: yr - 1, season: '夏季', rank: 3 }
    return null
  }
  // 计算学期排序值。
  const termKeyOrder = key => {
    const [y, s] = String(key || '0-秋季').split('-')
    return (parseInt(y, 10) || 0) * 4 + (seasonRank[s] ?? 0)
  }

  // 读取已有修读摘要。
  window.__gpawayGetExistingSummary = () => {
    const us = {}
    const china = {}
    const planner = window.GPAwayTermPlanner
    const byTerm = {}
    const pendingCourses = (data.kwPendingCourses || []).map(({termCode,title}) => ({termCode,title}))
    for (const [key, ids] of Object.entries(data.registrations || {})) {
      if (!Array.isArray(ids)) continue
      const term = planner.registeredTermCode(key, data.enrollmentYear)
      const meta = planner.parseTermMeta(term)
      const label = meta && meta.year + ' ' + ({FA:'Fall',WI:'Winter',SP:'Spring',SU:'Summer'}[meta.seasonCode])
      const sections = planner.scheduledFor(data, key).flatMap(plan => plan.sections)
      for (const section of sections) {
        if (section.pluginSourceTitle) pendingCourses.push({
          termCode:planner.canonicalTerm(section.termCode),title:section.pluginSourceTitle
        })
      }
      for (const id of ids) {
        const rec = Retakes.view(data.US?.records?.[id] || {}, key)
        const code = planner.normalizeCourseCode(rec.courseCode || findCourse('US', id)?.code || id)
        const schedules = sections.filter(s => s.courseCode === code).map(s => ({
          termCode: planner.canonicalTerm(s.termCode), section: s.sectionNumber,
          credits: s.creditsPending ? null : s.credits,
          synced: planner.pluginRegistration(s, rec, key),
          planned: planner.pluginPlan(s, rec, key),
          faculty: s.faculty, startDate: s.startDate, endDate: s.endDate,
          missingDates: planner.scheduleGaps(s).dates,
          missingTimes: planner.scheduleGaps(s).time,
          hasTime: s.meetings.some(m => !m.isTbd),
          lookupPending: s.pluginLookup === 'pending',
          times: s.meetings.filter(m => !m.isTbd).map(m => [m.days.join(','),m.startMin,m.endMin].join(':')).sort()
        }))
        const info = { status: rec.status || 0, grade: rec.grade || '', score: rec.gradeMode === 'score' ? rec.score : undefined,
          credits: planner.scheduledCredits(data, code, key) ?? findCourse('US', id)?.credits ?? null,
          hasSchedule: schedules.length > 0, schedules }
        if (label && byTerm[label + '|' + code]) info.multipleRegistrations = true
        us[code] = info
        if (label) byTerm[label + '|' + code] = info
      }
    }
    for (const [id, rec] of Object.entries(data.US?.records || {})) {
      if (rec && (rec.status > 0 || rec.grade)) {
        const code = planner.normalizeCourseCode(rec.courseCode || findCourse('US', id)?.code || id)
        us[code] ||= { status: rec.status || 0, grade: rec.grade || '', score: rec.gradeMode === 'score' ? rec.score : undefined, hasSchedule: false }
      }
    }
    for (const [id, rec] of Object.entries(data.China?.records || {})) {
      // Upcoming and planned imports use status 0. Keep their original slot on the next scan.
      if (rec && (rec.status > 0 || rec.grade || (rec.confirmed && rec.syncTerm))) {
        china[id] = { status: rec.status || 0, grade: rec.grade || '', score: rec.gradeMode === 'score' ? rec.score : undefined, courseCode: rec.courseCode || '', courseName: rec.courseName || '', notes: rec.notes || '' }
      }
    }
    return { us, china, byTerm, pendingCourses }
  }
  // 获取入学年份。
  window.__gpawayGetEnrollmentYear = () => (typeof data.enrollmentYear === 'number' && Number.isFinite(data.enrollmentYear)) ? data.enrollmentYear : null
  // 保留未匹配课程。
  window.__gpawayKeepUnmatched = (rows, { notify = true } = {}) => {
    const owner=window.__gpawayActiveAccount?.keyId
    if(!owner || !rows.length) return
    const key='gpaway.unmatched:'+owner
    const saved=JSON.parse(localStorage.getItem(key)||'[]')
    localStorage.setItem(key,JSON.stringify([...new Map([...saved,...rows].map(row=>[JSON.stringify(row),row])).values()]))
    if (notify) alert('以下课程未自动写入，已暂存至本机，请在退出前核对并手动录入。\n'+rows.map(r=>[r.code,r.term,r.grade].filter(Boolean).join(' ')).join('\n'))
  }
  // 同步教务系统课程。
  window.__gpawaySyncKeanwise = (items, cohortYear = null, detectedCurrentTerm = null, pending = null) => {
    if (!Array.isArray(items) || !items.length) return 0
    const next = JSON.parse(JSON.stringify(data))
    const deferred = pending || []
    const { count, term } = applyKeanwise(next, items, cohortYear, detectedCurrentTerm, deferred)
    if (!pending && deferred.length) window.__gpawayKeepUnmatched(deferred)
    if (count) {
      saveData(next)
      if (term) selectPlanningTerm(term)
      render()
    }
    if (count) window.GPAwayPlannerBridge?.notifyDataChanged()
    return count
  }
  // 先在副本中合并，避免未写入或保存失败的课程残留在当前页面。
  function applyKeanwise(data, items, cohortYear, detectedCurrentTerm, deferred) {
    if (!data.registrations || typeof data.registrations !== 'object') data.registrations = {}

    const parsedTerms = items.map(it => parseKeanwiseTerm(it.term))
    const validAcadYears = parsedTerms.filter(Boolean).map(t => t.acadYear)
    if (typeof cohortYear === 'number' && Number.isFinite(cohortYear) && cohortYear >= 2018 && cohortYear <= 2035) {
      data.enrollmentYear = cohortYear
    } else if (validAcadYears.length) {
      const minAcadYear = Math.min(...validAcadYears)
      if (typeof data.enrollmentYear !== 'number' || !Number.isFinite(data.enrollmentYear)) {
        const curKey = Core.currentTermKey(data)
        const curYearIdx = curKey ? Math.max(0, Math.min(3, parseInt(String(curKey).split('-')[0], 10) || 0)) : 0
        const distinctYears = new Set(validAcadYears).size
        data.enrollmentYear = (distinctYears === 1 && curKey) ? (minAcadYear - curYearIdx) : minAcadYear
      }
    }

    let count = 0
    const importedTerms = new Map()
    const planner = window.GPAwayTermPlanner
    function noteTerm(key, code) {
      if (!importedTerms.has(key)) importedTerms.set(key,new Set())
      if (code && planner?.resolveTermKey(data,code) === key) importedTerms.get(key).add(planner.canonicalTerm(code))
    }
    let latestTermKey = null
    let latestTermOrd = -1
    let latestInProgressKey = null
    let latestInProgressOrd = -1

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const parsed = parsedTerms[i]
      const syncTerm = parsed && Number.isFinite(data.enrollmentYear) ? (parsed.acadYear-data.enrollmentYear)+'-'+parsed.season : ''
      if (syncTerm && !Retakes.terms.includes(syncTerm)) { deferred.push(item); continue }
      if (item.missingCode && item.system === 'US') {
        const row = planner?.pendingCourse(item)
        if (!row || !syncTerm || planner.resolveTermKey(data,row.termCode) !== syncTerm) { deferred.push(item); continue }
        const rows = data.kwPendingCourses ||= []
        const found = rows.find(r => r.termCode === row.termCode && r.title === row.title)
        if (found) found.state = row.state
        else if (rows.length < 250) rows.push(row)
        else { deferred.push(item); continue }
        noteTerm(syncTerm,row.termCode)
        count++
        continue
      }
      let hit = item.system === 'China' && item.id
        ? { system: 'China', id: item.id, code: item.code, name: item.name }
        : window.__gpawayCatalogLookup(item.code) || ((item.schedule || item.scheduleLookup) &&
            window.GPAwayTermPlanner.courseMetadata(item.code, item.schedule || item))
      if (!hit) { deferred.push(item); continue }

      if (item.schedule && (!syncTerm || window.GPAwayTermPlanner.resolveTermKey(data, item.schedule.termCode) !== syncTerm)) {
        deferred.push(item)
        continue
      }
      // 选修课可能按培养方案中的位置登记。先按本学期的实际课号定位，避免另建一行覆盖手填信息。
      if (hit.system === 'US' && syncTerm && planner) {
        const matches = planner.matchingRegistrations(data, syncTerm, planner.normalizeCourseCode(item.code))
        if (matches.length > 1) { deferred.push(item); continue }
        if (matches.length === 1) hit = { ...hit, id: matches[0] }
      }
      const rec = Core.getRecord(data, hit.system, hit.id, 'original')
      const registered = hit.system==='US' && Retakes.terms.find(term=>data.registrations[term]?.includes(hit.id))
      const previous = hit.system === 'US' && (item.schedule || item.state === 'dropped') && planner
        ? planner.scheduledFor(data, syncTerm).flatMap(plan => plan.sections).filter(s => s.courseCode === planner.normalizeCourseCode(item.code))
        : []
      const synced = previous.filter(s => planner.pluginRegistration(s, rec, syncTerm))
      const wasInProgress = data.US?.records?.[hit.id]?.status === 1
      const setSchedule = () => {
        if (hit.system !== 'US') return
        if (!item.schedule) {
          if (!syncTerm || !Number.isFinite(item.credits) || !planner) return
          // 只收到成绩时，校区或班号不符的另一班不能继承这行的学分。
          const termCode = planner.canonicalTerm(item.termCode)
          const code = planner.normalizeCourseCode(item.code)
          if (planner.scheduledFor(data, syncTerm).some(plan => plan.sections.some(s =>
            s.courseCode === code && (item.section || (termCode && planner.canonicalTerm(s.termCode) !== termCode))))) return
          planner.recordTermCredits(data, hit, syncTerm, item.credits)
          return
        }
        const known = window.__gpawayCatalogLookup(item.code)
        const incoming = item.schedule
        const old = previous.find(s => planner.sameSection(s, incoming))
        const active = ['REGISTERED_NOT_STARTED','IN_PROGRESS'].includes(item.state)
        const section = { ...incoming }
        const index = active && item.title && data.kwPendingCourses?.findIndex(row =>
          row.termCode === planner.canonicalTerm(incoming.termCode) && row.title === item.title)
        if (Number.isInteger(index) && index >= 0) {
          section.pluginSourceTitle = data.kwPendingCourses.splice(index,1)[0].title
          if (!data.kwPendingCourses.length) delete data.kwPendingCourses
        } else if (old?.pluginSourceTitle) section.pluginSourceTitle = old.pluginSourceTitle
        if (!old || synced.includes(old) || old.pluginRegistered != null) section.pluginRegistered = active && !rec.grade
        // Only an explicit not-started result within the current term can
        // override the term fallback when the school supplies no dates.
        if (item.state === 'REGISTERED_NOT_STARTED' && syncTerm === Core.currentTermKey(data)) {
          section.pluginNotStarted = true
        } else delete section.pluginNotStarted
        if (item.source === 'timeline' && item.state === 'IN_PROGRESS' && (!wasInProgress || old?.pluginTermInferred)) {
          section.pluginTermInferred = true
          if (syncTerm === Core.currentTermKey(data) && planner.plannedInCurrentTerm(section,rec,syncTerm)) {
            item.state = 'REGISTERED_NOT_STARTED'
          }
        } else delete section.pluginTermInferred
        // 同校区同学期换班只替换唯一已同步的在册班，保留目录手选、不同校区和其他分段。
        const former = synced.filter(s => planner.canonicalTerm(s.termCode) === planner.canonicalTerm(incoming.termCode))
        planner.registerSection(data, section, {mode:'keep', course:known})
        if (active && !old && former.length === 1) {
          planner.removeScheduledSection(data, former[0].termCode, former[0].sectionId, hit.id)
        }
      }
      const cleanGrade = String(item.grade || '').trim()
      const hasFinal = Boolean(cleanGrade && cleanGrade !== '-')
      // A matching grade and a missing calendar entry are independent. Reattach
      // the exact class without rewriting the saved attempt or taking ownership
      // of a manual grade. Never infer a campus from the grade alone.
      if (hit.system === 'US' && hasFinal && item.state === 'COMPLETED' && item.schedule?.sectionNumber &&
          syncTerm && registered === syncTerm && !previous.length && !rec.retakes?.length &&
          (!rec.syncTerm || rec.syncTerm === syncTerm) && rec.grade &&
          planner.canonicalTerm(item.termCode) === planner.canonicalTerm(item.schedule.termCode)) {
        const sameGrade = cleanGrade.toUpperCase() === String(rec.grade).trim().toUpperCase() ||
          (rec.gradeMode === 'score' && /^\d+(?:\.\d+)?$/.test(cleanGrade) &&
            String(rec.score ?? '').trim() && Number(rec.score) === Number(cleanGrade))
        const credits = planner.scheduledCredits(data,item.schedule.courseCode,syncTerm) ?? hit.credits
        if (sameGrade && (!Number.isFinite(item.credits) || credits == null || item.credits === credits)) {
          if (planner.validCredits(credits)) {
            item.schedule.credits = credits
            delete item.schedule.creditsPending
          }
          setSchedule()
          noteTerm(syncTerm,item.schedule.termCode)
          count++
          continue
        }
      }
      const marks = hasFinal && syncedGrade(cleanGrade,score=>scoreConversion(score,hit.system))
      if (rec.retakes?.length && syncTerm !== registered) {
        const attempt=rec.retakes.find(r=>r.term===syncTerm)
        if (!hasFinal || !canSyncAttempt(attempt,syncTerm)) {
          deferred.push(item)
          continue
        }
        Retakes.save(data,hit.id,syncTerm,{...marks,credit:0,syncTerm},hit.system)
        setSchedule()
        count++
        continue
      }
      const route = syncRoute(rec,syncTerm,hasFinal ? 'COMPLETED' : item.state,registered)
      // A Schedule scan after Grades may enrich a single imported attempt. Keep
      // its grade, credits and term, and never replace a different class.
      if (route === 'hold' && item.schedule && !hasFinal && hit.system === 'US' &&
          rec.grade && rec.syncTerm === syncTerm && registered === syncTerm && !rec.retakes?.length &&
          ['IN_PROGRESS','REGISTERED_NOT_STARTED','COMPLETED'].includes(item.state) &&
          previous.length <= 1 && previous.every(s => planner.sameSection(s,item.schedule) &&
            (s.pluginLookup || s.pluginRegistered || s.sectionId === planner.canonicalTerm(s.termCode)+':'+s.sectionName))) {
        const credits = planner.scheduledCredits(data,item.schedule.courseCode,syncTerm)
        if (planner.validCredits(credits)) {
          item.schedule.credits = credits
          delete item.schedule.creditsPending
        }
        setSchedule()
        count++
        continue
      }
      if (route === 'hold') { deferred.push(item); continue }
      if (route === 'remove') {
        if (hit.system==='US') {
          if (previous.length) {
            const termCode = planner.canonicalTerm(item.termCode)
            const matches = synced.filter(s => s.sectionNumber === item.section?.toUpperCase() &&
              (termCode ? planner.canonicalTerm(s.termCode) === termCode : previous.length === 1))
            if (matches.length !== 1) { deferred.push(item); continue }
            planner.removeScheduledSection(data, matches[0].termCode, matches[0].sectionId, hit.id)
            if (previous.length > 1) { count++; continue }
          }
          data.registrations[syncTerm]=(data.registrations[syncTerm]||[]).filter(id=>id!==hit.id)
        }
        Core.clearCourseGrade(rec)
        delete rec.syncTerm
        delete rec.scheduleLookup
        rec.confirmed=false
        rec.status=0
        data[hit.system].records[hit.id]=rec
        count++
        continue
      }
      rec.syncTerm=syncTerm
      rec.confirmed = true
      if (hasFinal) {
        delete rec.unlinkedGrade
        delete rec.standaloneGrade
        Object.assign(rec,marks)
        rec.status = 2
      } else if (!(rec.status === 2 && rec.grade)) {
        rec.status = (item.state === 'REGISTERED_NOT_STARTED' || item.state === 'PLANNED') ? 0 : 1
      }
      if (hit.system !== 'US') {
        if (/^(pe|art)\d+$/.test(hit.id)) rec.courseCode=String(item.code).trim().toUpperCase()
        data[hit.system].records[hit.id] = rec
      }

      const pt = parsedTerms[i]
      let targetKey = Core.currentTermKey(data) || registrationTerm || '0-秋季'
      if (pt && typeof data.enrollmentYear === 'number') {
        const yIdx = Math.max(0, Math.min(3, pt.acadYear - data.enrollmentYear))
        targetKey = yIdx + '-' + pt.season
      }

      if (hit.system === 'US') {
        const importedCode = planner?.canonicalTerm(item.schedule?.termCode || item.termCode)
        const originalCode = rec.scheduleLookup?.termCode
        delete rec.scheduleLookup
        if (hasFinal && syncTerm && planner) {
          // A final mark does not imply a Wenzhou enrollment. Keep the exact
          // campus for an unlinked grade without initiating a lookup on login.
          const code = importedCode || originalCode
          if (code && planner.resolveTermKey(data,code) === syncTerm) {
            noteTerm(syncTerm,code)
            if (!item.schedule && !planner.scheduledFor(data,syncTerm).some(p=>p.sections.some(s=>s.courseCode===item.code))) {
              rec.scheduleLookup = {courseCode:item.code,termCode:code}
            }
          }
        }
        if (!hasFinal && ['REGISTERED_NOT_STARTED','IN_PROGRESS'].includes(item.state)) {
          noteTerm(targetKey,importedCode)
          if (item.scheduleLookup && !item.schedule && !planner.scheduledFor(data,targetKey).some(plan =>
            plan.sections.some(s => s.courseCode === item.code))) {
            rec.scheduleLookup = item.scheduleLookup
            // 目录外课号在班级查到前也要能随账号和备份恢复。
            if (!window.__gpawayCatalogLookup(item.code)) {
              (data.kwCourseMeta ||= {})[hit.id] = planner.courseMetadata(item.code,{...item,creditsPending:!planner.validCredits(item.credits)})
            }
          }
        }
        if (registered === syncTerm || !rec.retakes?.length || (pt && typeof data.enrollmentYear === "number" && data.registrations[targetKey]?.includes(hit.id) && hasFinal)) {
          Retakes.save(data, hit.id, targetKey, rec)
        }
        const alreadyRegistered = Object.values(data.registrations).some(arr => Array.isArray(arr) && arr.includes(hit.id))
        if (!alreadyRegistered) {
          const list = Array.isArray(data.registrations[targetKey]) ? [...data.registrations[targetKey]] : []
          list.push(hit.id)
          data.registrations[targetKey] = list
        }

        setSchedule()
        const ord = termKeyOrder(targetKey)
        // 尚未开课的注册和计划不能把当前学期推进到未来，否则下次扫描会把它们全部改成在读。
        const started = item.state !== 'REGISTERED_NOT_STARTED' && item.state !== 'PLANNED'
        if (started && ord >= latestTermOrd) {
          latestTermOrd = ord
          latestTermKey = targetKey
        }
        if (started && !hasFinal && ord >= latestInProgressOrd) {
          latestInProgressOrd = ord
          latestInProgressKey = targetKey
        }
      }
      count++
    }

    let explicitCurrentKey = null
    if (detectedCurrentTerm && typeof data.enrollmentYear === 'number') {
      const cpt = parseKeanwiseTerm(detectedCurrentTerm)
      if (cpt) explicitCurrentKey = Math.max(0, Math.min(3, cpt.acadYear - data.enrollmentYear)) + '-' + cpt.season
    }
    let term = explicitCurrentKey || latestInProgressKey || latestTermKey
    if (!Core.currentTermKey(data) && term) data.currentTerm = term
    // 单学期导入后打开实际校区的课表，独立保留用于校准在读状态的当前学期。
    if (importedTerms.size === 1) {
      const [[key, codes]] = importedTerms
      term = codes.size === 1 ? [...codes][0] : key
    }
    return { count, term }
  }

  render()
  if (window.__gpawayActiveAccount) {
    for (const name of appPages) {
      $(name + '-page').hidden = name !== page
    }
    for (const button of document.querySelectorAll('nav [data-page]')) {
      if (button.dataset.page === page) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    }
    $('app-shell').hidden = false
    enter($(page + '-page'))
  }
})()
