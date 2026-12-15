/**
 * Checks that page objects under pages/ were only extended, never changed, compared with HEAD.
 *
 *   npm run pageobjects:check [-- --mode additive]
 *
 * additive (default): fails if any existing class member was removed, renamed, or has a changed body, type or
 * signature; new files, new classes and new members are fine (see utils/pageobjects.ts). Reads only.
 * Exit code 1 when a problem is found (lists file and member), 2 on a usage error or when git cannot be read.
 * The heal mode is not implemented yet.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkPageObjects } from '../utils/pageobjects';

const ROOT = path.resolve(__dirname, '..');
const mi = process.argv.indexOf('--mode');
const mode = mi === -1 ? 'additive' : process.argv[mi + 1];
if (mode === 'heal') {
  console.error('The heal mode is not implemented yet.');
  process.exit(2);
}
if (mode !== 'additive') {
  console.error('Usage: npm run pageobjects:check [-- --mode additive]');
  process.exit(2);
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 });

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : e.name.endsWith('.ts') ? [full] : [];
  });
}

let headFiles: string[];
try {
  git('rev-parse', '--verify', 'HEAD');
  headFiles = git('ls-tree', '-r', '--name-only', 'HEAD', 'pages/').split('\n').filter((f) => f.endsWith('.ts'));
} catch (e) {
  console.error(`Could not read HEAD from git: ${(e as Error).message.split('\n')[0]}`);
  process.exit(2);
}

const after = new Map<string, string>();
for (const f of walk(path.join(ROOT, 'pages'))) after.set(path.relative(ROOT, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8'));
const head = new Map<string, string>();
for (const f of headFiles) head.set(f, git('show', `HEAD:${f}`));

const problems = checkPageObjects(after, head);
const added = [...after.keys()].filter((f) => !head.has(f));
console.log(`Page objects: ${head.size} existing file(s) compared with HEAD, ${added.length} new file(s)${added.length ? ` (${added.join(', ')})` : ''}`);
if (problems.length === 0) {
  console.log('OK: page objects were only extended');
  process.exit(0);
}
for (const p of problems) console.log(`FAIL ${p.file}: ${p.member}: ${p.message}`);
console.log(`\n${problems.length} problem(s). Existing members must stay exactly as they are; only add new ones.`);
process.exit(1);
