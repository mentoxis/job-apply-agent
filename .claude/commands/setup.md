---
description: First-run interview — collect resume(s) and every fact job applications need
argument-hint: "[optional: field to change, e.g. compensation]"
---

Onboard the candidate so future applications need as few questions as possible. Be warm and plain-spoken; many users are not technical. Arguments: `$ARGUMENTS` (if present, only review/change those topics).

## 1. Check the machine

Run `node scripts/jobctl.mjs doctor`. If any check fails, explain exactly what to install (Node.js 18+, Google Chrome) and stop until fixed.

## 2. Resume(s)

Run `node scripts/jobctl.mjs resumes`. If none are registered, ask for the resume PDF path (tip: drag the file into the terminal window). Ask whether they keep different resumes for different job types (e.g. frontend vs backend, manager vs IC). For each PDF:
`node scripts/jobctl.mjs add-resume "<path>" --label "<short name>" --focus "<what jobs it targets>"`
Only PDFs. If they only have Word/Google Docs, ask them to export a PDF first.

Read every registered resume PDF fully (the Read tool reads PDFs).

## 3. Pre-fill from the resume, then confirm

Run `node scripts/jobctl.mjs missing`. For each missing fact you can read directly from the resume (name, email, phone, LinkedIn, portfolio, city, current title/employer, all employers, education, total years, skill years where dates make it clear), propose the value. Show the proposals as one compact list and ask the candidate to confirm or correct them. Save ONLY confirmed values. Never guess facts the resume does not state.

## 4. Ask for the rest

Ask for everything still missing, grouped into a few short rounds (use the AskUserQuestion tool for choices; plain questions for free text). Explain briefly why each group is needed. Groups:

1. **Contact & links** — email/phone to use on applications, LinkedIn, GitHub/portfolio, and whether to share the portfolio link always or only when required.
2. **Location** — country (ISO code), city, region, postal code, street address (they may say "decline"; then forms needing it get handed to them).
3. **Work rights** — citizenship(s); for EVERY country or region they want jobs in: legally allowed to work there today? need visa sponsorship now or later? Store as `workAuthorization.<ISO or region>` = `{"authorized": true|false, "needsSponsorship": true|false, "notes": "..."}`.
4. **Experience & education** — total years, years per key skill, every past employer (for "have you worked here before?"), highest degree/field/institution/year.
5. **Availability & pay** — notice period / earliest start; per country/currency: current pay, expected pay, minimum acceptable, may current pay be disclosed? Store as `compensation.<ISO>` = `{"currency": "INR", "current": 0, "expected": 0, "minimum": 0, "disclosure": "ok|decline", "notes": "fixed vs total etc."}`. Ask whether the numbers are base salary or total compensation; never assume.
6. **What jobs to apply for** — target roles, seniority, locations/remote, work modes, relocation, employers to never apply to (current employer, companies already interviewing), company types to avoid.
7. **How the agent behaves** — submit mode (`review` = stop before Submit and ask; `auto` = submit after verifying every answer), may it use "Sign in with Google", may it say Yes to willingness requirements (relocation/travel/on-site/time-zone), may it create tailored resume copies, demographic opt-in (default: always decline).

Save each confirmed answer immediately with `node scripts/jobctl.mjs set <path> '<JSON>'` (paths are listed by `missing`). Use JSON for numbers, booleans, arrays and objects; quote safely for the shell.

## 5. Common screening questions

Ask these once and store with `node scripts/jobctl.mjs remember "<question>" '<JSON>' global` (or `country:<ISO>` when country specific): Are you willing to undergo a background check? Do you have any non-compete or other employment restrictions? Do you have relatives working at companies you apply to (answer generally)? How did you hear about us (default answer for job boards)? Preferred pronouns (optional, may decline). Anything else they want every application to say (e.g. "open to contract roles").

## 6. Optional automation

- Offer `/connect-portals` so they log in to job sites once (LinkedIn, Naukri, Indeed, etc.).
- Ask if they want a daily run. If yes: ask the time and which job sites to search every day (any site they name), save `node scripts/jobctl.mjs set preferences.dailyDiscovery '{"platforms":["linkedin","naukri"],"maxApplicationsPerSite":10}'`, then run `node scripts/jobctl.mjs schedule install --time HH:MM`. Explain the computer must be on and logged in at that time, and the agent browser must not be open in another Claude session then.

## 7. Finish

Run `node scripts/jobctl.mjs missing`; repeat questions until `"complete": true`. Then summarize what is saved (no need to print every value), remind them that all data stays on this computer in `data/`, and how to start: `/apply <job link>` or `/find-jobs linkedin`.
