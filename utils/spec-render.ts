import type { TestCase } from './testcase';

/** Escapes text for a markdown table cell. */
export function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>') || ' ';
}

/** Renders one test case as a readable markdown spec. */
export function renderSpec(tc: TestCase, meta: { plan: number; suite: number; suiteName?: string }): string {
  const lines: string[] = [];
  const notSpecified = '_Not specified in Azure._';

  lines.push(`# TC-${tc.id}: ${tc.title}`, '');
  lines.push('| Field | Value |', '|---|---|');
  lines.push(`| ID | ${tc.id} |`);
  lines.push(`| Title | ${cell(tc.title)} |`);
  lines.push(`| Priority | ${cell(tc.priority)} |`);
  lines.push(`| State | ${cell(tc.state)} |`);
  lines.push(`| Rev | ${tc.rev} |`);
  lines.push(`| Changed | ${cell(tc.changedDate)} |`);
  lines.push(`| Suite | ${meta.suite}${meta.suiteName ? ` (${cell(meta.suiteName)})` : ''}, plan ${meta.plan} |`);
  lines.push(`| Area | ${cell(tc.areaPath)} |`);
  lines.push(`| Tags | ${cell(tc.tags)} |`);
  lines.push(`| Automation status | ${cell(tc.automationStatus)} |`);
  lines.push(`| Azure | [${tc.id}](${tc.url}) |`, '');

  for (const w of tc.warnings) lines.push(`> **WARNING:** ${w}`, '');

  lines.push('## Prerequisites', '', tc.sections.prerequisites || notSpecified, '');
  lines.push('## Test Data', '', tc.sections.testData || notSpecified, '');
  for (const o of tc.sections.other) lines.push(`## ${o.label}`, '', o.text || notSpecified, '');
  if (tc.sections.description) lines.push('## Description', '', tc.sections.description, '');

  lines.push('## Steps', '');
  if (tc.steps.length === 0) {
    lines.push('_No steps._', '');
  } else {
    lines.push('| # | Action | Expected result |', '|---|---|---|');
    tc.steps.forEach((s, i) => lines.push(`| ${i + 1} | ${cell(s.action)} | ${cell(s.expected)} |`));
    lines.push('');
  }
  return lines.join('\n');
}
