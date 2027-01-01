'use strict'

// Navigation only. No model-generated URL, script, account ID or executable
// operation is accepted. The owner and active registration are checked in the
// destination screen, including its ordinary confirmation and undo flow.
const {normalize}=require('./matins-features')
const {extract}=require('./matins-constraints')
const {official}=require('./matins-turn')
const {canonicalTerm}=require('../../assets/term-planner-store')

// Only explain familiar controls. Detailed academic requests and troubleshooting
// still need the normal conversation, even when they mention one of these pages.
function helpTopic(t,open) {
  if(t.length>160 || /先别|不要|不用|不想|请勿|失败|出错|报错|损坏|卡住|查不到|不显示|不同步|没反应|\b(?:fail\w*|broken|corrupt\w*|error|stuck|stopped working|not working)\b/.test(t))return ''
  const how=open || /怎么|怎样|如何|在哪|哪里|哪儿|入口|找不到|按钮|收不到|\b(?:how|where|instructions?|steps?|set up|enable|install)\b/.test(t)
  const menu=/^(?:手动(?:选课|加课|注册课程|导入课程)|注册课程|[更切]换专业|改专业|数据备份|课程同步|账号保护|学业看板|隐私设置|学期设置|绩点规则)[?。! ]*$/.test(t)
  const request=menu || how || /我要|我想|帮我|请|能不能|可以|管理|\b(?:please|i want|i need|can i|manage)\b/.test(t)
  const planning=/什么时候上|几点|谁教|换班|冲突|避开|早八|周[一二三四五六日天]|帮我排|重新排|排一下|查看?我的课表|\b(?:avoid|conflicts?|schedule my|plan my|review my|reschedule)\b/
  const academic=/先修|必修|还差|毕业要求|推荐|学分|转入|影响|资格|录取|申请条件|学位|规划|[哪几]门|\b(?:should|prerequisites?|credits?|requirements?|eligib\w*|recommend\w*|affect)\b/
  if(planning.test(t)||academic.test(t))return ''
  const externalChange=/(?:学校|校方|教务|keanwise|university|registrar|school portal)/.test(t)
  if(externalChange&&/(?:自动|自己|跟着).{0,12}(?:更新|同步|导入|变动|出现)|\b(?:sync\w*|update\w*|appear\w*) (?:on its own|automatically)|\bautomatic(?:ally)? (?:sync\w*|update\w*)/.test(t))return 'refresh'
  const sync=/插件|[扩擴](?:展程序|充功能)|课程同步|\b(?:extension|plug-?in|course sync)\b/
  if(sync.test(t) && request && /安[装裝]|下载|同步|gpaway|keanwise|\b(?:install|download|sync\w*)\b/.test(t))return 'sync'
  if(/学校|校方|教务|正式选课|\b(?:registrar|university|school) (?:portal|system|website)\b/.test(t))return ''
  const major=/(?:更换|修改|切换|[变變]更|改|换)(?:一下|我的|当前|主修)?(?:专业|主修)|专业(?:设置|改完|更换|切换|[改换](?:一下|成|到))|\b(?:change|switch)(?: (?:my|the))? majors?\b/
  if(major.test(t) && (request || /保留|会丢|还在|什么[验驗]证[码碼]|\b(?:keep|lose|retain)\b/.test(t)) &&
    !/毕业|上课|\bgpa\b|绩点|\bgraduat\w*\b/.test(t))return 'major'
  if(/(?:成绩|分数|导入备份|日历文件|grades?|backup|csv|excel)/.test(t)&&/导入|import/.test(t))return ''
  const manual=/手动.{0,8}(?:[选加]课|添加课程|导入(?:注册)?课程|注册课程|添加注册)|\b(?:manually|by hand)\b.*\b(?:courses?|class(?:es)?|sections?)\b|\b(?:courses?|class(?:es)?|sections?)\b.*\b(?:manually|by hand)\b/
  const add=/添加注册课程|添加课程|(?:怎么|如何)(?:在站内)?(?:选课|注册课程)[?。! ]*$|\b(?:add|register for|enroll in) (?:a |my )?(?:courses?|class(?:es)?)\b/
  if((manual.test(t)&&(menu||how||/(?:我想|我要|帮我|请).{0,12}手动|\b(?:please|i want|i need|can i)\b/.test(t)) || add.test(t)&&how) &&
    !/毕业|选课[了后]|注册课程后|已[经經]|[之以]前|上次|\b(?:added|registered|enrolled|after|previously|already|graduat\w*)\b/.test(t))return 'manual'
  if(how && /(?:怎么|如何)(?:使用|用|开启).{0,6}排课|排课(?:功能|入口|按钮)|\b(?:scheduling feature|schedule builder)\b/.test(t) && !t.includes('@'))return 'scheduling'
  if(how && /毕业(?:审核|核查)(?:入口|功能|按钮|在哪|页面)|\b(?:find|open|access|use|see) (?:the |my )?(?:degree|graduation) audit\b/.test(t))return 'audit'
  if(request && /学业看板|学业概览|\bacademic overview\b/.test(t))return 'overview'
  if(request && /个人数据|个人資料|数据副本|資料副本|\b(?:personal data|account data)\b/.test(t) && /[导匯汇]出|下载|副本|\b(?:download|export|copy)\b/.test(t))return 'export'
  if(request && /[隐隱]私设置|[隐隱]私门户|(?:matins|\bai\b)\s*(?:的)?授权|(?:上传)?(?:图片|原图)(?:的)?权限|\b(?:privacy (?:settings?|portal)|(?:withdraw|revoke) (?:my )?(?:matins )?consent|image permissions?)\b/.test(t))return 'privacy'
  if((how || /是什么|没收到|\b(?:what is|not receiving)\b/.test(t)) && /[验驗]证[码碼]|动态[码碼]|\b(?:verification code|otp|authenticator code)\b/.test(t))return 'codes'
  if(request && /账号(?:安全|保护)|动态[验驗]证器|通行密[钥鑰]|\b(?:authenticator|passkeys?|account (?:security|protection)|two.factor authentication)\b/.test(t))return 'security'
  if(request && /备份|\b(?:backup|back up)\b/.test(t))return 'backup'
  if(request && /学期设置|(?:设置|改|更换|修改|切换).{0,4}当前学期|\b(?:semester settings|(?:set|change) (?:my |the )?current (?:term|semester))\b/.test(t))return 'term'
  if(request && /绩点规则|成绩换算规则|\b(?:grading rules|grade scale)\b/.test(t) && !/怎么算|多少|调整后|举例|计算|\b(?:after|calculate|example)\b/.test(t))return 'grading'
  if(/课表|日历|学期的?订阅|课程表|邮件|退订|calendar|timetable|email|newsletter/.test(t))return ''
  const paid=/升级|开通|购买|怎么买|怎么开|\b(?:upgrade|purchase|join|subscribe to (?:plus|pro))\b/
  const plan=/会员|订阅|套餐|\b(?:pro|plus|subscription|membership|plan)\b/
  if((paid.test(t)&&plan.test(t) || /等待名单|等候名单|会员设置|\b(?:waitlist|subscription settings)\b/.test(t)) &&
    !/退费|退款|价格|多少钱|权益|区别|\b(?:price|cost|refund|benefits?|difference)\b/.test(t))return 'membership'
  if(how && /额度|用量|\b(?:usage limits?|quota|remaining allowance)\b/.test(t) && !/多少钱|定价|计算|购买|\b(?:price|purchase|calculate)\b/.test(t))return 'usage'
  return ''
}

