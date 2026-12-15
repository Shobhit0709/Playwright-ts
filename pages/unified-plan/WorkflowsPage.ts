import { expect, type FrameLocator, type Locator, type Page } from '@playwright/test';

/**
 * Unified Plan > Configuration > Workflows.
 * The screen is rendered inside an iframe (src /wp/#/unifiedplan/...), so every locator goes through `view`.
 * Observed on the live app on 2026-12-15.
 */
export class WorkflowsPage {
  readonly view: FrameLocator;
  readonly newWorkflowButton: Locator;
  readonly dialog: Locator;
  readonly saveButton: Locator;
  readonly cancelButton: Locator;
  readonly nameInput: Locator;
  private readonly listSummary: Locator;
  private readonly listRows: Locator;

  constructor(private readonly page: Page) {
    this.view = page.frameLocator('iframe[src*="unifiedplan"]');
    this.newWorkflowButton = this.view.getByRole('button', { name: 'New Workflow' });
    this.dialog = this.view.getByRole('dialog');
    this.saveButton = this.dialog.getByRole('button', { name: 'Save', exact: true });
    this.cancelButton = this.dialog.getByRole('button', { name: 'Cancel', exact: true });
    this.nameInput = this.dialog.getByRole('textbox', { name: 'e.g. Food Cost Recovery' });
    this.listSummary = this.view.getByText(/^Showing \d+–\d+ of \d+$/);
    this.listRows = this.view.locator('tbody').getByRole('row').filter({ hasText: /\S/ });
  }

  /** Opens the Workflows list through the URL (the app menu links to the same address). */
  async goto() {
    await this.page.goto('/UnifiedPlan#/wp/#/unifiedplan/config/workflows');
    await expect(this.newWorkflowButton).toBeVisible();
  }

  /** Total workflows according to the list footer ("Showing 1–17 of 17"), once the rows have loaded. */
  async totalWorkflows(): Promise<number> {
    await expect(this.listSummary).toBeVisible();
    const total = Number((await this.listSummary.innerText()).match(/of (\d+)$/)![1]);
    await expect(this.listRows).toHaveCount(total);
    return total;
  }

  async expectWorkflowCount(total: number) {
    await expect(this.listSummary).toHaveText(new RegExp(`of ${total}$`));
    await expect(this.listRows).toHaveCount(total);
  }

  async openNewWorkflow() {
    await this.newWorkflowButton.click();
    await expect(this.dialog).toBeVisible();
  }

  /**
   * The warning toast ("Unified Plan" + message) shown by the app, inside the iframe and outside the dialog.
   * It has role="alert" in the DOM, but getByRole('alert') did not find it in Playwright, so it is found by its text.
   */
  toast(message: string): Locator {
    return this.view.getByText(message, { exact: true });
  }
}
