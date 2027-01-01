'use strict'

// No user credentials, chat text or instructor preferences leave this module for
// the university. The only upstream operation is the existing guest catalog.
const planner = require('../../assets/term-planner-store')
const catalog = require('./keanwise-catalog')
const {calendar, courseCode, creditHours, constraints, priorCourses} = require('./plan-rules')
const {isDeepStrictEqual} = require('node:util')
const MAX_COURSES = 8
const MAX_REQUISITE_ROUNDS = 3
const MAX_NODES = 12000
const noChange = '没有修改 GPAway 课表。'

class ScheduleError extends Error {}
function check(ok, message) {
  if (!ok) throw new ScheduleError(message)
}

function currentKey(state) {
  const current = state.currentTerm
  return Number.isInteger(current) ? Math.floor(current / 2) + (current % 2 ? '-春季' : '-秋季') : current
}
function resolveTerm(state, input) {
  const current = currentKey(state)
  const start = calendar.indexOf(current)
  check(Number.isInteger(state.enrollmentYear), '当前档案没有入学年份，暂时无法匹配学期。')
  check(start >= 0, '请先在「设置 → 学期设置」选择当前学期。')
  const name = String(input || 'current').trim()
  const term = name === 'next' ? calendar.slice(start+1).find(key => /秋季|春季/.test(key))
    : name === 'current' ? current : name
  const code = calendar.includes(term) ? planner.registeredTermCode(term,state.enrollmentYear) : planner.canonicalTerm(term)
  const key = planner.resolveTermKey(state,code)
  check(key && calendar.includes(key), '学期不在当前档案的四年范围内，请指定年份、学期和校区。')
  return { code, key, past:calendar.indexOf(key)<start }
}

function list(value, limit) {
  if (value == null) return []
  check(Array.isArray(value) && value.length <= limit, '请减少筛选条件并核对格式。')
  return [...new Set(value)]
}
function parseCourse(raw) {
  const match = typeof raw==='string' && raw.toUpperCase().trim().match(/^([A-Z]{2,10})[ *-]*(\d{3,4}[A-Z]?)(?:[ *-]+([A-Z0-9-]{1,12}))?$/)
  check(match,'请使用具体课号，例如 MATH 1010 或 MATH*1010*W02。')
  return {code:match[1]+' '+match[2],section:match[3]||''}
}
function instructorWords(value) {
  return String(value).normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'')
    .replace(/\b(?:dr|mr|ms|mrs|prof|professor)\b|老师|老師|教授/gu,' ')
    .replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu,'$1')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}
function instructorMatches(value, name) {
  const words = instructorWords(value)
  const sought = instructorWords(name)
  return sought.length>0 && sought.every(part => words.some(w => w===part ||
    (/^\p{Script=Han}+$/u.test(part) && w.includes(part)) || (part.length===1 && w.startsWith(part))))
}
function unknownFaculty(section) {
  return !section?.faculty?.length || section.faculty.some(n=>!instructorWords(n).length ||
    /\b(?:tba|tbd|staff|unassigned|unknown|to be (?:announced|determined|assigned))\b|待定|未定|未公布|待安排/i.test(n))
}
// The full teaching team must match, including co-instructors. The fuzzy
// surname / initial matching used for preferences would be too permissive.
function teachingTeam(section) {
  return [...new Set(section.faculty.map(n=>instructorWords(n).sort().join(' ')))].sort()
}
function names(value) {
  return list(value,10).map(name => {
    check(typeof name==='string' && name.length<=80 && instructorWords(name).length,'请核对教师姓名。')
    return name.trim()
  })
}
function minutes(value, fallback) {
  if (value == null || value==='') return fallback
  const match = typeof value==='string' && value.match(/^([01]?\d|2[0-3]):([0-5]\d)$/)
  check(match,'请用 24 小时制指定上课时间。')
  return Number(match[1])*60+Number(match[2])
}
function preferences(args,global=true) {
  const days = list(args.avoidDays,7)
  const onlyDays=list(args.onlyDays,7)
  const meetingDays=list(args.meetingDays,7)
  const start = minutes(args.notBefore,0)
  const end = minutes(args.notAfter,1440)
  check([...days,...onlyDays,...meetingDays].every(d=>Number.isInteger(d) && d>=0 && d<=6) && days.length<7 && start<end &&
    meetingDays.every(d=>!days.includes(d)&&(!onlyDays.length||onlyDays.includes(d))) &&
    (!onlyDays.length||onlyDays.some(d=>!days.includes(d))),'请核对可上课的日期和时间范围。')
  const blockedTimes=list(args.blockedTimes,28).map(window=>{
    const {day,start,end}=window||{}
    check([day,start,end].every(Number.isInteger) && day>=0 && day<=6 && start>=0 && start<end && end<=1440,'请核对需要避开的上课时段。')
    return {day,start,end}
  })
  const prefs={blockedTimes,avoidInstructors:names(args.avoidInstructors),preferInstructors:names(args.preferInstructors),
    requiredInstructors:names(args.requiredInstructors),avoidDays:days,onlyDays,start,end}
  if(args.sameInstructor===true)prefs.sameInstructor=true
  if(args.differentInstructor===true)prefs.differentInstructor=true
  if(meetingDays.length)prefs.meetingDays=meetingDays
  if(global&&args.scheduleAround)prefs.scheduleAround=list(args.scheduleAround,MAX_COURSES).map(c=>parseCourse(c).code)
  if(global&&args.courseRules){
    const entries=Object.entries(args.courseRules)
    check(entries.length<=MAX_COURSES,'请减少按课程指定的条件。')
    prefs.courseRules=Object.fromEntries(entries.map(([code,rules])=>[parseCourse(code).code,preferences(rules,false)]))
  }
  return prefs
}

