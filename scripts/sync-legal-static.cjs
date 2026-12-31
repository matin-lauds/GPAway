const { readFileSync, writeFileSync } = require('node:fs');

// 从 api/_lib/legal-defaults.json 同步最新公开协议至静态页面，确保首屏即展示最新内容，消除先显示旧文案再切换的闪烁。
const legalDefaults = JSON.parse(readFileSync('api/_lib/legal-defaults.json', 'utf8'));
const release=require('../api/_lib/consent-release.json')
if (require('node:crypto').createHash('sha256').update(JSON.stringify(legalDefaults)).digest('hex')!==release.sha256)
 throw Error('Review changes and update the consent release and database allowlist before publishing')
const formatLegalDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'Asia/Shanghai' });

// 将已核准的协议内容同步到静态页面。
function applyLegalBlocks(html, docKey, articleId) {
  const doc = legalDefaults[docKey];
  if (!doc || !doc.blocks) throw new Error('Missing legal defaults for ' + docKey);
  const articleRe = new RegExp('(<article[^>]*id="' + articleId + '"[^>]*>)([\\s\\S]*?)(</article>)');
  if (!articleRe.test(html)) throw new Error('Missing article #' + articleId);
  return html.replace(articleRe, (_, open, body, close) => {
    let next = body;
    if (doc.blocks.intro) {
      next = next.replace(/(<div class="terms-callout">)[\s\S]*?(<\/div>)/, (_, a, b) => a + '\n' + doc.blocks.intro.trim() + '\n' + b);
    }
    for (const [id, content] of Object.entries(doc.blocks)) {
      if (id === 'intro') continue;
      const sectionRe = new RegExp('(<section id="' + id + '"[^>]*>)[\\s\\S]*?(</section>)');
      if (!sectionRe.test(next)) throw new Error('Missing legal section #' + id);
      next = next.replace(sectionRe, (_, a, b) => a + '\n' + content.trim() + '\n' + b);
    }
    if (doc.updated_at) {
      const label = '最后更新：' + formatLegalDate.format(new Date(doc.updated_at));
      next = next.replace(/<p class="terms-doc-meta">[^<]*<\/p>/g, '<p class="terms-doc-meta">' + label + '</p>');
    }
    return open + next + close;
  });
}

let termsHtml = readFileSync('terms.html', 'utf8');
termsHtml = applyLegalBlocks(termsHtml, 'terms', 'panel-terms');
termsHtml = applyLegalBlocks(termsHtml, 'privacy', 'panel-privacy');
writeFileSync('terms.html', termsHtml);

let privacyHtml = readFileSync('privacy.html', 'utf8');
privacyHtml = applyLegalBlocks(privacyHtml, 'portal', 'privacy-policy-article');
writeFileSync('privacy.html', privacyHtml);

let index = readFileSync('index.html','utf8')
let intro=0
index=index.replace(/(<div class="terms-callout">)[\s\S]*?(<\/div>)/g,(_,a,b)=>{
  const key=['terms','privacy'][intro++]
  return a+'\n'+legalDefaults[key].blocks.intro.trim()+'\n'+b
})
if(intro!==2) throw Error('Unexpected agreement layout')
for(const key of ['terms','privacy']){
  for(const [id,html] of Object.entries(legalDefaults[key].blocks)){
    if(id==='intro') continue
    const re=new RegExp('(<section data-legal-block="'+id+'"[^>]*>)[\\s\\S]*?(</section>)')
    if(!re.test(index)) throw Error('Missing agreement section '+id)
    index=index.replace(re,(_,a,b)=>a+'\n'+html.trim()+'\n'+b)
  }
}
const newest=Math.max(...['terms','privacy'].map(k=>Date.parse(legalDefaults[k].updated_at)))
index=index.replace(/<p class="kicker">最后更新：[^<]+/, '<p class="kicker">最后更新：'+formatLegalDate.format(newest))
writeFileSync('index.html',index)
