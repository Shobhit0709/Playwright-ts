/**
 * Lists tests whose source test case changed or was removed since the test was generated.
 *
 *   npm run stale
 *
 * Reads "// source: TC-<id> rev <rev> hash <hash8>" comments under tests/ and compares them
 * with specs/<suite>/state.json. Reports only; never edits a test.
 * Exit code 1 when any test is STALE or its case was REMOVED.
 */
import fs from 'node:fs';
import path from 'node:path';
import { classifyLinks, scanSourceLinks, type StaleCaseInfo } from '../utils/source-links';
import type { SuiteState } from '../utils/sync';

const ROOT = path.resolve(__dirname, '..');
const specsDir = path.join(ROOT, 'specs');

const cases = new Map<number, StaleCaseInfo>();
if (fs.existsSync(specsDir)) {
  for (const entry of fs.readdirSync(specsDir, { withFileTypes: true })) {
    const stateFile = path.join(specsDir, entry.name, 'state.json');
    if (!entry.isDirectory() || !fs.existsSync(stateFile)) continue;
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as SuiteState;
    for (const [id, c] of Object.entries(state.cases)) cases.set(Number(id), { contentHash: c.contentHash, rev: c.rev, removedAt: c.removedAt });
  }
}

const links = scanSourceLinks(path.join(ROOT, 'tests'), ROOT);
const r = classifyLinks(links, cases);

console.log(`Source links: ${links.length} (OK ${r.ok.length}, STALE ${r.stale.length}, REMOVED ${r.removed.length}, UNKNOWN ${r.unknown.length})`);
for (const s of r.stale) {
  console.log(`STALE    ${s.file}:${s.line}  TC-${s.id} test has rev ${s.rev} hash ${s.hash8}; current rev ${s.currentRev} hash ${s.currentHash8}`);
}
for (const s of r.removed) console.log(`REMOVED  ${s.file}:${s.line}  TC-${s.id} removed from the suite at ${s.removedAt}`);
for (const s of r.unknown) console.log(`UNKNOWN  ${s.file}:${s.line}  TC-${s.id} is not in any specs/*/state.json`);
if (links.length === 0) console.log('No tests carry a "// source: TC-<id> rev <rev> hash <hash8>" comment yet.');

process.exit(r.stale.length || r.removed.length ? 1 : 0);
