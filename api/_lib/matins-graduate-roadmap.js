'use strict'
const {normalize}=require('./matins-features')
const {clean,topicsFor}=require('./graduate-index')
const {topics}=require('./matins-graduate-profile')

// Split the comparison from the application target. A minor's subject should
// never become the name of the master's program in an earlier turn.
function minorClause(value){
  const part=value.split(/[?!.。！？]/).find(s=>/辅修|輔修|\bminors?\b/i.test(s))||value
  const names=part.replace(/^.*?(?:\bwhich minors?\b.*?[,：:—]|\bfor me[, ]+)(?=\s*[a-z])/i,'')
    .split(/比[较較]|[对對]比|\bminors?\s+in\b|(?:我(?:应该|應該|该|該|想)?|选择|選擇)[辅輔]修/i).at(-1)
  return names.split(/\b(?:to (?:better )?prepare|for|starting|from|in order to)\b|为(?:了|申请)|為(?:了|申請)|以便|从20|從20|[，,]更/i)[0]
}
function selections(question,student){
  const text=clean(normalize(minorClause(question))).replace(/英文/g,'英语').replace(/电脑科学/g,'计算机科学')
  // Broad subject matches are useful for program searches. They must not
  // turn a longer minor name into a different minor (e.g. information
  // management into management). Use the catalog titles and abbreviations.
  const wanted=(text.match(/\b[a-z]{2,5}\b/g)||[]).flatMap(topicsFor)
  const plans=[...student.minorPlans,...require('../../assets/kean-minors.json')]
  const matched=[]
  for(const plan of plans){
    const en=clean(plan.source||plan.english)
    const base=plan.name.split('（')[0]
    const moreSpecific=base!==plan.name&&plans.some(p=>p.name===base)
    const zh=clean(normalize(moreSpecific?plan.name:base))
    const shortened=zh.endsWith('科学')&&zh.length>=5?zh.slice(0,-2):zh.replace(/学$/,'')
    const names=[en,zh,shortened,moreSpecific&&clean(normalize(plan.name.split('（')[1].replace(/方向）$/,'')))].filter(s=>s&&s.length>=2)
    const phrase=names.find(s=>{
      if(/[\u3400-\u9fff]/.test(s))return text.includes(s)
      const before=(' '+text+' ').indexOf(' '+s+' ')
      return before===0||before>0&&/\b(?:compare|and|or|vs|versus|between|minors?|in|of|a|the|one|for|which|better|is|choose|consider|me|my|full|complete|declare|include|finish)$/.test(text.slice(0,before).trim())
    })
    if(phrase||wanted.includes(en))matched.push({plan,phrase:phrase||en})
  }
  return matched.filter(({phrase})=>!matched.some(m=>m.phrase.length>phrase.length&&m.phrase.includes(phrase)&&
    !text.replace(m.phrase,'').includes(phrase))).map(m=>m.plan)
}

