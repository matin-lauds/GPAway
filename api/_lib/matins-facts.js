'use strict'
const {creatorReply}=require('./site-attribution')
const gradeContext=require('./matins-grade-context')

// A short record lookup is answered from the authenticated academic snapshot.
// Keep unrelated fields (future plans, graduation deficits) out of a grade reply.
function lookupKind(question,history=[]) {
  const raw=question.normalize('NFKC').toLowerCase()
  const q=raw.replace(/[。,.!?、？\s’']/g,'')
  const key=q.match(/^(?:只|就|[说說]一?下|[讲講]一?下|[报報]一?下|那|那么|那麼|麻烦|麻煩|请|請|能不能|能否|可以|帮我|幫我|替我|给我|給我|想|我想|再|查一下|帮忙|查查|查下|查询|查詢|查看|查|调出|列出|看看|看下|看一下|看|显示|顯示|告诉我|告訴我|一下|目前|当前|当前账号|我的|本人|我|自己的|累计|累計|目前的|现在的|现在|所有|全部|本人的|我自己|这边的){0,8}(成绩单?|成績單?|分数|分數|绩点|績點|gpa)(?:是|有|现在|目前|情况|情況|记录|紀錄|多少|怎么样|了|吧|一下|呢|吗|嗎|出来){0,5}$/u)?.[1] ||
    q.match(/^(?:(?:please|can|could|would|you|i|show|me|see|check|tell|what|about|just|the|is|are|whats|list|give|find|pullup|lookat|lookupr?|all|of|my|current|overall|cumulative)){1,10}(gpa|grades?|scores?|marks?|transcript)(?:please)?$/)?.[1]
  if(!key)return gradeContext.lookup(q,history,lookupKind,raw)
  return /绩点|績點|gpa/.test(key)?'gpa':'grades'
}
function gradeReply(profile,kind,lang) {
  const en=lang==='en',tw=lang==='zh-Hant'
  if(!Array.isArray(profile?.courses))return en?'I couldn’t verify your grades.':tw?'目前無法核對你的成績。':'目前无法核对你的成绩。'
  if(kind.mode||kind.course)return gradeContext.answer(profile,kind,lang,gradeReply)
  const gpas=[[en?'US': '美方',profile.usSummary],[en?'Chinese':'中方',profile.cnSummary]]
    .filter(([,s])=>s&&Number.isFinite(s.gpa)).map(([label,s])=>label+' GPA **'+s.gpa.toFixed(2)+'**')
  if(kind==='gpa')return gpas.length?gpas.join(en?' · ':'，')+(en?'.':'。')
    :en?'No grades count toward your GPA yet.':tw?'目前還沒有計入 GPA 的成績。':'目前还没有计入 GPA 的成绩。'
  const rows=profile.courses.filter(c=>c.status==='已修' && c.grade!=null && c.grade!=='')
  if(!rows.length)return en?'No grades are recorded yet. Paste course codes and grades to preview an import.':
    tw?'目前還沒有已錄入的成績。可以貼上課號和成績，先預覽再匯入。':'目前还没有已录入的成绩。可以粘贴课号和成绩，先预览再导入。'
  const safe=s=>String(s||'').replace(/[^\p{L}\d .+-]/gu,'').slice(0,42)
  const list=rows.map(c=>[safe(c.code),'**'+String(c.grade)+'**',safe(c.term)].filter(Boolean).join(' · '))
  return list.length===1?list[0]:list.map(line=>'- '+line).join('\n')
}

// A request for the current plan's credit load is a read-only calculation.
// Graduation, transfers and GPA weight use different credit rules.
function creditQuestion(question){
  let t=question.normalize('NFKC').toLowerCase().trim()
  if(t.length>110||!/学分|學分|\bcredits?\b/.test(t))return false
  if(/[计計][划劃畫]|\b(?:study|academic|degree|course) plan\b/.test(t))return false
  // Normalize only the intent. The planner uses the original question and
  // resolves the actual semester, including a campus or KeanWISE term code.
  const named=t.match(/\b(?:fall|autumn|winter|spring|summer)\s*20\d\d\b|20\d\d\s*(?:年\s*)?(?:[春夏秋冬](?:季)?(?:[学學]期)?|fall|autumn|winter|spring|summer)|[春夏秋冬](?:季)?(?:[学學]期)?\s*20\d\d|20\d\d(?:sp|su|fa|wi)w?\b/g)
  if(named){
    if(named.length!==1||!require('./matins-constraints').extract(t).term)return false
    const rest=t.replace(named[0],'')
    if(/(?:本|[这這上下]一?[个個]?)[学學]期|\b(?:last|previous|this|current|next) (?:semester|term)\b/.test(rest))return false
    t=t.replace(named[0],/[学學]分/.test(t)?'本学期':'this term')
  }
  if(/\b(?!term |semester |year |fall |spring |summer |winter )[a-z]{2,8}[ *-]*\d{3,4}|这门|這門|每门|每門|每堂|一[门門]|[个個]人[总總]学分|年[级級]|[计計]算|多少钱|[几幾]分[钱錢]/i.test(t))return false
  if(/哪[门門]|[多幾几两兩][门門]|課程|课程|[每那这這]堂|[门門][课課]|[课課][号號]|[开開][课課]|[选選]修[课課]|[总總]共[还還]差|[绩績][点點]|尚欠|转[换換]|[抵减減]免|[计計][费費]|多少钱|[价價]格|[换換][算课課]|\b(?:courses?|class(?:es)?|how much|on this|payment|elective|paid|fee|gap|missing|needed|left to|remaining to|would|should|minimum|required|recommend)\b/.test(t))return false
  if(/毕业|畢業|[还還]差|[奖獎][学學]金|[转轉][入學学]|重修|[计計]入|[绩績]点|成[绩績]|[规規][划劃]|四年|申[请請]|[学學]位|收[费費]|[学學][费費]|[专專][业業]|辅修|輔修|排[课課]|加[课課]|校[方规規]|教[务務]|正式|上[学學]期|去年|[春夏秋冬]季|\b(?:gpa|grade|graduat\w*|transfer|tuition|degree|cost|plan my|add|switch|school|official|retake|scholarship|last|previous|spring|summer|fall|winter)\b/.test(t))return false
  return /(?:[学學]期|[课課]表|站[内內]|[选選][了的]|登[记記]|[学學]分上限|超[出過过]?上限|gpaway).{0,18}(?:几|幾|多少|最多|上限|[还還]能|超|[满滿]|批准|[余餘]量)|(?:最多|至多|[还還]能).{0,6}(?:修|[选選加])?.{0,4}[学學]分|[学學]分(?:超[了過过]?|上限|[满滿]了)|\b(?:credit (?:cap|limit|load)|(?:how many|maximum|max|total) credits?.{0,45}(?:this term|next term|semester|can i (?:take|still take)|registered|signed up|enrolled|on my (?:schedule|plan)))\b/.test(t)
}
// A policy question can be answered without reading grades. Leave personal
// totals, scenario calculations and other course requests to their tools.
function eslCreditRule(question,lang){
  const q=question.normalize('NFKC').trim().toLowerCase().replace(/\besl[ *-]*\d{4}\b/g,'esl')
  if(q.length>120||!/\besl\b/.test(q)||!/[学學]分|[绩績][点點]|上限|\b(?:credits?|limit|cap|gpa)\b/.test(q))return
  if(!/算|[计計]入|占|佔|包括|包含|影[响響]|\b(?:count\w*|includ\w*|affect\w*|apply|towards?)\b/.test(q))return
  if(/\d|多少|[几幾]|剩|[还還]能|再[修選选加]|[加换換排][课課]|重修|[学學][费費]|翻[译譯]|申[请請]|要求|先修|[奖獎][学學]金/.test(q)||
     /\b(?:how (?:many|much)|left|remaining|add|another|take|retake|admission|scholarship|requirements?|tuition|translate|plan|schedule|transcript|transfer|calculate)\b/.test(q))return
  return lang==='en'?'ESL courses count toward your registration credit limit. They don’t contribute to degree credits or GPA.':
    lang==='zh-Hant'?'ESL 計入學期註冊學分，也算在學分上限內，但不計入畢業總學分或 GPA。':
    'ESL 计入学期注册学分，也算在学分上限内，但不计入毕业总学分或 GPA。'
}

function eslLoadNote(breakdown,L){
  const n=breakdown?.eslCredits
  return n?L(`其中 ESL 的 ${n} 学分占用注册额度，不计入毕业学分或 GPA。`,
    ` The ${n} ESL credit${n===1?' counts':'s count'} toward the limit but not toward degree credits or GPA.`):''
}

function creditReply(result,lang){
  const en=lang==='en',tw=lang==='zh-Hant'
  if(!result?.workload)return en?'I couldn’t check the credit load. Verify your term in Settings and try again.':
    tw?'暫時無法核對學分，請先在設定中確認學期，再試一次。':'暂时无法核对学分，请先在设置中确认学期，再试一次。'
  if(result.calendarScope){
    const {calendarScope:{label,sectionCount},...full}=result
    const context=en?label+' shows '+sectionCount+(sectionCount===1?' section':' sections')+'. Credits include all campuses and sessions for the term.':
      tw?label+' 日曆顯示 '+sectionCount+' 個班，學分按全學期各校區合計。':label+' 日历显示 '+sectionCount+' 个班，学分按全学期各校区合计。'
    return creditReply(full,lang)+'\n\n'+context
  }
  const {credits,cap,needsApproval,markedApproved,pending}=result.workload
  const L=(zh,english)=>en?english:tw?require('../../assets/i18n-zh-hant').toTraditional(zh):zh
  if(pending?.length){
    const codes=pending.join(en?', ':'、')
    if(en)return result.term+' · '+credits+' confirmed credits in GPAway. The regular limit is '+cap+'. Check the credits for '+codes+' before calculating the remaining allowance.'+
      (needsApproval?' An overload requires Advisor approval.':'')
    return result.term+(tw?'，GPAway 已確認 ':'，GPAway 已确认 ')+credits+(tw?' 學分，常規上限為 ':' 学分，常规上限为 ')+cap+
      (tw?' 學分。請先核對 ':' 学分。请先核对 ')+codes+(tw?' 的學分，再計算可選餘量。':' 的学分，再计算可选余量。')+(needsApproval?'超出上限需要 Advisor 批准。':'')
  }
  const remaining=Number((cap-credits).toFixed(2))
  const note=eslLoadNote(result.creditBreakdown,L)
  if(result.creditBreakdown?.plannedCredits){
    const {registeredCredits:current,plannedCredits:planned}=result.creditBreakdown
    const summary=L(`${result.term}已登记 ${current} 学分，另有计划中的 ${planned} 学分。全部选上共 ${credits} 学分，常规上限 ${cap} 学分。`,
      `${result.term} · ${current} registered credits plus ${planned} planned credits would total ${credits} credits. The regular limit is ${cap}.`)
    const room=Number((cap-current).toFixed(2))
    const allowance=room>0?L(`按已登记课程计算还剩 ${room} 学分。`,` You have room for ${room} more credit${room===1?'':'s'} before adding planned courses.`):''
    return summary+allowance+(needsApproval?L('全部选上需要 Advisor 批准。',' Taking all of them requires advisor approval.'):
      markedApproved?L('你已在 GPAway 标记已获批准。',' You marked this load as approved in GPAway.'):'')+note
  }
  if(en){
    const base=result.term+' · '+credits+' credits in GPAway. The regular limit is '+cap+'. '
    return base+(needsApproval?'An overload requires Advisor approval.':markedApproved?'You marked this load as approved in GPAway.':
      remaining===0?'You’ve reached that limit.':'You have room for '+remaining+' more '+(remaining===1?'credit.':'credits.'))+note
  }
  const base=result.term+'，GPAway '+(tw?'已登記 ':'已登记 ')+credits+(tw?' 學分，常規上限為 ':' 学分，常规上限为 ')+cap+(tw?' 學分。':' 学分。')
  if(needsApproval)return base+'超出上限需要 Advisor 批准。'+note
  if(markedApproved)return base+(tw?'你已在 GPAway 標記已獲批准。':'你已在 GPAway 标记已获批准。')+note
  return base+(remaining===0?(tw?'已達上限。':'已达上限。'):(tw?'還可選 ':'还可选 ')+remaining+(tw?' 學分。':' 学分。'))+note
}

function missingScenario(question,args){
  if(args?.targetGpa!=null||Array.isArray(args?.scenarios)&&args.scenarios.length)return false
  const q=question.normalize('NFKC')
  return /(?:gpa|[绩績][点點])/i.test(q) &&
    /如果|假[设設如]|要是|再[拿修得上加]|[预預][计計测測]|[试試]算|模[擬拟]|[目达達][标標到]|\b(?:if|assuming|suppose|project(?:ed|ion)?|target|predict|simulate|what would)\b/i.test(q)
}

function singleProjection(question,history=[]){
  const q=question.normalize('NFKC').trim().replace(/\s+/g,' ').replace(/[−–－]/g,'-')
  const replacement=gradeContext.projectionChange(q)
  if(replacement){
    const before=gradeContext.previous(history,singleProjection)
    if(before&&!(before.retake&&replacement.credits))return {...before,...replacement}
    return
  }
  if(!/\bgpa\b|[绩績][点點]/i.test(q)||q.length>125||/不用|不要|[别別][再預预]|\b(?:do not|don't|stop)\b/i.test(q))return
  if(/(?:[学學]期的?|semester|term)\s*(?:gpa|[绩績][点點])/i.test(q))return
  const cn=/中方|\b(?:chinese|china)(?:[- ]side)? (?:cumulative )?gpa\b/i.test(q)
  if(cn&&/美方|\bu\.?s\.?\b/i.test(q))return
  const codes=[...q.matchAll(/\b([a-z]{2,8})[ *-]*(\d{3,4}[a-z]?)\b/gi)]
    .filter(m=>!/^(?:fall|spring|summer|winter|year)$/i.test(m[1]))
  if(codes.length>1)return
  const code=codes.length?(codes[0][1]+' '+codes[0][2]).toUpperCase():null
  if(gradeContext.retake.test(q)){
    if(!code||/或|[对對]比|[目达達][標标到]|如果不|不重修|\b(?:or|target|compare|not|without)\b/i.test(q))return
    const grades=[...q.replace(codes[0][0],' ').replace(/\b(?:[iI]|a)\s+(?=[a-zA-Z0-9])/g,' ')
      .matchAll(/(?<![a-z0-9])([A-DF][+-]?|NP|[PWI])(?![a-z0-9+-])/gi)]
    if(grades.length!==1||!/(?:假[设設如]|如果|要是|[预預][测測]|[拿得考]到?|[试試]算|重修[后後]|\b(?:if|suppose|what would|project|earn|got|get)\b)/i.test(q))return
    return {retake:true,code,grade:grades[0][1].toUpperCase(),system:cn?'China':'US'}
  }
  if(!/如果|假[设設如]|要是|再[拿修得上加]|接下|下[一学學]|[预預][计計测測]|\b(?:if|next|another|assuming|suppose|projected)\b/i.test(q)||
    !cn&&/\b(?:china|chinese)\b/i.test(q)||
    /重[考修]|替[换換]|[目达達]标|目標|[达達]到|及格|毕业|畢業|中[国國]|转[专學学]|[两兩二三四五六七八九十2-9][门門堂科]|[1-9]\d+[门門]|[几幾多][门門]|[或和跟与與及]\s*(?:[A-DF](?![a-z0-9])|都)|[一二两兩三四五六七八九十]{2,}[学學]分|每[门門]|平均[分绩績]|目前[是有]|\d\.\d|\b(?:target|retak\w*|repeat\w*|replace|each|two|several|total|three|multiple|difference|reaching|earn a minimum)\b/i.test(q))return
  const credits=[...q.matchAll(/(?<![\d.])([1-9]|一|二|[两兩]|三|四|五|六|七|八|九)\s*(?:[学學]分|[- ]?credits?\b)/gi)]
  const grades=[...q.matchAll(/(?:[拿得获考獲]到?|是|[学學]分的?|[修加]了?|\b(?:get|got|earned?|score|receive|with)\s+(?:(?:a|an)\s+)?)\s*[个個]?\s*([A-DF][+-]?)(?![a-z0-9+-])/gi)]
  if(credits.length!==1||grades.length!==1)return
  const grade=grades[0][1].toUpperCase()
  // Allow articles such as “in a 3-credit class”, never select the first of two grades.
  const other=q.replace(grades[0][0],' ').replace(/\ba\s+(?=[a-z]{2,}|\d)/g,' ')
  if(/(?<![a-z])[a-df][+-]?(?![a-z0-9+-])/i.test(other))return
  return {grade,credits:gradeContext.creditCount(credits[0][1]),...(code?{code}:{}),...(cn?{system:'China'}:{})}
}
function incompleteGpa(result,lang){
  const grade=/^[A-FPWNI][+-]?$|^(?:100|\d{1,2})(?:\.\d{1,2})?$/.test(result.grade||'')?result.grade:''
  const say=(zh,tw,en)=>lang==='en'?en:lang==='zh-Hant'?tw:zh
  if(result.reason==='invalid_rules')return say('无法读取当前绩点规则。请在设置的「绩点规则」中核对并保存后再试。','無法讀取目前的績點規則。請在設定的「績點規則」中核對並儲存後再試。','I couldn’t read your grade scale. Review and save it in Settings, then try again.')
  if(result.reason==='retake')return say('无法确认唯一的待出分重修记录。请核对已登记的重修课号、所属体系和预期成绩，不能把重修当作新增课程计算。','無法確認唯一的待出分重修紀錄。請核對已登記的重修課號、所屬體系和預期成績，不能把重修當作新增課程計算。','I couldn’t verify a single pending retake. Check its registered course code, grading system and expected grade. Retakes cannot be added as new courses.')
  if(result.reason==='ungraded')return say('这个成绩不计入 GPA，不能作为新增计分课程试算。','這個成績不計入 GPA，不能作為新增計分課程試算。','This grade does not count toward GPA. Choose a graded course for the projection.')
  if(result.reason==='missing_grade'&&grade)return say(
    '当前绩点规则里没有 '+grade+' 的换算值。请先在设置的「绩点规则」中核对，再试算。',
    '目前的績點規則裡沒有 '+grade+' 的換算值。請先在設定的「績點規則」中核對，再試算。',
    'Your current grade scale has no point value for '+grade+'. Check Grade Scale in Settings before trying again.')
  if(result.reason==='missing_grade')return say('有成绩在当前绩点规则里找不到对应分值。请先在设置的「绩点规则」中核对，再试算。','有成績在目前的績點規則裡找不到對應分值。請先在設定的「績點規則」中核對，再試算。','Some of your grades have no point value under the current grade scale. Check Grade Scale in Settings before trying again.')
  return say('试算还需要每门课的学分和预期成绩。可以这样问“再修一门 3 学分的课，拿 A 后我的 GPA 会是多少？”',
    '試算還需要每門課的學分和預期成績。可以這樣問「再修一門 3 學分的課，拿 A 後我的 GPA 會是多少？」',
    'Please include the credits and expected grade for each course. For example, “What would my GPA be if I got an A in a 3-credit course?”')
}
function projectionReply(result,spec,lang){
  const projected=spec.retake?result.projectedGpa:result.comparisons?.[0]?.projectedGpa
  if(!Number.isFinite(projected))return incompleteGpa(result,lang)
  const value='**'+projected.toFixed(2)+'**'
  const cn=spec.system==='China'
  const side=lang==='en'?(cn?'Chinese':'US'):(cn?'中方':'美方')
  if(spec.retake){
    if(lang==='en')return 'If your retake of '+spec.code+' earns '+spec.grade+', your projected cumulative '+side+' GPA is '+value+'. The retake replaces the earlier grade.'
    if(lang==='zh-Hant')return '若 '+spec.code+' 重修取得 '+spec.grade+'，替換原成績後，'+side+'累計 GPA 預計為 '+value+'。'
    return '若 '+spec.code+' 重修取得 '+spec.grade+'，替换原成绩后，'+side+'累计 GPA 预计为 '+value+'。'
  }
  if(lang==='en')return 'Adding '+spec.credits+(spec.credits===1?' credit':' credits')+' with a grade of '+spec.grade+' would give you a '+side+' GPA of '+value+'.'
  if(lang==='zh-Hant')return '新增一門 '+spec.credits+' 學分的課並取得 '+spec.grade+'，'+side+'累計 GPA 預計為 '+value+'。'
  return '新增一门 '+spec.credits+' 学分的课并取得 '+spec.grade+'，'+side+'累计 GPA 预计为 '+value+'。'
}

// Return only the course codes and reasons the planner verified. A failed
// search is never an invitation to silently try a less restrictive timetable.
const reasons={
  '无余位或余位未知':['沒有餘位或餘位未知','no confirmed seats'],
  '学分可选，请在 KeanWISE 课程页确认本次学分':['學分可選，請在 KeanWISE 課程頁確認本次學分','variable credits, please choose the credits in KeanWISE Courses'],
  '荣誉班需明确指定班号':['榮譽班需明確指定班號','honors sections need a section number'],
  '任课教师待定':['授課教師待定','instructor unconfirmed'],
  '原任课教师待定':['原授課教師待定','original instructor unconfirmed'],
  '与原任课教师不一致':['與原授課教師不同','different instructor from your original section'],
  '不是指定的教师':['不是指定的教師','not the requested instructor'],
  '已排除的教师':['已排除的教師','excluded instructor'],
  '上课时间待定':['上課時間待定','time unconfirmed'],
  '上课日期待核实':['上課日期待核實','meeting dates unconfirmed'],
  '不符合时间要求':['不符合時間要求','outside your available times'],
  '与已有班级冲突':['與已有班級衝突','overlaps an existing class'],
  '未找到匹配的班级':['未找到符合條件的班級','no matching section']
}
function scheduleProblem(result,lang){
  if(!result?.error)return ''
  const en=lang==='en',tw=lang==='zh-Hant'
  const anchor=String(result.error).match(/^([A-Z]{2,10} \d{3,4}[A-Z]?) 的上课时间不完整，无法核对冲突。$/)?.[1]
  if(anchor)return en?
    'I need the meeting times for '+anchor+' to check for conflicts. Please check its section in your calendar. Your schedule is unchanged.':
    anchor+(tw?' 的上課時間不完整，無法核對衝突。請先在日曆確認班級，原課表已保留。':' 的上课时间不完整，无法核对冲突。请先在日历确认班级，原课表已保留。')
  if(result.error==='无法唯一匹配原班，请提供课程编号。')return en?
    'I couldn’t identify one current section by that name. Please give me the course code. Your calendar is unchanged.':
    tw?'無法依課名確認唯一的原班，請提供課程編號。原課表已保留。':
    '无法根据课名确认唯一的原班，请提供课程编号。原课表已保留。'
  if(result.error==='请核对可上课的日期和时间范围。')return en?
    'Please check your available days and times. Your calendar is unchanged.':
    tw?'請核對可上課的日期和時間範圍。原課表已保留。':'请核对可上课的日期和时间范围。原课表已保留。'
  if(result.error==='这些班级在给定条件下互相冲突。请调整时段或课程。')return en?
    'With these preferences, the available sections overlap. Your schedule is unchanged. Which time or instructor preference can I relax?':
    tw?'目前符合條件的班級互相衝突，原課表已保留。你願意放寬哪個時段或教師偏好？':
    '目前符合条件的班级互相冲突，原课表已保留。你愿意放宽哪个时段或教师偏好？'
  const details=String(result.error).matchAll(/([A-Z]{2,10} \d{3,4}[A-Z]?) 没有合适班级（([^）]{1,148})）。/g)
  const lines=[]
  for(const [,code,why] of details){
    const issues=why.split('、').map(k=>{
      if(Object.hasOwn(reasons,k))return en?reasons[k][1]:tw?reasons[k][0]:k
      const extra=k.match(/^另有上课日：([日一二三四五六]{1,6})$/)?.[1]
      if(!extra)return ''
      const days=[...extra].map(d=>en?['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']['日一二三四五六'.indexOf(d)]:(tw?'週':'周')+d)
      return en?'also meets on '+days.join(' and '):(tw?'還要在':'还要在')+days.join('、')+(tw?'上課':'上课')
    }).filter(Boolean)
    if(!issues.length)continue
    lines.push('**'+code+'** · '+issues.join(en?', ':'、'))
  }
  if(!lines.length)return ''
  const start=en?'No sections match all your preferences. Your calendar is unchanged.':
    tw?'沒有同時符合條件的班級。原課表已保留。':'没有同时符合条件的班级。原课表已保留。'
  return start+'\n\n'+lines.join('\n\n')
}
function sameCard(left,right){
  if(left.type!==right.type)return false
  // The model can retry the same calculation with a different caption.
  // Distinct scenarios and targets are still shown.
  const value=card=>card.type!=='gpa_analysis'?card:{
    system:card.system,current:card.currentGpa,target:card.targetGpa,
    planned:card.targetGpa==null?null:card.plannedCredits,
    comparisons:card.comparisons?.map(c=>[c.extraCredits,c.projectedGpa,c.delta])
  }
  return JSON.stringify(value(left))===JSON.stringify(value(right))
}

function scheduleReply(card,lang){
  const n=card.choices.length
  if(lang==='en')return 'I found '+n+' '+(n===1?'section':'sections')+'. Review the instructors and times below. Confirm to save to your GPAway calendar.'
  if(lang==='zh-Hant')return '找到 '+n+' 個班級。請核對下方的教師和時間，確認後才會加入 GPAway 日曆。'
  return '找到 '+n+' 个班级。请核对下方的教师和时间，确认后才会加入 GPAway 日历。'
}
function onSiteOnly(lang) {
  if(lang==='en')return 'I can put together a timetable in GPAway. Only you can enroll in or drop courses through the university system. Which courses and times should I use here?'
  if(lang==='zh-Hant')return '我可以先在 GPAway 裡幫你排好課表。學校的正式加退課需要你自己辦理。想在這裡安排哪些課程和時間？'
  return '我可以先在 GPAway 里帮你排好课表。学校的正式加退课需要你自己办理。想在这里安排哪些课程和时间？'
}
module.exports={creatorReply,missingScenario,sameCard,scheduleProblem,singleProjection,incompleteGpa,projectionReply,onSiteOnly,creditQuestion,creditReply,eslCreditRule,eslLoadNote,lookupKind,gradeReply,scheduleReply}
