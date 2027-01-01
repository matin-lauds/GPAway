'use strict'

// Read the same authenticated planner output used by the review card. Do not
// let a language model infer a roster, available seats or a credit total.
const {optimization:matches}=require('./matins-turn')
const {reconcile}=require('./matins-constraints')
const {scheduleProblem}=require('./matins-facts')
const {catalogTermLabel,courseReference}=require('../../assets/term-planner-store')

function duration(minutes,en){
  const h=Math.floor(minutes/60),m=minutes%60
  const hours=h+(en?(h===1?' hour':' hours'):' 小时')
  const mins=m+(en?' min':' 分钟')
  return !h?mins:!m?hours:hours+' '+mins
}
function clock(minutes){
  return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0')
}
function changes(choices,en){
  const names=en?['Sun','Mon','Tue','Wed','Thu','Fri','Sat']:['周日','周一','周二','周三','周四','周五','周六']
  return choices.map(c=>{
    const old=courseReference(c.previous?.name)?.sectionNumber
    const next=courseReference(c.name)?.sectionNumber
    const times=c.meetings.map(m=>m.days.map(d=>names[d]).join('/')+' '+m.time)
    const change=next?(old?old+' → ':'')+'**'+next+'**':en?'New section':'新班级'
    return '- **'+c.code+'** · '+change+' · '+times.join(en?', ':'，')
  }).join('\n')
}
function describe(result,lang){
  const en=lang==='en'
  const {termCode,totalCredits,choices,optimization:{before,after,limited,earliest},prefs}=result
  const season={SP:'春季',FA:'秋季',SU:'夏季',S1:'夏季一',S2:'夏季二',WI:'冬季'}[termCode.slice(4,6)]
  const term=en?catalogTermLabel(termCode):termCode.slice(0,4)+' 年'+season+(termCode.endsWith('W')?'（温州）':'')
  const mixed=result.roster?.some(([, ,code])=>code&&code!==termCode)
  const credits=totalCredits+(en?(totalCredits===1?' credit':' credits'):' 学分')+
    (mixed?(en?' for the full term':'（全学期合计）'):'')
  const count=choices.length
  const start=prefs.start?clock(prefs.start):''
  let lead
  if(!count){
    lead=en?'I’d keep your '+term+' schedule. I found no better section combination for your **'+credits+'**.':
      term+'的课表建议保留。按你的要求，我没找到更合适的换班方案，仍是 **'+credits+'**。'
  }else{
    const assignment=choices.some(c=>!c.previous)
    lead=en?'For '+term+', I’d '+(assignment?'choose the sections below':'switch '+(count===1?'one section':count+' sections'))+
      '. You’d keep the same courses and **'+credits+'**.':
      term+'建议'+(assignment?'按下方班级排课':'换 '+count+' 个班')+'，课程不变，仍是 **'+credits+'**。'
  }
  const a=duration(before,en),b=duration(after,en)
  let gap
  if(before==null||before===after){
    gap=after?(en?'Weekly gaps total '+b+'.':'每周课间空档共 '+b+'。'):(en?'There are no gaps between classes.':'同一天的课之间没有空档。')
  }else if(!after){
    gap=en?'That removes all '+a+' of weekly gaps.':'每周能少等 '+a+'，同一天的课之间没有空档。'
  }else{
    gap=en?'Weekly gaps would '+(after<before?'drop':'increase')+' from '+a+' to '+b+'.':
      '每周课间空档会从 '+a+(after<before?'缩短到 ':'增加到 ')+b+'。'
  }
  const lines=[lead]
  if(count){
    lines.push(changes(choices,en))
    const kept=result.preserved.map(courseReference).filter(Boolean).map(c=>[c.courseCode,c.sectionNumber].join(' ').trim())
    if(kept.length)lines.push(en?'Keep '+new Intl.ListFormat('en').format(kept)+'.':kept.join('、')+' 保留原班。')
  }
  const cutoff=!start?'':earliest===prefs.start?
    (en?'No class starts before **'+start+'**. ':'所有课都在 **'+start+'** 或之后开始。'):
    (en?'With a **'+start+'** cutoff, your first class would start at '+clock(earliest)+'. ':
      '按 **'+start+'** 前不上课来排，最早一节 '+clock(earliest)+' 开始。')
  lines.push(cutoff+gap)
  if(limited)lines.push(en?'There were too many combinations to check every one.':'可选组合较多，这次只比较了其中一部分。')
  if(count)lines.push(en?'Confirm below to update your GPAway courses and calendar.':'在下方核对并确认后，GPAway 注册课程和日历会一起更新。')
  return lines.join('\n\n')
}

