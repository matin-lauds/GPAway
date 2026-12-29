const {createHash} = require('node:crypto');
const {supabaseRest} = require('./supabase');
const {normalizeLang, detectBrowserLang} = require('../../assets/i18n-core');
const table = '/rest/v1/gpaway_mail_locale';
// 计算摘要。
const hash = email => createHash('sha256').update(email.trim().toLowerCase()).digest('hex');

// 识别请求语言。
function requestLang({headers = {}}) {
  const manual = normalizeLang(/(?:^|;\s*)gpaway_lang=([^;]+)/.exec(headers.cookie)?.[1]);
  if (manual) return manual;
  const tags = (headers['accept-language'] || '').split(',').map(item => {
    const [tag,q='1'] = item.trim().split(/;\s*q=/i);
    return {tag, weight:Number(q)};
  }).filter(x => x.tag !== '*' && x.weight > 0).sort((a,b)=>b.weight-a.weight);
  return detectBrowserLang(tags.map(x=>x.tag));
}

// 保存当前选择。
async function remember(env,user,language) {
  if (!user.email) return false;
  try {
    const res = await supabaseRest(env,table+'?on_conflict=user_id',{
      method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},
      body:{user_id:user.id,recipient_hash:hash(user.email),language,updated_at:new Date().toISOString()}
    });
    return res.ok;
  } catch { return false; }
}

// 确定收件人语言。
async function recipientLang(env,email,userId) {
  if (!env || !email) return 'zh';
  try {
    const res = await supabaseRest(env,table+'?select=language&recipient_hash=eq.'+hash(email)+(userId?'&user_id=eq.'+encodeURIComponent(userId):'')+'&order=updated_at.desc&limit=1');
    if (res.ok) return normalizeLang((await res.json())[0]?.language) || 'zh';
  } catch { /* Missing preference must not block security notifications. */ }
  return 'zh';
}

module.exports = {requestLang,remember,recipientLang};
