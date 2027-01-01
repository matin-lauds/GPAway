'use strict'
const {graduateSearch, looksLikeApplication, clean, topicsFor} = require('./graduate-index')
const {searchSharedKnowledge} = require('./kb-search')
const {searchQuery} = require('./study-search')
const {sanitizeUntrustedText} = require('./kb-parser')
const intent=require('./advisor-intent')
const {practicalCourses,meaningful}=require('./graduate-guidance')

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
const avoidNetwork = q => /不(?:要|用|需|想)?(?:去|再)?(?:[联聯][网網]|上[网網]|搜索[网網][络絡]|[网網]搜)|仅(?:限|用|查)?站内|只(?:用|查)站内|离线回答|offline only|do not (?:browse|search)|no web search/i.test(q)
const publicName = value => String(value||'').normalize('NFKC')
  .replace(/[^\p{L}\p{N} &'-]+/gu,' ').replace(/\s+/g,' ').trim().slice(0,106)

function conciseProgram(p, query, count) {
  const wants = new Set(requestedFields(query).map(([key])=>key))
  const detailed=intent.wantsCourses(query)
  const full=/申请条件|入学要求|录取要求|申请要求|如何申请|全面介绍|admission requirements/i.test(query)
  const academic=full||detailed||wants.has('academic')||/可否申请|能否申请|能申请|适合申请|can i apply|eligible/i.test(query)
  const info={院校:brief(p.school,140),项目:brief(p.name,180),学位:brief(p.degree,80)}
  const put=(label,value,n,explicit=false)=>{
    const t=brief(value,n)
    if(meaningful(t)&&(!unknown(t)||explicit))info[label]=t
    else if(explicit)info[label]='该项暂无法确认'
  }
  if(intent.wantsRank(query)&&p.rank) {info.排名版本='QS 2027';info.排名=p.rank}
  if(wants.has('intake')||wants.has('deadline')||wants.has('fee'))put('入学批次',p.intake,100,wants.has('intake'))
  if(full||wants.has('duration')){put('学制',p.duration,100,wants.has('duration'));put('授课方式',p.mode,80)}
  if(academic){
    put('学术门槛',p.academic,440,wants.has('academic'))
    if(p.prerequisites!==p.academic)put('先修要求',p.prerequisites,450,wants.has('prerequisites')&&!detailed)
    const extras=(p.supplements||[]).map(s=>[s.year,brief(s.fact,370)]).filter(s=>s[1])
    if(extras.length)info.具体要求补充=extras
  }
  for(const [key,label] of Object.entries({gre:'GRE',gmat:'GMAT',ielts:'IELTS',toefl:'TOEFL',experience:'工作经验',other:'其他要求',deadline:'截止日期'})){
    if(full||wants.has(key)||(key==='other'&&wants.has('materials')))
      put(label,p[key],wants.has(key)?850:240,wants.has(key))
  }
  if(wants.has('deadline')&&meaningful(p.status)&&!unknown(p.status))put('申请状态',p.status,95)
  if(full||wants.has('fee')){
    if(p.amountKind!=='unknown'&&meaningful(p.fee))info.学费={金额:p.amount||brief(p.fee,180),币种:p.currency,计价口径:brief(p.feeBasis),核对日:p.feeChecked}
    else if(wants.has('fee'))info.学费='该项目对应学费暂无法确认'
    if(p.feeReferences?.length&&wants.has('fee')&&p.amountKind==='unknown')
      info.地区参考费用非项目报价=p.feeReferences.slice(0,2).map(r=>[r.category,r.amount,r.currency,r.basis,r.year,brief(r.limitations,90)])
  }
  if(detailed||full){
    const courses=practicalCourses(p,{limit:count>1?3:5,sanitize:brief})
    if(courses.length)info.建议准备课程=courses.map(r=>[r.wkuCode,r.wkuCn,r.wkuEn,r.credits,r.reason.zh,r.targetRequirement||null])
  }
  return info
}

function requiresSupplement(q, grad, kb, verifyPublic=false) {
  if(intent.overviewOnly(q))return verifyPublic
  if(verifyPublic || /最新|今年|目前|本年|是否开放|仍可申请|最新政策|官网|current|latest/i.test(q))return true
  const needed=requestedFields(q)
  const prepOnly=intent.wantsCourses(q)&&!/(?:硬性|必须|必修|官方|官网|明确要求|mandatory|required|official|exact)/i.test(q)&&needed.every(([k])=>['prerequisites','academic'].includes(k))
  if(prepOnly&&grad.programs.some(p=>p.candidates?.length))return false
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
    const query=[site?'site:'+site:'',publicName(school.en),intent.overviewOnly(q)?'university overview':keyword,year,
      wants.length?wants.slice(0,4).join(' '):intent.overviewOnly(q)?'university academic strengths':'graduate admission requirements'].filter(Boolean).join(' ')
    return {query,domains,program:program?.name,school:school.en,year}
  }
  const target=publicSchool(q)
  const topic=topicsFor(q).slice(0,2).join(" ")
  if(target){
    const query=[target,intent.overviewOnly(q)?'university overview':topic,year,...wants.slice(0,4),intent.overviewOnly(q)?'':/博士|PhD/i.test(q)?'PhD admissions':'graduate admissions'].filter(Boolean).join(' ')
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
  if(intent.gpaOnly(query))return false
  if (/不(?:想|考虑|准备|打算|再|会)?(?:读研|留学|考研|申请研究生|申研)/.test(query) && !/大学|费用|截止|招生|奖学金/.test(query))return false
  return looksLikeApplication(query) || /教务|校历|开学|寒假|暑假|交换生|招生|转学|专业介绍|课程大纲|注册时间|奖学金|招生办|官网|大学排名|专业排名|学籍政策|知识库|资料库|学校规定|收费|校车|图书馆|scholarship|academic calendar|application deadline/i.test(query)
}
function contextQuery(question, history) {
  if(intent.gpaOnly(question)||intent.overviewOnly(question))return question
  const prior=history.filter(m=>m.role==='user' && typeof m.content==='string').slice(-2).reverse()
  if(!prior.length || /大学|大學|university|学院|school of|港大|港中文|新国立|格拉斯哥|新南威|牛津|剑桥|[A-Z]{2,6}\b/.test(question.replace(/\b(?:GPA|GRE|GMAT|IELTS|TOEFL|QS|WKU)\b/g,'')))return question
  if(!/这|那|它|该|刚才|上述|这个|先修|多少|费用|截止|要求|雅思|换算|学费|几年|奖学金|这个项目|来源|來源|出处|出處|官网链接|官網連結|(?:how |what )?about|what else|tuition|deadline|prerequi/i.test(question))return question
  const last=prior.find(m=>looksLikeApplication(m.content)&&!/^(?:那|这|它|该|what about|how about)/i.test(m.content))||prior.find(m=>looksLikeApplication(m.content))
  return last ? trim(last.content,340)+' '+question : question
}

function privateContext(data) {
  const {programs,schools,web,kb,query}=data
  const overview=intent.overviewOnly(query)
  const rows=overview?[]:programs.map(p=>conciseProgram(p,query,programs.length))
  const packet={}
  if(schools.length)packet.院校=schools.map(r=>intent.wantsRank(query)?[brief(r.name,100),brief(r.en,140),r.country,'QS 2027',r.rank]:[brief(r.name,100),brief(r.en,140),r.country])
  if(rows.length)packet.项目=rows
  // Project pages already carry scoped evidence. Never mix old/general chunks
  // and other schools into a named program, and never report search counts.
  if(!overview&&!rows.length&&!schools.length){
    const docs=kb.chunks.slice(0,3).map(c=>[brief(c.applicable_year,70),brief(c.content,600)]).filter(row=>row[1])
    if(docs.length)packet.相关事实=docs
    const matches=kb.structured.slice(0,5).map(v=>[brief(v.institution,90),brief(v.program_name,115),brief(v.applicable_year,40),brief(v.course_code,35),brief(v.wku_candidate_code,35),brief(v.gpa_requirement_raw),brief(v.payload?.rationale,140)])
    if(matches.length)packet.相关课程事实=matches
  }
  if(web.length)packet.公开信息=web.map(r=>({title:r.title,excerpt:r.excerpt}))
  if(JSON.stringify(packet).length>8800){
    if(packet.相关事实)packet.相关事实=packet.相关事实.slice(0,1)
    if(packet.公开信息)packet.公开信息=packet.公开信息.slice(0,2)
  }
  while(JSON.stringify(packet).length>9200&&packet.项目?.length>1)packet.项目.pop()
  return packet
}

// One cache per chat turn. A model may refine a program query but cannot use arbitrary terms for web searches.
function researchForTurn(env,{question,history=[],deferWeb=false,privateTurn=false,publishedOnly=false,authorizedProviders=[],emitStep,signal}={}) {
  const base=contextQuery(question,history)
  // The inferred topic can include an earlier turn. Never reuse a private
  // admission profile as an embedding or public query on a brief follow-up.
  if(base!==question&&intent.privateTurn(base,[]))privateTurn=true
  const seen=new Map(),webSearches=new Map()
  // A signed-in undergraduate may ask about a program and their grades
  // together. Match the published directory locally. Only page IDs travel to
  // storage; no embedding, public search or model-supplied URL is permitted.
  const allowed=!publishedOnly && !privateTurn && authorizedProviders.includes('deepseek') && !avoidNetwork(question)
  const privateOnly=(privateTurn&&!publishedOnly) || intent.gpaOnly(question)
  const offlineResult=()=>({schools:[],programs:[],topics:[],web:[],kb:{chunks:[],structured:[],sources:[]},webStatus:'无需补查',context:{}})
  async function research({institution='',program='',query=base,docTypes=null,verifyPublic=false,localOnly=false}={}) {
    const effective=trim(query,640) || base
    const overview=intent.overviewOnly(base)
    const application=!intent.gpaOnly(base)&&!overview&&(!!institution||intent.admissions(effective))
    const start={schools:[],programs:[],topics:[]}
    const emptyKb={chunks:[],structured:[],sources:[]}
    if(intent.gpaOnly(base))return {...start,kb:emptyKb,web:[],webStatus:'无需补查',query:base,context:{}}
    emitStep?.({stage:'kb_preflight',label:'正在整理相关信息',status:'running'})
    const grad=(application||overview)?await graduateSearch(env,{query:overview?base:effective,institution:overview?'':institution,program:overview?'':program,limit:3,schoolOnly:overview,userQuery:base}).catch(()=>start):start
    // Direct public-fact lookups construct web requests from verified school
    // names and field names only. A mixed question cannot be embedded as-is.
    const kb=publishedOnly||overview||grad.programs.length||intent.privateTurn(effective,[])?emptyKb:
      await searchSharedKnowledge(env,{query:effective,institution,docTypes,authorizedProviders,limit:6}).catch(()=>emptyKb)
    emitStep?.({stage:'kb_preflight',label:'已整理相关信息',status:'done'})
    let web=[],webStatus='无需补查'
    const missing=!publishedOnly && !localOnly && requiresSupplement(base,grad,kb,verifyPublic)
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
        emitStep?.({stage:'web_search',label:'信息整理完成',status:'done'})
      } else if(!plans.length)webStatus='缺少可安全定位的院校或项目名称，请补充正式校名或项目全名'
      else if(!process.env.DEEPSEEK_API_KEY)webStatus='联网服务暂时不可用'
    } else if(!allowed) webStatus='未联网'
    const data={...grad,web,webStatus,query:base,kb}
    return {...data,context:privateContext(data)}
  }
  function find(params={}) {
    if (privateOnly)return Promise.resolve(offlineResult())
    if(params.query&&params.query!==base&&intent.privateTurn(params.query,[]))params={...params,localOnly:true}
    const key=JSON.stringify([Boolean(params.localOnly), Boolean(params.verifyPublic),trim(params.query||base,640),trim(params.institution,130),trim(params.program,150),params.docTypes||null])
    if(!seen.has(key)){
      if(signal?.aborted || seen.size>=5)return Promise.resolve({programs:[],schools:[],web:[],kb:{chunks:[],structured:[]},context:{补查状态:'本轮检索已结束，请依据已返回的资料回答。'}})
      seen.set(key,research(params))
    }
    return seen.get(key)
  }
  return {
    find,
    get searched(){return webSearches.size>0},
    preflight:()=>!privateOnly && shouldResearch(base) ? find({localOnly:deferWeb}) : Promise.resolve(null)
  }
}

module.exports={researchForTurn,webRequest,lookupWeb,requiresSupplement,brief,contextQuery,shouldResearch,privateContext,conciseProgram}
