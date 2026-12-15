/**
 * TEMPLATE (documented example, not a real page). A generator copies this to
 * pages/<suite folder from config/suite-map.json>/<Name>Page.ts and replaces the EXAMPLE parts.
 * It is type-checked with the rest of the project so it cannot rot.
 *
 * Rules shown here (enforced by config/policy.json):
 *  - Unified Plan screens render inside an iframe: build `view` once with frameLocator and use it for everything.
 *    Select the iframe by a stable attribute (src), never by position.
 *  - Locator order: getByTestId, getByRole, getByLabel, getByText. No XPath. A CSS `locator()` only for structure
 *    (for example `tbody`), never for text or position.
 *  - Page objects hold locators and interactions; assertions about a test case's expected result stay in the spec.
 *    (Waiting helpers that use web-first assertions, such as expectLoaded, are fine.)
 *  - No hard waits: rely on web-first assertions and Playwright's auto-waiting.
 */
import { expect, type FrameLocator, type Locator, type Page } from '@playwright/test';

export class ExamplePage {
  /** The iframe that holds the screen. EXAMPLE selector: use the real iframe src fragment. */
  readonly view: FrameLocator;
  readonly newButton: Locator;
  readonly dialog: Locator;
  readonly nameInput: Locator;
  readonly saveButton: Locator;
  readonly cancelButton: Locator;

  constructor(private readonly page: Page) {
    this.view = page.frameLocator('iframe[src*="example"]');
    this.newButton = this.view.getByRole('button', { name: 'New Example' });
    this.dialog = this.view.getByRole('dialog');
    this.nameInput = this.dialog.getByRole('textbox', { name: 'Name' }); // or getByLabel('Name')
    this.saveButton = this.dialog.getByRole('button', { name: 'Save', exact: true });
    this.cancelButton = this.dialog.getByRole('button', { name: 'Cancel', exact: true });
  }

  /** baseURL comes from playwright.config.ts; the session comes from the saved storage state. */
  async goto() {
    await this.page.goto('/Example#/wp/#/example/list');
    await expect(this.newButton).toBeVisible();
  }

  async openNew() {
    await this.newButton.click();
    await expect(this.dialog).toBeVisible();
  }

  /** Interaction only: fills the name. Use uniqueName() from utils/unique-name for data the test creates. */
  async fillName(name: string) {
    await this.nameInput.fill(name);
  }
}
