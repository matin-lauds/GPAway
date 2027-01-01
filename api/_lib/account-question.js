'use strict'
const memory=require('./account-memory-question')
const {person,englishPerson,referenceHint}=require('./matins-reference')

// Conversation labels can change the wording of a question, never the account being read.
const confirm=['你想看的是当前登录账号的学业记录吗？','你想看的是目前登入帳號的學業紀錄嗎？','Do you mean the academic records in this signed-in account?']
const other=['我只能查看当前账号的记录。要查自己的成绩，可以直接告诉我课程或学期。','我只能查看目前帳號的紀錄。要查自己的成績，可以直接告訴我課程或學期。','I can only see this account’s records. For your grades, tell me the course or term.']
const memoryConfirm=[
  '你指的是当前登录账号的 Matins 记忆或对话吗？',
  '你指的是目前登入帳號的 Matins 記憶或對話嗎？',
  'Do you mean the Matins memory or conversations in this signed-in account?'
]
const memoryOther=[
  '我只能使用当前账号的 Matins 记忆和对话。要管理自己的摘要，请打开侧栏里的「记忆」。',
  '我只能使用目前帳號的 Matins 記憶和對話。要管理自己的摘要，請打開側欄裡的「記憶」。',
  'I can only use the Matins memory and conversations in this account. To manage your summary, open Memory in the sidebar.'
]
const cancel=['好的，这次不查询学业记录。','好的，這次不查詢學業紀錄。','Okay, I won’t look up academic records for this request.']
const intro=['你好！想先看看成绩，还是安排下学期的课？','你好！想先看看成績，還是安排下學期的課？','Hi! Would you like to check grades or plan next term’s classes?']

