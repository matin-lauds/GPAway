// Extract only public, checked-in catalog declarations during the build.
const fs=require('node:fs')
const vm=require('node:vm')
// 提取识别文本。
function extract(file,start,end,expression){
  const src=fs.readFileSync('assets/'+file+'.js','utf8')
  const from=src.indexOf(start),to=end?src.indexOf(end,from):src.length
  if(from<0||to<=from) throw Error('Missing study source '+start)
  return vm.runInNewContext(src.slice(from,to)+'\n;'+expression,{}, {timeout:1000})
}
const source={
 majors:extract('major-plans','const GPAwayMajors',null,'GPAwayMajors'),
 options:extract('major-plans','const GPAwayMajors',null,'GPAwayMajorOptions'),
 minors:extract('minor-plans','const minorPlans',null,'minorPlans'),
 china:extract('guide','const norm=', 'const chinaState','chinaRows'),
 ge:extract('ge-catalog','const groups =','const catalogByCode','Array.from(catalog.values())'),
 chinaCodes:extract('core-app','const courseMetadata =',"for (const system of ['US', 'China'])",'courseMetadata.China'),
 chinaPlan:extract('core-app','const chinaGroups','const semesters','chinaGroups'),
 grades:extract('core-app','const letterPoints','function importProgress','referenceRules'),
 caps:require('../assets/term-planner-store').TERM_CAPS
}
fs.writeFileSync('api/_lib/study-public.json',JSON.stringify(source))

require('./build-academics.cjs')
