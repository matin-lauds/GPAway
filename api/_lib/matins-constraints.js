'use strict'
// Supplement the model's schedule call with explicit constraints that must survive retries.
// This parser never authorizes a change and never guesses an enrollment or a person's identity.
const {canonicalTerm,termCodeFromLabel}=require('../../assets/term-planner-store')
const {teacherPolicy}=require('./matins-teacher-policy')
const {optimization,summerSession}=require('./matins-turn')
const seasons={秋:'FA',冬:'WI',春:'SP',夏:'SU',fall:'FA',autumn:'FA',winter:'WI',spring:'SP',summer:'SU'}
const dayNames={日:0,天:0,一:1,二:2,三:3,四:4,五:5,六:6,mon:1,tue:2,wed:3,thu:4,fri:5,sat:6,sun:0}

const digits='零一二三四五六七八九'
function number(s='0'){
  if(/^\d+$/.test(s))return Number(s)
  s=s.replace(/[两兩]/g,'二').replace(/^零(?=.)/,'')
  const [a,b]=s.split('十')
  return b===undefined?(a.length===1?digits.indexOf(a):-1):(a?digits.indexOf(a):1)*10+(b?digits.indexOf(b):0)
}
function clock(value) {
  return String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0')
}
// Only recognize bare hours next to an explicit time cue or another clock.
// A section number, a course code and the day in 周一十點 are not hours.
function times(part) {
  const found=[]
  const pattern=/(?<![\dA-Za-z])(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|晚[间間])?\s*(\d{1,2}|[零一二三四五六七八九十两兩]{1,3})(?:[点點时時](半|[一三]刻|\d{1,2}|[零一二三四五六七八九十]{1,3})?分?|:([0-5]\d))?\s*([ap]m\b)?(?!\d)/gi
  for(const m of part.matchAll(pattern)){
    const [,period,h,mn,mm,ampm]=m
    const bare=!period&&!ampm&&!/[:点點时時]/.test(m[0])
    if(bare&&!afterHourCue(part.slice(0,m.index))&&!/^\s*(?:[-~–—至到]|to\b)/i.test(part.slice(m.index+m[0].length)))continue
    const hour=number(h)
    const minute=mn==='半'?30:mn==='一刻'?15:mn==='三刻'?45:number(mn||mm)
    if(hour<0||hour>23||minute<0||minute>59)continue
    let value=hour*60+minute
    if(/下午|傍晚|晚|pm/i.test(period||ampm)&&hour<12||period==='中午'&&hour<6)value+=720
    if(/am|凌晨/i.test(period||ampm)&&hour===12)value-=720
    found.push({value,index:m.index,end:m.index+m[0].length,implicit:!period&&!ampm&&!h.startsWith('0')&&hour>0&&hour<12})
  }
  return found
}

// Quoted KeanWISE labels and term codes are exact, including a non-Wenzhou
// label with no suffix. A conversational season alone can follow enrollment.
function termReference(text){
  const literal=canonicalTerm(text.match(/\b(?:20\d{2}|\d{2}\/)(?:FA|SP|WI|WB|S[U12])(?:WZ?)?\b/i)?.[0])||
    termCodeFromLabel(text.match(/["“「]((?:Spring|Fall|Winter|Summer)\s+20\d{2}(?:\s+Wenzhou)?)["”」]/i)?.[1])
  const campus=/[温溫]州|\bwenzhou\b/i.test(text)?'W':/美[国國](?:校[区區]|肯恩)|美方校[区區]|\b(?:u\.?s\.? campus|union campus|new jersey)\b/i.test(text)?'US':undefined
  return {...summerSession(text),literal,campus}
}
function semester(text) {
  const {literal,campus,session,text:clean}=termReference(text)
  if(literal)return literal
  let q=clean
  const cn=q.match(/(春|夏|秋|冬)(?:季|季学期|季學期)?\s*(20\d\d)/)
  if(cn)q=cn[2]+cn[1]+' '+q
  const m=q.match(/(?:\b(fall|autumn|winter|spring|summer)\s*(20\d\d)\b|(20\d\d)\s*(?:年\s*)?(春|夏|秋|冬|fall|winter|spring|summer))/i)
  if(m)return (m[2]||m[3])+(session||seasons[(m[1]||m[4]).toLowerCase()])+(campus==='US'?'':'W')
  if(/下(?:一|个|個|一个|一個)?(?:大)?[学學]期|\bnext (?:term|semester)\b/i.test(q))return 'next'
  if(/[这這本](?:个|個)?[学學]期|\b(?:current|this) (?:term|semester)\b/i.test(q))return 'current'
}
function courses(q) {
  q=summerSession(q).text
  const codes=new Set()
  for(const m of q.matchAll(/(?:^|[^A-Za-z0-9])([a-zA-Z]{2,10})[\s*-]*(\d{3,4}[A-Za-z]?)(?:(?:\s*[*-]\s*|\s+sec(?:tion)?\.?\s+)([A-Z]{0,4}\d{1,3}[A-Z]?)|\s+(W[A-Z]{0,3}\d{1,3}[A-Z]?))?(?=$|[^a-zA-Z0-9])/gi)) {
    if(/^20\d\d$/.test(m[2])&&/^\s+(?:spring|winter|summer|fall|autumn)\b/i.test(q.slice(m.index+m[0].length)))continue
    if(/^(?:fall|winter|spring|autumn|summer|term|semester|year|class|since|and|the|to|in|from|for|by|before|after|at|between|until|room|schedule|plan|next|current|this)$/i.test(m[1]))continue
    if(/^\d{3}[A-Za-z]?$/.test(m[2])&&m[1]!==m[1].toUpperCase())continue
    const section=m[3]||m[4]
    codes.add((section?[m[1],m[2],section].join('*'):m[1]+' '+m[2]).toUpperCase())
  }
  return [...codes].slice(0,12)
}

