const esbuild = require('esbuild')
const fs = require('node:fs')
require('./sync-legal-static.cjs')
require('./build-catalog.cjs')
require('./build-study.cjs')
require('./build-plugin.cjs')

// Only the public credit is available to the browser. No other environment
// values are passed to this entry point.
esbuild.buildSync({
  entryPoints:['api/_lib/site-attribution.js'],bundle:true,minify:true,format:'iife',
  globalName:'GPAwayCreator',outfile:'assets/site-credit.js',charset:'utf8',
  define:{'process.env.GPAWAY_SITE_CREATOR':JSON.stringify(require('../api/_lib/site-attribution').siteCreator())},
  footer:{js:"{const node=document.querySelector('[data-site-creator]');if(node&&GPAwayCreator.siteCreator())node.textContent=' · '+GPAwayCreator.siteCreator()}"}
})

esbuild.buildSync({entryPoints:['assets/cloud-account-entry.js'], bundle:true, minify:true, format:'iife', outfile:'assets/cloud-account.js'})

esbuild.buildSync({
  entryPoints: [require.resolve('sanitize-html')], bundle: true, platform: 'node',
  format: 'cjs', outfile: 'api/_lib/legal-sanitizer.cjs'
})

esbuild.buildSync({
  entryPoints:['assets/glisse-ui.jsx'],bundle:true,minify:true,format:'iife',
  define:{'process.env.NODE_ENV':'"production"'},outfile:'assets/glisse-ui.js'
})
fs.writeFileSync('assets/fonts/welcome-ext.woff2',Buffer.from(fs.readFileSync('scripts/welcome-ext.woff2.b64','ascii').replace(/\s+/g,''),'base64'))
const {createHash}=require('node:crypto')
const hashes=new Map()
// 使用资源摘要生成缓存版本。
function stamp(url,path){
  const file=path.replace(/^\.?\//,'')
  if(!fs.existsSync(file))throw Error('Missing local asset '+file)
  if(!hashes.has(file))hashes.set(file,createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0,12))
  return path+'?v='+hashes.get(file)
}
// 从最终 HTML 生成当前页专属的脚本白名单，保留已有内联动效和事件。
function scriptPolicy(html){
  const clean=html.replace(/<meta id="gp-script-policy"[^>]*>\s*/,'')
  // 浏览器解析 HTML 时把换行统一为 LF。
  const hash=source=>"'sha256-"+createHash('sha256').update(source.replace(/\r\n?/g,'\n')).digest('base64')+"'"
  const scripts=[...clean.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>hash(m[1]))
  const attrs=[...clean.matchAll(/\s+on\w+\s*=\s*"([^"]*)"/gi)].map(m=>hash(m[1]))
  const rules="script-src 'self' "+scripts.join(' ')+"; script-src-attr "+(attrs.length?"'unsafe-hashes' "+attrs.join(' '):"'none'")
  return clean.replace('<head>','<head><meta id="gp-script-policy" http-equiv="Content-Security-Policy" content="'+rules+'">')
}
for(const page of fs.readdirSync('.').filter(file=>file.endsWith('.html'))){
  const html=fs.readFileSync(page,'utf8')
  const stamped=html.replace(/(?<=(?:src|href)=["'])(\.?\/assets\/[\w./-]+\.(?:css|js|zip))(?:\?v=[\w.-]+)?(?=["'])/g,stamp)
  const updated=scriptPolicy(stamped)
  if(html!==updated)fs.writeFileSync(page,updated)
}
