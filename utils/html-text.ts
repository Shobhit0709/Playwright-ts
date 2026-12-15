import { parseDocument } from 'htmlparser2';
import type { ChildNode, Element } from 'domhandler';

/** Elements that start and end on their own line when converted to text. */
const BLOCK = new Set([
  'p', 'div', 'li', 'ul', 'ol', 'tr', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'section',
]);

function isElement(node: ChildNode): node is Element {
  return node.type === 'tag' || node.type === 'script' || node.type === 'style';
}

/** Collapses runs of spaces/tabs, trims each line, and removes blank-line runs. */
function tidy(text: string): string {
  return text
    .replace(/ /g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== ''))
    .join('\n')
    .trim();
}

function walk(nodes: ChildNode[], out: string[]) {
  for (const node of nodes) {
    if (node.type === 'text') {
      out.push(node.data.replace(/\s+/g, ' '));
    } else if (isElement(node)) {
      const name = node.name.toLowerCase();
      if (name === 'script' || name === 'style') continue;
      if (name === 'br') {
        out.push('\n');
        continue;
      }
      const block = BLOCK.has(name);
      if (block) out.push('\n');
      if (name === 'li') out.push('- ');
      walk(node.children, out);
      if (name === 'td' || name === 'th') out.push(' ');
      if (block) out.push('\n');
    }
  }
}

/** Parses an HTML fragment (entities decoded by the HTML parser) into plain text with line breaks kept. */
export function htmlToText(html: string): string {
  const out: string[] = [];
  walk(parseDocument(html, { decodeEntities: true }).children, out);
  return tidy(out.join(''));
}

export interface LabelledSection {
  /** Label text without the trailing colon, or null for text before the first label. */
  label: string | null;
  text: string;
}

/**
 * Splits HTML whose sections start with a bold label ending in ":"
 * (e.g. `<b>Prerequisite:</b> ... <br><b>Test Data:</b> ...`).
 * Returns an empty array when no such label is present.
 */
export function splitByBoldLabels(html: string): LabelledSection[] {
  const sections: { label: string | null; parts: string[] }[] = [{ label: null, parts: [] }];
  let found = false;

  const visit = (nodes: ChildNode[]) => {
    for (const node of nodes) {
      if (node.type === 'text') {
        sections[sections.length - 1].parts.push(node.data.replace(/\s+/g, ' '));
      } else if (isElement(node)) {
        const name = node.name.toLowerCase();
        if (name === 'b' || name === 'strong') {
          // renderText returns already-decoded text; do not parse it as HTML again.
          const labelText = renderText(node.children).replace(/\s+/g, ' ').trim();
          if (labelText.endsWith(':')) {
            found = true;
            sections.push({ label: labelText.slice(0, -1).trim(), parts: [] });
            continue;
          }
        }
        if (name === 'br') {
          sections[sections.length - 1].parts.push('\n');
          continue;
        }
        const block = BLOCK.has(name);
        if (block) sections[sections.length - 1].parts.push('\n');
        if (name === 'li') sections[sections.length - 1].parts.push('- ');
        visit(node.children);
        if (block) sections[sections.length - 1].parts.push('\n');
      }
    }
  };

  visit(parseDocument(html, { decodeEntities: true }).children);
  if (!found) return [];
  return sections
    .map((s) => ({ label: s.label, text: tidy(s.parts.join('')) }))
    .filter((s) => s.label !== null || s.text !== '');
}

/** Text content of nodes, used only to read a label's text. */
function renderText(nodes: ChildNode[]): string {
  return nodes
    .map((n) => (n.type === 'text' ? n.data : isElement(n) ? renderText(n.children) : ''))
    .join('');
}
