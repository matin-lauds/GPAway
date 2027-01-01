# GPAway

[![构建与测试](https://github.com/matin-lauds/GPAway/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/matin-lauds/GPAway/actions/workflows/ci.yml)

[官网](https://gpaway.cn) · [Course Sync](https://gpaway.cn/app/settings/sync) · [使用指南](README.zh-CN.md) · [English](../README.md)

GPAway 是面向温州肯恩大学学生的独立学业规划平台，集 KeanWISE 课程检索、学期规划和中美两套课程体系的绩点管理于一体。

[![按班级、时间和教室展示的周课表](previews/calendar.webp)](screenshots/calendar.png)

课程目录、注册课程和日历共用一份课表。GPAway 的 AI 助手 Matins 会根据先修要求和学生偏好推荐教学班。

| KeanWISE 课程目录 | Matins 排课 |
| --- | --- |
| [![KeanWISE 的教学班与余位](previews/catalog.webp)](screenshots/catalog.png) | [![Matins 建议的排课方案](previews/matins.webp)](screenshots/matins.png) |

> **学校数据仅供读取。** 所有更改仅保存在 GPAway。正式选课、退课和审批均由学校办理。

## 主要功能

GPAway 支持英语、简体中文和繁体中文。以下截图使用示例数据。

### 课程与课表

**KeanWISE 检索**支持按学期、教师和余位筛选教学班，学生可以收藏备选班级。

<details>
<summary>5 张截图</summary>

**余位与已选教学班**

[![余位与已选教学班](previews/keanwise/kw-seat-status.webp)](screenshots/keanwise/kw-seat-status.webp)

| 课程收藏 | 换班或保留两个班 |
| --- | --- |
| [![课程收藏](previews/keanwise/favorites.webp)](screenshots/keanwise/favorites.webp) | [![换班或保留两个班](previews/keanwise/kw-swap.webp)](screenshots/keanwise/kw-swap.webp) |

| 可变学分 | 时间与学分检查 |
| --- | --- |
| [![可变学分](previews/keanwise/kw-variable-credits.webp)](screenshots/keanwise/kw-variable-credits.webp) | [![时间与学分检查](previews/keanwise/kw-conflict-load.webp)](screenshots/keanwise/kw-conflict-load.webp) |

</details>

**课程详情**展示课程简介和 KeanWISE 为该教学班列出的先修要求。

<details>
<summary>6 张截图</summary>

| 单门先修课 | 可替代的先修课 |
| --- | --- |
| [![单门先修课](previews/keanwise/kw-single.webp)](screenshots/keanwise/kw-single.webp) | [![可替代的先修课](previews/keanwise/kw-section.webp)](screenshots/keanwise/kw-section.webp) |

| 已收藏的教学班 | 辅修课程先修要求 |
| --- | --- |
| [![已收藏的教学班](previews/keanwise/kw-favorite-detail.webp)](screenshots/keanwise/kw-favorite-detail.webp) | [![辅修课程先修要求](previews/degree/minor-requisites.webp)](screenshots/degree/minor-requisites.webp) |

| 重新查询 | 未列出先修要求 |
| --- | --- |
| [![重新查询](previews/keanwise/kw-retry.webp)](screenshots/keanwise/kw-retry.webp) | [![未列出先修要求](previews/keanwise/kw-no-section-listing.webp)](screenshots/keanwise/kw-no-section-listing.webp) |

</details>

**注册课程**按学期记录成绩、重修、学分上限和 Advisor 批准情况。

<details>
<summary>8 张截图</summary>

| 注册课程与绩点 | 常规学期与冬夏学期 |
| --- | --- |
| [![注册课程与绩点](previews/records/us-registration.webp)](screenshots/records/us-registration.webp) | [![常规学期与冬夏学期](previews/records/us-term-history.webp)](screenshots/records/us-term-history.webp) |

| 分数与等级成绩 | 安排重修 |
| --- | --- |
| [![分数与等级成绩](previews/records/us-grade-entry.webp)](screenshots/records/us-grade-entry.webp) | [![安排重修](previews/records/us-retake.webp)](screenshots/records/us-retake.webp) |

| 移除课程 | 恢复未关联的成绩 |
| --- | --- |
| [![移除课程](previews/records/us-remove-course.webp)](screenshots/records/us-remove-course.webp) | [![恢复未关联的成绩](previews/settings/settings-historical-grades.webp)](screenshots/settings/settings-historical-grades.webp) |

| 学分上限与学费估算 | 记录 Advisor 批准 |
| --- | --- |
| [![学分上限与学费估算](previews/records/us-credit-limit.webp)](screenshots/records/us-credit-limit.webp) | [![记录 Advisor 批准](previews/records/us-approved-load.webp)](screenshots/records/us-approved-load.webp) |

</details>

**手动添加**支持选修课、主辅修培养计划中的课程以及配套实验课。

<details>
<summary>6 张截图</summary>

| 从培养计划选课 | 从辅修选课 |
| --- | --- |
| [![从培养计划选课](previews/records/us-manual-plan.webp)](screenshots/records/us-manual-plan.webp) | [![从辅修选课](previews/records/us-manual-minor.webp)](screenshots/records/us-manual-minor.webp) |

| 从全部课程选课 | 人文选修课 |
| --- | --- |
| [![从全部课程选课](previews/records/us-manual-all.webp)](screenshots/records/us-manual-all.webp) | [![人文选修课](previews/records/us-elective-picker.webp)](screenshots/records/us-elective-picker.webp) |

| 通识教育要求 | 配套讲座与实验课 |
| --- | --- |
| [![通识教育要求](previews/degree/ge-catalog.webp)](screenshots/degree/ge-catalog.webp) | [![配套讲座与实验课](previews/records/ge-lab-pair.webp)](screenshots/records/ge-lab-pair.webp) |

</details>

**周课表**按学期和校区匹配导入的班级，标出时间冲突，打印时采用横向排版。

<details>
<summary>4 张截图</summary>

| 课程详情 | 时间冲突 |
| --- | --- |
| [![课程详情](previews/calendar/calendar-section.webp)](screenshots/calendar/calendar-section.webp) | [![时间冲突](previews/calendar/calendar-conflict.webp)](screenshots/calendar/calendar-conflict.webp) |

| 选择班级与时间待定的课程 | A4 横向打印 |
| --- | --- |
| [![选择班级与时间待定的课程](previews/calendar/calendar-pending.webp)](screenshots/calendar/calendar-pending.webp) | [![A4 横向打印](previews/calendar/calendar-print.webp)](screenshots/calendar/calendar-print.webp) |

</details>

**日历订阅**共用一条私密链接，各学期可以单独暂停、恢复或移除。

<details>
<summary>9 张截图</summary>

**管理日历订阅**

[![管理日历订阅](previews/subscriptions/sub-manage.webp)](screenshots/subscriptions/sub-manage.webp)

| 单学期订阅 | 多年订阅 |
| --- | --- |
| [![单学期订阅](previews/subscriptions/sub-activate.webp)](screenshots/subscriptions/sub-activate.webp) | [![多年订阅](previews/subscriptions/sub-activate-multiple.webp)](screenshots/subscriptions/sub-activate-multiple.webp) |

| 订阅范围与有效期 | 恢复已移除的学期 |
| --- | --- |
| [![订阅范围与有效期](previews/subscriptions/sub-single-term.webp)](screenshots/subscriptions/sub-single-term.webp) | [![恢复已移除的学期](previews/subscriptions/sub-restore-term.webp)](screenshots/subscriptions/sub-restore-term.webp) |

| 更换私密链接 | 应用新套餐权益 |
| --- | --- |
| [![更换私密链接](previews/subscriptions/sub-copy.webp)](screenshots/subscriptions/sub-copy.webp) | [![应用新套餐权益](previews/subscriptions/sub-benefits.webp)](screenshots/subscriptions/sub-benefits.webp) |

| 删除后重新开通 | 到期续订 |
| --- | --- |
| [![删除后重新开通](previews/subscriptions/sub-reactivate.webp)](screenshots/subscriptions/sub-reactivate.webp) | [![到期续订](previews/subscriptions/sub-renew.webp)](screenshots/subscriptions/sub-renew.webp) |

</details>

**Course Sync 插件**按学期和校区分组显示 KeanWISE 课程。勾选要导入的课表和成绩后即可同步到 GPAway。

<details>
<summary>8 张截图</summary>

| 安装 Course Sync | 已导入的注册课程 |
| --- | --- |
| [![安装 Course Sync](previews/extension/course-sync.webp)](screenshots/extension/course-sync.webp) | [![已导入的注册课程](previews/extension/plugin-schedule-import.webp)](screenshots/extension/plugin-schedule-import.webp) |

| 课表 | 期末成绩 |
| --- | --- |
| [![课表](previews/extension/plugin-schedule.webp)](screenshots/extension/plugin-schedule.webp) | [![期末成绩](previews/extension/plugin-grades.webp)](screenshots/extension/plugin-grades.webp) |

| 中方课程 | 云端同步确认 |
| --- | --- |
| [![中方课程](previews/extension/plugin-core.webp)](screenshots/extension/plugin-core.webp) | [![云端同步确认](previews/extension/plugin-grades-receipt.webp)](screenshots/extension/plugin-grades-receipt.webp) |

| 已导入的成绩 | 已导入的中方课程 |
| --- | --- |
| [![已导入的成绩](previews/extension/plugin-grades-import.webp)](screenshots/extension/plugin-grades-import.webp) | [![已导入的中方课程](previews/extension/plugin-core-import.webp)](screenshots/extension/plugin-core-import.webp) |

</details>

### 学位进度与绩点

**培养计划**列出尚未完成的要求，并按中美两套绩点规则分别试算。

<details>
<summary>8 张截图</summary>

| 分学期培养计划 | 中方课程记录 |
| --- | --- |
| [![分学期培养计划](previews/degree/degree-plan.webp)](screenshots/degree/degree-plan.webp) | [![中方课程记录](previews/grading/china-records.webp)](screenshots/grading/china-records.webp) |

| 美方绩点试算 | 中方绩点试算 |
| --- | --- |
| [![美方绩点试算](previews/degree/us-forecast.webp)](screenshots/degree/us-forecast.webp) | [![中方绩点试算](previews/grading/china-forecast.webp)](screenshots/grading/china-forecast.webp) |

| 美方绩点规则 | 中方绩点规则 |
| --- | --- |
| [![美方绩点规则](previews/grading/gpa-us-rules.webp)](screenshots/grading/gpa-us-rules.webp) | [![中方绩点规则](previews/grading/gpa-china-rules.webp)](screenshots/grading/gpa-china-rules.webp) |

| 分数区间与绩点 | 修读状态与成绩 |
| --- | --- |
| [![分数区间与绩点](previews/grading/gpa-us-ranges.webp)](screenshots/grading/gpa-us-ranges.webp) | [![修读状态与成绩](previews/grading/china-grade-entry.webp)](screenshots/grading/china-grade-entry.webp) |

</details>

**课程指南**支持对比两校区的开课情况，也可附上公开依据提交更正。

<details>
<summary>6 张截图</summary>

| 温州肯恩大学 | 肯恩大学 |
| --- | --- |
| [![温州肯恩大学](previews/degree/guide-wenzhou.webp)](screenshots/degree/guide-wenzhou.webp) | [![肯恩大学](previews/degree/guide-union.webp)](screenshots/degree/guide-union.webp) |

| 按名称或课号搜索 | 两校区开课对比 |
| --- | --- |
| [![按名称或课号搜索](previews/degree/course-search.webp)](screenshots/degree/course-search.webp) | [![两校区开课对比](previews/degree/course-comparison.webp)](screenshots/degree/course-comparison.webp) |

| 查找体育课 | 反馈目录错误 |
| --- | --- |
| [![查找体育课](previews/grading/china-lookup.webp)](screenshots/grading/china-lookup.webp) | [![反馈目录错误](previews/degree/course-feedback.webp)](screenshots/degree/course-feedback.webp) |

</details>

**辅修要求**列出最低成绩、选修课组以及与主修重叠的课程。

<details>
<summary>4 张截图</summary>

| 辅修目录 | 与主修重叠的课程 |
| --- | --- |
| [![辅修目录](previews/degree/minor-list.webp)](screenshots/degree/minor-list.webp) | [![与主修重叠的课程](previews/degree/minor-economics.webp)](screenshots/degree/minor-economics.webp) |

| 最低成绩要求 | 选修课组 |
| --- | --- |
| [![最低成绩要求](previews/degree/minor-finance.webp)](screenshots/degree/minor-finance.webp) | [![选修课组](previews/degree/minor-electives.webp)](screenshots/degree/minor-electives.webp) |

</details>

**中方课程记录**涵盖体育与艺术学分、出勤、活动时长和重修情况。

<details>
<summary>4 张截图</summary>

| 体育与艺术学分 | 编辑选修课 |
| --- | --- |
| [![体育与艺术学分](previews/grading/china-pe-arts.webp)](screenshots/grading/china-pe-arts.webp) | [![编辑选修课](previews/grading/china-elective.webp)](screenshots/grading/china-elective.webp) |

| 出勤与时长 | 重修记录 |
| --- | --- |
| [![出勤与时长](previews/grading/china-attendance.webp)](screenshots/grading/china-attendance.webp) | [![重修记录](previews/grading/china-retake-history.webp)](screenshots/grading/china-retake-history.webp) |

</details>

### Matins

**Matins 启用引导**介绍学业问答、站内操作和可选的图片处理权限。

<details>
<summary>4 张截图</summary>

| 认识 Matins | 学业问答 |
| --- | --- |
| [![认识 Matins](previews/matins/welcome.webp)](screenshots/matins/welcome.webp) | [![学业问答](previews/matins/examples.webp)](screenshots/matins/examples.webp) |

| 可执行的操作 | 数据与上传权限 |
| --- | --- |
| [![可执行的操作](previews/matins/actions.webp)](screenshots/matins/actions.webp) | [![数据与上传权限](previews/matins/permissions.webp)](screenshots/matins/permissions.webp) |

</details>

**会话管理**支持自定义快捷指令、置顶、归档和逐条评价回答。

<details>
<summary>6 张截图</summary>

| 新建会话与最近会话 | 自定义快捷指令 |
| --- | --- |
| [![新建会话与最近会话](previews/matins/workspace.webp)](screenshots/matins/workspace.webp) | [![自定义快捷指令](previews/matins/shortcuts.webp)](screenshots/matins/shortcuts.webp) |

| 置顶、重命名、归档与删除 | 查看和恢复已归档会话 |
| --- | --- |
| [![置顶、重命名、归档与删除](previews/matins/history.webp)](screenshots/matins/history.webp) | [![查看和恢复已归档会话](previews/matins/archive.webp)](screenshots/matins/archive.webp) |

| 复制、重试与评价回答 | 打开课程目录或收藏 |
| --- | --- |
| [![复制、重试与评价回答](previews/matins/feedback.webp)](screenshots/matins/feedback.webp) | [![打开课程目录或收藏](previews/matins/navigation.webp)](screenshots/matins/navigation.webp) |

</details>

**排课方案**考虑教师和时间偏好，学生可预览、保存或撤销方案。

<details>
<summary>7 张截图</summary>

**打开已保存的课表或撤销保存**

[![打开已保存的课表或撤销保存](previews/matins/calendar-save.webp)](screenshots/matins/calendar-save.webp)

| 核对先修要求 | 课程对比 |
| --- | --- |
| [![核对先修要求](previews/matins/prerequisites.webp)](screenshots/matins/prerequisites.webp) | [![课程对比](previews/matins/compare.webp)](screenshots/matins/compare.webp) |

| 学位要求核对 | 拟订学习计划 |
| --- | --- |
| [![学位要求核对](previews/matins/degree-audit.webp)](screenshots/matins/degree-audit.webp) | [![拟订学习计划](previews/matins/study-plan.webp)](screenshots/matins/study-plan.webp) |

| 核对学期与学分 | 保存或撤销计划 |
| --- | --- |
| [![核对学期与学分](previews/matins/review-plan.webp)](screenshots/matins/review-plan.webp) | [![保存或撤销计划](previews/matins/plan-saved.webp)](screenshots/matins/plan-saved.webp) |

</details>

**成绩单预览**支持在导入前逐行核对和修正课程与成绩。

<details>
<summary>6 张截图</summary>

| 已出分与待出分的课程 | 添加图片与文档 |
| --- | --- |
| [![已出分与待出分的课程](previews/matins/grades.webp)](screenshots/matins/grades.webp) | [![添加图片与文档](previews/matins/attachments.webp)](screenshots/matins/attachments.webp) |

| 图片权限 | 预览已发送的附件 |
| --- | --- |
| [![图片权限](previews/matins/image-permission.webp)](screenshots/matins/image-permission.webp) | [![预览已发送的附件](previews/matins/image-viewer.webp)](screenshots/matins/image-viewer.webp) |

| 逐行核对和编辑成绩单 | 导入成绩或撤销更改 |
| --- | --- |
| [![逐行核对和编辑成绩单](previews/matins/transcript-review.webp)](screenshots/matins/transcript-review.webp) | [![导入成绩或撤销更改](previews/matins/transcript-import.webp)](screenshots/matins/transcript-import.webp) |

</details>

**学业咨询**涵盖绩点目标和升学准备，必要时可查阅公开资料。

<details>
<summary>4 张截图</summary>

| 学业概览 | 绩点目标与预测 |
| --- | --- |
| [![学业概览](previews/matins/academic-overview.webp)](screenshots/matins/academic-overview.webp) | [![绩点目标与预测](previews/matins/gpa.webp)](screenshots/matins/gpa.webp) |

| 研究生申请准备 | 自动检索与官方来源 |
| --- | --- |
| [![研究生申请准备](previews/matins/graduate-guidance.webp)](screenshots/matins/graduate-guidance.webp) | [![自动检索与官方来源](previews/matins/research-sources.webp)](screenshots/matins/research-sources.webp) |

</details>

**Matins 偏好设置**可调整模型、推理强度和助手记住的内容。

<details>
<summary>4 张截图</summary>

| 模型选择 | 推理强度 |
| --- | --- |
| [![模型选择](previews/matins/models.webp)](screenshots/matins/models.webp) | [![推理强度](previews/matins/reasoning.webp)](screenshots/matins/reasoning.webp) |

| 管理已保存的偏好 | 审核记忆建议 |
| --- | --- |
| [![管理已保存的偏好](previews/matins/memory.webp)](screenshots/matins/memory.webp) | [![审核记忆建议](previews/matins/memory-draft.webp)](screenshots/matins/memory-draft.webp) |

</details>

### 账号与设置

**注册与入门**保留学院、专业与入学年份。GPAway 根据温肯教学校历自动确定年级和学期。

<details>
<summary>8 张截图</summary>

| 平台概览 | 交互式绩点预览 |
| --- | --- |
| [![平台概览](previews/overview/welcome.webp)](screenshots/overview/welcome.webp) | [![交互式绩点预览](previews/overview/demo-calculator.webp)](screenshots/overview/demo-calculator.webp) |

| 创建账号 | 设置密码 |
| --- | --- |
| [![创建账号](previews/access/register-email.webp)](screenshots/access/register-email.webp) | [![设置密码](previews/access/register-password.webp)](screenshots/access/register-password.webp) |

| 条款与可选邮件推送 | 验证注册邮箱 |
| --- | --- |
| [![条款与可选邮件推送](previews/access/register-terms.webp)](screenshots/access/register-terms.webp) | [![验证注册邮箱](previews/access/register-verify.webp)](screenshots/access/register-verify.webp) |

| 设置学业计划 | 更改学院或专业 |
| --- | --- |
| [![设置学业计划](previews/access/register-onboarding.webp)](screenshots/access/register-onboarding.webp) | [![更改学院或专业](previews/settings/settings-major.webp)](screenshots/settings/settings-major.webp) |

</details>

**登录与找回**支持邮箱、Google、Microsoft 和通行密钥登录，并提供账号恢复选项。

<details>
<summary>10 张截图</summary>

| 登录方式 | 界面语言 |
| --- | --- |
| [![登录方式](previews/access/login-options.webp)](screenshots/access/login-options.webp) | [![界面语言](previews/access/login-language.webp)](screenshots/access/login-language.webp) |

| 密码登录 | 获取邮箱验证码 |
| --- | --- |
| [![密码登录](previews/access/login-password.webp)](screenshots/access/login-password.webp) | [![获取邮箱验证码](previews/access/login-email.webp)](screenshots/access/login-email.webp) |

| 核验登录验证码 | 动态验证 |
| --- | --- |
| [![核验登录验证码](previews/access/login-email-verify.webp)](screenshots/access/login-email-verify.webp) | [![动态验证](previews/access/login-authenticator.webp)](screenshots/access/login-authenticator.webp) |

| 使用恢复码 | 忘记密码 |
| --- | --- |
| [![使用恢复码](previews/access/login-recovery.webp)](screenshots/access/login-recovery.webp) | [![忘记密码](previews/access/login-forgot.webp)](screenshots/access/login-forgot.webp) |

| 验证找回邮箱 | 设置新密码 |
| --- | --- |
| [![验证找回邮箱](previews/access/login-reset.webp)](screenshots/access/login-reset.webp) | [![设置新密码](previews/access/login-new-password.webp)](screenshots/access/login-new-password.webp) |

</details>

**个人资料**可修改显示名称、头像、登录邮箱和密码。

<details>
<summary>8 张截图</summary>

| 设置概览 | 个人资料 |
| --- | --- |
| [![设置概览](previews/settings/settings-overview.webp)](screenshots/settings/settings-overview.webp) | [![个人资料](previews/settings/settings-profile.webp)](screenshots/settings/settings-profile.webp) |

| 显示名称 | 更换或恢复头像 |
| --- | --- |
| [![显示名称](previews/settings/settings-display-name.webp)](screenshots/settings/settings-display-name.webp) | [![更换或恢复头像](previews/settings/settings-avatar.webp)](screenshots/settings/settings-avatar.webp) |

| 调整和裁剪照片 | 更改登录邮箱 |
| --- | --- |
| [![调整和裁剪照片](previews/settings/settings-avatar-crop.webp)](screenshots/settings/settings-avatar-crop.webp) | [![更改登录邮箱](previews/settings/settings-email.webp)](screenshots/settings/settings-email.webp) |

| 修改密码 | 确认退出登录 |
| --- | --- |
| [![修改密码](previews/settings/settings-password.webp)](screenshots/settings/settings-password.webp) | [![确认退出登录](previews/settings/settings-logout.webp)](screenshots/settings/settings-logout.webp) |

</details>

**学期与备份设置**可切换当前学期，并在恢复备份前预览学业记录。

<details>
<summary>6 张截图</summary>

| 当前学期 | 选择学期 |
| --- | --- |
| [![当前学期](previews/settings/settings-semester.webp)](screenshots/settings/settings-semester.webp) | [![选择学期](previews/settings/settings-semester-picker.webp)](screenshots/settings/settings-semester-picker.webp) |

| 本地备份选项 | 保存文件或复制文本 |
| --- | --- |
| [![本地备份选项](previews/settings/settings-backup.webp)](screenshots/settings/settings-backup.webp) | [![保存文件或复制文本](previews/settings/settings-backup-export.webp)](screenshots/settings/settings-backup-export.webp) |

| 选择文件或粘贴 JSON | 恢复前核对 |
| --- | --- |
| [![选择文件或粘贴 JSON](previews/settings/settings-backup-import.webp)](screenshots/settings/settings-backup-import.webp) | [![恢复前核对](previews/settings/settings-backup-confirm.webp)](screenshots/settings/settings-backup-confirm.webp) |

</details>

**会员页面**对比 Free、Plus 和 Pro 的权益、用量限制和日历订阅期限。

<details>
<summary>3 张截图</summary>

| 套餐对比 | 加入或退出候补名单 |
| --- | --- |
| [![套餐对比](previews/overview/membership.webp)](screenshots/overview/membership.webp) | [![加入或退出候补名单](previews/overview/membership-waitlist.webp)](screenshots/overview/membership-waitlist.webp) |

**用量与重置时间**

[![用量与重置时间](previews/matins/usage.webp)](screenshots/matins/usage.webp)

</details>

**账号保护**提供动态验证码、通行密钥和近期账号活动记录。

<details>
<summary>8 张截图</summary>

| 账号保护 | 最近的账号活动 |
| --- | --- |
| [![账号保护](previews/security/settings-security.webp)](screenshots/security/settings-security.webp) | [![最近的账号活动](previews/credentials/privacy-account-log.webp)](screenshots/credentials/privacy-account-log.webp) |

| 添加动态验证器 | 创建通行密钥 |
| --- | --- |
| [![添加动态验证器](previews/security/settings-authenticator-setup.webp)](screenshots/security/settings-authenticator-setup.webp) | [![创建通行密钥](previews/security/settings-passkey-setup.webp)](screenshots/security/settings-passkey-setup.webp) |

| 重置动态验证器 | 重置通行密钥 |
| --- | --- |
| [![重置动态验证器](previews/security/settings-authenticator-manage.webp)](screenshots/security/settings-authenticator-manage.webp) | [![重置通行密钥](previews/security/settings-passkey-manage.webp)](screenshots/security/settings-passkey-manage.webp) |

| 关闭两步验证 | 关闭通行密钥登录 |
| --- | --- |
| [![关闭两步验证](previews/security/settings-authenticator-disable.webp)](screenshots/security/settings-authenticator-disable.webp) | [![关闭通行密钥登录](previews/security/settings-passkey-disable.webp)](screenshots/security/settings-passkey-disable.webp) |

</details>

### 隐私与安全

**隐私中心**可查看账号状态和受限账号的申诉进度。

<details>
<summary>6 张截图</summary>

| 隐私中心服务 | 登录隐私中心 |
| --- | --- |
| [![隐私中心服务](previews/privacy/privacy-overview.webp)](screenshots/privacy/privacy-overview.webp) | [![登录隐私中心](previews/privacy/privacy-login.webp)](screenshots/privacy/privacy-login.webp) |

| 使用密码验证 | 账号限制 |
| --- | --- |
| [![使用密码验证](previews/privacy/privacy-password.webp)](screenshots/privacy/privacy-password.webp) | [![账号限制](previews/access/account-status.webp)](screenshots/access/account-status.webp) |

| 提交申诉 | 审核进度 |
| --- | --- |
| [![提交申诉](previews/access/account-appeal.webp)](screenshots/access/account-appeal.webp) | [![审核进度](previews/access/account-review.webp)](screenshots/access/account-review.webp) |

</details>

**授权管理**涵盖服务协议、推广邮件和 Matins 权限。

<details>
<summary>7 张截图</summary>

| 服务条款 | 隐私政策 |
| --- | --- |
| [![服务条款](previews/privacy/privacy-terms.webp)](screenshots/privacy/privacy-terms.webp) | [![隐私政策](previews/privacy/privacy-policy.webp)](screenshots/privacy/privacy-policy.webp) |

| 取消订阅邮件 | 重新订阅邮件 |
| --- | --- |
| [![取消订阅邮件](previews/privacy/privacy-email.webp)](screenshots/privacy/privacy-email.webp) | [![重新订阅邮件](previews/privacy/privacy-email-unsubscribed.webp)](screenshots/privacy/privacy-email-unsubscribed.webp) |

| Matins 与图片权限 | 核对撤回授权的影响 |
| --- | --- |
| [![Matins 与图片权限](previews/privacy/privacy-matins.webp)](screenshots/privacy/privacy-matins.webp) | [![核对撤回授权的影响](previews/privacy/privacy-matins-withdraw.webp)](screenshots/privacy/privacy-matins-withdraw.webp) |

**已撤回授权**

[![已撤回授权](previews/privacy/privacy-matins-withdrawn.webp)](screenshots/privacy/privacy-matins-withdrawn.webp)

</details>

**个人数据申请**支持验证身份后下载数据副本或注销账号。

<details>
<summary>5 张截图</summary>

| 申请数据副本 | 验证申请 |
| --- | --- |
| [![申请数据副本](previews/privacy/privacy-export.webp)](screenshots/privacy/privacy-export.webp) | [![验证申请](previews/privacy/privacy-export-verify.webp)](screenshots/privacy/privacy-export-verify.webp) |

| 申请进度与下载 | 验证下载 |
| --- | --- |
| [![申请进度与下载](previews/privacy/privacy-history.webp)](screenshots/privacy/privacy-history.webp) | [![验证下载](previews/privacy/privacy-download-verify.webp)](screenshots/privacy/privacy-download-verify.webp) |

**注销账号**

[![注销账号](previews/privacy/privacy-delete.webp)](screenshots/privacy/privacy-delete.webp)

</details>

**动态验证器管理**支持命名、暂停、更换或移除已绑定的设备。

<details>
<summary>6 张截图</summary>

| 验证器设备 | 命名并绑定设备 |
| --- | --- |
| [![验证器设备](previews/credentials/privacy-authenticator.webp)](screenshots/credentials/privacy-authenticator.webp) | [![命名并绑定设备](previews/credentials/privacy-authenticator-setup.webp)](screenshots/credentials/privacy-authenticator-setup.webp) |

| 暂停验证 | 恢复验证 |
| --- | --- |
| [![暂停验证](previews/credentials/privacy-authenticator-disable.webp)](screenshots/credentials/privacy-authenticator-disable.webp) | [![恢复验证](previews/credentials/privacy-authenticator-enable.webp)](screenshots/credentials/privacy-authenticator-enable.webp) |

| 更换动态验证器 | 移除动态验证器 |
| --- | --- |
| [![更换动态验证器](previews/credentials/privacy-authenticator-reset.webp)](screenshots/credentials/privacy-authenticator-reset.webp) | [![移除动态验证器](previews/credentials/privacy-authenticator-remove.webp)](screenshots/credentials/privacy-authenticator-remove.webp) |

</details>

**通行密钥管理**涵盖已注册的凭据、登录开关和恢复码。

<details>
<summary>6 张截图</summary>

| 通行密钥与恢复码 | 验证新通行密钥 |
| --- | --- |
| [![通行密钥与恢复码](previews/credentials/privacy-passkeys.webp)](screenshots/credentials/privacy-passkeys.webp) | [![验证新通行密钥](previews/credentials/privacy-passkey-setup.webp)](screenshots/credentials/privacy-passkey-setup.webp) |

| 暂停通行密钥登录 | 恢复通行密钥登录 |
| --- | --- |
| [![暂停通行密钥登录](previews/credentials/privacy-passkey-disable.webp)](screenshots/credentials/privacy-passkey-disable.webp) | [![恢复通行密钥登录](previews/credentials/privacy-passkey-enable.webp)](screenshots/credentials/privacy-passkey-enable.webp) |

| 更换通行密钥 | 移除通行密钥 |
| --- | --- |
| [![更换通行密钥](previews/credentials/privacy-passkey-reset.webp)](screenshots/credentials/privacy-passkey-reset.webp) | [![移除通行密钥](previews/credentials/privacy-passkey-remove.webp)](screenshots/credentials/privacy-passkey-remove.webp) |

</details>

### 管理后台

**管理后台**集中处理课程资料更正、申诉、数据申请和支持消息。

<details>
<summary>7 张截图</summary>

**待办概览**

[![待办概览](previews/staff/overview.webp)](screenshots/staff/overview.webp)

| 课程反馈审核 | 课程目录编辑 |
| --- | --- |
| [![课程反馈审核](previews/staff/feedback.webp)](screenshots/staff/feedback.webp) | [![课程目录编辑](previews/staff/course-editor.webp)](screenshots/staff/course-editor.webp) |

| 待处理申诉 | 数据导出申请 |
| --- | --- |
| [![待处理申诉](previews/staff/appeals.webp)](screenshots/staff/appeals.webp) | [![数据导出申请](previews/staff/exports.webp)](screenshots/staff/exports.webp) |

| 条款编辑 | 支持收件箱 |
| --- | --- |
| [![条款编辑](previews/staff/documents.webp)](screenshots/staff/documents.webp) | [![支持收件箱](previews/staff/inbox.webp)](screenshots/staff/inbox.webp) |

</details>

## 技术栈与开发

- **网页应用** · JavaScript、React 与 esbuild
- **后端服务** · 部署在 Vercel 上的 Node.js、Supabase Auth、PostgreSQL 与 Resend
- **Course Sync** · 适用于 Chromium 浏览器的 Manifest V3 扩展

获授权的维护者使用 Node.js 24 和 npm。[构建与测试指南](README.zh-CN.md#开发与验证)涵盖网页应用、Matins 离线检查和打包后的浏览器扩展。

[系统架构](architecture.md) · [运行维护](operations.md) · [持续集成流程](../.github/workflows/ci.yml)

## 支持与安全

[反馈产品问题](https://github.com/matin-lauds/GPAway/issues/new?template=bug.yml) · [提交课程更正](https://github.com/matin-lauds/GPAway/issues/new?template=curriculum.yml) · [联系支持](mailto:support@gpaway.cn)

安全与隐私问题请按[安全政策](../SECURITY.md)私下发送至 [privacy@gpaway.cn](mailto:privacy@gpaway.cn)。请勿在公开议题中发布学生记录、登录凭据或日历订阅链接。

[隐私中心](https://privacy.gpaway.cn/) · [隐私政策](https://gpaway.cn/legal/privacy) · [服务条款](https://gpaway.cn/legal/terms)

## 许可

GPAway 由 [Amireux (@matin-lauds)](https://github.com/matin-lauds) 独立维护，与温州肯恩大学和肯恩大学均无隶属关系。

根据 [GPAway 专有许可](../LICENSE)，超出许可范围的使用须事先取得书面同意，所有模型和服务商均不得使用仓库内容训练 AI。
