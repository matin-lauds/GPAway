/* The same plain-text renderer runs in the sandboxed preview and in the administrator API. */
;(function (root) {
  'use strict'
  const {SERIF_FONT, DEFAULT_SECURITY_NOTE, escapeHtml: html, renderEmailButton, wrapEmailLayout} =
    typeof module==='object' && module.exports ? require('./mail-layout') : root.GPAwayEmailLayout
  const limits = {subject:120,title:100,summary:150,body:8000,button:32,url:1024}
  const languages=['zh','zh-Hant','en']
  const localeNames={zh:'简体中文','zh-Hant':'繁體中文',en:'English'}
  const copies={
    zh:{subject:'邮件主题',title:'邮件标题',body:'邮件正文将在此处显示。',test:'[测试] ',
      subscription:'您已订阅 GPAway 产品动态与活动通知。',service:'您收到此邮件是因为您的 GPAway 账号涉及本次服务公告。',
      greeting:'尊敬的 GPAway 用户，您好！',note:DEFAULT_SECURITY_NOTE,team:'GPAway 团队',
      disclaimer:'GPAway 是由温州肯恩大学学生构建、面向本校学生的独立学业管理工具，与温州肯恩大学及美国肯恩大学无隶属关系，未获校方授权或背书。',
      automated:'此邮件由系统自动发送（no-reply@gpaway.cn），请勿直接回复。',
      unsubscribe:'退订此类邮件',manage:'管理订阅',textUnsubscribe:'退订或管理订阅 ',help:'如需帮助，请联系 ',period:'。',ad:'广告邮件。'},
    'zh-Hant':{subject:'郵件主旨',title:'郵件標題',body:'郵件正文將在此處顯示。',test:'[測試] ',
      subscription:'您已訂閱 GPAway 產品動態與活動通知。',service:'您收到此郵件是因為您的 GPAway 帳號涉及本次服務公告。',
      greeting:'尊敬的 GPAway 使用者，您好！',note:'GPAway 團隊不會以任何方式向您索取密碼或驗證碼，也不會索取您的學校教務帳號或密碼。',team:'GPAway 團隊',
      disclaimer:'GPAway 是由溫州肯恩大學學生開發的獨立學業管理工具，與溫州肯恩大學及美國肯恩大學無隸屬關係，未獲校方授權或背書。',
      automated:'此郵件由系統自動傳送（no-reply@gpaway.cn），請勿直接回覆。',
      unsubscribe:'取消訂閱此類郵件',manage:'管理訂閱',textUnsubscribe:'取消或管理訂閱 ',help:'如需協助，請聯絡 ',period:'。',ad:'廣告郵件。'},
    en:{subject:'Email subject',title:'Email title',body:'Your email content will appear here.',test:'[Test] ',
      subscription:'You subscribed to GPAway product updates and event notifications.',service:'You are receiving this email because this service notice concerns your GPAway account.',
      greeting:'Dear GPAway user,',note:'The GPAway team will never ask for your password, verification code, or university portal credentials.',team:'The GPAway team',
      disclaimer:'GPAway is an independent academic planning tool built by Wenzhou-Kean University students. It is not affiliated with or endorsed by Wenzhou-Kean University or Kean University.',
      automated:'This automated email was sent by no-reply@gpaway.cn. Please do not reply.',
      unsubscribe:'Unsubscribe from these emails',manage:'Manage subscription',textUnsubscribe:'Unsubscribe or manage your subscription ',help:'For help, contact ',period:'.',ad:'Advertisement.'}
  }
  const linkStyle='color:#782c26;text-decoration:underline;text-underline-offset:3px'
  function safeUrl(raw) {
    if (!/^https:\/\//i.test(raw) || /[\s\\<>"\u0000-\u001f]/.test(raw)) return ''
    try {
      const link=new URL(raw)
      return link.username || link.password || !link.hostname.includes('.') ? '' : link.href
    } catch { return '' }
  }
  function normalizeFields(input,lang,draft) {
    const value={}
    for (const [key,limit] of Object.entries(limits)) {
      const raw=input[key]??''
      if (typeof raw!=='string' || raw.length>limit || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(raw) ||
          (key!=='body' && /[\r\n\t\u2028\u2029]/.test(raw))) throw Error(localeNames[lang]+'邮件字段含有无效字符或超出字数限制。')
      value[key]=raw.replace(/\r\n?/g,'\n').trim()
    }
    if (!draft && lang==='zh' && (!value.subject || !value.body))
      throw Error('简体中文邮件请填写主题和正文。')
    if (!draft && lang==='zh' && !!value.button!==!!value.url) throw Error(localeNames[lang]+'邮件请同时填写按钮文字和链接，或将两项都留空。')
    if (value.url && !safeUrl(value.url)) throw Error(localeNames[lang]+'邮件按钮链接须为完整的 HTTPS 网址。')
    return value
  }
  function normalize(input, draft=false) {
    if (!input || typeof input!=='object' || Array.isArray(input) || !['updates','service'].includes(input.kind) ||
        Object.keys(input).some(k=>!['kind','classification','translations'].includes(k) && !Object.hasOwn(limits,k))) throw Error('邮件格式不正确。')
    const value={kind:input.kind}
    // Existing drafts without the field keep the conservative commercial classification.
    if (input.kind==='updates') {
      const classification=input.classification===undefined ? 'advertising' : input.classification
      if (!['advertising','notice'].includes(classification)) throw Error('请选择有效的订阅邮件性质。')
      value.classification=classification
    } else if (Object.hasOwn(input,'classification')) throw Error('服务公告无需订阅邮件性质。')
    Object.assign(value,normalizeFields(input,'zh',draft))
    if (Object.hasOwn(input,'translations')) {
      const versions=input.translations
      if (!versions || typeof versions!=='object' || Array.isArray(versions) ||
          Object.keys(versions).some(k=>!['zh-Hant','en'].includes(k))) throw Error('邮件语言版本格式不正确。')
      const translations={}
      for (const lang of ['zh-Hant','en']) {
        if (!Object.hasOwn(versions,lang)) continue
        const version=versions[lang]
        if (!version || typeof version!=='object' || Array.isArray(version) ||
            Object.keys(version).some(k=>!Object.hasOwn(limits,k))) throw Error(localeNames[lang]+'邮件版本格式不正确。')
        const fields=normalizeFields(version,lang,draft)
        if (Object.values(fields).some(Boolean)) translations[lang]=fields
      }
      if (Object.keys(translations).length) value.translations=translations
    }
    return value
  }

  function variantFor(input,lang) {
    const selected=languages.includes(lang) ? lang : 'zh'
    const alternative=input.translations?.[selected]
    // Optional, safe but incomplete translations are stored as drafts; never mix a partial version with Chinese.
    if (selected!=='zh' && alternative?.subject && alternative.body && !!alternative.button===!!alternative.url)
      return {...alternative,lang:selected}
    return {...Object.fromEntries(Object.keys(limits).map(k=>[k,input[k]])),lang:'zh'}
  }
  function render(input,{grant,test=false,preview=false,lang='zh'}={}) {
    const mail=normalize(input,preview)
    const variant=variantFor(mail,lang)
    const m={...variant,kind:mail.kind,classification:mail.classification}
    const locale=variant.lang, copy=copies[locale]
    const updates=m.kind==='updates'
    const advertising=updates && m.classification==='advertising'
    // Commercial advertising must retain its Chinese subject label, including test messages.
    const rawSubject=m.subject || copy.subject
    const subjectCore=advertising
      ? rawSubject.replace(/^(?:\s*(?:[\[【(（]\s*(?:AD|广告|廣告)\s*[\]】)）]|(?:AD|广告|廣告)\s*[:：]|(?:AD|广告|廣告)(?=\s)))+\s*/i,'') || copy.subject
      : rawSubject
    const subject=(advertising?'【广告】':'')+(test?copy.test:'')+subjectCore
    const title=m.title || (m.subject && subjectCore) || copy.title
    const summary=m.summary || m.body.replace(/\s+/g,' ').slice(0,100)
    if (updates && !preview && !test && !/^[0-9a-f-]{36}$/i.test(grant||'')) throw Error('缺少退订凭据。')
    const optOut=grant && !preview && !test
      ? 'https://gpaway.cn/assets/mail-unsubscribe.html'+(locale==='zh'?'':'?lang='+locale)+'#'+encodeURIComponent(grant)
      : 'https://privacy.gpaway.cn/portal/email'
    const reason=(advertising?copy.ad+' ':'')+(updates ? copy.subscription : copy.service)
    const greeting=copy.greeting
    const url=safeUrl(m.url)
    const cta=url && m.button
      ? '<tr><td align="left" style="padding:24px 0 0 0">'+renderEmailButton(url,m.button,{external:true})+'</td></tr>'
      : ''
    const copyStyle='font-family:'+SERIF_FONT+'; font-size:16px; line-height:28px; color:#4a3f32; overflow-wrap:anywhere; word-break:break-word; white-space:pre-wrap;'
    const paragraphs=(m.body||copy.body).split(/\n{2,}/)
      .map((s,i,all)=>'<tr><td align="left" style="padding:0 0 '+(i===all.length-1?'0':'16')+'px 0; '+copyStyle+'">'+html(s).replaceAll('\n','<br>')+'</td></tr>').join('')
    const subscription=updates?' <a style="'+linkStyle+'" href="'+html(optOut)+'">'+(test?copy.manage:copy.unsubscribe)+'</a>':''
    const footerStyle='padding:8px 0 0 0; font-family:'+SERIF_FONT+'; font-size:12px; line-height:20px; color:#6f634b;'
    const support='<a style="'+linkStyle+'" href="mailto:support@gpaway.cn">support@gpaway.cn</a>'
    const footerRowsHtml='<tr><td align="left" style="'+footerStyle+'">'+html(reason)+subscription+
      (advertising?' · '+support:'')+'</td></tr>'+
      (updates?'':'<tr><td align="left" style="'+footerStyle+'">'+copy.help+support+copy.period+'</td></tr>')
    const text=[title,updates?'':greeting,m.body,cta?m.button+' '+url:'',copy.note,copy.team,copy.disclaimer,
      updates?'':copy.automated,reason,updates?copy.textUnsubscribe+optOut+(advertising?' · support@gpaway.cn':''):'',
      updates?'':copy.help+'support@gpaway.cn'+copy.period].filter(Boolean).join('\n\n')
    const output=wrapEmailLayout(title,paragraphs+cta,{lang:locale,greeting,securityNote:copy.note,preheader:summary,
      documentTitle:subject,footerRowsHtml,omitGreeting:updates,omitAutoSenderNote:updates})
    return {subject,html:output,text,summary,language:locale}
  }
  const api={normalize,render,limits,languages,localeNames}
  if (typeof module==='object' && module.exports) module.exports=api
  else root.GPAwayCampaignMail=api
})(globalThis)
