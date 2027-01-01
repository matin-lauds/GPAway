'use strict'

const planner=require('../../assets/term-planner-store')
const round=n=>Number(n.toFixed(8))
const show=n=>Number(n.toFixed(2))===n?n.toFixed(2):String(n)
const formatGpa=n=>n.toFixed(2)
const article=letter=>(/^A/.test(letter)?'an ':'a ')+letter
const names=codes=>new Intl.ListFormat('en').format(codes)

// A concrete, achievable example using the student's own scale. Start with
// the lowest sufficient uniform grade and spend any margin on whole courses.
function example(rows,letters,minimum,points,total,L,evidence) {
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
  evidence.example={projectedGpa:Number(projection),grades:[{letter:high.key,courses:top}]}
  if(lower.length)evidence.example.grades.push({letter:low.key,courses:lower})
  if(!lower.length)return L(
    `${top.join('、')} 拿 ${high.key}，累计 GPA 会到 **${projection}**。`,
    `Earning ${article(high.key)} in ${names(top)} would bring your cumulative GPA to **${projection}**.`)
  const group=(grade,courses)=>L(`- **${grade}** · ${courses.join('、')}`,`- **${grade}** in ${names(courses)}`)
  return [L(`例如，下面这组成绩能让累计 GPA 达到 **${projection}**。`,
    `For example, these grades would give you a cumulative GPA of **${projection}**.`),
    group(high.key,top),group(low.key,lower)].join('\n')
}

function threshold(average,letters,max) {
  const uniform=letters.find(l=>l.point+1e-12>=average)
  const achievable=average<=max+1e-12
  const requiredAvg=Math.max(0,Math.min(Math.ceil((average-1e-12)*1000)/1000,
    uniform?.point??Infinity,achievable?max:Infinity))
  return {uniform,achievable,requiredAvg}
}

// Condition the term-specific target on grades that have yet to post. The
// overall average and its card cover all of the still-ungraded credits.
function scenarios(earlier,needed,credits,letters,max,L,label,strict,year,evidence) {
  const hours=round(earlier.reduce((sum,r)=>sum+r.credits,0))
  const prior=earlier.map(r=>r.code)
  const key=earlier[0].term
  const code=earlier.every(r=>r.term===key)&&planner.registeredTermCode(key,year)
  const when=code?L(code.slice(0,4)+' 年'+key.slice(2)+'的 ', ' in '+planner.catalogTermLabel(code).replace(/ Wenzhou$/,'')):''
  const title=L(`${when}${prior.join('、')}（${hours} 学分）还未出分。${label}的 ${credits} 个绩点学分可以这样安排。`,
    `Your ${label} target for ${credits} graded credits depends on the pending grade${prior.length===1?'':'s'} in ${names(prior)} (${hours} credits${when}).`)
  const cases=[]
  evidence.scenarios=[]
  for(const {key,point} of letters.slice().reverse()){
    const average=(needed-hours*point)/credits+(strict?1e-10:0)
    const {achievable,requiredAvg}=threshold(average,letters,max)
    evidence.scenarios.push({earlierGrade:key,gradePoints:point,requiredAvg,achievable})
    if(!achievable){
      cases.push(L(`- 之前拿 ${key}，即使 ${label}拿满绩点也达不到目标。`,
        `- With ${article(key)}${prior.length>1?' in each':''}, even a ${show(max)} term GPA would fall short.`))
      break
    }
    cases.push(L(`- 之前拿 ${key}，${label}平均至少 **${show(requiredAvg)}**。`,
      `- With ${article(key)}${prior.length>1?' in each':''}, aim for **${show(requiredAvg)}** or higher in ${label}.`))
    if(cases.length===3)break
  }
  return [title,...cases].join('\n')
}

