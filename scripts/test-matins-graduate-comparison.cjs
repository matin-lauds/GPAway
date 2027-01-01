'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {open}=require('./support/matins-advising.cjs')
const {answer,kind}=require('../api/_lib/matins-graduate-advice')
const {lookupCourseInfo}=require('../api/_lib/ai-tools')
const {grades}=require('../api/_lib/study-public.json')

const fit='I’m looking at FinTech at the University of Vale after graduation. Am I on the right track?'
const compare="Would a Mathematics or Computer Science minor prepare me better for UOV? Compare their requirements and additional credits."
test('a prospective student can move from fit to verified requirements and then to a minor comparison',async t=>{
  const {ask,verifyRequests}=await open(t)
  assert.equal(kind(fit),'admissions')
  const {text}=await ask(fit)
  assert.match(text,/University of Vale/)
  assert.match(text,/right direction/i)
  assert.match(text,/MATH 2415/)
  assert.match(text,/programming/i)
  assert.doesNotMatch(text,/3\.2|confirmed your admission/i)
  assert.equal(verifyRequests.length,0)
  const verified=await ask("Check UOV's official website. Compare my background with admission requirements and preferred qualifications for its Master of Science in Financial Technology programme. What are my gaps?")
  assert.equal(verifyRequests.length,1)
  assert.match(verified.text,/3\.2/)
  assert.match(verified.text,/3\.95/)
  assert.match(verified.text,/programming.*preferred|preferred.*programming/i)
  assert.match(verified.text,/CPS (?:1231|2231)/)
  const comparison=await ask(compare)
  assert.match(comparison.text.split('\n')[0],/\*\*Computer Science\*\*/)
  assert.match(comparison.text,/University of Vale/)
  assert.match(comparison.text,/CPS 1231.*CPS 2231.*CPS 2232.*MATH 2110/s)
  assert.match(comparison.text,/MATH 2415.*MATH 2416/s)
  assert.match(comparison.text,/12 elective credits.*6.*3000/i)
  assert.match(comparison.text,/9 elective credits.*3000/i)
  assert.match(comparison.text,/12 additional credits/i)
  assert.doesNotMatch(comparison.text,/KeanWISE|Summer 20\d\d/)
})

function fixture(marks,planned=[]){
  const records=Object.fromEntries(Object.entries(marks).map(([code,grade])=>[code,{
    status:2,grade,credit:0,confirmed:true,visits:0,minutes:0,requirement:'',notes:''
  }]))
  return {version:1,currentTerm:'0-春季',enrollmentYear:2026,major:'finance',
    US:{records,rules:grades.US},China:{records:{},rules:grades.China},
    registrations:{'0-秋季':Object.keys(records),'1-秋季':planned}}
}
test('the same program and comparison favor quantitative preparation after programming is completed',async t=>{
  const state=fixture({'CPS 1231':'B+','CPS 2231':'A'})
  const {ask}=await open(t,{student:{state,sections:[]}})
  const ready=await ask(fit)
  assert.match(ready.text,/CPS 2231/)
  assert.doesNotMatch(ready.text,/focus next on \*\*programming/)
  const result=await ask(compare)
  assert.match(result.text.split('\n')[0],/\*\*Mathematics\*\*/)
  assert.match(result.text,/16 additional credits/)
})
function minor(marks,planned=[]){
  const state=fixture(marks,planned)
  return answer({question:'For me, compare the requirements and extra credits of Mathematics or Computer Science minors.',
    auth:{env:{},user:{id:'fixture'}},getRawAccountState:async()=>({state}),lookupCourseInfo,lang:'en'})
}

test('workload estimates respect course identity, grade floors and the upper-level elective requirement',async()=>{
  const pending=await minor({'MATH 2400':'A','CPS 1032':'A','CPS 1231':'D'},['MATH 2415'])
  assert.match(pending.reply,/MATH 2400.*elective/i)
  assert.match(pending.reply,/13 additional credits/)
  const math=pending.evidence.minors.find(m=>m.name==='Mathematics')
  assert.deepEqual([math.remaining,math.afterPlan,math.afterOverlap],[20,16,13])
  assert.match(pending.reply,/24 additional credits/)
  assert.match(pending.reply,/CPS 1231.*C\b/i)
  const core=await minor({'CPS 1231':'A','CPS 2231':'B','MATH 2415':'A','MATH 2416':'A','MATH 2400':'A','MATH 2110':'A','MATH 2995':'A'})
  assert.match(core.reply,/MATH 2415.*MATH 2416/)
  assert.match(core.reply,/6 additional credits/)
  assert.match(core.reply,/13 additional credits/)
  assert.doesNotMatch(core.reply,/\b3 additional credits/)
})
test('fit questions must respect off-topic turns and a request not to use the record',()=>{
  assert.equal(kind('Could you check the official website?',[{role:'user',content:fit}]),'admissions')
  assert.equal(kind('Could you check the official website?',[{role:'user',content:fit},{role:'user',content:'What is my GPA?'}]),'')
  assert.equal(kind('Compare my academic background with the entry requirements for the applied physics master’s at Maple University.'),'admissions')
  assert.equal(kind('What are the entry requirements for the applied physics master’s at Maple University?'),'')
  assert.equal(kind('Can I get a list of admission requirements at Maple University?'),'')
  assert.equal(kind('Could you compare admission requirements at two universities for me?'),'')
  assert.equal(kind('I hope to study economics abroad after graduation. Am I on track for a master’s at Birch University?'),'admissions')
  assert.equal(kind('Am I on track to graduate from my university?'),'')
  assert.equal(kind('Am I on track?'), '')
  assert.equal(kind(fit+' Do not use my record.'),'')
})
