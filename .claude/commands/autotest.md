---
description: Run the whole chain (sync, stale, readiness, precheck, generate, verify, heal, e2e, report) for the cases given (default: what changed), stopping at every human gate
argument-hint: "[case ids, e.g. 154917,154939]  (default: NEW or CHANGED cases and tests marked stale)"
---

Run the automation chain for `$ARGUMENTS` (if empty: cases that are NEW or CHANGED in `specs/<suite>/sync-report.md` and tests reported by `npm run stale`). **Nothing is committed, pushed, published or written to Azure by this command.** Follow `docs/PLAN.md` and `CLAUDE.md`; every rule there still applies.

## Phase 1: plan (read-only), then wait

1. Read `docs/PLAN.md`, `git status --short`, `specs/<suite>/sync-report.md` and the readiness files. Run only read-only commands: `npm run stale`, `npm run generate:precheck -- --ids <ids>`, `npm run verify -- --ids <ids> --dry-run`.
2. Print one table with a row per case: id, title, effective readiness, ELIGIBLE or not (with the reasons), whether a test exists, and what this run would do to it (generate, verify, heal, skip).
3. State what each stage would cost on QA: QA logins (`verify` = 3 runs per case, `e2e` = 2), whether any test creates data (it must register cleanup, see `templates/cleanup.md`), and that `@single-attempt` tests are never run.
4. Ask for one yes or no and **stop**. Do not run any agent, browser or QA command before it.

## Phase 2: run, one case at a time, after the yes

For each approved case, in this order, stopping at the first gate:

1. **Sync / stale (only if no ids were given):** `npm run sync -- --plan <plan> --suite <suite>` (Azure read-only), then `npm run stale`.
   - GATE: a CHANGED case needs a human to review its diff in `sync-report.md` before anything is regenerated. List the cases and stop for them; continue with the others.
2. **Readiness:** for NEW or CHANGED cases with no current verdict, ask the `readiness-reviewer` agent, then `npm run readiness:check -- --allow-unreviewed`.
   - GATE: only READY (an override wins) continues. NEEDS_CLARIFICATION, NOT_PLAYWRIGHT and BLOCKED are listed with their reasons and skipped.
3. **Generate:** `npm run generate:precheck -- --ids <id>`; if ELIGIBLE or ELIGIBLE_REGENERATE, ask the `test-generator` agent with the precheck output. Afterwards `npm run pageobjects:check`, `npm run typecheck`, `git status`.
   - GATE: if the agent wrote no test and has open questions, print them and stop for that case. Never answer them yourself.
   - GATE: if a check fails or anything outside the mapped `tests/`, `pages/` and `reports/generate/` changed, stop and tell the user.
4. **Verify:** `npm run verify -- --ids <id>` (3 separate runs on QA).
   - PASS: continue to the next case.
   - FAIL or FLAKY: continue to heal. If it failed at `[setup] authenticate`, follow the setup-login rule in `CLAUDE.md` (save the evidence first, tell the user) and do not change timeouts or retries.
5. **Heal (max 2 attempts per case):** `npm run heal:scope -- --id <id>`, ask the `test-healer` agent (give it the scope output and the attempt number), then `npm run heal:check -- --id <id> --before <printed dir> --after .`, `npm run pageobjects:check -- --mode heal ...`, `npm run typecheck`, and `npm run verify -- --ids <id>` again.
   - Only `LOCATOR_OR_WAIT` edits files. `APP_DIFFERS_FROM_CASE` leaves the test failing and writes `bugs/TC-<id>.md`.
   - GATE: stop after attempt 2, after any non-LOCATOR_OR_WAIT classification, or when `heal:check` blocks. Say which, and why.
6. After all cases: `npm run e2e` (rebuilds `reports/summary/index.html`), then `npm run report` if it did not run. If a created-data test ran, run `npm run cleanup` (dry run) and report any `AUTO-` leftovers; deleting them needs the user's approval of the printed list.

## Phase 3: report, then wait

Print: per case, the stage it reached and why it stopped; totals (automated, working, failing, cannot be automated); every gate that is waiting for a person (changed cases to review, open questions, failures to look at, bug drafts); QA logins used; files changed (`git status --short`). Point to `reports/summary/index.html`. Update `docs/PLAN.md` only if the user approves.

Never: weaken an assertion, change an expected result, add `test.skip`/`test.fixme`, answer a generator question, run a `@single-attempt` test, delete or publish QA data, write to Azure, print a secret, or commit.
