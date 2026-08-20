/**
 * A very small test harness.
 *
 * Runs identically in the browser (tests/index.html) and in Node
 * (`node tests/run.js`). No dependencies, no globals beyond what is exported.
 */

const suites = [];
let currentSuite = null;

export function describe(name, fn) {
  currentSuite = { name, tests: [] };
  suites.push(currentSuite);
  fn();
  currentSuite = null;
}

export function test(name, fn) {
  if (!currentSuite) throw new Error(`test("${name}") must be inside describe()`);
  currentSuite.tests.push({ name, fn });
}

/* ============================================================
   Assertions
   ============================================================ */

class AssertionError extends Error {}

function fail(message) {
  throw new AssertionError(message);
}

function show(value) {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'bigint') return `${value}n`;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export const expect = (actual) => ({
  toBe(expected, note = '') {
    if (!Object.is(actual, expected)) {
      fail(`expected ${show(expected)} but got ${show(actual)}${note ? ` — ${note}` : ''}`);
    }
  },
  toEqual(expected) {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) fail(`expected ${b} but got ${a}`);
  },
  /** Floating-point comparison to 2 decimal places, the money precision. */
  toBeCloseTo(expected, digits = 2) {
    const tolerance = 0.5 * 10 ** -digits;
    if (!(Math.abs(actual - expected) < tolerance)) {
      fail(`expected ${expected} (±${tolerance}) but got ${actual}`);
    }
  },
  toBeTruthy() {
    if (!actual) fail(`expected a truthy value but got ${show(actual)}`);
  },
  toBeFalsy() {
    if (actual) fail(`expected a falsy value but got ${show(actual)}`);
  },
  toBeNull() {
    if (actual !== null) fail(`expected null but got ${show(actual)}`);
  },
  toHaveLength(expected) {
    const length = actual ? actual.length : undefined;
    if (length !== expected) fail(`expected length ${expected} but got ${show(length)}`);
  },
  toContain(needle) {
    if (!actual || !actual.includes(needle)) {
      fail(`expected ${show(actual)} to contain ${show(needle)}`);
    }
  },
  toBeGreaterThan(expected) {
    if (!(actual > expected)) fail(`expected ${show(actual)} to be greater than ${show(expected)}`);
  },
  toBeLessThan(expected) {
    if (!(actual < expected)) fail(`expected ${show(actual)} to be less than ${show(expected)}`);
  }
});

/* ============================================================
   Runner
   ============================================================ */

/**
 * @param {(event: object) => void} [onEvent] progress callback
 * @returns {{passed: number, failed: number, results: Array, durationMs: number}}
 */
export function run(onEvent = () => {}) {
  const started = Date.now();
  const results = [];
  let passed = 0;
  let failed = 0;

  for (const suite of suites) {
    onEvent({ type: 'suite', name: suite.name });

    for (const entry of suite.tests) {
      try {
        entry.fn();
        passed += 1;
        results.push({ suite: suite.name, name: entry.name, ok: true });
        onEvent({ type: 'pass', suite: suite.name, name: entry.name });
      } catch (error) {
        failed += 1;
        const message = error instanceof AssertionError
          ? error.message
          : `${error.name}: ${error.message}`;
        results.push({ suite: suite.name, name: entry.name, ok: false, message, stack: error.stack });
        onEvent({ type: 'fail', suite: suite.name, name: entry.name, message });
      }
    }
  }

  return { passed, failed, results, durationMs: Date.now() - started };
}

export function suiteNames() {
  return suites.map((suite) => suite.name);
}