function registered(state,key,lookup) {
  const rows = state.registrations?.[key] || []
  check(Array.isArray(rows) && rows.every(id=>typeof id==='string'),'请先核对注册课程。')
  return planner.registrationIds(state,key).map(id => ({id, code:courseCode(state,id), credits:creditHours(state,id,lookup,key)}))
}

function existing(state,term) {
  // Include other summer sessions that share the same academic slot.
  return Object.values(state.termPlans || {}).filter(b => b && planner.resolveTermKey(state,b.termCode)===term.key)
    .flatMap(b => planner.getActivePlan(state,b.termCode)?.sections||[]).map(s=>planner.sanitizeSection(s)).filter(Boolean)
}
// Mirror the calendar grid: a weekday outside the meeting's effective
// date range produces no event. An unassigned instructor is fine.
function meetingStatus(section){
  const visible=section.meetings.filter(m=>{
    const dated=planner.withDates(m,section)
    return planner.meetingsOverlap(dated,dated)
  })
  if(!visible.length)return 'time'
  if(visible.length<section.meetings.length)return 'partial'
  return planner.scheduleGaps(section).dates?'dates':'scheduled'
}
// A registration key can span multiple campuses and summer sessions.
// Never combine a section from one calendar with another calendar's status.
function courseStatus(state,code,requested,options={}){
  const keyFilter=requested&&resolveTerm(state,requested).key
  const exact=!options.flexible&&planner.canonicalTerm(requested)
  const matches=(key,term)=>key&&(!keyFilter||keyFilter===key)&&(!exact||term===exact)&&
    (!options.campus||term.endsWith('W')===(options.campus==='W'))&&
    (!options.session||term.slice(4,6)===options.session)
  const result=[]
  if(!code){
    if(!options.title||!Array.isArray(state.kwPendingCourses))return result
    for(const item of state.kwPendingCourses){
      const row=planner.pendingCourse(item)
      if(!row||row.title.normalize('NFKC').toLowerCase()!==options.title)continue
      const term=row.termCode,key=planner.resolveTermKey(state,term)
      if(matches(key,term))result.push({term,key,status:'missingCode'})
    }
    return result
  }
  for(const key of calendar){
    if(keyFilter&&keyFilter!==key)continue
    const sections=existing(state,{key}).filter(s=>s.courseCode===code)
    for(const s of sections){
      const term=planner.canonicalTerm(s.termCode)
      if(!matches(key,term))continue
      const section=s.sectionNumber
      const status=options.section&&section!==options.section?'different':meetingStatus(s)
      result.push({term,key,section,status})
    }
    if(sections.length)continue
    for(const id of planner.registrationIds(state,key)){
      if(typeof id!=='string'||courseCode(state,id)!==code)continue
      const record=state.US?.records?.[id]
      const hint=record?.syncTerm===key&&planner.pluginScheduleHint(record.scheduleLookup)
      const linked=hint?.courseCode===code&&hint.termCode&&planner.resolveTermKey(state,hint.termCode)===key
      const term=linked?hint.termCode:planner.registeredTermCode(key,state.enrollmentYear)
      if(matches(key,term))result.push({term,key,status:linked?'choose':'unassigned'})
    }
  }
  return options.section&&result.some(r=>r.section===options.section)?result.filter(r=>r.section===options.section):result
}
function summary(section) {
  return {code:section.courseCode, sectionId:section.sectionId, name:section.sectionName,
    title:section.title, credits:section.creditsPending || planner.creditRange(section) ? null : section.credits, faculty:section.faculty,
    meetings:section.meetings.map(m => {
      const {days,startMin,endMin,room,startDate,endDate,isTbd} = planner.withDates(m,section)
      const hhmm=value=>Number.isInteger(value)?String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0'):''
      return {days,startMin,endMin,room,startDate:startDate||'',endDate:endDate||'',isTbd,
        time:isTbd||!hhmm(startMin)||!hhmm(endMin)?'待定':hhmm(startMin)+'–'+hhmm(endMin),
        weekdays:(days||[]).map(day=>'日一二三四五六'[day]).map(day=>'周'+day)}
    })}
}
function conflicts(a,b) {
  return planner.findSectionConflicts(a,b).length>0
}
function prefers(section, prefs) {
  const local=prefs.courseRules?.[section.courseCode]?.preferInstructors
  const names=local?.length?local:prefs.preferInstructors
  return section.faculty.some(n=>names.some(p=>instructorMatches(n,p)))
}
function blocked(section,prefs,occupied,explicit,previous) {
  // Remaining seats matter when switching, not for a class already held.
  if (section!==previous && !(section.available>0)) return '无余位或余位未知'
  if (planner.creditRange(section)) return '学分可选，请在 KeanWISE 课程页确认本次学分'
  if (section!==previous && section.isHonors && !explicit) return '荣誉班需明确指定班号'
  if (!section.meetings.length || section.meetings.some(m=>m.isTbd)) return '上课时间待定'
  const meetings=section.meetings.map(m=>{
    const dates=planner.withDates(m,section)
    if(!dates.startDate||!dates.endDate)return m
    // A short lab can include nominal weekdays outside the effective dates.
    return {...m,days:planner.meetingsOverlap(dates,dates)?.days||[]}
  }).filter(m=>m.days.length)
  if(!meetings.length)return '上课日期待核实'
  for(const rule of [prefs,prefs.courseRules?.[section.courseCode]].filter(Boolean)){
    const required=rule.requiredInstructors
    if((rule.avoidInstructors.length||required?.length||rule.sameInstructor)&&unknownFaculty(section))return '任课教师待定'
    if(rule.sameInstructor&&!isDeepStrictEqual(teachingTeam(previous),teachingTeam(section)))return '与原任课教师不一致'
    if(section.faculty.some(n=>rule.avoidInstructors.some(p=>instructorMatches(n,p))))return '已排除的教师'
    if(required?.length&&!section.faculty.some(n=>required.some(p=>instructorMatches(n,p))))return '不是指定的教师'
    if(rule.meetingDays?.some(day=>!meetings.some(m=>m.days.includes(day))))return '不符合时间要求'
    const days=[...new Set(meetings.flatMap(m=>m.days))]
    const requested=rule.onlyDays?.length?rule.onlyDays:rule.meetingDays
    if(requested?.some(d=>days.includes(d))){
      const extra=days.filter(d=>rule.avoidDays.includes(d)||rule.onlyDays?.length&&!rule.onlyDays.includes(d))
      if(extra.length)return '另有上课日：'+extra.map(d=>'日一二三四五六'[d]).join('')
    }
    if(meetings.some(m=>m.startMin<rule.start||m.endMin>rule.end||
      m.days.some(d=>rule.avoidDays.includes(d)||rule.onlyDays?.length&&!rule.onlyDays.includes(d))))return '不符合时间要求'
    if(rule.blockedTimes?.some(t=>meetings.some(m=>m.days.includes(t.day)&&m.startMin<t.end&&m.endMin>t.start)))return '不符合时间要求'
  }
  if (occupied.some(s=>conflicts(s,section))) return '与已有班级冲突'
  return ''
}

