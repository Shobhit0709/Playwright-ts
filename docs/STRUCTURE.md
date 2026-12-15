# Structure

How the pieces fit together. Rules for writing tests are in `CLAUDE.md`; the rules scripts enforce are in `config/policy.json`.
"Planned" means the folder and contract exist but no script writes it yet.

## Folder map

| Folder | What it holds |
|---|---|
| `specs/<suite>/` | Source cases from Azure as markdown (`TC-<id>.md`), `state.json`, `manifest.json`, `sync-report.md`, `readiness.json/md`, `history/`. |
| `pages/<folder>/` | Page objects. Folder per suite from `config/suite-map.json` (suite 154914 -> `pages/unified-plan/`). |
| `tests/<folder>/` | Generated tests, same suite folders. `tests/unit/` is unit tests (no browser). |
| `knowledge/` | `ros-ui-notes.md`: dated, sourced observations of the app (not requirements). Read by the generator; a contradiction with a case becomes a question. |
| `templates/` | Documented examples a generator copies: `page-object.template.ts`, `test.template.ts`. Type-checked, never run. |
| `config/` | `policy.json` (enforced rules), `suite-map.json` (suite -> folders), `pilot.json` (first cases and their hold status). |
| `reports/generate/`, `reports/verify/`, `reports/heal/` | One JSON report per case per step (`TC-<id>.json`). Committed, reviewable, never secret. |
| `bugs/` | Bug drafts when the app differs from a case. |
| `utils/` | Shared code: sync, readiness check, source links, suite map, `reports.ts` (report types and validators), `unique-name.ts`. |
| `scripts/` | Maintenance scripts and the two agent write guards (`scripts/hooks/readiness-guard.mjs`, `generator-guard.mjs`). |
| `.claude/agents/`, `.claude/commands/` | The `readiness-reviewer` and `test-generator` agents; commands (empty for now). |
| `docs/` | This file. |

Git-ignored: `.env`, `.auth/`, `test-results/`, `playwright-report/`, `.claude/logs/`.

## Steps

| # | Step | Reads | Writes | Status |
|---|---|---|---|---|
| 1 | Sync (`npm run sync`) | Azure DevOps (read-only), `.env` | `specs/<suite>/` specs, state, history, sync-report | done |
| 2 | Stale check (`npm run stale`) | `specs/*/state.json`, `// source:` comments | nothing (exit 1 if stale) | done |
| 3 | Readiness review (agent) | `specs/<suite>/TC-*.md`, `state.json` | `readiness.json`, `readiness.md` only | done |
| 4 | Readiness check (`npm run readiness:check`) | readiness files, specs, `state.json`, git baseline | nothing | done |
| 5 | Precheck (`npm run generate:precheck -- --ids ...`) | `readiness.json` (override wins), `state.json`, `config/pilot.json`, `config/suite-map.json`, `// source:` comments in `tests/` | nothing (prints ELIGIBLE, ELIGIBLE_REGENERATE or NOT ELIGIBLE with all reasons; exit 1 if any is not eligible) | done |
| 6 | Generate (`test-generator` agent, only for ELIGIBLE ids) | the case spec, readiness entry, `state.json` (rev, hash8), `suite-map.json`, `policy.json`, `templates/`, `knowledge/`, existing `pages/` | `tests/<area>/*.spec.ts`, `pages/<area>/*.ts`, `reports/generate/TC-<id>.json` (guarded by `generator-guard.mjs`) | agent ready, not run yet |
| 6b | Page-object check (`npm run pageobjects:check`) | every file under `pages/` and its version at HEAD | nothing (exit 1 if an existing class member was removed, renamed or changed) | done (additive mode; heal mode not implemented) |
| 7 | Verify | the test file, `state.json`, `policy.json`, `suite-map.json`, saved login session | `reports/verify/TC-<id>.json` (rule checks, typecheck, 3 separate runs); `npm run verify -- --ids <ids> [--dry-run]` | built (real runs pending approval) |
| 8 | Heal | `reports/verify/`, test, page object, `policy.json` | locator/wait/test-data fixes, `reports/heal/TC-<id>.json`, `bugs/` drafts | planned |

Precheck statuses: `ELIGIBLE` (no test yet), `ELIGIBLE_REGENERATE` (a test exists but its `// source:` hash8 differs from the case's current hash; regenerate only after a human reviewed the diff) and `NOT ELIGIBLE` (all reasons, including "already has an up-to-date test"). After every generation run: `npm run pageobjects:check`, `npm run typecheck`, `git status`. Page objects may be extended, never changed: the check uses the TypeScript compiler API (package `typescript-js`, TypeScript 5 under an alias, because the project's own `typescript` is 7.x and has no JS compiler API) and ignores comments and formatting; the constructor may gain statements but keeps the existing ones in order.

Reviews and generation run only through their agents (never a general-purpose agent), because the write guard applies only inside them. The generator never opens the app and never guesses: an unclear step or expected result, or a contradiction with `knowledge/ros-ui-notes.md`, means no test and an entry in `openQuestions`.

Rules between steps: only READY cases are generated (an override beats the agent's verdict, and a case "on hold" in `pilot.json` is skipped); a changed case is re-generated only after a human reviews the diff; heal never changes an assertion or expected result (if the app differs, the test stays failing and a bug draft is written); tests tagged `@single-attempt` are never run by verify.

## Report shapes

Types and validators are in `utils/reports.ts`; `tests/unit/reports.spec.ts` validates fabricated samples. Paths are relative to the project root. A report never contains credentials, tokens, cookies or headers (the validator rejects secret-looking keys and `Bearer` values).

**Generate** (`reports/generate/TC-<id>.json`): `step: "generate"`, `version: 1`, `caseId`, `suite`, `rev`, `hash8`, `readiness: "READY"`, `generatedAt`, `status` (`generated | skipped | failed`), `reason` (required unless generated), `files: { test|null, page|null }` (`test` is null when skipped), `testTitle` (`[TC-<id>] ...`, same id as `caseId`; null when no test was written), `policyFindings[]` (must be empty when generated), `notes[]`, `openQuestions[]` (must be empty when generated; with any question the agent writes no test and the status is `skipped`).

**Verify** (`reports/verify/TC-<id>.json`): `step: "verify"`, `version: 1`, `caseId`, `testFile`, `verifiedAt`, `requiredRuns` (3), `runs[]` (`run` 1..n, `status` `passed | failed | timedOut | skipped`, `durationMs`, and for a failed run `errorMessage` + `tracePath`, optional `screenshotPath`), `verdict` (`PASS` all passed, `FAIL` none passed, `FLAKY` mixed; checked against the runs), `policyFindings[]`. `verdict` can also be `NOT_RUN` (dry run, a rule or typecheck failure, or a `@single-attempt` case without `--include-single-attempt`): `runs` is empty and `notRunReason` is required. Optional: `mode` (`dry-run | full`), `typecheck` (`passed | failed | not-run`). `--dry-run` prints the report and writes nothing.

**Heal** (`reports/heal/TC-<id>.json`): `step: "heal"`, `version: 1`, `caseId`, `testFile`, `healedAt`, `basedOnVerify` (path), `changes[]` (`file`, `kind` `locator | wait | test-data`, `before`, `after`, `reason`), `assertionsChanged` (must be `false`), `outcome` (`fixed | still-failing | bug-draft`), `bugDraft` (a path under `bugs/`, only and always for `bug-draft`), `reverify` (path of the verify report written after the heal; required for `fixed`).

`policyFindings[]` items: `{ rule, file, line, text }`, where `rule` is an id from `config/policy.json` (`hard-wait`, `xpath`, `test-skip`, ...).
