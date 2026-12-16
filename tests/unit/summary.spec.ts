import { test, expect } from '@playwright/test';
import { buildSummary, escapeHtml, redactSecrets, renderHtml, type LastRun, type SummaryCaseInput } from '../../utils/summary';

// FABRICATED cases: ids, titles and hashes are invented for these tests and come from no real suite.
const H = 'abcdef12' + '0'.repeat(56);
const base = (id: number, over: Partial<SummaryCaseInput> = {}): SummaryCaseInput => ({ suite: 900000, id, title: `Case ${id}`, contentHash: H, removed: false, ...over });
const rd = (verdict: string, reason = 'because', specHash = H) => ({ verdict, reason, specHash, overridden: false });
const run = (results: LastRun['results']): LastRun => ({ finishedAt: '2030-01-01T00:00:00Z', durationMs: 5000, results });
const at = '2030-01-01T00:00:00.000Z';
const statusOf = (c: SummaryCaseInput, lastRun?: LastRun) => buildSummary({ generatedAt: at, cases: [c], lastRun }).rows[0].status;

test.describe('case status', () => {
  test('no review, no test: not reviewed', () => expect(statusOf(base(1))).toBe('NOT_REVIEWED'));
  for (const v of ['READY', 'NEEDS_CLARIFICATION', 'NOT_PLAYWRIGHT', 'BLOCKED']) {
    test(`readiness ${v} is shown as is`, () => expect(statusOf(base(1, { readiness: rd(v) }))).toBe(v));
  }
  test('an unknown readiness verdict is not trusted', () => expect(statusOf(base(1, { readiness: rd('MAYBE') }))).toBe('NOT_REVIEWED'));
  test('a READY case the generator skipped says so, with the number of open questions', () => {
    const s = buildSummary({ generatedAt: at, cases: [base(1, { readiness: rd('READY'), generate: { status: 'skipped', reason: 'why', openQuestions: ['a', 'b'] } })] });
    expect(s.rows[0].status).toBe('GENERATION_SKIPPED');
    expect(s.rows[0].detail).toContain('2 open questions');
  });
  test('a test whose hash differs from the case is out of date, even if verify passed', () => {
    expect(statusOf(base(1, { test: { file: 't', hash8: '11111111' }, verify: { verdict: 'PASS', verifiedAt: at } }))).toBe('TEST_OUT_OF_DATE');
  });
  test('a current test with a PASS verify is working; FLAKY and FAIL map; NOT_RUN is not verified', () => {
    const t = { file: 't', hash8: 'abcdef12' };
    expect(statusOf(base(1, { test: t, verify: { verdict: 'PASS', verifiedAt: at } }))).toBe('PASSING');
    expect(statusOf(base(1, { test: t, verify: { verdict: 'FLAKY', verifiedAt: at } }))).toBe('FLAKY');
    expect(statusOf(base(1, { test: t, verify: { verdict: 'FAIL', verifiedAt: at } }))).toBe('FAILING');
    expect(statusOf(base(1, { test: t, verify: { verdict: 'NOT_RUN', verifiedAt: at } }))).toBe('AUTOMATED_NOT_VERIFIED');
    expect(statusOf(base(1, { test: t }))).toBe('AUTOMATED_NOT_VERIFIED');
  });
  test('the last run overrides an older verify report', () => {
    const c = base(1, { test: { file: 't', hash8: 'abcdef12' }, verify: { verdict: 'PASS', verifiedAt: at } });
    expect(statusOf(c, run([{ title: '[TC-1] x', project: 'chromium', status: 'failed', durationMs: 1, error: 'boom' }]))).toBe('FAILING');
  });
  test('with two tests for one case the worst result wins; skipped and setup results are ignored', () => {
    const c = base(1, { test: { file: 't', hash8: 'abcdef12' } });
    const r = (title: string, project: string, status: LastRun['results'][number]['status']) => ({ title, project, status, durationMs: 1 });
    expect(statusOf(c, run([r('[TC-1] a', 'chromium', 'passed'), r('[TC-1] b', 'chromium', 'timedOut')]))).toBe('FAILING');
    expect(statusOf(c, run([r('[TC-1] a', 'chromium', 'skipped')]))).toBe('AUTOMATED_NOT_VERIFIED');
    expect(statusOf(c, run([r('[TC-1] a', 'setup', 'failed')]))).toBe('AUTOMATED_NOT_VERIFIED');
  });
  test('a removed case is removed and not counted in the suite size', () => {
    const s = buildSummary({ generatedAt: at, cases: [base(1, { removed: true }), base(2)] });
    expect(s.rows.find((r) => r.id === 1)!.status).toBe('REMOVED');
    expect(s.totals.cases).toBe(1);
    expect(s.totals.removed).toBe(1);
  });
  test('a review older than the case text is flagged', () => {
    expect(buildSummary({ generatedAt: at, cases: [base(1, { readiness: rd('READY', 'r', 'f'.repeat(64)) })] }).rows[0].reviewOutdated).toBe(true);
  });
});

