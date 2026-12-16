import { test as base, expect } from '@playwright/test';
import { WorkflowsPage } from '../pages/unified-plan/WorkflowsPage';
import { CleanupRegistry } from './cleanup';

/**
 * Use this `test` instead of the one from '@playwright/test' in any spec that creates data on QA.
 * Register what the test creates the moment it creates it, and the fixture removes it after the test, pass or fail:
 *
 *   const name = uniqueName('x');
 *   cleanup.register('workflow', name);   // before or right after the creating click
 *
 * A cleanup that fails fails the test and names what is left on QA (npm run cleanup -- --delete removes leftovers).
 * Cleanup runs in a fresh page, so a dialog or editor left open by a failed test cannot block it.
 */
export const test = base.extend<{ cleanup: CleanupRegistry }>({
  cleanup: async ({ page }, use) => {
    const registry = new CleanupRegistry({
      workflow: async (name) => {
        const fresh = await page.context().newPage();
        try {
          await new WorkflowsPage(fresh).deleteDraft(name);
        } finally {
          await fresh.close();
        }
      },
    });
    await use(registry);
    const failed = await registry.runAll();
    if (failed.length > 0) {
      throw new Error(`cleanup failed, left on QA: ${failed.map((f) => `${f.kind} "${f.name}" (${f.error})`).join('; ')}`);
    }
  },
});

export { expect };
