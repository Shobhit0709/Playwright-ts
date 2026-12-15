/**
 * Inspection of the blank-name validation in the New Workflow dialog (TC-154917).
 * Usage: node scripts/inspect-workflow-validation.mts            (everything EXCEPT the Save click)
 *        node scripts/inspect-workflow-validation.mts --save     (ONE Save click with the Name left blank)
 * The user approved exactly one Save click. The click is guarded by a counter and only happens with --save.
 * If the dialog closes or the row count changes after Save, the script prints STOP and exits 3. It never deletes anything,
 * never fills a field, and never clicks an item of the Actions menu.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type FrameLocator, type Page } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const BASE_URL = process.env.BASE_URL ?? '';
const AUTH = path.join(root, '.auth', 'user.json');
const DO_SAVE = process.argv.includes('--save');
const secrets = [process.env.ROS_USERNAME, process.env.ROS_PASSWORD, process.env.ACCESS_ID].filter((s): s is string => !!s);
const redact = (t: string) => secrets.reduce((o, s) => o.split(s).join('[REDACTED]'), t);
const log = (label: string, v: unknown = '') =>
  console.log(redact(`== ${label}\n${typeof v === 'string' ? v : JSON.stringify(v, null, 2)}`));

let saveClicks = 0;

/** Reads the list row count once the list has finished loading (the same count 3 reads in a row; inspection only). */
async function countRows(view: FrameLocator) {
  const rows = view.locator('tbody tr').filter({ hasText: /\S/ });
  await rows.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  let last = -1;
  let same = 0;
  for (let i = 0; i < 20 && same < 3; i++) {
    const n = await rows.count();
    same = n === last ? same + 1 : 0;
    last = n;
    await view.owner().page().waitForTimeout(500); // inspection only, not for tests
  }
  const texts = (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 70));
  return { total: last, firstRows: texts.slice(0, 4) };
}

