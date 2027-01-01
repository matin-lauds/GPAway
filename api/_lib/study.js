'use strict'
const db=require('./study-public.json')
const kean=require('../../assets/kean-minors.json')
const {canonicalCourse,labels}=require('./keanwise-requisites')
// 归一化输入。
const norm=s=>String(s||'').toUpperCase().replace(/[\s*-]/g,'')
const china=db.china.slice()
for(const [,group] of db.chinaPlan){
  for(const [id,cn,credit] of group){
    const code=db.chinaCodes[id]?.code
    if(code&&!china.some(c=>norm(c.id)===norm(code))) china.push({id:code,w:{cn,credit}})
  }
}
const catalog=[...require('../../assets/course-data.json'),...china]
const byCode=new Map(catalog.filter(row=>row.id).map(row=>[norm(row.id),row]))
// Plans and minor requirements can list courses that have no standalone guide row.
const publicNames=new Map()
// 保存当前选择。
function remember(code,name){
  if(code&&name&&!publicNames.has(norm(code))) publicNames.set(norm(code),name)
}
for(const major of Object.values(db.majors)) for(const term of Object.values(major.terms))
  for(const [code,name] of term) remember(code,name)
for(const minor of [...db.minors,...kean]) for(const group of minor.groups)
  for(const [code,name] of group.courses||group.rows||[]) remember(code,name)
