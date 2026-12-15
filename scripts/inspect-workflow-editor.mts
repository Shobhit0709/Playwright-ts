/**
 * Inspection of the workflow editor (trigger rules) on QA, inside ONE existing workflow. HEADED, so a person can watch.
 *
 *   node scripts/inspect-workflow-editor.mts [--name AUTO-INSPECT-<timestamp>] [--steps editor,rule-types,...]
 *
 * This script NEVER creates a workflow: it has no code path that clicks "New Workflow" or its dialog Save.
 * It works only inside the workflow named by --name (default: the one created for the first inspection run,
 * which must start with "AUTO-INSPECT-"). It never publishes or activates anything, never deletes anything, never
 * touches another workflow and never clicks an Actions item on another row. Any control named Publish, Activate,
 * Delete or New Workflow is refused.
 *
 * Steps (default: all, in this order). ONE browser session: the list is opened once and the workflow is opened once; the
 * steps then stay inside the workflow (each ends with Cancel on the rule dialog and continues from the Trigger Rules tab).
 * Only the step "reopen" goes back to the list, once, with the "Back to workflows" button, and opens the workflow again:
 *   editor, rule-types, ai-form, ai-validation, ai-save, score-form, score, reopen
 *
 * It first verifies the list count (18 = 17 before + the inspection workflow) and that exactly one row has the name;
 * anything else is a STOP. Back to the list always uses the app's own navigation (breadcrumb, Back, sidebar), never a
 * URL-hash change. On any STOP or failure the browser stays open and nothing is retried or cleaned up.
 * At the end it keeps the browser open until Enter is pressed in a terminal, or the file
 * test-results/inspect-editor-continue exists. No timeout.
 * Everything printed is also written to test-results/inspect-workflow-editor.log. Credential values are redacted.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { chromium, type FrameLocator, type Locator, type Page } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const BASE_URL = process.env.BASE_URL ?? '';
const AUTH = path.join(root, '.auth', 'user.json');
const OUT = process.env.SHOT_DIR ?? 'test-results';
const LOG = path.join(OUT, 'inspect-workflow-editor.log');
const CONTINUE_FILE = path.join(OUT, 'inspect-editor-continue');
const LIST_URL = '/UnifiedPlan#/wp/#/unifiedplan/config/workflows';
const EXPECTED_COUNT = 18;

const argv = process.argv.slice(2);
const arg = (n: string) => (argv.indexOf(n) === -1 ? undefined : argv[argv.indexOf(n) + 1]);
const NAME = arg('--name') ?? 'AUTO-INSPECT-20261215132858211';
if (!/^AUTO-INSPECT-\d{17}$/.test(NAME)) throw new Error('--name must be an AUTO-INSPECT-<timestamp> workflow');
const ALL_STEPS = ['editor', 'rule-types', 'ai-form', 'ai-validation', 'ai-save', 'score-form', 'score', 'reopen'];
const STEPS = (arg('--steps') ?? ALL_STEPS.join(',')).split(',').map((s) => s.trim());
for (const s of STEPS) if (!ALL_STEPS.includes(s)) throw new Error(`unknown step "${s}"`);

const secrets = [process.env.ROS_USERNAME, process.env.ROS_PASSWORD, process.env.ACCESS_ID].filter((s): s is string => !!s);
const redact = (t: string) => secrets.reduce((o, s) => o.split(s).join('[REDACTED]'), t);
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
function out(text: string) {
  const line = redact(text);
  console.log(line);
  fs.appendFileSync(LOG, line + '\n');
}
const log = (label: string, v: unknown = '') => out(`== ${label}\n${typeof v === 'string' ? v : JSON.stringify(v, null, 2)}`);
const say = (what: string) => out(`\n>> About to ${what}`);

const FORBIDDEN = /publish|activate|delete|new workflow/i;
class Stop extends Error {}

/** Every click goes through here: Publish, Activate, Delete and New Workflow are refused. */
async function safeClick(target: Locator, what: string) {
  const label = [
    await target.innerText({ timeout: 3000 }).catch(() => ''),
    await target.getAttribute('aria-label').catch(() => ''),
    await target.getAttribute('title').catch(() => ''),
    await target.getAttribute('value').catch(() => ''),
  ].join(' ');
  if (FORBIDDEN.test(label)) throw new Stop(`Refusing to click "${label.trim()}" (${what})`);
  await target.click({ timeout: 10000 });
}

