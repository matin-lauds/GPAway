'use strict'
const str=q=>String(q||'').normalize('NFKC')
const school=/大学|大學|学院|學院|港大|港中大|港科大|牛津|剑桥|劍橋|新国立|新國立|格拉斯哥|\b(?:university|college|hku|cuhk|hkust|ucl|mit|nus|unsw|lse|stanford|oxford|cambridge)\b/i
const application=/硕士|碩士|研究生|博士|读研|讀研|考研|申研|留学|留學|研究士|研究所|GRE|GMAT|IELTS|TOEFL|雅思|托福|录取|錄取|申請|申请|入学|入學|学费|學費|招生|\b(?:msc|mfin|mba|llm|phd|master\w*|graduate|postgraduate|admissions?|apply|tuition|prerequisites?)\b/i
const prep=/先修|前置|背景|准备|準備|修读|修讀|修什么|修什麼|修哪些|选课|選課|补课|補課|课程|課程|\b(?:prerequisites?|courses?|prepar\w*|background|coursework)\b/i
const overviewOnly=q=>{
 const text=str(q)
 return school.test(text)&&!application.test(text)&&!/\bGPA\b|绩点|績點|成绩|成績|我的|本人|我已|先修|前置|选课|選課|费用|費用|条件|條件|要求|交换|交換|转学|轉學|学籍|學籍|毕业|畢業|校历|校曆|教务|教務|课程|課程|课号|課號|学分|學分|学期|學期|学业|學業|规划|規劃|计划|計畫|四年|\b[A-Z]{2,8}[ *-]?\d{4}[A-Z]?\b|\b(?:credits?|course|semester|academic plan|my grades)\b/i.test(text)&&
  (/知道|了解|介绍|介紹|简介|簡介|怎么样|怎麼樣|特色|特点|特點|排名|名气|名氣|优势|優勢|好不好|实力|實力|\b(?:overview|tell me about|know|rank|ranking|what is|how is|strengths?)\b/i.test(text)||text.trim().length<=26)
}
const admissions=q=>application.test(str(q)) || (school.test(str(q)) && prep.test(str(q))&&!/温州肯恩|溫州肯恩|温肯|溫肯|美国肯恩|美國肯恩|\bWKU\b/i.test(str(q)))
const gpaConcept=q=>/什么是|什麼是|是什么意思|是什麼意思|是什么|是什麼|怎么算|怎麼算|如何计算|如何計算|概念|定义|定義|\b(?:what is|what does|how is)\b/i.test(str(q))&&!/我的|本人|我现在|我現在|帮我|幫我|\bmy\b/i.test(str(q))
const gpaOnly=q=>!gpaConcept(q)&&/\bGPA\b|绩点|績點/i.test(str(q))&&!/毕业|畢業|最低|及格|通过|通過|录取|錄取|申请|申請|申研|研究生|硕士|碩士|博士|留学|留學|门槛|門檻|学分缺口|學分缺口|学分进度|學分進度|警告|资格|資格|辅修|輔修|\b(?:minimum|threshold|graduat\w*|admission\w*|eligib\w*|probation|minor|university)\b/i.test(str(q))
const wantsSources=q=>!/不要.{0,5}(?:链接|連結|来源|來源|出处|出處)|no (?:links|sources)/i.test(str(q))&&/出处|出處|来源|來源|官方链接|官方連結|官网链接|官網連結|给.{0,5}链接|給.{0,5}連結|\b(?:source|citation|official link|references?)\b/i.test(str(q))
const wantsRank=q=>/排名|排第|名次|\brank(?:ing)?\b|\bQS\b/i.test(str(q))
const wantsCourses=q=>prep.test(str(q))
const comparison=q=>/对比|對比|比较|比較|(?:有哪些|哪几个|哪幾個|推荐|推薦|有什[么麼]).{0,8}(?:项目|項目|硕士|碩士|学校|學校|方向)|\b(?:compare|list|options|which programs)\b/i.test(str(q))
function allowTool(name,q){
  if(overviewOnly(q))return name==='search_knowledge_and_web'
  if(gpaOnly(q))return !['run_graduation_audit','analyze_grad_admissions'].includes(name)
  return true
}
function instruction(q){
  if(overviewOnly(q))return '\n当前只是院校简介/一般了解；只回答这所学校的简介、特点或明确问到的排名。不要自发分析研究生项目、申请门槛、招生轮次或个人资格。'
  if(gpaOnly(q))return '\n当前仅分析个人 GPA：说当前累计及学期趋势、实际计入绩点的课程和学分权重、主要拖累项与提升建议。不要主动给毕业/专业最低绩点、通过线、申请资格、学业警告或学分缺口；明确问这些时才另行分析。不要自行设定用户没有指定的目标 GPA。'
  return ''
}
module.exports={overviewOnly,admissions,gpaOnly,wantsSources,wantsRank,wantsCourses,comparison,allowTool,instruction}
