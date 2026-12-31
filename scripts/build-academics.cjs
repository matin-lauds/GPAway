// Reuse the exact dashboard arithmetic. Only checked-in functions are compiled.
// Each invocation gets its own active major and mutable plan.
const fs=require('node:fs')
const src=fs.readFileSync('assets/core-app.js','utf8').replace(/\r/g,'')
// 按起止标记提取与前端共用的计算逻辑。
function section(from,to){
 const a=src.indexOf(from),b=src.indexOf(to,a+1)
 if(a<0||b<=a) throw Error('Missing dashboard section: '+from)
 return src.slice(a,b)
}
const catalogs=fs.readFileSync('assets/core-bundle.js','utf8').split('const keanMinors =')[0]
const geSource=fs.readFileSync('assets/ge-catalog.js','utf8')
const pairSetup=geSource.slice(geSource.indexOf('const catalogByCode ='),geSource.indexOf('function escapeText'))
if(!pairSetup.includes('course.pair =')) throw Error('Missing paired elective setup')
fs.writeFileSync('api/_lib/dashboard.cjs',[
 "'use strict'",catalogs,
 "const {majors:GPAwayMajors,options:GPAwayMajorOptions,ge}=require('./study-public.json')",
 "const catalog=structuredClone(ge)",pairSetup,
 "const GPAwayGE={find:code=>catalogByCode.get(code)}",
 "const GPAwayTermPlanner=require('../../assets/term-planner-store.js')",
 "module.exports=function dashboard(state){",
 "const keanMinors=require('../../assets/kean-minors.json');const minorPlans=structuredClone(require('./study-public.json').minors)",
 section('function isKeanCourse','\n(() => {'),
 section('  const { plan, findCourse','  const $ ='),
 "Core.useMajor(state.major)",
 "const data=decode(JSON.stringify(state))",
 "Core.useCourseMeta(data)",
 section('  function registrationData','  function pendingElectives'),
 section('  function registrationTermLabel','  function termPicker'),
 section('  function officialCourseTitle','  function gradeSummary'),
 section('  function withRegisteredGrades','  function overviewCard'),
 section('  function studyRows','  function renderStudyAnalysis'),
 section('    function snapshot(','    function sync()'),
 section('  function forecastModel(', '  function applyInlineForecastMode('),
 "function estimate(system,forecastGrades){",
 "const {rows,letters,calculate}=forecastModel(system,forecastGrades)",
 "const {count,value}=calculate()",
 "return {count,value,rows,letters}}",
 "return {data,Core,minorPlans,registrationCourse,studyRows,snapshot,estimate,courseKey,courseFlags}}"
].join('\n'))
