/**
 * Compares the project before and after a heal and BLOCKS when the healer broke the healing rules (utils/heal-check.ts).
 *
 *   npm run heal:check -- --id 154917 --before .claude/heal/TC-154917/attempt-1/before --after .
 *
 * --before / --after are project roots or snapshots of one (only the watched folders are read; see WATCHED_DIRS).
 * `npm run heal:scope -- --id <id>` makes the "before" snapshot. Pure code: reads files, writes nothing, runs no test.
 * Exit code 0 = OK, 1 = BLOCKED (every problem listed with its rule id), 2 = usage error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { checkHeal, crossCheckReport, loadTree } from '../utils/heal-check';
import { validateHealReport } from '../utils/reports';

const args = process.argv.slice(2);
const val = (n: string) => (args.indexOf(n) === -1 ? undefined : args[args.indexOf(n) + 1]);
const idRaw = val('--id');
const beforeDir = val('--before');
const afterDir = val('--after');
const id = idRaw && /^(TC-)?\d+$/i.test(idRaw) ? Number(idRaw.replace(/TC-/i, '')) : NaN;
if (!Number.isInteger(id) || !beforeDir || !afterDir) {
  console.error('Usage: npm run heal:check -- --id <id> --before <dir> --after <dir>');
  process.exit(2);
}
for (const d of [beforeDir, afterDir]) {
  if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) {
    console.error(`Not a directory: ${d}`);
    process.exit(2);
  }
}

const before = loadTree(path.resolve(beforeDir));
const after = loadTree(path.resolve(afterDir));
const r = checkHeal({ caseId: id, before, after });
const problems = [...r.problems];
if (r.testFile) {
  const reportText = after.get(`reports/heal/TC-${id}.json`);
  let report: unknown;
  let parseError = false;
  if (reportText !== undefined) {
    try {
      report = JSON.parse(reportText);
    } catch {
      parseError = true;
      problems.push({ rule: 'report-invalid', file: `reports/heal/TC-${id}.json`, message: 'not valid JSON' });
    }
  }
  if (!parseError) problems.push(...crossCheckReport({ caseId: id, report, changedCode: r.changedCode, validate: validateHealReport }));
}

console.log(`TC-${id}: test ${r.testFile ?? '(not found)'}; page objects: ${r.pageFiles.join(', ') || 'none'}`);
console.log(`Changed files (${r.changedFiles.length}): ${r.changedFiles.join(', ') || 'none'}`);
if (problems.length === 0) {
  console.log('OK: the heal stayed within the healing rules');
  process.exit(0);
}
for (const p of problems) console.log(`BLOCK ${p.rule}  ${p.file}  ${p.message}`);
console.log(`\n${problems.length} problem(s): the heal is rejected. Do not keep it; the test stays as it was or is restored from the before snapshot.`);
process.exit(1);
