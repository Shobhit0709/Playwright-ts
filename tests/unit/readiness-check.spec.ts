import { test, expect } from '@playwright/test';
import { checkReadiness, parseMarkdownCounts, stableStringify, type Override } from '../../utils/readiness';
import { entry, fullReview, hash, markdownFor, suite } from './fixtures/readiness.fixture';

// All data here is fabricated (see fixtures/readiness.fixture.ts).
const check = (entries: unknown, extra: Record<string, unknown> = {}) =>
  checkReadiness({ entries, suiteCases: suite(), allowUnreviewed: false, ...extra });

const human: Override = { verdict: 'READY', note: 'Clarified with the product owner', by: 'someone', date: '2026-01-01' };

test.describe('coverage and counts', () => {
  test('a complete review passes and the counts add up to the suite size', () => {
    const r = check(fullReview());
    expect(r.errors).toEqual([]);
    expect(r.counts).toEqual({ READY: 2, NEEDS_CLARIFICATION: 1, NOT_PLAYWRIGHT: 1, BLOCKED: 0 });
    expect(r.suiteSize).toBe(4);
  });

  test('a case without a verdict is an error, or UNREVIEWED with allowUnreviewed', () => {
    const partial = fullReview().slice(0, 3);
    expect(check(partial).errors).toEqual(['TC-2004 has no verdict']);
    const r = check(partial, { allowUnreviewed: true });
    expect(r.errors).toEqual([]);
    expect(r.unreviewed).toEqual([2004]);
  });

  test('two entries for one case is an error', () => {
    const r = check([...fullReview(), entry(2001, { reason: 'Step 1: second' })]);
    expect(r.errors).toContain('TC-2001 has 2 entries (exactly one expected)');
  });

  test('an entry for a case that is not in the suite is an error', () => {
    const r = check([...fullReview(), entry(9999)]);
    expect(r.errors.some((e) => e.startsWith('TC-9999 is not an active case'))).toBe(true);
  });

  test('a non-array readiness.json is an error', () => {
    expect(check({ nope: true }).errors).toEqual(['readiness.json must be an array of entries']);
  });
});

test.describe('entry validation', () => {
  test('empty and multi-line reasons are errors', () => {
    const r = check([entry(2001, { reason: '   ' }), entry(2002, { reason: 'Step 1: a\nStep 2: b' }), entry(2003), entry(2004)]);
    expect(r.errors).toContain('TC-2001: reason is empty');
    expect(r.errors).toContain('TC-2002: reason must be a single line');
  });

  test('a reason without a step number is only a warning', () => {
    const r = check([entry(2001, { reason: 'Looks fine' }), entry(2002), entry(2003), entry(2004)]);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toContain('TC-2001: reason does not cite a step number');
  });

  test('invalid verdict, flag, complexity and hash are errors', () => {
    const bad = { ...entry(2001), verdict: 'MAYBE', flags: ['nope'], complexity: 'XL', specHash: 'abc' };
    const r = check([bad, entry(2002), entry(2003), entry(2004)]);
    expect(r.errors.join('\n')).toContain('verdict "MAYBE"');
    expect(r.errors.join('\n')).toContain('unknown flag "nope"');
    expect(r.errors.join('\n')).toContain('complexity must be S, M or L');
    expect(r.errors.join('\n')).toContain('specHash must be a 64-character hex');
  });

  test('a missing override key is an error; an override needs a verdict and a note', () => {
    const { override: _omit, ...noOverride } = entry(2001);
    const r = check([noOverride, entry(2002, { override: { verdict: 'READY', note: ' ' } }), entry(2003), entry(2004)]);
    expect(r.errors).toContain('TC-2001: "override" is missing (use null when there is none)');
    expect(r.errors).toContain('TC-2002: override.note is empty');
  });

  test('an override verdict wins in the counts', () => {
    const entries = fullReview();
    entries[2] = entry(2003, { verdict: 'NEEDS_CLARIFICATION', reason: 'Step 3: unclear', override: human });
    expect(check(entries).counts.READY).toBe(3);
  });
});

test.describe('overrides are never lost', () => {
  const withOverride = () => {
    const e = fullReview();
    e[0] = entry(2001, { override: human });
    return e;
  };

  test('unchanged override passes (key order does not matter)', () => {
    const current = withOverride();
    current[0].override = { date: '2026-01-01', by: 'someone', note: human.note, verdict: 'READY' };
    expect(check(current, { baseline: withOverride() }).errors).toEqual([]);
  });

  test('a dropped override is an error', () => {
    expect(check(fullReview(), { baseline: withOverride() }).errors).toEqual(['TC-2001: human override was lost']);
  });

  test('a changed note is an error', () => {
    const current = withOverride();
    current[0].override = { ...human, note: 'edited by the agent' };
    expect(check(current, { baseline: withOverride() }).errors).toEqual(['TC-2001: human override was changed']);
  });

  test('removing the whole entry is an error', () => {
    const current = fullReview().slice(1);
    const r = check(current, { baseline: withOverride(), allowUnreviewed: true });
    expect(r.errors).toEqual(['TC-2001: entry with a human override was removed']);
  });

  test('a baseline without overrides never fails', () => {
    expect(check(fullReview(), { baseline: fullReview() }).errors).toEqual([]);
  });
});

test.describe('outdated specs', () => {
  test('an entry whose specHash differs from state.json is OUTDATED, not an error', () => {
    const entries = fullReview();
    entries[1] = entry(2002, { specHash: hash('f') });
    const r = check(entries);
    expect(r.errors).toEqual([]);
    expect(r.outdated).toEqual([2002]);
  });
});

test.describe('readiness.md', () => {
  test('matching counts pass, including OUTDATED and UNREVIEWED rows', () => {
    const md = markdownFor({ READY: 2, NEEDS_CLARIFICATION: 1, NOT_PLAYWRIGHT: 1, BLOCKED: 0, OUTDATED: 0, UNREVIEWED: 0 });
    expect(check(fullReview(), { markdown: md }).errors).toEqual([]);
  });

  test('a count that disagrees with the json is an error', () => {
    const md = markdownFor({ READY: 3, NEEDS_CLARIFICATION: 1, NOT_PLAYWRIGHT: 0, BLOCKED: 0 });
    const r = check(fullReview(), { markdown: md });
    expect(r.errors).toContain('readiness.md says READY 3 but readiness.json has 2');
    expect(r.errors).toContain('readiness.md says NOT_PLAYWRIGHT 0 but readiness.json has 1');
  });

  test('a markdown file without a Counts table is an error', () => {
    expect(check(fullReview(), { markdown: '# nothing here' }).errors).toContain('readiness.md has no Counts table');
  });

  test('parseMarkdownCounts reads table rows only', () => {
    expect(parseMarkdownCounts('| READY | 5 |\n| other | 9 |\ntext | BLOCKED | 2 |\n| BLOCKED | 2 |')).toEqual({ READY: 5, BLOCKED: 2 });
  });
});

test('stableStringify ignores key order', () => {
  expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(stableStringify({ a: { c: 3, d: 2 }, b: 1 }));
});
