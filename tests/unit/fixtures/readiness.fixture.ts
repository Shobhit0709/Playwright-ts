/**
 * FABRICATED FIXTURES for unit tests of the readiness check.
 * None of this comes from Azure DevOps or from a real review; IDs 2001-2004, hashes and text are invented.
 */
import type { ReadinessEntry, SuiteCase } from '../../../utils/readiness';

export const hash = (c: string) => c.repeat(64);

export function suite(): Map<number, SuiteCase> {
  return new Map([
    [2001, { contentHash: hash('a'), title: 'Fabricated case 1' }],
    [2002, { contentHash: hash('b'), title: 'Fabricated case 2' }],
    [2003, { contentHash: hash('c'), title: 'Fabricated case 3' }],
    [2004, { contentHash: hash('d'), title: 'Fabricated case 4' }],
  ]);
}

export function entry(id: number, extra: Partial<ReadinessEntry> = {}): ReadinessEntry {
  const h = { 2001: 'a', 2002: 'b', 2003: 'c', 2004: 'd' }[id] ?? 'e';
  return {
    id,
    title: `Fabricated case ${id - 2000}`,
    verdict: 'READY',
    reason: 'Step 2: fabricated reason',
    flags: [],
    complexity: 'S',
    specHash: hash(h),
    override: null,
    ...extra,
  };
}

/** A complete, valid review of the fabricated suite: 2 READY, 1 NEEDS_CLARIFICATION, 1 NOT_PLAYWRIGHT. */
export function fullReview(): ReadinessEntry[] {
  return [
    entry(2001),
    entry(2002),
    entry(2003, { verdict: 'NEEDS_CLARIFICATION', reason: 'Step 3: which values are meant?' }),
    entry(2004, { verdict: 'NOT_PLAYWRIGHT', reason: 'Step 1: names an Android device' }),
  ];
}

export const markdownFor = (counts: Record<string, number>) =>
  ['## Counts', '', '| Verdict | Cases |', '|---|---|', ...Object.entries(counts).map(([k, v]) => `| ${k} | ${v} |`), ''].join('\n');

/** FABRICATED spec text for the quote check: a markdown table like the real specs, with invented steps. */
export const specText = (rows: [string, string][]) =>
  ['# TC-2001: Fabricated', '', '## Steps', '', '| # | Action | Expected result |', '|---|---|---|', ...rows.map(([a, e], i) => `| ${i + 1} | ${a} | ${e} |`), ''].join('\n');