// Course maintenance is a guide, never a request to edit a live schedule.
// A drop at the university and removing one section from a plan are distinct.
const courseQuestion=/怎[么样樣]|如何|哪里|在哪|哪儿|按钮|操作|\b(?:how|where|steps?|instructions?)\b/
const university=/学校|校方|教务|官方|正式|\b(?:university|school|registrar|official)\b/
const inApp=/站内|这里|gpaway/
function courseHelp(t,last='') {
  if(/学分|成绩|绩点|毕业|学费|截止|影响|考试|出勤|考勤|缺勤|作业|记忆|冲突|避开|早八|排课|重修|\b(?:gpa|grades?|credits?|graduat\w*|tuition|deadline|affect\w*|exams?|attendance|assignments?|memory|conflicts?|avoid)\b/.test(t))return ''
  if(/撤销|恢复|失败|报错|打不开|不能|不想|别[换调]|[帮替]我[换调]|计划课程|收藏|\b(?:undo|restore|failed|error|draft|report|document|essay|favou?rites)\b/.test(t))return ''
  const ask=courseQuestion.test(t)
  const registered=/注册课程|\bregistered courses?\b/.test(t)
  const local=inApp.test(t)
  const school=university.test(t)
  const schedule=/课表|课程表|日历|行事历|\b(?:schedule|calendar|timetable)\b/.test(t)
  const catalog=/keanwise|目录|\bcatalog(?:ue)?\b/.test(t)
  const stale=/还[在有留]|仍|还显示|还是(?:旧|原来)|没消失|没[删刪变變]|还没移除|\b(?:still (?:on|in|show\w*|listed|there|visible|see|the old)|outdated)\b/.test(t)
  const dropped=/退课|退选/.test(t)||/退了|退掉|已退(?!出)|\bdropped\b/.test(t) && (schedule||/课|班|@|\b(?:course|class|section)\b/.test(t))
  const remove=ask && (local||!school) && /移[除出]|[删刪][除掉]|取消注册|退课|\b(?:remove|delete|unregister|drop)\b/.test(t)
  const leftover=dropped && (stale||/手动[删刪]|自动移除|\bautomatically removed\b/.test(t)) && (local||schedule||registered)
  if((remove||leftover) && /这个班|一[个個]班|其中一班|班级|\bsection\b/.test(t))return 'removeSection'
  if(leftover || remove && (registered||/取消注册|这门课|注册记录|@/.test(t)||local&&/退课|课程|\b(?:class|course)\b/.test(t)))return 'dropGuide'

  const sync=/更新|同步|跟着|\b(?:sync|update|refresh)\b/.test(t)
  const section=/换(?:另一[个個]|个|了)?班|重新?选班|更改班[级号號]|班[号號](?:[变變改换]了|[变變][更化])|\b(?:change|switch|swap|replace|reselect)\b.{0,24}\bsections?\b|\b(?:switched sections|section change)\b/
  if(section.test(t) && (ask && (!school||local) || (sync||stale) && (local||schedule)))return 'switchSection'
  const changed=/改[了过动]|改(?:上课)?时间|更改|调整|[变變][更动了]|改[到成]|旧的|[没未]更新|更新了|新的?(?:[上开]课)?时间|\b(?:changed|moved|updated|old|outdated)\b/.test(t)
  const meeting=/时间|时段|地点|教室|\b(?:times?|room|location)\b/.test(t)
  const sameSection=/同一[个個]?班[号號]|班[号號](?:没有?[变變换]|不[变變]|一样)|\b(?:same|unchanged) section number\b/.test(t)
  const schoolClass=school && /上课|课程|教室|班[号號级]|@|\b(?:class|course|section|room)\b/.test(t)
  const meetingChange=schedule && (school||catalog||meeting) || meeting && (schoolClass||catalog||sameSection)
  if(meetingChange && changed && (ask||sync||stale||sameSection))return 'meetingUpdate'
  if((schedule && (school||catalog||registered) || registered && (school||catalog)) &&
    /不一致|不一样|对不上|不同步|不相符|不符合|\b(?:mismatch\w*|differ\w*|(?:doesn['’]?t|don['’]?t|not) match)\b/.test(t))return 'reconcile'
  if(t.length<=45 && !/[,。;]|[帮替]我|\b(?:help me|can you)\b/.test(t) &&
    /课表|选课|选班|课程|换班|keanwise|\b(?:schedule|sections?|catalog|registration)\b/.test(last)){
    if(sameSection)return 'meetingUpdate'
    if(/^(?:那|如果|要是)?(?:班[号號][换改变變]了|换了班[号號])/.test(t))return 'switchSection'
  }
  return ''
}

