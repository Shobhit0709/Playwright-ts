import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, expect } from '@playwright/test';

/**
 * Tests the audit log of scripts/hooks/readiness-guard.mjs. Payloads are fabricated samples.
 * Every test points READINESS_GUARD_LOG at its own temp file, never at .claude/logs/.
 */
const ROOT = path.resolve(__dirname, '..', '..');
const GUARD = path.join(ROOT, 'scripts', 'hooks', 'readiness-guard.mjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rg-log-'));

function run(stdin: string, logFile: string) {
  return spawnSync(process.execPath, [GUARD], { input: stdin, encoding: 'utf8', timeout: 15000, env: { ...process.env, READINESS_GUARD_LOG: logFile } });
}
const payload = (tool_name: unknown, tool_input: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: ROOT, ...extra });
const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
const fields = (line: string) => line.split('\t');
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

test('an ALLOW decision logs time, tool, relative path, ALLOW and a reason', () => {
  const log = path.join(tmp(), 'g.log');
  const r = run(payload('Write', { file_path: path.join(ROOT, 'specs', '154914', 'readiness.json'), content: '[]' }), log);
  expect(r.status).toBe(0);
  const l = lines(log);
  expect(l).toHaveLength(1);
  const [time, tool, p, decision, reason] = fields(l[0]);
  expect(time).toMatch(ISO);
  expect([tool, p, decision, reason]).toEqual(['Write', 'specs/154914/readiness.json', 'ALLOW', 'ok']);
});

test('a BLOCK decision logs the relative path and the reason, never the content', () => {
  const log = path.join(tmp(), 'g.log');
  const r = run(payload('Write', { file_path: '.env', content: 'SECRET-VALUE-123' }), log);
  expect(r.status).toBe(2);
  const text = fs.readFileSync(log, 'utf8');
  expect(text).not.toContain('SECRET-VALUE-123');
  const [, tool, p, decision, reason] = fields(lines(log)[0]);
  expect([tool, p, decision]).toEqual(['Write', '.env', 'BLOCK']);
  expect(reason).toContain('writes are limited');
});

test('malformed input is logged too (no tool, no path)', () => {
  const log = path.join(tmp(), 'g.log');
  expect(run('not json', log).status).toBe(2);
  expect(run('', log).status).toBe(2);
  expect(run(JSON.stringify({ hook_event_name: 'PreToolUse' }), log).status).toBe(2);
  const l = lines(log).map(fields);
  expect(l).toHaveLength(3);
  expect(l.map((f) => [f[1], f[2], f[3]])).toEqual([['-', '-', 'BLOCK'], ['-', '-', 'BLOCK'], ['-', '-', 'BLOCK']]);
  expect(l[0][4]).toBe('input is not valid JSON');
  expect(l[2][4]).toBe('tool_name missing');
});

test('an unknown tool is logged with its name', () => {
  const log = path.join(tmp(), 'g.log');
  expect(run(payload('Bash', { command: 'ls' }), log).status).toBe(2);
  const f = fields(lines(log)[0]);
  expect([f[1], f[2], f[3]]).toEqual(['Bash', '-', 'BLOCK']);
  expect(f[4]).toContain('not allowed');
});

test('the report handback is logged as ALLOW with its reason and no payload', () => {
  const log = path.join(tmp(), 'g.log');
  expect(run(payload('SubagentHandback', { report: 'REPORT-TEXT-XYZ' }), log).status).toBe(0);
  expect(run(payload('SubagentHandback2', { report: 'x' }), log).status).toBe(2);
  const l = lines(log).map(fields);
  expect(l.map((f) => [f[1], f[2], f[3], f[4]])).toEqual([
    ['SubagentHandback', '-', 'ALLOW', 'agent report handback, touches no files'],
    ['SubagentHandback2', '-', 'BLOCK', 'tool SubagentHandback2 is not allowed'],
  ]);
  expect(fs.readFileSync(log, 'utf8')).not.toContain('REPORT-TEXT-XYZ');
});

