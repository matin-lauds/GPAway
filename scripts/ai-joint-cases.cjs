'use strict'
// Synthetic KeanWISE replies for the evaluator and unit tests, independent of
// the deployed catalog. A missing reply is different from an empty list.
const requisiteRules={
 'ACCT 2210':['ACCT 2200'],'FIN 3311':['FIN 3310'],'FIN 3380':['FIN 3310'],
 'MATH 2400':['MATH 1000'],'ECON 3020':['ECON 1020','ECON 1021'],'ECON 3021':['ECON 1020'],
 'COMM 3590':['COMM 1402'],'MGS 3100':['MGS 2150'],'MGS 3040':['CPS 1032'],
 'FIN 4300':['FIN 3311 或取得许可'],'GE 1000':null,'FIN 4998':null,
 'MGS 3520':null,'HIST 1062':null,'BLAW 2051':null
}
// 构造学生样本。
function student({year=2,grade='A',active='FIN 3310',dual=true}={}){
 const rules=require('../api/_lib/study-public.json').grades
 const terms={'0-秋季':['GE 1000','MATH 2400','ECON 1021','ENG 1300','ESL 0303'],'0-春季':['ECON 1020','ACCT 2200','COMM 1402','ENG 1430','MGS 2150','MGS 2030']}
 const currentTerm=year+'-秋季'
 // 整理记录。
 const record=(grade,status=2)=>({grade,status,confirmed:true,visits:0,minutes:0,credit:0,requirement:'',notes:''})
 const records=Object.fromEntries(Object.values(terms).flat().map(c=>[c,record(c==='ECON 1020'?grade:'A')]))
 return {major:'finance',version:1,currentTerm,registrations:{...terms,[currentTerm]:[active]},US:{rules:rules.US,records},
 China:{rules:rules.China,records:dual?{history:record('A'),security:record('',1)}:{}}}
}

// 扩展测试用例。
function extend(cases){
 // 添加当前条目。
 const add=(id,q,required,student={},extra=[],session=null)=>{
   const fail=student.grade==='F'
   cases.push({id:'joint-'+id,q,student,session,required:[...required,'在修 FIN 3310','美方已获 '+(fail?32:35)+' 学分,尚缺 '+(fail?88:85),'中方已获 3 学分,尚缺 21'],
     forbidden:['保证录取','自动认定成功','无需核实'],expected:[fail?32:35,fail?88:85,3,21,...extra]})
 }
 for(const [i,[id,req]] of [
  ['ACCT 2210','已满足先修.*ACCT 2200'],['FIN 3311','尚未解锁.*FIN 3310'],
  ['ECON 3020','已满足先修.*ECON 1021'],['ECON 3021','已满足先修.*ECON 1020'],
  ['COMM 3590','已满足先修.*COMM 1402'],['MGS 3100','已满足先修.*MGS 2150'],
  ['FIN 3380','尚未解锁.*FIN 3310'],['MGS 3040','尚未解锁.*CPS 1032']
 ].entries()) add('path'+i,'我下学期能选 '+id+' 吗，怎么安排？',[id+' '+req],{year:1+i%2})
 for(const grade of ['F','D','C+']){
   const low={grade}
   const retry=['ECON 1020 '+grade.replace('+','\\+')+'.*显示重修,计入 '+(grade==='F'?0:3)]
   for(const id of ['ECON 3020','ECON 3021'])
     add(grade+id.slice(-4),'ECON 1020 有重修提示，'+id+' 能选吗？',[...retry,id+(grade==='F'?' 尚未解锁':' 已满足先修')],low,grade==='F'?[0]:[])
 }
 for(const [minor,expected] of [
   ['经济学',['同号必修 ECON 1021、ECON 1020、ECON 3020、ECON 3021','候选 ECON 3200','ECON 3300']],
   ['会计学',['同号必修 ACCT 2200、ACCT 2210','ACCT 3210','ACCT 3220']],
   ['计算机科学',['同号必修暂未匹配','CPS 1231','MATH 2110']]
 ]) for(const [i,end] of ['要额外修哪些课','跟申研如何兼顾','如何兼顾实习和读研'].entries())
    add(minor+i,'我想辅修'+minor+'，'+end+'？',expected,{year:i===0?1:2})
 for(const [i,q] of ['我大三了，四年计划怎么补缺口','我申研想走经济学，建议修什么','跨校交换怎么申请学分认定','如果换方向转专业到经济学，哪些同号课可以核对'].entries())
   add('dual'+i,q,[['先修','毕业'],['项目','统计|数学|编程'],['大纲','审核|审批|认定'],['同号必修','ECON 1021']][i])
 for(const [i,id] of ['GE 1000','FIN 4998','FIN 4300','MGS 3520','HIST 1062','BLAW 2051'].entries())
   add('gap'+i,'帮我核对 '+id+' 的先修链，能选吗？',[id==='FIN 4300'?'FIN 4300.*KeanWISE.*FIN 3311 或.*许可':id+'.*暂时无法从 KeanWISE 核实','教务确认'])
 for(const [i,[q,result]] of [['如果 FIN 3310 拿 C，能选 FIN 3311 吗','模拟 FIN 3310 C 后,美方尚缺 82 学分'],['那 FIN 3310 退课后能选 FIN 3311 吗','模拟 FIN 3310 W 后,美方尚缺 85 学分'],['ECON 1020 重修后拿 B，能选 ECON 3020 吗','模拟 ECON 1020 B 后,美方尚缺 85 学分']].entries()){
   const key='scenario'+i,profile=i===2?{grade:'F'}:{}
   add(key+'a',i===2?'ECON 1020 挂科后选课建议':'我在修 FIN 3310，下一学期能选 FIN 3311 吗？',[i===2?'ECON 1020 F':'FIN 3311 尚未解锁'],profile,i===2?[0]:[],key)
   add(key+'b',q,[result,'模拟下 '+(i===2?'ECON 3020':'FIN 3311')+(i===1?' 尚未解锁':' 已满足先修')],profile,[[82],[],[0,85]][i],key)
 }
}
module.exports={student,extend,requisiteRules}