const omit=/不[选選]|避[开開雷免]|回避|[绕繞][开開]|不要|不(?:太)?想[上选選跟要]|不考[虑慮]|排除|[别別](?!的)|(?:跳|略)[过過]|\b(?:avoid(?:ing)?|except|skip(?:ping)?|exclud(?:e|ing)|steer clear of|without|not with|(?:no|not) (?=(?:prof(?:essor)?|dr|mr|mrs|ms)\b)|is a (?:hard )?no|no (?:classes?|sections?) (?:with|taught by)|do(?:n['’]t| not) (?:pick|choose|want|assign me to|(?:put|schedule|pair) me with))\b/i
const preference=/[优優]先(?:考[虑慮]|[选選排])?|首[选選]|先[选選](?![课課])|偏好|最好(?:能)?[选選是有跟]|[尽儘]量[选選排]|希望[选選有上跟是]|[选選][择擇]|想[选選上跟要]|更喜[欢歡]|[倾傾]向|\b(?:prefer(?:red|ably|ring)?|prioriti[sz](?:e|ing)|rather (?:have|take)|go with|first choice|want (?:to take )?(?:a class )?with)\b/i
const cancel=/(?:[无無]需|不用(?!排)|不必|不需要|(?:不要再?|[别別]再?|不再)(?=避|空|留|[优優]先|限制)|取消|撤[销銷]|去掉|放[宽寬]|不限制|不[设設]限|不挑|不[限拘]|都可以|都行|[随隨]意|\b(?:no longer|no need|not necessary|don['’]t need|stop|cancel|drop|ignore|remove|forget|reset|lift|any time|flexible)\b)/i
const released=/(?:可以|也能)(?:安排|排[课課]?|上[课課]?)?了|也(?:完全)?(?:行|可以|能接受)|\b(?:can (?:make|do|attend)|now available|works?(?: for me)? (?:too|as well|now)|(?:is|are|am|I['’]m) (?:also )?(?:ok|fine|open|available|free))\b/i
const anyInstructor=/(?:不挑|不限|不限制)(?:老[师師]|教[师師])|(?:教[师師]|老[师師])(?:偏好)?[\s:]*(?:(?:[谁誰])?(?:都)?(?:[随隨][意便]|不挑|[无無]所[谓謂])|(?:[谁誰])?都(?:行|可以)|[没沒]有?偏好)|\b(?:any (?:professor|instructor|teacher)|no (?:instructor|teacher|professor) preferences?|no preference (?:for|on) (?:a |the )?(?:professor|teacher|instructor))\b/i
const title=/^(?:prof(?:essor)?|dr|mr|ms|mrs)\.?\s+/i
const latin=/^([\p{Script=Latin}][\p{Script=Latin}\p{M}'’.-]{0,36}(?:[ \t]+(?:(?:de|del|la|van|von|da|di|dos|du|der)[ \t]+){0,2}\p{Lu}[\p{Script=Latin}\p{M}'’.-]{0,24}){0,3})/u
const weekday=/^(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:r|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|mwf?|tth|tuth|tr|[mtwfr](?=\/))s?\b/i
const required=/(?:只(?:能|想)?(?:接受|考[虑慮]|跟|要|[选選]|上|排)|指定|必[须須]|一定要)(?:是|跟|由|上|[选選])?|\b(?:only(?: (?:take|accept|want|do|consider|with))?|must (?:be|take|have|study)(?: with)?|have to take|require)\b/i
function teacherList(input,teacherCue=false,withdrawing=false) {
  const values=[]
  let tail=input,used=0
  while(values.length<10){
    const honorific=tail.match(title)?.[0]||''
    tail=tail.slice(honorific.length)
    // Keep names like 林 以 安 together. Without a title, only accept a short
    // Han name in an explicit instructor field, never a free-standing day or time.
    const cn=tail.match(/^(\p{Script=Han}(?:[ \t]*[\p{Script=Han}·]){0,4}?)(?=\s*(?:老[师師]|教授|博士|教的|[带帶]的|的[课課班]))/u)||
      (teacherCue||honorific||withdrawing)&&tail.match(/^(\p{Script=Han}(?:[ \t]*\p{Script=Han}){1,3}?)(?=\s*(?:$|[,;。!?\n、]|和|或者|[与與及或]))/u)
    const lower=(honorific||teacherCue)&&tail.match(/^([a-z][a-z'’-]+(?:[ \t]+[a-z][a-z'’-]+){1,2})(?=\s*(?:$|[,;。!?\n、]|老[师師]|教授|博士))/)
    const en=lower||tail.match(latin)
    let name=(cn||en)?.[1]
    if(!name)break
    if(cn){
      const compact=name.replace(/\s+/g,'')
      if(!/^\s*(?:老[师師]|教授|博士)/.test(tail.slice(name.length))&&
        /(?:周[一二三四五六日天末]|星期|早[八课課上]|清晨|[上中下]午|晚上|[点點]以?[前后後])/.test(compact))break
      if(/^[他她][们們]?$/.test(compact)||omit.test(compact)||preference.test(compact)||/的$|^(?:课|課|班|老[师師]|教[师師]|教授|博士|讲座|未知|未定|优秀|比较|热门|严格|不认识|这位|那位|其他|所有|任何|哪个|哪位)/.test(compact))break
      if(!/^\s*(?:老[师師]|教授|博士|教的|[带帶]的|的[课課班])/.test(tail.slice(name.length))&&
        /^(?:[周週][一二三四五六日天末]|星期|[早晚]|上午|中午|下午|周末|[时時][间間]|都(?:行|好|可以)|均可|[没沒]有|[没沒无無](?:偏好|要求|所[谓謂])|[随隨][意便]|不限|先排|按[时時]|其他|原[来來]|不挑|不限制)/.test(compact))break
    }
    if(en){
      name=name.replace(/\s+(?:And|Or|On|For|At|Before|After|With|If|Not|But|No|Avoid|Skip|Prefer|Keep|Only|Please|Instead|Preferred|Is|Who|Teaches|Class|Classes|Section|Sections)\b.*/i,'')
      const code=tail.search(/[ \t][a-z]{2,10}[\s*-]*\d{3,4}/i)
      if(code>=0)name=name.slice(0,code)
      const titled=honorific||/^\s*(?:老[师師]|教授|博士)/.test(tail.slice(name.length))
      const day=weekday.test(tail)&&(name!=='Sun'||/^Sun\s*(?:[,/&-]|and |or |(?:morning|afternoon|evening|night|before|after|off|free))/i.test(tail))
      if(!titled&&day)break
      if(/^(?:preferences?|instructors?|professors?|teachers?|any|none|tba|tbd)\b/i.test(name))break
      // A bare English preference such as "shorter labs" isn't a faculty name.
      if(!titled&&(!teacherCue&&!/^\p{Lu}/u.test(name)||omit.test(name)||preference.test(name)||
        /^(?:No|A(?!\.)|An|The|Any|Long|Short|Early|Late|Weekends?|Mornings?|Afternoons?|Evenings?|Classes?|Sections?|Labs?|Online|Free|Gaps?|Fall|Spring|Summer|Winter|On|At|After|Before|During|For|My|This|Next|MW|WF|MTh|TTh|TR|TuTh)\b/i.test(name)||
        /^[A-Z]{2,10}[\s*-]*\d{3,4}/i.test(tail)))break
    }
    // In "Chen, S. J." the initials qualify Chen. Treating them as a
    // second person would turn one constraint into an unrelated exclusion.
    const initials=en&&tail.slice(name.length).match(/^,\s*(\p{Lu}\.(?:[ \t]*\p{Lu}\.){0,2})(?=\s*(?:$|[,;。!?\n、]|(?:and|or|No|Avoid|Prefer|Skip|Please)\b|老[师師]|教授|博士))/u)
    tail=tail.slice(name.length+(initials?initials[0].length:0)).replace(/^\s*(?:老[师師]|教授|博士)/,'')
    if(initials)name=initials[1]+' '+name
    // A comma can start a new, oppositely qualified name ("avoid A, B preferred").
    if(values.length&&/^\s*(?:[优優]先|首[选選]|不要|[别別]|先?(?:避[开開]|略[过過])|(?:is\s+)?(?:preferred|my first choice)\b)/i.test(tail))break
    values.push(cn?name.replace(/\s+/g,''):name.replace(/\.$|['’]s$/i,''))
    used=input.length-tail.length
    const link=tail.match(/^\s*(?:和|以及|或者|[跟与與及或、,&]|\b(?:and|or)\b)\s*/i)
    if(!link)break
    tail=tail.slice(link[0].length)
  }
  return {values,used}
}
// Read the two directions in source order. Mask only recognized teacher
// phrases before looking for days, so Dr. Sun and 周老师 can coexist with Sundays.
function instructors(q,edit) {
  const verbs=new RegExp('('+omit.source+')|('+required.source+')|('+preference.source+')','gi')
  let masked=q
  for(const m of q.matchAll(verbs)){
    if(/^not $/i.test(m[0])&&!preference.test(q.slice(0,m.index).split(/[;。!?\n]/).at(-1)))continue
    const field=m[1]?'avoidInstructors':m[2]?'requiredInstructors':'preferInstructors'
    const before=masked.slice(0,m.index).split(/[,;。!?\n]|但|\bbut\b/i).at(-1)
    if(m[2]&&/(?:avoid|skip|exclude|prefer|[优優]先)\s*$/i.test(q.slice(0,m.index)))continue
    const tail=q.slice(m.index+m[0].length)
    const input=tail.replace(/^[\s:]+/,'').replace(/^(?:(?:安排|[选選择擇]|跟|上(?!午)|[给給让讓]我?|排|改[为成為]|老[师師]|教[师師])[\s:]*|(?:professor|prof)\s*:\s*|only\s+|with\s+|taught by\s+|taking\s+|(?:(?:the|a) )?(?:classes?|sections?)\s+(?:(?:taught|led) by|with)\s+|(?:instructor|teacher|is)\b[\s:]+)+/i,'')
    const teacherCue=/(?:老[师師]|教[师師]|instructor|teacher)(?:[备備][注註]|偏好|方面|人[选選])?[\s:]*$/i.test(before)||
      /老[师師]|教[师師]|\b(?:teacher|instructor)\b/i.test(tail.slice(0,tail.length-input.length))
    let {values,used}=teacherList(input,teacherCue,cancel.test(before+m[0]))
    let start=m.index,end=start+m[0].length+tail.length-input.length+used
    if(!values.length){
      const subject=before.split(':').at(-1).trim().replace(/^、/,'').replace(/^(?:那|再|先)?(?:把|有)?/,'').replace(/^.*(?:然[后後]|碰到|遇到|[选選]到|只剩|只有|都是|如果是|剩下|另外|[还還]有|\bwith |taught by )/i,'').trimStart()
      const list=teacherList(subject)
      const rest=subject.slice(list.used)
      if(!list.values.length||!(/老[师師]|教授|博士/.test(subject)||title.test(subject)||/first choice|preferred/i.test(m[0]))||
          !/^\s*(?:的[课課班])?(?:先|都|就|我|也|不用|不必|[请請]|是我?的?|(?:would be|is|as)(?: my| the)?){0,5}\s*$/i.test(rest))continue
      values=list.values
      start-=before.length-before.lastIndexOf(subject)
      end=m.index+m[0].length
    }
    const removing=cancel.test(before+m[0])||/(?:don['’]t|do not|not(?: asking to)?|never|不要|不是(?:要|想|[说說])?|不|[别別])\s*$/i.test(before)
    edit(field,values,removing)
    // In "avoid Prof. Lin and Fridays", the day shares the exclusion verb.
    // Preserve its position while masking the instructor's name.
    const shared=field==='avoidInstructors'&&!removing&&/^\s*(?:and\b|以及|和|[与與、])/i.test(masked.slice(end))
    masked=masked.slice(0,start)+(shared?m[0]:'').padEnd(end-start)+masked.slice(end)
  }
  return masked.replace(/\b(?:dr|prof(?:essor)?|mrs?|ms)\s+(?:\p{L}\.\s*){0,3}Sun\b|[周週]\s*[一二三四五六日天](?:\s*[\p{Script=Han}]){0,2}\s*(?:老[师師]|教授|博士)/giu,' ')
}

const week=[0,1,2,3,4,5,6]
const dayPattern=/(?:周|週|星期|礼拜|禮拜)([一二三四五六日天])(?:([、和与與及或跟至到~–—-]?)([一二三四五六日天])(?![点點时時]))?|\b(mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday|r)?s?\b|周末|週末|\bweekends?\b/gi
const unavailable=/忙|有事|有[约約]|[值上]班|打工|有[实實][验驗](?![吗嗎呢?])|有社[团團](?![吗嗎呢?])|[实實][习習]|兼[职職]|(?:[开開]|有)(?:[组組])?[会會]|不想|不在|不希望|勿排|不[能可]安排|空出|空[著着一]|留[给給空]|[腾騰]出|避[免開开雷]|除了?|不要|不(?:用|能|再)?排|[别別](?:[给給]我)?排|不[能]?上[课課]?|(?:不能|[没沒]法|不方便)(?:去|[来來]|到校|到[场場])|[去来來]不了|休息|不行|不[约約]|不[选選]|[没沒]空|不方便|[没沒][时時][间間]|[没沒]有?[课課]|[无無][课課]|不给|只空|\b(?:(?:is|are) out|busy|unavailable|off|free|avoid(?:ing)?|can['’]?t|cannot|don['’]?t|no|nothing|not|except|skip|without|blocked|I work|working|have work)\b/i
const period=/上午|下午|早上|清晨|早[课課]|晚上|晚[间間课課]|傍晚|中午|\b(?:morning|evening|afternoon|night)s?\b/i
const earlyAllowed=/早[八8](?:也|都|又)?(?:可以|行|能接受)|\b8(?::00)?\s*am\s+(?:is |works? )?(?:ok(?:ay)?|fine)\b/i
const earlyClass=/早[八8课課]|清晨|\bearly[ -](?:mornings?|starts?|classes|lectures?|lessons?)\b/i
const hourCue=/(?:\b(?:after|before|until|by|between|from|to|past|(?:earlier|later) than|(?:start|end|finish)(?:s|ing)? at|(?:earliest|latest)(?: (?:start|end))?(?: time)?(?: is|:)?)|最[早晚迟遲](?:[开開]始|[结結]束|下[课課])?|[-~–—至到])\s*$/i
const hourWords='one two three four five six seven eight nine ten eleven twelve'.split(' ')
function afterHourCue(prefix){
  return hourCue.test(prefix)||/\bbetween\s+(?:\d{1,2}(?::\d\d)?|[a-z]{3,6})\s+and\s*$/i.test(prefix)
}
const timeCue=/早[八8]|\b\d{1,2}\s*(?:to|[-–~至到])\s*\d{1,2}\b|\b(?:from|between)\s+(?=\d{1,2}(?!\d)|[a-z]{3,6}\s+(?:to|and)\b)|[点點]|\d:\d|[\d一二三四五六七八九十][时時]|最[早晚迟遲]|\d\s*[ap]m\b|\b(?:after|before|until|noon|midnight|past|by|earlier than|later than|earliest|latest|(?:start|end|finish)(?:s|ing)? at)\b/i
function weekdays(text,on){
  let last
  return text.replace(dayPattern,(match,a,join,b,en,index)=>{
    const day=dayNames[a||en?.toLowerCase()]
    if(day==null){on.add(6);on.add(0);return ' '}
    function add(d,link){
      if(on.size&&/^\s*(?:[至到~–—-]|to|through)\s*$/i.test(link)){
        const prev=[...on].at(-1)
        for(let i=1;i<(d-prev+7)%7;i++)on.add((prev+i)%7)
      }
      on.add(d)
    }
    const link=text.slice(last,index)
    const endpoint=on.size&&/(?:[点點时時半分\d]|[ap]m)\s*(?:[至到~–—-]|to|until|through)\s*$/i.test(link)
    add(day,link)
    if(b)add(dayNames[b],join)
    last=index+match.length
    return endpoint?' next-day ':' '
  })
}
function slots(text,days,off,removing,edit){
  const local=days.length>0
  function block(start,end,on=days){
    if(start<end)edit('blockedTimes',(on.length?on:week).map(day=>({day,start,end})),removing)
  }
  function bound(key,value,implicit=false){
    if(!local)edit(key,clock(value),removing,implicit)
    else if(key==='notBefore')block(0,value)
    else block(value,1440)
  }
  text=text.replace(/\bnoon\b/gi,'12:00').replace(/\bmidnight\b/gi,'00:00')
    .replace(/\b[a-z]{3,6}\b/gi,(word,index,raw)=>{
      const hour=hourWords.indexOf(word.toLowerCase())+1
      return hour&&afterHourCue(raw.slice(0,index))?String(hour):word
    })
  const stamps=times(text)
  // Keep an exclusion interval intact. Only split at midnight, rolling
  // a Saturday night restriction onto Sunday morning.
  for(let i=0;i<stamps.length;i++){
    const t=stamps[i],next=stamps[i+1]
    const before=text.slice(stamps[i-1]?.end||0,t.index).trim()
    const after=text.slice(t.end,next?.index).trim()
    if(next&&(/^(?:[-~–—至到]|to|until|through)\s*(?:次日|隔天|翌日|next-day|the next day)?$/i.test(after)||/^and$/i.test(after)&&/\bbetween$/i.test(before))){
      let start=t.value,end=next.value
      const overnight=/次日|隔天|翌日|next[ -]day/i.test(after)
      if(t.implicit&&start<480&&start+720<end&&!overnight)start+=720
      if(next.implicit&&end<=start&&end+720>start&&!overnight)end+=720
      if(off||removing){
        if(end>start&&!overnight)block(start,end)
        else if(end<start||overnight){
          const namedEnd=after.includes('next-day')
          block(start,1440,namedEnd?days.slice(0,1):days)
          if(namedEnd&&days.length===2){
            for(let i=1;i<(days[1]-days[0]+7)%7;i++)block(0,1440,[(days[0]+i)%7])
          }
          block(0,end,namedEnd?days.slice(-1):days.map(day=>(day+1)%7))
        }
      }else if(start<end){
        bound('notBefore',start)
        bound('notAfter',end)
      }
      i++
      continue
    }
    const lower=/(?:不早[于於]|最早(?:[开開]始)?(?:上[课課])?|至少到|no earlier than|not before|earliest(?: class| start)?(?: time)?(?: at| is)?|start(?:s|ing)? (?:at|from))\s*(?:要|在|是|[时時][间間]|仍然|:)*$/i.test(before)||
      /^(?:最早|才(?:能|可以)?(?:到|上[课課]|[开開]始)|(?:准時|准时|準時)?[开開]始上[课課])/.test(after)
    const upper=/(?:不(?:能|要)?晚[于於]|最[晚迟遲](?:下[课課]|[结結]束)?|no later than|(?:finish|end|out|done|leave|wrap up|be over)s?(?: with (?:my )?class(?:es)?)? (?:by|at)|latest(?: end| finish)?(?: time)?(?: at| is)?|not after)\s*(?:要|在|是|[时時][间間]|仍然|:)*$/i.test(before)||
      /^(?:最[晚迟遲]|(?:就|之前)?(?:必[须須]|得|要|一定要)(?:下[课課]|[结結]束|走|[离離]校)|at the latest\b)/i.test(after)
    const earlier=/^(?:以|之)?前/.test(after)||/\b(?:before|until|earlier than)$/i.test(before)
    const later=/^(?:(?:以|之)?[后後]|起)/.test(after)||/\b(?:after|past|later than)$/i.test(before)
    if(lower||upper||earlier||later){
      const key=lower||!upper&&(earlier?off:!off)?'notBefore':'notAfter'
      const pm=t.implicit&&t.value<480&&(key==='notAfter'||later&&!off&&(t.value<360||/下午|到校/.test(text)))
      bound(key,t.value+(pm?720:0))
    }else if(off&&t.value===480)bound('notBefore',540)
  }
  if(stamps.length)return
  if(earlyClass.test(text)&&(off||removing)){
    bound('notBefore',540,true)
    return
  }
  const p=text.match(period)?.[0]
  if(!p)return
  const [start,end]=/上午|早|morning/i.test(p)?[0,720]:/下午|afternoon/i.test(p)?[720,1080]:/中午/.test(p)?[660,840]:[1080,1440]
  if(off||removing){
    if(local||start&&end!==1440)block(start,end)
    else if(!start)bound('notBefore',end)
    else bound('notAfter',start)
  }else if(/只(?:想|能|要)?(?:上|排)?|仅限|僅限|\bonly\b/i.test(text)){
    if(start)bound('notBefore',start)
    if(end!==1440)bound('notAfter',end)
  }
}
// Only expand familiar timetable combinations. An isolated initial can be
// part of an instructor's name, and a subject like MWF 2100 is a course.
const shortDays={M:'Mon',T:'Tue',TU:'Tue',W:'Wed',R:'Thu',TH:'Thu',F:'Fri',SA:'Sat',SU:'Sun'}
const timed=text=>period.test(text)||timeCue.test(text)||earlyClass.test(text)
const dayWord='(?:'+dayPattern.source.replace(/\((?!\?)/g,'(?:')+')'
const clockWord='\\d{1,2}(?::\\d\\d)?\\s*(?:am|pm)'
// "9 pm on Friday until 8 am on Saturday" has two endpoints, not two
// separate overnight jobs. Put each weekday beside its own start time.
const overnightHours=new RegExp('('+clockWord+')\\s+(?:on )?('+dayWord+')\\s+(?:until|to|through|and)\\s+('+clockWord+')\\s+(?:on )?('+dayWord+')','gi')
const onlyDay=new RegExp('(?:只(?:能|想|要|有)?(?:在|[选選]|安排(?:在|到)?|排[课課]?(?:在|到)?|上[课課]?)?|[仅僅]限|\\bonly(?: (?:on|do|attend|take classes on))?\\s+|\\b(?:can|could) only (?:make|do) )\\s*'+dayWord+'|'+dayWord+'(?:\\s+(?:classes|sections|mornings?|afternoons?|evenings?))?\\s+only\\b','i')
const moveTime=/(?:[换換改調调挪移]到|[换換改]成|(?:switch|move|shift|reschedule|change)\b[^,;。!?\n]*?\bto\s+(?:(?:an?|the) )?)(?=\s*(?:[周週]|星期|[礼禮]拜|[上中下]午|晚[上课課]|早[上课課]|mon|tue|wed|thu|fri|sat|sun|morning|afternoon|evening))/i
const adjacentDays=new RegExp('('+dayPattern.source+')\\s*,\\s*(?=(?:then |and |or )?(?:'+dayPattern.source+'))','gi')
const meetingDay=new RegExp('(?:排(?:[课課])?(?:到|在|至)|\\b(?:put|schedule|place)\\b[^,;。!?]{0,55}?\\b(?:on|for))\\s*('+dayWord+')','i')
const dayCorrection=new RegExp('^('+dayWord+')\\s+instead of\\s+('+dayWord+')[。!. ]*$','i')
function dayLists(text){
  return text.replace(/\b(?:MWF|MW|WF|MTh|TuTh|TTh|TR|(?:Tu|Th|Sa|Su|[MTWRF])(?:[ \t]*[\/&][ \t]*(?:Tu|Th|Sa|Su|[MTWRF])){1,6})\b(?![ \t*-]*\d{3,4})/gi,
    value=>value.toUpperCase().match(/TU|TH|SA|SU|[MTWRF]/g).map(token=>shortDays[token]).join('/'))
    .replace(/(?:周|週|星期|礼拜|禮拜)([一二三四五六日天]{3,7})(?![一二三四五六日天点點时時])/g,
      (_,days)=>[...days].map(d=>'周'+d).join('、'))
    .replace(/((?:周|週|星期|礼拜|禮拜)[一二三四五六日天])((?:[、和與与及或][一二三四五六日天](?![点點时時])){2,6})/g,
      (_,first,rest)=>first+rest.replace(/([一二三四五六日天])/g,'周$1'))
    .replace(adjacentDays,(match,day,...args)=>{
      // A comma separating independently qualified days starts a new clause.
      const [index,raw]=args.slice(-2)
      const left=raw.slice(0,index).split(/[,;。!?\n]/).at(-1)
      const right=raw.slice(index+match.length).split(/[,;。!?\n]/)[0]
      return timed(left)&&timed(right)||unavailable.test(left)&&unavailable.test(right)?match:day+' '
    })
}
function availability(q,edit) {
  const exceptDays=q.match(/(?:除了?\s*([^,;。!?]{2,26})\s*(?:以外|之外)?,?\s*其[他餘余](?:哪天|日期|[时時][间間])?都(?:可以|行)|\b(?:any (?:day|weekday)|every day) (?:works? )?except ([^,;。!?]{3,42}))/i)
  if(exceptDays){
    const days=new Set()
    const rest=weekdays(exceptDays[1]||exceptDays[2],days)
    if(days.size&&!rest.replace(/\s|[、和或/]|and|or/gi,'')){
      if(/^any weekday/i.test(exceptDays[0])){days.add(0);days.add(6)}
      edit('avoidDays',null,true)
      edit('onlyDays',null,true)
      edit('avoidDays',[...days])
      q=q.replace(exceptDays[0],' ')
    }
  }
  // "No mornings except Tuesday" blocks six mornings, not Tuesday itself.
  const exception=q.match(/^(.*?)(?:\b(?:except|apart from|other than)\s+(?:on )?([^,;。!?]+)|,\s*([^,;。!?]+)除外)[。! ]*$/i)
  if(exception&&unavailable.test(exception[1])&&!timed(exception[1])&&period.test(exception[2])){
    const days=new Set()
    weekdays(exception[1],days)
    if(days.size){
      slots('only '+exception[2],[...days],false,false,edit)
      return
    }
  }
  if(exception&&timed(exception[1])&&unavailable.test(exception[1])&&exception[1].search(dayPattern)===-1){
    const except=new Set()
    const rest=weekdays(exception[2]||exception[3],except)
    if(except.size&&except.size<7&&!rest.replace(/[\s/、和]|and|or/gi,'')){
      slots(exception[1],week.filter(d=>!except.has(d)),true,false,edit)
      return
    }
  }
  // A time qualifier shared by multiple days belongs to all of them. Split
  // "Monday morning and Tuesday" but keep "Monday and Tuesday mornings".
  const clauses=dayLists(q).replace(overnightHours,'$2 $1 to $4 $3')
    .replace(/\b(avoid|no|skip) ((?:mon|tues|wednes|thurs|fri|satur|sun)days?) and (early[ -](?:mornings?|starts?|classes|lectures?))/gi,'$1 $2, $1 $3')
    .replace(/(避[免开開]|不要|不排)([周週][一二三四五六日天])(?:和|以及|[与與、])(早[课課八8])/g,'$1$2,$1$3')
    .replace(/((?:[周週]|星期)[一二三四五六日天])(?:不是|不用|不要|不必)(?:一?整天|全天)(?:空[着著]|[没沒]空|都?不排)?,\s*(?:只[是要有]?|但)?/g,'$1可以排了,$1')
    .replace(/((?:[周週]|星期)[一二三四五六日天])([没沒]空|不排|不行|有事)改[成到为為]((?:[周週]|星期)[一二三四五六日天])(?:[没沒]空|不排|不行|有事)?/g,'$1可以排了,$3$2')
    .replace(/((?:[周週]|星期)[一二三四五六日天].{0,6}最早[^,;。!?]*),(\s*最[晚迟遲])/g,(all,a,b)=>a+','+a.match(dayPattern)[0]+b)
    .replace(/\b((?:am|is|are|I['’]m|only) )free\b/gi,'$1available')
    .replace(/\bkeep ([^,;。!?\n]{1,65}?) (?:open|clear)\b/gi,'keep $1 free')
    .replace(/\binstead of\b/gi,',cancel ').replace(/,\s*(?=(?:or|and)\s+(?:mon|tue|wed|thu|fri|sat|sun))/gi,' ')
    .split(/[,;。!?\n]|并且|並且|但(?:是)?|\bbut\b|\s+and\s+(?=no\b|nothing|have|finish|end|start|keep|avoid|wrap up|be (?:out|done)|(?:the )?(?:latest|earliest))/i)
  for(const [i,raw] of clauses.entries()){
    const destination=raw.match(moveTime)
    const moving=destination&&!/(?:不要|不想|不必|[别別]|不用|不(?:要|用)?[换換]|(?:do not|don['’]t|not|never)\s*)$/i.test(raw.slice(0,destination.index).trimEnd())&&
      !unavailable.test(raw.slice(destination.index+destination[0].length))
    const clause=moving?'only '+raw.slice(destination.index+destination[0].length):raw
    const only=onlyDay.test(clause)
    if(only&&!unavailable.test(clause)&&!/(?:不(?:是|用|要)只|not only|don['’]t only)/i.test(clause)){
      const on=new Set()
      weekdays(clause,on)
      if(on.size)edit('onlyDays',[...on],false)
    }else if(!only&&!unavailable.test(clause)&&meetingDay.test(clause)){
      // "Schedule it on Tuesday" can include a second meeting on Thursday.
      // "Only on Tuesday" must constrain every meeting in the section.
      const on=new Set()
      weekdays(clause,on)
      if(on.size===1)edit('meetingDays',[...on])
    }
    const pieces=clause.split(/(?:和|以及|[与與、或]|也(?=[别別不])|\s+(?:or|and)\s+)(?=(?:周|週|星期|礼拜|禮拜)|(?:mon|tue|wed|thu|fri|sat|sun)|(?:[别別不]|late )?(?:排)?(?:早|晚|evening|morning))/i)
    const firstDay=pieces[0].search(dayPattern)
    const first=pieces[0].slice(Math.max(firstDay,0))
    const split=pieces.length>1&&(timed(first)||timed(pieces[0])&&pieces.slice(1).some(timed))
    const next=clauses[i+1]||''
    const shared=unavailable.test(next)&&/(?:^(?:[别別]|不(?:要|用)?|勿)[排选選](?:[课課]|[班])?[。! ]*$|[这這那]一?(?:段|个|個|半天)|都(?:不|没|沒|忙))/.test(next)
    for(const part of split?pieces:[clause]){
      const on=new Set()
      const text=weekdays(part,on)
      const days=[...on]
      const removing=cancel.test(text)||released.test(text)&&!/\b(?:after|before|between|from)\b/i.test(text)||
        earlyAllowed.test(text)||
        /不是.{0,5}(?:不行|[没沒]空|不排)|(?:don['’]t|do not) (?:avoid|skip|exclude|keep)/i.test(text)
      const off=unavailable.test(split?clause:text)||shared
      if(removing&&!days.length){
        if(/最早|早[课課八8]|earliest|start time|morning/i.test(text))edit('notBefore',null,true)
        else if(/最晚|晚[课課]|latest|end time|evening/i.test(text))edit('notAfter',null,true)
        else if(/[时時][间間]|[时時]段|\btime\b/i.test(text)&&!/[其别別]他?|other/i.test(text)){
          for(const k of ['notBefore','notAfter','blockedTimes'])edit(k,null,true)
        }
      }
      if(timed(text))slots(text,days,off,removing,edit)
      else if(days.length&&(off||removing))edit('avoidDays',days,removing)
    }
  }
}

const normalize=s=>String(s||'').normalize('NFKC').slice(0,1500).trim()
  .replace(/([\d零一二三四五六七八九十两兩])\s+(?=[点點时時])/g,'$1').replace(/([点點时時])\s+(?=[\d零一二三四五六七八九十两兩半])/g,'$1')
  .replace(/([一二三四五六日天])([早晚])(?=[一二三四五六七八九十\d]{1,3}[:点點时時])/g,'$1$2上')
  .replace(/(避[开開]|不要[选選]?|不排|略[过過])[^,;。!?]{0,18}(?:老[师師]|教授|[周週][一二三四五六日天]),\s*(?:哦|啊)?不[对對],?\s*(?:是|[应應][该該]是)?/g,'$1')
  .replace(/(avoid|skip|prefer) [^,;。!?]{1,50},\s*(?:sorry,?\s*)?I meant\s+/gi,'$1 ')
  .replace(/(?:不要|避[开開]|[别別]排)早[八8],?\s*(?:但(?:是)?)?(?:早上)?(?:八|8)(?:[点點]半|:30)(?:也|就)?(?:可以|没问题|沒問題|行)/g,'最早08:30')
  .replace(/no 8(?::00)?\s*am(?: classes)?[, ]+(?:please,? )?(?:but )?8:30(?:\s*am)? is (?:fine|okay|ok)\b/gi,'no earlier than 08:30')
  .replace(/(?<![a-z])([ap])\.\s*m\./gi,'$1m').replace(/\b(dr|prof|mrs?|ms)\.[ \t]*/gi,'$1 ')
  .replace(/\bnot (?=(?:dr|prof(?:essor)?|mr|mrs|ms) )(.{1,45}?) after all(?=[.,;!?\s]|$)/gi,'avoid $1')
  .replace(/\b(mon|tues?|weds?|thu(?:rs?)?|fri|sat|sun)\.(?=\s*(?:[\/,&-]|(?:and|or|to|through|off|free|open|clear|before|after|from|between|(?:morning|afternoon|evening)s?)\b))/gi,'$1')
  .replace(/(\p{Script=Latin}{2,}|\p{Script=Han}|\d)\.(?=\s|$)/gu,'$1。')
const continuing=/^(?:保留其[他它余餘]|再|那|还|還|也|同[样樣]|改[为成為]|另外|刚才|剛才|继续|繼續|换|換|[加补補]|and |instead|also|actually|same |how about|what about|include |add )|照[旧舊]|不[变變]|其他不|keep (?:everything|the rest)|instead of/i
const scheduling=/排[课課班]|[课課]表|[换換]班|避[开開雷]|空出|不排|[优優]先|最[早晚]|schedule|timetable|sections?|avoid|prefer|earliest|latest/i
function key(v){
  if(v&&typeof v==='object')return [v.day,v.start,v.end].join('/')
  return typeof v==='string'?v.toLowerCase().replace(/[.\s]/g,'').replace(/’/g,"'"):v
}
// A short scheduling constraint can refine the last draft without an
// explicit "also". Do not carry it through a new term, target or topic.
function refinement(text){
  if(cancelDraft.test(text))return false
  if(courseRevision(text))return true
  if(/(?:换个话题|換個話題|另一个问题|另一個問題|上[题題][作做][废廢]|忘[掉记記]前面|^(?:new topic|unrelated|forget (?:that|it|the previous request))\b)/i.test(text))return false
  if(changeParts(text).some(switchTitle))return false
  if(continuing.test(text))return true
  if(courses(text).length||semester(text))return false
  if(cancel.test(text)||released.test(text)||earlyAllowed.test(text)||anyInstructor.test(text)||teacherPolicy(text)!==text||teacherChange(text.replace(/[。.!,]+$/,''))?.named)return true
  if(text.length>180||/^(?:what|why|how)\b/i.test(text))return false
  if(/[?？]/.test(text)&&!/^(?:can|could|would|please|no)\b|^(?:能否|可否|可以|能不能|可不可以|[请請])/i.test(text))return false
  return /(?:保留|不[动動改])(?:原[本来來的]*)?[课課][号號]|(?:原[本来來的]*)?[课課][号號](?:保留|不[动動改])|\bkeep (?:the |my )?(?:same |original )?course (?:codes|numbers)\b/i.test(text)||
    Object.keys(parse([text])).length>0
}
function conversation(text,history){
  const turns=[normalize(text)]
  if(Array.isArray(history))for(const m of history.slice(-12).reverse()){
    if(m?.role!=='user')continue
    const latest=turns[0]
    const prev=normalize(m.content)
    if(!refinement(latest)){
      const target=courseQualifier(latest)
      if(!target||!courses(prev).some(c=>courseKey(c)===target))break
    }
    if(cancelDraft.test(prev))break
    if(!scheduling.test(prev)&&!refinement(prev)&&!changeParts(prev).some(part=>switchTitle(part)||switchTargets(part).length)&&
      !(courses(prev).length&&/排|\b(?:plan|fit|pick (?:me )?(?:a )?section)\b/i.test(prev)))break
    turns.unshift(prev)
  }
  return turns
}
// An acceptance can undo an exclusion or widen a short list. It must
// never turn a weekday ("Friday works too") into a professor's name.
const accepted=/(?:也|就|[现現]在|又|都|[这這]次)?(?:完全)?(?:可以了|也行|能接受了|也可以|都行)|\b(?:(?:is|would be|seems) (?:also )?(?:okay|ok|fine|acceptable)|works?(?: for me)?)(?: now| too| as well| after all)?/i
const acceptable=new RegExp('^(.{1,58}?)\\s*(?:'+accepted.source+')\\s*$','i')
function teacherChange(raw){
  const part=raw.trim().replace(/^(?:那[么麼]?|其[实實]|[现現]在|[还還]是|[这這]次|please |actually )\s*/i,'')
    .replace(coursePrefix,'').replace(/^(?:老[师師]|教[师師])\s*(?=[改换換])/,'')
  const instead=part.match(/^(?:改[为為成]|[换換]成|(?:use|switch to|change to) )\s*(.+?)(?:的班| instead)?(?:吧|[啊呀]| please)?$/i)
  const ok=part.match(acceptable)
  const input=(instead||ok)?.[1]?.trim()
  if(!input)return
  const named=/老[师師]|教授|博士|\b(?:prof(?:essor)?|dr|mr|mrs|ms)\b/i.test(input)
  if(!named&&instead)return
  const {values,used}=teacherList(input)
  if(!values.length||input.slice(used).trim())return
  return {instead:!!instead,named,values}
}
function courseQualifier(text){
  const named=courses(text)
  if(named.length!==1||semester(text))return ''
  const q=text.replace(coursePrefix,'').replace(/[。!.]+$/,'')
  return meetingDay.test(text)||teacherChange(q)?.named||anyInstructor.test(q)||
    q.search(dayPattern)>=0&&released.test(q)?courseKey(named[0]):''
}
function adjustInstructors(text,out,edit){
  const keyOf=name=>String(name).normalize('NFKD').replace(/\p{M}/gu,'')
    .toLowerCase().replace(/\b(?:dr|professor|prof|mr|mrs|ms)\b|教授|老[师師]|博士/g,'')
    .replace(/[^\p{L}]/gu,'')
  return text.split(/([,;。!?\n]|\bbut\b)/i).map(part=>{
    const change=teacherChange(part)
    if(!change)return part
    const {values,named,instead}=change
    const ids=new Set(values.map(keyOf))
    const previous=(out.avoidInstructors||[]).filter(n=>ids.has(keyOf(n)))
    if(!named&&!previous.length)return part
    edit('avoidInstructors',[...previous,...values],true)
    if(instead){
      edit('sameInstructor',null,true)
      edit('preferInstructors',null,true)
      edit('requiredInstructors',values)
    }else if(out.requiredInstructors?.length)edit('requiredInstructors',[...out.requiredInstructors,...values])
    return ' '
  }).join('')
}
// A teacher or time attached to a single course must not affect the other
// courses. A shared clause ("A and B, avoid Mondays") remains global.
function courseClauses(text,scoped){
  const joined=text.replace(/\bfor\s+([a-z]{2,10}[\s*-]*\d{3,4}[a-z]?)\s*,\s*/gi,'for $1 ')
    .replace(/\b(?:and|but|then)\s+(?=(?:also\s+)?(?:add|include|move|switch|reschedule|shift|swap)\s+(?:(?:my|the)\s+)?[a-z]{2,10}[\s*-]*\d{3,4})/gi,';')
    .replace(/(?:和|[并並]|以及|同[时時]|再)(?=(?:新增|加入?|[给給换換调調])\s*[a-z]{2,10}[\s*-]*\d{3,4})/gi,';')
    .replace(/\b(avoid|skip|prefer)\s+([^,;。!?\n]{1,52}?\bfor\s+[a-z]{2,10}[\s*-]*\d{3,4})\s+and\s+(?=(?:Dr|Prof)\b[^,;。!?\n]{1,42}?\bfor\s+[a-z]{2,10}[\s*-]*\d)/gi,'$1 $2, $1 ')
  const parts=joined.split(/([,;。!?\n]|\b(?:and|but)\s+(?=(?:for\s+)?[a-z]{2,10}[\s*-]*\d{3,4})|(?:而|但|和)(?=\s*[a-z]{2,10}[\s*-]*\d{3,4}))/i)
  return parts.map((part,i)=>{
    const codes=courses(part)
    if(codes.length!==1)return part
    const before=parts[i-2]||''
    if(courses(before).length&&/^(?:和|and\s+|,)$/.test(parts[i-1])&&
      !/(?:老[师師]|教授|\b(?:prof|dr|prefer|avoid|only)\b|[周週]|[点點]|[优優]先|避[开開])/i.test(before)&&
      !/^\s*for\b/i.test(part)&&!courses(parts.slice(0,i).join(' ')).map(courseKey).includes(courseKey(codes[0])))return part
    const subset=parse([part],{},false)
    delete subset.term
    delete subset.courses
    if(!Object.keys(subset).length&&!courseQualifier(part.trim()))return part
    const code=courseKey(codes[0])
    if(!scoped.has(code))scoped.set(code,[])
    scoped.get(code).push(part)
    return ' '
  }).join('')
}

function parse(turns,model={},scope=true){
  const out={}
  const scoped=new Map()
  const addingLater=scope&&turns.length>1&&new Set(turns.flatMap(courses).map(courseKey)).size>1
  // Apply withdrawals to both the conversation and a copy of model arguments.
  // This keeps an old tool value from restoring a preference just cancelled.
  function clear(field,remove){
    for(const dest of [out,model]){
      if(!Object.hasOwn(dest,field))continue
      const kept=remove&&Array.isArray(dest[field])?dest[field].filter(v=>!remove(v)):[]
      if(kept.length)dest[field]=kept
      else delete dest[field]
    }
  }
  for(const q of turns){
    const term=semester(q),code=courses(q)
    if(term)out.term=term
    const revise=scope&&courseRevision(q)
    if(revise&&out.courses?.length){
      const subset=new Set(code.map(courseKey))
      out.courses=out.courses.filter(c=>subset.has(courseKey(c))===(revise==='only'))
      for(const id of scoped.keys())if(!out.courses.some(c=>courseKey(c)===id))scoped.delete(id)
    }else if(code.length){
      const qualify=courseQualifier(q)
      if(!qualify||!out.courses?.some(c=>courseKey(c)===qualify)){
        out.courses=/(?:再|另|[还還])?加(?:上|入)?|[补補]充|\b(?:also|include|add|as well)\b/i.test(q)?[...new Set([...(out.courses||[]),...code])]:code
      }
    }
    const replacing=/(?:改[为成為]|[换換]成|只空|\binstead\b(?! of))/i.test(q)
    const changed=new Set()
    const priorTeachers=out.requiredInstructors||[]
    function edit(field,value,remove=false,implicit=false){
      if(implicit&&!remove&&!replacing&&out[field])return
      const list=Array.isArray(value)
      if(remove){
        if(field==='sameInstructor'){
          for(const [code,parts] of scoped)scoped.set(code,parts.map(part=>teacherPolicy(part)))
        }
        const keys=list&&new Set(value.map(key))
        // A single-day exception to an earlier all-week bound must retain
        // the other six days, even when the model repeats the original limit.
        if(list&&field==='blockedTimes'){
          for(const window of value){
            // Reopening an afternoon on a previously blocked day leaves
            // the morning and evening blocked, not the entire day.
            if(out.avoidDays?.includes(window.day)&&released.test(q)){
              edit('avoidDays',[window.day],true)
              const remaining=[{day:window.day,start:0,end:window.start},{day:window.day,start:window.end,end:1440}]
              edit('blockedTimes',remaining.filter(t=>t.start<t.end))
            }
            const bound=window.start===0?'notBefore':window.end===1440?'notAfter':null
            if(!bound||out[bound]!==clock(bound==='notBefore'?window.end:window.start))continue
            clear(bound)
            edit('blockedTimes',week.filter(day=>!value.some(v=>v.day===day)).map(day=>({...window,day})))
          }
        }
        clear(field,keys&&(v=>keys.has(key(v))))
        if(field==='avoidDays'&&keys){
          clear('blockedTimes',v=>keys.has(v?.day))
          if(out.onlyDays?.length&&released.test(q))edit('onlyDays',[...out.onlyDays,...value])
        }
        return
      }
      if((replacing||field==='onlyDays'||field==='meetingDays'||field==='requiredInstructors')&&!changed.has(field))clear(field)
      if(field==='onlyDays'&&replacing)clear('meetingDays')
      changed.add(field)
      if(!list){out[field]=value;return}
      out[field]=[...new Map([...(out[field]||[]),...value].map(v=>[key(v),v])).values()]
      if(field==='preferInstructors'||field==='avoidInstructors'){
        const other=field==='preferInstructors'?'avoidInstructors':'preferInstructors'
        edit(other,value,true)
        if(field==='avoidInstructors'&&priorTeachers.length)edit('requiredInstructors',priorTeachers.filter(old=>value.some(n=>key(n)===key(old))),true)
      }
      if(field==='requiredInstructors')edit('avoidInstructors',value,true)
    }
    const correction=q.match(dayCorrection)
    if(correction){
      const prior=new Set(),next=new Set()
      weekdays(correction[2],prior)
      weekdays(correction[1],next)
      const field=['onlyDays','meetingDays'].find(k=>out[k]?.some(d=>prior.has(d)))
      if(field){
        edit(field,[...out[field].filter(d=>!prior.has(d)),...next])
        continue
      }
    }
    if(/(?:清空|取消|重置)(?:所有|全部)(?:要求|限制|偏好)|\breset (?:all|everything)\b/i.test(q)){
      scoped.clear()
      for(const k of ['avoidDays','onlyDays','meetingDays','blockedTimes','avoidInstructors','preferInstructors','requiredInstructors','sameInstructor','differentInstructor','notBefore','notAfter'])edit(k,null,true)
    }
    // A later addition shares general time off, not the destination of
    // a previously named section change.
    const multi=scope&&(new Set((out.courses||[]).map(courseKey)).size>1||addingLater&&moveTime.test(q))
    const shared=teacherPolicy(multi?courseClauses(q,scoped):q,edit)
    if(differentTeacher.test(shared)&&!preserve.test(shared)&&!hypothetical.test(shared)){
      edit('sameInstructor',null,true)
      edit('differentInstructor',true)
    }else if(out.sameInstructor)edit('differentInstructor',null,true)
    if(anyInstructor.test(shared)){
      for(const k of ['avoidInstructors','preferInstructors','requiredInstructors','sameInstructor','differentInstructor'])edit(k,null,true)
      for(const parts of scoped.values())parts.push(shared.match(anyInstructor)[0])
    }
    const corrected=adjustInstructors(shared,out,edit).replace(/[换換]掉(?=\s*[\p{Script=Han}]{1,4}(?:老[师師]|教授))/gu,'避开')
    availability(instructors(corrected,edit),edit)
  }
  for(const [code,phrases] of scoped){
    const rules=parse(phrases,{},false)
    delete rules.term
    delete rules.courses
    if(Object.keys(rules).length)(out.courseRules||={})[code]=rules
  }
  return out
}
function extract(text,history=[]) {
  return parse(conversation(text,history))
}
const preserve=/(?:[别別]|勿|不(?:要|必|用|想|打算)?)(?:[给給帮幫]我)?(?:先|再)?[动動换換改碰调調挪]|保留|原[样樣]|照[旧舊]|不[变變]|\b(?:preserve|leave .{1,45}alone|unchanged|as is|untouched|keep(?:ing)?\s+(?:my |the |existing |current )?(?:[a-z]{2,10}[\s*-]*\d{3,4}[a-z]?|all|everything|courses|sections)|(?:don['’]t|do not|never|not to|no need to) (?:change|touch|adjust|alter|modify|move|switch|swap|replace|reschedule)|without (?:changing|touching|adjusting|altering|modifying|moving|switching|swapping|replacing|rescheduling))\b/i
const except=/(?:不要排|不排|不用排|除了|不[选選]|保留|except|skip|without|exclude|keep)\s*(?:这门|這門|the )?[a-z]{2,10}[\s*-]*[0-9]{3,4}/i
function courseKey(code){
  return String(code).toUpperCase().replace(/^([A-Z]+)[\s*-]*(\d{3,4}[A-Z]?).*$/,'$1 $2')
}
// Identify the direct object of a section change, including an explicit
// list. A second course referenced only to avoid a clash must stay put.
const classCode='[a-z]{2,10}[ *-]*\\d{3,4}[a-z]?(?:[ *-]+W[a-z]{0,3}\\d{1,3}[a-z]?)?'
const coursePrefix=new RegExp('^(?:for\\s+)?'+classCode+'\\s*[,：:]?\\s*','i')
const differentTeacher=new RegExp('(?:[换換]掉\\s*(?:'+classCode+'\\s*的?)?(?:原[来來]的?)?|[换換](?:一?[个個位]|其他))\\s*(?:老[师師]|教授|教[师師])|(?:老[师師]|教授|教[师師])(?:[给給]我)?[换換]掉|\\b(?:a different|another) (?:instructor|professor|teacher)\\b','i')
const classList='('+classCode+'(?:\\s*(?:和|跟|[与與及、&]|以及|and)\\s*'+classCode+'){0,7})'
const swapBefore=new RegExp('(?:[换換调調](?:一下|掉)?|\\b(?:switch|swap|move|moving|shift|reschedule|replace|change)\\s+(?:(?:my|the|only|sections?|of|for)\\s+)*)\\s*'+classList,'i')
const swapAfter=new RegExp(classList+'(?:(?!'+classCode+')[^,;。!?]){0,22}?(?:[换換]掉(?!老[师師]|教授|教[师師])|[换換调調改](?:一?[个個]|[别別]的)?班|[换換挪移调調改]到|[换換]成)','i')
const hypothetical=/(?:如果|假如|假设|假設|会不会|會不會|后果|影[响響]|\b(?:what if|if i|would it|what happens|what would|should i|instead of)\b)/i
const cancelDraft=/^(?:(?:[还還]是|那就|算了|先|[请請]|never mind|forget it|actually|please)[, ]*)*(?:(?:不要|[别別]|不用|不)(?:再)?(?:排[课課]?|[调調换換]班?|改[动動]?)(?:了|任何[课課])?|取消(?:[这這个個份次]*)((?:排[课課])?方案|草稿)|(?:cancel|discard|drop) (?:the |this )?(?:(?:schedule|section) )?(?:proposal|draft|change)|(?:don['’]t|do not) (?:move|change|switch|schedule) (?:anything|any classes))[!。,. ]*$/i
// A bare course list normally starts a new request. Only explicit edits to
// a proposal can narrow a previous list while retaining its other filters.
const courseToken=new RegExp(classList,'gi')
const exceptRoster=/^(?:除了?\s*@\s*(?:以外|之外)?,?\s*(?:其[他它餘余]|[剩余餘]下)(?:已(?:登[记記]|[注註][册冊])的?)?[课課程]*(?:都|先)?(?:可以)?排(?:一下|[课課])?|schedule (?:all|the rest of)(?: my)?(?: registered)? (?:courses|classes) except @)$/i
function editPhrase(text){
  return text.replace(courseToken,'@').trim().replace(/[。!. ]+$/,'')
    .replace(/^(?:[请請]|先|那|[还還]是|please |actually,? )+/i,'').replace(/,?\s*please$/i,'').trim()
}
function courseRevision(text){
  if(!courses(text).length||semester(text)||hypothetical.test(text))return ''
  let q=editPhrase(text)
  if(exceptRoster.test(q)||/^except (?:for )?@,? keep the rest(?: of the (?:proposal|plan))?$/i.test(q))return 'omit'
  const [head,...rest]=q.split(/[,;]\s*/)
  if(rest.every(p=>/^(?:其[他它餘余](?:要求)?(?:照[旧舊]|不[变變]|都?不要)|也?不要[周週][一二三四五六日天])$/.test(p)))q=head
  if(/^(?:(?:只(?:保留|留下?|排)|(?:only|just) keep |keep only )\s*@(?:\s*(?:就好|就行|in (?:the |this )?(?:proposal|draft|plan)))?|除了?\s*@\s*(?:以外|之外)?,?\s*(?:其[他它餘余]|[别別]的)(?:[课課程]*)(?:都|先)?(?:不要|不|[别別])(?:[动動改换換排]|[换換]班)?)$/i.test(q))return 'only'
  if(/^(?:(?:先)?(?:[别別]|不要|不|不用)(?:再)?(?:[动動改换換碰排]|[换換]班|安排)\s*@|@\s*(?:先|也)?(?:[别別]|不要|不|不用)(?:再)?(?:[动動改换換碰排]|[换換]班|安排)?(?:了)?|(?:don['’]t |do not |never )(?:touch|change|move|include|schedule|switch|swap) @|no changes to @|leave @ alone|keep @ (?:unchanged|as is|in (?:its |the )?(?:current|same) section))$/i.test(q))return 'omit'
  return ''
}
// The caller has already established that the preceding turn was about
// a proposal. A hold applies to a remaining draft, never a new registration.
function scheduleRevision(text,history){
  const q=normalize(text)
  if(cancelDraft.test(q))return 'other'
  if(/(?:看看|核[对對]|查|[确確][认認])|有[没沒]有[课課空]|是不是|什[么麼]|[几幾][点點]|[吗嗎呢]|[?？]|\b(?:show|check|verify|see|whether|is my|am i|when|what|where)\b/i.test(q))return ''
  const target=courseQualifier(q)
  if(target&&teacherChange(q.replace(/[。.!,]+$/,''))?.named&&history.some(m=>m?.role==='user'&&courses(m.content).some(c=>courseKey(c)===target)))return 'schedule'
  const select=courseRevision(q)
  if(select){
    const turns=conversation(q,history)
    const before=parse(turns.slice(0,-1)).courses||[]
    const named=courses(q).map(courseKey)
    if(!named.every(c=>before.some(v=>courseKey(v)===c)))return 'view'
    return select==='only'||before.some(v=>!named.includes(courseKey(v)))?'schedule':'view'
  }
  if(semester(q)||courses(q).length||/(?:[别別]|不要|不用).{0,5}(?:排[课課]|方案|[换換]班)|\b(?:read.only|don['’]t (?:move|schedule|switch))\b/i.test(q))return ''
  const parts=q.split(/[,;。!]/).map(s=>s.trim()).filter(part=>part&&
    !/^(?:其他(?:要求)?不[变變]|不要[动動][时時][间間]|keep (?:everything else|the times?) (?:unchanged|the same))$/i.test(part))
  if(parts.length&&parts.every(part=>teacherChange(part)?.named||anyInstructor.test(part)||
    /^(?:no|avoid|skip|not) (?:prof(?:essor)?|dr)\b/i.test(part)||
    part.search(dayPattern)>=0&&(released.test(part)||/\b(?:is|are) out\b|也不要/.test(part))))return 'schedule'
  return ''
}
function switchTargets(part) {
  if(hypothetical.test(part)||preserve.test(part)||/[没沒][有说說]{0,2}(?:想|要|[让讓]你)|不是(?:[说說])?要/.test(part))return []
  const target=part.match(swapBefore)||part.match(swapAfter)
  if(!target)return []
  if(/^\s*(?:change|replace)/i.test(target[0])&&!/\b(?:sections?|to (?:a |the )?(?:different|another|new|mon|tue|wed|thu|fri|sat|sun))/i.test(part))return []
  return courses(target[1]).map(courseKey)
}
function changeParts(q){
  return teacherPolicy(q).split(/[,;。!?\n]|但|(?:和|[并並]|以及|同[时時]|再)(?=[保替给給换換加排新不别別])|\b(?:but|(?:and|while) (?=keep|switch|replace|move|moving|change|add|include|schedule|leave|do not|don['’]t|please)|(?=without (?:changing|moving|modifying|touching|adjusting|altering|swapping|switching|replacing|rescheduling)))\b/i)
}
function originalNumber(part){
  return part.match(/(?:\bfrom\s+|[从從由])\s*(W[a-z]{0,3}\d{1,3}[a-z]?)/i)?.[1]?.toUpperCase()
}
function requestedNumber(part){
  return part.match(/(?:\bto\s+(?:section\s+)?|[换換调調改][到成为為])\s*(W[a-z]{0,3}\d{1,3}[a-z]?)/i)?.[1]?.toUpperCase()
}
// Titles are only hints for an exact match against the current timetable.
// Never promote a code inferred by a model to an authorized replacement.
function switchTitle(part){
  if(hypothetical.test(part)||preserve.test(part)||courses(part).length)return ''
  const named=part.match(/^\s*(?:(?:[请請]|[帮幫]我|[给給]我|把|[将將]|我想|能否|能不能|可以|我的|[下本这這](?:一?[个個]?)?[学學]期)\s*)*([\p{L}\p{N} '&-]{2,64}?)(?:[这這][门門][课課])?(?:[从從由]\s*(?:(?:[周週]|星期)[一二三四五六日天]|W[a-z]{0,3}\d{1,3}[a-z]?))?\s*(?:[换換调調改挪移]到|[换換调調](?:一?[个個])?班)/iu)||
    part.match(/\b(?:move|switch|shift|reschedule)\s+(?:my |the )?(\p{L}[\p{L}\p{N} '&-]{1,63}?)(?: (?:class|section))?\s+(?:to|from)\b/iu)
  const title=named?.[1]?.trim()
  // A polite request such as "帮我换个班" has no course title. The optional
  // prefix in the title matcher can otherwise backtrack and capture "帮我".
  if(/^(?:[请請]|[帮幫给給]我|我想|能否|能不能|可以|可不可以)+$/.test(title))return ''
  if(!title||weekday.test(title)||/^(?:it|this|classes?|courses?|sections?|schedule|[这這那]?[门門]?[课課班]|[课課]表|(?:[周週]|星期)[一二三四五六日天]|[上中下]午|早上|晚上)$/i.test(title))return ''
  return {title,from:originalNumber(part),to:requestedNumber(part)}
}
const aroundBefore=new RegExp('(?:[错錯][开開]|(?:around|(?:avoid (?:a )?(?:clash|conflict)|not (?:clash|overlap)) with|keeping clear of)\\s+(?:(?:my|the|current|existing)\\s+)*)\\s*'+classList,'i')
const aroundAfter=new RegExp('^(?:[请請]?[和跟与與]|要跟|要和)\\s*'+classList+'\\s*(?:的?[课課班]|的?[时時][间間])?[错錯][开開]','i')
function reconcileCourses(result,turns,explicit){
  const allowed=new Set(),excluded=new Set(),desired=new Map(),titles=[],around=new Set()
  for(const q of turns){
    const revision=courseRevision(q)
    if(revision){
      const named=new Set(courses(q).map(courseKey))
      for(const code of allowed)if(named.has(code)===(revision==='omit'))allowed.delete(code)
      if(revision==='omit'){
        for(const code of named)excluded.add(code)
        if(exceptRoster.test(editPhrase(q))&&!turns.slice(0,-1).some(t=>courses(t).length))result.omitCourses=[...named]
      }
      continue
    }
    const parts=changeParts(q)
    for(const part of parts){
      const title=switchTitle(part)
      if(title)titles.push(title)
      const named=courses(part)
      const codes=named.map(courseKey)
      const anchor=part.match(aroundBefore)||part.trim().match(aroundAfter)
      const references=anchor?courses(anchor[1]).map(courseKey):[]
      const hold=preserve.test(part)||except.test(part)
      if(hold&&!codes.length&&!/其他|其[余餘]|other|the rest/i.test(part)&&/原有|已有|已[选選]|现有|現有|全部|所有|existing|current|all|everything/i.test(part))allowed.clear()
      const change=switchTargets(part)
      for(const code of codes){
        if(references.includes(code))around.add(code)
        if(hold||references.includes(code)||hypothetical.test(part)||change.length&&!change.includes(code)){
          excluded.add(code)
          allowed.delete(code)
        }else{
          excluded.delete(code)
          if(change.includes(code))allowed.add(code)
        }
      }
      if(change.length===1){
        const code=change[0]
        const from=originalNumber(part),to=requestedNumber(part)
        const pair=named.length===2&&codes.every(c=>c===code)&&named.every(c=>c.includes('*'))
        if(pair||to||from||moveTime.test(part)){
          const prior=from||named.find(c=>courseKey(c)===code&&c.includes('*'))?.split('*')[2]
          if(prior)(result.previousSections||={})[code]=prior.toUpperCase()
          if(pair||to||prior)desired.set(code,pair?named[1]:to?code.replace(' ','*')+'*'+to:code)
        }
      }
    }
  }
  // Ask for codes if a title cannot be uniquely associated with one change.
  if(titles.length)result.replacementTitle=titles.length===1&&!explicit?.length?titles[0]:{}
  if(explicit){
    const selected=explicit.filter(c=>!excluded.has(courseKey(c))).map(c=>desired.get(courseKey(c))||c)
    const supplied=Array.isArray(result.courses)?result.courses:[]
    result.courses=selected.length||turns.length>1||around.size?[...new Set(selected)]:supplied.filter(c=>!excluded.has(courseKey(c)))
    if(result.omitCourses)result.courses=[]
    const references=[...around].filter(code=>excluded.has(code))
    if(references.length&&result.courses.length)result.scheduleAround=references
    if(!result.courses.length&&!result.omitCourses)result.onlyExplicitCourses=true
  }
  if(Array.isArray(result.replaceCourses)||allowed.size){
    result.replaceCourses=[...allowed].filter(c=>!excluded.has(c)&&(!explicit||result.courses.some(value=>courseKey(value)===c)))
  }
}
function reconcile(args,text,history=[],browsingTerm) {
  const turns=conversation(text,history)
  const optimize=args.mode==='plan'&&turns.some(optimization)
  // The broad replacement scope comes from the student alone. Ignore a
  // model-supplied flag, roster, section pins or inferred time preferences.
  const result=optimize?{mode:'plan'}:{...args}
  delete result.optimize
  delete result.inferCampus
  delete result.calendarOnly
  delete result.requestedCampus
  delete result.requestedSession
  delete result.previousSections
  delete result.replacementTitle
  delete result.sameInstructor
  delete result.differentInstructor
  delete result.meetingDays
  delete result.scheduleAround
  delete result.omitCourses
  const explicit=parse(turns,result.mode==='plan'?result:{})
  // A semester the student actually named wins over a tab selection. Never
  // trust a raw page parameter as a database key or a model instruction.
  const selected=typeof browsingTerm==='string'&&browsingTerm.length<=12?canonicalTerm(browsingTerm):''
  const scope=turns.map(termReference).findLast(t=>t.literal||t.campus||t.session)||{}
  if(explicit.term)result.term=explicit.term
  else if(scope.session){
    if(/^20\d\dS[U12]/.test(selected))result.term=selected.slice(0,4)+scope.session+(scope.campus==='US'?'':scope.campus||selected.slice(6))
    else delete result.term
  }else if(scope.campus&&selected&&!/(?:上(?:一|个|個)?[学學]期|[春秋夏冬]季|\b(?:last|previous|fall|spring|autumn|summer|winter)\b)/i.test(text)){
    result.term=selected.slice(0,6)+(scope.campus==='W'?'W':'')
  }else if(selected && !/(?:上(?:一|个|個)?[学學]期|[春秋夏冬]季|(?:美国|美國|校区|校區)|\b(?:last|previous|fall|spring|autumn|summer|winter|campus)\b)/i.test(text))result.term=selected
  if(scope.campus&&!canonicalTerm(result.term))result.requestedCampus=scope.campus
  if(scope.session&&!canonicalTerm(result.term))result.requestedSession=scope.session
  if(result.mode!=='plan'){
    if(scope.campus||scope.literal||scope.session||(!explicit.term&&selected&&result.term===selected))result.calendarOnly=true
    return result
  }
  if(cancelDraft.test(turns.at(-1)))return {mode:'view',...(result.term?{term:result.term}:{})}
  const day=new Set(Array.isArray(result.avoidDays)?result.avoidDays:[])
  for(const d of explicit.avoidDays||[])day.add(d)
  if(day.size)result.avoidDays=[...day]
  if(explicit.blockedTimes) {
    result.blockedTimes=explicit.blockedTimes
    result.avoidDays=[...day].filter(d=>explicit.avoidDays?.includes(d)||!explicit.blockedTimes.some(t=>t.day===d))
  }
  if(explicit.notBefore)result.notBefore=explicit.notBefore
  if(explicit.notAfter)result.notAfter=explicit.notAfter
  for(const field of ['avoidInstructors','preferInstructors','requiredInstructors','onlyDays','meetingDays','sameInstructor','differentInstructor','courseRules']){
    if(explicit[field])result[field]=explicit[field]
  }
  // A model can only express global exclusions. Do not duplicate a local
  // rule across all courses or all weekdays when the student qualified it.
  const local=Object.values(explicit.courseRules||{})
  // A tool may encode "meets on Tuesday" as four or six forbidden days.
  // Discard only that inferred complement, retaining explicit exclusions.
  for(const rule of [explicit,...local]){
    const complement=rule.meetingDays?.some(d=>d>0&&d<6)?week.slice(1,6):week
    if(rule.meetingDays&&complement.every(d=>rule.meetingDays.includes(d)||day.has(d))){
      result.avoidDays=(result.avoidDays||[]).filter(d=>explicit.avoidDays?.includes(d)||rule.meetingDays.includes(d))
    }
  }
  const windows=[...explicit.blockedTimes||[],...local.flatMap(c=>c.blockedTimes||[])]
  for(const field of ['notBefore','notAfter']){
    const bound=result[field]
    if(!bound||explicit[field])continue
    if(local.some(c=>c[field]===bound)||windows.some(w=>clock(field==='notBefore'?w.end:w.start)===bound))delete result[field]
  }
  for(const field of ['avoidInstructors','preferInstructors','avoidDays']){
    if(!Array.isArray(result[field])||explicit[field]&&field!=='avoidDays')continue
    const bound=new Set(local.flatMap(c=>c[field]||[]).map(key))
    if(field==='avoidDays'){
      for(const t of windows)bound.add(t.day)
      for(const rule of local)if(rule.onlyDays)for(const d of week)if(!rule.onlyDays.includes(d))bound.add(d)
    }
    else for(const rule of [explicit,...local])for(const name of rule.requiredInstructors||[])bound.add(key(name))
    result[field]=result[field].filter(value=>explicit[field]?.includes(value)||!bound.has(key(value)))
  }
  reconcileCourses(result,turns,explicit.courses)
  if(optimize&&!explicit.courses&&!result.replacementTitle){
    result.optimize=true
    if((explicit.term||!selected||result.requestedSession)&&!scope.literal&&!scope.campus)result.inferCampus=true
  }
  return result
}
module.exports={extract,reconcile,scheduleRevision,termReference}
