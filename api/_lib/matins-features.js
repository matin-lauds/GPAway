'use strict'

// Features are computed in memory. No utterances, identifiers or scores are indexed.
const vocabulary = {
  progressReview:/学业进度|学业情况|学业表现|毕业进度|\b(?:academically|academic progress|progress (?:toward|through) (?:my|the) degree)\b/,
  backgroundMatch:/我的.{0,8}(?:学业背景|申请背景|课程背景)|\bmy (?:academic |undergraduate )?(?:background|preparation|qualifications?|coursework)\b/,
  unchanged:/只(?:想|要|是|需)?(?:查|看|核对|确认|查询|知道|了解)|(?:别|勿|不用|不要|无需|不必).{0,5}(?:动|换|改|调整|重排|建议|推荐)|不动|原封|\b(?:without (?:changing|editing)|leave (?:it|them|everything) alone|just (?:tell|show|check)|do not (?:move|change)|don['’]?t (?:touch|change|move|edit))\b/,
  actual:/上哪|哪(?:堂|天|几节|几堂|栋|间|座|楼|位)|(?:几点|几时|何时).{0,6}(?:散|开|完|放|结束)|下一[节堂]|几楼|有排|空堂|撞不撞|冲不冲|能赶上|\b(?:where|when|who|next class|current (?:timetable|section)|clash|supposed to be|between classes|room|which building)\b/,
  proposal:/给我(?:排|挑|配|找)|帮[我忙].{0,8}(?:排|挑|换|挪)|换个|调到|另[一找给]|别的班|调过去|方案|草稿|腾出|加进|凑齐|避雷|避开|\b(?:new|different|alternate|another|alternative) (?:@ |my )?(?:slot|time|section|class|schedule)|\b(?:reschedul\w*|swapp?ing|rewor[kd]|rearrange|draft|propose|sign me up|fit me in|move (?:me|my)|add @|avoid|keep .{0,16} free)\b/,
  store:/转(?:到|进)|搬进|补登|补[进上]|做成|誊[进入]|记录到|读进|登记到|录进|弄[进到]|写到|存进|归档|塞到|抄[进入]|记到|放[到进]|待确认|导进|扫一下|\b(?:into|onto|post|transcribe|extract|save|import|preview|transfer|enter|record|log|populate|copy|upload|fill|scan)\b/,
  destination:/账号|账户|站内|成绩本|存档|名下|档案|系统里|记录里|\b(?:gpaway|profile|account|records?|site|database)\b/,
  scored:/出分|判分|得[几多]|挂没挂|[通没]过|过没|没过|低空飞|[分绩].{0,5}出来|考的|考[多少了过]|[月模]考|等第|总分|红字|不及格|考砸|学分绩|\b(?:pass|passing|flunk|letter|score|final|earned|fail|bombed|got|did i get|result|marked)\b/,
  pathway:/学业|转系|能毕业|学位|还差|几年|主辅修|后续|毕业|[几每]个?学期|每年|学分认|先修|必修|培养方案|\b(?:gen eds?|on track|prereq\w*|earlier than|graduat\w*|course load|degree|major|minor|sequence|transfer credits|terms|semesters|internship)\b/,
  help:/为什么|找不到|出错|卡住|权限|在哪点|进不去|没反应|开关|操作|界面|收费|订阅|设置|打印|卡顿|超时|怎么用|大小限制|\b(?:button|issue|how can i (?:use|turn)|keeps|won['’]?t|stuck|error|broken|crash\w*|print|updat\w*|download|export|visibility|privacy)\b/,
  social:/谢谢|辛苦|点个赞|晚安|早安|拜拜|闲聊|你是谁|聊天|聊天气|推荐餐|说一句|假期|想吃|晚饭|开玩笑|作文|小说|翻译|\b(?:hi|hey there|thank\w*|joke|story|poem|essay|rewrite|grammar|translate|goodbye|good night|dinner|food|sport|movies?|gaming)\b/,
  assigned:/原有|当前|现有|目前|已[经选定排报]|选了|登记的|选中|排到|上[哪什]|几班|是否有|哪几个班|到时|原先|已有|我的课|我周|\b(?:current|selected|already|assigned|registered|enrolled|signed up|did i|which class|am i|do i have|my (?:weekly |class )?schedule)\b/,
  queryTime:/星期几|周几|有没有|何时|几[点时]|哪[一天间]|[有没]课|第.{0,3}节|教室|地点|\b(?:where|when|room|location|what time|what days?|is there|in my schedule)\b/,
  requestChange:/改一下|推[到迟]|延后|挪到|变成|重来|换[班到成个成]|挑[一出个]|[配排]出|选[个一班]|帮我[挑选配]|给我[挑选配]|想[要选换]|生成|方案|[找排].{0,9}班|\b(?:i need|i want|want to|give me|put me|need to|swap|choose|pick|move|select|want|change|assign|create|give me a)\b/,
  personal:/我|本人|自己|\b(?:my|me|i|mine)\b/,
  appHelp:/入口|不显示|说明|按钮|开关|转圈|不了|异常|怎么用|登录|故障|更新失败|卡住|订阅|打印|导出|安装|设置|\b(?:button|feature|option|menu|tab|format|supported|settings|enable|uninstall|how do i|subscribe|print|failed|error|extension|export)\b/,
  targetGrade:/加权|平均|均分|绩点|学分绩|几分|多少分|成绩高|拿了|得分|[通不]过了|挂科|及格|\b(?:gpa|average|passing grade|passed|failed|scored?)\b/,
  progression:/还要修|先修|先上|还差|缺[几哪]|能毕业|剩余学分|培养|修满|修完|转学分|双修|辅修|\b(?:graduation|graduate|transfer credits|prerequisites?|how many more|in my major|degree|minor)\b/,
  calendar:/课表|课程表|日历|时间表|每周|上几天|每星期|\btimetables?\b|\bschedule\b/,
  time:/几节|第.{0,3}节|几堂|哪节|早堂|晚堂|第一堂|几点|什么时间|哪天|周几|早上|上午|中午|下午|晚上|晚班|下课|上课|早八|早课|哪个时段|\b(?:days?|time|starts?|afternoon|morning|evening|when|clash|hours?|lectures?|weekly|mornings?|tutorials?|noon|lunch|periods?)\b/,
  day:/周[一二三四五六日天]|今天|明天|这周|下周|\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|today|tomorrow)\b/,
  free:/有空|空白|没安排|空闲|空档|空隙|空余|没课|有时间|\b(?:free|gaps?|break|available|between)\b/,
  clash:/重叠|撞在|同一时间|冲突|撞课|撞了|撞上|\b(?:clash\w*|conflict\w*|overlap\w*)\b/,
  location:/在哪|哪儿|哪里|地点|教室|上课的楼|在哪上|几楼|哪栋|几号楼|楼上|哪间|几室|\b(?:classroom|room|where|location|held)\b/,
  staff:/老师|教授|教师|谁教|谁上|谁带|授课|任课|哪位|\b(?:leading|teach\w*|professor|lecturer|instructor|taught)\b/,
  sections:/哪一班|哪个班|几班|哪班|登记|报了|分到|班级|班号|选班|的班|班吗|那个班|上午班|下午班|班次|时段|\b(?:time slot|sections?)\b/,
  change:/换|调成|调整|调到|调走|推到|往后|推迟|提前|推后|推迟到|错开|调进|改到|改成|挪|往.{0,6}放|重新排|\b(?:shift|switch|move|join|change|swap|replace|transfer|shuffle|push|rearrange|rework)\b/,
  avoid:/空出|腾出|留出|躲开|不排|优先|要选|别给|别选|别排|避雷|避开|不要|不想|不选|尽量|排除|跳过|空出来|空着|排在|只要|没课的|\b(?:skip|avoid|exclude|without|leave|keep|only|no|instead|prefer|except|later|earlier|clear)\b/,
  arrange:/排[一好下个进到版课](?!课吗)|[帮能给可想试]我?排|做一版|改一下|生成|选个|具体安排|帮我选|帮我挑|挑个|调课|加课|找.{0,12}班|草拟|重排|凑|安排.{0,6}课|安排.{0,6}@|\b(?:reschedule|put|fit|arrange|build|find|schedule my|schedule a|make me|set up|draft|try for|rebuild)\b/,
  see:/确认|原先|只看|现有|现在哪|当前|不动|别改|是不是|一下现在|上几次|查询|查一下|列出|已经|已选|选了|我选|有几|有没有|上什么|有啥课|什么课|查看|看看|\b(?:show|list|which|do i|where|when|what days|what time|registered|enrolled|get into|am i|did i|right now|already|current|who)\b/,
  term:/下学期|本学期|上学期|这学期|春季|秋季|\b(?:semester|term|spring|fall)\b/,
  program:/转专|转去|改读|转.{1,5}科|专业|主修|辅修|双修|修读|必修|选修|学业|毕业|通识|剩下|\b(?:graduat\w*|degree|major\w*|minor\w*|program|concentration|requirements?|core|electives?|degree plan)\b/,
  sequence:/还差|还缺|还要修|还得修|学分缺口|门槛|没学|没修|先修|前置|先学|先读|顺序|先后|放[在哪]|适合|多年|四年|大[一二三四几]|高年级|[几哪]个?学期|[几三四]个学期|第.{1,3}学期|长[期远]|规划|计划|路线|路径|建议.{0,4}[学选修]|选什么|选哪些|\b(?:prereq\w*|sequence|before|after completing|should i|four|years?|plan|order|remaining|what to take|how many more|coursework|semesters)\b/,
  gpa:/绩点|均绩|平均分|均分|平均|重修|学分|目标|走势|拉分|提升|拉低|\b(?:gpa|retak\w*|average|credits?|forecast|trend)\b/,
  result:/成绩|重考|补考|分数|不及格|等第|科目|这次|上次|上学期|(?:是|拿到?|得了?|几个|给了?我|还是) *[a-f][+-]?(?![a-z])|考.{0,5}分|及格|考试|期中|期末|总评|挂科|小测|考得|得分|多少分|几分|等级|\b(?:grades?|marks?|results?|flunk\w*|scores?|pass\w*|fail\w*|resit\w*|recor?ded|exam|midterm|test|quiz\w*|how (?:did|am) i)\b/,
  report:/成绩[单表]|成绩截图|成绩报告|\b(?:transcript|report card|grade (?:report|sheet|table))\b/,
  input:/添加|誊到|抄到|誊进|登到|辨识|核实|预览|确认后|导入|录入|录到|录进|录成绩|汇入|上传|识别|批量|填|写进|写入|记进|记到|存到|更新学期|课号和等级|提取|读[取出]|搬到|\b(?:transcribe|import\w*|upload\w*|save|enter|fill|log|process|read|copy|scan|add)\b/,
  file:/纸质|附图|快照|图里|图片|照片|附件|表格|表里|截[图屏]|文件|pdf|excel|\b(?:sheet|screenshot|picture|photo|file|attach\w*|spreadsheet|image|rows?|printout|report)\b/,
  product:/入口|菜单|哪里设置|入口在哪|如何操作|怎么用|在哪里|如何启用|怎么开|卡住|太大|过大|失败|报错|上传不了|插件|安装|会员|打印|导出|下载|订阅|验证码|账号设置|通行密钥|权限|隐私|邮箱|密码|登录不了|头像|备份|升级|格式|不显示|不同步|不更新|没反应|怎么办|支持|\b(?:not working|issue|trouble|problem|failed|failure|configure|stuck|timeout|enable|plugin|subscription\w*|install\w*|sync issue|print|export|download|extension|password|settings?|formats?|privacy|account settings|not showing)\b/,
  concept:/含义|什么意思|解释一下|举例|是什么|如何定义|区别|举个|指的是什么|\b(?:define|definition|example|what does|what is a|difference|mean|meaning|explain)\b/,
  public:/申请|研究生|留学|录取|学费|截止|食堂|宿舍|概况|图书馆|校园|奖学金|\b(?:campus|tuition|fee|admissions?|application|services|library|deadline|university)\b/
}

const variants='課點績級學選調師換開個張詢冊遲錄識單錶寫檔傳圖讀計劃專業組與現實別數時後幾間麼這餘裡週幫衝匯導體續暫報練講線過採筆畫畢輔轉掛據礎氣庫認減準該對長習滿請雙還會沒讓嗎費備題併機項證縮錯夠門檢發設關聯當來態結標誰臨總舉問書達補額動應並舊條擇權說佔謝曆團員語於覺創節審網執確蘇訂閱僅頓棟諮寢產儲訊擬嘗敗進辦連離遞評遠屆鐘類試曉稱區話飛預覽內務統顯邊決記將則擔遷揀諾頁'
const simplified='课点绩级学选调师换开个张询册迟录识单表写档传图读计划专业组与现实别数时后几间么这余里周帮冲汇导体续暂报练讲线过采笔画毕辅转挂据础气库认减准该对长习满请双还会没让吗费备题并机项证缩错够门检发设关联当来态结标谁临总举问书达补额动应并旧条择权说占谢历团员语于觉创节审网执确苏订阅仅顿栋咨寝产储讯拟尝败进办连离递评远届钟类试晓称区话飞预览内务统显边决记将则担迁拣诺页'
const map = new Map([...variants].map((ch,i)=>[ch,simplified[i]]))
function normalize(value, courseMarker) {
  return Array.from(String(value||'').slice(0,1000).normalize('NFKC').toLowerCase(),c=>map.get(c)||c).join('')
    .replace(/星期|礼拜|禮拜/g,'周')
    .replace(/\b(?:autumn|fall|winter|summer|spring|year|class|since|room|term|semester) (?=20\d\d\b)/g,m=>m.trim()+'·')
    .replace(/\b[a-z]{2,8}[ *-]*\d{3,4}[a-z]?(?:\*[a-z]?\d+)?\b/g,typeof courseMarker==='function'?courseMarker:'@')
    .replace(/帳|賬/g,'账').replace(/戶/g,'户').replace(/託/g,'托').replace(/議/g,'议').replace(/試/g,'试')
    .replace(/\d+(?:[.:]\d+)*/g,'#').replace(/[\u200b-\u200f\ufeff]/g,'')
}
function features(value,previous,lexicalWeight=0.38){
  const q=normalize(value),tokens=new Map()
  for(const [key,re] of Object.entries(vocabulary))if(re.test(q))tokens.set(key,1)
  if(q.includes('@'))tokens.set('course',0.6)
  for(const [key,parts] of Object.entries({
    reviewBeforeWrite:['store','report'],storeGrade:['store','result'],sendGrade:['result','destination'],proof:['scored','personal'],
    visibleNow:['actual','assigned'],proposalTime:['proposal','time'],newPlan:['proposal','sections'],howTo:['help','product'],
    myGrades:['personal','targetGrade'],needsSection:['requestChange','sections'],existingDay:['assigned','day'],lookupTime:['assigned','queryTime'],
    planned:['change','sections'],request:['arrange','time'],filters:['avoid','staff'],
    intent:['avoid','calendar'],existing:['calendar','see'],lookup:['see','sections'],
    movement:['change','time'],graduation:['program','gpa'],review:['input','result'],
    document:['file','input'],conceptHelp:['concept','gpa'],support:['input','product']
  }))if(parts.every(k=>tokens.has(k)))tokens.set(key,0.72)
  // Carry only the prior task category. Labels are never inferred from
  // account identifiers or model responses. A change of topic, a new verb
  // and an elliptical reply are distinct inputs to the learned weights.
  if(previous){
    const prior='prior/'+previous
    const length=(q.match(/[\p{Script=Han}]|[a-z]+|[@#]/gu)||[]).length
    tokens.set(prior,0.62)
    if(length<=8)tokens.set(prior+'/short',1.2)
    if(length>16)tokens.set(prior+'/long',0.8)
    if(/^(?:那[就么个]|还要|只要|上[一学]期|下[一学]期|第[一二三四五#]|就|也|前者|后者|都要|还有|另外一个|同样|这次|[那这][节堂科门张页]|(?:the |only |just |also |and |both |same |what about|how about|those |that ))|呢[。.?!]*$/i.test(q.trim()))tokens.set(prior+'/fragment',1)
    if(/(?:换个话题|另外|先不|不聊|对了|说起来|话说|算了|顺便|其实我|换个问题|问下|忽略)|\b(?:anyway|instead|new question|forget|never mind|different|unrelated|by the way|actually|switching)\b/.test(q))tokens.set(prior+'/shift',1)
  }
  // Character bigrams for Chinese and whole words for English augment the semantic features.
  for(const part of q.match(/[\p{Script=Han}]+|[a-z]{3,}/gu)||[]){
    if(/^[a-z]/.test(part))tokens.set('~'+part,lexicalWeight)
    else for(let j=1;j<part.length;j++)tokens.set('~'+part.slice(j-1,j+1),lexicalWeight)
  }
  return tokens
}

function score(tokens,model){
  const {labels,weights,scale}=model
  const scores=weights.bias.slice()
  let matched=0
  for(const [key,value] of tokens){
    if(!Object.hasOwn(weights,key))continue
    matched++
    const row=weights[key]
    for(let i=0;i<scores.length;i++)scores[i]+=value*row[i]
  }
  if(!matched)return {label:'other',confidence:0}
  const max=Math.max(...scores)
  const confidence=1/scores.reduce((sum,s)=>sum+Math.exp((s-max)/scale),0)
  return {label:labels[scores.indexOf(max)],confidence}
}

module.exports={features,normalize,score}
