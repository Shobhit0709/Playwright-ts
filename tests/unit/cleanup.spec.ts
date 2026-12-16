import { test, expect } from '@playwright/test';
import { CleanupRegistry, isAutoName, isSafeToDelete, planCleanup, stampOf, whyNotSafe, type WorkflowRow } from '../../utils/cleanup';
import { uniqueName } from '../../utils/unique-name';

// FABRICATED rows: names and times are invented for these tests and come from no real run.
const NOW = new Date(Date.UTC(2030, 0, 2, 12, 0, 0, 0));
const old = uniqueName('x', new Date(Date.UTC(2030, 0, 1, 8, 30, 15, 123)));
const row = (name: string, version = 'v1 · Draft', status = 'Draft'): WorkflowRow => ({ name, version, status });

test.describe('names', () => {
  test('names made by uniqueName() are recognised, with and without a label', () => {
    expect(isAutoName(uniqueName(undefined, NOW))).toBe(true);
    expect(isAutoName(uniqueName('severity', NOW))).toBe(true);
  });
  test('the inspection name form AUTO-<label>-<stamp> is recognised', () => {
    expect(isAutoName('AUTO-INSPECT-20301231235959123')).toBe(true);
  });
  for (const bad of ['Audit_Audit for Store Management', 'AUTO-', 'AUTO-123', 'auto-20301231235959123', ' AUTO-20301231235959123', 'AUTO-20301231235959123 ', 'XAUTO-20301231235959123', 'AUTO-20301231235959123\n', 'AUTO-2030123123595912', 'AUTO-203012312359591234', 'AUTO-INSPECT']) {
    test(`not an AUTO- test name: ${JSON.stringify(bad)}`, () => expect(isAutoName(bad)).toBe(false));
  }
  test('stampOf reads the UTC time and rejects an impossible one', () => {
    expect(stampOf('AUTO-20300101083015123-x')?.toISOString()).toBe('2030-01-01T08:30:15.123Z');
    expect(stampOf('AUTO-INSPECT-20261215132858211')?.toISOString()).toBe('2026-12-15T13:28:58.211Z');
    expect(stampOf('AUTO-20301345250000000')).toBeNull();
    expect(stampOf('AUTO-INSPECT')).toBeNull();
  });
});

test.describe('one row', () => {
  test('an old never-published Draft AUTO- workflow is safe', () => expect(isSafeToDelete(row(old), NOW, 30)).toBe(true));
  test('a Published workflow is not', () => expect(whyNotSafe(row(old, 'v1 · Published', 'Active'), NOW, 30)).toMatch(/never-published Draft/));
  test('a Draft that has a published version ("v2 · Draft v1 published") is not', () => expect(isSafeToDelete(row(old, 'v2 · Draft v1 published', 'Active'), NOW, 30)).toBe(false));
  test('status other than Draft blocks, even with a Draft version cell', () => expect(whyNotSafe(row(old, 'v1 · Draft', 'Active'), NOW, 30)).toMatch(/not Draft/));
  test('Disabled status blocks', () => expect(isSafeToDelete(row(old, 'v1 · Draft', 'Disabled'), NOW, 30)).toBe(false));
  test('a name without the prefix blocks', () => expect(isSafeToDelete(row('Book AI Review'), NOW, 30)).toBe(false));
  test('a workflow younger than the minimum age blocks (a test may still use it)', () => {
    const fresh = uniqueName('x', new Date(NOW.getTime() - 5 * 60_000));
    expect(whyNotSafe(row(fresh), NOW, 30)).toMatch(/younger than 30 minutes/);
    expect(isSafeToDelete(row(fresh), NOW, 0)).toBe(true);
  });
  test('extra spaces in the version cell are tolerated; a different word is not', () => {
    expect(isSafeToDelete(row(old, 'v1  ·  Draft'), NOW, 30)).toBe(true);
    expect(isSafeToDelete(row(old, 'v1 · Drafty'), NOW, 30)).toBe(false);
  });
});

