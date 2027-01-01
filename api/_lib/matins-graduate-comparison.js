'use strict'
const {selections,evaluate,rationale}=require('./matins-graduate-roadmap')

const list=(items,L)=>L(items.join('、'),new Intl.ListFormat('en').format(items))
const level=code=>Number(code.split(' ')[1]?.slice(0,4))

// Only price simple, published credit rules. Other options may require an
// adviser, a choice between groups, residency or transfer equivalencies.
function electiveRule(group){
  const rule=/^([A-Z]{2,8}) (\d{4}) 级及以上(?:，其中至少 (\d+) 学分为 (\d{4}) 级及以上)?$/.exec(group.note||'')
  if(!rule||!Array.isArray(group.choices))return null
  return {subject:rule[1],start:+rule[2],upper:+rule[4]||0,minimum:+rule[3]||0,
    credits:group.slots*group.slotCredits,choices:group.choices}
}
function load(plan,m,student){
  if(m.campus!=='WKU'||!/^\d+$/.test(m.units)||m.same)return
  const groups=plan.groups.filter(g=>!g.reference)
  if(groups.some(g=>g.choice))return
  const slots=groups.filter(g=>g.slots)
  const rule=slots.length===1&&electiveRule(slots[0])
  if(slots.length&&!rule)return
  const core=groups.flatMap(g=>g.courses||[])
  if(core.reduce((sum,r)=>sum+r[2],0)+(rule?rule.credits:0)!==+m.units)return
  const fixed=new Set(core.map(([code])=>code))
  const seen=new Set()
  const candidates=[]
  function include(code,credits,elective){
    if(seen.has(code)||!Number.isFinite(credits)||credits<=0)return
    const row=student.courses.get(code)
    if(!row&&student.degreeCourses.get(code)!==credits)return
    if(row&&(row.credits!==credits||row.status==='review'||
      row.status==='passed'&&(!row.eligible(m.minimum)||plan.letterGrade&&row.grade==='P')))return
    const stage=!row?'degree':row.status==='passed'?'passed':'pending'
    candidates.push({code,credits,stage,elective,grade:row?.grade})
    seen.add(code)
  }
  for(const [code,,credits] of core)include(code,credits,false)
  if(rule)for(const {code,credits} of rule.choices){
    if(!fixed.has(code)&&code.startsWith(rule.subject+' ')&&level(code)>=rule.start)include(code,credits,true)
  }
  // Match earned work first, then the current schedule, then unstarted
  // degree requirements. Keep the upper-level minimum free in every case.
  let left=+m.units,lower=rule?rule.credits-rule.minimum:0,elective=rule?rule.credits:0
  const counted=[]
  const remaining={}
  for(const stage of ['passed','pending','degree']){
    for(const c of candidates.filter(c=>c.stage===stage)){
      if(c.elective){
        const low=level(c.code)<rule.upper
        if(c.credits>elective||low&&c.credits>lower)continue
        elective-=c.credits
        if(low)lower-=c.credits
      }
      left-=c.credits
      counted.push(c)
    }
    remaining[stage]=left
  }
  // An eligible elective is not evidence that the registrar applied it.
  // Reserve its seat in the conservative plan until the overlap is confirmed.
  const fixedCredits=stage=>counted.filter(c=>!c.elective&&c.stage===stage).reduce((n,c)=>n+c.credits,0)
  const afterCore=+m.units-fixedCredits('passed')
  return {core,rule,counted,remaining,afterCore,afterPlannedCore:afterCore-fixedCredits('pending')}
}
function describe(m,prep,L){
  const start='**'+m.name+'** ('+m.campus+')'
  const rows=[L(start+' 共 '+m.units+' 学分。',start+' requires '+m.units+' credits.')]
  if(!m.load){
    if(m.same)rows.push(L('与你的主修重合，先确认能否申报。','Confirm that you can declare a minor in your major field.'))
    else if(m.earned)rows.push(L('扣除已修必修课，约剩 '+m.left+' 学分。','About '+m.left+' credits remain after your completed core courses.'))
    if(m.potential.length)rows.push(L('可核对 '+list(m.potential,L)+' 能否抵扣。','Check whether '+list(m.potential,L)+' can count toward it.'))
    return rows.join(L('',' '))
  }
  const {core,rule,counted,remaining}=m.load
  const coreText=core.map(([code,,credits])=>code+' ('+credits+')')
  if(core.length)rows.push(L('必修 '+list(coreText,L)+'。','The core is '+list(coreText,L)+'.'))
  if(rule){
    const from=rule.subject+' '+rule.start
    const higher=rule.minimum?L('，其中至少 '+rule.minimum+' 学分为 '+rule.upper+' 级及以上',
      ', including at least '+rule.minimum+' at the '+rule.upper+' level or above'):''
    rows.push(L('另选 '+rule.credits+' 学分的 '+from+' 级及以上课程'+higher+'。',
      'Add '+rule.credits+' elective credits in '+rule.subject+' at the '+rule.start+' level or above'+higher+'.'))
    const relevant=m.next.filter(c=>!c.fixed&&c.score>=3&&c.title&&level(c.code)>=Math.max(rule.start,rule.upper))
    const example=relevant.find(c=>prep.next.some(p=>p.wkuCode===c.code))||relevant[0]
    if(example)rows.push(L('结合目标项目，可考虑 '+example.code+' '+example.title+'。',
      'One elective that fits your goal is '+example.code+' '+example.title+'.'))
  }
  if(m.minimum)rows.push(L('每门课至少 '+m.minimum+'。','Each course needs at least a '+m.minimum+'.'))
  if(m.below.length)rows.push(L('暂未计入 '+list(m.below,L)+'。','I excluded '+list(m.below,L)+' because the recorded results do not qualify.'))
  const codes=stage=>list(counted.filter(c=>c.stage===stage).map(c=>c.code),L)
  const pending=codes('pending'),degree=codes('degree')
  const earned=counted.filter(c=>c.stage==='passed'&&!c.elective)
  const matched=list(earned.map(c=>c.code+(c.grade?' ('+c.grade+')':'')),L)
  const electives=counted.filter(c=>c.elective&&c.stage!=='degree')
  const choices=list(electives.map(c=>c.code),L)
  if(earned.length){
    const credits=earned.reduce((sum,c)=>sum+c.credits,0)
    rows.push(L('已修的 '+matched+' 可满足 '+credits+' 个必修学分。','You’ve completed '+matched+', covering '+credits+' core credits.'))
  }
  if(choices){
    const credits=electives.reduce((sum,c)=>sum+c.credits,0)
    rows.push(L('若 '+choices+' 可计入选修课，能抵 '+credits+' 学分。',choices+' could cover '+credits+' elective credits.'))
  }
  if(pending){
    const now=choices?'':L('尚需 '+remaining.passed+' 学分。','You have '+remaining.passed+' credits left. ')
    const condition=choices?L('计入这些选修学分并按计划修完 ','Counting that overlap and completing '):L('按计划修完 ','Completing ')
    rows.push(now+condition+pending+L(' 后，还需额外修 **'+remaining.pending+' 学分**。',
      ' as planned would leave **'+remaining.pending+' additional credits**.'))
  }else rows.push(L((choices?'计入这部分选修学分后，':'')+'预计需额外修 **'+remaining.pending+' 学分**。',
    (choices?'With that overlap, plan':'Plan')+' for **'+remaining.pending+' additional credits**.'))
  if(degree)rows.push(L('主修要求的 '+degree+' 若同时计入辅修，额外学分可降至 '+remaining.degree+'。',
    'Using '+degree+' from your degree plan for the minor could bring that down to '+remaining.degree+' additional credits.'))
  return rows.join(L('',' '))
}
function compare({question,student,programLabel,prep,lookup,lang,L,evidence}){
  const selected=selections(question,student).slice(0,3).map(plan=>{
    const m=evaluate(plan,student,prep,lookup,lang)
    m.load=load(plan,m,student)
    return m
  })
  if(selected.length<2)return
  if(evidence)evidence.minors=selected.map(m=>({
    name:m.name,credits:m.units,minimum:m.minimum,core:m.load?.core.map(([code,,credits])=>({code,credits})),
    electives:m.load?.rule?{credits:m.load.rule.credits,subject:m.load.rule.subject,level:m.load.rule.start,
      upperLevel:m.load.rule.upper,upperLevelCredits:m.load.rule.minimum}:undefined,
    earned:m.earned,remaining:m.left,afterPlan:m.load?.afterPlannedCore,afterOverlap:m.load?.remaining.degree,
    possibleOverlap:m.load?.counted.map(({code,credits,stage,elective})=>({code,credits,stage,elective}))
  }))
  const cost=m=>m.load?.afterPlannedCore??m.left
  const [choice,other]=selected.filter(m=>!m.same).sort((a,b)=>b.score-a.score||cost(a)-cost(b))
  const parts=[]
  if(choice&&(!other||choice.score!==other.score||cost(choice)!==cost(other))){
    const goal=programLabel&&prep.focus.size?L('以'+programLabel+'为目标，',' for '+programLabel):''
    const reason=other&&choice.score===other.score?L('按现有修课计划，这个方案需要的额外学分更少。',
      'It needs fewer additional credits given the courses already in your plan.'):rationale(choice,other,student,L)
    parts.push(L(goal+'我建议辅修 **'+choice.name+'**。','I’d choose **'+choice.name+'**'+goal+'. ')+reason)
  }
  parts.push(...selected.map(m=>describe(m,prep,L)))
  if(choice?.load&&other?.load){
    const d=cost(choice)-cost(other)
    if(d>0)parts.push(L('如果剩余学期排课紧张，按现有课表估算，选'+other.name+'可少修约 '+d+' 学分。',
      'If space is tight, '+other.name+' could save you about '+d+' credits under your current plan.'))
  }
  return parts.join('\n\n')
}
module.exports={compare,load}
