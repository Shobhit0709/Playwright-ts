import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { DashboardPage } from '../../pages/DashboardPage';
import { env } from '../../utils/env';

// Expected messages and URLs below were observed on the live app (qasite / qalogin) on 2026-12-15.

test.describe('logged out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('[LOCAL-01] Valid login lands on the ROS home page', async ({ page }) => {
    // Same slow post-login redirect as the setup login; the wait is up to 30 s, so the 30 s test limit is raised.
    test.setTimeout(60_000);
    const login = new LoginPage(page);
    await login.goto();
    await login.login(env.ROS_USERNAME, env.ROS_PASSWORD, env.ACCESS_ID);
    await new DashboardPage(page).expectLoadedAfterLogin();
  });

  // Makes one failed login attempt, which counts toward account lockout.
  // Tagged @single-attempt: excluded from normal runs; run only with `npm run e2e:single-attempt`.
  test('[LOCAL-02] Wrong password shows an error and stays on the login page', { tag: '@single-attempt' }, async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.login(env.ROS_USERNAME, 'Not-The-Password-123!', env.ACCESS_ID);
    await expect(login.errorAlert).toHaveText('Invalid username or password');
    await login.expectOnLoginPage();
  });

  test('[LOCAL-03] Empty username and password show validation, with no login', async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.login('', '', env.ACCESS_ID);
    await expect(login.fieldError('The Username field is required.')).toBeVisible();
    await expect(login.fieldError('The Password field is required.')).toBeVisible();
    await login.expectOnLoginPage();
  });
});

test('[LOCAL-04] A saved session opens ROS without logging in again', async ({ page }) => {
  // Uses the storage state saved by auth.setup.ts (project default).
  const dashboard = new DashboardPage(page);
  await dashboard.goto();
  await dashboard.expectLoaded();
  await expect(new LoginPage(page).heading).toBeHidden();
});
