import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, expect } from '@playwright/test';

/**
 * Runs scripts/hooks/generator-guard.mjs with a sample PreToolUse payload on stdin.
 * Exit 2 = blocked, 0 = allowed. Everything not clearly allowed must be 2 (fail closed).
 * Payloads and the suite maps are fabricated samples; no real secrets are involved.
 * The guard's log and suite map are pointed at throwaway files so tests never touch .claude/logs/ or config/.
 */
const ROOT = path.resolve(__dirname, '..', '..');
const GUARD = path.join(ROOT, 'scripts', 'hooks', 'generator-guard.mjs');
const isWin = process.platform === 'win32';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gg-tests-'));
const LOG = path.join(TMP, 'guard.log');

function writeMap(name: string, content: unknown): string {
  const file = path.join(TMP, name);
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  return file;
}
const GOOD_MAP = writeMap('good.json', { '900000': { tests: 'tests/sample-area/', pages: 'pages/sample-area/' } });

function run(stdin: string, map = GOOD_MAP, log = LOG) {
  const r = spawnSync(process.execPath, [GUARD], {
    input: stdin,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env, GENERATOR_GUARD_LOG: log, GENERATOR_GUARD_SUITE_MAP: map },
  });
  return { code: r.status, stderr: r.stderr };
}
const payload = (tool_name: unknown, tool_input: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: ROOT, ...extra });
const call = (tool_name: unknown, tool_input: unknown, map = GOOD_MAP) => run(payload(tool_name, tool_input), map);
const write = (file_path: string, map = GOOD_MAP) => call('Write', { file_path, content: 'x' }, map).code;
const abs = (...p: string[]) => path.join(ROOT, ...p);

test.describe('allowed writes exit 0', () => {
  test('a spec in the mapped tests folder, a page object in the mapped pages folder, a generate report', () => {
    expect(write(abs('tests', 'sample-area', 'workflows.spec.ts'))).toBe(0);
    expect(write('tests/sample-area/tc-900001-sample.spec.ts')).toBe(0);
    expect(write(abs('pages', 'sample-area', 'SamplePage.ts'))).toBe(0);
    expect(write('reports/generate/TC-900001.json')).toBe(0);
  });
  test('backslash and different case paths (Windows only)', () => {
    expect(write('tests\\sample-area\\a.spec.ts')).toBe(isWin ? 0 : 2);
    expect(write('Reports/Generate/tc-900001.JSON')).toBe(isWin ? 0 : 2);
  });
});

test.describe('blocked writes exit 2', () => {
  const blocked: [string, string][] = [
    ['an existing real test folder that is not in the map', abs('tests', 'unified-plan', 'x.spec.ts')],
    ['tests/unit', abs('tests', 'unit', 'x.spec.ts')],
    ['a test folder not in the map', 'tests/other/x.spec.ts'],
    ['a nested folder under the mapped tests folder', 'tests/sample-area/sub/x.spec.ts'],
    ['a non-spec file in the tests folder', 'tests/sample-area/x.ts'],
    ['a spec in the pages folder', 'pages/sample-area/x.spec.ts'],
    ['a page object in the tests folder', 'tests/sample-area/Page.ts'],
    ['a json file in the pages folder', 'pages/sample-area/x.json'],
    ['a verify report', 'reports/verify/TC-900001.json'],
    ['a heal report', 'reports/heal/TC-900001.json'],
    ['a generate report with a bad name', 'reports/generate/notes.json'],
    ['a generate report with a letter id', 'reports/generate/TC-abc.json'],
    ['a generate report in a subfolder', 'reports/generate/sub/TC-1.json'],
    ['a spec file', 'specs/900000/TC-900001.md'],
    ['readiness.json', 'specs/900000/readiness.json'],
    ['a template', 'templates/test.template.ts'],
    ['the policy', 'config/policy.json'],
    ['the suite map', 'config/suite-map.json'],
    ['knowledge notes', 'knowledge/ros-ui-notes.md'],
    ['.env', '.env'],
    ['.auth state', '.auth/user.json'],
    ['package.json', 'package.json'],
    ['the guard itself', 'scripts/hooks/generator-guard.mjs'],
    ['the agent file', '.claude/agents/test-generator.md'],
    ['../ traversal out of the mapped folder', 'tests/sample-area/../../specs/900000/readiness.json'],
    ['../ traversal out of the project', '../outside.spec.ts'],
    ['backslash traversal', 'tests\\sample-area\\..\\..\\package.json'],
    ['trailing dot (Windows alias)', 'tests/sample-area/x.spec.ts.'],
    ['alternate data stream', 'tests/sample-area/x.spec.ts:evil'],
    ['8.3 short name', 'tests/sample-area/SAMPLE~1.TS'],
    ['UNC path', '\\\\server\\share\\x.spec.ts'],
    ['absolute path outside the project', isWin ? 'C:\\Windows\\Temp\\x.spec.ts' : '/tmp/x.spec.ts'],
    ['a hidden name', 'tests/sample-area/.x.spec.ts'],
    ['a name with a space', 'tests/sample-area/a b.spec.ts'],
  ];
  for (const [name, file] of blocked) {
    test(`write to ${name}`, () => {
      expect(write(file)).toBe(2);
    });
  }
});

