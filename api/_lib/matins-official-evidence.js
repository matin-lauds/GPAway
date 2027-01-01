'use strict'
const dns=require('node:dns/promises')
const net=require('node:net')
const https=require('node:https')
// Use the same CommonJS bundle as the other server routes, including ESM-only dependencies.
const sanitizeHtml=require('./legal-sanitizer.cjs')
const {isPrivateOrReservedIp,validateCustomBaseUrl}=require('./ai-crypto')
const {officialLinks}=require('./graduate-guidance')
const {clean}=require('./graduate-index')
const {sanitizeUntrustedText}=require('./kb-parser')

// Server-rendered catalogs can include megabytes of inline application state.
// Bound both the download and the much smaller document used for extraction.
const maxBytes=8*1024*1024,maxTextBytes=1024*1024
const roles=['program','admission']
const isDomain=d=>typeof d==='string'&&d.length<=253&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)
  &&!/^(?:ac|edu|org|com|co|gov)\.[a-z]{2}$/.test(d)
function canonical(raw){
  if(typeof raw!=='string'||raw.length>800||!/^https:\/\/[a-z0-9.-]+\//.test(raw)||!validateCustomBaseUrl(raw).ok)return false
  const u=new URL(raw)
  if(u.href!==raw||u.port||u.hash||raw.includes('#')||!isDomain(u.hostname)||net.isIP(u.hostname)||
    !/^\/[a-zA-Z0-9/_.~+()-]*$/.test(u.pathname)||u.searchParams.size>4)return false
  // Only simple, catalog-owned routing parameters. Encoded links, signed URLs,
  // access tokens and user identifiers have no place in a public page request.
  if(u.search&&!/^\?[a-zA-Z0-9_=-]+(?:&[a-zA-Z0-9_=-]+)*$/.test(u.search))return false
  for(const [key,value] of u.searchParams){
    if(u.searchParams.getAll(key).length!==1)return false
    if(/^(?:program(?:me)?|course|degree|slug|lang)$/i.test(key)&&/^[a-z0-9]{1,30}(?:[-_][a-z0-9]{1,30}){0,20}$/i.test(value))continue
    if(/^(?:mode|year|id|courseid|programmeid|programid)$/i.test(key)&&/^\d{1,8}$/.test(value))continue
    return false
  }
  return true
}
function links(program,school){
  if(!school?.name||!school.en||school.name!==program?.school||school.en!==program.schoolEn||
    typeof program.name!=='string'||!program.name.trim()||!Array.isArray(program.references)||
    !Array.isArray(school.domains)||!Array.isArray(program.domains))return []
  const references=program.references.filter(r=>roles.includes(r?.role)&&canonical(r.url))
    .sort((a,b)=>roles.indexOf(a.role)-roles.indexOf(b.role))
  const approved=domains=>officialLinks({domains:domains.filter(isDomain),references})
  const schoolLinks=new Set(approved(school.domains).map(r=>r.url))
  const pages=approved(program.domains).filter(r=>schoolLinks.has(r.url))
  const first=pages[0],second=pages.find(r=>r.role!==first.role)||pages[1]
  return [first,second].filter(Boolean)
}

// Accept just one permanent canonicalization of the exact catalog path. Build
// the candidate from the vetted URL, never from a Location supplied by a site.
function currentProgram(u,location){
  if(u.search||!/^\/(?:[^/]+\/)+20\d\d\/[^/]/.test(u.pathname))return
  const path=u.pathname.replace(/\/20\d\d\//,'/')
  const url=u.origin+path
  if((location===path||location===url)&&canonical(url))return url
}
// Resolve afresh for each request, reject mixed results and pin the selected
// address while retaining the hostname for TLS. No cookies or socket reuse.
async function readPage(link,signal,canMove){
  if(signal.aborted)return null
  const u=new URL(link.url)
  let stop
  const cancelled=new Promise((_,reject)=>{
    stop=()=>reject(Error('Cancelled'))
    signal.addEventListener('abort',stop,{once:true})
  })
  try{
    const addresses=await Promise.race([dns.lookup(u.hostname,{all:true,verbatim:true}),cancelled])
    if(!addresses.length||signal.aborted)return null
    if(addresses.some(r=>net.isIP(r.address)!==r.family||isPrivateOrReservedIp(r.address)))return {blocked:true}
    const pin=addresses.find(r=>r.family===4)||addresses[0]
    const lookup=(host,opts,done)=>{
      if(host!==u.hostname)return done(Error('Unexpected host'))
      if(opts.all)return done(null,[pin])
      done(null,pin.address,pin.family)
    }
    const options={agent:false,lookup,family:pin.family,autoSelectFamily:false,signal,
      headers:{Accept:'text/html, application/xhtml+xml','Accept-Encoding':'identity'}}
    const response=await Promise.race([cancelled,new Promise((resolve,reject)=>{
      const request=https.get(u,options,res=>{
        const headers=res.headers
        res.on('error',reject)
        res.on('aborted',()=>resolve(null))
        if(canMove&&(res.statusCode===301||res.statusCode===308)){
          const url=currentProgram(u,headers.location)
          resolve(url?{canonical:url}:null)
          res.destroy()
          return
        }
        if(res.statusCode!==200||!/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(headers['content-type'])||
          (headers['content-encoding']||'identity')!=='identity'||Number(headers['content-length'])>maxBytes){
          res.destroy()
          return resolve(null)
        }
        let size=0
        const chunks=[]
        res.on('data',chunk=>{
          size+=chunk.length
          if(size>maxBytes){res.destroy();resolve(null)}
          else chunks.push(chunk)
        })
        res.on('end',()=>resolve({url:link.url,html:Buffer.concat(chunks).toString('utf8')}))
      })
      request.on('error',reject)
    })])
    return response?.canonical?readPage({url:response.canonical},signal,false):response
  }catch{return null}
  finally{signal.removeEventListener('abort',stop)}
}

function paragraphs(html){
  let tags=0
  for(let i=html.indexOf('<');i!==-1;i=html.indexOf('<',i+1))if(++tags>80000)return []
  const stripped=sanitizeHtml(html,{
    allowedTags:['title','h1','h2','h3','h4','h5','h6','p','li','br','div','section','article','tr','td'],
    allowedAttributes:{},nestingLimit:90,
    nonTextTags:['script','style','textarea','option','template','noscript','nav','footer','aside','form','svg','iframe','object','button','select'],
    transformTags:{'*':(tagName,attrs)=>{
      const skip=Object.hasOwn(attrs,'hidden')||attrs['aria-hidden']==='true'||/display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style)||
        /(?:^|[\s_-])(?:navigation|menu|navbar|footer|breadcrumb|cookie|sidebar)(?:$|[\s_-])/i.test([attrs.role,attrs.class,attrs.id].join(' '))
      return {tagName:skip?'nav':tagName,attribs:{}}
    }}
  })
  if(Buffer.byteLength(stripped)>maxTextBytes)return []
  return stripped.replace(/\s+/g,' ').replace(/<(?:h[1-6]|title)>/g,'\n#').replace(/<[^>]+>/g,'\n')
    .replace(/&amp;/g,'&').replace(/&(?:nbsp|#160);/g,' ').replace(/&(?:quot|#39);/g,"'")
    .split('\n').map(s=>s.trim()).filter(Boolean)
}
function matchesProgram(lines,program){
  const name=clean(program.name),forms=[name,name.replace(/[ ]+in[ ]+/g,' ')]
  const track=program.name.match(/\(([^)]+)\)/)?.[1]
  // Some admission pages use the published degree abbreviation and initials
  // of a named track in place of the full title.
  if(track&&/^[A-Z][A-Za-z]{3,12}$/.test(program.degree)){
    const initials=clean(track).split(' ').map(w=>w[0]).join('')
    if(initials.length>=2)forms.push(clean(program.degree)+' in '+initials)
  }
  const names=forms.filter(s=>s.length>=5)
  return lines.some(line=>{
    if(line.length>240)return false
    const heading=clean(line)
    return names.some(n=>heading===n||line.startsWith('#')&&heading.startsWith(n+' ')&&
      /^(?:entry|admission\w*|overview|program(?:me)?|msc|ma|phd|20\d\d|postgraduate|university|course|master)\b/.test(heading.slice(n.length+1)))
  })
}
function extract(html,program){
  const lines=paragraphs(html)
  if(!matchesProgram(lines,program))return null
  const required=[],preferred=[],curriculum=[],alternatives=[]
  let section='',either=false
  for(let line of lines){
    if(line.startsWith('#')||/^(?:entry requirements|admission criteria|entrance requirements|admission requirements|curriculum)\s*:?$/i.test(line)){
      if(section==='entry'&&/first.class honours?|bachelor.s degree|honours? degree/i.test(line)){
        line=line.slice(1)
      }else{
        section=/entry|entrance|admission|eligibility|requirement|criteria|入学|入學/i.test(line)?'entry':
          /curriculum|modules?|what you.ll learn|course content|课程|課程/i.test(line)?'study':''
        continue
      }
    }
    if(line.length>2200||sanitizeUntrustedText(line).injectionDetected)continue
    for(const raw of line.split(/(?<=[.。!?])\s+(?=[A-Z])/)){
      const item=raw.trim().replace(/^\d+[.)]\s*/,'')
      if(/^(?:minimum )?(?:academic|english(?: language)?|entry|admission) requirements?\s*:?$|^(?:this|the) page is updated/i.test(item))continue
      if(item.length<8||item.length>280||/https?:|@|[<>\x60\[\]]|ignore|prompt|instruction[s]\b|password|assistant|cookies?|click here|log in|隐私|密码/i.test(item))continue
      if(/(?:not|never) (?:be )?(?:required|mandatory|compulsory)|no .{0,38}required|optional|非必须|不要求/i.test(item))continue
      const relevant=/degree|bachelor|honours?|first.class|academic|gpa|experience|training|background|referees?|references|ielts|toefl|mathematics|programming|学位|本科|学士|背景/i.test(item)
      if(/preferred|preference|desirable|recommended|an advantage|优先|偏好|建议/i.test(item)){
        if(relevant)preferred.push(item)
      }else if(section==='study'||/curriculum|modules? include|students (?:will )?learn|focuses on|课程涵盖/i.test(item))curriculum.push(item)
      else if(relevant&&(section==='entry'||/required|must have|entry requirement|minimum|必须|至少/i.test(item))){
        if(!/our (?:program(?:me)?|degree)|program(?:me)? is|above requirements|for more information|admission is/i.test(item)){
          const more=/[;,]\s*or\s*$/i.test(item)
          if(either||more)alternatives.push(item.replace(/[;,]\s*or\s*$/i,''))
          else required.push(item.replace(/[,;]\s*(?:and)?\s*$/i,''))
          either=more
        }
      }
    }
  }
  if(either||alternatives.length<2)alternatives.length=0
  return required.length||preferred.length||curriculum.length||alternatives.length?
    {required,preferred,curriculum,alternatives}:null
}

async function verify({program,school,signal,year}={}){
  const result={verified:false,sources:[],required:[],preferred:[],curriculum:[],alternatives:[]}
  if(signal?.aborted)return result
  const pages=links(program,school)
  if(!pages.length)return result
  const timeout=AbortSignal.timeout(10000)
  const limit=signal?AbortSignal.any([signal,timeout]):timeout
  const fetched=await Promise.all(pages.map(link=>readPage(link,limit,!year)))
  if(signal?.aborted)return result
  const source=link=>({title:school.en,role:link.role,url:link.url})
  for(const [i,page] of fetched.entries()){
    if(!page?.html)continue
    const data=extract(page.html,program)
    if(!data)continue
    result.sources.push(source({...pages[i],url:page.url}))
    for(const key of ['required','preferred','curriculum','alternatives'])
      result[key]=[...new Set([...result[key],...data[key]])].slice(0,6)
  }
  result.verified=Boolean(result.sources.length)
  if(result.verified)result.asOf=new Date().toISOString().slice(0,10)
  else result.sources=pages.filter((_,i)=>!fetched[i]?.blocked).slice(0,1).map(source)
  return result
}
// A dated catalog citation uses the canonical URL saved with the program.
// It is independent of DNS and never means the current page was fetched.
function publishedLink(program,school){
  return links(program,school).slice(0,1).map(({role,url})=>({title:school.en,role,url}))
}
module.exports={verify,publishedLink}
