import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { formatPrecheck, loadPrecheckContext, parseIdList, precheckCase, type PrecheckContext } from '../../utils/precheck';

// FABRICATED fixtures: suite 900000, case ids, hashes, notes and authors are invented for these tests.
const H = (c: string) => c.repeat(64);
function ctx(overrides: Partial<PrecheckContext> = {}): PrecheckContext {
  const cases: Record<string, { rev: number; contentHash: string; removedAt?: string | null }> = {
    '1': { rev: 3, contentHash: H('a') },
    '2': { rev: 1, contentHash: H('b') },
    '3': { rev: 1, contentHash: H('c') },
    '4': { rev: 1, contentHash: H('d') },
    '5': { rev: 1, contentHash: H('e') },
    '6': { rev: 1, contentHash: H('f') },
    '7': { rev: 1, contentHash: H('1'), removedAt: '2030-01-01T00:00:00Z' },
    '8': { rev: 1, contentHash: H('2') },
  };
  const entry = (id: number, verdict: string, hash: string, override: { verdict: string; by?: string } | null = null) => ({ id, verdict, specHash: hash, override });
  return {
    suites: new Map([
      [
        '900000',
        {
          cases,
          readiness: [
            entry(1, 'READY', H('a')),
            entry(2, 'NEEDS_CLARIFICATION', H('b')),
            entry(3, 'READY', H('9')), // outdated
            entry(4, 'READY', H('d'), { verdict: 'NEEDS_CLARIFICATION', by: 'Tester' }), // override wins
            entry(5, 'NEEDS_CLARIFICATION', H('e'), { verdict: 'READY', by: 'Tester' }), // override makes it READY
            entry(6, 'READY', H('f')), // on hold
            entry(7, 'READY', H('1')),
          ],
          specFiles: new Set([1, 2, 3, 4, 5, 6, 7]), // 8 has no spec file and no readiness entry
        },
      ],
      ['900001', { cases: { '50': { rev: 1, contentHash: H('3') } }, readiness: [entry(50, 'READY', H('3'))], specFiles: new Set([50]) }],
    ]),
    suiteMap: { '900000': { tests: 'tests/sample-area/', pages: 'pages/sample-area/' } },
    pilot: { cases: [{ id: 6, onHold: true, holdReason: 'Waiting for the case author' }, { id: 1, onHold: false }] },
    sourceLinks: [],
    ...overrides,
  };
}

test('READY, current, mapped, not on hold, no test yet: ELIGIBLE, with the folders, rev and hash8', () => {
  const r = precheckCase(1, ctx());
  expect(r).toMatchObject({ id: 1, status: 'ELIGIBLE', eligible: true, reasons: [], suite: '900000', verdict: 'READY', rev: 3, hash8: 'aaaaaaaa', tests: 'tests/sample-area/', pages: 'pages/sample-area/' });
  expect(r.existing).toBeUndefined();
  expect(formatPrecheck(r)).toBe('ELIGIBLE             TC-1  suite 900000  rev 3  hash8 aaaaaaaa  tests: tests/sample-area/  pages: pages/sample-area/');
});

test('not READY: not eligible, with the verdict', () => {
  const r = precheckCase(2, ctx());
  expect(r.eligible).toBe(false);
  expect(r.status).toBe('NOT ELIGIBLE');
  expect(r.reasons.join()).toMatch(/verdict is NEEDS_CLARIFICATION, not READY/);
  expect(r.tests).toBeUndefined();
});

test('outdated specHash: not eligible', () => {
  expect(precheckCase(3, ctx()).reasons.join()).toMatch(/OUTDATED/);
});

test('a human override wins in both directions', () => {
  const down = precheckCase(4, ctx());
  expect(down.eligible).toBe(false);
  expect(down.reasons.join()).toMatch(/effective verdict is NEEDS_CLARIFICATION \(override by Tester; agent said READY\)/);
  expect(precheckCase(5, ctx()).eligible).toBe(true);
});

test('on hold in pilot.json: not eligible, with the hold reason; onHold false is fine', () => {
  expect(precheckCase(6, ctx()).reasons.join()).toMatch(/on hold in config\/pilot\.json: Waiting for the case author/);
  expect(precheckCase(1, ctx()).eligible).toBe(true);
});

