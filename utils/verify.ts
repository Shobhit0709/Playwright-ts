import fs from 'node:fs';
import path from 'node:path';
import type { SuiteFolders } from './suite-map';
import { parseSourceLinks } from './source-links';
import { REPORT_VERSION, verdictFor, type PolicyFinding, type VerifyReport, type VerifyRun } from './reports';

/**
 * Phase C, verify: pure rule checks on a test file (no AI, no browser) and helpers to build the report.
 * The rules come from config/policy.json (banned patterns, title and source-comment formats) plus the checks below.
 * Finding ids: source-comment-missing, source-comment-format, hash-mismatch, no-expect, hard-coded-credentials,
 * title-format, retries, single-attempt-repeat, path-not-allowed, import-not-allowed, cleanup-missing,
 * cleanup-fixture-missing, and the policy ids (hard-wait,
 * sleep, xpath, test-skip, test-fixme, test-only, pause).
 */
export interface PolicyPattern {
  id: string;
  pattern: string;
  message?: string;
}

export interface VerifyPolicy {
  bannedPatterns: PolicyPattern[];
  testTitle: { pattern: string };
  sourceComment: { pattern: string };
  singleAttempt: { tag: string };
  /** Cleanup of created data (config/policy.json "cleanup"). Optional so older policy files still load. */
  cleanup?: { creationPatterns: string[]; registerPattern: string; fixtureModule: string };
}

export interface RuleInput {
  caseId: number;
  /** Project-relative path with forward slashes. */
  file: string;
  text: string;
  /** First 8 hex characters of the case's current contentHash (state.json). */
  currentHash8: string;
  folders: SuiteFolders;
  policy: VerifyPolicy;
  /** Secret values (for example from .env) that must not appear in a test. Never printed: only the name is reported. */
  secrets?: Record<string, string>;
}

export interface RuleResult {
  findings: PolicyFinding[];
  /** True when the file contains a test tagged @single-attempt (code, not comments). */
  singleAttempt: boolean;
}

