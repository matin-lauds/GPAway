'use strict'

const planner=require('../../assets/term-planner-store')
const {canonicalCourse}=require('./keanwise-requisites')

// Reconcile two different dashboard totals. A passed non-GPA course adds
// earned hours; a failed graded attempt can produce the opposite difference.
function creditComparison(db,text,L) {
  const system=/中方|中国|中國|\b(?:chinese|china|cn)\b/i.test(text)?'China':'US'
  const side=system==='US'?L('美方','US'):L('中方','Chinese')
  const totals={}
  const {completed,unmatched}=db.snapshot(totals).find(s=>s.system===system)
  const graded=totals[system].gradedCredits
  const lines=[L(`${side}已获 **${completed} 学分**，有 **${graded} 学分**计入 GPA。`,
    `You’ve earned **${completed} ${side} credits**. Your GPA is based on **${graded} graded credits**.`)]
  const seen=new Set(),earnedOnly=[],gradedOnly=[]
  function inspect(c){
    const code=canonicalCourse(c.courseCode||c.code)
    if(!code||c.status!==2||c.unmatched||seen.has(code))return
    seen.add(code)
    const credits=c.countsCredits===false?0:c.countedCredits??c.credits
    if(!Number.isFinite(credits)||credits<=0)return
    const grade=Number.isFinite(c.point)
    if(Boolean(c.earnsCredit)===grade)return
    const label=code+L(`（${credits} 学分）`,` (${credits} credit${credits===1?'':'s'})`)
    if(grade)gradedOnly.push(label)
    else earnedOnly.push(label)
  }
  for(const c of db.Core.courseViews(db.data,system)){
    for(const part of c.gradeParts||[c])inspect(part)
  }
  if(system==='US'){
    const rules=db.Core.parseRules(db.data.US.rules)
    for(const row of db.studyRows()){
      if(row.side!=='美方'||row.status!==2||seen.has(row.code))continue
      const c=db.registrationCourse(row.id)
      if(c)inspect({...c,...db.Core.courseResult(c,rules,c)})
    }
  }
  const list=items=>L(items.join('、'),new Intl.ListFormat('en').format(items))
  if(earnedOnly.length)lines.push(L(`${list(earnedOnly)} 计入已修学分，不计入 GPA。`,
    `${list(earnedOnly)} ${earnedOnly.length===1?'counts':'count'} toward earned credits only.`))
  if(gradedOnly.length)lines.push(L(`${list(gradedOnly)} 已计入 GPA，尚未获得学分。`,
    `Your GPA includes ${list(gradedOnly)}, for which you haven’t earned credit.`))
  if(unmatched)lines.push(L(`还有 ${unmatched} 条成绩或学分待核对。`,`There are ${unmatched} unmatched grade or credit entries.`))
  return lines.join(' ')
}

// Rank actual gaps in the audit. The published order within a subject is a
// planning aid, not evidence that one course is a prerequisite for another.
function priorities(rows,courses,L) {
  const groups=new Map()
  const failed=[]
  for(const row of rows){
    const code=canonicalCourse(row.code)
    const course=courses.get(code)
    if(!code||row.note||row.isElectiveSlot||row.planned||course?.countsCredits===false||/^ESL /.test(code))continue
    if(course?.needsRetake){failed.push(code);continue}
    const subject=code.split(' ')[0]
    if(!groups.has(subject))groups.set(subject,[])
    groups.get(subject).push(code)
  }
  const lines=[]
  const join=items=>L(items.join('、'),new Intl.ListFormat('en').format(items))
  if(failed.length)lines.push(L(`先安排重修 **${join(failed)}**。`,`Prioritize retaking **${join(failed)}**.`))
  const [subject,group]=[...groups].sort((a,b)=>b[1].length-a[1].length)[0]||[]
  if(group?.length>=3)lines.push(L(
    `还有 **${group.length} 门 ${subject} 课程**没排进课表。按培养方案的顺序，接下来优先看 ${join(group.slice(0,2))}。`,
    `You still have **${group.length} ${subject} courses** to schedule. I’d look at ${join(group.slice(0,2))} first.`))
  else if(group)lines.push(L(`接下来优先看还没安排的 ${join([...groups.values()].flat().slice(0,3))}。`,
    `Next, make room for ${join([...groups.values()].flat().slice(0,3))} in your plan.`))
  return lines
}