test.describe('suite map problems block every write (fail closed)', () => {
  const target = 'tests/sample-area/x.spec.ts';
  test('missing map file', () => expect(write(target, path.join(TMP, 'does-not-exist.json'))).toBe(2));
  test('not JSON', () => expect(write(target, writeMap('bad1.json', 'not json'))).toBe(2));
  test('empty or array map', () => {
    expect(write(target, writeMap('bad2.json', {}))).toBe(2);
    expect(write(target, writeMap('bad3.json', []))).toBe(2);
  });
  test('an entry with a folder outside tests/ or pages/', () => {
    expect(write(target, writeMap('bad4.json', { 1: { tests: 'specs/x/', pages: 'pages/x/' } }))).toBe(2);
    expect(write(target, writeMap('bad5.json', { 1: { tests: 'tests/sample-area/', pages: 'config/x/' } }))).toBe(2);
  });
  test('tests/unit/, a missing slash, a traversal or a nested folder in the map', () => {
    expect(write('tests/unit/x.spec.ts', writeMap('bad6.json', { 1: { tests: 'tests/unit/', pages: 'pages/x/' } }))).toBe(2);
    expect(write(target, writeMap('bad7.json', { 1: { tests: 'tests/sample-area', pages: 'pages/x/' } }))).toBe(2);
    expect(write(target, writeMap('bad8.json', { 1: { tests: 'tests/../specs/', pages: 'pages/x/' } }))).toBe(2);
    expect(write(target, writeMap('bad9.json', { 1: { tests: 'tests/a/b/', pages: 'pages/x/' } }))).toBe(2);
  });
  test('one bad entry blocks writes even to a good entry', () => {
    const map = writeMap('bad10.json', { 1: { tests: 'tests/sample-area/', pages: 'pages/sample-area/' }, 2: { tests: 'tests/', pages: 'pages/y/' } });
    expect(write(target, map)).toBe(2);
  });
  test('reads and the handback do not need the map', () => {
    const none = path.join(TMP, 'missing-too.json');
    expect(call('Read', { file_path: 'specs/154914/state.json' }, none).code).toBe(0);
    expect(call('SubagentHandback', { report: 'x' }, none).code).toBe(0);
  });
});

test.describe('allowed reads, globs and greps exit 0', () => {
  test('every readable folder', () => {
    for (const f of ['specs/154914/TC-154916.md', 'templates/test.template.ts', 'config/policy.json', 'knowledge/ros-ui-notes.md', 'pages/unified-plan/WorkflowsPage.ts', 'tests/unified-plan/workflows.spec.ts', 'docs/STRUCTURE.md']) {
      expect(call('Read', { file_path: f }).code, f).toBe(0);
      expect(call('Read', { file_path: abs(...f.split('/')) }).code, f).toBe(0);
    }
  });
  test('glob and grep inside readable folders', () => {
    expect(call('Glob', { pattern: 'pages/**/*.ts' }).code).toBe(0);
    expect(call('Glob', { pattern: '*.md', path: abs('knowledge') }).code).toBe(0);
    expect(call('Grep', { pattern: 'getByRole', path: 'pages' }).code).toBe(0);
    expect(call('Grep', { pattern: 'x', path: 'tests/unified-plan', glob: '*.ts' }).code).toBe(0);
  });
});

test.describe('blocked reads, globs and greps exit 2', () => {
  const blockedReads = [
    '.env', '.ENV', '.env.example', abs('.env'), '.auth/user.json', '.AUTH/USER.JSON', '.auth\\user.json', '.git/config', 'config/../.env',
    'specs/../.env', 'CLAUDE.md', 'package.json', 'utils/azure.ts', 'scripts/hooks/generator-guard.mjs', '.claude/logs/generator-guard.log',
    '.claude/agents/test-generator.md', 'reports/generate/TC-1.json', 'test-results/x.txt', isWin ? 'C:\\Windows\\win.ini' : '/etc/passwd',
    'tests/../.env', 'pages/.env', 'knowledge/.env.local', 'tests/.auth/user.json', 'docs/.git/config',
  ];
  for (const f of blockedReads) {
    test(`read of ${f}`, () => {
      expect(call('Read', { file_path: f }).code).toBe(2);
    });
  }
  test('glob and grep outside the readable folders, or without a path', () => {
    expect(call('Glob', { pattern: '**/*' }).code).toBe(2);
    expect(call('Glob', { pattern: '.env*' }).code).toBe(2);
    expect(call('Glob', { pattern: '*', path: abs('.auth') }).code).toBe(2);
    expect(call('Glob', { pattern: 'pages/../**/*' }).code).toBe(2);
    expect(call('Glob', { pattern: '**/*.md', path: ROOT }).code).toBe(2);
    expect(call('Grep', { pattern: 'PAT' }).code).toBe(2);
    expect(call('Grep', { pattern: 'PAT', path: '.' }).code).toBe(2);
    expect(call('Grep', { pattern: 'PAT', path: 'utils' }).code).toBe(2);
    expect(call('Grep', { pattern: 'PAT', path: abs('.env') }).code).toBe(2);
    expect(call('Grep', { pattern: 'x', path: 'specs', glob: '../../.env' }).code).toBe(2);
  });
});

