import { test, expect } from '@playwright/test';
import { checkPageObjects, compareClassMembers } from '../../utils/pageobjects';

// FABRICATED page-object sources: class, member and file names are invented for these tests.
const BASE = `
import { expect, type Locator, type Page } from '@playwright/test';

/** Sample page. */
export class SamplePage {
  readonly saveButton: Locator;
  static readonly PATH = '/sample';
  private count = 0;

  constructor(private readonly page: Page) {
    this.saveButton = page.getByRole('button', { name: 'Save' });
  }

  async goto() {
    await this.page.goto(SamplePage.PATH);
    await expect(this.saveButton).toBeVisible();
  }

  async rows(): Promise<number> {
    return this.page.getByRole('row').count();
  }

  get title(): string {
    return 'Sample';
  }
}
`;
const problems = (after: string, before = BASE) => compareClassMembers(before, after, 'pages/sample/SamplePage.ts');
const messages = (after: string, before = BASE) => problems(after, before).map((p) => `${p.member}: ${p.message}`);

test.describe('allowed (additive) changes', () => {
  test('identical source', () => expect(problems(BASE)).toEqual([]));

  test('comments and formatting only', () => {
    const after = BASE.replace('/** Sample page. */', '// reformatted\n').replace("{ name: 'Save' }", "{\n      name: 'Save', // a comment\n    }").replace('async goto() {', 'async   goto()   {');
    expect(problems(after)).toEqual([]);
  });

  test('new members: a property, a method, a getter and a static', () => {
    const after = BASE.replace('private count = 0;', "private count = 0;\n  readonly cancelButton: Locator;\n  static readonly TITLE = 'x';").replace('  get title()', "  async cancel() {\n    await this.cancelButton.click();\n  }\n\n  get title()");
    expect(problems(after)).toEqual([]);
  });

  test('the constructor gains statements (a new locator assignment) and keeps the old ones in order', () => {
    const after = BASE.replace('readonly saveButton: Locator;', 'readonly saveButton: Locator;\n  readonly cancelButton: Locator;').replace(
      "    this.saveButton = page.getByRole('button', { name: 'Save' });",
      "    this.cancelButton = page.getByRole('button', { name: 'Cancel' });\n    this.saveButton = page.getByRole('button', { name: 'Save' });\n    this.cancelButton = this.cancelButton.first();",
    );
    expect(problems(after)).toEqual([]);
  });

  test('a new class and a new import in the same file', () => {
    expect(problems(BASE + "\nexport class OtherPage {\n  async go() {}\n}\n")).toEqual([]);
    expect(problems("import { x } from './x';\n" + BASE)).toEqual([]);
  });

  test('an empty before (a class added to an empty file)', () => expect(compareClassMembers('', BASE)).toEqual([]));
});

