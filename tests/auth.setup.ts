import { test as setup } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { DashboardPage } from '../pages/DashboardPage';
import { STORAGE_STATE } from '../playwright.config';
import { env } from '../utils/env';

setup('authenticate', async ({ page }) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.login(env.ROS_USERNAME, env.ROS_PASSWORD, env.ACCESS_ID);
  await new DashboardPage(page).expectLoaded();
  await page.context().storageState({ path: STORAGE_STATE });
});
