'use strict'
const {graduateSearch, looksLikeApplication, clean, topicsFor} = require('./graduate-index')
const {searchSharedKnowledge} = require('./kb-search')
const {searchQuery} = require('./study-search')
const {sanitizeUntrustedText} = require('./kb-parser')

const trim = (value, n) => String(value || '').trim().slice(0,n)
const fields = [
  ['academic', /学术|學術|均分|绩点|成绩|分数|均绩|GPA|学位|学历|入学|academic|entry requirement|学分|认可院校/i,'academic entry requirements'],
  ['prerequisites', /先修|前置|课程|課程|背景|prereq|course/i,'course prerequisites'],
  ['fee', /费用|費用|学费|學費|多少钱|学杂|收费|tuition|fee/i,'international tuition fees'],
  ['deadline', /截止|截至|轮次|申请时间|日期|哪天|何时|什么时候|deadline|round/i,'application dates deadlines'],
  ['ielts', /雅思|语言|英語|英语|ielts|english/i,'IELTS'],
  ['toefl', /托福|语言|英語|英语|toefl|english/i,'TOEFL'],
  ['gre', /\bgre\b|标化/i,'GRE'],
  ['gmat', /\bgmat\b|标化/i,'GMAT'],
  ['experience', /工作|经历|经验|实习|experience/i,'work experience'],
  ['intake', /入学时间|开学|开课|哪年|intake/i,'intake'],
  ['duration', /学制|时长|几年|多久|duration/i,'duration'],
  ['funding', /奖学金|资助|助学金|scholarship|funding/i,'scholarships'],
  ['materials', /推荐信|文书|材料|作品集|documents|references/i,'supporting documents'],
  ['rank', /排名|排名榜|ranking/i,'QS ranking']
]
const unknown = value => !value || /^(?:[-—]|n\/a|unknown|null|暂无|未知|未收录|不详)$|未明[确示]|待核实|未查到|未列|待查|未提取|尚未|待复核|需另查|待确认|未披露|未注明|暂缺|待补充|未能|没有明确|以官网为准|项目可另设|未核实|not (?:published|available|confirmed|specified)|to be confirmed|TBC/i.test(value)
const brief = (value,n=230) => {
  const {text,injectionDetected}=sanitizeUntrustedText(String(value||''))
  if (injectionDetected) return ''
  return text.replace(/https?:\/\/[^\s，。；）)]+/gi,'').replace(/\b[a-f0-9]{32,}\b/gi,'').replace(/\s+/g,' ').slice(0,n).trim()
}
const requestedFields = q => fields.filter(([,pattern])=>pattern.test(q))
const currentYear = q => q.match(/(?:^|\D)(20[2-4]\d)(?=\D|$)/)?.[1]
const avoidNetwork = q => /不(?:要|用|需|想)?(?:去|再)?(?:联网|上网|搜索网络|网搜)|仅(?:限|用|查)?站内|只(?:用|查)站内|离线回答|offline only|do not (?:browse|search)|no web search/i.test(q)
const publicName = value => String(value||'').normalize('NFKC')
  .replace(/[^\p{L}\p{N} &'-]+/gu,' ').replace(/\s+/g,' ').trim().slice(0,106)

function conciseProgram(p, query, count) {
  const wants = new Set(requestedFields(query).map(([key])=>key))
  const detailed = wants.has('prerequisites') || /匹配|选课|对照|温肯|WKU|[A-Z]{2,5}[\s*]*\d{4}/i.test(query)
  const full = wants.size === 0 || /申请条件|入学要求|录取要求|申请要求|如何申请|全面|全面介绍|分析|admission requirements/i.test(query)
  const info = {
    院校:p.school, 项目:p.name, 学位:p.degree, 排名版本:'QS 2027', 排名:p.rank,
    入学批次:brief(p.intake,100), 学制:brief(p.duration,100), 授课方式:brief(p.mode,80), 数据核对日:p.checked,
    学术门槛:brief(p.academic,440), 先修要求:brief(p.prerequisites,450),
    要求补充:p.supplements.map(s=>[s.year,brief(s.fact,370)]),
    核验范围:brief(p.quality,110), 说明:brief(p.notes,250), 申请状态:brief(p.status,95)
  }
  for (const [key,label] of Object.entries({gre:'GRE',gmat:'GMAT',ielts:'IELTS',toefl:'TOEFL',experience:'工作经验',other:'其他要求',deadline:'截止日期'})) {
    if (full || wants.has(key) || key==='other') info[label]=brief(p[key],wants.has(key)?850:key==='deadline'?500:240) || '未注明'
  }
  if (full || wants.has('fee')) {
    info.学费={原始值:brief(p.fee,180),金额:p.amountKind==='unknown'?null:p.amount,币种:p.currency,计价口径:brief(p.feeBasis),核对日:p.feeChecked}
    if(p.feeReferences.length && (unknown(p.fee) || wants.has('fee'))) {
      info.地区参考费用非项目报价=p.feeReferences.slice(0,3).map(r=>[r.category,r.amount,r.currency,r.basis,r.year,r.admission,r.exam,brief(r.limitations,90)])
    }
  }
  if(detailed || full) {
    const max=detailed ? (count>1?4:9) : (count>1?2:4)
    const used=new Set()
    const sorted=p.candidates.slice().sort((a,b)=>Number(b.highlighted)-Number(a.highlighted) ||
      Number(/^高|strong|high/i.test(b.strength))-Number(/^高|strong|high/i.test(a.strength)))
    const primary=[],more=[]
    for(const item of sorted){
      if(used.has(item.requirement))more.push(item)
      else {used.add(item.requirement);primary.push(item)}
    }
    info.原文对照条件=p.requirements.slice(0,8).map(t=>brief(t,120))
    info.温肯候选仅供核对非正式等价=[...primary,...more].sort((a,b)=>Number(b.highlighted)-Number(a.highlighted))
      .slice(0,max).map(r=>[r.code,r.cn,r.en,r.credits,brief(r.requirement,120),brief(r.strength,70),brief(r.reason,115)])
  }
  return info
}

function requiresSupplement(q, grad, kb, online) {
  if(online || /最新|今年|目前|本年|是否开放|仍可申请|最新政策|官网|current|latest/i.test(q))return true
  const needed=requestedFields(q)
  if(!grad.programs.length) {
    if(needed.length===1 && needed[0][0]==='rank' && grad.schools.length && (!currentYear(q)||currentYear(q)==='2027'))return false
    return !kb.chunks.length && !kb.structured.length || Boolean(grad.schools.length)
  }
  const checks=needed.length?needed:fields.filter(([k])=>['academic','prerequisites','deadline','ielts'].includes(k))
  return grad.programs.some(p=>{
    const year=currentYear(q)
    if(year && !p.intake.includes(year) && !p.supplements.some(s=>s.year===year))return true
    return checks.some(([key])=>unknown(p[key]) || (key==='fee' && (p.amountKind==='unknown' || unknown(p.feeBasis))))
  })
}

// Only a delimited institution name may leave the service if the school is not
// yet in our directory. Do not forward free text, introductions or arbitrary URLs.
function publicSchool(q) {
  const text=String(q).normalize('NFKC').replace(/https?:\/\/\S+|\S*@\S*/gi,' ')
  const zh=text.match(/(?:^|[\s，,。？?!！、：:「“])(?:请问|请查一下|请查|想问一下|我想申请|帮我查一下|查一下|关于|申请|如何申请|我想了解)?([\p{Script=Han}]{2,16}(?:大学|大學|学院|學院))(?=$|[\s，,。？！?!、：:」”\p{Script=Han}a-zA-Z0-9])/u)?.[1]
  if(zh&&!/[我您他她你叫想查是从在问说去考到谁姓某的]|姓名|账号|电话|密码|朋友|同学|地址|申请|录取|学生|就读|联系|导师|老师|邮箱|证件|学号|护照|谢谢|对比|推荐|查询|搜索|目标|学校|可以|如何|有没有|哪些|什么|几个|查找|以上|排名/.test(zh)
     && /农业|醫科|医科|工业|师范|科技|理工|技术|技術|科学|商科|商学院|财经|藝術|艺术|药科|航空|交通|语言|工程|国立|外语|美术|设计|音乐|大学院|学院大学/.test(zh))return zh
  const en=text.match(/(?:^|\s|[，,。]|申请|查询|关于|请问)((?:University of|Institute of Technology in) [A-Z][a-z]{2,}(?: [A-Z][a-z]{2,}){0,2}|[A-Z][a-z]{2,}(?: State| Technical| Polytechnic| City| Metropolitan| Medical| National| International) University)\b/)?.[1]
  return en&&!/\b(?:My|From|Student|Name|Email|Password|Contact|Address|Secret|Phone|Me|User|Account|Test)\b/.test(en)?en:''
}
function primaryDomain(domain){
  const labels=domain.split('.')
  if(labels.length>2&&/(?:\.edu|\.edu\.[a-z]{2}|\.ac\.[a-z]{2})$/.test(domain))return labels.slice(domain.endsWith('.edu')?-2:-3).join('.')
  if(labels.length>2&&/\.(?:hk|ca|de|fr|ch|nl|se|be|dk|no|it|fi|es|at|ie)$/.test(domain)&&!/\.(?:com|org|net)\./.test(domain))return labels.slice(-2).join('.')
  return domain.replace(/^www\./,'')
}

// Search only public academic terms, never conversations, transcripts, files or model-supplied URLs.
function webRequest(q, grad) {
  const school=grad.schools[0]
  const program=grad.programs[0]
  const wants=requestedFields(q).map(([, ,token])=>token)
  const year=currentYear(q)
  if(school){
    const domains=(school.domains||[]).filter(d=>/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(d)&&
      !/(?:^|\.)(?:google\.com|youtube\.com|baidu\.com|qq\.com|wikipedia\.org|topuniversities\.com|facebook\.com|instagram\.com)$/.test(d))
    const domain=domains[0] ? primaryDomain(domains[0]) : ''
    if(domain&&!domains.includes(domain))domains.unshift(domain)
    const site=domain
    const keyword=program ? publicName(program.name+' '+program.degree) : topicsFor(q).slice(0,2).join(' ')
    const query=[site?'site:'+site:'',publicName(school.en),keyword,year,
      wants.length?wants.slice(0,4).join(' '):'graduate admission requirements'].filter(Boolean).join(' ')
    return {query,domains,program:program?.name,school:school.en,year}
  }
  const target=publicSchool(q)
  const topic=topicsFor(q).slice(0,2).join(" ")
  if(target){
    const query=[target,topic,year,...wants.slice(0,4),/博士|PhD/i.test(q)?'PhD admissions':'graduate admissions'].filter(Boolean).join(' ')
    return {query,domains:[],year,requiredSchool:target,program:topic}
  }
  const campus=/温肯|温州肯恩|WKU|本校|校历|教务|校车|图书馆/i.test(q)
  if(!campus && /大学|大學|学院|學院|university|college/i.test(q))return null
  const keywords=searchQuery({问题:q,最近对话:[],平台资料:{课程导览:[]}})
  const query=[campus?'site:wku.edu.cn':'',keywords,topic].filter(Boolean).join(' ')
  if (!keywords || !/[\p{L}]/u.test(keywords)||(!campus&&!topic&&/^(?:申请|硕士|研究生|博士|留学|大学|申请条件|申请要求|录取)$/.test(keywords)))return null
  return {query,domains:campus?['wku.edu.cn']:[],year,program:topic}
}

async function lookupWeb(plan, signal) {
  if(!plan?.query || /@|\d{7,}/.test(plan.query) || !process.env.DEEPSEEK_API_KEY)return []
  const timeout=AbortSignal.timeout(6500)
  const response=await fetch('https://api.deepseek.com/v1/tools/search',{
    method:'POST',redirect:'error',signal:signal?AbortSignal.any([timeout,signal]):timeout,
    headers:{Authorization:'Bearer '+process.env.DEEPSEEK_API_KEY.trim(),'Content-Type':'application/json'},
    body:JSON.stringify({query:plan.query,count:8,need_content:true})
  })
  if(!response.ok)throw Error('Web lookup temporarily unavailable')
  const {results}=await response.json()
  if(!Array.isArray(results))return []
  const seen=new Set(),rows=[]
  for(const hit of results) {
    let url
    try {url=new URL(hit.url)} catch {continue}
    if(url.protocol!=='https:'||url.username||url.password||seen.has(url.href))continue
    const allowed=plan.domains.some(domain=>url.hostname===domain||url.hostname.endsWith('.'+domain))
    if(plan.domains.length && !allowed)continue
    const academic=allowed||/(?:\.edu(?:\.[a-z]{2})?|\.ac\.[a-z]{2}|\.gov(?:\.[a-z]{2})?)$/.test(url.hostname)
    if(!academic)continue
    const title=brief(hit.title,110)
    const snippet=brief(hit.snippet||hit.summary,360)
    const text=brief(hit.content,4800)
    if(!snippet&&!text)continue
    const content=[title,snippet,text].join(' ')
    const scope=clean(content)
    if(plan.requiredSchool&&!scope.includes(clean(plan.requiredSchool)))continue
    const keyWords=clean(plan.program).split(' ').filter(w=>w.length>3&&!/^(?:master|degree|with|science|course|programme|program|postgraduate|studies)$/.test(w))
    if(keyWords.length && !keyWords.some(w=>scope.includes(w)) && !topicsFor(content).some(t=>clean(plan.program).includes(t)))continue
    if(!plan.domains.length&&!plan.requiredSchool&&!keyWords.length&&!plan.query.split(/\s+/).some(t=>t.length>1&&scope.includes(clean(t))))continue
    if(plan.year && /20[2-4]\d/.test(title) && !title.includes(plan.year) && !scope.includes(plan.year))continue
    const terms=plan.query.split(/\s+/).filter(t=>t.length>3&& !t.startsWith('site:')).map(t=>t.toLowerCase())
    const best=text.split(/(?<=[.。!?！？])\s*/u).filter(Boolean)
      .map((s,n)=>({s,n,score:terms.filter(t=>s.toLowerCase().includes(t)).length}))
      .sort((a,b)=>b.score-a.score).slice(0,3).sort((a,b)=>a.n-b.n).map(r=>r.s).join(' ')
    rows.push({title,excerpt:[snippet,best.slice(0,480)].filter(Boolean).join(' '),yearMatched:plan.year?content.includes(plan.year):undefined})
    seen.add(url.href)
    if(rows.length>=3)break
  }
  return rows
}

function shouldResearch(query) {
  if (/不(?:想|考虑|准备|打算|再|会)?(?:读研|留学|考研|申请研究生|申研)/.test(query) && !/大学|费用|截止|招生|奖学金/.test(query))return false
  return looksLikeApplication(query) || /教务|校历|开学|寒假|暑假|交换生|招生|转学|专业介绍|课程大纲|注册时间|奖学金|招生办|官网|大学排名|专业排名|学籍政策|知识库|资料库|学校规定|收费|校车|图书馆|scholarship|academic calendar|application deadline/i.test(query)
}
function contextQuery(question, history) {
  const prior=history.filter(m=>m.role==='user' && typeof m.content==='string').slice(-2).reverse()
  if(!prior.length || /大学|大學|university|学院|school of|港大|港中文|新国立|格拉斯哥|新南威|牛津|剑桥|[A-Z]{2,6}\b/.test(question.replace(/\b(?:GPA|GRE|GMAT|IELTS|TOEFL|QS|WKU)\b/g,'')))return question
  if(!/这|那|它|该|刚才|上述|这个|先修|多少|费用|截止|要求|雅思|换算|学费|几年|奖学金|这个项目|(?:how |what )?about|what else|tuition|deadline|prerequi/i.test(question))return question
  const last=prior.find(m=>looksLikeApplication(m.content)&&!/^(?:那|这|它|该|what about|how about)/i.test(m.content))||prior.find(m=>looksLikeApplication(m.content))
  return last ? trim(last.content,340)+' '+question : question
}

function privateContext(data) {
  const {programs,schools,web,kb,query}=data
  const rows=programs.map(p=>conciseProgram(p,query,programs.length))
  const packet={
    院校:schools.map(r=>[r.name,r.en,'QS 2027',r.rank,r.count+' 个收录项目']),
    项目:rows,
    已发布资料:kb.chunks.slice(0,3).map(c=>[brief(c.applicable_year,70),brief(c.content,600)]).filter(row=>row[1]),
    其他匹配:kb.structured.slice(0,5).map(v=>[brief(v.institution,90),brief(v.program_name,115),brief(v.applicable_year,40),brief(v.course_code,35),brief(v.wku_candidate_code,35),brief(v.gpa_requirement_raw),brief(v.payload?.rationale,140)]),
    官网补查:web,
    补查状态:data.webStatus
  }
  // Cap contextual material without cutting through JSON, priority goes to the requested fields.
  for(const row of rows) {
    if(JSON.stringify(packet).length<7600)break
    row.温肯候选仅供核对非正式等价=row.温肯候选仅供核对非正式等价?.slice(0,3)
    row.原文对照条件=row.原文对照条件?.slice(0,3)
  }
  if(JSON.stringify(packet).length>8800){
    packet.已发布资料=packet.已发布资料.slice(0,1)
    packet.官网补查=packet.官网补查.slice(0,2)
  }
  while(JSON.stringify(packet).length>9200 && packet.项目.length>1)packet.项目.pop()
  return packet
}

// One cache per chat turn. A model may refine a program query but cannot use arbitrary terms for web searches.
function researchForTurn(env,{question,history=[],online=false,authorizedProviders=[],emitStep,signal}={}) {
  const base=contextQuery(question,history)
  const seen=new Map(),webSearches=new Map()
  const allowed=authorizedProviders.includes('deepseek') && !avoidNetwork(question)
  async function research({institution='',program='',query=base,docTypes=null}={}) {
    const effective=trim(query,640) || base
    const application=!!institution || looksLikeApplication(effective) || topicsFor(effective).length>0
    const start={schools:[],programs:[],topics:[]}
    emitStep?.({stage:'kb_preflight',label:'正在核对站内资料',status:'running'})
    const [grad,kb]=await Promise.all([
      application?graduateSearch(env,{query:effective,institution,program,limit:3}).catch(()=>start):start,
      searchSharedKnowledge(env,{query:effective,institution,docTypes,authorizedProviders,limit:6}).catch(()=>({chunks:[],structured:[],sources:[]}))
    ])
    const matches=grad.programs.length+kb.chunks.length+kb.structured.length
    emitStep?.({stage:'kb_preflight',label:matches?'已核对相关资料':'站内暂无直接匹配的资料',status:'done'})
    let web=[],webStatus='无需补查'
    const missing=requiresSupplement(base,grad,kb,online)
    if (missing && allowed && !signal?.aborted) {
      webStatus='暂未查到可核对的公开信息'
      const schools=grad.schools.length ? grad.schools.slice(0,2) : [null]
      const plans=schools.map(school=>webRequest(base, school ? {
        schools:[school],programs:grad.programs.filter(p=>p.school===school.name)
      } : start)).filter(Boolean)
      if(plans.length && process.env.DEEPSEEK_API_KEY){
        emitStep?.({stage:'web_search',label:'正在补查公开的院校信息',status:'running'})
        const results=await Promise.allSettled(plans.map(plan=>{
          if(!webSearches.has(plan.query) && webSearches.size<2)webSearches.set(plan.query,lookupWeb(plan,signal))
          return webSearches.get(plan.query)||[]
        }))
        web=results.flatMap(x=>x.status==='fulfilled'?x.value.slice(0,schools.length===1?3:2):[])
        if(web.length)webStatus='已找到公开信息，需按项目和年份核对'
        else if(results.every(x=>x.status==='rejected'))webStatus='联网服务暂时不可用'
        emitStep?.({stage:'web_search',label:web.length?'已补查公开院校信息':webStatus,status:'done'})
      } else if(!plans.length)webStatus='缺少可安全定位的院校或项目名称，请补充正式校名或项目全名'
      else if(!process.env.DEEPSEEK_API_KEY)webStatus='联网服务暂时不可用'
    } else if(!allowed) webStatus='未联网'
    const data={...grad,web,webStatus,query:base,kb}
    return {...data,context:privateContext(data)}
  }
  function find(params={}) {
    const key=JSON.stringify([trim(params.query||base,640),trim(params.institution,130),trim(params.program,150),params.docTypes||null])
    if(!seen.has(key)){
      if(signal?.aborted || seen.size>=5)return Promise.resolve({programs:[],schools:[],web:[],kb:{chunks:[],structured:[]},context:{补查状态:'本轮检索已结束，请依据已返回的资料回答。'}})
      seen.set(key,research(params))
    }
    return seen.get(key)
  }
  return {find,preflight:()=>online || shouldResearch(base) ? find() : Promise.resolve(null)}
}

module.exports={researchForTurn,webRequest,lookupWeb,requiresSupplement,brief,contextQuery,shouldResearch}
