#!/usr/bin/env node
/**
 * PreToolUse guard for the test-generator subagent (see .claude/agents/test-generator.md).
 *
 * FAILS CLOSED: any error, unparseable input, unknown tool name or doubtful path exits with code 2,
 * which blocks the tool call. Only a clearly allowed call exits 0 (and prints nothing, so the normal
 * permission flow still applies).
 *
 * Policy (paths are resolved to absolute paths, must stay inside the project, symlinks followed):
 *   Write : only these three kinds of file, where the folders come from config/suite-map.json:
 *             <tests folder>/<name>.spec.ts     (for example tests/unified-plan/workflows.spec.ts)
 *             <pages folder>/<Name>.ts          (for example pages/unified-plan/WorkflowsPage.ts)
 *             reports/generate/TC-<digits>.json
 *           If the suite map is missing or has an invalid entry, every write is blocked.
 *   Read  : only files under specs/, templates/, config/, knowledge/, pages/, tests/, docs/ (never .env*, .auth/, .git/)
 *   Glob  : only patterns whose fixed prefix is under one of those folders
 *   Grep  : only with an explicit path under one of those folders
 *   SubagentHandback (exact name): allowed, it only hands the agent's report back and touches no files
 *   any other tool: blocked
 * Audit log: every invocation appends one tab-separated line to .claude/logs/generator-guard.log (git-ignored):
 *   ISO time, tool name, project-relative normalised path, ALLOW or BLOCK, short reason.
 * Never file contents or secrets. Fields are reduced to printable ASCII so a crafted value cannot forge lines.
 * A logging failure never changes the decision and never crashes the guard.
 * GENERATOR_GUARD_LOG and GENERATOR_GUARD_SUITE_MAP override the log path and the suite map path (used by the unit tests).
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
    const file = process.env.GENERATOR_GUARD_LOG || path.join(ROOT, '.claude', 'logs', 'generator-guard.log');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, [new Date().toISOString(), ctx.tool, ctx.path, decision, clean(reason, 120)].join('\t') + '\n');
  } catch {
    /* a logging failure must never change the decision or crash the guard */
  }
}

function block(reason) {
  logDecision('BLOCK', reason);
  try {
    process.stderr.write(`generator-guard: blocked (${reason})\n`);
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
const READ_ROOTS = ['specs', 'templates', 'config', 'knowledge', 'pages', 'tests', 'docs'];
const inReadRoots = (rel) => READ_ROOTS.some((r) => rel === r || rel.startsWith(r + '/'));

function baseDir(input) {
  if (input.cwd === undefined) return ROOT;
  return resolveInput(input.cwd, ROOT);
}

/** Test and page-object folders from the suite map. Blocks (fail closed) when the map is missing or has a bad entry. */
function allowedFolders() {
  const file = process.env.GENERATOR_GUARD_SUITE_MAP || path.join(ROOT, 'config', 'suite-map.json');
  let map;
  try {
    map = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return block('suite map is missing or not valid JSON');
  }
  if (map === null || typeof map !== 'object' || Array.isArray(map) || Object.keys(map).length === 0) return block('suite map is empty or malformed');
  const tests = new Set();
  const pages = new Set();
  for (const entry of Object.values(map)) {
    if (entry === null || typeof entry !== 'object') return block('suite map entry is malformed');
    // tests/unit/ holds the project's unit tests and is never a generated-test folder.
    if (typeof entry.tests !== 'string' || !/^tests\/[a-z0-9][a-z0-9-]*\/$/.test(entry.tests) || entry.tests === 'tests/unit/') return block('suite map has an invalid tests folder');
    if (typeof entry.pages !== 'string' || !/^pages\/[a-z0-9][a-z0-9-]*\/$/.test(entry.pages)) return block('suite map has an invalid pages folder');
    tests.add(key(entry.tests));
    pages.add(key(entry.pages));
  }
  return { tests, pages };
}

const SPEC_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*\.spec\.ts$/;
const PAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*\.ts$/;
// On Windows the relative path is lower-cased by the guard, so this match ignores case there.
const REPORT_PATH = new RegExp('^reports/generate/TC-\\d+\\.json$', isWin ? 'i' : '');

/** True when the project-relative path is one of the three allowed kinds of write. */
function writeAllowed(rel, folders) {
  if (REPORT_PATH.test(rel)) return true;
  const slash = rel.lastIndexOf('/');
  if (slash === -1) return false;
  const dir = key(rel.slice(0, slash + 1));
  const name = rel.slice(slash + 1);
  if (folders.tests.has(dir) && SPEC_NAME.test(name)) return true;
  if (folders.pages.has(dir) && PAGE_NAME.test(name) && !/\.spec\.ts$/.test(name)) return true;
  return false;
}

function checkWrite(ti, cwd) {
  const { lexical, real } = locate(target(ti.file_path, cwd));
  const folders = allowedFolders();
  if (!writeAllowed(lexical, folders) || !writeAllowed(real, folders)) {
    block('writes are limited to <tests folder>/*.spec.ts, <pages folder>/*.ts (from the suite map) and reports/generate/TC-<id>.json');
  }
}

function checkRead(ti, cwd) {
  const { lexical, real } = locate(target(ti.file_path, cwd));
  for (const rel of [lexical, real]) {
    if (SENSITIVE(rel)) block('reading secrets, auth state or git data is not allowed');
    if (!inReadRoots(rel)) block('reads are limited to specs/, templates/, config/, knowledge/, pages/, tests/ and docs/');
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
