'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {toolContent}=require('../api/_lib/matins-tool-context')
const {resolveQuestion}=require('../api/_lib/account-question')
const {prepare}=require('../api/_lib/transcript')

test('A long record preserves the requested attempts, term and newest coursework',()=>{
  const course={side:'US',term:'Fall 2024',status:'已修',credits:3,countsCredits:true,countsGpa:true,grade:'A'}
  const courses=Array.from({length:265},(_,i)=>({...course,code:'BUS '+(1000+i),term:'Fall 2026'}))
  courses.unshift({...course,code:'HIS 2255',grade:'C'}, {...course,code:'BIO 2340',term:'Spring 2025'},
    {...course,code:'HIS 2255',term:'Spring 2025',grade:'B+'})
  const profile={usSummary:{gpa:3.72},courses,currentTerm:'Spring 2027',courseCount:courses.length}
  const content=toolContent('get_student_academic_profile',profile,'Did I retake HIS*2255*W01? What else did I take in Spring 2025?')
  assert.ok(content.length<=12000)
  const data=JSON.parse(content)
  assert.deepEqual(data.usSummary,profile.usSummary)
  const rows=data.courses.map(row=>Object.fromEntries(data.courseColumns.map((k,i)=>[k,row[i]])))
  assert.deepEqual(rows.slice(0,2).map(c=>[c.code,c.grade]),[['HIS 2255','B+'],['HIS 2255','C']])
  assert.equal(rows[2].code,'BIO 2340')
  assert.equal(rows[3].code,'BUS 1264')
  assert.equal(rows.length+data.omittedCourses,courses.length)
  assert.ok(data.omittedCourses>0)
  assert.equal(courses[0].grade,'C')
})

test('A long audit retains the named completed course and unresolved requirements',()=>{
  const audit={usSummary:{remaining:73},met:[{code:'MATH 2416',credits:4}],inProgress:[],
    unmet:Array.from({length:440},(_,i)=>({code:'CPS '+(1000+i),reason:'Additional major requirement'}))}
  const data=JSON.parse(toolContent('run_graduation_audit',audit,'我修的 MATH*2416*W02 和 CPS 1439 算进去了吗？'))
  assert.equal(data.partial,true)
  assert.deepEqual(data.met,audit.met)
  assert.equal(data.usSummary.remaining,73)
  assert.equal(data.unmet[0].code,'CPS 1439')
  assert.ok(data.unmet.length>1)
})

test('Distinguish a History course from requests about another student',()=>{
  for(const q of ['What was my grade in HIS*2255*W01?','Does HIS 2080 count toward my GPA?',
    'HIS 2080 算进我的 GPA 了吗？','我的 HIS 2255 成績如何？']){
    const answer=resolveQuestion(q,{},[],'en')
    assert.equal(answer.reply,undefined,q)
    assert.equal(answer.text,q.normalize('NFKC'))
  }
  for(const q of ['What is his GPA?','Show me HIS 2027 grades','What grade did he get in HIS 2255?',
    'What was his HIS 2080 grade?','他修的 HIS 2080 成績是多少？']){
    assert.ok(resolveQuestion(q,{},[],'en').reply,q)
  }
})

const ask=(question,lang='en',file,history=[])=>prepare({question,lang,history,tier:'pro',allowImages:true,
  att:{images:[],files:file?[{text:file}]:[]},lookup:code=>/^ENG |^HIS /.test(code)})
test('A request for upload instructions differs from an absent attachment or an incomplete import',async()=>{
  const how=await ask('我還沒上傳成績單，怎樣匯入成績並核對學期？','zh-Hant')
  assert.match(how.reply,/每行.*學期/)
  const missing=await ask('Extract the grades from this transcript.')
  assert.match(missing.reply,/don’t see/)
  assert.deepEqual(missing.card,{type:'site_navigation',target:'settings',section:'sync'})
  assert.match(missing.reply,/KeanWISE.*Grades.*extension/i)
  const parsed=await ask('Extract the grades from this transcript.','en','Fall 2027\nENG 1430 A-\nZZZ 9933 B\nHIS 2255 B+')
  assert.match(parsed.reply,/2 courses.*1 more row.*confirm/)
  assert.equal(parsed.card.omitted,1)
  assert.ok(!parsed.card.reviewOnly)
  assert.doesNotMatch(parsed.reply,/extension|KeanWISE/)
})

