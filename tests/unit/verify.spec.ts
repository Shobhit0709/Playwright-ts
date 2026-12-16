import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { checkTestFile, loadVerifyPolicy, notRunReport, runFromPlaywrightJson, runReport, stripComments, type PwJson } from '../../utils/verify';
import { validateVerifyReport } from '../../utils/reports';

const root = path.resolve(__dirname, '..', '..');
const policy = loadVerifyPolicy(root);
const fixture = (n: string) => fs.readFileSync(path.join(__dirname, 'fixtures', 'verify', `${n}.txt`), 'utf8');
const FILE = 'tests/unified-plan/sample.spec.ts';
const folders = { tests: 'tests/unified-plan/', pages: 'pages/unified-plan/' };
const check = (name: string, over: Partial<Parameters<typeof checkTestFile>[0]> = {}) =>
  checkTestFile({ caseId: 900001, file: FILE, text: fixture(name), currentHash8: 'abcdef12', folders, policy, ...over });
const rules = (name: string, over = {}) => check(name, over).findings.map((f) => f.rule);

test.describe('verify rule checks (fabricated fixtures, case 900001)', () => {
  test.describe('cleanup of created data', () => {
    test('uniqueName() without cleanup.register is rejected', () => expect(rules('cleanup-missing')).toContain('cleanup-missing'));
    test('a create...() call without cleanup.register is rejected', () => expect(rules('cleanup-create-call')).toContain('cleanup-missing'));
    test('registered cleanup with the fixture import has no findings', () => expect(check('cleanup-ok').findings).toEqual([]));
    test('cleanup.register without importing test from utils/fixtures is rejected', () => expect(rules('cleanup-no-fixture')).toContain('cleanup-fixture-missing'));
    test('creation words inside comments do not count', () => expect(check('cleanup-comment-only').findings).toEqual([]));
    test('a test that creates nothing needs no cleanup', () => expect(rules('good')).not.toContain('cleanup-missing'));
  });

  test('a good test has no findings; comments mentioning banned words are ignored', () => {
    expect(check('good').findings).toEqual([]);
    expect(check('good').singleAttempt).toBe(false);
  });

  const cases: [string, string][] = [
    ['no-source', 'source-comment-missing'],
    ['wrong-hash', 'hash-mismatch'],
    ['bad-source-format', 'source-comment-format'],
    ['skip', 'test-skip'],
    ['fixme', 'test-fixme'],
    ['only', 'test-only'],
    ['no-expect', 'no-expect'],
    ['hard-wait', 'hard-wait'],
    ['credentials', 'hard-coded-credentials'],
    ['credentials-fill', 'hard-coded-credentials'],
    ['wrong-title-id', 'title-format'],
    ['bad-title', 'title-format'],
    ['retries', 'retries'],
    ['bad-import', 'import-not-allowed'],
  ];
  for (const [name, rule] of cases) {
    test(`${name} is caught as ${rule}`, () => {
      expect(rules(name)).toContain(rule);
    });
  }

  test('hash comparison ignores case of the current hash', () => {
    expect(rules('good', { currentHash8: 'ABCDEF12' })).toEqual([]);
  });

  test('a secret value from .env is caught without being printed', () => {
    const r = check('secret-value', { secrets: { ROS_PASSWORD: 'fake-secret-value-123' } });
    const f = r.findings.find((x) => x.rule === 'hard-coded-credentials');
    expect(f).toBeDefined();
    expect(f?.text).toContain('ROS_PASSWORD');
    expect(JSON.stringify(r.findings)).not.toContain('fake-secret-value-123');
    expect(rules('secret-value')).not.toContain('hard-coded-credentials');
    expect(rules('good', { secrets: { X: 'abc' } })).toEqual([]); // too short to be a safe match
  });

  test('credential findings never carry the literal', () => {
    expect(JSON.stringify(check('credentials').findings)).not.toContain('Hunter2-literal');
    expect(JSON.stringify(check('credentials-fill').findings)).not.toContain('literal-pw');
  });

  test('@single-attempt is detected from code; a repeat or retry in such a file is flagged', () => {
    expect(check('single-attempt').singleAttempt).toBe(true);
    expect(check('single-attempt').findings).toEqual([]);
    expect(rules('single-attempt-retry')).toEqual(expect.arrayContaining(['single-attempt-repeat', 'retries']));
    // a mention only in a comment does not tag the file
    expect(checkTestFile({ caseId: 900001, file: FILE, text: fixture('good') + '\n// @single-attempt\n', currentHash8: 'abcdef12', folders, policy }).singleAttempt).toBe(false);
  });

  test('a file outside the mapped tests folder, or not *.spec.ts, is not allowed', () => {
    expect(rules('good', { file: 'tests/other/sample.spec.ts' })).toContain('path-not-allowed');
    expect(rules('good', { file: 'tests/unified-plan/sample.ts' })).toContain('path-not-allowed');
    expect(rules('good', { file: 'specs/x.spec.ts' })).toContain('path-not-allowed');
  });

  test('stripComments keeps line numbers and string contents', () => {
    const s = stripComments("a // c\nb('http://x') /* m\nn */ c");
    expect(s.split('\n')).toHaveLength(3);
    expect(s).toContain("'http://x'");
    expect(s).not.toContain('// c');
  });

  test('findings carry line numbers', () => {
    const f = check('hard-wait').findings.find((x) => x.rule === 'hard-wait');
    expect(f?.line).toBeGreaterThan(5);
    expect(f?.file).toBe(FILE);
  });
});

