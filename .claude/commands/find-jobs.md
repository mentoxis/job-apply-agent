---
description: Search any job site the candidate names and apply to the best matches
argument-hint: "[--unattended] [--limit N] <site or careers-page URL> [what to look for]"
---

Arguments: `$ARGUMENTS`. The first non-flag word is the site: a job board name (linkedin, naukri, indeed, wellfound, glassdoor, foundit, instahyre, monster, seek, stepstone, ...), a company careers-page URL, or `google` (Google Jobs search). Extra words refine the search (e.g. "remote react"). Search ONLY the named site — naming a site is the candidate's authorization for this run. `--limit N` = max applications this run (default `preferences.dailyDiscovery.maxApplicationsPerSite`, else 10). `--unattended` = no questions (scheduled run).

1. `node scripts/jobctl.mjs missing` must be complete (else ask for `/setup`). Read `node scripts/jobctl.mjs profile` and `history`.
2. Open the site in the Playwright browser. If it needs login and the session is missing: interactive → ask the candidate to log in in the open window (or run `/connect-portals`); unattended → record one `blocked` entry for the site (`url` = the site's jobs page, `employer` = site name, `role` = "job search") and stop.
3. If logged in, open the site's own "Applied jobs"/"My applications" list first and note those jobs: they are duplicates even if the local history does not have them.
4. Search using `preferences.targetRoles`, `preferences.seniority`, `preferences.locations`, `preferences.workModes` plus the extra words. Use the site's filters (date posted: recent first, location, remote, experience level). Prefer jobs posted in the last 2 weeks.
5. Build a shortlist from the result list: skip anything already applied (site list or `node scripts/jobctl.mjs check <url>`), excluded employers, wrong role/seniority/location, and pay below minimum. Open each candidate job's own URL in the same tab rather than clicking into new tabs where possible.
6. For each shortlisted job, best match first, follow `.claude/commands/apply.md` steps 1–9 exactly (same gates, resume choice, form filling, submit mode, evidence and recording). Stop at the limit.
7. Report: how many jobs reviewed, applied, skipped (with main reasons), blocked (with what the candidate needs to do).
