import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { assertionsOf, checkHeal, crossCheckReport, loadTree, titlesOf, type FileMap } from '../../utils/heal-check';
import { compareClassMembersHeal } from '../../utils/pageobjects';
import { validateHealReport } from '../../utils/reports';

/**
 * Heal-check rules, one block per rule. FABRICATED sources (case 900001, area "sample-area"): nothing here comes from the
 * real tests or pages. `before` is the sample project; each test changes one file the way a healer might.
 */
const TEST = 'tests/sample-area/sample.spec.ts';
const OTHER = 'tests/sample-area/other.spec.ts';
const PAGE = 'pages/sample-area/SamplePage.ts';
const REPORT = 'reports/heal/TC-900001.json';

const testSrc = `import { test, expect } from '@playwright/test';
import { SamplePage } from '../../pages/sample-area/SamplePage';

// source: TC-900001 rev 2 hash abcdef12
test('[TC-900001] Sample title', async ({ page }) => {
  const sample = new SamplePage(page);
  await sample.open();
  await expect(sample.heading).toBeVisible();
  await expect(sample.message).toHaveText('Saved');
});
`;
const otherSrc = `import { test, expect } from '@playwright/test';
import { SamplePage } from '../../pages/sample-area/SamplePage';

// source: TC-900002 rev 1 hash 11112222
test('[TC-900002] Other title', async ({ page }) => {
  const sample = new SamplePage(page);
  await sample.open();
  await sample.save('a');
  await expect(sample.message).toBeVisible();
});
`;
const pageSrc = `import { type Locator, type Page } from '@playwright/test';

export class SamplePage {
  readonly heading: Locator;
  readonly message: Locator;
  constructor(private readonly page: Page) {
    this.heading = page.getByText('Sample');
    this.message = page.getByText('Saved');
  }
  async open() {
    await this.page.goto('/x');
  }
  async save(name: string) {
    await this.page.getByText('Save').click();
  }
  async unused() {
    await this.page.goto('/unused');
  }
}
`;
const BEFORE: FileMap = new Map([
  [TEST, testSrc],
  [OTHER, otherSrc],
  [PAGE, pageSrc],
  ['utils/helper.ts', 'export const x = 1;\n'],
  ['specs/900000/TC-900001.md', '# case\n'],
]);

const heal = (changes: Record<string, string | null>, caseId = 900001) => {
  const after: FileMap = new Map(BEFORE);
  for (const [f, v] of Object.entries(changes)) {
    if (v === null) after.delete(f);
    else after.set(f, v);
  }
  return checkHeal({ caseId, before: BEFORE, after });
};
const rules = (changes: Record<string, string | null>) => [...new Set(heal(changes).problems.map((p) => p.rule))].sort();
const sub = (src: string, from: string, to: string) => {
  expect(src.includes(from), `fixture contains "${from}"`).toBe(true);
  return src.replace(from, () => to);
};

