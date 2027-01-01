'use strict'
const {topicsFor,clean}=require('./graduate-index')

// These tags describe taught subjects. They never decide whether an institution
// will award an equivalence or require an applicant to take a particular class.
const skills=[
  ['programming',/programming|coding|python|编程|程序设计|程式設計/,'编程'],
  ['calculus',/\bcalculus\b|微积分/,'微积分'],
  ['linear algebra',/\b(?:linear |matrix )?algebra\b|(?:线性)?代数/,'代数'],
  ['probability',/\bprobability\b|概率|機率/,'概率论'],
  ['statistics',/statistic\w*|统计/,'统计学'],
  ['research methods',/research methods?|研究方法/,'研究方法'],
  ['data structures',/data structures?|数据结构/,'数据结构'],
  ['laboratory',/laboratory|实验/,'实验技能'],
  ['English',/\benglish\b|英语|英文/,'英语'],
  ['linguistics',/linguistic\w*|语言学/,'语言学'],
  ['teaching',/\b(?:teaching|pedagogy|education)\b|教育|教学/,'教学'],
  ['literature',/\bliterature\b|文学/,'文学'],
  ['history',/\bhistory\b|历史/,'历史'],
  ['architecture',/\barchitecture\b|建筑/,'建筑'],
  ['design',/\bdesign\b|设计/,'设计'],
  ['urban planning',/urban (?:planning|design)|城市规划/,'城市规划'],
  ['environmental science',/environment\w*|环境|sustainab\w*|可持续/,'环境科学'],
  ['communications',/\bcommunication\w*\b|传播/,'传播学'],
  ['regression analysis',/regression|回归分析/,'回归分析'],
  ['data analytics',/data analy(?:sis|tics)|数据分析/,'数据分析']
]
function topics(text){
  const value=clean(text).replace(/\bpre ?calculus\b|微积分预备|预备微积分/g,' ')
  const terms=topicsFor(value)
  for(const [term,pattern] of skills)if(pattern.test(value))terms.push(term)
  return new Set(terms)
}
const localized=key=>skills.find(([t])=>t===key)?.[2]
const related={
  'mathematics':['calculus','linear algebra','probability','statistics','regression analysis'],
  'statistics':['calculus','linear algebra','probability','regression analysis','programming'],
  'data science':['statistics','programming','calculus','linear algebra','machine learning','data analytics'],
  'computer science':['programming','data structures','software engineering'],
  'artificial intelligence':['machine learning','programming','probability','statistics','linear algebra'],
  'business analytics':['data analytics','statistics','programming','regression analysis'],
  'financial technology':['programming','calculus','statistics','data analytics','computer science'],
  'quantitative finance':['statistics','probability','programming','linear algebra','calculus'],
  'teaching':['linguistics','literature','research methods'],
  'English':['linguistics','literature'],
  'urban planning':['architecture','design','environmental science'],
  'architecture':['design','urban planning']
}
function adjacent(focus){
  return new Set([...focus].flatMap(t=>related[t]||[]))
}
function labels(keys,L){
  return L(keys.map(localized).join('和'),new Intl.ListFormat('en').format(keys))
}
// Parse explicit "one in each area" wording, preserving grouped subjects.
// Do not turn examples, preferences or alternatives into compulsory courses.
function grouped(item,L){
  if(!/(?:各|每[个個一])(?:领域|方面|类|类别)?(?:至少|须|需|有)?[一1]门|(?:at least )?one (?:university |college |postsecondary )?course in each/i.test(item))return
  if(/\bor\b|或(?:者|任选)|推荐|建议|preferred|recommended/i.test(item))return
  const fields=item.replace(/^.*?(?:in each (?:of )?(?:the following )?(?:\w+ )?(?:areas|subjects|categories|fields)\s*[:：]|[：:])/i,'')
    .split(/[、,，]/).filter(Boolean)
  const groups=fields.map(part=>skills.filter(([,pattern])=>pattern.test(clean(part))).map(([key])=>key))
  const count=item.match(/([二三四五六2-6])(?:类|个领域|个方面)|\b(two|three|four|five|six|[2-6]) (?:areas|subjects|categories|fields)\b/i)
  const raw=count?.[1]||count?.[2]?.toLowerCase()
  const n=Number(raw)||({二:2,三:3,四:4,五:5,六:6,two:2,three:3,four:4,five:5,six:6})[raw]
  if(groups.length<2||n&&groups.length!==n||groups.some(g=>!g.length))return
  const list=groups.map((keys,i)=>{
    const part=fields[i]
    let label=labels(keys,L)
    if(!/linear algebra|线性代数/i.test(part))label=label.replace('linear algebra','algebra')
    if(/初级统计|introductory statistics/i.test(part))label=label.replace(/统计学|statistics/,L('初级统计','introductory statistics'))
    return label
  })
  const entry=L('以下各领域至少一门课程（'+list.join('、')+'）',
    'At least one course in each area ('+list.join(', ')+')')
  return {groups,entry,list}
}
module.exports={topics,adjacent,localized,grouped,labels}