function failure(result,lang,input){
  const message=result?.error||''
  const credits=[...message.matchAll(/([A-Z]{2,10} \d{3,4}[A-Z]?) 没有合适班级（学分与登记不一致）。/g)].map(m=>m[1])
  if(credits.length)return lang==='en'?'No alternative for '+credits.join(', ')+' keeps your registered credits. Your schedule is unchanged.':
    credits.join('、')+' 的其他班级学分与登记不一致，已保留原课表。'
  const specific=scheduleProblem(result,lang)
  if(specific&&input.notBefore&&message.includes('不符合时间要求')){
    return specific+(lang==='en'?'\n\nI used '+input.notBefore+' as the earliest start.':'\n\n本次按 '+input.notBefore+' 前不上课来排。')
  }
  if(specific)return specific
  if(lang!=='en')return (message||'暂时无法核对课表，请稍后再试。')+'原课表已保留。'
  if(/没有已登记课程/.test(message))return 'I found no registered courses for that term and campus in GPAway.'
  if(/暑期班的年份/.test(message))return 'Which year and campus should I use for that summer session?'
  if(/每次最多排/.test(message))return 'I can compare up to eight courses at a time. Choose a few courses to switch first.'
  if(/已过的学期/.test(message))return 'That semester has ended. I can compare sections for the current or an upcoming term.'
  if(/四年|入学年份|学期设置/.test(message))return 'Check your enrollment year and current semester in GPAway Settings. I couldn’t match that term to your record.'
  if(/目录/.test(message))return 'The KeanWISE catalog is incomplete or unavailable. Try again later. Your schedule is unchanged.'
  if(/Advisor/.test(message))return 'The registered load exceeds your credit limit. Check your Advisor approval before switching sections.'
  if(/学分/.test(message))return 'I couldn’t verify the registered credits for every course. Your schedule is unchanged.'
  if(/先修|同修/.test(message)){
    const sections=[...message.matchAll(/([A-Z]{2,10} \d{3,4}[A-Z]? [A-Z0-9-]+) (?:缺少先修|须先修|需同修|先修或同修)/g)].map(m=>m[1])
    return 'I couldn’t verify eligibility'+(sections.length?' for '+sections.join(', '):' for a replacement')+'. Check the section requirements in KeanWISE. Your schedule is unchanged.'
  }
  if(/已有成绩|其他学期|日历不一致/.test(message))return 'Some registrations conflict with your records or calendar. Check Registered Courses before switching sections.'
  return 'I couldn’t verify a new schedule. Your GPAway calendar is unchanged.'
}

async function answer({question,history=[],browsingTerm,lang,auth,emitStep,executeTool}){
  if(!matches(question))return null
  const input=reconcile({mode:'plan'},question,history,browsingTerm)
  if(!input.optimize)return null
  const {result,card,sources}=await executeTool('plan_keanwise_schedule',{mode:'plan'},
    {question,history,browsingTerm,lang,auth,emitStep})
  const reply=result?.optimization?describe(result,lang):failure(result,lang,input)
  return {reply:lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(reply):reply,
    ...(card&&result?.optimization?{card}:{}),sources:sources||[]}
}
module.exports={matches,answer}