module.exports=function targetAdvice({db,term,rows,earlier=[],L,text,target,credits,strict}) {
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
  const upcoming=system==='US'?rows.filter(r=>r.course?.status!==2&&!r.planOnly):[]
  const plans=system==='US'?rows.filter(r=>r.planOnly&&r.graded&&r.code).map(r=>r.code):[]
  const excluded=upcoming.filter(r=>!r.graded).map(r=>r.code).filter(Boolean)
  const pending=upcoming.filter(r=>r.graded&&r.credits!==0)
  const invalid=pending.some(r=>!r.code||!Number.isFinite(r.credits)) || new Set(pending.map(r=>r.code)).size!==pending.length
  const registered=round(pending.reduce((sum,r)=>sum+r.credits,0))
  const forecast=explicit&&(invalid||registered!==credits)
  const termCredits=forecast?credits:registered
  if(!forecast&&(invalid||!termCredits)){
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
  const prior=system==='US'?earlier.filter(r=>r.graded&&!r.planOnly&&r.course?.status!==2&&r.credits!==0):[]
  const distinct=new Set([...prior,...pending].map(r=>r.code))
  // An explicit "what if I take N credits" is a standalone projection
  // against posted results, even when another term is already on file.
  const uncertain=prior.length>0&&(explicit||prior.some(r=>!r.code||!Number.isFinite(r.credits)||r.course?.retakeTerm)||
    distinct.size!==prior.length+pending.length)
  const earlierCredits=uncertain?0:round(prior.reduce((n,r)=>n+r.credits,0))
  const plannedCredits=round(termCredits+earlierCredits)
  const total=round(graded+plannedCredits)
  const needed=target*total-points
  const exact=needed/plannedCredits
  const minimum=Math.max(0,strict?exact+1e-10:exact)
  const {uniform,achievable,requiredAvg}=threshold(minimum,letters,max)
  const card={type:'gpa_analysis',system,title:side+' GPA',currentGpa:summary.gpa,
    gradedCredits:base.gradedCredits,targetGpa:target,plannedCredits,plannedCreditsAssumed:false,requiredAvg,
    requiredLetter:uniform?uniform.key+' ('+uniform.point+')':null,achievable,comparisons:[],verified:base.gradedCredits>0}
  const goal=show(target)
  const evidence={system,term:term.label,currentGpa:summary.gpa,gradedCredits:base.gradedCredits,
    targetGpa:target,strict,highestGradePoint:max,achievable,requiredAvg,targetTermCredits:termCredits,
    targetQualityPoints:round(target*total),startingQualityPoints:round(points),pointsNeeded:Math.max(0,round(needed)),
    earlierCredits,earlierGradesOmitted:uncertain,hypothetical:explicit,uniformGrade:uniform?.key,
    gradedCourses:forecast?[]:[...(earlierCredits?prior:[]),...pending].map(r=>{
      const period=planner.registeredTermCode(r.term,db.data.enrollmentYear)
      return {code:r.code,credits:r.credits,term:period?
        L(period.slice(0,4)+' 年'+r.term.slice(2),planner.catalogTermLabel(period).replace(/ Wenzhou$/,'')):undefined}
    }),
    excludedFromGpa:forecast?[]:excluded,plannedOnly:forecast?[]:plans,replacedAttempts:repeats}
  const lines=[]
  if(!achievable){
    const highest=(points+plannedCredits*max)/total
    const best=highest<target&&Number(highest.toFixed(2))>=target?show(Math.floor(highest*1e5)/1e5):formatGpa(highest)
    evidence.bestPossibleGpa=Number(best)
    lines.push(L(`截至 ${term.label}，剩余 ${plannedCredits} 个绩点学分还不足以${strict?'超过':'达到'} **${goal}**。即使每门都拿到最高绩点 ${show(max)}，累计 GPA 也只能到 **${best}**。`,
      `A cumulative GPA ${strict?'above':'of'} ${goal} is out of reach by the end of ${term.label}. Even with a ${show(max)} average across ${plannedCredits} graded credits, the highest you could reach is **${best}**.`))
    if(target<max){
      const more=Math.ceil((target*total-points-plannedCredits*max)/(max-target)+(strict?1e-10:-1e-10))
      evidence.additionalCreditsAtMax=more
      lines.push(L(`如果之后也都拿满绩点，至少还需要再修 ${more} 个计入绩点的学分。`,
        `At that pace you’d need at least ${more} more graded credits after ${term.label}.`))
    }
  }else if(!requiredAvg){
    lines.push(L(`按截至${term.label}的 ${plannedCredits} 个绩点学分计算，你已经有足够余量保住 **${goal}**。优先确保每门都达到专业最低成绩。`,
      `Your current grades give you enough margin to stay at **${goal}** or higher across ${plannedCredits} graded credits through ${term.label}. Focus on meeting the minimum grade for each course.`))
  }else{
    const start=earlierCredits?L(`截至 ${term.label}，还有 ${plannedCredits} 学分计入绩点`,
      `Across the ${plannedCredits} graded credits still to come through ${term.label}, you’ll need`):
      forecast?L(`如果 ${term.label}修 ${plannedCredits} 个计入绩点的学分`,
      `If you take ${plannedCredits} graded credits in ${term.label}, you’ll need`):
      L(`${term.label}还有 ${plannedCredits} 学分计入绩点`,`Across your ${plannedCredits} graded credits in ${term.label}, you’ll need`)
    lines.push(L(`${start}，加权平均至少要到 **${show(requiredAvg)}**，累计 GPA 才能${strict?'超过':'达到'} **${goal}**。`,
      `${start} a weighted average of **${show(requiredAvg)}** or higher to finish ${strict?'above':'at or above'} **${goal}** overall.`))
    if(earlierCredits&&letters.length)lines.push(scenarios(prior,needed,termCredits,letters,max,L,term.label,strict,db.data.enrollmentYear,evidence))
    const sample=example(forecast?[]:earlierCredits?[...prior,...pending]:pending,letters,minimum,points,total,L,evidence)
    if(sample)lines.push(sample)
  }
  const details=[current]
  if(repeats.length)details.push(L(`重修 ${repeats.join('、')} 会替换原成绩。`,`The new grades for ${repeats.join(', ')} replace the previous attempts.`))
  if(achievable&&requiredAvg>0){
    const amount=round(needed)
    details.push(L(`目标总绩点为 ${round(target*total)}，扣除已有的 ${round(points)}，剩余 ${plannedCredits} 学分需要${strict?'超过':'至少'} ${amount} 个绩点。`,
      `Your target requires ${strict?'more than ':''}${round(target*total)} quality points. With ${round(points)} already earned, you need ${strict?'more than ':'at least '}${amount} over the remaining ${plannedCredits} credits.`))
  }
  if(excluded.length&&!forecast)details.push(L(`${excluded.join('、')} 不计入 GPA。`,`${names(excluded)} ${excluded.length===1?'doesn’t':'don’t'} affect your GPA.`))
  if(plans.length&&!forecast)details.push(L(`${plans.join('、')} 还在计划中，未计入本次试算。`,
    `I left out ${names(plans)} because ${plans.length===1?'it’s':'they’re'} still only planned.`))
  if(uncertain)details.push(explicit?
    L('本次按已出成绩和你指定的学分试算。更早学期还有课程未出分，出分后目标会变化。','This scenario uses your posted grades and the credit load you specified. Grades still pending from earlier terms could change the target.'):
    L('更早学期还有学分或重修待核对，本次仅按已有成绩计算。','This estimate uses posted grades only. Check the pending credits or retakes from earlier terms before relying on it.'))
  lines.push(details.join(L('',' ')))
  return {reply:lines.join('\n\n'),card,evidence}
}
