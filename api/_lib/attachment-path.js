'use strict'

const UUID = require('./uuid')

// 新附件只使用账号和附件 UUID。旧附件还必须完整匹配上传时保存的安全文件名。
function ownsAttachment(row,uid){
  if(!row||row.user_id!==uid||!UUID.test(uid)||!UUID.test(row.id))return false
  const base=uid+'/'+row.id
  if(row.storage_path===base)return true
  return typeof row.file_name==='string'&&/^[\w.\-\u4e00-\u9fff ]{1,180}$/.test(row.file_name)&&
    row.storage_path===base+'-'+row.file_name
}

// 签名服务可能对旧版文件名内的中文和空格进行百分号编码。
function signedPathMatches(target,baseUrl,row,uid){
  if(!ownsAttachment(row,uid)||target.origin!==new URL(baseUrl).origin||target.username||target.password)return false
  try{
    return decodeURIComponent(target.pathname)==='/storage/v1/object/sign/gpaway-ai-attachments/'+row.storage_path
  }catch{return false}
}
// 申请签名的对象必须与存储服务返回的对象完全相同，不把异常地址转交浏览器。
function signedObjectUrl(raw, baseUrl, path) {
  if (typeof raw !== 'string' || !raw.startsWith('/object/') || raw.split('?')[0] !== path) return null
  try {
    const url = new URL('/storage/v1' + raw, baseUrl)
    if (url.pathname !== '/storage/v1' + path || url.hash || !url.searchParams.get('token') ||
        url.searchParams.getAll('token').length !== 1) return null
    return url.href
  } catch { return null }
}
module.exports={ownsAttachment,signedPathMatches,signedObjectUrl}
