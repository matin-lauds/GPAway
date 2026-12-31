'use strict'

// Only factual questions about missing meetings use this fast path. Preserve the
// normal planner for requests to pick, replace or remove an actual section.
const {extract}=require('./matins-constraints')
const {normalize}=require('./matins-features')
const {courseStatus,ScheduleError}=require('./matins-schedule')
const {canonicalTerm}=require('../../assets/term-planner-store')

function questionAboutCalendar(question){
  const t=normalize(question)
  if(t.length>180||!/日历|课表|行事历|\b(?:calendar|timetable|schedule)\b/.test(t)||
     !/没课|不见|未显示|不显示|没显示|没出现|没看到|没找到|看不到|找不到|没有|空白|是空的|没时间|没有时间|消失|待关联|待定|不在|少了|\b(?:missing|absent|blank|empty|tba|not (?:there|on|in|showing)|disappeared|can['’]?t (?:see|find)|(?:doesn['’]?t|won['’]?t|isn['’]?t) (?:show|appear|on|in))\b/.test(t)||
     /打印|订阅|链接|加入一下|帮我加|帮我排|重新排|替我|调到|换班|删除|移除|不要查|别查|不用查|导出|成绩|避开|\b(?:print|subscri\w*|rearrange|reschedule|replace|enrol\w*|remove|grades?|do not|don['’]t)\b/.test(t))return null
  const {courses,term}=extract(question)
  if(courses?.length!==1)return null
  const code=courses[0].replace(/^([A-Z]+)\*(\d{3,4}[A-Z]?)\*.+$/,'$1 $2')
  if(!/^[A-Z]{2,10} \d{3,4}[A-Z]?$/.test(code))return null
  return {code,term}
}

async function calendarAnswer(query,auth,browsingTerm,lang,tools=require('./ai-tools')){
  const {code,term}=query
  const en=lang==='en'
  const say=(zh,english)=>en?english:lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(zh):zh
  const unavailable=()=>({reply:say('暂时无法核对这个账号的课表。等云端同步完成后再试，不用重复加课。',
    'I cannot verify this timetable yet. Wait for cloud sync to finish and try again before adding anything.')})
  let state,rows
  try{
    state=(await tools.getRawAccountState(auth)).state
    if(!state)return unavailable()
    rows=courseStatus(state,code,term)
  }catch(e){
    if(e instanceof ScheduleError)
      return {reply:say(e.message,'Check your current semester in Settings and choose a term within your four academic years.')}
    return unavailable()
  }
  const selected=typeof browsingTerm==='string'&&browsingTerm.length<=12?canonicalTerm(browsingTerm):''
  const preferred=rows.find(r=>r.term===selected)||rows[0]
  if(!preferred){
    const reply=term?say('这学期的站内注册课程和日历中都没有找到 '+code+'。请核对学期和插件同步结果。',
      'I could not find '+code+' in Registered Courses or Calendar for that term. Check the term and the extension sync result.'):
      say('在当前账号的课表和注册课程里没有找到 '+code+'。请先核对课号和插件同步结果。',
        'I could not find '+code+' in this account’s timetable or registrations. Check the course code and the extension sync result.')
    return {reply,card:{type:'site_navigation',target:'registered',...(!term&&selected?{term:selected}:{})}}
  }
  const labels={
    unassigned:say('已注册，待关联班级。在「KeanWISE 课程」选择同一学期，核对班号后点对应行的「已注册」，或用插件同步该班级。','Registered with no linked section. In KeanWISE Courses, choose the same term and select Registered next to the correct section, or sync that section with the extension.'),
    time:say('班级已关联，上课时间待定。时间公布并同步后才会出现在时间格里。','Section linked, time TBA. It will appear in the grid once meeting times are available and synced.'),
    partial:say('班级已关联，部分日期或时间待定。请在日历上方核对提示。','Section linked, with some dates or times still pending. Check the note above the calendar.'),
    scheduled:say('已有上课时间。请在日历切到这个学期，等待同步完成。','Meeting times are on file. Select this term in Calendar and let sync finish.')
  }
  const reply=code+'\n\n'+rows.map(r=>tools.displayTerm(r.key,state.enrollmentYear,lang)+' · '+labels[r.status]).join('\n\n')
  const target=preferred.status==='unassigned'?'catalog':'calendar'
  const card={type:'site_navigation',target}
  if(canonicalTerm(preferred.term))card.term=canonicalTerm(preferred.term)
  return {reply,card}
}

module.exports={questionAboutCalendar,calendarAnswer}
