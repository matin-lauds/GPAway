'use strict'

// Only factual questions about missing meetings use this fast path. Preserve the
// normal planner for requests to pick, replace or remove an actual section.
const {extract,termReference}=require('./matins-constraints')
const {normalize}=require('./matins-features')
const {courseStatus,ScheduleError}=require('./matins-schedule')
const {canonicalTerm,catalogTermLabel}=require('../../assets/term-planner-store')
const {optimization}=require('./matins-turn')

// A title alone is useful only for the extension's "course code needed"
// entries. Match a named class verbatim, never infer a code from its title.
function missingTitle(text){
  const title=text.match(/["“「《]([^"”」》]{2,120})["”」》]/)?.[1]||
    text.match(/\b(?:calendar|schedule|timetable) (?:is )?missing (?:my |the )?([a-z][a-z '&,:-]{2,100})[.?!]?$/i)?.[1]||
    text.match(/^(?:why (?:is|was) |how come )?(?:my |the )?([a-z][a-z '&,:-]{2,100}?) (?:is )?(?:missing|absent|not (?:on|in|showing))\b/i)?.[1]||
    text.match(/(?:找不到|看不到|没看到|沒看到|没显示|沒顯示|没有|沒有|不显示|不顯示)\s*([^，。？！?!]{2,80}?)(?:这门课|這門課|呢|啊)?[？。?!]?$/)?.[1]
  if(/日[历曆]|[课課]表|行事[历曆]|\b(?:calendar|timetable|schedule)\b/i.test(title))return
  return title?.trim().toLowerCase()
}

function questionAboutCalendar(question){
  const t=normalize(question)
  if(t.length>180||!/日历|课表|行事历|\b(?:calendar|timetable|schedule)\b/.test(t)||
     !/没课|不见|未显示|不显示|没显示|没出现|没看到|没找到|看不到|找不到|没有|空白|是空的|没时间|没有时间|消失|待关联|待定|不在|少了|\b(?:missing|absent|blank|empty|tba|not (?:there|on|in|showing)|disappeared|can['’]?t (?:see|find)|(?:doesn['’]?t|won['’]?t|isn['’]?t) (?:show|appear|on|in))\b/.test(t)||
     /打印|订阅|链接|加入一下|帮我加|帮我排|重新排|替我|调到|换班|删除|移除|不要查|别查|不用查|导出|成绩|避开|\b(?:print|subscri\w*|rearrange|reschedule|replace|enrol\w*|remove|grades?|do not|don['’]t)\b/.test(t))return null
  if(/先修|同修|前置|学分|绩点|有资格|(?:能否|能|可以|可否).{0,4}(?:选|修|报|上这门)|\b(?:credits?|prereq\w*|co-?req\w*|eligib\w*|qualify|gpa|(?:can|could|may) i (?:still )?(?:take|register|sign up))\b/.test(t))return null
  if(/优化|调班|换.{0,4}班|换课|调整|重排|加课|排课|退课|安排|(?:帮我|给我|请).{0,4}(?:排|加|换|挑|选)|(?:推荐|挑|选).{0,10}班|\b(?:optimi[sz]\w*|add|drop|move|switch|swap|change|(?:find|pick|choose|suggest).{0,30}sections?)\b/.test(t)||optimization(question))return null
  const text=String(question).normalize('NFKC').trim()
  const {literal,campus,session}=termReference(text)
  const {courses,term}=extract(text)
  const scope={term,flexible:!literal,campus,session}
  if(!courses?.length){
    const title=missingTitle(text)
    return title?{...scope,title}:null
  }
  if(courses.length!==1)return null
  const [subject,number,section]=courses[0].split(/[ *]/)
  const code=subject+' '+number
  if(!/^[A-Z]{2,10} \d{3,4}[A-Z]?$/.test(code))return null
  return {...scope,code,section}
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
    rows=courseStatus(state,code,term,query)
  }catch(e){
    if(e instanceof ScheduleError)
      return {reply:say(e.message,'Check your current semester in Settings and choose a term within your four academic years.')}
    return unavailable()
  }
  const selected=typeof browsingTerm==='string'&&browsingTerm.length<=12?canonicalTerm(browsingTerm):''
  const preferred=rows.find(r=>r.term===selected)||rows[0]
  if(!preferred){
    if(!code)return null
    const reply=term||query.campus||query.session?say('这学期的站内注册课程和日历中都没有找到 '+code+'。请核对学期和校区。',
      'I could not find '+code+' in Registered Courses or Calendar for that term. Check the term and campus.'):
      say('在当前账号的课表和注册课程里没有找到 '+code+'。请先核对课号和插件同步结果。',
        'I could not find '+code+' in this account’s timetable or registrations. Check the course code and the extension sync result.')
    let targetTerm=canonicalTerm(term)||(!term&&selected)
    if(!term&&query.session&&targetTerm.slice(4,6)!==query.session)targetTerm=''
    if(targetTerm&&query.campus)targetTerm=targetTerm.slice(0,6)+(query.campus==='W'?'W':'')
    return {reply,card:{type:'site_navigation',target:'registered',...(targetTerm?{term:targetTerm}:{})}}
  }
  const labels={
    history:say('已修课程有记录，但没有保存班级。可在 KeanWISE 的 Timeline 中用插件重新同步，按原班号补回课表。','This course is completed, but its section is missing. Sync from KeanWISE Timeline with the extension to recover the original section.'),
    unassigned:say('已注册，待关联班级。在「KeanWISE 课程」选择同一学期，核对班号后点对应行的「已注册」，或用插件同步该班级。','Registered with no linked section. In KeanWISE Courses, choose the same term and select Registered next to the correct section, or sync that section with the extension.'),
    choose:say('已注册，待关联班级。在日历里点「选择班级」，按 KeanWISE 里的班号选择。','Registered with no linked section. In Calendar, click “Select section” and match your KeanWISE section number.'),
    missingCode:say('这门课还缺课号。在日历里点「手动输入课号」，再选对应班级。','This class needs a course code. In Calendar, select Enter course code, then choose your section.'),
    time:say('班级已关联，上课时间待定。时间公布并同步后才会出现在时间格里。','Section linked, time TBA. It will appear in the grid once meeting times are available and synced.'),
    dates:say('上课日期待定，周课表里已有上课时间。','Dates are pending. Meeting times are in the weekly calendar.'),
    partial:say('班级已关联，部分日期或时间待定。请在日历上方核对提示。','Section linked, with some dates or times still pending. Check the note above the calendar.'),
    scheduled:say('已有上课时间，在该学期的日历里可以查看。','Meeting times are on file. Open this term in Calendar to see them.')
  }
  const reply=rows.map(r=>{
    const session={S1:'一',S2:'二'}[r.term.slice(4,6)]||''
    const name=en?catalogTermLabel(r.term):tools.displayTerm(r.key,state.enrollmentYear,lang)+session+(r.term.endsWith('W')?say('（温州）',''):'')
    const current=r.section?code.replace(' ','*')+'*'+r.section:code
    if(r.status==='different'){
      const requested=code.replace(' ','*')+'*'+query.section
      return name+' · '+say('日历里没有 '+requested+'，当前登记的是 '+current+'。','Your calendar lists '+current+' instead of '+requested+'.')
    }
    return [name,current,labels[r.status]].filter(Boolean).join(' · ')
  }).join('\n\n')
  const target=preferred.status==='unassigned'?'catalog':'calendar'
  const card={type:'site_navigation',target}
  if(canonicalTerm(preferred.term))card.term=canonicalTerm(preferred.term)
  return {reply,card}
}

module.exports={questionAboutCalendar,calendarAnswer}