/** Replaces // and block comments with spaces, keeping line numbers and string contents (so URLs survive). */
export function stripComments(text: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (quote) {
      out += c;
      if (c === '\\' && i + 1 < text.length) {
        out += n;
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i++;
    } else if (c === '"' || c === "'" || c === '`') {
      quote = c;
      out += c;
      i++;
    } else if (c === '/' && n === '/') {
      while (i < text.length && text[i] !== '\n') {
        out += ' ';
        i++;
      }
    } else if (c === '/' && n === '*') {
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        out += text[i] === '\n' ? '\n' : ' ';
        i++;
      }
      out += '  ';
      i += 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const CRED_PATTERNS: { re: RegExp; what: string }[] = [
  { re: /\b(?:pass(?:word)?|pwd|secret|token|api[_-]?key)\w*\s*[:=]\s*(['"`])(?!\s*\1)[^'"`$]+\1/i, what: 'a credential-like name is assigned a string literal' },
  { re: /(?:pass\w*|pwd\w*)[^\n;]*\.fill\(\s*(['"`])[^'"`$]+\1/i, what: 'a password field is filled with a string literal' },
  { re: /Bearer\s+[A-Za-z0-9._~+/-]{10,}/, what: 'a Bearer token literal' },
];

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;

export function checkTestFile(input: RuleInput): RuleResult {
  const { caseId, file, text, currentHash8, policy } = input;
  const findings: PolicyFinding[] = [];
  const lines = text.split(/\r?\n/);
  const add = (rule: string, line: number, msg?: string) =>
    findings.push({ rule, file, line, text: (msg ?? (lines[line - 1] ?? '').trim()).slice(0, 200) });

  // Source comment and hash.
  const links = parseSourceLinks(file, text).filter((l) => l.id === caseId);
  const exact = new RegExp(policy.sourceComment.pattern);
  if (links.length === 0) add('source-comment-missing', 1, `no "// source: TC-${caseId} rev <rev> hash <hash8>" comment for this case`);
  for (const l of links) {
    if (!exact.test(lines[l.line - 1].trim())) add('source-comment-format', l.line, 'source comment must be exactly "// source: TC-<id> rev <rev> hash <hash8>" on its own line (lower-case hex)');
    if (l.hash8 !== currentHash8.toLowerCase()) add('hash-mismatch', l.line, `source hash ${l.hash8} differs from the current case hash ${currentHash8}`);
  }

  const code = stripComments(text);
  const codeLines = code.split('\n');

  // Policy banned patterns, on code only (comments may mention them).
  for (const b of policy.bannedPatterns) {
    const re = new RegExp(b.pattern);
    codeLines.forEach((l, i) => {
      if (re.test(l)) add(b.id, i + 1);
    });
  }

  // Retries (verify always runs with retries 0; a file must not ask for more).
  codeLines.forEach((l, i) => {
    if (/\bretries\s*:\s*[1-9]|\.configure\(\s*\{[^}]*\bretries\b|--retries\b/.test(l)) add('retries', i + 1);
  });

  // At least one expect.
  if (!/\bexpect(?:\.soft|\.poll)?\s*\(/.test(code)) add('no-expect', 1, 'the file has no expect(...) assertion');

  // Test titles: policy format and this case's id.
  const caseTitle = new RegExp(policy.testTitle.pattern);
  for (const m of code.matchAll(/\btest\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g)) {
    const line = lineOf(code, m.index ?? 0);
    const title = m[2];
    if (!caseTitle.test(title)) add('title-format', line, `title "${title}" does not match the policy title format`);
    else if (links.length > 0 && /^\[TC-\d+\]/.test(title) && !title.startsWith(`[TC-${caseId}]`)) add('title-format', line, `title "${title}" is for another case than TC-${caseId}`);
  }

  // Credentials.
  codeLines.forEach((l, i) => {
    for (const c of CRED_PATTERNS) if (c.re.test(l)) add('hard-coded-credentials', i + 1, `${c.what} (value not shown)`);
  });
  for (const [name, value] of Object.entries(input.secrets ?? {})) {
    if (value.length >= 6 && text.includes(value)) add('hard-coded-credentials', lineOf(text, text.indexOf(value)), `the value of ${name} appears in the file (value not shown)`);
  }

  // @single-attempt: detected in code. A tagged test must not ask to repeat.
  const singleAttempt = code.includes(policy.singleAttempt.tag);
  if (singleAttempt) {
    codeLines.forEach((l, i) => {
      if (/\brepeatEach\b|--repeat-each|\bretries\b|\.configure\(\s*\{[^}]*\bmode\s*:\s*['"]serial/.test(l)) add('single-attempt-repeat', i + 1, 'a @single-attempt test must never be repeated or retried');
    });
  }

  // Data a test creates must be registered for cleanup, and the test must come from the cleanup fixture.
  if (policy.cleanup) {
    const creates = policy.cleanup.creationPatterns.map((s) => new RegExp(s));
    const at = codeLines.findIndex((l) => creates.some((re) => re.test(l)));
    const registers = new RegExp(policy.cleanup.registerPattern).test(code);
    if (at >= 0 && !registers) add('cleanup-missing', at + 1, 'the test creates data but never calls cleanup.register(kind, name); created data must be cleaned up');
    if (registers && !new RegExp(`from\\s+['"]\\.{1,2}/(?:\\.{1,2}/)*${policy.cleanup.fixtureModule}['"]`).test(code)) {
      add('cleanup-fixture-missing', 1, `cleanup.register is used but test is not imported from "${policy.cleanup.fixtureModule}"`);
    }
  }

  // Location: the test file itself under the mapped tests folder.
  const testsDir = input.folders.tests.replace(/\\/g, '/').replace(/\/?$/, '/');
  if (!file.replace(/\\/g, '/').startsWith(testsDir) || !file.endsWith('.spec.ts')) {
    add('path-not-allowed', 1, `${file} is not a *.spec.ts under ${testsDir} (config/suite-map.json)`);
  }

  // Imports: relative imports must resolve under pages/ or utils/ (page objects and helpers), and for a mapped page
  // folder the page objects used must live there or in the shared pages/ root.
  const importRe = /\bfrom\s+(['"])(\.{1,2}\/[^'"]*)\1|\brequire\(\s*(['"])(\.{1,2}\/[^'"]*)\3\s*\)/g;
  for (const m of code.matchAll(importRe)) {
    const spec = m[2] ?? m[4];
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file.replace(/\\/g, '/')), spec));
    if (!/^(pages|utils)\//.test(resolved)) add('import-not-allowed', lineOf(code, m.index ?? 0), `import "${spec}" resolves to ${resolved}, outside pages/ and utils/`);
  }

  return { findings, singleAttempt };
}

/** The full report for a case that was not run in the browser. */
export function notRunReport(args: {
  caseId: number;
  testFile: string;
  now: Date;
  requiredRuns: number;
  findings: PolicyFinding[];
  reason: string;
  mode: 'dry-run' | 'full';
  typecheck: 'passed' | 'failed' | 'not-run';
}): VerifyReport {
  return {
    step: 'verify',
    version: REPORT_VERSION,
    caseId: args.caseId,
    testFile: args.testFile,
    verifiedAt: args.now.toISOString(),
    requiredRuns: args.requiredRuns,
    runs: [],
    verdict: 'NOT_RUN',
    policyFindings: args.findings,
    mode: args.mode,
    typecheck: args.typecheck,
    notRunReason: args.reason,
  };
}

export function runReport(args: {
  caseId: number;
  testFile: string;
  now: Date;
  requiredRuns: number;
  runs: VerifyRun[];
  findings: PolicyFinding[];
}): VerifyReport {
  return {
    step: 'verify',
    version: REPORT_VERSION,
    caseId: args.caseId,
    testFile: args.testFile,
    verifiedAt: args.now.toISOString(),
    requiredRuns: args.requiredRuns,
    runs: args.runs,
    verdict: verdictFor(args.runs),
    policyFindings: args.findings,
    mode: 'full',
    typecheck: 'passed',
  };
}

/* ---------- Reading one Playwright JSON-reporter result into a VerifyRun ---------- */

interface PwResult {
  status?: string;
  duration?: number;
  error?: { message?: string };
  errors?: { message?: string }[];
  attachments?: { name: string; path?: string }[];
}
interface PwTest {
  projectName?: string;
  results?: PwResult[];
}
interface PwSuite {
  specs?: { title: string; tests?: PwTest[] }[];
  suites?: PwSuite[];
}
export interface PwJson {
  suites?: PwSuite[];
  errors?: { message?: string }[];
}

const ANSI = /\u001b\[[0-9;]*m/g;

function toRel(p: string | undefined, root: string): string | undefined {
  if (!p) return undefined;
  const rel = path.isAbsolute(p) ? path.relative(root, p) : p;
  return rel.replace(/\\/g, '/');
}

/**
 * One invocation -> one VerifyRun. The run is "passed" only when exactly the case's test ran in the given project and
 * passed; no matching test counts as failed (never as passed). The error message is the first line, ANSI-stripped and
 * with every secret value replaced.
 */
export function runFromPlaywrightJson(json: PwJson, opts: { run: number; caseId: number; project: string; root: string; secrets?: string[]; wallMs: number }): VerifyRun {
  const tests: { test: PwTest; title: string }[] = [];
  const walk = (s: PwSuite) => {
    for (const sp of s.specs ?? []) for (const t of sp.tests ?? []) tests.push({ test: t, title: sp.title });
    for (const c of s.suites ?? []) walk(c);
  };
  (json.suites ?? []).forEach(walk);
  const mine = tests.filter((t) => t.title.startsWith(`[TC-${opts.caseId}]`) && (t.test.projectName ?? opts.project) === opts.project);
  const clean = (msg: string) => {
    let m = msg.replace(ANSI, '').split(/\r?\n/).find((l) => l.trim()) ?? 'unknown error';
    for (const s of opts.secrets ?? []) if (s.length >= 6) m = m.split(s).join('[redacted]');
    return m.trim().slice(0, 300);
  };
  const failed = (message: string, extra: Partial<VerifyRun> = {}): VerifyRun => ({ run: opts.run, status: 'failed', durationMs: opts.wallMs, errorMessage: clean(message), ...extra });

  if (mine.length !== 1) {
    const setup = (json.errors ?? [])[0]?.message;
    return failed(mine.length === 0 ? `no test titled [TC-${opts.caseId}] ran in project ${opts.project}${setup ? `: ${setup}` : ''}` : `${mine.length} tests titled [TC-${opts.caseId}] ran; expected exactly one`, {
      tracePath: 'test-results',
    });
  }
  const results = mine[0].test.results ?? [];
  const last = results[results.length - 1];
  if (!last) {
    // The test never ran. When a dependency (the setup login) failed, report that failure and keep its evidence.
    const dep = tests.flatMap((x) => (x.test.projectName !== opts.project ? (x.test.results ?? []) : [])).find((r) => r.status === 'failed' || r.status === 'timedOut');
    if (dep) {
      const attach = (n: string) => toRel(dep.attachments?.find((x) => x.name === n)?.path, opts.root);
      return failed(`the test did not run because project setup failed: ${dep.error?.message ?? dep.errors?.[0]?.message ?? `status ${dep.status}`}`, {
        tracePath: attach('trace') ?? 'test-results',
        ...(attach('screenshot') ? { screenshotPath: attach('screenshot') } : {}),
      });
    }
    return failed('the test has no result', { tracePath: 'test-results' });
  }
  const dur = Math.max(0, Math.round(last.duration ?? opts.wallMs));
  if (last.status === 'passed') return { run: opts.run, status: 'passed', durationMs: dur };
  const msg = last.error?.message ?? last.errors?.[0]?.message ?? `status ${last.status}`;
  const attach = (n: string) => toRel(last.attachments?.find((a) => a.name === n)?.path, opts.root);
  return {
    run: opts.run,
    status: last.status === 'timedOut' ? 'timedOut' : last.status === 'skipped' ? 'skipped' : 'failed',
    durationMs: dur,
    ...(last.status === 'skipped' ? {} : { errorMessage: clean(msg), tracePath: attach('trace') ?? 'test-results' }),
    ...(attach('screenshot') ? { screenshotPath: attach('screenshot') } : {}),
  };
}

export function loadVerifyPolicy(root: string): VerifyPolicy {
  return JSON.parse(fs.readFileSync(path.join(root, 'config', 'policy.json'), 'utf8')) as VerifyPolicy;
}
