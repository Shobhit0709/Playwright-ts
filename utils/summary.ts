/**
 * The HTML summary report: how many cases, how many automated, working, failing, and which cannot be automated.
 * `buildSummary` and `renderHtml` are pure (no files, no network); `loadSummaryInput` reads the repository files only.
 * It never opens QA or Azure. Everything that reaches the HTML is escaped; secret values are redacted from error text.
 */
import fs from 'node:fs';
import path from 'node:path';
import { scanSourceLinks } from './source-links';

export type RunStatus = 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';

/** One test result of the e2e run that just finished (written by reporters/summary-reporter.ts). */
export interface RunResult {
  title: string;
  project: string;
  status: RunStatus;
  durationMs: number;
  /** First line of the error, ANSI stripped and secrets redacted. */
  error?: string;
}

export interface LastRun {
  finishedAt: string;
  durationMs: number;
  results: RunResult[];
}

export interface SummaryCaseInput {
  suite: number;
  id: number;
  title: string;
  /** contentHash from state.json. */
  contentHash: string;
  removed: boolean;
  readiness?: { verdict: string; reason: string; specHash: string; overridden: boolean };
  test?: { file: string; hash8: string };
  verify?: { verdict: string; verifiedAt: string; mode?: string };
  heal?: { classification: string; outcome: string };
  generate?: { status: string; reason?: string; openQuestions: string[] };
  bugDraft?: boolean;
}

export interface SummaryInput {
  generatedAt: string;
  cases: SummaryCaseInput[];
  lastRun?: LastRun;
}

export type CaseStatus =
  | 'PASSING'
  | 'FLAKY'
  | 'FAILING'
  | 'AUTOMATED_NOT_VERIFIED'
  | 'TEST_OUT_OF_DATE'
  | 'GENERATION_SKIPPED'
  | 'READY'
  | 'NEEDS_CLARIFICATION'
  | 'NOT_PLAYWRIGHT'
  | 'BLOCKED'
  | 'NOT_REVIEWED'
  | 'REMOVED';

export interface CaseRow {
  suite: number;
  id: number;
  title: string;
  status: CaseStatus;
  /** Plain-words explanation shown in the table. */
  detail: string;
  automated: boolean;
  /** Evidence behind PASSING / FLAKY / FAILING: "last run" or "verify <date>". */
  evidence?: string;
  error?: string;
  heal?: string;
  reviewOutdated: boolean;
}

export interface Totals {
  cases: number;
  automated: number;
  passing: number;
  flaky: number;
  failing: number;
  notVerified: number;
  outOfDate: number;
  cannotAutomate: number;
  needsClarification: number;
  readyNotAutomated: number;
  notReviewed: number;
  removed: number;
}

export interface Summary {
  generatedAt: string;
  totals: Totals;
  rows: CaseRow[];
  lastRun?: LastRun;
  /** Last-run results that belong to no Azure case (for example the LOCAL-xx tests). */
  otherResults: RunResult[];
}

const STATUS_LABEL: Record<CaseStatus, string> = {
  PASSING: 'Working',
  FLAKY: 'Flaky',
  FAILING: 'Failing',
  AUTOMATED_NOT_VERIFIED: 'Automated, not verified',
  TEST_OUT_OF_DATE: 'Test out of date',
  GENERATION_SKIPPED: 'Ready, generator has open questions',
  READY: 'Ready to automate',
  NEEDS_CLARIFICATION: 'Needs clarification',
  NOT_PLAYWRIGHT: 'Cannot automate (not a web browser case)',
  BLOCKED: 'Cannot automate (blocked)',
  NOT_REVIEWED: 'Not reviewed yet',
  REMOVED: 'Removed from the suite',
};

const caseIdOf = (title: string): number | null => {
  const m = title.match(/^\[TC-(\d+)\]/);
  return m ? Number(m[1]) : null;
};

