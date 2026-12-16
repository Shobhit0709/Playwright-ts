/**
 * Shapes of the reports the generate, verify and heal steps write (see docs/STRUCTURE.md).
 * One JSON file per case: reports/<step>/TC-<id>.json. Reports are committed, so they never contain
 * secrets, credential values, cookies, or raw request headers; paths are relative to the project root.
 */
export const REPORT_VERSION = 1;

export interface PolicyFinding {
  /** id of a rule in config/policy.json, for example "hard-wait". */
  rule: string;
  file: string;
  line: number;
  text: string;
}

/** Written by the generate step. */
export interface GenerateReport {
  step: 'generate';
  version: typeof REPORT_VERSION;
  caseId: number;
  suite: number;
  /** Case rev and first 8 hash characters, as written into the "// source:" comment. */
  rev: number;
  hash8: string;
  /** Readiness verdict at generation time (override wins). Only READY cases are generated. */
  readiness: 'READY';
  generatedAt: string;
  status: 'generated' | 'skipped' | 'failed';
  /** Why it was skipped or failed; required unless generated. */
  reason?: string;
  /** Files written. For "skipped" no test is written, so `test` is null. */
  files: { test: string | null; page: string | null };
  /** "[TC-<id>] ..."; null when no test was written. */
  testTitle: string | null;
  /** Policy findings in the generated files; must be empty for status "generated". */
  policyFindings: PolicyFinding[];
  /** Assumptions the generator made, for the human reviewer. */
  notes: string[];
  /**
   * Questions for the case author or reviewer: an unclear step or expected result, or a contradiction with
   * knowledge/ros-ui-notes.md. The generator never guesses: with any open question it writes no test (status "skipped").
   */
  openQuestions: string[];
}

export type RunStatus = 'passed' | 'failed' | 'timedOut' | 'skipped';

export interface VerifyRun {
  /** 1-based; each run is a separate invocation of Playwright. */
  run: number;
  status: RunStatus;
  durationMs: number;
  /** First line of the error for a failed run (secrets redacted). */
  errorMessage?: string;
  /** Relative paths to the kept evidence of a failed run. */
  tracePath?: string;
  screenshotPath?: string;
}

/**
 * Written by the verify step. PASS = all runs passed, FAIL = none passed, FLAKY = mixed.
 * NOT_RUN = the browser was not started (dry run, a rule or typecheck failure, or a @single-attempt case without the
 * explicit flag): `runs` is empty and `notRunReason` says why. `mode` and `typecheck` are optional for older reports.
 */
export interface VerifyReport {
  step: 'verify';
  version: typeof REPORT_VERSION;
  caseId: number;
  testFile: string;
  verifiedAt: string;
  requiredRuns: number;
  runs: VerifyRun[];
  verdict: 'PASS' | 'FAIL' | 'FLAKY' | 'NOT_RUN';
  policyFindings: PolicyFinding[];
  mode?: 'dry-run' | 'full';
  typecheck?: 'passed' | 'failed' | 'not-run';
  notRunReason?: string;
}

export type HealChangeKind = 'locator' | 'wait' | 'test-data';

export interface HealChange {
  file: string;
  kind: HealChangeKind;
  before: string;
  after: string;
  reason: string;
}

export const HEAL_CLASSIFICATIONS = ['LOCATOR_OR_WAIT', 'APP_DIFFERS_FROM_CASE', 'SPEC_CHANGED', 'ENVIRONMENT_OR_FLAKY', 'UNCLEAR'] as const;
export type HealClassification = (typeof HEAL_CLASSIFICATIONS)[number];
/** At most this many heal attempts per case (config/policy.json heal.maxAttempts). */
export const MAX_HEAL_ATTEMPTS = 2;

/**
 * Written by the heal step. The healer never changes an assertion or an expected result and never runs tests.
 * Exactly one classification per attempt; only LOCATOR_OR_WAIT may change files.
 *   LOCATOR_OR_WAIT       outcome "edited" (written by the agent, not yet re-verified); later "fixed" or "still-failing"
 *                         once a verify report exists (reverify). filesChanged and changes are not empty.
 *   APP_DIFFERS_FROM_CASE outcome "bug-draft" with a draft under bugs/; the test is left failing; nothing changed.
 *   SPEC_CHANGED, ENVIRONMENT_OR_FLAKY, UNCLEAR   outcome "no-action"; nothing changed.
 */
