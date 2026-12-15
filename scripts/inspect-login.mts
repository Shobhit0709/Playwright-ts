/**
 * Read-only inspection of the ROS login page.
 * Usage: node scripts/inspect-login.mts <stage>
 *   page     - load login page, print structure (no submit)
 *   empty    - submit with empty fields, print validation
 *   wrong    - ONE attempt with the real username and a wrong password
 *   valid    - log in with .env credentials, print landing URL
 * Credential values are redacted from all output.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';

const envFile = path.resolve(import.meta.dirname, '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const stage = process.argv[2] ?? 'page';
const BASE_URL = process.env.BASE_URL ?? '';
const secrets = [process.env.ROS_USERNAME, process.env.ROS_PASSWORD, process.env.Access_Id].filter(
  (s): s is string => !!s && s.length > 0,
);

function redact(text: string): string {
  let out = text;
  for (const s of secrets) out = out.split(s).join('[REDACTED]');
  return out;
}
function log(label: string, value: unknown = '') {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  console.log(redact(`== ${label}\n${text}`));
}

const STOP_WORDS = /captcha|recaptcha|hcaptcha|verification code|one-time|otp\b|locked|lockout|too many|single sign|\bsso\b|microsoft|okta|azure ad/i;

async function checkStops(page: Page) {
  const body = await page.locator('body').innerText().catch(() => '');
  const frames = page.frames().map((f) => f.url()).filter((u) => u && u !== 'about:blank');
  const hits = [body.match(STOP_WORDS)?.[0], ...frames.filter((u) => STOP_WORDS.test(u))].filter(Boolean);
  if (hits.length) {
    log('STOP CONDITION SEEN', { hits, url: page.url(), frames });
    return true;
  }
  return false;
}

async function describe(page: Page) {
  log('URL', page.url());
  log('TITLE', await page.title());
  log('FRAMES', page.frames().map((f) => f.url()));
  const fields = await page.locator('input, button, select, textarea, a[role=button]').evaluateAll((els) =>
    els.map((e) => {
      const el = e as HTMLInputElement;
      const id = el.id;
      const label = id ? document.querySelector(`label[for="${id}"]`)?.textContent?.trim() : undefined;
      return {
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type'),
        name: el.getAttribute('name'),
        id: id || undefined,
        testid: el.getAttribute('data-testid') ?? el.getAttribute('data-test-id') ?? el.getAttribute('data-test') ?? undefined,
        placeholder: el.getAttribute('placeholder') ?? undefined,
        ariaLabel: el.getAttribute('aria-label') ?? undefined,
        label,
        required: el.hasAttribute('required') || undefined,
        text: el.tagName === 'BUTTON' ? el.textContent?.trim() : undefined,
        visible: !!(el.offsetWidth || el.offsetHeight),
      };
    }),
  );
  log('FORM ELEMENTS', fields);
}

async function ariaSnapshot(page: Page, label: string) {
  log(label, await page.locator('body').ariaSnapshot());
}

async function htmlValidation(page: Page) {
  return page.locator('input').evaluateAll((els) =>
    els
      .map((e) => e as HTMLInputElement)
      .filter((e) => e.validationMessage)
      .map((e) => ({ name: e.name || e.id, validationMessage: e.validationMessage })),
  );
}

async function main() {
  if (!BASE_URL) throw new Error('BASE_URL missing');
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  const shot = (name: string) =>
    page.screenshot({ path: path.join(process.env.SHOT_DIR ?? 'test-results', `inspect-${name}.png`), fullPage: true });
  try {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    if (await checkStops(page)) return;

    if (stage === 'page') {
      await describe(page);
      await ariaSnapshot(page, 'ARIA SNAPSHOT (login page)');
      await shot('page');
      return;
    }

    const user = page.getByRole('textbox', { name: 'Username' });
    const pass = page.getByRole('textbox', { name: 'Password' });
    const accessId = page.getByRole('textbox', { name: 'Access ID' });
    const submit = page.getByRole('button', { name: 'Login' });
    const loginHost = new URL(page.url()).hostname;

    const visibleMessages = () =>
      page.locator('[role=alert], .validation-summary-errors, .field-validation-error, .text-danger, .invalid-feedback, .error, .alert')
        .filter({ visible: true })
        .allInnerTexts();

    if (stage === 'empty') {
      // A: all three fields empty
      let before = page.url();
      await submit.click();
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(1500); // inspection only, not used in tests
      log('A (all empty): URL changed?', before !== page.url() ? page.url() : 'no');
      log('A: HTML5 VALIDATION', await htmlValidation(page));
      log('A: VISIBLE MESSAGES', await visibleMessages());
      await ariaSnapshot(page, 'A: ARIA SNAPSHOT');
      await shot('empty-all');
      if (await checkStops(page)) return;
      // B: Access ID filled, username and password empty
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      before = page.url();
      await accessId.fill(process.env.Access_Id ?? '');
      await submit.click();
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(1500); // inspection only
      log('B (access id only): URL changed?', before !== page.url() ? page.url() : 'no');
      log('B: HTML5 VALIDATION', await htmlValidation(page));
      log('B: VISIBLE MESSAGES', await visibleMessages());
      await ariaSnapshot(page, 'B: ARIA SNAPSHOT');
      await shot('empty-access-id');
      await checkStops(page);
      return;
    }

    if (stage === 'wrong') {
      await user.fill(process.env.ROS_USERNAME ?? '');
      await pass.fill('Not-The-Password-123!');
      await accessId.fill(process.env.Access_Id ?? '');
      const before = page.url();
      await submit.click();
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(2000); // inspection only
      if (await checkStops(page)) return;
      log('URL BEFORE / AFTER', { before, after: page.url() });
      log('VISIBLE MESSAGES', await visibleMessages());
      await ariaSnapshot(page, 'ARIA SNAPSHOT (after wrong password)');
      await shot('wrong');
      return;
    }

    if (stage === 'valid') {
      await user.fill(process.env.ROS_USERNAME ?? '');
      await pass.fill(process.env.ROS_PASSWORD ?? '');
      await accessId.fill(process.env.Access_Id ?? '');
      await submit.click();
      await page.waitForURL((u) => u.hostname !== loginHost, { timeout: 30000 }).catch(() => {});
      await page.waitForLoadState('networkidle').catch(() => {});
      if (await checkStops(page)) return;
      log('URL AFTER LOGIN', page.url());
      log('TITLE', await page.title());
      log('COOKIES (names only)', (await context.cookies()).map((c) => `${c.name} (${c.domain})`));
      log('LOCALSTORAGE KEYS', await page.evaluate(() => Object.keys(localStorage)));
      const snap = await page.locator('body').ariaSnapshot();
      log('ARIA SNAPSHOT (home, first 80 lines)', snap.split('\n').slice(0, 80).join('\n'));
      return;
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(redact(String(e?.stack ?? e)));
  process.exit(1);
});
