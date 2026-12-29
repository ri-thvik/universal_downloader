/**
 * Tiny zero-dependency test harness.
 *
 * Run with:  npx tsx src/tests/run.ts
 */

interface Entry {
  suite: string;
  name: string;
  ok: boolean;
  error?: string;
  durationMs: number;
}

const results: Entry[] = [];
const pending: { suite: string; name: string; body: () => void | Promise<void> }[] = [];
let currentSuite = 'default';

export function describe(name: string, body: () => void): void {
  currentSuite = name;
  body();
}

/** Queues a test. Call `await run()` after every suite has been imported. */
export function test(name: string, body: () => void | Promise<void>): void {
  pending.push({ suite: currentSuite, name, body });
}

export async function run(): Promise<void> {
  while (pending.length) {
    const entry = pending.shift();
    if (!entry) break;
    const started = Date.now();
    try {
      await entry.body();
      results.push({ suite: entry.suite, name: entry.name, ok: true, durationMs: Date.now() - started });
    } catch (error) {
      results.push({
        suite: entry.suite,
        name: entry.name,
        ok: false,
        error: (error as Error).message,
        durationMs: Date.now() - started,
      });
    }
  }
}

function build<T>(actual: T, negate: boolean) {
  const fail = (failed: boolean, message: string) => {
    if (negate ? !failed : failed) throw new Error(message);
  };
  const value = JSON.stringify(actual);
  return {
    toBe(expected: T) {
      fail(actual !== expected, `expected ${JSON.stringify(expected)} but got ${value}`);
    },
    toBeTruthy() {
      fail(!actual, `expected truthy but got ${value}`);
    },
    toBeFalsy() {
      fail(Boolean(actual), `expected falsy but got ${value}`);
    },
    toBeUndefined() {
      fail(actual !== undefined, `expected undefined but got ${value}`);
    },
    toBeGreaterThan(expected: number) {
      fail(Number(actual) <= expected, `expected ${actual} > ${expected}`);
    },
    toBeGreaterThanOrEqual(expected: number) {
      fail(Number(actual) < expected, `expected ${actual} >= ${expected}`);
    },
    toBeLessThan(expected: number) {
      fail(Number(actual) >= expected, `expected ${actual} < ${expected}`);
    },
    toBeLessThanOrEqual(expected: number) {
      fail(Number(actual) > expected, `expected ${actual} <= ${expected}`);
    },
    toContain(expected: unknown) {
      if (typeof actual === 'string') {
        fail(!actual.includes(String(expected)), `expected "${actual}" to contain "${expected}"`);
        return;
      }
      if (Array.isArray(actual)) {
        fail(!actual.includes(expected as never), `expected array to contain ${JSON.stringify(expected)}`);
        return;
      }
      throw new Error('toContain supports strings and arrays only');
    },
    toHaveLength(expected: number) {
      const length = (actual as unknown[] | string)?.length;
      fail(length !== expected, `expected length ${expected} but got ${length}`);
    },
    toThrow(expectedMessage?: string) {
      if (typeof actual !== 'function') throw new Error('toThrow expects a function');
      let thrown: string | undefined;
      try {
        (actual as () => unknown)();
      } catch (error) {
        thrown = (error as Error).message;
      }
      if (!thrown) {
        fail(false, 'expected function to throw');
        return;
      }
      if (expectedMessage && !thrown.includes(expectedMessage)) {
        fail(false, `expected error containing "${expectedMessage}" but got "${thrown}"`);
      }
    },
  };
}

export function expect<T>(actual: T) {
  const matchers = build(actual, false);
  return { ...matchers, not: build(actual, true) };
}

/** Prints a per-test report. Returns true when everything passed. */
export function report(): boolean {
  for (const result of results) {
    const label = `${result.suite} › ${result.name}`;
    if (result.ok) console.log(`  ✓ ${label} (${result.durationMs}ms)`);
    else {
      console.error(`  ✗ ${label} (${result.durationMs}ms)`);
      console.error(`      ${result.error}`);
    }
  }
  const passed = results.filter((result) => result.ok).length;
  const failed = results.length - passed;
  console.log(`\n${failed ? '✗' : '✓'} ${passed}/${results.length} tests passed`);
  return failed === 0;
}