// Fail closed on a partial/error cache. Use two bounded workers so overlapping
// requests can share the same catalog cache without flooding the guest site.
async function candidates(term, courses, search) {
  const subjects = [...new Set(courses.map(c=>c.code.split(' ')[0]))]
  const byCode = new Map(courses.map(c=>[c.code,[]]))
  async function worker() {
    while (subjects.length) {
      const subject = subjects.shift()
      const response = await search({term:term.code,subject,page:1,pageSize:50})
      check(response && !response.stale && response.totalPages<=1 && Array.isArray(response.sections),
        '当前目录不完整或已过期，请稍后再试。')
      for (const row of response.sections) {
        const section = planner.sanitizeSection(row)
        if (!section || planner.canonicalTerm(section.termCode)!==term.code || section.subject!==subject) continue
        if (row.credits == null || !Number.isFinite(Number(row.credits)) || Number(row.credits)!==section.credits) continue
        if (/\bcancell?ed\b/i.test(row.availabilityStatus)) section.cancelled=true
        if (section.cancelled || /\b(?:closed|waitlisted)\b/i.test(row.availabilityStatus)) section.available=0
        byCode.get(section.courseCode)?.push(section)
      }
    }
  }
  const results = await Promise.allSettled([worker(),worker()])
  check(results.every(r=>r.status==='fulfilled'),'当前课程目录暂不可用或数据不完整，请稍后再试。')
  return byCode
}

