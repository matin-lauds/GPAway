'use strict'
const {activeRequest}=require('./matins-turn')
const {normalize}=require('./matins-features')

const clean=text=>normalize(text).replace(/規/g,'规').replace(/画/g,'划').replace(/兩/g,'两').replace(/給/g,'给').replace(/棄/g,'弃').replace(/銷/g,'销')
const subject=/(?:学习|学业|学位|选课|课程|毕业)(?:计划|规划)|分学期(?:选课|计划|规划)|\b(?:study|academic|degree|course|semester[- ]by[- ]semester) plan\b/
const discard=/^(?:请|帮我|请帮我)?(?:取消|放弃|撤[销回]|不要)(?:刚才的?|上一个|这个|这份|这张|这|我的|该)?(?:学习|学业|选课|课程|毕业)?(?:方案|计划|规划|草稿|草案)(?:吧|了)?$|^(?:please )?(?:cancel|discard|forget|abandon|scratch) (?:this|it|that|the|my)(?: (?:study |academic |degree |course )?(?:plan|draft|proposal))?$/
const blocked=/(?:不(?:用|要|必|想|需要)|先别|别|无需|请勿).{0,9}(?:计划|规划|草案|草稿)|(?:只|仅)(?:要|看|查|做|需要).{0,5}毕业审核|\b(?:no|without|do not|don['’]?t|never)\b.{0,28}\b(?:draft|plan)\b/
const numberWords=['','one','two','three','four','five','six','seven','eight']
const countOf=s=>Number(s)||(numberWords.includes(s)?numberWords.indexOf(s):'一二三四五六七八'.indexOf(s.replace(/[两兩]/,'二'))+1)

// Only handle self-contained requests here. Named courses, dates, prerequisites,
// unusual limits and other conditions still need the full conversation.
function request(question,history=[]) {
  let raw=activeRequest(question).toLowerCase().trim().replace(/[。,.!?]+$/g,'')
  if(!/(?:计划|計畫|計劃|规划|規劃|学期|學期|方案|草[稿案]|\b(?:plan|draft|proposal|cancel|discard|forget|scratch)\b)/.test(raw))return null
  const text=clean(raw)
  if(discard.test(text)){
    const last=history.findLast(m=>m?.role==='user')?.content
    if(subject.test(text)||last&&(subject.test(clean(last))||request(last)?.mode==='draft'))return {mode:'discard'}
    if(!last&&/(?:这个|这份)方案|(?:this|that) (?:draft|proposal)/.test(text))return {mode:'ambiguous'}
    return null
  }
  if(blocked.test(text))return {mode:'read'}
  if(raw.length>180)return null
  const args={}
  raw=raw.replace(/下[个個]?[学學]期|\bnext (?:semester|term)\b/,s=>s.startsWith('下')?'一学期':'one term')
  raw=raw.replace(/(?:([1-8一二三四五六七八两兩])\s*[个個]?\s*[学學]期|\b(one|two|three|four|five|six|seven|eight|[1-8])[- ](?:terms?|semesters?)\b)/,(_,zh,en)=>{
    args.termCount=countOf(zh||en)
    return ' '
  })
  raw=raw.replace(/(?:每[个個]?[学學]期)?(?:最多|至多|上限[为為]?|不超[过過])\s*(1[0-9]|[1-9])\s*[学學]分|\b(?:up to|at most|no more than|(?:a )?max(?:imum)?(?: of)?|(?:a )?cap of) (1[0-9]|[1-9]) credits?(?: (?:per (?:term|semester)|each))?\b/,(_,zh,en)=>{
    args.maxCreditsPerTerm=Number(zh||en)
    return ' '
  })
  const rest=clean(raw).replace(/\s+/g,' ').trim()
  if(!subject.test(rest)&&!(args.termCount&&/计划|规划|\bplan\b/.test(rest)))return null
  if(!/请|帮我|给我|我想|我要|安排|规划|生成|制定|拟|做|排|出一份|\b(?:make|create|draft|generate|build|plan (?:my|the next)|give me|put together|i want|i need|please)\b/.test(rest))return null
  const remaining=rest.replace(subject,'')
    .replace(/(?:但|先)?(?:不要|不|别)保存|请|帮我|给我|我想|我要|安排|规划|生成|制定|拟|做|排|出|一?[个份张]|一下|未[来來]|接下[来來]|往后|计划|的|吧|草案|草稿|可以吗|课程/g,'')
    .replace(/\b(?:could|can|would|you|please|draft|create|generate|make|build|give|me|put together|i want|i need|a|an|my|for|the|next|upcoming|plan|with)\b/g,'')
    .replace(/[\s,.!?。]/g,'')
  return remaining?null:{mode:'draft',args}
}

// Only rephrase the planner's verified reasons. A capacity or date fallback
// is not proof of a missing prerequisite, and a co-requisite can be concurrent.
function emptyDraft(card,local){
  const reasons=new Set(),other=[]
  const {existingCredits:credits,limit}=card.emptyTerm||{}
  let load=''
  if(Number.isFinite(credits)&&credits>=0&&Number.isFinite(limit)&&limit>0){
    const left=Number((limit-credits).toFixed(2))
    const count=credits+(credits===1?' credit':' credits')
    if(left<=0)return local('你已登记 '+credits+' 学分，'+(left?'超过':'达到')+'这次计划的 '+limit+' 学分上限。可以把新课放到其他学期。',
      'You already have '+count+' registered, '+(left?'above':'right at')+' the '+limit+'-credit limit for this draft. Try another term for new courses.')
    load=local('你已登记 '+credits+' 学分，按这次计划的 '+limit+' 学分上限，还能选 '+left+' 学分。',
      'You have '+count+' registered. The '+limit+'-credit limit for this draft leaves room for '+left+' more '+(left===1?'credit.':'credits.'))
  }
  for(const {code,reasons:issues} of card.deferred||[]){
    if(!/^[A-Z]{2,10} \d{3,4}[A-Z]?$/.test(code))continue
    for(const issue of issues||[]){
      const match=issue.match(/^([A-Z]{2,10} \d{3,4}[A-Z]?) (缺少先修|需同修|须先修或同修) ([A-Z]{2,10} \d{3,4}[A-Z]?(?: 或 [A-Z]{2,10} \d{3,4}[A-Z]?)*)$/)
      if(match){
        const [,course,kind,required]=match
        const names=required.replaceAll(' 或 ',' or ')
        const text=kind==='缺少先修'?local('先通过 '+required+'。','Pass '+names+' first.'):
          kind==='需同修'?local('需与 '+required+' 同学期修读。','Take '+names+' in the same term.'):
          local('需先通过 '+required+'，也可以同学期修读。','Complete '+names+' first or take it in the same term.')
        reasons.add(course+' · '+text)
      }else if(issue.includes('已有记录')){
        const existing=issue.match(/^([A-Z]{2,10} \d{3,4}[A-Z]?) [a-z]+：已有记录/i)?.[1]
        if(existing)reasons.add(existing+local(' 已有修读记录。要重修，可在课程页安排。',' is already on your record. For a retake, use the course page.'))
      }else if(issue.includes('课程或学分待核实')){
        const unknown=issue.match(/^课程或学分待核实 ([A-Z]{2,10} \d{3,4}[A-Z]?)$/)?.[1]
        if(unknown)reasons.add(unknown+local(' 的课号或学分待核对。',' needs a course code or credit check.'))
      }else if(issue==='学分待选定'){
        reasons.add(code+local(' · 先在「KeanWISE 课程」里选定本次学分。',' · Choose the credits in KeanWISE Courses first.'))
      }else if(issue.includes('本期容量不足或学期待核实')||issue.includes('学分未知或超过上限')){
        other.push(code)
      }
    }
  }
  if(reasons.size)return (load||local('这次没排进新课，先处理以下要求。','I couldn’t add these courses to the draft.'))+'\n\n'+
    [...reasons].slice(0,2).map(line=>'- '+line).join('\n')
  if(load)return load+local('暂时没找到合适的新课，可以换个学期再排。',' I couldn’t fit another course into that space. Try a later term.')
  if(other.length){
    const names=[...new Set(other)].slice(0,2).join(local('、',', '))
    return local(names+' 暂时排不进所选学期。可以换个学期，或核对已登记学分和每学期上限。',
      'I couldn’t fit '+names+' into the requested terms. Try a later term or check your registered credits and semester limit.')
  }
  return local('所选学期暂无可加入的课程。可以换个学期，或指定想修的课号。',
    'No additional courses fit the requested terms. Try another semester or specify the courses you want.')
}
function reply(mode,card,lang) {
  const local=(zh,en)=>lang==='en'?en:lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(zh):zh
  if(mode==='ambiguous')return local('如果是还没确认的草案，不保存即可。已保存的方案请回到原卡片查看撤销选项。本次没有修改记录。',
    'You can leave an unconfirmed draft unsaved. For a saved plan, check the original card for an undo option. No records were changed.')
  if(mode==='discard')return local('未确认的学习计划草案不会生效，不保存即可。若已保存，请在原卡片上选择「撤销保存」（如可用）。本次没有修改课程记录。',
    'An unconfirmed study plan has no effect. Leave it unsaved. If you already saved it, use “Undo save” on the original card if available. No course records were changed here.')
  if(!card)return local('暂时无法读取学业档案，请先确认已设置专业和当前学期，再试一次。',
    'I could not read your academic profile. Check your major and current term, then try again.')
  if(!card.terms.length)return emptyDraft(card,local)
  const lines=card.terms.map(t=>{
    const total=t.existingCredits+t.totalCredits
    const units=t.existingCredits?local('新增 '+t.totalCredits+' 学分，含已登记共 '+total+' 学分',t.totalCredits+' new credits, '+total+' including registrations'):
      local('新增 '+total+' 学分',total+' new credits')
    return '- '+card.termLabels[t.term]+' · '+units
  })
  return [local('学习计划草案','Study plan draft'),...lines].join('\n')
}
module.exports={request,reply}
