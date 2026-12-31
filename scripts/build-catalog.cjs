const fs=require('node:fs'),z=require('node:zlib')
const {catalogCreditRange}=require('../assets/term-planner-store')
let minorCatalog
{
 const data=z.gunzipSync(Buffer.from(fs.readFileSync('scripts/course-catalog.json.gz.b64','ascii'),'base64'))
 if(JSON.parse(data).length!==4553)throw Error('Incomplete catalog')
 minorCatalog=JSON.parse(data).map(({id,subject,w,u})=>({
   code:id,subject,title:(w||u).cn||(w||u).en,en:(w||u).en,
   credits:catalogCreditRange(w||u)?null:Number.parseFloat((w||u).credit),
   campus:w?(u?'两校':'温肯'):'美肯',alias:w&&u?[u.cn,u.en].join(' '):''
 }))
 fs.writeFileSync('assets/course-data.json',data)
}
// Registration records must resolve course IDs before the first page renders.
const {refs,over}=require('./catalog-overrides.json')
const index=new Map(minorCatalog.map(r=>[r.code.replace(/\s/g,''),[r.title,r.credits,r.en]]))
const courseCatalog=Object.fromEntries(refs.map(code=>{
 const row=Object.assign([...(index.get(code.replace(/\s/g,''))||[])],over[code])
 if(!row[0]||(row[1]!==null&&!Number.isFinite(row[1])))throw Error('Invalid course '+code)
 return [code,row]
}))
const minors=JSON.parse(fs.readFileSync('assets/kean-minors.json','utf8'))

const coreApp=fs.readFileSync('assets/core-app.js','utf8')
const i18nBootstrap = `if(typeof window!=='undefined'&&window.GPAwayI18n){
  if(window.GPAwayI18n.isEn?.()){
    const _campus=minorCatalog.map(m=>m?.campus);
    const _cats={};
    if(typeof GPAwayMajors!=='undefined'&&GPAwayMajors){
      for(const [k,m] of Object.entries(GPAwayMajors)){
        _cats[k]=Object.fromEntries(Object.entries(m?.terms||{}).map(([t,rows])=>[t,Array.isArray(rows)?rows.map(r=>r?.[3]):[]]));
      }
    }
    window.GPAwayI18n.applyEnglishCatalog?.(courseCatalog,minorCatalog,keanMinors);
    window.GPAwayI18n.applyEnglishAppPlans?.();
    for(let i=0;i<minorCatalog.length;i++){if(minorCatalog[i]&&_campus[i])minorCatalog[i].campus=_campus[i];}
    if(typeof GPAwayMajors!=='undefined'&&GPAwayMajors){
      for(const [k,m] of Object.entries(GPAwayMajors)){
        for(const [t,rows] of Object.entries(m?.terms||{})){
          if(Array.isArray(rows))for(let i=0;i<rows.length;i++){if(rows[i]&&_cats[k]?.[t]?.[i]!==undefined)rows[i][3]=_cats[k][t][i];}
        }
      }
    }
  } else if(window.GPAwayI18n.isZhHant?.()&&window.GPAwayI18n.toTraditional){
    const _tc=window.GPAwayI18n.toTraditional;
    for(const entry of Object.values(courseCatalog)){if(Array.isArray(entry)&&entry[0])entry[0]=_tc(entry[0]);}
    for(const item of minorCatalog){if(item&&item.title)item.title=_tc(item.title);}
    for(const m of keanMinors){
      if(!m)continue;
      if(m.name)m.name=_tc(m.name);
      if(m.grade)m.grade=_tc(m.grade);
      if(m.note)m.note=_tc(m.note);
      for(const g of m.groups||[]){
        if(g.title)g.title=_tc(g.title);
        if(g.note)g.note=_tc(g.note);
        if(g.rule)g.rule=_tc(g.rule);
        for(const r of g.rows||[]){if(Array.isArray(r)){if(r[1])r[1]=_tc(r[1]);if(r[3])r[3]=_tc(r[3]);}}
      }
    }
    if(typeof GPAwayMajors!=='undefined'&&GPAwayMajors){
      for(const m of Object.values(GPAwayMajors)){
        if(!m)continue;
        if(m.name)m.name=_tc(m.name);
        if(m.college)m.college=_tc(m.college);
        for(const rows of Object.values(m.terms||{})){
          if(Array.isArray(rows))for(const r of rows){if(Array.isArray(r)&&r[1])r[1]=_tc(r[1]);}
        }
      }
    }
    if(typeof minorPlans!=='undefined'&&Array.isArray(minorPlans)){
      for(const m of minorPlans){
        if(!m)continue;
        if(m.name)m.name=_tc(m.name);
        if(m.credits)m.credits=_tc(m.credits);
        for(const g of m.groups||[]){
          if(g.title)g.title=_tc(g.title);
          if(g.note)g.note=_tc(g.note);
          for(const r of g.courses||[]){if(Array.isArray(r)){if(r[1])r[1]=_tc(r[1]);if(r[3])r[3]=_tc(r[3]);}}
        }
      }
    }
  }
}
`;
// If the full Matins workspace is unavailable, keep account handling identical.
const scopeBundle=require('esbuild').buildSync({
  entryPoints:['api/_lib/account-question.js'], bundle:true, minify:true, platform:'browser',
  format:'iife', globalName:'GPAwayQuestion', write:false
}).outputFiles[0].text
fs.writeFileSync('assets/core-bundle.js', 'const courseCatalog = '+JSON.stringify(courseCatalog)+';\nconst minorCatalog = '+JSON.stringify(minorCatalog)+';\nconst keanMinors = '+JSON.stringify(minors)+';\n'+i18nBootstrap+scopeBundle+require('../api/_lib/study-privacy').toString()+';\n'+coreApp)