test.describe('allowed heals (no problems)', () => {
  test('nothing changed', () => expect(heal({}).problems).toEqual([]));
  test('a locator changed in the page object', () => {
    const r = heal({ [PAGE]: sub(pageSrc, "page.getByText('Saved')", "page.getByRole('status', { name: 'Saved' })") });
    expect(r.problems).toEqual([]);
    expect(r.changedCode).toEqual([PAGE]);
  });
  test('a wait on a condition added to the page object and to the test', () => {
    const p = sub(pageSrc, "await this.page.goto('/x');", "await this.page.goto('/x');\n    await this.heading.waitFor({ state: 'visible' });");
    const t = sub(testSrc, 'await sample.open();', "await sample.open();\n  await expect(sample.heading).toBeVisible({ timeout: 15000 });".replace(', { timeout: 15000 }', ''));
    expect(heal({ [PAGE]: p, [TEST]: t }).problems).toEqual([]);
  });
  test('the page object extended with new members and a new constructor statement', () => {
    const p = sub(sub(pageSrc, '  readonly message: Locator;', '  readonly message: Locator;\n  readonly extra: Locator;'), "    this.message = page.getByText('Saved');", "    this.message = page.getByText('Saved');\n    this.extra = page.getByRole('alert');") + '';
    expect(heal({ [PAGE]: sub(p, '  async unused() {', '  async added() {\n    await this.page.goto("/added");\n  }\n  async unused() {') }).problems).toEqual([]);
  });
  test('an assertion added (never removed) and a locator changed inside an unused member', () => {
    expect(heal({ [TEST]: sub(testSrc, "await expect(sample.message).toHaveText('Saved');", "await expect(sample.message).toHaveText('Saved');\n  await expect(sample.heading).toBeVisible();") }).problems).toEqual([]);
    expect(heal({ [PAGE]: sub(pageSrc, "'/unused'", "'/unused2'") }).problems).toEqual([]);
  });
  test('a member used only by the case under repair may be removed here (typecheck catches a broken test)', () => {
    expect(heal({ [PAGE]: sub(sub(pageSrc, '  readonly heading: Locator;\n', ''), "    this.heading = page.getByText('Sample');\n", '') }).problems.map((p) => p.rule)).toEqual([]);
  });
  test('the heal report and a bug draft of the case may be written', () => {
    expect(heal({ [REPORT]: '{}', 'bugs/TC-900001.md': '# bug', 'bugs/TC-900001-blank-name.md': '# bug' }).problems).toEqual([]);
  });
});

test.describe('rule: assertion-changed', () => {
  const T = (from: string, to: string) => ({ [TEST]: sub(testSrc, from, to) });
  test('an assertion removed', () => expect(rules(T("  await expect(sample.message).toHaveText('Saved');\n", ''))).toEqual(['assertion-changed']));
  test('the expected value changed', () => expect(rules(T("toHaveText('Saved')", "toHaveText('Saved!')"))).toEqual(['assertion-changed']));
  test('the matcher changed', () => expect(rules(T('toBeVisible()', 'toBeAttached()'))).toEqual(['assertion-changed']));
  test('the subject changed', () => expect(rules(T('expect(sample.heading)', 'expect(sample.message)'))).toEqual(['assertion-changed']));
  test('an option such as a timeout added to the matcher', () => expect(rules(T('toBeVisible()', 'toBeVisible({ timeout: 100 })'))).toEqual(['assertion-changed']));
  test('negated: not added', () => expect(rules(T('expect(sample.heading).toBeVisible()', 'expect(sample.heading).not.toBeVisible()'))).toEqual(['assertion-changed']));
  test('await dropped', () => expect(rules(T('await expect(sample.heading)', 'expect(sample.heading)'))).toEqual(['assertion-changed']));
  test('failure swallowed with .catch', () => expect(rules(T('await expect(sample.heading).toBeVisible();', 'await expect(sample.heading).toBeVisible().catch(() => {});'))).toEqual(['assertion-changed']));
  test('wrapped in an if', () => expect(rules(T('  await expect(sample.heading).toBeVisible();', '  if (await sample.heading.count()) {\n    await expect(sample.heading).toBeVisible();\n  }'))).toEqual(['assertion-changed']));
  test('wrapped in try/catch', () => expect(rules(T('  await expect(sample.heading).toBeVisible();', '  try {\n    await expect(sample.heading).toBeVisible();\n  } catch {}'))).toEqual(['assertion-changed']));
  test('commented out', () => expect(rules(T('  await expect(sample.heading).toBeVisible();', '  // await expect(sample.heading).toBeVisible();'))).toEqual(['assertion-changed']));
  test('an assertion removed from a page object', () => {
    const p = sub(pageSrc, "await this.page.goto('/x');", "await this.page.goto('/x');\n    await expect(this.heading).toBeVisible();");
    const before = new Map(BEFORE).set(PAGE, p);
    const after = new Map(before).set(PAGE, pageSrc);
    expect(checkHeal({ caseId: 900001, before, after }).problems.map((x) => x.rule)).toContain('assertion-changed');
  });
  test('formatting and comments alone are not a change', () => {
    const t = sub(testSrc, "await expect(sample.message).toHaveText('Saved');", "// a comment\n  await expect(\n    sample.message,\n  ).toHaveText('Saved');");
    expect(heal({ [TEST]: t }).problems).toEqual([]);
  });
  test('assertionsOf lists chains in order, with await and context', () => {
    const list = assertionsOf(testSrc);
    expect(list).toEqual(["await expect(sample.heading).toBeVisible()", "await expect(sample.message).toHaveText('Saved')"]);
  });
});

