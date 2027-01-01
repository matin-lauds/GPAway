'use strict'

// Only course identifiers, marks and terms may become editable suggestions.
// Unrecognized text, student names and IDs never become fields in a draft.
const {grade} = require('../../assets/transcript-import')
const course = /(?:^|[^A-Z0-9])([A-Z]{2,7})[ \t*-]*(\d{4}[A-Z]?)(?:\*[A-Z0-9]{1,5})?(?=$|[^A-Z0-9])/i
const {sheet,edit,reviewAllowed} = require('./record-intent')
const seasons = { FALL:'FA', AUTUMN:'FA', WINTER:'WI', SPRING:'SP', SUMMER:'SU', 秋:'FA', 冬:'WI', 春:'SP', 夏:'SU' }
function findTerm(text) {
  const m = text.match(/\b(FALL|AUTUMN|WINTER|SPRING|SUMMER)\s+(20\d{2})\b/) ||
    text.match(/(20\d{2})\s*(?:年\s*)?(秋|冬|春|夏|FALL|WINTER|SPRING|SUMMER)/)
  if (!m) return ''
  return seasons[m[1]] ? m[2]+seasons[m[1]]+'W' : m[1]+seasons[m[2]]+'W'
}
function parse(text, lookup) {
  const rows = []
  let omitted = 0
  let term = ''
  const lines = String(text || '').slice(0,24000).normalize('NFKC').toUpperCase()
    .split(/[\r\n;；]+|[,、]\s*(?=[A-Z]{2,7}[\s*-]*\d{4})/)
  for (const raw of lines) {
    let line = raw.trim().slice(0,350)
    if (!line) continue
    const block = findTerm(line)
    if (block) {
      term = block
      line = line.replace(/\b(?:FALL|AUTUMN|WINTER|SPRING|SUMMER)\s+20\d{2}\b|20\d{2}\s*(?:年\s*)?(?:[秋冬春夏]季?|FALL|WINTER|SPRING|SUMMER)/,' ')
    }
    const match = course.exec(line)
    if (!match) continue
    const code = match[1]+' '+match[2]
    if (!lookup(code)) { omitted++; continue }
    const tail = line.slice(match.index+match[0].length).trim()
    if (course.test(tail)) { omitted++; continue }
    const cells = tail.replace(/[|:,\t=]/g,' ').replace(/[分。.]$/,'').trim().split(/\s+/)
    const quantified = cells.filter(c => grade.test(c) && /^\d/.test(c))
    const letters = cells.filter((c,i) => grade.test(c) && /^[A-Z]/.test(c) &&
      // A title ending in "I" isn't an incomplete grade. Require a grade column.
      (c!=='I' || i===0 || /^(?:\d+(?:\.\d+)?|GRADE)$/.test(cells[i-1])))
    const last = cells.at(-1)
    let mark = letters.length === 1 ? letters[0] : ''
    // Ignore credit and quality-point columns. Never treat a credit by itself as a score.
    if (!mark && !letters.length && grade.test(last) && /^\d/.test(last) &&
      (quantified.length===1 && Number(last)>=10 || /\b(?:GRADE|SCORE)\b|分数|分數/.test(tail))) mark = last
    if (!mark || rows.length >= 24) { omitted++; continue }
    rows.push({code,grade:mark,term})
  }
  return {rows,omitted}
}

function guidance(tier, allowImages, lang) {
  const en = lang==='en', tw=lang==='zh-Hant'
  const start = en ? 'Paste one course and grade per line, such as “ENG 1430 B+”. I’ll show a preview so you can check the term and grades before saving to GPAway.'
    : tw ? '每行貼一門課和成績，例如「ENG 1430 B+」。我會先列出預覽，等你核對學期和成績後再存到 GPAway。'
    : '每行粘贴一门课和成绩，例如“ENG 1430 B+”。我会先列出预览，等你核对学期和成绩后再存到 GPAway。'
  if(tier==='free')return start+(en?' Screenshot uploads are available on Plus and Pro.':tw?'Plus 和 Pro 支援上傳截圖。':'Plus 和 Pro 支持上传截图。')
  const enable=allowImages?'':en?'Enable image uploads in the Privacy Portal first. ':tw?'先在隱私入口開啟圖片授權。':'先在隐私门户开启图片授权。'
  const upload=en?'Use **+** beside the message box to send a clear screenshot. Crop out your name and student ID.':
    tw?'用輸入框旁的「＋」傳送清晰截圖。建議先裁掉姓名和學號。':'用输入框旁的“＋”发送清晰截图。建议先裁掉姓名和学号。'
  const docs=tier==='pro'?(en?' You can also attach a document.':tw?'也可以上傳文件。':'也可以上传文档。'):''
  return enable+upload+docs+'\n\n'+start
}

