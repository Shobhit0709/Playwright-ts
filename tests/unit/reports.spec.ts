import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  findSecrets,
  validateGenerateReport,
  validateHealReport,
  validateVerifyReport,
  verdictFor,
  type GenerateReport,
  type HealReport,
  type VerifyReport,
} from '../../utils/reports';
import { uniqueName } from '../../utils/unique-name';

// FABRICATED sample reports: ids, hashes, paths, times and messages are invented for these tests and come from no real run.
const generate = (): GenerateReport => ({
  step: 'generate',
  version: 1,
  caseId: 900001,
  suite: 900000,
  rev: 2,
  hash8: 'abcdef12',
  readiness: 'READY',
  generatedAt: '2030-01-01T10:00:00.000Z',
  status: 'generated',
  files: { test: 'tests/sample/sample.spec.ts', page: 'pages/sample/SamplePage.ts' },
  testTitle: '[TC-900001] Sample case title',
  policyFindings: [],
  notes: ['Assumed the first location in the list.'],
  openQuestions: [],
});
const run = (n: number, status: 'passed' | 'failed' = 'passed') =>
  status === 'passed'
    ? { run: n, status, durationMs: 4000 }
    : { run: n, status, durationMs: 9000, errorMessage: 'Expected visible, element not found', tracePath: `test-results/sample-${n}/trace.zip` };
const verify = (): VerifyReport => ({
  step: 'verify',
  version: 1,
  caseId: 900001,
  testFile: 'tests/sample/sample.spec.ts',
  verifiedAt: '2030-01-01T10:05:00.000Z',
  requiredRuns: 3,
  runs: [run(1), run(2), run(3)],
  verdict: 'PASS',
  policyFindings: [],
});
const heal = (): HealReport => ({
  step: 'heal',
  version: 1,
  caseId: 900001,
  testFile: 'tests/sample/sample.spec.ts',
  healedAt: '2030-01-01T10:10:00.000Z',
  basedOnVerify: 'reports/verify/TC-900001.json',
  changes: [{ file: 'pages/sample/SamplePage.ts', kind: 'locator', before: "getByText('Save')", after: "getByRole('button', { name: 'Save' })", reason: 'Text matched two elements' }],
  assertionsChanged: false,
  outcome: 'fixed',
  reverify: 'reports/verify/TC-900001.json',
});

test.describe('generate report', () => {
  test('valid sample passes', () => expect(validateGenerateReport(generate())).toEqual([]));
  test('only READY cases', () => {
    const r = { ...generate(), readiness: 'NEEDS_CLARIFICATION' };
    expect(validateGenerateReport(r).join()).toMatch(/only READY/);
  });
  test('skipped needs a reason; generated needs no findings', () => {
    expect(validateGenerateReport({ ...generate(), status: 'skipped' }).join()).toMatch(/reason is required/);
    const f = { rule: 'hard-wait', file: 'tests/x.ts', line: 3, text: 'waitForTimeout(5)' };
    expect(validateGenerateReport({ ...generate(), policyFindings: [f] }).join()).toMatch(/no policy findings/);
  });
  test('title must carry the same case id; absolute and parent paths are rejected', () => {
    expect(validateGenerateReport({ ...generate(), testTitle: '[TC-1] Other' }).join()).toMatch(/same case id/);
    expect(validateGenerateReport({ ...generate(), files: { test: 'C:/abs/x.spec.ts', page: null } }).join()).toMatch(/relative/);
    expect(validateGenerateReport({ ...generate(), files: { test: '../x.spec.ts', page: null } }).join()).toMatch(/relative/);
  });
  test('skipped with open questions: no test file, no title, questions recorded', () => {
    const r = { ...generate(), status: 'skipped', reason: 'Open questions', files: { test: null, page: null }, testTitle: null, openQuestions: ['Which location is used in step 3?'] };
    expect(validateGenerateReport(r)).toEqual([]);
    expect(validateGenerateReport({ ...r, files: { test: 'tests/sample/a.spec.ts', page: null } }).join()).toMatch(/writes no test/);
  });
  test('generated needs a test file and title, and no open questions', () => {
    expect(validateGenerateReport({ ...generate(), files: { test: null, page: null } }).join()).toMatch(/files\.test is required/);
    expect(validateGenerateReport({ ...generate(), testTitle: null }).join()).toMatch(/testTitle is required/);
    expect(validateGenerateReport({ ...generate(), openQuestions: ['Which one?'] }).join()).toMatch(/no open questions/);
    expect(validateGenerateReport({ ...generate(), openQuestions: [''] }).join()).toMatch(/openQuestions must be/);
    const { openQuestions: _omit, ...without } = generate();
    expect(validateGenerateReport(without).join()).toMatch(/openQuestions must be/);
  });
  test('bad hash8', () => expect(validateGenerateReport({ ...generate(), hash8: 'XYZ' }).join()).toMatch(/hash8/));
});

