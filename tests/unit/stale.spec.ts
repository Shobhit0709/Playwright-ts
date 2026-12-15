import { test, expect } from '@playwright/test';
import { classifyLinks, parseSourceLinks } from '../../utils/source-links';

// Fabricated test sources and state (no Azure data).

test('parses source comments with file and line', () => {
  const text = "import x from 'y';\n// source: TC-1001 rev 3 hash 1a2b3c4d\ntest('[TC-1001] t', () => {});\n  //source: TC-1002 rev 4 hash DEADBEEF";
  expect(parseSourceLinks('tests/a.spec.ts', text)).toEqual([
    { file: 'tests/a.spec.ts', line: 2, id: 1001, rev: 3, hash8: '1a2b3c4d' },
    { file: 'tests/a.spec.ts', line: 4, id: 1002, rev: 4, hash8: 'deadbeef' },
  ]);
});

test('classifies OK, STALE, REMOVED and UNKNOWN links', () => {
  const links = parseSourceLinks(
    'tests/b.spec.ts',
    [
      '// source: TC-1001 rev 3 hash aaaaaaaa',
      '// source: TC-1002 rev 4 hash bbbbbbbb',
      '// source: TC-1003 rev 1 hash cccccccc',
      '// source: TC-1009 rev 1 hash dddddddd',
    ].join('\n'),
  );
  const cases = new Map([
    [1001, { contentHash: 'aaaaaaaa' + '0'.repeat(56), rev: 3, removedAt: null }],
    [1002, { contentHash: 'ffffffff' + '0'.repeat(56), rev: 6, removedAt: null }],
    [1003, { contentHash: 'cccccccc' + '0'.repeat(56), rev: 1, removedAt: '2026-01-02T00:00:00Z' }],
  ]);
  const r = classifyLinks(links, cases);
  expect(r.ok.map((l) => l.id)).toEqual([1001]);
  expect(r.stale.map((l) => [l.id, l.rev, l.currentRev, l.currentHash8])).toEqual([[1002, 4, 6, 'ffffffff']]);
  expect(r.removed.map((l) => l.id)).toEqual([1003]);
  expect(r.unknown.map((l) => l.id)).toEqual([1009]);
});
