'use strict'
const {supabaseRest}=require('./supabase')
const {ownsAttachment}=require('./attachment-path')
const base='/rest/v1/gpaway_ai_'
// 按已验证账号分页导出，排除内部存储路径。
async function archive(env,uid,read=supabaseRest){
  const data={}
  for(const table of ['sessions','messages','attachments','consents','consent_audit','shortcuts','prompt_presets','course_notes','plan_snapshots','memories']){
    const rows=data[table]=[]
    for(;;){
      const order=(table==='consents'||table==='memories')?'user_id':'id'
      const r=await read(env,base+table+'?user_id=eq.'+encodeURIComponent(uid)+'&order='+order+'.asc&limit=200&offset='+rows.length)
      if(!r.ok)throw Error('Incomplete AI export')
      const page=await r.json()
      if(!Array.isArray(page))throw Error('Invalid AI export')
      for(const row of page){
        if(row.user_id!==uid)throw Error('Invalid AI owner')
        delete row.storage_path
        rows.push(row)
      }
      if(page.length<200)break
    }
  }
  return data
}
// 删除本人附件，定时任务只清理已过期或已删除的记录。
async function cleanup(env,uid=null,read=supabaseRest,remove=fetch){
  const cutoff=encodeURIComponent(new Date().toISOString())
  const filter=uid?'user_id=eq.'+encodeURIComponent(uid):'or=(deleted_at.not.is.null,expires_at.lte.'+cutoff+')'
  for(let batch=0;batch<50;batch++){
    const path=base+'attachments?'+filter
    const r=await read(env,path+'&select=id,user_id,file_name,storage_path&limit=100')
    if(!r.ok)throw Error('Attachment scan failed')
    const rows=await r.json()
    if(!Array.isArray(rows))throw Error('Invalid attachment listing')
    if(!rows.length){
      if(!uid){
        const old=encodeURIComponent(new Date(Date.now()-7*86400000).toISOString())
        // 普通列筛选用 created_at=lte.时间，只有 or=(...) 内部使用列名.lte.时间。
        // 只允许定时任务按七天边界清理快照，单账号清理不得扩展到其他用户。
        for(const target of ['sessions?or=(expires_at.lte.'+cutoff+',deleted_at.lte.'+old+')','plan_snapshots?created_at=lte.'+old]){
          if(!(await read(env,base+target,{method:'DELETE'})).ok)throw Error('AI cleanup failed')
        }
      }
      return
    }
    for(const row of rows){
      if(!ownsAttachment(row,uid||row.user_id))
        throw Error('Unsafe attachment path')
    }
    const del=await remove(new URL('/storage/v1/object/gpaway-ai-attachments',env.url),{
      redirect:'error',
      method:'DELETE',headers:{apikey:env.serviceKey,Authorization:'Bearer '+env.serviceKey,'Content-Type':'application/json'},
      body:JSON.stringify({prefixes:rows.map(r=>r.storage_path)}),signal:AbortSignal.timeout(10000)
    })
    if(!del.ok)throw Error('Attachment cleanup failed')
    const mark=await read(env,path+'&id=in.('+rows.map(r=>r.id).join(',')+')',{method:'DELETE'})
    if(!mark.ok)throw Error('Attachment metadata cleanup failed')
  }
  throw Error('Attachment cleanup incomplete')
}
module.exports={archive,cleanup}