export interface HealReport {
  step: 'heal';
  version: typeof REPORT_VERSION;
  caseId: number;
  testFile: string;
  healedAt: string;
  /** The verify report whose failure started this heal. */
  basedOnVerify: string;
  classification: HealClassification;
  /** 1-based; at most MAX_HEAL_ATTEMPTS. */
  attempt: number;
  /** One or two sentences, one line, no secrets. */
  diagnosis: string;
  /** Relative paths the diagnosis is based on: the verify report, trace and screenshot paths. At least one. */
  evidence: string[];
  /** Test and page-object files whose content changed (relative paths). Empty unless LOCATOR_OR_WAIT. */
  filesChanged: string[];
  changes: HealChange[];
  /** Must be false: true means the heal broke the rule and the result is rejected. */
  assertionsChanged: boolean;
  outcome: 'edited' | 'bug-draft' | 'no-action' | 'fixed' | 'still-failing';
  /** Path of the bug draft in bugs/, required when outcome is "bug-draft". */
  bugDraft?: string;
  /** Verify report written after the heal; required for "fixed" and "still-failing". */
  reverify?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isIso = (v: unknown): boolean => isStr(v) && !Number.isNaN(Date.parse(v as string));

const SECRET_KEY = /^(password|pwd|pat|token|secret|authorization|cookie|cookies|accessid|access_id|apikey|api_key)$/i;
const SECRET_VALUE = /\bBearer\s+\S+|\bBasic\s+[A-Za-z0-9+/=]{8,}/;

/** Rejects secret-looking keys and values anywhere in a report. */
export function findSecrets(value: unknown, at = '$'): string[] {
  const out: string[] = [];
  if (typeof value === 'string') {
    if (SECRET_VALUE.test(value)) out.push(`${at}: looks like an authorization value`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => out.push(...findSecrets(v, `${at}[${i}]`)));
  } else if (isObj(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k)) out.push(`${at}.${k}: secret-looking key is not allowed in a report`);
      out.push(...findSecrets(v, `${at}.${k}`));
    }
  }
  return out;
}

function checkFindings(v: unknown, at: string, errors: string[]) {
  if (!Array.isArray(v)) return void errors.push(`${at} must be an array`);
  v.forEach((f, i) => {
    if (!isObj(f) || !isStr(f.rule) || !isStr(f.file) || !isInt(f.line) || typeof f.text !== 'string') {
      errors.push(`${at}[${i}] needs rule, file, line, text`);
    }
  });
}

function checkRelative(path: unknown, at: string, errors: string[]) {
  if (!isStr(path)) return void errors.push(`${at} must be a non-empty path`);
  if (/^[a-zA-Z]:|^[\\/]/.test(path) || path.split(/[\\/]/).includes('..')) errors.push(`${at} must be relative to the project root: ${path}`);
}

export function validateGenerateReport(r: unknown): string[] {
  const errors: string[] = [];
  if (!isObj(r)) return ['report is not an object'];
  if (r.step !== 'generate') errors.push('step must be "generate"');
  if (r.version !== REPORT_VERSION) errors.push(`version must be ${REPORT_VERSION}`);
  if (!isInt(r.caseId)) errors.push('caseId must be an integer');
  if (!isInt(r.suite)) errors.push('suite must be an integer');
  if (!isInt(r.rev)) errors.push('rev must be an integer');
  if (!isStr(r.hash8) || !/^[0-9a-f]{8}$/.test(r.hash8)) errors.push('hash8 must be 8 lower-case hex characters');
  if (r.readiness !== 'READY') errors.push('readiness must be "READY": only READY cases are generated');
  if (!isIso(r.generatedAt)) errors.push('generatedAt must be an ISO date');
  if (!['generated', 'skipped', 'failed'].includes(r.status as string)) errors.push('status must be generated, skipped or failed');
  if (r.status !== 'generated' && !isStr(r.reason)) errors.push('reason is required when status is not "generated"');
  if (!isObj(r.files)) errors.push('files must be an object');
  else {
    if (r.files.test !== null) checkRelative(r.files.test, 'files.test', errors);
    if (r.files.page !== null) checkRelative(r.files.page, 'files.page', errors);
    if (r.status === 'generated' && r.files.test === null) errors.push('files.test is required when status is "generated"');
    if (r.status === 'skipped' && r.files.test !== null) errors.push('a skipped case writes no test: files.test must be null');
  }
  if (r.testTitle === null) {
    if (r.status === 'generated') errors.push('testTitle is required when status is "generated"');
  } else if (!isStr(r.testTitle) || !/^\[(TC-\d+|LOCAL-\d+)\] \S/.test(r.testTitle)) errors.push('testTitle must start with "[TC-<id>] "');
  else if (isInt(r.caseId) && !r.testTitle.startsWith(`[TC-${r.caseId}] `)) errors.push('testTitle must start with the same case id as caseId');
  checkFindings(r.policyFindings, 'policyFindings', errors);
  if (r.status === 'generated' && Array.isArray(r.policyFindings) && r.policyFindings.length > 0) errors.push('a generated test must have no policy findings');
  if (!Array.isArray(r.notes) || r.notes.some((n) => typeof n !== 'string')) errors.push('notes must be an array of strings');
  if (!Array.isArray(r.openQuestions) || r.openQuestions.some((q) => !isStr(q))) errors.push('openQuestions must be an array of non-empty strings');
  else if (r.status === 'generated' && r.openQuestions.length > 0) errors.push('a generated test must have no open questions: with an open question no test is written');
  return [...errors, ...findSecrets(r)];
}

