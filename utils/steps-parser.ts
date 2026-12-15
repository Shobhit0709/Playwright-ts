import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { htmlToText } from './html-text';

/**
 * Parses the Azure DevOps Microsoft.VSTS.TCM.Steps field.
 *
 * The field is XML whose <parameterizedString> elements hold HTML-escaped HTML:
 *   1. The XML parser decodes the XML layer (&lt;div&gt; -> <div>, &amp;gt; -> &gt;).
 *   2. The HTML parser then decodes tags and HTML entities (&gt; -> >).
 * Unknown shapes and shared step references produce warnings; parsing continues.
 */

export interface ParsedStep {
  action: string;
  expected: string;
  /** Set when the row stands for a shared step reference (<compref ref="...">). */
  sharedStepRef?: number;
}

export interface ParseResult {
  steps: ParsedStep[];
  warnings: string[];
}

/** A node in fast-xml-parser's preserveOrder output: { tagName: children[], ':@'?: attributes }. */
type OrderedNode = Record<string, unknown> & { ':@'?: Record<string, string> };

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  processEntities: true,
  htmlEntities: false,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
});

function tagOf(node: OrderedNode): string {
  return Object.keys(node).find((k) => k !== ':@') ?? '';
}

function childrenOf(node: OrderedNode): OrderedNode[] {
  const value = node[tagOf(node)];
  return Array.isArray(value) ? (value as OrderedNode[]) : [];
}

/** Text of a <parameterizedString>: its decoded XML text, which is itself HTML. */
function stringContent(node: OrderedNode, warnings: string[], where: string): string {
  let html = '';
  for (const child of childrenOf(node)) {
    const tag = tagOf(child);
    if (tag === '#text') html += String(child['#text']);
    else warnings.push(`${where}: unexpected <${tag}> inside <parameterizedString>`);
  }
  return htmlToText(html);
}

function walk(nodes: OrderedNode[], result: ParseResult) {
  for (const node of nodes) {
    const tag = tagOf(node);
    const attrs = node[':@'] ?? {};

    if (tag === '#text') {
      if (String(node['#text']).trim() !== '') result.warnings.push('Unexpected text directly inside <steps>');
      continue;
    }

    if (tag === 'step') {
      const where = `Step id=${attrs.id ?? '?'}`;
      const strings = childrenOf(node).filter((c) => tagOf(c) === 'parameterizedString');
      for (const other of childrenOf(node)) {
        const t = tagOf(other);
        if (t !== 'parameterizedString' && t !== 'description' && !(t === '#text' && String(other['#text']).trim() === '')) {
          result.warnings.push(`${where}: unknown element <${t}>`);
        }
      }
      if (strings.length !== 2) {
        result.warnings.push(`${where}: has ${strings.length} <parameterizedString> elements (expected 2)`);
      }
      result.steps.push({
        action: strings[0] ? stringContent(strings[0], result.warnings, where) : '',
        expected: strings[1] ? stringContent(strings[1], result.warnings, where) : '',
      });
      continue;
    }

    if (tag === 'compref') {
      const ref = Number(attrs.ref);
      result.warnings.push(
        `Shared step reference (compref id=${attrs.id ?? '?'}, ref=${attrs.ref ?? '?'}): its steps are not expanded`,
      );
      result.steps.push({
        action: `Shared steps #${attrs.ref ?? '?'} (not expanded)`,
        expected: '',
        sharedStepRef: Number.isFinite(ref) ? ref : undefined,
      });
      walk(childrenOf(node), result); // steps that follow inside the compref, if any
      continue;
    }

    result.warnings.push(`Unknown element <${tag}> in Steps`);
  }
}

export function parseSteps(xml: string | null | undefined): ParseResult {
  const result: ParseResult = { steps: [], warnings: [] };
  if (!xml || xml.trim() === '') {
    result.warnings.push('Steps field is empty');
    return result;
  }

  const valid = XMLValidator.validate(xml);
  if (valid !== true) {
    result.warnings.push(`Steps XML could not be parsed: ${valid.err.msg} (line ${valid.err.line})`);
    return result;
  }

  const doc = parser.parse(xml) as OrderedNode[];
  const roots = doc.filter((n) => tagOf(n) !== '?xml' && !(tagOf(n) === '#text' && String(n['#text']).trim() === ''));
  if (roots.length !== 1 || tagOf(roots[0]) !== 'steps') {
    result.warnings.push(`Steps XML has an unknown shape: root is <${roots.map(tagOf).join(', ') || 'nothing'}>`);
    return result;
  }

  walk(childrenOf(roots[0]), result);
  if (result.steps.length === 0) result.warnings.push('Steps XML contains no steps');
  return result;
}