test.describe('rejected changes', () => {
  test('a removed method', () => {
    expect(messages(BASE.replace(/  async rows\(\)[\s\S]*?\n  }\n/, ''))).toEqual(['SamplePage.rows: removed or renamed']);
  });
  test('a renamed method (a removal plus a new member)', () => {
    expect(messages(BASE.replace('async rows()', 'async rowCount()'))).toEqual(['SamplePage.rows: removed or renamed']);
  });
  test('a removed property and a renamed property', () => {
    expect(messages(BASE.replace('  readonly saveButton: Locator;\n', '').replace("    this.saveButton = page.getByRole('button', { name: 'Save' });\n", ''))[0]).toMatch(/SamplePage\.saveButton: removed or renamed/);
    expect(messages(BASE.replace(/saveButton/g, 'submitButton')).join()).toMatch(/SamplePage\.saveButton: removed or renamed/);
  });
  test('a changed method body', () => {
    expect(messages(BASE.replace('await this.page.goto(SamplePage.PATH);', "await this.page.goto('/other');"))).toEqual(['SamplePage.goto: body, type or signature changed']);
  });
  test('a statement added inside an existing method body', () => {
    expect(messages(BASE.replace('await expect(this.saveButton).toBeVisible();', 'await expect(this.saveButton).toBeVisible();\n    await expect(this.saveButton).toBeEnabled();'))).toEqual(['SamplePage.goto: body, type or signature changed']);
  });
  test('a changed signature: parameter, return type, async', () => {
    expect(messages(BASE.replace('async goto()', 'async goto(path: string)')).join()).toMatch(/SamplePage\.goto: body, type or signature changed/);
    expect(messages(BASE.replace('Promise<number>', 'Promise<string>')).join()).toMatch(/SamplePage\.rows: body, type or signature changed/);
    expect(messages(BASE.replace('async rows()', 'rows()')).join()).toMatch(/SamplePage\.rows/);
  });
  test('a changed property type, initializer or modifier', () => {
    expect(messages(BASE.replace('readonly saveButton: Locator;', 'readonly saveButton: Locator | null;')).join()).toMatch(/SamplePage\.saveButton/);
    expect(messages(BASE.replace('private count = 0;', 'private count = 1;')).join()).toMatch(/SamplePage\.count/);
    expect(messages(BASE.replace('private count = 0;', 'public count = 0;')).join()).toMatch(/SamplePage\.count/);
    expect(messages(BASE.replace('readonly saveButton: Locator;', 'saveButton: Locator;')).join()).toMatch(/SamplePage\.saveButton/);
  });
  test('a static member made an instance member counts as a removal', () => {
    expect(messages(BASE.replace('static readonly PATH', 'readonly PATH').replace('SamplePage.PATH', 'this.PATH')).join()).toMatch(/SamplePage\.static PATH: removed or renamed/);
  });
  test('a changed getter', () => {
    expect(messages(BASE.replace("return 'Sample';", "return 'Other';")).join()).toMatch(/SamplePage\.get title: body, type or signature changed/);
  });
  test('constructor: a statement changed, removed or reordered, or parameters changed', () => {
    expect(messages(BASE.replace("{ name: 'Save' }", "{ name: 'Submit' }")).join()).toMatch(/SamplePage\.constructor: an existing constructor statement/);
    expect(messages(BASE.replace("    this.saveButton = page.getByRole('button', { name: 'Save' });\n", '')).join()).toMatch(/constructor: an existing constructor statement was removed/);
    const two = BASE.replace("    this.saveButton = page.getByRole('button', { name: 'Save' });", "    this.saveButton = page.getByRole('button', { name: 'Save' });\n    this.other = 1;");
    const swapped = two.replace("    this.saveButton = page.getByRole('button', { name: 'Save' });\n    this.other = 1;", "    this.other = 1;\n    this.saveButton = page.getByRole('button', { name: 'Save' });");
    expect(messages(swapped, two).join()).toMatch(/reordered/);
    expect(messages(BASE.replace('private readonly page: Page', 'private readonly page: Page, extra: number')).join()).toMatch(/constructor modifiers or parameters changed/);
    expect(messages(BASE.replace('private readonly page: Page', 'readonly page: Page')).join()).toMatch(/constructor modifiers or parameters changed/);
  });
  test('the class removed or renamed, export removed, extends added', () => {
    expect(messages('export class Other {}')).toEqual(['SamplePage: class removed or renamed']);
    expect(messages(BASE.replace('export class SamplePage', 'class SamplePage')).join()).toMatch(/SamplePage: class declaration changed/);
    expect(messages(BASE.replace('class SamplePage {', 'class SamplePage extends Base {')).join()).toMatch(/class declaration changed/);
  });
  test('every problem is listed, with the file', () => {
    const after = BASE.replace('async rows()', 'async rowCount()').replace("return 'Sample';", "return 'Other';");
    const p = problems(after);
    expect(p).toHaveLength(2);
    expect(p.every((x) => x.file === 'pages/sample/SamplePage.ts')).toBe(true);
  });
});

test.describe('checkPageObjects over several files', () => {
  const head = new Map([['pages/a/A.ts', BASE], ['pages/a/B.ts', BASE]]);
  test('a new file is fine, an untouched file is fine', () => {
    const after = new Map([...head, ['pages/a/New.ts', 'export class New {}']]);
    expect(checkPageObjects(after, head)).toEqual([]);
  });
  test('a removed file is a problem; a changed file names its file and member', () => {
    const after = new Map([['pages/a/A.ts', BASE.replace('async rows()', 'async rowCount()')]]);
    const p = checkPageObjects(after, head);
    expect(p.map((x) => `${x.file} ${x.member}`).sort()).toEqual(['pages/a/A.ts SamplePage.rows', 'pages/a/B.ts (file)']);
  });
});
