import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Workpulse sign-in page. Opening the app while logged out redirects here
 * (observed host: qalogin.workpulse.com, path /core/Account/Login).
 * The page has no data-testid attributes, so role locators are used.
 */
export class LoginPage {
  static readonly PATH = /\/core\/Account\/Login/;

  readonly heading: Locator;
  readonly username: Locator;
  readonly password: Locator;
  readonly accessId: Locator;
  readonly loginButton: Locator;
  readonly errorAlert: Locator;

  constructor(readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Sign in', level: 1 });
    this.username = page.getByRole('textbox', { name: 'Username', exact: true });
    this.password = page.getByRole('textbox', { name: 'Password', exact: true });
    this.accessId = page.getByRole('textbox', { name: 'Access ID', exact: true });
    this.loginButton = page.getByRole('button', { name: 'Login', exact: true });
    this.errorAlert = page.getByRole('alert');
  }

  /** Opens the app root, which redirects to the sign-in page when logged out. */
  async goto() {
    await this.page.goto('/');
    await expect(this.heading).toBeVisible();
  }

  async login(username: string, password: string, accessId: string) {
    await this.username.fill(username);
    await this.password.fill(password);
    await this.accessId.fill(accessId);
    await this.loginButton.click();
  }

  /** Server-side validation message shown under a field, e.g. "The Username field is required." */
  fieldError(text: string): Locator {
    return this.page.getByText(text, { exact: true });
  }

  async expectOnLoginPage() {
    await expect(this.page).toHaveURL(LoginPage.PATH);
    await expect(this.heading).toBeVisible();
  }
}
