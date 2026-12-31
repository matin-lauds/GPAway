'use strict'

// This value is deliberately public on the deployed site. Keep the repository
// and builds without site configuration attributed to the GitHub account.
function siteCreator() {
  const value=String(process.env.GPAWAY_SITE_CREATOR||'').trim()
  return /^[\p{L}][\p{L}\p{M} .·'’-]{0,63}$/u.test(value)?value:''
}

// Only answer complete public introduction questions locally. A sentence
// asking for a person's records must still go through the account resolver.
function creatorReply(question,lang,displayName=siteCreator()) {
  if(typeof question!=='string'||question.length>144)return ''
  const compact=s=>s.normalize('NFKC').toLowerCase().replace(/[\s。.,，?!、]/g,'')
  const q=compact(question)
    .replace(/^(?:(?:你好|您好|请问|請問|能否|可以|请|請|麻烦|麻煩|please|canyou|couldyou|tellme|[用以]一[句行][话話]?(?:回答|[说說]明)?)){1,4}/,'')
    .replace(/(?:[请請]?(?:[用以])?一[句行][话話]?(?:回答|[说說]明|就好|[简簡][单單]回答)?|(?:answer)?inonesentence|please|呢|[吗嗎嘛]|(?<!什)么)$/,'')
  const name=q.replace(/^(?:(?:你|您)?(?:知道|[认認][识識]|了解|介[绍紹]一下|介[绍紹]下)|whois|doyouknow|tellmeabout)/,'')
    .replace(/(?:是[谁誰]|是干什么的|是做什么的|是做什麼的)$/,'')
  const profile=name==='amireux'||name==='matin-lauds'||name==='@matin-lauds'||Boolean(displayName&&name===compact(displayName))
  const product='(?:(?:gpaway|matins)(?:(?:和|与|與|及|跟|and|&)?(?:gpaway|matins))?(?:平台)?|你|你们平台|[这這][个個](?:平台|网站|網站|助手|应用|應用))'
  const verb='(?:做|[开開][发發]|[创創]建|[创創]造|制作|製作|[设設][计計]|[维維][护護]|[编編][写寫])'
  const cn=new RegExp('^(?:'+product+'(?:分[别別])?(?:是)?(?:由)?[谁誰]'+verb+'(?:的|了)?|(?:[谁誰]|哪位)'+verb+'(?:了|的)?'+product+'|'+product+'的?(?:'+verb+'者|作者|[创創]始人)(?:是[谁誰]|叫(?:什么|什麼)(?:名字)?|的?(?:真[实實])?(?:姓名|名字)(?:是(?:什么|什麼))?)?)$')
  const en=/^(?:what(?:is|['’]s)your(?:developer|creator)['’]sname|who(?:made|built|created|developed|maintains|designed)(?:you|gpaway(?:andmatins)?|matins(?:andgpaway)?)|who(?:is|was|are|were)(?:gpaway(?:andmatins)?|matins(?:andgpaway)?|you)(?:made|built|developed|created)by|whois(?:your(?:developer|creator)|(?:the)?(?:developer|creator|author|maintainer)of(?:gpaway|matins)))$/
  if(!profile&&!cn.test(q)&&!en.test(q))return ''
  if(lang==='en')return (displayName||'Amireux (@matin-lauds on GitHub)')+' independently developed GPAway and Matins.'
  if(lang==='zh-Hant')return 'GPAway 和 Matins 由'+(displayName||' Amireux（GitHub 帳號 @matin-lauds）')+'獨立開發。'
  return 'GPAway 和 Matins 由'+(displayName||' Amireux（GitHub 账号 @matin-lauds）')+'独立开发。'
}

module.exports={siteCreator,creatorReply}
