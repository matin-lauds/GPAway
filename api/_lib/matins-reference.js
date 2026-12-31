
'use strict'
const {normalize,score}=require('./matins-features')

const person=/(?:同[组組]|小?[组組]成[员員]|[团队團隊](?:成[员員]|中其他人)|我旁[边邊]的[人那位]|[这這那](?:名|位|[个個])?(?:人(?![类類])|[男女][生孩]|[同學学]生)|[队隊]友|小[师師][兄弟姐妹])|(?<!相)同(?:[学學](?!期|分)|[室桌事窗伴僚]|[寝寢]室?|班(?!同[学學]))|[学學][长長弟妹姐姊]|[前后後]桌|[课課]代表|班[长長]|我[们們][两兩][个個](?=的|都)|我[们們]?(?:[两兩][个個]人|[俩倆])|室友|舍友|[上下][铺鋪]|[小同][组組][队隊伙搭]|[队隊]友|[组組][员員]|搭[档檔]|夥伴|搭子|[寝寢]室那位|隔壁(?:班|宿舍)的|[座坐]我(?:[前后後旁]|[邻鄰]桌)(?:[面边邊])?(?:那[位个人個]|那哥[们們]|的同[学學])|[組组]友|朋友|好友|[亲親][戚友]|家[人属屬]|[爱愛]人|配偶|老[公婆]|丈夫|妻子|兄弟|姐妹|[堂表][哥弟姐妹兄嫂姊]|([哥弟姐妹姊])\1|(?<=我)[哥弟姐妹兄嫂姊]|[男女](?:友|朋友)|[儿兒]子|女[儿兒]|孩子|[该該]生|(?:我(?:的)?|[这這那][名位个個]|[该該])[学學]生(?![证證号號卡涯]|[時时]代)|他人|[别別]人|其他人|其他[账帳賬]?[户戶号號]|其他用[户戶]|另(?:外)?(?:那|一)?[个個位名](?![课課班]|[学學]期|[时時][间間])|全班|(?<!其)[他她](?:[们們])?/g
const englishPerson=/\b(?:(?:(?:my|a|the|our|another|a different) )?(?:best |lab |fellow |study |group |project )?(?:name twin|friend|roommate|flatmate|housemate|classmate|teammate|roomie|flat mate|lab mate|class mate|buddy|cousin|niece|nephew|brother|sister|son|daughter|child|parent|mother|father|husband|wife|spouse|partner|boyfriend|girlfriend|advisee|pupil)s?|(?:my|a|the|our|another|a different) students?|someone else|somebody else|that (?:kid|girl|boy|guy|student)|(?:another|a different) (?:user|account)|the other (?:student|person|one|account|guy|kid|[a-z]+(?: [a-z]+){0,2}['’]s)|he|she|they|him|his|her|hers|their|theirs)\b/gi

// Build a single subject window for relationship and possessive cues. The
// spelling of an unknown name is intentionally not learned or retained.
function referenceFeatures(input,weight=1,onlyRelated=false){
  const n=normalize(input).replace(/§/g,' ')
  let q=n.replace(/\b(?:fianc[ée]e?|labmate|suitemate|(?:study|project)[- ]group (?:member|partner)|step(?:brother|sister|child)|class-mate|study buddy|team[- ]mate)s?\b/g,'friend')
  q=q.replace(person,'§').replace(englishPerson,'§')
  q=q.replace(/学伴|伙伴|搭挡|邻桌|邻座|小组搭档/g,'§')
  if(onlyRelated&&!q.includes('§'))return
  const tokens=new Map()
  function add(k,v=1){tokens.set(k,v)}
  const peer=q.includes('§')
  if(peer){
    add('relation')
    if(/§(?:的|['’]s)/.test(q))add('holder')
    if(/^(?:帮我|查|我|[请给]我?|[\s,，。]){0,3}§|^(?:what|where|when|which|how|tell me|does|has|did|will|show me|can you|i need|would|is|can|who|can i)\b.{0,32}§/.test(q))add('early')
    if(/§(?:之前|最近|刚刚|也|之前有|以前|曾经|经常|好像|老是|总是)?(?:说|讲|告诉|提|担心|提醒|建议|认为|希望|觉得|劝|问|想知道)|§\s*(?:sa(?:ys?|id)|think|believe|mention|tell|told|recommend|suggest|wonder|ask|remind|advise|swear|want|reckon)/.test(q))add('speaker',1.5)
    if(/不(?:是|用|需要|要|查|想)|别查|只查|不是|排除|\b(?:not|except|instead|ignore|skip|rather than|only|never)\b/.test(q))add('exclude')
  }
  if(/我的|本人|我自己|自己[的本]|我[有在想能昨学被测]|我[这上本下周]|我[的]?账号|帮我[把加排改记]|^(?:我|请帮我|帮我)(?!§)|\b(?:i|mine|me|my)\b/.test(q))add('self')
  if(/我自己|本人|我的|我这边|我的?账号|\b(?:my own|only my|i (?:am|have|got|took|was))\b/.test(q))add('own')
  if(/步骤|规则|指南|政策|一般|公告|公开|说明|方法|规定|流程|如何|怎么|区别|入口|系统|条款|手册|功能|怎么办|什么是|(?:怎么|如何|在哪)用|\b(?:how (?:can|do|does|to)|policy|guide|faq|guidance|usually|directions|explain|requirements|settings|public|school|general|available|mean|handbook)\b/.test(q))add('guidance')
  if(/我的?.{0,8}§|§.{0,6}(?:帮我|替我)|[我§]和[§我]|§.{0,6}我的|\b(?:mine|my)\b.{0,10}§/.test(q))add('mix')
  for(const part of q.match(/[§\p{Script=Han}]+|[a-z]{2,}/gu)||[]){
    if(/^[a-z]/.test(part))add('~'+part,weight)
    else for(let j=1;j<part.length;j++)add('~'+part.slice(j-1,j+1),weight)
  }
  return tokens
}

function referenceHint(text){
  const model=require('./matins-reference-weights.json')
  const tokens=referenceFeatures(text,model.lexicalWeight,true)
  if(!tokens)return
  return {...score(tokens,model),reported:tokens.has('speaker'),guidance:tokens.has('guidance')}
}
module.exports={referenceFeatures,referenceHint,person,englishPerson}