for(const group of db.ge) for(const c of group.courses) remember(c.code,c.title)
const chinaNames=new Map(db.chinaPlan.flatMap(([,rows])=>rows.map(([id,name])=>[id,name])))
const index=catalog.map(row=>({
  row,code:norm(row.id),
  titles:[row.w?.cn,row.u?.cn,row.w?.en,row.u?.en,db.options[row.id],publicNames.get(norm(row.id)),...[row.w,row.u].flatMap(c=>c?.variants?.flatMap(v=>v.slice(0,2))||[])].filter(Boolean).map(norm)
}))
// 获取课程信息。
function course(row){
  // 整理详细信息。
  function details(c){
    if(c) return {名称:c.cn,英文:c.en,学分:c.credit,排课学期:c.terms,排课记录:c.evidence,学分依据:c.basis,其他名称:c.variants?.slice(0,8)}
  }
  return china.includes(row)?{课号:row.id,中方:details(row.w)}:
    {课号:row.id,温肯:details(row.w),美肯:details(row.u)}
}
// 匹配专业方案。
function programMatches(q,items){
  const ranked=items.map(item=>{
    const [base,direction]=item.name.split(/[（）]/)
    const english=item.document?.replace(/^WKU-/,'').replace(/-4Year-Plan\.pdf$/,'')
    const aliases=[base,item.english,item.source,direction?.replace(/方向$/,''),item.terms&&english]
    if(base.endsWith('学')&&base.length>=3) aliases.push(base.slice(0,-1))
    if(base.startsWith('计算机科学')) aliases.push('计算机')
    const score=norm(item.name).length&&q.includes(norm(item.name))?1000:
      Math.max(0,...aliases.filter(s=>s&&q.includes(norm(s))).map(s=>norm(s).length))
    return {item,score}
  }).filter(m=>m.score).sort((a,b)=>b.score-a.score)
  return ranked.map(m=>m.item)
}
// 匹配指南条目。
function guideMatches(lookup){
  const exact=[]
  for(const match of lookup.matchAll(/[A-Z]{1,12}\d{3,6}[A-Z]*|\d{6}/g)){
    const row=byCode.get(match[0])||byCode.get(match[0].replace(/[A-Z]+$/,''))
    if(row) exact.push({row})
  }
  if(exact.length) return exact
  return index.map(x=>({...x,score:Math.max(0,...x.titles.filter(t=>t.length>=2&&lookup.includes(t)).map(t=>t.length))}))
    .filter(x=>x.score).sort((a,b)=>b.score-a.score)
}
// Only resolve courses named in this request. The guide also contains the
// student's records and plan candidates, neither of which is a lookup list.
function namedCourses(text,allowTitle,previous){
  const explicit=String(text).toUpperCase().replace(/\s+/g,' ').match(/(?<![A-Z0-9])[A-Z]{2,10}[ *-]?\d{3,4}[A-Z]?(?![A-Z0-9])/g)
  if(explicit)return [...new Set(explicit.map(canonicalCourse).filter(id=>{
    const key=norm(id),row=byCode.get(key)
    return row ? !china.includes(row) : publicNames.has(key)
  }))]
  if(!allowTitle)return []
  const [best,next]=guideMatches(norm(text))
  if(!best&&previous)return namedCourses(previous,true)
  // A two-character fragment such as 研究 in 研究生 is not a course reference.
  if(!best?.score||best.score<3||best.score===next?.score||china.includes(best.row))return []
  const code=canonicalCourse(best.row.id)
  return code?[code]:[]
}
async function requisites(ctx,read=require('./keanwise-catalog').requisitesFor){
  const q=ctx.问题
  const eligibility=/解锁|解鎖|(?:能否|可以|能|可)(?:直接|同时|同時)?(?:修|选|選|上)|can i (?:take|enroll)/i
  if(ctx.图片课程||(!require('./study-intent').requisites.test(q)&&!eligibility.test(q)))return new Map()
  const previous=/这门|這門|那门|那門|刚才|剛才|^那|this course|what about/i.test(q)&&ctx.最近对话?.at(-1)?.question
  const codes=namedCourses(q,!ctx.申请方向,previous)
  if(!codes.length)return new Map()
  let rows
  try { rows=await read(codes) } catch {}
  return new Map(codes.map(code=>{
    const row=rows?.get?.(code)
    return [code,row?.scope==='course'&&row.courseCode===code?row:undefined]
  }))
}
function describeRequisites(code,facts){
  const {prereq,coreq,requisiteStatus}=labels(facts)
  if(requisiteStatus==='none')return code+' 在 KeanWISE 未列出先修或同修条件'
  if(requisiteStatus!=='listed')return code+' 的先修和同修条件暂时无法从 KeanWISE 核实'
  const prior=facts.items.every(i=>['prerequisite','corequisite'].includes(i.kind))?'先修 ':'先修或其他条件 '
  return code+' 的 KeanWISE 条件为 '+[prereq&&prior+prereq,coreq&&'同修 '+coreq].filter(Boolean).join('；')
}
// 比较专业方案。
function comparePrograms(major,minor,records,priority){
  const plan=new Map()
  for(const [term,courses] of Object.entries(major.terms))
    for(const [code,name] of courses) plan.set(norm(code),{code,name,term})
  const required=[],choices=[]
  const fixed=new Set()
  // 汇总修读记录。
  const attempts=code=>records.filter(r=>r[0]==='美方'&&r[2]&&norm(r[2])===norm(code))
    .map(r=>({状态:r[1],学期:r[8],成绩:r[4]}))
  for(const g of minor.groups){
    const list=g.courses||g.rows||[]
    if(g.reference||g.choice||!/(必修|核心要求)/.test(g.title)||/选|示例|参考/.test(g.title)||/选一|任选|择一|替代/.test(g.rule||'')){
      choices.push({类别:g.title,规则:g.note||g.rule,主修同号候选:list.filter(([c])=>plan.has(norm(c))).map(([c])=>c)})
      continue
    }
    for(const [code,name,credits] of list){
      const key=norm(code)
      fixed.add(key)
      const row=byCode.get(key)
      if(row) priority.add(row)
      required.push({课号:code,名称:name,学分:credits,主修计划学期:plan.get(key)?.term||null,个人记录:attempts(code)})
    }
  }
  // A level match is only a candidate, not permission to count a course twice.
  for(const group of choices){
    const rule=(group.规则||'').replace('管理学 3000','MGS 3000')
    const match=/\b([A-Z]{2,6})\s*([234])000\s*(?:或|\/|级及以上)/.exec(rule)
    const candidates=new Set(group.主修同号候选.map(norm))
    const keys=new Set([...plan.keys(),...records.filter(r=>r[0]==='美方'&&r[2]).map(r=>norm(r[2]))])
    for(const key of keys){
      if(fixed.has(key)) continue
      if(match&&key.startsWith(match[1])&&/^[234]\d{3}[A-Z]?$/.test(key.slice(match[1].length))&&Number(key[match[1].length])>=Number(match[2])) candidates.add(key)
    }
    group.候选对照=[]
    for(const key of candidates){
      if(fixed.has(key)||(/主修未要求|不能是主修必修/.test(rule)&&plan.has(key))) continue
      const item=plan.get(key),row=byCode.get(key)
      if(row) priority.add(row)
      group.候选对照.push({课号:item?.code||row?.id||key,名称:item?.name||row?.w?.cn,主修计划学期:item?.term,个人记录:attempts(key)})
    }
    group.主修同号候选=group.候选对照.filter(c=>c.主修计划学期).map(c=>c.课号)
  }
  return {主修:major.name,辅修:minor.name,必修对照:required,
    主修未列出且个人未安排的必修:required.filter(c=>!c.主修计划学期&&!c.个人记录.length).map(c=>c.课号),
    选修及其他条件:choices,说明:'按课号对照，计划不代表已修。重复计入、成绩门槛及选修认可须另核实。'}
}
// 构造学业上下文。
function context({question,history,summaries,academic={}}){
  const q=norm(question)
  const refs={}
  const out={问题:question,最近对话:history,平台资料:refs}
  const plan=/主修|注册|规划|下学期|选课|培养|专业|毕业|计划|大[一二三四]/.test(q)
  const follow=/那门|高阶|还差|怎么选|怎么排|如果我|这门|那门|这些|它|其中|哪些|哪几门|还有呢|那先修|那学分|刚才|上面|第二门|第一门|那还|还要|还需|额外|那我|那如果|能抵|能算|能否抵/.test(q)
  const joint=require('./study-intent').mode(question)
  const personal=joint||/已获|模拟|试算|预设|WHATIF|学分|学期/.test(q)||/申请|读研|申研|留学|转学|交换/.test(q)||plan||/辅修|MINOR/.test(q)||follow||/修读|计入|不计|已修|学分进度|课表/.test(q)||/成绩|绩点|重修|GPA|挂科|分数/.test(q)||/我|目前|当前|现在|进度|在修|这些|还差|解读|下一步/.test(q)
  const major=typeof academic.major==='string'&&Object.hasOwn(db.majors,academic.major)?db.majors[academic.major]:null
  const ids=new Set()
  if(personal){
    out.当前专业=major?.name
    if(typeof academic.term==='string'&&/^[0-9]-[春夏秋冬]季$/.test(academic.term)) out.当前学期=academic.term
    const pure=require('./advisor-intent').gpaOnly(question)
    out.学业进度=summaries.map(s=>({体系:s.system==='US'?'美方':'中方',累计绩点:s.gpa,已获学分:s.completed,在修学分:s.inProgress,...(!pure?{专业最低绩点:s.minimum,计划尚缺学分:s.remaining,待核对:s.unmatched}:{})}))
    if(out.当前学期) out.当前年级='大'+'一二三四'[Number(out.当前学期[0])]
    if(joint||/绩点|GPA|学期|成绩|进度|模拟|预设|试算|WHATIF/.test(q)) out.学期绩点=academic.terms
    if(/辅修|MINOR/.test(q)) out.辅修进度=academic.minors
    if(/预设|试算|模拟|如果|WHATIF|预测/.test(q)) out.预设场景=academic.forecast
    if(joint&&academic.hypothesis) out.假设=academic.hypothesis
    if(academic.retake?.length) out.重修核对=academic.retake
    out.个人课程字段=['体系','状态','课号','名称','成绩','标称学分','计入毕业学分','计入绩点','修读学期']
    out.个人课程=[]
    for(const entry of Array.isArray(academic.courses)?academic.courses.slice(0,160):[]){
      if(!Array.isArray(entry)) continue
      const [side,status,id,grade,credits,creditFlag,gpaFlag,term,slot,title]=entry
      if(!['美方','中方'].includes(side)||![1,2,3].includes(status)||typeof id!=='string'||id.length>40) continue
      const cn=side==='中方'
      const knownSlot=cn&&chinaNames.has(slot)
      let row=byCode.get(norm(id))
      if(cn&&(!row||!china.includes(row))) row=china.find(c=>c.w.cn===title)
      if(row&&china.includes(row)!==cn) continue
      const name=row?.w?.cn||row?.u?.cn||row?.w?.en||row?.u?.en||(!cn&&publicNames.get(norm(id)))||(cn&&chinaNames.get(knownSlot?slot:id))
      if(!name) continue
      const code=knownSlot&&/^(PE|AE|CNCC)\s?\d{4}$/.test(id)?id:row?.id||(!cn?id:undefined)
      const units=Number.isFinite(credits)&&credits>=0&&credits<=30?credits:null
      const validTerm=typeof term==='string'&&/^[0-9]-[春夏秋冬]季$/.test(term)
      out.个人课程.push([side,['','在修','已修','计划'][status],code,name,
        status===2&&(joint||/成绩|绩点|重修|GPA|挂科|分数/.test(q))&&['string','number'].includes(typeof grade)&&/^(?:NP|W|I|[A-FP][+-]?|100|\d{1,2}(?:\.\d{1,2})?)$/.test(String(grade))?grade:null,
        units,typeof creditFlag==='boolean'?creditFlag:null,typeof gpaFlag==='boolean'?gpaFlag:null,validTerm?term:null])
      if(status===1&&row) ids.add(row)
    }
  }
  const lookup=follow?q+' '+norm(history.at(-1)?.question):q
  const hits=guideMatches(lookup)
  if(!hits.length&&!plan&&!personal&&!/辅修|绩点|进度|通识/.test(q)){
    const words=lookup.match(/[\u4e00-\u9fff]{2}|[A-Z]{2,}/g)||[]
    for(const x of index) if(words.some(w=>w===x.row.subject||x.titles.some(t=>t.includes(w)))) hits.push(x)
  }
  const parts=lookup.split(/辅修|MINOR/)
  const minorQuery=parts.length>1
  const before=parts[0]
  const after=parts.slice(1).join(' ')
  const namedAfter=minorQuery&&programMatches(after,[...db.minors,...kean]).length>0
  const prefix=before.split(/[,，。]|想要|想|申请|考虑|加修|学生|专业|打算|如果/).filter(Boolean).at(-1)||before
  const mainText=!minorQuery?lookup:namedAfter?before:before.slice(0,before.lastIndexOf(prefix))
  const minorText=namedAfter?after:prefix
  const selected=programMatches(mainText,Object.values(db.majors))
  const compare=minorQuery&&(/还差|主修|学生|额外|加修|多修|补修|抵|还需|还要|重合|我的|我是|我想|四年计划/.test(lookup)||selected.length>0)
  const priorityCourses=new Set()
  if(compare||(!minorQuery&&(plan||selected.length))){
    refs.培养方案=(selected.length?selected:major?[major]:[]).slice(0,2)
    refs.学期学分上限=db.caps
    if(!refs.培养方案.length||/哪些专业|所有专业|专业列表|专业目录|全部专业/.test(q)) refs.专业目录=Object.values(db.majors).map(m=>m.name)
    const year=q.match(/大([一二三四])/)
    const season=q.match(/([春夏秋冬])季?学期/)
    // 确定处理优先级。
    const priority=term=>(year&&term.startsWith(String('一二三四'.indexOf(year[1])))?4:0)+
      (season&&term.includes(season[1])?2:0)+(term===out.当前学期?1:0)
    for(const m of refs.培养方案) for(const [,courses] of Object.entries(m.terms).sort(([a],[b])=>priority(b)-priority(a)))
      for(const [code] of courses) if(byCode.has(norm(code))) ids.add(byCode.get(norm(code)))
  }
  if(minorQuery){
    for(const [key,items] of [['温肯辅修',db.minors],['美肯辅修',kean]]){
      if(key==='美肯辅修'&&/温肯|温州肯恩/.test(lookup)) continue
      if(key==='温肯辅修'&&/美肯|美国肯恩/.test(lookup)) continue
      const found=programMatches(minorText,items)
      if(found.length) refs[key]=found.slice(0,2)
    }
    if(!refs.温肯辅修&&!refs.美肯辅修){
      refs.温肯辅修=db.minors.map(m=>m.name)
      refs.美肯辅修=kean.map(m=>m.name)
    }
    const main=refs.培养方案?.[0]
    const targets=[...refs.温肯辅修||[],...refs.美肯辅修||[]].filter(m=>m.groups)
    if(main&&targets.length) refs.主辅修对照=targets.map(m=>comparePrograms(main,m,out.个人课程||[],priorityCourses))
  }
  if(/通识|GE课|实验科学/.test(lookup)) refs.通识=db.ge.map(g=>({名称:g.name,课程:g.courses.map(c=>[c.code,c.title,c.credits])}))
  if(/中方|国情|体育|艺术课/.test(q)||plan) refs.中方计划=db.chinaPlan
  if(/绩点|换算|等级|GPA/.test(q)) refs.默认成绩换算={美方:db.grades.US,中方:db.grades.China}
  if(/重修|预设|注册|添加/.test(q)) refs.操作='在注册课程中选择学期添加课程。已修课程可安排重修，录入重修成绩后替代原绩点。预设成绩只用于模拟。'
  refs.课程导览=[...new Set([...priorityCourses,...hits.slice(0,10).map(x=>x.row),...ids])].slice(0,18).map(course)
  return out
}
module.exports={context,guideMatches,comparePrograms,requisites,describeRequisites,/* 判断课程是否已收录 */ knownCourse:code=>byCode.has(norm(code))||publicNames.has(norm(code))}
