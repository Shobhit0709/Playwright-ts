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
  HEAL_CLASSIFICATIONS,
  MAX_HEAL_ATTEMPTS,
} from '../../utils/reports';
import { AUTO_PREFIX, uniqueName } from '../../utils/unique-name';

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
  classification: 'LOCATOR_OR_WAIT',
  attempt: 1,
  diagnosis: 'The Save button text matched two elements, so the click hit the wrong one.',
  evidence: ['reports/verify/TC-900001.json', 'test-results/verify/TC-900001/run-1/trace.zip'],
  filesChanged: ['pages/sample/SamplePage.ts'],
  changes: [{ file: 'pages/sample/SamplePage.ts', kind: 'locator', before: "getByText('Save')", after: "getByRole('button', { name: 'Save' })", reason: 'Text matched two elements' }],
  assertionsChanged: false,
  outcome: 'edited',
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
  const msg = (r: unknown) => validateHealReport(r).join(' | ');
  const noEdit = (classification: string, outcome: string, extra: object = {}) => ({ ...heal(), classification, outcome, filesChanged: [], changes: [], ...extra });
  test('valid sample passes', () => expect(validateHealReport(heal())).toEqual([]));
  test('assertions may never change', () => {
    expect(msg({ ...heal(), assertionsChanged: true })).toMatch(/assertionsChanged must be false/);
    const c = { ...heal().changes[0], kind: 'assertion' };
    expect(msg({ ...heal(), changes: [c] })).toMatch(/assertions may never change/);
  });
  test('classification is one of the five, and required', () => {
    for (const c of HEAL_CLASSIFICATIONS) expect(msg({ ...heal(), classification: c })).not.toMatch(/classification must be/);
    expect(msg({ ...heal(), classification: 'FLAKY' })).toMatch(/classification must be one of/);
    expect(msg({ ...heal(), classification: undefined })).toMatch(/classification must be one of/);
  });
  test('only LOCATOR_OR_WAIT may change files', () => {
    for (const c of ['APP_DIFFERS_FROM_CASE', 'SPEC_CHANGED', 'ENVIRONMENT_OR_FLAKY', 'UNCLEAR']) {
      expect(msg({ ...heal(), classification: c, outcome: c === 'APP_DIFFERS_FROM_CASE' ? 'bug-draft' : 'no-action', bugDraft: c === 'APP_DIFFERS_FROM_CASE' ? 'bugs/TC-900001.md' : undefined })).toMatch(/only LOCATOR_OR_WAIT may change files/);
    }
    expect(msg({ ...heal(), filesChanged: [], changes: [] })).toMatch(/LOCATOR_OR_WAIT must list filesChanged and changes/);
  });
  test('APP_DIFFERS_FROM_CASE: bug draft under bugs/, nothing changed', () => {
    const ok = noEdit('APP_DIFFERS_FROM_CASE', 'bug-draft', { bugDraft: 'bugs/TC-900001.md' });
    expect(validateHealReport(ok)).toEqual([]);
    expect(msg({ ...ok, bugDraft: undefined })).toMatch(/bugDraft must be a path under bugs\//);
    expect(msg({ ...ok, bugDraft: 'notes/x.md' })).toMatch(/bugDraft must be a path under bugs\//);
    expect(msg({ ...ok, outcome: 'no-action', bugDraft: undefined })).toMatch(/needs the outcome bug-draft/);
    expect(msg({ ...heal(), bugDraft: 'bugs/x.md' })).toMatch(/only allowed/);
  });
  test('SPEC_CHANGED, ENVIRONMENT_OR_FLAKY and UNCLEAR: no-action', () => {
    for (const c of ['SPEC_CHANGED', 'ENVIRONMENT_OR_FLAKY', 'UNCLEAR']) {
      expect(validateHealReport(noEdit(c, 'no-action'))).toEqual([]);
      expect(msg(noEdit(c, 'edited'))).toMatch(/needs the outcome no-action/);
    }
  });
  test('outcomes: edited has no reverify; fixed and still-failing need one', () => {
    expect(msg({ ...heal(), reverify: 'reports/verify/TC-900001.json' })).toMatch(/not been re-verified/);
    expect(msg({ ...heal(), outcome: 'fixed' })).toMatch(/reverify is required/);
    expect(msg({ ...heal(), outcome: 'still-failing' })).toMatch(/reverify is required/);
    expect(validateHealReport({ ...heal(), outcome: 'fixed', reverify: 'reports/verify/TC-900001.json' })).toEqual([]);
    expect(validateHealReport({ ...heal(), attempt: 2, outcome: 'still-failing', reverify: 'reports/verify/TC-900001.json' })).toEqual([]);
    expect(msg({ ...heal(), outcome: 'done' })).toMatch(/outcome must be one of/);
  });
  test('attempt is 1 or 2 (at most 2 heal attempts per case)', () => {
    expect(MAX_HEAL_ATTEMPTS).toBe(2);
    expect(validateHealReport({ ...heal(), attempt: 2 })).toEqual([]);
    for (const a of [0, 3, 1.5, '1', undefined]) expect(msg({ ...heal(), attempt: a })).toMatch(/attempt must be an integer from 1 to 2/);
  });
  test('diagnosis: required, one line, at most 400 characters', () => {
    expect(msg({ ...heal(), diagnosis: '' })).toMatch(/diagnosis is required/);
    expect(msg({ ...heal(), diagnosis: 'Line one.\nLine two.' })).toMatch(/one or two sentences on one line/);
    expect(msg({ ...heal(), diagnosis: 'x'.repeat(401) })).toMatch(/at most 400/);
  });
  test('evidence: at least one relative path', () => {
    expect(msg({ ...heal(), evidence: [] })).toMatch(/evidence must list at least one path/);
    expect(msg({ ...heal(), evidence: ['C:/abs/trace.zip'] })).toMatch(/evidence\[0\] must be relative/);
    expect(msg({ ...heal(), evidence: ['../trace.zip'] })).toMatch(/evidence\[0\] must be relative/);
  });
  test('filesChanged: only tests/ and pages/, relative, and every change is listed', () => {
    expect(msg({ ...heal(), filesChanged: ['utils/reports.ts'], changes: [{ ...heal().changes[0], file: 'utils/reports.ts' }] })).toMatch(/must be a test or page object/);
    expect(msg({ ...heal(), filesChanged: ['pages/other/X.ts'] })).toMatch(/is not listed in filesChanged/);
    expect(msg({ ...heal(), filesChanged: ['/abs/pages/x.ts'] })).toMatch(/must be relative/);
  });
  test('secrets are rejected', () => expect(msg({ ...heal(), password: 'x' })).toMatch(/password/));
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

  test('heal policy agrees with the report contract', () => {
    expect(policy.heal.maxAttempts).toBe(MAX_HEAL_ATTEMPTS);
    expect(policy.heal.classifications).toEqual([...HEAL_CLASSIFICATIONS]);
    expect(policy.heal.onlyEditsFor).toBe('LOCATOR_OR_WAIT');
  });
  test('verify runs per case is 3 and the single-attempt tag matches the config', () => {
    expect(policy.verify.runsPerVerify).toBe(3);
    expect(policy.singleAttempt.tag).toBe('@single-attempt');
    expect(fs.readFileSync(path.join(root, 'playwright.config.ts'), 'utf8')).toContain(policy.singleAttempt.tag);
  });
});

