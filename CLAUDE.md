# ROS Playwright Tests

Playwright + TypeScript end-to-end tests for ROS (Restaurant Operating System).

## Project layout

- `pages/` - page objects, one class per page or major component.
- `utils/` - shared helpers (auth, test data, API clients).
- `specs/` - test case specs (source test cases before they become tests).
- `bugs/` - bug drafts written when the app does not match a test case.
- `scripts/` - one-off and maintenance scripts.
- `config/` - environment and tool configuration.

## Commands

- `npm test` - unit tests only (`tests/unit`, no browser).
- `npm run e2e` - browser tests (setup + chromium). Excludes tests tagged `@single-attempt`.
- `npm run e2e:single-attempt` - runs `@single-attempt` tests only, once, with no retries. Run it only when the user explicitly asks.
- `npm run typecheck` - `tsc --noEmit` over the whole project.
- `npm run sync -- --plan 128792 --suite 154914 [--ids 154916-154920] [--dry-run]` - sync Azure DevOps test cases into markdown specs and report what changed (see below). `npm run fetch` is an alias.
- `npm run stale` - list tests whose source case changed or was removed. Reports only; exit code 1 if anything is stale or removed.

### @single-attempt tests

Tests that would harm the environment if repeated (e.g. LOCAL-02, a wrong-password login that counts toward account lockout) are tagged `@single-attempt`. They are excluded from `npm test`, `npm run e2e` and any bare `npx playwright test`: their project exists only when `RUN_SINGLE_ATTEMPT=1`, which `npm run e2e:single-attempt` sets. Never run them with `--repeat-each` or retries, and never run them unless the user asks.

### If the setup login fails

Setup and chromium keep a trace and screenshot on failure. If `[setup] authenticate` fails again, before rerunning anything (a rerun clears `test-results/`): save the error message, the trace path and the screenshot path (copy the `test-results/` folder somewhere safe), and tell the user. Do not change timeouts or add retries without the user's approval.

### Syncing test cases from Azure DevOps

Read-only; needs `AZURE_DEVOPS_ORG`, `AZURE_DEVOPS_PROJECT`, `AZURE_DEVOPS_PAT` in `.env`.

- Without `--ids` the whole suite is synced. With `--ids` (range or comma list) only those cases are compared, and nothing is reported as removed.
- `--dry-run` prints the report and writes nothing. `--out <dir>` uses another directory instead of `specs/<suite>/`.
- Each case is compared with `specs/<suite>/state.json` by a content hash of the normalised title, priority, description sections (prerequisites, test data, others) and steps. State, assignee, tags and other metadata are not hashed.
  - NEW: in suite, not in state. CHANGED: hash differs. REMOVED: no longer in the suite. UNCHANGED: hash equal; listed as metadata-only if only the rev moved.
- Spec files are written only for NEW and CHANGED cases. The previous version of a changed spec is kept as `specs/<suite>/history/TC-<id>.<oldRev>.md`. Removed cases are reported, never deleted (spec and tests stay).
- `specs/<suite>/sync-report.md` lists counts, then each NEW / CHANGED (with before/after tables) / REMOVED case, and a "Needs manual check: shared steps" section: changes inside a shared step (compref) are not detected, so check those cases in Azure.
- Specs, `state.json`, `manifest.json`, history and the report are committed (reviewable text, no secrets). Review WARNING lines in a spec before automating it.

### Linking tests to their source case

- Every test generated from an Azure case carries a comment above the test (or at the top of the file when all its tests share one case): `// source: TC-<id> rev <rev> hash <hash8>`, where `hash8` is the first 8 characters of that case's `contentHash` in `state.json`.
- `npm run stale` lists tests whose hash no longer matches (STALE), whose case was REMOVED, or whose case is not in any state file (UNKNOWN). It never edits a test.
- **A changed case is re-generated through the generator after human review of the diff in `sync-report.md`; the healer never changes expected results.**

## Writing tests

- Locator order of preference: `getByTestId`, then `getByRole`, then `getByLabel`, then `getByText`.
- No XPath. No hard waits (`waitForTimeout`, `setTimeout`, sleeps).
- Use web-first assertions (`await expect(locator).toBeVisible()`, `toHaveText`, etc.), not manual checks on values read from the page.
- Tests must be independent: no reliance on run order or state left by another test. Each test sets up its own data.
- Put page interactions in page objects in `pages/`; keep specs focused on steps and assertions. Shared code goes in `utils/`.

## Test titles

- Every test title starts with its case ID: `"[TC-12345] title"`.
- Until Azure DevOps test case IDs exist, use local IDs: `"[LOCAL-01] title"`, `"[LOCAL-02] title"`, and so on. Replace them with the Azure ID once the case is created.

## Healing rules

When fixing a failing test:

- You MAY fix locators, waits, and test data setup.
- You MUST NOT remove or weaken an assertion, change an expected result, or add `test.skip` / `test.fixme`.
- If the app behaves differently from the test case, leave the test failing and write a bug draft in `bugs/` describing expected vs. actual behavior, steps to reproduce, and the test case ID.

## Secrets

- Credentials and tokens come from `.env` (see `.env.example`). Never hard-code them.
- Never print secrets to the console, logs, reports, or bug drafts, and never commit them. `.env` is git-ignored.
