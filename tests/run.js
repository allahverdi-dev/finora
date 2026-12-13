/**
 * Command-line test runner: `npm test` or `node tests/run.js`.
 *
 * The same test files also run in the browser via tests/index.html. This file
 * exists so the suite can be run without opening one.
 */

import './utils.test.js';
import './profile.test.js';
import './schema.test.js';
import './domain.test.js';
import './io.test.js';
import './finance.test.js';

import { run } from './harness.js';

const GREEN = '\u001b[32m';
const RED = '\u001b[31m';
const DIM = '\u001b[2m';
const RESET = '\u001b[0m';

let lastSuite = '';

const summary = run((event) => {
  if (event.type === 'suite') {
    lastSuite = event.name;
    process.stdout.write(`\n${DIM}${event.name}${RESET}\n`);
  } else if (event.type === 'pass') {
    process.stdout.write(`  ${GREEN}pass${RESET}  ${event.name}\n`);
  } else if (event.type === 'fail') {
    process.stdout.write(`  ${RED}FAIL${RESET}  ${event.name}\n        ${RED}${event.message}${RESET}\n`);
  }
});

process.stdout.write(
  `\n${summary.failed ? RED : GREEN}${summary.passed} passed, ${summary.failed} failed${RESET}`
  + ` ${DIM}(${summary.durationMs}ms)${RESET}\n`
);

process.exit(summary.failed ? 1 : 0);
