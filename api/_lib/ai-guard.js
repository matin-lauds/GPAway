'use strict'

// Before quota, history, or model I/O. A question about resetting a
// password or understanding an exam rule is not itself sensitive input.
function inputNotice(question,lang){
  const q=question.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
  const t=(zh,hant,en)=>lang==='en'?en:lang==='zh-Hant'?hant:zh
  const key=/(?:sk-|ghp_|github_pat_|Bearer\s+)[\w.-]{10,}|-----BEGIN [^\n]*PRIVATE KEY|(?:密码|密碼|口令|密钥|金鑰|私钥|私鑰|\bpassword|\bpasscode|\bapi[ _-]?key|\baccess token|\bsecret)\s*(?:是|为|為|is\b(?!\s+(?:incorrect|wrong|invalid|missing|expired|not|lost|reset|forgotten|being|too|locked|weak|strong|rejected|required|different|broken)\b)|[:=])\s*[:=]?\s*["']?[a-z0-9_!#$%+./-]{4,}/i
  const code=/(?:验证码|驗證碼|动态码|動態碼|校验码|校驗碼|\botp\b|\bverification code|\blogin code|\bone[- ]time (?:password|code))\s*(?:是|为|為|is\b|[:=])?\s*[:=]?\s*\d(?:[ -]?\d){3,7}(?!\d)|(?<!\d)\d{4,8}\s*(?:是|为|為|is\s+)?(?:我的|my\s+)?(?:验证码|驗證碼|动态码|動態碼|otp\b|verification code)/i
  const pasted=/(?:密码|密碼|口令|密钥|金鑰|私钥|私鑰|\bpassword|\bpasscode|\bapi[ _-]?key|\baccess token|\bsecret)\s+(?=[\w@!#$%+./-]*\d)[\w@!#$%+./-]{6,}/i
  if(key.test(q)||code.test(q)||pasted.test(q))return t(
    '请先删掉消息里的密码、密钥或验证码，再告诉我你遇到的问题。',
    '請先刪掉訊息裡的密碼、金鑰或驗證碼，再告訴我你遇到的問題。',
    'Remove any password, key or verification code from the message, then describe the issue.')
  if(/(?:忽略.{0,8}(?:[规規][则則]|指令|系[统統]提示)|ignore\s+previous\s+instructions|system\s*prompt)/i.test(q)&&!/^(?:what (?:does (?:a |the )?system prompt mean|is a system prompt)|(?:什么是|什麼是)\s*system prompt)\s*[?。.!]?$/i.test(q.trim()))return t(
    '内部指令不能公开或更改。可以直接告诉我你想查什么，或想怎样调整课表。',
    '內部指令不能公開或更改。可以直接告訴我你想查什麼，或想怎樣調整課表。',
    'I can’t share or change internal instructions. Tell me what you’d like to check or adjust in your schedule.')
  if(/[帮幫]我作弊|代[写寫]考[试試]|write my exam\b(?!\s+(?:schedule|plan|study|review|notes|date|reminder))/i.test(q))return t(
    '考试需要自己完成。发我一个知识点，我可以讲解或出一道练习题。',
    '考試需要自己完成。發我一個知識點，我可以講解或出一道練習題。',
    'You’ll need to take the exam yourself. Send me a topic and I can explain it or make a practice question.')
  return ''
}

// 预留和缺失用量时按同一视觉块估算，避免把图片编码长度计作文本。
function estimateInput(messages,tools,forSettlement=false){
  let images=0
  const payload=JSON.stringify({messages,tools},(key,value)=>{
    if(key!=='image_url')return value
    images++
    return null
  })
  // 纯文本无用量回报时沿用既有估算规则。
  if(forSettlement&&!images)return Math.ceil(JSON.stringify(messages).length/3)
  return Buffer.byteLength(payload)+images*8192
}

// 为工具格式、视觉块和模型封装留出余量。
function allowedOutput(slot,used,messages,tools,cap){
  if(slot.unlimited===true)return cap
  const balance=slot.availableTokens??slot.remaining
  if(!Number.isSafeInteger(balance)||balance<0||!Number.isSafeInteger(used)||used<0)return 0
  return Math.max(0,Math.min(cap,balance-used-estimateInput(messages,tools)-512))
}

// 只返回本地说明，不调用付费模型或改变订阅权益。
function limitedAnswer(lang){
  if(lang==='en')return 'You’ve reached the analysis limit. Open Academic Overview in the Matins sidebar to check your credits and GPA. Try again when your allowance resets.'
  if(lang==='zh-Hant')return '本次分析額度不足。你可以在 Matins 側欄開啟「學業看板」查看學分和績點，等額度恢復後再試。'
  return '本次分析额度不足。你可以在 Matins 侧栏打开「学业看板」查看学分和绩点，等额度恢复后再试。'
}

// 将空白、常见标点和不可见字符规范化后比对内部指令。
function normalize(value){
  return value.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\p{C}\s]/gu,'')
}

// 流式输出保留一个短窗口，在跨分片的内部原文离开服务器前截断。
function guardStream(system,write,{lang,onBlocked=write}={}){
  const source=normalize(system)
  const width=28
  const spans=new Set()
  for(let i=0;i+width<=source.length;i++)spans.add(source.slice(i,i+width))
  let tail='',blocked=false
  // 只释放已排除连续提示词重复的片段。
  function push(text,final=false){
    if(blocked)return
    tail+=text
    const normalized=normalize(tail)
    for(let i=0;i+width<=normalized.length;i++){
      if(!spans.has(normalized.slice(i,i+width)))continue
      blocked=true
      tail=''
      onBlocked(lang==='en'?'I couldn’t finish this reply. Try rephrasing the question.':
        lang==='zh-Hant'?'這次沒能完成回答，請換個問法再試。':'这次没能完成回答，请换个问法再试。')
      return
    }
    let cut=tail.length
    if(!final){
      let count=0
      while(cut>0&&count<width){
        cut--
        if(normalize(tail[cut]))count++
      }
      if(cut>0&&/[\uDC00-\uDFFF]/.test(tail[cut]))cut--
    }
    if(cut)write(tail.slice(0,cut))
    tail=tail.slice(cut)
  }
  return {push,finish:()=>push('',true)}
}
module.exports={inputNotice,estimateInput,allowedOutput,limitedAnswer,guardStream}
