# GPAway 维护索引

开工先读根目录的 [AGENTS.md](../AGENTS.md)。查找一次操作经过的页面、接口、数据库和对应测试，请直接看[运行指南](architecture.md)。本页用于盘点平台、验证发布和恢复。资源是否在用，以当前代码、平台状态和调用记录共同判断。

## 公开署名

网站页脚、Matins 与备用学业问答共用 [站内署名](../api/_lib/site-attribution.js)。Vercel 生产变量 `GPAWAY_SITE_CREATOR` 仅存放可以向访客公开的姓名。变更后重新部署，并核对首页和问答。该值会出现在浏览器资源中，不能放入密钥或联系方式。仓库、许可、提交、示例和截图只使用 GitHub 署名。构建生成的 `assets/site-credit.js` 不纳入版本管理。

## 线上链路

| 入口或服务 | 代码和数据 | 维护时核对 |
| --- | --- | --- |
| GitHub `matin-lauds/GPAway` | `main`、[CI](../.github/workflows/ci.yml)、[构建入口](../scripts/build.cjs) | 核对提交 SHA、开放 PR、实际构建结果。历史迁移记录见 [部署档案](deployments/README.md)。 |
| Vercel `gpaway` | [vercel.json](../vercel.json)、根目录 HTML、`assets/`、`api/` | 对照生产部署的 Git SHA 和域名指向。分支预览与生产分开验证。保留可回滚部署。 |
| 主站 `gpaway.cn` | `welcome.html`、`index.html`、`terms.html`、`suspended.html`、`appeal.html` | 新访客和回访路径、三种语言、课程与 GPA、Matins、协议、暂停与申诉。检查 `www` 跳转保留路径。 |
| 隐私门户 `privacy.gpaway.cn` | `privacy.html`、`assets/subpage-auth.js`、`api/export-data.js`、`api/delete-account.js` | 检查门户登录、导出、历史和安全入口。敏感操作仅在隔离环境用合成数据测试。 |
| 管理后台 `admin.gpaway.cn` | `admin.html`、`api/admin.js`、`api/admin-authenticators.js`、`api/_lib/admin-*.js` | 未登录须停在登录界面。知识库、成员、申诉、邮件功能用隔离测试覆盖，避免真实写入。 |
| Supabase `GPAway` | [迁移](../supabase/migrations/)、[边缘函数](../supabase/functions/)、[邮件模板](../supabase/templates/) | 查项目健康、RLS、授权、函数、触发器、存储引用及错误汇总。版本号和历史迁移名有差异，禁止按文件数直接补跑。 |
| Resend `gpaway.cn` | [邮件路由](../api/_lib/email.js)、[管理收件与回复](../api/admin.js)、[注销验证码和完成通知](../api/delete-account.js) | 分开核对域名收发能力、投递指标、收件 API 和应用内模板。Resend 模板或广播为空，不能据此停用服务。 |

## 容易误判的依赖