async function shot(page: Page, name: string) {
  const file = path.join(OUT, `inspect-editor-${name}.png`);
  await page.screenshot({ path: file, fullPage: true }).catch(() => {});
  out(`   screenshot: ${file.split(path.sep).join('/')}`);
}

const MSG_SEL = '[role=alert], .toast, .wp-toast, .invalid-feedback, .text-danger, .field-validation-error, .error, [class*=error], [class*=invalid], [class*=validation]';
async function messages(page: Page, view: FrameLocator) {
  const pick = (els: Element[]) =>
    els
      .filter((e) => !!((e as HTMLElement).offsetWidth || (e as HTMLElement).offsetHeight) && (e.textContent ?? '').trim())
      .map((e) => ({
        text: (e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
        cls: (e.className ?? '').toString().slice(0, 70),
        role: e.getAttribute('role') ?? undefined,
        insideDialog: !!e.closest('[role=dialog]'),
      }));
  const inFrame = await view.locator(MSG_SEL).evaluateAll(pick).catch(() => []);
  const inPage = await page.locator(MSG_SEL).evaluateAll(pick).catch(() => []);
  return { inIframe: inFrame, outsideIframe: inPage };
}

async function controls(view: FrameLocator) {
  return view.locator('input, select, textarea, [role=combobox], [role=switch]').evaluateAll((els) =>
    els
      .filter((e) => !!((e as HTMLElement).offsetWidth || (e as HTMLElement).offsetHeight))
      .map((e) => {
        const el = e as HTMLInputElement;
        const id = el.id;
        const label =
          (id && document.querySelector(`label[for="${id}"]`)?.textContent?.trim()) ||
          el.closest('label')?.textContent?.trim() ||
          el.getAttribute('aria-label') ||
          (el.closest('div')?.parentElement?.innerText ?? '').split('\n')[0].trim() ||
          undefined;
        return {
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute('type') ?? undefined,
          role: el.getAttribute('role') ?? undefined,
          label: label?.slice(0, 60),
          placeholder: el.getAttribute('placeholder') ?? undefined,
          value: el.value || undefined,
          checked: el.checked || undefined,
          min: el.getAttribute('min') ?? undefined,
          max: el.getAttribute('max') ?? undefined,
          required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true' || undefined,
          disabled: el.hasAttribute('disabled') || undefined,
        };
      }),
  );
}

async function dump(page: Page, view: FrameLocator, label: string, lines = 200) {
  log(`${label}: URL`, page.url());
  log(`${label}: FRAME URLS`, page.frames().map((f) => f.url()));
  log(`${label}: TABS`, await view.getByRole('tab').allInnerTexts().catch(() => []));
  log(`${label}: HEADINGS`, await view.getByRole('heading').allInnerTexts().catch(() => []));
  const buttons = await view.getByRole('button').evaluateAll((els) =>
    els
      .filter((e) => !!((e as HTMLElement).offsetWidth || (e as HTMLElement).offsetHeight))
      .map((e) => [(e.textContent ?? '').replace(/\s+/g, ' ').trim(), e.getAttribute('title') ?? '', e.getAttribute('aria-label') ?? ''].filter(Boolean).join(' | ') || '(icon, no name)'),
  );
  log(`${label}: VISIBLE BUTTONS`, buttons);
  log(`${label}: FORM CONTROLS`, await controls(view));
  log(`${label}: ARIA SNAPSHOT (first ${lines} lines)`, (await view.locator('body').ariaSnapshot().catch(() => '')).split('\n').slice(0, lines).join('\n'));
  log(`${label}: MESSAGES / TOASTS`, await messages(page, view));
}

/** Options of a dropdown, read by opening it (never choosing). */
async function optionsOf(page: Page, view: FrameLocator, box: Locator): Promise<string[]> {
  const tag = await box.evaluate((e) => e.tagName.toLowerCase());
  if (tag === 'select') return (await box.locator('option').allInnerTexts()).map((t) => t.trim());
  await box.click();
  const opts = view.getByRole('option');
  await opts.first().waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
  const texts = (await opts.allInnerTexts()).map((t) => t.trim());
  await page.keyboard.press('Escape');
  return texts;
}

async function waitSignal(what: string) {
  out(`\n>> ${what}`);
  await new Promise<void>((resolve) => {
    const rl = process.stdin.isTTY ? readline.createInterface({ input: process.stdin }) : null;
    rl?.once('line', () => {
      rl.close();
      resolve();
    });
    const timer = setInterval(() => {
      if (fs.existsSync(CONTINUE_FILE)) {
        clearInterval(timer);
        rl?.close();
        resolve();
      }
    }, 500);
  });
}

async function main() {
  if (!BASE_URL) throw new Error('BASE_URL missing');
  if (!fs.existsSync(AUTH)) return void out('STOP: .auth/user.json not found. Run the setup project first.');
  out(`Workflow to inspect: ${NAME} (steps: ${STEPS.join(', ')}). No workflow will be created.`);
  const browser = await chromium.launch({ headless: false, slowMo: 100 });
  const context = await browser.newContext({ storageState: AUTH, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const view = page.frameLocator('iframe[src*="unifiedplan"]');
  const summary = view.getByText(/^Showing \d+–\d+ of \d+$/);
  const rows = view.locator('tbody tr').filter({ hasText: /\S/ });
  let failed = false;

  const readCount = async (): Promise<number> => {
    await summary.waitFor({ state: 'visible', timeout: 25000 });
    const total = Number((await summary.innerText()).match(/of (\d+)$/)![1]);
    await rows.first().waitFor({ state: 'visible', timeout: 15000 });
    for (let i = 0; i < 20 && (await rows.count()) !== total; i++) await page.waitForTimeout(300); // inspection only
    return total;
  };

  /** Back to the list with the app's own navigation. Tries, in order: breadcrumb/back inside the iframe, the sidebar link. */
  const backToList = async () => {
    say('go back to the Workflows list with the app\'s own navigation');
    const tries: [string, () => Locator][] = [
      ['"Back to workflows" button inside the iframe (found by its title)', () => view.getByTitle('Back to workflows')],
      ['breadcrumb or back link inside the iframe', () => view.getByRole('link', { name: /^(workflows|back|back to workflows)$/i }).first()],
      ['back button inside the iframe', () => view.getByRole('button', { name: /^(back|back to workflows|workflows)$/i }).first()],
      ['sidebar "Workflows" link', () => page.getByRole('link', { name: 'Workflows', exact: true })],
    ];
    for (const [what, loc] of tries) {
      const l = loc();
      if (!(await l.count()) || !(await l.first().isVisible().catch(() => false))) continue;
      out(`   trying: ${what}`);
      await safeClick(l.first(), what);
      if (await summary.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)) return;
    }
    // Last app-native route: go to another sidebar page and come back with the sidebar.
    const other = page.getByRole('link', { name: 'Action Center', exact: true });
    if (await other.count()) {
      out('   trying: sidebar Action Center, then sidebar Workflows');
      await safeClick(other, 'sidebar Action Center');
      await page.waitForLoadState('load').catch(() => {});
      await safeClick(page.getByRole('link', { name: 'Workflows', exact: true }), 'sidebar Workflows');
      await summary.waitFor({ state: 'visible', timeout: 15000 });
      return;
    }
    throw new Error('could not get back to the list with the app navigation');
  };

  /** Opens the inspection workflow from the list through its own row's "Open workflow" control. */
  const openWorkflow = async () => {
    const count = await readCount();
    if (count !== EXPECTED_COUNT) throw new Stop(`the list count is ${count}, expected ${EXPECTED_COUNT}. Stopping; nothing was changed.`);
    const mine = view.locator('tbody tr').filter({ hasText: NAME });
    if ((await mine.count()) !== 1) throw new Stop(`expected exactly one row named ${NAME}, found ${await mine.count()}`);
    out(`List count ${count}; exactly one row named ${NAME}: ${(await mine.innerText()).replace(/\s+/g, ' ')}`);
    say(`open workflow ${NAME} through its own row's "Open workflow" control`);
    await safeClick(mine.getByTitle('Open workflow'), 'Open workflow (own row)');
    await page.waitForLoadState('load').catch(() => {});
    await view.getByRole('heading').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500); // inspection only: let the editor finish rendering before it is dumped
  };

  const phase = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      if (e instanceof Stop) throw e;
      failed = true;
      out(`\nPHASE FAILED: ${name}: ${String((e as Error).message ?? e).split('\n')[0]}`);
      await shot(page, `failed-${name.replace(/\W+/g, '-')}`);
    }
  };

  /**
   * Starting point of every step. The first call opens the list (once) and the workflow (once); later calls stay inside the
   * workflow: they only make sure the rule dialog is closed (Cancel) and the Trigger Rules tab is showing.
   */
  let inWorkflow = false;
  const start = async () => {
    if (!inWorkflow) {
      say('open the Workflows list');
      await page.goto(`${BASE_URL}${LIST_URL}`, { waitUntil: 'load' });
      await summary.waitFor({ state: 'visible', timeout: 25000 });
      const body = await page.locator('body').innerText().catch(() => '');
      if (/captcha|verification code|one-time|permission|access denied|session (has )?expired/i.test(body) || /login/i.test(new URL(page.url()).hostname)) {
        throw new Stop(`unexpected page (permission, verification or login): ${page.url()}`);
      }
      await openWorkflow();
      inWorkflow = true;
      return;
    }
    await closeRuleDialog();
    const tab = view.getByRole('tab', { name: /Trigger Rules/ });
    if (await tab.count()) await safeClick(tab, 'Trigger Rules tab');
  };

  // Observed 2026-12-15: "Add Rule" (Trigger Rules tab) opens a dialog "New Trigger Rule" with Rule name, Priority, Metric,
  // Plan owner, switches and numbers, and the buttons Cancel and Save Rule. The rule type is chosen through the Metric dropdown.
  const ruleDialog = () => view.getByRole('dialog');
  const openRuleDialog = async () => {
    say('click "Add Rule" on the Trigger Rules tab (opens the New Trigger Rule dialog; nothing is saved)');
    await safeClick(view.getByRole('button', { name: /Add Rule/ }).first(), 'Add Rule');
    await ruleDialog().waitFor({ state: 'visible', timeout: 10000 });
  };
  /** The dialog is always left with Cancel (never Save) at the end of a step, so the next step can navigate. */
  const closeRuleDialog = async () => {
    if (await ruleDialog().isVisible().catch(() => false)) {
      const cancel = ruleDialog().getByRole('button', { name: 'Cancel', exact: true });
      if (await cancel.count()) await safeClick(cancel, 'Cancel the rule dialog');
      await ruleDialog().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    }
  };
  const metricBox = () => ruleDialog().getByRole('combobox').nth(1);
  const chooseMetric = async (kind: RegExp, label: string) => {
    say(`open the Metric dropdown and choose "${label}"`);
    await metricBox().click();
    const option = view.getByRole('option', { name: kind }).first();
    await option.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    if (!(await option.count())) throw new Error(`metric option ${kind} not found in the Metric dropdown`);
    await option.click();
    await page.waitForTimeout(800); // inspection only: let the condition fields render
  };
  const formButton = () => ruleDialog().getByRole('button', { name: 'Save Rule', exact: true });
  const dropdowns = async (label: string) => {
    const boxes = ruleDialog().getByRole('combobox');
    const found: Record<string, string[]> = {};
    for (let n = 0; n < (await boxes.count()); n++) {
      if (!(await boxes.nth(n).isVisible())) continue;
      found[`dropdown #${n}`] = await optionsOf(page, view, boxes.nth(n)).catch((e) => [`(could not read: ${String(e.message).split('\n')[0]})`]);
    }
    log(`${label}: DROPDOWN OPTIONS (opened, nothing chosen)`, found);
  };
  const severity = () => ruleDialog().getByRole('spinbutton', { name: 'AI severity score' });
  /** Fills the required fields of an AI Submission Review rule, leaving severity and days at their defaults. */
  const fillAiRule = async (ruleName: string) => {
    await ruleDialog().getByRole('textbox', { name: /e\.g\. Food cost above/ }).fill(ruleName);
    await ruleDialog().getByRole('textbox', { name: /Evaluation instructions/ }).fill('AUTO-INSPECT: treat any failed question as serious and create a work item.');
    await ruleDialog().getByRole('combobox').nth(2).click(); // Entity scope (StoreForm): choose a form
    const form = view.getByRole('option', { name: 'General Audit', exact: true }).first();
    await form.waitFor({ state: 'visible', timeout: 5000 });
    await form.click();
  };

  try {
    for (const step of STEPS) {
      out(`\n######## STEP: ${step}`);
      if (step === 'editor') {
        await phase(step, async () => {
          await start();
          await dump(page, view, 'EDITOR (opened from the list)');
          await shot(page, 'editor-opened');
        });
      } else if (step === 'rule-types') {
        await phase(step, async () => {
          await start();
          await openRuleDialog();
          await dump(page, view, 'NEW TRIGGER RULE DIALOG (before choosing anything)');
          await dropdowns('NEW TRIGGER RULE');
          await shot(page, 'rule-types');
          await closeRuleDialog();
        });
      } else if (step === 'ai-form') {
        await phase(step, async () => {
          await start();
          await openRuleDialog();
          await chooseMetric(/AI Submission Review|AI Review|submission/i, 'AI Submission Review');
          await dump(page, view, 'AI SUBMISSION REVIEW FORM');
          await dropdowns('AI REVIEW FORM');
          await shot(page, 'ai-review-form');
          await closeRuleDialog();
        });
      } else if (step === 'ai-validation') {
        await phase(step, async () => {
          await start();
          const results: unknown[] = [];
          let n = 0;
          for (const value of ['-1', '101', 'abc']) {
            n++;
            if (!(await ruleDialog().isVisible().catch(() => false))) {
              await openRuleDialog();
              await chooseMetric(/AI Submission Review/i, 'AI Submission Review');
            }
            await fillAiRule(`AUTO-INSPECT rule V${n}`);
            const input = severity();
            say(`type "${value}" into the AI severity score field and record the validation`);
            await input.fill('').catch(() => {});
            await input.pressSequentially(value);
            const typed = await input.inputValue();
            await page.keyboard.press('Tab');
            const natural = await input.evaluate((e) => ({ type: (e as HTMLInputElement).type, min: (e as HTMLInputElement).min, max: (e as HTMLInputElement).max, validationMessage: (e as HTMLInputElement).validationMessage }));
            const inline = await messages(page, view);
            say(`click Save Rule with severity "${typed}" (rule name AUTO-INSPECT rule V${n}) and record the messages`);
            await safeClick(formButton(), `Save Rule (invalid value ${value})`);
            await page.waitForTimeout(1500); // inspection only: let a toast or message appear
            const afterClick = await messages(page, view);
            const formOpen = await ruleDialog().isVisible().catch(() => false);
            results.push({ value, typedInputValue: typed, inputAttributes: natural, messagesBeforeSave: inline, messagesAfterSaveClick: afterClick, ruleDialogStillOpen: formOpen });
            await shot(page, `severity-${value.replace(/\W/g, 'x')}`);
            if (!formOpen) out(`NOTE: the dialog closed after Save Rule with "${typed}": the rule was probably SAVED with that value (see the table dump below).`);
          }
          log('SEVERITY VALIDATION', results);
          await dump(page, view, 'TRIGGER RULES AFTER THE VALIDATION ATTEMPTS');
          await closeRuleDialog();
        });
      } else if (step === 'ai-save') {
        await phase(step, async () => {
          await start();
          await openRuleDialog();
          await chooseMetric(/AI Submission Review/i, 'AI Submission Review');
          await fillAiRule('AUTO-INSPECT rule A (50, 180)');
          say('save an AI Submission Review rule with the defaults severity 50 and days 180 (the case values)');
          out(`   severity=${await severity().inputValue()} days=${await ruleDialog().getByRole('spinbutton', { name: 'Days' }).inputValue()}`);
          await shot(page, 'ai-review-valid-before-save');
          await safeClick(formButton(), 'Save Rule (valid values)');
          await page.waitForTimeout(1500); // inspection only
          await dump(page, view, 'AFTER SAVING THE AI REVIEW RULE');
          await shot(page, 'ai-review-saved');
          await closeRuleDialog();
        });
      } else if (step === 'score-form') {
        await phase(step, async () => {
          await start();
          await openRuleDialog();
          await chooseMetric(/Score\s*%/i, 'Score %');
          await dump(page, view, 'SCORE % FORM');
          await dropdowns('SCORE % FORM');
          await shot(page, 'score-form');
          await closeRuleDialog();
        });
      } else if (step === 'score') {
        await phase(step, async () => {
          await start();
          await openRuleDialog();
          await chooseMetric(/Score\s*%/i, 'Score %');
          await ruleDialog().getByRole('textbox', { name: /e\.g\. Food cost above/ }).fill('AUTO-INSPECT rule B (score <= 80)');
          say('choose the operator "less or equal", value 80 and a form, then save the Score % rule (the case values)');
          await ruleDialog().getByRole('combobox').nth(2).click(); // Condition operator
          await view.getByRole('option', { name: /less or equal/ }).first().click();
          await ruleDialog().getByRole('spinbutton').first().fill('80'); // Value
          await ruleDialog().getByRole('combobox').nth(3).click(); // Entity scope (StoreForm)
          const form = view.getByRole('option', { name: 'General Audit', exact: true }).first();
          await form.waitFor({ state: 'visible', timeout: 5000 });
          await form.click();
          await shot(page, 'score-filled');
          await safeClick(formButton(), 'Save Rule (Score % <= 80)');
          await page.waitForTimeout(1500); // inspection only
          await dump(page, view, 'AFTER SAVING THE SCORE % RULE');
          await shot(page, 'score-saved');
          await closeRuleDialog();
        });
      } else if (step === 'reopen') {
        await phase(step, async () => {
          await closeRuleDialog();
          await backToList();
          await openWorkflow();
          await dump(page, view, 'EDITOR AFTER CLOSING AND REOPENING', 240);
          await shot(page, 'reopened');
        });
      }
    }
    out(`\nDone. Workflow inspected: ${NAME}. List count ${EXPECTED_COUNT} (17 before the inspection workflow + 1).${failed ? ' Some steps failed (see PHASE FAILED above).' : ''}`);
  } catch (e) {
    out(`\nSTOP: ${redact(String((e as Error).message ?? e).split('\n')[0])}`);
    out('The browser stays open. Nothing was retried or cleaned up.');
    process.exitCode = 3;
  }
  await waitSignal(`Browser left open. Press Enter in the terminal, or create ${CONTINUE_FILE.split(path.sep).join('/')}, to close it.`);
  await browser.close();
}

main().catch((e) => {
  out(redact(String(e?.stack ?? e)));
  process.exit(1);
});
