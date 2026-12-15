/**
 * Types and consistency checks for specs/<suite>/readiness.json, written by the readiness-reviewer agent.
 * The checks are pure functions; scripts/readiness-check.ts does the file and git access.
 */

export const VERDICTS = ['READY', 'NEEDS_CLARIFICATION', 'NOT_PLAYWRIGHT', 'BLOCKED'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const FLAGS = [
  'creates_data',
  'deletes_or_changes_data',
  'needs_second_role_or_user',
  'depends_on_other_case',
  'multi_platform',
  'login_only_step1',
] as const;

export const COMPLEXITIES = ['S', 'M', 'L'] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

/** A human decision that replaces the agent's verdict. Written by people only; the agent must keep it unchanged. */
export interface Override {
  verdict: Verdict;
  note: string;
  by?: string;
  date?: string;
}

export interface ReadinessEntry {
  id: number;
  title: string;
  verdict: Verdict;
  reason: string;
  flags: string[];
  complexity: Complexity;
  /** contentHash of the case in state.json at review time. */
  specHash: string;
  override: Override | null;
}

export interface SuiteCase {
  contentHash: string;
  title: string;
}

export interface CheckInput {
  /** Parsed readiness.json (unknown on purpose: it is validated here). */
  entries: unknown;
  /** Active (not removed) cases of the suite, from state.json. */
  suiteCases: Map<number, SuiteCase>;
  /** Parsed readiness.json from a previous commit, used to detect lost overrides. */
  baseline?: unknown;
  /** Text of readiness.md, to compare its counts with the json. */
  markdown?: string;
  /** Text of each case's spec file (TC-<id>.md), by ID. When given, every quoted phrase in a reason must appear in it. */
  specTexts?: Map<number, string>;
  /** Partial run: cases without an entry are reported as UNREVIEWED instead of failing. */
  allowUnreviewed: boolean;
}

export interface CheckResult {
  errors: string[];
  warnings: string[];
  /** Counts by effective verdict (override wins), reviewed cases only. */
  counts: Record<Verdict, number>;
  unreviewed: number[];
  outdated: number[];
  suiteSize: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isVerdict = (v: unknown): v is Verdict => typeof v === 'string' && (VERDICTS as readonly string[]).includes(v);

export function effectiveVerdict(e: Pick<ReadinessEntry, 'verdict' | 'override'>): Verdict {
  return e.override?.verdict ?? e.verdict;
}

/** JSON with sorted keys, for comparing overrides regardless of key order. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (isObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Lower-case, NFC, non-breaking spaces and typographic quotes unified, markdown pipe escapes removed, whitespace collapsed. */
export function normaliseForQuote(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\\\|/g, '|')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Phrases inside "straight" or “curly” double quotes. */
export function extractQuotes(reason: string): string[] {
  const out: string[] = [];
  for (const m of reason.matchAll(/"([^"]+)"|\u201c([^\u201d]+)\u201d/g)) out.push((m[1] ?? m[2]).trim());
  return out.filter((q) => q !== '');
}

/**
 * Quoted phrases of `reason` that are NOT in `specText` (whitespace and case are ignored).
 * A quote may skip text with "..." or an ellipsis; each fragment around the gap must then appear.
 */
export function missingQuotes(reason: string, specText: string): string[] {
  const haystack = normaliseForQuote(specText);
  return extractQuotes(reason).filter((quote) => {
    const fragments = quote.split(/\.{3}|\u2026/).map(normaliseForQuote).filter((f) => f !== '');
    return fragments.length === 0 || !fragments.every((f) => haystack.includes(f));
  });
}

/** Reads rows like "| READY | 3 |" from the Counts table in readiness.md. */
export function parseMarkdownCounts(md: string): Record<string, number> {
  const counts: Record<string, number> = {};
  const row = /^\|\s*(READY|NEEDS_CLARIFICATION|NOT_PLAYWRIGHT|BLOCKED|OUTDATED|UNREVIEWED)\s*\|\s*(\d+)\s*\|\s*$/;
  for (const line of md.split(/\r?\n/)) {
    const m = row.exec(line.trim());
    if (m) counts[m[1]] = Number(m[2]);
  }
  return counts;
}

/** Validates one raw entry; returns problems (empty when valid). */
function validateEntry(raw: unknown, label: string): { entry?: ReadinessEntry; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObject(raw)) return { errors: [`${label}: entry is not an object`], warnings };
  const e = raw;

  if (!Number.isInteger(e.id)) errors.push(`${label}: id must be an integer`);
  if (typeof e.title !== 'string' || e.title.trim() === '') errors.push(`${label}: title is missing`);
  if (!isVerdict(e.verdict)) errors.push(`${label}: verdict "${String(e.verdict)}" is not one of ${VERDICTS.join(', ')}`);
  if (typeof e.reason !== 'string' || e.reason.trim() === '') errors.push(`${label}: reason is empty`);
  else {
    if (/[\r\n]/.test(e.reason.trim())) errors.push(`${label}: reason must be a single line`);
    if (!/\bsteps?\s*\d/i.test(e.reason)) warnings.push(`${label}: reason does not cite a step number`);
  }
  if (!Array.isArray(e.flags) || e.flags.some((f) => typeof f !== 'string')) errors.push(`${label}: flags must be an array of strings`);
  else for (const f of e.flags as string[]) if (!(FLAGS as readonly string[]).includes(f)) errors.push(`${label}: unknown flag "${f}"`);
  if (!(COMPLEXITIES as readonly unknown[]).includes(e.complexity)) errors.push(`${label}: complexity must be S, M or L`);
  if (typeof e.specHash !== 'string' || !/^[0-9a-f]{64}$/.test(e.specHash)) errors.push(`${label}: specHash must be a 64-character hex contentHash`);

  if (!('override' in e)) errors.push(`${label}: "override" is missing (use null when there is none)`);
  else if (e.override !== null) {
    if (!isObject(e.override)) errors.push(`${label}: override must be null or an object`);
    else {
      if (!isVerdict(e.override.verdict)) errors.push(`${label}: override.verdict is not a valid verdict`);
      if (typeof e.override.note !== 'string' || e.override.note.trim() === '') errors.push(`${label}: override.note is empty`);
    }
  }
  return { entry: errors.length ? undefined : (e as unknown as ReadinessEntry), errors, warnings };
}

export function checkReadiness(input: CheckInput): CheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts: Record<Verdict, number> = { READY: 0, NEEDS_CLARIFICATION: 0, NOT_PLAYWRIGHT: 0, BLOCKED: 0 };
  const result: CheckResult = { errors, warnings, counts, unreviewed: [], outdated: [], suiteSize: input.suiteCases.size };

  if (!Array.isArray(input.entries)) {
    errors.push('readiness.json must be an array of entries');
    return result;
  }

  // 1. Entry shape, and exactly one entry per case.
  const byId = new Map<number, unknown[]>();
  input.entries.forEach((raw, i) => {
    const id = isObject(raw) && Number.isInteger(raw.id) ? (raw.id as number) : undefined;
    const label = id !== undefined ? `TC-${id}` : `entry #${i + 1}`;
    const v = validateEntry(raw, label);
    errors.push(...v.errors);
    warnings.push(...v.warnings);
    if (id !== undefined) byId.set(id, [...(byId.get(id) ?? []), raw]);
  });
  for (const [id, list] of byId) if (list.length > 1) errors.push(`TC-${id} has ${list.length} entries (exactly one expected)`);

  // 2. Coverage of the suite.
  const missing: number[] = [];
  for (const id of input.suiteCases.keys()) {
    if (!byId.has(id)) {
      missing.push(id);
      if (input.allowUnreviewed) result.unreviewed.push(id);
      else errors.push(`TC-${id} has no verdict`);
    }
  }
  for (const id of byId.keys()) if (!input.suiteCases.has(id)) errors.push(`TC-${id} is not an active case of this suite (state.json)`);

  // 3. Counts (first valid entry per in-suite case) and outdated specs.
  let counted = 0;
  for (const [id, list] of byId) {
    const suiteCase = input.suiteCases.get(id);
    if (!suiteCase) continue;
    const v = validateEntry(list[0], `TC-${id}`);
    if (!v.entry) continue;
    counts[effectiveVerdict(v.entry)]++;
    counted++;
    if (v.entry.specHash !== suiteCase.contentHash) result.outdated.push(id);
  }
  result.outdated.sort((a, b) => a - b);
  result.unreviewed.sort((a, b) => a - b);
  if (counted + missing.length !== result.suiteSize) {
    errors.push(`counts do not add up: ${counted} reviewed + ${missing.length} without a verdict != suite size ${result.suiteSize}`);
  }

  // 3b. Every quoted phrase in a reason must come from that case's spec.
  if (input.specTexts) {
    for (const [id, list] of byId) {
      const reason = isObject(list[0]) ? list[0].reason : undefined;
      if (typeof reason !== 'string') continue;
      if ((reason.match(/"/g) ?? []).length % 2 === 1) warnings.push(`TC-${id}: reason has an unbalanced double quote`);
      const spec = input.specTexts.get(id);
      if (spec === undefined) {
        if (extractQuotes(reason).length) errors.push(`TC-${id}: spec file TC-${id}.md not found, cannot check the quotes in the reason`);
        continue;
      }
      for (const quote of missingQuotes(reason, spec)) errors.push(`TC-${id}: quoted text not found in TC-${id}.md: "${quote}"`);
    }
  }

  // 4. No override lost or changed since the baseline.
  if (Array.isArray(input.baseline)) {
    const current = new Map<number, Record<string, unknown>>();
    for (const e of input.entries) if (isObject(e) && Number.isInteger(e.id)) current.set(e.id as number, e);
    for (const b of input.baseline) {
      if (!isObject(b) || !Number.isInteger(b.id) || !isObject(b.override)) continue;
      const now = current.get(b.id as number);
      if (!now) errors.push(`TC-${b.id}: entry with a human override was removed`);
      else if (!isObject(now.override)) errors.push(`TC-${b.id}: human override was lost`);
      else if (stableStringify(now.override) !== stableStringify(b.override)) errors.push(`TC-${b.id}: human override was changed`);
    }
  }

  // 5. readiness.md must agree with the json.
  if (input.markdown !== undefined) {
    const md = parseMarkdownCounts(input.markdown);
    if (Object.keys(md).length === 0) errors.push('readiness.md has no Counts table');
    for (const verdict of VERDICTS) {
      if (md[verdict] !== undefined && md[verdict] !== counts[verdict]) {
        errors.push(`readiness.md says ${verdict} ${md[verdict]} but readiness.json has ${counts[verdict]}`);
      } else if (md[verdict] === undefined && Object.keys(md).length > 0) {
        errors.push(`readiness.md Counts table has no ${verdict} row`);
      }
    }
    if (md.OUTDATED !== undefined && md.OUTDATED !== result.outdated.length) {
      errors.push(`readiness.md says OUTDATED ${md.OUTDATED} but ${result.outdated.length} entries are outdated`);
    }
    if (md.UNREVIEWED !== undefined && md.UNREVIEWED !== result.unreviewed.length) {
      errors.push(`readiness.md says UNREVIEWED ${md.UNREVIEWED} but ${result.unreviewed.length} cases have no entry`);
    }
  }
  return result;
}
