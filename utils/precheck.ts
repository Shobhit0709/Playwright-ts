import fs from 'node:fs';
import path from 'node:path';
import type { SuiteMap } from './suite-map';
import { scanSourceLinks, type SourceLink } from './source-links';

/**
 * Pure eligibility check for test generation (npm run generate:precheck). A case is ELIGIBLE (or ELIGIBLE_REGENERATE) only when:
 *  - it is in exactly one suite's state.json and not removed, and its spec file exists;
 *  - the suite is in config/suite-map.json (a folder is never guessed);
 *  - its effective readiness verdict is READY (a human override wins over the agent's verdict);
 *  - it is not on hold in config/pilot.json;
 *  - its readiness specHash equals the current contentHash (otherwise it is OUTDATED and must be re-reviewed).
 * and, from the "// source: TC-<id> rev <rev> hash <hash8>" comments in tests/ (utils/source-links.ts):
 *  - no test exists yet                                -> ELIGIBLE
 *  - a test exists but its hash8 differs from the case -> ELIGIBLE_REGENERATE (only after a human reviewed the diff)
 *  - a test exists with the current hash8              -> NOT ELIGIBLE ("already has an up-to-date test")
 * All reasons that apply are reported, not only the first.
 */
export interface SuiteSnapshot {
  cases: Record<string, { rev?: number; contentHash: string; removedAt?: string | null }>;
  /** Parsed readiness.json, or null when the suite has none. */
  readiness: { id: number; verdict: string; specHash: string; override?: { verdict: string; by?: string } | null }[] | null;
  /** IDs that have a TC-<id>.md file in the suite folder. */
  specFiles: Set<number>;
}

export interface PrecheckContext {
  suites: Map<string, SuiteSnapshot>;
  suiteMap: SuiteMap;
  pilot: { cases?: { id: number; onHold?: boolean; holdReason?: string }[] } | null;
  /** "// source:" comments found in tests/ (not tests/unit). */
  sourceLinks: SourceLink[];
}

export type PrecheckStatus = 'ELIGIBLE' | 'ELIGIBLE_REGENERATE' | 'NOT ELIGIBLE';

export interface PrecheckResult {
  id: number;
  status: PrecheckStatus;
  /** True for ELIGIBLE and ELIGIBLE_REGENERATE. */
  eligible: boolean;
  /** Existing tests for the case (from their source comments), with the hash8 each was generated from. */
  existing?: { file: string; line: number; hash8: string }[];
  reasons: string[];
  suite?: string;
  /** Effective verdict (override wins), when the case has a readiness entry. */
  verdict?: string;
  rev?: number;
  hash8?: string;
  tests?: string;
  pages?: string;
}

export function precheckCase(id: number, ctx: PrecheckContext): PrecheckResult {
  const inSuites = [...ctx.suites.entries()].filter(([, s]) => Object.prototype.hasOwnProperty.call(s.cases, String(id)));
  if (inSuites.length === 0) return { id, status: 'NOT ELIGIBLE', eligible: false, reasons: [`TC-${id} is not in any specs/*/state.json (run npm run sync)`] };
  if (inSuites.length > 1) {
    return { id, status: 'NOT ELIGIBLE', eligible: false, reasons: [`TC-${id} is in more than one suite (${inSuites.map(([n]) => n).join(', ')}); cannot choose a folder`] };
  }
  const [suite, snap] = inSuites[0];
  const state = snap.cases[String(id)];
  const reasons: string[] = [];
  const result: PrecheckResult = { id, status: 'NOT ELIGIBLE', eligible: false, reasons, suite, rev: state.rev, hash8: state.contentHash.slice(0, 8) };

  if (state.removedAt) reasons.push(`removed from the suite (${state.removedAt})`);
  if (!snap.specFiles.has(id)) reasons.push(`spec file TC-${id}.md not found in specs/${suite}/`);

  const folders = ctx.suiteMap[suite];
  if (!folders) reasons.push(`suite ${suite} is not in config/suite-map.json: add it (a folder is never guessed)`);

  const entry = snap.readiness?.find((e) => e.id === id);
  if (!entry) {
    reasons.push('no readiness entry (UNREVIEWED): run the readiness-reviewer first');
  } else {
    const verdict = entry.override?.verdict ?? entry.verdict;
    result.verdict = verdict;
    if (verdict !== 'READY') {
      reasons.push(entry.override ? `effective verdict is ${verdict} (override by ${entry.override.by ?? 'unknown'}; agent said ${entry.verdict})` : `verdict is ${verdict}, not READY`);
    }
    if (entry.specHash !== state.contentHash) reasons.push('OUTDATED: readiness specHash differs from the current contentHash; re-review the case first');
  }

  const held = ctx.pilot?.cases?.find((c) => c.id === id && c.onHold);
  if (held) reasons.push(`on hold in config/pilot.json${held.holdReason ? `: ${held.holdReason}` : ''}`);

  const existing = ctx.sourceLinks.filter((l) => l.id === id).map((l) => ({ file: l.file, line: l.line, hash8: l.hash8 }));
  if (existing.length > 0) {
    result.existing = existing;
    const current = existing.find((e) => e.hash8.toLowerCase() === state.contentHash.slice(0, 8).toLowerCase());
    if (current) reasons.push(`already has an up-to-date test (${current.file}:${current.line}, hash8 ${current.hash8})`);
  }

  if (reasons.length === 0 && folders) {
    result.eligible = true;
    result.tests = folders.tests;
    result.pages = folders.pages;
    result.status = existing.length > 0 ? 'ELIGIBLE_REGENERATE' : 'ELIGIBLE';
  }
  return result;
}