- 课程目录、学业资料、PDF、字体、插件源文件以及 `scripts/` 内的压缩数据参与构建或供后续校对。先追踪 [构建入口](../scripts/build.cjs) 和各子脚本。前端搜索不到文件名不足以判定无用。
- 旧版登录、申诉、初始设置及用量对象由 `retire_unused_account_objects` 迁移统一清理。它排在历史索引迁移之后，按固定顺序锁定空表，若发现数据或其他依赖则整组回滚。遇到中止先审查依赖和数据保留要求，禁止手动清空表重试。历史迁移保留了原始定义。
- `public` 中有只经服务端、RPC、视图或触发器使用的表。RLS 已开启却没有客户端策略可能是有意隔离。核对实际授权、调用方、迁移和数据保留要求，禁止为了消除提示而放宽权限。
- 计划班级刷新使用 `gpaway_claim_planned_refresh()`，只向已验证的当前用户发放每 24 小时一次的查询机会。先应用 `planned_class_refresh` 迁移再发布前端。回滚前端即可停用，原有课表格式不依赖这个函数。私有表仅保留每个账号的最近一次时间，随注销级联清除。网络失败或没有获准时保留原课表，主动导入独立执行。
- 温肯学期跟随使用 [官方校历](https://www.wku.edu.cn/zh-hans/academics/cal) 的教学起止日。发布下一学年校历后，在 `assets/term-planner-store.js` 的 `wkuTeachingDates` 中补入日期并更新 `scripts/test-keanwise-calendar.cjs` 的边界测试。夏季 II 归上一学年。
- `gpaway-ai-kb` 对应知识库文档和版本，`gpaway-ai-attachments` 对应会话附件，`gpaway-exports` 对应导出请求。三个桶都应保持私有。核对对象时只看必要的元数据与关联计数，保留暂时无法归属的文件。旧版对象键应按历史记录读取。
- Vercel 现有定时任务按 [vercel.json](../vercel.json) 调用 `/api/export-data`，由 [导出处理器](../api/export-data.js) 和 [AI 生命周期模块](../api/_lib/ai-lifecycle.js) 按期限处理。测试时模拟请求和时间边界。线上只观察原计划运行的结果，不手动触发清理。
- 注销验证码和完成通知、后台收件回复、普通事务邮件、订阅群发、认证模板是不同链路。Resend 与阿里云邮件推送并存。群发和退订还依赖 [活动处理器](../api/_lib/admin-campaigns.js) 与数据库偏好设置。不得跨通道重复发送。
- Supabase 的 [旧注销验证码函数](../supabase/functions/send-account-deletion-code/index.ts) 保留了退役响应。进入该处理器后返回 HTTP 410。控制台显示已部署并不代表它仍会发信。排查当前注销链路请从 [隐私门户](../privacy.html) 和 [同源接口](../api/delete-account.js) 开始。

## 发布核对

- **数据库**　在干净的工作副本执行 `node --test scripts/test-fresh-migrations.cjs`。测试在临时 PGlite 中创建模拟的 Auth、Storage、角色和扩展，按版本顺序执行迁移以及[发布权限](../scripts/verify-release-security.sql)、[账号清理](../scripts/verify-account-erasure.sql)两份回滚自检。它无法替代托管环境的对象和授权复核。新项目应先确认 `vector` 与 `pg_trgm` 位于 `extensions`，既有项目先比较实际函数签名和版本差异。
- **先修校验**　用 `node --test scripts/test-*requisites*.cjs scripts/test-matins-schedule.cjs scripts/test-matins-study-receipts.cjs` 验证同课不同班、校区、空覆盖、无法读取、任选、重修与保存前变更。上线时用同一时点的 KeanWISE 公开详情核对当期班级，不要把今天的先修课号写成永久结论。
- **日历与会员**　先核对课程、订阅、名单和学业计划 RPC 的读写身份及版本检查。检查默认账号的等级比例与已存在的自定义权益是否正确保留。公开界面只显示相对权益、有效期和剩余百分比。应用定价展示、后台授权、候补登记和实际收款是不同状态。
- **协议**　将[协议正文](../api/_lib/legal-defaults.json)、[版本声明](../api/_lib/consent-release.json)、静态法律页、站内数据库公开版本和需要用户同意的版本一并核实。更新前比对文本摘要及修订号。检查未同意、已同意和重新确认三个流程，并独立检查 AI 与原图许可。文档更新不触发群发。首次确认时只需勾选条款并按明确说明跨境传输的确认按钮。推广邮件可选，首次选择默认勾选，确认按钮同步说明订阅。已有退订记录、读取失败或直接取消时不自动订阅。并发测试需核对主站与门户的同一偏好版本，以及迟到的旧请求无法撤销新退订。
- **模型和通信**　常规 CI 仅使用合成材料。需要实测时使用自有测试账号和预先确定的服务预算，报告仅记录汇总与脱敏结论。扩展安装包在离线浏览器检查，学校数据源只允许用户主动读取。
- **前端和预览**　分支预览可能缺少生产专用的服务变量。核实部署环境与所用身份，禁止把服务密钥带到浏览器。核对桌面与手机的简繁英页面、键盘焦点、日历分页及学期切换。生产复测使用测试账号，完成后核对临时数据、会话及附件的清理结果。

## 复查和恢复

1. 记录当前生产 SHA、部署 ID、线上域名和正在使用的分支。重新读取平台状态，避免根据旧清单操作。
2. 在隔离工作副本按 [开发与验证](README.zh-CN.md#开发与验证) 完整构建。使用合成数据验证写入、邮件、用户隔离、权限拒绝、失败重试以及旧数据兼容。
3. 合并后核对 `main`、Vercel 生产 SHA、READY 状态与实际域名。验证页面内容和资源版本、API 响应及日志。预期的匿名拒绝与服务故障分开记录。
4. 如发现回归，暂停后续合并，定位引入问题的提交。优先以可审查的修复或 `git revert` 恢复并复测。必要时在获授权范围内回滚到已验证且与当前数据兼容的部署。应用回滚不会还原数据库或撤回邮件。
5. 如需恢复误删分支，先核对远端同名分支不存在、原提交仍可达，再按记录从原 SHA 重建。不得覆盖后来创建的同名分支。
