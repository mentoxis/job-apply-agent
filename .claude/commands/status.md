---
description: Show application history and anything waiting on the candidate
---

Run `node scripts/jobctl.mjs history` and `node scripts/jobctl.mjs queue`. Use only the latest record per job URL. Show:

1. Counts by status (submitted, prepared, blocked, skipped, closed, submission_unknown, user_completed).
2. A table of the last 15 jobs: date, company, role, status.
3. **Needs you**: every latest `blocked`, `prepared` and `submission_unknown` entry with the exact blocker and the next step (e.g. "answer these 2 questions, then `/apply <url>`", "finish the CAPTCHA and tell me", "check your email for a confirmation from X").
4. New links waiting in `job/`.

If `data/scheduler.log` exists, mention the last scheduled run time and any error lines from it.
