# Structure

How the pieces fit together. Rules for writing tests are in `CLAUDE.md`; the rules scripts enforce are in `config/policy.json`.
"Planned" means the folder and contract exist but no script writes it yet.

## Folder map

| Folder | What it holds |
|---|---|
| `specs/<suite>/` | Source cases from Azure as markdown (`TC-<id>.md`), `state.json`, `manifest.json`, `sync-report.md`, `readiness.json/md`, `history/`. |
| `pages/<folder>/` | Page objects. Folder per suite from `config/suite-map.json` (suite 154914 -> `pages/unified-plan/`). |
| `tests/<folder>/` | Generated tests, same suite folders. `tests/unit/` is unit tests (no browser). |
| `templates/` | Documented examples a generator copies: `page-object.template.ts`, `test.template.ts`. Type-checked, never run. |
| `config/` | `policy.json` (enforced rules), `suite-map.json` (suite -> folders), `pilot.json` (first cases and their hold status). |
| `reports/generate/`, `reports/verify/`, `reports/heal/` | One JSON report per case per step (`TC-<id>.json`). Committed, reviewable, never secret. |
| `bugs/` | Bug drafts when the app differs from a case. |
| `utils/` | Shared code: sync, readiness check, source links, suite map, `reports.ts` (report types and validators), `unique-name.ts`. |
| `scripts/` | Maintenance scripts and the readiness write guard (`scripts/hooks/`). |
| `.claude/agents/`, `.claude/commands/` | The readiness-reviewer agent; commands (empty for now). |
| `docs/` | This file. |

Git-ignored: `.env`, `.auth/`, `test-results/`, `playwright-report/`, `.claude/logs/`.

## Steps

| # | Step | Reads | Writes | Status |
|---|---|---|---|---|
| 1 | Sync (`npm run sync`) | Azure DevOps (read-only), `.env` | `specs/<suite>/` specs, state, history, sync-report | done |
| 2 | Stale check (`npm run stale`) | `specs/*/state.json`, `// source:` comments | nothing (exit 1 if stale) | done |
| 3 | Readiness review (agent) | `specs/<suite>/TC-*.md`, `state.json` | `readiness.json`, `readiness.md` only | done |
| 4 | Readiness check (`npm run readiness:check`) | readiness files, specs, `state.json`, git baseline | nothing | done |
| 5 | Pick | `readiness.json` (override wins), `config/pilot.json` | nothing | manual |
| 6 | Generate | the case spec, readiness entry, `suite-map.json`, `policy.json`, `templates/`, `state.json` (rev, hash8) | page object, test file, `reports/generate/TC-<id>.json` | planned |
| 7 | Verify | the test file, `policy.json`, saved login session | `reports/verify/TC-<id>.json` (3 separate runs) | planned |
| 8 | Heal | `reports/verify/`, test, page object, `policy.json` | locator/wait/test-data fixes, `reports/heal/TC-<id>.json`, `bugs/` drafts | planned |

Rules between steps: only READY cases are generated (an override beats the agent's verdict, and a case "on hold" in `pilot.json` is skipped); a changed case is re-generated only after a human reviews the diff; heal never changes an assertion or expected result (if the app differs, the test stays failing and a bug draft is written); tests tagged `@single-attempt` are never run by verify.

## Report shapes

Types and validators are in `utils/reports.ts`; `tests/unit/reports.spec.ts` validates fabricated samples. Paths are relative to the project root. A report never contains credentials, tokens, cookies or headers (the validator rejects secret-looking keys and `Bearer` values).

**Generate** (`reports/generate/TC-<id>.json`): `step: "generate"`, `version: 1`, `caseId`, `suite`, `rev`, `hash8`, `readiness: "READY"`, `generatedAt`, `status` (`generated | skipped | failed`), `reason` (required unless generated), `files: { test, page|null }`, `testTitle` (`[TC-<id>] ...`, same id as `caseId`), `policyFindings[]` (must be empty when generated), `notes[]`.

**Verify** (`reports/verify/TC-<id>.json`): `step: "verify"`, `version: 1`, `caseId`, `testFile`, `verifiedAt`, `requiredRuns` (3), `runs[]` (`run` 1..n, `status` `passed | failed | timedOut | skipped`, `durationMs`, and for a failed run `errorMessage` + `tracePath`, optional `screenshotPath`), `verdict` (`PASS` all passed, `FAIL` none passed, `FLAKY` mixed; checked against the runs), `policyFindings[]`.

**Heal** (`reports/heal/TC-<id>.json`): `step: "heal"`, `version: 1`, `caseId`, `testFile`, `healedAt`, `basedOnVerify` (path), `changes[]` (`file`, `kind` `locator | wait | test-data`, `before`, `after`, `reason`), `assertionsChanged` (must be `false`), `outcome` (`fixed | still-failing | bug-draft`), `bugDraft` (a path under `bugs/`, only and always for `bug-draft`), `reverify` (path of the verify report written after the heal; required for `fixed`).

`policyFindings[]` items: `{ rule, file, line, text }`, where `rule` is an id from `config/policy.json` (`hard-wait`, `xpath`, `test-skip`, ...).
