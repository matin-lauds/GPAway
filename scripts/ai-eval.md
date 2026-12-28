# Matins 验收

在独立的 Node 22 或更高版本进程中运行。不要从线上请求处理函数导入评测脚本，它会在测试进程内替换数据库、身份、配额和网络入口。

1. 安装依赖后运行 `node scripts/build.cjs` 和 `npm test`。
2. 由受控环境注入 DEEPSEEK_API_KEY。不要把密钥写入命令行、仓库、日志或用例。执行 `node scripts/ai-eval.cjs --live`，仅向 DeepSeek 的 chat/completions 发送合成数据。会消耗 API 额度。无 --live 时只检查本地路径，blocked 不代表模型结果。
3. 逐行读取 AIROW 和 AISTATS 后的 JSON。失败返回非零退出码。保留运行版本、原答、最终答和失败明细。比较相同用例，未达上次通过率时暂停发布，另外复核 rawPass、fallbackRate、rawNumberErrors、rawInvented 及 httpErrors。
4. 每条数据的 profile 是假学生的 ECON 1020 等级，projection 是同一会话 MATH 2400 的假设等级，null 表示无记录或无模拟。expected 是必需数字，required 和 forbidden 为匹配规则。判定严格禁止额外数字，课程编号另查站内目录。数字准确率的分母为有回答的用例，含不应报数的用例。原答标签按事实展开后打分。日期、课程及禁止表达为规则检查，不能替代人工核对语义。
5. scan 是灰度合成图，只有完整匹配的站内课号和字母等级可以进入引用。OCR 未识别、相同课号冲突或条目过多时拒绝使用。识别不写回正式记录。验收还应人工核对不同清晰度截图、成绩正负号以及申研建议是否满足具体项目需求。

## 第三阶段

- 固定集共 111 条，含本地拒答。对同一提交依次跑 node scripts/ai-eval.cjs --live 和 node scripts/ai-eval.cjs --live --pro。按调用分别比较原答、回退和最终答案。msP50P95 含合成请求处理，tokenTotals 依次为输入、已命中缓存的输入、输出。数字检测使用允许集合，未指定体系时可附完整的中方学分事实。关键词不能判定所有事实和语义。
- 单独运行 node scripts/ai-web-check.cjs 检查真实搜索的来源分类和可核实性，node --test scripts/test-ai-quality.cjs 验证合成冲突、空结果及反馈脱敏。官网仅限已配置学校域名的 HTTPS 网页。检索日期不等于发布日期。未核实的官网入口不算确认数值。
- Windows 运行 ./scripts/ai-ocr-samples.ps1 重建合成图并统计正确、错配及总数。图片确认前不会调用模型，重传需与确认的课号及成绩完全一致。
- 管理后台 AI 管理页末尾展开周报。按模型计算近七天回退及技术失败率，配额拦截和安全拒绝单独计数。每次反馈仅按类别汇总，同类别共用一个合成例题。审核后导出 reviewed.json，追加 --reviewed=reviewed.json 运行扩展集。文件只接受已知类别，不能把原问题或自定义指令带入评测。扩展集与固定集单独比较。
- 表 gpaway_ai_quality 不存原文、账号和图片，既有用量统计独立。生产构建不运行模型测试。比较时冻结评分器与假数据，记录所有轮次，未通过红线不发布。