// Compare actual gaps between consecutive meetings on the same day. A lab
// that runs for just two weeks must not fill a gap for the entire semester.
// Split at changes to the weekly pattern instead of expanding date ranges.
function gapMeasure(sections){
  const week=(date,day)=>(Date.parse(date)/86400000+4-day)/7 // 1970-01-01 was a Thursday
  let first=Infinity,last=-Infinity
  const meetings=new Map()
  for(const s of new Set(sections)){
    const slots=[]
    for(const raw of s.meetings){
      const m=planner.withDates(raw,s)
      if(m.isTbd)continue
      for(const day of m.days){
        const from=m.startDate?Math.ceil(week(m.startDate,day)):-Infinity
        const to=m.endDate?Math.floor(week(m.endDate,day)):Infinity
        if(from>to)continue
        if(Number.isFinite(from))first=Math.min(first,from)
        if(Number.isFinite(to))last=Math.max(last,to)
        slots.push({day,from,to,start:m.startMin,end:m.endMin})
      }
    }
    meetings.set(s,slots)
  }
  if(!Number.isFinite(first))first=Number.isFinite(last)?last:0
  if(first>last)last=first // undated or partially dated weekly timetable
  return selected=>{
    const days=Array.from({length:7},()=>[])
    for(const s of selected)for(const m of meetings.get(s))days[m.day].push(m)
    let total=0
    for(const day of days){
      if(day.length<2)continue
      day.sort((a,b)=>a.start-b.start)
      const edges=new Set([first,last+1])
      for(const m of day){
        if(m.from>first&&m.from<=last)edges.add(m.from)
        if(m.to>=first&&m.to<last)edges.add(m.to+1)
      }
      const weeks=[...edges].sort((a,b)=>a-b)
      for(let i=0;i<weeks.length-1;i++){
        const w=weeks[i]
        let end=0
        for(const m of day){
          if(w<m.from||w>m.to)continue
          if(end&&m.start>end)total+=(m.start-end)*(weeks[i+1]-w)
          end=Math.max(end,m.end)
        }
      }
    }
    return total/(last-first+1)
  }
}

// Most constrained courses first. A normal section request can stop when
// every possible instructor preference has been met. Explicit optimization
// also compares gaps and then favors the fewest changes at equal quality.
function choose(groups,prefs,objective) {
  const ordered = [...groups].sort((a,b)=>a.length-b.length)
  const scores = new Map(ordered.flat().map(s=>[s,Number(prefers(s,prefs))]))
  const changed=s=>objective&&!objective.original.has(s)?1:0
  for (const group of ordered) group.sort((a,b)=>scores.get(b)-scores.get(a) ||
    changed(a)-changed(b) || b.available-a.available || a.sectionNumber.localeCompare(b.sectionNumber))
  const upper = Array(ordered.length+1).fill(0)
  for(let i=ordered.length-1;i>=0;i--) upper[i]=upper[i+1]+scores.get(ordered[i][0])
  const chosen = []
  let best = null, bestScore = -1, bestGap=Infinity, bestChanges=Infinity, nodes = 0
  function visit(index,score,changes) {
    if (score+upper[index]<bestScore || nodes>=MAX_NODES) return
    if (score+upper[index]===bestScore&&(!objective||!bestGap&&changes>=bestChanges))return
    if (index===ordered.length) {
      const gap=objective?.measure(chosen)??0
      if(score===bestScore&&(gap>bestGap||gap===bestGap&&changes>=bestChanges))return
      bestScore=score
      bestGap=gap
      bestChanges=changes
      best=new Map(chosen.map(s=>[s.courseCode,s]))
      return
    }
    for (const section of ordered[index]) {
      const possible=score+scores.get(section)+upper[index+1]
      if (++nodes>MAX_NODES || possible<bestScore || possible===bestScore&&!objective) break
      if (chosen.some(s=>s.sectionId===section.sectionId || conflicts(s,section))) continue
      chosen.push(section)
      visit(index+1,score+scores.get(section),changes+changed(section))
      chosen.pop()
    }
  }
  visit(0,0,0)
  if(objective&&nodes>=MAX_NODES)objective.limited=true
  check(best, nodes>=MAX_NODES ? '可选组合过多，请指定部分班号再排。' : '这些班级在给定条件下互相冲突。请调整时段或课程。')
  return groups.map(group=>best.get(group[0].courseCode))
}

// Only check sections the solver would actually use. An explicit section or
// receipt is pinned. A different section may override a course requirement,
// but it must be verified before replacing an ineligible first choice.
async function eligibleChoice(groups,courses,prefs,term,resolve,assess,objective) {
  const checks=new Map(),issues=[]
  const label=s=>s.courseCode+' '+(s.sectionNumber||s.sectionId)
  const pinned=courses.map(c=>Boolean(c.section||c.sectionId))
  for(let round=0;round<MAX_REQUISITE_ROUNDS;round++){
    let chosen
    try { chosen=choose(groups,prefs,objective) }
    catch(e){
      if(!round||!(e instanceof ScheduleError))throw e
      break
    }
    const pending=chosen.filter(s=>!checks.has(s)&&!objective?.original.has(s))
    if(checks.size+pending.length>MAX_COURSES)break
    const facts=await Promise.all(pending.map(async ({courseCode:course,sectionId,sectionNumber})=>{
      try { return await resolve?.({course,term:term.code,sectionId,sectionNumber}) }
      catch { return null }
    }))
    pending.forEach((s,i)=>checks.set(s,assess(s,facts[i])))
    const rejected=new Set()
    for(const section of chosen){
      if(objective?.original.has(section))continue
      const {blocking,review}=checks.get(section)
      if(!blocking.length&&!(round&&pending.includes(section)&&review.length))continue
      rejected.add(section)
      issues.push(label(section)+' '+(blocking.join('、')||'先修或同修资格待核实'))
    }
    if(!rejected.size)return {chosen,checks}
    if(chosen.some((s,i)=>pinned[i]&&rejected.has(s)))break
    groups=groups.map((g,i)=>pinned[i]?[chosen[i]]:g.filter(s=>!rejected.has(s)))
    if(groups.some(g=>!g.length))break
  }
  throw new ScheduleError(issues.join('；')+'。本次仅尝试核对 '+[...checks.keys()].map(label).join('、')+'，请在 KeanWISE 核对班级要求。')
}

