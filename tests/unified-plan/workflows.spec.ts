import { test, expect } from '@playwright/test';
import { WorkflowsPage } from '../../pages/unified-plan/WorkflowsPage';

// Expected message observed on the live app (qasite) on 2026-12-15: a warning toast "A name and an app are required."
// shown with the dialog still open and the workflow list unchanged.

// source: TC-154917 rev 1 hash 3ae2ef2d
test('[TC-154917] Mandatory validation is displayed when workflow name is blank', async ({ page }) => {
  const workflows = new WorkflowsPage(page);
  let totalBefore = 0;

  await test.step('Navigate to Unified Plan > Configuration > Workflows', async () => {
    await workflows.goto();
    totalBefore = await workflows.totalWorkflows();
  });

  await test.step('Click New Workflow', async () => {
    await workflows.openNewWorkflow();
  });

  await test.step('Leave name blank and click Save', async () => {
    await expect(workflows.nameInput).toHaveValue('');
    await workflows.saveButton.click();
  });

  await test.step('A required-field validation message is shown and the workflow is not saved', async () => {
    await expect(workflows.toast('A name and an app are required.')).toBeVisible();
    await expect(workflows.dialog).toBeVisible();
    await workflows.cancelButton.click();
    await expect(workflows.dialog).toBeHidden();
    await workflows.expectWorkflowCount(totalBefore);
  });
});
