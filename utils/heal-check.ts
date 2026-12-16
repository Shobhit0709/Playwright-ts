import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript-js'; // TypeScript 5 under an alias (see utils/pageobjects.ts)
import { compareClassMembersHeal } from './pageobjects';
import { parseSourceLinks } from './source-links';
import { stripComments } from './verify';

/**
 * Heal check (npm run heal:check): compares the project before and after a heal and BLOCKS when the healer did more
 * than the healing rules allow. Pure code; the file maps are passed in (see loadTree for reading directories).
 *
 * Allowed: changing a locator, adding a wait on a condition, extending a page object (new members), changing the body
 * of a page-object member. Blocked, with the rule id:
 *   assertion-changed    an expect(...) assertion was removed, or its subject, matcher, expected value or await changed,
 *                        or it was wrapped in a condition/try/loop (assertions may be added, never weakened)
 *   test-skip-added      test.skip / test.fixme / test.only / test.fail / testInfo.skip added
 *   source-comment-changed  a "// source:" comment (rev or hash) was altered, added or removed
 *   title-changed        a test or describe title changed, or a test was added or removed
 *   hard-wait-added      waitForTimeout, setTimeout, sleep or page.pause added
 *   path-not-allowed     a file other than the case's test file, the page objects it imports, reports/heal/TC-<id>.json
 *                        and bugs/TC-<id>*.md changed, was added or was removed
 *   file-removed         the test file or one of its page objects was removed
 *   page-object-member   a page-object member another test uses was removed, renamed or got another signature
 *   syntax-error         a changed .ts file does not parse
 *   test-not-found       no test file with "// source: TC-<id>" in the before tree
 *   report-missing / report-invalid / report-mismatch   the heal report is missing, invalid or disagrees with the diff
 */
export type FileMap = Map<string, string>;

export interface HealProblem {
  rule: string;
  file: string;
  message: string;
}

/** Folders and files compared (relative to a project root or a snapshot of it). Never node_modules, .env, .auth, test-results. */
export const WATCHED_DIRS = ['tests', 'pages', 'utils', 'config', 'scripts', 'specs', 'templates', 'knowledge', 'bugs', 'reports', 'docs', '.claude/agents'];
export const WATCHED_FILES = ['package.json', 'playwright.config.ts', 'tsconfig.json', 'CLAUDE.md'];

/** Reads the watched folders and files under `dir` into a map of posix relative path -> text. */
export function loadTree(dir: string): FileMap {
  const out: FileMap = new Map();
  const walk = (abs: string, rel: string) => {
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const a = path.join(abs, e.name);
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(a, r);
      else if (e.isFile() && fs.statSync(a).size <= 2_000_000) out.set(r, fs.readFileSync(a, 'utf8'));
    }
  };
  for (const d of WATCHED_DIRS) {
    const abs = path.join(dir, ...d.split('/'));
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) walk(abs, d);
  }
  for (const f of WATCHED_FILES) {
    const abs = path.join(dir, f);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) out.set(f, fs.readFileSync(abs, 'utf8'));
  }
  return out;
}

const norm = (s: string) => s.replace(/\r\n/g, '\n').replace(/\s+$/, '');
const isTs = (f: string) => /\.(ts|mts)$/.test(f);

function parse(text: string, file: string) {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}
const printer = ts.createPrinter({ removeComments: true });
const printNode = (n: ts.Node, sf: ts.SourceFile) => printer.printNode(ts.EmitHint.Unspecified, n, sf).replace(/\s+/g, ' ').replace(/,?\s*([}\])])/g, '$1').trim();

function chainRoot(e: ts.Expression): string | null {
  let cur: ts.Expression = e;
  for (;;) {
    if (ts.isCallExpression(cur) || ts.isPropertyAccessExpression(cur) || ts.isElementAccessExpression(cur) || ts.isNonNullExpression(cur) || ts.isParenthesizedExpression(cur) || ts.isAwaitExpression(cur)) cur = cur.expression;
    else break;
  }
  return ts.isIdentifier(cur) ? cur.text : null;
}

/** Kinds of ancestors that can make an assertion conditional or swallow its failure. */
function conditionContext(n: ts.Node): string {
  const kinds: string[] = [];
  for (let p = n.parent; p && !ts.isSourceFile(p); p = p.parent) {
    if (ts.isIfStatement(p) || ts.isConditionalExpression(p) || ts.isTryStatement(p) || ts.isCatchClause(p) || ts.isWhileStatement(p) || ts.isDoStatement(p) || ts.isForStatement(p) || ts.isForOfStatement(p) || ts.isForInStatement(p) || ts.isSwitchStatement(p)) kinds.push(ts.SyntaxKind[p.kind]);
    else if (ts.isBinaryExpression(p) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind)) kinds.push('LogicalExpression');
  }
  return kinds.join('>');
}