function planChecks(state,term,rows,sections,chosen,lookup,checks) {
  const errors = [], warnings = []
  const known = new Map([...sections,...chosen].map(s=>[s.courseCode,s]))
  for (const [id,r] of Object.entries(state.US?.records||{})) {
    const code = courseCode(state,id)
    if (chosen.some(s=>s.courseCode===code) && (r?.grade || r?.letterGrade || r?.score ||
        r?.retakes?.length || r?.status===2 || r?.unlinkedGrade || r?.detachedTerms?.length)) errors.push(code+' 已有成绩或重修记录，请在注册课程中核对。')
  }
  for (const key of Object.keys(state.registrations||{})) {
    if (key===term.key) continue
    for (const id of planner.registrationIds(state,key)) {
      const code=courseCode(state,id)
      if (chosen.some(s=>s.courseCode===code)) errors.push(code+' 已在其他学期登记，请在注册课程中核对。')
    }
  }
  for (const section of chosen) {
    const code = section.courseCode
    const {review} = checks.get(section)
    warnings.push(...review.map(m=>code+' 请核对先修或同修要求 · '+m))
    if (section.isHonors) warnings.push(code+' 请核对荣誉班资格。')
    if (!section.faculty.length) warnings.push(code+' 任课教师待定。')
    const row=rows.find(r=>r.code===code)
    const hours=state.US?.records?.[row?.id || code]?.courseCredits
    if (Number.isFinite(hours) && hours!==section.credits) {
      errors.push(code+' 的登记学分和班级学分不一致，请先核对。')
    }
  }
  for (const row of rows) {
    if (!Number.isFinite(row.credits) && !known.has(row.code)) errors.push(row.code+' 的登记学分待核对。')
    if (!known.has(row.code)) warnings.push(row.code+' 尚未绑定班级，无法核对上课时间。')
  }
  for (const sec of sections) if (!sec.meetings.length || sec.meetings.some(m=>m.isTbd)) {
    warnings.push(sec.sectionName+' 上课时间待定，无法排除冲突。')
  }
  // 换班时，审批上限以拟加入的班级为准，不能沿用旧班或静态目录的学分。
  const projected=rows.filter(row=>!chosen.some(s=>s.courseCode===row.code))
  for (const section of chosen) {
    const code=section.courseCode
    const id=rows.find(r=>r.code===code)?.id || code
    projected.push({id,code,credits:creditHours(state,id,lookup,term.key,section.credits)})
  }
  const load=planner.termWorkload(state,term.key,projected,[...sections,...chosen])
  if (load.pending?.length) errors.push(load.pending.join('、')+' 的登记学分待核对。')
  if (load.needsApproval) errors.push('共 '+load.credits+' 学分，超过 '+load.cap+' 学分上限，需要 Advisor 批准。')
  check(!errors.length,[...new Set(errors)].join(' '))
  return {warnings:[...new Set(warnings)], totalCredits:load.credits}
}

function courseByTitle(title,active,term,lookup){
  const key=value=>{
    const clean=String(value||'').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
    return /\p{Script=Han}/u.test(clean)?require('../../assets/i18n-zh-hant').toTraditional(clean):clean
  }
  const requested=key(title)
  const matches=active.filter(section=>{
    if(!requested||planner.canonicalTerm(section.termCode)!==term.code)return false
    const details=lookup(section.courseCode)
    return [section.title,details?.cn,details?.en].some(value=>key(value)===requested)
  })
  check(matches.length===1,'无法唯一匹配原班，请提供课程编号。')
  return matches[0].courseCode
}

