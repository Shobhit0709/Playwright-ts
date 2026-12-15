/**
 * Fetches Azure DevOps test cases (read-only) and writes one markdown spec per case.
 *
 *   npm run fetch -- --plan 128792 --suite 154914 --ids 154916-154920
 *   npm run fetch -- --plan 128792 --suite 154914 --all
 *   npm run fetch -- --plan 128792 --suite 154914 --all --dry-run   (prints IDs and titles only)
 *
 * Output: specs/<suite>/TC-<id>.md and specs/<suite>/manifest.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { AzureDevOpsClient, AzureDevOpsError, type WorkItem } from '../utils/azure';
import { parseSteps, type ParsedStep } from '../utils/steps-parser';
import { htmlToText, splitByBoldLabels } from '../utils/html-text';

const FIELDS = [
  'System.Id',
  'System.Title',
  'System.State',
  'System.Tags',
  'System.AreaPath',
  'Microsoft.VSTS.Common.Priority',
  'Microsoft.VSTS.TCM.Steps',
  'System.Description',
  'Microsoft.VSTS.TCM.AutomationStatus',
];

interface Args {
  plan: number;
  suite: number;
  ids?: number[];
  all: boolean;
  dryRun: boolean;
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
  const out: Partial<Args> = { all: false, dryRun: false };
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
    else if (a === '--all') out.all = true;
    else if (a === '--dry-run') out.dryRun = true;
    else throw new UsageError(`Unknown option ${a}`);
  }
  if (!Number.isInteger(out.plan) || !Number.isInteger(out.suite)) throw new UsageError('--plan and --suite are required numbers');
  if (out.all === !!out.ids) throw new UsageError('Give exactly one of --ids or --all');
  return out as Args;
}

/** Escapes text for a markdown table cell. */
function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>') || ' ';
}

function str(v: unknown): string {
  return v === undefined || v === null ? '' : String(v);
}

interface Sections {
  prerequisites?: string;
  testData?: string;
  other: { label: string; text: string }[];
  /** Whole description when no bold labels were found, or unlabelled text before the first label. */
  description?: string;
  labels: string[];
}

function describe(descriptionHtml: string): Sections {
  const result: Sections = { other: [], labels: [] };
  if (!descriptionHtml.trim()) return result;
  const parts = splitByBoldLabels(descriptionHtml);
  if (parts.length === 0) {
    result.description = htmlToText(descriptionHtml);
    return result;
  }
  for (const part of parts) {
    if (part.label === null) {
      result.description = part.text;
      continue;
    }
    result.labels.push(part.label);
    if (/^prerequisites?$/i.test(part.label)) result.prerequisites = [result.prerequisites, part.text].filter(Boolean).join('\n');
    else if (/^test data$/i.test(part.label)) result.testData = [result.testData, part.text].filter(Boolean).join('\n');
    else result.other.push({ label: part.label, text: part.text });
  }
  return result;
}

function renderSpec(opts: {
  item: WorkItem;
  plan: number;
  suite: number;
  suiteName?: string;
  url: string;
  steps: ParsedStep[];
  warnings: string[];
  sections: Sections;
}): string {
  const f = opts.item.fields;
  const id = opts.item.id;
  const title = str(f['System.Title']);
  const lines: string[] = [];
  const notSpecified = '_Not specified in Azure._';

  lines.push(`# TC-${id}: ${title}`, '');
  lines.push('| Field | Value |', '|---|---|');
  lines.push(`| ID | ${id} |`);
  lines.push(`| Title | ${cell(title)} |`);
  lines.push(`| Priority | ${cell(str(f['Microsoft.VSTS.Common.Priority']))} |`);
  lines.push(`| State | ${cell(str(f['System.State']))} |`);
  lines.push(`| Suite | ${opts.suite}${opts.suiteName ? ` (${cell(opts.suiteName)})` : ''}, plan ${opts.plan} |`);
  lines.push(`| Area | ${cell(str(f['System.AreaPath']))} |`);
  lines.push(`| Tags | ${cell(str(f['System.Tags']))} |`);
  lines.push(`| Automation status | ${cell(str(f['Microsoft.VSTS.TCM.AutomationStatus']))} |`);
  lines.push(`| Azure | [${id}](${opts.url}) |`, '');

  for (const w of opts.warnings) lines.push(`> **WARNING:** ${w}`, '');

  lines.push('## Prerequisites', '', opts.sections.prerequisites || notSpecified, '');
  lines.push('## Test Data', '', opts.sections.testData || notSpecified, '');
  for (const o of opts.sections.other) lines.push(`## ${o.label}`, '', o.text || notSpecified, '');
  if (opts.sections.description) lines.push('## Description', '', opts.sections.description, '');

  lines.push('## Steps', '');
  if (opts.steps.length === 0) {
    lines.push('_No steps._', '');
  } else {
    lines.push('| # | Action | Expected result |', '|---|---|---|');
    opts.steps.forEach((s, i) => lines.push(`| ${i + 1} | ${cell(s.action)} | ${cell(s.expected)} |`));
    lines.push('');
  }
  return lines.join('\n');
}

