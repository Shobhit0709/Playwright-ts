/**
 * Phase C, verify. No AI.
 *
 *   npm run verify -- --ids 154917 [--dry-run] [--include-single-attempt]
 *
 * Per case: (1) rule checks on its test file, (2) typecheck once, (3) unless --dry-run, three SEPARATE Playwright runs
 * (no retries, trace kept on failure), then reports/verify/TC-<id>.json.
 *   --dry-run                 rules + typecheck only; the browser is never started; prints the report, writes nothing.
 *   --include-single-attempt  explicit permission to run a case tagged @single-attempt, ONCE (never three times).
 *                             Without it such a case is reported NOT_RUN.
 * Exit code 0 when every case passed its rules and typecheck and (full mode) its runs; 1 otherwise; 2 on a usage error.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { parseIdList } from '../utils/precheck';
import { findSuiteForCase, loadSuiteMap } from '../utils/suite-map';
import { scanSourceLinks } from '../utils/source-links';
import { validateVerifyReport, type VerifyReport, type VerifyRun } from '../utils/reports';
import { checkTestFile, loadVerifyPolicy, notRunReport, runFromPlaywrightJson, runReport } from '../utils/verify';

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const dryRun = flag('--dry-run');
const includeSingle = flag('--include-single-attempt');
const iIds = args.indexOf('--ids');
if (iIds === -1 || !args[iIds + 1]) {
  console.error('Usage: npm run verify -- --ids <a-b,c> [--dry-run] [--include-single-attempt]');
  process.exit(2);
}
let ids: number[];
try {
  ids = parseIdList(args[iIds + 1]);
} catch (e) {
  console.error(`Usage error: ${(e as Error).message}`);
  process.exit(2);
}

const policy = loadVerifyPolicy(ROOT);
const runsRequired: number = (JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'policy.json'), 'utf8')).verify.runsPerVerify as number) ?? 3;
const suiteMap = loadSuiteMap();
const links = scanSourceLinks(path.join(ROOT, 'tests'), ROOT);

// Secret values from .env (never printed): used only to detect a hard-coded copy and to redact error messages.
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const SECRET_NAMES = ['ROS_USERNAME', 'ROS_PASSWORD', 'ACCESS_ID', 'AZURE_DEVOPS_PAT'];
const secrets: Record<string, string> = {};
for (const n of SECRET_NAMES) if (process.env[n]) secrets[n] = process.env[n] as string;

interface Prepared {
  id: number;
  testFile: string;
  findings: ReturnType<typeof checkTestFile>['findings'];
  singleAttempt: boolean;
}
const prepared: Prepared[] = [];
const problems: string[] = [];
for (const id of ids) {
  try {
    const suite = findSuiteForCase(id);
    const folders = suiteMap[suite];
    if (!folders) throw new Error(`suite ${suite} is not in config/suite-map.json`);
    const state = JSON.parse(fs.readFileSync(path.join(ROOT, 'specs', suite, 'state.json'), 'utf8')) as { cases: Record<string, { contentHash: string }> };
    const hash8 = state.cases[String(id)]?.contentHash?.slice(0, 8);
    if (!hash8) throw new Error(`TC-${id} has no contentHash in specs/${suite}/state.json`);
    const files = [...new Set(links.filter((l) => l.id === id).map((l) => l.file.replace(/\\/g, '/')))];
    if (files.length === 0) throw new Error(`no test with a "// source: TC-${id}" comment under tests/`);
    if (files.length > 1) throw new Error(`TC-${id} is cited in more than one file: ${files.join(', ')}`);
    const text = fs.readFileSync(path.join(ROOT, files[0]), 'utf8');
    const r = checkTestFile({ caseId: id, file: files[0], text, currentHash8: hash8, folders, policy, secrets });
    prepared.push({ id, testFile: files[0], findings: r.findings, singleAttempt: r.singleAttempt });
  } catch (e) {
    problems.push(`TC-${id}: ${(e as Error).message}`);
  }
}

// Typecheck once.
let typecheck: 'passed' | 'failed' | 'not-run' = 'not-run';
if (prepared.length > 0) {
  const tc = spawnSync('npm', ['run', '--silent', 'typecheck'], { cwd: ROOT, shell: process.platform === 'win32', encoding: 'utf8' });
  typecheck = tc.status === 0 ? 'passed' : 'failed';
  if (typecheck === 'failed') console.error(`typecheck failed:\n${((tc.stdout ?? '') + (tc.stderr ?? '')).split('\n').slice(0, 15).join('\n')}`);
}

function playwrightRun(p: Prepared, n: number, singleAttempt: boolean): VerifyRun {
  const outJson = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'verify-')), 'result.json');
  const project = singleAttempt ? 'single-attempt' : 'chromium';
  const t0 = Date.now();
  spawnSync(
    'npx',
    ['playwright', 'test', p.testFile, '--project', project, '--grep', `\\[TC-${p.id}\\]`, '--retries', '0', '--workers', '1', '--trace', 'retain-on-failure', '--reporter', 'json', '--output', `test-results/verify/TC-${p.id}/run-${n}`],
    { cwd: ROOT, shell: process.platform === 'win32', encoding: 'utf8', env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: outJson, ...(singleAttempt ? { RUN_SINGLE_ATTEMPT: '1' } : {}) } },
  );
  const wallMs = Date.now() - t0;
  const opts = { run: n, caseId: p.id, project, root: ROOT, secrets: Object.values(secrets), wallMs };
  if (!fs.existsSync(outJson)) return { run: n, status: 'failed', durationMs: wallMs, errorMessage: 'Playwright produced no result file', tracePath: 'test-results' };
  return runFromPlaywrightJson(JSON.parse(fs.readFileSync(outJson, 'utf8')), opts);
}

const reports: VerifyReport[] = [];
for (const p of prepared) {
  const now = new Date();
  const mode = dryRun ? 'dry-run' : 'full';
  const required = p.singleAttempt ? 1 : runsRequired;
  let report: VerifyReport;
  if (p.findings.length > 0) report = notRunReport({ caseId: p.id, testFile: p.testFile, now, requiredRuns: required, findings: p.findings, mode, typecheck, reason: `${p.findings.length} rule finding(s); the browser was not started` });
  else if (typecheck !== 'passed') report = notRunReport({ caseId: p.id, testFile: p.testFile, now, requiredRuns: required, findings: [], mode, typecheck, reason: 'typecheck failed; the browser was not started' });
  else if (dryRun) report = notRunReport({ caseId: p.id, testFile: p.testFile, now, requiredRuns: required, findings: [], mode, typecheck, reason: `dry run: rule checks and typecheck passed${p.singleAttempt ? '; tagged @single-attempt, would not run without --include-single-attempt' : `; ${required} separate runs would follow`}` });
  else if (p.singleAttempt && !includeSingle) report = notRunReport({ caseId: p.id, testFile: p.testFile, now, requiredRuns: 1, findings: [], mode, typecheck, reason: 'tagged @single-attempt: not run without the explicit --include-single-attempt flag' });
  else {
    const runs: VerifyRun[] = [];
    for (let n = 1; n <= required; n++) runs.push(playwrightRun(p, n, p.singleAttempt));
    report = runReport({ caseId: p.id, testFile: p.testFile, now, requiredRuns: required, runs, findings: [] });
  }
  const errs = validateVerifyReport(report);
  if (errs.length > 0) {
    problems.push(`TC-${p.id}: the report is invalid: ${errs.join('; ')}`);
    continue;
  }
  reports.push(report);
  if (dryRun) console.log(JSON.stringify(report, null, 2));
  else {
    const out = path.join(ROOT, 'reports', 'verify', `TC-${p.id}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  }
}

console.log('');
for (const r of reports) {
  const f = r.policyFindings.map((x) => `\n    ${x.rule} ${x.file}:${x.line} ${x.text}`).join('');
  console.log(`TC-${r.caseId}  ${r.verdict}${r.notRunReason ? `  (${r.notRunReason})` : `  runs: ${r.runs.map((x) => x.status).join(', ')}`}${f}`);
}
for (const p of problems) console.log(`PROBLEM ${p}`);
const ok = problems.length === 0 && reports.every((r) => r.policyFindings.length === 0 && r.typecheck === 'passed' && (dryRun ? true : r.verdict === 'PASS'));
if (dryRun) console.log('\n--dry-run: nothing written, browser not started.');
process.exit(ok ? 0 : 1);
