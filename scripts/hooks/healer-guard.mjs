#!/usr/bin/env node
/**
 * PreToolUse guard for the test-healer subagent (see .claude/agents/test-healer.md).
 *
 * FAILS CLOSED: any error, unparseable input, unknown tool name or doubtful path exits with code 2,
 * which blocks the tool call. Only a clearly allowed call exits 0 (and prints nothing, so the normal
 * permission flow still applies).
 *
 * The case in scope comes from the scope file .claude/heal-scope.json, written by code (npm run heal:scope -- --id <id>),
 * never by the agent: { "caseId": 154917, "attempt": 1, "testFile": "tests/<area>/<name>.spec.ts", "pageFiles": ["pages/<area>/<Name>.ts"] }.
 * If it is missing or invalid, every write is blocked.
 *
 * Policy (paths are resolved to absolute paths, must stay inside the project, symlinks followed):
 *   Write : EXACTLY these files and nothing else (exact match, so look-alike names are blocked):
 *             the case's test file, the case's page objects (both listed in the scope file),
 *             reports/heal/TC-<caseId>.json, and bugs/TC-<caseId>.md or bugs/TC-<caseId>-<slug>.md
 *   Read  : files under specs/, templates/, config/, knowledge/, pages/, tests/, docs/, bugs/, reports/ (never .env*, .auth/, .git/),
 *           and under test-results/ only screenshots and text (.png .jpg .jpeg .md .txt); never traces (.zip) or videos
 *   Glob  : only patterns whose fixed prefix is under one of those folders (or test-results/)
 *   Grep  : only with an explicit path under one of those folders (or test-results/)
 *   SubagentHandback (exact name): allowed, it only hands the agent's report back and touches no files
 *   any other tool: blocked
 * Audit log: every invocation appends one tab-separated line to .claude/logs/healer-guard.log (git-ignored):
 *   ISO time, tool name, project-relative normalised path, ALLOW or BLOCK, short reason.
 * Never file contents or secrets. Fields are reduced to printable ASCII so a crafted value cannot forge lines.
 * A logging failure never changes the decision and never crashes the guard.
 * HEALER_GUARD_LOG and HEALER_GUARD_SCOPE override the log path and the scope file path (used by the unit tests).
 * Uses only Node built-ins. Never prints file contents or secrets.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BLOCK = 2;
const isWin = process.platform === 'win32';

/** What the current invocation is about, for the audit log. Updated as the input is understood. */
const ctx = { tool: '-', path: '-' };

/** Printable ASCII only (no tabs, newlines or control characters), length-capped. */
const clean = (value, max) => String(value).replace(/[^\x20-\x7e]/g, '?').slice(0, max);

function logDecision(decision, reason) {
  try {
    const file = process.env.HEALER_GUARD_LOG || path.join(ROOT, '.claude', 'logs', 'healer-guard.log');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, [new Date().toISOString(), ctx.tool, ctx.path, decision, clean(reason, 120)].join('\t') + '\n');
  } catch {
    /* a logging failure must never change the decision or crash the guard */
  }
}

function block(reason) {
  logDecision('BLOCK', reason);
  try {
    process.stderr.write(`healer-guard: blocked (${reason})\n`);
  } catch {
    /* ignore */
  }
  process.exit(BLOCK);
}

function allow(reason = 'ok') {
  logDecision('ALLOW', reason);
  process.exit(0);
}
process.on('uncaughtException', () => block('internal error'));
process.on('unhandledRejection', () => block('internal error'));

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_ROOT = fs.realpathSync(ROOT);

const key = (s) => (isWin ? s.toLowerCase() : s);
const toPosix = (s) => s.split(path.sep).join('/');

/** Validates a path string and resolves it to an absolute path. Blocks on anything doubtful. */
function resolveInput(value, base) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) block('path is missing or not a string');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(value)) block('path contains control characters');
  if (isWin) {
    if (/^[\\/]{2}/.test(value)) block('UNC or device paths are not allowed');
    if (value.slice(2).includes(':') || (value.includes(':') && !/^[A-Za-z]:/.test(value))) block('colon in path (drive or stream syntax)');
  } else if (value.includes('\\')) {
    block('backslash in path');
  }
  const abs = path.resolve(base, value);
  if (isWin) {
    for (const seg of abs.slice(path.parse(abs).root.length).split(path.sep)) {
      if (/[. ]$/.test(seg)) block('segment ends with dot or space');
      if (/~\d/.test(seg)) block('8.3 short names are not allowed');
    }
  }
  return abs;
}

