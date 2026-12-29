(() => {
'use strict'
const fields={
 '商科与经济':'ACCT AD BLAW BUSI ECON FIN GBUS MGS MKT',
 '理学与计算机':'ASTR BCHM BIO CHEM CPS ENV ES FSC GEOL IST MATH METR NSC OCEN PHYS SUST TECH',
 '设计与艺术':'AH ARCH DANC DSN FA GD IND INTD MEDI MUS THE',
 '语言与传播':'ASL CHIN COMM CS ENG ESL FL FREN GERM HEBR HIND ITAL PORT SPAN URDU',
 '人文与社会科学':'ANTH AS BLA GERO GS HIST IDAFS IDEJ IDLAS IDWGS PHIL PS PSY REL SOC SW',
 '教育':'EC EDTC EDUC EMSE GLOB LTED RDG SPED STME URBN',
 '健康与运动':'AT CDD ESHC EXSC HLTH HPE IDHC IDSS NURS OT PED PSRT REC TR YOGA',
 '公共事务与安全':'CJ FS MS PA SECU',
 '通识与跨学科':'GE HON ID INTN MCC PSTU'
}
const fieldEn={
 '商科与经济':'Business and Economics',
 '理学与计算机':'Sciences and Computing',
 '设计与艺术':'Design and Arts',
 '语言与传播':'Languages and Communication',
 '人文与社会科学':'Humanities and Social Sciences',
 '教育':'Education',
 '健康与运动':'Health and Exercise',
 '公共事务与安全':'Public Affairs and Security',
 '通识与跨学科':'General Education and Interdisciplinary'
}
const chinaCatEn={国情:'General Studies',体育:'Physical Education',艺术:'Arts'}
// 判断是否使用英文。
const isEn=()=>Boolean(typeof window!=='undefined'&&window.GPAwayI18n?.isEn?.())
// 判断是否使用繁体。
const isTc=()=>Boolean(typeof window!=='undefined'&&window.GPAwayI18n?.isZhHant?.())
// 转换繁体文本。
const tc=s=>typeof window!=='undefined'&&window.GPAwayI18n?.toTraditional?window.GPAwayI18n.toTraditional(s):(s||'')
// 选择本地化内容。
const loc=s=>isTc()?tc(s):s
// 清理英文文本。
const cleanEn=s=>typeof window!=='undefined'&&window.GPAwayI18n?.cleanEnTitle?window.GPAwayI18n.cleanEnTitle(s):(s||'')
const group=Object.fromEntries(Object.entries(fields).flatMap(([key,codes])=>codes.split(' ').map(c=>[c,key])))
const namesZh={w:'温州肯恩大学',u:'美国肯恩大学'}
const namesEn={w:'Wenzhou-Kean',u:'Kean USA'}
// 归一化输入。
const norm=s=>s.toLowerCase().replace(/[\s*\-]+/g,'')
const international={/* 检查属性是否存在 */ has:id=>/^CNCC\s*1\d{3}$/i.test(id)}
const chinaRows=[
 ["体育","321001","篮球","Beginning Basketball","1"],
 ["体育","321002","排球","Beginning Volleyball","1"],
 ["体育","321003","足球","Soccer","1"],
 ["体育","321004","网球","Tennis","1"],
 ["体育","321005","乒乓球","Pingpong","1"],
 ["体育","321006","瑜伽","Yoga","1"],
 ["体育","321007","有氧健身操","Aerobics","1"],
 ["体育","321008","羽毛球","Badminton","1"],
 ["体育","321009","棒球","Baseball","1"],
 ["体育","321010","定向运动","Orienteering","1"],
 ["体育","321011","女子防身术","Women self-defense technique","1"],
 ["体育","321012","太极拳","Tai Chi","1"],
 ["体育","321013","跆拳道","Taekwondo","1"],
 ["体育","321015","极限飞盘","Ultimate Frisbee","1"],
 ["体育","321016","壁球","Squash","1"],
 ["体育","321017","体适能","Physical Fitness","1"],
 ["体育","321018","游泳（男）","Swimming (male)","1"],
 ["体育","321019","游泳（女）","Swimming(female)","1"],
 ["体育","321020","自由搏击","Free Sparring","1"],
 ["艺术","","吉他","Guitar (Beginning)","1"],
 ["艺术","","茶艺","Chinese Tea Ceremony (Beginning)","1"],
 ["艺术","","花艺","Floral Design","1"],
 ["艺术","","吉他2","Guitar (Intermediate)","1"],
 ["艺术","","茶艺2","Chinese Tea Ceremony (Intermediate)","1"],
 ["艺术","","美妆","Beauty Make-up","1"],
 ["艺术","","尤克里里","Ukulele","1"],
 ["艺术","","普通话语言表达技巧及实践","Mandarin Skills and Practice","1"],
 ["艺术","","播音主持艺术","Broadcasting and Hosting Art","1"],
 ["艺术","","形体艺术","Aerobic Art","1"],
 ["艺术","","音乐鉴赏","Music Appreciation","1"],
 ["艺术","","当代艺术创造","Modern Art Creation","1"],
 ["艺术","","创意美术","Creative Arts","1"],
 ["艺术","","影视鉴赏","Film Appreciation","1"],
 ["艺术","","舞蹈鉴赏","Dance Appreciation","1"],
 ["艺术","","基础芭蕾","Ballet","1"],
 ["艺术","","基础芭蕾2","Ballet (Intermediate)","1"],
 ["艺术","","现代舞","Contemporary Dance","1"],
 ["艺术","","戏剧鉴赏","Drama Appreciation","1"],
 ["艺术","","导演","Directing","1"],
 ["艺术","","摄影","Photography","1"],
 ["艺术","","艺术鉴赏（美术馆方向）","Art Appreciation (Art Museum)","1"],
 ["艺术","","中国舞蹈史","Dance History of China","1"],
 ["艺术","","中国音乐史","Music History of China","1"],
 ["艺术","","西方音乐史","A History of Western Music","1"],
 ["艺术","","中外美术史","Chinese and International Art History","1"],
 ["艺术","","音乐与健康","Music and Health","1"],
 ["艺术","","AI影像创作","AI Filmmaking","1"],
 ["艺术","","多声部流行音乐演唱","Multi-Voice Pop Vocal Performance","1"],
 ["国情","CNCC 2401","辨与思","Arguing and Thinking","3"],
 ["国情","CNCC 2402","我与社会","Social Concerns","3"],
 ["国情","CNCC 2403","古与今","Approaching History","3"],
 ["国情","CNCC 2404","文化传承与国际化","The Inheritance and Internationalization of Chinese Culture","3"],
 ["国情","CNCC 2405","习近平新时代中国特色社会主义思想概论","Xi Jinping Thought on Socialism with Chinese Characteristics for a New Era","3"],
 ["国情","CNCC 2406","形势与政策","Situation and Policies","2"],
 ["国情","CNCC 2507","国家安全教育","National Security Education","1"],
 ["国情","CNCC 1007","汉语一","Chinese I","4"],
 ["国情","CNCC 1008","汉语二","Chinese II","4"],
 ["国情","CNCC 1009","汉语三","Chinese III","4"],
 ["国情","CNCC 1010","汉语四","Chinese IV","4"],
 ["国情","CNCC 1005","中国概况一","China Panorama I","2"],
 ["国情","CNCC 1006","中国概况二","China Panorama II","2"],
 ["国情","CNCC 1011","中国道路与中国模式","China’s Path and China’s Model","2"],
 ["国情","CNCC 1001","辨与思","Arguing and Thinking","2"],
 ["国情","CNCC 1002","我与社会","Social Concerns","2"],
 ["国情","CNCC 1003","古与今","Approaching History","2 to 3"],
 ["国情","CNCC 1004","文化传承与国际化","The Inheritance and Internationalization of Chinese Culture","2 to 3"],
 ["国情","CNCC 1012","习近平新时代中国特色社会主义思想概论","Xi Jinping Thought on Socialism with Chinese Characteristics for a New Era","2"],
 ["国情","CNCC 1013","形势与政策","Situation and Policies","2"]
].map(([subject,id,cn,en,credit])=>({
 subject,id,number:Number(id.match(/\d+/)?.[0]||Infinity),
 w:{cn,en,credit,key:norm([id,cn,en,international.has(id)?'国际学生 international':''].join('|'))}
})).sort((a,b)=>a.number-b.number)
const chinaState={campus:'w',area:'',subject:'',q:'',page:0}
const usState={campus:'w',area:'',subject:'',q:'',page:0}
let pending
// 加载当前数据。
function load(){
 return pending??=fetch('/assets/course-data.json?v=6').then(r=>{
  if(!r.ok)throw Error(r.status)
  return r.json()
 }).then(rows=>{
  const byCode=new Intl.Collator('en',{numeric:true})
  for(const x of rows)x.number=Number(x.id.match(/\d+/)[0])
  rows.sort((a,b)=>Number(b.subject==='ESL')-Number(a.subject==='ESL')||Number(nonCredit(b))-Number(nonCredit(a))||a.number-b.number||byCode.compare(a.id,b.id))
  for(const x of rows)for(const c of ['w','u']){
   const a=x[c]
   if(a)a.key=norm([x.id,a.en,a.cn,...a.variants.flatMap(v=>v.slice(0,2))].join('|'))
  }
  return rows
 }).catch(e=>{pending=null;throw e})
}
// 添加当前条目。
function add(parent,tag,text,cls){
 const e=document.createElement(tag)
 if(cls)e.className=cls
 if(text)e.textContent=text
 parent.append(e)
 return e
}
// 创建按钮。
function btn(p,label,fn){
 const b=add(p,'button',label,'button secondary');b.type='button';b.onclick=fn;return b
}
// 判断是否为非学分课程。
const nonCredit=x=>x.subject==='ESL'&&/仅为校内学分/.test((x.w||x.u).credit)
// 选择显示标题。
function correctedRows(rows,china){
 return window.GPAwayCorrections?.guide(rows,china,window.GPAwayReports?.patches,norm) || rows
}
function displayTitle(r,en){
 return en?(cleanEn(r.en)||r.cn):(loc(r.cn)||r.en)
}

const starsNav=document.getElementById('course-stars')
const translate=(zh,en)=>isEn()?en:loc(zh)
const starsTitle=()=>translate('课程收藏','Course favorites')
const accountKey=()=>window.__gpawayActiveAccount?.keyId
let starsOwner, stars=new Set(), loaded=false
async function starRequest(op,fields={}){
 const owner=accountKey()
 if(!owner?.startsWith('cloud-'))throw Error('membership')
 const token=await window.__gpawayGetAccessToken()
 if(!token||owner!==accountKey())throw Error()
 const r=await fetch('/api/account-status?action=course-notes',{method:'POST',
  headers:{Authorization:'Bearer '+token,'X-GPAway-Account':owner.slice(6),'Content-Type':'application/json'},
  body:JSON.stringify({op,...fields}),signal:AbortSignal.timeout(12000)})
 if(r.status===403)throw Error('membership')
 if(!r.ok)throw Error()
 const data=await r.json()
 if(owner!==accountKey())throw Error()
 return data
}
function openPlansDialog(){
 const btn=document.getElementById('plan-open')
 if(btn)btn.click()
}
function renderFavoritesNotice(container,opts){
 container.replaceChildren()
 const card=add(container,'section','','card cg-favorites-gate')
 const icon=add(card,'span','','cg-favorites-gate-icon')
 icon.setAttribute('aria-hidden','true')
 if(starsNav?.querySelector('svg'))icon.innerHTML=starsNav.querySelector('svg').outerHTML
 const copy=add(card,'div','','cg-favorites-gate-copy')
 add(copy,'h2',opts.title)
 add(copy,'p',opts.description,'muted')
 if(opts.actionLabel&&opts.onAction){
  const actions=add(copy,'div','','cg-favorites-gate-actions')
  const action=btn(actions,opts.actionLabel,opts.onAction)
  action.className=opts.primary?'button primary':'button secondary'
 }
}
function showCourseStarNotice(body,membership,dismiss){
 if(!membership){
  const msg=translate('无法读取或更新收藏，请重试。','Could not update favorites. Try again.')
  if(typeof window.__gpawayAnnounce==='function')window.__gpawayAnnounce(msg)
  return
 }
 let notice=body.querySelector('.cg-star-gate')
 if(!notice){
  notice=document.createElement('div')
  notice.className='cg-star-gate'
  notice.setAttribute('role','status')
  body.prepend(notice)
 }
 notice.replaceChildren()
 const cloud=Boolean(accountKey()?.startsWith('cloud-'))
 add(notice,'span',cloud
  ?translate('课程收藏需要 Plus 或 Pro 会员。','Course favorites require Plus or Pro.')
  :translate('请登录云端账号并升级至 Plus 或 Pro 后收藏课程。','Sign in with a cloud account and upgrade to Plus or Pro to save courses.'))
 if(cloud&&document.getElementById('plan-open')){
  const link=btn(notice,translate('查看会员方案','View plans'),async()=>{
   await dismiss()
   openPlansDialog()
  })
  link.className='cg-star-gate-link'
 }
}
function paintStars(){
 document.querySelectorAll('[data-star-code]').forEach(el=>{
  const on=starsOwner===accountKey()&&stars.has(el.dataset.starCode)
  el.classList.toggle('is-starred',on)
  if(el.classList.contains('cg-star')){
   el.setAttribute('aria-pressed',String(on))
   el.title=on?translate('取消收藏','Remove favorite'):translate('收藏课程','Save course')
   el.setAttribute('aria-label',el.title)
  }
 })
}
async function loadStars(){
 if(starsOwner!==accountKey()){loaded=false;stars.clear();starsOwner=accountKey()}
 const data=await starRequest('list')
 stars=new Set(data.codes)
 loaded=true
 paintStars()
}
function personalCourse(header,code,close,body,dismiss){
 const star=btn(header,'',async()=>{
  star.disabled=true
  try{
   if(!loaded||starsOwner!==accountKey())await loadStars()
   const favorite=!stars.has(code)
   await starRequest('save',{code,favorite})
   if(favorite)stars.add(code)
   else stars.delete(code)
   body.querySelector('.cg-star-gate')?.remove()
   paintStars()
   document.querySelector('[data-stars-list]')?.dispatchEvent(new Event('refresh'))
  }catch(e){showCourseStarNotice(body,e.message==='membership',dismiss)}finally{star.disabled=false}
 })
 star.className='cg-star'
 star.dataset.starCode=code
 star.innerHTML=starsNav.querySelector('svg').outerHTML
 header.insertBefore(star,close)
 paintStars()
}
// 渲染课程卡片（导览与收藏复用同一结构）。
function renderCourseTile(li,x,cs,china,en){
 const r=x[cs[0]],card=btn(li,'',()=>openCourse(x,cs,china))
 card.className='ge-entry cg-tile'
 if(!china){
  card.dataset.starCode=x.id
  card.classList.toggle('is-starred',starsOwner===accountKey()&&stars.has(x.id))
 }
 card.setAttribute('aria-haspopup','dialog')
 add(card,'strong',displayTitle(r,en))
 if(china&&international.has(x.id))add(card,'span',en?'International':loc('国际学生'),'cg-intl')
 const meta=add(card,'span','','ge-course-meta')
 add(meta,'span',r.code||x.id||(en?'Not listed':loc('未收录')),'course-code-block')
 if(!nonCredit(x))add(meta,'span',r.credit?(en?r.credit+(r.credit==='1'?' credit':' credits'):loc(r.credit+' 学分')):(en?'Credits not listed':loc('学分未收录')))
 return card
}
if(starsNav){
 const body=document.querySelector('[data-stars-list]')
 let generation=0
 function localize(){
  starsNav.querySelector('span').textContent=starsTitle()
  document.getElementById('favorites-title').textContent=starsTitle()
 }
 localize()
 window.addEventListener('gpaway:langchange',()=>{
  localize()
  if(!document.getElementById('favorites-page').hidden)window.renderCourseFavorites()
 })
 window.renderCourseFavorites=async()=>{
  const request=++generation
  body.onrefresh=null
  body.textContent=translate('正在加载…','Loading…')
  try{
   await loadStars()
   const rows=correctedRows(await load(),false)
   if(request!==generation||starsOwner!==accountKey())return
   function draw(){
    body.replaceChildren()
    const items=rows.filter(x=>stars.has(x.id))
    if(!items.length){
     add(body,'p',translate('还没有收藏课程。点击课程详情中的星标即可收藏。','No favorites yet. Select the star in course details to save a course.'),'muted')
     return
    }
    const wrap=add(body,'div','','cg')
    const grid=add(wrap,'ul','','ge-grid')
    const en=isEn()
    for(const x of items){
     const cs=['w','u'].filter(c=>x[c])
     const li=add(grid,'li')
     renderCourseTile(li,x,cs,false,en).classList.add('is-starred')
    }
   }
   body.onrefresh=draw
   draw()
  }catch(e){
   if(request!==generation)return
   if(e.message==='membership'){
    const cloud=Boolean(accountKey()?.startsWith('cloud-'))
    renderFavoritesNotice(body,{
     title:translate('课程收藏需要 Plus 或 Pro 会员','Course favorites require Plus or Pro'),
     description:cloud
      ?translate('升级至 Plus 或 Pro 后，可在课程导览中收藏感兴趣的课程，并在此集中查看与管理。','Upgrade to Plus or Pro to bookmark courses from the guide and view them here anytime.')
      :translate('登录云端账号并升级至 Plus 或 Pro 后，即可收藏课程并跨设备同步查看。','Sign in with a cloud account and upgrade to Plus or Pro to save courses and sync them across devices.'),
     actionLabel:cloud&&document.getElementById('plan-open')?translate('查看会员方案','View plans'):'',
     onAction:openPlansDialog,
     primary:true
    })
   }else{
    renderFavoritesNotice(body,{
     title:translate('暂时无法加载课程收藏','Could not load course favorites'),
     description:translate('请检查网络连接后重试。','Check your connection and try again.'),
     actionLabel:translate('重试','Retry'),
     onAction:window.renderCourseFavorites,
     primary:false
    })
   }
  }
 }
 body.addEventListener('refresh',()=>body.onrefresh?.())
}
// 打开课程详情。
function openCourse(x,cs,china){
 const en=isEn(),names=en?namesEn:{w:loc(namesZh.w),u:loc(namesZh.u)}
 const dialog=add(document.getElementById('app-shell'),'dialog','','cg-dialog')
 dialog.setAttribute('aria-labelledby','cg-course-title')
 const header=add(dialog,'header','','dialog-head cg-heading')
 const label=add(header,'div')
 add(label,'span',x[cs[0]].code||x.id||(en?'Code Not Listed':loc('课号未收录')),'kicker')
 const first=x[cs[0]]
 add(label,'h2',displayTitle(first,en)).id='cg-course-title'
 if(!en&&first.cn)add(label,'p',first.en,'muted')
 // 关闭提示。
 async function dismiss(){await window.__gpawayCloseDialog(dialog);dialog.remove()}
 const close=btn(header,'×',dismiss)
 close.className='close'
 const body=add(dialog,'div','','dialog-body')
 close.setAttribute('aria-label',en?'Close course details':loc('关闭课程详情'))
 for(const c of cs){
  const r=x[c],block=add(body,'section','','cg-detail')
  add(block,'strong',names[c])
  const dl=add(block,'dl')
  // 生成单行内容。
  function line(title,value){
   if(!value)return
   add(dl,'dt',title);add(dl,'dd',value)
  }
  if((r.code||x.id)!==(first.code||x.id))line(en?'Course code':loc('课程编号'),r.code||x.id)
  if(r.cn!==first.cn||r.en!==first.en)line(en?'Course Title':loc('课程名称'),en?cleanEn(r.en):[loc(r.cn),r.en].filter(Boolean).join(' / '))
  if(china&&international.has(x.id))line(en?'Audience':loc('适用对象'),en?'International students (2022 cohort and later)':loc('国际学生（自 2022 级起）'))
  if(!nonCredit(x))line(en?'Credits':loc('学分'),r.credit?(en?r.credit:loc(r.credit)):(en?'Not listed':loc('未收录')))
  if(!china){
   const none=/未列先修|明确无先修|未见公开要求/.test(r.review)
   const preVal=none?(en?'None':loc('无')):(en?(r.original||r.pre||'Not listed'):(loc(r.pre)||r.original||loc('未收录')))
   line(en?'Prerequisites':loc('先修条件'),preVal)
   line(en?'Corequisites':loc('同修条件'),en?String(r.co||'').replace(/（/g,' (').replace(/）/g,')'):loc(r.co))
  }
  line(en?'Recent Terms':loc('排课学期'),r.terms?(en?r.terms:loc(r.terms)):(en?'Not listed':loc('未收录')))
 }
 if(!china&&x.id)personalCourse(header,x.id,close,body,dismiss)
 if(window.GPAwayReports){
  const report=btn(body,window.GPAwayReports.feedbackLabel(),()=>window.GPAwayReports.open({
   section:'guide',code:first.code||x.id||'',
   context:[china?loc('中方课程'):cs.map(c=>names[c]).join(' / '),displayTitle(first,en)].join(' · ')
  }))
  report.className='course-report-link'
  report.setAttribute('aria-haspopup','dialog')
 }
 // 处理关闭事件。
 dialog.onclose=()=>dialog.remove()
 // 处理课程指南弹窗点击。
 dialog.onclick=e=>{
  if(e.target!==dialog)return
  const b=dialog.getBoundingClientRect()
  if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dismiss()
 }
 // 处理取消事件。
 dialog.oncancel=e=>{e.preventDefault();dismiss()}
 window.__gpawayOpenDialog(dialog)
}
// 呈现课程指南。
window.renderCourseGuide=async (list,china=false,query='')=>{
 const en=isEn(),names=en?namesEn:{w:loc(namesZh.w),u:loc(namesZh.u)}
 const state=query?{q:query,page:0}:china?chinaState:usState
 const root=document.createElement('div');root.className='cg'
 list.replaceChildren(root)
 root.textContent=en?'Loading course guide…':loc('正在载入课程导览…')
 let rows
 if(!china)loadStars().catch(()=>{})
 try{rows=correctedRows(china?chinaRows:await load(),china)}catch{
  root.textContent=en?'Failed to load course catalog.':loc('课程资料载入失败。')
  btn(root,en?'Retry':loc('重新载入'),()=>window.renderCourseGuide(list,china,query));return
 }
 if(!root.isConnected)return
 root.replaceChildren()
 const finder=add(root,'div','','cg-search')
 finder.setAttribute('role','search')
 const panel=add(root,'section','','card cg-panel')
 if(!china)panel.classList.add('cg-campus')
 const tabs=add(panel,'div','','cg-tabs')
 const buttons={}
 if(china)tabs.classList.add('cg-cn-tabs')
 const tabEntries=china
  ?(en?{all:'All',国情:'General Studies',体育:'Physical Education',艺术:'Arts'}:{all:loc('全部'),国情:loc('国情'),体育:loc('体育'),艺术:loc('艺术')})
  :names
 for(const [key,label] of Object.entries(tabEntries))buttons[key]=btn(tabs,label,()=>{
  if(china)state.subject=key==='all'?'':key
  else Object.assign(state,{campus:key,subject:'',area:''})
  reset()
 })
 for(const b of Object.values(buttons))b.className=''
 if(!china){
  buttons.w.dataset.short=en?'Wenzhou':loc('温肯')
  buttons.u.dataset.short=en?'Union':loc('美肯')
 }
 const search=add(finder,'input')
 search.type='search';search.placeholder=en?'Search by course code or title':loc('搜索课程名称或课号');search.value=state.q
 search.setAttribute('aria-label',en?'Search course guide':loc('搜索课程导览'))
 if(query)finder.remove()
 // 响应输入变化。
 search.oninput=()=>{state.q=search.value;state.page=0;draw(false)}
 const filters=china?document.createElement('div'):add(panel,'div','','cg-filters')
 // 选择当前项。
 function select(key,label,fn){
  const el=add(filters,'select');el.setAttribute('aria-label',label)
  // 响应选择变化。
  el.onchange=()=>{state[key]=el.value;state.page=0;fn()}
  return el
 }
 const area=select('area',en?'Field':loc('学科分类'),()=>{state.subject='';reset()})
 const subject=select('subject',en?'Subject':loc('科目代码'),draw)
 btn(filters,en?'Reset':loc('重置'),()=>{Object.assign(state,{area:'',subject:'',q:''});search.value='';reset()})
 const bar=add(root,'div','','cg-bar')
 const stats=add(bar,'div','','cg-stats');stats.setAttribute('role','status')
 const results=add(root,'div','','cg-results')
 const pager=add(root,'div','','cg-pager')
 // 判断是否可用。
 function available(row){
  return row[state.campus]?[state.campus]:[]
 }
 // 生成可选项。
 function options(el,all,items,value){
  el.replaceChildren(new Option(all,''))
  for(const [key,name] of items)el.add(new Option(name,key))
  el.value=value
 }
 // 重置当前状态。
 function reset(keep=false){
  if(!keep)state.page=0
  for(const [k,b] of Object.entries(buttons))b.setAttribute('aria-pressed',String(k===(china?(state.subject||'all'):state.campus)))
  if(china){draw();return}
  const codes=[...new Set(rows.filter(x=>available(x).length).map(x=>x.subject))]
  options(area,en?'All Fields':loc('全部学科'),Object.keys(fields).filter(k=>codes.some(c=>group[c]===k)).map(k=>[k,en?fieldEn[k]:loc(k)]),state.area)
  options(subject,en?'All Subjects':loc('全部科目'),codes.filter(c=>!state.area||group[c]===state.area).map(c=>[c,c]),state.subject)
  draw()
 }
 let firstDraw=true
 // 绘制当前内容。
 function draw(animate=true){
  const term=norm(state.q),matches=[]
  panel.hidden=!!term
  for(const x of rows){
   if(term){
    const cs=['w','u'].filter(c=>x[c])
    if(cs.some(c=>x[c].key.includes(term)))matches.push([x,cs])
    continue
   }
   if(state.area&&group[x.subject]!==state.area||state.subject&&x.subject!==state.subject)continue
   const cs=available(x)
   if(cs.some(c=>x[c].key.includes(term)))matches.push([x,cs])
  }

  const size=150,total=Math.max(1,Math.ceil(matches.length/size))
  state.page=Math.min(state.page,total-1)
  stats.textContent=en
   ?(term?'Found ':(china?'Chinese-Side':names[state.campus])+' · ')+matches.length.toLocaleString('en-US')+' courses'
   :(term?loc('找到 '):(china?loc('中方课程'):names[state.campus])+' · ')+matches.length.toLocaleString('zh-CN')+loc(' 门课程')
  bar.querySelector('select')?.remove()
  results.replaceChildren();pager.replaceChildren();pager.hidden=true
  results.classList.toggle('cg-no-anim',!animate)
  const w=root.clientWidth||730,cols=w<=289?1:w<=439?2:w<=589?3:w<=819?4:6
  const base=firstDraw?95:0;firstDraw=false
  if(animate)window.__gpawayRevealPanel(results,6)
  if(!matches.length){add(results,'p',en?'No matching courses. Try another keyword or reset filters.':loc('没有匹配的课程，请更换关键词或重置筛选。'),'cg-note');return}
  let grid,last,vRow=0,inGroup=0
  for(const [x,cs] of matches.slice(state.page*size,(state.page+1)*size)){
   const level=Math.floor(x.number/1000)*1000
   const field=china?(en?chinaCatEn[x.subject]||x.subject:loc(x.subject)):nonCredit(x)?(en?'ESL (Non-Credit)':loc('ESL 不计入学分')):x.subject==='ESL'?'ESL':level?(en?level+'-Level':loc(level+'级')):(en?'Introductory':loc('基础级'))
   if(last!==field){
    if(inGroup){vRow+=Math.ceil(inGroup/cols);inGroup=0}
    const section=add(results,'section','','ge-group')
    const h3=add(section,'h3',field)
    h3.style.setProperty('--cg-delay',(base+Math.min(vRow,8)*22)+'ms')
    vRow+=1
    grid=add(section,'ul','','ge-grid')
    last=field
   }
   const li=add(grid,'li')
   li.style.setProperty('--cg-delay',(base+Math.min(vRow+Math.floor(inGroup/cols),9)*22)+'ms')
   inGroup++
   renderCourseTile(li,x,cs,china,en)
  }
  // 移动当前项。
  const move=n=>{state.page+=n;draw();root.scrollIntoView({block:'start'})}
  pager.hidden=total<=1
  if(pager.hidden)return
  // 切换分页选择。
  function pageSelect(host){
   const jump=add(host,'select','','cg-jump')
   jump.setAttribute('aria-label',en?'Jump to page':loc('跳转到页码'))
   for(let n=1;n<=total;n++)jump.add(new Option(n+' / '+total,String(n)))
   jump.value=String(state.page+1)
   // 响应选择变化。
   jump.onchange=()=>move(Number(jump.value)-1-state.page)
  }
  pageSelect(bar)
  btn(pager,en?'Previous':loc('上一页'),()=>move(-1)).disabled=!state.page
  pageSelect(pager)
  btn(pager,en?'Next':loc('下一页'),()=>move(1)).disabled=state.page+1>=total
 }
 reset(true)
 if(!query)window.__gpawayRevealPanel(finder,6)
 window.__gpawayRevealPanel(panel,6)
 window.__gpawayRevealPanel(bar,6)
}
})()