/** Worst result wins when several tests belong to one case. */
function resultFor(id: number, run?: LastRun): { status: 'PASSING' | 'FAILING'; error?: string } | null {
  if (!run) return null;
  const mine = run.results.filter((r) => caseIdOf(r.title) === id && r.project !== 'setup' && r.status !== 'skipped');
  if (mine.length === 0) return null;
  const bad = mine.find((r) => r.status !== 'passed');
  return bad ? { status: 'FAILING', error: bad.error } : { status: 'PASSING' };
}

export function redactSecrets(text: string, secrets: string[]): string {
  return secrets.filter((s) => s.length >= 4).reduce((t, s) => t.split(s).join('[REDACTED]'), text);
}

export function buildSummary(input: SummaryInput): Summary {
  const rows: CaseRow[] = input.cases.map((c) => {
    const base = { suite: c.suite, id: c.id, title: c.title, automated: false, reviewOutdated: !!c.readiness && c.readiness.specHash !== c.contentHash };
    const heal = c.heal ? `${c.heal.classification}, ${c.heal.outcome}` : undefined;
    if (c.removed) return { ...base, status: 'REMOVED', detail: 'The case was removed from the Azure suite.', automated: !!c.test, heal };
    if (c.test) {
      const row = { ...base, automated: true, heal };
      if (c.test.hash8 !== c.contentHash.slice(0, 8)) {
        return { ...row, status: 'TEST_OUT_OF_DATE', detail: 'The Azure case changed after this test was written. A person reviews the change, then the test is regenerated.' };
      }
      const run = resultFor(c.id, input.lastRun);
      if (run) return { ...row, status: run.status, detail: run.status === 'PASSING' ? 'Passed in the last run.' : 'Failed in the last run.', evidence: 'last run', error: run.error };
      if (c.verify && c.verify.verdict !== 'NOT_RUN') {
        const status = c.verify.verdict === 'PASS' ? 'PASSING' : c.verify.verdict === 'FLAKY' ? 'FLAKY' : 'FAILING';
        const detail = status === 'PASSING' ? 'All 3 verify runs passed.' : status === 'FLAKY' ? 'Verify runs gave mixed results.' : 'No verify run passed.';
        return { ...row, status, detail, evidence: `verify ${c.verify.verifiedAt.slice(0, 10)}` };
      }
      return { ...row, status: 'AUTOMATED_NOT_VERIFIED', detail: 'A test exists but has not been run through verify yet.' };
    }
    if (c.generate?.status === 'skipped') {
      const n = c.generate.openQuestions.length;
      return { ...base, status: 'GENERATION_SKIPPED', detail: `The generator wrote no test: ${n} open question${n === 1 ? '' : 's'}. ${c.generate.reason ?? ''}`.trim() };
    }
    if (!c.readiness) return { ...base, status: 'NOT_REVIEWED', detail: 'The readiness review has not covered this case yet.' };
    const v = c.readiness.verdict as CaseStatus;
    const status: CaseStatus = (['READY', 'NEEDS_CLARIFICATION', 'NOT_PLAYWRIGHT', 'BLOCKED'] as string[]).includes(v) ? v : 'NOT_REVIEWED';
    return { ...base, status, detail: c.readiness.reason || STATUS_LABEL[status] };
  });
  rows.sort((a, b) => a.suite - b.suite || a.id - b.id);

  const n = (...s: CaseStatus[]) => rows.filter((r) => s.includes(r.status)).length;
  const totals: Totals = {
    cases: rows.filter((r) => r.status !== 'REMOVED').length,
    automated: rows.filter((r) => r.automated && r.status !== 'REMOVED').length,
    passing: n('PASSING'),
    flaky: n('FLAKY'),
    failing: n('FAILING'),
    notVerified: n('AUTOMATED_NOT_VERIFIED'),
    outOfDate: n('TEST_OUT_OF_DATE'),
    cannotAutomate: n('NOT_PLAYWRIGHT', 'BLOCKED'),
    needsClarification: n('NEEDS_CLARIFICATION'),
    readyNotAutomated: n('READY', 'GENERATION_SKIPPED'),
    notReviewed: n('NOT_REVIEWED'),
    removed: n('REMOVED'),
  };
  const known = new Set(input.cases.map((c) => c.id));
  const otherResults = (input.lastRun?.results ?? []).filter((r) => {
    const id = caseIdOf(r.title);
    return r.project !== 'setup' && !(id !== null && known.has(id));
  });
  return { generatedAt: input.generatedAt, totals, rows, lastRun: input.lastRun, otherResults };
}

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const BADGE: Record<CaseStatus, string> = {
  PASSING: 'ok', FLAKY: 'warn', FAILING: 'bad', AUTOMATED_NOT_VERIFIED: 'warn', TEST_OUT_OF_DATE: 'warn',
  GENERATION_SKIPPED: 'info', READY: 'info', NEEDS_CLARIFICATION: 'muted', NOT_PLAYWRIGHT: 'no', BLOCKED: 'no',
  NOT_REVIEWED: 'muted', REMOVED: 'muted',
};

