'use strict'
const {supabaseRest}=require('./supabase')
const MAX_LOGIN_ATTEMPTS=5

// Reserve the attempt before verification so concurrent requests cannot share a slot.
async function checkBruteForce(env,key) {
  const result = await supabaseRest(env,'/rest/v1/rpc/gpaway_reserve_attempt',{method:'POST',body:{p_key:key}})
  if (!result.ok) throw Error('Rate check unavailable')
  const attempts = await result.json()
  if (!Number.isInteger(attempts) || attempts < 1) throw Error('Rate check invalid')
  return {blocked:attempts>MAX_LOGIN_ATTEMPTS,minutes:15,row:{attempts}}
}

/**
 * 验证成功后清空对应限流键的失败计数记录。
 * @param {object} env Supabase 环境配置
 * @param {string} key 限流键
 */
async function clearFailedLogin(env, key) {
  await supabaseRest(env, `/rest/v1/gpaway_admin_login_attempts?key=eq.${encodeURIComponent(key)}`, {
    method: 'DELETE'
  }).catch(() => {});
}
module.exports={checkBruteForce,clearFailedLogin}