function targets(args,rows,active,term) {
  const requested = list(args.courses,MAX_COURSES).map(parseCourse)
  const replacing = new Set(list(args.replaceCourses,MAX_COURSES).map(c=>parseCourse(c).code))
  for (const code of replacing) if (!requested.some(r=>r.code===code)) requested.push({code,section:''})
  if (!requested.length && !args.onlyExplicitCourses) {
    const omit=new Set(list(args.omitCourses,MAX_COURSES).map(c=>parseCourse(c).code))
    for (const row of rows) {
      if (!omit.has(row.code)&&!active.some(s=>s.courseCode===row.code))requested.push(parseCourse(row.code))
    }
  }
  check(requested.length, '本学期没有待排班的登记。请提供课号或指定要换班的课程。')
  check(requested.length<=MAX_COURSES && new Set(requested.map(c=>c.code)).size===requested.length,
    '请为每门课指定一个班级要求，每次最多排 8 门。')
  const pending = [], preserved = []
  for (const item of requested) {
    const existing = active.filter(s=>s.courseCode===item.code)
    if (replacing.has(item.code)) {
      // A named course may have no section yet. Preview an initial choice
      // only when there is no concrete original section to preserve.
      if(!existing.length&&!args.previousSections?.[item.code]&&
        (rows.some(r=>r.code===item.code)||args.courses?.some(c=>parseCourse(c).code===item.code))){
        pending.push(item)
        continue
      }
      check(existing.length===1 && planner.canonicalTerm(existing[0].termCode)===term.code,
        item.code+' 没有同一学期下唯一可替换的班级，请在日历中核对。')
      const from=args.previousSections?.[item.code]
      check(!from||existing[0].sectionNumber===from,item.code+' 原班号与当前登记不一致，请在日历中核对。')
      item.previous = existing[0]
    } else if (existing.length) {
      preserved.push(...existing.map(s=>s.sectionName))
      continue
    }
    pending.push(item)
  }
  check(pending.length,'指定课程已经排好，已有班级均已保留。若要调整，请明确指定要换班的课号。')
  return {pending,preserved}
}

// One GPAway academic slot can contain several KeanWISE sessions or campuses.
// A whole-plan request must never move a course across that boundary.
function enrolledTerm(state,term,active,row){
  const original=active.find(s=>s.courseCode===row.code)
  const record=state.US?.records?.[row.id]
  const hint=record?.syncTerm===term.key&&record.scheduleLookup
  const code=planner.canonicalTerm(original?.termCode||hint?.termCode)
  check(!code||planner.resolveTermKey(state,code)===term.key,'课程登记与日历不一致，请先核对班级。')
  return code
}
function optimizationTargets(state,term,rows,active){
  const pending=[],roster=[]
  check(new Set(rows.map(r=>r.code)).size===rows.length&&
    new Set(active.map(s=>s.courseCode)).size===active.length&&
    active.every(s=>rows.some(r=>r.code===s.courseCode)),'课程登记与日历不一致，请先核对班级。')
  for(const row of rows){
    const previous=active.find(s=>s.courseCode===row.code)
    const campus=enrolledTerm(state,term,active,row)
    check(Number.isFinite(row.credits),row.code+' 的登记学分待核对。')
    roster.push([row.code,row.credits,campus,previous?.sectionId||''])
    if(campus&&campus!==term.code)continue
    // ESL hours do not count toward the load. Preserve their nominal hours
    // separately from the effective zero maintained by plan-rules.
    const hours=/^ESL \d/.test(row.code)?previous?.credits:row.credits
    const selected=state.US?.records?.[row.id]?.courseCredits??planner.scheduledCredits(state,row.code,term.key)
    pending.push({...parseCourse(row.code),previous,hours,selected})
  }
  check(pending.length,'这个学期和校区没有已登记课程。')
  check(pending.length<=MAX_COURSES,'每次最多排 8 门，请指定需要换班的课程。')
  return {pending,preserved:[],roster}
}
function fixedCredits(section,course){
  if(!Object.hasOwn(course,'hours'))return section
  if(section.creditsPending)return null
  const range=planner.creditRange(section)
  if(!range)return course.hours==null||course.hours===section.credits?section:null
  // Never turn an unselected range into its minimum or a catalog default.
  const credits=course.selected
  if(!Number.isFinite(credits)||credits<range.min||credits>range.max)return null
  const copy={...section,credits}
  delete copy.maxCredits
  return copy
}

