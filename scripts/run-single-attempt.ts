/**
 * Runs tests tagged @single-attempt (e.g. LOCAL-02, one failed login per run) exactly once, no retries.
 * Usage: npm run e2e:single-attempt [-- extra playwright args]
 */
import { spawnSync } from 'node:child_process';

const result = spawnSync('npx', ['playwright', 'test', '--project=single-attempt', ...process.argv.slice(2)], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, RUN_SINGLE_ATTEMPT: '1' },
});
process.exit(result.status ?? 1);