/** Project-relative display form of an absolute path for the audit log. */
function shown(abs) {
  const rel = relUnder(ROOT, abs);
  return rel === null ? '<outside-project>' : rel === '' ? '.' : clean(rel, 200);
}

/** Resolves the main target path of a tool call and records it for the audit log. */
function target(value, base) {
  ctx.path = '<invalid-path>';
  const abs = resolveInput(value, base);
  ctx.path = shown(abs);
  return abs;
}

/** Resolves symlinks of the deepest existing ancestor and re-appends the rest. */
function realOf(abs) {
  let existing = abs;
  const rest = [];
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) block('no existing ancestor');
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  return path.join(fs.realpathSync(existing), ...rest);
}

/** Project-relative posix path (case-folded on Windows), or null when outside the project. */
function relUnder(root, abs) {
  const rel = path.relative(key(root), key(abs));
  if (rel === '' ) return '';
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return toPosix(rel);
}

/** Both the lexical and the symlink-resolved path must be inside the project. Returns both relative paths. */
function locate(abs) {
  const lexical = relUnder(ROOT, abs);
  if (lexical === null) block('path is outside the project');
  const real = relUnder(REAL_ROOT, realOf(abs));
  if (real === null) block('path leaves the project through a link');
  return { lexical, real };
}

const SENSITIVE = (rel) =>
  rel.split('/').some((seg) => seg === '.auth' || seg === '.git' || seg === '.env' || seg.startsWith('.env.') || seg.startsWith('.env'));
const READ_ROOTS = ['specs', 'templates', 'config', 'knowledge', 'pages', 'tests', 'docs', 'bugs', 'reports'];
// Failure evidence: screenshots and text only. Traces (.zip) and videos are never read by the agent.
const EVIDENCE_ROOT = 'test-results';
const EVIDENCE_EXT = /\.(png|jpe?g|md|txt)$/i;
const inEvidence = (rel) => rel === EVIDENCE_ROOT || rel.startsWith(EVIDENCE_ROOT + '/');
const inReadRoots = (rel) => READ_ROOTS.some((r) => rel === r || rel.startsWith(r + '/')) || inEvidence(rel);

function baseDir(input) {
  if (input.cwd === undefined) return ROOT;
  return resolveInput(input.cwd, ROOT);
}

/** The case in scope, from the scope file written by code. Blocks (fail closed) when it is missing or invalid. */
function loadScope() {
  const file = process.env.HEALER_GUARD_SCOPE || path.join(ROOT, '.claude', 'heal-scope.json');
  let s;
  try {
    s = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return block('heal scope is missing or not valid JSON');
  }
  if (s === null || typeof s !== 'object' || Array.isArray(s)) return block('heal scope is malformed');
  if (!Number.isInteger(s.caseId) || s.caseId < 1) return block('heal scope has an invalid caseId');
  const TEST = /^tests\/[a-z0-9][a-z0-9-]*\/[A-Za-z0-9][A-Za-z0-9_-]*\.spec\.ts$/;
  const PAGE = /^pages\/(?:[a-z0-9][a-z0-9-]*\/)?[A-Za-z0-9][A-Za-z0-9_-]*\.ts$/;
  if (typeof s.testFile !== 'string' || !TEST.test(s.testFile) || s.testFile.startsWith('tests/unit/')) return block('heal scope has an invalid testFile');
  if (!Array.isArray(s.pageFiles) || s.pageFiles.length > 20) return block('heal scope has an invalid pageFiles list');
  for (const p of s.pageFiles) if (typeof p !== 'string' || !PAGE.test(p) || p.endsWith('.spec.ts')) return block('heal scope has an invalid page file');
  const exact = new Set([key(s.testFile), ...s.pageFiles.map(key), key(`reports/heal/TC-${s.caseId}.json`)]);
  const bug = new RegExp(`^bugs/TC-${s.caseId}(?:-[A-Za-z0-9][A-Za-z0-9_-]{0,80})?\\.md$`, isWin ? 'i' : '');
  return { exact, bug };
}

