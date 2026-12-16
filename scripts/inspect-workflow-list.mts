/**
 * Read-only inspection of the Workflows list (columns, filter controls, search) for TC-154939.
 * Usage: node scripts/inspect-workflow-list.mts
 * Uses the saved login session (.auth/user.json). Clicks nothing except opening filter dropdowns (never choosing an
 * option, never anything named Save/Submit/Create/Delete/Publish/Activate/Open); types only into the search box.
 * Credential values are redacted from output.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const BASE_URL = process.env.BASE_URL ?? '';
const AUTH = path.join(root, '.auth', 'user.json');
const secrets = [process.env.ROS_USERNAME, process.env.ROS_PASSWORD, process.env.ACCESS_ID].filter((s): s is string => !!s);
const redact = (t: string) => secrets.reduce((o, s) => o.split(s).join('[REDACTED]'), t);
const log = (label: string, v: unknown = '') => console.log(redact(`== ${label}\n${typeof v === 'string' ? v : JSON.stringify(v, null, 2)}`));

async function main() {
  if (!BASE_URL || !fs.existsSync(AUTH)) { console.log('STOP: BASE_URL or .auth/user.json missing'); return; }
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ storageState: AUTH })).newPage();
  try {
    await page.goto(BASE_URL + '/UnifiedPlan#/wp/#/unifiedplan/config/workflows', { waitUntil: 'load' });
    if (/login/i.test(new URL(page.url()).hostname)) { log('STOP: redirected to login (session expired)', page.url()); return; }
    const view = page.frameLocator('iframe[src*="unifiedplan"]');
    await view.getByRole('button', { name: 'New Workflow' }).waitFor({ state: 'visible', timeout: 20000 });
    const summary = view.getByText(/^Showing \d+–\d+ of \d+$/);
    await summary.waitFor({ state: 'visible', timeout: 15000 });
    log('FOOTER', await summary.innerText());
    log('COLUMN HEADINGS', (await view.locator('th, [role=columnheader]').filter({ visible: true }).allInnerTexts()).map((h) => h.replace(/\s+/g, ' ').trim()).filter(Boolean));
    log('ROWS (first 6, cells joined)', (await view.locator('tbody').getByRole('row').filter({ hasText: /\S/ }).evaluateAll((rs) => rs.slice(0, 6).map((r) => (r as HTMLElement).innerText.replace(/\s+/g, ' ').trim()))));
    log('CONTROLS (inputs, selects, comboboxes, buttons outside the table)', await view.locator('input, select, [role=combobox], button, [role=tab], [role=switch], [role=checkbox]').evaluateAll((els) =>
      els.filter((e) => !e.closest('tbody') && !!((e as HTMLElement).offsetWidth || (e as HTMLElement).offsetHeight)).map((e) => ({
        tag: e.tagName.toLowerCase(), role: e.getAttribute('role') ?? undefined, type: e.getAttribute('type') ?? undefined,
        text: ((e as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60) || undefined,
        aria: e.getAttribute('aria-label') ?? undefined, title: e.getAttribute('title') ?? undefined, placeholder: e.getAttribute('placeholder') ?? undefined,
      }))));
    log('ARIA SNAPSHOT above the table (first 80 lines)', (await view.locator('body').ariaSnapshot()).split('\n').slice(0, 80).join('\n'));
    await page.screenshot({ path: 'test-results/inspect-workflow-list.png', fullPage: true });

    // Search: type a name taken from the first row, read the result, clear.
    const search = view.getByPlaceholder('Search workflow or module...');
    const firstName = (await view.locator('tbody').getByRole('row').filter({ hasText: /\S/ }).first().locator('td').first().innerText()).split('\n')[0].trim();
    log('SEARCH TERM TAKEN FROM THE FIRST ROW', firstName);
    await search.fill(firstName);
    await page.waitForTimeout(1500); // inspection only, not a test
    log('AFTER SEARCH footer', await summary.innerText().catch(() => '(no footer)'));
    log('AFTER SEARCH rows', await view.locator('tbody').getByRole('row').filter({ hasText: /\S/ }).evaluateAll((rs) => rs.slice(0, 6).map((r) => (r as HTMLElement).innerText.replace(/\s+/g, ' ').trim())));
    await search.fill('zzzz-no-such-workflow');
    await page.waitForTimeout(1500);
    log('SEARCH FOR NONSENSE: body text', (await view.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 400));
    await search.fill('');
    await page.screenshot({ path: 'test-results/inspect-workflow-list-search.png', fullPage: true });
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(redact(String(e?.stack ?? e))); process.exit(1); });