function progress(card,L,db,term,rows=[]) {
  const {usSummary:us,cnSummary:cn,unmet,inProgress}=card
  const lines=[]
  const major=card.title.split(' · ')[1]
  for(const [label,s] of [[L('美方','US'),us],[L('中方','Chinese'),cn]]){
    if(!Number.isFinite(s?.remaining))continue
    if(s===cn&&!Number.isFinite(s.gpa)&&!s.completed&&!s.inProgress&&!s.unmatched)continue
    const graded=card.gradedCredits?.[s.system]
    const gpa=Number.isFinite(s.gpa)?'**'+s.gpa.toFixed(2)+'**':null
    const weight=gpa&&Number.isFinite(graded)&&graded!==s.completed?L(`（计入绩点的有 ${graded} 学分）`,` across ${graded} graded credits`):''
    const running=s.inProgress?L(`，其中 ${s.inProgress} 学分在修`,` including ${s.inProgress} in progress`):''
    const plan=s===us&&major?major:L('中方课程','your Chinese coursework')
    const intro=gpa?L(`${label}累计 GPA 为 ${gpa}${weight}`,`Your ${label} GPA is ${gpa}${weight}`):
      L(`${label}暂时没有 GPA`,`You don’t have a ${label} GPA yet`)
    lines.push(L(`${intro}，已获 ${s.completed} 学分。${plan}还差 **${s.remaining} 学分**${running}。`,
      `${intro}. You’ve earned ${s.completed} credits and have **${s.remaining}** left for ${plan}${running}.`))
    if(s.unmatched)lines.push(L(`${label}有 ${s.unmatched} 项成绩或学分待核对，以上结果可能变化。`,
      `Check the ${s.unmatched} unmatched grade or credit entries on your ${label} record before relying on these figures.`))
  }
  const list=names=>L(names.join('、'),new Intl.ListFormat('en').format(names))
  const join=rows=>list(rows.map(r=>canonicalCourse(r.code)).filter(Boolean))
  const below=unmet.flatMap(r=>{
    const minimum=r.note?.match(/(?:≥|>=)\s*([A-D][+-]?)/)?.[1]
    return minimum&&canonicalCourse(r.code)?[r.code+' (≥'+minimum+')']:[]
  })
  if(below.length)lines.push(L(`你已拿到学分，但还没满足以下专业最低成绩要求。优先核对 ${list(below)}。`,
    `Start with ${list(below)}. You earned credit, but your record doesn’t yet meet these minimum grades for your major.`))
  if(Number.isFinite(us?.gpa)&&Number.isFinite(us.minimum)&&us.gpa<us.minimum)lines.push(L(
    `美方累计 GPA 还需提高到专业要求的 ${us.minimum.toFixed(2)}。`,`Your major also requires a US GPA of ${us.minimum.toFixed(2)}.`))
  const courses=new Map((db?.Core.courseViews(db.data,'US')||[]).map(c=>[canonicalCourse(c.courseCode||c.code),c]))
  // A saved GPAway section establishes a schedule, while an unassigned
  // planned course alone does not establish enrollment at the university.
  const assigned=new Set()
  const pending=term?rows.filter(r=>r.course?.status===3):
    (db?.studyRows()||[]).filter(r=>r.side==='美方'&&r.status===3)
  for(const r of pending){
    if(planner.scheduledFor(db.data,term?.key||r.term).some(p=>p.sections.some(s=>s.courseCode===r.code)))assigned.add(r.code)
  }
  const active=join(inProgress)
  const enrolled=join(pending.filter(c=>assigned.has(c.code)))
  const planned=join(db?pending.filter(c=>!assigned.has(c.code)):unmet.filter(c=>c.planned))
  const scheduled=[]
  if(active)scheduled.push(L(`你正在修 ${active}。`,`You’re taking ${active}.`))
  const registered=pending.filter(c=>assigned.has(c.code))
  if(term&&enrolled&&registered.every(c=>Number.isFinite(c.credits))){
    const credits=Number(registered.reduce((sum,c)=>sum+c.credits,0).toFixed(2))
    scheduled.push(L(`${term.label}课表里有 **${credits} 学分**，包括 ${enrolled}。这些学分还没计入已修学分。`,
      `Your ${term.label} schedule includes **${credits} credit${credits===1?'':'s'}** across ${enrolled}. Those credits are still pending.`))
  }else if(enrolled)scheduled.push(L(`${enrolled} 已在 GPAway 登记班级，尚未计入已修学分。`,
    `You’ve registered for ${enrolled} in GPAway. Those credits are still pending.`))
  if(planned)scheduled.push(L(`${planned} 已列入计划${db?'，还没选班':''}。`,
    `You’ve planned ${planned}${db?' without choosing sections yet':''}.`))
  if(scheduled.length)lines.push(scheduled.join(L('',' ')))
  lines.push(...priorities(unmet,courses,L))
  const n=card.unselectedElectiveCount
  if(n){
    const {PLACEHOLDER_EN}=require('../../assets/i18n-catalog-en')
    const slots=unmet.filter(c=>c.selectionStatus==='unselected').map(c=>{
      const level=c.code.match(/^自由选修[（(]([\d/]+)级[）)]$/)
      const title=Object.hasOwn(PLACEHOLDER_EN,c.code)?PLACEHOLDER_EN[c.code].replace(/^General Education (.+) Elective$/,'$1'):''
      return L(c.code,level?'a '+level[1]+'-level free elective':title)
    })
    const names=list([...new Set(slots.filter(Boolean))].slice(0,5))
    lines.push(L(`另有 ${n} 门选修课待选${names?'，包括'+names:''}。`,
      `You still need ${n} elective${n===1?'':'s'}${names?' ('+names+')':''}.`))
  }
  return lines.join('\n\n')
}

module.exports={progress,creditComparison}