test.describe('the plan', () => {
  const a = uniqueName('a', new Date(Date.UTC(2030, 0, 1, 1, 0, 0, 1)));
  const b = uniqueName('b', new Date(Date.UTC(2030, 0, 1, 2, 0, 0, 1)));
  const c = uniqueName('c', new Date(Date.UTC(2030, 0, 1, 3, 0, 0, 1)));
  test('rows without the AUTO- prefix are never listed anywhere', () => {
    const p = planCleanup([row('Book AI Review', 'v2 · Published', 'Active'), row(a)], { now: NOW, max: 10 });
    expect(p.toDelete.map((r) => r.name)).toEqual([a]);
    expect(p.skipped).toEqual([]);
  });
  test('oldest first, limited to max, the rest deferred', () => {
    const p = planCleanup([row(c), row(a), row(b)], { now: NOW, max: 2 });
    expect(p.toDelete.map((r) => r.name)).toEqual([a, b]);
    expect(p.deferred.map((r) => r.name)).toEqual([c]);
  });
  test('max 0 deletes nothing', () => {
    const p = planCleanup([row(a)], { now: NOW, max: 0 });
    expect(p.toDelete).toEqual([]);
    expect(p.deferred.length).toBe(1);
  });
  test('a negative or fractional max never deletes more than allowed', () => {
    expect(planCleanup([row(a), row(b)], { now: NOW, max: -3 }).toDelete).toEqual([]);
    expect(planCleanup([row(a), row(b)], { now: NOW, max: 1.9 }).toDelete.length).toBe(1);
  });
  test('an AUTO- row that fails a rule is skipped with its reason, not deleted', () => {
    const p = planCleanup([row(a, 'v3 · Published', 'Active')], { now: NOW, max: 5 });
    expect(p.toDelete).toEqual([]);
    expect(p.skipped[0].reason).toMatch(/never-published Draft/);
  });
  test('two rows with the same name are both skipped (delete-by-name would be ambiguous)', () => {
    const p = planCleanup([row(a), row(a), row(b)], { now: NOW, max: 5 });
    expect(p.toDelete.map((r) => r.name)).toEqual([b]);
    expect(p.skipped.filter((s) => s.name === a).length).toBe(2);
  });
  test('the real leftover from the inspection is planned, being an old Draft', () => {
    const p = planCleanup([row('AUTO-INSPECT-20261215132858211')], { now: new Date('2026-12-16T12:00:00Z'), max: 5 });
    expect(p.toDelete.map((r) => r.name)).toEqual(['AUTO-INSPECT-20261215132858211']);
  });
});

test.describe('the cleanup registry', () => {
  const n1 = uniqueName('one', new Date(Date.UTC(2030, 0, 1, 1, 0, 0, 1)));
  const n2 = uniqueName('two', new Date(Date.UTC(2030, 0, 1, 2, 0, 0, 1)));
  test('runs every registered item, newest first, then forgets them', async () => {
    const order: string[] = [];
    const reg = new CleanupRegistry({ workflow: async (n) => void order.push(n) });
    reg.register('workflow', n1);
    reg.register('workflow', n2);
    expect(await reg.runAll()).toEqual([]);
    expect(order).toEqual([n2, n1]);
    expect(reg.pending.length).toBe(0);
  });
  test('registering the same item twice cleans it once', async () => {
    const order: string[] = [];
    const reg = new CleanupRegistry({ workflow: async (n) => void order.push(n) });
    reg.register('workflow', n1);
    reg.register('workflow', n1);
    await reg.runAll();
    expect(order).toEqual([n1]);
  });
  test('a failing handler does not stop the others and is reported with its name', async () => {
    const done: string[] = [];
    const reg = new CleanupRegistry({
      workflow: async (n) => {
        if (n === n2) throw new Error('could not delete\nsecond line is dropped');
        done.push(n);
      },
    });
    reg.register('workflow', n1);
    reg.register('workflow', n2);
    const failures = await reg.runAll();
    expect(done).toEqual([n1]);
    expect(failures).toEqual([{ kind: 'workflow', name: n2, error: 'could not delete' }]);
  });
  test('a name that is not an AUTO- test name cannot be registered', () => {
    const reg = new CleanupRegistry({ workflow: async () => {} });
    expect(() => reg.register('workflow', 'Book AI Review')).toThrow(/not an AUTO- test name/);
    expect(reg.pending.length).toBe(0);
  });
  test('an unknown kind cannot be registered (including inherited object keys)', () => {
    const reg = new CleanupRegistry({ workflow: async () => {} });
    expect(() => reg.register('form', n1)).toThrow(/no handler/);
    expect(() => reg.register('toString', n1)).toThrow(/no handler/);
  });
});
