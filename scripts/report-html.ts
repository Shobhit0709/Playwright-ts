/**
 * Rebuilds reports/summary/index.html from the repository files and the stored last e2e run. Reads files only.
 *   npm run report
 * It is also rebuilt automatically at the end of every `npm run e2e` (reporters/summary-reporter.ts).
 */
import path from 'node:path';
import { writeSummary } from '../utils/summary';

const out = writeSummary(path.resolve(__dirname, '..'));
console.log(`Summary report written: ${path.relative(process.cwd(), out)}`);
