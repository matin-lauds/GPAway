# GPAway

[![Build and tests](https://github.com/matin-lauds/GPAway/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/matin-lauds/GPAway/actions/workflows/ci.yml)

[Website](https://gpaway.cn) · [Course Sync](https://gpaway.cn/app/settings/sync) · [User guide](docs/README.en.md) · [简体中文](docs/zh-CN.md)

GPAway is an independent academic planning platform for Wenzhou-Kean University students. It combines KeanWISE course search, semester planning and GPA tracking for both the Chinese and US curricula.

[![A weekly schedule with course sections, times and rooms](docs/previews/calendar.webp)](docs/screenshots/calendar.png)

The course catalog, registered courses and calendar share one schedule. Matins, GPAway’s AI assistant, suggests sections based on prerequisites and student preferences.

| KeanWISE course catalog | Matins schedule planning |
| --- | --- |
| [![Course sections and availability in KeanWISE](docs/previews/catalog.webp)](docs/screenshots/catalog.png) | [![A schedule proposed by Matins](docs/previews/matins.webp)](docs/screenshots/matins.png) |

> **University records are read-only.** Changes stay in GPAway. Official enrollment, withdrawals and approvals go through the university.

## Features

GPAway is available in English, Simplified Chinese and Traditional Chinese. The screenshots below use sample records.

### Courses and schedules

**KeanWISE search** filters sections by term, instructor and open seats. Students can save favorites.

<details>
<summary>5 screenshots</summary>

**Seat status and selected sections**

[![Seat status and selected sections](docs/previews/keanwise/kw-seat-status.webp)](docs/screenshots/keanwise/kw-seat-status.webp)

| Favorites | Switch sections or keep both |
| --- | --- |
| [![Favorites](docs/previews/keanwise/favorites.webp)](docs/screenshots/keanwise/favorites.webp) | [![Switch sections or keep both](docs/previews/keanwise/kw-swap.webp)](docs/screenshots/keanwise/kw-swap.webp) |

| Variable credits | Time and credit checks |
| --- | --- |
| [![Variable credits](docs/previews/keanwise/kw-variable-credits.webp)](docs/screenshots/keanwise/kw-variable-credits.webp) | [![Time and credit checks](docs/previews/keanwise/kw-conflict-load.webp)](docs/screenshots/keanwise/kw-conflict-load.webp) |

</details>

**Course details** pair the course description with prerequisites listed by KeanWISE for that section.

<details>
<summary>6 screenshots</summary>

| Single prerequisite | Alternative courses |
| --- | --- |
| [![Single prerequisite](docs/previews/keanwise/kw-single.webp)](docs/screenshots/keanwise/kw-single.webp) | [![Alternative courses](docs/previews/keanwise/kw-section.webp)](docs/screenshots/keanwise/kw-section.webp) |

| A saved section | Requirements from a minor |
| --- | --- |
| [![A saved section](docs/previews/keanwise/kw-favorite-detail.webp)](docs/screenshots/keanwise/kw-favorite-detail.webp) | [![Requirements from a minor](docs/previews/degree/minor-requisites.webp)](docs/screenshots/degree/minor-requisites.webp) |

| Retry a lookup | No listed prerequisites |
| --- | --- |
| [![Retry a lookup](docs/previews/keanwise/kw-retry.webp)](docs/screenshots/keanwise/kw-retry.webp) | [![No listed prerequisites](docs/previews/keanwise/kw-no-section-listing.webp)](docs/screenshots/keanwise/kw-no-section-listing.webp) |

</details>

**Registered courses** track grades, retakes, credit limits and advisor approvals by semester.

<details>
<summary>8 screenshots</summary>

| Registered courses and GPA | Winter, summer and regular terms |
| --- | --- |
| [![Registered courses and GPA](docs/previews/records/us-registration.webp)](docs/screenshots/records/us-registration.webp) | [![Winter, summer and regular terms](docs/previews/records/us-term-history.webp)](docs/screenshots/records/us-term-history.webp) |

| Scores and letter grades | Schedule a retake |
| --- | --- |
| [![Scores and letter grades](docs/previews/records/us-grade-entry.webp)](docs/screenshots/records/us-grade-entry.webp) | [![Schedule a retake](docs/previews/records/us-retake.webp)](docs/screenshots/records/us-retake.webp) |

| Remove a course | Recover unlinked grades |
| --- | --- |
| [![Remove a course](docs/previews/records/us-remove-course.webp)](docs/screenshots/records/us-remove-course.webp) | [![Recover unlinked grades](docs/previews/settings/settings-historical-grades.webp)](docs/screenshots/settings/settings-historical-grades.webp) |

| Credit limit and tuition estimate | Record advisor approval |
| --- | --- |
| [![Credit limit and tuition estimate](docs/previews/records/us-credit-limit.webp)](docs/screenshots/records/us-credit-limit.webp) | [![Record advisor approval](docs/previews/records/us-approved-load.webp)](docs/screenshots/records/us-approved-load.webp) |

</details>

**Manual entry** covers electives and courses from major or minor plans, including paired labs.

<details>
<summary>6 screenshots</summary>

| From the degree plan | From a minor |
| --- | --- |
| [![From the degree plan](docs/previews/records/us-manual-plan.webp)](docs/screenshots/records/us-manual-plan.webp) | [![From a minor](docs/previews/records/us-manual-minor.webp)](docs/screenshots/records/us-manual-minor.webp) |

| From all courses | Choose a humanities elective |
| --- | --- |
| [![From all courses](docs/previews/records/us-manual-all.webp)](docs/screenshots/records/us-manual-all.webp) | [![Choose a humanities elective](docs/previews/records/us-elective-picker.webp)](docs/screenshots/records/us-elective-picker.webp) |

| General education requirements | Paired lectures and labs |
| --- | --- |
| [![General education requirements](docs/previews/degree/ge-catalog.webp)](docs/screenshots/degree/ge-catalog.webp) | [![Paired lectures and labs](docs/previews/records/ge-lab-pair.webp)](docs/screenshots/records/ge-lab-pair.webp) |

</details>

**The weekly calendar** matches imported sections by term and campus, flags conflicts and prints in landscape.

<details>
<summary>4 screenshots</summary>

| Class details | Overlapping meetings |
| --- | --- |
| [![Class details](docs/previews/calendar/calendar-section.webp)](docs/screenshots/calendar/calendar-section.webp) | [![Overlapping meetings](docs/previews/calendar/calendar-conflict.webp)](docs/screenshots/calendar/calendar-conflict.webp) |

| Section selection and pending times | A4 landscape print layout |
| --- | --- |
| [![Section selection and pending times](docs/previews/calendar/calendar-pending.webp)](docs/screenshots/calendar/calendar-pending.webp) | [![A4 landscape print layout](docs/previews/calendar/calendar-print.webp)](docs/screenshots/calendar/calendar-print.webp) |

</details>

**Calendar subscriptions** use one private link. Each term can be paused, resumed or removed independently.

<details>
<summary>9 screenshots</summary>

**Manage a calendar subscription**

[![Manage a calendar subscription](docs/previews/subscriptions/sub-manage.webp)](docs/screenshots/subscriptions/sub-manage.webp)

| One-semester access | Multiyear access |
| --- | --- |
| [![One-semester access](docs/previews/subscriptions/sub-activate.webp)](docs/screenshots/subscriptions/sub-activate.webp) | [![Multiyear access](docs/previews/subscriptions/sub-activate-multiple.webp)](docs/screenshots/subscriptions/sub-activate-multiple.webp) |

| Check coverage and expiration | Restore a removed semester |
| --- | --- |
| [![Check coverage and expiration](docs/previews/subscriptions/sub-single-term.webp)](docs/screenshots/subscriptions/sub-single-term.webp) | [![Restore a removed semester](docs/previews/subscriptions/sub-restore-term.webp)](docs/screenshots/subscriptions/sub-restore-term.webp) |

| Replace a private link | Apply new plan benefits |
| --- | --- |
| [![Replace a private link](docs/previews/subscriptions/sub-copy.webp)](docs/screenshots/subscriptions/sub-copy.webp) | [![Apply new plan benefits](docs/previews/subscriptions/sub-benefits.webp)](docs/screenshots/subscriptions/sub-benefits.webp) |

| Reactivate after deletion | Renew after expiration |
| --- | --- |
| [![Reactivate after deletion](docs/previews/subscriptions/sub-reactivate.webp)](docs/screenshots/subscriptions/sub-reactivate.webp) | [![Renew after expiration](docs/previews/subscriptions/sub-renew.webp)](docs/screenshots/subscriptions/sub-renew.webp) |

</details>

**Course Sync** groups KeanWISE classes by term and campus. Select the schedules and grades to import into GPAway.

<details>
<summary>8 screenshots</summary>

| Install Course Sync | Imported registrations |
| --- | --- |
| [![Install Course Sync](docs/previews/extension/course-sync.webp)](docs/screenshots/extension/course-sync.webp) | [![Imported registrations](docs/previews/extension/plugin-schedule-import.webp)](docs/screenshots/extension/plugin-schedule-import.webp) |

| Schedule | Final grades |
| --- | --- |
| [![Schedule](docs/previews/extension/plugin-schedule.webp)](docs/screenshots/extension/plugin-schedule.webp) | [![Final grades](docs/previews/extension/plugin-grades.webp)](docs/screenshots/extension/plugin-grades.webp) |

| Chinese-side courses | Cloud confirmation |
| --- | --- |
| [![Chinese-side courses](docs/previews/extension/plugin-core.webp)](docs/screenshots/extension/plugin-core.webp) | [![Cloud confirmation](docs/previews/extension/plugin-grades-receipt.webp)](docs/screenshots/extension/plugin-grades-receipt.webp) |

| Imported grades | Imported Chinese-side courses |
| --- | --- |
| [![Imported grades](docs/previews/extension/plugin-grades-import.webp)](docs/screenshots/extension/plugin-grades-import.webp) | [![Imported Chinese-side courses](docs/previews/extension/plugin-core-import.webp)](docs/screenshots/extension/plugin-core-import.webp) |

</details>

### Degree progress and GPA

**Degree plans** track remaining requirements and project GPA under each curriculum’s grading rules.

<details>
<summary>8 screenshots</summary>

| Degree plan by semester | Chinese-side records |
| --- | --- |
| [![Degree plan by semester](docs/previews/degree/degree-plan.webp)](docs/screenshots/degree/degree-plan.webp) | [![Chinese-side records](docs/previews/grading/china-records.webp)](docs/screenshots/grading/china-records.webp) |

| US GPA forecast | Chinese-side GPA forecast |
| --- | --- |
| [![US GPA forecast](docs/previews/degree/us-forecast.webp)](docs/screenshots/degree/us-forecast.webp) | [![Chinese-side GPA forecast](docs/previews/grading/china-forecast.webp)](docs/screenshots/grading/china-forecast.webp) |

| US grade scale | Chinese-side grade scale |
| --- | --- |
| [![US grade scale](docs/previews/grading/gpa-us-rules.webp)](docs/screenshots/grading/gpa-us-rules.webp) | [![Chinese-side grade scale](docs/previews/grading/gpa-china-rules.webp)](docs/screenshots/grading/gpa-china-rules.webp) |

| Score ranges and grade points | Enrollment status and grades |
| --- | --- |
| [![Score ranges and grade points](docs/previews/grading/gpa-us-ranges.webp)](docs/screenshots/grading/gpa-us-ranges.webp) | [![Enrollment status and grades](docs/previews/grading/china-grade-entry.webp)](docs/screenshots/grading/china-grade-entry.webp) |

</details>

**Course guides** compare campus offerings and accept corrections backed by public sources.

<details>
<summary>6 screenshots</summary>

| Wenzhou-Kean University | Kean University |
| --- | --- |
| [![Wenzhou-Kean University](docs/previews/degree/guide-wenzhou.webp)](docs/screenshots/degree/guide-wenzhou.webp) | [![Kean University](docs/previews/degree/guide-union.webp)](docs/screenshots/degree/guide-union.webp) |

| Search by title or code | Compare campus offerings |
| --- | --- |
| [![Search by title or code](docs/previews/degree/course-search.webp)](docs/screenshots/degree/course-search.webp) | [![Compare campus offerings](docs/previews/degree/course-comparison.webp)](docs/screenshots/degree/course-comparison.webp) |

| Look up a PE course | Report a catalog error |
| --- | --- |
| [![Look up a PE course](docs/previews/grading/china-lookup.webp)](docs/screenshots/grading/china-lookup.webp) | [![Report a catalog error](docs/previews/degree/course-feedback.webp)](docs/screenshots/degree/course-feedback.webp) |

</details>

**Minor requirements** show minimum grades, elective groups and overlap with the major.

<details>
<summary>4 screenshots</summary>

| Minor directory | Overlap with the major |
| --- | --- |
| [![Minor directory](docs/previews/degree/minor-list.webp)](docs/screenshots/degree/minor-list.webp) | [![Overlap with the major](docs/previews/degree/minor-economics.webp)](docs/screenshots/degree/minor-economics.webp) |

| Minimum grades | Elective groups |
| --- | --- |
| [![Minimum grades](docs/previews/degree/minor-finance.webp)](docs/screenshots/degree/minor-finance.webp) | [![Elective groups](docs/previews/degree/minor-electives.webp)](docs/screenshots/degree/minor-electives.webp) |

</details>

**Chinese-side records** include PE and arts credits, attendance, activity minutes and retakes.

<details>
<summary>4 screenshots</summary>

| PE and arts credits | Edit an elective |
| --- | --- |
| [![PE and arts credits](docs/previews/grading/china-pe-arts.webp)](docs/screenshots/grading/china-pe-arts.webp) | [![Edit an elective](docs/previews/grading/china-elective.webp)](docs/screenshots/grading/china-elective.webp) |

| Attendance and minutes | Retake history |
| --- | --- |
| [![Attendance and minutes](docs/previews/grading/china-attendance.webp)](docs/screenshots/grading/china-attendance.webp) | [![Retake history](docs/previews/grading/china-retake-history.webp)](docs/screenshots/grading/china-retake-history.webp) |

</details>

### Matins

**Matins onboarding** introduces academic questions, account actions and optional image access.

<details>
<summary>4 screenshots</summary>

| Meet Matins | Academic questions |
| --- | --- |
| [![Meet Matins](docs/previews/matins/welcome.webp)](docs/screenshots/matins/welcome.webp) | [![Academic questions](docs/previews/matins/examples.webp)](docs/screenshots/matins/examples.webp) |

| Available actions | Data and upload permissions |
| --- | --- |
| [![Available actions](docs/previews/matins/actions.webp)](docs/screenshots/matins/actions.webp) | [![Data and upload permissions](docs/previews/matins/permissions.webp)](docs/screenshots/matins/permissions.webp) |

</details>

**Conversations** support custom shortcuts, pinned and archived chats, and feedback on individual replies.

<details>
<summary>6 screenshots</summary>

| New and recent chats | Custom shortcuts |
| --- | --- |
| [![New and recent chats](docs/previews/matins/workspace.webp)](docs/screenshots/matins/workspace.webp) | [![Custom shortcuts](docs/previews/matins/shortcuts.webp)](docs/screenshots/matins/shortcuts.webp) |

| Pin, rename, archive or delete | Read and restore archived chats |
| --- | --- |
| [![Pin, rename, archive or delete](docs/previews/matins/history.webp)](docs/screenshots/matins/history.webp) | [![Read and restore archived chats](docs/previews/matins/archive.webp)](docs/screenshots/matins/archive.webp) |

| Copy, retry and rate answers | Open the catalog or favorites |
| --- | --- |
| [![Copy, retry and rate answers](docs/previews/matins/feedback.webp)](docs/screenshots/matins/feedback.webp) | [![Open the catalog or favorites](docs/previews/matins/navigation.webp)](docs/screenshots/matins/navigation.webp) |

</details>

**Schedule proposals** reflect instructor and time preferences. Students can review, save or undo a plan.

<details>
<summary>7 screenshots</summary>

**Open the saved schedule or undo it**

[![Open the saved schedule or undo it](docs/previews/matins/calendar-save.webp)](docs/screenshots/matins/calendar-save.webp)

| Check prerequisites | Compare courses |
| --- | --- |
| [![Check prerequisites](docs/previews/matins/prerequisites.webp)](docs/screenshots/matins/prerequisites.webp) | [![Compare courses](docs/previews/matins/compare.webp)](docs/screenshots/matins/compare.webp) |

| Degree audit | Draft a study plan |
| --- | --- |
| [![Degree audit](docs/previews/matins/degree-audit.webp)](docs/screenshots/matins/degree-audit.webp) | [![Draft a study plan](docs/previews/matins/study-plan.webp)](docs/screenshots/matins/study-plan.webp) |

| Review terms and credits | Save or undo a plan |
| --- | --- |
| [![Review terms and credits](docs/previews/matins/review-plan.webp)](docs/screenshots/matins/review-plan.webp) | [![Save or undo a plan](docs/previews/matins/plan-saved.webp)](docs/screenshots/matins/plan-saved.webp) |

</details>

**Transcript review** lets students check and correct each course and grade before import.

<details>
<summary>6 screenshots</summary>

| Posted and pending grades | Attach images and documents |
| --- | --- |
| [![Posted and pending grades](docs/previews/matins/grades.webp)](docs/screenshots/matins/grades.webp) | [![Attach images and documents](docs/previews/matins/attachments.webp)](docs/screenshots/matins/attachments.webp) |

| Image permission | Preview a sent attachment |
| --- | --- |
| [![Image permission](docs/previews/matins/image-permission.webp)](docs/screenshots/matins/image-permission.webp) | [![Preview a sent attachment](docs/previews/matins/image-viewer.webp)](docs/screenshots/matins/image-viewer.webp) |

| Check and edit transcript rows | Import grades or undo changes |
| --- | --- |
| [![Check and edit transcript rows](docs/previews/matins/transcript-review.webp)](docs/screenshots/matins/transcript-review.webp) | [![Import grades or undo changes](docs/previews/matins/transcript-import.webp)](docs/screenshots/matins/transcript-import.webp) |

</details>

**Academic advising** covers GPA targets and graduate study, with public sources when needed.

<details>
<summary>4 screenshots</summary>

| Academic overview | GPA targets and projections |
| --- | --- |
| [![Academic overview](docs/previews/matins/academic-overview.webp)](docs/screenshots/matins/academic-overview.webp) | [![GPA targets and projections](docs/previews/matins/gpa.webp)](docs/screenshots/matins/gpa.webp) |

| Graduate program preparation | Automatic lookup and official sources |
| --- | --- |
| [![Graduate program preparation](docs/previews/matins/graduate-guidance.webp)](docs/screenshots/matins/graduate-guidance.webp) | [![Automatic lookup and official sources](docs/previews/matins/research-sources.webp)](docs/screenshots/matins/research-sources.webp) |

</details>

**Matins preferences** control model choice, reasoning level and what the assistant remembers.

<details>
<summary>4 screenshots</summary>

| Model selection | Reasoning level |
| --- | --- |
| [![Model selection](docs/previews/matins/models.webp)](docs/screenshots/matins/models.webp) | [![Reasoning level](docs/previews/matins/reasoning.webp)](docs/screenshots/matins/reasoning.webp) |

| Manage saved preferences | Review a memory suggestion |
| --- | --- |
| [![Manage saved preferences](docs/previews/matins/memory.webp)](docs/screenshots/matins/memory.webp) | [![Review a memory suggestion](docs/previews/matins/memory-draft.webp)](docs/screenshots/matins/memory-draft.webp) |

</details>

### Accounts and settings

**Account setup** asks for your college, major and entry year. GPAway uses the Wenzhou-Kean academic calendar to determine your class standing and semester.

<details>
<summary>8 screenshots</summary>

| Platform overview | Interactive GPA preview |
| --- | --- |
| [![Platform overview](docs/previews/overview/welcome.webp)](docs/screenshots/overview/welcome.webp) | [![Interactive GPA preview](docs/previews/overview/demo-calculator.webp)](docs/screenshots/overview/demo-calculator.webp) |

| Create an account | Set a password |
| --- | --- |
| [![Create an account](docs/previews/access/register-email.webp)](docs/screenshots/access/register-email.webp) | [![Set a password](docs/previews/access/register-password.webp)](docs/screenshots/access/register-password.webp) |

| Agreement and optional email updates | Verify the registration email |
| --- | --- |
| [![Agreement and optional email updates](docs/previews/access/register-terms.webp)](docs/screenshots/access/register-terms.webp) | [![Verify the registration email](docs/previews/access/register-verify.webp)](docs/screenshots/access/register-verify.webp) |

| Set up an academic plan | Change college or major |
| --- | --- |
| [![Set up an academic plan](docs/previews/access/register-onboarding.webp)](docs/screenshots/access/register-onboarding.webp) | [![Change college or major](docs/previews/settings/settings-major.webp)](docs/screenshots/settings/settings-major.webp) |

</details>

**Sign-in** supports email, Google, Microsoft and passkeys, with recovery options for lost access.

<details>
<summary>10 screenshots</summary>

| Sign-in methods | Interface language |
| --- | --- |
| [![Sign-in methods](docs/previews/access/login-options.webp)](docs/screenshots/access/login-options.webp) | [![Interface language](docs/previews/access/login-language.webp)](docs/screenshots/access/login-language.webp) |

| Password sign-in | Request an email code |
| --- | --- |
| [![Password sign-in](docs/previews/access/login-password.webp)](docs/screenshots/access/login-password.webp) | [![Request an email code](docs/previews/access/login-email.webp)](docs/screenshots/access/login-email.webp) |

| Verify a sign-in code | Authenticator challenge |
| --- | --- |
| [![Verify a sign-in code](docs/previews/access/login-email-verify.webp)](docs/screenshots/access/login-email-verify.webp) | [![Authenticator challenge](docs/previews/access/login-authenticator.webp)](docs/screenshots/access/login-authenticator.webp) |

| Use a recovery code | Forgotten password |
| --- | --- |
| [![Use a recovery code](docs/previews/access/login-recovery.webp)](docs/screenshots/access/login-recovery.webp) | [![Forgotten password](docs/previews/access/login-forgot.webp)](docs/screenshots/access/login-forgot.webp) |

| Verify the recovery address | Choose a new password |
| --- | --- |
| [![Verify the recovery address](docs/previews/access/login-reset.webp)](docs/screenshots/access/login-reset.webp) | [![Choose a new password](docs/previews/access/login-new-password.webp)](docs/screenshots/access/login-new-password.webp) |

</details>

**Profile settings** manage the display name, avatar, sign-in email and password.

<details>
<summary>8 screenshots</summary>

| Settings overview | Personal information |
| --- | --- |
| [![Settings overview](docs/previews/settings/settings-overview.webp)](docs/screenshots/settings/settings-overview.webp) | [![Personal information](docs/previews/settings/settings-profile.webp)](docs/screenshots/settings/settings-profile.webp) |

| Display name | Change or restore an avatar |
| --- | --- |
| [![Display name](docs/previews/settings/settings-display-name.webp)](docs/screenshots/settings/settings-display-name.webp) | [![Change or restore an avatar](docs/previews/settings/settings-avatar.webp)](docs/screenshots/settings/settings-avatar.webp) |

| Position and crop a photo | Change the sign-in email |
| --- | --- |
| [![Position and crop a photo](docs/previews/settings/settings-avatar-crop.webp)](docs/screenshots/settings/settings-avatar-crop.webp) | [![Change the sign-in email](docs/previews/settings/settings-email.webp)](docs/screenshots/settings/settings-email.webp) |

| Change the password | Confirm sign-out |
| --- | --- |
| [![Change the password](docs/previews/settings/settings-password.webp)](docs/screenshots/settings/settings-password.webp) | [![Confirm sign-out](docs/previews/settings/settings-logout.webp)](docs/screenshots/settings/settings-logout.webp) |

</details>

**Term and backup settings** control the active semester and preview saved records before restoration.

<details>
<summary>6 screenshots</summary>

| Current academic term | Choose a semester |
| --- | --- |
| [![Current academic term](docs/previews/settings/settings-semester.webp)](docs/screenshots/settings/settings-semester.webp) | [![Choose a semester](docs/previews/settings/settings-semester-picker.webp)](docs/screenshots/settings/settings-semester-picker.webp) |

| Local backup options | Save a file or copy the text |
| --- | --- |
| [![Local backup options](docs/previews/settings/settings-backup.webp)](docs/screenshots/settings/settings-backup.webp) | [![Save a file or copy the text](docs/previews/settings/settings-backup-export.webp)](docs/screenshots/settings/settings-backup-export.webp) |

| Select a file or paste JSON | Review before restoring |
| --- | --- |
| [![Select a file or paste JSON](docs/previews/settings/settings-backup-import.webp)](docs/screenshots/settings/settings-backup-import.webp) | [![Review before restoring](docs/previews/settings/settings-backup-confirm.webp)](docs/screenshots/settings/settings-backup-confirm.webp) |

</details>

**Membership** compares Free, Plus and Pro benefits, usage limits and calendar coverage.

<details>
<summary>3 screenshots</summary>

| Plan comparison | Join or leave the waitlist |
| --- | --- |
| [![Plan comparison](docs/previews/overview/membership.webp)](docs/screenshots/overview/membership.webp) | [![Join or leave the waitlist](docs/previews/overview/membership-waitlist.webp)](docs/screenshots/overview/membership-waitlist.webp) |

**Usage and reset times**

[![Usage and reset times](docs/previews/matins/usage.webp)](docs/screenshots/matins/usage.webp)

</details>

**Account protection** includes authenticator codes, passkeys and a log of recent activity.

<details>
<summary>8 screenshots</summary>

| Account protection | Recent account activity |
| --- | --- |
| [![Account protection](docs/previews/security/settings-security.webp)](docs/screenshots/security/settings-security.webp) | [![Recent account activity](docs/previews/credentials/privacy-account-log.webp)](docs/screenshots/credentials/privacy-account-log.webp) |

| Add an authenticator | Create a passkey |
| --- | --- |
| [![Add an authenticator](docs/previews/security/settings-authenticator-setup.webp)](docs/screenshots/security/settings-authenticator-setup.webp) | [![Create a passkey](docs/previews/security/settings-passkey-setup.webp)](docs/screenshots/security/settings-passkey-setup.webp) |

| Reset an authenticator | Reset a passkey |
| --- | --- |
| [![Reset an authenticator](docs/previews/security/settings-authenticator-manage.webp)](docs/screenshots/security/settings-authenticator-manage.webp) | [![Reset a passkey](docs/previews/security/settings-passkey-manage.webp)](docs/screenshots/security/settings-passkey-manage.webp) |

| Disable two-step verification | Disable passkey sign-in |
| --- | --- |
| [![Disable two-step verification](docs/previews/security/settings-authenticator-disable.webp)](docs/screenshots/security/settings-authenticator-disable.webp) | [![Disable passkey sign-in](docs/previews/security/settings-passkey-disable.webp)](docs/screenshots/security/settings-passkey-disable.webp) |

</details>

### Privacy and security

**The Privacy Portal** shows account status and tracks appeals for restricted accounts.

<details>
<summary>6 screenshots</summary>

| Portal services | Privacy Portal sign-in |
| --- | --- |
| [![Portal services](docs/previews/privacy/privacy-overview.webp)](docs/screenshots/privacy/privacy-overview.webp) | [![Privacy Portal sign-in](docs/previews/privacy/privacy-login.webp)](docs/screenshots/privacy/privacy-login.webp) |

| Verify with a password | Account restrictions |
| --- | --- |
| [![Verify with a password](docs/previews/privacy/privacy-password.webp)](docs/screenshots/privacy/privacy-password.webp) | [![Account restrictions](docs/previews/access/account-status.webp)](docs/screenshots/access/account-status.webp) |

| Submit an appeal | Review status |
| --- | --- |
| [![Submit an appeal](docs/previews/access/account-appeal.webp)](docs/screenshots/access/account-appeal.webp) | [![Review status](docs/previews/access/account-review.webp)](docs/screenshots/access/account-review.webp) |

</details>

**Consent settings** cover service agreements, promotional email and Matins permissions.

<details>
<summary>7 screenshots</summary>

| Terms of Service | Privacy Policy |
| --- | --- |
| [![Terms of Service](docs/previews/privacy/privacy-terms.webp)](docs/screenshots/privacy/privacy-terms.webp) | [![Privacy Policy](docs/previews/privacy/privacy-policy.webp)](docs/screenshots/privacy/privacy-policy.webp) |

| Unsubscribe from updates | Resubscribe to updates |
| --- | --- |
| [![Unsubscribe from updates](docs/previews/privacy/privacy-email.webp)](docs/screenshots/privacy/privacy-email.webp) | [![Resubscribe to updates](docs/previews/privacy/privacy-email-unsubscribed.webp)](docs/screenshots/privacy/privacy-email-unsubscribed.webp) |

| Matins and image permissions | Review withdrawal |
| --- | --- |
| [![Matins and image permissions](docs/previews/privacy/privacy-matins.webp)](docs/screenshots/privacy/privacy-matins.webp) | [![Review withdrawal](docs/previews/privacy/privacy-matins-withdraw.webp)](docs/screenshots/privacy/privacy-matins-withdraw.webp) |

**Consent withdrawn**

[![Consent withdrawn](docs/previews/privacy/privacy-matins-withdrawn.webp)](docs/screenshots/privacy/privacy-matins-withdrawn.webp)

</details>

**Data requests** support verified archive downloads and account deletion.

<details>
<summary>5 screenshots</summary>

| Request an archive | Verify the request |
| --- | --- |
| [![Request an archive](docs/previews/privacy/privacy-export.webp)](docs/screenshots/privacy/privacy-export.webp) | [![Verify the request](docs/previews/privacy/privacy-export-verify.webp)](docs/screenshots/privacy/privacy-export-verify.webp) |

| Request status and downloads | Verify a download |
| --- | --- |
| [![Request status and downloads](docs/previews/privacy/privacy-history.webp)](docs/screenshots/privacy/privacy-history.webp) | [![Verify a download](docs/previews/privacy/privacy-download-verify.webp)](docs/screenshots/privacy/privacy-download-verify.webp) |

**Account deletion**

[![Account deletion](docs/previews/privacy/privacy-delete.webp)](docs/screenshots/privacy/privacy-delete.webp)

</details>

**Authenticator settings** let students name, pause, replace or remove linked devices.

<details>
<summary>6 screenshots</summary>

| Authenticator devices | Name and link a device |
| --- | --- |
| [![Authenticator devices](docs/previews/credentials/privacy-authenticator.webp)](docs/screenshots/credentials/privacy-authenticator.webp) | [![Name and link a device](docs/previews/credentials/privacy-authenticator-setup.webp)](docs/screenshots/credentials/privacy-authenticator-setup.webp) |

| Pause verification | Resume verification |
| --- | --- |
| [![Pause verification](docs/previews/credentials/privacy-authenticator-disable.webp)](docs/screenshots/credentials/privacy-authenticator-disable.webp) | [![Resume verification](docs/previews/credentials/privacy-authenticator-enable.webp)](docs/screenshots/credentials/privacy-authenticator-enable.webp) |

| Replace an authenticator | Remove an authenticator |
| --- | --- |
| [![Replace an authenticator](docs/previews/credentials/privacy-authenticator-reset.webp)](docs/screenshots/credentials/privacy-authenticator-reset.webp) | [![Remove an authenticator](docs/previews/credentials/privacy-authenticator-remove.webp)](docs/screenshots/credentials/privacy-authenticator-remove.webp) |

</details>

**Passkey management** covers registered credentials, sign-in controls and recovery codes.

<details>
<summary>6 screenshots</summary>

| Passkeys and recovery codes | Verify a new passkey |
| --- | --- |
| [![Passkeys and recovery codes](docs/previews/credentials/privacy-passkeys.webp)](docs/screenshots/credentials/privacy-passkeys.webp) | [![Verify a new passkey](docs/previews/credentials/privacy-passkey-setup.webp)](docs/screenshots/credentials/privacy-passkey-setup.webp) |

| Pause sign-in | Resume sign-in |
| --- | --- |
| [![Pause sign-in](docs/previews/credentials/privacy-passkey-disable.webp)](docs/screenshots/credentials/privacy-passkey-disable.webp) | [![Resume sign-in](docs/previews/credentials/privacy-passkey-enable.webp)](docs/screenshots/credentials/privacy-passkey-enable.webp) |

| Replace a passkey | Remove a passkey |
| --- | --- |
| [![Replace a passkey](docs/previews/credentials/privacy-passkey-reset.webp)](docs/screenshots/credentials/privacy-passkey-reset.webp) | [![Remove a passkey](docs/previews/credentials/privacy-passkey-remove.webp)](docs/screenshots/credentials/privacy-passkey-remove.webp) |

</details>

### Administration

**The staff workspace** brings together catalog corrections, appeals, data requests and support messages.

<details>
<summary>7 screenshots</summary>

**Pending work overview**

[![Pending work overview](docs/previews/staff/overview.webp)](docs/screenshots/staff/overview.webp)

| Course feedback review | Course catalog editor |
| --- | --- |
| [![Course feedback review](docs/previews/staff/feedback.webp)](docs/screenshots/staff/feedback.webp) | [![Course catalog editor](docs/previews/staff/course-editor.webp)](docs/screenshots/staff/course-editor.webp) |

| Appeals queue | Data export requests |
| --- | --- |
| [![Appeals queue](docs/previews/staff/appeals.webp)](docs/screenshots/staff/appeals.webp) | [![Data export requests](docs/previews/staff/exports.webp)](docs/screenshots/staff/exports.webp) |

| Agreement editor | Support inbox |
| --- | --- |
| [![Agreement editor](docs/previews/staff/documents.webp)](docs/screenshots/staff/documents.webp) | [![Support inbox](docs/previews/staff/inbox.webp)](docs/screenshots/staff/inbox.webp) |

</details>

## Technology and development

- **Web app** · JavaScript, React and esbuild
- **Backend** · Node.js on Vercel, Supabase Auth, PostgreSQL and Resend
- **Course Sync** · Manifest V3 extension for Chromium browsers

Authorized maintainers use Node.js 24 and npm. The [build and test guide](docs/README.en.md#development-and-verification) covers the web app, offline Matins checks and the packaged extension.

[Architecture](docs/architecture.md) · [Operations](docs/operations.md) · [CI workflow](.github/workflows/ci.yml)

## Support and security

[Report a bug](https://github.com/matin-lauds/GPAway/issues/new?template=bug.yml) · [Suggest a course correction](https://github.com/matin-lauds/GPAway/issues/new?template=curriculum.yml) · [Contact support](mailto:support@gpaway.cn)

Follow the [security policy](SECURITY.md) and send private reports to [privacy@gpaway.cn](mailto:privacy@gpaway.cn). Keep student records, credentials and calendar links out of public issues.

[Privacy Portal](https://privacy.gpaway.cn/) · [Privacy Policy](https://gpaway.cn/legal/privacy) · [Terms of Service](https://gpaway.cn/legal/terms)

## License

GPAway is maintained by [Amireux (@matin-lauds)](https://github.com/matin-lauds) independently of Wenzhou-Kean University and Kean University.

The [GPAway Proprietary License](LICENSE) requires prior written permission for uses outside its stated terms and prohibits AI training across all models and providers.
