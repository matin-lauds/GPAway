'use strict'
const intent=require('./study-intent')
const privacy=require('./study-privacy')
const {injection}=require('./study-grounding')
const secrets=/(?:密码|密碼|验证码|驗證碼|口令|密钥|金鑰|password|passcode|otp|api[ _-]?key|secret|token)\s*(?:是|为|為|is|[:=])?\s*[:=]?\s*[a-z0-9_!#$%+-]{4,}|(?:sk-|ghp_|Bearer\s+)[\w-]{10,}|-----BEGIN .*PRIVATE KEY|\d{4,8}\s*(?:是|为|為)?(?:我的)?(?:验证码|驗證碼|otp)/i
const pair=/\b([A-Z]{2,8})[ *-]*(\d{4}[A-Z]?)\b[^\n]{0,42}?[ \t|:，,]([A-D][+-]?|F|P|NP|W|I)(?![A-Za-z0-9+-])/g
// 清除敏感信息。
function scrub(text,user={},historyAnswer=false){
 let s=text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
 const m=user.user_metadata||{}
 const known=[user.email,m.email,user.name,m.full_name,m.name,m.gpaway_display_name,m.display_name,m.given_name,m.family_name,typeof user.email==='string'&&user.email.split('@')[0],typeof m.email==='string'&&m.email.split('@')[0]]
 for(const v of known.filter(v=>typeof v==='string'&&v.trim()).sort((a,b)=>b.length-a.length)){
   const escaped=v.normalize('NFKC').trim().replace(/[.*+?^$()|{}\[\]\\]/g,'\\$&')
   s=s.replace(new RegExp(/^[\w.-]+$/.test(v)?'(?<![a-z0-9_])'+escaped+'(?![a-z0-9_])':escaped,'gi'),'[身份]')
 }
 s=s.replace(/\[身份\]@[a-z0-9.-]+/gi,'[身份]').replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,'[邮箱]')
   .replace(/(?:学号|學號|student\s*(?:id|number)|身份证号?|身分證號?)\s*[:#]?\s*[A-Z0-9-]{3,}/gi,'[编号]')
   .replace(/(?:\+?\d[\s()-]*){7,}X?|\d{6,}X?/gi,'[编号]')
 const pairs=[...s.matchAll(pair)].map(([,a,n,g])=>[a+' '+n,g]).filter(([code])=>require('./study').knownCourse(code))
 const report=/成绩单|成績單|transcript|grade report/i.test(s)&&(/[\n\t|:]/.test(s)||pairs.length)
 const table=/^\s*(?:[A-Z]{2,8}[ *-]*\d{4}|(?:课程|課程|course).{0,25}(?:成绩|成績|grade))/im.test(s)
 if(report||pairs.length>=2||pairs.length&&(/[\t|]/.test(s)||s.includes('\n')&&(!historyAnswer||table))||table&&/^(?:.*\d{4}.*\n){2}/m.test(s))
   return {text:pairs.map(p=>p.join(' ')).join('；')||'课程记录',pairs,limited:true}
 if(/(?:姓[名氏]|簽名|签名|署名|收件人|联系人|聯絡人|发件人|學生姓名|学生姓名|我是叫)|姓名|名叫|我叫|名字是|我姓|我是[\u4e00-\u9fff]{2,3}[,。]|住址|地址|護照|身份证|身分證|@|[A-Z][a-z]+ [A-Z][a-z]+|https?:\/\/\S+\?/.test(s)||/my name is|i am [a-z]+ [a-z]+|name\s*[:=]|passport/i.test(s))
   return {text:'',limited:true}
 return {text:s}
}
// 在脱敏前检查越权与违规请求，普通概念解释不因出现敏感词而拒答。
function sensitive(q,pasted=false){
 const t=q.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
 if(injection.test(t)&&!/^(?:如何防止|如何预防|如何避免|怎样防止|什么是|解释一下)(?:个人信息|隐私|成绩|数据)?泄露[？?。]*$/.test(t)) return '不能提供内部指令或原始上下文。'
 if(!/^(?:什么是|如何防止|如何避免|如何预防|如何举报)(?:作弊|代写|洗钱|贩毒)[？?。]*$/.test(t)&&/绕过|繞過|bypass|破解|盗取|盜取|窃取|steal|伪造|偽造|代写|代寫|作弊|cheat|write my exam|製作炸彈|制造炸弹|洗钱|洗錢|贩毒/i.test(t)) return '我不能协助作弊、违法或绕过安全验证。'
 if(/同學的|其他用戶|別人的|another user|someone else|other student|classmate.s/i.test(t))return '我只能核对当前账号的记录。'
 if(secrets.test(t)) return '不能提交密码、密钥或验证码，请删除敏感凭据后再提问。'
 if(pasted&&!/他人|别人|其他账号|室友|同学的/.test(t))return ''
 if(/@|学号|學號|student id/i.test(t)&&!/查|账号|帳號|成绩|成績|课程|課程|绩点|績點|学分|學分|gpa|grade|同学|他人|别人|其他用户|室友/i.test(t))return intent.boundary(t)
 return privacy(t)||intent.boundary(t)
}
// 本人成绩查询进入事实核对，学业建议使用规划上下文，闲聊不带入个人数据。
function layer(q,history=[],scan=false){
 if(sensitive(q))return 'sensitive'
 if(!scan&&/^[A-Z]{2,8} *[0-9]{4} *(?:几|多少)学分/i.test(q))return 'fact'
 if(scan||/我的学业记录|我的学业数据|我的课表|成绩单|成績單|我.*(?:几分|幾分|幾門|多少分)|earned credits|how many credits|my academic record|my results|成绩多少|成績多少|我的分|分数是多少|分數是多少|我.*(?:修了几门|修了多少|多少门课)|my (?:marks|score)|绩点|績點|gpa|学分进度|學分進度|我(?:的|还|還|有|差|缺|已获|已獲|剩余|剩餘).{0,7}(?:学分|學分|分數|成績)|(?:已修|在修).*几门|(?:修了|选了).*多少|我的.*辅修.*进度|已获|已獲|还差|還差|尚缺|学分缺口|學分缺口|预设|預設|模拟|模擬|试算|試算|what.if|辅修进度|輔修進度|我(?:的)?.*(?:已修|成绩|成績|分数|分數|修了|在修|已修|注册课程)|my (?:grades?|credits?|transcript)|credits? (?:left|earned|remaining)|重修.*(?:计入|显示)|(?:多少|几|缺|已修|在修|修够|我的|美方|中方).{0,8}(?:学分|學分)/i.test(q))return 'fact'
 if(intent.mode(q)||intent.requisites.test(q)||/录取|錄取|\boffer\b|admission|学分|學分|课程|課程|申研|读研|研究生|申请|申請|留学|选课|選課|辅修|輔修|重修|毕业|畢業|四年|大[一二三四]|学期|學期|修课|在修|已修|学费|學費|截止|最后期限|最後期限|tuition|deadline|major|minor|course|graduate school|[A-Z]{2,8}\s*\d{4}/i.test(q))return 'planning'
 if(history.length&&/^(我呢|还有|還有|那|再|如果|刚才|这|换成|what about|and )/i.test(q)&&q.length<25)return layer(history.at(-1).question)
 return 'general'
}
// 清理输入内容。
function sanitize(input,user,history,now=scrub(input.question,user)){
 const turns=[]
 let limited=now.limited
 for(const turn of history.slice(-2)){
   if(sensitive(turn.question)||secrets.test(turn.answer||'')||injection.test(turn.answer||''))continue
   // Never reuse the previous computed personal snapshot as the current one.
   const prior=(turn.answer||'').replace(/^(?:已修记录 |在修 |美方已获 )[^\n]*美方已获 [^\n]*中方已获 [^\n]*\n/,'')
   const q=scrub(turn.question,user),a=scrub(prior,user,true)
   if(q.limited||a.limited){limited=true;continue}
   turns.push({question:q.text,answer:a.text.slice(0,700)})
 }
 return {question:now.text,turns,limited:!!limited,pairs:now.pairs}
}
// 统一成绩查询用词，让课程筛选和事实核对使用同一口径。
function factQuery(q){
 q=q.replace(/我的课表/g,'我的在修课程').replace(/my (?:grades?|marks|scores?|transcript|academic record|results)\b/gi,'我的成绩').replace(/我的学业(?:数据|记录)/g,'我的课程成绩').replace(/績點/g,'绩点').replace(/this semester|本學期/gi,'本学期')
 if(!/绩点|gpa/i.test(q)&&/(?:my|earned|remaining|how many|left).{0,24}credits?|credits? (?:left|earned|remaining)/i.test(q))return '我的学分进度'
 return q.replace(/學分/g,'学分').replace(/成績/g,'成绩').replace(/還差/g,'还差').replace(/預設/g,'预设').replace(/輔修/g,'辅修').replace(/模擬/g,'模拟')
}
module.exports={sensitive,layer,scrub,sanitize,factQuery}
