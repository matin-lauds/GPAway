# GPAway

[Open GPAway](https://gpaway.cn/app) · [User guide](docs/README.en.md) · [Chinese guide](docs/README.zh-CN.md) · [Course Sync](https://gpaway.cn/app/settings/sync) · [Privacy Portal](https://privacy.gpaway.cn/)

GPAway is an independent academic planning platform for Wenzhou-Kean University students. It combines KeanWISE course search, weekly schedules, GPA tracking and degree planning with Matins, an AI academic assistant.

![GPAway weekly timetable showing a sample Wenzhou semester with class times and rooms](docs/screenshots/calendar.png)

In GPAway, selecting a KeanWISE section updates both Registered Courses and Calendar. Changes stay in the signed-in student’s account. Official enrollment, withdrawals and approvals remain with the university.

[Courses and schedules](#courses-and-schedules) · [Degree progress and GPA](#degree-progress-and-gpa) · [Matins](#matins) · [Accounts and settings](#accounts-and-settings) · [Privacy and security](#privacy-and-security) · [Administration](#administration)

Expand a topic to see the desktop interface. Select an image for a closer look. All student records are examples. GPAway supports English, Simplified Chinese and Traditional Chinese.

## Courses and schedules

<details>
<summary><strong>KeanWISE search, favorites and section changes</strong></summary>

Filter the in-app catalog by term, campus, subject, instructor or availability. A star saves a section for later. Adding a section updates the course record and the calendar.

| Semester and course filters | Seat status and selected sections |
| --- | --- |
| ![Find sections by semester, campus, subject, instructor and seat availability](docs/screenshots/catalog.png) | ![Compare open, closed and waitlisted sections after filtering by subject and course number. The existing selection is highlighted](docs/screenshots/keanwise/kw-seat-status.webp) |

| Favorites | Switch sections or keep both |
| --- | --- |
| ![Review starred sections, meeting times and seat availability. Add a section or switch between sections](docs/screenshots/keanwise/favorites.webp) | ![Replace the selected section or keep both sections of a course in the local schedule](docs/screenshots/keanwise/kw-swap.webp) |

| Variable credits | Time and credit checks |
| --- | --- |
| ![Enter a credit value within the range listed for the selected section](docs/screenshots/keanwise/kw-variable-credits.webp) | ![Review an overlapping class and the projected credit total before adding a section](docs/screenshots/keanwise/kw-conflict-load.webp) |

</details>

<details>
<summary><strong>Prerequisites and corequisites</strong></summary>

GPAway reads requirements from KeanWISE. Section-specific rules take precedence. Open a linked course to follow its prerequisites, or inspect the original wording. An empty listing alone cannot establish eligibility.

| Section requirements | Original KeanWISE wording |
| --- | --- |
| ![Read the requirements for FIN 3310 W02 and the course description before adding the section](docs/screenshots/keanwise/kw-section.webp) | ![Expand the original wording attached to the listed prerequisites](docs/screenshots/keanwise/kw-original.webp) |

| Section and course comparison | When a section lists no rules |
| --- | --- |
| ![Compare the FIN 3310 W02 requirements with the general course requirements. The section override takes precedence](docs/screenshots/keanwise/kw-compare-requirements.webp) | ![Compare MATH 2400 W05 with its course-level requirement. An empty section listing does not establish eligibility](docs/screenshots/keanwise/kw-no-section-listing.webp) |

| Follow a prerequisite | Requirements from a minor |
| --- | --- |
| ![Open MATH 2400 directly from FIN 3310 W02 to check its own course-level requirement](docs/screenshots/keanwise/kw-prerequisite-chain.webp) | ![Open a course from a minor to inspect its KeanWISE prerequisites](docs/screenshots/degree/minor-requisites.webp) |

</details>

<details>
<summary><strong>Registered courses, grades and retakes</strong></summary>

Review each term, record grades and keep the original result when scheduling a retake. If a course load exceeds the limit, students can record approval they have already received from an advisor.

| Registered courses and GPA | Winter, summer and regular terms |
| --- | --- |
| ![Review the term credit cap and registered courses. Term and cumulative GPA appear when all courses in that term have grades](docs/screenshots/records/us-registration.webp) | ![Choose a year and semester to review registrations and saved grades, including winter and summer terms](docs/screenshots/records/us-term-history.webp) |

| Scores and letter grades | Schedule a retake |
| --- | --- |
| ![Record a score or letter grade and check the resulting grade points before saving](docs/screenshots/records/us-grade-entry.webp) | ![Choose a later semester for a retake. The original result stays in the academic history](docs/screenshots/records/us-retake.webp) |

| Remove a course | Recover unlinked grades |
| --- | --- |
| ![Check whether removing a registration will clear its saved grade before confirming](docs/screenshots/records/us-remove-course.webp) | ![Review historical grades excluded from credit and GPA calculations. Restore an independently entered grade when appropriate](docs/screenshots/settings/settings-historical-grades.webp) |

| Credit limit and tuition estimate | Record advisor approval |
| --- | --- |
| ![Review the semester cap, estimated additional tuition and advisor approval reminder](docs/screenshots/records/us-credit-limit.webp) | ![Mark an existing advisor approval in GPAway for the current credit load. The reminder clears while estimated additional tuition stays visible](docs/screenshots/records/us-approved-load.webp) |

</details>

<details>
<summary><strong>Manual registration and electives</strong></summary>

For a term outside the available KeanWISE listings, choose courses from the degree plan, a minor or the full list. Review linked laboratory requirements before selecting electives.

| From the degree plan | From a minor |
| --- | --- |
| ![For a term unavailable in KeanWISE, select courses from the degree plan for the GPAway record](docs/screenshots/records/us-manual-plan.webp) | ![Choose a minor and add courses from its requirements to a term missing from the catalog](docs/screenshots/records/us-manual-minor.webp) |

| From all courses | Choose a humanities elective |
| --- | --- |
| ![Search the full course list, distinguish registered courses and review the selection before adding it](docs/screenshots/records/us-manual-all.webp) | ![Choose a specific course for a general education humanities requirement](docs/screenshots/records/us-elective-picker.webp) |

| General education requirements | Paired lectures and labs |
| --- | --- |
| ![Browse the general education course list by subject area and check codes and credits](docs/screenshots/degree/ge-catalog.webp) | ![Check which lecture and lab must both be completed to earn credit](docs/screenshots/records/ge-lab-pair.webp) |

</details>

<details>
<summary><strong>Weekly calendar, conflicts and printing</strong></summary>

Inspect meeting times, dates and rooms. The calendar distinguishes a course awaiting a section from a selected section awaiting a meeting time. The print layout includes a weekly grid and a course directory.

| Class details | Overlapping meetings |
| --- | --- |
| ![Open a scheduled class to check its days, times, room, dates and section-specific prerequisites](docs/screenshots/calendar/calendar-section.webp) | ![Identify conflicting meetings, the exact overlap and the credit-limit reminder in the weekly timetable](docs/screenshots/calendar/calendar-conflict.webp) |

| Unlinked courses and pending times | A4 landscape print layout |
| --- | --- |
| ![Distinguish a registered course without a linked section from a selected section with times still to be announced](docs/screenshots/calendar/calendar-pending.webp) | ![Print the weekly grid and a course summary with section codes, titles, instructors and meeting dates](docs/screenshots/calendar/calendar-print.webp) |

</details>

<details>
<summary><strong>Calendar subscriptions and link management</strong></summary>

Use one private, read-only link in a calendar app. Pause, resume or remove individual semesters, replace a link or delete the subscription. The calendar app determines when it refreshes. Deleted links stop working. A replacement keeps the original expiration date.

**Manage a calendar subscription**

![Copy or reset the private link, pause or resume terms, remove a term or delete the subscription. Ended terms pause automatically](docs/screenshots/subscriptions/sub-manage.webp)

| One-semester access | Multiyear access |
| --- | --- |
| ![Review the fixed semester and privacy notice before activating a free calendar link](docs/screenshots/subscriptions/sub-activate.webp) | ![Review the link duration and coverage for current and future semesters on an eligible plan](docs/screenshots/subscriptions/sub-activate-multiple.webp) |

| Check coverage and expiration | Restore a removed semester |
| --- | --- |
| ![Check the selected semester, expiry date and read-only subscription controls](docs/screenshots/subscriptions/sub-single-term.webp) | ![Expand removed terms and add a semester back without changing GPAway registrations](docs/screenshots/subscriptions/sub-restore-term.webp) |

| Replace a private link | Apply new plan benefits |
| --- | --- |
| ![Copy the replacement link after a reset and update the subscription in the external calendar app](docs/screenshots/subscriptions/sub-copy.webp) | ![Apply expanded coverage from an eligible plan to an existing subscription](docs/screenshots/subscriptions/sub-benefits.webp) |

| Reactivate after deletion | Renew after expiration |
| --- | --- |
| ![Create a new link after deleting a subscription. The original expiry date remains in effect](docs/screenshots/subscriptions/sub-reactivate.webp) | ![Renew an expired calendar subscription when eligible](docs/screenshots/subscriptions/sub-renew.webp) |

</details>

<details>
<summary><strong>Course Sync browser extension</strong></summary>

[Install Course Sync](https://gpaway.cn/app/settings/sync) and select records from an open schedule or grades page. The extension reads the selected page and sends approved imports to GPAway. The compact panels below are desktop browser popups.

**Install Course Sync**

![Download the extension and open the relevant course page from Settings](docs/screenshots/extension/course-sync.webp)

| Schedule | Final grades | Chinese-side courses |
| --- | --- | --- |
| ![Review registered sections and choose classes to sync](docs/screenshots/extension/plugin-schedule.webp) | ![Choose the grades to import from the open page](docs/screenshots/extension/plugin-grades.webp) | ![Select general studies and physical education courses by term](docs/screenshots/extension/plugin-core.webp) |

| Imported registrations | Imported grades |
| --- | --- |
| ![Review the sections added to GPAway and each registration status](docs/screenshots/extension/plugin-schedule-import.webp) | ![Check grades and semesters in the GPAway confirmation](docs/screenshots/extension/plugin-grades-import.webp) |

| Imported Chinese-side courses | Cloud confirmation |
| --- | --- |
| ![Review elective placement and course status](docs/screenshots/extension/plugin-core-import.webp) | ![Check whether the import reached the cloud or needs attention](docs/screenshots/extension/plugin-grades-receipt.webp) |

</details>

## Degree progress and GPA

<details>
<summary><strong>Degree plans, forecasts and grading rules</strong></summary>

Track completed requirements and forecast grades separately for each curriculum. Forecasts leave the saved transcript unchanged. Each grading scale has its own grade points and credit rules.

| Degree plan by semester | Chinese-side records |
| --- | --- |
| ![Track credit totals, completed courses and exclusions from GPA or credit calculations for the selected major](docs/screenshots/degree/degree-plan.webp) | ![Review general studies credits, course status and grades](docs/screenshots/grading/china-records.webp) |

| US GPA forecast | Chinese-side GPA forecast |
| --- | --- |
| ![Test future grades and see the projected cumulative GPA and change from the current GPA. Forecasts clear on refresh](docs/screenshots/degree/us-forecast.webp) | ![Try hypothetical grades and check their effect on the projected Chinese-side GPA](docs/screenshots/grading/china-forecast.webp) |

| US grade scale | Chinese-side grade scale |
| --- | --- |
| ![Edit letter grade values and credit eligibility in Settings](docs/screenshots/grading/gpa-us-rules.webp) | ![Maintain separate grading rules and credit eligibility for Chinese-side courses](docs/screenshots/grading/gpa-china-rules.webp) |

| Score ranges and grade points | Enrollment status and grades |
| --- | --- |
| ![Review numeric score ranges and grade points, add rules and save changes](docs/screenshots/grading/gpa-us-ranges.webp) | ![Set the enrollment status and enter a score or letter grade](docs/screenshots/grading/china-grade-entry.webp) |

</details>

<details>
<summary><strong>Course guides, campus comparison and corrections</strong></summary>

Browse the two campuses, compare course details and submit a proposed correction for review.

| Wenzhou-Kean University | Kean University |
| --- | --- |
| ![Filter the Wenzhou-Kean catalog by field and subject](docs/screenshots/degree/guide-wenzhou.webp) | ![Switch campuses and browse the corresponding subject in the Kean USA catalog](docs/screenshots/degree/guide-union.webp) |

| Search by title or code | Compare campus offerings |
| --- | --- |
| ![Search both course catalogs and browse matching courses by level](docs/screenshots/degree/course-search.webp) | ![Compare campus-specific titles, credits and recent terms alongside course-level KeanWISE requirements](docs/screenshots/degree/course-comparison.webp) |

| Look up a PE course | Report a catalog error |
| --- | --- |
| ![Find the code and credit value for an individual physical education course](docs/screenshots/grading/china-lookup.webp) | ![Report a possible course or curriculum issue and optionally include the course code](docs/screenshots/degree/course-feedback.webp) |

</details>

<details>
<summary><strong>Minor requirements and overlap</strong></summary>

Compare minors across campuses, review minimum grades and identify courses already covered by the major.

| Minor directory | Overlap with the major |
| --- | --- |
| ![Compare the available minors and credit requirements at both campuses](docs/screenshots/degree/minor-list.webp) | ![Review individual course status and overlap with the four-year plan](docs/screenshots/degree/minor-economics.webp) |

| Minimum grades | Elective groups |
| --- | --- |
| ![Check the Finance minor’s minimum grade and progress through its required courses](docs/screenshots/degree/minor-finance.webp) | ![See the number of elective courses and subject categories required by a minor](docs/screenshots/degree/minor-electives.webp) |

</details>

<details>
<summary><strong>Chinese-side electives, attendance and retakes</strong></summary>

Record physical education and arts electives, track attendance and minutes, and review prior attempts.

| PE and arts credits | Edit an elective |
| --- | --- |
| ![Track named courses, open slots, credits and grades for physical education and arts](docs/screenshots/grading/china-pe-arts.webp) | ![Edit the title, course number, credit value, enrollment status and grade for a physical education course](docs/screenshots/grading/china-elective.webp) |

| Attendance and minutes | Retake history |
| --- | --- |
| ![Compare attendance counts and accumulated minutes with both requirements for Situation and Policies](docs/screenshots/grading/china-attendance.webp) | ![Review the original attempt and a completed retake in the Chinese-side record](docs/screenshots/grading/china-retake-history.webp) |

</details>

## Matins

<details>
<summary><strong>Getting started and permissions</strong></summary>

The introduction covers academic questions, in-app actions and optional image processing before activation.

| Meet Matins | Academic questions |
| --- | --- |
| ![Meet Matins on the first launch](docs/screenshots/matins/welcome.webp) | ![Explore GPA, degree progress and graduate study questions](docs/screenshots/matins/examples.webp) |

| Available actions | Data and upload permissions |
| --- | --- |
| ![See examples of planning classes, remembering preferences and importing grades](docs/screenshots/matins/actions.webp) | ![Review data use, optional image uploads and required acknowledgements before activation](docs/screenshots/matins/permissions.webp) |

</details>

<details>
<summary><strong>Conversations, shortcuts and feedback</strong></summary>

Start a conversation, edit shortcuts, organize saved chats or open the course catalog directly from a reply.

| New and recent chats | Custom shortcuts |
| --- | --- |
| ![Start a new chat or reopen a pinned or recent conversation](docs/screenshots/matins/workspace.webp) | ![Add, edit or remove quick commands](docs/screenshots/matins/shortcuts.webp) |

| Pin, rename, archive or delete | Read and restore archived chats |
| --- | --- |
| ![Pin, archive, rename or delete a conversation](docs/screenshots/matins/history.webp) | ![Read an archived chat and restore it with Unarchive](docs/screenshots/matins/archive.webp) |

| Copy, retry and rate answers | Open the catalog or favorites |
| --- | --- |
| ![Copy, rate or retry an answer, or choose a reason and add written feedback](docs/screenshots/matins/feedback.webp) | ![Open the KeanWISE catalog and saved sections directly from a conversation](docs/screenshots/matins/navigation.webp) |

</details>

<details>
<summary><strong>Scheduling and study plans</strong></summary>

Ask Matins to keep or avoid particular instructors or time slots. Check the proposed sections before saving them to GPAway. A study plan can cover multiple semesters. Both workflows support undo.

| Instructor and time preferences | Open the saved schedule or undo it |
| --- | --- |
| ![Review a schedule that accounts for instructor and meeting-time preferences](docs/screenshots/matins.png) | ![Open a saved schedule in the calendar or undo the save](docs/screenshots/matins/calendar-save.webp) |

| Check prerequisites | Compare courses |
| --- | --- |
| ![Check prerequisites against completed and pending course records](docs/screenshots/matins/prerequisites.webp) | ![Compare two courses and decide which to take first](docs/screenshots/matins/compare.webp) |

| Degree audit | Draft a study plan |
| --- | --- |
| ![Check remaining credits in both systems and review the US degree audit](docs/screenshots/matins/degree-audit.webp) | ![Review a two-semester study plan, remove courses and check offering status](docs/screenshots/matins/study-plan.webp) |

| Review terms and credits | Save or undo a plan |
| --- | --- |
| ![Confirm the exact terms, courses and credits before saving](docs/screenshots/matins/review-plan.webp) | ![Review the saved plan and undo the change](docs/screenshots/matins/plan-saved.webp) |

</details>

<details>
<summary><strong>Grade lookups, attachments and transcript import</strong></summary>

Ask about your own records, paste transcript rows or attach an image or document on an eligible plan. Review the semester, course code and grade for each selected row before importing.

| Posted and pending grades | Attach images and documents |
| --- | --- |
| ![Look up a grade from a prior term and ask which current grades are pending](docs/screenshots/matins/grades.webp) | ![Attach an image or a document to a question](docs/screenshots/matins/attachments.webp) |

| Image permission | Preview a sent attachment |
| --- | --- |
| ![Review image processing and allow or cancel image uploads](docs/screenshots/matins/image-permission.webp) | ![Open a sample grade image from a sent message](docs/screenshots/matins/image-viewer.webp) |

| Check and edit transcript rows | Import grades or undo changes |
| --- | --- |
| ![Check course codes, edit terms or marks and choose which grades to import](docs/screenshots/matins/transcript-review.webp) | ![See the saved grades and undo the import](docs/screenshots/matins/transcript-import.webp) |

</details>

<details>
<summary><strong>Academic progress, graduate study and sources</strong></summary>

Compare academic progress with GPA targets and explore graduate program preparation. Matins decides when to consult public information. Students can request official links and review the sources.

| Academic overview | GPA targets and projections |
| --- | --- |
| ![Compare US and Chinese-side GPA, credit progress, annual requirements and attendance](docs/screenshots/matins/academic-overview.webp) | ![Compare recorded GPA with a target and three hypothetical grade scenarios](docs/screenshots/matins/gpa.webp) |

| Graduate program preparation | Automatic lookup and official sources |
| --- | --- |
| ![Review an example GPA comparison, suggested preparation courses and university links](docs/screenshots/matins/graduate-guidance.webp) | ![Expand automatic lookup steps and follow official sources requested in chat](docs/screenshots/matins/research-sources.webp) |

</details>

<details>
<summary><strong>Models, reasoning and memory</strong></summary>

Choose an available model and reasoning level. Review suggested preferences before saving them to memory, then edit or clear them at any time.

| Model selection | Reasoning level |
| --- | --- |
| ![Choose an available model version](docs/screenshots/matins/models.webp) | ![Adjust the reasoning level for the selected model](docs/screenshots/matins/reasoning.webp) |

| Manage saved preferences | Review a memory suggestion |
| --- | --- |
| ![Enable memory and edit or clear a summary shared across conversations](docs/screenshots/matins/memory.webp) | ![Review a preference suggested in chat before saving it to memory](docs/screenshots/matins/memory-draft.webp) |

</details>

## Accounts and settings

<details>
<summary><strong>Public previews, registration and academic setup</strong></summary>

Explore the platform before signing in. During account creation, review the agreement and optional email preference, then select a college, major, entry year and semester.

| Platform overview | Interactive GPA preview |
| --- | --- |
| ![Explore the platform and its academic planning tools before signing in](docs/screenshots/overview/welcome.webp) | ![Try the calculator without signing in or changing academic records](docs/screenshots/overview/demo-calculator.webp) |

| Create an account | Set a password |
| --- | --- |
| ![Choose Create Account and enter an email address](docs/screenshots/access/register-email.webp) | ![Set and confirm the account password before email verification](docs/screenshots/access/register-password.webp) |

| Agreement and optional email updates | Verify the registration email |
| --- | --- |
| ![Review the data transfer notice, terms and privacy policy. The optional email subscription has a separate checkbox](docs/screenshots/access/register-terms.webp) | ![Use the code sent to an eligible email address to finish registration](docs/screenshots/access/register-verify.webp) |

| Set up an academic plan | Change college or major |
| --- | --- |
| ![Choose a college, major, entry year, class standing and current semester](docs/screenshots/access/register-onboarding.webp) | ![Select a new college and major, then complete email verification](docs/screenshots/settings/settings-major.webp) |

</details>

<details>
<summary><strong>Sign-in, verification and account recovery</strong></summary>

Sign in with email, Google, Microsoft or a passkey. Use an authenticator or a recovery code when an additional check is required.

| Sign-in methods | Interface language |
| --- | --- |
| ![Start with an email address, Google, Microsoft or a passkey](docs/screenshots/access/login-options.webp) | ![Select English, Simplified Chinese or Traditional Chinese before signing in](docs/screenshots/access/login-language.webp) |

| Password sign-in | Request an email code |
| --- | --- |
| ![Enter a password, reveal it while typing, switch verification methods or start account recovery](docs/screenshots/access/login-password.webp) | ![Request a one-time code at the sign-in address](docs/screenshots/access/login-email.webp) |

| Verify a sign-in code | Authenticator challenge |
| --- | --- |
| ![Enter an email code to sign in. The form includes a resend countdown](docs/screenshots/access/login-email-verify.webp) | ![Enter the six-digit code from the authenticator or switch to a recovery code](docs/screenshots/access/login-authenticator.webp) |

| Use a recovery code | Forgotten password |
| --- | --- |
| ![Use an unused recovery code when the authenticator is unavailable](docs/screenshots/access/login-recovery.webp) | ![Request email verification to begin resetting a forgotten password](docs/screenshots/access/login-forgot.webp) |

| Verify the recovery address | Choose a new password |
| --- | --- |
| ![Verify the email code before choosing a new password](docs/screenshots/access/login-reset.webp) | ![Enter and confirm a replacement password after email verification](docs/screenshots/access/login-new-password.webp) |

</details>

<details>
<summary><strong>Profile and sign-in settings</strong></summary>

Update a display name or photo, change sign-in details and verify the active account before signing out.

| Settings overview | Personal information |
| --- | --- |
| ![Find profile, plan, major, course sync, semester, grading, backup, security and sign-out controls](docs/screenshots/settings/settings-overview.webp) | ![Manage an avatar, display name, sign-in email, password and language. View policies or open the Privacy Portal for account deletion](docs/screenshots/settings/settings-profile.webp) |

| Display name | Change or restore an avatar |
| --- | --- |
| ![Save a new profile name or cancel the edit](docs/screenshots/settings/settings-display-name.webp) | ![Choose a local image or restore the default avatar](docs/screenshots/settings/settings-avatar.webp) |

| Position and crop a photo | Change the sign-in email |
| --- | --- |
| ![Drag the image to position it and adjust the zoom for a circular crop](docs/screenshots/settings/settings-avatar-crop.webp) | ![Enter the new address. The change requires verification of the original and new addresses](docs/screenshots/settings/settings-email.webp) |

| Change the password | Confirm sign-out |
| --- | --- |
| ![Enter the current password, then set and confirm its replacement](docs/screenshots/settings/settings-password.webp) | ![Review the active account before confirming sign-out](docs/screenshots/settings/settings-logout.webp) |

</details>

<details>
<summary><strong>Academic term, local backups and restoration</strong></summary>

Choose the current term. Save a JSON backup or inspect the records in a matching backup before replacing the current data.

| Current academic term | Choose a semester |
| --- | --- |
| ![Review the academic year and term used for US courses](docs/screenshots/settings/settings-semester.webp) | ![Expand a year to choose fall, spring, winter or summer, or clear the selection](docs/screenshots/settings/settings-semester-picker.webp) |

| Local backup options | Save a file or copy the text |
| --- | --- |
| ![Export or restore a JSON copy of academic records and settings](docs/screenshots/settings/settings-backup.webp) | ![Download a JSON file or copy the complete backup text](docs/screenshots/settings/settings-backup-export.webp) |

| Select a file or paste JSON | Review before restoring |
| --- | --- |
| ![Choose a JSON file or paste backup text for inspection](docs/screenshots/settings/settings-backup-import.webp) | ![Check the course count before confirming replacement of the current academic records and settings. Backups must match the active major](docs/screenshots/settings/settings-backup-confirm.webp) |

</details>

<details>
<summary><strong>Membership plans and usage</strong></summary>

The plan selector opens on the five-month semester option. Free covers one semester of calendar subscriptions. Plus includes two years of calendar access and 7× the Free Matins allowance. Pro includes four years and 21× the allowance. Joining the waitlist is free and does not start a paid subscription.

| Plan comparison | Join or leave the waitlist |
| --- | --- |
| ![Compare Free, Plus and Pro by semester, month or year](docs/screenshots/overview/membership.webp) | ![Join or leave the launch list without a charge or automatic enrollment](docs/screenshots/overview/membership-waitlist.webp) |

**Usage and reset times**

![Check the current plan, remaining usage, reset times and subscription options](docs/screenshots/matins/usage.webp)

</details>

<details>
<summary><strong>Authenticator and passkey settings</strong></summary>

Add a second sign-in check or use a device passkey. Review recovery options and recent account activity when changing either method.

| Account protection | Recent account activity |
| --- | --- |
| ![Start setting up an authenticator or passkey from Settings](docs/screenshots/security/settings-security.webp) | ![Filter the last 30 days of sign-ins, security changes, Matins consent events and privacy requests](docs/screenshots/credentials/privacy-account-log.webp) |

| Add an authenticator | Create a passkey |
| --- | --- |
| ![Verify the account email before pairing a compatible authenticator app](docs/screenshots/security/settings-authenticator-setup.webp) | ![Verify the account email before creating a device passkey](docs/screenshots/security/settings-passkey-setup.webp) |

| Reset an authenticator | Reset a passkey |
| --- | --- |
| ![Begin resetting the linked authenticator with email verification](docs/screenshots/security/settings-authenticator-manage.webp) | ![Verify the registered email before replacing a passkey](docs/screenshots/security/settings-passkey-manage.webp) |

| Disable two-step verification | Disable passkey sign-in |
| --- | --- |
| ![Verify with an authenticator code or use email when the authenticator is unavailable](docs/screenshots/security/settings-authenticator-disable.webp) | ![Use email verification to turn off passkey sign-in](docs/screenshots/security/settings-passkey-disable.webp) |

</details>

## Privacy and security

<details>
<summary><strong>Privacy Portal, account status and appeals</strong></summary>

Visit the [Privacy Portal](https://privacy.gpaway.cn/) to manage personal data. Students with a restricted account can submit an appeal and check its review status.

| Portal services | Privacy Portal sign-in |
| --- | --- |
| ![Review available requests, identity checks, data retention and ways to get help](docs/screenshots/privacy/privacy-overview.webp) | ![Sign in directly to the portal with email, Google, Microsoft or a passkey](docs/screenshots/privacy/privacy-login.webp) |

| Verify with a password | Account restrictions |
| --- | --- |
| ![Complete password sign-in for the selected email address](docs/screenshots/privacy/privacy-password.webp) | ![Review the account status and available support options](docs/screenshots/access/account-status.webp) |

| Submit an appeal | Review status |
| --- | --- |
| ![Explain what happened and request a manual review](docs/screenshots/access/account-appeal.webp) | ![Check whether an appeal is awaiting review](docs/screenshots/access/account-review.webp) |

</details>

<details>
<summary><strong>Agreements, email preferences and Matins consent</strong></summary>

Review the published terms and policy, change promotional email preferences, control image processing or withdraw consent for future Matins use.

| Terms of Service | Privacy Policy |
| --- | --- |
| ![Read the terms, follow section links or switch to the privacy policy](docs/screenshots/privacy/privacy-terms.webp) | ![Review how sign-in, academic records, the extension, calendar subscriptions and Matins use data](docs/screenshots/privacy/privacy-policy.webp) |

| Unsubscribe from updates | Resubscribe to updates |
| --- | --- |
| ![View promotional email status and unsubscribe from product updates, events and offers](docs/screenshots/privacy/privacy-email.webp) | ![Opt back in to promotional emails. Essential service and security notices remain available after opting out](docs/screenshots/privacy/privacy-email-unsubscribed.webp) |

| Matins and image permissions | Review withdrawal |
| --- | --- |
| ![Check consent status and time, change image-upload permission or begin withdrawal](docs/screenshots/privacy/privacy-matins.webp) | ![Review what changes before withdrawing Matins consent](docs/screenshots/privacy/privacy-matins-withdraw.webp) |

**Consent withdrawn**

![Withdrawing consent stops future AI processing while preserving saved courses and grades](docs/screenshots/privacy/privacy-matins-withdrawn.webp)

</details>

<details>
<summary><strong>Personal archives, verified downloads and deletion</strong></summary>

Request a personal data archive, follow its review status and verify the download. Account deletion requires verification and an explicit confirmation.

| Request an archive | Verify the request |
| --- | --- |
| ![Request a JSON archive of courses, grades, GPA and planning records. Administrator review is required](docs/screenshots/privacy/privacy-export.webp) | ![Verify the account email when submitting a data export request](docs/screenshots/privacy/privacy-export-verify.webp) |

| Request status and downloads | Verify a download |
| --- | --- |
| ![Review pending and completed requests. Files are retained for seven days after generation and download links last up to 15 minutes](docs/screenshots/privacy/privacy-history.webp) | ![Confirm the account email before downloading the approved archive](docs/screenshots/privacy/privacy-download-verify.webp) |

**Account deletion**

![Review the permanent loss of the account, academic records and export files. Email verification and explicit confirmation are required](docs/screenshots/privacy/privacy-delete.webp)

</details>

<details>
<summary><strong>Authenticator devices and recovery options</strong></summary>

Review linked devices, pause or resume verification, and check the consequences of replacing or removing an authenticator.

| Authenticator devices | Name and link a device |
| --- | --- |
| ![Review linked devices, two-step verification status and the number of unused recovery codes](docs/screenshots/credentials/privacy-authenticator.webp) | ![Optionally name the authenticator and verify the registered email before pairing](docs/screenshots/credentials/privacy-authenticator-setup.webp) |

| Pause verification | Resume verification |
| --- | --- |
| ![Choose an authenticator code or email verification to disable sign-in challenges while keeping the link](docs/screenshots/credentials/privacy-authenticator-disable.webp) | ![Turn sign-in verification back on for a linked authenticator](docs/screenshots/credentials/privacy-authenticator-enable.webp) |

| Replace an authenticator | Remove an authenticator |
| --- | --- |
| ![Review the effect on the existing authenticator and recovery codes before proceeding](docs/screenshots/credentials/privacy-authenticator-reset.webp) | ![Review the effect of removing the last active authenticator and verify the account email](docs/screenshots/credentials/privacy-authenticator-remove.webp) |

</details>

<details>
<summary><strong>Passkey management</strong></summary>

Check registered credentials, temporarily disable passkey sign-in or verify the removal of a saved passkey.

| Passkeys and recovery codes | Verify a new passkey |
| --- | --- |
| ![Review configured passkeys, sign-in status and available recovery-code count](docs/screenshots/credentials/privacy-passkeys.webp) | ![Verify the account email before creating a passkey on the device](docs/screenshots/credentials/privacy-passkey-setup.webp) |

| Pause sign-in | Resume sign-in |
| --- | --- |
| ![Turn off passkey sign-in while keeping the saved passkey](docs/screenshots/credentials/privacy-passkey-disable.webp) | ![Resume sign-in using a saved passkey](docs/screenshots/credentials/privacy-passkey-enable.webp) |

| Replace a passkey | Remove a passkey |
| --- | --- |
| ![Review the effect on the old passkey and recovery codes before resetting](docs/screenshots/credentials/privacy-passkey-reset.webp) | ![Review the permanent removal warning and verify the account email](docs/screenshots/credentials/privacy-passkey-remove.webp) |

</details>

## Administration

<details>
<summary><strong>Staff review and support</strong></summary>

Authorized staff review feedback, maintain reference information and process requests. These desktop views show the Chinese staff interface with fictional accounts, messages, documents and queue counts.

**Pending work overview**

![View pending appeals, unprocessed export requests and unanswered messages at a glance. All counts are illustrative](docs/screenshots/staff/overview.webp)

| Course feedback review | Course catalog editor |
| --- | --- |
| ![Review suggested corrections, open the related course entry and add an optional note before deciding](docs/screenshots/staff/feedback.webp) | ![Review course codes, names, credits and term offerings without changing student registrations or grades](docs/screenshots/staff/course-editor.webp) |

| Appeals queue | Data export requests |
| --- | --- |
| ![Filter requests by review status and compare a pending appeal with a completed example](docs/screenshots/staff/appeals.webp) | ![Compare pending and completed exports and see which requests still need review](docs/screenshots/staff/exports.webp) |

| Agreement editor | Support inbox |
| --- | --- |
| ![Choose an agreement and jump to a section to review its text. The sample text is fictional](docs/screenshots/staff/documents.webp) | ![Track subject lines and reply status across sample support conversations](docs/screenshots/staff/inbox.webp) |

</details>

## Project information

[Development and verification](docs/README.en.md#development-and-verification) · [Architecture](docs/architecture.md) · [Security reporting](SECURITY.md) · [Terms of Service](https://gpaway.cn/legal/terms) · [Privacy Policy](https://gpaway.cn/legal/privacy)

Developed and maintained by [Amireux (@matin-lauds)](https://github.com/matin-lauds). GPAway is independent of Wenzhou-Kean University and Kean University.

[Proprietary license](LICENSE). All rights reserved. Uses outside the license require prior written permission. The license grants no permission to train AI or machine learning systems on this work.
