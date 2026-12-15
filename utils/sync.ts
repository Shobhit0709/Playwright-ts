import fs from 'node:fs';
import { HASH_VERSION, hash8, type HashedContent } from './content-hash';
import { cell } from './spec-render';

// ---------- state.json ----------

export interface CaseState {
  /** Rev of the spec currently on disk (used to name history files). */
  rev: number;
  /** Rev seen at the last sync, so a metadata-only change is reported once. */
  lastSeenRev: number;
  changedDate: string;
  contentHash: string;
  title: string;
  /** When the spec on disk was written. */
  fetchedAt: string;
  content: HashedContent;
  hasSharedSteps: boolean;
  removedAt: string | null;
}

export interface SuiteState {
  plan: number;
  suite: number;
  hashVersion: number;
  updatedAt: string;
  cases: Record<string, CaseState>;
}

export function readState(file: string): SuiteState | undefined {
  if (!fs.existsSync(file)) return undefined;
  const state = JSON.parse(fs.readFileSync(file, 'utf8')) as SuiteState;
  if (state.hashVersion !== HASH_VERSION) {
    throw new Error(
      `${file} uses hashVersion ${state.hashVersion}, this code uses ${HASH_VERSION}. ` +
        'Hashes are not comparable; migrate the state file before syncing.',
    );
  }
  return state;
}

export function writeState(file: string, state: SuiteState) {
  const sorted: Record<string, CaseState> = {};
  for (const id of Object.keys(state.cases).sort((a, b) => Number(a) - Number(b))) sorted[id] = state.cases[id];
  fs.writeFileSync(file, JSON.stringify({ ...state, cases: sorted }, null, 2) + '\n', 'utf8');
}

// ---------- comparison ----------

/** What sync needs to know about a case fetched from Azure. */
export interface FetchedCase {
  id: number;
  rev: number;
  changedDate: string;
  title: string;
  contentHash: string;
  content: HashedContent;
  hasSharedSteps: boolean;
}

export interface Comparison {
  added: { after: FetchedCase; readded: boolean }[];
  changed: { before: CaseState; after: FetchedCase }[];
  removed: { id: number; before: CaseState }[];
  /** Hash equal but rev moved since the last sync. */
  metadataOnly: { id: number; fromRev: number; toRev: number; title: string }[];
  /** Hash equal and rev unchanged since the last sync. */
  unchanged: number[];
  /** Fetched cases whose steps contain a shared step reference (content inside is not compared). */
  sharedSteps: { id: number; title: string }[];
}

/**
 * Compares fetched cases with the saved state.
 * With `scopeIds` (an --ids run), nothing outside those IDs is reported, and nothing is reported as removed.
 */
export function compare(state: SuiteState | undefined, fetched: FetchedCase[], scopeIds?: number[]): Comparison {
  const result: Comparison = { added: [], changed: [], removed: [], metadataOnly: [], unchanged: [], sharedSteps: [] };
  const cases = state?.cases ?? {};

  for (const f of fetched) {
    const s = cases[String(f.id)];
    if (f.hasSharedSteps) result.sharedSteps.push({ id: f.id, title: f.title });
    if (!s || s.removedAt) result.added.push({ after: f, readded: !!s?.removedAt });
    else if (s.contentHash !== f.contentHash) result.changed.push({ before: s, after: f });
    else if (s.lastSeenRev !== f.rev) result.metadataOnly.push({ id: f.id, fromRev: s.lastSeenRev, toRev: f.rev, title: f.title });
    else result.unchanged.push(f.id);
  }

  if (!scopeIds) {
    const seen = new Set(fetched.map((f) => f.id));
    for (const [key, s] of Object.entries(cases)) {
      if (!s.removedAt && !seen.has(Number(key))) result.removed.push({ id: Number(key), before: s });
    }
    result.removed.sort((a, b) => a.id - b.id);
  }
  return result;
}

/** True when the run found anything to record: NEW, CHANGED, REMOVED or a metadata-only rev move. */
export function hasChanges(cmp: Comparison): boolean {
  return cmp.added.length + cmp.changed.length + cmp.removed.length + cmp.metadataOnly.length > 0;
}

export interface OutputPlan {
  state: boolean;
  manifest: boolean;
  report: boolean;
}

/**
 * Which summary files a sync run should (re)write. When nothing is new, changed or removed
 * (and no rev moved), the previous state.json, manifest.json and sync-report.md stay exactly as they are,
 * so a no-op run leaves no diff. A file that does not exist yet is always written.
 */
export function planOutputs(cmp: Comparison, exists: OutputPlan): OutputPlan {
  const changed = hasChanges(cmp);
  return { state: changed || !exists.state, manifest: changed || !exists.manifest, report: changed || !exists.report };
}

