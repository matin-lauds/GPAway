'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {features,quality}=require('../api/_lib/matins-advice-quality')

function examples(split){
  return fs.readFileSync(path.join(__dirname,'data','matins-advice-'+split+'.txt'),'utf8')
    .trim().split(/\r?\n/).filter(row=>row&&!row.startsWith('#')).map(row=>{
      const parts=row.split('|')
      if(parts.length!==3||parts.some(s=>!s.trim()))throw Error('Invalid advice pair')
      return parts
    })
}

// Pairwise logistic loss. Each example compares two ways to advise the same
// student, so the topic and the student's achievements are held constant.
function fit(pairs){
  const diffs=pairs.map(([context,better,worse])=>{
    const a=features(context,better),b=features(context,worse)
    return Object.fromEntries(Object.keys(a).map(key=>[key,a[key]-b[key]]))
  })
  const keys=Object.keys(diffs[0]),w=Object.fromEntries(keys.map(k=>[k,0]))
  for(let epoch=0;epoch<350;epoch++){
    const gradient=Object.fromEntries(keys.map(k=>[k,0]))
    for(const diff of diffs){
      const slope=1/(1+Math.exp(keys.reduce((sum,k)=>sum+w[k]*diff[k],0)))
      for(const k of keys)gradient[k]+=slope*diff[k]
    }
    for(const k of keys)w[k]+=gradient[k]/pairs.length-0.015*w[k]
  }
  return Object.fromEntries(keys.map(k=>[k,+w[k].toFixed(6)]))
}
function evaluate(weights){
  const seen=new Set(examples('train').flat())
  const held=examples('eval')
  if(held.flat().some(s=>seen.has(s)))throw Error('Training and evaluation overlap')
  const correct=held.filter(([context,a,b])=>quality(context,a,weights)>quality(context,b,weights)).length
  return {correct,total:held.length}
}
if(require.main===module){
  const training=examples('train'),weights=fit(training)
  console.log({pairs:training.length,...evaluate(weights),weights})
  if(process.argv.includes('--write'))fs.writeFileSync(path.join(__dirname,'../api/_lib/matins-advice-weights.json'),JSON.stringify(weights)+'\n')
}
module.exports={examples,fit,evaluate}
