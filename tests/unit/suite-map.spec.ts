import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findSuiteForCase, foldersForCase, loadSuiteMap } from '../../utils/suite-map';

// Fabricated suites and case IDs in a temp folder; nothing here comes from Azure.
function makeSpecs(suites: Record<string, string[]>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-map-'));
  for (const [suite, ids] of Object.entries(suites)) {
    fs.mkdirSync(path.join(dir, suite));
    const cases = Object.fromEntries(ids.map((id) => [id, {}]));
    fs.writeFileSync(path.join(dir, suite, 'state.json'), JSON.stringify({ suite: Number(suite), cases }));
  }
  fs.mkdirSync(path.join(dir, 'notes')); // non-numeric folder is ignored
  return dir;
}
const map = { '1000': { tests: 'tests/a/', pages: 'pages/a/' } };

test('finds the suite from state.json and returns the mapped folders', () => {
  const specs = makeSpecs({ '1000': ['11', '12'], '2000': ['21'] });
  expect(findSuiteForCase(11, specs)).toBe('1000');
  expect(findSuiteForCase('TC-12', specs)).toBe('1000');
  expect(foldersForCase(11, { specsDir: specs, map })).toEqual({ suite: '1000', tests: 'tests/a/', pages: 'pages/a/' });
});

test('suite not in the map: throws an error telling to add it', () => {
  const specs = makeSpecs({ '2000': ['21'] });
  expect(() => foldersForCase(21, { specsDir: specs, map })).toThrow(/Suite 2000.*not in config\/suite-map\.json.*Add an entry/);
});

test('case in no suite: throws', () => {
  const specs = makeSpecs({ '1000': ['11'] });
  expect(() => findSuiteForCase(99, specs)).toThrow(/TC-99 is not in any specs/);
});

test('case in two suites: throws instead of choosing', () => {
  const specs = makeSpecs({ '1000': ['11'], '2000': ['11'] });
  expect(() => findSuiteForCase(11, specs)).toThrow(/more than one suite \(1000, 2000\)/);
});

test('real map has suite 154914 and the real case 154916 resolves to it', () => {
  expect(loadSuiteMap()['154914']).toEqual({ tests: 'tests/unified-plan/', pages: 'pages/unified-plan/' });
  expect(foldersForCase(154916).tests).toBe('tests/unified-plan/');
});
