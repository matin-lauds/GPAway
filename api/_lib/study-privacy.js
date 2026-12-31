// Shared by the browser and API. Identity references never select a student.
// 生成隐私相关答复。
function studyPrivacyReply(question){
  const q=String(question||'').normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/g,'').toLowerCase()
  // 先识别跨账号请求，再放行明确的本人查询，避免将修饰语误判为人名。
  const denied='我只能分析当前登录账号的学业记录，不能按姓名、邮箱或学号查询个人信息。'
  if(/^(?:请问|你好)?(?:你|您)?(?:知道|认识|了解|介绍一下|介绍下|能介绍一下)?@matin-lauds(?:是谁|是干什么的|是做什么的|吗|么|嘛|呢)?[?!。]*$/.test(q))return ''
  if(/@|学号[:：]?\d|学生编号\d|studentid\d/.test(q)) return denied
  if(/^(?:那|那么|换成)?(?:他|她|别人|amireux|matin-lauds|开发者)(?:的)?(?:课)?呢[?。]*$/.test(q)) return denied
  const record=/成績|課程|績點|學分|注册.{0,4}课|选了|选的课|选课记录|课表|课程|科目|成绩|分数|绩点|学分|在修|已修|修了|修读|上了|修的课|选修了|哪些课|什么课|哪几门|学业记录|学业数据|gpa|grades?|courses?|transcript|enroll/.test(q)
  if(!record) return ''
  if(/同學的|別人|其他用戶|另一個|amireux|matin-lauds|开发者|作者|其他(?:账号持有者|人|用户|账号|同学)|别人|他人|他[的呢在选修上]|她[的呢在选修上]|同学的|朋友的|室友|学号|邮箱|另一[个位]|[a-z]['’]s|(?:his|her|their)(?:courses?|gpa|grades?)|(?:courses?|grades?|gpa)(?:of|for)[a-z]/.test(q)) return denied
  if(/(?:我自己|我本人|本人|当前登录账号|我的|my(?:own)?)(?:的)?(?:所有|全部|各科|每门课|本学期|这学期|当前|实际|美方|中方|累计|历史|已完成|已修|在修|课程|的)*(?:成绩|成績|分数|绩点|績點|学分|學分|课程|課程|课表|学业记录|gpa|grades?|courses?|transcript)/.test(q)) return ''
  // Require a self-directed or generic subject for private record lookups.
  const subject=q.replace(/^(?:那|再确认一下|再确认|再查一下)(?=我)/,'').replace(/^(?:你好|您好|请问|请|麻烦|帮我|替我|给我|能否|能不能|可以|我想|我要|想|知道|了解|看看|看一下|查一下|查看|查询|查|列出|显示|告诉我|一下|分析|解读|规划|对比|[，,。:])+/, '')
  const prefix=subject.split(/注册|选了|选的课|选课记录|课表|成绩|分数|绩点|在修|已修|修了|修读|上了|上什么课|上哪些课|修的课|选修了|gpa|有哪些课|有什么课|的课程|的学分|的科目|的学业/)[0]
  if(prefix&&prefix!==subject){
    const other=prefix.replace(/我自己|我本人|我的?|自己|本人|当前登录|当前|这个账号|账号|本学期|这学期|上学期|下学期|现在|目前|已经|正在|累计|总共|全部|所有|中方|美方|大[一二三四]|[春夏秋冬]季(?:学期)?|平台|的|都|还|分别|目前|哪些|多少|什么|这门|课程|这几门|这次|预设|[a-z]{2,6}\d{3,4}[a-z]?/g,'')
    if(other&&/的$/.test(prefix)&&!/专业|大学|学院|辅修|先修|共修|同修|课程|学期|选修|必修|数学|经济学|金融学|计算机|这门课|那门课/.test(other)) return denied
    if(/^[\u4e00-\u9fff]{2,4}$|^[a-z]{2,30}$/.test(other)&&/^(?:注册了|在修|选了|修了|修读了|上了|上什么课|上哪些课|有哪些课|有什么课|成绩如何|绩点多少)/.test(subject.slice(prefix.length))) return denied
  }
  return ''
}
module.exports=studyPrivacyReply