/** Every assertion in a file, in source order, as one normalised string (await, condition context, full chain). */
export function assertionsOf(text: string, file = 'file.ts'): string[] {
  const sf = parse(text, file);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && chainRoot(n) === 'expect') {
      const awaited = ts.isAwaitExpression(n.parent) ? 'await ' : '';
      const ctx = conditionContext(n);
      out.push(`${awaited}${printNode(n, sf)}${ctx ? `   [inside ${ctx}]` : ''}`);
      return; // the whole chain (including a trailing .catch) is one assertion
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const TITLE_CALLEES = new Set(['test', 'test.describe', 'test.describe.serial', 'test.describe.parallel', 'it', 'describe']);

/** Titles of test(...) and test.describe(...) calls, with the call kind. */
export function titlesOf(text: string, file = 'file.ts'): string[] {
  const sf = parse(text, file);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && TITLE_CALLEES.has(n.expression.getText(sf)) && n.arguments.length > 0) {
      const a = n.arguments[0];
      if (ts.isStringLiteralLike(a) || ts.isTemplateExpression(a)) out.push(`${n.expression.getText(sf)}: ${printNode(a, sf)}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const sourceCommentsOf = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^\/\/\s*source:/i.test(l));

const countOf = (code: string, re: RegExp) => code.split('\n').filter((l) => re.test(l)).length;

const SKIP_KINDS: { id: string; re: RegExp }[] = [
  { id: 'test.skip', re: /\btest\.skip\b|\bit\.skip\b|\btest\.describe\.skip\b/ },
  { id: 'test.fixme', re: /\btest\.fixme\b|\btest\.describe\.fixme\b/ },
  { id: 'test.only', re: /\btest\.only\b|\btest\.describe\.only\b/ },
  { id: 'test.fail', re: /\btest\.fail\b/ },
  { id: 'testInfo.skip', re: /\btestInfo\.(skip|fixme|fail)\b/ },
];
const WAIT_KINDS: { id: string; re: RegExp }[] = [
  { id: 'waitForTimeout', re: /\bwaitForTimeout\s*\(/ },
  { id: 'setTimeout', re: /\bsetTimeout\s*\(/ },
  { id: 'sleep', re: /\bsleep\s*\(/ },
  { id: 'page.pause', re: /\bpage\.pause\s*\(/ },
];

const multiset = (xs: string[]) => [...xs].sort().join('\n');

/** Relative imports of `text` (a file at `file`) that resolve under pages/, as candidate paths without extension. */
export function importedPagePaths(file: string, text: string): string[] {
  const code = stripComments(text);
  const out = new Set<string>();
  for (const m of code.matchAll(/\bfrom\s+(['"])(\.{1,2}\/[^'"]*)\1|\brequire\(\s*(['"])(\.{1,2}\/[^'"]*)\3\s*\)/g)) {
    const spec = m[2] ?? m[4];
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
    if (/^pages\//.test(resolved)) out.add(resolved.replace(/\.ts$/, ''));
  }
  return [...out];
}

/** The page-object files (that exist in `files`) a test file imports directly. */
export function pageObjectFilesOf(testFile: string, testText: string, files: FileMap): string[] {
  return importedPagePaths(testFile, testText)
    .map((p) => `${p}.ts`)
    .filter((p) => files.has(p));
}

/** The test file of a case: the single *.spec.ts under tests/ (not tests/unit/) with "// source: TC-<id>". */
export function findTestFile(caseId: number, files: FileMap): string | null {
  const found = [...files.entries()].filter(([f, t]) => /^tests\/(?!unit\/).*\.spec\.ts$/.test(f) && parseSourceLinks(f, t).some((l) => l.id === caseId)).map(([f]) => f);
  return found.length === 1 ? found[0] : null;
}

/** "Is this page-object member used by one of these tests?" (textual: `.member` for members, `new Class` for the constructor.) */
export function makeIsUsed(users: [string, string][]) {
  return (cls: string, member: string) =>
    users.some(([, t]) => (member === 'constructor' ? new RegExp(`\\bnew\\s+${cls}\\b`).test(t) : new RegExp(`\\.${member.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)));
}

export interface HealCheckInput {
  caseId: number;
  before: FileMap;
  after: FileMap;
}

export interface HealCheckResult {
  problems: HealProblem[];
  testFile: string | null;
  pageFiles: string[];
  /** Files that differ between before and after (added, removed or changed), sorted. */
  changedFiles: string[];
  /** The changed test and page-object files, which is what a report's filesChanged must list. */
  changedCode: string[];
}

