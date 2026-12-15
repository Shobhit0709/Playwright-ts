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
}