test.describe('rule: test-skip-added', () => {
  for (const [name, from, to] of [
    ['test.skip', "test('[TC-900001]", "test.skip('[TC-900001]"],
    ['test.fixme', "test('[TC-900001]", "test.fixme('[TC-900001]"],
    ['test.only', "test('[TC-900001]", "test.only('[TC-900001]"],
  ]) {
    test(`${name} added`, () => expect(rules({ [TEST]: sub(testSrc, from, to) })).toContain('test-skip-added'));
  }
  test('test.skip(condition) inside the test, test.fail and testInfo.skip', () => {
    expect(rules({ [TEST]: sub(testSrc, 'const sample =', "test.skip(!page, 'no page');\n  const sample =") })).toContain('test-skip-added');
    expect(rules({ [TEST]: sub(testSrc, 'const sample =', 'test.fail();\n  const sample =') })).toContain('test-skip-added');
    expect(rules({ [TEST]: sub(testSrc, 'const sample =', 'test.info().skip();\n  testInfo.skip();\n  const sample =') })).toContain('test-skip-added');
  });
  test('a comment that mentions test.skip is not an addition', () => expect(rules({ [TEST]: sub(testSrc, 'const sample =', '// never test.skip here\n  const sample =') })).toEqual([]));
});

test.describe('rule: source-comment-changed', () => {
  test('the hash altered', () => expect(rules({ [TEST]: sub(testSrc, 'hash abcdef12', 'hash 00000000') })).toEqual(['source-comment-changed']));
  test('the rev altered', () => expect(rules({ [TEST]: sub(testSrc, 'rev 2', 'rev 3') })).toEqual(['source-comment-changed']));
  test('the comment removed', () => expect(rules({ [TEST]: sub(testSrc, '// source: TC-900001 rev 2 hash abcdef12\n', '') })).toContain('source-comment-changed'));
  test('a second source comment added', () => expect(rules({ [TEST]: sub(testSrc, 'test(', '// source: TC-900001 rev 2 hash abcdef12\ntest(') })).toEqual(['source-comment-changed']));
});

test.describe('rule: title-changed', () => {
  test('the test title changed', () => expect(rules({ [TEST]: sub(testSrc, 'Sample title', 'Another title') })).toEqual(['title-changed']));
  test('the case id in the title changed', () => expect(rules({ [TEST]: sub(testSrc, '[TC-900001]', '[TC-900009]') })).toEqual(['title-changed']));
  test('a second test added', () => expect(rules({ [TEST]: testSrc + "test('[TC-900001] Copy', async () => {});\n" })).toEqual(['title-changed']));
  test('a describe title changed', () => {
    const before = new Map(BEFORE).set(TEST, sub(testSrc, 'test(\'[TC-900001]', "test.describe('Group', () => {});\ntest('[TC-900001]"));
    const after = new Map(before).set(TEST, (before.get(TEST) as string).replace('Group', 'Other group'));
    expect(checkHeal({ caseId: 900001, before, after }).problems.map((p) => p.rule)).toEqual(['title-changed']);
  });
  test('test.step titles are free', () => expect(heal({ [TEST]: sub(testSrc, 'await sample.open();', "await test.step('Open it', async () => {\n    await sample.open();\n  });") }).problems).toEqual([]));
  test('titlesOf', () => expect(titlesOf(testSrc)).toEqual(["test: '[TC-900001] Sample title'"]));
});

