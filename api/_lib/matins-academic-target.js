'use strict'

const {calendar}=require('./plan-rules')
const round=n=>Number(n.toFixed(8))
const show=n=>Number(n.toFixed(2))===n?n.toFixed(2):String(n)
const formatGpa=n=>n.toFixed(2)
const article=letter=>(/^A/.test(letter)?'an ':'a ')+letter
const names=codes=>new Intl.ListFormat('en').format(codes)

// A concrete, achievable example using the student's own scale. Start with
// the lowest sufficient uniform grade and spend any margin on whole courses.
function example(rows,letters,minimum,points,total,L) {
  const i=letters.findIndex(l=>l.point+1e-12>=minimum)
  if(i<0)return ''
  const high=letters[i],low=letters[i-1]
  if(!rows.length)return L(`每门都拿 ${high.key}（${high.point}）就够。`,
    `Earning ${article(high.key)} (${show(high.point)}) in each class would get you there.`)
  const top=[],lower=[]
  let margin=rows.reduce((sum,r)=>sum+r.credits*(high.point-minimum),0)
  let earned=0
  for(const {code,credits} of [...rows].sort((a,b)=>b.credits-a.credits)){
    const cost=low?(high.point-low.point)*credits:Infinity
    if(margin+1e-10>=cost){
      margin-=cost
      lower.push(code)
      earned+=credits*low.point
    }else{
      top.push(code)
      earned+=credits*high.point
    }
  }
  const projection=formatGpa((points+earned)/total)
  if(!lower.length)return L(
    `${rows.length===1?top[0]+' ':'每门课都'}拿 ${high.key}，累计 GPA 会到 **${projection}**。`,
    `Earning ${article(high.key)} in ${rows.length===1?top[0]:'every class'} would bring your cumulative GPA to **${projection}**.`)
  const group=(grade,courses)=>L(`- **${grade}** · ${courses.join('、')}`,`- **${grade}** in ${names(courses)}`)
  return [L(`例如，下面这组成绩能让累计 GPA 达到 **${projection}**。`,
    `For example, these grades would give you a cumulative GPA of **${projection}**.`),
    group(high.key,top),group(low.key,lower)].join('\n')
}

