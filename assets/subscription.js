(() => {
  // 查询页面元素。
  const $ = id => document.getElementById(id)
  const modal = $('plan-dialog'), page = $('settings-page')
  const phoneLayout = window.matchMedia('(max-width: 760px), (max-height: 520px) and (pointer: coarse)')
  const TIER_RANK = { free: 0, plus: 1, pro: 2 }
  // 渲染政策说明。
  function renderPolicyNote(el){
    const [lead,terms,join,privacy,end]=({
      en:['Read the ','Terms of Service',' and ','Privacy Policy',' to learn how we handle your data.'],
      'zh-Hant':['查看','《服務條款》','與','《隱私權政策》','，了解我們會如何處理你的資料。']
    })[document.documentElement.dataset.lang]||['查看','《服务条款》','与','《隐私权政策》','，了解我们会如何处理你的数据。']
    // 生成链接。
    function link(path,label){
      const a=document.createElement('a')
      a.href='/legal/'+path
      a.target='_blank'
      a.rel='noopener noreferrer'
      a.textContent=label
      return a
    }
    // 生成附加内容。
    const extra=text=>{
      const span=document.createElement('span')
      span.className='notice-full'
      span.textContent=text
      return span
    }
    el.replaceChildren(extra(lead),link('terms',terms),join,link('privacy',privacy),extra(end))
  }
  const policy=document.createElement('p')
  policy.className='data-policy-note'
  policy.dataset.i18nSkip=''
  $('plan-feedback').after(policy)
  renderPolicyNote(policy)
  window.addEventListener('gpaway:langchange',()=>document.querySelectorAll('.data-policy-note').forEach(renderPolicyNote))
  const words = {
    heading:['订阅','訂閱','Subscription'],
    title:['升级订阅','升級訂閱','Upgrade plan'],
    intro:['加入等待名单免费，订阅上线时会通过账号邮箱通知你，不会自动扣费。价格以上线时为准。部分权益仍在开发中，正式上线时以页面实际提供的功能为准。','加入等候名單免費，訂閱上線時會透過帳號信箱通知你，不會自動扣款。價格以上線時為準。部分權益仍在開發中，正式上線時以頁面實際提供的功能為準。','Join for free. We’ll email you at launch. You won’t be charged automatically. Prices may change. Some features are still in development. See this page at launch for final availability.'],
    monthly:['月付','月付','Monthly'], semester:['学期','學期','Semester'],annual:['年付','年付','Annual'],
    units:[['月','学期（5 个月）','年'],['月','學期（5 個月）','年'],['month','semester (5 months)','year']],
    semesterMobile:['学期 · 5 个月','學期 · 5 個月','5 months'],
    popular:['高额度','高額度','High usage'],
    freeTitle:['日常学业管理','日常學業管理','Everyday essentials'],
    plusTitle:['进阶选课规划','進階選課規劃','Smarter planning'],
    proTitle:['深度学业分析','深度學業分析','Deeper analysis'],
    freeIntro:['适合日常学业规划','適合日常學業規劃','For everyday academic planning'],
    plusIntro:['适合经常用 AI 规划选课和申研的同学','適合經常用 AI 規劃選課和申請研究所的同學','For frequent course planning and graduate applications with AI'],
    proIntro:['适合高强度使用 AI 做深度规划的同学','適合高頻率使用 AI 深入規劃的同學','For intensive, in-depth planning with AI'],
    courses:['课程同步、学业规划与辅修对照','課程同步、學業規劃與輔修比對','Course sync, planning and minor comparisons'],
    backup:['GPA 试算、成绩记录与数据备份','GPA 試算、成績紀錄與資料備份','GPA projections, grades and backups'],
    basic:['Matins 基础额度','Matins 基礎額度','Basic Matins allowance'],
    multiple:['Matins 用量为免费版的 # 倍','Matins 用量為免費版的 # 倍','#× the Free Matins allowance'],
    enhanced:['更高的 Matins 额度','更高的 Matins 額度','Higher Matins allowance'],
    calendar:['日历订阅链接有效 # 年','日曆訂閱連結有效 # 年','Calendar link valid for # years'],
    oneTerm:['日历订阅限 1 个学期','日曆訂閱限 1 個學期','Calendar link for one semester'],
    search:['联网搜索与图片识别','網路搜尋與圖片辨識','Web search and image recognition'],
    free:['包含免费计划全部功能','包含免費方案全部功能','Everything in Free'],
    thinking:['思考模式不限档位使用','可使用所有思考強度','All reasoning levels'],
    context:['更长的对话上下文，规划可连续追问','更長的對話脈絡，規劃時可持續追問','Longer context for planning follow-ups'],
    dayHistory:['AI 对话保存 24 小时，到期自动删除','AI 對話保留 24 小時，到期自動刪除','AI chats are deleted automatically after 24 hours'],
    yearHistory:['AI 对话保存 1 年','AI 對話保留 1 年','AI chats saved for 1 year'],
    permanent:['AI 对话永久保存','AI 對話永久保留','Unlimited chat retention'],
    archive:['对话置顶与归档','對話置頂與歸檔','Pin and archive chats'],
    savedCourses:['课程收藏','課程收藏','Course favorites'],
    shortcuts:['收藏 # 个 AI 快捷指令，一键提问','收藏 # 個 AI 快捷指令，一鍵提問','Save up to # AI prompts for one-click use'],
    unlimitedShortcuts:['AI 快捷指令收藏不限数量','AI 快捷指令收藏不限數量','Unlimited saved AI prompts'],
    images:['图片识别次数提高','圖片辨識次數提高','More image recognition requests'],
    alerts:['校内重要日期与自定义截止提醒','校內重要日期與自訂截止提醒','Reminders for key campus dates and custom deadlines'],
    early:['新功能优先体验','優先體驗新功能','Early access to new features'],
    beta:['新功能内测资格','新功能搶先測試資格','Beta access to new features'],
    plus:['包含 Plus 全部功能','包含 Plus 全部功能','Everything in Plus'],
    priority:['无广告，AI 优先响应','無廣告，AI 優先回應','Ad-free with priority AI responses'],
    files:['支持图片与文件分析，额度更高','支援圖片與檔案分析，額度更高','Image and file analysis with higher limits'],
    support:['专属支持，问题优先回复','專屬支援，優先回覆問題','Dedicated support with priority replies'],
    current:['当前计划','目前方案','Current plan'],
    included:['已包含','已包含','Included'],
    join:['加入等待名单','加入等候名單','Join waitlist'],
    cancel:['取消等待名单','取消等候名單','Leave waitlist'],
    loading:['加载中…','載入中…','Loading…'],
    saving:['提交中…','提交中…','Saving…'],
    retry:['操作失败，请重试','操作失敗，請重試','Something went wrong. Retry'],
    changed:['当前计划或等待名单已变更，请刷新后重试。','目前方案或等候名單已變更，請重新整理後再試。','Your plan or waitlist entry changed. Refresh and try again.'],
    refresh:['刷新','重新整理','Refresh'],
    close:['关闭','關閉','Close']
  }
  // 获取界面语言。
  const language = () => document.documentElement.dataset.lang || 'zh'
  // 查找索引。
  const index = () => Math.max(0,['zh','zh-Hant','en'].indexOf(language()))
  // 选择翻译文本。
  const t = (key,arg) => arg===undefined ? words[key][index()] : words[key][index()].replace('#',()=>arg)
  // 创建节点。
  const node = (tag,cls,text) => {
    const el=document.createElement(tag)
    el.className=cls
    if(text!==undefined) el.textContent=text
    return el
  }
  // 创建操作按钮。
  function button(text,action,cls='button secondary'){
    const el=node('button',cls,text)
    el.type='button'
    el.onclick=action
    return el
  }
  let state, stateOwner, busy='', error=false, periods={}, generation=0
  const visiblePlans = () => (state?.plans || []).filter(p => p.id !== 'free' || !phoneLayout.matches)
  // 切换等待状态。
  const waiting = () => state?.waitlist?.status==='waiting' ? state.waitlist.tier : null
  // 发送请求。
  async function request(operation='status',tier){
    const owner=window.__gpawayActiveAccount?.keyId
    if(busy&&stateOwner===owner)return
    if(operation!=='status'&&(!state||stateOwner!==owner))return request()
    const seq=++generation
    const expectedJoinedAt=operation!=='status'&&waiting()?state.waitlist.joined_at:undefined
    stateOwner=owner
    busy=tier||operation
    error=false
    if(operation==='status'){
      state=null
      render()
    }else{
      const controls=$('plan-cards').querySelectorAll('.plan-controls')
      visiblePlans().forEach((p,i)=>controls[i]?.replaceWith(planControls(p)))
    }
    try{
      const token=await window.__gpawayGetAccessToken()
      if(!token||!owner?.startsWith('cloud-')||owner!==window.__gpawayActiveAccount?.keyId)throw Error()
      const response=await fetch('/api/account-status',{
        method:'POST',cache:'no-store',signal:AbortSignal.timeout(12000),
        headers:{'X-GPAway-Account':owner.slice(6),Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({ticket:'subscription',operation,tier,language:language(),expectedJoinedAt})
      })
      const data=await response.json()
      if(seq!==generation||owner!==window.__gpawayActiveAccount?.keyId)return
      if(response.status===409||data?.error==='already_included'){
        state=null
        error=data?.error==='account_changed'?true:'changed'
        return
      }
      if(!response.ok||!data.plans?.length||!data.email)throw Error()
      state=data
    }catch{
      if(seq===generation)error=tier||true
    }finally{
      if(seq===generation){
        busy=''
        if(owner!==window.__gpawayActiveAccount?.keyId){state=null;stateOwner=undefined;error=true}
        render()
      }
    }
  }
  // 生成权益说明。
  function feature(key,p){
    if(key==='standard')return t('basic')
    if(key==='more'||key==='triple')return p.multiple?t('multiple',p.multiple):t('enhanced')
    if(key==='calendar')return p.years?t(key,p.years):t('oneTerm')
    if(key==='shortcuts')return p.shortcutLimit===null?t('unlimitedShortcuts'):t(key,p.shortcutLimit)
    return t(key).replace(/[（(][^（）()]*[）)]/g,'').trim()
  }
  const icons={
    courses:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    backup:'M4 20V10m8 10V4m8 16v-7',
    flash:'M14 2 4 14h7l-1 8 10-12h-7z',
    pro:'M12 2Q12 12 2 12q10 0 10 10 0-10 10-10Q12 12 12 2Z',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    context:'M4 4h16v13H9l-5 4zM8 9h8m-8 4h5',
    priority:'m5 12 7-7 7 7m-14 7 7-7 7 7',
    files:'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.1',
    support:'M3 14v-3a9 9 0 0 1 18 0v5q0 5-8 5M3 11h4v6H3zm14 0h4v6h-4z',
    thinking:'M9 17c0-3-4-4-4-8a7 7 0 1 1 14 0c0 4-4 5-4 8zM10 21h4',
    early:'m4 18 14-14m-11 0h11v11'
  }
  icons.calendar='M3 5h18v16H3zM3 10h18M8 3v4m8-4v4'
  icons.standard=icons.more=icons.flash
  icons.triple=icons.pro
  icons.dayHistory=icons.yearHistory=icons.permanent='M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2'
  icons.images=icons.files
  icons.archive=icons.search
  icons.savedCourses='M6 3h12v18l-6-4-6 4Z'
  icons.shortcuts='M4 5h16v12H9l-5 4ZM8 9l3 2-3 2m5 0h3'
  icons.beta=icons.early
  icons.alerts='M5 11a7 7 0 0 1 14 0v3l2 3H3l2-3ZM10 20q2 3 4 0'

  // 更新价格。
  function updatePrices(){
    const plans = visiblePlans()
    $('plan-cards').querySelectorAll('.plan-card').forEach((el,j)=>{
      const p=plans[j], period=periods[p.id]??1
      if(el.dataset.period===String(period))return
      el.dataset.period=String(period)
      el.querySelectorAll('.auth-tab').forEach((b,i)=>b.setAttribute('aria-pressed',i===period))
      const indicator=el.querySelector('.auth-tab-indicator')
      if(indicator)indicator.style.transform='translateX('+period*100+'%)'
      const price=el.querySelector('.plan-price')
      const amount=p.prices[period]
      const previous=Number(price.dataset.amount)
      price.dataset.amount=amount
      const value=node('span','plan-digits')
      const unit=amount?' / '+t('units')[period]:''
      price.setAttribute('aria-label','¥'+amount+unit)
      price.replaceChildren(node('span','plan-currency','¥'),value,node('small','muted',unit))
      const animate=Number.isFinite(previous)&&previous!==amount&&!matchMedia('(prefers-reduced-motion: reduce)').matches
      const digits=String(amount)
      const oldDigits=String(previous)
      const shrinking=animate&&oldDigits.length>digits.length
      if(shrinking){
        const leading=node('span','plan-digit',oldDigits.slice(0,-digits.length))
        value.append(leading)
        const width=leading.getBoundingClientRect().width
        // 处理动画结束。
        leading.animate([
          {width:width+'px',opacity:1,transform:'translateY(0)'},
          {width:'0px',opacity:0,transform:'translateY(.85em)'}
        ],{duration:320,easing:'cubic-bezier(.2,.65,.24,1)',fill:'forwards'}).onfinish=()=>leading.remove()
      }
      for(const [i,char] of [...digits].entries()){
        const digit=node('span','plan-digit',char)
        value.append(digit)
        if(!animate)continue
        const old=String(previous).at(i-digits.length)||'0'
        if(old===char&&!shrinking)continue
        const direction=amount>previous?1:-1
        const strip=node('span','plan-strip')
        const count=(direction*(Number(char)-Number(old))+10)%10||10
        for(let n=0;n<=count;n++)strip.append(node('span','',String((Number(old)+n*direction+10)%10)))
        digit.replaceChildren(strip)
        strip.style.flexDirection='column'
        if(direction<0)strip.replaceChildren(...Array.from(strip.children).reverse())
        const end='translateY(-'+count+'em)'
        const frames=[{transform:'translateY(0)'},{transform:end}]
        const motion=strip.animate(direction>0?frames:frames.reverse(),{duration:360+45*i,easing:'cubic-bezier(.2,.65,.24,1)'})
        // 处理动画结束。
        motion.onfinish=()=>{digit.textContent=char}
      }
    })
  }
  // 生成套餐控件。
  function planControls(p){
    const current=p.id===state.current, joined=p.id===waiting()
    const included=!current&&(p.id==='free'||(TIER_RANK[p.id]??0)<(TIER_RANK[state.current]??0))
    const covered=current||included
    const label=joined?t('cancel'):current?t('current'):included?t('included'):t('join')
    const action=button(label,()=>request(joined?'cancel':'join',p.id),covered?'button secondary':'button primary')
    action.disabled=Boolean(busy)||(covered&&!joined)
    if(busy===p.id){
      action.setAttribute('aria-label',t('saving'))
      action.setAttribute('aria-busy','true')
      action.replaceChildren(node('span','plan-spinner',''))
    }
    const controls=node('div','plan-controls')
    // 已开通的权益与此前登记的上线通知相互独立。
    if(joined&&covered)controls.append(node('small','muted',t(current?'current':'included')))
    controls.append(action)
    if(error===p.id)controls.append(node('small','muted',t('retry')))
    return controls
  }
  // 构建卡片。
  function card(p){
    const joined=p.id===waiting()
    const el=node('section','card plan-card'+(p.featured?' featured':'')+(joined?' joined':''))
    const heading=node('h3','',p.name[index()])
    if(p.featured)heading.append(node('small','settings-row-sub',t('popular')))
    const tabs=node('div','auth-tabs plan-periods')
    tabs.setAttribute('role','group')
    tabs.ariaLabel=p.name[index()]
    tabs.append(node('span','auth-tab-indicator'))
    Object.keys(state.periods).forEach((key,i)=>{
      const option=button(t(key==='semester'&&phoneLayout.matches?'semesterMobile':key),()=>{periods[p.id]=i;updatePrices()},'auth-tab')
      option.prepend(node('span','plan-option-price','¥'+p.prices[i]))
      tabs.append(option)
    })
    const top=node('div','plan-top')
    top.append(heading)
    if(p.id!=='free')top.append(tabs)
    const price=node('strong','plan-price')
    const list=node('ul','')
    for(const key of p.features){
      if(key==='shortcuts' && phoneLayout.matches)continue
      const item=node('li','')
      const icon=document.createElementNS('http://www.w3.org/2000/svg','svg')
      icon.setAttribute('viewBox','0 0 24 24')
      icon.setAttribute('aria-hidden','true')
      const path=document.createElementNS(icon.namespaceURI,'path')
      path.setAttribute('d',icons[key]||'M4 7l8-4 8 4-8 4zM4 12l8 4 8-4M4 17l8 4 8-4')
      icon.append(path)
      item.append(icon,document.createTextNode(feature(key,p)))
      list.append(item)
    }
    el.append(top,price,node('strong','plan-tagline',t(p.id+'Title')),node('p','muted',t(p.id+'Intro')),list,planControls(p))
    return el
  }
  let animateCards=false
  // 显示套餐卡片。
  function revealCards(){
    if(!animateCards||!modal.open||!state)return
    animateCards=false
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
    modal.querySelectorAll('.plan-card').forEach((el,i)=>el.animate([
      {opacity:0,transform:'translateY(12px) scale(.985)'},
      {opacity:1,transform:'none'}
    ],{duration:340,delay:65*i,easing:'cubic-bezier(.2,.75,.25,1)',fill:'backwards'}))
  }
  // 渲染当前视图。
  function render(){
    $('plan-heading').textContent=t('heading')
    $('plan-open').textContent=$('plan-title').textContent=t('title')
    $('plan-current').textContent=state?.plans.find(p=>p.id===state.current)?.name[index()]||t(error?'retry':'loading')
    $('plan-status').hidden=true
    modal.querySelector('.close').ariaLabel=t('close')
    $('plan-intro').textContent=t('intro')
    $('plan-cards').replaceChildren(...visiblePlans().map(card))
    updatePrices()
    revealCards()
    const feedback=$('plan-feedback')
    feedback.replaceChildren()
    if(error==='changed')feedback.append(node('span','muted',t('changed')),button(t('refresh'),()=>request()))
    if(error===true)feedback.append(button(t('retry'),()=>request(),'button secondary'))
    if(!state&&!error)feedback.textContent=t('loading')
  }
  // 打开套餐详情。
  $('plan-open').onclick=()=>{
    periods={}
    animateCards=true
    // 同一账号的其他设备可能修改了等待名单，或付费期限已经结束。
    if(busy&&stateOwner===window.__gpawayActiveAccount?.keyId)render()
    else request()
    window.__gpawayOpenDialog(modal)
    revealCards()
    modal.querySelector('.dialog-body').scrollTop=0
  }
  modal.addEventListener('click',e=>{
    if(e.target!==modal)return
    const box=modal.getBoundingClientRect()
    if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)window.__gpawayCloseDialog(modal)
  })
  // 同步当前状态。
  function sync(){
    if(page.hidden){
      generation++
      state=null
      stateOwner=undefined
      busy=''
      error=false
      if(modal.open)window.__gpawayCloseDialog(modal)
      render()
    }else request()
  }
  new MutationObserver(sync).observe(page,{attributes:true,attributeFilter:['hidden']})
  const refreshVisible=()=>{if(!document.hidden&&!page.hidden)request()}
  document.addEventListener('visibilitychange',refreshVisible)
  window.addEventListener('pageshow',event=>{if(event.persisted)refreshVisible()})
  window.addEventListener('gpaway:langchange',render)
  phoneLayout.addEventListener('change', () => { if(modal.open) render() })
  render()
  if(!page.hidden)request()
  const shell=$('app-shell')
  // 第三方登录完成后才会还原订阅锚点，在应用可见时消费一次。
  function openFromNotice(){
    if(location.hash!=='#subscription'||shell.hidden||!window.__gpawayActiveAccount||!window.__gpawayOpenDialog)return
    history.replaceState(history.state,'',location.pathname+location.search)
    document.querySelector('nav [data-page="settings"]')?.click()
    $('subscription-row').scrollIntoView({block:'center'})
    $('plan-open').click()
  }
  new MutationObserver(openFromNotice).observe(shell,{attributes:true,attributeFilter:['hidden']})
  window.addEventListener('load',openFromNotice,{once:true})
  window.addEventListener('hashchange',openFromNotice)
})()