test.describe('totals', () => {
  const cases = [
    base(1, { test: { file: 't', hash8: 'abcdef12' }, verify: { verdict: 'PASS', verifiedAt: at } }),
    base(2, { test: { file: 't', hash8: 'abcdef12' }, verify: { verdict: 'FAIL', verifiedAt: at } }),
    base(3, { readiness: rd('NOT_PLAYWRIGHT') }),
    base(4, { readiness: rd('BLOCKED') }),
    base(5, { readiness: rd('NEEDS_CLARIFICATION') }),
    base(6, { readiness: rd('READY') }),
    base(7),
  ];
  test('every case lands in exactly one bucket and the buckets add up to the suite size', () => {
    const t = buildSummary({ generatedAt: at, cases }).totals;
    expect(t).toMatchObject({ cases: 7, automated: 2, passing: 1, failing: 1, cannotAutomate: 2, needsClarification: 1, readyNotAutomated: 1, notReviewed: 1 });
    expect(t.passing + t.flaky + t.failing + t.notVerified + t.outOfDate + t.cannotAutomate + t.needsClarification + t.readyNotAutomated + t.notReviewed).toBe(t.cases);
  });
  test('results that belong to no Azure case (LOCAL tests) are listed separately, setup is left out', () => {
    const s = buildSummary({
      generatedAt: at,
      cases,
      lastRun: run([
        { title: '[LOCAL-01] x', project: 'chromium', status: 'passed', durationMs: 1 },
        { title: '[TC-1] x', project: 'chromium', status: 'passed', durationMs: 1 },
        { title: 'authenticate', project: 'setup', status: 'passed', durationMs: 1 },
      ]),
    });
    expect(s.otherResults.map((r) => r.title)).toEqual(['[LOCAL-01] x']);
  });
  test('rows are sorted by suite then id', () => {
    expect(buildSummary({ generatedAt: at, cases: [base(9), base(2)] }).rows.map((r) => r.id)).toEqual([2, 9]);
  });
});

test.describe('html', () => {
  test('escapes titles, reasons and errors; no script element is ever produced', () => {
    const evil = '<script>alert(1)</script> & "q"';
    const html = renderHtml(
      buildSummary({
        generatedAt: at,
        cases: [base(1, { title: evil, readiness: rd('BLOCKED', evil) }), base(2, { test: { file: 't', hash8: 'abcdef12' } })],
        lastRun: run([{ title: '[TC-2] ' + evil, project: 'chromium', status: 'failed', durationMs: 1, error: evil }]),
      }),
    );
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;q&quot;');
  });
  test('shows the headline numbers and the empty-run hint', () => {
    const html = renderHtml(buildSummary({ generatedAt: at, cases: [base(1)] }));
    expect(html).toContain('No e2e run has been recorded yet');
    expect(html).toContain('<div class="num">1</div><div class="lbl">Test cases in the suite</div>');
  });
  test('escapeHtml covers & < > " \'', () => expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;'));
});

test.describe('redaction', () => {
  test('secret values are replaced, short values are ignored', () => {
    expect(redactSecrets('user bob-secret failed', ['bob-secret'])).toBe('user [REDACTED] failed');
    expect(redactSecrets('ab and abc', ['ab'])).toBe('ab and abc');
  });
});