async function solve(state,term,rows,active,courses,prefs,lookup,search,resolve,optimize=false) {
  check(!term.past, '不能给已过的学期排课。')
  for(const c of courses){
    if(prefs.courseRules?.[c.code]?.sameInstructor)check(!unknownFaculty(c.previous),
      c.code+' 没有合适班级（原任课教师待定）。')
  }
  const occupied = active.filter(s=>!courses.some(c=>c.previous===s))
  for(const code of prefs.scheduleAround||[]){
    const ref=occupied.filter(s=>s.courseCode===code)
    check(ref.length&&ref.every(s=>s.meetings.length&&s.meetings.every(m=>!m.isTbd)),code+' 的上课时间不完整，无法核对冲突。')
  }
  const available = await candidates(term,courses,search)
  const errors=[]
  const groups = courses.map(c=>{
    const reasons = new Set()
    const options=[]
    const sections=available.get(c.code)
    const retain=optimize&&c.previous&&!sections.some(s=>s.cancelled&&planner.sameSection(c.previous,s))
    for(const raw of retain?[c.previous,...sections]:sections){
      if (c.sectionId && c.sectionId!==raw.sectionId) continue
      if (c.section && c.section!==raw.sectionNumber) continue
      if (raw!==c.previous && c.previous && planner.sameSection(c.previous,raw)) continue
      const s=fixedCredits(raw,c)
      if(!s){reasons.add('学分与登记不一致');continue}
      const reason=blocked(s,prefs,occupied,c.section || c.sectionId,c.previous)
      if (reason) reasons.add(reason)
      else options.push(s)
    }
    if (!options.length) errors.push(c.code+' 没有合适班级（'+([...reasons].join('、')||'未找到匹配的班级')+'）。')
    return options
  })
  check(!errors.length, errors.join(' '))
  // Injected catalogs stay offline unless supplied with their own resolver.
  if(resolve===undefined&&search===catalog.searchCatalog)resolve=catalog.getRequisites
  const {passed,earlier,disputed}=priorCourses(state,term.key)
  const same=new Set([...rows.map(r=>r.code),...occupied.map(s=>s.courseCode),...courses.map(c=>c.code)])
  const originals=courses.map(c=>c.previous).filter(Boolean)
  const objective=optimize?{original:new Set(originals),measure:gapMeasure([...groups.flat(),...originals])}:null
  const {chosen:solution,checks}=await eligibleChoice(groups,courses,prefs,term,resolve,
    (s,facts)=>constraints(s.courseCode,passed,earlier,same,facts,s,disputed),objective)
  const retained=solution.filter(s=>objective?.original.has(s))
  const chosen=solution.filter(s=>!objective?.original.has(s))
  occupied.push(...retained)
  const result=planChecks(state,term,rows,occupied,chosen,lookup,checks)
  const choices=chosen.map(s=>{
    const previous=courses.find(c=>c.code===s.courseCode).previous
    return {...summary(s),previous:previous?summary(previous):null}
  })
  if(objective){
    const complete=originals.length===courses.length&&originals.every(s=>!planner.scheduleGaps(s).time)
    const starts=solution.flatMap(s=>s.meetings.filter(m=>{
      const dates=planner.withDates(m,s)
      return planner.meetingsOverlap(dates,dates)
    }).map(m=>m.startMin))
    result.optimization={before:complete?Math.round(objective.measure(originals)):null,
      after:Math.round(objective.measure(solution)),earliest:Math.min(...starts),limited:Boolean(objective.limited)}
    result.retained=retained.map(s=>s.sectionName)
  }
  return {chosen,choices,...result}
}

// For "Summer II" without a year and no summer tab, only a unique recorded
// session can supply the year. Never substitute the current fall or spring.
function recordedSession(state,session,campus){
  const codes=new Set()
  for(const key of calendar.filter(k=>k.endsWith('夏季'))){
    const ids=planner.registrationIds(state,key)
    if(!ids.length)continue
    const active=existing(state,{key})
    for(const id of ids){
      const code=enrolledTerm(state,{key},active,{id,code:courseCode(state,id)})
      if(code.slice(4,6)===session&&(!campus||code.endsWith('W')===(campus==='W')))codes.add(code)
    }
  }
  check(codes.size===1,'请指定暑期班的年份和校区。')
  return [...codes][0]
}

