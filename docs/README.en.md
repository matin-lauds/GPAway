# GPAway User Guide

[Open the app](https://gpaway.cn/app) · [Project overview](../README.md) · [中文](README.zh-CN.md) · [Privacy portal](https://privacy.gpaway.cn/) · [Terms](https://gpaway.cn/legal/terms) · [Privacy policy](https://gpaway.cn/legal/privacy)

GPAway is an independent, student-maintained planner for Wenzhou-Kean students. Track grades under two curricula, compare sections, check degree progress and keep a weekly timetable in one account. The app supports English, Simplified Chinese and Traditional Chinese.

> **All changes stay in GPAway.** Adding or removing a course, recording advisor approval, importing records and accepting a Matins proposal only affect your personal plan. Use the university system for official enrollment, withdrawals and approval requests.

## Plan your semester

1. Check your [current academic year and semester](https://gpaway.cn/app/settings/term). Add courses in [Registered courses](https://gpaway.cn/app/courses/us/registered), or start from the [in-app KeanWISE catalog](https://gpaway.cn/app/keanwise).
2. Check the semester and campus before comparing sections. Select a subject to filter by course number or section. Both fields stay blank until you choose a value. Choose a section to associate meeting times with your record. A favorite is a bookmark.
3. Open the [calendar](https://gpaway.cn/app/calendar). Review overlapping classes, travel time, pending schedules and credits. If your advisor has approved an overload, mark it on the notice. Review the approval again when the plan changes.
4. Print your weekly timetable or subscribe on your devices. To keep a restorable copy of your academic records, save a JSON file from [Data backup](https://gpaway.cn/app/settings/backup).

![Landscape timetable with meeting times, room numbers and a section directory](calendar.png)

*Sample printout with fictional courses and instructors.*

**Missing a meeting?** Keep GPAway open while it checks the catalog. The timetable updates automatically, even if the extension has already returned an import receipt. If the lookup fails, reconnect or choose **Retry**. A section with no published dates or times stays on your plan. A TBA instructor has no effect on scheduled meetings or subscriptions.

If several sections match, choose **Select section** in Calendar and check the section number and instructor. Selecting a section links all its meetings. **Enter course code** appears only for an enrolled course imported with a title but no code. Enter a course such as `MATH*2400` or a complete section such as `MATH*2400*W03`, then select the section.

For variable-credit courses, check the number of credits selected for this particular section. If two terms have the same label, check their codes. A grade can be recorded separately when the campus is missing and there is no unique section match.

**Clear planned classes** removes only **Planned** and **Registered but not started** sections in the selected term. Removing the last planned section of a course updates Registered Courses, credit totals and the GPAway KeanWISE catalog together. You can remove in-progress or completed courses only in **Registered Courses**. These actions affect only GPAway.

Completed terms stay in Calendar. If an older import or a cleared timetable left only grades, the course codes appear above the grid. Open the extension on **KeanWISE Timeline** and confirm the matching sections to recover available meeting times. When you open the catalog from Calendar or Registered Courses, check the term and campus. If the school no longer lists that term, choose another one to browse.

### Prerequisites

The catalog and Favorites display the course description independently of the prerequisite lookup. Select a section in [KeanWISE](https://gpaway.cn/app/keanwise), Favorites or Calendar to see its prerequisites. GPAway checks the matching term, campus and section. The course guide and minor lists show course-level requirements, which can differ from those of a specific section.

- Courses joined by “or” are alternatives. “May be taken concurrently” means the course can also be taken in the same semester. Check any minimum grades, placement, equivalents or permission requirements.
- If the [public catalog](https://kean-ss.colleague.elluciancloud.com/Student/Courses) lists no prerequisites, GPAway omits that part of the panel. If the lookup fails, select Retry. Neither result confirms eligibility.
- Ask Matins about prerequisites or corequisites for a specific term and section. It checks the selected sections again before saving a schedule.

### Calendar subscriptions

Choose **Subscribe** in the calendar, then paste the read-only link into your calendar app’s subscription field. Updates follow your calendar app’s refresh schedule. GPAway offers no one-time ICS download.

- Free covers the single term selected on first activation. Plus and Pro links run for two and four years respectively. Check the subscription window for coverage and expiry.
- Pause, resume, remove or re-add individual terms. Deleting a subscription invalidates the link and keeps your GPAway courses. Remove the old subscription and any cached events in your calendar app as well.
- Anyone with the URL can read meeting details. If you accidentally share it, reset the link and replace it on your devices.

The A4 landscape printout always shows Monday through Sunday. It omits meetings without a scheduled time and keeps timed classes even when the instructor is TBA. If a section changes rooms or meeting times between parts of a term, the details below the grid show the dates for each meeting.

## Start with existing records

Download the [official extension](https://gpaway.cn/assets/GPAway-course-sync-plugin.zip) from [Course sync](https://gpaway.cn/app/settings/sync). Extract the archive and load the unpacked extension in a supported Chromium browser. To update, replace the unpacked files, reload the extension and refresh both sites.

1. Sign in to GPAway and KeanWISE in the same browser profile. Click the extension on the KeanWISE home page to open **Student Planning → Plan & Schedule → Timeline**. You can also start on Timeline itself. Finish any edits and close open dialogs first.
2. Review the terms, sections and grades before confirming. Planned sections without enrollment are unchecked by default. For grades only, start on **Grades**. The extension runs only when you click it and never adds or drops classes at the university.
3. GPAway looks up each section by campus, semester and full number. For example, `MATH*2400*W03` in `Fall 2026 Wenzhou` is separate from the same class in `Fall 2026`. Leave GPAway open while the calendar fills in. Check cloud sync before switching devices.

**Automatic updates** run on sign-in for planned sections that have yet to start, at most once per account every 24 hours across devices. GPAway saves changes to instructors, times and rooms, preserving known instructors if the catalog returns a blank or TBA. It skips in-progress and completed classes. The daily limit does not affect imports you start with the extension.

Choose your college, major and entry year at registration. GPAway uses the [Wenzhou-Kean academic calendar](https://www.wku.edu.cn/en/academics/academic-calendar) to determine your class standing and semester. It switches on the first teaching day in China and keeps the previous selection during breaks and unpublished periods. New accounts created during breaks start with the most recent semester. Change your class standing in [Semester Settings](https://gpaway.cn/app/settings/term) without affecting your entry year or automatic updates. Selecting a current semester manually turns off automatic semester changes. You can still browse other semesters.

### Work with Matins

After you enable Matins, try a specific request in the [workspace](https://gpaway.cn/app).

- “Schedule MATH 1010 and CPS 1032 next term. Keep Thursdays free and avoid 8 a.m. classes.”
- “Move this section to the afternoon. Keep my current instructor and leave my other classes alone.”
- “What was my ENG 1430 grade last term?” Follow up with “What about this term?” to check a repeat attempt.
- “Please remember that I prefer afternoon classes.” Check the suggestion before saving it to [Memory](https://gpaway.cn/app/ai/memory).
- “Show me what you can import from this transcript. Keep the grades I already entered.”
- “Which prerequisites do I still need? Spread them over two semesters.”
- “How many credits have I earned and which degree requirements are left?”
- “What grades would bring my cumulative GPA to 3.8 next term?”
- “Find later sections for my registered courses with shorter breaks and the same total credits.”
- “Given my undergraduate courses, how well do I match this master’s program? Check the official program page.”

The schedule preview shows the proposed section changes, total credits and weekly gaps. When you ask to avoid early mornings, Matins uses 9 a.m. as the earliest start unless you specify a time. Sections with an instructor listed as TBA remain eligible. Confirming a switch updates both your GPAway registrations and your calendar.

Name the university and graduate program, then follow up with your choice of minors or preferred starting term. Matins distinguishes admission requirements, preferences and suggested preparation. If the live page is unavailable, the answer identifies the program information it used.

To sync posted grades without uploading a transcript, ask Matins “How do I sync my grades?” and select [Course Sync](https://gpaway.cn/app/settings/sync). In the same desktop browser, open **KeanWISE → Grades** or **My Class Schedule** in the Chinese system. Click the GPAway extension, check the term and uncheck any grades you want to leave unchanged before choosing **Import selected**.

Review proposed changes before confirming. Check each term, course code and grade against the original. Anyone can paste course codes and grades, one per line. With image permission, Plus and Pro users can attach screenshots. Pro supports document uploads. Matins may look up public sources where relevant. It uses the signed-in account for personal records. A name in a prompt cannot select another student’s account.

## Credits and GPA

ESL courses count toward your registered credits and the semester credit limit. They contribute neither degree credits nor GPA hours.

Each curriculum has its own [grade scale and credit rules](https://gpaway.cn/app/settings/rules). Earned credits and GPA-eligible credits can differ. Check your [retake history](screenshots/grading/china-retake-history.webp) when reviewing a [GPA forecast](screenshots/grading/china-forecast.webp).

In **What-If Grades**, use the dropdown to the left of the course status. On a phone, tap the arrow or the letter you picked. Search filters the list and keeps all your projected grades in the calculation. Your actual grades and course status stay unchanged.

The [major plans](../assets/major-plans.js), [minor requirements](../assets/minor-plans.js) and [reference documents](./) support planning. The static catalog and live section listings update separately. Confirm graduation requirements for your entering class with the university.

## Accounts and support

- [Settings](https://gpaway.cn/app/settings) includes passkeys and authenticator codes. Review activity and request a [personal data export](https://privacy.gpaway.cn/portal/export) or view [request history](https://privacy.gpaway.cn/portal/history) in the privacy portal.
- Promotional email is preselected on first use. You can clear it before confirming, or change your [email subscription](https://privacy.gpaway.cn/portal/email) later. Verification and essential security messages still work.
- [Membership](https://gpaway.cn/app#subscription) opens on the five-month semester option. The waitlist records your interest. It does not charge you or activate paid access.
- Use the [appeals page](https://gpaway.cn/account/appeal) for account restrictions. Contact [support](mailto:support@gpaway.cn) for product questions and [privacy](mailto:privacy@gpaway.cn) for personal data requests.
- Submit reproducible, non-sensitive [issues](https://github.com/matin-lauds/GPAway/issues) with steps and expected behavior. For course corrections include the campus, course code, applicable year and a public reference. Keep names, grades, student IDs, subscription URLs, credentials and verification codes private. Follow the [security reporting guide](../SECURITY.md) for sensitive concerns.

## Development and verification

Authorized maintainers can reproduce the [CI checks](../.github/workflows/ci.yml) in an isolated checkout with Node.js 24.

```sh
npm ci
npm run build
node --check assets/core-bundle.js
node scripts/ai-eval.cjs --audit --p0
node scripts/check-plugin-chromium.cjs
```

The [build](../scripts/build.cjs) generates browser assets, course data, server helpers and the extension ZIP. It also synchronizes static policy text and HTML integrity values before running the tests. The final command opens the packaged extension in offline Chrome. Set `CHROME_BIN` if autodetection fails. These checks require no production credentials, school account or paid model access.

| Area | Start here |
| --- | --- |
| Registered courses and sections | [App state](../assets/core-app.js) · [Term planner](../assets/term-planner-store.js) · [Catalog](../assets/keanwise-catalog.js) |
| Calendar and extensions | [Calendar](../assets/calendar-planner.js) · [Subscriptions](../assets/calendar-subscription.js) · [Extension source](../assets/plugin/) |
| Matins | [Workspace](../assets/ai-workspace.js) · [Orchestration](../api/_lib/ai-orchestrator.js) · [Offline evaluation](../scripts/ai-eval.md) |
| Accounts and privacy | [Cloud client](../assets/cloud-account-entry.js) · [Account API](../api/account-status.js) · [Privacy portal](../privacy.html) |
| Deployment | [Architecture](architecture.md) · [Operations](operations.md) · [Migrations](../supabase/migrations/) · [Maintainer guide](../AGENTS.md) |

The fresh database test replays migrations in an isolated Postgres-compatible environment. For an existing project, compare migration history, function signatures, grants and extension schemas before applying a reviewed delta. Match the released production commit to `main`, then verify the actual domains and authenticated flows.

## Rights

GPAway is independent of Wenzhou-Kean University and Kean University. The [proprietary license](../LICENSE) requires prior written permission for uses outside the stated grant and reserves all AI training rights. Academic materials, trademarks, [fonts](../assets/fonts/) and other third-party components remain subject to their respective terms.
