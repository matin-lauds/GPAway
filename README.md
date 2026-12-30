# GPAway

GPAway helps Wenzhou-Kean University undergraduates compare their academic records with a four-year degree plan. Students can check prerequisites across two campuses, forecast their GPA, explore minors, and review a proposed semester with Matins.

[Website](https://gpaway.cn/) · [Open the app](https://gpaway.cn/app) · [Privacy portal](https://privacy.gpaway.cn/) · [Terms of service](https://gpaway.cn/legal/terms) · [Privacy policy](https://gpaway.cn/legal/privacy)

> **GPAway is an independent, student-maintained project.** It manages personal academic records and proposed plans. Wenzhou-Kean University and Kean University retain authority over registration, grades, credit recognition, minor applications, and graduation decisions.

**Working on the repository?** Start with the [contributor and AI rules](AGENTS.md), then follow the relevant path in the [runtime guide](docs/architecture.md) or the [operations and recovery guide](docs/operations.md). These guides are in Chinese.

## Plan a semester

1. **Check your academic profile.** Confirm your entry year, major, concentration, and current term. Select the degree plan that applies to your cohort.
2. **Review your courses.** Check the course code, term, credit value, completion status, and grade for each course. Review courses from the U.S. curriculum and the corresponding records for the Chinese curriculum in their respective sections.
3. **Try a grade forecast.** Open the forecast in the U.S. or Chinese curriculum. Check which courses count toward the GPA before comparing the result with your transcript. Hypothetical grades disappear on refresh and leave recorded grades unchanged.
4. **Choose possible courses.** Start with an outstanding requirement. Look up the campus, credits, prerequisites, and corequisites by course code. Check the requirements for any proposed minor before adding a course to your plan.
5. **Review and back up the plan.** Check the workload and course sequence, then export a JSON backup from the data backup section of Settings. Confirm current offerings and complete registration through the university.

The desktop and mobile interfaces support English, Simplified Chinese, and Traditional Chinese. Account features depend on the active deployment and the permissions on your account.

## How credits and GPA differ

A course can earn credit toward a degree without contributing to the GPA. GPAway converts eligible grades to points and weights them by the credits included in the calculation. The [academic calculation module](assets/core-app.js) implements these rules.

Consider three courses under the default grading scale.

| Course | Credits earned | Grade | Credits in GPA | Grade points |
| --- | ---: | :---: | ---: | ---: |
| A | 3 | A | 3 | 12 |
| B | 4 | B | 4 | 12 |
| C | 2 | P | 0 | 0 |
| **Total** | **9** | | **7** | **24** |

The passing grade earns two credits toward the degree. The two letter grades contribute 24 grade points across seven credits. The resulting GPA is **(3 × 4.0 + 4 × 3.0) ÷ 7 ≈ 3.43**.

If no credits qualify, there is no GPA to report. Custom grade conversions, repeat attempts, and course-specific rules can change the result. Each curriculum has its own records and grading rules.

## Catalog and source materials

| Coverage | Count | Source |
| --- | ---: | --- |
| Wenzhou-Kean undergraduate majors and concentrations | 21 | [Four-year plans](assets/major-plans.js) |
| Distinct U.S. curriculum course codes across both campuses | 4,553 | [Catalog builder](scripts/build-catalog.cjs) |
| Chinese curriculum guide entries, including arts options without a course code | 68 | [Course guide](assets/guide.js) |
| Wenzhou-Kean minors | 20 | [Minor requirements](assets/minor-plans.js) |
| Additional Kean University minors | 54 | [Kean minor data](assets/kean-minors.json) |
| Reference PDFs for degree plans and minors | 76 | [Source documents](docs/) |

These counts describe the bundled catalog. A U.S. code offered at both campuses counts once. The Chinese guide counts entries, including options that have no code. Check the university system for current sections, seats, and restrictions. Requirements for a course can vary by campus and entry year.

### Import records with the browser extension

Download the [course sync extension](https://gpaway.cn/assets/GPAway-course-sync-plugin.zip) from [Settings → Course sync](https://gpaway.cn/app/settings/sync). Sign in to GPAway and your university portal in the same browser profile. Open the course or grade page in KeanWISE or the academic portal, then start the extension. Review new courses, status changes, and grade differences. Select the rows to import and confirm once in the extension.

Check whether the result says the records were saved locally or synced to the cloud. If a term is missing, check the portal filters and the original course code. Official enrollment and withdrawal take place in the university system.

### Review a draft with Matins

After separate authorization, Matins can look up courses, review degree progress, and draft a proposed course selection. A useful starting question is “Which required courses could I take next term based on my completed courses, and which prerequisites still need confirmation?”

For drafts that support saving, preview the proposed changes, review any warnings, and confirm the selection. If the underlying record changes, preview again. Saving updates the plan in GPAway. Undo is available while the saved snapshot and record revision still allow it. See the [course rules](api/_lib/plan-rules.js) and [draft application process](api/_lib/ai-plan-apply.js).

The application shows model availability, usage limits, and available features. Joining a Plus or Pro waitlist records your interest. It does not activate a subscription.

## Account and personal records

| Task | Where to begin |
| --- | --- |
| Sign in and verify identity | The account interface supports email, Google, Microsoft, authenticator codes (TOTP), passkeys (WebAuthn), recovery codes, and security notifications. |
| Move or restore academic records | Use [Settings → Data backup](https://gpaway.cn/app/settings/backup) to export JSON. Save a current copy before importing. Check the major and the preview, then confirm to replace your academic records and settings. |
| Review personal data and security activity | Use the [privacy portal](https://privacy.gpaway.cn/) to request an export, view export and sign-in history, or request account deletion. Save any records you need before deletion. |
| Appeal an account restriction | Submit details through the [appeals page](https://gpaway.cn/account/appeal). Authorized staff review cases in the [admin console](https://admin.gpaway.cn/). |

The app restores academic backups. The privacy portal handles a separate [personal data export](https://privacy.gpaway.cn/portal/export) and [request history](https://privacy.gpaway.cn/portal/history). The [privacy policy](https://gpaway.cn/legal/privacy) and [terms of service](https://gpaway.cn/legal/terms) describe data processing, third-party services, and retention.

## How the application runs

GitHub holds the source. [Vercel routing](vercel.json) serves the public site, student app, privacy portal, and admin console from one project. The host and path select an HTML entry point. The browser loads the built assets, then checks the session and permissions required by each feature.

| Starting point | What happens next |
| --- | --- |
| [Student app](index.html) | [Academic logic](assets/core-app.js) calculates results locally. The [cloud account client](assets/cloud-account-entry.js) synchronizes each account’s records directly with Supabase, checking the saved revision to detect conflicting updates. |
| [Matins](assets/ai-workspace.js) | [Account actions](api/account-status.js) dispatch chat to [analysis](api/_lib/analysis.js). The [streaming handler](api/_lib/ai-orchestrator.js) checks consent, uses academic tools, and routes requests to available models, including SCNet and DeepSeek. Applying a plan is a separate confirmed operation. |
| [Privacy portal](privacy.html) | [Portal authentication](assets/subpage-auth.js) and server-side verification guard [exports](api/export-data.js) and [deletion](api/delete-account.js). |
| [Admin console](admin.html) | [Admin actions](api/admin.js) check a separate administrator session before accessing protected operations such as course corrections, knowledge management, and mail. |
| [Email delivery](api/_lib/email.js) | Resend handles inbox access, replies, and configured account-deletion mail. Aliyun DirectMail handles routine notifications and [campaigns](api/_lib/admin-campaigns.js). The app stores preferences and delivery state in Supabase. |

The [runtime guide](docs/architecture.md) maps individual pages, actions, tables, and tests. The [operations guide](docs/operations.md) covers deployment checks, scheduled work, retention, and recovery.

## Development and verification

### Reproduce the CI build

Use Node.js 24 and npm to match the [GitHub Actions workflow](.github/workflows/ci.yml). Use an isolated copy for verification. A full build updates static policy documents, asset versions, and script policies in HTML. Keep generated changes out of source commits.

```sh
git -c core.autocrlf=false clone https://github.com/matin-lauds/GPAway.git
cd GPAway
npm ci
npm run build
node --check assets/core-bundle.js
```

Use the repository’s LF line endings when comparing asset hashes with a Linux build. The [build script](scripts/build.cjs) generates browser assets, server-side academic data, and the course sync extension. The [package scripts](package.json) run `npm test` automatically after generation. In an existing build, run `npm test` to repeat the regression tests.

### Source and generated files

| Area | Source | Output or responsibility |
| --- | --- | --- |
| Pages and interaction | [Main app](index.html), [welcome page](welcome.html), [assets](assets/) | HTML, CSS, and JavaScript, with selected interfaces built using React and esbuild |
| Courses and calculations | [Catalog build](scripts/build-catalog.cjs), [academic logic](assets/core-app.js) | `assets/course-data.json` and `assets/core-bundle.js` |
| Academic analysis | [Data extraction](scripts/build-study.cjs), [calculation build](scripts/build-academics.cjs) | `api/_lib/study-public.json` and `api/_lib/dashboard.cjs` |
| Cloud accounts and components | [Account entry point](assets/cloud-account-entry.js), [React components](assets/glisse-ui.jsx) | `assets/cloud-account.js` and `assets/glisse-ui.js` |
| Browser extension | [Packaged source](assets/plugin/), [hosted popup](assets/plugin-ui/), [packaging script](scripts/build-plugin.cjs) | `assets/GPAway-course-sync-plugin.zip` plus a separately served interface |
| Services and data | [Vercel Functions](api/), [routing](vercel.json), [Supabase migrations](supabase/migrations/) | Authentication, academic records, privacy requests, and AI services |
| Tests and utilities | [Scripts](scripts/) | Data preparation, build checks, and regression tests |

A static preview covers only part of the interface. Sign-in, cloud sync, email, privacy requests, and model calls require server configuration and the corresponding external services. Use an isolated test project and synthetic data. Keep production credentials, student records, and personal backups out of the repository.

### Database and release checks

For an isolated database, apply [versioned migrations](supabase/migrations/) in order. Keep [optional maintenance SQL](supabase/maintenance/) outside that sequence. The historical retirement script would remove objects that later migrations still reference. Compare migration history and actual objects before any production work. The Vercel build does not apply database migrations.

Work on a dedicated branch. Check open pull requests and file ownership first. Merge verified changes one at a time, then match the production deployment to the commit on `main`. See the [collaboration rules](AGENTS.md), [release checks](docs/operations.md), and [deployment archive](docs/deployments/README.md).

## Feedback and support

| Contact | Purpose |
| --- | --- |
| [support@gpaway.cn](mailto:support@gpaway.cn) | Product questions, course corrections, and account support |
| [privacy@gpaway.cn](mailto:privacy@gpaway.cn) | Personal data, privacy, and rights requests |
| [GitHub Issues](https://github.com/matin-lauds/GPAway/issues) | Reproducible bugs and documentation feedback for contributors with repository access |

For a course correction, include the campus, course code, applicable year, and a public source link or PDF page number. For a bug report, identify the page, steps to reproduce, expected result, and observed behavior. Remove names, student IDs, email addresses, grades, and other personal information from public reports. Keep passwords, verification codes, authenticator secrets, and recovery codes private.

## Rights and acknowledgments

GPAway is maintained by students independently of Wenzhou-Kean University and Kean University. Names, academic plans, and related materials belong to their respective rights holders. Third-party components and fonts remain subject to their own licenses and terms of use.

Font licenses are included for [Fraunces](assets/fonts/fraunces-ofl.txt), [Noto Sans SC](assets/fonts/noto-sans-sc-ofl.txt), [Noto Serif](assets/fonts/noto-serif-ofl.txt), [Source Han Serif](assets/fonts/source-han-serif-ofl.txt), and [Tinos](assets/fonts/tinos-ofl.txt).
