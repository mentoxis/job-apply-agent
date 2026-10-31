# Job queue

Drop job links here in any `.md` or `.txt` file (one URL per line is easiest). Any site works:
LinkedIn, Naukri, Indeed, Wellfound, company career pages, Greenhouse/Lever/Workday links, etc.

- In Claude Code, `/apply` with no arguments applies to every new link in this folder.
- The optional daily schedule (`node scripts/jobctl.mjs schedule install`) does the same automatically.

Links already applied to, skipped or attempted are never applied to twice. Your files here are git-ignored.
