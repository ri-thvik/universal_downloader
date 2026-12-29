/**
 * Test entry point.
 *
 *   npx tsx src/tests/run.ts
 *
 * Every suite imports the real application modules (no mocks of our own code);
 * external platforms are never contacted, so the suite runs offline.
 */
import 'dotenv/config';
import { run, report } from './harness';

// Importing a suite registers its tests (they run in declaration order).
import './url-validation.test';
import './security.test';
import './adapters.test';
import './api.test';

async function main(): Promise<void> {
  await run();
  const ok = report();
  process.exit(ok ? 0 : 1);
}

void main();