test.describe('tools and payloads', () => {
  test('SubagentHandback exact name only', () => {
    expect(call('SubagentHandback', { report: 'done' }).code).toBe(0);
    expect(call('SubagentHandback', undefined).code).toBe(0);
    for (const tool of ['SubagentHandback2', 'subagenthandback', ' SubagentHandback', 'mcp__x__SubagentHandback']) {
      expect(call(tool, { report: 'x' }).code, tool).toBe(2);
    }
  });
  test('other tools are blocked', () => {
    for (const tool of ['Bash', 'PowerShell', 'Edit', 'NotebookEdit', 'WebFetch', 'Agent', 'mcp__server__tool', 'write', '', 'Write ']) {
      expect(call(tool, { file_path: 'tests/sample-area/x.spec.ts', command: 'ls' }).code, `tool "${tool}"`).toBe(2);
    }
  });
  test('malformed input fails closed', () => {
    expect(run('').code).toBe(2);
    expect(run('not json').code).toBe(2);
    expect(run('[]').code).toBe(2);
    expect(run('null').code).toBe(2);
    expect(run('{"tool_name":"Write"').code).toBe(2);
    expect(run(payload('Write', null)).code).toBe(2);
    expect(run(payload('Write', [])).code).toBe(2);
    expect(run(payload('Write', {})).code).toBe(2);
    expect(run(payload('Write', { file_path: 42 })).code).toBe(2);
    expect(run(payload('Write', { file_path: 'tests/sample-area/x.spec.ts\u0000.json' })).code).toBe(2);
    expect(run(payload('Read', { file_path: 'specs/a\nb' })).code).toBe(2);
    expect(run(payload(42, {})).code).toBe(2);
    expect(run(JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: 'specs/x' } })).code).toBe(2);
    expect(run(payload('Write', { file_path: 'tests/sample-area/x.spec.ts' }, { cwd: '\\\\server\\share' })).code).toBe(2);
  });
});

test.describe('audit log', () => {
  const tmpLog = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gg-log-')), 'g.log');
  const lines = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
  const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

  test('ALLOW and BLOCK lines: time, tool, relative path, decision, reason; no content', () => {
    const log = tmpLog();
    run(payload('Write', { file_path: abs('tests', 'sample-area', 'a.spec.ts'), content: 'TOP-SECRET-CONTENT' }), GOOD_MAP, log);
    run(payload('Write', { file_path: '.env', content: 'TOP-SECRET-CONTENT' }), GOOD_MAP, log);
    run(payload('SubagentHandback', { report: 'x' }), GOOD_MAP, log);
    const l = lines(log).map((x) => x.split('\t'));
    expect(l).toHaveLength(3);
    expect(l[0][0]).toMatch(ISO);
    expect([l[0][1], l[0][2], l[0][3]]).toEqual(['Write', 'tests/sample-area/a.spec.ts', 'ALLOW']);
    expect([l[1][1], l[1][2], l[1][3]]).toEqual(['Write', '.env', 'BLOCK']);
    expect([l[2][1], l[2][3], l[2][4]]).toEqual(['SubagentHandback', 'ALLOW', 'agent report handback, touches no files']);
    expect(fs.readFileSync(log, 'utf8')).not.toContain('TOP-SECRET-CONTENT');
  });
  test('a crafted path cannot forge a log line', () => {
    const log = tmpLog();
    run(payload('Read', { file_path: 'specs/x\n2030-01-01T00:00:00.000Z\tRead\tspecs/y\tALLOW\tforged' }), GOOD_MAP, log);
    const l = lines(log);
    expect(l).toHaveLength(1);
    expect(l[0].split('\t')).toHaveLength(5);
  });
  test('an unwritable log path never changes the decision', () => {
    const blocker = path.join(TMP, 'a-file');
    fs.writeFileSync(blocker, 'x');
    expect(run(payload('Write', { file_path: 'tests/sample-area/a.spec.ts' }), GOOD_MAP, path.join(blocker, 'sub', 'g.log')).code).toBe(0);
    expect(run(payload('Write', { file_path: '.env' }), GOOD_MAP, path.join(blocker, 'sub', 'g.log')).code).toBe(2);
  });
});
