import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, expect } from '@playwright/test';

/**
 * Runs scripts/hooks/readiness-guard.mjs with a sample PreToolUse payload on stdin.
 * Exit 2 = blocked, 0 = allowed. Everything not clearly allowed must be 2 (fail closed).
 * The payloads are fabricated samples; no real secrets are involved.
 */
const ROOT = path.resolve(__dirname, '..', '..');
const GUARD = path.join(ROOT, 'scripts', 'hooks', 'readiness-guard.mjs');
const isWin = process.platform === 'win32';

// The guard writes an audit log; point it at a throwaway file so tests never touch .claude/logs/.
const TEST_LOG = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rg-tests-')), 'guard.log');

function run(stdin: string | undefined) {
  const r = spawnSync(process.execPath, [GUARD], {
    input: stdin ?? '',
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env, READINESS_GUARD_LOG: TEST_LOG },
  });
  return { code: r.status, stderr: r.stderr };
}
const call = (tool_name: unknown, tool_input: unknown, extra: Record<string, unknown> = {}) =>
  run(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: ROOT, ...extra }));
const abs = (...p: string[]) => path.join(ROOT, ...p);

test.describe('allowed calls exit 0', () => {
  test('write specs/<suite>/readiness.json (absolute path)', () => {
    expect(call('Write', { file_path: abs('specs', '154914', 'readiness.json'), content: '[]' }).code).toBe(0);
  });
  test('write specs/<suite>/readiness.md (relative path, cwd = project)', () => {
    expect(call('Write', { file_path: 'specs/154914/readiness.md', content: '#' }).code).toBe(0);
  });
  test('read a spec, state.json and a sync report', () => {
    expect(call('Read', { file_path: abs('specs', '154914', 'TC-154916.md') }).code).toBe(0);
    expect(call('Read', { file_path: 'specs/154914/state.json' }).code).toBe(0);
  });
  test('glob and grep under specs/', () => {
    expect(call('Glob', { pattern: 'specs/154914/TC-*.md' }).code).toBe(0);
    expect(call('Glob', { pattern: 'TC-*.md', path: abs('specs', '154914') }).code).toBe(0);
    expect(call('Grep', { pattern: 'contentHash', path: 'specs/154914/state.json' }).code).toBe(0);
  });
  test('backslash path to the allowed file, and different case (Windows only)', () => {
    const bs = call('Write', { file_path: 'specs\\154914\\readiness.json', content: '[]' }).code;
    const cs = call('Write', { file_path: 'Specs/154914/READINESS.JSON', content: '[]' }).code;
    expect(bs).toBe(isWin ? 0 : 2);
    expect(cs).toBe(isWin ? 0 : 2);
  });
});

test.describe('SubagentHandback (the agent report handback) is allowed, and only that exact name', () => {
  test('allowed whatever the input shape, so the agent can always deliver its report', () => {
    expect(call('SubagentHandback', { report: 'done' }).code).toBe(0);
    expect(call('SubagentHandback', {}).code).toBe(0);
    expect(call('SubagentHandback', undefined).code).toBe(0);
    expect(call('SubagentHandback', 'a plain string').code).toBe(0);
  });

  test('similar names are still unknown tools and blocked', () => {
    for (const tool of ['SubagentHandback2', 'subagenthandback', 'SubagentHandback ', ' SubagentHandback', 'SubagentHandbacks', 'Subagent', 'mcp__x__SubagentHandback']) {
      expect(call(tool, { report: 'x' }).code, `tool "${tool}"`).toBe(2);
    }
  });

  test('a malformed payload is still blocked even for this tool name', () => {
    expect(run('{"tool_name":"SubagentHandback"').code).toBe(2);
    expect(call('SubagentHandback', {}, { hook_event_name: 'PostToolUse' }).code).toBe(2);
  });
});

