'use strict'
const {meaningful}=require('./graduate-guidance')
const {brief}=require('./ai-research')
const {grouped,topics}=require('./matins-graduate-subjects')

// Published notes mix entry routes, preferences and general university advice.
// Extract only the clauses we can express faithfully in the student's language.
const text=value=>brief(value,360).replace(/[\x00-\x1F<>\[\]\x60]/g,'').trim()
const unknown=/^未[录查列核披]|^待[确核]|项目页未|尚未|不等于|见学术条件|见项目页|以官网为准|需[另复]核|未明确|另行确认|^TBC|not (?:listed|specified|available|verified)/i
const optional=/非硬性|不要求|不强制|可选|非必[需须]|未要求|not (?:required|mandatory|compulsory)|optional|no .{0,35}required/i
const preferred=/优先|優先|偏好|建议|建議|鼓励|加分|有利|preferred|preferably|recommended|encouraged|desirable|advantage|preference/i
const degree=/本科|学位|學位|学士|學士|2[:.][12]|^一等|bachelor|degree|honours?/i
const work=/工作经验|工作经历|工龄|行业经验|实际经验|\b(?:work|professional|industry|relevant) experience/i
const han=/[\u3400-\u9fff]/
const unique=items=>[...new Set(items.filter(Boolean))]
const subjects=[
  [/计算机|電腦|comput(?:ing|er science)/i,'computing','计算机'],
  [/商科|商务|商学院|business/i,'business','商科'],[/工科|工程|engineering/i,'engineering','工程'],
  [/经济|economics/i,'economics','经济学'],[/统计|statistics/i,'statistics','统计学'],
  [/数学|mathematic/i,'mathematics','数学'],[/金融|finance/i,'finance','金融'],
  [/物理|physics/i,'physics','物理'],[/人文|humanities/i,'humanities','人文'],
  [/社会科学|社科|social science/i,'social science','社会科学'],
  [/定量|量化|quantitative/i,'quantitative studies','定量学科'],
  [/英语|英文|\bEnglish\b/i,'English','英语'],[/语言学|linguistics/i,'linguistics','语言学'],
  [/英语教育|English (?:education|teaching)/i,'English education','英语教育'],
  [/英语语言文学|English (?:language and )?literature/i,'English literature','英语语言文学'],
  [/景观|landscape architecture/i,'landscape architecture','景观建筑'],
  [/建筑|\barchitecture\b/i,'architecture','建筑'],[/设计|\bdesign\b/i,'design','设计'],
  [/艺术|fine arts/i,'art','艺术'],[/历史|\bhistory\b/i,'history','历史'],
  [/心理|psychology/i,'psychology','心理学'],[/教育|education/i,'education','教育学'],
  [/生物|biology/i,'biology','生物学'],[/化学|chemistry/i,'chemistry','化学'],
  [/环境|environmental science/i,'environmental science','环境科学'],
  [/数学含量高|highly mathematical/i,'another mathematics-intensive subject','其他数学基础较强的专业']
]
function translateClause(item,L){
  const areas=subjects.filter(([p,en])=>p.test(item)&&!(en==='education'&&/英语教育|English education/i.test(item)))
    .map(([,en,zh])=>L(zh,en))
  const fields=L(areas.join('、'),new Intl.ListFormat('en',{type:'disjunction'}).format(areas))
  if(/面向.{0,18}(?:很少|有限|很少或无)|(?:little|limited) or no/i.test(item)&&/计算机|computing|computer science/i.test(item))
    return L('项目面向计算机专业训练很少或尚无相关训练的申请者','The program is intended for applicants with little or no formal computing background')
  if(/非相关背景.{0,10}突出能力/.test(item))
    return L('跨专业申请者须展示突出能力，并接受单独评估','Applicants from other fields need to show exceptional ability and are assessed separately')
  if(/或本科.{0,30}Graduate Certificate/i.test(item)&&/GPA/.test(item))
    return L('相关荣誉学士或同等资格，也可凭学士学位及指定研究生证书并达到院系 GPA 要求申请',
      'A related honours degree or equivalent, or a bachelor’s degree plus the specified graduate certificate and departmental GPA')
  const average=item.match(/相关四年本科平均([A-D][+-]?)/)
  if(average)return L('相关专业四年制本科平均 '+average[1]+(item.includes('或')?' 或认可的同等荣誉学位':''),
    'A '+average[1]+' average in a related four-year degree'+(item.includes('或')?' or an equivalent honours qualification':''))
  if(/(?:相关|有关).{1,25}本科及专业背景/.test(item)&&fields)
    return L('相关专业背景包括'+fields,'Relevant backgrounds include '+fields)
  const words=['','one','two','three','four','five','six','seven','eight','nine','ten']
  const term=item.match(/(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:年|years?)/i)?.[1]
  const years=Number(term)||words.indexOf(term?.toLowerCase())
  if(/english|英语/i.test(item)&&/medium of instruction|taught in|language of instruction|english teaching|授课|教学语言/i.test(item)&&
    /non[- ]english|not (?:in |from an )?english|english is not|非英语/i.test(item)){
    const tests=['IELTS','TOEFL'].filter(test=>item.toUpperCase().includes(test)).join('/')
    return L('非英语授课背景需核对'+(tests||'英语成绩')+'要求','Check '+(tests||'English proficiency')+' requirements if taught in another language')
  }
  const references=item.match(/(\d+|one|two|three)\s*(?:(?:academic|professional)\s+)?(?:referees?|references?|letters of recommendation)/i)
  if(references)return L('准备 '+(Number(references[1])||words.indexOf(references[1].toLowerCase()))+' 份推荐材料','Prepare '+references[1]+' references')
  if(years>0&&work.test(item)){
    const track=/\bIT\b|IT行业/.test(item)?'IT ':''
    const paths=[/相关荣誉|related .{0,20}honours/i.test(item)&&L('相关荣誉学位','related honours'),
      ...areas].filter(Boolean).join(L('、',', '))
    const when=paths?L('持'+paths+'等学位申请时，','For '+paths+' degree routes, '):''
    return when+L('核对 '+years+' 年 '+track+'工作经验要求','check the requirement for '+years+' years of '+track+'work experience')
  }
  if(preferred.test(item)&&!degree.test(item)){
    const list=[areas.join(L('、',', ')),/项目|project/i.test(item)&&L('相关项目','related projects'),
      work.test(item)&&L('工作经历','work experience'),/编程|programming/i.test(item)&&L('编程','programming')]
    return list.filter(Boolean).join(L('、',', '))
  }
  if(!degree.test(item))return ''
  const first=/一等(?!以上)|first[- ]class/i.test(item)
  const upper=/2[:.]1|upper second/i.test(item)
  const lower=/2[:.]2|lower second/i.test(item)
  const label=first?L('一等荣誉学士','A first-class honours degree'):
    upper||lower?L('荣誉学士','An honours degree')+' ('+(upper?'2:1':'2:2')+')':
    /bachelor['’]?s? or honours?/i.test(item)?L('学士或荣誉学位','A bachelor’s or honours degree'):
    /良好的?荣誉|good honours?/i.test(item)?L('成绩良好的荣誉学士','A good honours degree'):
    /荣誉|honours?/i.test(item)?L('荣誉学士','An honours degree'):
    /认可|recogni[sz]ed/i.test(item)?L('认可的学士学位','A recognized bachelor’s degree'):
    /本科|学士|bachelor/i.test(item)?L('学士学位','A bachelor’s degree'):''
  if(!label)return ''
  const subject=!fields?(/相关(?:学科|专业|荣誉|本科)|related (?:discipline|field)/i.test(item)?L('（相关学科）',' in a related field'):''):/大量|扎实|substantial|significant/i.test(item)?
    L('，含大量'+fields+'课程',' with substantial coursework in '+fields):
    L('，相关领域包括'+fields,(areas.length===1?' in ':' in a field such as ')+fields)
  return label+subject+(/同等|等值|equivalent/i.test(item)?L('或同等资格',' or equivalent'):'')+
    (/可直接申/.test(item)?L('可直接申请',' is a direct entry route'):'')
}

// Alternatives are disjunctive. Consolidate a shared experience condition
// only across the routes that explicitly include it.
function routeSummary(items,L){
  const groups=new Map()
  for(const raw of items||[]){
    const item=text(raw)
    const years=item.match(/\b(\d+)\s*years?\s+(IT\s+)?(?:industry|professional|work|relevant)\s+experience/i)
    if(work.test(item)&&!years)return ''
    const degree=translateClause(years?item.slice(0,years.index):item,L)
    if(!degree)return ''
    const duration=years?years[1]+L(' 年 ',' years of ')+(years[2]||'')+L('工作经验','work experience'):''
    if(!groups.has(duration))groups.set(duration,[])
    groups.get(duration).push(degree)
  }
  return [...groups].map(([time,degrees])=>{
    const labels=unique(degrees).map(d=>d.replace(/^(A|An) /,s=>s.toLowerCase()))
    const label=labels.join(L('或',' or '))
    if(!time)return label
    const choices=labels.slice(0,-1).join(', ')+', or '+labels.at(-1)
    return labels.length>1?L('以下任一学历加 '+time+'（'+label+'）',time+' plus '+choices):
      label+L('，并具备',' with ')+time
  }).join(L('，或',', or '))
}
function collect(program,live,lang){
  const L=(zh,en)=>lang==='en'?en:zh
  const required=[],preferences=[],other=[],courseGroups=[],fit=[]
  const routes=routeSummary(live?.alternatives,L)
  if(routes)required.push(routes)
  function append(raw,kind){
    const item=text(raw)
    if(!meaningful(item)||unknown.test(item)||/https?:|@|(?:系统|密码|ignore previous)/i.test(item))return
    const grouping=grouped(item,L)
    if(grouping){
      if(!courseGroups.some(g=>g.entry===grouping.entry))courseGroups.push(grouping)
      required.push(grouping.entry)
      return
    }
    const simple=lang==='en'&&!han.test(item)&&item.split(/\s+/).length<=15
    const paraphrase=kind&&/referees?|medium of instruction|english teaching|first.class honours?|recogni[sz]ed bachelor/i.test(item)
    const clause=simple&&!paraphrase?item:translateClause(item,L)||(simple?item:'')
    let value=(clause||(lang!=='en'&&han.test(item)&&item.length<=78?item:'')).replace(/ (?:is|are) required\.?$/i,'')
    if(!value)return
    const deadline=/(?:by|before|prior to) (?:the (?:time|date) of )?(?:enrol+ment|matriculation)|入学[前时]/i
    if(degree.test(item)&&deadline.test(item)&&!deadline.test(value))
      value=value.replace(/[.。]$/,'')+L('（入学前取得）',' by enrolment')
    if(optional.test(item)&&!preferred.test(item))other.push(value)
    else if(kind==='preferred'||preferred.test(item))preferences.push(value)
    else if(/面向|非相关背景|related backgrounds|little or no formal computing|Applicants from other fields/i.test(item+' '+value))fit.push(value)
    else if(kind==='required'||degree.test(item)||work.test(item)||/必须|必須|需具|至少|最低|≥|不低于|\b(?:must|minimum|required|at least)\b/i.test(item)){
      required.push(value)
    }else other.push(value)
  }
  for(const s of live?.required||[])append(s,'required')
  for(const s of live?.preferred||[])append(s,'preferred')
  for(const note of unique([program.academic,program.prerequisites])){
    for(const s of text(note).split(/[；。]/)){
      // Generic institution policies and degree conversions cannot be applied
      // to this individual's credentials as a department-specific requirement.
      if(/授予学校|美国学位|中国大陆|按国别|官方指导|方向也|另行确认|^仅按|录取选择性|一般接受|一般要求/.test(s))continue
      append(s)
    }
  }
  if(!required.some(s=>work.test(s))&&work.test(program.experience)&&!optional.test(program.experience))append(program.experience)
  return {required:unique(required),preferred:unique(preferences),other:unique(other),courseGroups,fit:unique(fit),
    curriculum:unique((live?.curriculum||[]).map(text))}
}

// A page with one general statement cannot verify every condition in the
// dated record. Keep distinct details under their original source date.
// Do not blend competing thresholds or two sets of alternate routes.
function extraDetail(row,confirmed){
  if(confirmed.includes(row))return false
  if(!confirmed.length)return true
  const current=confirmed.join(' ')
  if(work.test(row)&&work.test(current))return false
  if(/\bGPA\b/i.test(row)&&/\bGPA\b/i.test(current))return false
  if(!degree.test(row)||!degree.test(current))return true
  if(work.test(row)&&!work.test(current))return true
  if(/一等|first.class|2[:.][12]|荣誉|honours?/i.test(row)&&!/一等|first.class|2[:.][12]|荣誉|honours?/i.test(current))return true
  if(/graduate certificate|研究生证书|平均|average/i.test(row)&&!/graduate certificate|研究生证书|平均|average/i.test(current))return true
  return subjects.some(([pattern])=>pattern.test(row)&&!pattern.test(current))
}
const material=/^(?:准备|Prepare |Check |非英语授课)|referees?|references?|language of instruction/i
// Use only explicit, positive evidence from the dated listing. Never quote
// general notes, URLs, score conversions or a program-specific cutoff by inference.
function supplementary(program){
  const helpful=['GRE','GMAT'].filter(name=>{
    const note=text(program[name.toLowerCase()])
    return optional.test(note)&&preferred.test(note)&&!unknown.test(note)&&
      !/不建议|不考虑|不接受|not (?:recommended|accepted|considered)/i.test(note)
  })
  const language=/非英语.{0,8}(?:证明|成绩)|非英文.{0,8}(?:证明|成绩)|non[- ]english.{0,50}(?:proof|test)/i.test(text(program.notes))
  return {helpful,language}
}
function summarize(program,live,lang){
  const saved=collect(program,null,lang)
  if(!live)return saved
  const current=collect({},live,lang)
  if(!current.required.some(r=>!material.test(r))&&!current.preferred.length&&!current.fit.length)return {...saved,academicVerified:false}
  const archived={
    required:saved.required.filter(r=>extraDetail(r,current.required)),
    preferred:saved.preferred.filter(r=>{
      const areas=[...topics(r)],confirmed=topics(current.preferred.join(' '))
      return extraDetail(r,current.preferred)&&(!areas.length||areas.some(k=>!confirmed.has(k)))
    }),
    fit:saved.fit.filter(r=>extraDetail(r,current.fit))
  }
  const courseGroups=[...current.courseGroups,...saved.courseGroups.filter(g=>archived.required.includes(g.entry))]
  return {...current,academicVerified:true,archived,courseGroups,
    required:[...current.required,...archived.required],preferred:[...current.preferred,...archived.preferred],fit:[...current.fit,...archived.fit]}
}
function matchingField(student,requirement,L){
  const field=subjects.find(([pattern])=>pattern.test(requirement)&&
    pattern.test([student.majorEn,student.majorZh,student.college].join(' ')))
  return field?L(field[2],field[1]):''
}
function majorMatch(student,criteria){
  if(!student.major)return null
  // An amount of coursework describes the transcript, not the degree title.
  const degrees=criteria.filter(s=>(degree.test(s)||/Relevant backgrounds|相关专业背景/.test(s))&&!work.test(s))
    .map(s=>s.split(/(?:，?含大量|with (?:substantial|significant) coursework in)/i)[0])
  const fields=subjects.filter(([rule])=>degrees.some(s=>rule.test(s)))
  if(!fields.length)return null
  return fields.some(([rule])=>rule.test(student.majorEn+' '+student.majorZh))
}
module.exports={summarize,text,matchingField,material,majorMatch,supplementary}
