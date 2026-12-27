# GPAway

**面向温州肯恩大学本科生的学业规划与 GPA 管理平台。** 将个人修读记录与四年培养方案、双校课程目录和辅修要求放在一起，帮助学生核对已修学分、测算 GPA，并安排后续学期。

[访问主站](https://gpaway.cn/) · [进入应用](https://gpaway.cn/app) · [隐私门户](https://privacy.gpaway.cn/) · [服务条款](https://gpaway.cn/legal/terms) · [隐私权政策](https://gpaway.cn/legal/privacy)

> GPAway 由学生独立维护，**非温州肯恩大学或美国肯恩大学官方教务系统**。平台内的计划与导入操作只用于管理个人学业记录。正式选课、成绩、学分认定、辅修申请及毕业审核均以校方规定和正式记录为准。

## 第一次规划下学期

1. **确认个人学业信息。** 登录后核对入学级数、主修专业、培养方向和当前学期。先选定适用的培养方案，再检查各学期的课程安排。
2. **整理已有记录。** 在「注册课程」中管理实际修读的美方课程，在中方课程记录中核对相应科目。逐项检查课程代码、所属学期、学分、修读状态与成绩。
3. **查看学业概览。** 对照已完成、在修和剩余学分，检查学期及累计 GPA。遇到差异时，先核对成绩换算规则和课程是否计入绩点。
4. **筛选后续课程。** 从四年培养方案找到尚未完成的要求。在课程导览中按课号查看目标校区、学分、先修和同修条件，再对照辅修要求，将拟修课程放入「计划课程」。
5. **复核并备份。** 检查学期负担与课程顺序。通过「设置 → 数据备份 → 导出备份」保存 JSON 副本，随后在校方系统确认当期开课情况并办理正式选课。

桌面和移动界面均支持简体中文、繁体中文与英文。各项账号服务的可用范围以当前部署及账号权限为准。

## 学分与 GPA 如何计算

**取得学分和计入 GPA 是两个独立条件。** 平台按课程适用的规则将成绩转换为绩点，再用计入 GPA 的学分加权。计算逻辑见 [core-app.js](assets/core-app.js)。

假设同一统计范围内有以下三门课，使用仓库中的默认参考规则。

| 课程 | 学分 | 成绩 | 计入 GPA 的学分 | 加权绩点 |
| --- | ---: | --- | ---: | ---: |
| 课程 A | 3 | A | 3 | 12 |
| 课程 B | 4 | B | 4 | 12 |
| 课程 C | 2 | P | 0 | — |

示例中三门课均取得学分，共 9 学分。P 按参考规则只计取得的学分，因此 GPA 为 `(3 × 4.0 + 4 × 3.0) ÷ (3 + 4) ≈ 3.43`。若统计范围内没有可计入 GPA 的学分，概览显示「—」。自定义换算规则、特殊课程和实际成绩可能改变结果，预测值仅供规划参考。

## 课程资料与来源

| 收录范围 | 数量 | 核对入口 |
| --- | ---: | --- |
| 温州肯恩大学本科专业及方向 | 21 | [四年培养方案](assets/major-plans.js) |
| 两个校区的美方课程课号，合并去重 | 4,553 | [课程目录构建脚本](scripts/build-catalog.cjs) |
| 中方国情、体育及艺术课程 | 68 | [中方课程导览](assets/guide.js) |
| 温州肯恩大学辅修 | 20 | [温肯辅修要求](assets/minor-plans.js) |
| 美国肯恩大学额外辅修 | 54 | [美肯辅修要求](assets/kean-minors.json) |
| 培养方案与辅修参考 PDF | 76 份 | [原始资料目录](docs/) |

数字描述仓库收录范围。当期班次、剩余名额和课程限制请在校方系统查询。同一课号在不同校区或入学年份下可能适用不同要求。若先修条件缺失、课程替代关系不明确或涉及跨校区修读，请核对对应年份的原始文件，并向所在学院确认。

### 浏览器课程同步

使用配套的 [Manifest V3 扩展](assets/plugin/manifest.json) 时，先在浏览器中登录自己的 KeanWISE 或中方教务系统，打开对应的课表或成绩页面，再主动启动扩展。核对识别出的新增课程、状态变化和成绩差异，勾选确认后导入 GPAway。

如果页面只显示部分学期，请先确认筛选范围。遇到缺失或重复的记录，先对照课程代码、学期与原始页面，再决定是否导入。扩展用于读取和整理记录，正式选课与退课仍需在学校系统中完成。

### Lauds 学业助手

按页面指引完成独立授权后，可使用 Lauds 查询课程资料、分析学业进度和拟订选课草案。例如，可以询问「按我的已修记录列出下学期可考虑的专业必修课，并标注仍需核实的先修条件」。

对于支持保存的草案，先预览拟加入的课程及提示，核对后再确认保存。若在预览后更新了学业档案，请重新预览。保存影响 GPAway 中的计划课程，相关检查见[课程规则](api/_lib/plan-rules.js)与[草案应用流程](api/_lib/ai-plan-apply.js)。

代码包含 SCNet 和 DeepSeek 等模型服务的接入逻辑。实际模型、额度及功能以站内显示为准。Plus、Pro 提供等待名单入口，具体开放情况以产品公告为准。

## 账户与个人资料

| 需要办理的事项 | 入口与用途 |
| --- | --- |
| 登录与身份验证 | 支持邮箱、Google 和 Microsoft 登录，并提供动态验证器（TOTP）、通行密钥（WebAuthn）、恢复码和安全通知。 |
| 迁移或恢复学业记录 | 使用应用内的数据备份功能导出或导入 JSON。导入前请先备份现有记录。已配置的云同步可用于跨设备访问。 |
| 查看个人数据与安全活动 | 在[隐私门户](https://privacy.gpaway.cn/)申请个人数据导出、查询导出历史和登录记录，或办理账号删除。删除前请保存需要保留的资料。 |
| 账户受限 | 使用[账号申诉入口](https://gpaway.cn/account/appeal)提交相关说明。授权工作人员通过[管理后台](https://admin.gpaway.cn/)处理。 |

学业备份用于恢复规划数据。需要了解个人数据处理范围、第三方服务和保留期限时，请查阅当前[隐私权政策](https://gpaway.cn/legal/privacy)与[服务条款](https://gpaway.cn/legal/terms)。

## 开发与验证

### 按 CI 流程构建

建议使用 Node.js 24 与 npm，与 [GitHub Actions 配置](.github/workflows/ci.yml) 保持一致。请在独立工作副本中执行，完整构建会同步静态协议内容并重写部分 HTML 文件中的资源版本和脚本策略。

```sh
git clone https://github.com/matin-lauds/GPAway.git
cd GPAway
npm ci
npm run build
node --check assets/core-bundle.js
```

[构建入口](scripts/build.cjs) 生成浏览器资源、服务端学业数据和课程同步扩展包。[package.json](package.json) 中的 `npm run build` 会在资源生成成功后自动运行 `npm test`。在已经构建的副本中，可用 `npm test` 单独重跑回归测试。若提示找不到生成文件，请先完整构建。

### 源码与构建产物

| 模块 | 维护入口 | 构建结果或作用 |
| --- | --- | --- |
| 页面与交互 | [主应用](index.html)、[欢迎页](welcome.html)、[界面资源](assets/) | HTML、CSS 和原生 JavaScript，部分界面由 React 与 esbuild 生成 |
| 课程与计算 | [课程构建](scripts/build-catalog.cjs)、[学业逻辑](assets/core-app.js) | `assets/course-data.json` 和 `assets/core-bundle.js` |
| 学业分析 | [提取资料](scripts/build-study.cjs)、[生成计算模块](scripts/build-academics.cjs) | `api/_lib/study-public.json` 和 `api/_lib/dashboard.cjs` |
| 云账户与组件 | [账户入口](assets/cloud-account-entry.js)、[React 组件](assets/glisse-ui.jsx) | `assets/cloud-account.js` 和 `assets/glisse-ui.js` |
| 浏览器扩展 | [扩展源码](assets/plugin/)、[打包脚本](scripts/build-plugin.cjs) | `assets/GPAway-course-sync-plugin.zip` |
| 服务端与数据 | [Vercel Functions](api/)、[路由配置](vercel.json)、[Supabase 迁移](supabase/migrations/) | 身份认证、学业记录、隐私流程及 AI 服务 |
| 测试与工具 | [scripts/](scripts/) | 课程数据处理、构建检查及自动化回归测试 |

静态页面只能预览部分交互。登录、云同步、邮件、隐私申请和模型调用需要独立配置服务端及相应的外部服务。请使用隔离的测试项目和合成数据，避免将生产凭据、真实学生记录或个人备份提交到仓库。

## 反馈与支持

| 渠道 | 适用问题 |
| --- | --- |
| [support@gpaway.cn](mailto:support@gpaway.cn) | 使用问题、课程数据纠错与账号支持 |
| [privacy@gpaway.cn](mailto:privacy@gpaway.cn) | 个人数据、隐私与权利请求 |
| [GitHub Issues](https://github.com/matin-lauds/GPAway/issues) | 可公开复现的程序问题或文档反馈 |

课程纠错请附校区、课程代码、适用年份以及可公开查阅的资料链接或 PDF 页码。程序反馈请说明所在页面、复现步骤、预期结果和实际表现。公开提交前请移除姓名、学号、邮箱、成绩及其他个人信息，切勿公开密码、验证码、验证器密钥或恢复码。

## 权利与声明

GPAway 由学生独立维护，不代表温州肯恩大学或美国肯恩大学。学校名称、培养方案及相关材料的权利归各自权利人所有。第三方组件和字体遵循各自许可，公开展示本仓库不改变第三方资料的权利和使用条件。

字体许可文件包括 [Fraunces](assets/fonts/fraunces-ofl.txt)、[Noto Sans SC](assets/fonts/noto-sans-sc-ofl.txt)、[Noto Serif](assets/fonts/noto-serif-ofl.txt)、[Source Han Serif](assets/fonts/source-han-serif-ofl.txt) 和 [Tinos](assets/fonts/tinos-ofl.txt)。