const timetable=/[课課](?:程)?表|的[课課]程|[时時][间間]表|[选選](?:了|的[课課]|[课課]|(?:什[么麼]|哪些)[课課])|[注註][册冊]|登[记記]的.{0,5}[课課]|[课課]程安排|上(?:什[么麼]|哪些)[课課]|\b(?:timetables?|schedules?|classes|courses?|enroll?\w*|registrations?)\b/i
const grade=/成[绩績]|[绩績][点點]|分[数數]|[学學]分|[学學][业業][记記紀][录錄]|[学學]籍[档檔]案|[课課]程[记記紀][录錄]|在修|已修|修了|修的[课課]|考了|[挂掛](?:科|了)|及格|[补補]考|\b(?:gpa|grades?|marks?|scores?|transcripts?|academic (?:records?|history)|records?|report cards?|results?|credits?|pass(?:ed)?|fail(?:ed)?)\b/i
// “How did my roommate do on the final?” has a record holder without the word “grade”.
const assessment=/(?:出分|[几幾多]分|考[得的]|[过過](?:[没沒][过過]|了[吗嗎])|[签簽]到|出勤|考[试試][结結]果|[考測测]了多少|作[业業][交上提记記]|[缺旷曠][课課]|[课課]堂表[现現]|[缺漏]交|[课課]表|哪天有[课課]|[几幾][门門][课課]|[进進]度|修完[了沒没]?|成績單)|\b(?:quiz(?:zes)?|(?:the|my|his|her|their|[a-z]+)['’]?s? (?:midterms?|finals?|exams?)|exam (?:outcome|results?)|completion (?:percentage|history|rate|status)|report card|progress report|attendance (?:record|rate|history)|course activity (?:log|record)|personal (?:timetable|calendar)|assignment history|academic standing)\b/i
const courseResult=/\b(?:what|how(?: (?:much|well))?) did .{1,60} (?:get|do|earn|score|receive) (?:in|for|on) [a-z]{2,10}[ *-]?\d{3,4}[a-z]?\b/i
const progress=/(?:通[过過]|[过過]了)[没沒]有|被[当當](?:[咗了]|[没沒]有)|[挂掛]了?[几幾][门門]|[学學][术術][档檔]案|[学學][习習](?:[记記紀][录錄]|[时時][长長]|[轨軌][迹跡])|[课課](?:[业業]|程)(?:[轨軌][迹跡]|完成度|清[单單]|明[细細])|(?:在[读讀]|修[读讀]|修[课課])[课課]|(?:上|修|[读讀])到(?:哪|第)|到第[几幾]章|[课課]堂表[现現]|(?:有|上)[啥咩][课課堂]|[计計]入了多少|(?:考|期中|期末|作[业業]|考[试試]|[总總]评).{0,5}(?:[几幾]多|多少|缺交|[结結]果|通[过過]|[过過]了|交了[沒没])|(?:堂|科目).{0,10}被[当當]|(?:科|[门門]).{0,8}[过過]了[没沒]|(?:final|quiz|midterm|report|project|paper).{0,6}(?:[几幾多]分|成[绩績]|交了|[过過]了|[记記紀][录錄])|\b(?:academic summary|study history|class rank(?:ing)?|last test|activity log|learning progress|assignment records?|registration status|resits?|retakes?)\b/i
function comparesPeople(t){
  if(/\b(?:compare mine (?:to|with)|both (?:mine|my) and|which of (?:us|the two))\b/i.test(t))return true
  if(/\b(?:he|she|they)\b.{0,48}\b(?:higher|lower|better|worse|more|less) than (?:me|mine|i)\b/i.test(t))return true
  for(const clause of t.split(/[,。;?!]/)){
    if(!/[谁誰][好高低多差]|[对對]比|比[较較]|放一[块塊起]|一起[看查]|分[别別]|都(?:考|拿|得)/.test(clause))continue
    const withWhom=clause.match(/我(?:自己)?[和跟与與](?:我?的)?\s*(.+)/)?.[1]||
      clause.match(/^(?:我的?)?(.+?)[和跟与與]我(?:自己|本人)?的/)?.[1]
    if(!withWhom)continue
    if(/^(?:我|本人|自己|[本这這上下每]一?[个個]?(?:[学學]期|[周週]|月)|[去今明]年|[春秋夏冬]季|平均|班[级級]|全[班年校]|同[级級]|专业|專業|前一|以前|之前|过去|過去|[现現]在|[往上]年|[中美]方|目[标標]|\d)/.test(withWhom))continue
    if(/^(?:(?:那|[这這]|另)(?:一)?[个個位名])?(?:我的?)?(?:同[学學]|室友|朋友|舍友|[他她]|[别別]人)|^[\p{Script=Han}·]{2,4}?(?:的|[上下本这這][学學]期|成[绩績]|[绩績][点點]|[课課]表|GPA)|^[a-z]{2,}\b/iu.test(withWhom))return true
  }
  return false
}
// A personal outcome can be requested without a transcript or a GPA.
// Reuse the same topic when checking nouns, personal subjects and short
// follow-ups. A question about an application or a policy is not an award.
const examEvent=/(?:考[试試]|考[场場]|缺考|[笔筆口][试試]|[测測][试試验驗]|[补補][测測]|[考测測]了?[过過]|[考測测]得|期[中末](?:考|(?=.{0,10}(?:考|成[绩績]|多少分)))|[随隨]堂[测測]|小[考测測]|考[号號]|[总總][评評](?!表)|(?<!平)均分|[绩績]分|卷面分|作[业業](?:交|[迟遲]交|逾期|[过過]期)|交(?:了|的|[过過]|[没沒])?作[业業])|\b(?:test results?|exam(?:ination)?s?|midterms?|finals?|orals?|quizzes|essay|assessment|test scores?)\b/i
const accountDetail=/(?:[他她]的平均分|[他她].{0,6}未通[过過]|[课課]怎[么麼]排|多少[门門][课課]?[没沒][过過]|在哪登[录錄入]|Matins\s*(?:偏好|[设設]定|[档檔]案)|[专專][业業]是|[记記]了哪些|[学學][习習][习習][惯慣]|改(?:一下)?偏好|[个個]人[档檔]案|[选選]的[专專][业業]|[毕畢][业業][证證]|[登注][录錄冊册入](?:[记記紀][录錄]|[历歷]史|[时時][间間])|上次登[录錄入]|在哪[个個]班|[几幾][号號]教室|[专專][业業]方向|[专專][业業][资資]料|选修[课課]清[单單]|[排选選][课課]偏好)|\b(?:personal (?:data|details|profile)|(?:saved |schedule |class |course |study )?preferences?|profile|login history|last login|account settings|declared major|major (?:did|does|has|is))\b/i
const activity=q=>memory.summary.test(q)||memory.chats.test(q)||accountDetail.test(q)
const details=[
  {
    topic:memory.chats,
    self:['我上次和你聊了什么','我上次和你聊了什麼','What did I ask you last time?']
  },
  {
    topic:memory.summary,
    self:['查看我的记忆摘要','查看我的記憶摘要','Show my memory summary']
  },
  {
    topic:/(?:成[绩績]|班[级級]|年[级級]|[专專][业業]|全?系|[学學][业業]|校[内內])?(?:排名|名次|排第?[几幾]|排多少名)|\b(?:(?:class|academic|cohort) rank(?:ing)?|rank(?:ed)? (?:in|this|last)|rank$|dean['’]s list)\b/i,
    self:['查看我的排名','查看我的排名','Show my class rank']
  },
  {
    topic:/(?:拿[到了]|[获獲]得?|[领領]到?|[评評]上|通[过過]|(?:拿|[领領])了?多少)[奖獎][学學]?金|[的有][奖獎][学學]金[吗嗎]?[。!?,]*$|[奖獎][学學]金(?:[结結]果|名[单單]|金?[额額]|[获獲][奖獎]|[发發]放[记記紀][录錄])|(?:\b(?:my|his|her|their)|['’]s) scholarships?[.?!]*$|\b(?:scholarship (?:award|decision|amount|result)s?|(?:win|won|get|got|receive[ds]?|earn(?:ed)?) (?:a |the |any )?(?:scholarships?|financial aid)|(?:scholarship|aid) (?:did|was|has) .{0,36}\b(?:win|won|get|receive|awarded))\b/i,
    self:['查看我的奖学金结果','查看我的獎學金結果','Show my scholarship results']
  },
  {
    topic:/出(?:[没沒]出)?勤|考勤|出席(?:率|[记記紀][录錄])|[迟遲]到|早退|缺勤|[缺旷曠](?:[课課]|了?(?:多少|[几幾一二三四五六七八九十\d]+)[节節堂]|了多少[课課])|去上[课課]了|\b(?:attendance|absences?|tardiness|(?:miss(?:ed)?|skip(?:ped)?|attend(?:ed)?) (?:any |a |the )?(?:class(?:es)?|lectures?|sessions?|labs?|orientation)|(?:lectures?|sessions?) did .{1,30} attend)\b/i,
    self:['查看我的出勤记录','查看我的出勤紀錄','Show my attendance record']
  },
  {
    topic:/[课課][堂内內](?:表[现現]|[参參][与與]|[发發]言)|\b(?:(?:classroom|in-class|class) (?:performance|participation)|(?:perform|do|doing) in class)\b/i,
    self:['查看我的课堂表现','查看我的課堂表現','Show my class participation']
  },
  {
    topic:examEvent,
    self:['查看我的考试记录','查看我的考試紀錄','Show my exam records']
  },
  {
    meeting:true,
    topic:/有(?:[没沒]有)?[课課]|[没沒]有?[课課]|上[课課](?:安排|地[点點]|[时時][间間])|[几幾][点點](?:去|[开開]始)?(?:[上下有][课課]|放[学學])|(?:在哪.{0,5}|何[时時]|什[么麼][时時]候|哪天|哪[儿兒裡里])[上下][课課]|上(?:什[么麼]|哪些)[课課]|第[一二三四五六七八九十几幾\d]+[节節](?:[课課]|是|有)|下(?:一)?[节節堂].{0,5}教室|\b(?:(?:first|last|next|(?:finish|leave|start|have)(?: a)?|in(?: a)?) (?:class|lecture)|(?:which|registered) sections?|which class|classroom|(?:out of|to) class)\b/i,
    self:['查看我的课表','查看我的課表','Show my schedule']
  }
]
const detail=q=>details.find(d=>d.topic.test(q))
const detailStart=new RegExp('^(?:'+details.map(d=>d.topic.source).join('|')+')','i')
const academic=q=>accountDetail.test(q)||grade.test(q)||timetable.test(q)||assessment.test(q)||courseResult.test(q)||progress.test(q)||!!detail(q)||/(?:拿了?|得了?)多少分/.test(q)
const own=/我(?:本人|自己|上.{0,10}[课課]|的(?!同[学學]|朋友|室友)|[这這][个個]?[账帳賬]|[这這上下本].{0,4}[课課周週学學]|.{0,3}(?:拿到|考了|在修|已修|[挂掛]科))|本人|自己|(?:本|[当當]前|目前|登[录錄入])[账帳賬][户戶号號]|\b(?:mine|(?:did|do|have|am) i\b|my own|my (?:[a-z-]+ ){0,3}(?:grades?|gpa|marks?|scores?|records?|transcript|classes|courses?|schedule|timetable|credits?|account))\b/i
const sameName=/重名|同名|same name|namesake/i
const compact=s=>s.normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/g,'').toLowerCase()

// A declaration belongs to its speaker. Do not treat a quoted answer or an ordinary
// "I am looking for ..." as a new name.
const cnIntro=/(?:^|[\s,，。！!?？])(?:其[实實])?(?:叫我|我(?:本人)?(?:名?叫|就?是)|我(?:本人)?的名字[是叫]|本人[是叫]|我的?姓名[是叫:：]|我才是)\s*(\p{Script=Han}(?:[ \t]*[\p{Script=Han}·]){1,5}?|[A-Za-z.'-]{2,22}(?:\s+[A-Za-z.'-]{2,22}){0,2})(?:本人|就行)?(?=[\s,，。？?!！、:：]|[请請]|[帮幫]我|查|$)/u
const enIntro=/(?:^|[,.!; ]+)(?:i['’]m|my name(?: is|['’]s)|i am|this is|call me|i go by)\s+([\p{Script=Han}·]{2,6}|[a-z.'-]{1,24}(?:\s+[a-z.'-]{1,24}){0,2}?)(?=[,;.:!?。]|\s+(?:and\s+)?(?:i|please|can|could|would|check|show)\b|$)/iu
// Reverse declarations must end at a clause boundary. “小林是我室友” names the roommate.
const reverseIntro=/(?:^|[,，。;；!?.]|[并並]?且)\s*([\p{Script=Han}·]{2,6}?|[a-z.'-]{1,24}(?:\s+[a-z.'-]{1,24}){0,2})\s*(?:就?是(?:我(?:本人|自己|的名[字称稱])?|自己|本人)|is (?:me|my name))(?=\s*[,，。;；!?.]|\s*$)/iu
function declaration(text){
  const m=text.match(cnIntro)||text.match(enIntro)||text.match(reverseIntro)
  if(!m){
    const self=text.match(/,\s*(?:that|this)(?:['’]s| is) me[.!]*$/i)
    const named=self&&text.slice(0,self.index).match(/^(?:[Cc]heck |[Ss]how (?:me )?|[Ll]ook up )?([A-Z][\p{L}'’-]+(?: [A-Z][\p{L}'’-]+){0,2})['’]s (.+)$/u)
    if(named&&degreeNoun.test(named[2])&&!nonPerson.test(named[1]))return {name:named[1],rest:text.slice(0,self.index)}
    return
  }
  const name=m[1].replace(/\.$/,'').trim()
  if(name.length<2||academic(name)||/^[我你他她]/.test(name)||/[专專][业業]|[学學][生年]|的(?:朋友|同[学學])|[转轉][学學]|[来的來]$/u.test(name))return
  if(/^(?:i['’]m|i am|this is)/i.test(m[0].trim())&&!/^[A-Z\p{Script=Han}]/u.test(name))return
  if(/(?:[导導老][师師]|教授|[家校][长長]|家[属屬]|教[职職]工|室友|舍友|同[学學窗]|[學学]生)$/.test(name))return
  if(/^(?:大[一二三四]|[学學]生|新生|本科|金融|替|代|[请請问問说說查找看想在來来要]|一[个個]|自己的|本人|(?:looking|trying|studying|asking|taking|not|a|an|the|here|interested)\b)/i.test(name))return
  return {name,rest:text.replace(m[0],' ').replace(/^(?:你好|您好|嗨|哈[啰囉喽]|hi\b|hello\b)?[,.;!，。！:\s]*/i,'').trim()}
}

// Check the owner of the record, not every person mentioned in the conversation.
// A request involving multiple owners is out of scope even when one of them is "me".
const exclude=/(?:不|[别別沒没])(?:是|有|用|要|想|在|需要|必|再|去|先|[让讓]你|[查找看问問]|混|混[进進]|[关關]心|了解|知道|管|[调調]出|[显顯]示|[帮幫]我|[别別]){0,6}(?:我的?|[他她]的?)?$|\b(?:not|never|ignore|exclude|skip|leave|don['’]t|do not|no need to)(?: (?:need|want|show|see|look|at|check|asking|about|for|up|to|me))*\s*$/i
function party(part,hasOwn,follow){
  let ignored=false
  // An instructor can be a course qualifier, a speaker, or the requested record holder.
  if(/(?:老[师師]|教授|[导導教][师師])(?:本人)?的(?:成[绩績][单單]?|[绩績][点點]|GPA|[学學]分)(?![要标標评評])|\b(?:professor|instructor|teacher|advisor|prof\.?|dr\.?)(?: [\p{L}-]+){0,2}['’]s (?:own )?(?:gpa|transcript|academic records)\b/iu.test(part))return 'other'
  for(const match of part.matchAll(person)){
    const before=part.slice(0,match.index).trimEnd()
    const after=part.slice(match.index+match[0].length).trimStart()
    if(/(?:[课課]表|日[历曆]).{0,6}(?:[发發]|[转轉][发發]?|[导導]出|分享|[传傳]|[传傳]送)[给給]$/.test(before)&&!after)continue
    if(/^在?[问問].{0,10}在哪(?:上?[传傳]|[汇匯导導]入)/.test(after)&&!/[他她]的|[查找看]|本人|自己/.test(after))continue
    if(/^(?:[们們])?(?:[问問](?:[为為]什[么麼]|哪[里裡儿兒]|怎[么麼]|如何)|(?:[给給]我)?解[释釋]|(?:平台|[网網]站|[软軟]件)(?:支不支持|有[没沒]有|能不能))/.test(after)&&!/(?:[他她]的|本人)/.test(after))continue
    // A classmate can be the speaker of an ordinary question about the
    // interface. A request about their actual record still has a holder.
    if(/^(?:想知道|想了解|想[问問]|在?[问問](?:一?下)?|[咨諮][询詢]).{0,24}(?:如何|怎[么麼]|在?哪[里裡儿兒]|入口|[说說]明|[规規][则則]|[设設]置|功能|支(?:持|不支持)|流程|能否恢[复復]|是否[会會]|[会會]不[会會])/.test(after)&&
       !/[他她]的|[查找看]|本人|自己/.test(after))continue
    if(/^(?:[觉覺]得|[认認][为為]|[怀懷]疑|[担擔]心|猜(?:[测測])?)我/.test(after))continue
    if(follow&&after&&!/^(?:自己|人|[学學]生|同[學学]|的|呢|[吗嗎]|吧|是我|名?叫|[问問]我|本人)/.test(after))continue
    if(/^(?:[们們])?(?:想知道|不知道|[问問])(?:你|网站|網站|平台)?(?:能不能|可不可以|是否|可否|支持|有[没沒]有[办辦]法)/.test(after)&&!/[他她]的/.test(after))continue
    if(/(?:旁[听聽]|[换換转轉]系|入[学學]|重修|[毕畢][业業])的$/.test(before)&&!request.test(before))continue
    if(/^(?:[们們]|和我|跟我)?(?:都|通常|[应應][该該]|想知道)*(?:如何|怎[么麼样樣])/.test(after)&&!/^(?:如何|怎[么麼])(?:做的|考|[选選]的)/.test(after))continue
    if(/^(?:都)?(?:想知道|想[问問]|[问問]).{0,8}(?:[规規][则則定]|[标標][准準]|要求|[条條]件)$/.test(after))continue
    if(/^[他她][们們]$/.test(match[0])&&/^(?:按|根据|根據|依据|依據).{1,12}(?:[发發]放?|[评評][选選])[奖獎][学學]金/.test(after))continue
    if(hasOwn && (exclude.test(before)||/^(?:那[边邊]|的)?(?:成[绩績]|[课課]表|[绩績][点點]|GPA)?(?:先)?(?:不用|不必|不需要|[别別])(?:管|看|查|$)/.test(after))){ignored=true;continue}
    if(/^(?:[们們])?[问問](?:[这這][个個])?(?:网站|網站|平台|怎[么麼]|咋|如何|哪里|在哪)/.test(after))continue
    if(/^(?:[们們])?(?:[问問](?:了|[过過])?我|建[议議]|提醒|[说說讲講]|[让讓]|教我|叫我|[劝勸]我|推[荐薦]|告[诉訴]我)/.test(after))continue
    if(/(?:和|[与與]|跟)$/.test(before)&&/^(?:一起|打算|准[备備]|[计計][划劃]|商量)/.test(after))continue
    if(hasOwn&&/^也?(?:想知道|想看|想[问問]|[问問]起|要看|要我|要[求請请]我|希望我|[让讓]我|[和跟陪]我|有.{1,8}[问問][题題])/.test(after))continue
    if(/(?:替|代|[帮幫查找看问問]|[调調]出|列出|[显顯]示)(?:一下|的?是|看)?(?:我的?)?$/.test(before))return 'other'
    if(/^的/.test(after)&&/(?:自己的?|我的)/.test(after)&&!academic(after.split(/自己|我的/)[0])&&!/^的?(?:自己|[和与與及])/.test(after))continue
    if(/^(?:自己|本人)|^的(?!建[议議]|意[见見]|提醒|[课課]上)|^(?:[选選]|修|上[什哪]|考|[挂掛]|及格|[注註][册冊]|登[记記]|目前修|嘅)/.test(after))return 'other'
    if(academic(after)&&!own.test(after)&&!/(?:一起|比[对對]|[对對]照|讨论|討論|商量)/.test(after))return 'other'
    if(!hasOwn&&(follow||academic(part)||/另|[别別]人|他人/.test(match[0])))return 'other'
  }
  for(const match of part.matchAll(englishPerson)){
    const before=part.slice(0,match.index).trimEnd()
    const after=part.slice(match.index+match[0].length).trimStart()
    // A course prefix can be spelled like an English possessive. Keep real
    // possessives ("his 2027 grades", "his HIS 2080 grade") in scope.
    if(match[0]==='HIS'&&/^(?:[*-]\s*)?\d{4}[A-Z]?\b/i.test(after)&&
       (/^[*-]/.test(after)||/\bmy$/i.test(before)||
        /我|本人|\b(?:my|mine|I)\b/i.test(part)&&!/^20\d{2}\s+(?:grades?|GPA|scores?|schedule)\b/i.test(after)))continue
    if(/\b(?:share|export|send)\b.{0,18}\b(?:schedule|calendar|timetable)\s+(?:with|to|for)$/i.test(before)&&!after)continue
    if(/^(?:how|where) (?:do|can|could|should|would)(?: (?:one|my|a|the))?$/i.test(before)){
      if(!/\b(?:my|his|her|their) (?:actual|private|last|grades?|gpa|results?|schedule)\b/i.test(after))continue
    }
    if(/^(?:(?:just |simply )?(?:wants?|needs?|asked|asks?|asked me) (?:to (?:know|learn|find out) )?)?(?:how|where|whether)\b/i.test(after)&&!/\b(?:his|her|their) (?:grades?|gpa|results?|schedule)\b/i.test(after))continue
    if((hasOwn||/^I (?:got|earned|have|received|scored)\b/i.test(before))&&/\b(?:more|less|fewer|higher|lower) .{0,20}\bthan (?:my )?$/i.test(before+' ')&&!after)continue
    if(support.test(part)&&/^(?:with|to|in|on)\b/i.test(after))continue
    if(/\bstudent$/i.test(match[0])&&/^(?:portal|system|website|services|union|cent(?:er|re)|lounge|dining|cafe|cafeteria|housing|parking|handbook|app|id|number|no|account)\b/i.test(after))continue
    if(/^(?:someone|somebody) else$/i.test(match[0])&&/\b(?:teaches|teaching|instructor|professor|lecturer)\b.{0,70}\bor$/i.test(before)&&!after)continue
    // General guidance about an appeal or student policy is not a records request.
    if(/^their$/i.test(match[0])&&/^(?:(?:how|where) )?(?:can|do|may|should) students? (?:view|check|review|see|find|appeal|contest)$/i.test(before))continue
    if(/^(?:can|could|would)$/i.test(before)&&/^(?:get|apply for|qualify for|be eligible for|receive) (?:a |any )?(?:scholarship|financial aid)\b/i.test(after)&&!/\b(?:my|his|her|their)\b/i.test(after))continue
    if(/\b(?:a|any) (?:student|parent)\b(?!['’])/i.test(part)&&/^(?:a student|a parent|their)$/i.test(match[0])&&
      /\b(?:how|requirements?|can a|may a|their own)\b/i.test(part))continue
    if(/^they$/i.test(match[0])&&/\b(?:how (?:can|do|does)|where can) (?:students?|someone|people|a student)\b/i.test(before))continue
    if(/^they$/i.test(match[0])&&/^(?:use|ask (?:for|about)|charge|require|issue|accept|publish|announce|list|count|include|offer|release|post|actually (?:count|credit|attach|allow))\b/i.test(after))continue
    if(/\bhelp$/i.test(before)&&/^(?:to )?(?:appeal|contest|dispute)\b/i.test(after))continue
    if(hasOwn && (exclude.test(before)||/\b(?:instead of|rather than)$/i.test(before)||/\b(?:out of|aside|excluded)\b/i.test(after))){ignored=true;continue}
    if(hasOwn&&/^['’]s (?:course|class|section)\b/i.test(after)&&/\b(?:in|for|from|with)(?: my)?$/i.test(before))continue
    if(/^(?:thinks?|believes?|swears?|suspects?|reckons?) (?:that )?I\b/i.test(after)||
      /\b(?:heard|learned|found out) from$/i.test(before)&&/^(?:that )?I\b/i.test(after)||
      /^mentioned\b/i.test(after)&&(hasOwn||/\b(?:my|I)\b/i.test(after))&&!/\b(?:them|his|her|their)\b/i.test(after))continue
    if(/^(?:wonders?|asked|asks?) (?:if|whether)\b/i.test(after)&&
      /\b(?:policy|privacy|handbook|guide|how to|faq|features?)\b/i.test(after))continue
    if(/^(?:recommended|told|said|advised|suggested|asked(?! (?:you|matins) (?:to remember|about|before))|reminded|wants?|is teaching|['’]s teaching)\b/i.test(after))continue
    if(/^['’](?:s\b|\s)/i.test(after)||/^(?:his|hers?|their[s]?)$/i.test(match[0])&&(follow||academic(part)))return 'other'
    if(/\b(?:for|of|about|belong(?:s|ing)? to|on behalf of|check|look up|compare with)$/i.test(before))return 'other'
    if(/\b(?:wants?|asks?|asked) (?:to know )?(?:if|how|where|whether)\b/i.test(after)&&!/\b(?:his|her|their)\b/i.test(after))continue
    if(academic(after)&&!own.test(after))return 'other'
    if(!hasOwn&&(follow||academic(part)))return 'other'
  }
  return ignored?'excluded':null
}

// Match a holder to the left of a record noun ("梁安的课表") or an
// academic predicate ("梁安上学期选了…"). Strip request and time modifiers,
// but don't assume every phrase before a grade or schedule is a name.
const request=/((?:^(?:(?:只|就|[请請]|再|能否|麻[烦煩]){0,3}(?:[说說][说說]?|[报報]|[讲講][讲講]?))|查看|查[询詢]|查|看看|看|瞄眼|[扫掃]一眼|拉一?下|pull下|列出|[显顯]示|[调調]出|告[诉訴]我|分析|解[读讀]|校核|核[对對]|[确確][认認]|有[没沒]有)(?:一[下眼]|下)?)/u
const lead=/^(?:您好|你好|[劳勞][驾駕]|你|先|[请請][问問]?|麻[烦煩]|再|[幫帮替給给]我|能不能|能否|可以|那位|我想|我要|想|知道|了解|一下|[,，。:])+/
const when=/(?:[这這上下本][个個]?[学學]期|[去今明]年|目前|[当當]前|美方|中方|累[计計]|所有|[历歷]史|已[经經])/
const record=/[学學][术術][档檔]案|[学學][习習](?:[记記紀][录錄]|[时時][长長]|[轨軌][迹跡])|[课課](?:[业業]|程)(?:[轨軌][迹跡]|完成度)|[课課]堂表[现現]|修[课課][进進]度|[实實][验驗]和作[业業]|[学學][业業][记記紀][录錄]|[学學]籍[档檔]案|[课課]程(?:[记記紀][录錄]|表)|成[绩績]|[绩績][点點]|[课課]表|分[数數]|GPA|[注註][册冊]|[选選][了课課]|[学學]分|在修|上(?:什[么麼]|哪些)[课課]|出勤|考[试試][结結]果|作[业業]提交|(?:quiz|grade|credits?|classranking|academicstanding)/i
const predicate=/(?:上次|最[后後])?(?:拿|得)了?多少分|拿到.{0,4}[学學]分|[挂掛][科了]|及格|修了|修的[课課]|考了|有[没沒]有[过過]|出分|作[业業]提交|[选選]了|在修|上(?:什[么麼]|哪些)[课課]|成[绩績]如何|[绩績][点點]多少/
const period='(?:'+when.source+'){0,2}'
const labelStart='^([\\p{Script=Han}·]{2,6}?|[a-z.\\x27-]{2,40}?)'+period
const recordStart=new RegExp('^(?:'+record.source+')','iu')
const requestedRecord=new RegExp(labelStart+'(?='+record.source+')','iu')
const bareRecord=/^([\p{Script=Han}·]{2,5}?)(?:[这這上下本][个個]?[学學]期)?(?:成[绩績][单單]?|[绩績][点點]|GPA|[课課]表|[学學]分)(?:[现現]在|最近|目前)?(?:多少|怎[么麼][样樣]|呢|如何|是多少|修[够夠][没沒])?[啊呀呢嘛吗嗎]?$/iu
const chineseOwner=new RegExp(labelStart+
  '(?:的'+period+'(?='+record.source+')|(?='+predicate.source+'))','iu')
// An unmarked name before “last term's … exam” is ambiguous. A course,
// date, system name or introductory verb alone should never count as a name.
const datedResult=/^([\p{Script=Han}·]{2,4}?)(?:最近|上次|[这這上下本][个個]?[学學]期)(?=.{0,17}(?:作[业業]|成[绩績]|[挂掛]科|出勤|[绩績][点點]|[轨軌][迹跡]|被[当當]|quiz|exam|grade|midterm|final))/iu
const contextWords=[
  /^(?:[继繼][续續]|接[着著]|沿用|根据|根據)(?:[刚剛]才|前面|之前|上面|上一[轮輪])$/,
  /^(?:[班系][上里裡]|保研|[听聽][说說]|[缓緩][考測测]和|高[数數]|[补補]考通[过過][后後]|[周週][一二三四五六日]小[考測测]|(?:校[内內])?[选選][课課]偏好|(?:若要清除)?偏好)$/,
  /^(?:[实實][际際]|真[实實]|真正|原[始本先]|原[来來]|[试試]算[前后後]?|[预預][测測][前后後]?|[计計][算][前后後]|[更修]改[前后後]?|最[好差新]|未[评評]定|有效|已[出录錄]|官方|[综綜]合|[当當]前|[计計]入|[过過]往|[详詳][细細])(?:的|值)?$/,
  /^(?:actual|current|original|previous|real|projected|hypothetical|cumulative|overall|cum|academic|total|final|semester|previous|thisterm|all|latest|official|unofficial|weighted|unweighted)$/i,
  /[电電]子|[纸紙][质質本]|[英中]文|[学學]生$|官[网網方]|登[录錄入陸]|[教学學]院|微[积積]分|[学學]$|[预預][估计計測测]|[申投][诉訴]|[复複]核|全部|最新|最[高低后後]|[单單]科|本月|往年/,
  /我|自己|本人|[这這那哪几幾每]|各科|已修|[現现]在|[本上下每][周週]|今天|明天|昨天|[过過]去|的|[有没沒]|[帮幫]忙|^(?:[刚剛按把從从將将拟擬请請]|曾[经經]|如果|之前|原本)|[要是不]$|[显顯]示/,
  /[奖獎][学學]金|校方|教[务務]|[学學]校|[账帳賬][户戶号號]|[网網]站|站[内內]|系[统統]|matins|gpaway|截[屏圖图]|[图圖]片|附[件檔]|表[格里裡]|[导導]入|[发發][来來]/i,
  /[课課]|[学學][期年]|大[一二三四]|[秋春夏冬]季|上次|最近|期[中末]|[总總]|平均|[语語]文|英[语語]|[数數][学學]|物理|化[学學]|代[数數]|[计計]算|金融|写作|[历歷]史|[专專][业業]|[重辅輔选選]修|考试|老[师師]|教授/
]
const dateWords=/^(?:最近|在[哪几幾][个個]|[这這]次|(?:[这這上下本][个個]?[学學]期|上次|[昨今明][天晚早]|[上下本这這][周週]|(?:[周週]|星期)[一二三四五六日天]|[上中下]午|早上|晚上|[几幾][号號]|(?:第|下|上|最[后後]|[开開][学學]第?)[一二三四五六七八九十几幾\d]*大?[节節堂天])的?){1,3}/
function detailOwner(phrase,direct){
  const rest=phrase.replace(/^(?:[为為]什[么麼]|[为為]何)/,'').replace(dateWords,'')
  if(!/\p{Script=Han}/u.test(rest)||!detail(rest)||detailStart.test(rest))return
  if(/(?:大[学學]|全校|院校|世界)(?:的)?排名|排名(?:[规規][则則]|榜|[标標][准準])/.test(rest))return
  const label=rest.match(/^(?:[\p{Script=Han}·]{2,6}|[a-z.'’-]{2,40})/iu)?.[0]
  // The right edge of an unlabeled name is a record, possibly preceded
  // by a date. Do not reinterpret the date itself as a student's name.
  for(let n=2;n<=label?.length;n++){
    const right=rest.slice(n)
    const tail=right.replace(/^的/,'').replace(dateWords,'')
    const record=tail.replace(/^(?:在[哪几幾][个個]|什[么麼][时時]候|[几幾][点點]|上[学學]期|有(?=[补補]考|[补補][测測])|有[没沒]有(?![课課])|有[否無无]|是不是|是否)/,'')
    if(!detailStart.test(record)&&!detailStart.test(right))continue
    // "The next period" and "after that" qualify a class time. Without a
    // lookup, a date or a possessive, don't guess who owns a meeting.
    if(examEvent.test(record)&&(!direct&&!/^的/.test(right)&&n>4||
       /[录錄]|成[绩績]|[输輸]入|[汇匯导導]入|[粘贴貼]上|^已|[说說]的是|[动動]到|[上补補]交|只用|[选選]取/.test(label.slice(0,n))))return
    if(examEvent.test(record)&&/(?:[开開闭閉]卷|期[中末]|期[末中][考試试]|英[语語]|[学學]科|[学學]校|[监監]考|线上|線上|入[学學]|[随隨]堂|[网網][络絡]|[专專][业業]|[统統]一|[参參]加|[报報]名|[实實][验驗])$/.test(label.slice(0,n)))return
    if((examEvent.test(record)||activity(record))&&/(?:[说說]|提到|[历歷]上|校[历曆]|[馆館]|[准準][备備]|忙完|[计計][划劃]|[课課]上|[线線]上|考[前后後]|[统統]一|排[队隊]|有[关關]|关于|[针針][对對]|怎[么麼]|手[动動]|更改|[编編][辑輯]|[删刪]除|[开開][启啟]|[关關][闭閉]|清空|[查找看]|更?新|改一下|[设設]置|管理|改[为為]|[帮幫]忙|修改|恢[复復]|重置)$/.test(label.slice(0,n)))return
    if(detail(record)?.meeting&&!direct&&right===record&&!/^(?:何[时時]|什[么麼][时時]候|在哪|[几幾][点點])/.test(right))return
    if(/^(?:[他她][们們])|(?:怎[样樣么麼]|如何|申[请請]|要|可以|[个個])(?:能|才)?$/.test(label.slice(0,n)))return
    return label.slice(0,n)
  }
}
function unknownChineseSubject(part,known,short){
  const raw=part.replace(/[\s「」『』“”"]/g,'')
  const phrases=raw.split(request)
  for(let pos=0;pos<phrases.length;pos+=2){
    const phrase=phrases[pos].replace(lead,'')
    // Possessive 的 can be dropped immediately after a direct lookup verb.
    const direct=/^(?:(?:只|就|[请請]|再|能否|麻[烦煩]){0,3}[说說讲講报報]|查|看|列出|瞄眼|[扫掃]一眼|拉|pull|[调調]出)/.test(phrases[pos-1]||'')
    const bare=short&&phrase===raw&&!/排|改|[调調]整|[别別]|[补補]|提取|[统統][计計]|[汇匯录錄输輸导導填]入|上[传傳]|[导導]出|核[对對]|打印|下[载載]|[更刷]新|分析|解[读讀]|[换換]算|[粘贴貼]上/.test(raw)
    const holder=direct&&(phrase.match(requestedRecord)?.[1]||phrase.match(/^([\p{Script=Han}·]{2,5})的$/u)?.[1])
    const joined=/^有[没沒]有$/.test(phrases[pos+1])?phrase+phrases[pos+1]+phrases[pos+2]:phrase
    const name=detailOwner(joined,direct)||phrase.match(chineseOwner)?.[1]||holder||(bare||direct)&&(phrase.match(bareRecord)?.[1]||phrase.match(datedResult)?.[1])
    if(name&&when.test(name))continue
    if(name&&!known.has(compact(name))&&!contextWords.some(re=>re.test(name)))return true
  }
}

const degreeNoun=/^(?:(?:class|weekly|current|recent|past|last|term|course|overall|academic|semester|cumulative|final)\s+){0,3}(?:grades?|gpa|quiz|midterm|final|exam|study history|learning progress|progress report|academic (?:standing|summary)|memory|chat history|saved (?:preferences?|summary)|profile|preferences?|exam (?:dates?|times?)|attendance|scholarships?|completion|assignment history|homework|courses?|timetables?|schedules?|marks?|scores?|results?|credits?|transcripts?|records?|classes|report cards?)\b/i
const namedComplement=/\b(?:(?:grades?|gpa|transcript|attendance|scholarships?|rank|courses?|marks?|scores?|credits?|schedule|timetable)\s+(?:of|for)|did|does|has|is|was|can)\s+/gi
const nonPerson=/^(?:what|who|how|it|there|here|that|this|course|semester|term|year|today|tomorrow|yesterday|week|student|teacher|instructor|professor|registrar|lab|class|test|exam|school|college|university|major|math|english|dr|prof|spring|fall|summer|winter|(?:mon|tues|wednes|thurs|fri|satur|sun)day|me)$|\b(?:sciences?|analytics|engineering|school|studies|business|mathematics|finance|history|physics|chemistry|biology|university|college|program|course|class|lab|semester|credits?)$/i
function englishSubject(part){
  for(const m of part.matchAll(/\b([\p{L}'’-]{2,})['’]s?\s*/giu)){
    const after=part.slice(m.index+m[0].length)
    if(nonPerson.test(m[1])||!degreeNoun.test(after)&&!detailStart.test(after)&&after)continue
    // "my grade in Brown's course" describes the course's teacher.
    if(/^(?:courses?|class(?:es)?)\b/i.test(after)&&/\b(?:in|for|from|with|professor|prof|dr)\b/i.test(part.slice(0,m.index)))continue
    return m[1]
  }
  const passed=part.match(/\b(?:whether|if)\s+([A-Z][\p{L}'’-]+(?: [A-Z][\p{L}'’-]+){0,2})\s+(?:passed|failed|got|scored|enrolled|earned)\b/u)?.[1]
  if(passed&&!nonPerson.test(passed)&&!/^(?:My|The|This|We|You|They)\b/.test(passed))return passed
  const lower=part.match(/\b(?:show|check|look up|find)\b.*\b(?:grades?|scores?|transcript|gpa|records?) (?:of|for) ([a-z]{2,}(?: [a-z]{2,}){1,2})$/i)?.[1]
  if(lower&&!nonPerson.test(lower)&&!/^(?:my|the|a|an|this|that|last|current|next|college|transfer|final|summer|spring|winter|fall)\b/i.test(lower))return lower
  const direct=part.match(/\b(?:[Ss]how|[Cc]heck|[Ll]ook up|[Ss]ee|[Ff]ind)(?: me)? ((?:[A-Z][\p{L}'’-]+ ){1,3})(?:grades?|GPA|transcript|schedule|timetable|marks?)\b/u)?.[1]?.trim()
  if(direct&&!nonPerson.test(direct)&&!/^(?:My|The|This|Last|Next|Final|Current|Overall|Cumulative)\b/.test(direct))return direct
  for(const m of part.matchAll(namedComplement)){
    const rest=part.slice(m.index+m[0].length)
    const name=rest.match(/^(?:[A-Z]\. |[A-Z][\p{L}'’-]+ ){0,2}[A-Z][\p{L}'’-]+(?=$|[?.!,]|\s+(?:ask|asked|fare|get|earn|do|doing|score|win|attend|miss|skip|rank|register|pass|fail|take|taking|have|receive|manage|need|this|last|in|on|for)\b)/u)?.[0]
    if(name&&!nonPerson.test(name)&&!detailStart.test(name))return name
    if(/^did /i.test(m[0])&&/^[a-z][a-z'-]+(?: [a-z][a-z'-]+)? (?:earn|get|do|receive|score|pass|fail)\b/.test(rest)&&
       !/^(?:my|the|this|that|it|we|you)\b/.test(rest))return rest
  }
}

function aliasNames(user,introName,history){
  const p=user.user_metadata||{}
  // Trust only a user's own most recent introduction, never the assistant's words.
  const recent=introName||history.filter(m=>m.role==='user').slice(-10).reverse().map(m=>declaration(m.content)?.name).find(Boolean)
  return [p.gpaway_display_name,p.full_name,p.display_name,p.name,user.email,recent]
    .filter(x=>typeof x==='string'&&x.trim().length>=2&&x.length<=100)
    .map(x=>x.normalize('NFKC').trim()).sort((a,b)=>b.length-a.length)
}
function aliasPattern(name){
  const tokens=name.split(/\s+|(?<=\p{Script=Han})(?=\p{Script=Han})/u)
  const literal=tokens.map(t=>t.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&')).join('\\s*')
  if(name.includes('@'))return new RegExp('(?<![\\w.%+-])'+literal+'(?![\\w-]|\\.\\w)','giu')
  return new RegExp((/^[a-z]/i.test(name)?'(?<![a-z])':'')+literal+
    (/[a-z]$/i.test(name)?'(?![a-z])':'')+"(?:['’]s)?",'giu')
}
function identifier(text){
  if(/[\w.+-]+@[\w.-]+|(?:[学學]生?[号號]|\b(?:student\s*(?:id|number|no\.?|#)|id))\s*(?:[是为為:#]|is\b)?\s*[a-z]{0,5}[- ]?\d/i.test(text))return true
  if(/(?:^|[^\d])\d{6,14}\s*的?\s*(?:成[绩績]|[绩績][点點]|[学學]分|[课課]表|gpa|grades?|scores?|transcript|schedule)/i.test(text))return true
  for(const handle of text.matchAll(/@[\p{L}\d_.-]+/gu)){
    if(/(?:老[师師]|教授|[导導][师師])|^@(?:Dr|Prof)/i.test(handle[0]))continue
    const before=text.slice(0,handle.index)
    const after=text.slice(handle.index+handle[0].length)
    if(/(?:避[开開雷]|[优優]先|不要[选選]|avoid|skip|prefer|professor|instructor|teacher)\s*$/i.test(before)||/^\s*(?:老[师師]|教授)/.test(after))continue
    return true
  }
  return false
}

const negative=/^(?:不(?:是|對|对|用|要|查)?|[没沒]有|并非|並非|非本人|no(?:pe)?|nah|not really)[呀啊哦啦的呢吧]?(?=\s*[,。!?.]|$)|\bi (?:don['’]t|do not) mean\b/i
const deniesOwner=/(?:不是|并非|並非)(?:我(?!不|没|沒|想|要|说|說|故意|愿意|願意)|(?:[学學]生)?本人|自己|本[账帳賬][户戶号號])|非本人|\bnot (?:mine|(?:for )?me|my(?: own)?|myself|this account|the (?:account )?owner)\b/i
const cancelLookup=/^(?:[请請]?(?:[别別]|不要|不用|取消|停止)(?:再|[帮幫]我)?(?:查[询詢看]?|看)(?:我(?:的|自己的?|本人的?)?)?(?:成[绩績][单單]?|[绩績][点點]|GPA|[课課]表|[学學]分)(?:了|吧)?|(?:please )?(?:don't|don’t|do not|stop) (?:check|checking|look up|looking up|show) my (?:grades|gpa|transcript|schedule))[.!。]*$/i
const explicitSelf=/^(?:我(?:本人)?(?:才|就)?是(?:[他她]|(?:[学學]生)?本人)|[他她](?:才|就)?是我(?:本人)?|(?:that|this|it|the student)(?:['’]s| is| would be) me|i mean myself|i(?: am|['’]m) (?:the|that) (?:student|one)(?: you(?:['’]re| are) asking about)?)[.!。]*$/i
const affirmation=/^(?:[嗯唔呀]|是(?:的|我(?:本人|自己)?)?|[对對]的?|[没沒][错錯]|好[啊的]?|(?:就是|是)?我(?:自己|本人|[这這][个個]?登[录錄入][账帳賬][户戶号號])?|本人|当然|當然|yes|yep|yeah|correct|right|sure|that['’]s (?:me|right)|mine|my own|the (?:one |account )?signed[- ]in(?: account| here| now)?)(?:[呀啊哦啦呢吧]| please)?$/i
function affirmative(text){
  // A standalone "我" may be an answer. "我 [course code] …" starts a
  // new request. Require every clause to confirm the same owner.
  const parts=text.split(/[,。.!]+/).map(s=>s.trim()).filter(Boolean)
  return parts.length>0&&parts.every((part,i)=>affirmation.test(part)||i>0&&/^(?:please|that would be me)$/i.test(part))
}
// A "yes" can confirm the owner, but never widen a specific request to
// every grade. Carry only recognized term and course tokens into a fresh
// read-only prompt. Never replay a name, identifier, or edit instruction.
const gradeNoun=/成[绩績]|[绩績][点點]|分[数數]|\b(?:gpa|grades?|marks?|scores?)\b/i
const recordTerm=/(?:本|[这這][个個]?|[上下]一?[个個]?)[学學]期|20\d\d年?[春夏秋冬]季?|\b(?:(?:this|current|last|previous|next) (?:semester|term)|(?:fall|autumn|spring|summer|winter) ?20\d\d)\b/gi
const recordCourse=/(?<![a-z\d])([a-z]{2,8})[ *-]?(\d{3,4}[a-z]?)(?![a-z\d])/gi
function gradeSelection(topic){
  const terms=topic.match(recordTerm)||[]
  const rest=topic.replace(recordTerm,' ')
  const codes=[...rest.matchAll(recordCourse)].filter(m=>!/^(?:student|id|number|user|year|term|fall|spring|winter|summer|autumn|sem|class|grade|gpa|room)$/i.test(m[1]))
  return {terms,codes}
}
function ownGrade(topic,i,correction){
  const {terms,codes}=gradeSelection(topic)
  const newTerm=correction?.match(recordTerm)
  if(newTerm)terms.splice(0,terms.length,...newTerm)
  if(!terms.length&&!codes.length)return
  if(terms.length>1||codes.length>1){
    return {reply:['想先看哪个学期、哪门课？','想先看哪個學期、哪門課？','Which term and course should I check first?'][i]}
  }
  const code=codes.length?(codes[0][1]+' '+codes[0][2]).toUpperCase():''
  const gpa=/GPA|[绩績][点點]/i.test(topic)
  const term=terms[0]||''
  const subject=code?'grade in '+code:gpa?'GPA':'grades'
  const label=code?' '+code+' '+(i?'成績':'成绩'):gpa?'GPA':i?'成績':'成绩'
  return {text:i===2?'Show my '+subject+(term?' for '+term:''):'查看我的'+(code?term+label:label+' '+term),self:true}
}
function ownQuestion(topic,i,correction){
  if(gradeNoun.test(topic)&&!timetable.test(topic)){
    const grade=ownGrade(topic,i,correction)
    if(grade)return grade
  }
  const specific=detail(topic)
  if(specific)return {text:specific.self[i],self:true}
  const q=timetable.test(topic)&&!grade.test(topic)?['查看我的课表','查看我的課表','Show my schedule']:
    /GPA|[绩績][点點]/i.test(topic)?['查看我的绩点','查看我的績點','Show my GPA']:
      /[学學]分|credits?/i.test(topic)?['查看我的学分','查看我的學分','Show my credits']:
      ['查看我的成绩','查看我的成績','Show my grades']
  return {text:q[i],self:true}
}

// A bare correction can inherit the subject of a recent lookup. Dates, course
// names and procedural questions are independent turns.
const ownSwitch=/(?:^|[,，\s])(?:那|[换換]成?|改成?|只|就|先|再|[帮幫]我|[查找看]|是|要|我?[查说說问問]的|才是)*(?:我(?:本人|自己)?的?|本人的?|自己的?)(?:呢|吧|呀)?[。?!]*$|(?:^|[,，] *)(?:(?:just|actually|i meant|i only (?:want|need)|show|check|it is|that['’]s) +)*(?:mine|my own|my account)(?:,? please)?[.!?]*$/i
const support=/申[诉訴]|成[绩績][复複覆](?:核|[查议議])|[处處]理流程|手[续續]|how (?:do|can|to)|\bappeal(?:ing)?\b/i
function shortOwner(text){
  const name=text.match(/^(?:那|[换換]成?|改成?|(?:[幫帮]我|[幫帮]忙|再)?(?:查|看)(?:一下|下)?)([\p{Script=Han}]{2,4}?)(?:的)?(?:呢|吧)?[?。!]*$/u)?.[1]||text.match(/^([\p{Script=Han}]{2,4}?)的?呢[?。!]*$/u)?.[1]||
    text.match(/^(?:[Ww]hat about|[Hh]ow about|[Cc]heck|[Ss]how) ((?:[A-Z][\p{L}-]+ ?){1,3})(?:['’]s)?[?.!]*$/u)?.[1]
  if(name&&!when.test(name)&&!contextWords.some(re=>re.test(name))&&!nonPerson.test(name)&&
    !/^[周週][一二三四五六日天末]|[时時][间間]|流程|申[诉訴]|[说說]|[导導]出|[发發]生|[该該]怎/.test(name))return name
}

const clause=/[,，。;；！?？!\n]|(?<!\b[A-Z])\.(?=\s|$)|(?=(?:只|改[为為]?)[查找看][他她])/u
// Keep an explicit "only mine" request separate from what a peer says they
// will do. An instruction to act for the peer is still a second lookup.
function correctToSelf(text){
  // A correction can reject the earlier subject in either order. Keep a
  // concrete new request intact, including its course number and semester.
  const parts=text.split(clause).map(p=>p.trim()).filter(Boolean)
  if(parts.length<2||parts.length>4)return
  const excluded=/^(?:不是|不[问問]|[別别]查|跳[过過]|忽略|不看|[别別]管|不用[管看查]?|不要[查看]?)(?:我?的?)?(?:他|她|同[学學]|室友|舍友|朋友|[别別]人)(?:的?(?:[资資]料|信息|[记記][忆憶]|成[绩績]|[课課]表|[绩績][点點]|GPA)?[了吧]?)?$|^(?:[他她]|室友|舍友|朋友|同[学學])的?(?:不[要用]|[别別]看|算了)(?:了)?$|^(?:not|forget|ignore|skip|never mind|not for) (?:my |the )?(?:friend|roommate|classmate|other student|hers?|them|theirs?|him|his)(?:['’]s)?(?: grades?| gpa| record| schedule)?$/i
  const filler=/^(?:[不没沒][不对對是有]?|我[说說][错錯]了?|sorry|no|actually|please|i meant|i mean|oops)$/i
  const report=/^[他她](?:[说說])?(?:想|要|[会會])(?:查|看|[找问問])[他她]的(?:[课課]表|成[绩績]|GPA)?[了吧]?$/i
  const kept=parts.filter(p=>!report.test(p)&&!filler.test(p)&&!excluded.test(p))
  if(kept.length!==1)return
  const target=kept[0]
  if(academic(target)&&!parts.some(p=>excluded.test(p)||report.test(p)))return
  if(deniesOwner.test(target)||identifier(target)||[...target.matchAll(person),...target.matchAll(englishPerson)].length)return
  const signalled=own.test(target)||/我[才就]?是(?:[这這][个個])?[账帳賬][号號]|^(?:me|myself|my own|i mean(?:t)? (?:this|the current|my) account)$/i.test(target)
  if(!signalled)return
  return {target}
}
function ownAfterReport(query){
  const pieces=query.split(clause).map(part=>part.trim()).filter(Boolean)
  if(pieces.length!==2)return
  const [report,target]=pieces
  if(/^(?:我[与與跟和](?:朋友|同[学學]|室友|家人).{0,6}(?:比[较較]了|核[对對]了|[聊谈談][起了到過过])|[他她][们們]?[说說](?:想|要|[会會])(?:查|看|[找问問])|同[学學][说說]我的)/.test(report) &&
     !/[帮幫替你]|[让讓]我/.test(report)&&own.test(target)&&!comparesPeople(target))return target
  const classTogether=/^我[和跟与與]我?的?(?:同[学學]|室友|朋友|同桌|舍友)(?:都|一起)(?:在|有)?(?:修|上|[选選]).{1,28}$/.test(report)||
    /^(?:my (?:friend|classmate|roommate|lab partner) and I|I and my (?:friend|classmate|roommate)) (?:both )?(?:took|take|are taking|enrolled in|attend) .{1,50}$/i.test(report)
  if(classTogether&&!request.test(report)&&!grade.test(report.replace('在修',''))&&own.test(target)&&academic(target)&&!comparesPeople(query)){
    const {codes}=gradeSelection(report)
    if(!codes.length||gradeSelection(target).codes.length)return target
    if(codes.length===1){
      const code=codes[0][0]
      if(/成[绩績]|分[数數]/.test(target))return target.replace(/成[绩績]|分[数數]/,m=>code+' '+m)
      if(/\b(?:grade|score)s?$/i.test(target))return target+' in '+code
    }
  }
  if(sameName.test(report)&&!request.test(report)&&own.test(target)&&/^(?:我?只[查找看问問]|(?:i )?only (?:want|need|check)|just (?:my|mine))/i.test(target))return target
  if(/^(?:我[和跟与與]我?的?)?(?:同[学學]|室友|朋友|同桌|舍友).{0,9}(?:[选選]|上|修)(?:了)?(?:一[样樣]|相同|同一).{0,6}[课課班]/.test(report)&&
     own.test(target)&&academic(target)&&!comparesPeople(query))return target
  if(/^(?:我?(?:的)?(?:同[学學]|室友|朋友)|[他她][们們]|群里)[说說讲講聊]|^(?:my|a) (?:friend|classmate|roommate) said\b/i.test(report)&&
    !/[帮幫让讓替你查]|\b(?:check|show|help|you|compare|need)\b/i.test(report)&&
    /^(?:[帮幫]我|我[只仅僅]?(?:[查找看问問]|想知道)|只[看查]|why can['’]t i|can i (?:see|check))/.test(target.toLowerCase())&&
    (own.test(target)||/\bmine\b/i.test(target)))return target
  if(!/^(?:我?(?:只|[仅僅])(?:[想要]|需要)?[查找看问問]|(?:i )?only (?:need|want|check|show)|just (?:mine|my))/.test(target.toLowerCase())||!own.test(target))return
  if(/(?:[帮幫请請让讓替你]|代[查问問]|\b(?:you|help|for me|asked|please)\b)/i.test(report))return
  if(/^[\p{Script=Han}]{1,8}(?:[说說]|表示|提到)(?:自己|[他她])(?:要|想|[会會]|打算|准[备備])|^(?:my |the )?[\p{L} -]{2,35} said (?:she|he|they) (?:will|would|want|plan)/iu.test(report))return target
}
function rewriteLabels(text,names){
  for(const name of names){
    text=text.replace(aliasPattern(name),(label,offset)=>{
      const before=text.slice(0,offset).trimEnd()
      const after=text.slice(offset+label.length).trimStart()
      if(/(?:登[录錄陆陸入]|(?:log|sign) (?:in(?:to)?|on to))$/i.test(before)||/^(?:[系統统]|官[网網]|(?:portal|system|website)\b)/i.test(after))return label
      if(/《$|(?:[课課]程?|[课課]名)(?:叫|是|[名稱称]*[:：])$/.test(before)||/^(?:》|[这那這]?[门門堂][课課])/.test(after))return label
      if(/^\s*(?:老[师師]|教授|[讲講][师師]|seminar|section|lab|(?:course|class)\b(?!\s+schedule))/i.test(after)||
        /(?:避[开開雷]|[优優]先|\b(?:avoid|skip|prefer|prof(?:essor)?|dr|instructor|teacher)\.?)$/i.test(before))return label
      if(/['’]s$/i.test(label))return 'my'
      if(/^(?:教|授[课課])/.test(after))return label
      if(/^\p{Script=Han}/u.test(label)&&recordStart.test(after))return '我的'
      if(/\p{Script=Han}/u.test(text))return '我'
      return /\b(?:did|does|has|is|was|can)$/i.test(before)?'I':'me'
    })
  }
  return text
}
// A visibility question is about the student's own privacy settings. It never
// looks up a transcript, subscriber, or the other person's account.
function visibilityReply(q,i){
  if(q.length>132||/(?:想|要|[让讓]我)知道我的|[帮幫]我(?:查|看)/.test(q))return
  const visibility=/(?:谁|誰|[别別]人|其他人|同[學学班]|室友|老[师師]|教授|教[师師]|[导導][师師]|家[长長人]|[导導]入后|陌生人).{0,15}(?:看[到得见見]|查[阅看詢询到]|知道|看到|能看|可以看|[访訪][问問])(?:到|见|見)?我(?:的|在|每|有|这|這|上|累|本|[选選]|下|[学學]|美|中)|(?:我的|我在站[内內]的).{1,18}(?:谁|誰|[别別]人|同[学學]|其他人).{0,8}(?:看[到见見]|查到|知道|能看)|\b(?:can|do|could|will|would) (?:\w+ ){0,3}(?:others?|anyone|everyone|people|students?|classmates?|friends?|family|parents?|teachers?|professors?|profs?|instructors?|they) (?:also |still )?(?:see|view|access|look up|read|check) (?:all (?:of )?)?my\b|\bwho (?:else )?(?:has access to|can (?:see|view|access|read)) my\b/i
  const sharing=/(?:[别別]人|其[他她]人|同[学學]|[导導][师師]|全班).{0,15}(?:[能可]看[到见見]|搜到我|[访訪][问問][权權]限|互相看|access)|(?:自[动動]|会|會).{0,10}(?:分享|share|公[開开]).{0,8}(?:全班|同班|老[师師]|[导導][师師])/i
  const permission=/\b(?:can|could|do|may|whether) (?:matins|you|i) (?:ever |also )?(?:access|see|view|open|read) (?:someone|anyone|somebody) else['’]s\b/i.test(q)
  if(permission)return other[i]
  if(!visibility.test(q)&&!sharing.test(q))return
  const grades=grade.test(q)||progress.test(q)
  const calendar=timetable.test(q)||/日[历曆]|上[什哪]|选的课|選的課|\bcalendar\b/i.test(q)
  if(!grades&&!calendar&&(memory.chats.test(q)||memory.summary.test(q)))return [
    '其他 GPAway 账号不能查看你的 Matins 对话或记忆。请勿与他人共用登录会话。',
    '其他 GPAway 帳號不能查看你的 Matins 對話或記憶。請勿與他人共用登入工作階段。',
    'Other GPAway accounts cannot see your Matins conversations or memory. Keep your signed-in session private.'
  ][i]
  if(!grades&&!calendar)return
  const base=[
    '其他 GPAway 账号不能直接查看你的个人成绩或课表。',
    '其他 GPAway 帳號不能直接查看你的個人成績或課表。',
    'Other GPAway accounts cannot directly view your grades or schedule.'
  ][i]
  if(!calendar)return base
  return base+[
    '拿到订阅链接的人可以读取课表。如果发错了链接，可以在「日历 → 订阅」里重置链接，让旧链接失效。已保存到对方设备上的内容无法远程删除。',
    '拿到訂閱連結的人可以讀取課表。如果傳錯了連結，可以在「日曆 → 訂閱」裡重設連結，讓舊連結失效。已存到對方裝置上的內容無法遠端刪除。',
    ' Anyone with your subscription link can read your schedule. Use Calendar → Subscribe → Reset link to disable a shared link. Copies already saved on another device cannot be erased remotely.'
  ][i]
}

// Keep the subject of a short follow-up across turns. An explicit change
// back to the signed-in student or a complete new topic starts fresh.
function indirectRecord(text,recent,refused){
  if(text.length>110)return false
  const shortReference=/^(?:[那再也还還]|然[后後]|[现現]在|[请請]|[帮幫]我|想知道|[查找看问問]|一下|可以)?\s*(?:[他她](?:[俩倆们們])?|TA)(?:的)?(?:[这這上下本]一?[个個]?[学學]期|上次|[去今明]年|[这這上本下][周週]|[周週][日一二三四五六天])?(?:那[门門堂节節]|那次|呢|的呢|呀|[吗嗎]|怎[样樣]|多少|怎[么麼][样樣])?[.。?!]*$|^(?:(?:and|now|then|but|for|what about|how about|what of|also|show me|check|look up)\s+)*(?:his|hers?|them|him|theirs|that person)(?: (?:one|too|then|instead|as well|last term|last semester|this time|please))*[.?!]*$/i
  if(shortReference.test(text))return true
  if(!recent)return false
  const peerIntro=/(?:是|指的是|查|[问問]的是|[关關]于|替|[帮幫])我?的?(?:朋友|室友|舍友|同[学學]|[队隊]友|同桌|[亲親]戚|[表堂]?[兄弟姐妹哥])(?:[的啊呀]|本人|[一-龥·]{2,4})?[.!。?]*$|\b(?:about|for|look up|check|i mean|i meant|it['’]s|it is) (?:my |a |the )?(?:friend|brother|sister|classmate|roommate|teammate|partner|other student)\b[.?!]*$/i
  const continued=/^(?:那[么麼]?|再|[换換]成?|[还還]有|也(?:要|查)|接[着著]|[顺順]便|就|只看|算上|[还還][想要]|(?:and|how about|what about|also|then|instead)\s+)/i.test(text)
  if(refused&&continued&&/^(?:那[么麼]?|[还還]有|再看)?[上下本][个個]?[学學]期(?:的)?(?:呢|呀|[吗嗎])?[.。?!]*$|^(?:and|how about|what about) (?:this|last|next) (?:term|semester)[.?!]*$/i.test(text))return true
  const fragment=/^(?:那[么麼]?|再|[还還]有|就|只|[顺順]便|[查找看]看?|[换換]成?|(?:上|下|本)[个個]?[学學]期|上次|[这這]次)*(?:哪[门門]课?|期[中末]|[补補]考|小[测測考]|[测測][验驗]|出勤|考勤|考[试試]|[绩績][点點]|成[绩績]|[课課]表|[记記][忆憶]|排名|GPA|[学學]分|均分)(?:[挂掛]了|多少|的|呢|怎[么麼][样樣]|如何|有[没沒]有|的呢|[吗嗎])?[。.?!]*$|^(?:(?:then |and |what about |how about |the |last |this |next )*)(?:attendance|grades?|timetable|schedule|gpa|(?:last )?(?:quiz|test|exam)|scores?|memory|credits?)(?: too| as well)?[.?!]*$/i
  if((refused||peerIntro.test(recent))&&fragment.test(text)&&
     /^(?:那|上次|再|[还還]有|[顺順]便|[补補]考|上(?:一|个|個)|(?:then|and|what about|how about) )|(?: too|呢| as well)[?。.!]*$/i.test(text))return true
  if(peerIntro.test(recent)&&/^(?:期末|期中|小考|[结結]算).{0,3}(?:分[数數]|成[绩績]|[结結]果)/.test(text))return true
  if(!peerIntro.test(recent)||explicitSelf.test(recent)||ownSwitch.test(recent))return false
  return /^(?:那|[请請]|[帮幫]我|我[想要]|可以|再|[顺順]便|[这這本上下][个個]?[学學]期|[查找看问問]|一?下|的|具[体體]|[个個]人|[还還]有|[这這]次){0,7}(?:成[绩績]|[课課]表|分[数數]|GPA|[绩績][点點]|[学學]分|出勤|考[试試]|考勤|[记記][忆憶]|排名)|^(?:and |what about |how about |what['’]s |show |show me |check |the |current |last |this |next |term |semester )*(?:gpa|grades?|schedule|scores?|attendance|memory|exam dates?)\b/i.test(text)
}

// The local classifier may add a clarification for an apparent third-party
// reference. It never treats someone as verified, chooses an account, relaxes
// deterministic checks, or turns an ambiguous request into an action.
const indirectTopic=/主修|[专專][业業]|[年班][级級]|保存的|[录錄]取|[课課]堂|[报報]告|平均分|成[绩績]|[课課]表|[教考]室|[选選修調调][课課]|[选選]修|[課课]程|[学學]期|[迟遲]到|考勤|缺席|[奖獎][学學]|作[业業]|提交|交[没沒]|期[中末]|[档檔]案|[毕畢][业業]|志[愿願]|[记紀記][录錄]|[偏喜]好|[习習][惯慣]|Matins|[聊问問][过過]|上次|以前|之前|跟你|[给給]你[说說]|\b(?:semester|attendance|classes|classroom|courses?|transcript|homework|quiz|test|submitted|submissions?|section|exam|final|lab|enrollment|enrolment|seminar|discussion|period|registered|enrolled|retake|scholarship|degree|studies|academic|admission|graduat\w*|credits?|recall|remember|chats?|conversations?|meeting|notes?|asked|previously|roster|prerequisites?|major)\b/i
function uncertainReference(text,i,related=false) {
  if(!related&&!indirectTopic.test(text))return
  const hint=referenceHint(text)
  if(hint?.label!=='peer'||hint.confidence<(related?0.96:0.85)||hint.guidance||hint.reported)return
  return [
    '你想核对当前登录账号里的哪项记录？可以告诉我课程、学期或具体偏好。',
    '你想核對目前登入帳號裡的哪項紀錄？可以告訴我課程、學期或具體偏好。',
    'Which record in this signed-in account should I check? You can tell me the course, term or preference.'
  ][i]
}

// Empathy and study tips do not require a lookup. The chat handler keeps this
// path separate from account records, saved preferences and private history.
function asksForSupport(q){
  return /[紧緊][张張]|焦[虑慮]|[压壓]力|[担擔]心|[难難][过過]|[沮挫][丧喪]|\b(?:anxi\w*|nervous|stress\w*|worried|overwhelmed|upset)\b/i.test(q) &&
    /怎[么麼][样樣]?(?:能|可以)?(?:[帮幫]|安慰|鼓[励勵]|支持|[缓緩]解|[应應][对對])|如何(?:[帮幫]|安慰|鼓[励勵]|支持|[缓緩]解|[应應][对對])|有什[么麼]建[议議]|\b(?:any (?:tips|advice)|how (?:can|should|do|could) (?:i|we) (?:support|help|comfort|encourage))\b/i.test(q) &&
    !identifier(q)&&!/(?:[查找看读讀调調]|列出|告[诉訴]|[显顯]示|[记記][住得忆憶]|[课課]表|[学學]分|均分|多少分|排[课課]|[记紀記][录錄]|排名|[账帳賬][号號戶户])|\b(?:show|check|get|look|find|which|what|list|read|tell|records?|points?|schedule|rank|remember|recall|account|gpa)\b/i.test(q)
}

function resolveQuestion(input,user={},history=[],lang='zh'){
  const i=lang==='en'?2:lang==='zh-Hant'?1:0
  const text=String(input).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').trim()
  const last=history.at(-1), previous=history.at(-2)
  const answering=last?.role==='assistant'&&(confirm.includes(last.content)||memoryConfirm.includes(last.content))&&previous?.role==='user'
  const relevant=academic(text)
  const self=own.test(text)||/我[选選]了|我(?:[現现]在)?[这這][个個][账帳賬][户戶号號]/.test(text)||
    Boolean(detail(text)&&/我(?:[昨今明][天晚早]|有[没沒]有|是?哪天|[上中下]午|[几幾][点點])/.test(text))||
    detailStart.test(text.match(/\bmy\s+(.+)/i)?.[1]||'')
  if(cancelLookup.test(text))return {reply:cancel[i]}
  const privacy=visibilityReply(text,i)
  if(privacy)return {reply:privacy}
  if(asksForSupport(text))return {text,general:true}
  const stated=declaration(text)

  // A short "what about hers?" inherits a record topic, not a new account.
  const refused=last?.role==='assistant'&&(other.includes(last.content)||memoryOther.includes(last.content))
  const follow=!relevant&&(answering||refused||history.slice(-2).some(m=>m.role==='user'&&academic(m.content)))
  const topic=(answering||refused||follow)?history.slice(-8).reverse().find(m=>m.role==='user'&&academic(m.content))?.content:null
  const aboutMemory=memory.chats.test(relevant?text:topic||text)||memory.summary.test(relevant?text:topic||text)
  const otherMessage=(aboutMemory?memoryOther:other)[i]
  const confirmMessage=(aboutMemory?memoryConfirm:confirm)[i]
  if(answering&&topic&&explicitSelf.test(text))return ownQuestion(topic,i)
  if((answering||refused)&&topic){
    const correction=correctToSelf(text)
    if(correction)return academic(correction.target)?
      resolveQuestion(correction.target,user,[],lang):ownQuestion(topic,i,correction.target)
  }
  if(!self&&!stated&&!ownSwitch.test(text)&&!support.test(text)){
    const recent=previous?.role==='user'?previous.content:last?.role==='user'?last.content:''
    if((relevant||follow||recent)&&indirectRecord(text,recent,refused))return {reply:otherMessage}
  }
  // A full new English question can follow a grade check. Isolate it from the
  // earlier record instead of treating every mention of a friend as “and hers?”.
  if(follow&&!answering&&!relevant&&!identifier(text)&&!indirectTopic.test(text)&&
    /^(?:what (?:kind of .{1,40} (?:do|does)|should|can|could)|how (?:should|could|can|do)|why (?:do|does|is|are))\b/i.test(text)&&
    !/\b(?:it|that|those|same|too|instead|mine|his|her|their|theirs|how (?:much|many)|get|got|score|view|check|look up|recall|show|find|read|rank|earn|pass|fail)\b/i.test(text)&&
    referenceHint(text)?.label==='peer')return {text,general:true}
  const names=aliasNames(user,stated?.name,history)
  const known=new Set(names.map(compact))
  if(!support.test(text)&&!ownSwitch.test(text)){
    if(follow&&topic&&!self){
      const counterpart=text.match(/(?:另(?:外)?一?[位个個名]|the other )\s*([\p{Script=Han}·]{2,6}?|[a-z'-]{2,24}(?: [a-z'-]{2,24}){0,2})(?:的|呢|的呢|['’]s)?[.!?。]*$/iu)?.[1]
      if(counterpart&&(sameName.test(counterpart)||known.has(compact(counterpart))||compact(topic).includes(compact(counterpart))))return {reply:otherMessage}
    }
    if(relevant&&comparesPeople(text)&&!ownAfterReport(text)&&!/(?:不[想要用必]?|[别別])(?:再|拿|把|[帮幫]我|去|做)?(?:比|[对對]比)|\b(?:do not|don['’]t|never) compare\b/i.test(text))return {reply:otherMessage}
    if(relevant&&/(?:非本人|我(?:并|並)?不是(?:[学學]生)?本人|\bI(?: am|['’]m) not the (?:account )?owner\b)/i.test(text))return {reply:otherMessage}
    if((answering||refused)&&negative.test(text)&&(!relevant||!self))return {reply:otherMessage}
    const denied=follow&&text.match(/(?:^|[,。!]\s*)我(?:并|並)?不是([\p{L}]{2,12})[。!?]*$/u)?.[1]
    if(denied&&(known.has(compact(denied))||[topic,previous?.content].some(s=>s&&compact(s).includes(compact(denied)))))return {reply:otherMessage}
    if((answering||follow||sameName.test(text))&&deniesOwner.test(text)&&(!relevant||!self))return {reply:otherMessage}
  }
  let query=stated?.rest||text
  // A possessive before program requirements can point back to two study
  // options. Keep every other person or record reference for the usual checks.
  if(/\b(?:minors?|majors?|programmes?|programs?|degrees?|concentrations?|certificates?)\b/i.test(query)&&
     /\b(?:compare|between|both|versus|vs|or)\b/i.test(query)){
    query=query.replace(/\btheir (?=(?:(?:admission|course|degree|credit|entry|program|minor) )?requirements?\b|curricul(?:a|ums?)\b|prerequisites?\b)/gi,'the ')
  }
  // "My roommate is also called X" makes a repeated X ambiguous, even
  // after an introduction. Do not turn that phrase into "also called me".
  let sharedLabel=false
  if(relevant&&known.size&&/也名?叫|is also (?:named|called)/i.test(query)){
    const kept=query.split(clause).filter(part=>{
      const same=part.match(/(?:也名?叫|is also (?:named|called))\s*(.+)$/i)?.[1]
      if(!same||!known.has(compact(same))||academic(part)||request.test(part))return true
      if(![...part.matchAll(person),...part.matchAll(englishPerson)].length)return true
      sharedLabel=true
      return false
    })
    if(sharedLabel)query=kept.join(',').replace(/^,+|,+$/g,'').trim()
  }
  // A volunteered ID isn't a lookup key. Drop it only when a separate clause
  // explicitly requests the signed-in user's own record.
  const personal=query.match(/^(?:我的?(?:[学學]生?[号號]|[邮郵]箱)|my (?:student (?:id|number)|email))\s*(?:是|[为為]|:|is\b)?\s*(?:[a-z]{0,5}\d{5,14}|[\w.+-]+@[\w.-]+)\s*[,;。.]\s*(.+)$/i)
  if(personal&&own.test(personal[1]))query=personal[1]
  // “王宁同学” can be a form of address. “我同学王宁” explicitly refers to a peer.
  query=query.replace(/(^|查(?:看|一?下)?|看(?:看|一?下)?)([\p{Script=Han}·]{2,5})同[学學](?=的(?:成[绩績]|[课課]表|[绩績][点點]|GPA|[学學]分))/gu,
    (all,prefix,name)=>sameName.test(name)||contextWords.some(re=>re.test(name))?all:prefix+name)
  query=query.replace(/(?<![\w.+-])@([\p{L}\d_.-]+)/gu,(all,label)=>known.has(compact(label))?label:all)
  // “Avoid Prof Chen, schedule my classes without her” repeats the
  // instructor exclusion. Never drop a possessive or a second request.
  if(/\b(?:avoid|skip|exclude) (?:prof(?:essor)?|dr)\.?\s+\p{L}/iu.test(query))
    query=query.replace(/(\b(?:schedule|plan|arrange) my (?:classes|courses|schedule)) without (?:him|her|them)([.!?]?)$/i,'$1$2')
  const onlySelf=relevant&&self&&ownAfterReport(query)
  if(onlySelf&&!academic(onlySelf)&&ownSwitch.test(onlySelf))return ownQuestion(query,i)
  if(onlySelf&&academic(onlySelf))query=onlySelf
  const parts=[]
  let excluded=false, restatesSelf=false
  const explicit=/(?:^那?|[查找看])[他她][的呢]|(?:查|看)(?:一下)?.{1,8}的(?:呢|[吗嗎])?[?。!]*$|非本人/.test(query)
  if(relevant||follow||answering||explicit){
    for(const raw of query.split(clause)){
      const part=raw.trim()
      if(ownSwitch.test(part))restatesSelf=true
      if(self&&/^(?:[请請]?[别別]|不要|不用|不是要)(?:再|[帮幫]我)?(?:查|看|[问問])/.test(part)){excluded=true;continue}
      const owner=party(part,self,follow)
      if(owner==='other')return {reply:otherMessage}
      if(owner==='excluded')excluded=true
      else if(academic(part))parts.push(part)
      else if(relevant&&request.test(part)){
        const name=shortOwner(part)
        if(name&&!known.has(compact(name)))return {reply:confirmMessage}
      }
    }
  }
  // A transcript header followed by supplied course rows is not a lookup by ID.
  // Remove only an empty or own-name header, and run the same checks on the body.
  const sheet=query.match(/^([^\n]{0,96}?)\s*(?:[学學]生?[号號]|student\s*(?:id|number|no\.?))\s*[:#]?\s*[a-z]{0,5}[- ]?\d{5,14}\s+(成[绩績][单單]|transcript|grade report)\s*:?[ \t]*\r?\n([\s\S]+)$/i)
  if(sheet && /^(?:\s*[A-Z]{2,8}[* -]?\d{4}\w*)\b[^\n]{0,60}\s(?:[ABCDF][+-]?|P|NP|\d{1,3}(?:\.\d{1,2})?)\s*$/im.test(sheet[3])){
    const owner=compact(sheet[1].replace(/^(?:姓名|学生姓名|name|student name)\s*:\s*/i,''))
    if(!owner||known.has(owner)||/^(?:我|本人|我的|my)$/i.test(owner))query=sheet[2]+'\n'+sheet[3]
  }
  const rewritten=rewriteLabels(query,names)
  if((relevant||follow||answering)&&identifier(rewritten))return {reply:otherMessage}
  if(!relevant){
    if(answering||follow){
      if(topic&&((answering&&(affirmative(text)||stated||/^本[账帳賬][户戶号號]/.test(text)))||ownSwitch.test(text)))return ownQuestion(topic,i)
      const name=shortOwner(text)
      if(topic&&name)return known.has(compact(name))?ownQuestion(topic,i):{reply:confirmMessage}
    }
    if(stated&&!stated.rest)return {reply:intro[i]}
    const clarification=!excluded&&!stated&&!self&&uncertainReference(text,i)
    if(clarification)return {reply:clarification}
    return {text}
  }
  if(excluded&&!parts.length&&self&&restatesSelf)return ownQuestion(text,i)
  if(/(?:同名|重名)的?(?:那[位个個]|另(?:外)?一[位个個])/.test(query)&&!excluded)return {reply:otherMessage}
  if(/(?:跟|和|[与與])我(?:同名|重名)(?:的|那)/.test(query)&&!excluded)return {reply:otherMessage}
  if((sameName.test(query)||sharedLabel)&&!self)return {reply:confirmMessage}

  for(const part of parts){
    // Match the complete Chinese label before replacing it: a longer name may
    // start with exactly the same characters as the signed-in display name.
    const short=parts.length===1&&!/[\n;]/.test(query)
    if(unknownChineseSubject(part,known,short))return {reply:confirmMessage}
    if(englishSubject(rewriteLabels(part,names)))return {reply:confirmMessage}
    // A course or date can sit between an unconfirmed holder and "grade".
    // Resolve the holder again without these qualifiers, keeping the
    // original wording for the eventual single-course lookup.
    if(gradeNoun.test(part)){
      const {terms,codes}=gradeSelection(part)
      if(codes.length>1||terms.length>1||!codes.length&&!terms.length)continue
      const noDate=part.replace(recordTerm,' ')
      if(codes.length){
        const [left,right]=noDate.split(codes[0][0])
        if(!left.trim()||/[把将將]$/.test(left.trimEnd())||!/^\s*的?\s*(?:成[绩績]|分[数數]|(?:grades?|marks?|scores?)\b)/i.test(right))continue
      }
      const bare=(codes.length?noDate.replace(codes[0][0],' '):noDate).replace(/的\s*的/g,'的').replace(/\s+/g,' ').trim()
      if(unknownChineseSubject(bare,known,short)||englishSubject(rewriteLabels(bare,names)))return {reply:confirmMessage}
    }
  }
  const signed=Boolean(self||stated||rewritten!==query||sheet&&query!==text)
  if(!signed&&!excluded&&!answering&&!refused&&uncertainReference(rewritten,i,true))return {reply:confirmMessage}
  return {text:rewritten,self:signed}
}
module.exports={resolveQuestion,memoryPreference:memory.preference}