test('suite not in the map: not eligible, never guessed', () => {
  const r = precheckCase(50, ctx());
  expect(r.eligible).toBe(false);
  expect(r.reasons.join()).toMatch(/suite 900001 is not in config\/suite-map\.json.*never guessed/);
  expect(r.tests).toBeUndefined();
});

test('no readiness entry, missing spec file, removed case, unknown case', () => {
  expect(precheckCase(8, ctx()).reasons.join()).toMatch(/no readiness entry \(UNREVIEWED\)/);
  expect(precheckCase(8, ctx()).reasons.join()).toMatch(/spec file TC-8\.md not found/);
  expect(precheckCase(7, ctx()).reasons.join()).toMatch(/removed from the suite/);
  expect(precheckCase(999, ctx()).reasons.join()).toMatch(/not in any specs\/\*\/state\.json/);
});

test('a suite without readiness.json: no entry for any case', () => {
  const c = ctx();
  c.suites.get('900000')!.readiness = null;
  expect(precheckCase(1, c).reasons.join()).toMatch(/UNREVIEWED/);
});

test('a case in two suites is not eligible', () => {
  const c = ctx();
  c.suites.get('900001')!.cases['1'] = { rev: 1, contentHash: H('a') };
  expect(precheckCase(1, c).reasons.join()).toMatch(/more than one suite \(900000, 900001\)/);
});

test('all reasons are reported together', () => {
  const c = ctx({ suiteMap: {} });
  const r = precheckCase(6, c);
  expect(r.reasons).toHaveLength(2);
  expect(formatPrecheck(r)).toMatch(/^NOT ELIGIBLE {9}TC-6 {2}suite 900000 is not in config\/suite-map\.json.*; on hold/);
});

// source comments of fabricated tests (the hash8 of case 1 is "aaaaaaaa")
const link = (id: number, hash8: string, file = 'tests/sample-area/a.spec.ts', line = 5) => ({ file, line, id, rev: 1, hash8 });

test('a test exists with the current hash8: NOT ELIGIBLE, already has an up-to-date test', () => {
  const r = precheckCase(1, ctx({ sourceLinks: [link(1, 'aaaaaaaa')] }));
  expect(r.status).toBe('NOT ELIGIBLE');
  expect(r.eligible).toBe(false);
  expect(r.reasons).toEqual(['already has an up-to-date test (tests/sample-area/a.spec.ts:5, hash8 aaaaaaaa)']);
  expect(r.tests).toBeUndefined();
  expect(formatPrecheck(r)).toBe('NOT ELIGIBLE         TC-1  already has an up-to-date test (tests/sample-area/a.spec.ts:5, hash8 aaaaaaaa)');
});

test('a test exists but its hash8 is old: ELIGIBLE_REGENERATE, with the existing file and a review note', () => {
  const r = precheckCase(1, ctx({ sourceLinks: [link(1, '12345678')] }));
  expect(r).toMatchObject({ status: 'ELIGIBLE_REGENERATE', eligible: true, reasons: [], tests: 'tests/sample-area/', pages: 'pages/sample-area/' });
  expect(r.existing).toEqual([{ file: 'tests/sample-area/a.spec.ts', line: 5, hash8: '12345678' }]);
  const text = formatPrecheck(r);
  expect(text).toMatch(/^ELIGIBLE_REGENERATE {2}TC-1 /);
  expect(text).toMatch(/existing: tests\/sample-area\/a\.spec\.ts:5 \(generated from hash8 12345678\)/);
  expect(text).toMatch(/regenerate only after a human reviewed/);
});

test('source comments of other cases are ignored', () => {
  expect(precheckCase(1, ctx({ sourceLinks: [link(2, 'aaaaaaaa'), link(5, 'zzzzzzzz')] })).status).toBe('ELIGIBLE');
});

test('one up-to-date test among several is enough to refuse', () => {
  const r = precheckCase(1, ctx({ sourceLinks: [link(1, '12345678', 'tests/sample-area/old.spec.ts'), link(1, 'aaaaaaaa', 'tests/sample-area/new.spec.ts', 9)] }));
  expect(r.status).toBe('NOT ELIGIBLE');
  expect(r.reasons.join()).toMatch(/new\.spec\.ts:9/);
});

