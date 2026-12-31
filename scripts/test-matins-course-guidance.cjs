'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {handoff} = require('../api/_lib/matins-navigation')
const {questionAboutCalendar, calendarAnswer} = require('../api/_lib/matins-calendar')

const term = '2027SPW'
function check(q, target, pattern, lang='zh', history=[], expectedTerm=term) {
  const answer = handoff(q, term, lang, history)
  assert.deepEqual(answer?.card, {type:'site_navigation', target, term:expectedTerm}, q)
  assert.match(answer.reply, pattern, q)
  assert.doesNotMatch(answer.reply, /更换班级|更換班級|Change Section/)
}

test('the school timetable is authoritative and Added removes a section, even if its time changed', () => {
  for (const q of [
    '学校的上课时间最近改过，怎么让日历跟着改？',
    '目录里上课时间改了，日历还是旧的',
    '学校改上课时间了怎么同步？',
    '班号没变但上课时间改了怎么办？',
    '目录更新了时间，课表没跟上怎么办？',
    '学校更新了上课时间，为什么日历没变？',
    'KeanWISE 更新了教室，课表怎么还是旧的？'
  ]) check(q, 'catalog', /插件.*确认同步.*同一班号.*目录仍是旧信息.*先别移出.*「已加入」移出.*「加入」或「已注册」/)
  check('教務更改上課時間之後，行事曆怎樣同步？', 'catalog', /已加入.*移出.*已註冊/, 'zh-Hant')
  check('The room changed in the catalog. How do I update my timetable?', 'catalog', /Added to remove.*Add or Registered/, 'en')
})

test('section changes use the new catalog row and its native replace confirmation', () => {
  for (const q of ['我在 GPAway 里怎么换班？', '课程目录里怎么重新选班？', '在哪里更换班级？',
    '我在学校已经换了班，为什么日历还是原来的班级？']) {
    check(q, 'catalog', /KeanWISE 课程.*新班.*「换班」.*「选择此班级」.*全部.*「替换原班级」.*「已注册」/)
  }
  check('如何在站內重選班級？', 'catalog', /「換班」.*「選擇此班級」.*「替換原班級」/, 'zh-Hant')
  check('How do I switch sections for MATH 1010 next semester?', 'catalog', /Switch.*Choose this section.*Replace section.*all of them/, 'en', [], 'next')
})

test('reconciling or asking about a drop only opens the list, never a deletion dialog', () => {
  check('课表和学校选课结果不一致怎么办', 'registered', /学校最新课表.*同一学期.*KeanWISE 课程.*换班.*替换原班级.*注册课程.*成绩.*移除/)
  check('My GPAway timetable does not match my university schedule', 'registered', /school schedule.*KeanWISE Courses.*Switch.*Replace section/, 'en')
  for (const q of ['学校已经退课了，为什么还在课表里？','MATH 1010 在学校退掉了，GPAway 还留着这门课',
    '怎么在 GPAway 移除 MATH 1010？', '注册课程怎么删除？', '怎么移除 MATH 1010？']) {
    check(q, 'registered', /最后一条注册记录会清除关联成绩.*「移除」.*「删除课程」.*「确认删除」.*验证码.*「验证并删除」/)
  }
  check('我已經退選了這門課，為什麼還在行事曆？', 'registered', /註冊課程.*刪除課程.*驗證並刪除/, 'zh-Hant')
  check('I dropped MATH 1010 at school. Why is it still on my schedule?', 'registered', /grades.*Remove.*Delete Course.*Confirm Delete.*Verify and delete/, 'en')
  assert.deepEqual(handoff('帮我从站内移除下学期的 MATH 1010', term, 'zh').card,
    {type:'site_navigation', target:'removal', term:'next', course:'MATH 1010'})
})

test('removing one section points to the exact row and preserves other sections', () => {
  check('怎么只从课表移出一个班？', 'catalog', /班号.*「已加入」.*立即.*其他班.*最后一个班.*成绩/)
  check('How do I remove one section from my timetable?', 'catalog', /Added immediately.*Other sections.*last section/, 'en')
})

test('short follow-ups stay with the last user request and leave unrelated tasks alone', () => {
  const history = [{role:'user', content:'课表和学校选课结果不一致怎么办'}]
  check('那班号没变呢？', 'catalog', /同一班号/, 'zh', history)
  check('那班号换了呢？', 'catalog', /替换原班级/, 'zh', history)
  assert.equal(handoff('那班号没变呢？', term, 'zh', [{...history[0], role:'assistant'}]), null)
  assert.equal(handoff('那班号没变呢？', term, 'zh', [...history,{role:'user',content:'今天的成绩呢？'}]), null)
  assert.equal(handoff('班号没变，帮我换到周二的课', term, 'zh', history), null)
  for (const q of [
    '请帮我在学校系统换班', '如何在教务系统换班？', '帮我换到周二的班', '我怎么换班才能避开早八？',
    '学校退课了，我的绩点会受影响吗？', '如果退课会影响我毕业吗？', '我已经退课了',
    '学校正式退课怎么操作？', '如何在学校教务删除注册课程？', '怎么删除这门课还能保留成绩？',
    '怎么删除 MATH 1010 的考勤记录？', '学校的班车时间改了，怎么更新？', '学校食堂营业时间改了怎么办？',
    '已退出账号，GPAway 为什么还在显示？', '我退掉会员为什么 GPAway 还在？', 'How do I remove a section from my report?',
    '课表没更新怎么办？', '日历订阅的时间没更新怎么办？', '我的手机和网页上的课表不同步',
    'Change my Monday class to a different section', 'How do I change sections in the university portal?',
    'I already dropped MATH 1010', 'I still want to switch sections on my schedule.', 'How do I switch sections to avoid conflicts?'
  ]) assert.equal(handoff(q, term, 'zh'), null, q)
})

test('missing sections use account state and the actual Registered button in the matching term', async () => {
  const q = '我的 MATH 1010 为什么注册了日历却没课？'
  assert.equal(handoff(q, term, 'zh'), null)
  const state = {currentTerm:'0-秋季', enrollmentYear:2026, major:'finance', US:{records:{}},
    registrations:{'0-春季':['MATH 1010']}}
  const tools = {displayTerm:() => 'Spring 2027', getRawAccountState:async () => ({state})}
  for (const [lang, pattern] of [['zh', /待关联班级.*KeanWISE 课程.*同一学期.*「已注册」/],
    ['en', /no linked section.*KeanWISE Courses.*select Registered/], ['zh-Hant', /待關聯班級.*「已註冊」/]]) {
    const answer = await calendarAnswer(questionAboutCalendar(q), {}, '2026FAW', lang, tools)
    assert.deepEqual(answer.card, {type:'site_navigation',target:'catalog',term})
    assert.match(answer.reply, pattern)
  }
})
