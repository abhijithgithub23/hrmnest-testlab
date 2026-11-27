// ------------------------------------------------------------------
// Small helpers so every test records the same facts as the manual
// test case: Expected result, Actual result, build number.
// These end up in the HTML report and in summary.md.
// ------------------------------------------------------------------
const { test } = require('@playwright/test');

/** Writes the approved Expected Result into the report. */
function expected(text) {
  test.info().annotations.push({ type: 'Expected', description: text });
}

/** Writes what actually happened into the report. */
function actual(text) {
  test.info().annotations.push({ type: 'Actual', description: text });
}

/** Records the application build seen on screen. */
function build(text) {
  test.info().annotations.push({ type: 'Build', description: text });
}

/**
 * Marks a failure cause when the test knows it, e.g.
 * failureType('Environment issue', 'US13 returned 504 during login')
 * Allowed: Application defect | Automation script failure | Environment issue | Test-data issue | Known defect
 */
function failureType(type, why) {
  test.info().annotations.push({ type: 'Failure type', description: `${type}: ${why}` });
}

module.exports = { expected, actual, build, failureType };
