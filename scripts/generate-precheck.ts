/**
 * Decides which cases the test-generator agent may work on. Pure code: reads specs/, config/ and writes nothing.
 *
 *   npm run generate:precheck -- --ids 154916-154920,154943
 *
 * Per case it prints one of:
 *   ELIGIBLE             new case: no test exists yet (with the target test and page-object folders)
 *   ELIGIBLE_REGENERATE  a test exists but its "// source:" hash8 differs from the current case hash
 *   NOT ELIGIBLE         with every reason, including "already has an up-to-date test"
 * Exit code 0 when every case is ELIGIBLE or ELIGIBLE_REGENERATE, 1 when any is not, 2 on a usage error.
 */
import path from 'node:path';
import { formatPrecheck, loadPrecheckContext, parseIdList, precheckCase } from '../utils/precheck';

const ROOT = path.resolve(__dirname, '..');
const i = process.argv.indexOf('--ids');
if (i === -1 || !process.argv[i + 1]) {
  console.error('Usage: npm run generate:precheck -- --ids <a-b,c>');
  process.exit(2);
}
let ids: number[];
try {
  ids = parseIdList(process.argv[i + 1]);
} catch (e) {
  console.error(`Usage error: ${(e as Error).message}`);
  process.exit(2);
}

const ctx = loadPrecheckContext(ROOT);
const results = ids.map((id) => precheckCase(id, ctx));
for (const r of results) console.log(formatPrecheck(r));
const count = (s: string) => results.filter((r) => r.status === s).length;
const ok = results.filter((r) => r.eligible).length;
console.log(`\n${count('ELIGIBLE')} eligible, ${count('ELIGIBLE_REGENERATE')} eligible to regenerate, ${count('NOT ELIGIBLE')} not eligible`);
process.exit(ok === results.length ? 0 : 1);
