'use strict'
const {brotliDecompressSync} = require('node:zlib')
const {supabaseRest} = require('./supabase')
const {comparison}=require('./advisor-intent')

// The first, small directory is scoped to the published version. Do not mix pages across releases.
async function readPages(env, parts, bundle = null) {
  if (!parts.length) return new Map()
  const response = await supabaseRest(env, '/rest/v1/rpc/gpaway_graduate_pages', {
    method:'POST', body:{p_parts:parts, p_bundle:bundle}
  })
  if (!response.ok) throw Error('Graduate index unavailable')
  const rows = await response.json()
  if (!Array.isArray(rows) || rows.length > parts.length) throw Error('Invalid graduate index')
  const out = new Map()
  for (const row of rows) {
    if (!parts.includes(row.part) || !/^[a-f0-9]{64}$/.test(row.bundle) || (bundle && bundle !== row.bundle)) continue
    const bytes = Buffer.from(row.payload, 'base64')
    if (!bytes.length || bytes.length > 65536) throw Error('Invalid graduate page size')
    const value = JSON.parse(brotliDecompressSync(bytes, {maxOutputLength:560000}).toString('utf8'))
    out.set(row.part, {bundle:row.bundle, value})
  }
  return out
}

const trim = (value, n = 240) => String(value || '').replace(/\s+/g,' ').trim().slice(0,n)
const clean = value => String(value || '').normalize('NFKC').toLowerCase().replace(/&/g,' and ')
  .replace(/學/g,'学').replace(/國/g,'国').replace(/機/g,'机').replace(/數/g,'数').replace(/碩/g,'硕').replace(/門/g,'门')
  .replace(/軟/g,'软').replace(/經/g,'经').replace(/濟/g,'济').replace(/資/g,'资').replace(/會/g,'会').replace(/計/g,'计')
  .replace(/[^a-z0-9\p{Script=Han}]+/gu,' ').trim()
