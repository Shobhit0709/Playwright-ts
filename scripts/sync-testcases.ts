/**
 * Syncs Azure DevOps test cases (read-only) into markdown specs and reports what changed.
 *
 *   npm run sync -- --plan 128792 --suite 154914                     (whole suite)
 *   npm run sync -- --plan 128792 --suite 154914 --ids 154916-154920  (range or comma list)
 *   add --dry-run to print the report and write nothing
 *   add --out <dir> to use another directory instead of specs/<suite> (state, specs, history, report)
 *
 * `npm run fetch` is an alias of this script.
 *
 * Writes specs only for NEW and CHANGED cases; a CHANGED spec's previous version is kept in
 * history/TC-<id>.<oldRev>.md. Removed cases are only reported; nothing is deleted.
 */
import fs from 'node:fs';
import path from 'node:path';
import { AzureDevOpsClient, AzureDevOpsError } from '../utils/azure';
import { fetchSuiteCases, SelectionError, type TestCase } from '../utils/testcase';
import { contentOf, hashContent } from '../utils/content-hash';
import { renderSpec } from '../utils/spec-render';
import { applyComparison, compare, planOutputs, readState, renderReport, writeState, type FetchedCase } from '../utils/sync';
import { scanSourceLinks, testsByCase } from '../utils/source-links';

const ROOT = path.resolve(__dirname, '..');

interface Args {
  plan: number;
  suite: number;
  ids?: number[];
  dryRun: boolean;
  out?: string;
}

class UsageError extends Error {}

function parseIds(spec: string): number[] {
  const ids = new Set<number>();
  for (const part of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const range = /^(\d+)-(\d+)$/.exec(part);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])];
      if (to < from) throw new UsageError(`Bad range "${part}": end is before start`);
      if (to - from > 5000) throw new UsageError(`Range "${part}" is too large`);
      for (let id = from; id <= to; id++) ids.add(id);
    } else if (/^\d+$/.test(part)) {
      ids.add(Number(part));
    } else {
      throw new UsageError(`Bad id "${part}" in --ids`);
    }
  }
  if (ids.size === 0) throw new UsageError('--ids is empty');
  return [...ids];
}