export function formatPrecheck(r: PrecheckResult): string {
  const base = `TC-${r.id}  suite ${r.suite}  rev ${r.rev}  hash8 ${r.hash8}  tests: ${r.tests}  pages: ${r.pages}`;
  if (r.status === 'ELIGIBLE') return `ELIGIBLE             ${base}`;
  if (r.status === 'ELIGIBLE_REGENERATE') {
    const old = (r.existing ?? []).map((e) => `${e.file}:${e.line} (generated from hash8 ${e.hash8})`).join(', ');
    return `ELIGIBLE_REGENERATE  ${base}  existing: ${old}  (regenerate only after a human reviewed the case diff in sync-report.md)`;
  }
  return `NOT ELIGIBLE         TC-${r.id}  ${r.reasons.join('; ')}`;
}

/** "154916-154920,154943" -> [154916, ..., 154920, 154943]. Throws on anything else. */
export function parseIdList(spec: string): number[] {
  const ids = new Set<number>();
  for (const raw of spec.split(',')) {
    const part = raw.trim().replace(/TC-/gi, '');
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) throw new Error(`Bad id "${raw}" in --ids`);
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (to < from || to - from > 500) throw new Error(`Bad range "${raw}" in --ids`);
    for (let i = from; i <= to; i++) ids.add(i);
  }
  if (ids.size === 0) throw new Error('--ids is empty');
  return [...ids].sort((a, b) => a - b);
}

/** Reads the real files under `root`. Missing readiness.json or pilot.json is allowed; a missing suite map is not. */
export function loadPrecheckContext(root: string): PrecheckContext {
  const specs = path.join(root, 'specs');
  const suites = new Map<string, SuiteSnapshot>();
  if (fs.existsSync(specs)) {
    for (const d of fs.readdirSync(specs, { withFileTypes: true })) {
      if (!d.isDirectory() || !/^\d+$/.test(d.name)) continue;
      const dir = path.join(specs, d.name);
      const stateFile = path.join(dir, 'state.json');
      if (!fs.existsSync(stateFile)) continue;
      const state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { cases?: SuiteSnapshot['cases'] };
      const readinessFile = path.join(dir, 'readiness.json');
      const specFiles = new Set<number>();
      for (const f of fs.readdirSync(dir)) {
        const m = /^TC-(\d+)\.md$/.exec(f);
        if (m) specFiles.add(Number(m[1]));
      }
      suites.set(d.name, {
        cases: state.cases ?? {},
        readiness: fs.existsSync(readinessFile) ? JSON.parse(fs.readFileSync(readinessFile, 'utf8')) : null,
        specFiles,
      });
    }
  }
  const mapFile = path.join(root, 'config', 'suite-map.json');
  const pilotFile = path.join(root, 'config', 'pilot.json');
  return {
    suites,
    suiteMap: fs.existsSync(mapFile) ? (JSON.parse(fs.readFileSync(mapFile, 'utf8')) as SuiteMap) : {},
    pilot: fs.existsSync(pilotFile) ? JSON.parse(fs.readFileSync(pilotFile, 'utf8')) : null,
    sourceLinks: scanSourceLinks(path.join(root, 'tests'), root),
  };
}
