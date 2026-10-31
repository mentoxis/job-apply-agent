---
description: Open job sites in the agent's browser so the candidate can log in once
argument-hint: "[sites, e.g. linkedin naukri indeed]"
---

The agent uses its own Chrome window (profile in `data/browser-profile/`), separate from the candidate's normal Chrome, so it must be logged in to job sites once.

1. Sites: `$ARGUMENTS`, else ask which job sites they use (suggest LinkedIn, Naukri, Indeed, Wellfound, Glassdoor, plus any company portals like Workday accounts).
2. For each site, open its login page with `browser_navigate` and tell the candidate: "Log in in the Chrome window that just opened, then tell me when you're done." Never type passwords or codes yourself and never ask the candidate to tell you their password.
3. After they confirm, take a `browser_snapshot` to verify the logged-in state (profile name/avatar visible). Report which sites are connected.
4. For job boards with a profile (Naukri, Indeed, LinkedIn), suggest the candidate keeps the resume and contact info there up to date, because quick-apply buttons use the site profile.

Logins stay only on this computer. Closing Claude does not log them out.
