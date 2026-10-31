# Job Apply Agent

An AI assistant that applies to jobs for you — on LinkedIn, Naukri, Indeed, Wellfound, company career pages, Workday/Greenhouse/Lever links, or any other site. It runs on your own computer inside [Claude Code](https://docs.anthropic.com/en/docs/claude-code/overview), uses your resume, and asks for every fact it needs **once**, up front. After that it fills forms, uploads the right resume, answers screening questions from what you told it, and keeps a record of every application.

Nothing about you is in this repository. Everything you enter stays on your computer in the `data/` folder, which git never uploads.

## What you need

- A Mac, Windows or Linux computer
- [Node.js](https://nodejs.org) 18 or newer (LTS)
- [Google Chrome](https://www.google.com/chrome)
- A Claude account that can use Claude Code (Pro/Max subscription, or an Anthropic API key)
- Your resume as a PDF

## Install

```sh
git clone <this repo URL> job-apply-agent
cd job-apply-agent
./install.sh            # Windows: powershell -ExecutionPolicy Bypass -File .\install.ps1
```

The installer checks Node.js/Chrome, installs Claude Code if missing, then starts the setup interview. When Claude Code asks whether to **trust this folder** and to **enable the `playwright` MCP server**, answer **Yes** (the agent's browser runs through it). If Claude Code asks you to log in, do so.

## First run: the setup interview (`/setup`)

The agent asks for your resume PDF(s) — drag the file into the terminal — reads them, proposes what it found, and asks you to confirm. Then it asks, in a few short rounds, for what job forms need:

- contact details and links, home location
- work authorization and visa sponsorship for **each country** you want to work in
- experience (total and per skill), past employers, education
- notice period, current/expected/minimum pay per country
- what jobs you want (roles, seniority, locations, remote/hybrid/onsite), companies to avoid
- how it should behave: **review** (stops before Submit and asks you) or **auto** (submits after checking every answer), whether it may use "Sign in with Google", tailor resume copies, answer voluntary demographic questions (default: always "decline")

Run `/setup` again any time to change answers, e.g. `/setup compensation`.

## Everyday use

Open a terminal in this folder and run `claude`, then:

| Command | What it does |
|---|---|
| `/apply <job link> [more links]` | Apply to specific jobs on any site |
| `/apply` | Apply to every new link you saved in the `job/` folder |
| `/find-jobs linkedin` | Search a site you name and apply to the best matches (`/find-jobs naukri remote react`, `/find-jobs https://careers.example.com`, `--limit 5`) |
| `/connect-portals linkedin naukri` | Log in to job sites once in the agent's browser |
| `/status` | What was applied, skipped, and what is waiting on you |

`--review` or `--auto` after `/apply` overrides your submit mode for that run.

When a form asks something new, the agent asks you once and remembers the answer for similar questions later — globally, per country, per company, or for one job.

## Daily automatic runs (optional)

During `/setup` you can turn on a daily run, or later:

```sh
node scripts/jobctl.mjs schedule install --time 10:00   # status | remove
node scripts/daily.mjs --dry-run                         # preview what would run
```

Each day it applies to new links in `job/` and searches the sites you chose during setup. It never asks questions while unattended: anything that needs you (CAPTCHA, password, a new question) is saved as **blocked** and shown in `/status`. Your computer must be on and logged in at that time, and the agent's browser must not be open in another Claude Code window. Log output: `data/scheduler.log`.

## What it will never do

- Invent experience, skills, degrees, salary, work rights, or any other fact
- Type passwords, OTP codes, or solve CAPTCHAs — it hands the browser window to you
- Store passwords, ID/passport/tax numbers, or bank details
- Pay fees, take assessments for you, or opt you into marketing
- Apply twice to the same job (it recognizes the same job across different links)
- Claim an application was submitted without seeing a confirmation

## Your data

| File | Contents |
|---|---|
| `data/profile.json` | Your confirmed facts and preferences |
| `data/answers.json` | Remembered answers to form questions |
| `data/applications.jsonl` | Every application outcome (append-only) |
| `data/resumes/` | Your resumes and tailored copies |
| `data/evidence/` | Confirmation screenshots |
| `data/browser-profile/` | The agent browser's logins |

Files are readable only by your user account but are **not encrypted**. To erase everything: delete the `data/` folder (and run `node scripts/jobctl.mjs schedule remove` if you set up a schedule).

Inspect or fix what it remembers:

```sh
node scripts/jobctl.mjs profile
node scripts/jobctl.mjs history
node scripts/jobctl.mjs set availability.noticePeriod '"Immediate"'
node scripts/jobctl.mjs remember "Are you willing to relocate?" '"Yes"' global
node scripts/jobctl.mjs help
```

## Update

```sh
git pull
```

Your `data/` folder is untouched by updates.

## For developers

- `CLAUDE.md` — rules loaded in every session; `.claude/commands/` — the slash commands; `.claude/agents/resume-tailor.md` — tailoring subagent (Opus).
- `scripts/jobctl.mjs` — zero-dependency CLI for profile, scoped answer memory, duplicate detection, outcome ledger, scheduling.
- `scripts/daily.mjs` — unattended runner; marks each job dispatched before starting, so a crash never causes a double submission.
- `scripts/render-pdf.mjs` — renders tailored HTML resumes to PDF with local Chrome.
- Browser: [Playwright MCP](https://github.com/microsoft/playwright-mcp) (pinned in `.mcp.json`), headed Chrome with a persistent profile in `data/browser-profile`.
- Tests: `npm test`.
