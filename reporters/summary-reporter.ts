import fs from 'node:fs';
import path from 'node:path';
import type { FullConfig, FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { redactSecrets, SUMMARY_DIR, writeSummary, type LastRun, type RunResult } from '../utils/summary';

/**
 * Writes reports/summary/index.html (and last-run.json) at the end of an e2e run. Reads files only: no QA, no Azure.
 * A run that contains only unit tests does nothing, so `npm test` leaves the last e2e report alone.
 * Failure to write the report never changes the test outcome.
 */
export default class SummaryReporter implements Reporter {
  private readonly results: RunResult[] = [];
  private root = process.cwd();
  private started = Date.now();

  /** Not the console reporter: Playwright keeps its normal console output next to this one. */
  printsToStdio() {
    return false;
  }

  onBegin(config: FullConfig) {
    this.root = config.configFile ? path.dirname(config.configFile) : process.cwd();
    this.started = Date.now();
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const project = test.parent.project()?.name ?? '';
    const secrets = [process.env.ROS_USERNAME, process.env.ROS_PASSWORD, process.env.ACCESS_ID, process.env.Access_Id].filter((s): s is string => !!s);
    const raw = (result.error?.message ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0].trim();
    // With retries, the last attempt is the outcome.
    const next: RunResult = {
      title: test.title,
      project,
      status: result.status,
      durationMs: result.duration,
      ...(raw ? { error: redactSecrets(raw, secrets).slice(0, 300) } : {}),
    };
    const i = this.results.findIndex((r) => r.title === next.title && r.project === next.project);
    if (i >= 0) this.results[i] = next;
    else this.results.push(next);
  }

  onEnd(_result: FullResult) {
    try {
      if (!this.results.some((r) => r.project !== 'unit')) return;
      const run: LastRun = { finishedAt: new Date().toISOString(), durationMs: Date.now() - this.started, results: this.results.filter((r) => r.project !== 'unit') };
      fs.mkdirSync(path.join(this.root, SUMMARY_DIR), { recursive: true });
      fs.writeFileSync(path.join(this.root, SUMMARY_DIR, 'last-run.json'), JSON.stringify(run, null, 2));
      const out = writeSummary(this.root, run);
      console.log(`Summary report: ${path.relative(this.root, out)}`);
    } catch (e) {
      console.log(`Summary report not written: ${String((e as Error).message).split('\n')[0]}`);
    }
  }
}
