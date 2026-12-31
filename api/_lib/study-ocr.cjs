'use strict'
// Only fixed-size grayscale pixels. No file decoder, metadata, URLs, or remote language downloads.
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
// 组织配对数据。
function pairs(text){
 const rows=new Map()
 for(const line of text.split(/\r?\n/)){
   const m=line.trim().match(/^([A-Z]{2,7})[ \t*-]*(\d{4}[A-Z]?)[ \t|:]+([A-D][+-]?|F|P|NP|W|I)$/)
   if(!m) continue
   const code=m[1]+' '+m[2]
   if(!require('./study').knownCourse(code)) continue
   if(rows.has(code)&&rows.get(code)!==m[3]) return []
   rows.set(code,m[3])
 }
 return rows.size>24?[]:[...rows]
}
// 识别图片文字。
async function recognize({width,height,gray,transcript}){
 const core=await require('tesseract.js-core/tesseract-core-lstm.wasm.js')({/* 输出识别日志 */ print:()=>{},/* 输出错误信息 */ printErr:()=>{}})
 const file=require.resolve('@tesseract.js-data/eng/4.0.0/eng.traineddata.gz')
 const trained=require('node:zlib').gunzipSync(require('node:fs').readFileSync(file))
 core.FS.writeFile('/eng.traineddata',trained)
 const api=new core.TessBaseAPI()
 if(api.Init('/','eng',1)!==0) throw Error('OCR unavailable')
 api.SetPageSegMode(6)
 const ptr=core._malloc(width*height)
 core.HEAPU8.set(Buffer.from(gray,'base64'),ptr)
 api.SetImage(ptr,width,height,1,width)
 const text=api.GetUTF8Text()
 if(api.MeanTextConf()<70) return []
 if(transcript)return text.slice(0,24000)
 // Re-read duplicated grade glyphs only. Never repair or infer a course identifier.
 const ambiguous=/^([A-Z]{2,7} +\d{4}[A-Z]?) +([A-D]|F|P|W|I)([a-z]) *$/gm
 if(!text.match(ambiguous)) return pairs(text)
 api.SetVariable('tessedit_char_whitelist','ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 +-')
 api.SetImage(ptr,width,height,1,width)
 const second=api.GetUTF8Text()
 const verified=new Map(pairs(second))
 const checked=text.replace(ambiguous,(line,id,g,extra)=>
   extra.toUpperCase()===g&&verified.get(id)===g?id+' '+g:line)
 return pairs(checked)
}
// 提取识别文本。
function validScan(scan) {
 const {width,height,gray}=scan||{}
 return [width,height].every(n=>Number.isInteger(n)&&n>=16&&n<=2000) && width*height<=1500000 &&
    typeof gray==='string' && gray.length===4*Math.ceil(width*height/3) && /^[A-Za-z0-9+/]+=*$/.test(gray) &&
    Buffer.from(gray,'base64').length===width*height
}
function extract(scan,transcript=false){
 if(!validScan(scan)) return Promise.resolve([])
 const {width,height,gray}=scan
 return new Promise(resolve=>{
   const worker=new Worker(__filename,{env:{},workerData:{width,height,gray,transcript}})
   const timer=setTimeout(()=>finish([]),8000)
   // 完成收尾并返回结果。
   function finish(result){
     clearTimeout(timer)
     resolve(result)
     worker.terminate()
   }
   worker.once('message',finish)
   worker.once('error',()=>finish([]))
   worker.once('exit',()=>{clearTimeout(timer);resolve([])})
 })
}
if(!isMainThread&&parentPort&&workerData?.gray) recognize(workerData).then(r=>parentPort.postMessage(r)).catch(()=>parentPort.postMessage([]))
async function extractTranscript(scan) {
  const result=await extract(scan,true)
  return typeof result==='string'?result:''
}
module.exports={extract,extractTranscript,pairs,validScan}