/** PASS when every run passed, FAIL when none did, FLAKY otherwise. */
export function verdictFor(runs: Pick<VerifyRun, 'status'>[]): VerifyReport['verdict'] {
  const passed = runs.filter((r) => r.status === 'passed').length;
  return passed === runs.length && runs.length > 0 ? 'PASS' : passed === 0 ? 'FAIL' : 'FLAKY';
}

export function validateVerifyReport(r: unknown): string[] {
  const errors: string[] = [];
  if (!isObj(r)) return ['report is not an object'];
  if (r.step !== 'verify') errors.push('step must be "verify"');
  if (r.version !== REPORT_VERSION) errors.push(`version must be ${REPORT_VERSION}`);
  if (!isInt(r.caseId)) errors.push('caseId must be an integer');
  checkRelative(r.testFile, 'testFile', errors);
  if (!isIso(r.verifiedAt)) errors.push('verifiedAt must be an ISO date');
  if (!isInt(r.requiredRuns) || (r.requiredRuns as number) < 1) errors.push('requiredRuns must be a positive integer');
  if (!['PASS', 'FAIL', 'FLAKY', 'NOT_RUN'].includes(r.verdict as string)) errors.push('verdict must be PASS, FAIL, FLAKY or NOT_RUN');
  if (r.mode !== undefined && r.mode !== 'dry-run' && r.mode !== 'full') errors.push('mode must be "dry-run" or "full"');
  if (r.typecheck !== undefined && !['passed', 'failed', 'not-run'].includes(r.typecheck as string)) errors.push('typecheck must be passed, failed or not-run');
  if (r.verdict === 'NOT_RUN') {
    if (!Array.isArray(r.runs) || r.runs.length !== 0) errors.push('runs must be empty when the verdict is NOT_RUN');
    if (!isStr(r.notRunReason)) errors.push('notRunReason is required when the verdict is NOT_RUN');
  } else if (r.mode === 'dry-run') errors.push('a dry-run report must have the verdict NOT_RUN');
  else if (r.notRunReason !== undefined) errors.push('notRunReason is only for the verdict NOT_RUN');
  if (r.verdict === 'NOT_RUN') {
    /* no runs to check */
  } else if (!Array.isArray(r.runs) || r.runs.length === 0) errors.push('runs must be a non-empty array');
  else {
    r.runs.forEach((run, i) => {
      const at = `runs[${i}]`;
      if (!isObj(run)) return void errors.push(`${at} is not an object`);
      if (run.run !== i + 1) errors.push(`${at}.run must be ${i + 1}`);
      if (!['passed', 'failed', 'timedOut', 'skipped'].includes(run.status as string)) errors.push(`${at}.status is not valid`);
      if (!isInt(run.durationMs) || (run.durationMs as number) < 0) errors.push(`${at}.durationMs must be a non-negative integer`);
      if (run.status === 'failed' || run.status === 'timedOut') {
        if (!isStr(run.errorMessage)) errors.push(`${at}.errorMessage is required for a failed run`);
        if (!isStr(run.tracePath)) errors.push(`${at}.tracePath is required for a failed run (evidence is kept)`);
      }
      for (const k of ['tracePath', 'screenshotPath'] as const) if (run[k] !== undefined) checkRelative(run[k], `${at}.${k}`, errors);
    });
    if (isInt(r.requiredRuns) && r.runs.length !== r.requiredRuns) errors.push(`runs has ${r.runs.length} entries but requiredRuns is ${r.requiredRuns}`);
    const expected = verdictFor(r.runs.filter(isObj) as unknown as VerifyRun[]);
    if (r.verdict !== expected) errors.push(`verdict is ${String(r.verdict)} but the runs give ${expected}`);
  }
  checkFindings(r.policyFindings, 'policyFindings', errors);
  return [...errors, ...findSecrets(r)];
}