async function plan(state,args,lookup,search=catalog.searchCatalog,resolve) {
  check(state, '请先建立 GPAway 学业档案。')
  const requested=args.requestedSession?recordedSession(state,args.requestedSession,args.requestedCampus):args.term
  const term = resolveTerm(state,requested)
  if(args.requestedCampus==='US')term.code=term.code.slice(0,6)
  const rows = registered(state,term.key,lookup)
  const active = existing(state,term)
  if(args.mode==='plan'&&args.optimize&&args.inferCampus){
    const session=term.code.slice(4,6)
    const enrolled=new Set(rows.map(row=>enrolledTerm(state,term,active,row))
      .filter(code=>code&&(!/^S[12]$/.test(session)||code.slice(4,6)===session)))
    if(enrolled.size===1)term.code=[...enrolled][0]
  }
  if (args.mode==='view') {
    // The open calendar limits visible classes and conflicts. Registration
    // caps still apply to the complete academic term across all calendars.
    const visible=args.calendarOnly?active.filter(s=>planner.canonicalTerm(s.termCode)===term.code):active
    const pendingRows=rows.filter(row=>!active.some(s=>s.courseCode===row.code))
    const unassigned=pendingRows.filter(row=>{
      if(!args.calendarOnly)return true
      const assigned=enrolledTerm(state,term,active,row)
      return !assigned||assigned===term.code
    }).map(row=>row.code)
    const info={termCode:term.code,term:term.key,existing:visible.map(summary),unassigned}
    if(visible.length!==active.length||unassigned.length!==pendingRows.length){
      info.calendarScope={label:planner.catalogTermLabel(term.code),sectionCount:visible.length,
        workload:'All campuses and sessions in this academic term'}
    }
    const conflicts=planner.analyzePlan(visible).conflicts
    const {credits,cap,needsApproval,pending}=planner.termWorkload(state,term.key,rows,active)
    return {result:{...info,conflictCount:conflicts.length,scope:'GPAway',
      workload:{credits,cap,needsApproval,markedApproved:credits>cap&&!needsApproval,...(pending ? {pending} : {})}},card:null}
  }
  check(args.mode==='plan','请指定查看课表或生成排课建议。')
  if(Object.hasOwn(args,'replacementTitle')){
    const {title,from,to}=args.replacementTitle||{}
    const code=courseByTitle(title,active,term,lookup)
    args={...args,courses:[to?code+' '+to:code],replaceCourses:[code],previousSections:{[code]:from}}
  }
  const prefs=preferences(args)
  const {pending,preserved,roster}=args.optimize?optimizationTargets(state,term,rows,active):targets(args,rows,active,term)
  if(prefs.sameInstructor||prefs.differentInstructor){
    // An added course has no instructor to keep. Carry this rule only on
    // the named replacements so a partial confirmation is rechecked too.
    const changes=new Set((args.replaceCourses||[]).map(c=>parseCourse(c).code))
    const rules=(prefs.courseRules||={})
    for(const {code} of pending){
      if(changes.size&&!changes.has(code))continue
      rules[code]||=preferences({},false)
      if(prefs.sameInstructor)rules[code].sameInstructor=true
      if(prefs.differentInstructor)rules[code].differentInstructor=true
    }
    delete prefs.sameInstructor
    delete prefs.differentInstructor
  }
  for(const {code,previous} of pending){
    const rule=prefs.courseRules?.[code]
    if(!rule?.differentInstructor)continue
    check(!unknownFaculty(previous),code+' 没有合适班级（原任课教师待定）。')
    rule.avoidInstructors=[...new Set([...rule.avoidInstructors,...previous.faculty])]
    delete rule.differentInstructor
  }
  const {chosen,choices,warnings,totalCredits,optimization,retained}=await solve(state,term,rows,active,pending,prefs,lookup,search,resolve,args.optimize)
  const termLabel=optimization?planner.catalogTermLabel(term.code):planner.termBucket(state,term.code)?.termLabel || chosen[0]?.termLabel || term.code
  const details={termCode:term.code,termLabel,prefs,choices,totalCredits,warnings}
  if(optimization){
    check(totalCredits===planner.termWorkload(state,term.key,rows,active).credits,'登记学分已经变化，请重新排课。')
    preserved.push(...retained)
    if(!choices.length)return {card:null,result:{...details,preserved,optimization,scope:'GPAway',status:noChange}}
  }
  const card={type:'schedule_draft',...details,...(roster?{roster}:{}),confirmed:false}
  return {card,result:{...card,preserved,...(optimization?{optimization}:{}),scope:'GPAway',status:'待学生确认。尚未写入，不涉及学校选课。'}}
}

// Re-read a server-generated message, never take section facts or faculty
// constraints from the browser. Only a subset of the offered IDs can be saved.
async function review(state,card,ids,lookup,search=catalog.searchCatalog,resolve) {
  check(card?.type==='schedule_draft' && card.confirmed===false,'该方案已经处理或不可用，请重新排课。')
  check(Array.isArray(ids) && ids.length && ids.length<=MAX_COURSES && new Set(ids).size===ids.length,
    '请保留至少一个班级。')
  const selected = card.choices.filter(c=>ids.includes(c.sectionId))
  check(selected.length===ids.length,'只能选择已预览的班级。')
  const term=resolveTerm(state,card.termCode)
  const active=existing(state,term)
  const rows=registered(state,term.key,lookup)
  const locked=card.roster&&optimizationTargets(state,term,rows,active)
  if(locked)check(isDeepStrictEqual(locked.roster,card.roster),'原有课表已经变化，请重新排课。')
  const courses=selected.map(c=>{
    const matched=active.filter(s=>s.courseCode===c.code)
    check(c.previous ? matched.length===1 && isDeepStrictEqual(c.previous,summary(matched[0])) : matched.length===0,
      '原有课表已经变化，请重新排课。')
    const original=locked?.pending.find(course=>course.code===c.code)
    check(!locked||original,'原有课表已经变化，请重新排课。')
    return {...original,code:c.code,sectionId:c.sectionId,previous:matched[0]}
  })
  const {chosen,choices,totalCredits,warnings}=await solve(state,term,rows,active,courses,card.prefs,lookup,search,resolve)
  check(isDeepStrictEqual(selected,choices),'班级、教师或时间已经变化，请重新排课。')
  if(locked)check(totalCredits===card.totalCredits,'登记学分已经变化，请重新排课。')
  const next=structuredClone(state)
  let bucket
  const metadata={}
  for (const [i,s] of chosen.entries()) {
    const saved=planner.registerSection(next,s,{mode:courses[i].previous?'replace':'keep'})
    bucket=next.termPlans[saved.termCode]
    if (next.kwCourseMeta?.[s.courseCode]) metadata[s.courseCode]=next.kwCourseMeta[s.courseCode]
  }
  // Persist the full term index. Detached attempts still own their grades and retake history.
  const change={key:term.key,registrations:next.registrations[term.key],bucket,metadata,
    card:{...card,choices,totalCredits,warnings}}
  return {change,warnings,totalCredits}
}

module.exports={plan,review,courseStatus,instructorMatches,ScheduleError,noChange}
