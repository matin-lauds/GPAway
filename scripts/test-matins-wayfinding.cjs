'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {handoff}=require('../api/_lib/matins-navigation')
const {limitedAnswer}=require('../api/_lib/ai-guard')

function check(text,target,words,lang='zh'){
  const found=handoff(text,'2027SPW',lang)
  assert.ok(found,text)
  if(target){
    const card={type:'site_navigation',target}
    if(target!=='settings')card.term='2027SPW'
    assert.deepEqual(found.card,card,text)
  }else assert.equal(found.card,undefined,text)
  assert.match(found.reply,words,text)
  assert.doesNotMatch(found.reply,/https?:|javascript:/)
  if(lang==='en')assert.doesNotMatch(found.reply,/[\u3400-\u9fff]/u)
}

test('manual registration explains both real destinations and does not create a schedule draft',()=>{
  for(const q of ['怎么手动选课','我想在站内手动选课','在哪里可以手动添加课程？','手动注册课程的入口在哪？']){
    check(q,'registered',/添加注册课程.*KeanWISE.*加入.*计划课程.*全部课程.*添加到本学期/)
  }
  check('請問怎麼在站內手動加課？','registered',/註冊課程.*KeanWISE.*加入.*計劃課程/,'zh-Hant')
  check('How do I add a class manually?','registered',/Add Registered Course.*KeanWISE.*Add to This Semester/,'en')
  assert.equal(handoff('下学期怎么手动选课','2027SPW','zh').card.term,'next')
})

test('settings directions distinguish major verification, backup replacement, and extension setup',()=>{
  check('帮我更换专业','settings',/设置.*专业.*选项.*更换专业.*学院.*邮箱验证码.*确认更换/)
  check('如何變更主修專業？','settings',/設定.*選項.*更換專業.*驗證碼/,'zh-Hant')
  check('How can I change my major in GPAway?','settings',/Options.*Change Major.*email/,'en')
  check('专业改完已注册的课程还在吗？','settings',/保留.*注册课程.*成绩/)
  check('在哪里可以恢复 JSON 备份','settings',/数据备份.*导入备份.*检查备份.*替换/)
  check('How can I back up my grades?','settings',/Data Backup.*Export Backup.*JSON.*replace/i,'en')
  check('從哪裡匯入資料備份？','settings',/資料備份.*匯入備份.*檢查備份/,'zh-Hant')
  check('课程同步插件怎么安装','settings',/课程同步.*下载插件包.*解压.*开发者模式.*预览/)
  check('怎麼使用擴充功能同步課表','settings',/課程同步.*擴充功能.*預覽/,'zh-Hant')
  const gradeSync=handoff('How do I sync my grades with the extension?','2027SPW','en')
  assert.deepEqual(gradeSync.card,{type:'site_navigation',target:'settings',section:'sync'})
  assert.match(gradeSync.reply,/KeanWISE.*Grades.*extension.*preview.*Import selected.*Chrome.*Edge.*Course Sync/i)
  check('怎么修改当前学期','settings',/学期设置.*美方当前学期/)
  check('打开绩点规则设置','settings',/绩点规则.*美方绩点.*中方绩点/)
})

test('privacy and account questions use the correct screen and never request credentials',()=>{
  check('怎么打开账号保护','settings',/更强大的账号保护.*动态验证器.*通行密钥/)
  check('幫我打開通行密鑰設定','settings',/帳號保護.*通行密鑰/,'zh-Hant')
  check('Where do I set up my authenticator?','settings',/Stronger account protection.*Authenticator.*Passkey/,'en')
  check('收不到邮箱验证码怎么办',null,/邮箱.*垃圾邮件.*不要.*聊天/)
  check('动态验证码在哪看',null,/验证器.*6 位.*不要.*聊天/)
  check('帮我打开隐私设置',null,/记忆.*隐私门户.*Matins 授权.*图片权限.*撤回授权/)
  check('我要撤銷 Matins 授權',null,/記憶.*隱私門戶.*撤回授權/,'zh-Hant')
  check('Open privacy settings',null,/Memory.*Privacy Portal.*Matins/i,'en')
  check('怎么导出个人数据副本',null,/隐私门户.*导出数据.*历史记录/)
})

test('membership and quota guidance stays separate from the private calendar feed',()=>{
  check('我想开会员，怎么升级？','settings',/订阅.*等待名单.*不会.*扣费/)
  check('How do I upgrade to Plus?','settings',/waitlist.*charg/i,'en')
  check('加入等待名单后额度会增加吗','settings',/等待名单.*不会.*额度/)
  check('在哪查看剩余额度',null,/Matins.*侧栏.*额度.*24 小时.*每月/)
  check('Where can I see my usage limits?',null,/sidebar.*Usage and quota/i,'en')
  check('我想取消上学期的日历订阅','subscription',/学期.*移除.*删除订阅.*整条/)
  check('如何用手机订阅课表','subscription',/日历.*复制.*私密链接.*日历应用/)
  check('日历订阅怎么收费','subscription',/免费.*一个学期.*不能更换/)
  check('How to unsubscribe from one semester in my calendar?','subscription',/Remove.*one term/,'en')
  check('Remove my calendar subscription','subscription',/Remove.*term.*Delete subscription/i,'en')
  for(const [lang,label] of [['zh','学业看板'],['zh-Hant','學業看板'],['en','Academic Overview']]){
    assert.ok(limitedAnswer(lang).includes(label))
  }
})

