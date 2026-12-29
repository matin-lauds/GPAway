'use strict'
const { supabaseRest } = require('./supabase')
const { loadAcademic } = require('./academic-state')
const dashboard = require('./dashboard.cjs')
const { researchForTurn, brief } = require('./ai-research')
const advisor=require('./advisor-intent')
const {practicalCourses,meaningful,officialLinks,gpaThreshold}=require('./graduate-guidance')
const studyPublic = require('./study-public.json')
const courseData = require('../../assets/course-data.json')
const keanMinors = require('../../assets/kean-minors.json')

// 归一化输入。
const norm = s => String(s || '').toUpperCase().replace(/[\s*-]/g, '')
const catalogByCode = new Map(courseData.filter(r => r.id).map(r => [norm(r.id), r]))
const chinaByCode = new Map((studyPublic.china || []).filter(r => r.id).map(r => [norm(r.id), r]))

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'get_student_academic_profile',
      description: '查询当前登录学生的真实成绩、GPA、计入绩点的课程与学分及趋势；只在用户关心学分进度或毕业时扩展相关条件。',
      parameters: { type: 'object', properties: { includeCourses: { type: 'boolean' } } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'query_catalog_and_programs',
      description: '查询温肯/美肯课程导览、先修条件、开课历史记录、四年培养方案及主辅修要求。区分已确认开课与历史排课记录。',
      parameters: {
        type: 'object',
        properties: {
          courseCodes: { type: 'array', items: { type: 'string' } },
          keyword: { type: 'string' },
          majorName: { type: 'string' },
          minorName: { type: 'string' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'calculate_gpa_scenarios',
      description: '使用确定性程序计算达到目标 GPA 所需的最低平均成绩、或对比不同假设选课成绩方案对累计 GPA 的影响。严禁模型自行心算。',
      parameters: {
        type: 'object',
        properties: {
          system: { type: 'string', enum: ['US', 'China'] },
          targetGpa: { type: 'number' },
          plannedCredits: { type: 'number' },
          scenarios: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                courses: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      code: { type: 'string' },
                      credits: { type: 'number' },
                      grade: { type: 'string' }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_graduation_audit',
      description: '执行毕业资格审核，准确识别已满足、在修中及尚未完成的课程要求、学分缺口和先修关系。通识选修与自由选修槽位若用户尚未在「美方课程 → 注册课程」中选择，应归类为尚未选修/未完成，而非待复核。',
      parameters: {
        type: 'object',
        properties: {
          minorName: { type: 'string' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'analyze_grad_admissions',
      description: '用户询问申研准备、目标项目申请条件或先修建议时，结合真实温肯课程与个人修读记录，给出优先选课建议及实际相关入学条件。一般学校介绍或纯 GPA 分析不调用。',
      parameters: {
        type: 'object',
        properties: {
          institution: { type: 'string' },
          program: { type: 'string' },
          year: { type: 'string' }
        },
        required: ['institution']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'generate_study_plan_draft',
      description: '生成结构化的分学期选课规划、学业提升方案或申研准备清单草案，校验学分上限、先修条件与重复课程，供学生预览调整后确认保存。',
      parameters: {
        type: 'object',
        properties: {
          goal: { type: 'string' },
          targetTerms: { type: 'array', items: { type: 'string' } },
          maxCreditsPerTerm: { type: 'number' },
          focusCourses: { type: 'array', items: { type: 'string' } }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'compare_options',
      description: '对多个选课方案或研究生项目进行客观结构化对比。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['course_plans', 'grad_programs'] },
          options: { type: 'array', items: { type: 'object' } }
        },
        required: ['kind', 'options']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_knowledge_and_web',
      description: '检索已发布资料并按需补查公开院校信息。只输入院校、项目和相关学术术语，不提交个人信息。根据实际返回内容答复。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          docTypes: { type: 'array', items: { type: 'string' } }
        },
        required: ['query']
      }
    }
  }
]

const GRADE_POINTS_US = {
  'A': 4.0, 'A-': 3.7, 'B+': 3.3, 'B': 3.0, 'B-': 2.7,
  'C+': 2.3, 'C': 2.0, 'C-': 1.7, 'D': 1.0, 'F': 0.0
}

// 将绩点映射为字母成绩。
function pointToLetter(pts) {
  if (!Number.isFinite(pts)) return '无法确定'
  if (pts > 4.0) return '超出 4.0 上限'
  const match=Object.entries(GRADE_POINTS_US).reverse().find(([,value])=>value>=pts)
  return match ? match[0]+' ('+match[1].toFixed(1)+')' : '无法确定'

}

// 读取原始账号状态。
async function getRawAccountState(auth) {
  const r = await supabaseRest(
    auth.env,
    `/rest/v1/gpaway_account_state?select=state,revision&user_id=eq.${encodeURIComponent(auth.user.id)}&limit=1`,
    { headers: { apikey: auth.env.publicKey, Authorization: auth.bearer } }
  )
  if (!r.ok) return { state: null, revision: null }
  const [row] = await r.json()
  return { state: row?.state || null, revision: row?.revision ?? null }
}

// 检索课程资料。
function lookupCourseInfo(rawCode) {
  const k = norm(rawCode)
  const row = catalogByCode.get(k) || chinaByCode.get(k)
  if (!row) return null
  const w = row.w || null
  const u = row.u || null
  return {
    code: row.id,
    cn: w?.cn || u?.cn || '',
    en: w?.en || u?.en || '',
    credit: Number.parseFloat(w?.credit ?? u?.credit ?? '') || null,
    prereq: w?.pre || u?.pre || null,
    coreq: w?.co || u?.co || null,
    offeringStatus: (w?.terms?.length || w?.evidence?.length) ? 'historical_record' : 'unconfirmed',
    offeringLabel: (w?.terms?.length || w?.evidence?.length) ? '历史开课（当期未确认）' : '当期开课待确认',
    historicalTerms: w?.terms || u?.terms || []
  }
}

// 按名称查找主修方案。
function getMajorObjByName(nameOrKey) {
  if (!nameOrKey) return null
  if (Object.hasOwn(studyPublic.majors, nameOrKey)) return { key: nameOrKey, ...studyPublic.majors[nameOrKey] }
  const target = norm(nameOrKey)
  for (const [k, m] of Object.entries(studyPublic.majors)) {
    if (norm(m.name).includes(target) || target.includes(norm(m.name.split('（')[0]))) {
      return { key: k, ...m }
    }
  }
  return null
}

// 按名称查找辅修方案。
function getMinorObjByName(name) {
  if (!name) return null
  const target = norm(name)
  const wku = (studyPublic.minors || []).find(m => norm(m.name).includes(target) || target.includes(norm(m.name.replace(/学$/, ''))))
  if (wku) return { campus: 'WKU', ...wku }
  const kean = (keanMinors || []).find(m => norm(m.name).includes(target) || target.includes(norm(m.name.replace(/学$/, ''))))
  if (kean) return { campus: 'Kean', ...kean }
  return null
}

// 计算绩点。
function computeGpaPoints(rows, system = 'US') {
  let qualityPoints = 0
  let gradedCredits = 0
  for (const c of rows || []) {
    const [side, status, , grade, credits, , countsGpa] = c
    if ((system === 'US' ? '美方' : '中方') !== side) continue
    if (status !== 2 || countsGpa === false) continue
    const cr = Number(credits)
    if (!Number.isFinite(cr) || cr <= 0) continue
    if (typeof grade === 'string' && Object.hasOwn(GRADE_POINTS_US, grade.toUpperCase())) {
      qualityPoints += GRADE_POINTS_US[grade.toUpperCase()] * cr
      gradedCredits += cr
    } else if (system === 'China' && grade!=null && String(grade).trim() && Number.isFinite(Number(grade))) {
      const score = Number(grade)
      const pt = score >= 90 ? 4.0 : score >= 85 ? 3.7 : score >= 82 ? 3.3 : score >= 78 ? 3.0 : score >= 75 ? 2.7 : score >= 72 ? 2.3 : score >= 68 ? 2.0 : score >= 64 ? 1.5 : score >= 60 ? 1.0 : 0
      qualityPoints += pt * cr
      gradedCredits += cr
    }
  }
  return { qualityPoints, gradedCredits, gpa: gradedCredits > 0 ? Number((qualityPoints / gradedCredits).toFixed(4)) : null }
}

/**
 * Execute a single deterministic tool call and return { result, card, sources, stepLabel }.
 */
// 执行指定学业工具。
async function executeTool(name, args, { auth, online = false, question = '', emitStep, research }) {
  const safeArgs = args && typeof args === 'object' ? args : {}
  if(!advisor.allowTool(name,question))return {result:{note:'本轮仅回答用户提出的主题，请直接解答。'},card:null,sources:[]}

  if (name === 'get_student_academic_profile') {
    emitStep?.({ stage: 'academic_profile', label: '正在分析个人成绩', status: 'running' })
    const snap = await loadAcademic(auth, question || '学业进度 GPA 成绩')
    const majorObj = getMajorObjByName(snap.academic?.major)
    const courses = (snap.academic?.courses || []).map(c => ({
      side: c[0], status: ['', '在修', '已修', '计划'][c[1]] || '未知', code: c[2],
      grade: c[3], credits: c[4], countsCredits: c[5], countsGpa: c[6], term: c[7]
    }))
    const rawUs = snap.summaries.find(s => s.system === 'US') || null
    const rawCn = snap.summaries.find(s => s.system === 'China') || null
    const pure=advisor.gpaOnly(question)
    const summary=(raw,track,system)=>!raw?null:pure?{track,gpa:raw.gpa,gradedCredits:computeGpaPoints(snap.academic?.courses||[],system).gradedCredits}:
      (({system:_,...rest})=>({track,...rest}))(raw)
    const usSummary=summary(rawUs,'美方','US')
    const cnSummary=summary(rawCn,'中方','China')
    emitStep?.({ stage: 'academic_profile', label: '已读取个人课程', status: 'done' })
    return {
      result: {
        major: majorObj?.name || snap.academic?.major || '未设置',
        currentTerm: snap.academic?.term || '未设置',
        usSummary, cnSummary, termGpas: snap.academic?.terms || {},
        ...(!pure?{retakeChecks:snap.academic?.retake||[],courseCount:courses.length}:{}),
        courses: safeArgs.includeCourses === false ? [] : (pure?courses.filter(c=>c.status==='已修'&&c.countsGpa!==false&&c.grade!=null||c.status==='在修'):courses).slice(0,120)
      },
      card: null,
      sources: []
    }
  }

  if (name === 'query_catalog_and_programs') {
    emitStep?.({ stage: 'catalog', label: '正在查询课程导览、先修条件与培养方案', status: 'running' })
    const matches = []
    for (const code of Array.isArray(safeArgs.courseCodes) ? safeArgs.courseCodes.slice(0, 12) : []) {
      const info = lookupCourseInfo(code)
      if (info) matches.push(info)
    }
    if (safeArgs.keyword) {
      const kw = norm(safeArgs.keyword)
      for (const row of courseData) {
        if (matches.length >= 15) break
        const hay = norm(`${row.id} ${row.w?.cn || ''} ${row.w?.en || ''} ${row.u?.cn || ''} ${row.u?.en || ''}`)
        if (kw.length >= 2 && hay.includes(kw) && !matches.some(m => m.code === row.id)) {
          matches.push(lookupCourseInfo(row.id))
        }
      }
    }
    const major = getMajorObjByName(safeArgs.majorName)
    const minor = getMinorObjByName(safeArgs.minorName)
    emitStep?.({ stage: 'catalog', label: `匹配到 ${matches.length} 门课程${major ? '及培养方案' : ''}`, status: 'done' })
    return {
      result: {
        courses: matches.filter(Boolean),
        major: major ? { name: major.name, terms: major.terms, termCaps: studyPublic.caps } : null,
        minor: minor ? { name: minor.name, campus: minor.campus, groups: minor.groups } : null,
        note: '排课记录仅代表历史开课证据，正式当期开课请以学校教务系统课表为准。'
      },
      card: null,
      sources: [{ type: 'catalog', title: 'GPAway 双校课程导览与培养方案' }]
    }
  }

  if (name === 'calculate_gpa_scenarios') {
    emitStep?.({ stage: 'gpa_calc', label: '正在分析 GPA', status: 'running' })
    const system = safeArgs.system === 'China' ? 'China' : 'US'
    const snap = await loadAcademic(auth, 'GPA 成绩')
    const base = computeGpaPoints(snap.academic?.courses || [], system)
    const explicitTarget=!advisor.gpaOnly(question)||/(?:目标|目標|达到|達到|提高|提升|target|reach)\s*[^。！？\n]{0,16}\d/i.test(question)
    const targetGpa = explicitTarget && safeArgs.targetGpa!=null && Number.isFinite(Number(safeArgs.targetGpa)) && Number(safeArgs.targetGpa)>=0 && Number(safeArgs.targetGpa)<=4 ? Number(safeArgs.targetGpa) : null
    const plannedCredits = Number.isFinite(Number(safeArgs.plannedCredits)) && Number(safeArgs.plannedCredits) > 0
      ? Number(safeArgs.plannedCredits) : 15

    let requiredAvg = null
    let requiredLetter = null
    let achievable = null
    if (targetGpa !== null && targetGpa >= 0 && targetGpa <= 4.0) {
      const neededPts = targetGpa * (base.gradedCredits + plannedCredits) - base.qualityPoints
      requiredAvg = Math.max(0,Math.ceil(neededPts / plannedCredits * 1000 - 1e-9)/1000)
      achievable = requiredAvg <= 4.0
      requiredLetter = achievable ? (requiredAvg <= 0 ? '无需额外最低绩点' : pointToLetter(requiredAvg)) : null
    }

    const comparisons = []
    if (Array.isArray(safeArgs.scenarios)) {
      for (const sc of safeArgs.scenarios.slice(0, 5)) {
        let extraPts = 0
        let extraCr = 0
        for (const c of Array.isArray(sc.courses) ? sc.courses : []) {
          const cr = Number(c.credits)
          const gp = GRADE_POINTS_US[String(c.grade || '').toUpperCase()]
          if (Number.isFinite(cr) && cr > 0 && Number.isFinite(gp)) {
            extraPts += gp * cr
            extraCr += cr
          }
        }
        const totalCr = base.gradedCredits + extraCr
        const nextGpa = totalCr > 0 ? Number(((base.qualityPoints + extraPts) / totalCr).toFixed(3)) : null
        const delta = (nextGpa !== null && base.gpa !== null) ? Number((nextGpa - base.gpa).toFixed(3)) : null
        comparisons.push({
          label: String(sc.label || '方案'),
          extraCredits: extraCr,
          projectedGpa: nextGpa,
          delta
        })
      }
    }

    const card = {
      type: 'gpa_analysis',
      title: `${system === 'US' ? '美方' : '中方'} GPA ${targetGpa!=null?'分析与目标测算':'分析'}`,
      system,
      currentGpa: base.gpa !== null ? Number(base.gpa.toFixed(2)) : null,
      gradedCredits: base.gradedCredits,
      targetGpa,
      plannedCredits,
      plannedCreditsAssumed:!(Number.isFinite(Number(safeArgs.plannedCredits))&&Number(safeArgs.plannedCredits)>0),
      requiredAvg,
      requiredLetter,
      achievable,
      comparisons,
      verified: base.gradedCredits>0
    }
    emitStep?.({ stage: 'gpa_calc', label: 'GPA 分析完成', status: 'done' })
    return { result: card, card, sources: [{ type: 'internal', title: 'GPAway 确定性绩点计算引擎' }] }
  }

  if (name === 'run_graduation_audit') {
    emitStep?.({ stage: 'audit', label: '正在执行毕业资格审核与学分缺口核对', status: 'running' })
    const [snap, rawState] = await Promise.all([
      loadAcademic(auth, '毕业 进度 辅修 缺口'),
      getRawAccountState(auth).catch(() => ({ state: null }))
    ])
    const major = getMajorObjByName(snap.academic?.major)
    const courses = snap.academic?.courses || []
    const passed = new Set(courses.filter(c => c[0] === '美方' && require('./plan-rules').standing({status:c[1],grade:c[3]})==='passed').map(c => norm(c[2])))
    const active = new Set(courses.filter(c => c[0] === '美方' && c[1] === 1).map(c => norm(c[2])))
    const planned = new Set(courses.filter(c => c[0] === '美方' && c[1] === 3).map(c => norm(c[2])))

    const met = []
    const inProgress = []
    const unmet = []

    if (rawState?.state) {
      const db = dashboard(rawState.state)
      const views = db.Core.courseViews(db.data, 'US')
      for (const c of views) {
        const selectedCode = String(c.courseCode || c.code || '').trim()
        const hasConcreteCode = /^[A-Z]{2,8}\s*\d{4}[A-Z]?$/i.test(selectedCode)
        const isElectiveSlot = Boolean(c.geGroup || !hasConcreteCode)
        const cat = hasConcreteCode ? lookupCourseInfo(selectedCode) : null
        const entry = {
          code: hasConcreteCode ? selectedCode : (c.name || c.code || c.id),
          title: c.courseName || c.name || cat?.cn || cat?.en || selectedCode,
          en: cat?.en || '',
          credits: Number(c.credits) || 0,
          term: [c.year, c.semester].filter(Boolean).join(' · ') || null,
          isElectiveSlot,
          prereq: cat?.prereq || null
        }
        if (c.requirementMet || c.earnsCredit) {
          met.push(entry)
        } else if (c.status === 1) {
          inProgress.push(entry)
        } else {
          const isUnselected = isElectiveSlot && !c.courseCode
          unmet.push({
            ...entry,
            planned: c.status === 3,
            selectionStatus: isUnselected ? 'unselected' : 'pending',
            ...(isUnselected ? { note: '尚未在「美方课程 → 注册课程」中选择具体课程' } : {})
          })
        }
      }
    } else if (major?.terms) {
      for (const [term, list] of Object.entries(major.terms)) {
        for (const row of list || []) {
          const code = row[0]
          const title = row[1]
          const credits = Number(row[2]) || 0
          const isSlot = !/^[A-Z]{2,8}\s*\d{4}[A-Z]?$/i.test(String(code || ''))
          if (isSlot) {
            unmet.push({
              code: String(code),
              title: String(title || code),
              credits,
              term,
              isElectiveSlot: true,
              selectionStatus: 'unselected',
              note: '尚未在「美方课程 → 注册课程」中选择具体课程'
            })
            continue
          }
          const k = norm(code)
          const cat = lookupCourseInfo(code)
          const entry = { code, title: title || cat?.cn || cat?.en || code, en: cat?.en || '', credits, term, isElectiveSlot: false, prereq: cat?.prereq || null }
          if (passed.has(k)) met.push(entry)
          else if (active.has(k)) inProgress.push(entry)
          else unmet.push({ ...entry, planned: planned.has(k), selectionStatus: 'pending' })
        }
      }
    }

    const unselectedElectiveCount = unmet.filter(x => x.selectionStatus === 'unselected').length
    const usSummary = snap.summaries.find(s => s.system === 'US') || {}
    const cnSummary = snap.summaries.find(s => s.system === 'China') || {}

    const card = {
      type: 'graduation_audit',
      title: `毕业审核 · ${major?.name || '未设置专业'}`,
      major: major?.name || '未设置专业',
      usSummary,
      cnSummary,
      metCount: met.length,
      inProgressCount: inProgress.length,
      unmetCount: unmet.length,
      unselectedElectiveCount,
      met: met.slice(0, 40),
      inProgress: inProgress.slice(0, 20),
      unmet: unmet.slice(0, 40),
      electiveNote: '通识选修与自由选修槽位可在「美方课程 → 注册课程」中选择具体课程，未选择仅代表尚未选修。',
      disclaimer: '正式毕业以学校审核为准。'
    }
    emitStep?.({ stage: 'audit', label: `毕业审核完成：已满足 ${met.length} 门，待完成 ${unmet.length} 门`, status: 'done' })
    return { result: card, card, sources: [{ type: 'catalog', title: `${major?.name || '培养方案'} 结构化要求` }] }
  }

  if (name === 'analyze_grad_admissions') {
    const inst=brief(safeArgs.institution,130)
    const program=brief(safeArgs.program,150)
    const year=/^20\d{2}(?:\/\d{2,4})?$/.test(safeArgs.year)&&question.includes(String(safeArgs.year).slice(0,4))?String(safeArgs.year).slice(0,4):''
    emitStep?.({stage:'admissions',label:'正在整理申请与准备建议',status:'running'})
    const [snap,found]=await Promise.all([
      loadAcademic(auth,'GPA 成绩 课程').catch(()=>null),
      (research||researchForTurn(auth.env,{question,online,emitStep})).find({
        query:[inst,program,year,question||'申请建议'].filter(Boolean).join(' '),institution:inst,program
      })
    ])
    const best=found.programs[0]
    const studentGpa=snap?.summaries?.find(s=>s.system==='US')?.gpa??null
    const courseStatus=new Map()
    const statusOrder={passed:5,active:4,planned:3,failed:2,unknown:1,empty:0}
    for(const c of snap?.academic?.courses||[]){
      if(c[0]!=='美方')continue
      const key=norm(c[2]),s=require('./plan-rules').standing({status:c[1],grade:c[3]})
      if(!courseStatus.has(key)||statusOrder[s]>statusOrder[courseStatus.get(key)])courseStatus.set(key,s)
    }
    const prep=advisor.wantsCourses(question)||/准备|準備|怎么申请|如何申请|怎么规划|如何规划|how to prepare/i.test(question)
    const academic=prep||/GPA|绩点|績點|学术|學術|门槛|門檻|资格|資格|申请条件|申請條件|入学要求|入學要求|录取要求|錄取要求|能否申请|能不能申请|可以申请|can i apply|eligib/i.test(question)
    const comparesGpa=/GPA|绩点|績點|能否|能不能|可否|qualif|eligib/i.test(question)
    const provided=question.match(/(?:GPA|绩点|績點)\s*(?:为|為|是|=|[:：])?\s*([0-4](?:\.\d{1,2})?)(?![\d.])/i)
    const assumed=provided&&Number(provided[1])<=4?Number(provided[1]):null
    const compared=comparesGpa?(assumed??studentGpa):null
    const hardRequirements=[]
    if(best&&academic){
      const raw=brief(best.academic,300)
      const prereq=brief(best.prerequisites,280)
      const evidenceYear=year || null
      const eq=gpaThreshold(best,evidenceYear)
      if(meaningful(raw)&&!/^该项暂无法确认|尚未核实|未查到|待核实/.test(raw)){
        const threshold=eq?.threshold
        hardRequirements.push({institution:best.school,program:best.name,gpaRaw:raw,
          ...(year?{year:brief(best.intake,80)}:{}),
          ...(threshold!=null?{gpa4Scale:threshold,status:compared==null?null:compared>=threshold?'met':'unmet'}:{status:null})})
      }
      if(prep&&meaningful(prereq)&&prereq!==raw&&!/^未核实|未列|待核实|见学术条件|项目页未/.test(prereq))
        hardRequirements.push({program:best.name,gpaRaw:prereq,status:null})
      if(/\bGRE\b/i.test(question)&&meaningful(best.gre)&&!/^未核实|项目页未核实|未列/.test(best.gre))
        hardRequirements.push({program:best.name,gpaRaw:brief(best.gre,220),status:null})
    }
    const prereqMappings=prep?practicalCourses(best,{status:snap?.academic?.courses?.length?courseStatus:null,lookup:lookupCourseInfo,limit:5,sanitize:brief}):[]
    // Only the preferred exact match feeds the card. Do not append unrelated old
    // structured records or status placeholders from other schools/programs.
    const card=best&&(hardRequirements.length||prereqMappings.length)?{
      type:'grad_admissions',title:[best.school,best.name].filter(Boolean).join(' · '),
      institution:best.school,institutionEn:best.schoolEn,program:best.name,
      ...(year?{year}:{}),studentGpa:comparesGpa?compared:null,gpaHypothetical:assumed!==null&&(studentGpa===null||assumed!==studentGpa),
      hardRequirements,prereqMappings,
      ...(advisor.wantsSources(question)?{officialLinks:officialLinks(best)}:{})
    }:null
    emitStep?.({stage:'admissions',label:'已整理申请与准备建议',status:'done'})
    return {result:{...found.context,
      ...(comparesGpa&&compared!=null?{studentGpa:compared,gpaHypothetical:assumed!==null&&(studentGpa===null||assumed!==studentGpa)}:{}),
      ...(prereqMappings.length?{prereqMappings}:{}),...(hardRequirements.length?{hardRequirements}:{})},
      card,sources:[]}
  }

  if (name === 'generate_study_plan_draft') {
    emitStep?.({ stage: 'plan_draft', label: '正在生成可调整的选课与学业规划草案', status: 'running' })
    const {state}=await getRawAccountState(auth)
    if(!state) return {result:{error:'请先初始化学业档案'},card:null,sources:[]}
    const major=getMajorObjByName(state.major)
    const {calendar,validate,standing,caps}=require('./plan-rules')
    const done=new Set(Object.keys(state.US?.records||{}).filter(id=>standing(state.US.records[id])!=='empty').map(norm))
    const active=new Set(Object.values(state.registrations||{}).flat().map(norm))
    const maxCr = Math.min(Math.max(Number(safeArgs.maxCreditsPerTerm) || 18, 1), 19)

    const candidates = []
    if (Array.isArray(safeArgs.focusCourses) && safeArgs.focusCourses.length) {
      for (const code of safeArgs.focusCourses) {
        const info = lookupCourseInfo(code)
        if (info && !done.has(norm(info.code)) && !active.has(norm(info.code))) candidates.push(info)
      }
    }
    if (major?.terms) {
      for (const [, list] of Object.entries(major.terms)) {
        for (const row of list || []) {
          const code = row[0]
          if (!/^[A-Z]{2,8}\s*\d{4}[A-Z]?$/i.test(String(code || ''))) continue
          if (done.has(norm(code)) || active.has(norm(code))) continue
          if (candidates.some(c => norm(c.code) === norm(code))) continue
          const info = lookupCourseInfo(code) || { code, cn: row[1] || '', en: '', credit: Number(row[2]) || 3, prereq: null, offeringLabel: '待核实当期开课' }
          candidates.push(info)
        }
      }
    }

    const future=calendar.slice(calendar.indexOf(state.currentTerm)+1)
    const requested=future.filter(t=>Array.isArray(safeArgs.targetTerms)&&safeArgs.targetTerms.includes(t))
    const terms=requested.length?requested.slice(0,6):future.filter(t=>/[春秋]/.test(t)).slice(0,4)
    const termBuckets=[], pending=new Map(candidates.map(c=>[c.code,c]))
    const reasons=new Map()
    for(const term of terms){
      const bucket={term,totalCredits:0,courses:[]}
      const limit=Math.min(caps[term.slice(2)],maxCr)
      for(const [id,c] of pending){
        if(bucket.totalCredits+c.credit>limit)continue
        const entry={...c,credits:c.credit}
        const draft=[...termBuckets,{term,courses:[...bucket.courses,entry]}]
        try{
          const result=validate(state,draft,lookupCourseInfo)
          if(result.errors.length){reasons.set(id,result.errors);continue}
          entry.conflict=result.warnings.filter(w=>w.startsWith(id+' ')).join('；')
          bucket.courses.push(entry)
          bucket.totalCredits+=c.credit
          pending.delete(id)
        }catch(e){reasons.set(id,[e.message])}
      }
      if(bucket.courses.length)termBuckets.push(bucket)
    }

    const card = {
      type: 'plan_draft',
      deferred:[...pending.keys()].slice(0,12).map(code=>({code,reasons:reasons.get(code)||['本期容量不足或学期待核实']})),
      title: safeArgs.goal ? `规划草案 · ${safeArgs.goal}` : '分学期选课与学业规划草案',
      major: major?.name || null,
      maxCreditsPerTerm: maxCr,
      terms: termBuckets,
      editable: true,
      confirmed: false,
      note: '未经你的确认，不会修改已有正式计划课程。你可以增删课程后点击「确认保存至计划」。'
    }
    emitStep?.({ stage: 'plan_draft', label: `已生成 ${termBuckets.length} 个学期的草案（等待确认）`, status: 'done' })
    return { result: card, card, sources: [{ type: 'catalog', title: 'GPAway 培养方案与先修校验' }] }
  }

  if (name === 'compare_options') {
    emitStep?.({ stage: 'compare', label: '正在对比多个候选方案', status: 'running' })
    const card = {
      type: 'action_plan',
      title: safeArgs.kind === 'grad_programs' ? '研究生项目对比' : '选课方案对比',
      kind: safeArgs.kind,
      items: Array.isArray(safeArgs.options) ? safeArgs.options.slice(0, 6) : []
    }
    emitStep?.({ stage: 'compare', label: '已完成对比整理', status: 'done' })
    return { result: card, card, sources: [] }
  }

  if (name === 'search_knowledge_and_web') {
    const query=brief(safeArgs.query||question,520)
    const docTypes=Array.isArray(safeArgs.docTypes) ? safeArgs.docTypes.filter(t=>typeof t==='string'&&/^[a-z_]{1,40}$/.test(t)).slice(0,6) : null
    const found=await (research||researchForTurn(auth.env,{question,online,emitStep})).find({query,docTypes})
    return {result:found.context,card:null,sources:[]}
  }

  return { result: { error: `未知工具：${name}` }, card: null, sources: [] }
}

module.exports = {
  TOOL_DEFINITIONS,
  executeTool,
  lookupCourseInfo,
  getRawAccountState, pointToLetter, computeGpaPoints
}
