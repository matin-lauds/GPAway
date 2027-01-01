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
      return before===0||before>0&&/\b(?:compare|and|or|vs|versus|between|minors?|in|a|the|one|for|which|better|is|choose|consider|me)$/.test(text.slice(0,before).trim())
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
  next.sort((a,b)=>b.score-a.score||Number(b.fixed)-Number(a.fixed))
  const same=Boolean(student.majorEn)&&(clean(student.majorEn.split(' (')[0])===clean(plan.source||plan.english)
    ||student.majorZh?.split('（')[0]===plan.name.split('（')[0])
  // If both paths address a gap equally well, favor a match in the core over
  // an elective that still needs approval, then compare remaining workload.
  return {name,campus,units,minimum,overlap,potential,pending,below,next,core,same,earned,
    left:units?Math.max(0,parseInt(units,10)-earned):null,
    score:next[0]?.score?next[0].score+Number(next[0].fixed)*0.5:0}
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
  const section=course.code.replace(' ','*')+'*'+result.sectionNumber
  if(result.status==='conditional')return L('KeanWISE 列出 '+section+'，需要'+result.condition+'。',
    'KeanWISE lists '+section+'. You’d need to '+result.condition+'.')
  if(result.status==='listed')return L('KeanWISE 显示 '+section+' 有余位，可以优先考虑。','KeanWISE shows an opening in '+section+'. I’d put it first.')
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
      L('KeanWISE 还没确认全部班级和修课条件，先按这个顺序预留时间。','KeanWISE hasn’t confirmed all sections and requirements yet, so I’d keep the dates flexible.'),'')
  }
  return lines
}
async function roadmap({question,termQuestion=question,student,programLabel,prep,lookup,lang,browsingTerm,L,signal,offline}){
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
module.exports={roadmap,minorClause}
