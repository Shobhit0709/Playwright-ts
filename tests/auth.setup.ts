import { test as setup } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { DashboardPage } from '../pages/DashboardPage';
import { STORAGE_STATE } from '../playwright.config';
import { env } from '../utils/env';

setup('authenticate', async ({ page }) => {
  // The post-login wait is up to 30 s (DashboardPage.LOAD_TIMEOUT); the default 30 s test limit would cut it short.
  setup.setTimeout(60_000);
  const login = new LoginPage(page);
  await login.goto();
  await login.login(env.ROS_USERNAME, env.ROS_PASSWORD, env.ACCESS_ID);
  await new DashboardPage(page).expectLoadedAfterLogin();
  await page.context().storageState({ path: STORAGE_STATE });
});
