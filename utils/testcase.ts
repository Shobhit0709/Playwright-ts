import type { AzureDevOpsClient, SuiteTestCase, WorkItem } from './azure';
import { parseSteps, type ParsedStep } from './steps-parser';
import { htmlToText, splitByBoldLabels } from './html-text';

/** Work item fields read for every test case. */
export const FIELDS = [
  'System.Id',
  'System.Rev',
  'System.ChangedDate',
  'System.Title',
  'System.State',
  'System.Tags',
  'System.AreaPath',
  'Microsoft.VSTS.Common.Priority',
  'Microsoft.VSTS.TCM.Steps',
  'System.Description',
  'Microsoft.VSTS.TCM.AutomationStatus',
];

/** Raised for bad command-line selections (e.g. an ID that is not in the suite). */
export class SelectionError extends Error {}

export interface Sections {
  prerequisites?: string;
  testData?: string;
  other: { label: string; text: string }[];
  /** Whole description when no bold labels were found, or unlabelled text before the first label. */
  description?: string;
  labels: string[];
}

/** A test case as read from Azure, with Description split into sections and Steps parsed. */
export interface TestCase {
  id: number;
  rev: number;
  changedDate: string;
  title: string;
  priority: string;
  state: string;
  areaPath: string;
  tags: string;
  automationStatus: string;
  url: string;
  sections: Sections;
  steps: ParsedStep[];
  warnings: string[];
  hasSharedSteps: boolean;
}

export function str(v: unknown): string {
  return v === undefined || v === null ? '' : String(v);
}

/** Splits Description HTML on bold "Label:" markers; falls back to a single Description section. */
export function describeSections(descriptionHtml: string): Sections {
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

export function toTestCase(item: WorkItem, url: string): TestCase {
  const f = item.fields;
  const parsed = parseSteps(str(f['Microsoft.VSTS.TCM.Steps']));
  const sections = describeSections(str(f['System.Description']));
  const warnings = [...parsed.warnings];
  if (!sections.prerequisites && !sections.testData && sections.labels.length === 0) {
    warnings.push(
      sections.description !== undefined
        ? 'Description has no "Prerequisite:" / "Test Data:" labels; shown as a single Description section'
        : 'Description is empty',
    );
  }
  return {
    id: item.id,
    rev: Number(f['System.Rev'] ?? 0),
    changedDate: str(f['System.ChangedDate']),
    title: str(f['System.Title']),
    priority: str(f['Microsoft.VSTS.Common.Priority']),
    state: str(f['System.State']),
    areaPath: str(f['System.AreaPath']),
    tags: str(f['System.Tags']),
    automationStatus: str(f['Microsoft.VSTS.TCM.AutomationStatus']),
    url,
    sections,
    steps: parsed.steps,
    warnings,
    hasSharedSteps: parsed.steps.some((s) => s.sharedStepRef !== undefined),
  };
}

export interface FetchResult {
  suiteCases: SuiteTestCase[];
  suiteName?: string;
  /** Cases in suite order (or requested order for explicit IDs). */
  cases: TestCase[];
  /** Requested IDs whose work items could not be read. */
  missing: number[];
}

/** Lists the suite, then reads the selected work items. With `ids`, every ID must be in the suite. */
export async function fetchSuiteCases(client: AzureDevOpsClient, plan: number, suite: number, ids?: number[]): Promise<FetchResult> {
  const suiteCases = await client.listSuiteTestCases(plan, suite);
  const inSuite = new Set(suiteCases.map((c) => c.id));
  let selected: number[];
  if (ids) {
    const notFound = ids.filter((id) => !inSuite.has(id));
    if (notFound.length) throw new SelectionError(`Not in suite ${suite}: ${notFound.join(', ')}`);
    selected = ids;
  } else {
    selected = suiteCases.map((c) => c.id);
  }
  const { items, missing } = await client.getWorkItems(selected, FIELDS);
  const byId = new Map(items.map((w) => [w.id, w]));
  const cases = selected.filter((id) => byId.has(id)).map((id) => toTestCase(byId.get(id)!, client.workItemUrl(id)));
  return { suiteCases, suiteName: suiteCases.find((c) => c.suiteName)?.suiteName, cases, missing };
}
