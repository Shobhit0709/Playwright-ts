/**
 * Read-only inspection of Unified Plan > Configuration > Workflows.
 * Usage: node scripts/inspect-workflows.mts
 * Uses the saved login session (.auth/user.json); run the setup project first if it is missing or expired.
 * Records: URL, title, "New Workflow" button, list column headings; then opens the New Workflow form
 * only to read its fields and the Module / Form dropdown options, and leaves WITHOUT saving.
 * It never clicks anything named Save/Submit/Create/Delete. Credential values are redacted from output.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type FrameLocator, type Locator, type Page } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const BASE_URL = process.env.BASE_URL ?? '';
const AUTH = path.join(root, '.auth', 'user.json');
const secrets = [process.env.ROS_USERNAME, process.env.ROS_PASSWORD, process.env.ACCESS_ID].filter(
  (s): s is string => !!s && s.length > 0,
);
const redact = (t: string) => secrets.reduce((o, s) => o.split(s).join('[REDACTED]'), t);
function log(label: string, value: unknown = '') {
  console.log(redact(`== ${label}\n${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}`));
}

const STOP_WORDS = /captcha|verification code|one-time|otp\b|locked|too many|single sign|\bsso\b|access denied|not authori[sz]ed|permission|forbidden|session (has )?expired/i;
const FORBIDDEN_CLICK = /save|submit|create|delete|remove|publish|confirm|^ok$|yes/i;

/** All clicks go through here so a data-changing button can never be clicked by mistake. */
async function safeClick(target: Locator, what: string) {
  const text = ((await target.innerText().catch(() => '')) || (await target.getAttribute('aria-label').catch(() => '')) || '').trim();
  if (FORBIDDEN_CLICK.test(text) && !/new workflow/i.test(text)) throw new Error(`Refusing to click "${text}" (${what})`);
  await target.click();
}

async function stopIfUnexpected(page: Page, where: string): Promise<boolean> {
  const inner = await page.frameLocator('iframe').first().locator('body').innerText({ timeout: 2000 }).catch(() => '');
  const body = (await page.locator('body').innerText().catch(() => '')) + '\n' + inner;
  const hit = body.match(STOP_WORDS)?.[0];
  const loginRedirect = /login/i.test(new URL(page.url()).hostname);
  if (hit || loginRedirect) {
    log('STOP: unexpected page', { where, url: page.url(), matched: hit ?? 'redirected to login host', text: body.slice(0, 600) });
    return true;
  }
  return false;
}

async function menuClick(page: Page, name: string): Promise<boolean> {
  const re = new RegExp(`^\\s*${name}\\s*$`, 'i');
  // The home sidebar shows icon-only links, so Unified Plan is found by its href.
  const byHref = name === 'Unified Plan' ? [page.locator('a[href="/UnifiedPlan"]:visible')] : [];
  for (const loc of [...byHref, page.getByRole('link', { name: re }), page.getByRole('button', { name: re }), page.getByText(re)]) {
    const first = loc.filter({ visible: true }).first();
    // Web-first wait: the menu renders after the page load event.
    await first.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    if (await first.count()) {
      await safeClick(first, `menu ${name}`);
      await page.waitForLoadState('networkidle').catch(() => {});
      return true;
    }
  }
  return false;
}

async function formFields(page: Page | FrameLocator) {
  return page.locator('input, select, textarea, [role=combobox], [role=listbox]').evaluateAll((els) =>
    els
      .filter((e) => !!((e as HTMLElement).offsetWidth || (e as HTMLElement).offsetHeight))
      .map((e) => {
        const el = e as HTMLInputElement;
        const id = el.id;
        const label =
          (id && document.querySelector(`label[for="${id}"]`)?.textContent?.trim()) ||
          el.closest('label')?.textContent?.trim() ||
          el.getAttribute('aria-label') ||
          undefined;
        return {
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute('type') ?? undefined,
          role: el.getAttribute('role') ?? undefined,
          name: el.getAttribute('name') ?? undefined,
          id: id || undefined,
          testid: el.getAttribute('data-testid') ?? undefined,
          label,
          placeholder: el.getAttribute('placeholder') ?? undefined,
          required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true' || undefined,
          disabled: el.hasAttribute('disabled') || undefined,
        };
      }),
  );
}