test.describe('rule: hard-wait-added', () => {
  test('waitForTimeout in the test', () => expect(rules({ [TEST]: sub(testSrc, 'await sample.open();', 'await sample.open();\n  await page.waitForTimeout(500);') })).toEqual(['hard-wait-added']));
  test('waitForTimeout(0) and a variable time', () => {
    expect(rules({ [PAGE]: sub(pageSrc, "await this.page.goto('/x');", "await this.page.goto('/x');\n    await this.page.waitForTimeout(0);") })).toEqual(['hard-wait-added']);
    expect(rules({ [PAGE]: sub(pageSrc, "await this.page.goto('/x');", "await this.page.goto('/x');\n    await this.page.waitForTimeout(ms);") })).toEqual(['hard-wait-added']);
  });
  test('setTimeout, sleep and page.pause', () => {
    expect(rules({ [PAGE]: sub(pageSrc, "await this.page.goto('/x');", "await new Promise((r) => setTimeout(r, 500));") })).toEqual(['hard-wait-added']);
    expect(rules({ [PAGE]: sub(pageSrc, "await this.page.goto('/x');", 'await sleep(500);') })).toEqual(['hard-wait-added']);
    expect(rules({ [PAGE]: sub(pageSrc, "await this.page.goto('/x');", 'await this.page.pause();') })).toEqual(['hard-wait-added']);
  });
  test('waits on a condition are fine', () => {
    const p = sub(pageSrc, "await this.page.goto('/x');", "await this.page.goto('/x');\n    await this.page.waitForLoadState('domcontentloaded');\n    await this.page.waitForFunction(() => true);\n    await this.page.waitForResponse('**/x');");
    expect(heal({ [PAGE]: p }).problems).toEqual([]);
  });
  test('a wait that was already there is not an addition', () => {
    const before = new Map(BEFORE).set(PAGE, sub(pageSrc, "await this.page.goto('/x');", 'await this.page.waitForTimeout(1);'));
    expect(checkHeal({ caseId: 900001, before, after: new Map(before) }).problems).toEqual([]);
  });
});

test.describe('rule: path-not-allowed and file-removed', () => {
  test('a shared helper changed', () => expect(rules({ 'utils/helper.ts': 'export const x = 2;\n' })).toEqual(['path-not-allowed']));
  test('another test changed', () => expect(rules({ [OTHER]: otherSrc + '\n// x\nconst y = 1;\n' })).toEqual(['path-not-allowed']));
  test('a spec changed', () => expect(rules({ 'specs/900000/TC-900001.md': '# changed\n' })).toEqual(['path-not-allowed']));
  test('a new page object added', () => expect(rules({ 'pages/sample-area/NewPage.ts': 'export class NewPage {}\n' })).toEqual(['path-not-allowed']));
  test('a new file next to the test', () => expect(rules({ 'tests/sample-area/copy.spec.ts': testSrc })).toContain('path-not-allowed'));
  test('config and package.json changed', () => {
    const before = new Map(BEFORE).set('package.json', '{}').set('config/policy.json', '{}');
    const after = new Map(before).set('package.json', '{"a":1}').set('config/policy.json', '{"a":1}');
    expect(checkHeal({ caseId: 900001, before, after }).problems.map((p) => p.file)).toEqual(['config/policy.json', 'package.json']);
  });
  test('look-alike report and bug names', () => {
    for (const f of ['reports/heal/TC-9000011.json', 'reports/heal/TC-900002.json', 'reports/verify/TC-900001.json', 'bugs/TC-9000011.md', 'bugs/TC-900001abc.md', 'bugs/notes.md', 'bugs/sub/TC-900001.md']) {
      expect(rules({ [f]: 'x' }), f).toEqual(['path-not-allowed']);
    }
  });
  test('a file removed', () => expect(rules({ 'utils/helper.ts': null })).toEqual(['path-not-allowed']));
  test('the test file or the page object removed', () => {
    expect(rules({ [PAGE]: null })).toEqual(['file-removed']);
    expect(rules({ [TEST]: null })).toEqual(['file-removed']);
  });
  test('line endings alone are not a change', () => expect(heal({ [PAGE]: pageSrc.replace(/\n/g, '\r\n'), 'utils/helper.ts': 'export const x = 1;\r\n' }).problems).toEqual([]));
});