test.describe('verify report', () => {
  test('NOT_RUN: dry-run report with no runs is valid and needs a reason', () => {
    const dry = { ...verify(), runs: [], verdict: 'NOT_RUN', mode: 'dry-run', typecheck: 'passed', notRunReason: 'dry run' };
    expect(validateVerifyReport(dry)).toEqual([]);
    expect(validateVerifyReport({ ...dry, notRunReason: undefined }).join()).toMatch(/notRunReason is required/);
    expect(validateVerifyReport({ ...dry, runs: [run(1)] }).join()).toMatch(/runs must be empty/);
  });
  test('a dry-run report cannot claim PASS; notRunReason is only for NOT_RUN; mode and typecheck are checked', () => {
    expect(validateVerifyReport({ ...verify(), mode: 'dry-run' }).join()).toMatch(/dry-run report must have the verdict NOT_RUN/);
    expect(validateVerifyReport({ ...verify(), notRunReason: 'x' }).join()).toMatch(/only for the verdict NOT_RUN/);
    expect(validateVerifyReport({ ...verify(), mode: 'full', typecheck: 'passed' })).toEqual([]);
    expect(validateVerifyReport({ ...verify(), mode: 'x', typecheck: 'y' }).join()).toMatch(/mode must be.*typecheck must be/);
  });
  test('valid PASS sample passes', () => expect(validateVerifyReport(verify())).toEqual([]));
  test('verdict must match the runs', () => {
    expect(validateVerifyReport({ ...verify(), verdict: 'FAIL' }).join()).toMatch(/verdict is FAIL but the runs give PASS/);
    const mixed = { ...verify(), runs: [run(1), run(2, 'failed'), run(3)], verdict: 'FLAKY' };
    expect(validateVerifyReport(mixed)).toEqual([]);
    expect(verdictFor([{ status: 'failed' }, { status: 'failed' }])).toBe('FAIL');
    expect(verdictFor([])).toBe('FAIL');
  });
  test('run count must equal requiredRuns and runs are numbered', () => {
    expect(validateVerifyReport({ ...verify(), runs: [run(1), run(2)] }).join()).toMatch(/requiredRuns is 3/);
    expect(validateVerifyReport({ ...verify(), runs: [run(1), run(1), run(3)] }).join()).toMatch(/runs\[1\]\.run must be 2/);
  });
  test('a failed run needs an error message and kept evidence', () => {
    const bad = { ...verify(), runs: [run(1), { run: 2, status: 'failed', durationMs: 5 }, run(3)], verdict: 'FLAKY' };
    const msg = validateVerifyReport(bad).join();
    expect(msg).toMatch(/errorMessage is required/);
    expect(msg).toMatch(/tracePath is required/);
  });
});

