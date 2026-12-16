import { expect, type Page } from '@playwright/test';

/** ROS home page reached after login (observed: /Home/Dashboard, title "Dashboard - Workpulse"). */
export class DashboardPage {
  static readonly PATH = '/Home/Dashboard';
  static readonly TITLE = 'Dashboard - Workpulse';

  constructor(readonly page: Page) {}

  async goto() {
    await this.page.goto(DashboardPage.PATH);
  }

  async expectLoaded() {
    await expect(this.page).toHaveURL(/\/Home\/Dashboard$/);
    await expect(this.page).toHaveTitle(DashboardPage.TITLE);
  }

  /**
   * QA's post-login redirect chain can take over 10 s (trace of the 2026-12-16 setup failure:
   * the login POST to the Dashboard request took about 9 s), longer than the 5 s default expect timeout.
   * Same checks as expectLoaded, with a longer wait; passes as soon as the page is there.
   */
  static readonly LOAD_TIMEOUT = 30_000;

  async expectLoadedAfterLogin() {
    await expect(this.page).toHaveURL(/\/Home\/Dashboard$/, { timeout: DashboardPage.LOAD_TIMEOUT });
    await expect(this.page).toHaveTitle(DashboardPage.TITLE, { timeout: DashboardPage.LOAD_TIMEOUT });
  }
}
