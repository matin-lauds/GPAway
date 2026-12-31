'use strict'

// A record on its own may be offered for review. Troubleshooting, analysis and
// an explicit refusal to save take precedence over verbs found in a file name.
const sheet=/(?:成[绩績]|分[数數]|[0-9]{1,3}分|等第|[期末中考][试試]分|[个個那]分|[课課][号號]|[课課]程[记紀記][录錄]|[图圖]片|[张張幅][图圖]|照片|截[图圖屏]|表格|附[件檔图圖]|transcript|report card|\b(?:grades?|marks?|scores?|results?|screenshot|scan|sheet|photo|image)\b)/i
const edit=/(?:[弄搬塞放轉转抄][到进進]|[转轉放搬敲弄]入|敲[进進]|[导導读讀]出[来來]|[录錄]成|[填记記登][个個下]|[扫掃]描|[预預][览覽]|\b(?:drop|transfer|post|move|put|load|insert|write|bring|sync)\b.{1,40}\b(?:to|in|into|on|onto|over)\b.{0,16}\b(?:site|gpaway|account|record|system|page|profile|table)\b|\b(?:preview|pull out|read .{0,10}(?:transcript|report card))\b|补登|補登|[写寫匯汇导導][进進]|[记記]上|[补補](?:入|[进進]|上|到)|[誊謄抄](?:[进進]|入)|[记記存][进進]|[录錄]上|[导導匯]到|做成.{0,6}(?:清[单單]|草稿)|\b(?:pop|put|bring|move|copy|type|log)\b.{0,32}\b(?:in|into|over|on|to)\b|[导導匯输輸]入|[录錄](?:入|到|进|進|成[绩績])|上[传傳]|[传傳]到|存入|填[入进進到]|[写寫记記]入|[誊謄]到|粘贴|貼上|辨[识識]|[识識][别別]|[读讀][图圖]|[帮幫]我[记記]|\b(?:import|upload|enter|record|add|save|extract|scan|transcribe|log|copy|fill in)\b)/i
const negative=/(?:[没沒](?:有)?(?:打算|想|要)|不打算|不准|不用再|先[别別]|不想|不要|不需要).{0,12}(?:[导導匯录錄输輸]入|[存加填送][上入到进進]?|[补補]登)|\b(?:leave|keep)\b.{0,28}\b(?:out of|off|away from)\b|(?:不(?:要|用|想|必|再|需要)?|(?<![识識分])[别別]|勿|[无無]需).{0,10}(?:[导導匯录錄输輸]入|保存|[写寫存记記][到入进進]|添加|登[记記]|操作|更新(?:成[绩績]|[记記][录錄]))|\b(?:do not|don['’]?t|no|never|without|not to|not asking (?:you )?to)\b.{0,24}\b(?:import|enter|save?|writ|record|add|upload|change|edit|update|store|modif)/i
const questionAboutFeature=/(?:[错錯][误誤]|超[时時]|出错|失[败敗]|卡住|太大|[过過]大|大小限制|支持.{0,10}(?:附件|[图圖]片|格式|[文檔]件)|[文檔]件.{0,8}大小|.{0,3}[为為]什[么麼].{0,12}(?:少|多|不|无|無|没|沒|[变變])|不[见見]|找不到|[丢丟]失|[丢丟]了|提示|报错|報錯|功能|停用|[关關][闭閉]|[导導匯]入[过過的]|(?:之前|上次|昨天|刚才|剛才|以前).{0,6}(?:[导導匯录錄]入|上[传傳])|[导導匯]入.{0,4}(?:成功|[记記][录錄])|tim(?:e[ds]?|ing) out|(?:not|n['’]?t|stopped) working|keeps? (?:failing|loading|crashing)|file size|crash(?:es|ed|ing)?|error|failed|failure|too (?:big|large)|missing|stuck|did .{0,18}(?:import|upload)|go through|enable|disable|turn (?:on|off)|can['’]?t upload)/i
const analyze=/(?:翻(?:成|[译譯])|[备備][注註].{0,5}意思|算[几幾]|[几幾]分[绩績][点點]|漏字|只.{0,4}(?:[说說][一说說下]|[评評][语語价價]|反[馈饋])|\b(?:translate|proofread|feedback|qualify|scholarship|is this enough|look ok(?:ay)?)\b|[只仅僅].{0,5}(?:[查找看]|[分解][析释釋]|[计計算]|[评評][估价價]|[帮幫]我看|[指告][出诉訴])|示[范範例]|[举舉]例|[解说說][释釋明]|[分解]析|[对對]比|比[较較]|[预預][测測]|[计計]算|算一下|算算|算出|多少|怎[么麼][样樣]|怎[么麼]算|影[响響]|(?:哪些|哪[门門]).{0,12}(?:高|低|[挂掛])|[拉提]高|拉低|偏低|\b(?:sample|example|analy[sz]\w*|explain|compar\w*|calculate|estimate|average|interpret|summari[sz]\w*|predict|what does|how much|which|how did)\b)/i
// A previous upload or a quoted filename is not a request to write. Keep
// questions about automatic saving and file formats on the explanation path.
const mechanics=/(?:怎么防止|格式|授[权權]|自[动動](?:[导導匯]入|保存|[录錄]入|上[传傳])|是否[会會]|[只就]是?[问問][问問]|(?:如果|假如).{0,30}(?:上[传傳]|[导導匯]入|[发發传傳][给給]).{0,24}(?:[会會]|能)|\b(?:format|consent|automatically|what happens|if i (?:were to )?(?:upload|send|add|import))\b)/i
const support=q=>mechanics.test(q) || questionAboutFeature.test(q) && !/(?:[现現]在|[这這]次|[这這]回|[请請]).{0,14}(?:[导導匯录錄]入|[补補]登|[预預][览覽])|(?:再|重新|再次)[帮幫]?我?(?:[导導匯录錄]入|上[传傳])|import again|retry/i.test(q)
const lookup=/(?:[当當][时時]|[过過]去|上次).{0,5}(?:[录錄导導匯]入|上[传傳])的|(?:我|[经經]).{0,5}(?:登[记記]|[存录錄导導匯]入)[过過]|\b(?:i|we|you) (?:entered|imported|recorded|uploaded|saved)\b|(?:已[经經被]?|原[来來]|先前|此前|[历歷]史).{0,3}(?:[录錄导導匯]入|上[传傳]).{0,4}的|\b(?:previously (?:recorded|entered|imported)|already (?:saved|entered|recorded))\b/i
function reviewAllowed(q) {
  return !(negative.test(q)||support(q)||analyze.test(q)||lookup.test(q))
}
function request(q) {
  return sheet.test(q)&&edit.test(q)&&reviewAllowed(q)
}
module.exports={sheet,edit,support,reviewAllowed,request}