/** Returns the state after a sync. Pure: the input state is not modified. */
export function applyComparison(
  state: SuiteState | undefined,
  cmp: Comparison,
  meta: { plan: number; suite: number; now: string },
): SuiteState {
  const cases: Record<string, CaseState> = structuredClone(state?.cases ?? {});
  const write = (f: FetchedCase) => {
    cases[String(f.id)] = {
      rev: f.rev,
      lastSeenRev: f.rev,
      changedDate: f.changedDate,
      contentHash: f.contentHash,
      title: f.title,
      fetchedAt: meta.now,
      content: f.content,
      hasSharedSteps: f.hasSharedSteps,
      removedAt: null,
    };
  };
  for (const a of cmp.added) write(a.after);
  for (const c of cmp.changed) write(c.after);
  for (const m of cmp.metadataOnly) cases[String(m.id)].lastSeenRev = m.toRev;
  for (const r of cmp.removed) cases[String(r.id)].removedAt = meta.now;
  return { plan: meta.plan, suite: meta.suite, hashVersion: HASH_VERSION, updatedAt: meta.now, cases };
}

// ---------- step diff ----------

type Step = { action: string; expected: string };
export type StepRow =
  | { kind: 'same'; before: Step; after: Step; beforeNo: number; afterNo: number }
  | { kind: 'changed'; before: Step; after: Step; beforeNo: number; afterNo: number }
  | { kind: 'removed'; before: Step; beforeNo: number }
  | { kind: 'added'; after: Step; afterNo: number };

/** LCS-based diff of two step lists. A removed run directly followed by an added run is paired into "changed" rows. */
export function diffSteps(before: Step[], after: Step[]): StepRow[] {
  const key = (s: Step) => `${s.action}\u0000${s.expected}`;
  const n = before.length;
  const m = after.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = key(before[i]) === key(after[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);

  const raw: StepRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && key(before[i]) === key(after[j])) {
      raw.push({ kind: 'same', before: before[i], after: after[j], beforeNo: i + 1, afterNo: j + 1 });
      i++;
      j++;
    } else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) {
      raw.push({ kind: 'added', after: after[j], afterNo: j + 1 });
      j++;
    } else {
      raw.push({ kind: 'removed', before: before[i], beforeNo: i + 1 });
      i++;
    }
  }

  // Pair removed/added runs (in either order) between "same" rows into "changed" rows.
  const rows: StepRow[] = [];
  for (let k = 0; k < raw.length; ) {
    if (raw[k].kind === 'same') {
      rows.push(raw[k++]);
      continue;
    }
    const removed: Extract<StepRow, { kind: 'removed' }>[] = [];
    const added: Extract<StepRow, { kind: 'added' }>[] = [];
    while (k < raw.length && raw[k].kind !== 'same') {
      const r = raw[k++];
      if (r.kind === 'removed') removed.push(r);
      else if (r.kind === 'added') added.push(r);
    }
    const pairs = Math.min(removed.length, added.length);
    for (let p = 0; p < pairs; p++) {
      rows.push({ kind: 'changed', before: removed[p].before, after: added[p].after, beforeNo: removed[p].beforeNo, afterNo: added[p].afterNo });
    }
    rows.push(...removed.slice(pairs), ...added.slice(pairs));
  }
  return rows;
}

// ---------- report ----------

export interface ReportMeta {
  plan: number;
  suite: number;
  suiteName?: string;
  runAt: string;
  scope: string;
  dryRun: boolean;
  /** Directory where specs live, for links in the report (relative to the report file). */
  specDir: string;
  /** Tests that cite each case via "// source:" comments. */
  linkedTests: Map<number, string[]>;
  /** History files written (or that would be written) per changed case. */
  historyFiles: Map<number, string>;
}

const TEXT_FIELDS: { key: keyof HashedContent; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'priority', label: 'Priority' },
  { key: 'prerequisites', label: 'Prerequisites' },
  { key: 'testData', label: 'Test Data' },
  { key: 'otherSections', label: 'Other description sections' },
  { key: 'description', label: 'Description' },
];

function fieldText(c: HashedContent, key: keyof HashedContent): string {
  const v = c[key];
  if (key === 'otherSections') return (v as HashedContent['otherSections']).map((o) => `${o.label}: ${o.text}`).join('\n');
  return String(v);
}