async function main() {
  if (!BASE_URL) throw new Error('BASE_URL missing');
  if (!fs.existsSync(AUTH)) {
    console.log('STOP: .auth/user.json not found. Run the setup project (npm run e2e) first.');
    return;
  }
  const browser = await chromium.launch();
  const context = await browser.newContext({ storageState: AUTH });
  const page = await context.newPage();
  const shotDir = process.env.SHOT_DIR ?? 'test-results';
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = (n: string) => page.screenshot({ path: path.join(shotDir, `inspect-workflows-${n}.png`), fullPage: true });
  try {
    await page.goto(BASE_URL, { waitUntil: 'load' });
    if (await stopIfUnexpected(page, 'home')) return;
    log('HOME URL', page.url());

    for (const step of ['Unified Plan', 'Configuration', 'Workflows']) {
      if (!(await menuClick(page, step))) {
        log(`STOP: menu item "${step}" not found`, { url: page.url() });
        log('ARIA SNAPSHOT (first 120 lines)', (await page.locator('body').ariaSnapshot()).split('\n').slice(0, 120).join('\n'));
        await shot('menu-not-found');
        return;
      }
      if (await stopIfUnexpected(page, step)) return;
      log(`after "${step}"`, page.url());
    }

    // The Unified Plan screens render inside an iframe.
    const view = page.frameLocator('iframe').first();
    // Wait for the list to render (rows or column headers) before reading it.
    await view.locator('th, [role=columnheader], [role=grid], table').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    log('WORKFLOWS URL', page.url());
    log('WORKFLOWS TITLE', await page.title());
    const newBtn = view.getByRole('button', { name: /new workflow/i }).or(view.getByRole('link', { name: /new workflow/i }));
    log('"New Workflow" button exists', (await newBtn.count()) > 0);
    const headers = await view
      .locator('th, [role=columnheader]')
      .filter({ visible: true })
      .allInnerTexts();
    log('LIST COLUMN HEADINGS', headers.map((h) => h.replace(/\s+/g, ' ').trim()).filter(Boolean));
    await shot('list');

    if (!(await newBtn.count())) {
      log('NOTE: no "New Workflow" button found; ARIA SNAPSHOT (first 150 lines)', (await view.locator('body').ariaSnapshot()).split('\n').slice(0, 150).join('\n'));
      return;
    }
    await safeClick(newBtn.first(), 'New Workflow');
    await page.waitForLoadState('networkidle').catch(() => {});
    if (await stopIfUnexpected(page, 'New Workflow form')) return;
    log('FORM URL', page.url());
    log('FORM FIELDS', await formFields(view));
    log('FORM BUTTONS (not clicked)', await view.getByRole('button').filter({ visible: true }).allInnerTexts());
    log('FORM ARIA SNAPSHOT (first 200 lines)', (await view.locator('body').ariaSnapshot()).split('\n').slice(0, 200).join('\n'));
    // The dialog has no fields labelled "Module" or "Form"; read every dropdown in it (opening only, never choosing).
    const dialog = view.getByRole('dialog');
    const boxes = dialog.getByRole('combobox');
    const dropdowns: Record<string, unknown> = {};
    for (let i = 0; i < (await boxes.count()); i++) {
      const box = boxes.nth(i);
      const caption = await box.evaluate((e) => (e.closest('div')?.parentElement?.innerText ?? '').split('\n')[0].trim());
      await box.click(); // opens the list only
      const opts = dialog.getByRole('option').or(view.getByRole('option'));
      await opts.first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
      dropdowns[`#${i} ${caption}`] = (await opts.allInnerTexts()).map((t) => t.trim());
      await page.keyboard.press('Escape');
    }
    log('DROPDOWNS IN THE FORM (options, nothing selected)', dropdowns);
    log('DD_Foodquality listed', JSON.stringify(dropdowns).includes('DD_Foodquality'));
    await shot('form');
    // Leave without saving: navigate away; nothing was typed or selected.
    await page.goto(BASE_URL, { waitUntil: 'load' });
    log('LEFT FORM WITHOUT SAVING', page.url());
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(redact(String(e?.stack ?? e)));
  process.exit(1);
});
