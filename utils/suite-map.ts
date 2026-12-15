import fs from 'node:fs';
import path from 'node:path';

/** Folders for one suite, relative to the project root. */
export interface SuiteFolders {
  tests: string;
  pages: string;
}
export type SuiteMap = Record<string, SuiteFolders>;

const ROOT = path.resolve(__dirname, '..');

export function loadSuiteMap(file = path.join(ROOT, 'config', 'suite-map.json')): SuiteMap {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as SuiteMap;
}

/** Finds the suite whose state.json lists the case. Throws if no suite, or more than one, has it. */
export function findSuiteForCase(caseId: number | string, specsDir = path.join(ROOT, 'specs')): string {
  const id = String(caseId).replace(/^TC-/i, '');
  const found: string[] = [];
  if (fs.existsSync(specsDir)) {
    for (const entry of fs.readdirSync(specsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^\d+$/.test(entry.name)) continue;
      const stateFile = path.join(specsDir, entry.name, 'state.json');
      if (!fs.existsSync(stateFile)) continue;
      const state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { cases?: Record<string, unknown> };
      if (state.cases && Object.prototype.hasOwnProperty.call(state.cases, id)) found.push(entry.name);
    }
  }
  if (found.length === 0) {
    throw new Error(`TC-${id} is not in any specs/*/state.json. Run npm run sync for its suite first.`);
  }
  if (found.length > 1) {
    throw new Error(`TC-${id} is in more than one suite (${found.join(', ')}); cannot choose a folder.`);
  }
  return found[0];
}

/** The mapped test and page-object folders for a case. Never guesses: an unmapped suite is an error. */
export function foldersForCase(
  caseId: number | string,
  opts: { specsDir?: string; map?: SuiteMap } = {},
): SuiteFolders & { suite: string } {
  const suite = findSuiteForCase(caseId, opts.specsDir);
  const map = opts.map ?? loadSuiteMap();
  const folders = map[suite];
  if (!folders) {
    throw new Error(
      `Suite ${suite} (for TC-${String(caseId).replace(/^TC-/i, '')}) is not in config/suite-map.json. ` +
        `Add an entry such as "${suite}": { "tests": "tests/<folder>/", "pages": "pages/<folder>/" } before generating tests.`,
    );
  }
  return { suite, ...folders };
}
