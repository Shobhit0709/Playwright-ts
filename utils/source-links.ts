import fs from 'node:fs';
import path from 'node:path';

/**
 * Tests cite the Azure case they were generated from with a comment:
 *   // source: TC-154916 rev 7 hash 1a2b3c4d
 */
export interface SourceLink {
  file: string;
  line: number;
  id: number;
  rev: number;
  hash8: string;
}

const SOURCE_RE = /\/\/\s*source:\s*TC-(\d+)\s+rev\s+(\d+)\s+hash\s+([0-9a-f]{8})\b/gi;

export function parseSourceLinks(file: string, text: string): SourceLink[] {
  const links: SourceLink[] = [];
  text.split(/\r?\n/).forEach((lineText, idx) => {
    for (const m of lineText.matchAll(SOURCE_RE)) {
      links.push({ file, line: idx + 1, id: Number(m[1]), rev: Number(m[2]), hash8: m[3].toLowerCase() });
    }
  });
  return links;
}

/** Scans .ts files under `dir` (recursively) for source comments. Paths are relative to `root`. */
export function scanSourceLinks(dir: string, root: string): SourceLink[] {
  const out: SourceLink[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Unit tests and fixtures are not generated from Azure cases (and contain fabricated source comments).
      if (entry.name === 'node_modules' || entry.name === 'fixtures' || entry.name === 'unit') continue;
      out.push(...scanSourceLinks(full, root));
    } else if (entry.name.endsWith('.ts')) {
      const rel = path.relative(root, full).split(path.sep).join('/');
      out.push(...parseSourceLinks(rel, fs.readFileSync(full, 'utf8')));
    }
  }
  return out;
}

export interface StaleCaseInfo {
  contentHash: string;
  rev: number;
  removedAt: string | null;
}

export interface StaleResult {
  stale: (SourceLink & { currentRev: number; currentHash8: string })[];
  removed: (SourceLink & { removedAt: string })[];
  unknown: SourceLink[];
  ok: SourceLink[];
}

/** Classifies source links against the current state. Pure; edits nothing. */
export function classifyLinks(links: SourceLink[], cases: Map<number, StaleCaseInfo>): StaleResult {
  const result: StaleResult = { stale: [], removed: [], unknown: [], ok: [] };
  for (const link of links) {
    const c = cases.get(link.id);
    if (!c) result.unknown.push(link);
    else if (c.removedAt) result.removed.push({ ...link, removedAt: c.removedAt });
    else if (c.contentHash.slice(0, 8) !== link.hash8) result.stale.push({ ...link, currentRev: c.rev, currentHash8: c.contentHash.slice(0, 8) });
    else result.ok.push(link);
  }
  return result;
}

/** Groups link files by case ID (for the sync report). */
export function testsByCase(links: SourceLink[]): Map<number, string[]> {
  const map = new Map<number, string[]>();
  for (const l of links) {
    const list = map.get(l.id) ?? [];
    const ref = `${l.file}:${l.line}`;
    if (!list.includes(ref)) list.push(ref);
    map.set(l.id, list);
  }
  return map;
}