function missingTranscript(tier,allowImages,lang){
  const files=tier==='pro', screenshot=tier!=='free'&&allowImages
  const en=files?'Attach the transcript with **+** or paste the course codes and grades.':
    screenshot?'Send the transcript screenshot with **+** or paste the course codes and grades.':
      'Paste one course and grade per line, like “ENG 1430 B+”.'
  if(lang==='en')return 'I don’t see the transcript yet. '+en+' I’ll prepare an import preview.'
  const zh=files?'用输入框旁的“＋”附上成绩单，或直接粘贴课号和成绩。':
    screenshot?'用输入框旁的“＋”发成绩单截图，或直接粘贴课号和成绩。':'请每行粘贴一门课和成绩，例如“ENG 1430 B+”。'
  const answer='还没收到成绩单。'+zh+'我会整理成导入预览。'
  return lang==='zh-Hant'?require('../../assets/i18n-zh-hant').toTraditional(answer):answer
}

// References to “this file” and “this screenshot” alone do not imply grades.
// Keep questions about course material on the private attachment chat path.
const recordTopic = /成[绩績]|[绩績][点點]|分[数數]|等第|[课課][号號]|[学學][业業][记紀記][录錄]|\b(?:gpa|grades?|marks?|scores?|results?|report cards?|transcripts?)\b/i
const materialTopic = /大[纲綱]|作[业業]|[讲講][义義]|[课課]件|教材|[课課]程要求|[评評]分[标標][准準]|截止|[缴繳]交|[总總][结結]|[归歸][纳納]|摘要|整理|要[点點]|\b(?:syllabus|syllabi|homework|assignments?|course outline|handouts?|rubrics?|deadlines?|due date)\b/i

