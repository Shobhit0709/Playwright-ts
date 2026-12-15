/**
 * Verifies specs/<suite>/readiness.json (written by the readiness-reviewer agent):
 * one verdict per case, counts add up to the suite size, every reason non-empty,
 * every phrase in double quotes in a reason appears in that case's TC-<id>.md
 * (whitespace and case ignored), no human override lost or changed, readiness.md counts match the json.
 *
 *   npm run readiness:check -- [--suite 154914] [--allow-unreviewed] [--baseline <file>]
 *
 * --allow-unreviewed  partial runs: cases without an entry are reported as UNREVIEWED, not errors
 * --baseline <file>   compare overrides against this file instead of the last committed readiness.json
 * Exit code 1 when any error is found. Reads only; never edits a file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkReadiness, VERDICTS, type SuiteCase } from '../utils/readiness';
import type { SuiteState } from '../utils/sync';

const ROOT = path.resolve(__dirname, '..');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function findSuite(): string {
  const given = arg('--suite');
  if (given) {
    if (!/^\d+$/.test(given)) fail('--suite must be a number');
    return given;
  }
  const specs = path.join(ROOT, 'specs');
  const suites = fs.existsSync(specs)
    ? fs.readdirSync(specs, { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(specs, d.name, 'state.json')))
    : [];
  if (suites.length !== 1) fail('give --suite <id> (found ' + suites.length + ' suites with a state.json)');
  return suites[0].name;
}

const suite = findSuite();
const dir = path.join(ROOT, 'specs', suite);
const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8');

if (!fs.existsSync(path.join(dir, 'state.json'))) fail(`specs/${suite}/state.json not found; run npm run sync first`);
if (!fs.existsSync(path.join(dir, 'readiness.json'))) fail(`specs/${suite}/readiness.json not found; run the readiness-reviewer agent first`);

const state = JSON.parse(read('state.json')) as SuiteState;
const suiteCases = new Map<number, SuiteCase>();
for (const [id, c] of Object.entries(state.cases)) if (!c.removedAt) suiteCases.set(Number(id), { contentHash: c.contentHash, title: c.title });

let entries: unknown;
try {
  entries = JSON.parse(read('readiness.json'));
} catch (e) {
  fail(`readiness.json is not valid JSON (${(e as Error).message})`);
}

let baseline: unknown;
let baselineSource = 'none (no committed readiness.json yet)';
const baselineFile = arg('--baseline');
if (baselineFile) {
  try {
    baseline = JSON.parse(fs.readFileSync(path.resolve(baselineFile), 'utf8'));
    baselineSource = baselineFile;
  } catch (e) {
    fail(`cannot read --baseline ${baselineFile} (${(e as Error).message})`);
  }
} else {
  try {
    const out = execFileSync('git', ['show', `HEAD:specs/${suite}/readiness.json`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    baseline = JSON.parse(out);
    baselineSource = `HEAD:specs/${suite}/readiness.json`;
  } catch {
    /* not committed yet: nothing to lose */
  }
}

// Spec texts for the quote check (only for IDs that appear in readiness.json).
const specTexts = new Map<number, string>();
if (Array.isArray(entries)) {
  for (const e of entries as { id?: unknown }[]) {
    if (typeof e?.id !== 'number' || !Number.isInteger(e.id)) continue;
    const file = path.join(dir, `TC-${e.id}.md`);
    if (fs.existsSync(file)) specTexts.set(e.id, fs.readFileSync(file, 'utf8'));
  }
}

const mdPath = path.join(dir, 'readiness.md');
const markdown = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : undefined;
const errorsExtra = markdown === undefined ? [`specs/${suite}/readiness.md not found`] : [];

const result = checkReadiness({ entries, suiteCases, baseline, markdown, specTexts, allowUnreviewed: process.argv.includes('--allow-unreviewed') });
result.errors.push(...errorsExtra);

console.log(`Readiness check: suite ${suite} (${result.suiteSize} cases)`);
console.log(
  [...VERDICTS.map((v) => `${v} ${result.counts[v]}`), `UNREVIEWED ${result.unreviewed.length}`, `OUTDATED ${result.outdated.length}`].join(' | '),
);
console.log(`Override baseline: ${baselineSource}`);
const quoteErrors = result.errors.filter((e) => e.includes('quoted text not found') || e.includes('cannot check the quotes')).length;
console.log(`Quote check: ${specTexts.size} spec file(s) read, ${quoteErrors} problem(s)`);
if (result.outdated.length) console.log(`OUTDATED (spec changed since review; re-reviewed on the next run): ${result.outdated.map((i) => `TC-${i}`).join(', ')}`);
if (result.unreviewed.length && result.unreviewed.length <= 15) console.log(`UNREVIEWED: ${result.unreviewed.map((i) => `TC-${i}`).join(', ')}`);
for (const w of result.warnings) console.log(`WARNING: ${w}`);
for (const e of result.errors) console.log(`ERROR: ${e}`);
console.log(result.errors.length ? `FAILED: ${result.errors.length} error(s)` : 'OK');
process.exit(result.errors.length ? 1 : 0);