// Keep follow-ups attached to their own topic. Only user messages can set it.
// A link in a message or the assistant's guesses cannot become a destination.
function productHelp(t,history) {
  if(t.length>170||/排一下|帮我排|替我排|重新排|安排我的|实际加课|别动|不要|\b(?:reschedule|schedule my|plan my|change my classes)\b/.test(t))return ''
  const previous=Array.isArray(history)?history.filter(m=>m?.role==='user').slice(-2).reverse()
    .map(m=>normalize(m.content)):[]
  const calendar=/课表|日历|行事历|课程表|\b(?:ics|webcal|calendar|timetable|(?:my|class|weekly|course) schedule)\b/
  const subscription=/订阅|订用|链接|有效期|\b(?:ics|webcal|subscrib\w*|subscription|feed)\b/
  const link=/^(?:.{0,20})(?:免费版|会员|能订多久|可以订多久|可用多久|还能订|有效期|之前的链接|旧链接|这条链接|删除链接|怎么删|能删除|\b(?:(?:old|entire|whole|previous) link|how long|expiry|expiration|free (?:tier|plan)))/
  const recentCalendar=previous.some(q=>calendar.test(q)&&subscription.test(q)) &&
    !/邮件|邮箱|付款|退款|分享文件|下载地址|\b(?:email|payment|refund|file link)\b/.test(t+(previous[0]||''))
  if(calendar.test(t)&&/(?:分享|[转传发]给|共享|分享给)|\b(?:share|send|forward)\b/.test(t)&&
    !/打印|[转移]到|苹果|谷歌|apple|google|outlook|[发送]到/.test(t))return 'shareCalendar'
  if(calendar.test(t)&&/打印|列印|\bprint(?:out|ing)?\b/.test(t)&&!/考试|收据|发票|凭证|无法|失败|出错|错位|\b(?:error|failed|broken|receipt)\b/.test(t))return 'print'
  if(calendar.test(t)&&/下[载載]|[导匯汇]出|\b(?:export|download|ics|icalendar)\b/.test(t)&&!/失败|打不开|出错/.test(t))return 'calendarFeed'
  if(calendar.test(t)&&subscription.test(t)&&/新权益|[升降]级|换.{0,3}(?:方案|会员)|重[新置]计|换档|到期后|\b(?:switch\w*|restart|upgrad\w*|downgrad\w*|renew\w*)\b/.test(t))return 'extension'
  if((recentCalendar&&link.test(t)||calendar.test(t)&&subscription.test(t))&&
    /多久|几[个年]|多长|多[長久]|几年|有效期|权益|免费[版档]|年限|\b(?:how long|duration|expiry|free (?:tier|plan))\b/.test(t))return 'coverage'
  if(recentCalendar&&/链接|\blink\b/.test(t)&&/删|移除|取消|重置|\b(?:delete|remove|revoke|reset)\b/.test(t))return 'revoke'
  if(!subscription.test(t)&&!/苹果|谷歌|apple|google|outlook/.test(t)){
    const guide=courseHelp(t,previous[0])
    if(guide)return guide
  }
  if(/联网|上网|\b(?:search (?:the )?(?:web|internet)|web (?:access|search|browsing))\b/.test(t)&&
    /怎么|如何|按钮|开关|让你|开启|设置|自行|自动|\b(?:turn on|enable|toggle|automatically|how (?:do|can) (?:i|you))\b/.test(t)&&
    !/查一下|帮我查|排名|学费|要求|截止|\b(?:deadline|tuition|rankings?)\b/.test(t))return 'web'
  if(/matins/.test(t)&&/能做什么|能干嘛|有什么功能|怎么用|能做哪些|能帮我什么|\bwhat can matins do\b/.test(t))return 'features'
  if(/(?:入学(?:级数|年份|年级|时间)|开学那年|\b(?:entry|admission|enrollment) year\b)/.test(t)&&/设置|改|换|填错|调整|\b(?:change|edit|adjust|set)\b/.test(t))return 'cohort'
  if(/(?:注册课程|已选课程|registered courses|my registrations)/.test(t)&&/在哪|哪里|怎么查看|\bwhere (?:do|can|are|to)\b/.test(t)&&!/上课|教室|打印|冲突|schedule|room|添加|加课|手动|\b(?:add|manually)\b/.test(t))return 'registrations'
  if(/keanwise|站内目录|课程目录|\bcatalog\b/.test(t)&&/加入|[添增]加|放进|\badd(?:ing|ed)?\b/.test(t)&&
    /确认|要等|等多久|会不会|成功|购物车|审核|\b(?:wait|approv\w*|confirm\w*|cart|instant\w*)\b/.test(t)&&
    !/学校|官网|校方|真实|教务|官方|\b(?:official|registrar|university|school)\b/.test(t))return 'joined'
  const overload=/超(?:出|过)?(?:了|选)?(?:学分|上限)|超修|advisor.{0,10}(?:批准|同意)|\b(?:exceed|overload|over the (?:credit )?limit)\b/
  if(overload.test(t)&&(/学分|超修|advisor|credit/.test(t)||/学分|credit/.test(previous[0]||''))&&
    !/为什么|费用|钱|学费|怎么申请|找谁|学校|\b(?:cost|why|tuition|university|who)\b/.test(t))return 'approval'
  const membership=/会员|套餐|\b(?:pro|plus|paid plan|membership)\b/
  if(membership.test(t)&&!/见效|我[的]?(?:没|已)|未到账|退款|退费|已扣费|\b(?:refund|charged|missing)\b/.test(t)){
    if(/价格|定价|多少钱|权益|对比|比较|区别|有什么不同|\b(?:compare|comparisons?|difference|pricing|prices?|costs?|benefits?|versus|vs)\b/.test(t))return 'compare'
    if(/可以开|现在能|可以用|\b(?:today|available|activate|can i use)\b/.test(t))return 'membership'
  }
  return ''
}

