'use strict'

const {extract}=require('./matins-constraints')
const catalog=require('./keanwise-catalog')
const {canonicalTerm}=require('../../assets/term-planner-store')
const {classify,courseChoices}=require('./keanwise-requisites')

// A request for the official requirements can be answered directly without
// looking at any student data or relying on the model's remembered catalog.
const topic=/先修|先[决決]|前置[课課]|同修|共修|并修|並修|\b(?:pre|co)[- ]?req(?:uisite)?s?\b/i
const other=/先修(?:[读讀]|完|了|一下)|(?:我|[应應][该該])先修哪|建[议議]|推[荐薦]|[优優]先修|[学學]分|[课課]表|[时時][间間]|成[绩績]|修[过過]|已修|能[否选選]|符合|[满滿]足|[资資]格|重修|[帮幫]我排|排[课課]|[选選][课課]|[规規][划劃]|[专專][业業]|申[请請研]|读研|研究生|[硕碩]士|博士|[毕畢][业業]|要求之外|[别別不]查|不要|为[什甚]么|為什麼|[讲講]解|分析|比[较較]|[区區][别別]|\b(?:credit\w*|grade\w*|eligib\w*|schedule|admissions?|qualif\w*|should|recommend\w*|apply|graduate|master'?s|major|compare|explain|have I|can I|why|don['’]t|do not)\b/i
const termCode=/^20\d\d(?:SP|SU|S1|S2|FA|WB|WI)W?$/
function parse(text) {
  if (text.length>180 || !topic.test(text) || other.test(text)) return null
  const {term,courses}=extract(text)
  if (courses?.length!==1) return null
  const chunks=courses[0].split('*')
  const sectionNumber=chunks[2]
  const course=sectionNumber?chunks[0]+' '+chunks[1]:chunks[0]
  return {course,sectionNumber,term}
}
const followUp=/^(?:那|[换換]成|what about |how about )?\s*(W[A-Z]{0,3}\d{1,3}[A-Z]?|通用(?:要求)?|[课課]程[级級](?:要求)?|the course|general requirements)(?:[ 呢吗嗎?？。.!]|的先修[课課]?)*$/i
function request(text,history=[]) {
  const direct=parse(text)
  if(direct) return direct
  // A short follow-up can switch between the previous course and one class.
  // Never infer a course from a model answer or a different conversation.
  const m=text.trim().match(followUp)
  if(!m)return null
  for(const turn of history.slice(-12).reverse()) {
    if(turn.role!=='user')continue
    const content=typeof turn.content==='string'?turn.content.trim():''
    if(content && content.length<=180 && followUp.test(content))continue
    const prev=parse(content)
    if(!prev)return null
    return {...prev,sectionNumber:/^W/i.test(m[1])?m[1].toUpperCase():undefined}
  }
  return null
}

async function answer(text,history,browsingTerm,lang,lookup) {
  if (text.length>180) return null
  const query=request(text,history)
  if (!query || lookup(query.course)?.code!==query.course) return null
  const local=(zh,en)=>lang==='en'?en:lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(zh):zh
  const {course,sectionNumber}=query
  const target={course}
  if(sectionNumber) {
    const term=query.term||canonicalTerm(typeof browsingTerm==='string'?browsingTerm:'')
    if(!termCode.test(term))return {reply:local(
      course+' '+sectionNumber+' 是哪个学期的班？请给出年份、学期和校区，我就能核对本班的要求。',
      'Which year, term and campus should I use for '+course+' '+sectionNumber+'? Requirements may differ by section.')}
    Object.assign(target,{term,sectionNumber})
  }
  let row
  try { row=await catalog.getRequisites(target) } catch {}
  const head=sectionNumber?course+' '+sectionNumber+' · '+target.term:course+' · '+local('课程通用要求','General course requirements')
  if(!classify(row).verified || row.courseCode!==course ||
    (sectionNumber ? (row.scope!=='section'||row.sectionNumber!==sectionNumber||row.termCode!==target.term) : row.scope!=='course'||row.termCode||row.sectionId)){
    return {reply:head+'\n'+local('暂时无法核实 KeanWISE 的要求，请稍后再试或打开站内课程详情核对。',
      'I cannot verify the KeanWISE requirements yet. Retry later or open the course details in GPAway.')}
  }
  const lines=['KeanWISE · '+head]
  if(row.overridesCourse)lines.push(local('KeanWISE 为这个班单独设置了要求。','KeanWISE lists separate rules for this section.'))
  if(!row.items.length)lines.push(local('KeanWISE 在这里未列出先修或同修要求。','KeanWISE lists no prerequisites or corequisites here.'))
  const kinds={prerequisite:local('需先修','Prerequisite'),corequisite:local('需同修','Corequisite'),
    either:local('可先修或同修','Prior or concurrent'),other:local('其他要求','Other requirement')}
  for(const item of row.items){
    const title=item.invalid||item.required!==true?local('请核对','Check'):kinds[item.kind]
    const codes=courseChoices(item.text)
    const value=codes?codes.join(local(' 或 ',' or ')):item.text
    const plainNote=classify({...row,items:[item]}).review.length===0
    lines.push([title,value,!plainNote&&item.note].filter(Boolean).join(' · '))
  }
  if(!sectionNumber)lines.push(local('具体班级可能有不同规定。给我学期和班号，可以再查这个班。',
    'Section rules may differ. Send me the term and section number to check a specific class.'))
  return {reply:lines.join('\n'),sources:[{type:'catalog',title:'KeanWISE · '+head}]}
}
module.exports={request,answer}