test('An optional extension shortcut respects manual entry, course questions, and the selected record system',async()=>{
  const {handoff}=require('../api/_lib/matins-navigation')
  const manual=await ask('How can I import my grades without the extension?')
  assert.equal(manual.card,undefined)
  assert.doesNotMatch(manual.reply,/KeanWISE|extension/i)
  const local=await ask('如何导入中方成绩单？','zh')
  assert.doesNotMatch(local.reply,/KeanWISE/)
  assert.equal(local.card,undefined)
  for(const q of ['How do I sync my grades from KeanWISE?','Can I use the browser extension for my grades?',
    '帮我同步一下成绩','我可以不用上传成绩单，直接从 KeanWISE 同步成绩吗？','如何同步美方成績？',
    'KeanWISE 上的成绩能一次带到这里吗？','学校网页上成绩都出了，有没有办法批量搬过来？',
    '成绩都在 KeanWISE，不想一门门输入，怎么办？','How can I get all my grades from KeanWISE in one go?',
    'Can I bring over my final grades in bulk from the student portal?']){
    const result=handoff(q,null,'en')
    assert.equal(result?.card?.section,'sync',q)
    assert.match(result.reply,/KeanWISE.*Grades.*extension.*Import selected/i,q)
  }
  for(const q of ['Check my grades','我已经同步了成绩，帮我看看 GPA。','What grades do I need to keep a 3.8 GPA?',
    'Why did the grade sync fail?','不要通过插件同步成绩，我想手动录入。','同步完后，哪些课还差成绩？',
    'What are all my grades from KeanWISE?','帮我看一下学校网页上所有成绩','Can I export my grades in bulk?']){
    assert.notEqual(handoff(q,null,'zh')?.card?.section,'sync',q)
  }
  assert.match(handoff('Are grades synced automatically from KeanWISE?',null,'en').reply,/manual/i)
  const cn=handoff('中方成绩可以用插件同步吗？',null,'zh')
  assert.match(cn.reply,/中方教务系统.*My Class Schedule.*确认导入/)
  assert.doesNotMatch(cn.reply,/KeanWISE/)
  assert.match(handoff('How can I sync marks from My Class Schedule?',null,'en').reply,/Wenzhou-Kean Portal/)
  assert.match(handoff('手机可以用插件同步成绩吗？',null,'zh').reply,/手机.*粘贴/)
  assert.match(handoff('那用插件呢？',null,'zh',[{role:'user',content:'我有中方成绩。'}]).reply,/My Class Schedule/)
  assert.equal(handoff('那用插件呢？',null,'zh',[{role:'user',content:'怎么导入成绩？'}])?.card?.section,'sync')
  const {forRecord}=require('../api/_lib/matins-grade-sync')
  const suggestion=p=>forRecord(p,'gpa','What is my GPA?','en','No graded credits yet.').card
  assert.equal(suggestion({courses:[],usSummary:{gpa:null}}).section,'sync')
  assert.equal(suggestion({courses:[],usSummary:{gpa:0}}),undefined)
  assert.equal(suggestion({courses:[{grade:'P'}]}),undefined)
  assert.equal(suggestion({}),undefined)
})

test('An attached grade check can be explicitly read-only, without treating a syllabus as a transcript',async()=>{
  const doc='Fall 2027\nENG 1430 A-'
  for(const [lang,q] of [['zh-Hant','這是剛補上的檔案，幫我看看課號和成績對不對，先不要存。'],
    ['zh','帮我核对成绩单，暂时不要保存。'],['en','Check the grades on my transcript. Don’t save anything yet.']]){
    const check=await ask(q,lang,doc)
    assert.equal(check?.card?.reviewOnly,true,q)
    assert.equal(check.card.rows[0].grade,'A-')
    assert.doesNotMatch(check.reply,/confirm|確認|确认/)
  }
  const prior=[{role:'user',content:'How can I import my transcript?'}]
  const now=await ask('Here it is.','en',doc,prior)
  assert.equal(now?.card?.rows[0].code,'ENG 1430')
  assert.equal(await ask('Here it is.','en',doc),null)
  assert.equal(await ask('Check this syllabus for deadlines.','en',doc,prior),null)
  assert.equal(await ask('不要导入，帮我算一下成绩。','zh',doc),null)
})

test('A view-only grade card has no import controls even on an editable account',()=>{
  const fs=require('node:fs'),vm=require('node:vm')
  const src=fs.readFileSync(require.resolve('../assets/ai-workspace.js'),'utf8')
  const part=(from,to)=>src.slice(src.indexOf(from),src.indexOf(to,src.indexOf(from)))
  const code=[part('  function esc(s)','  function safeUrl('),
    part('    const transcriptViews=','    function bindTranscript('),'transcriptCard(card,0,0)'].join('\n')
  const preview=rows=>({terms:['1-秋季'],year:2025,rows:rows.map(r=>({...r,mark:r.grade,term:'1-秋季',existing:'C'}))})
  const render=reviewOnly=>vm.runInNewContext(code,{
    card:{type:'transcript_draft',rows:[{code:'ENG 1430',grade:'B+'}],reviewOnly},
    state:{readOnly:false,messages:[{id:'test'}]},bridge:{transcript:{preview}},
    isEn:()=>true,archiveText:(zh,tw,en)=>en
  })
  const html=render(true)
  assert.match(html,/ENG 1430/)
  assert.match(html,/Fall 2026/)
  assert.match(html,/value="B\+" disabled/)
  assert.doesNotMatch(html,/data-grade-apply|data-grade-undo|data-grade-cancel|Select to replace/)
  assert.match(render(false),/data-grade-apply/)
})
