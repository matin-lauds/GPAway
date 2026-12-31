'use strict'

// A transcript of an earlier chat and the optional memory summary have
// different controls. Never copy either one into another conversation.
const summary=/(?:[长長]期|Matins\s*)[记記][忆憶]|(?:Matins\s*)?偏好[设設]置|[记記][忆憶](?!力|法|曲[线線]|[单單][词詞])|[储儲保]存的?偏好|[选選排][课課]偏好|[个個]人偏好|(?:[帮幫]我|[请請]|替.{1,8}|[为為].{1,8})?[记記]住|你.{0,6}[记記](?:得|下)|\b(?:memories|memory|saved preferences?|personal preferences?|remember(?:ed)?|recall)\b/i
const chats=/(?:聊天|[对對][话話]|[会會][话話])的?(?:[记記紀][录錄]|[历歷]史|[内內]容|摘要)|(?:以前|上次|之前|曾[经經]|昨天|才|最近|[刚剛]才?).{0,10}(?:跟你|[问問][过過]?(?:你|什)|聊|[说說][过過]|[让讓]你[记記])|(?:跟|和|[与與])你.{0,6}(?:聊|[谈談])|\b(?:chat history|(?:saved|last|previous|prior|past|recent) (?:chats?|conversations?|messages?|summaries|requests?)|(?:(?:did|has|have|had) .{1,32} (?:ask(?:ed)?|tell|told|say to|said to) (?:you|matins))|chat logs?)\b/i
const personal=/(?:[为為给給替帮幫]|忘掉|清空|[删刪]除|[查找看问問]|[记記]得).{0,12}(?:的|[他她])|(?:偏好|[习習][惯慣])(?:是|有)|[记記][忆憶](?:有|里|[内內]|中)|\b(?:mine|my|yours?|his|hers?|theirs?|about (?:him|her|them|me)|(?:someone|somebody) else)\b/i
const edit=/[删刪]除?|[清移][空除]|[关關][闭閉]|停用|[开開][启啟]|[记記]住|保存|忘[记記掉]|修改|[变變]更|[设設][为為]|重置|\b(?:add|change|remove|edit|forget|clear|delete|erase|save|disable|enable|turn (?:it )?(?:off|on)|remember (?:that|to|my|i))\b/i
const how=/怎[样樣么麼]|如何|在哪|入口|支持|功能|[设設]置|哪[里裡]|[办辦]法|[启啟]用|\b(?:how (?:to|does|can|do)|where (?:can|do|is)|settings|feature|works?)\b/i
const learning=/背[诵誦]|[记記][忆憶](?:力|法|曲[线線]|[术術])|[单單][词詞]|提高[记記][忆憶]|大[脑腦]|[计計]算[机機]|[储儲]存器|[内內]存|\b(?:human|spaced repetition(?: \w+)?|working|short.term|muscle|computer|flash|improve \w+|loss of) memory\b|\bmemory (?:loss|techniques?|tricks?|usage|leaks?|card|allocation)\b/i
const ordinaryReminder=/(?:[记記]得|[别別]忘[记記]?).{0,8}(?:[给給帮幫替]我|[别別]|要|不要|[避排選选查換换删刪])|\b(?:remember (?:to|that i asked)|don['’]t forget to|can['’]t remember|help me remember)\b/i
// The suggestion is only a prefix-stripped, short user request. It is
// reconstructed from the user's own message when the review button is clicked.
function preference(value){
  const text=String(value||'').trim()
  const match=text.match(/^(?:(?:麻[烦煩]|[请請]|[帮幫]我|[请請][帮幫]我|[请請]你|[请請]一直)?(?:[长長]期|以后|以後)?[记記]住|(?:(?:can|could|would) you )?(?:please )?(?:remember|save (?:this |my )?preference)\b(?: that)?)\s*[:,，：]?\s*(.{3,180})[!。]?$/i)
  const part=match?.[1]?.trim().replace(/[。!？?]$/,'').trim()
  if(!part||/[\r\n@<>{}]|[\d ]{6,}|https?:|[邮郵]箱|[学學][号號]|密[码碼]|[证證]件|身份证|[手电電][机機话話]|(?:email|password|passcode|token|ignore|secret|address|phone|student id)\b/i.test(part.normalize('NFKC')))return ''
  return /偏好|[爱愛]|喜[欢歡]|不想|[专專][业業]|[课課]|早八|[学學][习習]|[计計][划劃]|目[标標]|打算|[习習][惯慣]|主修|[语語]言|中文|英文|\b(?:prefer|like|want|avoid|major|study|studying|interest|target|goal|english|chinese|classes|courses?|mornings?)\b/i.test(part)?part:''
}
function memoryIntent(value){
  const text=String(value||'').trim()
  if(!text || learning.test(text))return ''
  if(preference(text))return 'suggestion'
  if(chats.test(text)&&!/(?:上次|之前).{0,6}[问問]的|(?:in|from) (?:our|the) (?:previous|last) (?:conversation|chat)/i.test(text))return 'chat'
  if(!summary.test(text)||ordinaryReminder.test(text))return ''
  if(!/[记記][忆憶]|[记記]住|你.{0,5}[记記]得|\b(?:remember|recall|memory|memories|saved preferences?)\b/i.test(text))return ''
  if(/(?:[课課]表|[选排選][课課]|[老教][师師]|周[一二三四五六日]|schedule|instructor|professor)/i.test(text)&&
    !/(?:[记記][忆憶]|[记記]住|memory|remember (?:my|that i))/i.test(text))return ''
  if(!/[记記][忆憶]|[记記]住|memory|memories|saved preferences?/i.test(text)&&/成[绩績]|[绩績][点點]|考[试試]|[选選][课課]|gpa|grades?|transcript|exams?/i.test(text))return ''
  if(edit.test(text)&&!how.test(text))return 'edit'
  if(/(?:[记記][忆憶]).{0,10}(?:收[费費]|多久|多少[钱錢]|几次|上限)|\b(?:cost|how long|duration|limits?|price|pricing|subscription|free plan)\b/i.test(text))return ''
  if(how.test(text)||personal.test(text)||/(?:Matins|[长長]期[记記][忆憶]|[记記][忆憶](?:摘要|管理|[设設]定|是|[吗嗎]|$)|memory summary)/i.test(text))return 'summary'
  return ''
}
const messages={
  suggestion:[
    '点「核对记忆草稿」，把这条偏好加到摘要草稿。核对后点「保存摘要」。开启记忆后，后续对话才会参考它。',
    '點「核對記憶草稿」，把這條偏好加到摘要草稿。核對後點「儲存摘要」。開啟記憶後，後續對話才會參考它。',
    'Select Review memory draft to add this preference to your draft. Check it, then choose Save summary. Future conversations only use it when Memory is on.'
  ],
  summary:[
    '打开「记忆」可以查看当前账号的摘要和开关。开启后，新对话会参考已保存的摘要。',
    '打開「記憶」可以查看目前帳號的摘要和開關。開啟後，新對話會參考已儲存的摘要。',
    'Open Memory to see your saved summary and whether it’s enabled. When it’s on, new conversations can use your summary.'
  ],
  edit:[
    '打开「记忆」编辑并保存摘要，或点「清空摘要」删除。关闭开关会停止使用摘要，已保存的内容会保留。目前没有改动。',
    '打開「記憶」編輯並儲存摘要，或點「清空摘要」刪除。關閉開關會停止使用摘要，已儲存的內容會保留。目前沒有改動。',
    'Open Memory to edit and save your summary or use Clear summary to delete it. Turning Memory off keeps your summary saved. Nothing has changed yet.'
  ],
  chat:[
    '展开 Matins 侧栏，选择原对话就能查看历史消息。记忆摘要和聊天记录分开保存，清空摘要会保留对话。',
    '展開 Matins 側欄，選擇原對話就能查看歷史訊息。記憶摘要和聊天記錄分開儲存，清空摘要會保留對話。',
    'Open the Matins sidebar and select an earlier conversation to see its messages. Your memory summary is separate. Clearing it keeps those conversations.'
  ]
}
function memoryHandoff(question,lang){
  const type=memoryIntent(question)
  if(!type)return
  const reply=messages[type][lang==='en'?2:lang==='zh-Hant'?1:0]
  if(type==='chat')return {reply}
  return {reply,card:{type:'site_navigation',target:'memory',...(type==='suggestion'?{suggestion:true}:{})}}
}
module.exports={summary,chats,memoryIntent,preference,memoryHandoff}