test.describe('heal report', () => {
  test('valid sample passes', () => expect(validateHealReport(heal())).toEqual([]));
  test('assertions may never change', () => {
    expect(validateHealReport({ ...heal(), assertionsChanged: true }).join()).toMatch(/assertionsChanged must be false/);
    const c = { ...heal().changes[0], kind: 'assertion' };
    expect(validateHealReport({ ...heal(), changes: [c] }).join()).toMatch(/assertions may never change/);
  });
  test('bug-draft outcome needs a draft under bugs/, and only then', () => {
    expect(validateHealReport({ ...heal(), outcome: 'bug-draft', reverify: undefined }).join()).toMatch(/bugs\//);
    expect(validateHealReport({ ...heal(), outcome: 'bug-draft', bugDraft: 'bugs/TC-900001.md', reverify: undefined })).toEqual([]);
    expect(validateHealReport({ ...heal(), bugDraft: 'bugs/x.md' }).join()).toMatch(/only allowed/);
  });
  test('fixed needs a reverify report', () => {
    expect(validateHealReport({ ...heal(), reverify: undefined }).join()).toMatch(/reverify is required/);
  });
});

test.describe('secrets', () => {
  test('secret-looking keys and authorization values are rejected in any report', () => {
    expect(findSecrets({ a: { password: 'x' } }).join()).toMatch(/\$\.a\.password/);
    expect(findSecrets({ notes: ['Authorization: Bearer abc123'] }).join()).toMatch(/authorization value/);
    expect(findSecrets({ notes: ['no secrets here'] })).toEqual([]);
    expect(validateVerifyReport({ ...verify(), token: 'x' }).join()).toMatch(/token/);
  });
});

test.describe('policy.json and templates agree', () => {
  const root = path.resolve(__dirname, '..', '..');
  const policy = JSON.parse(fs.readFileSync(path.join(root, 'config', 'policy.json'), 'utf8'));
  const banned: { id: string; pattern: string }[] = [...policy.bannedPatterns, ...policy.assertions.bannedPatterns];
  const codeLines = (file: string) =>
    fs.readFileSync(path.join(root, file), 'utf8').split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));

  test('every banned pattern catches its own example and templates and the real test are clean', () => {
    const bad: Record<string, string> = {
      'hard-wait': 'await page.waitForTimeout(500);',
      sleep: 'setTimeout(() => {}, 5)',
      xpath: "page.locator('//div[@id=1]')",
      'test-skip': "test.skip('x', async () => {});",
      'test-fixme': "test.fixme('x', async () => {});",
      'test-only': "test.only('x', async () => {});",
      pause: 'await page.pause();',
      'manual-text-check': 'expect(await box.textContent()).toBe("a")',
    };
    for (const b of banned) {
      expect(bad[b.id], `sample for ${b.id}`).toBeTruthy();
      expect(new RegExp(b.pattern).test(bad[b.id]), `${b.id} matches its sample`).toBe(true);
    }
    for (const file of ['templates/page-object.template.ts', 'templates/test.template.ts', 'tests/unified-plan/workflows.spec.ts', 'pages/unified-plan/WorkflowsPage.ts']) {
      for (const line of codeLines(file)) for (const b of banned) expect(new RegExp(b.pattern).test(line), `${file}: ${b.id}: ${line}`).toBe(false);
    }
  });

  test('title and source-comment patterns accept the real test and the template', () => {
    const title = new RegExp(policy.testTitle.pattern);
    expect(title.test('[TC-154917] Mandatory validation is displayed when workflow name is blank')).toBe(true);
    expect(title.test('[LOCAL-01] Valid login')).toBe(true);
    expect(title.test('Mandatory validation')).toBe(false);
    const source = new RegExp(policy.sourceComment.pattern);
    for (const file of ['templates/test.template.ts', 'tests/unified-plan/workflows.spec.ts']) {
      expect(fs.readFileSync(path.join(root, file), 'utf8').split(/\r?\n/).some((l) => source.test(l)), file).toBe(true);
    }
    expect(source.test('// source: TC-1 rev 1 hash zzzzzzzz')).toBe(false);
  });

  test('verify runs per case is 3 and the single-attempt tag matches the config', () => {
    expect(policy.verify.runsPerVerify).toBe(3);
    expect(policy.singleAttempt.tag).toBe('@single-attempt');
    expect(fs.readFileSync(path.join(root, 'playwright.config.ts'), 'utf8')).toContain(policy.singleAttempt.tag);
  });
});

test.describe('uniqueName', () => {
  test('prefix, UTC timestamp and optional label', () => {
    const d = new Date(Date.UTC(2030, 0, 2, 3, 4, 5, 6));
    expect(uniqueName(undefined, d)).toBe('AUTO-20300102030405006');
    expect(uniqueName('wf', d)).toBe('AUTO-20300102030405006-wf');
  });
});