test.describe('verify reports', () => {
  const now = new Date('2030-01-01T10:00:00.000Z');
  const base = { caseId: 900001, testFile: FILE, now, requiredRuns: 3 };
  test('dry-run and not-run reports satisfy the contract', () => {
    const r = notRunReport({ ...base, findings: [], reason: 'dry run', mode: 'dry-run', typecheck: 'passed' });
    expect(validateVerifyReport(r)).toEqual([]);
    expect(r.verdict).toBe('NOT_RUN');
    expect(r.runs).toEqual([]);
  });
  test('a run report gets its verdict from the runs', () => {
    const ok = { status: 'passed' as const, durationMs: 5 };
    expect(runReport({ ...base, findings: [], runs: [1, 2, 3].map((run) => ({ run, ...ok })) }).verdict).toBe('PASS');
    const mixed = runReport({ ...base, findings: [], runs: [{ run: 1, ...ok }, { run: 2, status: 'failed', durationMs: 5, errorMessage: 'x', tracePath: 'test-results/a' }, { run: 3, ...ok }] });
    expect(mixed.verdict).toBe('FLAKY');
    expect(validateVerifyReport(mixed)).toEqual([]);
  });
});

test.describe('reading a Playwright JSON result (fabricated)', () => {
  const opts = { run: 2, caseId: 900001, project: 'chromium', root: 'C:/proj', wallMs: 1234 };
  const json = (title: string, result: object, project = 'chromium'): PwJson => ({ suites: [{ suites: [{ specs: [{ title, tests: [{ projectName: project, results: [result] }] }] }] }] });
  test('passed', () => {
    expect(runFromPlaywrightJson(json('[TC-900001] t', { status: 'passed', duration: 42 }), opts)).toEqual({ run: 2, status: 'passed', durationMs: 42 });
  });
  test('failed: first line only, ANSI stripped, secrets redacted, evidence paths relative', () => {
    const r = runFromPlaywrightJson(
      json('[TC-900001] t', {
        status: 'failed',
        duration: 10,
        error: { message: '\u001b[31mExpected visible\u001b[39m got fake-secret-value-123\nsecond line' },
        attachments: [{ name: 'trace', path: 'C:\\proj\\test-results\\verify\\a\\trace.zip' }, { name: 'screenshot', path: 'C:\\proj\\test-results\\verify\\a\\s.png' }],
      }),
      { ...opts, secrets: ['fake-secret-value-123'] },
    );
    expect(r.status).toBe('failed');
    expect(r.errorMessage).toBe('Expected visible got [redacted]');
    expect(r.tracePath).toBe('test-results/verify/a/trace.zip');
    expect(r.screenshotPath).toBe('test-results/verify/a/s.png');
  });
  test('timedOut keeps its status', () => {
    expect(runFromPlaywrightJson(json('[TC-900001] t', { status: 'timedOut', duration: 1, error: { message: 'Test timeout' } }), opts).status).toBe('timedOut');
  });
  test('the test never ran because setup failed: report the setup failure with its evidence', () => {
    const j: PwJson = {
      suites: [
        { specs: [{ title: 'authenticate', tests: [{ projectName: 'setup', results: [{ status: 'failed', duration: 9, error: { message: 'expect(page).toHaveURL failed\nsecond' }, attachments: [{ name: 'trace', path: 'C:\\proj\\test-results\\s\\trace.zip' }] }] }] }] },
        { specs: [{ title: '[TC-900001] t', tests: [{ projectName: 'chromium', results: [] }] }] },
      ],
    };
    const r = runFromPlaywrightJson(j, opts);
    expect(r.status).toBe('failed');
    expect(r.errorMessage).toBe('the test did not run because project setup failed: expect(page).toHaveURL failed');
    expect(r.tracePath).toBe('test-results/s/trace.zip');
    const none = runFromPlaywrightJson({ suites: [{ specs: [{ title: '[TC-900001] t', tests: [{ projectName: 'chromium', results: [] }] }] }] }, opts);
    expect(none.tracePath).toBe('test-results');
  });
  test('no matching test, wrong project, or two matches count as failed, never passed', () => {
    expect(runFromPlaywrightJson({ suites: [] }, opts).status).toBe('failed');
    expect(runFromPlaywrightJson(json('[TC-900001] t', { status: 'passed' }, 'single-attempt'), opts).status).toBe('failed');
    expect(runFromPlaywrightJson(json('[TC-900002] t', { status: 'passed' }), opts).status).toBe('failed');
    const two: PwJson = { suites: [{ specs: [{ title: '[TC-900001] a', tests: [{ projectName: 'chromium', results: [{ status: 'passed' }] }] }, { title: '[TC-900001] b', tests: [{ projectName: 'chromium', results: [{ status: 'passed' }] }] }] }] };
    expect(runFromPlaywrightJson(two, opts).errorMessage).toMatch(/expected exactly one/);
  });
});