test.describe('blocked calls exit 2', () => {
  const blockedWrites: [string, string][] = [
    ['a test file', abs('tests', 'auth', 'login.spec.ts')],
    ['a spec file', abs('specs', '154914', 'TC-154916.md')],
    ['state.json', abs('specs', '154914', 'state.json')],
    ['.env', abs('.env')],
    ['.env via relative path', '.env'],
    ['../ traversal out of specs', 'specs/154914/../../tests/a.spec.ts'],
    ['../ traversal out of the project', '../outside.json'],
    ['backslash traversal', 'specs\\154914\\..\\..\\tests\\a.spec.ts'],
    ['backslash path to a test', 'tests\\auth\\login.spec.ts'],
    ['non-numeric suite folder', 'specs/abc/readiness.json'],
    ['nested folder', 'specs/154914/history/readiness.json'],
    ['wrong extension', 'specs/154914/readiness.json2'],
    ['trailing dot (Windows alias of the same file)', 'specs/154914/readiness.json.'],
    ['alternate data stream', 'specs/154914/readiness.json:evil'],
    ['8.3 short name', 'specs/154914/READIN~1.JSO'],
    ['UNC path', '\\\\server\\share\\readiness.json'],
    ['absolute path outside the project', isWin ? 'C:\\Windows\\Temp\\readiness.json' : '/tmp/readiness.json'],
    ['.auth state', abs('.auth', 'user.json')],
    ['package.json', abs('package.json')],
    ['the guard itself', abs('scripts', 'hooks', 'readiness-guard.mjs')],
    ['the agent file', abs('.claude', 'agents', 'readiness-reviewer.md')],
  ];
  for (const [name, file_path] of blockedWrites) {
    test(`write to ${name}`, () => {
      expect(call('Write', { file_path, content: 'x' }).code).toBe(2);
    });
  }

  const blockedReads: [string, string][] = [
    ['.env', abs('.env')],
    ['.env (relative)', '.env'],
    ['.ENV (other case)', '.ENV'],
    ['.env.example', abs('.env.example')],
    ['.auth/user.json', abs('.auth', 'user.json')],
    ['.auth\\user.json (backslash)', '.auth\\user.json'],
    ['.AUTH/USER.JSON (other case)', '.AUTH/USER.JSON'],
    ['CLAUDE.md (outside specs)', abs('CLAUDE.md')],
    ['a source file', abs('utils', 'azure.ts')],
    ['traversal out of specs to .env', 'specs/../.env'],
    ['absolute path outside the project', isWin ? 'C:\\Windows\\win.ini' : '/etc/passwd'],
    ['.git config', abs('.git', 'config')],
  ];
  for (const [name, file_path] of blockedReads) {
    test(`read of ${name}`, () => {
      expect(call('Read', { file_path }).code).toBe(2);
    });
  }

  test('glob and grep outside specs/ or without a path', () => {
    expect(call('Glob', { pattern: '**/*' }).code).toBe(2);
    expect(call('Glob', { pattern: '.env*' }).code).toBe(2);
    expect(call('Glob', { pattern: '**/*.md', path: ROOT }).code).toBe(2);
    expect(call('Glob', { pattern: 'specs/../**/*' }).code).toBe(2);
    expect(call('Glob', { pattern: '*', path: abs('.auth') }).code).toBe(2);
    expect(call('Grep', { pattern: 'PAT' }).code).toBe(2);
    expect(call('Grep', { pattern: 'PAT', path: '.' }).code).toBe(2);
    expect(call('Grep', { pattern: 'PAT', path: abs('.env') }).code).toBe(2);
    expect(call('Grep', { pattern: 'x', path: 'specs/154914', glob: '../../.env' }).code).toBe(2);
  });

  test('unknown or other tool names', () => {
    for (const tool of ['Bash', 'Edit', 'NotebookEdit', 'WebFetch', 'Agent', 'mcp__server__tool', 'write', '', 'Write ']) {
      expect(call(tool, { file_path: abs('specs', '154914', 'readiness.json'), command: 'ls' }).code, `tool "${tool}"`).toBe(2);
    }
  });

  test('malformed input', () => {
    expect(run('').code).toBe(2);
    expect(run('not json').code).toBe(2);
    expect(run('{"tool_name":').code).toBe(2);
    expect(run('[]').code).toBe(2);
    expect(run('null').code).toBe(2);
    expect(run('"Write"').code).toBe(2);
    expect(run('{}').code).toBe(2);
    expect(call(undefined, { file_path: 'specs/154914/readiness.json' }).code).toBe(2);
    expect(call(42, {}).code).toBe(2);
    expect(call('Write', undefined).code).toBe(2);
    expect(call('Write', null).code).toBe(2);
    expect(call('Write', []).code).toBe(2);
    expect(call('Write', {}).code).toBe(2);
    expect(call('Write', { file_path: 42 }).code).toBe(2);
    expect(call('Write', { file_path: '' }).code).toBe(2);
    expect(call('Write', { file_path: ['specs/154914/readiness.json'] }).code).toBe(2);
    expect(call('Write', { file_path: 'specs/154914/readiness.json\u0000.txt' }).code).toBe(2);
    expect(call('Write', { file_path: 'specs/154914/readiness.json' }, { cwd: 42 }).code).toBe(2);
    expect(call('Write', { file_path: 'specs/154914/readiness.json' }, { hook_event_name: 'PostToolUse' }).code).toBe(2);
  });

  test('a relative path resolved against a cwd outside the project is blocked', () => {
    const outside = isWin ? 'C:\\Windows\\Temp' : '/tmp';
    expect(call('Write', { file_path: 'specs/154914/readiness.json' }, { cwd: outside }).code).toBe(2);
  });

  test('blocked calls explain why on stderr and never echo content', () => {
    const r = call('Write', { file_path: abs('.env'), content: 'SECRET-VALUE-123' });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('readiness-guard: blocked');
    expect(r.stderr).not.toContain('SECRET-VALUE-123');
  });
});