function evaluate(plan,student,prep,lookup,lang){
  const campus=plan.source?'WKU':'Kean'
  const name=lang==='en'?plan.source||plan.english:plan.name
  const units=String(plan.credits||'').match(/\d+(?:[–—-]\d+)?/)?.[0]||''
  const minimum=plan.minimum||plan.grade?.match(/(?:单科|全部|课程)≥([A-D][+-]?)/)?.[1]
  const overlap=[],potential=[],pending=[],below=[],next=[],seen=new Set()
  let earned=0
  for(const group of plan.groups){
    if(group.reference||/另计/.test(group.title))continue
    // Only fixed courses can reduce the estimate without knowing the student's
    // elective assignments. Kean groups may contain alternative rows and notes.
    const fixed=campus==='WKU'&&!group.choice&&!group.slots
    const list=group.courses||group.rows||group.choices?.map(c=>[c.code,c.title,c.credits])||[]
    for(const [code,cn,credits] of list){
      if(!/^[A-Z]{2,8} \d{4}[A-Z]?$/.test(code)||seen.has(code))continue
      seen.add(code)
      const row=student.courses.get(code)
      if(row){
        if(['active','planned'].includes(row.status))pending.push(row)
        else if(!row.eligible(minimum)||plan.letterGrade&&row.grade==='P')below.push(code)
        else if(fixed&&Number.isFinite(row.credits)&&row.credits===credits){
          earned+=credits
          overlap.push(code)
        }else potential.push(code)
        continue
      }
      const info=lookup(code)
      const areas=topics([cn,info?.en].join(' '))
      const score=prep.relevance(code,areas)
      if(fixed||score||!group.slots)next.push({code,credits,score,fixed,areas,title:lang==='en'?info?.en:cn})
    }
  }
  const core=next.filter(c=>c.fixed)
  const mapped=new Set((prep.next||[]).map(c=>c.wkuCode))
  next.sort((a,b)=>b.score-a.score||Number(b.fixed)-Number(a.fixed)||Number(mapped.has(b.code))-Number(mapped.has(a.code)))
  const same=Boolean(student.majorEn)&&(clean(student.majorEn.split(' (')[0])===clean(plan.source||plan.english)
    ||student.majorZh?.split('（')[0]===plan.name.split('（')[0])
  // If both paths address a gap equally well, favor a match in the core over
  // an elective that still needs approval, then compare remaining workload.
  return {name,campus,units,minimum,overlap,potential,pending,below,next,core,same,earned,
    left:units?Math.max(0,parseInt(units,10)-earned):null,
    score:next[0]?.score?next[0].score+Number(next[0].fixed)*0.5+Number(mapped.has(next[0].code))*0.25:0}
}
function describe(m,L){
  const title='**'+m.name+'**'+L('（'+m.campus+'）',' ('+m.campus+')')
  let opening=m.units?L(title+'共 '+m.units+' 学分',title+' requires '+m.units+' credits'):title
  if(m.earned)opening+=L('，'+m.overlap.join('、')+' 可抵 '+m.earned+' 学分，约剩 '+m.left+' 学分',
    ', with about '+m.left+' left after '+m.overlap.join(' and ')+' ('+m.earned+' credits)')
  const parts=[opening+L('。','.')]
  if(m.same)parts.push(L('它和你的主修方向重合，申报资格有待确认。','It overlaps with your major, so eligibility is uncertain.'))
  if(m.potential.length)parts.push(L(m.potential.slice(0,3).join('、')+' 可能可以抵扣。',m.potential.slice(0,3).join(' and ')+' may also count.'))
  for(const row of m.pending.slice(0,2)){
    const stage=row.status==='active'?L(' 正在修读',' is in progress'):row.scheduled?L(' 已排进课表',' is on your schedule'):L(' 还在计划中',' is in your plan')
    parts.push(row.code+stage+L('，暂未计入已修学分。',', so I haven’t counted those credits yet.'))
  }
  if(m.below.length)parts.push(L(m.below.slice(0,2).join('、')+' 尚不计入。','I haven’t counted '+m.below.slice(0,2).join(' or ')+'.'))
  return parts.join(L('',' '))
}
function rationale(choice,other,student,L){
  const major=student.major.split(/ \(|（/)[0]
  if(!other)return L('它和你的主修方向不同。','It adds a field outside your major.')
  if(choice.score===other.score)return L('按已修必修课估算，这条路径所需的额外学分较少。',
    'It leaves you fewer credits to fit around your major after accounting for completed core courses.')
  const areas=new Set(choice.core.concat(choice.next.slice(0,1)).flatMap(c=>[...c.areas]))
  const target=choice.next[0]
  if(areas.has('programming')&&areas.has('data structures'))return L(
    '编程和数据结构能补充你的'+(major||'主修')+'课程，让你独立处理数据、实现和测试模型。',
    'Programming and data structures would add technical depth to your '+(major||'major')+' coursework. You could then build and test models yourself.')
  if(areas.has('calculus')||areas.has('probability'))return L(
    '它能补强'+(areas.has('probability')?'概率与统计':'微积分')+'基础，帮助你理解模型假设和误差。',
    'The '+(areas.has('probability')?'probability and statistics':'calculus')+' coursework would help you assess a model’s assumptions and errors.')
  return L((target.title||target.code)+' 能补充现有的'+(major||'主修')+'课程。',(target.title||target.code)+' would complement your '+(major||'major')+' coursework.')
}

const seasons={fall:'秋季',autumn:'秋季',winter:'冬季',spring:'春季',summer:'夏季'}
function startTerm(q,student,browsingTerm){
  const normalized=q.toLowerCase().replace(/[暑]/g,'夏').replace(/寒假/g,'冬季')
  const match=normalized.match(/(?:from|start(?:ing)?(?: in)?|begin(?:ning)?(?: in)?|从|從|自)\s*((?:fall|autumn|spring|winter|summer)\s*20\d\d|20\d\d\s*年?\s*[春夏秋冬])/)
    ||normalized.match(/((?:fall|autumn|spring|winter|summer)\s*20\d\d|20\d\d\s*年?\s*[春夏秋冬])/)
  if(match){
    const label=match[1],season=label.match(/[春夏秋冬]/)?.[0]
    return {year:Number(label.match(/\d{4}/)[0]),season:season?season+'季':seasons[label.match(/[a-z]+/)[0]]}
  }
  const key=/^[0-3]-[春夏秋冬]季$/.test(browsingTerm)?browsingTerm:student.current
  if(!key||!Number.isInteger(student.year))return null
  return {year:student.year+Number(key[0])+(key.endsWith('秋季')?0:1),season:key.slice(2)}
}
function following({year,season}){
  return season==='秋季'||season==='冬季'?{year:year+Number(season==='秋季'),season:'春季'}:{year,season:'秋季'}
}
function courseStep(course,result,prior,L){
  const name=course.code+(course.title?' '+course.title:'')
  if(result.status==='full')return L('已排 '+result.load+' 学分，增加 '+course.code+' 会超过 '+result.cap+' 学分上限，先保留主修课。',
    'Keep your major courses. Adding '+course.code+' to your '+result.load+' credits would exceed the '+result.cap+'-credit limit.')
  if(result.status==='conflict')return L('我找到的 '+course.code+' 班级都与当前课表冲突，先保留主修课。',
    'The open '+course.code+' sections I found conflict with your schedule. Keep your major courses.')
  if(result.status==='conditional')return L('考虑 '+name+'，需要'+result.condition+'。',
    'Consider '+name+' if you can '+result.condition+'.')
  if(result.status==='listed')return L('优先选 '+name+'。','I’d prioritize '+name+'.')
  if(prior)return L('修完 '+prior.code+' 后，下一步考虑 '+name+'。','After '+prior.code+', aim for '+name+'.')
  return L('先考虑 '+name+'，保留主修课的位置。','Start with '+name+' if it fits around your major courses.')
}
async function timeline({start,student,first,follow,campus,prep,L,signal,offline}){
  const second=start&&following(start),third=second&&following(second)
  const label=(t,alt)=>t?L(t.year+' 年'+t.season,
    ({春季:'Spring',秋季:'Fall',冬季:'Winter',夏季:'Summer'})[t.season]+' '+t.year):alt
  const dates=[label(start,L('现在','Now')),label(second,L('下个常规学期','Next regular term')),label(third,L('再下个常规学期','Following regular term'))]
  const short=!start||['冬季','夏季'].includes(start.season)
  const proposals=short?[[second,first],[third,follow]]:[[start,first],[second,follow]]
  const results=await require('./matins-graduate-offerings').offerings({student,campus,L,signal,offline},proposals)
  const project=require('./matins-graduate-profile').project(prep,L,true)
  const prepare=L('优先完成主修必修课，整理课程作业中的方法和结果。','Finish the major requirements first and document the methods and results of one assignment.')
  const finish=L('把项目写成一页报告，说明你的方法、结果和局限。','Turn the project into a one-page report covering the method, findings and limitations.')
  const actions=[first?courseStep(first,results[0],null,L):prepare,follow?courseStep(follow,results[1],first,L):short?finish:prepare]
  if(short)actions.unshift(project)
  else actions.push(project)
  const lines=dates.map((date,i)=>'- **'+date+'** '+actions[i])
  if(proposals.some(([,course],i)=>course&&['unknown','unlisted'].includes(results[i].status))){
    lines.unshift(offline?L('以下是离线估算的修课顺序。','I’d use this as a tentative sequence offline.'):
      L('按以下顺序预留时间，实际开课后再定。','I’d keep the dates flexible until offerings are confirmed.'),'')
  }
  return lines
}


// Count every scheduled hour against the cap and only credit-bearing degree
// work against the audit. The alternative full-minor scenario never mutates
// the saved timetable or the under-cap course sequence shown to the student.
function workload({terms,extraTerms,booked,needs,choice,requested,additions,remaining,slots,additional,year,L}){
  const {label}=require('./matins-degree-priorities')
  const sum=(rows,read=c=>c.credits)=>rows.reduce((n,c)=>n+(read(c)||0),0)
  const dated=t=>label(t.key,year,L)
  const schedule=terms.map((t,index)=>({index,term:dated(t),cap:t.cap,approved:t.approved,
    load:t.credits+sum(t.picks)+(t.extra?.credits||0)+(t.electiveCredits||0),short:/[冬夏]季/.test(t.key),items:[]}))
  const savedCredits=sum(terms),capacity=sum(terms,t=>t.cap)
  const minorAdditionalCredits=choice?.cost??0
  const fullCredits=savedCredits+needs+(choice?minorAdditionalCredits:additional)
  const shortfall=Math.max(0,fullCredits-capacity)
  const extra=extraTerms.map(t=>({term:dated(t),cap:t.cap}))
  const shortfallWithExtraTerms=Math.max(0,shortfall-sum(extra,t=>t.cap))
  const report={savedCredits,bookedDegreeCredits:booked,eslCredits:sum(terms,t=>t.eslCredits),
    degreeCreditsToPlace:needs,minorIntent:choice?(requested?'requested':'optional'):'none',minorAdditionalCredits,
    fullCredits,capacity,shortfall,extraTerms:extra,shortfallWithExtraTerms,overloads:[],moves:[]}
  const degreeSlot=L('主修选修课','degree elective')
  const pending=remaining.map(c=>({name:c.code,credits:c.credits}))
  for(const s of slots)pending.push({name:degreeSlot,credits:s.credits})
  const placed=new Set(terms.map(t=>t.extra?.code))
  const core=new Set(choice?.core?.map(c=>c.code))
  const coreAt=terms.findLastIndex(t=>core.has(t.extra?.code)||t.codes?.some(code=>choice?.pendingCore?.includes(code)))
  let rest=minorAdditionalCredits-additional
  for(const c of additions){
    if(placed.has(c.code)||c.credits>rest)continue
    pending.push({name:c.code,credits:c.credits})
    rest-=c.credits
  }
  // A group total is not evidence of individual course weights.
  for(const name of choice?.electives||[]){
    if(rest<choice.slotSize)break
    pending.push({name,credits:choice.slotSize,minorElective:true})
    rest-=choice.slotSize
  }
  report.unassignedCredits=Math.max(0,fullCredits-sum(schedule,t=>t.load)-sum(pending))
  const spill=[]
  for(const item of pending){
    const available=schedule.filter(t=>t.cap-t.load>=item.credits&&(!item.minorElective||t.index>coreAt))
    const fit=item.minorElective?available[0]:available.sort((a,b)=>a.load/a.cap-b.load/b.cap)[0]
    if(!fit){spill.push(item);continue}
    fit.load+=item.credits
    report.moves.push({term:fit.term,course:item.name,credits:item.credits,projectedCredits:fit.load})
  }
  // Keep the degree plan intact. Pack overflow into regular terms only as
  // an explicit what-if, minimizing the largest overload first.
  for(const item of spill){
    const t=schedule.filter(t=>!t.short&&(!item.minorElective||t.index>coreAt)).reverse().sort((a,b)=>(a.load-a.cap)-(b.load-b.cap))[0]
    if(!t){report.unassignedCredits+=item.credits;continue}
    t.items.push(item.name)
    t.load+=item.credits
  }
  for(const t of schedule.filter(t=>t.load>t.cap)){
    const course=t.items.length?L(t.items.join('、'),t.items.join(' + ')):L('原计划','existing plan')
    report.overloads.push({term:t.term,course,projectedCredits:t.load,cap:t.cap,excess:t.load-t.cap,
      advisorApprovalRequired:t.approved<t.load})
  }
  return report
}

function capacityAdvice(w,L){
  const notes=[]
  const full=w.minorIntent==='optional'?L('若要完成整个辅修','If you finish the entire minor'):
    w.minorIntent==='requested'?L('按你要求的完整辅修','With your full minor'):L('按剩余主修要求','For the remaining degree requirements')
  if(w.eslCredits)notes.push(L('已安排的 '+w.eslCredits+' 个 ESL 学分占用选课额度，不抵毕业学分。',
    'Your '+w.eslCredits+' planned ESL credits use registration capacity without reducing the credits needed to graduate.'))
  if(w.shortfall||w.overloads.length||w.minorAdditionalCredits){
    notes.push(L(full+'，这些学期共需 '+w.fullCredits+' 学分，常规容量 '+w.capacity+' 学分'+(w.shortfall?'，至少超出 **'+w.shortfall+' 学分**':'')+'。',
      full+', you’d need '+w.fullCredits+' credits against '+w.capacity+' available'+(w.shortfall?', at least **'+w.shortfall+' credit'+(w.shortfall===1?'':'s')+' over**':'')+'.'))
  }
  if(w.moves.length){
    const moves=w.moves.map(m=>m.term+' '+m.course+' ('+m.credits+')')
    notes.push(L('先把其余课程放进较轻的学期，例如 '+moves.join('、')+'。',
      'Use the lighter terms first. One possible allocation is '+moves.join(', ')+'.'))
  }
  if(w.shortfall&&w.extraTerms.length){
    const extra=w.extraTerms.map(t=>t.term+' ('+t.cap+')').join(L('、',', '))
    notes.push(L('优先考虑 '+extra+'，若有合适课程，'+(w.shortfallWithExtraTerms?'仍缺 '+w.shortfallWithExtraTerms+' 学分的容量。':'可能补足差额。'),
      'Try '+extra+' if suitable courses run. '+(w.shortfallWithExtraTerms?
        'You’d still need room for '+w.shortfallWithExtraTerms+' credits.':'Together they could cover the gap.')))
  }
  if(w.overloads.length){
    const cases=w.overloads.map(o=>o.term+' · '+o.course+L('，共 '+o.projectedCredits+' 学分，上限 '+o.cap+'，超 '+o.excess,
      ' would bring you to '+o.projectedCredits+' against a cap of '+o.cap+' ('+o.excess+' over)'))
    notes.push(L('若只用原列学期，按整门课安排的超限情况如下。','Without another term, fitting whole courses could mean these overloads.')+'\n\n- '+cases.join('\n- ')+'.')
    if(w.overloads.some(o=>o.advisorApprovalRequired))notes.push('\n\n'+L('超限需要提前取得导师批准。若未获批，优先保留主修，可减少辅修课程或增加学期。',
      'Get advisor approval before exceeding a term limit. Otherwise, keep your degree courses first and '+(w.minorIntent!=='none'?'trim the minor or ':'')+'allow another term.'))
  }
  if(w.unassignedCredits)notes.push(L('另有 '+w.unassignedCredits+' 学分需确认具体课程后再排。',
    'Another '+w.unassignedCredits+' credits still need a specific course or term.'))
  return notes.join(L('',' '))
}
// A comparison can recommend a different option than the default relevance
// ranking. Carry forward just the matched catalog entry, never claims, course
// codes or credit counts from the reply.
function minorChoice(text,plans,user=false){
  if(typeof text!=='string')return
  const value=normalize(text.slice(0,3000)).replace(/[*_]/g,'').replace(/[’']/g,"'").toLowerCase()
  const positive=user?/\b(?:use|prefer|choose|include|switch to|go with|want|pick|pursue)\s+|(?:改[为选]|我选|我想选|我想[辅輔]修|采用)/g:
    /^(?:choose|pick|go with)\s+|\b(?:i(?:'d| would)? (?:choose|pick|favor|prefer|recommend|go with|lean toward)|my (?:choice|pick|recommendation)(?: is| would be)?|i suggest)\b[\s:]+|(?:我(?:更)?(?:建议|推荐|会选|倾向于)|首选)(?:[辅輔]修)?/g
  for(const match of value.matchAll(positive)){
    if(user&&/\b(?:not|never|don't|wouldn't|rather than)\s+$/.test(value.slice(0,match.index)))continue
    const tail=clean(value.slice(match.index+match[0].length)).replace(/^(?:(?:the|a) )?(?:minor in )?/,'')
    for(const plan of plans){
      for(const name of [clean(plan.source||plan.english),clean(normalize(plan.name))]){
        if(!name||!tail.startsWith(name))continue
        const rest=tail.slice(name.length)
        if(/^[a-z0-9]/.test(rest)||/^\s*(?:minor )?(?:instead )?(?:if|or|unless)\b|^(?:或|如果)/.test(rest))continue
        return plan
      }
    }
  }
}

// Allocate upper-level electives only after the core, reserving the required
// number of advanced credits even when an earlier elective is on the record.
function minorElectives(option,load,slotSize,student,L){
  const rule=load?.rule
  if(!rule||!slotSize)return []
  const level=code=>Number(code.split(' ')[1].slice(0,4))
  // Reserve all elective slots. Report optional double-counting separately.
  const open=rule.credits
  const advanced=rule.minimum
  const eligible=option.next.filter(c=>!c.fixed&&c.credits===slotSize&&c.score>=3&&
    c.code.startsWith(rule.subject+' ')&&!student.degreeCourses.has(c.code))
  const slots=[]
  for(let left=open;left>=slotSize;left-=slotSize){
    const upper=left<=advanced
    const min=upper?rule.upper:rule.start
    const idx=eligible.findIndex(c=>level(c.code)>=min&&(upper||!rule.upper||level(c.code)<rule.upper))
    const name=idx<0?rule.subject+' '+min+'+ '+L('辅修选修课','minor elective'):eligible.splice(idx,1)[0].code
    slots.push(name)
  }
  return slots
}

async function graduationPlan({question,history,state,student,programLabel,prep,lookup,lang,L,signal,offline,evidence}){
  const {calendar}=require('./plan-rules')
  const {degreeRows,termInfo,priorities,label,nextGoal,requestedTerms,calculusCheck,planEvidence}=require('./matins-degree-priorities')
  const db=require('./dashboard.cjs')(state)
  const {rows,electives}=degreeRows(db,lookup,lang)
  const mappings=new Map(prep.next.map(c=>[c.wkuCode,c.score]))
  for(const row of rows)row.mapping=mappings.get(row.code)||0
  const {current,year,summary,major}=student
  const courseList=items=>L(items.join('、'),new Intl.ListFormat('en').format(items))
  const turns=history.filter(m=>m?.role==='user'&&typeof m.content==='string').slice(-7)
  const minor=/\bminors?\b|[辅輔]修/i
  const prior=turns.at(-1)?.content||''
  const follow=minor.test(prior)&&/these|those|recommendations?|suggestions?|previous|instead|上述|以上|[这這]些|建[议議]|[刚剛]才|改选/i.test(question)
  const skip=/\b(?:skip|without|drop|no|exclude) (?:the |a |any )?minor\b|不[选要做]?[辅輔]修/i.test(question)
  const named=minor.test(question)?selections(question,student).slice(0,3):[]
  const context=skip?'':named.length||!follow?question:prior
  const plans=skip?[]:named.length?named:follow?selections(prior,student).slice(0,3):[]
  const override=minorChoice(question,plans,true)
  const reply=history.at(-1)
  const recommended=follow&&!named.length&&plans.length>1&&reply?.role==='assistant'&&history.at(-2)?.role==='user'
    ?minorChoice(reply.content,plans):null
  const preferred=override||recommended
  const intent=minor.test(question)?question:context
  const requested=Boolean(override)||minor.test(intent)&&/\b(?:include|complete|finish|pursue|declare|fit|want|committed|add|required|doing)\b|修完|完成|必[须須]|加上|包含/i.test(intent)&&
    !/\b(?:without|instead of|don’t|don't|do not|compare|whether)\b|比[较較]|不要|不[选選]/i.test(intent)
  const [choice]=plans.map(plan=>{
    const option=evaluate(plan,student,prep,lookup,lang)
    const load=require('./matins-graduate-comparison').load(plan,option,student)
    const slots=plan.groups.filter(g=>g.slots)
    const slotSize=slots.length===1?slots[0].slotCredits:null
    return {...option,preferred:plan===preferred,slotSize,electives:minorElectives(option,load,slotSize,student,L),
      remainingToday:load?.afterCore??option.left,cost:load?.afterPlannedCore??option.left,
      pendingCore:load?.counted.filter(c=>c.stage==='pending'&&!c.elective).map(c=>c.code),
      pendingCourses:load?.counted.filter(c=>c.stage==='pending'&&!c.elective).map(c=>c.code)||[],
      ifOverlapApproved:load?.remaining.degree,overlapCourses:load?.counted.filter(c=>c.stage==='degree'||c.elective).map(c=>c.code)||[]}
  }).filter(m=>!m.same).sort((a,b)=>Number(b.preferred)-Number(a.preferred)||b.score-a.score||a.cost-b.cost)
  const courses=choice?choice.core:prep.next.slice(0,2).map(c=>({code:c.wkuCode,credits:c.credits}))
  const additions=courses.filter(c=>c.credits>0&&!student.courses.has(c.code)&&!student.degreeCourses.has(c.code))
  const index=turns.findLastIndex(m=>requestedTerms(m.content).length)
  const goal=index>0?await nextGoal(turns.slice(0,index),rows,signal,offline):null
  const start=startTerm(question,student)
  const key=start&&Number.isInteger(year)?start.year-year-Number(start.season!=='秋季')+'-'+start.season:current
  const from=Math.max(calendar.indexOf(current),calendar.indexOf(key),0)
  const regular=calendar.slice(from).filter(t=>/[春秋]季/.test(t))
  const end=regular.at(-1)||current
  const upcoming=calendar.slice(from,calendar.indexOf(end)+1).map(k=>termInfo(db,k,lookup)).filter(t=>
    !t.codes.length||!t.codes.every(code=>student.courses.get(code)?.status==='passed'))
  const terms=upcoming.filter(t=>!t.key.endsWith('冬季')||t.codes.length)
  const extraTerms=/\b(?:skip|no|without|avoid) winter|不[选選上修].{0,2}冬/i.test(question)?[]:
    upcoming.filter(t=>t.key.endsWith('冬季')&&!t.codes.length)
  const lines=[]
  const degree=major&&Number.isFinite(summary?.remaining)?L(major+'主修还差 **'+summary.remaining+' 学分**。',
    'You still need **'+summary.remaining+' credits** for '+major+'.'):''
  if(programLabel)lines.push(L('以'+programLabel+'为目标。','I’d work toward '+programLabel+'.')+L('',' ')+degree)
  else if(degree)lines.push(degree)
  if(!terms.length||!major)return [...lines,L('先对照最新毕业审核确认剩余课程和预计毕业学期，再安排实习和申请。',
    'Check your outstanding courses and expected final term against your latest degree audit before setting application and internship dates.')].join('\n\n')
  // Existing registrations consume the cap, even where they do not satisfy
  // the degree. Never assume a minor course can also fill a free elective.
  const credits=items=>items.reduce((n,c)=>n+(c.credits||0),0)
  const open=terms.reduce((n,t)=>n+(t.room??0),0)
  const scheduled=new Set(terms.flatMap(t=>t.codes))
  const booked=credits(db.Core.courseViews(db.data,'US').filter(c=>[1,3].includes(c.status)&&c.countsCredits!==false&&scheduled.has(c.courseCode||c.code)))
  const needs=Math.max(summary.remaining-booked,credits(rows)+credits(electives))
  const headroom=Math.max(0,open-needs)
  const tight=choice?.cost>headroom
  if(choice?.pendingCourses.length){
    const pending=courseList(choice.pendingCourses)
    lines.push(L('**'+choice.name+'** 辅修目前还需 '+choice.remainingToday+' 学分。若 '+pending+' 按要求通过，现有计划之外还需 '+choice.cost+' 学分。',
      'The **'+choice.name+'** minor has '+choice.remainingToday+' credits left today. Passing '+pending+' at the required grade would leave '+choice.cost+' credits beyond your existing plan.'))
  }
  if(choice&&choice.cost>0&&(tight||!choice.pendingCourses.length)){
    const minor='**'+choice.name+'**'
    if(tight){
      const core=courseList(additions.slice(0,2).map(c=>c.code))
      lines.push(L(minor+' 辅修预计还要 '+choice.cost+' 学分，这些学期先留足主修学分后最多还剩 '+headroom+' 学分。优先保住毕业进度，'+
        (core?'先选 '+core+'，再决定要不要完成整个辅修。':'先选最相关的课程。'),
        'The '+minor+' minor would add about '+choice.cost+' credits. After reserving room for the degree, these terms have at most '+headroom+
        ' credits free. '+(core?'Start with '+core+(requested?' and plan the remaining minor credits separately.':' and leave the full minor optional.'):'Keep the degree requirements first.')))
    }else lines.push(L('辅修 **'+choice.name+'** 预计还需 '+choice.cost+' 学分。先完成核心课，再选能支持申请方向的高阶课。',
      'Allow about '+choice.cost+' additional credits for the **'+choice.name+'** minor. Start with its core and use the remaining electives to support your application.'))
  }
  if(choice?.overlapCourses.length){
    const overlap=courseList(choice.overlapCourses)
    lines.push(L('若 '+overlap+' 获准同时计入主修和辅修，可降至 '+choice.ifOverlapApproved+' 学分。以下安排暂不抵扣。',
      'If '+overlap+' can count toward both programs, that could fall to '+choice.ifOverlapApproved+' credits. I’ve kept that space open until approval.'))
  }
  const focus=prep.focus
  const has=(...topics)=>topics.some(x=>focus.has(x))
  const finance=has('financial technology','finance','quantitative finance','accounting')
  const technical=finance||has('data science','statistics','data analytics','computer science','machine learning','business analytics','artificial intelligence')
  const coded=[...student.courses.values()].find(c=>c.status==='passed'&&c.areas.has('programming'))
  const tools=technical?(coded?L('用 '+coded.code+' 学过的编程方法写自动化测试，再用 SQL 检查重复行和缺失值。',
    'Build on '+coded.code+' with automated tests and SQL checks for duplicates and missing values.'):
    L('用 Python 清理数据，再用 SQL 复核汇总数字。','Use Python to clean the data and SQL to cross-check your totals.')):
    L('记录材料来源，说明方法，并用第二组材料复核结果。','Document your sources and method, then test the result on a second sample.')
  const project=require('./matins-graduate-profile').project(prep,L,true)
  const role=finance?L('支付、风控或金融数据分析','payments, risk or financial analytics'):
    technical?L('数据分析或软件开发','data analysis or software development'):L('专业相关的研究或行业','a research or industry team in your field')
  const internship=L('申请'+role+'实习，带上项目成果，争取独立完成一项可量化的分析。',
    'Apply for an internship in '+role+'. Share the project and ask to own a measurable piece of work.')
  const application=L('按目标入学季核对截止日期、语言要求及推荐信安排。准备成绩单、简历和申请文书，用项目与实习中的具体成果说明你想解决的问题。',
    'Check the deadline, language policy and reference process for your intake. Prepare your transcript, CV and statement. Use a project finding or internship result to explain the problem you want to study.')
  const finish=L('提交后追踪补件，核对毕业审核中的选修学分和最低成绩，出分后准备最终成绩单。',
    'Track any outstanding documents. Recheck elective credits and grade thresholds in your audit, then arrange the final transcript once grades post.')
  const used=new Set()
  const summer=terms.findLastIndex(t=>t.key.endsWith('夏季'))
  const prepAt=Math.max(0,summer>0?summer-1:terms.length-3)
  const projectAt=terms.findIndex(t=>t.key.endsWith('夏季'))
  let extra=0,additional=0
  const slots=electives.filter(c=>c.credits>0)
  const required=rows.filter(c=>c.credits>0)
  for(const [i,term] of terms.entries()){
    const {key,codes,room}=term
    const short=/[冬夏]季/.test(key)
    const parts=[]
    const inPlan=codes.filter(code=>student.courses.get(code)?.status!=='passed')
    if(goal){
      const before=student.forTerm(key)
      goal.allowed=goal.prior.every(c=>used.has(c)||before?.passed.has(c)||before?.earlier.has(c))
      if(goal.allowed&&!goal.preceding&&before)goal.preceding=[...before.earlier].find(c=>c.split(' ')[0]===goal.course.split(' ')[0])
    }
    // Balance the remaining fixed courses over unbooked terms. A short term
    // gets one priority, leaving space for project work or an internship.
    const available=terms.slice(i).filter(t=>!t.codes.length&&t.room)
    const summerCount=available.filter(t=>/[冬夏]季/.test(t.key)).length
    const count=Math.max(1,Math.ceil((required.length-used.size-summerCount)/Math.max(1,available.length-summerCount)))
    term.alternatives=[]
    const picks=inPlan.length||!room?[]:priorities(required,term,used,goal,count,term.alternatives)
    term.picks=picks
    const needed=credits(picks)
    let total=term.credits+needed
    if(inPlan.length)parts.push(L('保留现有计划的 '+courseList(inPlan)+'。','Keep your current plan of '+courseList(inPlan)+'.'))
    if(picks.length){
      const names=courseList(picks.map(c=>c.code))
      parts.push(names+L('。','.'))
      if(picks[0].retake)parts.push(L('先重修 '+picks[0].code+'。','Retake '+picks[0].code+' first.'))
    }
    const add=additions[extra]
    if(add&&!short&&!inPlan.length&&room>=needed+add.credits&&key!==current&&additional+add.credits<=headroom&&(!tight||extra<2)){
      const title=lang==='en'?lookup(add.code)?.en:lookup(add.code)?.cn
      const name=add.code+(title?' '+title:'')
      parts.push(L('另选 '+name+'（'+add.credits+' 学分）。','Add '+name+' ('+add.credits+' credits).'))
      total+=add.credits
      term.extra=add
      additional+=add.credits
      extra++
    }
    if(!inPlan.length&&room){
      const index=slots.findIndex(c=>c.credits+total<=term.cap&&calendar.indexOf(c.due)<=calendar.indexOf(key)+Number(short))
      if(index>=0){
        const [slot]=slots.splice(index,1)
        parts.push(L('留 '+slot.credits+' 学分给选修课。','Leave '+slot.credits+' credits for an elective.'))
        total+=slot.credits
        term.electiveCredits=slot.credits
      }
    }
    if(i===Math.max(0,projectAt))parts.push(project,tools)
    if(i===prepAt)parts.push(internship)
    if(i===summer&&summer>prepAt)parts.push(L('实习中保留可公开的结果和量化指标。若未找到岗位，用公开数据做同等规模的独立项目。',
      'Document a shareable result and its impact. If an internship falls through, complete an independent project of similar scope.'))
    if(i===Math.max(0,terms.length-2))parts.push(application)
    if(i===terms.length-1)parts.push(finish)
    const load=total&&room!=null?L(' · '+total+' 学分',' · '+total+' credits'):''
    if(parts.length)lines.push('**'+label(key,year,L)+load+'**'+L('',' ')+parts.join(L('',' ')))
  }
  const remaining=required.filter(c=>!used.has(c.code))
  const unknown=terms.some(t=>t.room==null)||rows.some(c=>c.credits==null)
  const budget=unknown?null:workload({terms,extraTerms,booked,needs,choice,requested,additions,remaining,slots,additional,year,L})
  if(evidence){
    const plan=planEvidence({student,terms,rows,electives,goal,L})
    plan.workload=budget
    if(choice)plan.minor={subject:choice.name,additionalCredits:choice.cost,freeCredits:headroom,
      remainingToday:choice.remainingToday,pendingCourses:choice.pendingCourses,
      ...(choice.overlapCourses.length?{ifOverlapApproved:choice.ifOverlapApproved,overlapCourses:choice.overlapCourses}:{}),
      unmetCore:choice.core.map(c=>c.code),mappedCore:choice.core.filter(c=>mappings.has(c.code)).map(c=>c.code)}
    evidence.academicPlan=plan
  }
  const check=calculusCheck(rows,used,student,L)
  if(check)lines.push(check)
  const tradeoff=budget?capacityAdvice(budget,L):L('先确认可变学分，再判断是否超出学分上限。','Confirm variable credits before deciding whether an overload is needed.')
  if(tradeoff)lines.push(tradeoff)
  const tail=L('以上按培养方案排优先级，每学期选课时再核对实际开课与先修条件。',
    'These are course priorities. Confirm offerings and prerequisites as registration opens each term.')
  return [...lines,tail].join('\n\n')
}
async function roadmap({question,termQuestion=question,student,programLabel,prep,lookup,lang,browsingTerm,L,signal,offline,state,history=[],evidence}){
  if(state&&/graduation|until i graduate|internships?|technical skills|[毕畢][业業]|[实實][习習]|技[术術]能力/i.test(question))
    return graduationPlan({question,history,state,student,programLabel,prep,lookup,lang,L,signal,offline,evidence})
  const selected=selections(question,student).slice(0,3).map(plan=>evaluate(plan,student,prep,lookup,lang))
  const rank=selected.filter(m=>!m.same).sort((a,b)=>b.score-a.score||a.left-b.left)
  const [choice,other]=rank
  const lines=[]
  const candidate=choice?.next[0]
  if(choice&&selected.length>1&&(rank.length===1||choice.score>other.score||choice.left<other.left)){
    const goal=programLabel?L('为了申请'+programLabel+'，',' for '+programLabel):''
    lines.push(L(goal+'我建议辅修 **'+choice.name+'**。','I’d choose **'+choice.name+'**'+goal+'. ')+rationale(choice,other,student,L))
  }else if(other)lines.push(L('两条路径的准备价值和预计学分相近，优先选能排进主修计划的一条。',
    'The two paths look similar in relevance and workload. Favor the one that fits around your major.'))
  const workload=selected.map(m=>describe(m,L))
  const extra=choice&&other&&choice.left-other.left
  if(extra>0&&!choice.potential.length&&!other.potential.length&&!choice.pending.length&&!other.pending.length&&
      /^\d+$/.test(choice.units)&&/^\d+$/.test(other.units))workload.push(L(
        '如果课表紧张，选'+other.name+'可以少修约 '+extra+' 学分。','If your schedule is tight, '+other.name+' would save about '+extra+' credits.'))
  if(workload.length)lines.push('',workload.join(L('',' ')))
  if(/[辅輔]修|\bminors?\b/i.test(question)&&selected.length<2&&/还是|還是|或|比较|比較|对比|對比|[与與]|[两兩][个個]|\b(?:or|vs|versus|between|compare)\b/i.test(question)){
    const pair=clean(normalize(question)).match(/比[较較]([\u3400-\u9fff]{2,12})[和与跟]([\u3400-\u9fff]{2,12}?)这[两兩]个辅修/)
    const missing=pair?.slice(1).find(s=>!selected.some(m=>clean(normalize(m.name)).includes(s)))
    lines.push(L('目前的辅修目录中没有匹配到'+(missing?'「'+missing+'」':'完整的两个方案')+'，暂时无法准确比较学分。',
      'I couldn’t match both names to published minor plans, so the workload comparison is incomplete.'))
    if(!/路线|路線|路径|路徑|[规規][划劃]|计划|計畫|\b(?:road ?map|plan|starting|from)\b/i.test(question))return lines.join('\n').trim()
  }
  const fallback=prep.next[0]
  const first=choice?.core[0]||candidate||(fallback&&{code:fallback.wkuCode,credits:fallback.credits})
  const follow=choice?.core[1]||choice?.next.find(c=>c.code!==first?.code&&c.score)
  lines.push('',...await timeline({start:startTerm(termQuestion,student,browsingTerm),student,first,follow,campus:choice?.campus,prep,L,signal,offline}))
  return lines.join('\n').trim()
}
module.exports={roadmap,minorClause,selections,evaluate,rationale,workload}
