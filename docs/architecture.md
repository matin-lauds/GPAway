# GPAway 运行指南

开工先读 [AGENTS.md](../AGENTS.md)，核对分支与文件占用。按下表选一行，读对应小节和关联测试。用户操作与构建命令见[使用指南](README.zh-CN.md)，平台检查、保留与恢复见[维护索引](operations.md)。

| 要查的问题 | 先看的入口 | 首选回归测试 |
| --- | --- | --- |
| URL 跳错页面、资源版本、构建 | [入口与构建](#入口与构建) · [vercel.json](../vercel.json) | [路由与静态文件](../scripts/test-browser-controls.cjs)、[回访](../scripts/test-app-return.cjs) |
| 登录、协议、会话续期、切换账号 | [账号与会话](#账号与会话) · [cloud-account-entry.js](../assets/cloud-account-entry.js) | [会话](../scripts/test-session-gates.cjs)、[协议](../scripts/test-agreement-renewal.cjs)、[跨页登录](../scripts/test-shared-login.cjs) |
| 课程、GPA、备份、换专业、两端不同步 | [学业数据](#学业数据) · [core-app.js](../assets/core-app.js) | [学业回归](../scripts/test-regression.cjs)、[课程反馈](../scripts/test-course-feedback.cjs) |
| 站内登记、目录、日历与选班 | [学期与教学班](#学期与教学班) · [学期状态](../assets/term-planner-store.js) | [三处联动](../scripts/test-planner-integration.cjs)、[移除](../scripts/test-planner-removal.cjs) |
| 打印、订阅与失效链接 | [打印与日历订阅](#打印与日历订阅) · [订阅处理器](../api/_lib/calendar-feed.js) | [打印](../scripts/test-calendar-print.cjs)、[订阅](../scripts/test-calendar-subscriptions.cjs) |
| 同步插件、扫描结果、导入缺课 | [课程同步插件](#课程同步插件) · [popup.js](../assets/plugin/popup.js) | [插件三语](../scripts/test-plugin-languages.cjs)、[插件通信](../scripts/test-plugin-bridge.cjs)、[导入](../scripts/test-plugin-sync.cjs) |
| Matins 对话、模型、资料检索、计划撤销 | [Matins](#matins) · [ai-workspace.js](../assets/ai-workspace.js) | [计划](../scripts/test-lauds-beta.cjs)、[质量记录](../scripts/test-ai-quality.cjs)、[可用性](../scripts/test-model-availability.cjs) |
| 隐私、导出、注销、暂停与申诉 | [隐私与账号状态](#隐私与账号状态) · [privacy.html](../privacy.html) | [近期验证](../scripts/test-recent-privacy-proof.cjs)、[注销](../scripts/test-deletion-flow.cjs)、[暂停](../scripts/test-suspended-privacy.cjs) |
| 后台、成员、知识库、课程修正 | [管理后台与知识库](#管理后台与知识库) · [admin.js](../api/admin.js) | [管理员登录](../scripts/test-admin-passkey.cjs)、[知识库](../scripts/test-kb-storage.cjs)、[资料解析](../scripts/test-document-import.cjs) |
| 收件回复、事务信、群发、退订 | [邮件与订阅](#邮件与订阅) · [email.js](../api/_lib/email.js) | [发信](../scripts/test-mail.cjs)、[活动](../scripts/test-mail-campaigns.cjs)、[语言](../scripts/test-mail-locale.cjs) |
| 三种语言、移动端、弹窗 | [入口与构建](#入口与构建) · [site-i18n.js](../assets/site-i18n.js) | [语言基础](../scripts/test-i18n.cjs)、[动态文案](../scripts/test-site-languages.cjs)、[首页演示](../scripts/test-preview-tabs.cjs)、[弹窗](../scripts/test-in-app-dialogs.cjs) |
| 迁移、私有文件、例行清理 | [数据库与定时任务](#数据库与定时任务) · [export-data.js](../api/export-data.js) | [迁移顺序](../scripts/test-migration-layout.cjs)、[发布检查](../scripts/test-release-security.cjs) |

## 入口与构建

```mermaid
flowchart TD
    G["GitHub 分支或 main"] --> B["Vercel 构建与测试"]
    B --> V["vercel.json 按域名和路径分发"]
    V --> A["主站与学生端"]
    V --> P["隐私门户"]
    V --> D["管理后台"]
    A --> C["本地计算与账号缓存"]
    C --> S["Supabase Auth 与 Postgres"]
    A --> F["Vercel Functions"]
    P --> F
    D --> F
    F --> S
    F --> O["私有 Storage"]
    F --> M["Matins 模型与检索"]
    F --> E["按用途选择邮件服务"]
    E --> R["Resend"]
    E --> L["阿里云邮件推送"]
```

- GitHub 的 [CI](../.github/workflows/ci.yml) 和 Vercel 分别构建。分支用于预览，`main` 用于生产。生产检查要对照提交 SHA、域名和实际响应。构建不会替你执行 Supabase 迁移。
- [路由](../vercel.json)先匹配主机和路径。主站首次访问 `/` 通常进 [welcome.html](../welcome.html)，带登录回调参数或回访标记时可进 [index.html](../index.html)。`/app` 及其子路径共用后者。`/legal/terms` 和 `/legal/privacy` 共用 [terms.html](../terms.html)。`privacy.gpaway.cn` 与 `admin.gpaway.cn` 各有独立页面和会话处理。
- [构建脚本](../scripts/build.cjs)串起[静态协议](../scripts/sync-legal-static.cjs)、[课程目录](../scripts/build-catalog.cjs)、[学业资料](../scripts/build-study.cjs)、[服务端计算](../scripts/build-academics.cjs)和[插件打包](../scripts/build-plugin.cjs)。随后生成云端客户端、组件、净化器等文件，更新 HTML 资源版本及脚本策略，最后由 [npm](../package.json) 运行测试。
- 改 `core-bundle.js` 的行为先看 `core-app.js` 和目录构建脚本。改 `cloud-account.js` 看 `cloud-account-entry.js`，改 `glisse-ui.js` 看 [glisse-ui.jsx](../assets/glisse-ui.jsx)。生成物清单见 [.gitignore](../.gitignore)。构建会改写 HTML，使用独立副本。
- 欢迎页语言见 [welcome-i18n.js](../assets/welcome-i18n.js)，站内见 [site-i18n.js](../assets/site-i18n.js) 和 [i18n-core.js](../assets/i18n-core.js)。动态文案也可能在对应业务脚本。移动端课程布局见 [mobile-planner.css](../assets/mobile-planner.css)。核对简中、繁中、英文及两种屏幕宽度。
- 英文界面整句与日志事件在 [i18n-dict-en.js](../assets/i18n-dict-en.js) 分开处理。培养方案按课号优先查英文目录，找不到再用 [i18n-catalog-en.js](../assets/i18n-catalog-en.js) 里的原名。课程详情在 [guide.js](../assets/guide.js) 翻译完整条件。保留课号、学分、先修和同修的原始逻辑，切勿编辑生成的课程 JSON。
- 繁体界面先用 [i18n-zh-hant.js](../assets/i18n-zh-hant.js) 的词组消歧。Matins 的控件有独立文案，站内语言脚本只为白名单控件补繁体。消息、用户输入、附件名及自定义指令都要原样保留。退订页由 [mail-unsubscribe.js](../assets/mail-unsubscribe.js) 独立选语言。
- [管理后台](../assets/admin-i18n.js)复用主站语言偏好、繁体转换和菜单样式。登录页右上角和工作台侧栏顶部可切换简体中文、繁體中文及 English，无需重新加载。后台只翻译[界面文案](../assets/admin-i18n-en.js)，邮件编辑语言独立选择。原始记录、邮件、协议正文等使用 `data-i18n-skip` 标记或在后台语言脚本中排除。参见[后台语言测试](../scripts/test-admin-languages.cjs)。

## 账号与会话

1. [云端入口](../assets/cloud-account-entry.js)通过 [cloud-config](../api/cloud-config.js) 提供的浏览器端配置创建 Supabase 客户端。登录界面与进入应用的过渡在 [liquid-glass-auth.js](../assets/liquid-glass-auth.js)。`attach` 准备账号与学业状态后调用 `__gpawayEnterCloud`，再由 `__gpawayReloadAccount` 切换本地数据。
2. [account-status](../api/account-status.js) 同时处理会话与多项业务。排查时先核对请求方法、`action`、请求体和调度分支。回访看 [browser-session](../api/_lib/browser-session.js)，Google 授权码交换看 [google-exchange](../api/google-exchange.js)，动态验证与通行密钥看 [user-totp](../api/user-totp.js) 和 [user-passkey](../api/_lib/user-passkey.js)。这里只定位代码，受保护配置遵循根目录规约。
3. [supabase.js](../api/_lib/supabase.js) 负责服务端身份核验、REST 和跨域辅助。[portal-user.js](../api/_lib/portal-user.js) 校验当前协议并区分隐私门户请求。协议版本看 [consent-release.json](../api/_lib/consent-release.json)，正文由 [legal-documents](../api/legal-documents.js) 合并默认文档和 `gpaway_legal_documents`。Matins 的额外授权单独检查。

4. [路由恢复](../assets/compliance-auth-patch.js)只允许已知站内页面。Matins 的会话、概览和记忆分别使用 `/app`、`/app/dashboard` 与 `/app/ai/memory`。浏览器历史恢复视图时保留原对话和草稿。不要在 URL 中放会话标识、姓名、课程或附件参数。
5. 回访时先核对账号再接纳云端快照。区分尚未认证、正在恢复会话、暂时无法连接、凭证失效和账号已注销。短时异常不得触发其他账号的数据回填。切换账号、关闭界面或注销后，迟到的读取、撤销提示和上传回调须重新核对归属。

## 学业数据

- [core-app.js](../assets/core-app.js) 的 `Core.load`、`courseViews`、`summarize` 负责学业记录与计算。源数据包括[主修](../assets/major-plans.js)、[辅修](../assets/minor-plans.js)、[美方辅修](../assets/kean-minors.json)、[通识](../assets/ge-catalog.js)和[课程导览](../assets/guide.js)。预设成绩只留在当前页面的内存中。
- `saveData` 保存按账号隔离的本地记录，检查 `loadedSnapshot` 防止旧页面覆盖新内容。云端账号再由 [flushSave](../assets/cloud-account-entry.js) 通过 Supabase 客户端同步 `gpaway_account_state`。首次插入，后续按 `user_id` 和 `revision` 更新。冲突进入 `resolveConflict`，不能去掉版本条件强行覆盖。
- [更换专业](../api/major-change.js) 通过验证码签发和 `gpaway_commit_verified_major_change` 完成。备份恢复走客户端 `decode`、专业检查、预览和确认。导入后重新计算，隐私门户下载的归档另作他用。
- [课程反馈](../assets/course-feedback.js) 调用 `course-feedback` 和 `course-corrections`，经 [同名处理器](../api/_lib/course-feedback.js) 获取修正。[后台课程管理](../api/_lib/admin-courses.js) 维护修正和历史，[course-corrections.js](../assets/course-corrections.js) 将其应用到展示。先分清目录源数据、线上修正和个人记录。

## 学期与教学班

1. [学期状态](../assets/term-planner-store.js)处理站内学期键、目录学期代码、课号、教学班、上课时段和旧记录。用户正在看的学期可以与“当前学期”不同。在登记、目录和日历之间切换时沿用浏览学期。用户在 Matins 明确指定的学期优先。
2. [注册课程](../assets/core-app.js)、[目录](../assets/keanwise-catalog.js)、[日历](../assets/calendar-planner.js)、插件和 Matins 共用这些记录。登记课程可以早于选定班次。显示待排班、待同步和时间待定时要保留这个差别，不能把未取得课时当成整门课不存在。
3. `/api/keanwise-catalog` 由 [legal-documents.js](../api/legal-documents.js) 分发给[目录处理器](../api/_lib/keanwise-catalog.js)。站内只读取公开目录。缓存或后台补全结果到达时应核对学期、账号、班号、请求批次及用户随后作出的更改。
4. 班次调整要在同一事务或本地快照中更新相关登记和日历，同时保护成绩与独立收藏。超过上限时显示 Advisor 提示，用户自行标记的批准只适用于站内计划。测试换班、跨校区同学期、重复导入、撤销和版本冲突。

### 课程与班级的先修要求

[公开目录读取](../api/_lib/keanwise-details.js)与课程检索共用访客会话、限频和退避。只提交公开课号、科目或班级标识。班级查询中的 `studentId` 始终为 `null`。不转发 GPAway 凭据、成绩、教师偏好和聊天正文。

| 查询 | KeanWISE 公开字段 | 使用范围 |
| --- | --- | --- |
| `mode=requisites&course=FIN%203310` | `CatalogListing` 的 `CourseFullModels[].CourseRequisites` | 课程导览、辅修、未选班的学习计划 |
| 上述查询另带 `term` 和 `sectionId` 或 `sectionNumber` | `SectionDetails` 的 `RequisiteItems` 与 `OverridesCourseRequisites` | 目录、收藏、日历、Matins 指定班级与排课复核 |

[首页](../welcome.html)的四门金融课只展示课程通用要求。2026-12-31 已通过上表第一种查询逐门核对 FIN 3310、3311、4300 和 4310，结果直接写入 HTML。访问、展开和切换语言均不发起查询。课程目录调整后，逐门核对 `scope=course` 的有效结果，保留分组和任选关系，同步更新[回归测试](../scripts/test-keanwise-requisites-ui.cjs)。查询失败、过期或返回班级数据时保留上一版。站内选班和 Matins 不读取这些示例。

班级和课程分开缓存。班级覆盖可以是空列表。先修栏只显示当前查询结果，加载时显示转圈指示，已核实为空时收起，查询失败时保留重试。课号为纯文本，不触发二次查询。页面隐藏纯同修项目不影响 Matins 对同修条件的核对。只有唯一且同学期同课程同班号的记录能补充本地 ID。接口用 `listed`、`none` 和 `unavailable` 分别表示有要求、页面未列、未能核实。普通课号、班级、旧反馈、课程库和 PDF 不得相互替代作为先修依据。

[要求分类](../api/_lib/keanwise-requisites.js)只自动判断明确的课号、先修或同修顺序和纯课号任选组。复杂限制保留原文。排课只在学生未指定班级时进一步核对替代班，不能借此忽略教师或时间条件。预览和确认均重新检查授课安排与先修，避免按已变化的规则直接写入。

## 打印与日历订阅

- 打印由[日历](../assets/calendar-planner.js)生成独立周表、班级明细与日期。空课表、时间待定、冲突叠放、周末和多页分别验收。打印预览应移除侧栏、操作按钮、提醒与订阅地址。
- [订阅窗口](../assets/calendar-subscription.js)经 `/api/calendar` 访问 [export-data.js](../api/export-data.js) 内的日历分支。[处理器](../api/_lib/calendar-feed.js)检查当前用户及记录版本，通过 `gpaway_manage_calendar` 原子管理单条订阅。过期操作返回冲突，重新获取状态后再决定是否变更。
- 只读入口 `/api/calendar/feed` 会校验签名和订阅状态，用 `gpaway_read_calendar` 读取允许的学期，再由[格式化模块](../api/_lib/calendar-format.js)生成日程。日历客户端自行决定刷新频率。保持原始订阅地址、签名和请求参数不进入报告、日志样例或分析事件。浏览器不提供静态 ICS 文件下载。
- 学期暂停、移除与整条删除有不同效果。重置或删除使旧链接失效。重新启用不会重置原期限或免费学期。测试当前和未来学期、到期、时区、夏令时、取消、撤销与跨设备并发。

## 课程同步插件

[扩展弹窗](../assets/plugin/popup.js) 加载随 ZIP 一起分发的[弹窗界面](../assets/plugin-ui/popup.js)。站内仍向旧版插件提供相同的弹窗文件。扩展只对 gpaway.cn 保留常驻站点权限。用户点开扩展后，浏览器临时授予当前标签页访问权。扩展核对 HTTPS 主机后，使用扩展包内置的选择器，通过 [content-keanwise.js](../assets/plugin/content-keanwise.js) 读取用户选定的教务页，经预览与确认，把选中项交给 [content-gpaway.js](../assets/plugin/content-gpaway.js)。

在 [liquid-glass-auth.js](../assets/liquid-glass-auth.js) 搜 `GPAWAY_AUTO_SYNC_REQ`。核对账号、页面和扫描批次后进入 [__gpawaySyncKeanwise](../assets/core-app.js)。本地保存与 `flushNow` 云端确认是两步，查看 `serverSynced` 区分结果。修改新版弹窗也需要重新打包。保留旧版消息兼容，避免在同一次导入中重复写入。

插件包的清单、扩展外壳和站内弹窗是三个入口。检查简中、繁中和英文时，在 [测试](../scripts/test-plugin-languages.cjs) 中同时覆盖版本提示、读屏名称和学期显示。协议里的学期和成绩原值用于同步，不随界面语言变化。

构建后运行 `node scripts/check-plugin-chromium.cjs`。脚本在隔离的离线 Chrome 中加载生成的 ZIP，使用虚构教务页面复核读取、选择部分记录、换账号后拒绝旧批次和站内导入。学校端不得发起写请求或代理表单提交。

## Matins

1. [学生端](../assets/core-app.js) 用 `GPAwayAiWorkspace.mount` 挂载[工作区](../assets/ai-workspace.js)。`/api/account-status?action=analysis` 进入 [analysis.js](../api/_lib/analysis.js)。其中 `stream=1` 或 `stream: true` 交给 [handleStreamChat](../api/_lib/ai-orchestrator.js) 通过 SSE 返回。非流式请求还有独立逻辑。
2. 先检查登录账号、[AI 同意](../api/_lib/ai-consent.js)和额度。单次请求的额度由 `gpaway_analysis_quota` 管理。模型注册、能力、调用和预算分别看 [ai-models](../api/_lib/ai-models.js)、[ai-provider](../api/_lib/ai-provider.js)、[ai-budget](../api/_lib/ai-budget.js)。切换模型时仍要记录真实的回退状态。
3. [ai-tools](../api/_lib/ai-tools.js) 从 [academic-state](../api/_lib/academic-state.js) 与生成的 `dashboard.cjs` 取得学业事实。[ai-research](../api/_lib/ai-research.js) 连接[升学资料](../api/_lib/graduate-index.js)与[知识库检索](../api/_lib/kb-search.js)。会话和消息看 [ai-sessions](../api/_lib/ai-sessions.js)，附件看 [ai-attachments](../api/_lib/ai-attachments.js)。质量记录同时检查流式处理器和 [ai-quality](../api/_lib/ai-quality.js)。
4. [账号问题识别](../api/_lib/account-question.js)解析自称、同名和上下文。账号来自已验证会话。姓名不会改变查询范围。[意图分类](../api/_lib/advisor-intent.js)和[离线权重](../api/_lib/matins-classifier.js)辅助分流。只有符合公开检索条件且模型选择检索时才使用网页资料，禁止按模型提供的任意 URL 发请求。
5. [班次约束](../api/_lib/matins-constraints.js)区分需要更换和只作参照的课程。[排课](../api/_lib/matins-schedule.js)与[学业路径](../api/_lib/matins-study.js)产生不同草稿。`action=ai-plan-apply` 进入[计划处理器](../api/_lib/ai-plan-apply.js)，按原始消息、警告、预览凭据和数据版本重验。分别通过 `gpaway_schedule_change` 与 `gpaway_study_plan_change` 提交。冲突时重新预览，旧记录的撤销继续按兼容规则处理。
6. [成绩识别](../api/_lib/transcript.js)先返回可复核条目。图片、附件和解析结果仅在已授权范围内处理，覆盖原成绩前需要明确选择。记忆与附件均属于当前账号。记忆摘要的编辑带上读取时间戳，空结果、读取失败、其他设备已修改须分别处理。
7. 模型训练和验收方法见 [Matins 验收](../scripts/ai-eval.md)。离线检查使用合成数据，营销授权、Matins 同意、图片授权和日历订阅分别管理。

## 隐私与账号状态

- [隐私门户](../privacy.html) 与 [subpage-auth.js](../assets/subpage-auth.js) 处理子页面登录。敏感操作还要经过服务端身份和[近期验证](../api/_lib/privacy-verification.js)。登录记录走 [account-login-log](../api/account-login-log.js)，安全活动相关写入看 [account-activity](../api/_lib/account-activity.js)。
- [export-data](../api/export-data.js) 管理 `gpaway_export_requests`、归档与有时限的下载链接。私有文件放在 `gpaway-exports`。排查下载时分开检查审批状态、有效期、用户归属和文件路径。
- [delete-account](../api/delete-account.js) 处理验证码、确认、本人关联文件清理、账号删除、审计和完成通知。Supabase 的 [旧函数](../supabase/functions/send-account-deletion-code/index.ts) 已退役，处理器只返回 410。不要用真实账号测试删除。
- [暂停页](../suspended.html) 和[申诉页](../appeal.html) 关联 [appeal](../api/appeal.js)、`gpaway_account_suspensions` 与 `gpaway_appeals`。暂停状态下仍需保留规定的隐私和申诉入口，不能把门户例外扩大到普通业务。

## 管理后台与知识库

- [admin.html](../admin.html) 的模块向 [admin.js](../api/admin.js) 发送不同的 `action`。登录步骤由 [admin-security](../api/_lib/admin-security.js) 处理。受保护操作通过 [getAdminSession](../api/_lib/admin-auth.js) 检查独立管理员会话。成员见 [admin-members](../api/_lib/admin-members.js)，管理员处理用户验证器或通行密钥另见 [admin-authenticators](../api/admin-authenticators.js)。
- 模型设置和统计看 [admin-ai](../api/_lib/admin-ai.js)。[知识库界面](../assets/admin-ai-db.js) 的 `ai-db-*` 操作进入 [admin-ai-db](../api/_lib/admin-ai-db.js)。上传或替换时，文件显示名与私有桶 `gpaway-ai-kb` 的对象键分开保存。重试使用已有存储路径。
- [kb-parser](../api/_lib/kb-parser.js) 和 [kb-pipeline](../api/_lib/kb-pipeline.js) 处理解析和入库。核对 `gpaway_kb_documents`、`gpaway_kb_versions`、`gpaway_kb_jobs` 以及对应分块和结构化记录。能上传不代表已发布。检索还要求索引完成、版本有效、已发布且未删除。

## 邮件与订阅

| 场景 | 调用与状态 |
| --- | --- |
| 注销验证码、注销完成通知 | [delete-account](../api/delete-account.js) 调用 [email.js](../api/_lib/email.js)。`delete_code` 和 `account_deleted` 按配置选择 Resend。不要把同一封信跨通道重复提交。 |
| 收件箱和回复 | [admin.js](../api/admin.js) 调用 Resend 收件及发信接口。应用内回复和隐藏状态见 `gpaway_inbox_replies`、`gpaway_hidden_inbox_emails`。 |
| 普通通知和认证模板 | [sendAutomatedEmail](../api/_lib/email.js) 使用应用模板、事件记录和邮件路由。普通通知走阿里云邮件推送。另有 [Supabase 认证模板](../supabase/templates/)，与 Resend 控制台模板分开。 |
| 群发、邮件偏好及退订 | [admin-campaigns](../api/_lib/admin-campaigns.js) 调用 `gpaway_mail_*` RPC 选择收件人和领取发送任务，使用阿里云邮件推送。[mail-preferences](../api/_lib/mail-preferences.js) 处理 `mail-preference` 与 `mail-unsubscribe`，站内退订页见 [mail-unsubscribe.js](../assets/mail-unsubscribe.js)。 |
| Plus 和 Pro 等候名单 | [subscription.js](../assets/subscription.js) 经账号接口进入 [subscriptions.js](../api/_lib/subscriptions.js) 和 `gpaway_subscription_state`。旧页面提交变更前须匹配名单版本。套餐等候名单与营销邮件同意是两份独立状态。 |

## 数据库与定时任务

- [迁移](../supabase/migrations/)描述表、行级安全、触发器和 RPC。退役清理放在全部相关历史迁移之后。检索对象名时，同时检查客户端直连、服务端 REST、RPC、SQL 触发器及兼容入口。没有显式 JS 调用不能证明对象无用。
- [Vercel Cron](../vercel.json) 按 UTC 每天 18 时 13 分计划请求 `/api/export-data`。由调度身份区分维护请求和用户导出请求。执行时刻以实际日志为准。
- [ai-lifecycle.cleanup](../api/_lib/ai-lifecycle.js) 先处理到期或已标记删除的附件，再处理到期会话、删除已满七天的会话以及七天前的计划快照。[导出接口](../api/export-data.js) 接着处理过期归档、解除已清理对象的路径关联并移除使用超过一天的链接凭据。传入用户 ID 的注销路径另有范围，不能与定时任务混用。
- 只用隔离数据验证写入、外发、计费、删除和时限边界。线上复查观察现有计划与汇总状态，不手动触发生产清理。变更调用关系时，在同一任务里更新相应小节和首表。
