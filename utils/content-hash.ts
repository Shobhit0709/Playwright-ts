import { createHash } from 'node:crypto';

/**
 * The content of a test case that decides whether it CHANGED.
 * Deliberately excludes state, assignee, tags, area, automation status, rev and dates.
 */
export interface HashedContent {
  title: string;
  priority: string;
  prerequisites: string;
  testData: string;
  /** Description sections with labels other than Prerequisite / Test Data. */
  otherSections: { label: string; text: string }[];
  /** Unlabelled description text (or the whole description when it has no labels). */
  description: string;
  steps: { action: string; expected: string }[];
}

/** Bump when normalisation or the hashed fields change, so old state files are recognised. */
export const HASH_VERSION = 1;

/** NFC, \n line endings, non-breaking spaces as spaces, runs of spaces collapsed, lines trimmed, blank runs squeezed. */
export function normalise(text: string | undefined | null): string {
  return (text ?? '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ContentSource {
  title: string;
  priority: string;
  sections: { prerequisites?: string; testData?: string; other: { label: string; text: string }[]; description?: string };
  steps: { action: string; expected: string }[];
}

/** Builds the normalised hashed content from a fetched test case. */
export function contentOf(tc: ContentSource): HashedContent {
  return {
    title: normalise(tc.title),
    priority: normalise(tc.priority),
    prerequisites: normalise(tc.sections.prerequisites),
    testData: normalise(tc.sections.testData),
    otherSections: tc.sections.other.map((o) => ({ label: normalise(o.label), text: normalise(o.text) })),
    description: normalise(tc.sections.description),
    steps: tc.steps.map((s) => ({ action: normalise(s.action), expected: normalise(s.expected) })),
  };
}

/** sha256 (hex) of the content in a fixed key order. Input is normalised again, so callers may pass raw text. */
export function hashContent(c: HashedContent): string {
  const canonical = [
    HASH_VERSION,
    normalise(c.title),
    normalise(c.priority),
    normalise(c.prerequisites),
    normalise(c.testData),
    c.otherSections.map((o) => [normalise(o.label), normalise(o.text)]),
    normalise(c.description),
    c.steps.map((s) => [normalise(s.action), normalise(s.expected)]),
  ];
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

export const hash8 = (hash: string) => hash.slice(0, 8);
