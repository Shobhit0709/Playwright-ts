# cleanup: removing the data a test creates

You cannot read `utils/`, so this is everything you need. Rule: **a test that creates data on QA must register it for cleanup.** verify rejects a spec that calls `uniqueName(` or a `.create<Name>(` method without `cleanup.register(` (finding `cleanup-missing`), and one that registers without importing `test` from `utils/fixtures` (`cleanup-fixture-missing`).

- Import `test` and `expect` from the cleanup fixture, not from `@playwright/test`: `import { test, expect } from '../../utils/fixtures';` (a spec in `tests/<area>/`).
- Take `cleanup` from the test arguments: `async ({ page, cleanup }) => { ... }`.
- Call `cleanup.register(kind, name)` the moment the test creates something, before the step that could fail. After the test, pass or fail, the fixture deletes everything registered. A cleanup that fails fails the test and names what is left on QA.
- `kind` today: `'workflow'` (a never-published Draft workflow; `name` is the `uniqueName()` name). Any other kind throws "no handler": record it under `openQuestions` instead of inventing one.
- `name` must be an `AUTO-` name from `uniqueName()`; anything else throws.
- Only Drafts can be removed. If the case needs the test to Publish or Activate what it creates, write no test and put "created data cannot be cleaned up (needs a decision)" in `openQuestions`.
- A rule or step created inside a workflow is deleted with the workflow; register only the workflow.
