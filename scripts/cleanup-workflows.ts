/**
 * Remove leftover "AUTO-" test workflows on QA (the backstop for tests whose own cleanup did not run).
 *   npm run cleanup -- [--max 5] [--min-age 30]                 dry run: prints the plan, changes nothing
 *   npm run cleanup -- --delete --expect <N> [--max 5] ...       deletes the planned workflows
 * Opens the Workflows list with the saved login session, searches "AUTO-", reads name / version / status of each row and
 * prints what `utils/cleanup.ts` would delete, defer and skip. The dry run clicks nothing but the search box and the
 * page-size dropdown. `--delete` needs `--expect <N>` equal to the number planned, so a person has seen the printed list
 * first; if the plan changed meanwhile, nothing is deleted. Each deletion goes through WorkflowsPage.deleteDraft, which
 * re-checks name, Draft state, heading and confirmation text.
 * Credential values are redacted from output.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { planCleanup, type WorkflowRow } from '../utils/cleanup';
import { WorkflowsPage } from '../pages/unified-plan/WorkflowsPage';

const root = path.resolve(__dirname, '..');
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const secrets = [process.env.ROS_USERNAME, process.env.ROS_PASSWORD, process.env.ACCESS_ID].filter((s): s is string => !!s);
const redact = (t: string) => secrets.reduce((o, s) => o.split(s).join('[REDACTED]'), t);
const out = (t = '') => console.log(redact(t));

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const n = Number(process.argv[i + 1]);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} needs a number >= 0`);
  return n;
}

async function main() {
  const del = process.argv.includes('--delete');
  const expectN = process.argv.includes('--expect') ? arg('expect', -1) : -1;
  if (del && expectN < 0) {
    out('REFUSED: --delete needs --expect <N>, the number of workflows the dry run listed under WOULD DELETE.');
    process.exitCode = 1;
    return;
  }
  const max = arg('max', 5);
  const minAge = arg('min-age', 30);
  const base = process.env.BASE_URL ?? '';
  const auth = path.join(root, '.auth', 'user.json');
  if (!base || !fs.existsSync(auth)) throw new Error('BASE_URL or .auth/user.json missing (run the setup project first)');

  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ storageState: auth })).newPage();
    await page.goto(base + '/UnifiedPlan#/wp/#/unifiedplan/config/workflows', { waitUntil: 'load' });
    if (/login/i.test(new URL(page.url()).hostname)) throw new Error('redirected to login: the saved session expired');
    const view = page.frameLocator('iframe[src*="unifiedplan"]');
    const footer = view.getByText(/^Showing \d+–\d+ of \d+$/);
    await footer.waitFor({ state: 'visible', timeout: 20000 });

    const headers = (await view.locator('th').allInnerTexts()).map((h) => h.trim().toUpperCase());
    const want = ['WORKFLOW', 'VERSION', 'RULES', 'STEPS', 'CLOSED LOOP', 'WORK ITEMS', 'STATUS'];
    if (want.some((w, i) => headers[i] !== w)) throw new Error(`unexpected column order: ${headers.join(', ')}`);

    await view.locator('select').selectOption('100');
    await view.getByPlaceholder('Search workflow or module...').fill('AUTO-');
    const noMatch = view.getByText('No workflows match the current filters.');
    await footer.or(noMatch).first().waitFor({ state: 'visible', timeout: 15000 });

    const rows: WorkflowRow[] = [];
    if (!(await noMatch.isVisible())) {
      await expect_footer_settled(footer);
      const m = (await footer.innerText()).match(/(\d+)–(\d+) of (\d+)$/)!;
      const total = Number(m[3]);
      const trs = view.locator('tbody').getByRole('row').filter({ hasText: /\S/ });
      const cells = await trs.evaluateAll((rs) =>
        rs.map((r) => {
          const td = Array.from(r.querySelectorAll('td')).map((c) => (c as HTMLElement).innerText.trim());
          return { name: (td[0] ?? '').split('\n')[0].trim(), version: (td[1] ?? '').replace(/\s+/g, ' '), status: (td[6] ?? '').replace(/\s+/g, ' ') };
        }),
      );
      if (cells.length !== total) throw new Error(`read ${cells.length} rows but the footer says ${total}: not planning from a partial list`);
      rows.push(...cells);
    }

    const plan = planCleanup(rows, { max, minAgeMinutes: minAge });
    out(`AUTO- rows found by search: ${rows.length}   (max ${max} per run, minimum age ${minAge} min)`);
    out(`\nWOULD DELETE (${plan.toDelete.length}):`);
    for (const r of plan.toDelete) out(`  ${r.name}   [${r.version} / ${r.status}]`);
    out(`\nDEFERRED to a later run (${plan.deferred.length}):`);
    for (const r of plan.deferred) out(`  ${r.name}`);
    out(`\nSKIPPED (${plan.skipped.length}):`);
    for (const r of plan.skipped) out(`  ${r.name}   [${r.version} / ${r.status}]   because ${r.reason}`);
    if (!del) {
      out('\nNothing was changed. This is a dry run. To delete, run again with --delete --expect ' + plan.toDelete.length);
      return;
    }
    if (plan.toDelete.length !== expectN) {
      out(`\nREFUSED: you expected ${expectN} but the plan has ${plan.toDelete.length}. Nothing was deleted; read the list and run again.`);
      process.exitCode = 1;
      return;
    }
    const workflows = new WorkflowsPage(page);
    let deleted = 0;
    let failed = 0;
    for (const r of plan.toDelete) {
      try {
        await workflows.deleteDraft(r.name);
        deleted++;
        out(`DELETED ${r.name}`);
      } catch (e) {
        failed++;
        out(`FAILED  ${r.name}: ${String((e as Error).message).split('\n')[0]}`);
        break; // stop at the first surprise
      }
    }
    out(`\nDeleted ${deleted} of ${plan.toDelete.length}.`);
    if (failed) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

/** The footer text changes when the search result arrives; wait until it stops changing for a moment. */
async function expect_footer_settled(footer: import('@playwright/test').Locator) {
  let last = '';
  for (let i = 0; i < 10; i++) {
    const now = await footer.innerText();
    if (now === last) return;
    last = now;
    await new Promise((r) => setTimeout(r, 400));
  }
}

main().catch((e) => {
  console.error(redact(String(e?.stack ?? e)));
  process.exit(1);
});
