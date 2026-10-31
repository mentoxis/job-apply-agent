---
description: Apply to jobs on any site — job boards, LinkedIn, company career pages, ATS links
argument-hint: "[--unattended] [--review|--auto] <job URL or JD file> ..."
---

Apply to the jobs in `$ARGUMENTS` for the candidate, following CLAUDE.md rules exactly.

## 0. Inputs and mode

- `--unattended`: nobody is watching (scheduled run). Never ask questions; anything needing the candidate becomes a `blocked` record with the exact question/blocker, then move on.
- `--review` / `--auto` override `preferences.submitMode` for this run. `review`: fill everything, then (interactive) show a summary and ask "Submit?"; (unattended) record `prepared` and stop before Submit. `auto`: submit once every answer is verified.
- Remaining arguments are job URLs or local JD files. A JD file without an application URL can only be assessed, not submitted. No URLs → run `node scripts/jobctl.mjs queue` and use its `pending` list.

First run `node scripts/jobctl.mjs missing`; if incomplete, stop and ask the candidate to run `/setup` (unattended: exit with a one-line message). Then read `node scripts/jobctl.mjs profile` once and the registered resume PDFs once; reuse them for all jobs in this run. Process jobs one at a time.

## 1. Duplicate check

`node scripts/jobctl.mjs check "<url>"`. `applied: true` → never apply again; report and skip. `seenBefore` with an earlier `blocked`/`prepared`/`skipped` record → interactive: continue (fix the old blocker; the candidate asked again); unattended: skip. Also look at the site's own "Applied"/"My applications" list when you are logged in to it; anything listed there counts as applied.

## 2. Read the job

Open the URL with the Playwright browser (`browser_navigate`), take a `browser_snapshot`. Prefer the snapshot over screenshots. Extract: employer (the real hiring company — for recruiters/aggregators find the end employer), title, location/country, remote policy, requisition/job ID, must-have and nice-to-have requirements, published pay, and whether the job is closed. Closed/expired → record `closed`.
Re-run `check "<url>" --employer "<employer>" --req "<id>"` once known.

## 3. Gates (record `skipped` with the failed gate as evidence)

