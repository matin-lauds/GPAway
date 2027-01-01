'use strict'
const {classify}=require('./matins-classifier')
const record=require('./record-intent')
const study=require('./matins-study')
const {activeRequest,official,scheduleMode,scheduleTopic,teacherOnly}=require('./matins-turn')
const {scheduleRevision}=require('./matins-constraints')
const {normalize}=require('./matins-features')
const str=q=>String(q||'').normalize('NFKC')
const school=/大学|大學|学院|學院|港大|港中大|港科大|牛津|剑桥|劍橋|新国立|新國立|格拉斯哥|\b(?:university|college|hku|cuhk|hkust|ucl|mit|nus|unsw|lse|stanford|oxford|cambridge)\b/i
const application=/硕士|碩士|研究生|博士|读研|讀研|考研|申研|留学|留學|研究士|研究所|\b(?:GRE|GMAT|IELTS|TOEFL)\b|雅思|托福|录取|錄取|申請|申请|入学|入學|学费|學費|招生|\b(?:msc|mfin|mba|llm|phd|master\w*|graduate|postgraduate|admissions?|applicants?|apply|tuition|prerequisites?)\b/i
const prep=/先修|前置|背景|准备|準備|修读|修讀|修什么|修什麼|修哪些|选课|選課|补课|補課|课程|課程|\b(?:prerequisites?|courses?|prepar\w*|background|coursework)\b/i
const overviewOnly=q=>{
 const text=str(q)
 return school.test(text)&&!application.test(text)&&!/\bGPA\b|绩点|績點|成绩|成績|我的|本人|我已|先修|前置|选课|選課|费用|費用|条件|條件|要求|交换|交換|转学|轉學|学籍|學籍|毕业|畢業|校历|校曆|教务|教務|课程|課程|课号|課號|学分|學分|学期|學期|学业|學業|规划|規劃|计划|計畫|四年|\b[A-Z]{2,8}[ *-]?\d{4}[A-Z]?\b|\b(?:credits?|course|semester|academic plan|my grades)\b/i.test(text)&&
  (/知道|了解|介绍|介紹|简介|簡介|怎么样|怎麼樣|特色|特点|特點|排名|名气|名氣|优势|優勢|好不好|实力|實力|\b(?:overview|tell me about|know|rank|ranking|what is|how is|strengths?)\b/i.test(text)||text.trim().length<=26)
}
// Resolve course eligibility separately from graduate-program prerequisites.
const academic=(q,h)=>require('./matins-academic-advice').kind(q,h)
const graduate=(q,h)=>require('./matins-graduate-advice').kind(q,h)
const admissions=q=>academic(q)!=='eligibility'&&(application.test(str(q)) || (school.test(str(q)) && prep.test(str(q))&&!/温州肯恩|溫州肯恩|温肯|溫肯|美国肯恩|美國肯恩|\bWKU\b/i.test(str(q))))
const gpaConcept=q=>/啥意思|含[义義]|[举舉].{0,4}例|区[别別]|區別|什[么麼]意思|什么是|什麼是|是什么意思|是什麼意思|是什么|是什麼|怎么算|怎麼算|如何计算|如何計算|概念|定义|定義|\b(?:what is|what does|how is|define|definition|meaning|explain|difference)\b/i.test(str(q))&&!/我的|本人|我现在|我現在|算我的|\bmy\b/i.test(str(q))
const gpaOnly=q=>!gpaConcept(q)&&/\bGPA\b|绩点|績點/i.test(str(q))&&!academic(q)&&!admissions(q)&&!/毕业|畢業|最低|及格|通过|通過|录取|錄取|申请|申請|申研|研究生|硕士|碩士|博士|留学|留學|门槛|門檻|学分缺口|學分缺口|学分进度|學分進度|警告|资格|資格|辅修|輔修|\b(?:minimum|threshold|graduat\w*|degree (?:audit|requirements|progress)|academic progress|admission\w*|eligib\w*|probation|minor|university)\b/i.test(str(q))
const wantsSources=q=>{
 const text=str(q)
 const decline=/不要.{0,5}(?:链接|連結|来源|來源|出处|出處)|\b(?:no|without|omit|skip|(?:do not|don['’]t)\s+(?:need|add|include|show|give|provide|list))\s+(?:any\s+)?(?:official\s+)?(?:links?|sources?|citations?|references?)\b/i
 return !decline.test(text)&&/出处|出處|来源|來源|官方链接|官方連結|官网链接|官網連結|给.{0,5}链接|給.{0,5}連結|\b(?:sources?|citations?|official\s+links?|references?)\b/i.test(text)
}
const wantsRank=q=>/排名|排第|名次|\brank(?:ing)?\b|\bQS\b/i.test(str(q))
const wantsCourses=q=>prep.test(str(q))
const comparison=q=>/对比|對比|比较|比較|(?:有哪些|哪几个|哪幾個|推荐|推薦|有什[么麼]).{0,8}(?:项目|項目|硕士|碩士|学校|學校|方向)|\b(?:compare|list|options|which programs)\b/i.test(str(q))
const scheduleWords=q=>/排[课課]|[课課]表|[换換]班|[选選]班|避[开開雷].{0,16}(?:老师|老師|教授)|[课課].{0,8}(?:避[开開雷]|不[选選]|[冲衝]突|早八|[时時][间間])|(?:日[历曆]|keanwise).{0,10}(?:[课課班]|[时時][间間])|\b(?:timetable|class schedule|schedule (?:my |the )?(?:classes|courses|[a-z]{2,8}\s*\d{4})|(?:switch|change) (?:my )?sections?)\b/i.test(str(q))
// A prediction only guides tool selection. It cannot identify an account or authorize a write.
const readOnly=(q,history)=>scheduleMode(q)==='view' && !(history?.length&&
  (teacherOnly(q)||scheduleRevision(q,history)==='schedule')&&followUp(q,history)==='schedule')
const conversational=/^(?:hi|hey|hello|happy (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend)|good (?:morning|afternoon|evening))\b(?:[, ]+(?:friend|everyone|there|buddy|matins|[a-z ]{2,20}(?=!\s*(?:how|(?:are )?you))))?[!,. ]*(?:(?:how (?:are you|is it going)|(?:are )?you (?:good|okay|ok)(?: over there)?)[?!. ]*)?$|闲聊|聊会|聊到|聊聊天|晚安|击个掌|回讯息|回消息|辛苦你|再见|明[天儿]见|你.{0,9}有空|压韵|押韵|说法|写小说|口语的|语法|\b(?:happy (?:new year|holiday|birthday)|good ?(?:night|bye)|see you|chat with|high five|gramma\w*|translate|rewrit\w*|phrase|rhym\w*)\b/
const topic=/绩点|成绩|分数|过了没|考了|通过|有没有过|复习|补考|重修|挂科|及格|导入|打印|订阅|备份|插件|专业|辅修|主修|必修|学分|申请|留学|毕业|研究生|学费|大学|登录|设置|隐私|课表|换班|挪到|排课|上课|教室|课程|空堂|\b(?:gpa|grades?|marks?|scores?|transcript|pass(?:ed)?|classes?|timetable|schedule|sections?|courses?|room|lecture|university|fees|minor|major|help|import|career|degree|deadline|subscription|tuition|password|move|swap|shift|switch)\b/
function followUp(q,history) {
  if(!Array.isArray(history)||!history.length||q.length>100)return ''
  const t=normalize(q).trim()
  // Only inherit a missing subject. A complete new question wins over a
  // discourse marker such as "and", "那" or "also".
  if(record.support(q)||conversational.test(t))return ''
  const turns=history.filter(m=>m?.role==='user'&&m.content).slice(-4)
  if(!turns.length)return ''
  const last=route(turns.at(-1).content,turns.slice(0,-1))
  if(teacherOnly(q))return last==='schedule'?'schedule':'view'
  if(last==='schedule'){
    const revision=scheduleRevision(q,history)
    if(revision)return revision
  }
  if(last==='other')return ''
  if(['view','schedule'].includes(last)&&!readOnly(q)&&
     /\b(?:leave|keep|make)\b.{0,45}\b(?:free|clear|open)\b|\bblock (?:out|off)\b|(?:周[一二三四五六日天]|[上下]午).{0,10}(?:不能去|没法去|去不了)/.test(t))return 'schedule'
  if(last==='import' && /^(?:(?:also )?(?:include|read|use|import|add|scan) (?:the |that |this )?)?(?:back|other|next|second|last|remaining) (?:pages?|sides?|sheets?)(?: too| as well)?(?:,? please)?[.?!]*$/.test(t))return 'import'
  const contextual=classify(q,undefined,last)
  // A clear new task overrides a conversational prefix or an incidental day.
  // For a fragment, only the last task category may be carried over.
  if(contextual.label!==last && contextual.confidence>=0.7)return ''
  if(topic.test(t) && (contextual.label!==last || contextual.confidence<0.72))return ''
  if(['view','schedule'].includes(last)){
    if(readOnly(q))return 'view'
    if(/避[开雷]|换成|调整|调到|[挪改]到|重排|再排|别排|都排|空出|优先|\b(?:avoid|switch|move|prefer|reschedule|instead)\b/.test(t))return 'schedule'
    if(/哪天|在哪|谁教|几点|空闲|有课|冲突|有空|when|where|who|am i free/.test(t))return 'view'
    if(/周[一二三四五六日天]|[上中下]午|早上|晚上|那堂|那节|\b(?:lab|earlier|later|mornings?|afternoon|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)\b/.test(t))return last
  }
  if(contextual.label===last&&contextual.confidence>=0.62)return last
  if(last==='study' && /算上|学期|实习|大[四三二一]|交换|\b(?:terms?|semesters?|internship|exchange)\b/.test(t))return last
  if(last==='import' && /页|一起录|那几行|\b(?:pages?|rows?|sheet|scan|back side)\b/.test(t))return last
  if(last==='grades' && /那次|[那去]年|列出来|考的|[计合]算|\b(?:attempts?|both|compare|side by side)\b/.test(t))return last
  if(/^(?:那|还|再|也|换|改|这个|继续|同样|上上|就|整个|整页|要前者|要后者|下一|之前的|后者|前者|这样|其中|刚才|相同|都|所有|上学期|本学期|这学期|春季|秋季|@|#|(?:and|also|instead|what about|how about|same|then|only|what if|all at|all of|both|the (?:first|second|other|last|former|latter)|that|those|tomorrow|next semester)\b)|(?:呢|如何)[?。!]*$/i.test(t))return last
  return ''
}
function route(q,history=[]) {
  const text=activeRequest(q).replace(/^(?:hi|hey|hello|good (?:morning|afternoon|evening))(?: there| matins)?[,!.\s]+(?=\S)/i,'')
  const t=normalize(text).replace(/\bgpaway\b/g,'site')
  if(official(q)||conversational.test(t))return 'other'
  if(require('./matins-grade-sync').intent(text,history))return 'other'
  if(/课表|日历|calendar|timetable|schedule/.test(t)&&/颜色|顏色|配色|字体|字體|外观|外觀|\b(?:colou?rs?|font|appearance|theme)\b/.test(t))return 'other'
  if(/(?:[简簡][历歷]|履历|翻成|翻译|图例|图案|开关|图标|小点|右上角|按钮|菜单|操作入口|怎么操作|哪里操作|开启|设置|在哪.{0,3}(?:导入|上传)|功能在哪|如何使用|介绍一下.{0,5}专业|简介一下.{0,6}专业)|\b(?:feature|menu|button|where do i|where can i (?:find|enable)|how to (?:use|install))\b/.test(t)&&!/(?:上课|教室|讲课|when|classroom|where do i (?:go for|attend|have class))/.test(t))return 'other'
  const topic=academic(text,history)||graduate(text,history)
  if(!topic&&record.support(text) && !/(?:课|班|schedule|section)/.test(t))return 'other'
  if(admissions(text)&&/最低|门槛|要求|录取条件|\b(?:minimum|threshold|cutoff|require\w*)\b/.test(t)&&
    /绩点|均分|gpa/.test(t)&&!/(?:我|本人|同学|她|[其]他人|[记录导]入|多少分能申请|\b(?:my|i|his|her|their|mine|our|friend|roommate)\b)/.test(t))return 'other'
  const plan=study.request(text,history)
  if(plan?.mode==='draft'||plan?.mode==='discard')return 'study'
  if(plan?.mode==='ambiguous')return 'other'
  if(topic)return topic==='target'?'grades':'study'
  const follow=followUp(text,history)
  if(follow)return follow
  if(teacherOnly(text))return 'view'
  if(/插件|打印|不更新|[订訂][阅閱]|[导導]出|[备備]份|[无無]法登[录錄]|同步.{0,4}(?:失[败敗]|[问問][题題]|不|错误)|\b(?:print|download|export|subscriptions?|plug-?in|extension|troubleshoot)\b/i.test(text))return 'other'
  if(/(?:[学學]费|食堂|停车|宿舍|校园卡|社团|奖学金申请|\b(?:parking|tuition|libraries|dining|library hours|housing)\b)/.test(t)&&!/(?:[上赶]课|挪|有空|周[一二三四五六日天]|[选排换]班|今天的课|课表|下一|哪里上|next class)/.test(t))return 'other'
  if(/(?:手打|手写|纸上|行|页|附件|抄).{0,12}(?:[汇录导]入|预览|补登)/.test(t))return 'import'
  if(/(?:专业.{0,8}重叠|(?:还差|平均|以后|剩下)每学期|(?<!最)后[三两二]年.{0,12}学分|毕业.{0,8}要求)|\b(?:graduat\w* on time|minimum grade .{0,25}(?:move on|to (?:pass|continue|take)))\b/.test(t)&&!/考试|成绩单|grade report/.test(t))return 'study'
  if(/\bhow (?:does|do) (?:prof|professor|the lecturer|teachers?)\b/.test(t))return 'other'
  if(record.request(text))return 'import'
  if(/双学位|课程路径|后面几年|每学期.{0,10}(?:学分|课)|\b(?:degree (?:audit|requirements)|remaining requirements|to graduate by)\b/.test(t))return 'study'
  if(/(?:实际|已经)?(?:入咗|揀咗|分咗|排咗|派咗|编咗)(?:去|喺)?(?:邊|边)(?:一)?[班組组堂节]|\bwhich (?:section|group) (?:did i get|am i in)\b/i.test(t))return 'view'
  if(/有排到|已经排到|是不是排到/.test(t))return 'view'
  const mode=scheduleMode(text)
  if(mode==='view'&&scheduleTopic.test(t)&&!/(?:成绩|分数|绩点|学分|通过|及格|grades?|gpa|marks?)/.test(t))return 'view'
  if(mode==='schedule'&&!/(?:专业|辅修|必修|毕业|四年|规划|课程顺序|\b(?:degree|prereq\w*|major|minor|graduate|years?|semesters)\b)/.test(t))return 'schedule'
  if(/(?:上|下|第一|最后)[一几]?([堂节]|门课).{0,16}(?:去|往|到|在哪|哪里)|下[一节堂].{0,12}(?:楼|栋|走|跑)|(?:今天|这周).{0,8}(?:有课|空堂)/.test(t))return 'view'
  if(/(?:出分|给分出了|[月模]考|分是不是|成绩出来|考了|飞过|挂没挂|过了没|有过吗|满分多少|\b(?:did i pass|what letter did|my final score)\b)/.test(t))return 'grades'
  if(/(?:毕业|必修|辅修|转系).{0,15}(?:差|缺|学分|学期)|\b(?:so i can graduate|to graduate by|minor requirements?)\b/.test(t))return 'study'
  if(/(?:(?:转入|交换|通识|重修|选修).{0,4}学分|学分).{0,8}(?:计入|影响|算入).{0,3}(?:gpa|绩点)|\b(?:are|is|do|does) (?:transfer|pass.fail|elective|accepted) (?:credits?|courses?|grades?)\b/.test(t)&&!/(?:我|\bmy\b)/.test(t))return 'other'
  if(gpaConcept(text)&&/(?:绩点|均分|学分|分数|gpa|grade|average|credit)/.test(t))return 'other'
  if(!record.reviewAllowed(text)&&/(?:成绩|分数|绩点|学期平均|grades?|gpa|marks?)/.test(t))return 'grades'
  if(/(?:选中的?|已选|现有|当前|原有|原定).{0,15}(?:哪天|哪门|哪一|开课|谁|几点|冲突|太挤|有空|教师|楼|教室|日期|时间|是啥)/.test(t)&&!/(?:帮我|再|然后).{0,4}(?:调到|换|改成|重排|挪到)/.test(t))return 'view'
  if(/(?:排班|换班|排课|换个班|挑班|选班).{0,18}(?:避|教授|老师|不要|空出|@)|(?:避雷|避开).{0,12}(?:教授|老师|早八)|(?:choose|need|pick|assign|find).{0,30}(?:section).{0,16}(?:each|every)/.test(t))return 'schedule'
  if(/(?:几点|哪天|有没有).{0,14}(?:教室|上课|下课|早课|晚课|冲突|撞课)|(?:is|am|are|was|did) .{0,50}(?:selected|registered|enrolled|signed up|already in)/.test(t))return 'view'
  if(/(?:补考|重考|挂科|是否及格|有没有过|我.{0,7}及格|是否通过|\b(?:flunk\w*|fail\w*|passed)\b)/.test(t)&&!/毕业|要求|申请|先修/.test(t))return 'grades'
  if(overviewOnly(text)||admissions(text)&&!/先修|prerequisites?|\b(?:my degree|my major|in order to graduate|need to graduate|graduation)\b/i.test(text))return 'other'
  if(/辅修|双修|双学位|转.{0,4}(?:专业|商科|学院)|(?:毕业|还[差缺]).{0,12}(?:学分|要求|条件|门槛|课)|(?:多少|哪些|哪些课).{0,10}毕业|没[学修上].{0,5}(?:不能|影响)|\b(?:major|minor|graduation|prerequisites?|degree)\b/.test(t)&&!/成绩|成绩单|grade|gpa/.test(t))return 'study'
  if(/几个学期|几个學期|[学學]分.{0,15}均[匀衡]|后面几年|四年|[学學][业業][规規][划劃]|培养方案|[课課]程[顺順]序|four.year|academic plan/i.test(text))return 'study'
  if(/(?:及格|重修|学期平均|拿[到过了]? *[a-f][+-]?(?![a-z])|(?:是|还是) *[a-f][+-]?(?![a-z])|\b(?:flunk\w*|retakes?|resits?|fail\w*|passed)\b)/.test(t))return 'grades'
  if(gpaOnly(text)||!gpaConcept(text)&&/(?:查|我|上[学學]期).{0,20}(?:成[绩績]|分[数數])|my (?:grade|result|mark|score)/i.test(text))return 'grades'
  if(/[调調]出.{0,10}[课課]|有(?:沒有|没|没有)?排到|已[经經]?[选選]了|(?:[查列看]|[显顯]示).{0,7}(?:我|[这這]周|已[选選])?.{0,5}[课課]表|when do i|do i have|what'?s on my/i.test(text)&&!/(?:避|[换換]|[调調]到|重排|安[排]|[挪改]到)/.test(text))return 'view'
  if(/(?:帮|幫|给|給|替)我.{0,3}(?:[配挑搭选選]一?|凑).{0,8}(?:[门門班]|[课課表]|[冲衝]突)/.test(text))return 'schedule'
  if(/(?:选个|挑个|换|调成|调到|推到|往后|推迟|提前|改成|挪|重新排|避雷|错开|空出|腾出|调开).{0,25}(?:课|班|早|午|@|老师|教授|周[一二三四五六日天])|\b(?:shift|reschedule|swap|rearrange|move|switch|fit|keep|try for|prioriti[sz]e)\b.{0,40}\b(?:slot|time|timeta\w*|schedule|morning|lecture|section|day|classes?|courses?|free)/.test(t))return 'schedule'
  if(/(?:\b(?:my|this|today|tomorrow) .{0,35}(?:class|lecture|section)|(?:my|the) (?:class )?room\b)/.test(t)&&/(?:what|where|which|room|location|what time)/.test(t)&&!/(?:prefer|avoid|move|choose|select a|change|schedule my)/.test(t))return 'view'
  const result=classify(text)
  if(result.confidence>=0.42 && result.label!=='other')return result.label
  if(/(?:课.{0,6}在哪|哪里上课|哪间上课|教室在哪|课表|哪一班|有空|空闲|谁教|分在哪|几节课|教室|\b(?:sections?|classroom|lectures?|tutorials?|timetable)\b)/.test(t)&&!/(?:想换|能换|再排|避|改到|调到|排课|不要|选班|prefer|avoid|change|move|switch|replace|schedule my)/.test(t))return 'view'
  if(scheduleWords(text))return /排[课課]|[换換][班到]|[调調]整|[选選]班|避[开開雷]|(?:安排|更改|修改)|switch|change|schedule my/i.test(text)?'schedule':'view'
  return 'other'
}
const schedule=(q,h)=>['view','schedule'].includes(route(q,h))
// A second, offline classifier may suppress a public lookup, but can never
// authorize a tool, expose a record, or stop a reply from the account itself.
function personalContext(q){
  const text=str(q)
  if(/(?:[学學][习習]|[访訪][问問]|考勤|出勤|作[业業]|[课課]堂表[现現])(?:[记記紀][录錄]|明[细細]|情[况況])|[课課]程[轨軌][迹跡]|(?:作[业業]|[报報]告|report).{0,12}(?:交了[没沒]|缺交|漏交)|\b(?:my|his|her|their) (?:semester |final |year |last |personal |academic )*(?:average|attendance|record|assignment history|results?|rank|marks?|scores?)\b/i.test(text))return true
  if(/(?:我|本人|[个個]人).{0,14}(?:均分|均[绩績]|[绩績][点點]|排名|gpa|雅思|托福|[总總]分).{0,6}\d|\b(?:i (?:got|gotten|scored|have|had|hold|earned)|my).{0,20}\b(?:gpa|score|average|gre|toefl|ielts|rank|mark)\b.{0,10}\d/i.test(text))return true
  const guess=classify(text,require('./matins-privacy-weights.json'))
  return guess.label==='personal'&&guess.confidence>=0.65
}
function privateTurn(q,history){
  const intent=route(q,history)
  return Boolean(academic(q,history)||graduate(q,history)) || personalContext(q) || ['view','schedule','grades','import'].includes(intent) ||
    (intent==='study' && !admissions(q)) ||
    /[学學][号號]|[账帳]号|[\w.+-]+@[\w-]+\.|\bstudent (?:id|number)\b|\b\d{7,}\b/i.test(str(q)) ||
    /(?:我|本人|当前[账帳]号|同[学學]).{0,25}(?:[绩績]点|成[绩績]|分[数數]|[课課]表|[选選]了|[录錄]入|学号|gpa)|\bmy (?:gpa|student|id|record|transcript|schedule|major|credits?)\b/i.test(str(q)) ||
    !admissions(q) && /成[绩績]|分[数數]|[课課]表|[个個]人[学學][业業]|本人|我叫|\b(?:transcript|my grades|my scores|my classes)\b/i.test(str(q))
}
function allowTool(name,q,history){
  if(official(q))return false
  if(name==='generate_study_plan_draft'||name==='plan_keanwise_schedule'){
    const mode=study.request(q,history)?.mode
    if(mode==='discard'||mode==='ambiguous')return false
    if(mode==='read'&&name==='generate_study_plan_draft')return false
    if(mode==='draft'&&name==='plan_keanwise_schedule')return false
  }
  if(schedule(q,history))return !['generate_study_plan_draft','search_knowledge_and_web','analyze_grad_admissions'].includes(name)
  if(overviewOnly(q))return name==='search_knowledge_and_web'
  if(gpaOnly(q))return !['run_graduation_audit','analyze_grad_admissions'].includes(name)
  return true
}
function instruction(q,history){
  const intent=route(q,history)
  const topic=academic(q,history)||graduate(q,history)
  if(topic==='admissions')return '\n用本人本科专业和实际修课对照目标项目。先说最值得补的差距，区分申请条件与准备建议。'
  if(topic==='roadmap')return '\n承接已选目标，先推荐最适合的辅修及理由。结合已修课程和培养方案，从指定学期列出可行顺序。'
  if(topic==='progress')return '\n结合 run_graduation_audit 先说本人累计 GPA、已获学分和未完成的本科要求，选出优先处理的课程。'
  if(topic==='eligibility')return '\n先回答这学期能否修读，再按本次 KeanWISE 条件和当前学籍说明已满足、还差哪项。'
  if(topic==='load')return '\n根据指定学期已登记学分和适用上限说明加课后的总数和下一步。'
  if(topic==='target')return '\n结合目标学期的课程和累计绩点学分，先回答达到目标需要的学期 GPA，再给一组可行成绩。'
  if(intent==='view')return '\n用 plan_keanwise_schedule 的 view 查看当前账号的实际安排。只回答问到的日期、课程、空档或冲突，不建议改班。'
  if(intent==='grades' && !gpaOnly(q))return '\n本轮查询当前登录账号的成绩。用 get_student_academic_profile 获取本人实际数据。讲清具体课号、学期和成绩，未录入时直接说明。'
  if(intent==='import')return '\n处理成绩导入。先展示待核对的课程和成绩。只有用户在站内确认才能保存，不声称已经入库。'
  if(intent==='schedule')return '\n本轮排课必须先使用 plan_keanwise_schedule，忠实传入教师、时间及课号要求。不能擅自放松限制。无法安排时解释具体原因，不生成替代的学期规划。'
  if(overviewOnly(q))return '\n当前只是院校简介/一般了解；只回答这所学校的简介、特点或明确问到的排名。不要自发分析研究生项目、申请门槛、招生轮次或个人资格。'
  if(gpaOnly(q))return '\n当前仅分析个人 GPA：说当前累计及学期趋势、实际计入绩点的课程和学分权重、主要拖累项与提升建议。不要主动给毕业/专业最低绩点、通过线、申请资格、学业警告或学分缺口；明确问这些时才另行分析。不要自行设定用户没有指定的目标 GPA。'
  return ''
}
module.exports={readOnly,official,route,privateTurn,personalContext,schedule,overviewOnly,admissions,gpaOnly,wantsSources,wantsRank,wantsCourses,comparison,allowTool,instruction}
