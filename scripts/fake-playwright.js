// ------------------------------------------------------------------
// A stand-in for Playwright, for npm run validate only (TESTLAB_RUNNER_PLAYWRIGHT): it never opens a browser and
// never contacts HRMNest. It behaves like a run of the cases in --grep: prints list lines, writes live.json with a
// failure and its screenshot, then summary.json, into RUN_DIR — the files Test Lab Runner sends to the shared Test Lab.
//   FAKE_PW_MODE=wait, or a run label with "wait" in it → waits until it is stopped (SIGINT), then writes its
//   summary like Playwright does — except on Windows, or with "hardstop" in the label: then Stop ends it at once,
//   with no summary, as Windows does to real Playwright
// It also writes env-seen.json: the NAMES (never the values) of the settings the run got, and whether a call to
// Test Lab through TESTLAB_API reached the shared Test Lab.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

const runDir = path.resolve(process.env.RUN_DIR || 'reports/fake');
fs.mkdirSync(path.join(runDir, 'artifacts', 'fake-test'), { recursive: true });
const grep = process.argv[process.argv.indexOf('--grep') + 1] || '';
const ids = grep.split('|').filter(Boolean);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const started = new Date().toISOString();
const test = (id, status) => ({ id, name: `Fake ${id}`, file: 'fake.spec.js', status, expected: 'It works', actual: status === 'Failed' ? 'It did not work (fake run)' : '',
  steps: [], durationSec: 1, screenshot: status === 'Failed' ? 'artifacts/fake-test/test-failed-1.png' : '', video: '', failureType: status === 'Failed' ? 'Product defect' : '' });
const summary = (tests) => ({ environment: process.env.ENV || 'us13', build: 'fake-build', phase: process.env.PHASE || 'Smoke', started, finished: new Date().toISOString(),
  totals: { total: tests.length, passed: tests.filter((t) => t.status === 'Passed').length, failed: tests.filter((t) => t.status === 'Failed').length, skipped: 0 }, tests });

async function main() {
  // which settings arrived (names only) and whether TESTLAB_API reaches the shared Test Lab (through Test Lab Runner)
  let forward = null;
  if (process.env.TESTLAB_API) {
    const res = await fetch(`${process.env.TESTLAB_API}/api/run-data/mapping`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: process.env.TESTLAB_RUN_TOKEN, name: 'Fake data', value: 'x' }) }).catch((e) => ({ status: 0, json: async () => ({ error: e.message }) }));
    forward = { status: res.status, error: (await res.json().catch(() => ({}))).error || '' };
  }
  const names = Object.keys(process.env).filter((k) => /^(US13|US3|PRODUCTION)_|^TESTLAB_|^RUN_|^ENV$|^PHASE$|^STEP_CASES_FILE$/.test(k)).sort();
  // the run's speed settings (values: nothing secret) — speed plan, 2-Dec-2026
  const settings = Object.fromEntries(['RUN_SPEED', 'RUN_WORKERS', 'RUN_SPEEDUPS', 'RUN_TRACE', 'RUN_SHARE_ADMIN', 'RUN_EMPLOYEE_WORKERS', 'PREPARE_EMPLOYEES'].map((k) => [k, process.env[k] ?? null]));
  fs.writeFileSync(path.join(runDir, 'env-seen.json'), JSON.stringify({ names, settings, args: process.argv.slice(2), stepCasesFileExists: !!process.env.STEP_CASES_FILE && fs.existsSync(process.env.STEP_CASES_FILE),
    blank: names.filter((k) => process.env[k] === ''), forward }, null, 2));

  const results = [];
  for (const [i, id] of ids.entries()) {
    const status = i === 0 ? 'Failed' : 'Passed';
    if (status === 'Failed') fs.writeFileSync(path.join(runDir, 'artifacts', 'fake-test', 'test-failed-1.png'), PNG);
    results.push(test(id, status));
    console.log(`  ${status === 'Passed' ? 'ok' : 'x'} ${i + 1} [fake] › ${id} Fake ${id} (1.0s)`);
    fs.writeFileSync(path.join(runDir, 'live.json'), JSON.stringify(summary(results), null, 2));
    await new Promise((r) => setTimeout(r, 400));
  }
  if (process.env.FAKE_PW_MODE === 'wait' || /\bwait\b/i.test(process.env.PHASE || '')) {
    console.log('  waiting until stopped …');
    const keepAlive = setInterval(() => {}, 1000);      // like Playwright: the process stays until it is stopped
    // Windows has no real signals: Stop ends Playwright at once, before its reporters write the summary. On Windows
    // that happens by itself; a "hardstop" label does the same on other systems, so the checks cover that path too.
    if (process.platform !== 'win32' && /\bhardstop\b/i.test(process.env.PHASE || '')) process.on('SIGINT', () => process.exit(130));
    await new Promise((resolve) => process.on('SIGINT', resolve));
    clearInterval(keepAlive);
    console.log('  stopped: writing the summary');
  }
  fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(summary(results), null, 2));
  fs.mkdirSync(path.join(runDir, 'html'), { recursive: true });
  fs.writeFileSync(path.join(runDir, 'html', 'index.html'), '<!doctype html><title>Fake report</title><p>Fake report');
  process.exitCode = results.some((t) => t.status === 'Failed') ? 1 : 0;
}
main();
