# GPAway 维护索引

开工先读根目录的 [AGENTS.md](../AGENTS.md)。查找一次操作经过的页面、接口、数据库和对应测试，请直接看[运行指南](architecture.md)。本页用于盘点平台、验证发布和恢复。资源是否在用，以当前代码、平台状态和调用记录共同判断。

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
- [历史可选清理脚本](../supabase/maintenance/20261218000600_retire_obsolete.sql) 保留原文，已移出自动迁移目录。它会移除旧函数及空表，其中的 `gpaway_support_requests` 仍被 [关联索引迁移](../supabase/migrations/20261228011743_index_account_relations.sql) 引用。不要自动执行这个脚本，也不要把它放回迁移序列。新建测试库时只按版本顺序应用 `supabase/migrations/` 中的 SQL。
- `public` 中有只经服务端、RPC、视图或触发器使用的表。RLS 已开启却没有客户端策略可能是有意隔离。核对实际授权、调用方、迁移和数据保留要求，禁止为了消除提示而放宽权限。
- `gpaway-ai-kb` 对应知识库文档和版本，`gpaway-ai-attachments` 对应会话附件，`gpaway-exports` 对应导出请求。三个桶都应保持私有。核对对象时只看必要的元数据与关联计数，保留暂时无法归属的文件。旧版对象键应按历史记录读取。
- Vercel 现有定时任务按 [vercel.json](../vercel.json) 调用 `/api/export-data`，由 [导出处理器](../api/export-data.js) 和 [AI 生命周期模块](../api/_lib/ai-lifecycle.js) 按期限处理。测试时模拟请求和时间边界。线上只观察原计划运行的结果，不手动触发清理。
- 注销验证码和完成通知、后台收件回复、普通事务邮件、订阅群发、认证模板是不同链路。Resend 与阿里云邮件推送并存。群发和退订还依赖 [活动处理器](../api/_lib/admin-campaigns.js) 与数据库偏好设置。不得跨通道重复发送。
- Supabase 的 [旧注销验证码函数](../supabase/functions/send-account-deletion-code/index.ts) 保留了退役响应。进入该处理器后返回 HTTP 410。控制台显示已部署并不代表它仍会发信。排查当前注销链路请从 [隐私门户](../privacy.html) 和 [同源接口](../api/delete-account.js) 开始。

## 复查和恢复

1. 记录当前生产 SHA、部署 ID、线上域名和正在使用的分支。重新读取平台状态，避免根据旧清单操作。
2. 在隔离工作副本按 [README](../README.md#development-and-verification) 完整构建。使用合成数据验证写入、邮件、用户隔离、权限拒绝、失败重试以及旧数据兼容。
3. 合并后核对 `main`、Vercel 生产 SHA、READY 状态与实际域名。验证页面内容和资源版本、API 响应及日志。预期的匿名拒绝与服务故障分开记录。
4. 如发现回归，暂停后续合并，定位引入问题的提交。优先以可审查的修复或 `git revert` 恢复并复测。必要时在获授权范围内回滚到已验证且与当前数据兼容的部署。应用回滚不会还原数据库或撤回邮件。
5. 如需恢复误删分支，先核对远端同名分支不存在、原提交仍可达，再按记录从原 SHA 重建。不得覆盖后来创建的同名分支。
