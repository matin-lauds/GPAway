'use strict'
const {graduateSearch,topicsFor,clean}=require('./graduate-index')
const {searchSharedKnowledge}=require('./kb-search')
const {minorClause}=require('./matins-graduate-roadmap')
const {summarize,text}=require('./matins-graduate-facts')

const empty={programs:[],schools:[]}
const namedDegree=/硕士|碩士|博士|研究生|\b(?:masters?|msc|mba|mfin\w*|mphil|phd|llm|ms|ma)\b/i
const namedSchool=/大[学學]|[学學]院|\b(?:[Uu]niversity|[Cc]ollege|[Ii]nstitute)\b|\b[A-Z]{2,8}\b/
const official=/(?:查|核[实實对對]|[访訪][问問]|搜|参考|參考|根据|根據|看|按|[对對]照).{0,25}(?:官[网網]|官方(?:主[页頁]|[网網](?:站|[页頁])|[资資]料))|官[网網].{0,6}(?:核[实實对對]|查|看)|\b(?:verify online|look (?:it )?up online|(?:check|search|use|read|look (?:up|at)|browse|visit|verify|consult|review|according to|compare (?:.{1,50} )?(?:with|against|to)|based on|from) .{0,70}?(?:website|university site|official (?:site|page|sources?|(?:course |admissions? |entry |program(?:me)? )?requirements?)))\b/i
const offline=/(?:不要|不用|不需|先别|别|无需|禁止).{0,8}(?:[联聯上][网網]|官[网網]|官方[网網](?:站|[页頁])|[搜查][网網])|[离離][线線]|[只仅僅].{0,5}站[内內]|\b(?:offline|no (?:web|internet|browsing)|without (?:browsing|searching|going online)|(?:do not|don['’]?t|never) (?:browse|search|check|visit|go online|look (?:up|at)|use the web|access))\b/i

function focus(q){
  let value=q.replace(/https?:\/\/\S+|\S+@\S+|\S+\.(?:pdf|docx?|png|jpe?g|xlsx?)\b/ig,' ')
    .replace(/\b(?:GPA|SAT|GRE|GMAT|IELTS|TOEFL|WKU)\b|\b[A-Z]{2,7}[* -]?\d{4}(?:\*\w+)?\b/gi,' ')
  if(/\bminors?\b|[辅輔]修/i.test(value)){
    const clause=minorClause(value)
    if(clause&&clause!==value)value=value.replace(clause,' ')
  }
  return value.slice(0,1200)
}
function matched(program,q){
  const query=clean(q),name=clean(program.name)
  const acronym=String(program.degree||'').match(/\(([A-Z]{2,12})\)/)?.[1]||program.degree
  if(name.length>=5&&query.includes(name))return true
  if(acronym&&acronym.length>=4&&!/^(?:master\w*|doctoral|phd|msc|mba|mphil)$/i.test(acronym)&&
    (' '+query+' ').includes(' '+clean(acronym)+' '))return true
  const topics=topicsFor(q)
  const target=topicsFor(program.name)
  return topics.some(t=>target.includes(t))
}
// graduateSearch matches text in memory. Its RPC sends only directory/page IDs.
// The secondary published KB receives catalog-controlled names and topics only.
async function indexed(env,q){
  if(!q.trim())return empty
  const result=await graduateSearch(env,{query:q,limit:4,preferNamed:true}).catch(()=>empty)
  return {...result,programs:result.programs.filter(p=>matched(p,q))}
}
async function fallback(env,school,q,year){
  const terms=topicsFor(q)
  if(!terms.length)return
  const kb=await searchSharedKnowledge(env,{institution:school.en,query:[school.en,...terms].join(' '),
    authorizedProviders:[],limit:12}).catch(()=>null)
  const names=[clean(school.en),clean(school.name)]
  const rows=kb?.structured?.filter(r=>r.verification_status==='verified'&&names.includes(clean(r.institution))
    &&clean(r.program_name).length>6&&clean(q).includes(clean(r.program_name))
    &&(!year||String(r.applicable_year)===year)&&text(r.gpa_requirement_raw))
  if(!rows?.length||new Set(rows.map(r=>[r.program_name,r.applicable_year,r.gpa_requirement_raw].join('|'))).size!==1)return
  const row=rows[0]
  return {school:school.name,schoolEn:school.en,name:text(row.program_name),academic:text(row.gpa_requirement_raw),
    intake:text(row.applicable_year),references:[],domains:[]}
}
async function resolve(env,question,prior){
  let q=focus(question),data=await indexed(env,q)
  const explicit=!!(namedDegree.test(q)||topicsFor(q).length)
  // An explicit new school or degree wins. Never use an assistant's suggestions
  // as the student's target, even when they contain a more precise program name.
  if(prior&&!explicit&&!data.programs.length&&(data.schools.length||!namedSchool.test(q))){
    const before=focus(prior),earlier=await indexed(env,before)
    if(!data.schools.length||data.schools.length===1&&earlier.schools.length===1&&earlier.schools[0].id===data.schools[0].id){
      data=earlier
      q=before
    }
  }
  const school=data.schools.length===1?data.schools[0]:null
  const year=q.match(/(20\d\d)\s*(?:年?[秋春夏冬]季?)?\s*(?:入[学學]|intake|entry|admissions?)|(?:intake|entry)\s*(?:in |of )?(20\d\d)/i)?.slice(1).find(Boolean)
  const program=school&&(data.programs.length===1?data.programs[0]:
    !data.programs.length&&explicit?await fallback(env,school,q,year):null)
  return {program,school,year,choices:data.programs.map(p=>text(p.name)).slice(0,3)}
}
async function evidence(target,question,signal,lang){
  const facts=await checkListing(target,question,signal,lang)
  if(!facts.correctYear||signal?.aborted)return facts
  const regulations=require('./matins-graduate-regulations').match(target)
  return regulations?{...facts,regulations}:facts
}
async function checkListing({program,school,year},question,signal,lang){
  const check=official.test(question)&&!offline.test(question)
  const correctYear=!year||String(program.intake||'').includes(year)
  const stored=correctYear?summarize(program,null,lang):{required:[],preferred:[],other:[],curriculum:[]}
  const result={...stored,verified:false,check,correctYear,sources:[]}
  if(!check||signal?.aborted||!program.domains?.length)return result
  // Keep course matches (including highlights derived from the user's words),
  // profile, term selections and prior turns out of the verification boundary.
  const {id,pid,name,degree,field,intake,school:cn,schoolEn,domains,references,supplements}=program
  const publicProgram={id,pid,name,degree,field,intake,school:cn,schoolEn,domains,references,supplements}
  const publicSchool={id:school.id,name:school.name,en:school.en,domains:school.domains}
  // Live verification is optional, including module initialization and page interpretation.
  let phase='load',sources=[]
  try{
    const {verify,publishedLink}=require('./matins-official-evidence')
    phase='verify'
    sources=publishedLink(publicProgram,publicSchool)
    const live=await verify({program:publicProgram,school:publicSchool,signal,year})
    if(signal?.aborted)return result
    if(!live?.verified||!correctYear||!Array.isArray(live.sources)||!live.sources.length||
      live.sources.some(s=>typeof s?.url!=='string'))return {...result,sources}
    // Never promote a partial or malformed extraction to verified requirements.
    const lists=[live.required,live.preferred,live.alternatives,live.curriculum]
    if(lists.some(rows=>rows!=null&&(!Array.isArray(rows)||rows.some(row=>typeof row!=='string'))))return {...result,sources}
    if(!live.required?.length&&!live.preferred?.length&&!live.alternatives?.length)return {...result,sources:live.sources}
    phase='summarize'
    const facts=summarize(program,live,lang)
    if(!facts.academicVerified)return {...result,sources:live.sources}
    return {...facts,verified:true,check,correctYear,asOf:text(live.asOf),sources:live.sources}
  }catch(err){
    if(signal?.aborted)return result
    const code=['ERR_REQUIRE_ESM','MODULE_NOT_FOUND','ERR_MODULE_NOT_FOUND'].includes(err?.code)?err.code:'verification_failed'
    console.warn('[matins] official evidence unavailable',phase,code)
    return {...result,sources}
  }
}
module.exports={resolve,evidence,text,offline}