async function main() {
  if (!fs.existsSync(AUTH)) return void console.log('STOP: .auth/user.json not found.');
  const browser = await chromium.launch();
  const context = await browser.newContext({ storageState: AUTH });
  const page: Page = await context.newPage();
  const shotDir = process.env.SHOT_DIR ?? 'test-results';
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = (n: string) => page.screenshot({ path: path.join(shotDir, `inspect-validation-${n}.png`), fullPage: true });
  try {
    await page.goto(`${BASE_URL}/UnifiedPlan#/wp/#/unifiedplan/config/workflows`, { waitUntil: 'load' });
    const view = page.frameLocator('iframe').first();
    await view.getByRole('button', { name: /new workflow/i }).waitFor({ state: 'visible', timeout: 20000 });
    await view.locator('tbody tr').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    log('URL', page.url());

    log('FRAMES', {
      iframeElements: await page.locator('iframe').evaluateAll((els) =>
        els.map((e) => ({ id: e.id || undefined, name: e.getAttribute('name') || undefined, src: e.getAttribute('src') || undefined, title: e.getAttribute('title') || undefined })),
      ),
      frameUrls: page.frames().map((f) => f.url()),
    });

    const search = view.getByPlaceholder(/search workflow or module/i);
    const before = await countRows(view);
    log('ROWS BEFORE (list, empty search)', before);
    log('SEARCH BOX VALUE (empty search)', await search.inputValue());
    log('LIST FOOTER/PAGING TEXT', await view.locator('text=/showing|of \\d+|page/i').allInnerTexts());

    await view.getByRole('button', { name: /new workflow/i }).click();
    const dialog = view.getByRole('dialog');
    await dialog.waitFor({ state: 'visible', timeout: 10000 });
    log('DIALOG OPEN; Name value', await dialog.getByRole('textbox', { name: /e\.g\. food cost recovery/i }).inputValue());
    log('DIALOG IS INSIDE', 'page > iframe (first) > [role=dialog]; the list is page > iframe (first) > table');

    if (!DO_SAVE) {
      log('SAVE NOT CLICKED (run without --save)');
    } else {
      if (saveClicks !== 0) throw new Error('Save already clicked once');
      saveClicks++;
      await dialog.getByRole('button', { name: 'Save', exact: true }).click(); // the ONE approved click
      await dialog.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
      await page.waitForLoadState('load').catch(() => {});
      const stillOpen = (await dialog.count()) > 0 && (await dialog.isVisible());
      const msgs = await view
        .locator('[role=alert], .invalid-feedback, .text-danger, .error, .field-validation-error, .toast, .swal2-popup, [class*=error], [class*=invalid]')
        .evaluateAll((els) =>
          els
            .filter((e) => !!((e as HTMLElement).offsetWidth || (e as HTMLElement).offsetHeight) && (e.textContent ?? '').trim())
            .map((e) => ({
              text: (e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
              cls: e.className?.toString().slice(0, 80),
              role: e.getAttribute('role') ?? undefined,
              insideDialog: !!e.closest('[role=dialog]'),
              nearField: (e.previousElementSibling?.tagName ?? '') + ' ' + (e.parentElement?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 80),
            })),
        );
      log('AFTER SAVE: dialog still open?', stillOpen);
      log('AFTER SAVE: validation messages visible', msgs);
      log('AFTER SAVE: HTML5 validation', await view.locator('input').evaluateAll((els) =>
        els.map((e) => e as HTMLInputElement).filter((e) => e.validationMessage).map((e) => ({ placeholder: e.placeholder, msg: e.validationMessage }))));
      if (stillOpen) log('AFTER SAVE: dialog ARIA SNAPSHOT (first 40 lines)', (await dialog.locator('body, *').first().ariaSnapshot().catch(() => '')).split('\n').slice(0, 40).join('\n'));
      await shot('after-save');
      const afterRows = await countRows(view).catch(() => ({ total: -1, firstRows: [] }));
      log('ROWS AFTER SAVE', afterRows);
      if (!stillOpen || afterRows.total !== before.total) {
        log('STOP!!! dialog closed or row count changed after Save', { stillOpen, before: before.total, after: afterRows.total });
        process.exitCode = 3;
        return; // nothing is deleted
      }
    }

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    const afterCancel = await countRows(view);
    log('ROWS AFTER CANCEL', afterCancel);

    // Actions: list the controls of every row's last cell (nothing clicked), then open a menu trigger only if one exists.
    const rowsWithText = view.locator('tbody tr').filter({ hasText: /\S/ });
    const controls = await rowsWithText.evaluateAll((trs) =>
      trs.map((tr) => {
        const cell = tr.querySelector('td:last-child');
        return Array.from(cell?.querySelectorAll('button, a') ?? []).map((e) => [e.getAttribute('title') ?? '', e.getAttribute('aria-label') ?? '', e.getAttribute('aria-haspopup') ?? '', (e.className ?? '').toString().slice(0, 50), (e.textContent ?? '').trim()].join(' | '));
      }),
    );
    const distinct = [...new Set(controls.flat())];
    log('ACTIONS CELL CONTROLS, distinct over all rows (title | aria-label | haspopup | class | text)', distinct);
    const trigger = rowsWithText.locator('td:last-child [aria-haspopup], td:last-child .dropdown-toggle, td:last-child button[aria-label*="action" i], td:last-child button[title*="action" i], td:last-child button[title*="more" i]').first();
    if (await trigger.count()) {
      await trigger.click(); // opens a menu only
      const menu = view.locator('[role=menu], .dropdown-menu.show');
      await menu.first().waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
      log('ACTIONS MENU ITEMS (not clicked)', (await menu.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()));
      await shot('actions');
      await page.keyboard.press('Escape');
    } else {
      log('NOTE: no menu trigger (aria-haspopup / dropdown-toggle / action or more button) found; nothing clicked in the Actions column');
    }
    log('FINAL ROWS', await countRows(view));
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(redact(String(e?.stack ?? e)));
  process.exit(1);
});
