import { test, expect } from '@playwright/test';
import { compare, applyComparison, diffSteps } from '../../utils/sync';
import { hashContent, normalise, contentOf } from '../../utils/content-hash';
import { A, B, B_CHANGED, C, D, baseState, content, fetched } from './fixtures/sync-state.fixture';

// All data here is fabricated (see fixtures/sync-state.fixture.ts).

test.describe('compare', () => {
  test('classifies new, changed, removed, metadata-only and unchanged', () => {
    const cmp = compare(baseState(), [
      fetched(1001, 3, A), // same rev, same hash -> unchanged
      fetched(1002, 5, B_CHANGED), // hash differs -> changed
      fetched(1003, 9, C), // rev moved, same hash -> metadata-only
      fetched(1006, 1, content('Fabricated case F', [['Do F', 'F done']])), // not in state -> new
      // 1004 missing from suite -> removed; 1005 already removed -> not reported again
    ]);
    expect(cmp.unchanged).toEqual([1001]);
    expect(cmp.changed.map((c) => [c.after.id, c.before.rev, c.after.rev])).toEqual([[1002, 4, 5]]);
    expect(cmp.metadataOnly).toEqual([{ id: 1003, fromRev: 5, toRev: 9, title: 'Fabricated case C' }]);
    expect(cmp.added.map((a) => [a.after.id, a.readded])).toEqual([[1006, false]]);
    expect(cmp.removed.map((r) => r.id)).toEqual([1004]);
  });

  test('a previously removed case that reappears is NEW (re-added)', () => {
    const cmp = compare(baseState(), [fetched(1005, 2, content('Fabricated case E', [['Do E', 'E done']]))], [1005]);
    expect(cmp.added.map((a) => [a.after.id, a.readded])).toEqual([[1005, true]]);
  });

  test('with --ids scope, cases outside the scope are never reported as removed', () => {
    const cmp = compare(baseState(), [fetched(1001, 3, A)], [1001]);
    expect(cmp.removed).toEqual([]);
    expect(cmp.unchanged).toEqual([1001]);
  });

  test('no saved state: everything is NEW', () => {
    const cmp = compare(undefined, [fetched(1001, 3, A), fetched(1002, 4, B)]);
    expect(cmp.added.map((a) => a.after.id)).toEqual([1001, 1002]);
    expect(cmp.removed).toEqual([]);
  });

  test('cases with shared steps are listed for a manual check', () => {
    const cmp = compare(baseState(), [fetched(1001, 3, A, true)], [1001]);
    expect(cmp.sharedSteps).toEqual([{ id: 1001, title: 'Fabricated case A' }]);
  });

  test('applyComparison records the new rev/hash, metadata-only rev and removal without mutating input', () => {
    const state = baseState();
    const before = JSON.stringify(state);
    const cmp = compare(state, [fetched(1001, 3, A), fetched(1002, 5, B_CHANGED), fetched(1003, 9, C)]);
    const next = applyComparison(state, cmp, { plan: 1, suite: 2, now: 'NOW' });
    expect(JSON.stringify(state)).toBe(before);
    expect(next.cases['1002']).toMatchObject({ rev: 5, lastSeenRev: 5, contentHash: hashContent(B_CHANGED), fetchedAt: 'NOW' });
    expect(next.cases['1003']).toMatchObject({ rev: 5, lastSeenRev: 9 }); // spec on disk still rev 5
    expect(next.cases['1004'].removedAt).toBe('NOW');
    // A metadata-only change is reported once: the next sync sees it as unchanged.
    expect(compare(next, [fetched(1003, 9, C)], [1003]).unchanged).toEqual([1003]);
  });
});

test.describe('content hash', () => {
  test('ignores whitespace, non-breaking spaces and line-ending differences', () => {
    const a = content('Title', [['Open  the\u00a0page', 'Page\r\nopens']]);
    const b = content(' Title ', [['Open the page', 'Page\nopens']]);
    expect(hashContent(a)).toBe(hashContent(b));
    expect(normalise('  a \u00a0 b \r\n\r\n\r\n c ')).toBe('a b\n\nc');
  });

  test('changes when an expected result changes', () => {
    expect(hashContent(B)).not.toBe(hashContent(B_CHANGED));
  });

  test('state, tags and other metadata are not part of the content', () => {
    // contentOf only reads title, priority, description sections and steps; extra fields are ignored.
    const base = { title: 'T', priority: '1', sections: { other: [] }, steps: [{ action: 'x', expected: 'y' }] };
    const withMeta = { ...base, state: 'Closed', tags: 'smoke', assignedTo: 'someone' };
    expect(hashContent(contentOf(withMeta))).toBe(hashContent(contentOf(base)));
  });

  test('other description sections are part of the content', () => {
    expect(hashContent(content('T', [], { otherSections: [{ label: 'Preconditions', text: 'x' }] }))).not.toBe(
      hashContent(content('T', [])),
    );
  });
});

test.describe('diffSteps', () => {
  const s = (a: string, e: string) => ({ action: a, expected: e });

  test('one inserted step shows as one added row, not a cascade of changes', () => {
    const rows = diffSteps([s('1', 'a'), s('2', 'b'), s('3', 'c')], [s('1', 'a'), s('new', 'n'), s('2', 'b'), s('3', 'c')]);
    expect(rows.map((r) => r.kind)).toEqual(['same', 'added', 'same', 'same']);
  });

  test('an edited expected result shows as one changed row', () => {
    const rows = diffSteps([s('1', 'a'), s('2', 'b')], [s('1', 'a'), s('2', 'B!')]);
    expect(rows.map((r) => r.kind)).toEqual(['same', 'changed']);
  });

  test('a deleted step shows as removed', () => {
    const rows = diffSteps([s('1', 'a'), s('2', 'b')], [s('1', 'a')]);
    expect(rows.map((r) => r.kind)).toEqual(['same', 'removed']);
  });
});
