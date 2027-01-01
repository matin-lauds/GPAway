# GPAway 使用指南

[项目概览](zh-CN.md) · [打开 GPAway](https://gpaway.cn/app) · [English](README.en.md) · [隐私中心](https://privacy.gpaway.cn/) · [服务条款](https://gpaway.cn/legal/terms) · [隐私政策](https://gpaway.cn/legal/privacy)

GPAway 是由学生独立维护的学业规划工具。你可以在同一份计划里核对学分、试排下学期的课、跟踪中美两套绩点，再把确定的上课时间订阅到手机日历。界面支持简体中文、繁体中文和英语。

> **站内操作只会修改你的 GPAway 记录。** 选班、移除、导入、标记 Advisor 已批准和 Matins 保存方案都不会向学校提交申请。正式选退课、成绩和学分认定以学校记录为准。

## 排好第一张课表

1. 打开[学期设置](https://gpaway.cn/app/settings/term)，确认当前学年和学期。在[注册课程](https://gpaway.cn/app/courses/us/registered)里登记准备修读的课。
2. 在[站内 KeanWISE 目录](https://gpaway.cn/app/keanwise)选同一学期，搜索课号或教师。选定科目后，可按课程编号或班级筛选。这两项未选时留空。选中具体教学班后，登记记录、目录状态和日历会一起更新。也可以从目录直接加入。
3. 打开[日历](https://gpaway.cn/app/calendar)检查上课日、地点、时间冲突和总学分。已有 Advisor 批准时可以在提醒右侧标记。更改计划后请重新核对批准范围。
4. 确定班次后，可以打印周课表，或使用只读订阅。需要保存可恢复的学业记录时，另在[数据备份](https://gpaway.cn/app/settings/backup)导出 JSON。

![含 GPAway 标志、周一至周五上课时段和班级明细的横向打印样张](calendar.png)

*以上为虚构课程数据生成的打印样张。*

### 登记了课程，为什么还看不到时间？

| 看到的情况 | 下一步 |
| --- | --- |
| 已登记，待关联班级 | 点“选择班级”，按完整班号和教师核对。选定后，该班所有课次一起加入日历。 |
| 待补课号 | 只有插件读到在册课程名却缺少课号时才会显示“手动输入课号”。输入 `MATH*2400` 或 `MATH*2400*W03`，再选班级。 |
| 学分待核对 | 可变学分课程以该班实际选定的学分为准。核对前请先检查学分范围和本学期计划。 |
| 正在同步课表 | 插件返回登记结果后，日历仍可继续查询。保持 GPAway 页面打开，查到后课表会自动刷新。 |
| 暂未读到课表 | 恢复连接后会自动重试，也可以点“重新查询”。已登记的班级会保留。 |
| 教师为 TBA | 教师尚未公布，已知的上课时间照常显示和订阅。 |
| 时间待定或缺少日期 | 检查目录中的班次详情。缺少排课依据时，日历不会编造时间。 |
| 课程或班次与预期不同 | 先核对学期、校区和班号，再确认是否要换班。收藏只记录感兴趣的班次。 |
| 官方系统已经变更 | 手动更新站内计划，或重新读取准备导入的学校页面。 |

「清空计划课程」只移除所选学期中状态为「计划中」的班级，包括 KeanWISE 的 Planned 和 Registered but not started（已注册未开课）。移除某门计划课的最后一个班级时，注册课程、已注册学分和站内 KeanWISE 课程状态会一起更新。修读中和已修课程只能在「注册课程」里移除。这些操作只影响 GPAway。

已修学期会保留在日历中。如果旧版清空课表或导入时只留下成绩，日历会在课表上方列出缺少班级的课号。在 **KeanWISE Timeline** 打开插件，核对并确认同步原班级，就能补回学校仍提供的课时。从日历或注册课程打开目录时会沿用所选学期和校区。若学校已下架该学期，需另选学期才能浏览其他课程。

### 先修要求看哪里？

目录和收藏中的课程简介独立显示，无需等待先修查询。在[站内 KeanWISE](https://gpaway.cn/app/keanwise)、课程收藏或日历中点开班级，查看相应学期、校区和班级的先修要求。课程导览和辅修清单显示课程通用要求，个别班级可能另有规定。

- 同一行里的 `or` 表示任选其一。「可同修」允许在同一学期修读。还要留意最低成绩、分级考试、同等资格和许可等条件。
- [KeanWISE 公开目录](https://kean-ss.colleague.elluciancloud.com/Student/Courses)没有列出先修要求时，详情中会隐藏这一栏。查询失败时可以点「重新查询」。两种情况都不能直接认定有选课资格。
- 也可以问 Matins “FIN 3310 有哪些先修课？”，再指定学期和班号。保存排课方案前，Matins 会重新核对所选班级和本人记录。

### 订阅与打印

在日历里点“订阅日历”，复制链接，在日历客户端选择“订阅日历”并粘贴。站内课表变更会更新订阅内容，实际刷新时间由客户端决定。网站没有单次 ICS 下载入口。

- 免费版首次选定一个学期，Plus 和 Pro 的链接有效期分别为两年和四年。以订阅窗口显示的范围和到期日为准。
- 可以按学期暂停、恢复、移除或重新添加。删除整条订阅会让原链接失效，站内课程仍保留。请在客户端另行移除旧订阅及其缓存。
- **持有链接的人能读取日程。** 请勿公开链接或带链接的截图。泄露时立即重置，并在自己的设备上替换旧链接。

打印默认采用 A4 横向。周一到周日始终保留，未确定时间的课次不打印。教师待定但已有时间的课程照常显示。分周上课的班级可在下方明细中核对每个时段的日期和教室。

## 从已有记录开始

**课程同步扩展**　从[设置 → 课程同步](https://gpaway.cn/app/settings/sync)获取[官方安装包](https://gpaway.cn/assets/GPAway-course-sync-plugin.zip)，解压后在支持的 Chromium 浏览器中加载。更新时替换原目录，在扩展管理页重新加载，并刷新 GPAway 和学校页面。

1. 在同一浏览器登录 GPAway 和 KeanWISE。在 KeanWISE 首页点扩展，扩展会打开 **Student Planning → Plan & Schedule → Timeline**。也可以在 Timeline 直接点。页面有未保存的输入或弹窗时，请先处理完再试。
2. 核对学期、班号和成绩，勾选后确认。仅计划、未注册的班级默认不勾选。只同步成绩可在 **Grades** 点扩展。扩展不会自动启动，也不会操作学校选退课。
3. GPAway 按学期、校区和完整班号查询课次，例如在 `Fall 2026 Wenzhou` 查询 `MATH*2400*W03`。没有 Wenzhou 的同名学期单独匹配。保留 GPAway 页面直到课表补齐，换设备前检查云端状态。

**自动更新**　登录 GPAway 时，系统仅核对计划中、尚未开课的班级。每个账号跨设备每 24 小时最多一轮。教师、时间和教室有变化时自动写回站内课表，不会用空白或 TBA 覆盖已知教师。修读中和已修完的课程不参与登录检查。主动使用扩展导入不受此限制。

注册时选择学院、专业和入学年份。GPAway 按[温肯教学校历](https://www.wku.edu.cn/zh-hans/academics/cal)推算当前年级与学期。北京时间开课日自动切换，假期和未公布的学期保留原选择。假期首次设置时沿用最近开课的学期。在[学期设置](https://gpaway.cn/app/settings/term)单独改年级不会更改入学年份，也不会关闭校历跟随。手动选择当前学期会关闭跟随，浏览其他学期不受影响。

**Matins**　在[工作区](https://gpaway.cn/app)单独启用。可以直接提问，也可以要求它根据本人记录准备一份可核对的方案。

- “下学期帮我排 MATH 1010 和 CPS 1032，周四留空，避开早八。”
- “把这门课换到下午，保留原老师，其他课不要动。”
- “上学期 ENG 1430 的成绩是多少？这学期重修后呢？”
- “请记住我偏好下午上课。” 先检查建议，再决定是否存入[记忆](https://gpaway.cn/app/ai/memory)。
- “这是我的成绩单，先列出可以导入的课程，已有成绩先不覆盖。”
- “按我的已修课程看，还差哪些先修课？分两个学期安排。”
- “我已经拿到多少学分？还差哪些毕业要求？”
- “按下学期的课算，累计 GPA 到 3.8 需要什么成绩？”
- “用我已经登记的课程换班，避开早课，缩短课间空档，总学分不变。”
- “我想毕业后申请这个硕士项目。查一下官网，结合我的本科课程，看看还缺什么准备。”

排课预览会列出换班前后的班号、总学分和每周空档。只说“避开早课”时，Matins 默认按 09:00 前不上课来找班，也可以指定更晚的时间。教师为 TBA 的班级仍可参与排课。确认换班后，站内注册课程和日历一起更新。

比较研究生项目时，请给出学校和项目名称。后续可以接着问辅修或起始学期。Matins 会把院校要求、偏好和个人准备建议分开，官网暂时无法核实时会注明采用的项目资料。

成绩公布后，可以直接问 Matins “怎么同步成绩？” 从回答里的[课程同步](https://gpaway.cn/app/settings/sync)进入安装页。在电脑的同一浏览器打开 **KeanWISE → Grades** 或中方教务的 **My Class Schedule**。点 GPAway 插件，核对学期和成绩，取消勾选不想更新的项目，再点「确认导入」。

所有人都可以按“课号 成绩”逐行粘贴。Plus 和 Pro 用户授权后还可以上传成绩截图，Pro 支持文档。请对照原件检查学期、课号、成绩和重复项。需要写入的方案会先展示预览，确认后才更新站内记录。Matins 可以按问题选择是否查公开资料，不能借助姓名切换账号或读取其他学生的档案。

## 学分与绩点

ESL 课程按实际选课学分计入本学期注册学分，占用学分上限额度，不计入毕业总学分或 GPA。

美方和中方课程分别使用各自的[换算规则](https://gpaway.cn/app/settings/rules)。已获学分与计入绩点的学分可能不同。查看[绩点试算](screenshots/grading/china-forecast.webp)时，请一并核对[重修记录](screenshots/grading/china-retake-history.webp)。

进入「预设成绩」后，在修读状态左侧选择试算成绩。手机上点小箭头或已选的字母即可改分。搜索只筛选列表，其他课程的预设成绩仍参与试算。正式成绩和修读状态保持不变。

[专业培养计划](../assets/major-plans.js)、[辅修要求](../assets/minor-plans.js)和[参考文件](./)用于规划修读顺序。静态课程目录和某一学期实际开放的教学班有不同的更新时间。请按入学年和学校最新文件核实毕业要求。

## 账号、权益和支持

| 需要做什么 | 去哪里 |
| --- | --- |
| 设置通行密钥或动态验证器 | [设置 → 更强大的账号保护](https://gpaway.cn/app/settings) |
| 查看 Free、Plus、Pro 权益 | [升级订阅](https://gpaway.cn/app#subscription)，默认展示五个月学期档。加入候补仅记录意向，不会扣款或开通会员。 |
| 管理推广邮件 | 首次选择时默认勾选，可取消。之后可随时到[邮件订阅](https://privacy.gpaway.cn/portal/email)退订。验证码和必要安全通知不受影响。 |
| 管理个人信息和账号安全 | [隐私中心](https://privacy.gpaway.cn/)、[个人信息导出](https://privacy.gpaway.cn/portal/export)、[请求记录](https://privacy.gpaway.cn/portal/history) |
| 账号受限或需要帮助 | [申诉](https://gpaway.cn/account/appeal) · [产品支持](mailto:support@gpaway.cn) · [隐私联系](mailto:privacy@gpaway.cn) |
| 反馈普通问题或课程更正 | [GitHub Issues](https://github.com/matin-lauds/GPAway/issues) 可附页面、复现步骤、校区、适用年份和公开资料页码。安全问题请按[私下报告流程](../SECURITY.md)联系。 |

请勿在公开反馈里贴出真实成绩单、学号、姓名、个人邮箱、订阅链接、验证码、恢复码或会话信息。

## 开发与验证

以下步骤供已获授权的维护者使用。在独立工作副本中使用 Node.js 24 和仓库锁文件，执行与 [CI](../.github/workflows/ci.yml) 相同的检查。

```sh
npm ci
npm run build
node --check assets/core-bundle.js
node scripts/ai-eval.cjs --audit --p0
node scripts/check-plugin-chromium.cjs
```

构建会生成前端资源、服务端课程数据和扩展 ZIP，更新静态条款及 HTML 资源校验值，并运行测试。最后一项用离线 Chrome 验证实际安装包，必要时通过 `CHROME_BIN` 指定浏览器路径。常规验证无需学校账号、生产数据库或付费模型。

[运行架构](architecture.md) · [维护与发布](operations.md) · [Matins 验收](../scripts/ai-eval.md) · [维护者指南](../AGENTS.md) · [English development notes](README.en.md#development-and-verification)

## 许可

GPAway 独立于温州肯恩大学与 Kean University。原创内容受[专有使用许可](../LICENSE)保护。超出许可范围的使用须取得事先书面授权，未授权任何 AI 训练用途。学校材料、商标及第三方组件的权利归各自权利人。

字体许可见 [Fraunces](../assets/fonts/fraunces-ofl.txt)、[Noto Sans SC](../assets/fonts/noto-sans-sc-ofl.txt)、[Noto Serif](../assets/fonts/noto-serif-ofl.txt)、[思源宋体](../assets/fonts/source-han-serif-ofl.txt)与 [Tinos](../assets/fonts/tinos-ofl.txt)。