test('directions for a feature leave substantive academic tasks, support issues and refusals alone',()=>{
  check('怎么使用排课功能',null,/课号.*确认.*GPAway/)
  check('毕业审核入口在哪',null,/Matins.*毕业.*学校/)
  check('学业看板在哪里',null,/Matins.*侧栏.*学业看板/)
  for(const q of [
    '请帮我排 MATH 1010，避开周一和周三','怎么排课能避开早八和周六？','我想选课，帮我排一下下学期的课',
    '怎么选课才能按时毕业','帮我看看还差哪些课才能毕业','帮我做毕业审核','我应该换专业吗？',
    '我换了专业，怎么补齐学分','专业改完哪些学分能转？','我的辅修和新专业会冲突吗',
    '我手动选课了，查查我的课表','上周我手动选课，帮我看看上学期的课','帮我通过插件同步数据并重新排下学期的课',
    '我在专业设置里查不到我的 GPA，怎么办','怎么手动选课才能更快拿到学位？',
    '怎么查询我当前学期的成绩','绩点规则调整后我的 GPA 是多少','我已经同步过课表，帮我看周五几点上课',
    '老师让我们写一个浏览器插件，怎么开始？','我的备份损坏了怎么办','课程同步失败了','为什么日历订阅没有更新',
    '别打开我的设置','不要更换专业','不要备份我的数据','帮我去学校选课','不要帮我打开隐私设置',
    'Change my Monday class to a different section','Should I switch my major?', 'Will a new major affect my graduation?',
    'Audit my graduation requirements','How can I plan my classes around work?','How do I add a class in the university portal?',
    'I enrolled manually. How do I access my class schedule?','I added my classes manually. Can you review my schedule?',
    'Do not open privacy settings','My extension stopped working','Why did my backup fail?'
  ])assert.equal(handoff(q,'2027SPW','zh'),null,q)
})

test('registering courses manually and refreshing the extension use different controls',()=>{
  check('手动导入课程怎么操作？','registered',/添加注册课程/)
  check('How do I manually add classes?','registered',/Add Registered Course/,'en')
  check('假如学校那边再加一门，站内会自动跟着更新吗？','settings',/不会自动读取变动/)
  check('Do classes from the school portal sync automatically?','settings',/does not automatically/,'en')
  assert.equal(handoff('成绩单怎么手动导入课程成绩？'),null)
})

test('calendar help follows a short subscription conversation without opening unrelated links',()=>{
  const h=[]
  function next(q,target,match,lang='zh'){
    const a=handoff(q,'2027SPW',lang,h)
    if(target){
      assert.equal(a?.card?.target,target,q)
      assert.match(a.reply,match)
      assert.equal(a.card.term,'2027SPW')
    }else assert.equal(a,null)
    h.push({role:'user',content:q},{role:'assistant',content:a?.reply||'ok'})
  }
  next('能不能把课表下载为 ICS 再导入苹果日历？','subscription',/订阅.*没有 ICS 文件下载.*苹果日历/)
  next('那免费版能订多久','subscription',/一个学期.*不能更换.*2 年.*4 年/)
  next('之前的链接怎么删除掉','subscription',/删除订阅.*失效.*保留站内课程/)
  next('怎么打印带 GPAway 标志的日历？','calendar',/打印课表.*A4 横向.*标志/)
  next('这学期平均成绩呢？',null)
  next('之前的链接怎么删除掉',null)
  next('How do I pause my calendar subscription?','subscription',/Pause.*term/,'en')
  next('Can I delete the entire link?','subscription',/Delete subscription.*calendar app/,'en')
  next('Will switching plans restart a calendar subscription?','subscription',/does not restart.*Apply new benefits/,'en')
  assert.equal(handoff('之前的链接怎么删除掉','2027SPW','zh',[{role:'assistant',content:'订阅日历？'}]),null)
})

test('guidance follows the in-app catalog and enrollment workflow',()=>{
  check('我在 KeanWISE 搜到课，但加入后要等确认吗？','catalog',/已加入.*注册课程和日历.*正式选课/)
  check('Where can I see my registered courses?','registered',/Registered Courses/,'en')
  check('How do I choose a course by hand?','registered',/KeanWISE.*Add/,'en')
  check('帮我把专业换一下','settings',/更换专业.*原有注册课程/)
  check('怎么让我开学那年改成 2025','settings',/入学级数.*暂不支持.*学期设置/)
  check('Compare Plus and Pro for scheduling.','settings',/scheduling.*2 and 4 years.*waitlist/,'en')
  check('Can I use the paid plan today?','settings',/waitlist/,'en')
  check('怎么让你联网？',null,/不用打开开关.*公开资料/)
  const r=handoff('要是我超出上限了呢？',null,'zh-Hant',[{role:'user',content:'下學期最多能選幾個學分？'}])
  assert.match(r.reply,/Advisor.*已獲批准/)
  assert.equal(handoff('要是我超出上限了呢？',null,'zh',[{role:'user',content:'今天还能聊几次？'}]),null)
})

test('schedule sharing distinguishes a one-time print from an ongoing subscription',()=>{
  check('How do I export my schedule?','subscription',/ICS.*Subscribe/,'en')
  check('怎么把课表分享给同学','calendar',/PDF.*链接.*重置/)
  check('How do I share my schedule with a classmate?','calendar',/PDF.*Anyone.*Reset link/,'en')
  assert.equal(handoff('How can I share my study plan?',null,'en'),null)
})
