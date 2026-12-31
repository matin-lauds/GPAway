'use strict'
const pages=require('./study-pages.json')
const {requisites}=require('./study-intent')
const db=require('./study-public.json')
const programs=[...Object.values(db.majors),...db.minors,...require('../../assets/kean-minors.json')]
const vocabulary=('日本 东京大学 京都大学 大阪大学 早稻田大学 日本留学 日语 香港大学 香港中文大学 香港科技大学 新加坡国立大学 南洋理工大学 伦敦大学学院 伦敦政治经济学院 牛津大学 剑桥大学 哥伦比亚大学 纽约大学 耶鲁大学 哈佛大学 斯坦福大学 麻省理工学院 GPA 雅思 托福 tuition deadline 截止 截止时间 入学要求 录取要求 申请要求 研究生申请 硕士 博士 学士 学院 申请材料 先修课 保持学籍 双学位 科研 留学费用 交换生 考研 GRE GMAT IELTS TOEFL SAT QS MBA CFA FRM CPA 英国 美国 香港 新加坡 留学申请 学费 奖学金 招生 申请 截止日期 申请条件 转专业 辅修 专业 绩点 学分 重修 选课 注册 退课 培养方案 学历认证 校历 学历 放假 开学 毕业 课程 先修 考试 实习 交换 留学 研究生 保研 宿舍 图书馆 教务 成绩单 语言要求 托福 雅思 转学 暑期 寒假 秋季 春季 夏季 冬季 通识 体育 免修 缓考 补考 学术诚信 学术警告 排名 校区 竞赛 社团 校车 通知 政策 计算机 金融 数学 物理 化学 人工智能').split(' ')
// 生成标准形式。
const normalized=s=>s.toUpperCase().replace(/[\s*-]/g,'')
// 收集候选文档。
function documents(ctx){
  const refs=ctx.平台资料
  const names=new Set([refs.培养方案,refs.温肯辅修,refs.美肯辅修].flat().map(x=>x?.document).filter(Boolean))
  const codes=refs.课程导览.map(c=>normalized(c.课号)).filter(c=>c&&normalized(ctx.问题).includes(c))
  const keywords=['prerequisite','elective','internship','capstone','gpa','minimum','credits','transfer','residency','writing','calculus','statistics','laboratory'].filter((word,i)=>
    ctx.问题.toLowerCase().includes(word)||ctx.问题.includes(['先修','选修','实习','毕业设计','绩点','最低','学分','转学','驻校','写作','微积分','统计','实验'][i]))
  const hits=[]
  for(const item of programs){
    const file=item.document
    if(!file||!pages[file]) continue
    pages[file].forEach((text,i)=>{
      // These curriculum PDFs predate the current course requirements.
      if(requisites.test(text))return
      const pos=codes.map(c=>normalized(text).indexOf(c)).find(n=>n>=0)
      const relevant=names.has(file)||pos!=null
      const score=(names.has(file)?5:0)+(pos!=null?3:0)+(relevant?keywords.filter(k=>text.toLowerCase().includes(k)).length:0)
      if(!score) return
      const start=Math.max(0,(pos||0)-300)
      hits.push({score,文件:file,页码:i+1,名称:item.name,摘录:text?text.slice(start,start+1700):'扫描件，参见平台已整理的对应辅修课程要求'})
    })
  }
  return hits.sort((a,b)=>b.score-a.score).slice(0,4)
}
// Only public dictionary terms and catalog identifiers may reach the search endpoint.
// 识别招生问题。
function admissions(question,history=[]){
  // 判断所处阶段。
  const stage=q=>/转学|转校|transfer/i.test(q)?'转学':/交换|访学|exchange/i.test(q)?'交换':
    /博士|PhD/i.test(q)?'博士':/硕士|研究生|读研|申研|master|postgraduate/i.test(q)?'研究生':
    /高考|本科新生|申请本科|本科申请|重读本科|申请.+本科(?!生)|本科入学/.test(q)?'本科新生':''
  const last=history.at(-1)?.question||''
  // 确定检索目标。
  const target=q=>/大学|港大|港中文|港科大|牛津|剑桥|HKU|UCL|MIT|留学/i.test(q)
  // 匹配直接结果。
  const direct=q=>target(q)&&/申请|想去|报考|录取|入学|留学|申研/.test(q)&&!/辅修|转专业|奖学金|宿舍/.test(q)
  if(direct(question)) return stage(question)||'待确认'
  if(direct(last)&&(/条件|要求|截止|材料|费用|那我|分数|绩点/.test(question)||stage(question))) return stage(question)||stage(last)||'待确认'
  return ''
}
// 生成检索词。
function searchQuery(ctx){
  const goal=ctx.申请方向||admissions(ctx.问题,ctx.最近对话)
  if(goal==='待确认') return ''
  const q=(ctx.问题+' '+(goal&&!/大学|港大|HKU/i.test(ctx.问题)?ctx.最近对话?.at(-1)?.question||'':'')).replace(/港大|\bHKU\b/gi,'香港大学').replace(/港中文/g,'香港中文大学').replace(/港科大/g,'香港科技大学')
  const terms=[...new Set([...programs.map(p=>p.name.split('（')[0]),...vocabulary])]
    .filter(t=>t&&q.toUpperCase().includes(t.toUpperCase()))
  for(const c of ctx.平台资料.课程导览){
    const name=c.温肯?.名称||c.中方?.名称||c.美肯?.名称
    if(c.课号&&normalized(q).includes(normalized(c.课号))) terms.unshift(c.课号)
    else if(name&&name.length>=2&&q.includes(name)) terms.unshift(name)
  }
  const school=/美肯|美国肯恩/.test(q)?'Kean University':/温肯|温州肯恩|本校|学校|校历|教务/.test(q)?'温州肯恩大学':''
  return [school,goal,...terms.slice(0,8),...(q.match(/\b20[2-3]\d\b/g)||[]).slice(0,1)].filter(Boolean).join(' ')
}
// 按相关性排列来源。
function rankSources(results,ctx,query){
  const ja=/日本|日语|日文|东京|京都|大阪|早稻田|庆应|北海道|名古屋|横滨|神户|九州|Japan|[\u3040-\u30ff]/i.test(ctx.问题+' '+query)
  const schools=[['温州肯恩大学','wku.edu.cn'],['Kean University','kean.edu'],['香港大学','hku.hk'],['香港中文大学','cuhk.edu.hk'],['香港科技大学','hkust.edu.hk'],['新加坡国立大学','nus.edu.sg'],['南洋理工大学','ntu.edu.sg']]
    .filter(([school])=>query.includes(school))
  const seen=new Set()
  const goal=admissions(ctx.问题,ctx.最近对话)
  return results.flatMap(r=>{
    if(typeof r?.url!=='string'||!URL.canParse(r.url)) return []
    const u=new URL(r.url)
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.hostname.endsWith('.invalid')) return []
    u.hash=''
    const title=String(r.title||u.hostname).slice(0,100)
    const text=String(r.content||r.summary||'').slice(0,1800)
    const sample=title+' '+text.slice(0,600)
    if(!ja&&(/\.jp$/i.test(u.hostname)||/\/ja(?:-jp)?\//i.test(u.pathname)||/[\u3040-\u30ff]/.test(title)||(sample.match(/[\u3040-\u30ff]/g)||[]).length>=5)) return []
    if(goal&&goal!=='本科新生'&&/高考|本科新生|内地本科|freshman/i.test([title,r.summary].join(' '))) return []
    const official=schools.some(([,domain])=>u.hostname===domain||u.hostname.endsWith('.'+domain))
    if(schools.length&&!official&&!schools.some(([name])=>sample.includes(name))) return []
    if(seen.has(u.href)) return []
    seen.add(u.href)
    const score=(official?20:0)+(/[\u4e00-\u9fff]/.test(title)?3:0)+query.split(/\s+/).filter(t=>sample.includes(t)).length
    return [{score,source:{title,url:u.href,text,official:official&&u.protocol==='https:',original:Boolean(r.content)}}]
  }).sort((a,b)=>b.score-a.score).slice(0,5).map(r=>r.source)
}
// 搜索学业资料。
async function search(ctx){
  const query=searchQuery(ctx)
  if(!query||/@|\d{7,}/.test(query)) return []
  const res=await fetch('https://api.deepseek.com/v1/tools/search',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(6500),
    headers:{Authorization:'Bearer '+process.env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({query,count:10,need_content:true})
  })
  if(!res.ok) throw Error('Search unavailable')
  return rankSources((await res.json()).results,ctx,query)
}
module.exports={rankSources,search,searchQuery,documents,admissions}