- Employer in `preferences.excludeEmployers` (match name variants) or a company type in `preferences.companyFilter` (verify from the company's own site when unclear).
- Role/seniority clearly outside `preferences.targetRoles` / `preferences.seniority`, or mandatory requirements the resume plainly does not meet.
- Location outside `preferences.locations` and not acceptable under `preferences.workModes` / `preferences.relocation`.
- Job country not covered by `workAuthorization` → interactive: ask and save (`set workAuthorization.<ISO> ...`); unattended: `blocked`.
- Published pay range entirely below `compensation.<ISO>.minimum` for that country/currency. Undisclosed pay is fine.

## 4. Pick the resume

Map each must-have requirement to evidence in each registered resume. Choose the resume that best covers the core responsibilities at the right seniority (not the newest, not keyword counts). If `preferences.allowResumeTailoring` is true AND the best resume has the needed truthful evidence but buries it, delegate to the `resume-tailor` subagent with: JD text, job URL, chosen resume path, requirement→evidence map, employer and role. Use its PDF only if it reports all checks passed. Missing qualifications cannot be fixed by tailoring — report them. Reuse an existing tailored resume for the same job.

## 5. Get to the application form (any site)

- **LinkedIn**: "Easy Apply" opens a multi-step modal; "Apply" goes to the employer site — follow it.
- **Job boards with one-click/quick apply** (Naukri, Indeed, Instahyre, Wellfound, Glassdoor, Foundit, etc.): the button may submit immediately using the site profile. Before clicking, verify the site profile's resume/contact facts match the candidate's. That click IS a submission — only in auto mode or after the candidate approves. Some (e.g. Naukri) then ask recruiter questions in a chat panel; answer them like form fields.
- **Company career pages / ATS** (Greenhouse, Lever, Ashby, Workday, SmartRecruiters, iCIMS, Taleo, SuccessFactors, Teamtailor, Workable, BambooHR, custom forms): find the Apply button and work through every step.
- **Sign-in walls**: use an existing logged-in session first. If `preferences.allowGoogleSignIn` is true and "Sign in with Google" is offered, use it with the account matching the candidate's email (only basic profile consent). Account creation needing a password, OTP, email verification, or CAPTCHA → interactive: ask the candidate to complete it in the open browser window and tell you when done; unattended: record `blocked`.
- New tabs/popups: use `browser_tabs` to switch; close only tabs you opened.

## 6. Fill the form

For every step: `browser_snapshot`, list the fields (label, type, required, options), decide answers, then fill (`browser_fill_form` for plain fields, `browser_select_option`, `browser_click` for radios/checkboxes/custom dropdowns — open them and click the option so the site's state updates), re-snapshot, and fix validation errors.

Answer sources in order — match meaning, not just wording, and watch inverted questions ("Do you NOT require sponsorship?"):
1. `node scripts/jobctl.mjs lookup "<exact question>" "job:<url>" "employer:<domain>" "country:<ISO>"` (falls back to global), and the saved answers list for equivalent wording.
2. Profile facts: identity, location, `workAuthorization.<job country>`, `compensation.<job country>` (never put total pay into a base-salary field unless saved as base), experience/skill years (never use total years for a specific skill), education, notice period.
3. Facts written in the chosen resume.
4. Drafted prose (cover letter, "why this company", summary) built only from 1–3 plus the JD; keep it short and specific.
5. Policies: portfolio/GitHub link only when `preferences.linksPolicy` = always or the field is required; willingness questions = Yes only if `preferences.affirmWillingness` and only for willingness (never to claim a skill/licence/right they lack); demographics per CLAUDE.md rule 8; privacy-processing consent needed to apply = accept; marketing/talent-pool opt-ins = leave unchecked.

Unknown required answers: interactive → ask ALL unknowns for this form in one batch, then save each with `remember` at the right scope (global if it would apply everywhere, `country:` for legal/pay, `employer:` for company-specific, `job:` for one-off); unattended → record `blocked` listing the exact questions, and move on.
Optional fields with no confirmed answer: leave blank.

Resume upload: click the upload button/file input first (`browser_click`) so a file chooser opens, then `browser_file_upload` with the absolute PDF path from `resumes` (files must be inside this folder, which `data/resumes/` is). Confirm the filename appears on the page. If the site parses the resume into fields, check the parsed values against the profile and correct them.

## 7. Submit

Before submitting, verify: right resume attached, every required field filled with a confirmed answer, no validation errors, contact details match.
- review mode (interactive): show a short summary (role, company, resume, notable answers) and ask "Submit?". Unattended review: record `prepared` with remaining blockers.
- auto mode or approved: click Submit ONCE. Wait for the result.
- Evidence = confirmation text/page/reference number, or the job showing in the site's Applied list. Save a screenshot with `browser_take_screenshot` (filename `data/evidence/<employer>-<date>.png`).
- No clear confirmation → `submission_unknown`; never click Submit again. Check the site's Applied list / candidate's email before any retry, and only with the candidate's say-so.

## 8. Record every outcome

`node scripts/jobctl.mjs record '{"url":"...","employer":"...","role":"...","requisitionId":"...","resume":"<absolute pdf path>","status":"submitted|prepared|blocked|skipped|closed|submission_unknown","evidence":"<observed confirmation text or exact blocker>","site":"<linkedin|naukri|company ATS name|...>"}'`

Record immediately after each job. If the candidate says they finished an application themselves, record `user_completed` with `"evidence":"candidate confirmed"`.

## 9. Report

End with a compact table: company, role, resume used, status, and anything waiting on the candidate. Close tabs you opened.
