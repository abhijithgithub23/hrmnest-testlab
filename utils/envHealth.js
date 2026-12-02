// ------------------------------------------------------------------
// Stop early when HRMNest is down (speed plan, Phase 1, 2-Dec-2026).
//
// On a bad server day every test used to wait for the page (up to 150 s) and its own long waits before failing,
// one after another: hours lost. Now:
//   • before the first test of each browser, one quick look: does HRMNest answer at all? (preflight)
//   • after DOWN_AFTER environment failures in a row (any browser), HRMNest counts as down;
//   • while it is down, tests are not run: they are skipped as "Not run – environment down: …" (stored as
//     Not Run, with the reason). Every RETRY_MS one test is let through to look again; when it gets past the
//     environment, the run goes on normally.
// Shared between the browsers through a small file in the run's folder (utils/runState.js).
// RUN_SPEEDUPS=off → nothing of this happens (as before).
// ------------------------------------------------------------------
const { readState, saveState } = require('./runState');

const DOWN_AFTER = 3;
const RETRY_MS = 2 * 60_000;
const SKIP_PREFIX = 'Not run – environment down';

/** The error of a test that failed because HRMNest did not load or answer (the summary's "Environment issue"). */
const ENVIRONMENT_ERROR = /getbyplaceholder\('username'\)[\s\S]*timeout|page\.goto: timeout|net::|econn|timed out waiting for .*navigation|50[0-9] |gateway|err_(?!aborted)/i;
function isEnvironmentFailure(errorText, failureType = '') {
  return /^environment issue/i.test(String(failureType)) || ENVIRONMENT_ERROR.test(String(errorText || ''));
}

const state = () => readState('environment');

/** null when the test may run; otherwise the reason to skip it. Lets one test through every RETRY_MS. */
function skipReason(now = Date.now()) {
  const s = state();
  if (!s.down) return null;
  if (now - (s.lastTry || s.since || 0) >= RETRY_MS) {
    saveState('environment', { lastTry: now });          // this test looks again; the others keep waiting
    return null;
  }
  return `${SKIP_PREFIX}: ${s.reason || 'HRMNest did not answer'} (since ${new Date(s.since).toISOString().slice(11, 19)} UTC; looked again every ${RETRY_MS / 60_000} min)`;
}

/** After each test: count environment failures in a row; a test that got past the environment clears it. */
function recordResult({ status, errorText, failureType }) {
  if (status === 'skipped') return;
  if (status !== 'passed' && isEnvironmentFailure(errorText, failureType)) {
    const s = state();
    const inRow = (s.inRow || 0) + 1;
    const first = String(errorText || failureType).split('\n')[0].slice(0, 160);
    saveState('environment', inRow >= DOWN_AFTER && !s.down
      ? { inRow, down: true, since: Date.now(), lastTry: Date.now(), reason: `${inRow} tests in a row could not reach HRMNest (${first})` }
      : { inRow, ...(s.down ? { lastTry: Date.now() } : {}) });
    return;
  }
  const s = state();
  if (s.inRow || s.down) saveState('environment', { inRow: 0, down: false, reason: '', since: 0 });
}

/** The preflight's result: HRMNest did not answer before the tests started. */
function markDown(reason) {
  saveState('environment', { down: true, since: Date.now(), lastTry: Date.now(), reason, inRow: DOWN_AFTER });
}

module.exports = { isEnvironmentFailure, skipReason, recordResult, markDown, SKIP_PREFIX, DOWN_AFTER, RETRY_MS, state };