const names = {
  '麻省理工学院':['MIT','麻省理工'], '斯坦福大学':['Stanford'], '牛津大学':['Oxford'], '剑桥大学':['Cambridge'],
  '伦敦大学学院':['UCL','伦敦大学学院'], '帝国理工学院':['Imperial','ICL','帝国理工','帝国理工大学'],
  '伦敦经济政治学院':['LSE','伦敦政经','伦敦政治经济学院'], '伦敦国王学院':['KCL'], '爱丁堡大学':['Edinburgh','爱大'],
  '曼彻斯特大学':['Manchester','曼大'], '格拉斯哥大学':['Glasgow','格大'], '华威大学':['Warwick'],
  '香港大学':['HKU','港大'], '香港中文大学':['CUHK','港中文','港中大'], '香港科技大学':['HKUST','港科大','港科技'],
  '香港城市大学':['CityU','港城大'], '香港理工大学':['PolyU','港理工'], '香港浸会大学':['HKBU','港浸会'],
  '新加坡国立大学':['NUS','新国立','新加坡国大'], '南洋理工大学':['NTU','南洋理工'],
  '悉尼大学':['USYD'], '墨尔本大学':['UniMelb','墨大'], '新南威尔士大学':['UNSW','新南威尔士','新南','UNSW Sydney'],
  '澳大利亚国立大学':['ANU','澳国立'], '多伦多大学':['Toronto','UofT','多大'],
  '不列颠哥伦比亚大学':['UBC','英属哥伦比亚大学'], '麦吉尔大学':['McGill'],
  '加州大学伯克利分校':['UCB','伯克利','UC Berkeley','Berkeley'], '加州大学洛杉矶分校':['UCLA'],
  '纽约大学':['NYU','纽大'], '宾夕法尼亚大学':['UPenn','宾大'], '哥伦比亚大学':['哥大','Columbia University'],
  '卡内基梅隆大学':['CMU','卡内基梅隆'], '南加州大学':['USC','南加大'], '密歇根大学安娜堡分校':['UMich'],
  '东京大学':['UTokyo','东京大学'], '清华大学':['Tsinghua','清华'], '北京大学':['PKU','北大'],
  '苏黎世联邦理工大学':['ETH Zurich','ETH','苏黎世联邦理工学院'], '洛桑联邦理工学院':['EPFL']
}
const terms = [
  ['data science', /数据科学|資料科學|\b(?:ds|data science)\b/i],
  ['data analytics', /数据分析|資料分析|數據分析|\bdata analytics\b/i],
  ['computer science', /计算机科学|计算机(?!视觉)|電腦科學|电脑科学|\b(?:cs|computer science|mscs|computing)\b/i],
  ['artificial intelligence', /人工智能|人工智慧|\b(?:ai|artificial intelligence)\b/i],
  ['machine learning', /机器学习|\bmachine learning\b/i],
  ['information systems', /信息系统|资讯系统|\binformation systems?\b/i],
  ['software engineering', /软件工程|\bsoftware engineering\b/i],
  ['electrical engineering', /电子工程|电气工程|\b(?:electrical engineering|ece|eee)\b/i],
  ['business analytics', /商业分析|商务分析|商業分析|\b(?:business analytics|msba|ba)\b/i],
  ['financial engineering', /金融工程|\b(?:financial engineering|mfe)\b/i],
  ['quantitative finance', /量化金融|定量金融|\bquantitative finance\b/i],
  ['financial mathematics', /金融数学|\bfinancial mathematics\b/i],
  ['financial technology', /金融科技|金科|\b(?:fintech|financial technology)\b/i],
  ['finance', /金融(?!工程|科技|数学)|财务|\b(?:finance|msf)\b/i],
  ['management', /管理(?!学位)|\b(?:management|mim)\b/i],
  ['accounting', /会计|\baccounting\b/i],
  ['economics', /经济学?|计量经济|\beconomics\b/i],
  ['marketing', /市场营销|行销|\bmarketing\b/i],
  ['business administration', /工商管理|\b(?:mba|business administration)\b/i],
  ['statistics', /统计学?|\bstatistics\b/i],
  ['mathematics', /(?<!金融)数学|\b(?:maths?|mathematics)\b/i],
  ['biotechnology', /生物技术|\bbiotechnology\b/i],
  ['architecture', /建筑|\barchitecture\b/i],
  ['education', /教育|\beducation\b/i],
  ['law', /法律|法学|\b(?:law|llm)\b/i],
  ['psychology', /心理学?|\bpsychology\b/i],
  ['public health', /公共卫生|\bpublic health\b/i],
  ['cyber security', /网络安全|信息安全|\bcyber ?security\b/i],
  ['mechanical engineering', /机械工程|\bmechanical engineering\b/i],
  ['civil engineering', /土木工程|\bcivil engineering\b/i],
  ['international relations', /国际关系|\binternational relations\b/i],
  ['supply chain', /供应链|\bsupply chain\b/i],
  ['human resources', /人力资源|\bhuman resources?\b/i]
]
const topicsFor = query => {
  const q = clean(query)
  return terms.filter(([,pattern]) => pattern.test(q)).map(([name]) => name)
}
const wordMatch = (s, term) => /[\u3400-\u9fff]/.test(term) ? s.includes(term) :
  new RegExp('(?:^|[^a-z0-9])' + term + '(?:$|[^a-z0-9])').test(s)