const link = (id: number) => `<a href="https://dev.azure.com/workpulse/Workpulse%20Agile/_workitems/edit/${id}">TC-${id}</a>`;
const e = escapeHtml;

export function renderHtml(s: Summary): string {
  const t = s.totals;
  const card = (label: string, value: number, cls = '') => `<div class="card ${cls}"><div class="num">${value}</div><div class="lbl">${e(label)}</div></div>`;
  const badge = (st: CaseStatus) => `<span class="badge ${BADGE[st]}">${e(STATUS_LABEL[st])}</span>`;
  const table = (head: string[], body: string[]) =>
    `<table><thead><tr>${head.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${body.join('')}</tbody></table>`;
  const caseRow = (r: CaseRow, cols: ('suite' | 'status' | 'detail' | 'evidence' | 'error' | 'heal')[]) =>
    `<tr><td>${link(r.id)}</td><td>${e(r.title)}</td>${cols
      .map((c) => {
        if (c === 'status') return `<td>${badge(r.status)}</td>`;
        if (c === 'suite') return `<td>${r.suite}</td>`;
        if (c === 'detail') return `<td>${e(r.detail)}${r.reviewOutdated ? ' <em>(the review is older than the case text)</em>' : ''}</td>`;
        if (c === 'evidence') return `<td>${e(r.evidence ?? '')}</td>`;
        if (c === 'error') return `<td>${e(r.error ?? '')}</td>`;
        return `<td>${e(r.heal ?? '')}</td>`;
      })
      .join('')}</tr>`;
  const section = (title: string, rows: CaseRow[], cols: Parameters<typeof caseRow>[1], head: string[], empty: string) =>
    `<h2>${e(title)} (${rows.length})</h2>${rows.length ? table(['Case', 'Title', ...head], rows.map((r) => caseRow(r, cols))) : `<p class="muted">${e(empty)}</p>`}`;

  const by = (...st: CaseStatus[]) => s.rows.filter((r) => st.includes(r.status));
  const run = s.lastRun;
  const runCounts = run ? { passed: run.results.filter((r) => r.status === 'passed').length, failed: run.results.filter((r) => r.status === 'failed' || r.status === 'timedOut').length, skipped: run.results.filter((r) => r.status === 'skipped').length } : null;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ROS test automation summary</title>
<style>
body{font:14px/1.45 system-ui,Segoe UI,Arial,sans-serif;margin:24px;color:#1b1f24;background:#fff}
h1{margin:0 0 4px}h2{margin:28px 0 8px;font-size:18px}.muted{color:#5b6570}
.cards{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}
.card{border:1px solid #d0d7de;border-radius:8px;padding:10px 16px;min-width:120px}
.card .num{font-size:28px;font-weight:700}.card .lbl{color:#5b6570}
.card.ok{border-left:6px solid #1a7f37}.card.bad{border-left:6px solid #cf222e}.card.warn{border-left:6px solid #9a6700}.card.no{border-left:6px solid #57606a}
table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #d0d7de;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#f6f8fa}.badge{display:inline-block;border-radius:10px;padding:1px 8px;font-size:12px;border:1px solid}
.badge.ok{background:#dafbe1;border-color:#1a7f37}.badge.bad{background:#ffebe9;border-color:#cf222e}.badge.warn{background:#fff8c5;border-color:#9a6700}
.badge.info{background:#ddf4ff;border-color:#0969da}.badge.no{background:#eaeef2;border-color:#57606a}.badge.muted{background:#f6f8fa;border-color:#8c959f}
td.err{font-family:Consolas,monospace;font-size:12px}
</style></head><body>
<h1>ROS test automation summary</h1>
<p class="muted">Generated ${e(s.generatedAt)}. Built from the files in this repository; nothing was read from QA or Azure for this page.</p>
<div class="cards">
${card('Test cases in the suite', t.cases)}${card('Automated (a test exists)', t.automated)}${card('Working', t.passing, 'ok')}${card('Failing', t.failing, 'bad')}${card('Flaky', t.flaky, 'warn')}${card('Cannot be automated', t.cannotAutomate, 'no')}
</div>
<div class="cards">
${card('Ready, no test yet', t.readyNotAutomated)}${card('Needs clarification', t.needsClarification)}${card('Not reviewed yet', t.notReviewed)}${card('Automated, not verified', t.notVerified, 'warn')}${card('Test out of date', t.outOfDate, 'warn')}${card('Removed from suite', t.removed)}
</div>
<h2>Last e2e run</h2>
${run && runCounts ? `<p>Finished ${e(run.finishedAt)} in ${(run.durationMs / 1000).toFixed(1)} s: <strong>${runCounts.passed} passed</strong>, <strong>${runCounts.failed} failed</strong>, ${runCounts.skipped} skipped. Only the tests in that run are shown; a partial run replaces the previous one.</p>${table(['Test', 'Project', 'Result', 'Time (s)', 'Error'], run.results.map((r) => `<tr><td>${e(r.title)}</td><td>${e(r.project)}</td><td><span class="badge ${r.status === 'passed' ? 'ok' : r.status === 'skipped' ? 'muted' : 'bad'}">${e(r.status)}</span></td><td>${(r.durationMs / 1000).toFixed(1)}</td><td class="err">${e(r.error ?? '')}</td></tr>`))}` : '<p class="muted">No e2e run has been recorded yet. Run <code>npm run e2e</code>; this page is rebuilt at the end of it.</p>'}
${section('Failing or flaky', by('FAILING', 'FLAKY'), ['status', 'evidence', 'error', 'heal'], ['Status', 'Evidence', 'Error', 'Last heal'], 'Nothing is failing.')}
${section('Cannot be automated', by('NOT_PLAYWRIGHT', 'BLOCKED'), ['status', 'detail'], ['Status', 'Why'], 'None found so far.')}
${section('Needs clarification before it can be automated', by('NEEDS_CLARIFICATION'), ['detail'], ['What is missing'], 'None.')}
${section('Ready, but no test yet', by('READY', 'GENERATION_SKIPPED'), ['status', 'detail'], ['Status', 'Note'], 'None.')}
${section('Out of date or not verified', by('TEST_OUT_OF_DATE', 'AUTOMATED_NOT_VERIFIED'), ['status', 'detail'], ['Status', 'Note'], 'None.')}
<h2>All cases (${s.rows.length})</h2>
${table(['Case', 'Title', 'Suite', 'Status', 'Detail'], s.rows.map((r) => caseRow(r, ['suite', 'status', 'detail'])))}
${s.otherResults.length ? `<h2>Other tests in the last run (not Azure cases)</h2>${table(['Test', 'Project', 'Result', 'Error'], s.otherResults.map((r) => `<tr><td>${e(r.title)}</td><td>${e(r.project)}</td><td>${e(r.status)}</td><td class="err">${e(r.error ?? '')}</td></tr>`))}` : ''}
<h2>How to read this</h2>
<ul>
<li><strong>Working / Failing</strong> come from the last e2e run when the case was in it, otherwise from its latest verify report (3 separate runs, no retries).</li>
<li><strong>Cannot be automated</strong> is the readiness review's reading of the case text (a mobile app, or a precondition that cannot be created). It is not a test result.</li>
<li><strong>Not reviewed yet</strong> means no readiness verdict exists; it says nothing about whether the case can be automated.</li>
<li>Created test data is not counted here; the sweeper (<code>npm run cleanup</code>) reports leftovers on QA.</li>
</ul>
</body></html>
`;
}

function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

/** Reads specs/, tests/ and reports/ from the repository. Never touches QA or Azure. */
export function loadSummaryInput(root: string, generatedAt: string, lastRun?: LastRun): SummaryInput {
  const cases: SummaryCaseInput[] = [];
  const specs = path.join(root, 'specs');
  const links = scanSourceLinks(path.join(root, 'tests'), root);
  if (fs.existsSync(specs)) {
    for (const dir of fs.readdirSync(specs, { withFileTypes: true })) {
      const state = dir.isDirectory() ? readJson<{ cases: Record<string, { title: string; contentHash: string; removedAt: string | null }> }>(path.join(specs, dir.name, 'state.json')) : undefined;
      if (!state) continue;
      const readiness = readJson<{ id: number; verdict: string; reason: string; specHash: string; override: { verdict: string } | null }[]>(path.join(specs, dir.name, 'readiness.json')) ?? [];
      for (const [idText, c] of Object.entries(state.cases)) {
        const id = Number(idText);
        const rd = readiness.find((r) => r.id === id);
        const link = links.find((l) => l.id === id);
        const verify = readJson<{ verdict: string; verifiedAt: string; mode?: string }>(path.join(root, 'reports', 'verify', `TC-${id}.json`));
        const heal = readJson<{ classification: string; outcome: string }>(path.join(root, 'reports', 'heal', `TC-${id}.json`));
        const gen = readJson<{ status: string; reason?: string; openQuestions?: string[] }>(path.join(root, 'reports', 'generate', `TC-${id}.json`));
        cases.push({
          suite: Number(dir.name),
          id,
          title: c.title,
          contentHash: c.contentHash,
          removed: !!c.removedAt,
          readiness: rd ? { verdict: rd.override?.verdict ?? rd.verdict, reason: rd.reason, specHash: rd.specHash, overridden: !!rd.override } : undefined,
          test: link ? { file: link.file, hash8: link.hash8 } : undefined,
          verify: verify ? { verdict: verify.verdict, verifiedAt: verify.verifiedAt, mode: verify.mode } : undefined,
          heal: heal ? { classification: heal.classification, outcome: heal.outcome } : undefined,
          generate: gen ? { status: gen.status, reason: gen.reason, openQuestions: gen.openQuestions ?? [] } : undefined,
          bugDraft: fs.existsSync(path.join(root, 'bugs', `TC-${id}.md`)),
        });
      }
    }
  }
  return { generatedAt, cases, lastRun };
}

export const SUMMARY_DIR = path.join('reports', 'summary');

export function readLastRun(root: string): LastRun | undefined {
  return readJson<LastRun>(path.join(root, SUMMARY_DIR, 'last-run.json'));
}

/** Builds the report from the repository files plus the stored last run and writes reports/summary/index.html. */
export function writeSummary(root: string, lastRun?: LastRun, now: Date = new Date()): string {
  const run = lastRun ?? readLastRun(root);
  const html = renderHtml(buildSummary(loadSummaryInput(root, now.toISOString(), run)));
  const out = path.join(root, SUMMARY_DIR, 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  return out;
}