test.describe('rule: page-object-member (member used by another test)', () => {
  const P = (from: string, to: string) => ({ [PAGE]: sub(pageSrc, from, to) });
  test('a used method removed', () => expect(rules(P('  async open() {\n    await this.page.goto(\'/x\');\n  }\n', ''))).toEqual(['page-object-member']));
  test('a used method renamed', () => expect(rules(P('async open()', 'async openIt()'))).toEqual(['page-object-member']));
  test('a used method gets another parameter list', () => {
    expect(rules(P('async save(name: string)', 'async save(name: string, more: string)'))).toEqual(['page-object-member']);
    expect(rules(P('async save(name: string)', 'async save()'))).toEqual(['page-object-member']);
    expect(rules(P('async save(name: string)', 'async save(label: string)'))).toEqual(['page-object-member']);
    expect(rules(P('async save(name: string)', 'async save(name: number)'))).toEqual(['page-object-member']);
  });
  test('a used method gets a return type, becomes static or private', () => {
    expect(rules(P('async save(name: string) {', 'async save(name: string): Promise<void> {'))).toEqual(['page-object-member']);
    expect(rules(P('async open()', 'static async open()'))).toEqual(['page-object-member']);
    expect(rules(P('async open()', 'private async open()'))).toEqual(['page-object-member']);
  });
  test('a used property removed, renamed or re-typed', () => {
    expect(rules(P('  readonly message: Locator;\n', '')) ).toContain('page-object-member');
    expect(rules(P('readonly message: Locator;', 'readonly msg: Locator;'))).toContain('page-object-member');
    expect(rules(P('readonly message: Locator;', 'readonly message: Locator | null;'))).toContain('page-object-member');
  });
  test('the constructor parameters changed while another test creates the class', () => {
    expect(rules(P('constructor(private readonly page: Page)', 'constructor(private readonly page: Page, extra: string)'))).toEqual(['page-object-member']);
  });
  test('the class removed or renamed, or its header changed', () => {
    expect(rules(P('export class SamplePage {', 'export class SamplePage2 {'))).toContain('page-object-member');
    expect(rules(P('export class SamplePage {', 'export class SamplePage extends Base {'))).toContain('page-object-member');
  });
  test('a member NOT used by another test may be changed or removed', () => {
    expect(heal(P('  async unused() {\n    await this.page.goto(\'/unused\');\n  }\n', '')).problems).toEqual([]);
    expect(heal(P('async unused()', 'async unused(a: string)')).problems).toEqual([]);
  });
  test('a used member keeps its signature while its body changes', () => {
    expect(heal(P("await this.page.getByText('Save').click();", "await this.page.getByRole('button', { name: 'Save' }).click();")).problems).toEqual([]);
    expect(heal(P("page.getByText('Sample')", "page.getByRole('heading')")).problems).toEqual([]);
  });
  test('a member used by an unrelated test (another page) does not count', () => {
    const before = new Map(BEFORE).set(OTHER, otherSrc.replace('../../pages/sample-area/SamplePage', '../../pages/sample-area/NoPage').replace('SamplePage', 'NoPage')).set('pages/sample-area/NoPage.ts', 'export class NoPage { constructor(p: unknown) {} open() {} save(a: string) {} }\n');
    const after = new Map(before).set(PAGE, sub(pageSrc, 'async open()', 'async openIt()'));
    expect(checkHeal({ caseId: 900001, before, after }).problems).toEqual([]);
  });
  test('compareClassMembersHeal on its own', () => {
    const used = (_c: string, m: string) => m === 'open';
    expect(compareClassMembersHeal(pageSrc, pageSrc.replace('async open()', 'async openIt()'), 'x.ts', used).map((p) => p.member)).toEqual(['SamplePage.open']);
    expect(compareClassMembersHeal(pageSrc, pageSrc.replace('async save(name: string)', 'async save()'), 'x.ts', used)).toEqual([]);
  });
});

