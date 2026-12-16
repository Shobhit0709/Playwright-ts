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

  /**
   * The list is paged (observed 2026-12-16: "Showing 1–20 of 25", 20 rows per page), so the rows on screen can be fewer
   * than the total. The footer "Showing <from>–<to> of <total>" says how many rows this page must show.
   */
  private async footer(): Promise<{ total: number; rowsOnPage: number }> {
    await expect(this.listSummary).toBeVisible();
    const m = (await this.listSummary.innerText()).match(/(\d+)–(\d+) of (\d+)$/)!;
    return { total: Number(m[3]), rowsOnPage: Number(m[2]) - Number(m[1]) + 1 };
  }

  /** Total workflows according to the list footer ("Showing 1–20 of 25"), once this page's rows have loaded. */
  async totalWorkflows(): Promise<number> {
    const { total, rowsOnPage } = await this.footer();
    await expect(this.listRows).toHaveCount(rowsOnPage);
    return total;
  }

  async expectWorkflowCount(total: number) {
    await expect(this.listSummary).toHaveText(new RegExp(`of ${total}$`));
    const { rowsOnPage } = await this.footer();
    await expect(this.listRows).toHaveCount(rowsOnPage);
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
