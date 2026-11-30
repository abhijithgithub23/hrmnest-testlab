// ------------------------------------------------------------------
// Test Lab's own build, shown at the bottom of the side panel (tester's request, 30-Nov-2026).
//   Build number = the number of commits on the current branch (it goes up by one with every commit).
//   The side panel shows only the number (tester's choice); the rest is kept for the restart check.
// Read once when Test Lab starts. Every minute the folder is looked at again: when newer code was
// committed after the start, the page says "restart Test Lab" (on 30-Nov-2026 a Test Lab started before
// the latest changes kept running the old code, and a retest did not reach ADO).
// Without git (a copy of the folder), the version in package.json is shown.
// ------------------------------------------------------------------
const { execFileSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

/** One git question; '' when git or the repository is not there. */
function git(...args) {
  try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
}

function readBuild() {
  const commit = git('rev-parse', '--short', 'HEAD');
  if (!commit) return { number: null, commit: '', version: require('../package.json').version };
  const [date, subject] = git('log', '-1', '--format=%cI%x09%s').split('\t');
  return {
    number: Number(git('rev-list', '--count', 'HEAD')) || null,
    commit, date: date || '', subject: subject || '', branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
    changed: git('status', '--porcelain', '--untracked-files=no') !== '',      // started with changes not yet committed
    version: require('../package.json').version,
  };
}

const running = { ...readBuild(), startedAt: new Date().toISOString() };
let latest = { checkedAt: 0, build: running };
// Started by npm run dashboard, Test Lab restarts by itself when its code changes; during a run that
// restart waits, and the side panel says so (environment names of the runs it waits for).
const autoRestart = !!process.send;
let restartPending = null;

/** The build this Test Lab runs, and whether newer code has been committed since it started. */
function buildInfo() {
  if (running.commit && Date.now() - latest.checkedAt > 60_000) latest = { checkedAt: Date.now(), build: readBuild() };
  const now = latest.build;
  const newer = !!running.commit && !!now.commit && now.commit !== running.commit;
  return { ...running, autoRestart, restartPending,
    restartNeeded: newer && !restartPending, newerBuild: newer ? { number: now.number, commit: now.commit, date: now.date, subject: now.subject } : null };
}

/** The code changed while a run is going: Test Lab restarts by itself after the run on `where`. */
function markRestartPending(where) { restartPending = where; }

module.exports = { buildInfo, markRestartPending };