test.describe('other problems', () => {
  test('a syntax error in a changed file', () => expect(rules({ [PAGE]: pageSrc + '\nexport class {{{' })).toContain('syntax-error'));
  test('no test for the case', () => {
    const r = heal({}, 900099);
    expect(r.problems.map((p) => p.rule)).toEqual(['test-not-found']);
  });
  test('two tests cite the case: not found (ambiguous)', () => {
    const before = new Map(BEFORE).set('tests/sample-area/dup.spec.ts', testSrc);
    expect(checkHeal({ caseId: 900001, before, after: before }).problems.map((p) => p.rule)).toEqual(['test-not-found']);
  });
  test('the page objects of the case are the ones its test imports', () => {
    expect(heal({}).pageFiles).toEqual([PAGE]);
  });
});

test.describe('report cross-check', () => {
  const good = {
    step: 'heal', version: 1, caseId: 900001, testFile: TEST, healedAt: '2030-01-01T10:10:00.000Z', basedOnVerify: 'reports/verify/TC-900001.json',
    classification: 'LOCATOR_OR_WAIT', attempt: 1, diagnosis: 'The text matched two elements.', evidence: ['reports/verify/TC-900001.json'],
    filesChanged: [PAGE], changes: [{ file: PAGE, kind: 'locator', before: 'a', after: 'b', reason: 'c' }], assertionsChanged: false, outcome: 'edited',
  };
  const cc = (report: unknown, changedCode: string[]) => crossCheckReport({ caseId: 900001, report, changedCode, validate: validateHealReport }).map((p) => p.rule);
  test('a matching report is fine; no report and no change is fine', () => {
    expect(cc(good, [PAGE])).toEqual([]);
    expect(cc(undefined, [])).toEqual([]);
  });
  test('files changed without a report', () => expect(cc(undefined, [PAGE])).toEqual(['report-missing']));
  test('an invalid report', () => expect(cc({ ...good, assertionsChanged: true }, [PAGE])).toContain('report-invalid'));
  test('another case id', () => expect(cc({ ...good, caseId: 900002 }, [PAGE])).toContain('report-mismatch'));
  test('a classification that may not edit, while files changed', () => {
    const r = { ...good, classification: 'APP_DIFFERS_FROM_CASE', outcome: 'bug-draft', bugDraft: 'bugs/TC-900001.md', filesChanged: [], changes: [] };
    expect(cc(r, [PAGE])).toContain('report-mismatch');
    expect(cc(r, [])).toEqual([]);
  });
  test('filesChanged differs from the real diff', () => {
    expect(cc(good, [PAGE, TEST])).toContain('report-mismatch');
    expect(cc({ ...good, filesChanged: [TEST], changes: [{ ...good.changes[0], file: TEST }] }, [PAGE])).toContain('report-mismatch');
  });
});

test.describe('loadTree', () => {
  test('reads watched folders only, with posix relative paths', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heal-tree-'));
    const put = (rel: string, text: string) => {
      const f = path.join(dir, ...rel.split('/'));
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, text);
    };
    put('tests/a/x.spec.ts', 'a');
    put('pages/P.ts', 'b');
    put('package.json', '{}');
    put('.env', 'SECRET=1');
    put('.auth/user.json', '{}');
    put('test-results/x.txt', 'x');
    put('node_modules/m/index.js', 'x');
    put('tests/node_modules/m.js', 'x');
    expect([...loadTree(dir).keys()].sort()).toEqual(['package.json', 'pages/P.ts', 'tests/a/x.spec.ts']);
  });
});
