/* The same plain-text renderer runs in the sandboxed preview and in the administrator API. */
;(function (root) {
  'use strict'
  const {SERIF_FONT, DEFAULT_SECURITY_NOTE, escapeHtml: html, renderEmailButton, wrapEmailLayout} =
    typeof module==='object' && module.exports ? require('./mail-layout') : root.GPAwayEmailLayout
  const limits = {subject:120,title:100,summary:150,body:8000,button:32,url:1024}
  const linkStyle='color:#782c26;text-decoration:underline;text-underline-offset:3px'
  function safeUrl(raw) {
    if (!/^https:\/\//i.test(raw) || /[\s\\<>"\u0000-\u001f]/.test(raw)) return ''
    try {
      const link=new URL(raw)
      return link.username || link.password || !link.hostname.includes('.') ? '' : link.href
    } catch { return '' }
  }
  function normalize(input, draft=false) {
    if (!input || typeof input!=='object' || Array.isArray(input) || !['updates','service'].includes(input.kind) ||
        Object.keys(input).some(k=>k!=='kind' && !Object.hasOwn(limits,k))) throw Error('邮件格式不正确。')
    const value={kind:input.kind}
    for (const [key,limit] of Object.entries(limits)) {
      const raw=input[key]??''
      if (typeof raw!=='string' || raw.length>limit || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(raw) ||
          (key!=='body' && /[\r\n\t\u2028\u2029]/.test(raw))) throw Error('邮件字段含有无效字符或超出字数限制。')
      value[key]=raw.replace(/\r\n?/g,'\n').trim()
    }
    if (!draft && (!value.subject || !value.body)) throw Error('请填写邮件主题和正文。')
    if (!draft && !!value.button!==!!value.url) throw Error('请同时填写按钮文字和链接，或将两项都留空。')
    if (value.url && !safeUrl(value.url)) throw Error('按钮链接须为完整的 HTTPS 网址。')
    return value
  }

  function render(input,{grant,test=false,preview=false}={}) {
    const m=normalize(input,preview)
    const updates=m.kind==='updates'
    const subject=(updates?'[AD] ':'')+(test?'[测试] ':'')+(m.subject || '邮件主题')
    const title=m.title || m.subject || '邮件标题'
    const summary=m.summary || m.body.replace(/\s+/g,' ').slice(0,100)
    if (updates && !preview && !test && !/^[0-9a-f-]{36}$/i.test(grant||'')) throw Error('缺少退订凭据。')
    const optOut=grant && !preview && !test
      ? 'https://gpaway.cn/assets/mail-unsubscribe.html#'+encodeURIComponent(grant)
      : 'https://privacy.gpaway.cn/portal/email'
    const reason=updates ? '您已订阅 GPAway 产品动态与活动通知。' : '您收到此邮件是因为您的 GPAway 账号涉及本次服务公告。'
    const greeting='尊敬的 GPAway 用户，您好！'
    const url=safeUrl(m.url)
    const cta=url && m.button
      ? '<tr><td align="left" style="padding:24px 0 0 0">'+renderEmailButton(url,m.button,{external:true})+'</td></tr>'
      : ''
    const copyStyle='font-family:'+SERIF_FONT+'; font-size:16px; line-height:28px; color:#4a3f32; overflow-wrap:anywhere; word-break:break-word; white-space:pre-wrap;'
    const paragraphs=(m.body||'邮件正文将在此处显示。').split(/\n{2,}/)
      .map((s,i,all)=>'<tr><td align="left" style="padding:0 0 '+(i===all.length-1?'0':'16')+'px 0; '+copyStyle+'">'+html(s).replaceAll('\n','<br>')+'</td></tr>').join('')
    const subscription=updates?' <a style="'+linkStyle+'" href="'+html(optOut)+'">'+(test?'管理订阅':'退订此类邮件')+'</a>':''
    const footerStyle='padding:8px 0 0 0; font-family:'+SERIF_FONT+'; font-size:12px; line-height:20px; color:#6f634b;'
    const footerRowsHtml='<tr><td align="left" style="'+footerStyle+'">'+html(reason)+subscription+'</td></tr>'+
      '<tr><td align="left" style="'+footerStyle+'">如需帮助，请联系 <a style="'+linkStyle+'" href="mailto:support@gpaway.cn">support@gpaway.cn</a>。</td></tr>'
    const text=[title,greeting,m.body,cta?m.button+' '+url:'',DEFAULT_SECURITY_NOTE,'GPAway 团队',
      'GPAway 是由温州肯恩大学学生构建、面向本校学生的独立学业管理工具，与温州肯恩大学及美国肯恩大学无隶属关系，未获校方授权或背书。',
      '此邮件由系统自动发送（no-reply@gpaway.cn），请勿直接回复。',reason,updates?'退订或管理订阅 '+optOut:'','如需帮助，请联系 support@gpaway.cn。'].filter(Boolean).join('\n\n')
    const output=wrapEmailLayout(title,paragraphs+cta,{greeting,preheader:summary,documentTitle:subject,footerRowsHtml})
    return {subject,html:output,text,summary}
  }
  const api={normalize,render,limits}
  if (typeof module==='object' && module.exports) module.exports=api
  else root.GPAwayCampaignMail=api
})(globalThis)
