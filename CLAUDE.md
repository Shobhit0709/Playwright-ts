# ROS Playwright Tests

Playwright + TypeScript end-to-end tests for ROS (Restaurant Operating System).

## Project layout

- `pages/` - page objects, one class per page or major component.
- `utils/` - shared helpers (auth, test data, API clients).
- `specs/` - test case specs (source test cases before they become tests).
- `bugs/` - bug drafts written when the app does not match a test case.
- `scripts/` - one-off and maintenance scripts.
- `config/` - environment and tool configuration.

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