test.describe('uniqueName', () => {
  test('templates/cleanup.md and the test template describe the real cleanup API, and the generator points to it', () => {
    const root = path.resolve(__dirname, '..', '..');
    const doc = fs.readFileSync(path.join(root, 'templates', 'cleanup.md'), 'utf8');
    for (const s of ['utils/fixtures', 'cleanup.register(', "'workflow'", 'cleanup-missing', 'cleanup-fixture-missing', 'uniqueName(']) expect(doc).toContain(s);
    expect(fs.readFileSync(path.join(root, 'templates', 'test.template.ts'), 'utf8')).toContain("cleanup.register('workflow', name)");
    expect(fs.readFileSync(path.join(root, '.claude', 'agents', 'test-generator.md'), 'utf8')).toContain('templates/cleanup.md');
    const policy = JSON.parse(fs.readFileSync(path.join(root, 'config', 'policy.json'), 'utf8'));
    expect(policy.cleanup.findingIds).toEqual(['cleanup-missing', 'cleanup-fixture-missing']);
  });

  test('templates/unique-name.md matches the function (the generator cannot read utils/)', () => {
    const doc = fs.readFileSync(path.join(path.resolve(__dirname, '..', '..'), 'templates', 'unique-name.md'), 'utf8');
    expect(doc).toContain('uniqueName(label?: string): string');
    expect(doc).toContain(uniqueName('severity', new Date('2030-12-31T23:59:59.123Z')));
    expect(doc).toContain(`\`AUTO_PREFIX\`, the string \`'${AUTO_PREFIX}'\``);
  });
  test('prefix, UTC timestamp and optional label', () => {
    const d = new Date(Date.UTC(2030, 0, 2, 3, 4, 5, 6));
    expect(uniqueName(undefined, d)).toBe('AUTO-20300102030405006');
    expect(uniqueName('wf', d)).toBe('AUTO-20300102030405006-wf');
  });
});
