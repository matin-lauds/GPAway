'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {features,normalize}=require('../api/_lib/matins-features')
const {classify}=require('../api/_lib/matins-classifier')
const trainingLabels=['view','schedule','grades','import','study','other']
const privacyLabels=['public','personal']
const referenceLabels=['peer','signed','public']

function dataset(split){
  const labels=split.startsWith('privacy-')?privacyLabels:split.startsWith('reference-')?referenceLabels:trainingLabels
  const lines=fs.readFileSync(path.join(__dirname,'data','matins-'+split+'.txt'),'utf8').trim().split(/\r?\n/)
  const data=lines.filter(line=>line&&!line.startsWith('#')).map(line=>{
    const fields=line.split('|')
    const [label,previous,text]=split==='context'?fields:[fields[0],null,fields[1]]
    if(fields.length!==(split==='context'?3:2)||!labels.includes(label)||!text||
      (split==='context'&&!labels.includes(previous)))throw Error('Invalid row in '+split)
    return previous?{text,label,previous}:{text,label}
  })
  return split==='train'?data.concat(dataset('context')):data
}

// Class-balanced multinomial logistic regression, fit offline without a dependency or randomness.
function train(data,labels=trainingLabels){
  // Group near-identical prefixes when calibrating. Private-context
  // detection has a separate vocabulary distribution and acceptance gate.
  const reference=labels.includes('peer')
  const privacy=reference||labels.includes('personal')
  const lexicalWeight=privacy?1.7:1.45
  const minFrequency=privacy?2:3
  const regularization=privacy?0.00055:0.0012
  const freq=new Map()
  const n=labels.length, counts=labels.map(label=>data.filter(x=>x.label===label).length)
  const rows=data.map(({label,text,previous})=>{
    const tokens=reference?require('../api/_lib/matins-reference').referenceFeatures(text,lexicalWeight):features(text,previous,lexicalWeight)
    for(const k of tokens.keys())freq.set(k,(freq.get(k)||0)+1)
    return {i:labels.indexOf(label),tokens}
  })
  const keys=['bias',...Array.from(freq.keys()).filter(k=>!k.startsWith('~')||freq.get(k)>=minFrequency).sort()]
  const index=new Map(keys.map((k,i)=>[k,i*n]))
  const samples=rows.map(({i,tokens})=>({
    label:i, weight:1/(counts[i]*n),
    input:[[0,1],...Array.from(tokens,([k,v])=>[index.get(k),v]).filter(([offset])=>offset!==undefined)]
  }))
  const weights=new Float64Array(n*keys.length)
  const gradient=new Float64Array(weights.length)
  for(let epoch=0;epoch<500;epoch++){
    gradient.fill(0)
    for(const {label,weight,input} of samples){
      const logits=new Float64Array(n)
      for(const [offset,x] of input)for(let i=0;i<n;i++)logits[i]+=weights[offset+i]*x
      const high=Math.max(...logits)
      let total=0
      for(let i=0;i<n;i++)total+=logits[i]=Math.exp(logits[i]-high)
      for(let i=0;i<n;i++){
        const error=(logits[i]/total-Number(label===i))*weight
        for(const [offset,x] of input)gradient[offset+i]+=error*x
      }
    }
    for(let k=0;k<weights.length;k++)weights[k]-=1.8*(gradient[k]+(k<n?0:regularization*weights[k]))
  }
  const scale=1000
  return {labels,scale,lexicalWeight,weights:Object.fromEntries(keys.map((k,i)=>[k,
    Array.from(weights.slice(i*n,(i+1)*n),x=>Math.round(x*scale)||0)]))}
}
const normalizeRow=t=>normalize(t).replace(/[^\p{L}\p{N}@]+/gu,'')
function measure(model){
  const {labels}=model
  const prefix=labels.includes('personal')?'privacy-':labels.includes('peer')?'reference-':''
  const trained=new Set(dataset(prefix+'train').map(row=>normalizeRow(row.text)))
  const test=dataset(prefix+'eval')
  const errors=[],confusion={}
  for(const {text,label} of test){
    if(trained.has(normalizeRow(text)))throw Error('Overlapping evaluation data: '+text)
    const pred=classify(text,model)
    const row=confusion[label]||=Object.fromEntries(labels.map(l=>[l,0]))
    row[pred.label]++
    if(pred.label!==label)errors.push({text,label,got:pred.label,confidence:+pred.confidence.toFixed(2)})
  }
  return {total:test.length,correct:test.length-errors.length,confusion,errors}
}

if(require.main===module){
  const prefix=process.argv.includes('--reference')?'reference-':process.argv.includes('--privacy')?'privacy-':''
  const dest=path.join(__dirname,'../api/_lib/matins-'+prefix+'weights.json')
  const rows=dataset(prefix+'train')
  const model=train(rows,prefix==='privacy-'?privacyLabels:prefix==='reference-'?referenceLabels:trainingLabels)
  const report=measure(model)
  if(process.argv.includes('--write'))fs.writeFileSync(dest,JSON.stringify(model,null,0)+'\n')
  console.log('training examples',rows.length,'features',Object.keys(model.weights).length)
  console.table(report.confusion)
  console.log('held out',report.correct,'/',report.total)
  if(process.argv.includes('--details'))console.table(report.errors)
}
module.exports={train,measure,dataset,privacyLabels,referenceLabels}
