'use strict'
const { supabaseRest } = require('./supabase')
const { loadAcademic } = require('./academic-state')
const dashboard = require('./dashboard.cjs')
const { researchForTurn, brief } = require('./ai-research')
const advisor=require('./advisor-intent')
const gradeContext=require('./matins-grade-context')
const {practicalCourses,meaningful,officialLinks,gpaThreshold}=require('./graduate-guidance')
const {classify,labels,canonicalCourse}=require('./keanwise-requisites')
const studyPublic = require('./study-public.json')
const courseData = require('../../assets/course-data.json')
const { catalogCreditRange } = require('../../assets/term-planner-store')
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
      name: 'plan_keanwise_schedule',
      description: '查看本人 GPAway 注册课程和课表，或按本轮及上文明确要求从公开班级排课。生成待确认的站内方案，不能写入校方系统。选择 plan 时一次指定一个学期，最多 8 门。保留已有班级，明确要求换班才填 replaceCourses。',
      parameters: {
        type: 'object',
        properties: {
          mode: { type:'string', enum:['view','plan'] },
          term: { type:'string', description:'current 为本学期，next 为下一春季或秋季，或明确学期码，如温州 2027SPW、2027FAW、2027SUW、2027WIW。美国校区去掉 W。' },
          courses: { type:'array', items:{type:'string'}, description:'例如 MATH 1010 或 MATH*1010*W02。空数组表示为已登记但未选班的课程排课。' },
          replaceCourses: { type:'array', items:{type:'string'}, description:'用户明确要求换班的课号。' },
          avoidInstructors: { type:'array', items:{type:'string'}, description:'需要避开的任课教师，保留原名，不翻译。' },
          preferInstructors: { type:'array', items:{type:'string'}, description:'优先考虑的教师姓名。' },
          avoidDays: { type:'array', items:{type:'integer',minimum:0,maximum:6}, description:'空出哪些星期，周日为 0，周一至周六为 1 至 6。' },
          notBefore: { type:'string', description:'最早可上课时间，24 小时 HH:MM。' },
          notAfter: { type:'string', description:'最晚下课时间，24 小时 HH:MM。' }
        },
        required:['mode','term']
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
          termCount: { type:'integer', minimum:1, maximum:8, description:'接下来几个春秋学期。用户只说学期数量时用此项，不要猜学期代码。' },
          targetTerms: { type: 'array', items: { type: 'string' }, description:'指定的未来学期，如 2027SPW、2027FAW。' },
          maxCreditsPerTerm: { type: 'number', description:'每学期学分上限，包含该学期已登记课程。' },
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
          verifyPublic: { type: 'boolean', description:'当公开信息会变化、资料存疑或需要核对官网时设为 true。' },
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
function pointToLetter(pts, letters=GRADE_POINTS_US) {
  if (!Number.isFinite(pts)) return '无法确定'
  if (pts > 4.0) return '超出 4.0 上限'
  const match=Object.entries(letters).sort((a,b)=>a[1]-b[1]).find(([,value])=>value>=pts)
  return match ? match[0]+' ('+(Number.isInteger(match[1]) ? match[1].toFixed(1) : match[1])+')' : '无法确定'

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
  const creditRange = catalogCreditRange(w || u)
  return {
    code: row.id,
    cn: w?.cn || u?.cn || '',
    en: w?.en || u?.en || '',
    credit: !creditRange && Number.isFinite(parseFloat(w?.credit ?? u?.credit)) ? parseFloat(w?.credit ?? u?.credit) : null,
    ...(creditRange ? { creditRange } : {}),
    offeringStatus: (w?.terms?.length || w?.evidence?.length) ? 'historical_record' : 'unconfirmed',
    offeringLabel: (w?.terms?.length || w?.evidence?.length) ? '历史开课（当期未确认）' : '当期开课待确认',
    historicalTerms: w?.terms || u?.terms || []
  }
}

// Never attach the previous catalog's prerequisite text to a current
// lookup. Keep unverified entries distinct from a verified empty list.
async function courseRules(codes) {
  const catalog=require('./keanwise-catalog')
  const keys=[...new Set(codes.map(canonicalCourse).filter(Boolean))]
  const items=keys.length?await catalog.requisitesFor(keys):new Map()
  const facts=code=>{
    const row=items.get(code)
    return row?.scope==='course' && row.courseCode===code && !row.termCode && !row.sectionId ? row : null
  }
  const fields=code=>({...labels(facts(code)),requisiteSource:'KeanWISE'})
  const lookup=code=>{
    const row=lookupCourseInfo(code)
    return row ? {...row,requisites:facts(row.code)} : null
  }
  return {facts,fields,lookup}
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
// Present semester keys only at the boundary with the model. Keep persisted keys unchanged.
function displayTerm(key, cohort, lang) {
  const match=/^([0-3])-([春夏秋冬]季)$/.exec(key)
  if (!match) return key
  const [,index,season]=match
  const first=Number.isInteger(cohort) && cohort>=1900 && cohort<=2200
  const year=first ? cohort+Number(index)+(season==='秋季'?0:1) : null
  if (lang==='en') return ({秋季:'Fall',冬季:'Winter',春季:'Spring',夏季:'Summer'})[season]+' '+(year??('of year '+(+index+1)))
  return year ? year+' 年'+season : '大'+['一','二','三','四'][index]+season
}

function englishPlanWarning(code,warning) {
  const rule=warning.slice(code.length+1)
  if(rule==='先修要求待核实')return code+' · Verify requirements in KeanWISE'
  if(rule.startsWith('须先通过 '))return code+' · Must first pass '+rule.slice('须先通过 '.length).replaceAll(' 或 ',' or ')
  if(rule.startsWith('重修后的先修资格待核实 '))return code+' · Check eligibility after the retake of '+rule.slice('重修后的先修资格待核实 '.length).replaceAll(' 或 ',' or ')
  if(rule.startsWith('KeanWISE · '))return code+' · '+rule
  return warning
}

function englishScheduleWarning(warning) {
  const requirement=/^([A-Z]{2,8} \d{4}[A-Z]?) 请核对先修或同修要求 · (.+)$/s.exec(warning)
  if(requirement){
    const [,code,rule]=requirement
    const check=code+' '+rule
    const label=englishPlanWarning(code,check)
    return label===check ? code+' · Check prerequisites or corequisites · '+rule : label
  }
  return warning.replace(/ 请核对荣誉班资格。$/,' · Check honors section eligibility.')
    .replace(/ 任课教师待定。$/,' · Instructor to be announced.')
    .replace(/ 尚未绑定班级，无法核对上课时间。$/,' · No section selected. Class times cannot be verified.')
    .replace(/ 上课时间待定，无法排除冲突。$/,' · Class times are pending. Conflicts are still possible.')
}

// 明细保留全部修读记录。试算只取概览实际计入的学分与加权和，不将内部统计传给模型。
async function gradeSnapshot(auth, question) {
  const totals = {}
  const snap = await loadAcademic(auth, question, {}, null, supabaseRest, totals)
  const points = system => totals[system] ?? computeGpaPoints(snap.academic?.courses || [], system)
  return { snap, points }
}

// 执行指定学业工具。
async function executeTool(name, args, { auth, question = '', emitStep, research, lang, history=[], browsingTerm, gradeLookup, onAudit }) {
  const safeArgs = args && typeof args === 'object' ? args : {}
  if(!advisor.allowTool(name,question,history))return {result:{note:'本轮仅回答用户提出的主题，请直接解答。'},card:null,sources:[]}
  const local=(zh,en)=>lang==='en'?en:lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(zh):zh
  const step=(stage,status,zh,en)=>emitStep?.({stage,status,label:local(zh,en)})

  if (name === 'get_student_academic_profile') {
    step('academic_profile','running','正在分析个人成绩','Reviewing your grades')
    const checkRetakes=gradeContext.retake.test(question)||gradeLookup?.mode==='retakes'
    const {snap,points} = await gradeSnapshot(auth, checkRetakes?'重修核对':question || '学业进度 GPA 成绩')
    const majorObj = getMajorObjByName(snap.academic?.major)
    const termLabel=key=>displayTerm(key,snap.enrollmentYear,lang)
    const {calendar}=require('./plan-rules')
    // JSON object order does not preserve the order of retake attempts.
    const order=key=>calendar.includes(key)?calendar.indexOf(key):calendar.length
    const courses = [...(snap.academic?.courses || [])].sort((a,b)=>order(a[7])-order(b[7])).map(c => ({
      side: c[0], status: ['', '在修', '已修', '计划'][c[1]] || '未知', code: c[2],
      grade: c[3], credits: c[4], countsCredits: c[5], countsGpa: c[6], term: termLabel(c[7])
    }))
    const rawUs = snap.summaries.find(s => s.system === 'US') || null
    const rawCn = snap.summaries.find(s => s.system === 'China') || null
    const pure=advisor.gpaOnly(question)
    const selected=gradeLookup?.term&&gradeContext.selectTerm(gradeLookup.term,snap.academic?.term,snap.enrollmentYear)
    const selectedTerm=selected?{gradeTerm:termLabel(selected),futureTerm:order(selected)>order(snap.academic?.term)}:{}
    const summary=(raw,track,system)=>!raw?null:pure?{track,gpa:raw.gpa,gradedCredits:points(system).gradedCredits}:
      (({system:_,...rest})=>({track,...rest}))(raw)
    const usSummary=summary(rawUs,'美方','US')
    const cnSummary=summary(rawCn,'中方','China')
    step('academic_profile','done','已读取个人课程','Reviewed your course records')
    return {
      result: {
        major: majorObj?.name || snap.academic?.major || '未设置',
        currentTerm: termLabel(snap.academic?.term) || '未设置',
        usSummary, cnSummary, termGpas: Object.fromEntries(Object.entries(snap.academic?.terms||{}).map(([key,gpa])=>[termLabel(key),gpa])),
        ...(!pure?{retakeChecks:snap.academic?.retake||[],courseCount:courses.length}:{}),
        ...selectedTerm,
        // Keep every attempt here. The model adapter prioritizes requested
        // terms and courses when the full profile exceeds its context budget.
        courses: safeArgs.includeCourses === false ? [] : gradeLookup ? courses :
          (pure?courses.filter(c=>c.status==='已修'&&c.countsGpa!==false&&c.grade!=null||c.status==='在修'):courses)
      },
      card: null,
      sources: []
    }
  }

  if (name === 'query_catalog_and_programs') {
    step('catalog','running','正在查询课程导览、先修条件与培养方案','Checking the course catalog, prerequisites and degree plans')
    const matches = []
    for (const code of Array.isArray(safeArgs.courseCodes) ? safeArgs.courseCodes.slice(0, 12) : []) {
      const info = lookupCourseInfo(code)
      if (info && !matches.some(c=>c.code===info.code)) matches.push(info)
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
    const current=await courseRules(matches.map(c=>c.code))
    const major = getMajorObjByName(safeArgs.majorName)
    const minor = getMinorObjByName(safeArgs.minorName)
    step('catalog','done',`匹配到 ${matches.length} 门课程${major ? '及培养方案' : ''}`,
      `Found ${matches.length} ${matches.length===1?'course':'courses'}${major?' and a degree plan':''}`)
    return {
      result: {
        courses: matches.map(info=>({...info,...current.fields(info.code)})),
        major: major ? { name: major.name, terms: major.terms, termCaps: studyPublic.caps } : null,
        minor: minor ? { name: minor.name, campus: minor.campus, groups: minor.groups } : null,
        note: '先修与同修只看 KeanWISE。以下为通用课程要求，具体班级可以另有规定。none 表示该页未列，unavailable 表示未核实，不能凭记忆补写或断定免修。排课历史不代表本学期开班。'
      },
      card: null,
      sources: [{ type: 'catalog', title: local('KeanWISE 课程要求与 GPAway 培养方案','KeanWISE requirements and GPAway degree plans') }]
    }
  }

  if (name === 'calculate_gpa_scenarios') {
    step('gpa_calc','running','正在分析 GPA','Analyzing your GPA')
    function unavailable(reason, grade) {
      const error = {
        missing_grade: '请提供成绩并核对该体系的绩点规则。',
        invalid_rules: '暂时无法读取学业档案，请核对已保存的课程和绩点规则。',
        ungraded: '这项成绩或课程不计入绩点，无法用于本次试算。',
        retake: '需要唯一且未出分的重修记录，请核对课号及预期成绩。',
        invalid_credits: '请为每门课程或计划提供有效的正数学分。',
        invalid_scenario: '请核对试算方案、成绩和目标绩点。'
      }[reason]
      step('gpa_calc','done','暂无法完成 GPA 试算','GPA projection unavailable')
      const include = grade && /^(?:[A-F][+-]?|NP|I|P|W|\d{1,3}(?:\.\d{1,3})?)$/.test(grade)
      return { result: { error, code:'gpa_unavailable', reason, ...(include ? {grade} : {}) }, card:null, sources:[] }
    }
    const numeric = value => typeof value === 'number' ? value :
      typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : NaN
    const validCredits = value => Number.isFinite(value) && value >= Number.EPSILON && value <= Number.MAX_SAFE_INTEGER
    if (!args || typeof args !== 'object' || Array.isArray(args) ||
        Object.keys(args).some(key => !['system','targetGpa','plannedCredits','scenarios'].includes(key)) ||
        (safeArgs.system !== undefined && !['US','China'].includes(safeArgs.system))) return unavailable('invalid_scenario')
    const system = safeArgs.system === 'China' ? 'China' : 'US'
    const explicitTarget=!advisor.gpaOnly(question)||/(?:目标|目標|达到|達到|提高|提升|target|reach)\s*[^。！？\n]{0,16}\d/i.test(question)
    const target = numeric(safeArgs.targetGpa)
    if (safeArgs.targetGpa !== undefined && !(target >= 0 && target <= 4)) return unavailable('invalid_scenario')
    const targetGpa = explicitTarget && safeArgs.targetGpa !== undefined ? target : null
    const plannedCreditsAssumed = safeArgs.plannedCredits === undefined
    const plannedCredits = plannedCreditsAssumed ? 15 : numeric(safeArgs.plannedCredits)
    if (!validCredits(plannedCredits)) return unavailable('invalid_credits')
    const scenarios = safeArgs.scenarios
    if (scenarios !== undefined && (!Array.isArray(scenarios) || !scenarios.length || scenarios.length > 5)) {
      return unavailable('invalid_scenario')
    }
    if (!scenarios && targetGpa === null && !plannedCreditsAssumed) return unavailable('invalid_scenario')

    let base,completed
    try {
      const {points, snap} = await gradeSnapshot(auth, 'GPA 成绩')
      if ((scenarios || targetGpa !== null) && snap.summaries.some(s => s.system === system && s.unmatched > 0)) {
        return unavailable('missing_grade')
      }
      base = points(system)
      completed=new Set((snap.academic?.courses||[]).filter(c=>c[0]===(system==='US'?'美方':'中方')&&c[1]===2).map(c=>norm(c[2])))
    } catch (error) {
      if (error.invalidAcademicState) return unavailable('invalid_rules')
      throw error
    }
    const spec=require('./matins-facts').singleProjection(question,history)
    if(spec?.retake||gradeContext.retake.test(question)&&(scenarios||targetGpa!=null)){
      // Never let a generated "new course" scenario double-count a retake.
      // Resolve the pending attempt from the student's own words and snapshot.
      if(!spec?.retake||system!==spec.system||targetGpa!==null)return unavailable('retake')
      if(/^(?:NP|P|W|I)$/.test(spec.grade))return unavailable('ungraded',spec.grade)
      const point=base.scenarioPoint?.(spec.grade,spec.code)
      if(point===undefined)return unavailable('missing_grade',spec.grade)
      if(!Number.isFinite(point))return unavailable('ungraded',spec.grade)
      const projectedGpa=base.retakeEstimate?.(spec.code,spec.grade)
      if(!Number.isFinite(projectedGpa))return unavailable('retake')
      step('gpa_calc','done','重修试算完成','Retake projection complete')
      // The standard scenario card labels every change as additional credits.
      return {result:{system,retake:true,code:spec.code,grade:spec.grade,projectedGpa},card:null,sources:[]}
    }
    const comparisons = []
    for (const sc of scenarios || []) {
      if (!Array.isArray(sc?.courses) || !sc.courses.length ||
          (sc.label !== undefined && typeof sc.label !== 'string')) return unavailable('invalid_scenario')
      let extraPts = 0
      let extraCr = 0
      for (const c of sc.courses) {
        if (!c || typeof c !== 'object' || Array.isArray(c) ||
            (c.code !== undefined && typeof c.code !== 'string')) return unavailable('invalid_scenario')
        if(c.code&&completed.has(norm(c.code)))return unavailable('retake')
        const cr = numeric(c.credits)
        if (!validCredits(cr)) return unavailable('invalid_credits')
        if (c.grade == null || c.grade === '') return unavailable('missing_grade')
        if (typeof c.grade !== 'string' && typeof c.grade !== 'number') return unavailable('invalid_scenario')
        const grade = String(c.grade).trim().toUpperCase().replace(/[−–－]/g,'-')
        if (!grade) return unavailable('missing_grade')
        const score = numeric(grade)
        if (grade.length > 32 || score > 100 || (typeof c.grade === 'number' && !Number.isFinite(score))) {
          return unavailable('invalid_scenario')
        }
        const gp = base.scenarioPoint?.(grade,c.code)
        if (gp === undefined && !Number.isFinite(score) && /^(?:[+\-.\d]|NAN$|INFINITY$)/.test(grade)) {
          return unavailable('invalid_scenario')
        }
        if (gp === undefined) return unavailable('missing_grade',grade)
        if (!Number.isFinite(gp)) return unavailable('ungraded',grade)
        extraPts += gp * cr
        extraCr += cr
      }
      if (!validCredits(extraCr)) return unavailable('invalid_credits')
      const totalCr = base.gradedCredits + extraCr
      const nextGpa = Number(((base.qualityPoints + extraPts) / totalCr).toFixed(3))
      const delta = base.gpa !== null ? Number((nextGpa - base.gpa).toFixed(3)) : null
      comparisons.push({ label: sc.label || local('方案','Scenario'), extraCredits:extraCr, projectedGpa:nextGpa, delta })
    }
    if (!Number.isFinite(base.maxPoint)) return unavailable('missing_grade')
    if (!comparisons.length && targetGpa === null && !base.gradedCredits) return unavailable('invalid_scenario')

    let requiredAvg = null
    let requiredLetter = null
    let achievable = null
    if (targetGpa !== null) {
      const neededPts = targetGpa * (base.gradedCredits + plannedCredits) - base.qualityPoints
      const minimum = Math.max(0,neededPts / plannedCredits - 1e-12)
      requiredAvg = Math.ceil(minimum * 1000) / 1000
      if (!Number.isFinite(requiredAvg)) return unavailable('invalid_credits')
      // 账号分值可能超过三位小数。展示时向上取整不能跳过本来能达到目标的等第。
      for (const point of [base.maxPoint,...Object.values(base.letters)]) {
        if (point >= minimum && point < requiredAvg) requiredAvg = point
      }
      achievable = requiredAvg <= base.maxPoint
      requiredLetter = achievable ? (requiredAvg <= 0 ? local('无需额外最低绩点','No minimum GPA needed') : pointToLetter(requiredAvg,base.letters)) : null
      if (requiredLetter==='无法确定') requiredLetter=local('无法确定','Unknown')
    }

    const card = {
      type: 'gpa_analysis',
      title: local(`${system === 'US' ? '美方' : '中方'} GPA ${targetGpa!=null?'分析与目标测算':'分析'}`,
        `${system==='US'?'US':'Chinese-side'} GPA ${targetGpa!=null?'analysis and target':'analysis'}`),
      system,
      currentGpa: base.gpa !== null ? Number(base.gpa.toFixed(2)) : null,
      gradedCredits: base.gradedCredits,
      targetGpa,
      plannedCredits,
      plannedCreditsAssumed,
      requiredAvg,
      requiredLetter,
      achievable,
      comparisons,
      verified: base.gradedCredits>0
    }
    step('gpa_calc','done','GPA 分析完成','GPA analysis complete')
    return { result: card, card, sources: [{ type: 'internal', title: local('GPAway 确定性绩点计算引擎','GPAway GPA calculator') }] }
  }

  if (name === 'run_graduation_audit') {
    step('audit','running','正在核对美方毕业要求与学分缺口','Checking US degree requirements and remaining credits')
    // 学分汇总和逐课门槛必须来自同一份培养计划，避免切专业或云端刷新时混用两个版本。
    const {state} = await getRawAccountState(auth)
    if (!state) {
      step('audit','done','暂未读取到学业档案','No academic record available')
      return {result:{error:'请确认已设置专业并同步学业记录，再核对毕业进度。'},card:null,sources:[]}
    }
    const db = dashboard(state)
    const major = getMajorObjByName(db.data.major)
    // Reuse the authenticated snapshot for the local answer without exposing
    // unrequested records to the model or serializing them in the card.
    onAudit?.(db)
    const totals = {}
    const summaries = db.snapshot(totals)
    const met = []
    const inProgress = []
    const unmet = []
    for (const c of db.Core.courseViews(db.data, 'US')) {
      const selectedCode = String(c.courseCode || c.code || '').trim()
      const hasConcreteCode = /^[A-Z]{2,8}\s*\d{4}[A-Z]?$/i.test(selectedCode)
      const isElectiveSlot = Boolean(c.geGroup || !hasConcreteCode)
      const cat = hasConcreteCode ? lookupCourseInfo(selectedCode) : null
      const entry = {
        code: hasConcreteCode ? selectedCode : (c.courseCodes?.join(' / ') || c.name || c.code || c.id),
        title: c.courseName || c.name || cat?.cn || cat?.en || selectedCode,
        en: cat?.en || '',
        credits: Number(c.credits) || 0,
        term: [c.year, c.semester].filter(Boolean).join(' · ') || null,
        isElectiveSlot
      }
      if (c.requirementMet ?? c.earnsCredit) {
        met.push(entry)
      } else if (c.status === 1) {
        inProgress.push(entry)
      } else {
        const isUnselected = isElectiveSlot && !c.courseCode && !c.courseCodes?.length
        const note = c.earnsCredit && c.requirement ? '已获学分，尚未满足专业要求 ' + c.requirement :
          isUnselected ? '尚未在「美方课程 → 注册课程」中选择具体课程' : ''
        unmet.push({
          ...entry,
          planned: c.status === 3,
          selectionStatus: isUnselected ? 'unselected' : 'pending',
          ...(note ? { note } : {})
        })
      }
    }

    if (/先修|前置|同修|共修|(?:pre|co)[ -]?req/i.test(question)) {
      const rows=unmet.filter(r=>!r.isElectiveSlot && canonicalCourse(r.code))
      const current=await courseRules(rows.map(r=>r.code))
      for (const row of rows) Object.assign(row,current.fields(canonicalCourse(row.code)))
    }
    const unselectedElectiveCount = unmet.filter(x => x.selectionStatus === 'unselected').length
    const usSummary = summaries.find(s => s.system === 'US') || {}
    const cnSummary = summaries.find(s => s.system === 'China') || {}

    // The counts cover US requirements only. Keep both credit summaries and the original major for follow-up questions.
    const majorLabel = lang==='en' ? require('../../assets/i18n-catalog-en').MAJOR_EN[major?.key] || major?.name || 'No major selected'
      : local(major?.name || '未设置专业')
    const card = {
      type: 'graduation_audit',
      title: local('美方毕业审核','US degree audit')+' · '+majorLabel,
      major: major?.name || '未设置专业',
      usSummary,
      cnSummary,
      gradedCredits: { US: totals.US?.gradedCredits, China: totals.China?.gradedCredits },
      metCount: met.length,
      inProgressCount: inProgress.length,
      unmetCount: unmet.length,
      unselectedElectiveCount,
      met, inProgress, unmet,
      electiveNote: '通识选修与自由选修槽位可在「美方课程 → 注册课程」中选择具体课程，未选择仅代表尚未选修。',
      disclaimer: local('正式毕业以学校审核为准。','Formal graduation eligibility is determined by the university.')
    }
    step('audit','done',`美方毕业审核完成：已满足 ${met.length} 门，在修 ${inProgress.length} 门，尚未满足 ${unmet.length} 门`,
      `US degree audit · ${met.length} met, ${inProgress.length} in progress, ${unmet.length} unmet`)
    return { result: card, card, sources: [{ type: 'catalog', title: local(`${major?.name || '培养方案'} 结构化要求`,`Degree requirements · ${majorLabel}`) }] }
  }

  if (name === 'analyze_grad_admissions') {
    const inst=brief(safeArgs.institution,130)
    const program=brief(safeArgs.program,150)
    const year=/^20\d{2}(?:\/\d{2,4})?$/.test(safeArgs.year)&&question.includes(String(safeArgs.year).slice(0,4))?String(safeArgs.year).slice(0,4):''
    step('admissions','running','正在整理申请与准备建议','Preparing application guidance')
    const [snap,found]=await Promise.all([
      loadAcademic(auth,'GPA 成绩 课程').catch(()=>null),
      (research||researchForTurn(auth.env,{question,emitStep})).find({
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
    const prepOptions={status:snap?.academic?.courses?.length?courseStatus:null,limit:5,sanitize:brief}
    const suggestions=prep?practicalCourses(best,prepOptions):[]
    const courses=await courseRules(suggestions.map(row=>row.wkuCode))
    const prereqMappings=suggestions.length?practicalCourses(best,{...prepOptions,lookup:courses.fields}):[]
    // Only the preferred exact match feeds the card. Do not append unrelated old
    // structured records or status placeholders from other schools/programs.
    const card=best&&(hardRequirements.length||prereqMappings.length)?{
      type:'grad_admissions',title:[best.school,best.name].filter(Boolean).join(' · '),
      institution:best.school,institutionEn:best.schoolEn,program:best.name,
      ...(year?{year}:{}),studentGpa:comparesGpa?compared:null,gpaHypothetical:assumed!==null&&(studentGpa===null||assumed!==studentGpa),
      hardRequirements,prereqMappings,
      ...(advisor.wantsSources(question)?{officialLinks:officialLinks(best)}:{})
    }:null
    step('admissions','done','已整理申请与准备建议','Application guidance ready')
    return {result:{...found.context,
      ...(comparesGpa&&compared!=null?{studentGpa:compared,gpaHypothetical:assumed!==null&&(studentGpa===null||assumed!==studentGpa)}:{}),
      ...(prereqMappings.length?{prereqMappings}:{}),...(hardRequirements.length?{hardRequirements}:{})},
      card,sources:[]}
  }

  if (name === 'plan_keanwise_schedule') {
    const stage='schedule'
    const scheduler=require('./matins-schedule')
    step(stage,'running','正在核对 GPAway 登记、班级与时间','Checking GPAway registrations, sections and times')
    try {
      const {state}=await getRawAccountState(auth)
      const constraints=require('./matins-constraints')
      const view=advisor.route(question,history)!=='schedule' || advisor.readOnly(question,history)
      const inputs=constraints.reconcile(view?{mode:'view',term:safeArgs.term}:safeArgs,question,history,browsingTerm)
      const output=await scheduler.plan(state,inputs,lookupCourseInfo)
      if (output.result.term) output.result.term=displayTerm(output.result.term,state.enrollmentYear,lang)
      if (lang==='en' && output.card?.warnings?.length) {
        output.card.warningLabels=Object.fromEntries(output.card.warnings.map(w=>[w,englishScheduleWarning(w)]))
      }
      if (output.card) step(stage,'done','站内排课建议已生成','GPAway schedule suggestion ready')
      else step(stage,'done','已核对站内课表','Checked your GPAway schedule')
      return {...output,sources:[]}
    } catch(e) {
      const error=e instanceof scheduler.ScheduleError ? e.message : '暂时无法核对课表，请稍后再试。'
      step(stage,'done','已保留原有课表','Your schedule is unchanged')
      return {result:{error,status:scheduler.noChange},card:null,sources:[]}
    }
  }

  if (name === 'generate_study_plan_draft') {
    step('plan_draft','running','正在生成可调整的选课与学业规划草案','Drafting a term-by-term study plan')
    const {state}=await getRawAccountState(auth)
    if(!state) {
      step('plan_draft','done','暂未读取到学业档案','No academic record available')
      return {result:{error:'请先初始化学业档案'},card:null,sources:[]}
    }
    const major=getMajorObjByName(state.major)
    const {calendar,validate,standing,caps,creditHours,courseCode}=require('./plan-rules')
    const {mapToGpawayTermKey}=require('../../assets/term-planner-store')
    const key=id=>norm(courseCode(state,id))
    const done=new Set(Object.keys(state.US?.records||{}).filter(id=>standing(state.US.records[id])!=='empty').map(key))
    const active=new Set(Object.values(state.registrations||{}).flat().map(key))
    const request=require('./matins-study').request(question,history)?.args
    const maxCr = Math.min(Math.max(Number(request?.maxCreditsPerTerm??safeArgs.maxCreditsPerTerm) || 18, 1), 19)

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
          const info = lookupCourseInfo(code) || { code, cn: row[1] || '', en: '', credit: Number(row[2]) || 3, offeringLabel: '待核实当期开课' }
          candidates.push(info)
        }
      }
    }

    const future=calendar.includes(state.currentTerm)?calendar.slice(calendar.indexOf(state.currentTerm)+1):[]
    const count=request?.termCount??safeArgs.termCount
    const limitTerms=Number.isInteger(count)&&count>0?Math.min(count,8):null
    const requested=Array.isArray(safeArgs.targetTerms)?safeArgs.targetTerms.map(t=>
      calendar.includes(t)?t:mapToGpawayTermKey(t,t,state.enrollmentYear)):[]
    const terms=requested.length?future.filter(t=>requested.includes(t)).slice(0,limitTerms||8):
      future.filter(t=>/[春秋]/.test(t)).slice(0,limitTerms||4)
    const current=await courseRules(terms.length?candidates.map(c=>c.code):[])
    const termBuckets=[], pending=new Map(candidates.map(c=>[c.code,c]))
    let emptyTerm
    const reasons=new Map()
    const warningLabels=new Map()
    for(const term of terms){
      const existingCredits=[...new Set(state.registrations?.[term]||[])].reduce((sum,id)=>sum+creditHours(state,id,lookupCourseInfo,term),0)
      if(!Number.isFinite(existingCredits))continue
      const bucket={term,existingCredits,totalCredits:0,courses:[]}
      const limit=Math.min(caps[term.slice(2)],maxCr)
      for(const [id,c] of pending){
        // Validate linked co-requisites together. Only include exact course
        // codes already in the candidate pool, never infer an elective.
        const linked=new Set([c])
        for(const course of linked){
          const {concurrent,either}=classify(current.facts(course.code))
          for(const code of [...concurrent,...either]){
            if(pending.has(code))linked.add(pending.get(code))
          }
        }
        const entries=[...linked].map(course=>({...course,...current.fields(course.code),
          credits:creditHours(state,course.code,lookupCourseInfo,term)}))
        const credits=entries.reduce((sum,entry)=>sum+entry.credits,0)
        if(!Number.isFinite(credits)){reasons.set(id,['学分待选定']);continue}
        if(existingCredits+bucket.totalCredits+credits>limit)continue
        const draft=[...termBuckets,{term,courses:[...bucket.courses,...entries]}]
        try{
          const result=validate(state,draft,current.lookup)
          if(result.errors.length){reasons.set(id,result.errors);continue}
          for(const entry of entries){
            const code=entry.code
            const checks=result.warnings.filter(w=>w.startsWith(code+' '))
            entry.conflict=checks.join('；')
            if(lang==='en' && checks.length){
              for(const check of checks)warningLabels.set(check,englishPlanWarning(code,check))
              if(checks.length>1)warningLabels.set(entry.conflict,checks.map(w=>warningLabels.get(w)).join(' · '))
            }
            bucket.courses.push(entry)
            pending.delete(code)
          }
          bucket.totalCredits+=credits
        }catch(e){reasons.set(id,[e.message])}
      }
      if(bucket.courses.length)termBuckets.push(bucket)
      else if(terms.length===1)emptyTerm={existingCredits,limit}
    }

    const card = {
      type: 'plan_draft',
      ...(emptyTerm?{emptyTerm}:{}),
      deferred:[...pending.keys()].slice(0,12).map(code=>({code,reasons:reasons.get(code)||['本期容量不足或学期待核实']})),
      title: safeArgs.goal ? local('规划草案','Study plan draft')+' · '+safeArgs.goal : local('分学期选课与学业规划草案','Term-by-term study plan'),
      major: major?.name || null,
      maxCreditsPerTerm: maxCr,
      terms: termBuckets,
      editable: true,
      confirmed: false,
      note: local('可先移除不需要的课程，再点「确认保存至计划」核对。确认后只更新 GPAway，不会向学校提交选课。',
        'Remove any courses you don’t want, then select “Save to planned courses” to review. Confirming only updates GPAway and does not enroll you at the university.')
    }
    if(termBuckets.length)step('plan_draft','done',`已生成 ${termBuckets.length} 个学期的草案（等待确认）`,
      `Draft for ${termBuckets.length} ${termBuckets.length===1?'term':'terms'} ready for review`)
    else step('plan_draft','done','暂无可加入草案的课程','No courses available for this draft')
    // Presentation labels stay out of both the model result and the terms submitted for review.
    const termLabels=Object.fromEntries(termBuckets.map(({term})=>[term,displayTerm(term,state.enrollmentYear,lang)]))
    return { result: card, card: {...card,receiptVersion:1,termLabels,...(warningLabels.size?{warningLabels:Object.fromEntries(warningLabels)}:{})},
      sources: [{ type: 'catalog', title: local('GPAway 培养方案与 KeanWISE 课程要求','GPAway degree plans and KeanWISE requirements') }] }
  }

  if (name === 'compare_options') {
    step('compare','running','正在对比多个候选方案','Comparing options')
    const card = {
      type: 'action_plan',
      title: safeArgs.kind === 'grad_programs' ? local('研究生项目对比','Graduate program comparison') : local('选课方案对比','Course plan comparison'),
      kind: safeArgs.kind,
      items: Array.isArray(safeArgs.options) ? safeArgs.options.slice(0, 6) : []
    }
    step('compare','done','已完成对比整理','Comparison ready')
    return { result: card, card, sources: [] }
  }

  if (name === 'search_knowledge_and_web') {
    const query=brief(safeArgs.query||question,520)
    const docTypes=Array.isArray(safeArgs.docTypes) ? safeArgs.docTypes.filter(t=>typeof t==='string'&&/^[a-z_]{1,40}$/.test(t)).slice(0,6) : null
    const found=await (research||researchForTurn(auth.env,{question,emitStep})).find({query,docTypes,verifyPublic:safeArgs.verifyPublic===true})
    return {result:found.context,card:null,sources:[]}
  }

  return { result: { error: `未知工具：${name}` }, card: null, sources: [] }
}

module.exports = {
  TOOL_DEFINITIONS,
  executeTool,
  lookupCourseInfo,
  courseRules,
  displayTerm,
  getRawAccountState, pointToLetter, computeGpaPoints
}