function schoolMatches(query, records) {
  const q=clean(query)
  const found=[]
  for(const school of records) {
    const cn=clean(school[2].split(/[（(]/)[0])
    const en=clean(school[3].split(/[（(]/)[0]).replace(/^the /,'')
    const short=cn.replace(/大学$/,'')
    const aliases=[cn,en,...(names[cn]||[]).map(clean)]
    if(short.length>=2 && !['香港','新加坡','中国','美国','国立','城市','理工','科技','纽约','東京','伦敦','中文'].includes(short)) aliases.push(short)
    if (/^university of [a-z ]+$/.test(en) && en.length>=20) aliases.push(en.slice(14))
    for (const match of school[3].matchAll(/\(([A-Z]{3,8})\)/g)) aliases.push(clean(match[1]))
    const term=aliases.filter(k=>k && wordMatch(q,k)).sort((a,b)=>b.length-a.length)[0]
    if (term) found.push({school,term,position:q.indexOf(term)})
  }
  return found.filter(x=>!found.some(y=>x!==y && y.term.length>x.term.length && y.term.includes(x.term) &&
    !q.replace(y.term,'').includes(x.term))).sort((a,b)=>a.position-b.position || b.term.length-a.term.length).slice(0,4)
}

function explicitProgram(q,row){
  const name=clean(row[0]),degree=clean(row[1])
  if(name.length>=10&&wordMatch(q,name))return 3
  // Official short titles/acronyms such as MSc(FTDA), not generic 'Master'.
  const acronym=String(row[1]||'').match(/\(([A-Z]{2,12})\)/)?.[1] || (/^[A-Z][A-Za-z]{4,15}$/.test(row[1]||'')&&!/master|doctor|bachelor/i.test(row[1])?row[1]:null)
  if(acronym && wordMatch(q,clean(acronym)))return 3
  const bare=name.replace(/^(?:(?:msc|ms|ma|master(?:s)?|phd|science|of|in) )+/,'').replace(/ (?:(?:full|part) time|msc|ms|ma|phd|mphil)$/,'')
  // A distinctive multi-word subject can identify an exact program even when
  // the degree prefix is omitted; one generic topic is not an exact match.
  if(bare.split(' ').filter(w=>!['and','of','in','the','for'].includes(w)).length>=3 && wordMatch(q,bare))return 2
  if(degree&&degree.length>6&&degree!==name&&wordMatch(q,degree)&&wordMatch(q,bare))return 2
  return 0
}
const level = q => /\b(?:ph ?d|doctor(?:al|ate)?)\b|博士/.test(q) ? 'doctor' :
  /\b(?:master\w*|msc|ma|ms|mba|llm|mfin)\b|硕|研究生/.test(q) ? 'master' : ''
const generic = /^(?:the|and|of|for|in|at|to|a|i|am|my|is|what|how|when|are|can|do|does|this|programme?s?|ms|ma|msc|master\w*|phd|degree|application|admissions?|apply|entry|fees?|tuition|requirements?|prerequisites?|deadline|gre|gmat|gpa|ielts|toefl|202\d|fall|spring|full|time|university|school|college|department|an|with|from|as|international)$/
function scoreProgram(q, row, topics, words, wanted) {
  const name = clean(row[0]), field=clean(row[2])
  const value = clean(row[1]+' '+row[0])
  if (!name) return 0
  const actual = level(value)
  if (wanted && actual && actual!==wanted) return 0
  if (wanted==='master' && /非硕士|\b(?:pgd|pgdip|certificate|bachelor|phd)\b/.test(value)) return 0
  const bare = name.replace(/^(?:(?:msc|ms|ma|master(?:s)?|phd|bsc|mphil|sloan|science|of|in) )+/,'')
    .replace(/ (?:(?:full|part) time|msc|ms|ma|phd|mphil)$/,'')
  let score = name.length>=4 && wordMatch(q,name) ? 90 : bare.length>=4 && wordMatch(q,bare) ? 55 : 0
  const matches=topics.filter(topic=>wordMatch(name,topic) || (topic==='finance'&&/\bfinancial\b/.test(name)) ||
    (topic==='computer science'&&/\bcomputing\b/.test(name)) ||
    terms.some(([t,pattern])=>t===topic&&pattern.test(name)))
  if (topics.length && matches.length) {
    score+=matches.length*30
    if(matches.length===topics.length)score+=35
    else if (matches.length<topics.length) score*=0.44
    if(topics.includes(bare))score+=40
  }
  if(!score && topics.some(t=>wordMatch(field,t)))score=6
  for(const token of words)if(wordMatch(name,token))score+=9
  if(!score)return 0
  if(wanted===actual || (!wanted&&actual==='master'))score+=10
  if(!wanted && actual==='doctor')score-=5
  if(/\b(?:joint|dual|combined|stream|specialisation|part time|sjtu)\b/.test(name)&&!q.includes(name))score-=4
  return score-Math.min(4,name.length/60)
}

const regions=[
  [/英国|英國|\buk\b|united kingdom/,'United Kingdom'], [/美国|\busa?\b|united states/,'United States'],
  [/澳洲|澳大利亚|australia/,'Australia'], [/新加坡|singapore/,'Singapore'],
  [/加拿大|canada/,'Canada'], [/香港|hong kong/,'Hong Kong'], [/日本|japan/,'Japan'],
  [/瑞士|switzerland/,'Switzerland'], [/德国|germany/,'Germany'], [/荷兰|netherlands/,'Netherlands']
]
const looksLikeApplication = text => /硕士|碩士|读研|考研|留学|留學|申研|申请|申請|研究生|博士|院校|大学|大學|学费|學費|先修|雅思|托福|录取|入学|港中文|港大|港科大|格拉斯哥|牛津|剑桥|新国立|新南威尔士|温肯对照|排名|\b(?:qs\s*20\d\d|admissions?|msc|phd|tuition|prerequisite\w*|graduate|university|master\w*|ielts|toefl|gmat|gre|nus|unsw|hku|mit|ucl|cuhk|lse|ntu|hkust)\b/i.test(text)
function unpack(page,index,wku,school,fees,q) {
  const [dict,maps,entries]=page
  const [fields,links,indices,supplements,flags]=entries[index]
  const [name,degree,field,intake,duration,mode,checked,quality,notes,status,academic,prerequisites,gre,gmat,ielts,toefl,
    experience,other,deadline,fee,amount,amountKind,currency,feeBasis,feeChecked]=fields.map(i=>dict[i])
  const requirements=new Set(), candidates=[], seen=new Set()
  const requested=q.replace(/[^a-z0-9]/g,'')
  for (const i of indices) {
    const [code,requirement,strength,reason,mappingStatus,date,detail,source,requirementUrl]=maps[i].map(n=>dict[n])
    if (requirement) requirements.add(trim(requirement,220))
    if (!code || !wku[code] || seen.has(code+'|'+requirement)) continue
    seen.add(code+'|'+requirement)
    const [cn,en,credits]=wku[code]
    const highlighted=requested.includes(clean(code).replace(/ /g,'')) || (cn && q.includes(cn))
    candidates.push({code,cn,en,credits,requirement:trim(requirement),strength:trim(strength,120),reason:trim(reason,190),
      status:trim(mappingStatus,120),date,detail,source,requirementUrl,highlighted})
  }
  candidates.sort((a,b)=>Number(b.highlighted)-Number(a.highlighted))
  const references=links.map(([role,url])=>({role:dict[role],url:dict[url]}))
  return {name,degree,field,intake,duration,mode,checked,quality,notes,status,academic,prerequisites,gre,gmat,ielts,toefl,
    experience,other,deadline,fee,amount,amountKind,currency,feeBasis,feeChecked,
    school:school[2],schoolEn:school[3],rank:school[1],country:school[4],domains:school[8],
    requirements:[...requirements],candidates,references,flags,
    supplements:supplements.map(([role,year,date,fact,url])=>({role,year,date,fact,url})),
    feeReferences:fees.map(([category,amount,currency,basis,year,admission,exam,url,limitations])=>
      ({category,amount,currency,basis,year,admission,exam,url,limitations}))}
}

// One directory, selected schools' program lists and only the best matching detail pages.
// In a personal fit check, "compare" can refer to the student's background.
// A shorter title nested in another only counts as an additional target if
// the student also names that degree separately.
function namedTitles(rows,q) {
  const found=rows.map(m=>({m,title:clean(m.row[0])})).filter(({title})=>title.length>=5&&wordMatch(q,title))
  return found.filter(({title})=>{
    let rest=q
    for(const other of found){
      if(other.title.length>title.length&&wordMatch(other.title,title))rest=rest.replaceAll(other.title,' ')
    }
    return wordMatch(rest,title)
  }).map(({m})=>m)
}

async function graduateSearch(env,{query, institution='', program='', limit=3, requiredBundle=null,schoolOnly=false,userQuery=query,preferNamed=false}={}) {
  const empty={programs:[],schools:[],topics:[]}
  if(!env?.serviceKey)return empty
  const directory=(await readPages(env,['schools'],requiredBundle)).get('schools')
  if(!directory)return empty
  const {bundle,value:records}=directory
  const focused=trim(program,160)
  // Do not mistake a WKU course prefix such as MATH 3415 for the target degree.
  const q=clean((focused || trim(query,1200)).replace(/\b[A-Z]{2,6}[* -]?\d{4}(?:\*\w+)?\b/gi,' '))
  const userQ=clean(trim(userQuery,1200).replace(/\b[A-Z]{2,6}[* -]?\d{4}(?:\*\w+)?\b/gi,' '))
  const topics=topicsFor(q)
  let matches=schoolMatches(userQuery,records)
  if(!matches.length)matches=schoolMatches(institution||query,records)
  if (!matches.length && institution) matches=schoolMatches(query,records)
  const region=regions.find(([pattern])=>pattern.test(clean(query)))?.[1]
  if(!matches.length && region && topics.length && !institution && !/大学|大學|university/i.test(query)) {
    matches=records.filter(s=>s[4].includes(region)).slice(0,6).map(school=>({school,term:''}))
  }
  if(!matches.length) return {...empty,topics}
  const schools=matches.map(({school:s})=>({id:s[0],name:s[2],en:s[3],rank:s[1],country:s[4],count:s[7],domains:s[8]}))
  if(schoolOnly)return {...empty,schools,topics}
  const named=matches.reduce((s,m)=>m.term?s.replace(m.term,' '):s,q)
  const words=[...new Set((named.match(/[a-z]{3,}/g)||[]).filter(t=>!generic.test(t)))].slice(0,12)
  const wanted=level(q)
  const summaries=await readPages(env,matches.map(m=>'s-'+m.school[0]),bundle)
  const ranked=[]
  for(const {school} of matches) {
    const block=summaries.get('s-'+school[0])
    if(!block)continue
    const [list,fees]=block.value
    const multi=comparison(userQuery)
    const rows=list.map(row=>({school,row,fees,exact:explicitProgram(userQ,row)?10+explicitProgram(userQ,row):explicitProgram(q,row),score:scoreProgram(q,row,topics,words,wanted)}))
      .filter(m=>m.score>0||m.exact).sort((a,b)=>b.exact-a.exact||b.score-a.score)
    if(!rows.length)continue
    if(preferNamed&&matches.length===1){
      const titles=namedTitles(rows,userQ)
      if(titles.length){ranked.push(...titles.slice(0,4));continue}
    }
    const best=rows[0]
    const minScore=best.score*(multi?0.55:0.84)
    const selected=best.exact&&!multi?rows.filter(m=>m.exact===best.exact).slice(0,1):
      rows.filter(m=>m.exact||m.score>=Math.max(1,minScore)).slice(0,matches.length>1?1:multi?3:2)
    ranked.push(...selected)
  }
  const take=Math.max(1,Math.min(4,Number(limit)||3))
  const chosen=ranked.slice(0,take)
  const programs=[]
  if(chosen.length) {
    const key=m=>'p-'+m.school[0]+'-'+m.row[3]
    const blocks=await readPages(env,[...new Set([...chosen.map(key),'wku'])],bundle)
    for(const m of chosen) {
      const value=blocks.get(key(m))?.value
      if(!value)continue
      const info=unpack(value,m.row[4],blocks.get('wku')?.value||{},m.school,m.fees,clean(query))
      if(info.name===m.row[0])programs.push(info)
    }
  }
  return {programs,schools,topics}
}
module.exports={graduateSearch,schoolMatches,looksLikeApplication,topicsFor,clean}