export function validateHealReport(r: unknown): string[] {
  const errors: string[] = [];
  if (!isObj(r)) return ['report is not an object'];
  if (r.step !== 'heal') errors.push('step must be "heal"');
  if (r.version !== REPORT_VERSION) errors.push(`version must be ${REPORT_VERSION}`);
  if (!isInt(r.caseId)) errors.push('caseId must be an integer');
  checkRelative(r.testFile, 'testFile', errors);
  checkRelative(r.basedOnVerify, 'basedOnVerify', errors);
  if (!isIso(r.healedAt)) errors.push('healedAt must be an ISO date');
  const cls = r.classification as string;
  if (!(HEAL_CLASSIFICATIONS as readonly string[]).includes(cls)) errors.push(`classification must be one of ${HEAL_CLASSIFICATIONS.join(', ')}`);
  if (!isInt(r.attempt) || r.attempt < 1 || r.attempt > MAX_HEAL_ATTEMPTS) errors.push(`attempt must be an integer from 1 to ${MAX_HEAL_ATTEMPTS}`);
  if (!isStr(r.diagnosis)) errors.push('diagnosis is required');
  else if (/[\r\n]/.test(r.diagnosis) || r.diagnosis.length > 400) errors.push('diagnosis must be one or two sentences on one line (at most 400 characters)');
  if (!Array.isArray(r.evidence) || r.evidence.length === 0) errors.push('evidence must list at least one path');
  else r.evidence.forEach((p, i) => checkRelative(p, `evidence[${i}]`, errors));
  if (!Array.isArray(r.filesChanged)) errors.push('filesChanged must be an array');
  else
    r.filesChanged.forEach((p, i) => {
      checkRelative(p, `filesChanged[${i}]`, errors);
      if (isStr(p) && !/^(tests|pages)\//.test(p)) errors.push(`filesChanged[${i}] must be a test or page object (tests/ or pages/): ${p}`);
    });
  if (!Array.isArray(r.changes)) errors.push('changes must be an array');
  else {
    r.changes.forEach((c, i) => {
      const at = `changes[${i}]`;
      if (!isObj(c)) return void errors.push(`${at} is not an object`);
      if (!['locator', 'wait', 'test-data'].includes(c.kind as string)) errors.push(`${at}.kind must be locator, wait or test-data (assertions may never change)`);
      for (const k of ['file', 'before', 'after', 'reason']) if (!isStr(c[k])) errors.push(`${at}.${k} is required`);
      if (Array.isArray(r.filesChanged) && isStr(c.file) && !r.filesChanged.includes(c.file)) errors.push(`${at}.file is not listed in filesChanged`);
    });
  }
  if (r.assertionsChanged !== false) errors.push('assertionsChanged must be false: a heal may not change assertions or expected results');
  const outcomes = ['edited', 'bug-draft', 'no-action', 'fixed', 'still-failing'];
  if (!outcomes.includes(r.outcome as string)) errors.push(`outcome must be one of ${outcomes.join(', ')}`);
  const edits = Array.isArray(r.filesChanged) && r.filesChanged.length > 0;
  const hasChanges = Array.isArray(r.changes) && r.changes.length > 0;
  if (cls === 'LOCATOR_OR_WAIT') {
    if (!['edited', 'fixed', 'still-failing'].includes(r.outcome as string)) errors.push('LOCATOR_OR_WAIT needs the outcome edited, fixed or still-failing');
    if (!edits || !hasChanges) errors.push('LOCATOR_OR_WAIT must list filesChanged and changes (otherwise the classification is UNCLEAR)');
  } else if ((HEAL_CLASSIFICATIONS as readonly string[]).includes(cls)) {
    if (edits || hasChanges) errors.push(`only LOCATOR_OR_WAIT may change files; ${cls} must have empty filesChanged and changes`);
    if (cls === 'APP_DIFFERS_FROM_CASE' ? r.outcome !== 'bug-draft' : r.outcome !== 'no-action') {
      errors.push(cls === 'APP_DIFFERS_FROM_CASE' ? 'APP_DIFFERS_FROM_CASE needs the outcome bug-draft' : `${cls} needs the outcome no-action`);
    }
  }
  if (r.outcome === 'bug-draft') {
    if (!isStr(r.bugDraft) || !/^bugs\//.test(r.bugDraft)) errors.push('bugDraft must be a path under bugs/ when outcome is "bug-draft"');
    else checkRelative(r.bugDraft, 'bugDraft', errors);
  } else if (r.bugDraft !== undefined) errors.push('bugDraft is only allowed when outcome is "bug-draft"');
  if (r.reverify !== undefined) checkRelative(r.reverify, 'reverify', errors);
  if ((r.outcome === 'fixed' || r.outcome === 'still-failing') && !isStr(r.reverify)) errors.push(`reverify is required when outcome is "${String(r.outcome)}"`);
  if (r.outcome === 'edited' && r.reverify !== undefined) errors.push('an "edited" report has not been re-verified yet: no reverify');
  return [...errors, ...findSecrets(r)];
}