// The attachment loader verifies owner, entitlement, consent and contents.
// OCR receives only a bounded preview paired with that attachment in this request.
async function prepare({question,att,scan,lang,tier,allowImages,lookup,history=[]}) {
  const en=lang==='en', tw=lang==='zh-Hant'
  const attached=!!(att.images.length||att.files.length)
  const explicit = edit.test(question)
  if (attached && !explicit && materialTopic.test(question) && !recordTopic.test(question)) return null
  const instruction=explicit && (sheet.test(question) || attached || course.test(question) && parse(question,lookup).rows.length>0 && !/\badd\b/i.test(question))
  const pasted=course.test(question) && (instruction || /[\n;；]/.test(question) && !/(?:算|分析|比较|比較|gpa|compare|calculate)/i.test(question))
  // A request to check the file without saving it can show a temporary card.
  // Do not infer this from a question about automatic imports or grade analysis.
  const noSave=/(?:先|[暂暫][时時])?(?:不要|[别別]|不用)(?:保|[储儲])?存|\b(?:do not|don['’]?t|without)\s+(?:sav(?:e|ing)|stor(?:e|ing))\b/i
  const reviewOnly=attached&&noSave.test(question)&&recordTopic.test(question)&&
    /核[对對]|看看|[预預][览覽]|\b(?:review|check|preview|extract)\b/i.test(question)&&
    reviewAllowed(question.replace(noSave,''))
  if (!reviewOnly&&!reviewAllowed(question)) return null
  if (!attached && !pasted) {
    const uploadHelp=/(?:成[绩績][单單]?|[课課][号號]).{0,10}(?:在?哪[里裡儿兒]?|[从從]哪[里裡]?|怎[么麼])(?:上?[传傳]|[发發送]|[贴貼])/.test(question)
    if (!instruction && !uploadHelp) return null
    const how=uploadHelp||/怎么|怎麼|怎[样樣]|如何|哪里|哪裡|在哪|入口|截图|截圖|\b(?:how|where|screenshot|upload)\b/i.test(question)
    const reply=how?guidance(tier,allowImages,lang):missingTranscript(tier,allowImages,lang)
    // A student asking for the upload control already chose an input method.
    if(uploadHelp||how&&/截图|截圖|上[传傳]入口|\b(?:screenshot|where (?:do|can) i upload)\b/i.test(question))return {reply}
    return require('./matins-grade-sync').offer(reply,question,lang)
  }
  const follow=attached&&/^(?:[这這]是[补補]?[传傳]?[的了]?|[传傳]好了|[补補]上了|here (?:it is|you go)|attached|just uploaded it)[\s.!。！]*$/i.test(question.trim())&&
    /成[绩績][单單]|[导導匯]入成[绩績]|\b(?:transcripts?|report cards?|import (?:my )?grades)\b/i.test(history.findLast(m=>m.role==='user')?.content)
  const request=attached && (follow || sheet.test(question) || /(?:看看|核对|核對|这[个张份]|這[個張份]|read this|check this|what is this)/i.test(question))
  if (!instruction && !pasted && !request) return null
  if (att.images.length>1 || (att.images.length && att.files.length)) return {
    reply:en?'Send one screenshot at a time so you can review each set of grades.':tw?'請一次傳送一張截圖，方便逐份核對。':'请一次发送一张截图，方便逐份核对。'
  }
  const results=[]
  let scanned=false
  if (att.images.length) {
    if (allowImages && ['plus','pro'].includes(tier) && scan?.id===att.images[0].id && require('./study-ocr.cjs').validScan(scan)) {
      const text=await require('./study-ocr.cjs').extractTranscript(scan)
      scanned=true
      results.push(parse(text,lookup))
    }
  } else if (att.files.length) {
    for (const file of att.files) results.push(parse(file.text,lookup))
  } else results.push(parse(question,lookup))
  const rows=results.flatMap(r=>r.rows)
  if (!rows.length) {
    if (!attached && !instruction) return null
    return {scanned,reply:en?'I couldn’t pair the course codes with grades. Paste them one per line, like “ENG 1430 B+”.':
      tw?'課號和成績沒能配對。請每行貼一筆，例如「ENG 1430 B+」。':'课号和成绩没能配对。请每行粘贴一条，例如“ENG 1430 B+”。'}
  }
  const omitted=results.reduce((n,r)=>n+r.omitted,0)+Math.max(0,rows.length-24)
  const card={type:'transcript_draft',rows:rows.slice(0,24),omitted}
  const n=card.rows.length
  const skipped=!omitted?'':en?` ${omitted} more ${omitted===1?'row is':'rows are'} outside the preview.`:
    tw?`另有 ${omitted} 行未列入預覽。`:`另有 ${omitted} 行未列入预览。`
  const reply=en?`Your import draft includes ${n} ${n===1?'course':'courses'}.${skipped} Review the terms and grades below, then confirm to save.`:
    tw?`匯入草稿中有 ${n} 筆成績。${skipped}請核對下方的學期和成績，確認後再儲存。`:`导入草稿中有 ${n} 条成绩。${skipped}请核对下方的学期和成绩，确认后再保存。`
  if(reviewOnly){
    card.reviewOnly=true
    const summary=en?'Check the courses and grades below. Your academic record is unchanged.':
      tw?'請核對下方的課號和成績，學業紀錄未變更。':'请核对下方的课号和成绩，学业记录未变更。'
    return {reply:summary+skipped,card,scanned}
  }
  return {reply,card,scanned}
}
function privateTitle(question,attachments,lang) {
  if (!(attachments || sheet.test(question) || course.test(question) && /[\r\n;；]|导入|匯入|录入|import/i.test(question))) return ''
  return lang==='en'?'Academic records':lang==='zh-Hant'?'學業紀錄':'学业记录'
}
module.exports={prepare,parse,findTerm,grade,privateTitle}