module.exports=function targetAdvice({db,term,rows,L,text,target,credits,strict}) {
  const system=/中方|中国|中國|\b(?:chinese(?:[- ]side)?|china|cn)\b/i.test(text)?'China':'US'
  const side=system==='US'?L('美方','US'):L('中方','Chinese')
  const totals={}
  const summary=db.snapshot(totals).find(s=>s.system===system)
  const base=totals[system]
  const rules=db.Core.parseRules(db.data[system].rules)
  const scale=rules.filter(r=>Number.isFinite(r.point)&&r.earnsCredit!==false)
  const letters=scale.filter(r=>/^[A-D][+-]?$/.test(r.key)).sort((a,b)=>a.point-b.point)
  const max=Math.max(...scale.map(r=>r.point))
  if(summary.unmatched||!Number.isFinite(max))return {reply:L(
    `请先核对${side}课程的学分和成绩换算规则。有记录无法匹配，直接试算会漏算。`,
    `Check the credits and grading scale on your ${side} record first. Some results can’t be matched, which would skew your target.`)}
  const current=base.gradedCredits?L(`你目前的${side}累计 GPA 是 ${formatGpa(base.gpa)}，已有 ${base.gradedCredits} 学分计入绩点。`,
    `Your current ${side} GPA is ${formatGpa(base.gpa)} over ${base.gradedCredits} graded credits.`):
    L(`${side}档案还没有计入 GPA 的成绩。`,`Your ${side} record has no graded credits yet.`)
  const explicit=credits>0
  // Chinese-side records have no US registration term. They must never
  // inherit a US course load just because both tracks share the same account.
  const upcoming=system==='US'?rows.filter(r=>r.course?.status!==2):[]
  const excluded=upcoming.filter(r=>!r.graded).map(r=>r.code).filter(Boolean)
  const pending=upcoming.filter(r=>r.graded&&r.credits!==0)
  const invalid=pending.some(r=>!r.code||!Number.isFinite(r.credits)) || new Set(pending.map(r=>r.code)).size!==pending.length
  const registered=round(pending.reduce((sum,r)=>sum+r.credits,0))
  const forecast=explicit&&(invalid||registered!==credits)
  const plannedCredits=forecast?credits:registered
  if(!forecast&&(invalid||!plannedCredits)){
    const note=invalid?L('请先核对待定或重复的课程学分。','Check the pending or duplicate course credits first.'):
      L(`我没找到${term.label}尚未出分、可计入${side} GPA 的课程。`,
        `I don’t see any ungraded ${side} courses that count toward GPA for ${term.label}.`)
    return {reply:[current,note,L(`告诉我这学期预计有多少学分计入绩点，我就能算出达到 ${target} 所需的平均成绩。`,
      `How many graded credits do you expect to take that term? I can use that number to calculate the average you need for ${target}.`)].join(' ')}
  }

  // Work from unrounded dashboard totals. A pending retake replaces the
  // earlier attempt's points and credit weight, including a prior zero.
  let points=base.qualityPoints,graded=base.gradedCredits
  const repeats=[]
  for(const row of pending){
    if(row.course?.retakeTerm!==term.key)continue
    const previous=db.registrationCourse(row.id)
    const grade=previous&&db.Core.courseResult(previous,rules,previous)
    if(!previous||forecast||grade.unmatched||!Number.isFinite(previous.credits))return {reply:L(
      `${row.code} 是重修课。请先确认这次重修的学分和要替换的成绩，再试算累计 GPA。`,
      `Confirm the credits and the grade being replaced for your ${row.code} retake before estimating cumulative GPA.`)}
    if(Number.isFinite(grade.point)){
      points-=grade.point*previous.credits
      graded-=previous.credits
      repeats.push(row.code)
    }
  }
  const total=round(graded+plannedCredits)
  const needed=target*total-points
  const exact=needed/plannedCredits
  const minimum=Math.max(0,strict?exact+1e-10:exact)
  const achievable=minimum<=max+1e-12
  const uniform=letters.find(l=>l.point+1e-12>=minimum)
  const requiredAvg=Math.max(0,Math.min(Math.ceil((minimum-1e-12)*1000)/1000,
    uniform?.point??Infinity,achievable?max:Infinity))
  const card={type:'gpa_analysis',system,title:side+' GPA',currentGpa:summary.gpa,
    gradedCredits:base.gradedCredits,targetGpa:target,plannedCredits,plannedCreditsAssumed:false,requiredAvg,
    requiredLetter:uniform?uniform.key+' ('+uniform.point+')':null,achievable,comparisons:[],verified:base.gradedCredits>0}
  const goal=show(target)
  const lines=[]
  if(!achievable){
    const highest=(points+plannedCredits*max)/total
    const best=highest<target&&Number(highest.toFixed(2))>=target?show(Math.floor(highest*1e5)/1e5):formatGpa(highest)
    lines.push(L(`仅靠 ${term.label}的 ${plannedCredits} 个绩点学分，还无法${strict?'超过':'达到'} **${goal}**。即使每门都拿到最高绩点 ${show(max)}，累计 GPA 也只能到 **${best}**。`,
      `A cumulative GPA ${strict?'above':'of'} ${goal} is out of reach for ${term.label} alone. Even with a ${show(max)} average across ${plannedCredits} graded credits, the highest you could reach is **${best}**.`))
    if(target<max){
      const more=Math.ceil((target*total-points-plannedCredits*max)/(max-target)+(strict?1e-10:-1e-10))
      lines.push(L(`如果之后也都拿满绩点，至少还需要再修 ${more} 个计入绩点的学分。`,
        `At that pace you’d need at least ${more} more graded credits after ${term.label}.`))
    }
  }else if(!requiredAvg){
    lines.push(L(`按${term.label}的 ${plannedCredits} 个绩点学分计算，你已经有足够余量保住 **${goal}**。优先确保每门都达到专业最低成绩。`,
      `Your current grades give you enough margin to stay at **${goal}** or higher across ${plannedCredits} graded credits in ${term.label}. Focus on meeting the minimum grade for each course.`))
  }else{
    const start=forecast?L(`如果 ${term.label}修 ${plannedCredits} 个计入绩点的学分`,
      `If you take ${plannedCredits} graded credits in ${term.label}, you’ll need`):
      L(`${term.label}还有 ${plannedCredits} 学分计入绩点`,`Across your ${plannedCredits} graded credits in ${term.label}, you’ll need`)
    lines.push(L(`${start}，加权平均至少要到 **${show(requiredAvg)}**，累计 GPA 才能${strict?'超过':'达到'} **${goal}**。`,
      `${start} a weighted average of **${show(requiredAvg)}** or higher to finish ${strict?'above':'at or above'} **${goal}** overall.`))
    const sample=example(forecast?[]:pending,letters,minimum,points,total,L)
    if(sample)lines.push(sample)
  }
  const details=[current]
  if(repeats.length)details.push(L(`重修 ${repeats.join('、')} 会替换原成绩。`,`The new grades for ${repeats.join(', ')} replace the previous attempts.`))
  if(excluded.length&&!forecast)details.push(L(`${excluded.join('、')} 不计入 GPA。`,`${names(excluded)} ${excluded.length===1?'doesn’t':'don’t'} affect your GPA.`))
  if(system==='US'&&db.studyRows().some(r=>r.side==='美方'&&r.countsGpa&&r.status!==2&&calendar.indexOf(r.term)<calendar.indexOf(term.key)))
    details.push(L('更早学期还有课程未出分，出分后目标会变化。','Grades still pending from earlier terms could change this estimate.'))
  lines.push(details.join(L('',' ')))
  return {reply:lines.join('\n\n'),card}
}