function destination(question,history) {
  const t=normalize(question).replace(/註册/g,'注册').replace(/收藏夾/g,'收藏夹').replace(/设定/g,'设置')
  if(official(question)||/截图|附件|成绩单|重修记录|别帮我|先别|(?:别|不要|不用|不必|无需|请勿|不需要).{0,6}(?:删|退|移除|取消|打[开印]|去掉|撤销|带我去|进入|跳到|点开|跳转|动)|\b(?:don['’]?t|do not|never|without|transcript|attachment)\b/.test(t))return ''
  const open=/(?:帮我|带我|替我|可以|麻烦)?(?:打开|调出|跳到|跳转|切到|带我去|领我去|前往|进入|点开)|\b(?:open|take me to|bring up|go to|navigate to)\b/.test(t)
  const topic=productHelp(t,history)||helpTopic(t,open)
  if(topic)return topic
  const calendar=/(?:(?:[上下本这每个個]学期|学期.+(?:暂停|恢复|删除))|课表|课程表|日历|行事历|calendar|timetable|\b(?:semester|term)\b)/.test(t) && !/学期档|学期版|购买|升级|会员|付费|退费|pro\b|plus\b|价格|扣款|账单|套餐|定价|\b(?:paid|plan|refund|upgrade|membership|billing|purchase)\b/.test(t)
  const supplement=/订阅|订用|\b(?:(?:un)?subscri\w*|webcal|calendar feed)\b/.test(t)
  if(calendar && supplement && /收费|免费|权益|\b(?:price|cost|free)\b/.test(t) &&
    !/删除|移除|取消|暂停|没更新|失效|失败|\b(?:unsubscribe|delete|remove|pause|fail\w*|error)\b/.test(t))return 'coverage'
  if(calendar && supplement && (open||/管理|我要|帮我|取消|删|恢复|暂停|撤销|在哪|怎么|如何|怎样|复制|链接|\b(?:how|where|pause|delete|remove|resume|manage|subscribe|link|unsubscribe)\b/.test(t))
    && !/没更新|未更新|失败|不显示|失效|报错|无法|不能|权益|价格|为何|为什么|故障|\b(?:why|problem|fail\w*|error|not working|price|cost|expire\w*)\b/.test(t))return 'subscription'
  const drop=/移除|删除|退(?:掉|选|了|课)|从.{0,18}去掉|从.{0,16}拿掉|取消注册|\b(?:unregister|drop|remove|take .{1,25} off)\b/.test(t)
  const course=/(?:课|班|@|timetable|schedule|classes|class|section|course)/.test(t)
  if(drop&&course&&(courseQuestion.test(t)||university.test(t)&&!inApp.test(t)))return ''
  if(drop&&course&&!/(?:不想|不用|不打算|没要|不会|不需要|请勿|不必|别|没有|已经).{0,10}(?:删|移除|退|取消)|退了|退过|删掉了|撤销|计划|收藏|草稿|假如|假设|能否毕业|退课后|退课前|不退|重修|会怎样|怎么办|怎么删|什么影响|如何删除|为什么|失败|显示|无法|不小心|开不了|是否|导致|恢复|换班|重排|改到|只看|避开|影响|会不会|之前|上次|如果|已[经退]|删(?:除)?账号|\b(?:what if|what happens|suppose|considering|will it|should i|how do|how to|after|before|saved|favou?rites|plan|draft|fail\w*|error|already|dropped|removed|undo|restore|affect|changed|without|if i|why|would it|instead)\b/.test(t))return 'removal'
  if(!open || /(?:打不开|开不了|打开.{0,14}后|点击后|开了|没看到|没有看到|出错|失败|加载|卡住|一直|怎么还|导入|换班|排课|避开|导出|打印|不能|无法|支持)|\b(?:can['’]?t|cannot|won['’]?t|failed|error|after opening|after i open|when i open|plan my|import|export|print)\b/.test(t))return ''
  if(/我的收藏|课程收藏|收藏夹|starred courses|favou?rites/.test(t))return 'favorites'
  if(/账号设置|设置页|设置$|设置\s*[。.!?？]|settings/.test(t))return 'settings'
  if(/注册课程|已选课程|课程登记|已登记|my registrations|registered courses/.test(t))return 'registered'
  if(calendar && /课表|课程表|日历|行事历|calendar|timetable/.test(t))return 'calendar'
  if(/课程目录|站内.*keanwise|keanwise.{0,8}(?:目录|页面|课程)|course catalog/.test(t))return 'catalog'
  return ''
}

// A guide may only link to a screen the client supports. For the sidebar
// and privacy portal, give the native steps without attaching a Settings card.
const {plans}=require('./subscriptions')
function prices(tier){
  const offer=plans.find(p=>p.id===tier)
  return offer.name[2]+' '+offer.prices.map(n=>'¥'+n).join(' / ')
}
const guides={
  print:['calendar',
    '在「日历」选好学期，等同步完成后点「打印课表」。预览已按 A4 横向排版，自动包含 GPAway 标志和课程安排。打印时关闭浏览器的页眉和页脚，可去掉网址和打印日期。',
    'Choose the term in Calendar, wait for sync to finish, then select Print. The A4 landscape layout includes the GPAway logo and classes. Turn off the browser’s headers and footers to hide the URL and print date.'],
  shareCalendar:['calendar',
    '只想让同学看一次，可以在「日历」里选学期，点「打印课表」，保存为 PDF 后只分享需要的内容。订阅链接会持续提供日程，拿到链接的人都能查看。若已误发，可在「订阅日历」里重置链接。',
    'For a one-time copy, choose the term in Calendar, select Print and save a PDF. Share only the details you intend to show. Anyone with a subscription link can keep reading your schedule. Use Subscribe → Reset link if you shared it by mistake.'],
  calendarFeed:['subscription',
    '日历只支持订阅，没有 ICS 文件下载。打开「日历 → 订阅日历」，确认学期并复制私密链接。在苹果日历或其他日历应用里选「添加订阅日历」，粘贴链接。刷新时间由日历应用决定。',
    'Use a subscription instead of an ICS download. Open Calendar → Subscribe, confirm your term and copy your private link. Add the link as a calendar subscription in Apple Calendar or another calendar app. Your app decides when to refresh.'],
  extension:['subscription',
    '换会员档位不会自动重置日历订阅。升级后，在「日历 → 订阅日历」点「使用新权益」，原链接继续有效，有效期从确认当天重新计算，暂停的学期仍暂停。降级不缩短已获得的有效期。',
    'Changing plans does not restart a calendar subscription. After an upgrade, open Calendar → Subscribe → Apply new benefits. Your existing link keeps working and its new term starts that day. Paused semesters stay paused. A downgrade does not shorten the current expiry date.'],
  revoke:['subscription',
    '打开「日历 → 订阅日历」。点「删除订阅」让整条链接失效，或点「重置链接」换一条。两种操作都会保留站内课程，原有效期不变。请在日历应用里移除旧订阅。',
    'In Calendar → Subscribe, select Delete subscription to revoke the whole link or Reset link to replace it. Your GPAway courses and original expiry date stay the same. Remove the old subscription in your calendar app too.'],
  approval:['calendar',
    '超过学期学分上限时，需要 Advisor 批准。拿到批准后，在「日历」的提醒最右侧点「已获批准」即可隐藏本次提醒。这里只记录你的确认，申请和审批仍在学校办理。',
    'Going over the credit limit requires advisor approval. Once approved, choose Approved on the right of the alert in Calendar. This records your confirmation in GPAway. The university handles the request and approval.'],
  joined:['catalog',
    '站内 KeanWISE 点「加入」后，如果有冲突等提醒，先核对再确认。看到「已加入」时，同一学期的注册课程和日历就会一起更新，无需等学校确认。时间待定的班级会先列在日历上方。学校的正式选课仍需另行办理。',
    'Select Add in the GPAway KeanWISE catalog and review any warnings. Once you see Added, Registered Courses and Calendar update for that term. Sections without times appear above the calendar. Complete official enrollment separately with the university.'],
  registrations:['registered',
    '打开「美方课程 → 注册课程」，选择要看的学期。还没有关联班级的课程可以在同一学期的站内 KeanWISE 里选班。',
    'Open United States Courses → Registered Courses and select a semester. Choose any missing sections in the GPAway KeanWISE catalog for the same term.'],
  meetingUpdate:['catalog',
    '先在电脑上打开学校最新课表，用 GPAway 插件勾选有变化的班级并确认同步。手动更新同一班号时，请到「KeanWISE 课程」核对学期、时间和教室。目录仍是旧信息就先别移出。新信息已显示且这门课只选了一个班时，点「已加入」移出，未录成绩的登记也可能随之移除。再点「加入」或「已注册」重新关联，最后在「日历」核对。',
    'Open the latest school schedule on a computer. Select the changed section in the GPAway extension and confirm the sync. To update the same section manually, check the term, time and room in KeanWISE Courses. If the listing is still out of date, leave it in place. Once it is current, if this is your only section for the course, select Added to remove it. This may also remove an ungraded registration. Select Add or Registered to link it again and check Calendar.'],
  switchSection:['catalog',
    '在「KeanWISE 课程」选好学期，找到同一门课的新班，点「换班」（详情里是「选择此班级」）。核对弹窗列出的原班级，全部都要换掉才点「替换原班级」。如果按钮显示「已注册」，点它就能关联这个班。这里只更新 GPAway，学校的选课结果不变。',
    'In KeanWISE Courses, select the term and find the new section of the same course. Select Switch, or Choose this section in the details. Review the listed sections and select Replace section only if you want to replace all of them. If the button says Registered, select it to link that section. Your university enrollment stays the same.'],
  reconcile:['registered',
    '以学校最新课表为准，核对 GPAway 同一学期的课号、班号和时间。电脑上可用 GPAway 插件勾选变动并确认同步。手动换班请到「KeanWISE 课程」，点新班的「换班」→「替换原班级」。学校已退但站内仍有登记的课，请在「注册课程」核对成绩后再点「移除」（手机点课程 →「删除课程」）。',
    'Compare course codes, sections and times for the same term against the latest school schedule. On a computer, review and sync the changes with the GPAway extension. To change sections manually, go to KeanWISE Courses and select Switch → Replace section on the new section. For courses already dropped at school, review any grades in Registered Courses before choosing Remove. On mobile, tap the course and choose Delete Course.'],
  removeSection:['catalog',
    '只想移出一个班，请在「KeanWISE 课程」核对学期和班号。点该行的「已加入」会立即把这个班移出站内课表。同一门课的其他班会保留。如果这是最后一个班，且没有成绩或重修记录，站内登记也可能一并移除。学校选课不变。',
    'To remove one section, check the term and section number in KeanWISE Courses. Selecting Added immediately removes that section from the GPAway timetable. Other sections stay in place. Removing the last section may also remove the GPAway registration if there are no grades or retakes. Your university enrollment stays the same.'],
  dropGuide:['registered',
    '一门课从学校课表消失后，GPAway 不会据此自动删除它。打开「美方课程 → 注册课程」，核对学期和成绩。移除最后一条注册记录会清除关联成绩。要继续，请点「移除」（手机点课程 →「删除课程」），点「确认删除」，输入弹窗里的验证码，再点「验证并删除」。这不会替你在学校退课。',
    'A course missing from the school schedule is not automatically deleted from GPAway. Check the term and grades in United States Courses → Registered Courses. Removing the last registration clears associated grades. To proceed, select Remove (on mobile, tap the course and choose Delete Course), then Confirm Delete. Enter the verification code shown and select Verify and delete. This does not withdraw you from the course at school.'],
  cohort:['settings',
    '入学级数在首次设置时填写，用来匹配注册课程和日历年份，暂不支持在站内直接更改。只想调整当前学期，请打开「设置 → 学期设置」。',
    'Your entry year is set during first-time setup and links registrations to calendar years. You cannot edit it directly. To change your current term, use Settings → Semester Settings.'],
  compare:['settings',
    '三档都能在站内排课。Plus 和 Pro 的日历订阅分别有效 2 年和 4 年，Matins 额度更高。按月、学期、年顺序，'+prices('plus')+'，'+prices('pro')+'。在「设置 → 订阅」可以查看权益并加入等待名单，目前不会扣费。',
    'All plans support scheduling. Plus and Pro include higher Matins allowances and calendar subscriptions lasting 2 and 4 years respectively. Monthly, semester and annual prices are '+prices('plus')+' and '+prices('pro')+'. View benefits and join the waitlist in Settings → Subscription. Joining is free.'],
  features:[null,
    '我能查你这个账号的成绩和课表、试算 GPA、核对毕业要求，也能按时间和教师偏好选班。发来成绩单，我会先列出可导入的项目。排课和导入都要你确认后才写入 GPAway。',
    'I can check your grades and timetable, estimate a GPA, review degree requirements and find sections that fit your time and instructor preferences. Send a transcript for an import preview. Schedules and grades are saved to GPAway only after you confirm.'],
  web:[null,
    '不用打开开关。需要核对最新公开资料时，我会根据问题和可用服务决定是否检索。查自己的成绩、个人课表或处理成绩单时，我会使用站内记录或你提供的材料。',
    'There is no switch. I decide when to search public sources based on your question and available services. For your grades, timetable and transcripts I use this account’s records or the material you provide.'],
  coverage:['subscription',
    '免费版日历订阅限首次选择的一个学期，启用后不能更换学期。请在「日历 → 订阅日历」核对学期和有效期。Plus 和 Pro 分别有效 2 年和 4 年。',
    'Free calendar subscriptions cover one semester. You cannot switch terms after activation. Check Calendar → Subscribe for the selected term and expiry date. Plus covers 2 years and Pro covers 4 years.'],
  manual:['registered',
    '在「美方课程 → 注册课程」选好学期，点「添加注册课程」。如果打开 KeanWISE，核对班号后点「加入」。如果弹出选课窗口，从「计划课程」「辅修课程」或「全部课程」中选课，再点「添加到本学期」。这只更新 GPAway，正式选课要在学校办理。',
    'In United States Courses → Registered Courses, choose a semester and select Add Registered Course. If KeanWISE opens, check the section and select Add. If you see the course picker, choose from Planned Courses, Minor Courses or All Courses and select Add to This Semester. This only updates GPAway. Enroll separately with the university.'],
  major:['settings',
    '进入「设置 → 专业」，手机上先点「选项」。点「更换专业」，选新学院和专业，发送邮箱验证码。在页面输入验证码，点「确认更换」。GPAway 会保留原有注册课程和成绩，校方专业不变。',
    'Open Settings → Major. On mobile, tap Options first. Choose Change Major, select the new college and major, and request an email code. Enter it on the page and select Confirm Change. GPAway keeps your registered courses and grades. Your university major stays the same.'],
  backup:['settings',
    '进入「设置 → 数据备份」。用「导出备份」下载 JSON。恢复时点「导入备份」，选文件或粘贴完整文本，点「检查备份」。确认恢复会替换当前学业记录和设置，建议先导出一份。',
    'Open Settings → Data Backup. Use Export Backup to save a JSON file. To restore, select Import Backup, choose the file or paste its full text, then select Inspect Backup. Confirming will replace your academic records and settings, so export a copy first.'],
  refresh:['settings',
    '学校加退课后，GPAway 不会自动读取变动。请在电脑上打开学校的最新课表，点 GPAway 插件，核对并勾选有变化的班级，再确认同步。也可以在站内 KeanWISE 手动选班。两种方式都只会更新 GPAway。',
    'GPAway does not automatically read changes to your university registration. On a computer, open your latest school schedule, click the GPAway extension, review and select the changes, then confirm the sync. You can also choose a section in GPAway’s KeanWISE catalog. Both options update GPAway only.'],
  sync:['settings',
    '在电脑上打开「设置 → 课程同步」，点「下载插件包」并解压。在 Chrome 或 Edge 的扩展管理页开启开发者模式，加载解压后的文件夹。在同一浏览器登录 GPAway，打开美方 KeanWISE 课表或成绩页，或中方教务 My Class Schedule。点插件图标，核对预览、勾选并确认同步。只更新 GPAway。',
    'On a computer, open Settings → Course Sync and select Download Extension Package. Unzip it. In Chrome or Edge, enable developer mode on the extensions page and load the unpacked folder. Sign in to GPAway in the same browser. Open your KeanWISE schedule or grades, or My Class Schedule in the Chinese system. Click the extension, check the preview, select records and confirm. This only updates GPAway.'],
  security:['settings',
    '在「设置 → 更强大的账号保护」选择「动态验证器」或「通行密钥」，按页面提示添加。动态验证器生成登录码，通行密钥使用设备解锁方式。',
    'Go to Settings → Stronger account protection and choose Authenticator or Passkey. Follow the prompts to add it. An authenticator generates login codes. A passkey uses your device unlock method.'],
  codes:[null,
    '邮箱验证码请到账号邮箱查看，没收到时检查垃圾邮件和收件地址。动态验证码请打开已绑定的验证器，查看当前的 6 位数字。只在验证页面输入，不要发到聊天里。',
    'Check your account inbox for an email code. If it is missing, verify the address and check spam. For an authenticator code, open your linked authenticator app and use its current six digits. Enter codes only on the verification screen. Keep them out of chat.'],
  privacy:[null,
    '展开 Matins 侧栏，点「记忆 → 隐私门户」进入「Matins 授权」。你可以调整图片权限或撤回授权。已保存的课表和成绩会保留。',
    'Open the Matins sidebar, then Memory → Privacy Portal. In Matins consent settings you can change image permissions or withdraw consent. Your saved schedule and grades stay intact.'],
  export:[null,
    '从 Matins 侧栏的「记忆」打开「隐私门户」，在「导出数据」申请个人数据副本。到「历史记录」查看审核状态和下载入口。',
    'In the Matins sidebar, open Memory → Privacy Portal. Select Export Data to request a personal data copy. Check History for the review status and download option.'],
  term:['settings',
    '打开「设置 → 学期设置」，在「美方当前学期」选择学年和学期。只想浏览其他学期时，直接切换注册课程或日历里的学期即可。',
    'Open Settings → Semester Settings. Under United States Current Semester, choose the year and semester. To browse another semester, use the selector in Registered Courses or Calendar.'],
  grading:['settings',
    '打开「设置 → 绩点规则」，选择「美方绩点」或「中方绩点」，即可查看或调整对应的换算规则。',
    'Open Settings → Grading Rules. Choose United States GPA or Chinese-Side GPA to view or edit the corresponding scale.'],
  membership:['settings',
    '在「设置 → 订阅」查看当前方案和升级选项。目前只能加入等待名单，不会扣费或开通付费服务，也不会增加当前额度。',
    'Open Settings → Subscription to view your plan and upgrade options. Only the waitlist is open. Joining it does not charge you, activate a paid plan or increase your current allowance.'],
  usage:[null,
    '展开 Matins 侧栏，点底部账号旁的额度图标，可查看 24 小时和每月的剩余额度及恢复时间。',
    'Open the Matins sidebar. Select Usage and quota next to your account at the bottom to see your 24-hour and monthly allowances and reset times.'],
  overview:[null,
    '展开 Matins 侧栏，选择「学业看板」，即可查看美方和中方课程的累计绩点与学分进度。',
    'Open the Matins sidebar and choose Academic Overview to see your cumulative GPA and credit progress for both course systems.'],
  scheduling:[null,
    '在 Matins 对话中说清学期、课号和时间偏好，例如“下学期帮我排 MATH 1010，避开周五”。核对建议班级后，确认才会更新 GPAway 注册课程和日历。正式选课要在学校办理。',
    'Tell Matins the semester, course codes and time preferences. For example, “Schedule MATH 1010 next semester and avoid Fridays.” Review the sections and confirm to update your GPAway courses and calendar. University enrollment is separate.'],
  audit:[null,
    '在 Matins 对话里问“按我目前的专业，毕业还差哪些要求？”请先核对专业、已修课程和成绩。正式毕业以学校审核为准。',
    'Ask Matins, “Which graduation requirements do I still need to meet for my major?” Check your major, completed courses and grades first. The university makes the final decision.']
}
const guidance={
  subscription:['在「日历 → 订阅日历」启用并复制私密链接，粘贴到日历应用的订阅入口。只停用一个学期，请在该学期旁点「暂停」或「移除」。「删除订阅」会使整条链接失效，站内课程会保留。','在「日曆 → 訂閱日曆」啟用並複製私密連結，貼到日曆應用程式的訂閱入口。只停用一個學期，請在該學期旁點「暫停」或「移除」。「刪除訂閱」會使整條連結失效，站內課程會保留。','Open Calendar → Subscribe. Activate and copy your private link, then paste it into your calendar app’s subscription settings. Select Pause or Remove beside one term to stop its updates. Delete subscription invalidates the whole link and keeps your GPAway courses.'],
  removal:['只会移除 GPAway 里的记录。请在注册课程页核对学期、班级和关联成绩，再决定是否移除。','只會移除 GPAway 裡的紀錄。請在註冊課程頁核對學期、班級和關聯成績，再決定是否移除。','Review the term, section and any associated grades before removing a course from GPAway. University enrollment stays unchanged.'],
  registered:['在这里查看和管理已登记的课程。','在這裡查看和管理已登記的課程。','View and manage your registered courses here.'],
  calendar:['可以在日历里查看上课时间、地点和冲突。','可以在日曆裡查看上課時間、地點和衝突。','Check your class times, locations and conflicts on the calendar.'],
  catalog:['在站内目录按学期、科目和教师查找班级。','在站內目錄按學期、科目和教師查找班級。','Find sections by term, subject and instructor in the GPAway catalog.'],
  settings:['可以在设置里管理课程同步、学期、绩点规则和账号保护。','可以在設定裡管理課程同步、學期、績點規則和帳號保護。','Manage course sync, terms, grade scales and account security in Settings.'],
  favorites:['在这里查看你收藏的课程和班级。','在這裡查看你收藏的課程和班級。','Find your saved courses and sections here.']
}
function handoff(question,browsingTerm,lang,history=[]) {
  const sync=!official(question)&&require('./matins-grade-sync').guide(question,lang,history)
  if(sync)return sync
  const name=destination(question,history)
  if(!name)return null
  const guide=guides[name]
  const target=guide?guide[0]:name
  const reply=guide
    ? lang==='en'?guide[2]:lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(guide[1]):guide[1]
    : guidance[name][lang==='en'?2:lang==='zh-Hant'?1:0]
  if(!target)return {reply}
  const card={type:'site_navigation',target}
  if(!['favorites','settings'].includes(target)) {
    const spec=extract(question)
    const selected=typeof browsingTerm==='string'&&browsingTerm.length<=12?canonicalTerm(browsingTerm):''
    if(spec.term||selected)card.term=spec.term||selected
    // An unspecified or multiple-course request can only open the list.
    if(target==='removal'&&spec.courses?.length===1&&/^[A-Z]{2,10} \d{3,4}[A-Z]?$/.test(spec.courses[0]))card.course=spec.courses[0]
  }
  return {reply,card}
}
module.exports={handoff}
