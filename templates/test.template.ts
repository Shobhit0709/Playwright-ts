/**
 * TEMPLATE (documented example, not a real test). A generator copies this to
 * tests/<suite folder from config/suite-map.json>/<area>.spec.ts. It is type-checked with the project but its
 * name does not end in .spec.ts, so Playwright never runs it.
 *
 * Rules shown here (enforced by config/policy.json):
 *  - Title: "[TC-<id>] <title>" (the case title from Azure, shortened only if it starts with "Verify").
 *  - Directly above the test (or at the top of the file when all its tests share one case):
 *      // source: TC-<id> rev <rev> hash <hash8>
 *    rev and hash8 come from specs/<suite>/state.json (hash8 = first 8 characters of contentHash).
 *  - Steps follow the case's steps; the expected results become web-first assertions.
 *  - Independent: the test creates its own data with uniqueName() and does not depend on another test.
 *  - Created data is cleaned up: import test from utils/fixtures (not @playwright/test) and call
 *    cleanup.register('<kind>', name) the moment the test creates something (see templates/cleanup.md). verify rejects
 *    a test that creates data without it (finding cleanup-missing).
 *  - No waitForTimeout / sleeps, no XPath, no test.skip / test.fixme, no weakened assertions.
 *  - Expected texts are taken from the case, or from what was observed on the app (say so in a comment).
 */
import { test, expect } from '../utils/fixtures'; // real tests: '../../utils/fixtures'
import { uniqueName } from '../utils/unique-name';
import { ExamplePage } from './page-object.template'; // real tests import from ../../pages/<folder>/<Name>Page

// source: TC-000000 rev 1 hash 00000000
test('[TC-000000] Example: item can be created with a valid name', async ({ page, cleanup }) => {
  const example = new ExamplePage(page);
  const name = uniqueName('example'); // "AUTO-<timestamp>-example"
  cleanup.register('workflow', name); // deleted after the test, pass or fail

  await test.step('Navigate to the screen', async () => {
    await example.goto();
  });

  await test.step('Open the New dialog and enter the name', async () => {
    await example.openNew();
    await example.fillName(name);
  });

  await test.step('Save', async () => {
    await example.saveButton.click();
  });

  await test.step('The dialog closes and the new item is listed', async () => {
    await expect(example.dialog).toBeHidden();
    await expect(example.view.getByText(name)).toBeVisible();
  });
});
