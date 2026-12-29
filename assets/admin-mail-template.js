/* The same plain-text renderer runs in the sandboxed preview and in the administrator API. */
;(function (root) {
  'use strict'
  const limits = {subject:120,title:100,summary:150,body:8000,button:32,url:1024}
  const html = value => String(value).replace(/[&<>"']/g, ch => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[ch])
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
    const serif="Georgia,'Times New Roman','Songti SC',SimSun,serif"
    const sans="Arial,'PingFang SC','Microsoft YaHei',sans-serif"
    const url=safeUrl(m.url)
    const cta=url && m.button ? '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 6px"><tr><td bgcolor="#792d27" style="border-radius:6px"><a href="'+html(url)+'" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 23px;font:600 15px/22px '+sans+';text-decoration:none;color:white">'+html(m.button)+'</a></td></tr></table>' : ''
    const paragraphs=(m.body||'邮件正文将在此处显示。').split(/\n{2,}/)
      .map(s=>'<p style="margin:0 0 16px;white-space:pre-wrap;word-break:break-word">'+html(s).replaceAll('\n','<br>')+'</p>').join('')
    const text=[title,greeting,m.body,cta?m.button+' '+url:'',reason,updates?'退订或管理订阅 '+optOut:'','GPAway · support@gpaway.cn'].filter(Boolean).join('\n\n')
    const output='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>'+html(subject)+'</title></head>'+
      '<body style="margin:0;padding:0;background:#fcf9f2;color:#30261c"><div style="display:none;opacity:0;max-height:0;overflow:hidden;mso-hide:all">'+html(summary)+'</div>'+
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#fcf9f2"><tr><td align="center" style="padding:34px 24px">'+
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:536px;table-layout:fixed"><tr><td style="overflow-wrap:anywhere;word-wrap:break-word">'+
      '<div style="font:normal 32px/42px '+serif+';margin-bottom:30px;letter-spacing:-1px">GPAway</div>'+
      '<h1 style="font:600 25px/1.5 '+serif+';margin:0 0 22px;color:#271f17">'+html(title)+'</h1>'+
      '<div style="font:normal 16px/1.85 '+serif+';color:#44392e"><p style="margin:0 0 12px">'+greeting+'</p>'+paragraphs+'</div>'+cta+
      '<div style="font:normal 12px/1.9 '+sans+';margin-top:34px;padding-top:17px;border-top:1px solid #ded7ca;color:#706253">'+reason+
      (updates?' <a style="'+linkStyle+'" href="'+html(optOut)+'">'+(test?'管理订阅':'退订此类邮件')+'</a>':'')+
      '<br>GPAway 团队 &nbsp;·&nbsp; <a style="'+linkStyle+'" href="mailto:support@gpaway.cn">support@gpaway.cn</a></div>'+
      '</td></tr></table></td></tr></table></body></html>'
    return {subject,html:output,text,summary}
  }
  const api={normalize,render,limits}
  if (typeof module==='object' && module.exports) module.exports=api
  else root.GPAwayCampaignMail=api
})(globalThis)
