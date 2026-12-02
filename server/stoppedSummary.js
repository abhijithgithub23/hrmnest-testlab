// ------------------------------------------------------------------
// A summary for a run that ended without writing one (report from a tester's Windows computer, 2-Dec-2026).
// Windows has no real signals: Stop (child.kill('SIGINT')) ends Playwright at once, its reporters never reach onEnd,
// and summary.json is never written — so the stopped run never showed as ended, and its results after the last
// live.json were the only ones kept. The summary reporter rewrites live.json after every test, so the summary is
// made from it: the same tests, marked as ended early. Used by Test Lab Runner (scripts/runner.js) before it sends a
// run, and by Test Lab for runs on its own computer (server/routes/automation.js). No database here.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

/**
 * Writes <dir>/summary.json from <dir>/live.json when the run left no summary. base = what is known without
 * live.json (environment, phase, started), for a run stopped before its first test ended. Returns true when written.
 */
function writeSummaryFromLive(dir, reason, base = {}) {
  const file = path.join(dir, 'summary.json');
  if (fs.existsSync(file)) return false;
  let live = null;
  try { live = JSON.parse(fs.readFileSync(path.join(dir, 'live.json'), 'utf8').replace(/^﻿/, '')); } catch { /* none, or half written */ }
  const tests = Array.isArray(live?.tests) ? live.tests : [];
  const count = (s) => tests.filter((t) => t.status === s).length;
  const { live: _live, updated: _updated, ...header } = live || {};
  const summary = {
    environment: String(base.environment || '').toUpperCase(), phase: base.phase || '', started: base.started || new Date().toISOString(), build: 'not read',
    ...header,
    finished: new Date().toISOString(),
    overall: 'interrupted',
    endedEarly: String(reason || 'The run ended before Playwright wrote its summary.'),
    totals: { passed: count('Passed'), failed: count('Failed'), skipped: count('Skipped'), recorded: count('Recorded') },
    tests,
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(summary, null, 2));
    fs.renameSync(`${file}.tmp`, file);
    return true;
  } catch { return false; }
}

module.exports = { writeSummaryFromLive };
