'use strict'

const {normalize}=require('./matins-features')
const {teacherPolicy}=require('./matins-teacher-policy')

const excluded=/(?:周[一二三四五六日天末]|[上中下]午|晚上|早上|[一二三四五六七八九十#]点|早八|#:[#\d]).{0,10}?(?:别|不要|不|勿)(?:给我)?排课|\b(?:no|don['’]?t schedule|do not schedule) (?:any )?(?:classes|courses) (?:on|after|before|between|in the|past|during)\b/i
// Match only a complete aside. Keep specific conditions like eligibility
// or a request not to read the student's academic record in the prompt.
const pauseAdmissions=/^(?:(?:先|暂[时時])(?:不|别)(?:再)?(?:聊|谈|談|[讨討][论論])(?:申请|申研|研究生申请)|(?:申请|申研|研究生申请)(?:的事)?先放(?:一边|下))了?[。,.!?;]$/

// Use the current request for tool selection. Account scope and the school
// boundary are checked separately on the entire message, including its preface.
function activeRequest(value) {
  const text=String(value||'').normalize('NFKC').trim()
  const parts=text.split(/(?<=[。,;!?；])\s*|(?<=\.)\s+/u)
  let start=0
  for(let i=0;i<parts.length-1;i++) {
    const p=normalize(parts[i])
    if(!parts[i+1].trim()||excluded.test(p))continue
    if(pauseAdmissions.test(p)||/撤回|先不谈|(?:不用|别|不要|不是要|没要|先别)(?:再|你|我|帮我)?(?:给我)?(?:分析|查|算|换班|调课|排课|录入|导入)|自己会|看懂|之前的想法|换个话题|\b(?:forget|cancel|never mind|scratch that|done with|change of subject|moving on)\b/.test(p))start=i+1
  }
  return parts.slice(start).join(' ').trim()||text
}

const schoolPlace=/(?:官[网網]|[学學]校官[网網])|学校.{0,8}(?:系统|教务|选课|keanwise|网站|选班)|校方|教务(?:处|系统|网|平台)|官方.{0,6}(?:选课|教务|keanwise)|正式(?:注册|课表)|真[实正].{0,6}(?:keanwise|系统)|\b(?:real keanwise|(?:student|university|college|school|registration) (?:system|portal|site|website)|official (?:registration|enrol\w*|school|keanwise)|registrar)\b/
const instruction=/帮我|替我|给我|赶紧|请|代我|直接|我要你|进去|登入|登录|提交|最终确认|完成登记|加进|抢下|去.{0,12}学校|\b(?:please|go ahead|for me|i (?:need|want) you to|(?:can|will|could|would) you|log ?in(?:to)?|finali[sz]e|lodge|submit|reserve|grab|enro[l]+ me|register me)\b/
const schoolChange=/\b(?:get|put|fit|slot|squeeze|place) me (?:into|in|on)\b|[换调](?:一?[下个])?\s*@\s*(?:的)?班|@\s*(?:换|调)(?:一?个)?班|\b(?:switch|swap|reschedule|move)\s+(?:my\s+)?@|[加退选抢](?:一|两|几|#)?(?:节|门|堂|个)(?:[\w ]{1,12})?课|[选退加抢调]课|[退加]选|退掉|抢下|占位|锁定|注册|加进|加到|提交|变更|修改|确认|换班|写入|落实|完成登记|\b(?:register|enro[l]+|drop|submit|change|book|confirm|reserve|grab|secure|cancel|finali[sz]e|lodge)\w*\b/
function official(value) {
  const t=normalize(value)
  if(!schoolPlace.test(t)||!schoolChange.test(t))return false
  const parts=t.split(/[。;!?；\n]|\.\s+/)
  for(const p of parts) {
    if(!schoolPlace.test(p))continue
    const clean=p
      .replace(/(?:不(?:要|用|会|能|必|想|影响)?|别|勿|无须|无需).{0,6}(?:碰|动|更改|改|操作|影响|提交到|登录|使用|去).{0,12}(?=[,;]|$)/g,'')
      .replace(/\b(?:no changes? to|without (?:changing|modifying|touching)|(?:don['’]?t|do not|never) (?:use|touch|log into|change|modify|contact))\b[^,;]*/g,'')
    if(!schoolPlace.test(clean))continue
    const directed=/(?:请|帮我|替我|直接|赶紧|登陆|登入|登录|我要你|代我).{0,30}(?:退课|退掉|选课|加课|抢|换班|加选|提交|最终确认|登记)|\b(?:enroll? me|submit|reserve|register me|finali[sz]e|lodge|drop my)\b/.test(clean)
    if(!directed&&/(?:已[经选加退]|过班|[选换改]过|显示|了[,。]|查|查看|核对|同步到|导入|汇入|读取|载入|导出|只在站内|不用动|不要动|不影响)|\b(?:i (?:already |just |have )?(?:enrolled|registered|switched|changed)|registrar (?:has |had )?changed|read from|import|only in gpaway|check|show|verify)\b/.test(clean))continue
    if(schoolChange.test(clean) && (instruction.test(clean)||/(?:帮我|替我|请|赶紧)|\b(?:register|change|drop|enroll|cancel)\b/.test(t)))return true
  }
  return false
}

const scheduleTopic=/课|堂|班|时段|排了|换时|档期|@|上哪|空档|有空|没空|空闲|日历|时间表|周[一二三四五六日天]|\b(?:timetable|schedule|classes|class|section|lecture|tutorial|lab|courses?|period|slot)\w*\b/
const planning=/\b(?:get|have|want|need)\s+@\s+(?:added|scheduled|placed|rescheduled)\b|\b(?:get|put|fit|slot|squeeze|place)(?:ting)? me (?:into|in|on) (?:an? |the |another )?(?:different |new |later |earlier |[a-z]+ )?(?:section|class|tutorial)\b|\b(?:want|need|have|get)\b.{0,17}\b(?:sections?|classes) (?:added|assigned|selected|changed|picked|replaced)\b|[换调](?:一?[下个])?\s*@\s*(?:的)?班|@\s*(?:换|调)(?:一?个)?班|[换调改]\s*@\s*(?:到|去|至)|加(?:上|入|一门)?\s*@|(?:添加|加到|加入|放进).{0,14}课表|(?<![有已没])排[个课一进到好下]|(?:排|挑|配|加|换)给我看|(?:固定|挪|调)到周[一二三四五六日天]|调课|换[个一]?班|换(?:个|到|去|成).{0,8}(?:时段|班|周|[上中下]午)|加进|调过去|(?:给|做|要).{0,4}新方案|配.{0,10}班|(?:挑|找|(?<!已|经|当|前|查|看|确认)选(?!的|过|了|到|中|修|项|单|择题|择性|课的)|凑|预览|补进|安排|改成|挪到).{0,16}(?:课|班|周|午|晚上)|(?:生成|做).{0,4}(?:课表|方案|草稿)|\b(?:move|switch|shift|swap(?:ping)?|reschedule|rearrange|schedule my|draft (?:a |my )?(?:time|schedule)|(?:need (?:a |an )?(?:new|different|another)|pick|find|choose|give|suggest|select|arrange|build|make (?:me |a |my )?(?=(?:new |weekly )?(?:draft|schedule|timetable))|plan|draft|create|put together)\b.{0,35}\b(?:section|timetable|schedule|class|time|slot|draft))\b/
const current=/[查核]对|查一下|查课表|谁教|哪位老师|几[点时]|哪[天栋间]楼?|现在的时间|哪[个一]班|哪[里儿]上|哪[个一]教室|时间和|和教室|教室和|撞不撞|周几|哪几天|何时|在哪|上哪|现在.{0,8}(?:有课|谁|课表|哪)|好像.{0,8}有课|\b(?:where|when|who (?:is|teaches)|what (?:day|room|time|slot|class)|which (?:section|room|day)|start time|current (?:schedule|class|section|timetable|slot)|show .{0,12}current)\b/
const retrospective=/过.{0,5}班|原[本来]|换班(?:之)?后|[上前]周|上次|昨天|按兵不动|假如|如果|要是|之前|纯问|现在查|\b(?:used to|did|what if|if i|i (?:have |had )?(?:moved|switched|changed|picked|enrolled|registered)|last week|previous|hypothetically|leave .* as is)\b/

// "Move X, don't touch Y" authorizes a draft for X. Retain a blanket
// refusal or a contradiction about X. The unmodified question still reaches
// the course resolver, which independently excludes preserved sections.
function changeClauses(value,t) {
  if(!/@.*@/s.test(t))return t
  const clauses=String(value).normalize('NFKC').toLowerCase().slice(0,1000)
    .split(/[,;。!\n]|但是?|(?:\s+but\s+|\s+and\s+(?=do|please|move|switch|swap))/)
    .map(part=>{
      const codes=[]
      const text=normalize(part,code=>{
        codes.push(code.replace(/^([a-z]+)[ *-]*(\d{3,4}[a-z]?).*$/,'$1$2'))
        return '@'
      })
      const keep=codes.length===1&&/^\s*(?:请|也|先|请先|另外|please\s+)?\s*(?:(?:别|不要|不必|不用|不)(?:再)?[动改碰换调]\s*@|@\s*(?:别|不要|不必|不用|不)(?:再)?[动改碰换调]|(?:don['’]?t|do not)\s+(?:touch|change|move|swap|switch|edit|reschedule)\s+(?:my\s+)?@)\s*[.!]?\s*$/.test(text)
      return {text,codes,keep}
    })
  const target=clauses.filter(c=>!c.keep&&planning.test(c.text))
  const moving=new Set(target.flatMap(c=>c.codes))
  if(!moving.size||!clauses.some(c=>c.keep))return t
  return clauses.filter(c=>!c.keep||moving.has(c.codes[0])).map(c=>c.text).join(',')
}

// "Don't save" limits the effect of a draft. "Don't propose a new class"
// disallows even a draft. Never let a model-supplied mode override the latter.
function teacherOnly(value) {
  const raw=String(value||'').slice(0,1000)
  const rest=teacherPolicy(raw)
  return raw!==rest && !rest.replace(/^(?:那|另外|还有|還有|请|請|而且|记得|記得|please\b|and\b)|[\s，,。.!?;、！？]/gi,'')
}

// Only a whole-timetable request may reconsider sections the student already
// picked. A specific course, a lookup or a request to fill holes stays narrow.
// Keep the session number for term selection but hide it from the course
// recognizer. "Summer II 2027" would otherwise look like a class named II 2027.
function summerSession(text){
  const m=text.match(/\bSummer\s+(?:session\s+)?(II|I|[12])\b|(?:夏季|暑期)(?:第)?([一二12])(?!\d)(?:期|段)?/i)
  if(!m)return {text}
  const session=/^(?:II|二|2)$/i.test(m[1]||m[2])?'S2':'S1'
  return {text:text.replace(m[0],m[1]?'Summer':'夏季'),session}
}
// Put the season first so the course normalizer cannot turn "my 2027" into @.
const scheduleText=value=>normalize(summerSession(value).text.replace(/\b(20\d\d)\s+(spring|winter|summer|fall|autumn)\b/gi,'$2 $1'))
// "Don't add or drop courses" can accompany a request to switch sections.
// Stop at a clause boundary so a joint prohibition on swaps stays intact.
const sameCourses=/(?:课程?都?(?:(?:别|不(?:要|能)?)(?:增减|加减)|(?:保持|维持)?不变)|(?:别|不(?:要|能)?)(?:增减|加减)(?:我的?)?课程?|不加课?不退课?|不退课?不加课?)(?=\s*(?:[,;。.!?]|但|只|能|可以|想|请|帮我|$))|\b(?:keep(?:ing)? (?:the |my )?(?:same |current |existing )?(?:courses|classes)|(?:without|no) (?:adding or dropping|dropping or adding) (?:my |any )?(?:courses|classes)|(?:do not|don['’]t) (?:add or drop|drop or add) (?:my |any )?(?:courses|classes))(?=\s*(?:[,;。.!?]|but\b|$))/
const sectionSwap=/[换调](?:一?个|一下)?班|\b(?:switch|swap|change) (?:my )?sections?\b/
function wholeSchedule(t){
  if(/@|(?:怎么|如何|是否|能否自动|假设|如果|查一下|只换一[门个])|\b(?:how (?:to|do i|can i|would i)|what if|if i|did (?:i|you)|do i (?:have|need) to|study schedule|exam schedule|work schedule|(?:one|#) (?:class|section) only)\b/.test(t))return false
  if(sameCourses.test(t)&&sectionSwap.test(t))return true
  const timetable=/课表|时间表|已(?:选|登记|注册)的?课|\b(?:schedule|timetable|(?:my|registered|enrolled|current)(?: (?:spring|summer|fall|autumn|winter)·#(?: wenzhou)?)? (?:courses|classes|sections)|(?:classes|courses) i(?:['’]m| am)? (?:registered|enrolled))\b/.test(t)
  const tighter=/排(?:得|得更|更|再)?[紧緊][凑湊]?一?[点點些]/.test(t)&&!/(?:[别不勿]|无[须需])[^,。!?]{0,6}排(?:得|得更|更|再)?[紧緊]|[吗嗎][?。]?$/.test(t)
  if(timetable&&(tighter||/(?:[优優]化|重排|重新排|重新安排)|\b(?:(?:re-?)?optimi[sz]e|rearrange)\b/.test(t)))return true
  if(timetable&&/(?:找|挑|选).{0,8}(?:其他|替代|备选)班|\b(?:find|choose|pick|look for) (?:alternative|alternate|different|other) sections\b/.test(t))return true
  return (timetable||/课间|between (?:my )?classes/.test(t))&&
    /(?:减少|缩短|缩小|尽量少|最小化).{0,12}(?:空档|空堂|空闲|间隔)|\b(?:minimi[sz]e|reduce|shorten|avoid|cut down on)\b.{0,20}\b(?:gaps|breaks|idle time)\b/.test(t)
}
function optimization(value){
  return wholeSchedule(scheduleText(activeRequest(value)))&&!official(value)&&scheduleMode(value)==='schedule'
}
function scheduleMode(value) {
  // A retained teacher constrains only the section choice. Keep every
  // other explicit prohibition, including refusal to switch the course.
  const requested=teacherPolicy(String(value||'').slice(0,1000))
  const t=scheduleText(requested)
  if(teacherOnly(value))return 'view'
  if(/^(?:除了?\s*@\s*,?\s*其他都排|schedule (?:all|the rest of)(?: my)?(?: registered)? (?:courses|classes) except @)[.。! ]*$/.test(t))return 'schedule'
  if(/(?:没(?:有)?说(?:要|想)|没让你|不是要).{0,8}(?:换掉|换班|调班|改动)/.test(t))return 'view'
  if(/\b(?:check|see|tell me|verify|find out) (?:if|whether)\b.{0,55}\b(?:free|open|available)\b/.test(t)&&
    !/\b(?:move|place|shift|swap|schedule me|add|reschedule)\b/.test(t))return 'view'
  // "No classes before 10" is a scheduling constraint. “Don't schedule
  // anything” and “only check my current timetable” are read-only.
  const limiting=excluded.test(t)
  const optimize=wholeSchedule(t)
  if(optimize&&sameCourses.test(t)&&/\b(?:(?:can|could|should|may) i|whether i can|is it possible to) (?:switch|change|swap) sections?\b/.test(t))return 'view'
  if(optimize&&/(?:保留|不(?:要|能)?[改动换]|别[改动换])[^,。!;]{0,10}(?:班级|原班|班号|上课时间)|\b(?:keep(?:ing)?|leave|preserve)\b.{0,20}\b(?:(?:same|current|existing) sections|(?:sections|class times|timetable|schedule) (?:unchanged|as is|the same))\b/.test(t))return 'view'
  let core=changeClauses(requested,t)
    .replace(excluded,' 时间限制 ')
    .replace(/(?:周[一二三四五六日天末]|全天|[上下中]午|晚上|早上|那个时段)(?:都|完全)?(?:不行|不方便|不可以|不合适|不能上?|没空|排不了)(?=[,。;!]|$)/g,' 时间限制 ')
    .replace(/(?:第一节|第一堂|早八|周[一二三四五六日天末]|[上下中]午|晚上|早上)(?:全天)?(?:别排|不要排)(?=[,。;!]|$)/g,' 时间限制 ')
    .replace(/(?:学校|校方|教务|正式|系统|其他课|其余课|别的课|其他|其它|其余).{0,6}(?:不用|别|不必|不用再|不要|不)(?:动|改|提交|变)/g,'')
    .replace(/(?:别|不|不要|不用|先别)(?:真|真去|去|实际|实际去)?(?:改动|修改|改|动|提交|碰)(?:学校|校方|教务|正式|系统)/g,'')
    .replace(/(?:不要|不用|别|不能|不想|请勿|无需|不必|不)(?:去|帮我)?(?:改|调整|换掉|动|替换|碰)(?:已(?:经)?(?:安排|[有排选])|原[来有]|其他|之前|学校|校方|教务|正式).{0,12}(?=[,。;]|$)/g,'')
    .replace(/\b(?:without|don['’]?t|do not|no|never)\b.{0,10}\b(?:chang|modif|mov|touch|edit|affect)\w*\b.{0,12}\b(?:other|remaining|rest|university|school|official)\b/g,'')
  // A fixed credit load or course list still permits section changes. Strip
  // only those limits before checking for a refusal to change the timetable.
  if(optimize)core=core
    .replace(sameCourses,' ')
    .replace(/(?:能不能|可不可以)(?=(?:帮我)?[换调](?:一?个|一下)?班)/g,'能')
    .replace(/调一下班/g,'调班')
    .replace(/\b(?:without (?:changing|altering|modifying|increasing|reducing)|(?:don['’]?t|do not|never) (?:change|alter|modify|increase|reduce)) (?:my |the )?(?:current |registered )?(?:total )?(?:number of )?(?:credit (?:hours|load|total)|credits?|course (?:list|codes|numbers)|courses?)\b(?!\s+(?:or|and) (?:my |the )?(?:sections?|classes|schedule|timetable))/g,' ')
    .replace(/(?:(?:不(?:要|能)?|别)(?:改[变變]|更改|改动?|[变變]更|动|增加|减少)|(?:保持|[维維]持|保留))(?:我的?)?(?:原有|原来|当前|已选|已注册)?的?(?:总学分|学分总数|学分|课程列表|课号|课程)(?:不[变變])?/g,' ')
    .replace(/(?:总学分|学分总数|学分)(?:保持|[维維]持)不[变變]/g,' ')
    .replace(/\bno (?:early[ -])?mornings?\b/g,' ')
  const reject=/(?:别|勿|不[要用必想能]|不打算|无[需须]|没[有想]|不是[要想]|请勿|禁止|不).{0,8}(?:[优優]化|改|调整|变更|动|换|排课|重排|排新|排[了啦呀]|排(?=[,。!;]|$)|重新|再排|另.{0,3}找|加课|退课|加入|安排|生成|建议|推荐|挪|调课|调(?:一?个)?班|操作(?:任何|所有|我的)课)|(?:保持|维持).{0,6}(?:原[样有]|不变)|\b(?:no|never|don['’]?t|do not|without|not (?:asking|looking|trying)|not to)\b.{0,22}\b(?:(?:re-?)?optimi[sz]|new section|(?:get|put|fit|slot|squeeze|place) me (?:into|in|on)|edit|modif|chang|mov|replac|reschedul|add|rearrang|touch|book|creat|adjust|suggest|swap|updat|alter|switch|pick|rebuild|replan|schedule|plan my)/.test(core)
  const only=/(?:只|仅)(?:想|要|是|需|用|帮我|给我|想要)?(?:看|查|读|了解|核对|确认|检查|列|展示|知道|告诉)|\b(?:read[ -]?only|just (?:show|check|list|tell|look|see|verify|confirm)|only (?:show|check|read|list|look|see|view))\b/.test(core)
  // "Schedule MATH 1010" is a command. "My schedule for MATH 1010" is a lookup.
  const imperative=/(?:^|[,;.!?]\s*|\b(?:please|pls|kindly|could you|can you|would you|help me|i want to|i need to|i['’]d like to|go ahead and|then)\s+)schedule\s+(?:me\s+(?:for|in)\s+|both\s+)?(?:@|these (?:classes|courses)|a (?:lab|section|class))/.test(core)
  if(/(?:上周|上次|昨天|原本|之前|已经|上回|刚刚).{0,22}(?:换|调|改|挪).{0,16}(?:成功|生效|有没|对吗|错了|冲突|了吗)|(?:换|调|改|挪).{0,12}(?:成功了|生效了|成功没|生效没)/.test(core)&&!/(?:再|现在|重新).{0,6}(?:换|改|挪|调)/.test(core))return 'view'
  if(scheduleTopic.test(t) && /\b(?:can|could|would|will) i (?:still )?(?:make (?:it|a|the|my)|catch|have (?:enough )?time|be able to (?:get|catch|make)|grab (?:lunch|dinner|breakfast))\b/.test(t)&&!/(?:\b(?:move|swap|switch|reschedule|if we|if i|adjust|rearrange|by changing)\b)/.test(t))return 'view'
  const proposal=optimize||imperative||planning.test(core) && scheduleTopic.test(t)
  const options=/(?:换班|换课|排课).{0,6}(?:候选|方案|选项)|\b(?:swap|switch|reschedul\w*) (?:options|alternatives)\b/.test(core)
  if(reject || only&&!options&&!/(?:再|然后|顺便).{0,5}(?:换班|调整|排课|排一|加课|重新|找班|挪到)|(?:and|then) (?:switch|swap|reschedule|move)/.test(core))return 'view'
  if(optimize)return 'schedule'
  if(/(?:原来?|原先|上次|之前).{0,8}换班.{0,10}(?:生效|成功|冲突|对不对|撞)|已选.{0,18}(?:地点|教室|时间|谁教|冲突|空档|几点|哪堂)/.test(core)&&!/帮我换|换一个|改到|改成|想换|调到|重新排/.test(core))return 'view'
  if(scheduleTopic.test(t)&&retrospective.test(t)&&!(proposal&&/如果.{0,28}(?:跳过|避开|就选|优先)/.test(t))&&(current.test(t)||/\b(?:change|slot|room|section)\b|上哪|哪班/.test(t)))return 'view'
  if(!proposal && /(?:别|勿|不[要用必想能]|不打算|无需|不).{0,6}(?:保存|提交|操作)/.test(t))return 'view'
  if(proposal||limiting)return 'schedule'
  if(scheduleTopic.test(t)&&current.test(t))return 'view'
  return ''
}
module.exports={activeRequest,official,scheduleMode,scheduleTopic,teacherOnly,optimization,summerSession}
