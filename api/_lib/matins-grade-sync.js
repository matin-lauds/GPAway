'use strict'

const {normalize}=require('./matins-features')
const plugin=/插件|外[挂掛]|[擴扩]充功能|扩展(?:程序)?|\b(?:extension|plug-?in)\b/
const grades=/成绩|分数|成績|分數|\b(?:grades?|marks?|transcripts?|report cards?)\b/
const sync=/同步|导入|匯入|导进|拉取|\b(?:sync(?:hroni[sz]e|ed|ing|s)?|import|pull|transfer)\b/
const chinese=/中方|[国國]情|\b(?:chinese|china|peoplesoft|my class schedule)\b/
const avoid=/手[动動]|手填|只[想要用]*粘贴|只[想要用]*貼上|(?:别|不要|不用|不想|不需|无需|不通过|不装).{0,8}(?:插件|[扩擴]充功能|扩展|同步)|\b(?:manually|by hand|paste only|no (?:browser )?(?:plug-?in|extension)|(?:without|don['’]?t|do not|avoid).{0,24}(?:extension|plug-?in|sync))\b/
const card=()=>({type:'site_navigation',target:'settings',section:'sync'})

// Students often ask how to move a whole term without naming the extension.
// Require an external source and a transfer phrase, not a request to view grades.
function bulkTransfer(t){
  return /keanwise|学校|教务|中方|\b(?:(?:campus|student|school) portal|peoplesoft)\b/.test(t)&&
    /(?:一次|批量|一起|全部).{0,8}(?:带|搬|转|传|弄|拉|拿|錄|录|填)(?:到|进|入|过来|来)|(?:不想|不用|不需要).{0,10}(?:逐[个条门]|一门门|一门一门|一个个).{0,6}(?:输入|录入|填|抄)|\b(?:bring (?:over|in)|move|(?:get|copy|load)\b.{0,60}\b(?:in one go|at once|in bulk))\b/.test(t)
}

function intent(question,history=[]){
  const t=normalize(question)
  const follow=/^(?:那|也可以|能不能|可以)?用?(?:插件|扩充功能|擴充功能)(?:呢|怎么弄|可以吗)?[!?。 ]*$|^(?:what about|how about|can i use) (?:the |an? )?(?:browser )?(?:extension|plug-?in)[?.! ]*$/.test(t)
  const prior=follow?normalize(history.findLast(m=>m.role==='user')?.content||''):''
  if(t.length>200||avoid.test(t))return
  const transfer=bulkTransfer(t)
  if(!(grades.test(t)&&(sync.test(t)||plugin.test(t)||transfer)||grades.test(prior)))return
  const local=chinese.test(t)||chinese.test(prior)
  const auto=/自动|\bautomatic(?:ally)?\b/.test(t)
  if(/学生证|教务密码|故障|出错|失败|报错|没反应|不同步|同步不了|不显示|为什么|怎么还|同步(?:后|过|完|了)|已同步|上次|重修|覆盖|撤销|替换|课表|先修|换班|绩点|学分|毕业|申请|比较|分析|截图|附件|从.{0,5}成绩单.{0,8}提取|\b(?:gpa|prerequisites?|schedule|credits?|why|fail\w*|error|broken|stuck|not working|after|overwrite|replace|undo|imported|analy[sz]e|extract|attached|screenshot|pdf|csv|spreadsheet)\b/.test(t.replace(/\bmy class schedule\b/,' ')))return
  if(!auto&&/\bsynced\b/.test(t))return
  if(!follow&&!transfer&&!plugin.test(t)&&!/同步|keanwise|peoplesoft|\bsync(?:hroni[sz]e|ed|ing|s)?\b/.test(t))return
  return {local,auto,mobile:/手机|平板|\b(?:phone|iphone|ipad|android|mobile)\b/.test(t)}
}

// Opens the existing installer and instructions. It never starts a transfer.
function guide(question,lang,history=[]){
  const request=intent(question,history)
  if(!request)return
  const {local,auto,mobile}=request
  if(mobile)return {reply:lang==='en'?'The GPAway extension runs in a desktop browser. On your phone, paste one course and grade per line for an import preview.':
    lang==='zh-Hant'?'GPAway 擴充功能需要電腦瀏覽器。用手機時可以逐行貼上課號和成績，我會先列出匯入預覽。':
      'GPAway 插件需要电脑浏览器。用手机时可以逐行粘贴课号和成绩，我会先列出导入预览。',card:card()}
  const source=local?(lang==='en'?'Wenzhou-Kean Portal → My Class Schedule':lang==='zh-Hant'?'中方教務系統 → My Class Schedule':'中方教务系统 → My Class Schedule'):'KeanWISE → Grades'
  const reply=lang==='en'?(auto?'Grade sync is manual. ':'')+
    'Sign in to GPAway and open **'+source+'** in the same desktop browser. Click the GPAway extension. In the preview, check the term and uncheck any grades you want to keep unchanged. Choose **Import selected**. For setup in Chrome or Edge, open Course Sync below.':
    lang==='zh-Hant'?(auto?'成績需要手動同步。':'')+
      '在電腦上登入 GPAway，用同一個瀏覽器開啟 **'+source+'**。點 GPAway 擴充功能，核對學期和成績，取消勾選不想更新的項目，再點「確認匯入」。還沒安裝的話，從下方「課程同步」下載。':
      (auto?'成绩需要手动同步。':'')+
      '在电脑上登录 GPAway，用同一浏览器打开 **'+source+'**。点 GPAway 插件，核对学期和成绩，取消勾选不想更新的项目，再点「确认导入」。还没安装的话，从下方「课程同步」下载。'
  return {reply,card:card()}
}

function offer(reply,question,lang,alternative=true){
  const t=normalize(question)
  if(avoid.test(t)||chinese.test(t))return {reply}
  const note=lang==='en'?'On a computer, you can '+(alternative?'also ':'')+'open **KeanWISE → Grades** and sync with the GPAway extension.':
    (alternative?'也':'')+(lang==='zh-Hant'?'可以在電腦上開啟 **KeanWISE → Grades**，用 GPAway 擴充功能同步成績。':
      '可以在电脑上打开 **KeanWISE → Grades**，用 GPAway 插件同步成绩。')
  return {reply:reply+'\n\n'+note,card:card()}
}

function forRecord(profile,kind,question,lang,reply){
  if(!['grades','gpa'].includes(kind)||!Array.isArray(profile?.courses)||
    profile.courses.some(c=>c.grade!=null&&c.grade!=='')||
    [profile.usSummary,profile.cnSummary].some(s=>Number.isFinite(s?.gpa)||s?.unmatched||s?.completed))return {reply}
  return offer(reply,question,lang,kind==='grades')
}
module.exports={intent,guide,offer,forRecord}
