# GPAway

GPAway helps undergraduates at Wenzhou-Kean University compare their academic records with a four-year degree plan. Students can review completed credits, estimate their GPA, check prerequisites across two campuses, and explore a minor.

[Website](https://gpaway.cn/) · [Open the app](https://gpaway.cn/app) · [Privacy portal](https://privacy.gpaway.cn/) · [Terms of service](https://gpaway.cn/legal/terms) · [Privacy policy](https://gpaway.cn/legal/privacy)

> **GPAway is an independent, student-maintained project.** It manages personal academic records and proposed plans. Wenzhou-Kean University and Kean University retain authority over registration, grades, credit recognition, minor applications, and graduation decisions.

## Plan a semester

1. **Check your academic profile.** Confirm your entry year, major, concentration, and current term. Select the degree plan that applies to your cohort.
2. **Review your courses.** Check the course code, term, credit value, completion status, and grade for each course. Review courses from the U.S. curriculum and the corresponding records for the Chinese curriculum in their respective sections.
3. **Compare your totals.** Review earned credits, credits in progress, and outstanding requirements. If a term or cumulative GPA differs from your records, check the grading scale and whether each course counts toward the GPA.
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

If no credits qualify for the calculation, the overview displays a dash. Custom grade conversions, special course rules, and official grades can change the result. Projections serve as planning estimates.

## Catalog and source materials

| Coverage | Count | Source |
| --- | ---: | --- |
| Wenzhou-Kean undergraduate majors and concentrations | 21 | [Four-year plans](assets/major-plans.js) |
| Distinct U.S. curriculum course codes across both campuses | 4,553 | [Catalog builder](scripts/build-catalog.cjs) |
| Chinese curriculum courses in national studies, physical education, and the arts | 68 | [Course guide](assets/guide.js) |
| Wenzhou-Kean minors | 20 | [Minor requirements](assets/minor-plans.js) |
| Additional Kean University minors | 54 | [Kean minor data](assets/kean-minors.json) |
| Reference PDFs for degree plans and minors | 76 | [Source documents](docs/) |

These figures describe the material in the repository. Check the university system for current sections, available seats, and enrollment restrictions. Requirements for the same course code can vary by campus and entry year. For missing prerequisites, substitutions, or cross-campus study, consult the source documents for the applicable year and confirm the rules with your department.

### Import records with the browser extension

The [Manifest V3 extension](assets/plugin/manifest.json) can compare personal course and grade records with the records in GPAway. Sign in to your own KeanWISE or university academic portal, open the relevant course or grade page, and start the extension. Review new courses, status changes, and grade differences. Select the changes you want to import and confirm them.

If only some terms appear, check the page filters. Compare missing or duplicated entries with the original course code and term before accepting changes. Official enrollment and withdrawal take place in the university system.

### Review a draft with Matins

After separate authorization, Matins can look up courses, review degree progress, and draft a proposed course selection. A useful starting question is “Which required courses could I take next term based on my completed courses, and which prerequisites still need confirmation?”

For drafts that support saving, review the proposed courses and any warnings before confirming. If your academic record changes after the preview, review the draft again. Saving updates planned courses in GPAway. See the [course rules](api/_lib/plan-rules.js) and [draft application process](api/_lib/ai-plan-apply.js).

The repository includes integrations for SCNet and DeepSeek. The application shows current model availability, usage limits, and features. Plus and Pro have waitlists. Product announcements describe availability.

## Account and personal records

| Task | Where to begin |
| --- | --- |
| Sign in and verify identity | The account interface supports email, Google, Microsoft, authenticator codes (TOTP), passkeys (WebAuthn), recovery codes, and security notifications. |
| Move or restore academic records | Export or import a JSON backup in the app. Save a copy of current records before importing. Configured cloud sync supports access across devices. |
| Review personal data and security activity | Use the [privacy portal](https://privacy.gpaway.cn/) to request an export, view export and sign-in history, or request account deletion. Save any records you need before deletion. |
| Appeal an account restriction | Submit details through the [appeals page](https://gpaway.cn/account/appeal). Authorized staff review cases in the [admin console](https://admin.gpaway.cn/). |

An academic backup restores planning data. The [privacy policy](https://gpaway.cn/legal/privacy) and [terms of service](https://gpaway.cn/legal/terms) describe data processing, third-party services, and retention.

## Development and verification

### Reproduce the CI build

Use Node.js 24 and npm to match the [GitHub Actions workflow](.github/workflows/ci.yml). Build in a separate working copy. A full build synchronizes static policy documents and updates asset versions and script policies in some HTML files.

```sh
git clone https://github.com/matin-lauds/GPAway.git
cd GPAway
npm ci
npm run build
node --check assets/core-bundle.js
```

The [build script](scripts/build.cjs) generates browser assets, server-side academic data, and the course sync extension. The [package scripts](package.json) run `npm test` automatically after successful asset generation. In an existing build, run `npm test` to repeat the regression tests. If a generated file is missing, run the full build first.

### Source and generated files

| Area | Source | Output or responsibility |
| --- | --- | --- |
| Pages and interaction | [Main app](index.html), [welcome page](welcome.html), [assets](assets/) | HTML, CSS, and JavaScript, with selected interfaces built using React and esbuild |
| Courses and calculations | [Catalog build](scripts/build-catalog.cjs), [academic logic](assets/core-app.js) | `assets/course-data.json` and `assets/core-bundle.js` |
| Academic analysis | [Data extraction](scripts/build-study.cjs), [calculation build](scripts/build-academics.cjs) | `api/_lib/study-public.json` and `api/_lib/dashboard.cjs` |
| Cloud accounts and components | [Account entry point](assets/cloud-account-entry.js), [React components](assets/glisse-ui.jsx) | `assets/cloud-account.js` and `assets/glisse-ui.js` |
| Browser extension | [Extension source](assets/plugin/), [packaging script](scripts/build-plugin.cjs) | `assets/GPAway-course-sync-plugin.zip` |
| Services and data | [Vercel Functions](api/), [routing](vercel.json), [Supabase migrations](supabase/migrations/) | Authentication, academic records, privacy requests, and AI services |
| Tests and utilities | [Scripts](scripts/) | Data preparation, build checks, and regression tests |

A static preview covers only part of the interface. Sign-in, cloud sync, email, privacy requests, and model calls require server configuration and the corresponding external services. Use an isolated test project and synthetic data. Keep production credentials, student records, and personal backups out of the repository.

[Deployment history](docs/deployments/README.md) documents the records retained during migration.

## Feedback and support

| Contact | Purpose |
| --- | --- |
| [support@gpaway.cn](mailto:support@gpaway.cn) | Product questions, course corrections, and account support |
| [privacy@gpaway.cn](mailto:privacy@gpaway.cn) | Personal data, privacy, and rights requests |
| [GitHub Issues](https://github.com/matin-lauds/GPAway/issues) | Publicly reproducible bugs and documentation feedback |

For a course correction, include the campus, course code, applicable year, and a public source link or PDF page number. For a bug report, identify the page, steps to reproduce, expected result, and observed behavior. Remove names, student IDs, email addresses, grades, and other personal information from public reports. Keep passwords, verification codes, authenticator secrets, and recovery codes private.

## Rights and acknowledgments

GPAway is maintained by students independently of Wenzhou-Kean University and Kean University. Names, academic plans, and related materials belong to their respective rights holders. Third-party components and fonts remain subject to their own licenses and terms of use.

Font licenses are included for [Fraunces](assets/fonts/fraunces-ofl.txt), [Noto Sans SC](assets/fonts/noto-sans-sc-ofl.txt), [Noto Serif](assets/fonts/noto-serif-ofl.txt), [Source Han Serif](assets/fonts/source-han-serif-ofl.txt), and [Tinos](assets/fonts/tinos-ofl.txt).