test('one line per invocation, in order, appended', () => {
  const log = path.join(tmp(), 'g.log');
  run(payload('Read', { file_path: 'specs/154914/TC-154916.md' }), log);
  run(payload('Read', { file_path: '.env.example' }), log);
  run(payload('Glob', { pattern: 'specs/154914/TC-15491*.md' }), log);
  run(payload('Glob', { pattern: '*', path: '.auth' }), log);
  const l = lines(log).map(fields);
  expect(l.map((f) => [f[1], f[2], f[3]])).toEqual([
    ['Read', 'specs/154914/tc-154916.md'.replace('tc-', process.platform === 'win32' ? 'tc-' : 'TC-'), 'ALLOW'],
    ['Read', '.env.example', 'BLOCK'],
    ['Glob', 'specs/154914', 'ALLOW'],
    ['Glob', '.auth', 'BLOCK'],
  ]);
});

test('a path outside the project is logged as <outside-project>, not as an absolute path', () => {
  const log = path.join(tmp(), 'g.log');
  const outside = process.platform === 'win32' ? 'C:\\Windows\\Temp\\secret-name.json' : '/tmp/secret-name.json';
  expect(run(payload('Write', { file_path: outside, content: 'x' }), log).status).toBe(2);
  const text = fs.readFileSync(log, 'utf8');
  expect(fields(lines(log)[0])[2]).toBe('<outside-project>');
  expect(text).not.toContain('secret-name');
});

test('control characters cannot forge extra log lines', () => {
  const log = path.join(tmp(), 'g.log');
  expect(run(payload('Write', { file_path: 'specs/154914/readiness.json\n2026-01-01T00:00:00.000Z\tWrite\tx\tALLOW\tok' }), log).status).toBe(2);
  expect(run(payload('Write\nFORGED\tALLOW', {}), log).status).toBe(2);
  const l = lines(log).map(fields);
  expect(l).toHaveLength(2);
  expect(l[0][2]).toBe('<invalid-path>');
  expect(l[0][3]).toBe('BLOCK');
  expect(l[1][1]).toBe('Write?FORGED?ALLOW');
  expect(l[1][3]).toBe('BLOCK');
});

test('the log directory is created when missing', () => {
  const log = path.join(tmp(), 'a', 'b', 'g.log');
  expect(run(payload('Read', { file_path: 'specs/154914/state.json' }), log).status).toBe(0);
  expect(lines(log)).toHaveLength(1);
});

test.describe('a logging failure never changes the decision or crashes the guard', () => {
  const brokenLogs = (): [string, string][] => {
    const dir = tmp();
    const aFile = path.join(dir, 'not-a-dir');
    fs.writeFileSync(aFile, 'x');
    return [
      ['log path is an existing directory', dir],
      ['log parent is a file', path.join(aFile, 'sub', 'g.log')],
    ];
  };

  for (const mode of [0, 1]) {
    test(`ALLOW stays ALLOW and BLOCK stays BLOCK (${mode === 0 ? 'log path is a directory' : 'log parent is a file'})`, () => {
      const [, log] = brokenLogs()[mode];
      const allowed = run(payload('Read', { file_path: 'specs/154914/TC-154916.md' }), log);
      expect(allowed.status).toBe(0);
      expect(allowed.stderr).toBe('');
      const blocked = run(payload('Write', { file_path: 'tests/a.spec.ts', content: 'x' }), log);
      expect(blocked.status).toBe(2);
      expect(blocked.stderr).toContain('readiness-guard: blocked');
      const malformed = run('not json', log);
      expect(malformed.status).toBe(2);
      for (const r of [allowed, blocked, malformed]) expect(r.stderr).not.toMatch(/\bat .*\.mjs|Error:|TypeError|ENOTDIR|EISDIR/);
    });
  }
});

test('defaults: the log lives in .claude/logs and that folder is git-ignored', () => {
  expect(fs.readFileSync(GUARD, 'utf8')).toContain(`path.join(ROOT, '.claude', 'logs', 'readiness-guard.log')`);
  expect(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')).toMatch(/^\.claude\/logs\/\s*$/m);
});
