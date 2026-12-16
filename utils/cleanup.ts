/**
 * Safety rules for removing the test data that tests leave on QA ("AUTO-" workflows).
 * Pure code: no browser, no network. The cleanup script and any test-side cleanup must both ask `isSafeToDelete`
 * before anything is deleted, so the rule exists in exactly one place.
 *
 * A workflow may be deleted only if ALL hold:
 *  - its name was made by `uniqueName()` ("AUTO-<17-digit UTC stamp>[-label]") or is an inspection name
 *    ("AUTO-<label>-<17-digit stamp>");
 *  - it is a Draft that was never published: version cell "v<N> · Draft" and status "Draft" (a cell like
 *    "v2 · Draft v1 published" means a published version exists, so it is NOT deletable);
 *  - when a stamp is known, it is not newer than `minAgeMinutes` (so a test that is still running is never cleaned).
 */
import { AUTO_PREFIX } from './unique-name';

export interface WorkflowRow {
  /** First line of the WORKFLOW cell: the workflow name only, without the module line. */
  name: string;
  /** VERSION cell, e.g. "v1 · Draft", "v8 · Published", "v2 · Draft v1 published". */
  version: string;
  /** STATUS cell, e.g. "Draft", "Active". */
  status: string;
}

export interface Skipped extends WorkflowRow {
  reason: string;
}

export interface CleanupPlan {
  /** Rows that pass every rule, oldest first, at most `max`. */
  toDelete: WorkflowRow[];
  /** Matching rows beyond `max`; they stay for the next run. */
  deferred: WorkflowRow[];
  /** AUTO- rows that failed a rule, with the reason. Rows without the AUTO- prefix are never listed. */
  skipped: Skipped[];
}

const STAMP = '\\d{17}';
/** "AUTO-<stamp>" or "AUTO-<stamp>-<label>" or "AUTO-<label>-<stamp>". The whole name must match; no spaces at the ends. */
export const AUTO_NAME = new RegExp(
  `^${AUTO_PREFIX}(?:${STAMP}(?:-[A-Za-z0-9 _().-]{1,100})?|[A-Za-z0-9 _().-]{1,100}-${STAMP})$`,
);
const DRAFT_NEVER_PUBLISHED = /^v\d+ · Draft$/;

/** The yyyyMMddHHmmssSSS stamp in a name, as a UTC Date, or null when the name has none or it is not a real time. */
export function stampOf(name: string): Date | null {
  const m = name.match(new RegExp(`(?:^${AUTO_PREFIX}|-)(${STAMP})(?:-|$)`));
  if (!m) return null;
  const s = m[1];
  const d = new Date(
    Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14), +s.slice(14, 17)),
  );
  return Number.isNaN(d.getTime()) || d.toISOString().replace(/\D/g, '').slice(0, 17) !== s ? null : d;
}

export function isAutoName(name: string): boolean {
  return AUTO_NAME.test(name);
}

/** Why a row must NOT be deleted, or null when it may be. */
export function whyNotSafe(row: WorkflowRow, now: Date, minAgeMinutes: number): string | null {
  if (!isAutoName(row.name)) return 'name is not an AUTO- test name';
  if (!DRAFT_NEVER_PUBLISHED.test(row.version.replace(/\s+/g, ' ').trim())) return `version is "${row.version}", not a never-published Draft`;
  if (row.status.trim() !== 'Draft') return `status is "${row.status}", not Draft`;
  const at = stampOf(row.name);
  if (!at) return 'name has no valid time stamp';
  if (now.getTime() - at.getTime() < minAgeMinutes * 60_000) return `younger than ${minAgeMinutes} minutes (a test may still be using it)`;
  return null;
}

export function isSafeToDelete(row: WorkflowRow, now: Date, minAgeMinutes: number): boolean {
  return whyNotSafe(row, now, minAgeMinutes) === null;
}

export function planCleanup(rows: WorkflowRow[], opts: { now?: Date; max: number; minAgeMinutes?: number }): CleanupPlan {
  const now = opts.now ?? new Date();
  const minAge = opts.minAgeMinutes ?? 30;
  const ok: WorkflowRow[] = [];
  const skipped: Skipped[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.name.startsWith(AUTO_PREFIX)) continue; // someone else's data: not even listed
    if (seen.has(row.name)) { skipped.push({ ...row, reason: 'name appears more than once in the list' }); continue; }
    seen.add(row.name);
    const why = whyNotSafe(row, now, minAge);
    if (why) skipped.push({ ...row, reason: why });
    else ok.push(row);
  }
  // A duplicate name would make "delete that one" ambiguous, so every copy is skipped.
  const dup = new Set(skipped.filter((s) => s.reason.startsWith('name appears')).map((s) => s.name));
  const clean = ok.filter((r) => !dup.has(r.name));
  for (const r of ok) if (dup.has(r.name)) skipped.push({ ...r, reason: 'name appears more than once in the list' });
  clean.sort((a, b) => (stampOf(a.name)!.getTime() - stampOf(b.name)!.getTime()) || a.name.localeCompare(b.name));
  const max = Math.max(0, Math.floor(opts.max));
  return { toDelete: clean.slice(0, max), deferred: clean.slice(max), skipped };
}

/** Deletes one thing a test created. Must throw if it could not be removed. */
export type CleanupHandler = (name: string) => Promise<void>;

export interface CleanupFailure {
  kind: string;
  name: string;
  error: string;
}

/**
 * What one test created and must remove again. `register` is called the moment the test creates something, so a test
 * that fails halfway still cleans up. Only AUTO- test names can be registered, so a test can never schedule the deletion
 * of someone else's data. `runAll` runs the handlers newest first, keeps going after a failure and returns every failure.
 */
export class CleanupRegistry {
  private readonly items: { kind: string; name: string }[] = [];

  constructor(private readonly handlers: Record<string, CleanupHandler>) {}

  register(kind: string, name: string): void {
    if (!Object.prototype.hasOwnProperty.call(this.handlers, kind)) throw new Error(`cleanup: no handler for kind "${kind}"`);
    if (!isAutoName(name)) throw new Error(`cleanup: refusing to register "${name}": not an AUTO- test name`);
    if (this.items.some((i) => i.kind === kind && i.name === name)) return;
    this.items.push({ kind, name });
  }

  get pending(): readonly { kind: string; name: string }[] {
    return this.items;
  }

  async runAll(): Promise<CleanupFailure[]> {
    const failures: CleanupFailure[] = [];
    for (const item of [...this.items].reverse()) {
      try {
        await this.handlers[item.kind](item.name);
      } catch (e) {
        failures.push({ kind: item.kind, name: item.name, error: String((e as Error)?.message ?? e).split('\n')[0].slice(0, 300) });
      }
    }
    this.items.length = 0;
    return failures;
  }
}