test('hash8 comparison ignores case', () => {
  expect(precheckCase(1, ctx({ sourceLinks: [link(1, 'AAAAAAAA')] })).status).toBe('NOT ELIGIBLE');
});

test('a test exists but another reason applies: NOT ELIGIBLE with all reasons, never regenerate', () => {
  const r = precheckCase(2, ctx({ sourceLinks: [link(2, 'bbbbbbbb'), link(6, '12345678')] }));
  expect(r.status).toBe('NOT ELIGIBLE');
  expect(r.reasons.join()).toMatch(/not READY/);
  expect(r.reasons.join()).toMatch(/already has an up-to-date test/);
  const held = precheckCase(6, ctx({ sourceLinks: [link(6, '12345678')] }));
  expect(held.status).toBe('NOT ELIGIBLE');
  expect(held.reasons.join()).toMatch(/on hold/);
});

test('loadPrecheckContext finds source comments in tests/ but not in tests/unit', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-src-'));
  fs.mkdirSync(path.join(root, 'specs', '900000'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'area'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'unit'), { recursive: true });
  fs.mkdirSync(path.join(root, 'config'));
  fs.writeFileSync(path.join(root, 'specs', '900000', 'state.json'), JSON.stringify({ cases: { '1': { rev: 2, contentHash: H('a') } } }));
  fs.writeFileSync(path.join(root, 'specs', '900000', 'readiness.json'), JSON.stringify([{ id: 1, verdict: 'READY', specHash: H('a'), override: null }]));
  fs.writeFileSync(path.join(root, 'specs', '900000', 'TC-1.md'), '# TC-1');
  fs.writeFileSync(path.join(root, 'config', 'suite-map.json'), JSON.stringify({ '900000': { tests: 'tests/area/', pages: 'pages/area/' } }));
  fs.writeFileSync(path.join(root, 'tests', 'area', 'a.spec.ts'), '// source: TC-1 rev 2 hash aaaaaaaa\ntest(1)\n');
  fs.writeFileSync(path.join(root, 'tests', 'unit', 'u.spec.ts'), '// source: TC-1 rev 9 hash 99999999\n');
  const c = loadPrecheckContext(root);
  expect(c.sourceLinks.map((l) => [l.file, l.hash8])).toEqual([['tests/area/a.spec.ts', 'aaaaaaaa']]);
  expect(precheckCase(1, c).status).toBe('NOT ELIGIBLE');
});

test('parseIdList: ranges, lists, TC- prefixes, errors', () => {
  expect(parseIdList('5-7,3,TC-9')).toEqual([3, 5, 6, 7, 9]);
  expect(parseIdList('1,1,2')).toEqual([1, 2]);
  for (const bad of ['', 'a', '3-1', '1-9999', '1,,2', '1-2-3']) expect(() => parseIdList(bad), bad).toThrow();
});

test('loadPrecheckContext reads state, readiness, spec files, suite map and pilot from disk', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-'));
  fs.mkdirSync(path.join(root, 'specs', '900000'), { recursive: true });
  fs.mkdirSync(path.join(root, 'specs', 'notes'));
  fs.mkdirSync(path.join(root, 'config'));
  fs.writeFileSync(path.join(root, 'specs', '900000', 'state.json'), JSON.stringify({ cases: { '1': { rev: 2, contentHash: H('a') } } }));
  fs.writeFileSync(path.join(root, 'specs', '900000', 'readiness.json'), JSON.stringify([{ id: 1, verdict: 'READY', specHash: H('a'), override: null }]));
  fs.writeFileSync(path.join(root, 'specs', '900000', 'TC-1.md'), '# TC-1');
  fs.writeFileSync(path.join(root, 'config', 'suite-map.json'), JSON.stringify({ '900000': { tests: 'tests/x/', pages: 'pages/x/' } }));
  const c = loadPrecheckContext(root);
  expect(precheckCase(1, c)).toMatchObject({ eligible: true, tests: 'tests/x/' });
  expect(c.pilot).toBeNull(); // no pilot.json is fine
  expect([...c.suites.keys()]).toEqual(['900000']);
});