export function renderReport(cmp: Comparison, meta: ReportMeta): string {
  const L: string[] = [];
  const metadataNote = cmp.metadataOnly.length ? ` (${cmp.metadataOnly.length} metadata-only)` : '';
  L.push(`# Sync report: suite ${meta.suite}${meta.suiteName ? ` (${meta.suiteName})` : ''}, plan ${meta.plan}`, '');
  L.push(`Run: ${meta.runAt}  `, `Scope: ${meta.scope}${meta.dryRun ? '  \nDry run: nothing was written.' : ''}`, '');
  L.push('| NEW | CHANGED | REMOVED | UNCHANGED | Needs manual check |', '|---|---|---|---|---|');
  L.push(
    `| ${cmp.added.length} | ${cmp.changed.length} | ${cmp.removed.length} | ${cmp.unchanged.length + cmp.metadataOnly.length}${metadataNote} | ${cmp.sharedSteps.length} |`,
    '',
  );

  const linked = (id: number) => {
    const t = meta.linkedTests.get(id);
    return t?.length ? `Linked tests: ${t.map((x) => `\`${x}\``).join(', ')}` : 'Linked tests: none';
  };

  L.push('## NEW', '');
  if (!cmp.added.length) L.push('_None._', '');
  for (const a of cmp.added) {
    L.push(`- **TC-${a.after.id}** rev ${a.after.rev}: ${a.after.title}${a.readded ? ' _(re-added after being removed)_' : ''}`);
  }
  if (cmp.added.length) L.push('');

  L.push('## CHANGED', '');
  if (!cmp.changed.length) L.push('_None._', '');
  for (const c of cmp.changed) {
    const id = c.after.id;
    L.push(`### TC-${id}: ${c.after.title} (rev ${c.before.rev} → ${c.after.rev})`, '');
    L.push(`Hash ${hash8(c.before.contentHash)} → ${hash8(c.after.contentHash)}. ${linked(id)}.`);
    const hist = meta.historyFiles.get(id);
    if (hist) L.push(`Previous spec: \`${hist}\``);
    L.push('');

    const changedFields = TEXT_FIELDS.filter((f) => fieldText(c.before.content, f.key) !== fieldText(c.after.content, f.key));
    if (changedFields.length) {
      L.push('| Field | Before | After |', '|---|---|---|');
      for (const f of changedFields) {
        L.push(`| ${f.label} | ${cell(fieldText(c.before.content, f.key))} | ${cell(fieldText(c.after.content, f.key))} |`);
      }
      L.push('');
    }

    const rows = diffSteps(c.before.content.steps, c.after.content.steps);
    if (rows.some((r) => r.kind !== 'same')) {
      L.push('| Change | # before | Before: action | Before: expected | # after | After: action | After: expected |');
      L.push('|---|---|---|---|---|---|---|');
      for (const r of rows) {
        const b = r.kind === 'added' ? undefined : r.before;
        const a = r.kind === 'removed' ? undefined : r.after;
        const bNo = r.kind === 'added' ? '' : String(r.beforeNo);
        const aNo = r.kind === 'removed' ? '' : String(r.afterNo);
        const label = { same: '', changed: '**changed**', removed: '**removed**', added: '**added**' }[r.kind];
        L.push(
          `| ${label} | ${bNo} | ${b ? cell(b.action) : ''} | ${b ? cell(b.expected) : ''} | ${aNo} | ${a ? cell(a.action) : ''} | ${a ? cell(a.expected) : ''} |`,
        );
      }
      L.push('');
    }
  }

  L.push('## REMOVED', '');
  if (!cmp.removed.length) L.push('_None._', '');
  for (const r of cmp.removed) {
    L.push(`- **TC-${r.id}** (last rev ${r.before.rev}): ${r.before.title}. Spec kept at \`${meta.specDir}/TC-${r.id}.md\`. ${linked(r.id)}.`);
  }
  if (cmp.removed.length) L.push('');

  L.push('## Needs manual check: shared steps', '');
  if (!cmp.sharedSteps.length) L.push('_None._', '');
  else L.push('These cases use shared steps (compref). Changes inside a shared step are not detected by sync; check them in Azure.', '');
  for (const s of cmp.sharedSteps) L.push(`- **TC-${s.id}**: ${s.title}`);
  if (cmp.sharedSteps.length) L.push('');

  L.push('## UNCHANGED', '');
  if (cmp.metadataOnly.length) {
    L.push('Metadata-only (rev changed, content hash equal):', '');
    for (const m of cmp.metadataOnly) L.push(`- TC-${m.id} rev ${m.fromRev} → ${m.toRev}: ${m.title}`);
    L.push('');
  }
  L.push(cmp.unchanged.length ? `Unchanged: ${cmp.unchanged.map((id) => `TC-${id}`).join(', ')}` : '_No fully unchanged cases._', '');
  return L.join('\n');
}
