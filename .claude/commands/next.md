---
description: Read docs/PLAN.md, state the current phase and what is proven, propose the next step as a plan, and wait for approval
---

Work out where the project is and propose the next step. **Change nothing until the user approves the plan.**

1. Read `docs/PLAN.md` completely, then `git status --short` and `git log --oneline -5` to see whether the plan's statuses still match the repository (uncommitted work, newer commits). If they disagree, say so.
2. Report, briefly:
   - **Current phase**: the phase in progress or next in the phase table, and its status.
   - **Proven**: what has actually been shown to work (committed, unit-tested, run for real) and how.
   - **Not proven**: what has not been run against the real app or Azure, or not reviewed, copied from the table's "Not yet proven" column and the open items.
3. Propose the next step as a **plan**: what you would build or run, the files you would touch, the commands, which checks you would run (`npm run typecheck`, `npm test`, and the phase's own checks), what you would report, and the review gate at the end. One phase at a time; nothing beyond the next step.
4. Flag every action that touches QA, changes data, writes to Azure, runs a `@single-attempt` test or commits, and say that each needs the user's approval first.
5. Stop and wait. Do not edit files, run tests, run a browser, run an agent, or commit before the user says yes. Reading files and running read-only commands (`git status`, `git log`) is fine.

Follow the working rules in `docs/PLAN.md` and `CLAUDE.md`. At the end of an approved phase, update the status table in `docs/PLAN.md`.
