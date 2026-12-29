'use strict'
const {supabaseRest}=require('./supabase')
const {generateEmbeddings,resolveEmbeddingModel}=require('./kb-embedding')
const {referenceOnly,sanitizeUntrustedText}=require('./kb-parser')
const UUID_RE=require('./uuid')

const excludedTitles=/^(?:Graduate Apply|无损校验与 QA CSV 字节复现报告|GPAway 全球研究生项目知识库清单（QS2027）)$/i
const selected='document:gpaway_kb_documents!inner(title,doc_type,current_version,file_name,status,review_status,deleted_at,applicable_year)'
const published='published=eq.true&document.review_status=eq.published&document.status=eq.indexed&document.deleted_at=is.null'
const compact=s=>String(s||'').toLowerCase().replace(/[^a-z0-9\p{Script=Han}]/gu,'')

function usable(row,types){
  const d=row.document
  return d && d.deleted_at==null && d.status==='indexed' && d.review_status==='published' &&
    row.version_no===d.current_version && (!types?.length||types.includes(d.doc_type)) &&
    !excludedTitles.test(d.title) && !referenceOnly(d.file_name,row.content)
}
function bodyText(value){
  const {text,injectionDetected}=sanitizeUntrustedText(value)
  if(!text||injectionDetected||/\uFFFD|(?:Ã.|Â.|â€){3,}|[a-z0-9+/]{240,}={0,2}/i.test(text)||referenceOnly('',text))return ''
  return text.replace(/\b[a-f0-9]{32,}\b/gi,'').trim()
}

// PostgREST filter values consist exclusively of matched words, never query syntax.
function termsFor(q,inst,codes){
  const parts=[inst,...codes,...(q.match(/\b[a-z]{2,7}[\s*-]?\d{3,5}\b/gi)||[]),
    ...(q.match(/[a-z][a-z0-9]{2,}/gi)||[]),...(q.match(/[\p{Script=Han}]{2,}/gu)||[])]
  const words=parts.flatMap(s=>String(s||'').match(/[a-z0-9]{2,}|[\p{Script=Han}]{2,}/giu)||[])
    .map(s=>s.replace(/^(?:我想知道|请问|想问|请帮我查|关于|我想申请|我想了解|请查一下)/,'').replace(/(?:有哪些|是什么|怎么样|是多少|怎么申请|如何申请|吗|呢)$/,''))
    .flatMap(s=>s.split(/(?<=大学|学院)|的|需要|要求|如何|什么|多少|是否|怎么|有哪些|有没有|以及|请问|可以/u))
    .filter(w=>w.length>1&&w.length<64&&!/^(?:the|and|with|for|what|how|about|which|this|that|you|are|does|from|can|where|when|申请|研究生|课程|大学|学院|学校|资料|我想|规定|专业|同学)$/i.test(w))
  return [...new Set(words)].slice(0,8)
}
function relevant(q,words,row){
  const keys=[row.institution,row.program_name,row.course_code,row.wku_candidate_code,row.major_field].map(compact).filter(k=>k.length>1)
  if(!keys.length)return false
  const all=compact(q)
  return keys.some(k=>all.includes(k)) || words.some(w=>w.length>=3&&keys.some(k=>k.includes(compact(w))))
}

async function structured(env,q,words,types,limit){
  if(!words.length)return []
  const filters=words.slice(0,6).flatMap(w=>['institution','program_name','course_code','wku_candidate_code','major_field']
    .map(key=>key+'.ilike.*'+encodeURIComponent(w)+'*'))
  const fields='document_id,version_no,record_type,institution,program_name,major_field,applicable_year,course_code,wku_candidate_code,gpa_requirement_raw,gpa_4_scale,gpa_conversion_source,confidence,verification_status,payload,'
  const sr=await supabaseRest(env,'/rest/v1/gpaway_kb_structured_records?'+published+'&or=('+filters.join(',')+')&select='+fields+selected+'&limit=60')
  if(!sr.ok)return []
  const rows=await sr.json()
  return rows.filter(row=>usable(row,types)&&relevant(q,words,row)).slice(0,limit)
}

async function keyword(env,words,types,limit){
  const terms=words.slice(0,5).map(w=>'content.ilike.*'+encodeURIComponent(w)+'*')
  if(!terms.length)return []
  const r=await supabaseRest(env,'/rest/v1/gpaway_kb_chunks?'+published+'&or=('+terms.join(',')+')&select=document_id,version_no,content,page_ref,'+selected+'&limit=45')
  if(!r.ok)return []
  const rows=await r.json()
  return rows.filter(c=>usable(c,types)).map(c=>({
    content:bodyText(c.content),applicable_year:c.document.applicable_year,
    score:words.reduce((sum,w)=>sum+(compact(c.content).includes(compact(w)) ? w.length : 0),0)
  })).filter(c=>c.content&&c.score>0).sort((a,b)=>b.score-a.score).slice(0,limit)
}

async function hybrid(env,q,types,limit,providers) {
  let vector=null,model=null,dim=null
  if(providers.length){
    try{
      // Skip the paid model entirely when no published vectors exist.
      const present=await supabaseRest(env,'/rest/v1/gpaway_kb_chunks?published=eq.true&embedding=not.is.null&select=embedding_model&limit=1')
      if(present.ok&&(await present.json()).length){
        const active=await resolveEmbeddingModel(env)
        if(active&&providers.includes(active.provider)){
          const emb=await generateEmbeddings(env,[q],{modelEntry:active})
          if(!emb.unavailable&&emb.vectors?.[0]?.length){
            vector='['+emb.vectors[0].join(',')+']'
            model=emb.model
            dim=emb.dim
          }
        }
      }
    }catch{}
  }
  const r=await supabaseRest(env,'/rest/v1/rpc/gpaway_kb_hybrid_search',{method:'POST',body:{
    p_query_text:q.slice(0,500),p_query_embedding:vector,p_embedding_model:model,p_embedding_dim:dim,
    p_doc_types:types?.length?types:null,p_limit:Math.min(24,limit*3)
  }})
  if(!r.ok)return []
  const rows=(await r.json()).filter(c=>UUID_RE.test(c.document_id)&&!excludedTitles.test(c.title)&&bodyText(c.content))
  if(!rows.length)return []
  const ids=[...new Set(rows.map(c=>c.document_id))].join(',')
  const dr=await supabaseRest(env,'/rest/v1/gpaway_kb_documents?id=in.('+ids+')&select=id,title,file_name,doc_type,current_version,status,review_status,deleted_at')
  if(!dr.ok)return []
  const documents=new Map((await dr.json()).map(d=>[d.id,d]))
  return rows.filter(c=>usable({...c,document:documents.get(c.document_id)},types))
    .map(c=>({content:bodyText(c.content),applicable_year:c.applicable_year})).slice(0,limit)
}

async function searchSharedKnowledge(env,{query='',institution='',courseCodes=[],docTypes=null,authorizedProviders=[],limit=8}={}){
  const q=String(query||'').trim().slice(0,640)
  if(!env?.serviceKey||(!q&&!institution&&!courseCodes.length))return {structured:[],chunks:[]}
  const count=Math.max(1,Math.min(20,Number(limit)||8))
  const words=termsFor(q,institution,courseCodes)
  const [records,chunks]=await Promise.all([
    structured(env,[institution,q,...courseCodes].join(' '),words,docTypes,count).catch(()=>[]),
    hybrid(env,q,docTypes,count,authorizedProviders).catch(()=>[])
  ])
  return {structured:records,chunks:chunks.length?chunks:await keyword(env,words,docTypes,count).catch(()=>[])}
}

module.exports={searchSharedKnowledge}