/** True when the project-relative path is one of the allowed writes of the case in scope. */
function writeAllowed(rel, scope) {
  return scope.exact.has(key(rel)) || scope.bug.test(rel);
}

function checkWrite(ti, cwd) {
  const { lexical, real } = locate(target(ti.file_path, cwd));
  const scope = loadScope();
  if (!writeAllowed(lexical, scope) || !writeAllowed(real, scope)) {
    block("writes are limited to the case's test file and page objects, reports/heal/TC-<id>.json and bugs/TC-<id>*.md");
  }
}

function checkRead(ti, cwd) {
  const { lexical, real } = locate(target(ti.file_path, cwd));
  for (const rel of [lexical, real]) {
    if (SENSITIVE(rel)) block('reading secrets, auth state or git data is not allowed');
    if (!inReadRoots(rel)) block('reads are limited to specs/, templates/, config/, knowledge/, pages/, tests/, docs/, bugs/, reports/ and test-results/');
    if (inEvidence(rel) && !EVIDENCE_EXT.test(rel)) block('only screenshots and text files may be read from test-results/');
  }
}

/** Fixed (non-wildcard) directory prefix of a glob pattern. */
function fixedPrefix(pattern) {
  const meta = pattern.search(/[*?[\]{}]/);
  const head = meta === -1 ? pattern : pattern.slice(0, meta);
  return meta === -1 ? head : head.replace(/[^\\/]*$/, '');
}

function checkGlob(ti, cwd) {
  if (typeof ti.pattern !== 'string' || ti.pattern.length === 0) block('glob pattern missing');
  if (ti.pattern.split(/[\\/]/).includes('..')) block('glob pattern contains ..');
  const base = ti.path === undefined ? cwd : resolveInput(ti.path, cwd);
  const prefix = target(fixedPrefix(ti.pattern) || '.', base);
  const { lexical, real } = locate(prefix);
  for (const rel of [lexical, real]) {
    if (SENSITIVE(rel)) block('glob of secrets or auth state is not allowed');
    if (!inReadRoots(rel)) block('glob is limited to the readable folders');
  }
}

function checkGrep(ti, cwd) {
  if (typeof ti.path !== 'string') block('grep needs an explicit path under a readable folder');
  if (ti.glob !== undefined && (typeof ti.glob !== 'string' || ti.glob.split(/[\\/]/).includes('..'))) block('bad grep glob');
  const { lexical, real } = locate(target(ti.path, cwd));
  for (const rel of [lexical, real]) {
    if (SENSITIVE(rel)) block('grep of secrets or auth state is not allowed');
    if (!inReadRoots(rel)) block('grep is limited to the readable folders');
  }
}

function main() {
  let raw;
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    return block('could not read input');
  }
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return block('input is not valid JSON');
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return block('input is not an object');
  if (input.hook_event_name !== undefined && input.hook_event_name !== 'PreToolUse') return block('unexpected hook event');
  if (typeof input.tool_name !== 'string') return block('tool_name missing');
  ctx.tool = clean(input.tool_name, 40);
  // The harness tool a subagent uses to hand its final report to the parent. It touches no files and its
  // input is not inspected. Exact name only: any other name (even "SubagentHandback2") is an unknown tool.
  if (input.tool_name === 'SubagentHandback') return allow('agent report handback, touches no files');
  const ti = input.tool_input;
  if (ti === null || typeof ti !== 'object' || Array.isArray(ti)) return block('tool_input missing');

  const cwd = baseDir(input);
  switch (input.tool_name) {
    case 'Write':
      checkWrite(ti, cwd);
      break;
    case 'Read':
      checkRead(ti, cwd);
      break;
    case 'Glob':
      checkGlob(ti, cwd);
      break;
    case 'Grep':
      checkGrep(ti, cwd);
      break;
    default:
      return block(`tool ${input.tool_name.slice(0, 40)} is not allowed`);
  }
  allow();
}

try {
  main();
} catch {
  block('internal error');
}