export function checkHeal(input: HealCheckInput): HealCheckResult {
  const { caseId, before, after } = input;
  const problems: HealProblem[] = [];
  const add = (rule: string, file: string, message: string) => problems.push({ rule, file, message });

  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((f) => {
    const b = before.get(f);
    const a = after.get(f);
    return b === undefined || a === undefined || norm(b) !== norm(a);
  }).sort();

  const testFile = findTestFile(caseId, before);
  if (!testFile) {
    add('test-not-found', '-', `no test with "// source: TC-${caseId}" in the before tree (exactly one is needed)`);
    return { problems, testFile: null, pageFiles: [], changedFiles: changed, changedCode: [] };
  }
  const pageFiles = pageObjectFilesOf(testFile, before.get(testFile) ?? '', before);
  const codeAllowed = new Set([testFile, ...pageFiles]);
  const reportFile = `reports/heal/TC-${caseId}.json`;
  const bugRe = new RegExp(`^bugs/TC-${caseId}(?:-[A-Za-z0-9][A-Za-z0-9_-]{0,80})?\\.md$`);

  for (const f of changed) {
    if (codeAllowed.has(f) || f === reportFile || bugRe.test(f)) continue;
    add('path-not-allowed', f, `${before.has(f) ? (after.has(f) ? 'changed' : 'removed') : 'added'}: only the case's test file, its page objects, ${reportFile} and bugs/TC-${caseId}*.md may change`);
  }

  // Other tests, to know which page-object members are used elsewhere.
  const others = [...before.entries()].filter(([f]) => /^tests\/(?!unit\/).*\.spec\.ts$/.test(f) && f !== testFile);
  const usedBy = (pageFile: string) =>
    others.filter(([f, t]) => importedPagePaths(f, t).includes(pageFile.replace(/\.ts$/, '')));

  const changedCode: string[] = [];
  for (const f of codeAllowed) {
    const b = before.get(f);
    const a = after.get(f);
    if (a === undefined) {
      add('file-removed', f, 'the file was removed');
      changedCode.push(f);
      continue;
    }
    if (b === undefined || norm(a) === norm(b)) continue;
    changedCode.push(f);

    const sfAfter = parse(a, f);
    if (((sfAfter as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? []).length > 0) add('syntax-error', f, 'the changed file does not parse');

    // Assertions: every "before" assertion must still be there, in order (extra ones are fine).
    const ab = assertionsOf(b, f);
    const aa = assertionsOf(a, f);
    let i = 0;
    const missing: string[] = [];
    for (const x of ab) {
      let found = false;
      while (i < aa.length) if (aa[i++] === x) { found = true; break; }
      if (!found) missing.push(x);
    }
    for (const m of missing) add('assertion-changed', f, `an assertion was removed or changed: ${m.length > 140 ? m.slice(0, 140) + '...' : m}`);

    // Skip, fixme, only: no increase.
    const bc = stripComments(b);
    const ac = stripComments(a);
    for (const k of SKIP_KINDS) if (countOf(ac, k.re) > countOf(bc, k.re)) add('test-skip-added', f, `${k.id} was added`);
    for (const k of WAIT_KINDS) if (countOf(ac, k.re) > countOf(bc, k.re)) add('hard-wait-added', f, `${k.id} was added: wait on a condition instead of a fixed time`);

    if (multiset(sourceCommentsOf(b)) !== multiset(sourceCommentsOf(a))) add('source-comment-changed', f, 'a "// source:" comment was changed, added or removed');
    if (multiset(titlesOf(b, f)) !== multiset(titlesOf(a, f))) add('title-changed', f, 'a test or describe title changed, or a test was added or removed');

    if (f.startsWith('pages/')) {
      const users = usedBy(f);
      const isUsed = makeIsUsed(users);
      for (const p of compareClassMembersHeal(b, a, f, isUsed)) add('page-object-member', f, `${p.member}: ${p.message}`);
    }
  }
  return { problems, testFile, pageFiles, changedFiles: changed, changedCode: changedCode.sort() };
}

/**
 * Cross-checks the heal report (reports/heal/TC-<id>.json, parsed JSON or undefined) against the diff.
 * Needs validateHealReport from utils/reports.ts, passed in to keep this file free of report types.
 */
export function crossCheckReport(args: { caseId: number; report: unknown; changedCode: string[]; validate: (r: unknown) => string[] }): HealProblem[] {
  const { caseId, report, changedCode, validate } = args;
  const file = `reports/heal/TC-${caseId}.json`;
  if (report === undefined) {
    return changedCode.length > 0 ? [{ rule: 'report-missing', file, message: 'files changed but no heal report was written' }] : [];
  }
  const out: HealProblem[] = [];
  for (const e of validate(report)) out.push({ rule: 'report-invalid', file, message: e });
  const r = report as { caseId?: number; classification?: string; filesChanged?: string[] };
  if (r.caseId !== caseId) out.push({ rule: 'report-mismatch', file, message: `the report is for TC-${String(r.caseId)}, not TC-${caseId}` });
  if (r.classification !== 'LOCATOR_OR_WAIT' && changedCode.length > 0) out.push({ rule: 'report-mismatch', file, message: `the report says ${String(r.classification)} but ${changedCode.join(', ')} changed: only LOCATOR_OR_WAIT may edit files` });
  if (Array.isArray(r.filesChanged) && multiset(r.filesChanged) !== multiset(changedCode)) out.push({ rule: 'report-mismatch', file, message: `filesChanged (${r.filesChanged.join(', ') || 'none'}) differs from the files that actually changed (${changedCode.join(', ') || 'none'})` });
  return out;
}
