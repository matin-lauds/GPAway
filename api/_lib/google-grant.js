const ticket = require('./ticket')
const name = '__Host-gpaway-google'
// 构造授权Cookie。
const cookie = value => name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+(value ? 600 : 0)
// 封装授权数据。
function seal(token, subject, host, key) {
  if (!subject || !token) return ''
  return ticket.issue({subject,token,issuedAt:Date.now()}, 'google:'+host, key)
}
// 读取当前值。
function read(value, host, subject, key) {
  if (!value || !subject) return null
  const grant=ticket.open(value,'google:'+host,key)
  return grant?.subject===subject ? grant.token : null
}
// 读取当前状态。
function current(value, host) {
  return value && ticket.open(value,'google:'+host)?.token
}
module.exports={name,cookie,seal,read,current}