interface ManifestCase {
  id: number;
  title: string;
  file: string;
  fetchedAt: string;
  warnings: string[];
  descriptionLabels: string[];
}

interface Manifest {
  plan: number;
  suite: number;
  suiteName?: string;
  updatedAt: string;
  count: number;
  cases: ManifestCase[];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const client = new AzureDevOpsClient();

  const suiteCases = await client.listSuiteTestCases(args.plan, args.suite);
  console.log(`Suite ${args.suite}: ${suiteCases.length} test cases`);
  const inSuite = new Map(suiteCases.map((c) => [c.id, c]));

  let ids: number[];
  if (args.all) {
    ids = suiteCases.map((c) => c.id);
  } else {
    const notFound = args.ids!.filter((id) => !inSuite.has(id));
    if (notFound.length) throw new UsageError(`Not in suite ${args.suite}: ${notFound.join(', ')}`);
    ids = args.ids!;
  }

  const { items, missing } = await client.getWorkItems(ids, FIELDS);
  const byId = new Map(items.map((w) => [w.id, w]));
  if (missing.length) console.warn(`WARNING: could not read work items: ${missing.join(', ')}`);

  if (args.dryRun) {
    for (const id of ids) console.log(`${id}\t${str(byId.get(id)?.fields['System.Title']) || inSuite.get(id)?.name || '(not readable)'}`);
    console.log(`Dry run: ${ids.length} cases, nothing written.`);
    return;
  }

  const outDir = path.resolve(__dirname, '..', 'specs', String(args.suite));
  fs.mkdirSync(outDir, { recursive: true });
  const manifestPath = path.join(outDir, 'manifest.json');
  const previous: Manifest | undefined = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : undefined;
  const merged = new Map((previous?.cases ?? []).map((c) => [c.id, c]));

  const fetchedAt = new Date().toISOString();
  const suiteName = suiteCases.find((c) => c.suiteName)?.suiteName;
  let warningCount = 0;

  for (const id of ids) {
    const item = byId.get(id);
    if (!item) continue;
    const parsed = parseSteps(str(item.fields['Microsoft.VSTS.TCM.Steps']));
    const sections = describe(str(item.fields['System.Description']));
    const warnings = [...parsed.warnings];
    if (!sections.prerequisites && !sections.testData && sections.labels.length === 0) {
      warnings.push(
        sections.description !== undefined
          ? 'Description has no "Prerequisite:" / "Test Data:" labels; shown as a single Description section'
          : 'Description is empty',
      );
    }
    const file = `TC-${id}.md`;
    fs.writeFileSync(
      path.join(outDir, file),
      renderSpec({ item, plan: args.plan, suite: args.suite, suiteName, url: client.workItemUrl(id), steps: parsed.steps, warnings, sections }),
      'utf8',
    );
    merged.set(id, {
      id,
      title: str(item.fields['System.Title']),
      file,
      fetchedAt,
      warnings,
      descriptionLabels: sections.labels,
    });
    warningCount += warnings.length;
    console.log(`wrote ${file}${warnings.length ? ` (${warnings.length} warning${warnings.length > 1 ? 's' : ''})` : ''}`);
  }

  // Keep suite order; cases fetched earlier for this suite are kept.
  const order = new Map(suiteCases.map((c, i) => [c.id, i]));
  const cases = [...merged.values()].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9) || a.id - b.id);
  const manifest: Manifest = { plan: args.plan, suite: args.suite, suiteName, updatedAt: fetchedAt, count: cases.length, cases };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`wrote manifest.json (${cases.length} cases, ${warningCount} warnings this run)`);
}

main().catch((e) => {
  if (e instanceof UsageError) {
    console.error(`Usage error: ${e.message}\n` +
      'Usage: npm run fetch -- --plan <id> --suite <id> (--ids <a-b,c> | --all) [--dry-run]');
  } else if (e instanceof AzureDevOpsError || (e instanceof Error && e.message.startsWith('Missing required environment variable'))) {
    console.error(`Error: ${e.message}`);
  } else {
    console.error(e);
  }
  process.exit(1);
});
