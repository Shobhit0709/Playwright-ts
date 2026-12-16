/**
 * Prepares one heal attempt for a case (code, no AI): picks the case in scope for the healer-guard hook and takes the
 * "before" snapshot that heal:check compares with.
 *
 *   npm run heal:scope -- --id 154917
 *
 * Needs reports/verify/TC-<id>.json with the verdict FAIL or FLAKY, and fewer than heal.maxAttempts (2) previous attempts
 * (read from reports/heal/TC-<id>.json). Writes .claude/heal-scope.json (the case's test file, its imported page objects,
 * the attempt number) and copies the watched folders to .claude/heal/TC-<id>/attempt-<n>/before. Both are git-ignored.
 * Starts no agent, opens no browser, changes no test.
 */
import fs from 'node:fs';
import path from 'node:path';
import { findTestFile, loadTree, pageObjectFilesOf } from '../utils/heal-check';
import { MAX_HEAL_ATTEMPTS, validateHealReport, validateVerifyReport } from '../utils/reports';

const ROOT = path.resolve(__dirname, '..');
const i = process.argv.indexOf('--id');
const raw = i === -1 ? undefined : process.argv[i + 1];
if (!raw || !/^(TC-)?\d+$/i.test(raw)) {
  console.error('Usage: npm run heal:scope -- --id <id>');
  process.exit(2);
}
const id = Number(raw.replace(/TC-/i, ''));
const fail = (m: string): never => {
  console.error(`heal:scope: ${m}`);
  process.exit(1);
};

const tree = loadTree(ROOT);
const testFile = findTestFile(id, tree) ?? fail(`no single test with "// source: TC-${id}" under tests/`);

const verifyPath = `reports/verify/TC-${id}.json`;
const verifyText = tree.get(verifyPath) ?? fail(`${verifyPath} does not exist: run npm run verify first`);
const verify = JSON.parse(verifyText);
const ve = validateVerifyReport(verify);
if (ve.length > 0) fail(`${verifyPath} is invalid: ${ve[0]}`);
if (verify.verdict !== 'FAIL' && verify.verdict !== 'FLAKY') fail(`${verifyPath} has the verdict ${verify.verdict}: only FAIL or FLAKY cases are healed`);
if (verify.testFile !== testFile) fail(`${verifyPath} is for ${verify.testFile}, not ${testFile}`);

let attempt = 1;
const healPath = `reports/heal/TC-${id}.json`;
const prior = tree.get(healPath);
if (prior !== undefined) {
  const r = JSON.parse(prior);
  if (validateHealReport(r).length > 0) fail(`${healPath} exists but is invalid; fix or remove it by hand`);
  if (r.outcome === 'fixed') fail(`${healPath} says the case was fixed; run npm run verify instead`);
  attempt = r.attempt + 1;
}
if (attempt > MAX_HEAL_ATTEMPTS) fail(`TC-${id} already had ${MAX_HEAL_ATTEMPTS} heal attempts (max ${MAX_HEAL_ATTEMPTS}); a person must look at it`);

const pageFiles = pageObjectFilesOf(testFile, tree.get(testFile) ?? '', tree);
const dir = path.join(ROOT, '.claude', 'heal', `TC-${id}`, `attempt-${attempt}`, 'before');
fs.rmSync(path.dirname(dir), { recursive: true, force: true });
for (const [f, text] of tree) {
  const out = path.join(dir, ...f.split('/'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
}
fs.writeFileSync(path.join(ROOT, '.claude', 'heal-scope.json'), JSON.stringify({ caseId: id, attempt, testFile, pageFiles }, null, 2) + '\n');

console.log(`Scope for TC-${id}, attempt ${attempt} of ${MAX_HEAL_ATTEMPTS}`);
console.log(`  test file:    ${testFile}`);
console.log(`  page objects: ${pageFiles.join(', ') || 'none'}`);
console.log(`  evidence:     ${verifyPath}`);
console.log(`  before:       ${path.relative(ROOT, dir).split(path.sep).join('/')}`);
console.log(`\nNext: ask Claude Code "Use the test-healer agent on TC-${id}, attempt ${attempt}", then`);
console.log(`  npm run heal:check -- --id ${id} --before ${path.relative(ROOT, dir).split(path.sep).join('/')} --after .`);