function parseArgs(argv: string[]): Args {
  const out: Partial<Args> & { all?: boolean } = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value`);
      return v;
    };
    if (a === '--plan') out.plan = Number(next());
    else if (a === '--suite') out.suite = Number(next());
    else if (a === '--ids') out.ids = parseIds(next());
    else if (a === '--all') out.all = true; // the default; kept for compatibility with the old fetch command
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--out') out.out = next();
    else throw new UsageError(`Unknown option ${a}`);
  }
  if (!Number.isInteger(out.plan) || !Number.isInteger(out.suite)) throw new UsageError('--plan and --suite are required numbers');
  if (out.all && out.ids) throw new UsageError('Use either --ids or --all, not both');
  return out as Args;
}

/** Path for display: relative to the repo when inside it, absolute otherwise; forward slashes. */
function display(p: string): string {
  const rel = path.relative(ROOT, p);
  return (rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : p).split(path.sep).join('/');
}

function toFetched(tc: TestCase): FetchedCase {
  const content = contentOf(tc);
  return {
    id: tc.id,
    rev: tc.rev,
    changedDate: tc.changedDate,
    title: tc.title,
    contentHash: hashContent(content),
    content,
    hasSharedSteps: tc.hasSharedSteps,
  };
}

interface ManifestCase {
  id: number;
  title: string;
  file: string;
  rev: number;
  fetchedAt: string;
  warnings: string[];
  descriptionLabels: string[];
  removedAt?: string | null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(args.out ?? path.join(ROOT, 'specs', String(args.suite)));
  const stateFile = path.join(outDir, 'state.json');
  const now = new Date().toISOString();

  const client = new AzureDevOpsClient();
  const { suiteCases, suiteName, cases, missing } = await fetchSuiteCases(client, args.plan, args.suite, args.ids);
  console.log(`Suite ${args.suite}: ${suiteCases.length} test cases; compared ${cases.length}`);
  if (missing.length) console.warn(`WARNING: could not read work items: ${missing.join(', ')} (not compared)`);

  const state = readState(stateFile);
  const fetched = cases.map(toFetched);
  // Unreadable IDs must never look removed: compare them as "in scope but skipped".
  const scopeIds = args.ids ?? (missing.length ? suiteCases.map((c) => c.id) : undefined);
  const cmp = compare(state, fetched, scopeIds);
  if (!args.ids && missing.length) {
    // Whole-suite run with unreadable items: still report real removals (cases gone from the suite list).
    const inSuite = new Set(suiteCases.map((c) => c.id));
    for (const [key, s] of Object.entries(state?.cases ?? {})) {
      if (!s.removedAt && !inSuite.has(Number(key))) cmp.removed.push({ id: Number(key), before: s });
    }
  }

  const historyDir = path.join(outDir, 'history');
  const historyFiles = new Map<number, string>();
  for (const c of cmp.changed) historyFiles.set(c.after.id, display(path.join(historyDir, `TC-${c.after.id}.${c.before.rev}.md`)));

  const report = renderReport(cmp, {
    plan: args.plan,
    suite: args.suite,
    suiteName,
    runAt: now,
    scope: args.ids ? `IDs ${args.ids.join(', ')} (removed cases are not reported for an --ids run)` : 'whole suite',
    dryRun: args.dryRun,
    specDir: display(outDir),
    linkedTests: testsByCase(scanSourceLinks(path.join(ROOT, 'tests'), ROOT)),
    historyFiles,
  });

  if (args.dryRun) {
    console.log('\n' + report);
    return;
  }

  fs.mkdirSync(outDir, { recursive: true });
  const byId = new Map(cases.map((tc) => [tc.id, tc]));

  for (const c of cmp.changed) {
    const current = path.join(outDir, `TC-${c.after.id}.md`);
    if (fs.existsSync(current)) {
      fs.mkdirSync(historyDir, { recursive: true });
      fs.copyFileSync(current, path.join(historyDir, `TC-${c.after.id}.${c.before.rev}.md`));
    } else {
      console.warn(`WARNING: TC-${c.after.id}.md was missing; no history copy kept`);
    }
  }
  const toWrite = [...cmp.added.map((a) => a.after.id), ...cmp.changed.map((c) => c.after.id)];
  for (const id of toWrite) {
    fs.writeFileSync(path.join(outDir, `TC-${id}.md`), renderSpec(byId.get(id)!, { plan: args.plan, suite: args.suite, suiteName }), 'utf8');
  }

  const manifestPath = path.join(outDir, 'manifest.json');
  const reportPath = path.join(outDir, 'sync-report.md');
  // Nothing new, changed or removed: keep the previous state.json, manifest.json and sync-report.md untouched.
  const plan = planOutputs(cmp, { state: !!state, manifest: fs.existsSync(manifestPath), report: fs.existsSync(reportPath) });
  if (plan.state) writeState(stateFile, applyComparison(state, cmp, { plan: args.plan, suite: args.suite, now }));

  // manifest.json: IDs, titles, fetch times and warnings for every case written so far.
  if (plan.manifest) writeManifest();
  function writeManifest() {
  const previous = fs.existsSync(manifestPath) ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { cases?: ManifestCase[] }) : {};
  const merged = new Map((previous.cases ?? []).map((c) => [c.id, c]));
  for (const id of toWrite) {
    const tc = byId.get(id)!;
    merged.set(id, {
      id,
      title: tc.title,
      file: `TC-${id}.md`,
      rev: tc.rev,
      fetchedAt: now,
      warnings: tc.warnings,
      descriptionLabels: tc.sections.labels,
      removedAt: null,
    });
  }
  for (const r of cmp.removed) {
    const entry = merged.get(r.id);
    if (entry) entry.removedAt = now;
  }
  const order = new Map(suiteCases.map((c, i) => [c.id, i]));
  const manifestCases = [...merged.values()].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9) || a.id - b.id);
  fs.writeFileSync(
    manifestPath,
    JSON.stringify({ plan: args.plan, suite: args.suite, suiteName, updatedAt: now, count: manifestCases.length, cases: manifestCases }, null, 2) + '\n',
    'utf8',
  );
  }

  if (plan.report) fs.writeFileSync(reportPath, report, 'utf8');
  console.log(
    `NEW ${cmp.added.length}, CHANGED ${cmp.changed.length}, REMOVED ${cmp.removed.length}, ` +
      `UNCHANGED ${cmp.unchanged.length + cmp.metadataOnly.length} (${cmp.metadataOnly.length} metadata-only), ` +
      `shared steps ${cmp.sharedSteps.length}`,
  );
  const written = [
    `${toWrite.length} spec(s)`,
    `${cmp.changed.length} history file(s)`,
    ...(plan.state ? ['state.json'] : []),
    ...(plan.manifest ? ['manifest.json'] : []),
    ...(plan.report ? [display(reportPath)] : []),
  ];
  const kept = [...(plan.state ? [] : ['state.json']), ...(plan.manifest ? [] : ['manifest.json']), ...(plan.report ? [] : ['sync-report.md'])];
  console.log(`wrote ${written.join(', ')}` + (kept.length ? `; unchanged: ${kept.join(', ')} (nothing new, changed or removed)` : ''));
}

main().catch((e) => {
  if (e instanceof UsageError || e instanceof SelectionError) {
    console.error(
      `Usage error: ${e.message}\n` + 'Usage: npm run sync -- --plan <id> --suite <id> [--ids <a-b,c>] [--dry-run] [--out <dir>]',
    );
  } else if (e instanceof AzureDevOpsError || (e instanceof Error && e.message.startsWith('Missing required environment variable'))) {
    console.error(`Error: ${e.message}`);
  } else {
    console.error(e);
  }
  process.exit(1);
});
