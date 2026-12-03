// ------------------------------------------------------------------
// Validation for Test Lab changes:   npm run validate
// Run it after every change, before handing over.
//
// Safe by design:
//  - it works on a COPY of the database in a temporary folder and on its own port,
//    so the real data/testlab.db is never touched (checked at the end);
//  - it never starts a run against HRMNest and never signs in to HRMNest;
//  - it never talks to the real ADO: the ADO checks use a fake ADO on this computer
//    (scripts/fake-ado.js) with a made-up token.
//
// API checks against the copy: environments, automated cases, approvals (allowed and
// refused changes, history, report), settings rules, runs that are refused before
// anything starts, that no HRMNest Sanity catalog cases are in the database, and that
// Test Lab only listens on this computer.
//
// Since the merge of the updated Test Lab (30-Nov-2026) the Phase 1 helpers for
// HRMNest Sanity's tests (utils/writeGuard.js, config/accountRoles.js, utils/caseIds.js …)
// are no longer used by the app, so they are not checked here.
// ------------------------------------------------------------------
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { startFakeAdo } = require('./fake-ado');

const ROOT = path.resolve(__dirname, '..');
const REAL_DB = path.join(ROOT, 'data', 'testlab.db');
const REAL_ATTACH = path.join(ROOT, 'data', 'attachments');
// a 1×1 PNG, used as the screenshot evidence in the checks
const PNG = (name) => ({ name, data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' });
const fileCount = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).length : 0);
let passed = 0;
const failures = [];

/** Runs one named check and records the outcome. */
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  ✕ ${name}\n      ${String(err.message).split('\n').join('\n      ')}`);
  }
}

const fingerprint = (file) => (fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'missing');

// ---------- Test Lab Runner (the tester's own computer), against the copy ----------
async function runnerChecks({ call, base, dir, reportsDir }) {
  const rc = require('../server/runnerCrypto');
  const wait = async (what, fn, ms = 30_000) => {
    const until = Date.now() + ms;
    for (;;) { const v = await fn(); if (v) return v; if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 300)); }
  };
  const runnerDir = path.join(dir, 'runner');
  const runsDir = path.join(runnerDir, 'runs');
  let runner = null; let runnerLog = '';
  const runAndWait = async (body) => {
    const r = await call('POST', '/api/run', body);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const done = await wait(`run ${r.body.runId} to end`, async () => (await call('GET', '/api/runs')).body.find((x) => x.runId === r.body.runId && x.closed && x.summary), 40_000);
    return { started: r.body, done };
  };
  try {
    await check('Test Lab Runner: a code made with another code is refused; the right code connects the computer once (the code itself never travels)', async () => {
      const code = (await call('POST', '/api/runners/code', {})).body.code;
      assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{2}$/);
      const kp = rc.newKeyPair();
      const wrong = await fetch(`${base}/api/runner/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Intruder', publicKey: kp.publicKey, proof: rc.runnerProof('WRON-GCOD-EX', kp.publicKey) }) });
      assert.equal(wrong.status, 403);
      runner = spawn(process.execPath, [path.join(ROOT, 'scripts', 'runner.js'), '--hub', base, '--code', code, '--name', 'Validation computer'], {
        cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, TESTLAB_RUNNER_CONFIG: path.join(runnerDir, 'runner.json'), TESTLAB_RUNNER_RUNS: runsDir,
          TESTLAB_RUNNER_PLAYWRIGHT: path.join(ROOT, 'scripts', 'fake-playwright.js'), TESTLAB_ENV_FILE: path.join(dir, 'fake.env'),
          TESTLAB_DB: path.join(runnerDir, 'none.db') },   // temp-mail windows list next to it, never in data/
      });
      runner.stdout.on('data', (d) => (runnerLog += d)); runner.stderr.on('data', (d) => (runnerLog += d));
      const mine = await wait('the computer to connect', async () => (await call('GET', '/api/runners')).body.runners.find((r) => r.online));
      assert.equal(mine.name, 'Validation computer');
      // the same code again (another computer): refused, it worked once
      const again = await fetch(`${base}/api/runner/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Second', publicKey: kp.publicKey, proof: rc.runnerProof(code, kp.publicKey) }) });
      assert.equal(again.status, 403);
      assert.ok(!fs.readFileSync(path.join(runnerDir, 'runner.json'), 'utf8').includes(code.replace(/-/g, '')), 'the code is not kept on the computer');
    });
    await check('Test Lab Runner: a message not sealed with the computer\'s key is refused', async () => {
      const id = (await call('GET', '/api/runners')).body.runners[0].id;
      const forged = rc.seal(Buffer.alloc(32, 7), `${id}|/api/runner/poll`, { commit: '' });
      const r = await fetch(`${base}/api/runner/poll`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ r: id, box: forged }) });
      assert.equal(r.status, 401);
    });
    let ids = [];
    await check('Test Lab Runner: a run goes to the tester\'s computer; its log, failure with screenshot, summary and report come back and are stored', async () => {
      ids = (await call('GET', '/api/options')).body.cases.filter((c) => c.state === 'active' && !c.stepRunner && !c.needsYes && !c.prodSafe).slice(0, 2).map((c) => c.id);
      assert.equal(ids.length, 2);
      const { started, done } = await runAndWait({ env: 'us13', caseIds: ids, label: 'Validation runner' });
      assert.equal(started.onTesterComputer, true); assert.equal(started.computer, 'Validation computer');
      assert.equal(done.computer, 'Validation computer'); assert.equal(done.status, 'finished with failures');
      assert.equal(done.summary.totals.failed, 1);
      const folder = path.join(reportsDir, started.runId);
      for (const f of ['summary.json', 'live.json', 'html/index.html', 'artifacts/fake-test/test-failed-1.png', 'env-seen.json', 'runner.json']) assert.ok(fs.existsSync(path.join(folder, f)), `${f} came back`);
      assert.ok(!fs.readdirSync(folder, { recursive: true }).some((f) => String(f).endsWith('.part')), 'no half-sent file');
      const log = (await call('GET', `/api/status?run=${started.runId}`)).body.log.join('\n');
      assert.match(log, /Runs on Validation computer/); assert.match(log, /\[fake\]/);
      const { DatabaseSync } = require('node:sqlite');
      const copy = new DatabaseSync(path.join(dir, 'testlab.db'), { readOnly: true });
      try {
        assert.equal(copy.prepare('SELECT COUNT(*) n FROM executions WHERE run_id = ?').get(started.runId).n, 2, 'both results stored');
        const review = copy.prepare('SELECT id FROM failure_reviews WHERE run_id = ? AND case_id = ?').get(started.runId, ids[0]);
        assert.ok(review, 'the failure reached Failed cases');
        assert.ok(copy.prepare("SELECT COUNT(*) n FROM attachments WHERE owner_type = 'failure' AND owner_id = ?").get(review.id).n >= 1, 'with its screenshot');
      } finally { copy.close(); }
      // the computer's copy is gone once the shared Test Lab has it all
      await wait('the computer to clear its copy', async () => !fs.existsSync(path.join(runsDir, started.runId)), 10_000);
    });
    await check('Test Lab Runner: the run gets Test Lab\'s settings, its own folder and Test Lab address; its call to Test Lab reaches the shared Test Lab (sealed)', async () => {
      const last = (await call('GET', '/api/reports')).body.find((r) => r.summary?.phase === 'Validation runner');
      const seen = JSON.parse(fs.readFileSync(path.join(reportsDir, last.id, 'env-seen.json'), 'utf8'));
      for (const k of ['ENV', 'PHASE', 'RUN_DIR', 'TESTLAB_API', 'TESTLAB_RUN_TOKEN', 'TESTLAB_LOGINS', 'RUN_SPEED']) assert.ok(seen.names.includes(k), `${k} given to the run`);
      // speed plan (2-Dec-2026): the automatic speed for these cases, speed-ups on, no traces (traces: "Try to reproduce" only)
      const chosen = (await call('GET', '/api/options')).body.cases.filter((c) => ids.includes(c.id));
      const { resolveSpeed } = require('../server/runSpeed');
      const expectedSpeed = resolveSpeed({ asked: 'auto', production: false, phases: [...new Set(chosen.map((c) => c.phase))], cases: chosen.length, speedups: true });
      assert.equal(seen.settings?.RUN_SPEED, expectedSpeed, 'the automatic speed');
      assert.equal(seen.settings?.RUN_SPEEDUPS, 'on'); assert.equal(seen.settings?.RUN_TRACE, 'off');
      // Phase 2: the Admin login is shared only when an Admin switched it on; employee cases on one browser by default
      assert.equal(seen.settings?.RUN_SHARE_ADMIN || '', ''); assert.equal(seen.settings?.RUN_EMPLOYEE_WORKERS, '1');
      // the run-data call went: computer → sealed → shared Test Lab, which knew the run by its key: saved (200), or
      // refused only because the validation tester's logins have no organisation — never "Not a run that is going now"
      assert.ok(seen.forward?.status === 200 || (seen.forward?.status === 400 && /organisation/.test(seen.forward.error)), JSON.stringify(seen.forward));
    });
    await check('Prepare employee browsers (Phase 3): only a Test Lab Admin; a set-up run on one browser that runs only tests/setup/employee-clones.spec.js, with PREPARE_EMPLOYEES and permission to create QA employees', async () => {
      const { DatabaseSync } = require('node:sqlite');
      const me = (await call('GET', '/api/me')).body.id;
      const adminOf = () => { const db = new DatabaseSync(path.join(dir, 'testlab.db'), { readOnly: true }); try { return db.prepare('SELECT testlab_admin AS a FROM users WHERE id = ?').get(me).a; } finally { db.close(); } };
      const setAdmin = (v) => { const db = new DatabaseSync(path.join(dir, 'testlab.db')); try { db.prepare('UPDATE users SET testlab_admin = ? WHERE id = ?').run(v, me); } finally { db.close(); } };
      const was = adminOf();
      try {
        setAdmin(0);
        const refused = await call('POST', '/api/run', { env: 'us13', prepareEmployees: 2 });
        assert.equal(refused.status, 403, JSON.stringify(refused.body));
        setAdmin(1);
        const { started, done } = await runAndWait({ env: 'us13', prepareEmployees: 2, workers: 6 });
        assert.equal(started.label, 'Prepare 2 employee browser(s)'); assert.deepEqual(started.cases, []);
        assert.equal(done.workers, 1, 'a set-up run uses one browser');
        const seen = JSON.parse(fs.readFileSync(path.join(reportsDir, started.runId, 'env-seen.json'), 'utf8'));
        assert.deepEqual(seen.args, ['test', 'tests/setup/employee-clones.spec.js', '--workers=1']);
        assert.equal(seen.settings.PREPARE_EMPLOYEES, '2'); assert.ok(seen.names.includes('TESTLAB_ALLOW_EMPLOYEES'));
      } finally { setAdmin(was); }
    });
    await check('Test Lab Runner: Stop reaches the computer; Playwright stops there and still sends its summary', async () => {
      const r = await call('POST', '/api/run', { env: 'us13', caseIds: ids.slice(0, 1), label: 'Validation wait' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      await wait('the run to wait', async () => (await call('GET', `/api/status?run=${r.body.runId}`)).body.log?.some((l) => /waiting until stopped/.test(l)));
      assert.equal((await call('POST', '/api/stop', { runId: r.body.runId })).status, 200);
      const done = await wait('the stopped run to end', async () => (await call('GET', '/api/runs')).body.find((x) => x.runId === r.body.runId && x.closed && x.summary));
      assert.equal(done.status, 'stopped');
      assert.ok(fs.existsSync(path.join(reportsDir, r.body.runId, 'summary.json')));
    });
    // Windows (report 2-Dec-2026): Stop ends Playwright at once and no summary is written; "hardstop" does the same here
    await check('Test Lab Runner: Stop on a computer without real signals (Windows) — the run still ends, with a summary made from the results so far', async () => {
      const r = await call('POST', '/api/run', { env: 'us13', caseIds: ids.slice(0, 1), label: 'Validation wait hardstop' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      await wait('the run to wait', async () => (await call('GET', `/api/status?run=${r.body.runId}`)).body.log?.some((l) => /waiting until stopped/.test(l)));
      assert.equal((await call('POST', '/api/stop', { runId: r.body.runId })).status, 200);
      const done = await wait('the stopped run to end', async () => (await call('GET', '/api/runs')).body.find((x) => x.runId === r.body.runId && x.closed && x.summary));
      assert.equal(done.status, 'stopped');
      assert.equal(done.summary.overall, 'interrupted'); assert.match(done.summary.endedEarly, /results so far/);
      assert.equal(done.summary.totals.failed, 1, 'the result before Stop is in the summary');
      const { DatabaseSync } = require('node:sqlite');
      const copy = new DatabaseSync(path.join(dir, 'testlab.db'), { readOnly: true });
      try { assert.equal(copy.prepare('SELECT COUNT(*) n FROM executions WHERE run_id = ?').get(r.body.runId).n, 1, 'its result is stored'); } finally { copy.close(); }
    });
    await check('stopped run without a summary (Stop on Windows, on any computer): the summary is made from live.json once; a real summary is never replaced', () => {
      const { writeSummaryFromLive } = require('../server/stoppedSummary');
      const folder = fs.mkdtempSync(path.join(dir, 'stopped-'));
      fs.writeFileSync(path.join(folder, 'live.json'), JSON.stringify({ environment: 'US13', phase: 'Smoke', started: '2026-12-02T10:00:00.000Z', live: true, updated: 'x',
        tests: [{ id: 'SMK-X-1', status: 'Passed' }, { id: 'SMK-X-2', status: 'Failed' }] }));
      assert.equal(writeSummaryFromLive(folder, 'Stopped.'), true);
      const s = JSON.parse(fs.readFileSync(path.join(folder, 'summary.json'), 'utf8'));
      assert.deepEqual([s.environment, s.overall, s.totals.passed, s.totals.failed, s.tests.length, 'live' in s], ['US13', 'interrupted', 1, 1, 2, false]);
      assert.equal(writeSummaryFromLive(folder, 'Again.'), false, 'an existing summary is kept');
      // stopped before the first test ended: an empty summary, so the run still ends
      const empty = fs.mkdtempSync(path.join(dir, 'stopped-'));
      assert.equal(writeSummaryFromLive(empty, 'Stopped.', { environment: 'us3', phase: 'Sanity' }), true);
      const e = JSON.parse(fs.readFileSync(path.join(empty, 'summary.json'), 'utf8'));
      assert.deepEqual([e.environment, e.phase, e.tests.length, e.totals.failed], ['US3', 'Sanity', 0, 0]);
    });
    await check('Test Lab Runner: Disconnect — the computer\'s key stops working at once and it stops asking', async () => {
      const id = (await call('GET', '/api/runners')).body.runners[0].id;
      assert.equal((await call('DELETE', `/api/runners/${id}`)).status, 200);
      await wait('the runner to stop', async () => runner.exitCode !== null, 10_000);
      assert.match(runnerLog, /not connected to Test Lab any more/);
      assert.equal((await call('GET', '/api/runners')).body.runners.length, 0);
    });
  } finally {
    if (runner && runner.exitCode === null) runner.kill();
    if (failures.some((f) => f.startsWith('Test Lab Runner'))) console.log(`      runner output:\n${runnerLog.split('\n').slice(-25).map((l) => `        ${l}`).join('\n')}`);
  }
}

// ---------- the API, on a copy ----------
function freePort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
}

async function apiChecks() {
  console.log('API (on a copy of the database)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'testlab-validate-'));
  for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(REAL_DB + suffix)) fs.copyFileSync(REAL_DB + suffix, path.join(dir, 'testlab.db' + suffix));
  // The copy must never hold a real tester's ADO token: the automatic ADO sync would use it.
  // Also note how many cases already wait for approval in the real data (e.g. a case created from a tester's bug),
  // so the approval checks compare with that instead of assuming an empty queue.
  const stateAtStart = {};
  if (fs.existsSync(path.join(dir, 'testlab.db'))) {
    const { DatabaseSync } = require('node:sqlite');
    const copy = new DatabaseSync(path.join(dir, 'testlab.db'));
    try { copy.exec('DELETE FROM ado_connections'); } catch { /* no ADO table yet */ }
    // the copy never opens itself to the network, even when the real Test Lab is shared (Settings → Share on the network)
    try { copy.exec("UPDATE settings SET value = 'off' WHERE key = 'network.share'"); } catch { /* no settings table yet */ }
    try { for (const r of copy.prepare('SELECT state, COUNT(*) n FROM test_cases GROUP BY state').all()) stateAtStart[r.state] = r.n; } catch { /* new database */ }
    copy.close();
  }
  const waitingAtStart = stateAtStart['awaiting-approval'] || 0;
  const port = await freePort();
  const reportsDir = path.join(dir, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  // TESTLAB_HOST is set empty on purpose: the default (this computer only) must hold
  const server = spawn(process.execPath, [path.join(ROOT, 'dashboard', 'server.js')], {
    // TESTLAB_ADO_SYNC_SECONDS: the automatic ADO sync runs every 2 s here (only the fake ADO is connected)
    // TESTLAB_REPORTS_DIR: an empty reports folder of its own (checks never write into reports/); runs started
    // outside Test Lab are picked up every second (TESTLAB_IMPORT_SECONDS)
    // TESTLAB_ENV_FILE + TESTLAB_FAKE_HRM_CHECK: "Import from .env" reads a made-up .env and never signs in to HRMNest
    cwd: ROOT, env: {
      ...process.env, TESTLAB_DB: path.join(dir, 'testlab.db'), TESTLAB_PORT: String(port), TESTLAB_HOST: '', TESTLAB_ADO_SYNC_SECONDS: '2',
      TESTLAB_REPORTS_DIR: reportsDir, TESTLAB_IMPORT_SECONDS: '1', TESTLAB_ENV_FILE: path.join(dir, 'fake.env'), TESTLAB_FAKE_HRM_CHECK: '1',
      TESTLAB_RUNNER_POLL_MS: '500'   // Test Lab Runner checks: a computer's poll is answered within half a second
    }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => (serverLog += d)); server.stderr.on('data', (d) => (serverLog += d));
  const base = `http://127.0.0.1:${port}`;
  let tester = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Tester': String(tester), 'X-Env': 'US13' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };

  try {
    // wait until the server answers (it reads the test list from Playwright first)
    for (let i = 0; i < 120; i++) {
      try { if ((await fetch(base + '/api/testers')).ok) break; } catch { /* starting */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    const created = await call('POST', '/api/testers', { name: `Validation ${Date.now()}` });
    tester = created.body.id;

    await check('server starts on the copy and lists the three environments', async () => {
      const r = await call('GET', '/api/environments');
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.map((e) => e.environment), ['US13', 'US3', 'PRODUCTION']);
    });
    await check('automated cases come with an ID and a state', async () => {
      const r = await call('GET', '/api/options');
      assert.equal(r.status, 200);
      assert.ok(r.body.cases.length >= 21, `only ${r.body.cases.length} automated cases`);
      for (const c of r.body.cases) { assert.ok(c.id, 'a case without an ID'); assert.ok(c.state, `${c.id} has no state`); }
      assert.equal(r.body.cases.find((c) => c.id === 'SMK-LGN-01')?.state, 'active', 'Test Lab\'s own SMK-LGN-01 must stay Active');
    });

    const caseId = `SAN-VAL-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    let activeBefore = 0;
    await check('existing test cases are not touched: no case changed state at start', async () => {
      const r = await call('GET', '/api/approvals?state=active');
      activeBefore = r.body.counts.active;
      assert.equal(r.body.counts['awaiting-approval'] || 0, waitingAtStart, 'a case started waiting for approval when Test Lab started');
      assert.equal(r.body.counts.proposed || 0, stateAtStart.proposed || 0, 'a case became Proposed when Test Lab started');
    });
    let sanityId = 0;
    const inSanity = async () => (await call('GET', `/api/cases?suite=${sanityId}&q=${caseId}`)).body.some((r) => r.case_id === caseId);
    await check('a new test case needs its testing type (Smoke / Sanity / Regression / E2E)', async () => {
      sanityId = (await call('GET', '/api/suites')).body.find((s) => s.kind === 'Sanity').id;
      const r = await call('POST', '/api/cases', { case_id: caseId, scenario: 'Validation case (temporary database copy)' });
      assert.equal(r.status, 400); assert.match(r.body.error, /testing type/);
    });
    await check('a new test case starts as Awaiting approval and is NOT yet listed under its testing type', async () => {
      const r = await call('POST', '/api/cases', { case_id: caseId, scenario: 'Validation case (temporary database copy)', steps: '1. Open Leave\n2. Apply', expected: 'The leave is applied.', suites: [sanityId] });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const c = await call('GET', `/api/cases/${caseId}`);
      assert.equal(c.body.state, 'awaiting-approval');
      assert.equal(c.body.stateHistory.length, 1);
      assert.equal(c.body.requested_suites, String(sanityId));
      assert.equal(await inSanity(), false, 'listed in Sanity before approval');
      assert.equal((await call('GET', '/api/approvals/count')).body.waiting, waitingAtStart + 1);
      const row = (await call('GET', '/api/approvals?state=awaiting-approval')).body.rows.find((x) => x.case_id === caseId);
      assert.equal(row.requested, 'Sanity');
    });
    await check('approvals: Send back needs a reason; with one the case goes to Proposed', async () => {
      const no = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'proposed' });
      assert.equal(no.status, 400); assert.match(no.body.error, /reason/);
      assert.equal((await call('POST', '/api/approvals', { caseIds: [caseId], to: 'proposed', note: 'validation: add the leave type' })).status, 200);
      assert.equal((await call('GET', `/api/cases/${caseId}`)).body.state, 'proposed');
    });
    await check('approvals: a change that is not allowed is refused (Proposed → Approve)', async () => {
      const r = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'approved' });
      assert.equal(r.status, 400); assert.match(r.body.error, /not an allowed change/);
      const a = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'approve' });
      assert.equal(a.status, 400); assert.match(a.body.error, /not waiting for approval/);
    });
    await check('approvals: a new case with plain-English steps is converted on ✓ Approve and becomes Active (old text in history)', async () => {
      const id = `VAL-CONV-${Date.now() % 100000}`;
      const plain = '1. Login as employee\n2. Navigate to Leave > Apply Leave\n3. Select Casual Leave from Leave Type dropdown\n4. Select start date as tomorrow\n5. Enter QA demo in Reason field\n6. Click on Submit button';
      assert.equal((await call('POST', '/api/cases', { case_id: id, scenario: 'Validation: plain steps', module: 'Leave', steps: plain, expected: 'Toast "Leave Applied Successfully" is shown', suites: [sanityId] })).status, 200);
      const before = await call('GET', `/api/cases/${id}`);
      assert.equal(before.body.autoRun.ready, false); assert.equal(before.body.autoRun.suggestion.ready, true);
      const r = await call('POST', '/api/approvals', { caseIds: [id], to: 'approve', note: 'validation' });
      assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(r.body.converted, [id]); assert.deepEqual(r.body.byState, { active: 1 });
      const c = await call('GET', `/api/cases/${id}`);
      assert.equal(c.body.state, 'active');
      assert.match(c.body.steps, /^1\. Sign in as Employee\n2\. Open Leave → Apply Leave\n3\. Choose "Casual Leave" in the "Leave Type" field/);
      assert.match(c.body.steps, /Check that the last message contains "Leave Applied Successfully"/);
      assert.ok(c.body.versions.length >= 1, 'the plain-English version is kept in the edit history');
      // out of the Active count again (a later check compares it with the start)
      assert.equal((await call('POST', '/api/approvals', { caseIds: [id], to: 'retired', note: 'validation case' })).status, 200);
    });
    await check('temp-mail windows open only for a run that is going (no window without the run key)', async () => {
      assert.equal((await call('POST', '/api/temp-mail', { caseId: 'X' })).status, 403);
      assert.equal((await call('POST', '/api/temp-mail', { token: 'not-a-run', caseId: 'X' })).status, 403);
      assert.equal((await call('POST', '/api/temp-mail/subjects', { token: 'not-a-run', address: 'a@b.c' })).status, 403);
    });
    await check('built-in converter: vague lines are never guessed (the case keeps its text)', async () => {
      const { convertCase, convertLine } = require('../utils/autoSteps');
      assert.equal(convertLine('Verify the leave is not displayed'), null);
      assert.equal(convertLine('Approve the leave from the admin side'), null);
      assert.equal(convertLine('Enter End Date: 3 days from today'), 'Pick the date "{today+3}" in the "End Date" field');
      const r = convertCase({ scenario: 'x', steps: '1. Admin: go to Leave > Leave Status\n2. Observe the behaviour', expected: '"Pending" shows' });
      assert.equal(r.ready, false); assert.equal(r.steps, ''); assert.deepEqual(r.unconverted.map((u) => u.step), [2]);
    });
    await check('approvals: Send for approval again, then ✓ Approve → Approved (no automated test yet), all in the history', async () => {
      assert.equal((await call('POST', '/api/approvals', { caseIds: [caseId], to: 'awaiting-approval' })).status, 200);
      const r = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'approve', note: 'validation' });
      assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(r.body.byState, { approved: 1 });
      const c = await call('GET', `/api/cases/${caseId}`);
      assert.equal(c.body.state, 'approved');
      assert.deepEqual(c.body.stateHistory.map((h) => h.to_state), ['approved', 'awaiting-approval', 'proposed', 'awaiting-approval']);
      assert.equal((await call('GET', '/api/approvals/count')).body.waiting, waitingAtStart);
      assert.equal(await inSanity(), true, 'not listed in Sanity after approval');
      assert.equal((await call('GET', `/api/cases/${caseId}`)).body.requested_suites, '');
    });
    await check('approvals: ✓ Approve makes a case with an automated test Active (it runs again)', async () => {
      assert.equal((await call('POST', '/api/approvals', { caseIds: ['SMK-LGN-02'], to: 'needs-maintenance', note: 'validation' })).status, 200);
      assert.equal((await call('POST', '/api/approvals', { caseIds: ['SMK-LGN-02'], to: 'awaiting-approval' })).status, 200);
      const r = await call('POST', '/api/approvals', { caseIds: ['SMK-LGN-02'], to: 'approve' });
      assert.deepEqual(r.body.byState, { active: 1 });
      assert.equal((await call('GET', '/api/cases/SMK-LGN-02')).body.state, 'active');
    });
    await check('approvals: Defer needs a reason, and Bring back makes the case Active again', async () => {
      assert.equal((await call('POST', '/api/approvals', { caseIds: ['SMK-LGN-02'], to: 'deferred' })).status, 400);
      assert.equal((await call('POST', '/api/approvals', { caseIds: ['SMK-LGN-02'], to: 'deferred', note: 'validation: feature deferred' })).status, 200);
      assert.equal((await call('GET', '/api/cases/SMK-LGN-02')).body.state, 'deferred');
      assert.equal((await call('POST', '/api/approvals', { caseIds: ['SMK-LGN-02'], to: 'active' })).status, 200);
      assert.equal((await call('GET', '/api/cases/SMK-LGN-02')).body.state, 'active');
    });
    await check('a manual Fail without a screenshot or recording is refused (evidence is mandatory)', async () => {
      const r = await call('POST', '/api/executions', { case_id: caseId, environment: 'US13', status: 'Fail', actual_result: 'x' });
      assert.equal(r.status, 400); assert.match(r.body.error, /screenshot or a screen recording/);
      const txt = await call('POST', '/api/executions', { case_id: caseId, environment: 'US13', status: 'Fail', actual_result: 'x', attachments: [{ name: 'notes.txt', data: 'data:text/plain;base64,eA==' }] });
      assert.equal(txt.status, 400, 'a text file was accepted as evidence');
    });
    await check('the case list has the expected result and the actual result of the latest execution', async () => {
      const exec = await call('POST', '/api/executions', { case_id: caseId, environment: 'US13', status: 'Fail', actual_result: 'An error toast appeared: "Something went wrong".', attachments: [PNG('failure.png')] });
      assert.equal(exec.status, 200, JSON.stringify(exec.body));
      const row = (await call('GET', `/api/cases?q=${caseId}`)).body.find((r) => r.case_id === caseId);
      assert.equal(row.expected, 'The leave is applied.');
      assert.equal(row.actual, 'An error toast appeared: "Something went wrong".');
      assert.equal(row.status, 'Fail');
    });
    await check('Create bug on a failed case fills steps to reproduce, expected and actual result', async () => {
      const review = (await call('GET', '/api/failures')).body.find((f) => f.case_id === caseId);
      assert.ok(review, 'the failure is not in Failed cases');
      const d = await call('POST', '/api/failures/decide', { ids: [review.id], action: 'bug' });
      assert.equal(d.status, 200, JSON.stringify(d.body));
      const bugId = (await call('GET', '/api/failures?status=all')).body.find((f) => f.id === review.id).bug_id;
      const bug = (await call('GET', `/api/bugs/${bugId}`)).body;
      assert.equal(bug.expected_result, 'The leave is applied.');
      assert.equal(bug.actual_result, 'An error toast appeared: "Something went wrong".');
      assert.match(bug.repro_steps, /Steps to reproduce/); assert.match(bug.repro_steps, /1\. Open Leave/); assert.match(bug.repro_steps, /Server: US13/);
      assert.equal(bug.evidence.length, 1, 'the screenshot is not saved with the bug');
      assert.equal(bug.evidence[0].kind, 'image');
      const file = await fetch(`${base}/api/attachments/${bug.evidence[0].id}`, { headers: { 'X-Tester': String(tester) } });
      assert.equal(file.status, 200); assert.equal(file.headers.get('content-type'), 'image/png');
    });
    await check('a retest needs proof for Reopened (the bug persists); Verified and Blocked do not', async () => {
      const bugId = (await call('GET', '/api/failures?status=all')).body.find((f) => f.case_id === caseId).bug_id;
      const r = await call('POST', `/api/bugs/${bugId}/retests`, { environment: 'US13', result: 'Reopened', actual_result: 'validation' });
      assert.equal(r.status, 400, 'Reopened without proof was saved'); assert.match(r.body.error, /proof/);
      assert.equal((await call('POST', `/api/bugs/${bugId}/retests`, { environment: 'US13', result: 'Reopened', actual_result: 'still there', attachments: [PNG('retest.png')] })).status, 200);
      assert.equal((await call('POST', `/api/bugs/${bugId}/retests`, { environment: 'US13', result: 'Blocked', actual_result: 'server down' })).status, 200);
      // (Verified without proof is checked at the end: verifying this bug here would change the ADO checks that use it)
      const bug = (await call('GET', `/api/bugs/${bugId}`)).body;
      assert.equal(bug.retests.find((x) => x.result === 'Reopened').attachments.length, 1);
    });
    const manualBug = {
      title: 'Validation: leave copy shows the wrong balance', module: 'Leave', repro_steps: '1. Open Leave\n2. Look at the balance',
      expected_result: 'Balance 4', actual_result: 'Balance 5', environment: 'US13', severity: 'High', priority: 'P1'
    };
    await check('+ Add bug: steps, expected, actual and proof are required', async () => {
      const r = await call('POST', '/api/bugs', { title: 'Only a title' });
      assert.equal(r.status, 400); assert.match(r.body.error, /Module.*Steps to reproduce.*Expected result.*Actual result/);
      const noProof = await call('POST', '/api/bugs', manualBug);
      assert.equal(noProof.status, 400); assert.match(noProof.body.error, /proof/);
    });
    await check('+ Add bug finds similar test cases to link', async () => {
      const r = await call('GET', `/api/similar-cases?title=${encodeURIComponent('Validation copy of the database is wrong')}&module=`);
      assert.equal(r.status, 200); assert.ok(r.body.some((x) => x.case_id === caseId), JSON.stringify(r.body));
    });
    await check('+ Add bug without a linked case creates its Regression test case (waits in Approvals) and keeps the proof', async () => {
      const r = await call('POST', '/api/bugs', { ...manualBug, attachments: [PNG('bug.png')] });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.caseId, `BUG-L${r.body.id}`);
      const bug = (await call('GET', `/api/bugs/${r.body.id}`)).body;
      assert.equal(bug.evidence.length, 1); assert.equal(bug.found_in_build, (await call('GET', '/api/environments')).body.find((e) => e.environment === 'US13').build.build_number);
      assert.deepEqual(bug.caseDetails.map((c) => c.case_id), [r.body.caseId]);
      const tc = (await call('GET', `/api/cases/${r.body.caseId}`)).body;
      assert.equal(tc.state, 'awaiting-approval');
      const regressionId = (await call('GET', '/api/suites')).body.find((s) => s.kind === 'Regression').id;
      assert.equal(tc.requested_suites, String(regressionId));
      assert.equal((await call('POST', '/api/approvals', { caseIds: [r.body.caseId], to: 'approve' })).status, 200);
      assert.ok((await call('GET', `/api/cases?suite=${regressionId}&q=${r.body.caseId}`)).body.some((x) => x.case_id === r.body.caseId), 'not in Regression after approval');
    });
    await check('+ Add bug linked to an existing case: no new case, the case joins Regression', async () => {
      const before = (await call('GET', '/api/cases?q=BUG-L')).body.length;
      const r = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: linked bug', link_case_id: caseId, attachments: [PNG('linked.png')] });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.caseId, caseId); assert.match(r.body.caseAction, /linked/);
      assert.equal((await call('GET', '/api/cases?q=BUG-L')).body.length, before, 'a new case was created');
      const regressionId = (await call('GET', '/api/suites')).body.find((s) => s.kind === 'Regression').id;
      assert.ok((await call('GET', `/api/cases?suite=${regressionId}&q=${caseId}`)).body.some((x) => x.case_id === caseId));
    });
    await check('Bug Retesting: Dismiss removes bugs from every list but "Dismissed"; Restore brings them back; nothing is deleted', async () => {
      const made = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: bug to dismiss', link_case_id: caseId, attachments: [PNG('dismiss.png')] });
      assert.equal(made.status, 200, JSON.stringify(made.body));
      const id = made.body.id;
      const inView = async (view) => (await call('GET', `/api/bugs?view=${view}&q=bug%20to%20dismiss`)).body.some((b) => b.id === id);
      assert.ok(await inView('all'), 'the new bug is not in All bugs');
      assert.equal((await call('POST', '/api/bugs/dismiss', {})).status, 400, 'an empty Dismiss was accepted');
      const d = await call('POST', '/api/bugs/dismiss', { ids: [id] });
      assert.equal(d.status, 200, JSON.stringify(d.body)); assert.equal(d.body.dismissed, 1);
      assert.ok(!(await inView('all')) && !(await inView('pending')) && !(await inView('new')), 'a dismissed bug is still listed');
      assert.ok(await inView('dismissed'), 'the dismissed bug is not under Dismissed');
      assert.equal((await call('GET', `/api/bugs/${id}`)).status, 200, 'the dismissed bug was deleted');
      const r = await call('POST', '/api/bugs/restore', { ids: [id] });
      assert.equal(r.body.restored, 1); assert.ok(await inView('all') && !(await inView('dismissed')), 'Restore did not bring the bug back');
    });
    await check('existing test cases are still Active (only the validation cases changed)', async () => {
      const r = await call('GET', '/api/approvals?state=active');
      assert.equal(r.body.counts.active, activeBefore, 'the number of Active cases changed');
    });
    await check('approvals: a case without an automated test cannot become Active', async () => {
      const r = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'active' });
      assert.equal(r.status, 400); assert.match(r.body.error, /no automated test/);
    });
    await check('approvals: Retire needs a reason; nothing changes without one', async () => {
      const r = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'retired' });
      assert.equal(r.status, 400); assert.match(r.body.error, /reason/);
      assert.equal((await call('GET', `/api/cases/${caseId}`)).body.state, 'approved');
    });
    await check('approvals: all or nothing when one of several cases cannot change', async () => {
      const r = await call('POST', '/api/approvals', { caseIds: [caseId, 'SMK-LGN-01'], to: 'active' });
      assert.equal(r.status, 400);
      assert.equal((await call('GET', '/api/cases/SMK-LGN-01')).body.state, 'active');
      assert.equal((await call('GET', `/api/cases/${caseId}`)).body.state, 'approved');
    });
    await check('approvals screen and report list the change', async () => {
      const list = await call('GET', '/api/approvals?state=approved');
      assert.ok(list.body.rows.some((r) => r.case_id === caseId));
      assert.ok(list.body.counts.approved >= 1);
      const report = await call('GET', '/api/report/approvals');
      assert.ok(report.body.rows.some((r) => r[1] === caseId));
    });
    await check('known test accounts: usernames only (a password is refused), listed until saved, kept next to the copy database', async () => {
      const realKnown = path.join(ROOT, 'data', 'known-accounts.json');
      const realBefore = fs.existsSync(realKnown) ? fs.readFileSync(realKnown, 'utf8') : null;
      const withSecret = await call('POST', '/api/known-accounts', { environment: 'US13', username: 'val.known@example.test', password: 'x' });
      assert.equal(withSecret.status, 400); assert.match(withSecret.body.error, /never a password/);
      assert.equal((await call('POST', '/api/known-accounts', { environment: 'US3', username: 'val.known@example.test', name: 'Validation' })).status, 200);
      const listed = (await call('GET', '/api/known-accounts')).body.accounts.find((a) => a.username === 'val.known@example.test');
      assert.deepEqual([listed?.environment, listed?.name], ['US3', 'Validation']);
      assert.ok(!/pass/i.test(JSON.stringify(listed)));
      assert.ok(fs.existsSync(path.join(dir, 'known-accounts.json')), 'the list is not next to the copy database');
      assert.equal((await call('DELETE', '/api/known-accounts?environment=US3&username=val.known%40example.test')).status, 200);
      assert.ok(!(await call('GET', '/api/known-accounts')).body.accounts.some((a) => a.username === 'val.known@example.test'));
      assert.equal(fs.existsSync(realKnown) ? fs.readFileSync(realKnown, 'utf8') : null, realBefore, 'the real known-accounts list changed');
    });
    await check('Import my logins from .env: US13/US3 login pairs only, one check each, a server that does not load skips its others, passwords never sent to the page', async () => {
      const fakePasswords = ['val-pass-admin-1', 'val-pass-refused-2', 'val-pass-down-3', 'val-pass-later-4', 'val-pass-prod-5', 'val-pass-e2e-6'];
      fs.writeFileSync(path.join(dir, 'fake.env'), [
        'US3_ADMIN_USER=val.admin@example.test', `US3_ADMIN_PASSWORD=${fakePasswords[0]}`,
        'US3_EMPLOYEE_USER=val.refused@example.test', `US3_EMPLOYEE_PASSWORD=${fakePasswords[1]}`,
        'US3_QAADMIN_USER=val.admin@example.test', `US3_QAADMIN_PASSWORD=${fakePasswords[0]}`,      // the same login twice: checked once
        'US13_ADMIN_USER=val.down@example.test', `US13_ADMIN_PASSWORD=${fakePasswords[2]}`,
        'US13_EMPLOYEE_USER=val.later@example.test', `US13_EMPLOYEE_PASSWORD=${fakePasswords[3]}`,
        'US13_MANAGER_USER=val.nopassword@example.test',                                            // no password: not a pair
        'PRODUCTION_ADMIN_USER=val.prod@example.test', `PRODUCTION_ADMIN_PASSWORD=${fakePasswords[4]}`,
        'E2E_HR_USER=val.e2e@example.test', `E2E_HR_PASSWORD=${fakePasswords[5]}`].join('\n'));
      const started = await call('POST', `/api/testers/${tester}/import-env`, {});
      assert.equal(started.status, 200, JSON.stringify(started.body));
      let job = started.body;
      for (let i = 0; i < 40 && job.status !== 'done'; i++) { await new Promise((r) => setTimeout(r, 250)); job = (await call('GET', `/api/testers/${tester}/import-env`)).body; }
      const st = Object.fromEntries(job.items.map((x) => [`${x.environment} ${x.username}`, x.status]));
      assert.deepEqual(st, {
        'US13 val.down@example.test': 'server down', 'US13 val.later@example.test': 'skipped',
        'US3 val.admin@example.test': 'saved', 'US3 val.refused@example.test': 'not saved'
      });
      const seen = JSON.stringify(started.body) + JSON.stringify(job);
      assert.ok(!fakePasswords.some((p) => seen.includes(p)) && !/"password"\s*:/i.test(seen), 'a password reached the page');
      const mine = (await call('GET', '/api/testers')).body.find((t) => t.id === tester).accounts;
      assert.deepEqual(mine.map((a) => `${a.environment} ${a.username} ${a.check_status}`), ['US3 val.admin@example.test ok']);
      const again = await call('POST', `/api/testers/${tester}/import-env`, {});
      assert.equal(again.body.items.find((x) => x.username === 'val.admin@example.test').status, 'already saved');
      for (let i = 0; i < 40 && (await call('GET', `/api/testers/${tester}/import-env`)).body.status !== 'done'; i++) await new Promise((r) => setTimeout(r, 250));
    });
    await check('Paste welcome e-mails: server from each URL (www. too), Staafin / Production / no password listed but never checked, organisation shown, nothing secret sent back', async () => {
      const secrets = ['m4il/One+1', 'm4ilTwo2', 'st4afin3', 'pr0d4'];
      const mail = (name, url, user, pass) => `Dear ${name},\n\nYour HRMNest account is active now. Please find your login information below.\n\nURL : ${url}\nUsername : ${user}\n${pass ? `Password : ${pass}\n` : ''}`;
      const text = [mail('Val One', 'https://us3-test.hrmnest.com/app', 'val.mail1@example.test', secrets[0]),
      mail('Val Two', 'https://www.us13.hrmnest.com/app', 'val.mail2@example.test', secrets[1]),
      mail('Val Staafin', 'https://test.staafin.com/app', 'val.staafin@example.test', secrets[2]),
      mail('Val Prod', 'https://hrmnest.com/app', 'val.prod@example.test', secrets[3]),
      mail('Val NoPass', 'https://us3-test.hrmnest.com/app', 'val.nopass@example.test', ''),
      mail('Val One again', 'https://us3-test.hrmnest.com/app', 'val.mail1@example.test', secrets[0])].join('\n\t\n');
      assert.equal((await call('POST', `/api/testers/${tester}/import-mails`, { text: 'hello' })).status, 400);
      const started = await call('POST', `/api/testers/${tester}/import-mails`, { text });
      assert.equal(started.status, 200, JSON.stringify(started.body));
      let job = started.body;
      for (let i = 0; i < 40 && job.status !== 'done'; i++) { await new Promise((r) => setTimeout(r, 250)); job = (await call('GET', `/api/testers/${tester}/import-env`)).body; }
      const st = Object.fromEntries(job.items.map((x) => [x.username, `${x.environment} ${x.status} ${x.organisation}`.trim()]));
      assert.deepEqual(st, {
        'val.mail1@example.test': 'US3 saved validation', 'val.mail2@example.test': 'US13 saved validation',
        'val.staafin@example.test': '— skipped', 'val.prod@example.test': '— skipped', 'val.nopass@example.test': 'US3 skipped'
      });
      assert.match(job.items.find((x) => x.username === 'val.staafin@example.test').message, /Staafin/);
      assert.match(job.items.find((x) => x.username === 'val.prod@example.test').message, /Production/);
      const seen = JSON.stringify(started.body) + JSON.stringify(job);
      assert.ok(!secrets.some((p) => seen.includes(p)), 'a pasted password reached the page');
      const mine = (await call('GET', '/api/testers')).body.find((t) => t.id === tester).accounts;
      assert.ok(mine.some((a) => a.username === 'val.mail2@example.test' && a.environment === 'US13' && a.tenant === 'validation' && a.display_name === 'Validation'));
    });
    await check('logins from different organisations may be used together (the tester picks; nothing is refused for it)', async () => {
      const { DatabaseSync } = require('node:sqlite');
      const copy = new DatabaseSync(path.join(dir, 'testlab.db'));
      let otherId;
      try {
        otherId = copy.prepare("INSERT INTO hrm_accounts (user_id, environment, username, password_enc, hrm_role, tenant, display_name, check_status, check_message, checked_at) VALUES (?, 'US3', 'val.other.org@example.test', 'not-a-real-secret', 'Employee', 'otherorg', 'Other', 'ok', 'validation row', datetime('now'))").run(tester).lastInsertRowid;
      } finally { copy.close(); }
      const orgs = [...new Set((await call('GET', '/api/testers')).body.find((t) => t.id === tester).accounts.filter((a) => a.environment === 'US3').map((a) => a.tenant))];
      assert.ok(orgs.length >= 2, `only ${orgs.join(', ')}`);
      // an Employee of "otherorg" with an Admin of "validation": the run is NOT refused for the mix — it stops
      // later for another reason (this made-up row has no real encrypted password, and no such case exists),
      // so nothing starts and HRMNest is never touched
      const r = await call('POST', '/api/run', { env: 'us3', caseIds: ['NO-SUCH-CASE-VAL'], employeeAccountId: Number(otherId) });
      assert.notEqual(r.status, 200);
      assert.doesNotMatch(String(r.body.error || ''), /organisation|not one of your saved logins/i, 'the mix of organisations was refused');
      assert.deepEqual((await call('GET', '/api/runs')).body, [], 'a run started');
    });
    // Tester's decision, 3-Dec-2026: a run with only one of the two Run-as logins starts; Test Lab says beforehand about
    // how many cases sign in with the missing one (server/caseLogins.js)
    await check('which Run-as login each case signs in with is read from its spec (own helpers, hooks inside a describe, the Run-as employee\'s facts)', () => {
      const { caseLoginReader } = require('../server/caseLogins');
      const text = [
        "const NAME = employeeFact('NAME');",
        "async function openAsEmployee(page) { await signIn(page, 'employee'); }",
        "test('VAL-A-001 admin only', async ({ page }) => { await signIn(page, 'qaAdmin'); });",
        "test.describe('needs the employee', () => {",
        "  test.beforeAll(() => { test.skip(!hasAccount('EMPLOYEE'), 'no Employee login'); });",
        "  test('VAL-A-002 inside', async ({ page }) => { await signIn(page, 'admin'); });",
        '});',
        "test('VAL-A-003 helper', async ({ page }) => { await openAsEmployee(page); });",
        "test('VAL-A-004 facts', async ({ page }) => { expect(NAME).toBeTruthy(); });",
        "test('VAL-A-005 none', async () => {});",
      ].join('\n');
      const roles = caseLoginReader(text);
      const of = (id) => roles(text.indexOf(`test('${id}`));
      assert.deepEqual(of('VAL-A-001'), ['admin']);
      assert.deepEqual(of('VAL-A-002'), ['admin', 'employee']);
      assert.deepEqual(of('VAL-A-003'), ['employee']);
      assert.deepEqual(of('VAL-A-004'), ['employee']);
      assert.deepEqual(of('VAL-A-005'), []);
      const cases = require('../server/routes/automation').readAutomatedCases();
      const by = (id) => (cases.find((c) => c.id === id) || {}).signsInAs;
      assert.deepEqual(by('SMK-LV-01'), ['employee']);
      assert.deepEqual(by('SMK-NAV-01'), ['admin']);
    });
    // Tester's report, 1-Dec-2026: US3 runs still signed in to an old organisation from .env
    await check('a run with the tester\'s saved logins uses only those: other .env logins of that server are blanked (so .env cannot fill them again); other servers untouched', () => {
      const { onlyTesterLogins } = require('../server/runLogins');
      const env = {
        US3_ADMIN_USER: 'old.admin@x.test', US3_ADMIN_PASSWORD: 'x', US3_ADMIN_2_USER: 'old.admin2@x.test', US3_ADMIN_2_PASSWORD: 'x',
        US3_QAADMIN_USER: 'old.qa@x.test', US3_QAADMIN_PASSWORD: 'x', US3_MANAGER_USER: 'old.mgr@x.test', US3_MANAGER_PASSWORD: 'x',
        US3_EMPLOYEE_NAME: 'kept fact', US13_ADMIN_USER: 'us13@x.test', US13_ADMIN_PASSWORD: 'x'
      };
      const tester = { US3_ADMIN_USER: 'mine@x.test', US3_ADMIN_PASSWORD: 'p', US3_QAADMIN_USER: 'mine@x.test', US3_QAADMIN_PASSWORD: 'p' };
      const child = { ...env, ...tester };
      const blanked = onlyTesterLogins(child, 'us3', tester);
      assert.deepEqual(blanked.sort(), ['US3_ADMIN_2_USER', 'US3_MANAGER_USER']);
      assert.equal(child.US3_ADMIN_USER, 'mine@x.test'); assert.equal(child.US3_QAADMIN_USER, 'mine@x.test');
      assert.equal(child.US3_ADMIN_2_USER, ''); assert.equal(child.US3_ADMIN_2_PASSWORD, ''); assert.equal(child.US3_MANAGER_PASSWORD, '');
      assert.ok(Object.prototype.hasOwnProperty.call(child, 'US3_MANAGER_USER'), 'removed instead of blanked: .env would fill it again');
      assert.equal(child.US3_EMPLOYEE_NAME, 'kept fact'); assert.equal(child.US13_ADMIN_USER, 'us13@x.test');
      // no saved login for the server: .env as before
      const plain = { ...env };
      assert.deepEqual(onlyTesterLogins(plain, 'us3', {}), []); assert.equal(plain.US3_MANAGER_USER, 'old.mgr@x.test');
    });
    await check('a failure keeps who the run signed in as, per role, with each login\'s organisation (no password)', async () => {
      const folder = 'us3_2026-12-01T09-00-00';
      fs.mkdirSync(path.join(reportsDir, folder), { recursive: true });
      const logins = [{ role: 'Admin (Owner)', username: 'val.admin.a@example.test', name: 'Val A', organisation: 'orga', source: 'saved login' },
      { role: 'Employee', username: 'val.emp.b@example.test', name: 'Val B', organisation: 'orgb', source: 'saved login' },
      { role: 'QA organisation · Admin', username: 'val.qa@example.test', name: '', organisation: '', source: '.env' }];
      fs.writeFileSync(path.join(reportsDir, folder, 'summary.json'), JSON.stringify({
        environment: 'US3', build: 'not read', phase: 'Smoke', logins,
        started: '2026-12-01T09:00:00.000Z', finished: '2026-12-01T09:00:20.000Z', overall: 'failed',
        tests: [{ id: 'SMK-LGN-03', name: 'x', status: 'Failed', actual: 'Leave already applied on the date', failureType: 'Test-data issue (to confirm)', durationSec: 5, steps: [], screenshot: '', video: '' }]
      }));
      let review;
      for (let i = 0; i < 40 && !review; i++) {
        await new Promise((res) => setTimeout(res, 250));
        review = (await call('GET', '/api/failures')).body.find((f) => f.case_id === 'SMK-LGN-03' && f.run_id === folder);
      }
      assert.ok(review, 'the failure did not reach Failed cases');
      const kept = JSON.parse(review.run_logins);
      assert.deepEqual(kept.map((l) => `${l.role}|${l.username}|${l.organisation}|${l.source}`),
        ['Admin (Owner)|val.admin.a@example.test|orga|saved login', 'Employee|val.emp.b@example.test|orgb|saved login', 'QA organisation · Admin|val.qa@example.test||.env']);
      assert.ok(!/password/i.test(review.run_logins));
      // Create bug: the bug remembers the data it was found with (the retest can use the same data — tester's choice)
      assert.equal((await call('POST', `/api/failures/${review.id}/evidence`, { attachments: [PNG('found.png')] })).status, 200);
      const d = await call('POST', '/api/failures/decide', { ids: [review.id], action: 'bug' });
      assert.equal(d.status, 200, JSON.stringify(d.body));
      const bugId = d.body.results[0].bugId;
      const bug = (await call('GET', `/api/bugs/${bugId}`)).body;
      assert.deepEqual(JSON.parse(bug.found_logins).map((l) => `${l.role}|${l.organisation}`), ['Admin (Owner)|orga', 'Employee|orgb', 'QA organisation · Admin|']);
      assert.ok((await call('GET', '/api/bugs')).body.find((b) => b.id === bugId)?.found_logins, 'the bug list does not carry the data it was found with');
    });
    await check('bug report template: every field in the team\'s order; Feature / Browser / Remarks saved; Reported By and Date filled; copy text', async () => {
      const r = await call('POST', '/api/bugs', {
        title: 'Validation: early check-in is not blocked', module: 'Attendance', feature: 'Employee Check-in', browser: 'Chrome',
        remarks: 'validation remark', repro_steps: '1. Login as Admin.\n2. Enable Block Early Check-in.', expected_result: 'Check-in refused', actual_result: 'Check-in allowed',
        severity: 'High', priority: 'P1', environment: 'US13', attachments: [PNG('template.png')]
      });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const rep = (await call('GET', `/api/bugs/${r.body.id}/report`)).body;
      assert.deepEqual(rep.fields.map((x) => x.label), ['Bug ID', 'Module', 'Feature', 'Bug Summary', 'Steps to Reproduce', 'Expected Result', 'Actual Result',
        'Severity', 'Priority', 'Environment', 'Build', 'Browser', 'Status', 'Reported By', 'Reported Date', 'Attachment/Link', 'Remarks']);
      const v = Object.fromEntries(rep.fields.map((x) => [x.label, x.value]));
      assert.equal(v['Bug ID'], `L${r.body.id}`); assert.equal(v.Feature, 'Employee Check-in'); assert.equal(v.Browser, 'Chrome'); assert.equal(v.Environment, 'US13');
      assert.equal(v['Steps to Reproduce'], '1. Login as Admin.\n2. Enable Block Early Check-in.');
      assert.match(v['Reported By'], /^Validation/); assert.match(v['Reported Date'], /^\d\d-\d\d-\d{4}$/); assert.equal(v.Remarks, 'validation remark');
      assert.match(rep.text, /^Bug ID: L\d+\nModule: Attendance\nFeature: Employee Check-in\nBug Summary: Validation: early check-in is not blocked\nSteps to Reproduce:\n\n1\. Login as Admin\./);
      assert.equal((await call('PUT', `/api/bugs/${r.body.id}/report`, { feature: 'Check-in', browser: 'Edge', remarks: '' })).status, 200);
      const v2 = Object.fromEntries((await call('GET', `/api/bugs/${r.body.id}/report`)).body.fields.map((x) => [x.label, x.value]));
      assert.deepEqual([v2.Feature, v2.Browser, v2.Remarks], ['Check-in', 'Edge', '']);
    });
    // Tester's rule (1-Dec-2026): the failed case stays in its own section; the bug's regression case goes to Regression
    await check('Create bug: the failed Smoke case stays in Smoke; the bug\'s new regression case waits for approval as Regression; Verified never moves the original', async () => {
      const suites = (await call('GET', '/api/suites')).body;
      const regId = suites.find((s) => s.kind === 'Regression').id;
      const inRegression = async (id) => (await call('GET', `/api/cases?suite=${regId}&q=${id}`)).body.some((x) => x.case_id === id);
      const smoke = (await call('GET', '/api/options')).body.cases.find((c) => c.phase === 'smoke' && !(c.phases || []).includes('regression'));
      assert.ok(smoke, 'no Smoke case outside Regression to use');
      const folder = 'us13_2026-12-01T11-00-00';
      fs.mkdirSync(path.join(reportsDir, folder), { recursive: true });
      fs.writeFileSync(path.join(reportsDir, folder, 'summary.json'), JSON.stringify({
        environment: 'US13', build: 'not read', phase: 'Smoke', started: '2026-12-01T11:00:00.000Z',
        finished: '2026-12-01T11:00:20.000Z', overall: 'failed', totals: { passed: 0, failed: 1, skipped: 0 },
        tests: [{ id: smoke.id, name: 'x', status: 'Failed', actual: 'validation failure', failureType: 'Application defect (to confirm)', durationSec: 3, steps: [], screenshot: '', video: '' }]
      }));
      let review;
      for (let i = 0; i < 40 && !review; i++) { await new Promise((res) => setTimeout(res, 250)); review = (await call('GET', '/api/failures')).body.find((f) => f.case_id === smoke.id && f.run_id === folder); }
      assert.ok(review, 'the failure did not reach Failed cases');
      assert.equal((await call('POST', `/api/failures/${review.id}/evidence`, { attachments: [PNG('rule.png')] })).status, 200);
      const similar = (await call('GET', `/api/failures/${review.id}/similar`)).body;
      assert.ok(!similar.some((c) => c.case_id === smoke.id), 'the failed case itself was suggested');
      const d = (await call('POST', '/api/failures/decide', { ids: [review.id], action: 'bug', regression: { [review.id]: 'new' } })).body.results[0];
      assert.ok(d.bugId && d.regressionCase, JSON.stringify(d));
      assert.equal(await inRegression(smoke.id), false, 'the failed Smoke case was added to Regression');
      const newCase = (await call('GET', `/api/cases/${d.regressionCase}`)).body;
      assert.equal(newCase.state, 'awaiting-approval'); assert.ok(String(newCase.requested_suites).split(',').includes(String(regId)), 'the new case is not a Regression case');
      const bug = (await call('GET', `/api/bugs/${d.bugId}`)).body;
      assert.deepEqual([...bug.cases].sort(), [smoke.id, d.regressionCase].sort());
      const v = await call('POST', `/api/bugs/${d.bugId}/retests`, { environment: 'US13', result: 'Verified', actual_result: 'fixed' });
      assert.equal(v.status, 200, JSON.stringify(v.body));
      assert.ok(v.body.regression.some((o) => o.caseId === smoke.id && /stays in its own section/.test(o.action)), JSON.stringify(v.body.regression));
      assert.equal(await inRegression(smoke.id), false, 'Verified moved the original case into Regression');
    });
    await check('Record steps: the forms are understood, and a "Recorded" result is stored as Recorded — never a failure', async () => {
      const { parseStep } = require('../utils/caseSteps');
      for (const l of ['Record the last message as "result"', 'Record "Spots" of the row with "QA X" as "spots"', 'Record the row with "QA X" as "row"',
        'Record the "Shift Code" field as "code"', 'Record the loaded "attendance_report" data for "QA PSTDay" field "hours" as "hours"',
        'Record whether "(+1)" is visible as "plus one"', 'Record whether the "Check In" button is enabled as "check in"']) {
        const p = parseStep(l); assert.ok(p.ok && p.action === 'record', `not understood: ${l}`);
      }
      const smoke = (await call('GET', '/api/options')).body.cases.find((c) => c.phase === 'smoke');
      const folder = 'us13_2026-12-01T12-00-00';
      fs.mkdirSync(path.join(reportsDir, folder), { recursive: true });
      fs.writeFileSync(path.join(reportsDir, folder, 'summary.json'), JSON.stringify({ environment: 'US13', build: 'not read', phase: 'Smoke', started: '2026-12-01T12:00:00.000Z',
        finished: '2026-12-01T12:00:20.000Z', overall: 'passed', totals: { passed: 0, failed: 0, skipped: 0, recorded: 1 },
        tests: [{ id: smoke.id, name: 'x', status: 'Recorded', actual: 'All 3 steps done; every check passed. Recorded – awaiting ruling: result = "Saved".', failureType: '', durationSec: 3, steps: [], screenshot: '', video: '' }] }));
      let exec;
      for (let i = 0; i < 40 && !exec; i++) {
        await new Promise((res) => setTimeout(res, 250));
        exec = (await call('GET', `/api/cases/${smoke.id}`)).body.executions?.find((e) => e.run_id === folder);
      }
      assert.ok(exec, 'the recorded result was not stored');
      assert.equal(exec.status, 'Recorded');
      assert.ok(/awaiting ruling: result = "Saved"/.test(exec.actual_result), exec.actual_result);
      assert.ok(!(await call('GET', '/api/failures')).body.some((f) => f.case_id === smoke.id && f.run_id === folder), 'a Recorded result reached Failed cases');
    });
    await check('a case LISTED in Regression runs in Regression runs too (not only cases tagged @regression)', async () => {
      const regId = (await call('GET', '/api/suites')).body.find((s) => s.kind === 'Regression').id;
      const smoke = (await call('GET', '/api/options')).body.cases.find((c) => c.phase === 'smoke' && !(c.phases || []).includes('regression'));
      assert.equal((await call('POST', `/api/suites/${regId}/cases`, { case_ids: [smoke.id], reason: 'validation' })).status, 200);
      const after = (await call('GET', '/api/options')).body.cases.find((c) => c.id === smoke.id);
      assert.ok(after.phases.includes('regression') && after.phases.includes('smoke'), JSON.stringify(after.phases));
      assert.equal((await call('DELETE', `/api/suites/${regId}/cases/${smoke.id}`)).status, 200);
    });
    await check('a malformed address or cookie is refused (400) and never stops Test Lab', async () => {
      for (const u of ['/x%ZZ.js', '/api/bugs/%E0', '/reports/%E0', '/api/cases/%E0%A4']) {
        assert.equal((await call('GET', u)).status, 400, `${u} was not refused`);
      }
      const odd = await fetch(base + '/api/reports', { headers: { Cookie: 'other=%E0', 'X-Tester': String(tester) } });
      assert.equal(odd.status, 200, 'an odd cookie from another app broke the request');
      assert.equal((await call('GET', '/api/reports')).status, 200, 'Test Lab stopped');
    });
    await check('run report files (traces, HTML report) are refused to a Guest who picked no tester; the picked tester gets them (header or cookie)', async () => {
      const folder = 'us13_2026-12-01T08-00-00';
      fs.mkdirSync(path.join(reportsDir, folder, 'artifacts'), { recursive: true });
      fs.writeFileSync(path.join(reportsDir, folder, 'artifacts', 'trace.zip'), 'made-up trace');
      const url = `${base}/reports/${folder}/artifacts/trace.zip`;
      assert.equal((await fetch(url)).status, 401, 'a Guest got a trace');
      assert.equal((await fetch(url, { headers: { 'X-Tester': String(tester) } })).status, 200);
      const viaCookie = await fetch(url, { headers: { Cookie: `tl_tester=${tester}` } });
      assert.equal(viaCookie.status, 200, 'a plain link from the page (cookie) was refused');
      assert.equal(await viaCookie.text(), 'made-up trace');
      assert.equal((await fetch(`${base}/reports/..%2f..%2fpackage.json`, { headers: { 'X-Tester': String(tester) } })).status, 404, 'a file outside reports was served');
    });
    await check('Stop names its run: a page without a run, or with a run that is not going, stops nothing', async () => {
      assert.equal((await call('POST', '/api/stop', {})).status, 404);
      assert.equal((await call('POST', '/api/stop', { runId: 'us13_no-such-run' })).status, 404);
    });
    await check('settings: wrong values are refused, right ones saved', async () => {
      assert.equal((await call('PUT', '/api/settings', { 'network.share': 'maybe' })).status, 400);
      assert.equal((await call('PUT', '/api/settings', { 'network.share': 'off' })).status, 200);
    });
    await check('runs that must not start are refused before anything starts', async () => {
      assert.equal((await call('POST', '/api/run', { env: 'nowhere' })).status, 400);
      assert.equal((await call('POST', '/api/run', { env: 'production', phases: ['smoke'] })).status, 403);
      assert.equal((await call('POST', '/api/run', { env: 'us13', caseIds: [caseId] })).status, 400);
      assert.deepEqual((await call('GET', '/api/runs')).body, []);
    });
    // Runs screen, live (1-Dec-2026): the server sends the run list instead of the page asking every 2 s
    await check('Runs screen: the live run list (server-sent events) sends the list at once, then stays quiet while nothing runs', async () => {
      const ctrl = new AbortController();
      const res = await fetch(base + '/api/runs/stream', { headers: { 'X-Tester': String(tester), 'X-Env': 'US13' }, signal: ctrl.signal });
      try {
        assert.equal(res.status, 200);
        assert.match(res.headers.get('content-type'), /text\/event-stream/);
        const reader = res.body.getReader(); const dec = new TextDecoder();
        let text = '';
        while (!/\n\n/.test(text.replace(/^retry: \d+\n/, ''))) text += dec.decode((await reader.read()).value);
        assert.deepEqual(JSON.parse(text.match(/^data: (.*)$/m)[1]), [], 'the first message is not the run list');
        const more = await Promise.race([reader.read().then(() => 'sent'), new Promise((r) => setTimeout(r, 2500)).then(() => 'quiet')]);
        assert.equal(more, 'quiet', 'something was sent while nothing runs');
      } finally { ctrl.abort(); }
    });
    // Step runner (tester's decision, 30-Nov-2026): a case written in Test Lab runs from its own steps;
    // whatever the run cannot follow is pointed out to the tester
    const stepId = `SAN-VAL-S${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const goodSteps = '1. Sign in as Employee\n2. Open Leave → Apply Leave\n3. Choose "Casual Leave" in the "Leave Type" field\n4. Click the "Submit" button\n5. Check that "Leave submitted" is visible';
    await check('step runner: what a written case\'s steps miss is pointed out (live while writing, and on the case)', async () => {
      const bad = await call('POST', '/api/step-check', { steps: '1. Sign in as Employee\n2. Click Submit', expected: 'Toast "Leave submitted"' });
      assert.equal(bad.body.ready, false);
      assert.equal(bad.body.problems[0].step, 2); assert.match(bad.body.problems[0].message, /double quotes/);
      assert.ok(bad.body.problems.some((p) => /No check step/.test(p.message) && /Leave submitted/.test(p.hint)), JSON.stringify(bad.body.problems));
      assert.equal((await call('POST', '/api/step-check', { steps: goodSteps, expected: 'Leave submitted' })).body.ready, true);
      assert.equal((await call('GET', `/api/cases/${caseId}`)).body.autoRun.ready, false);
      assert.equal((await call('GET', '/api/cases/SMK-LGN-01')).body.autoRun.hasSpec, true);
    });
    // Tester, 1-Dec-2026: "we can't always wait for IST" — attendance follows the employee's branch time zone
    await check('clock steps: "Set the … branch time to …" and "Move the Employee to the … branch" are understood; the zone picked has that time now, never going back a day', () => {
      const { parseStep } = require('../utils/caseSteps');
      const { pickZone, restoreGoesBack } = require('../utils/branchTime');
      assert.deepEqual((({ action, branch, time }) => ({ action, branch, time }))(parseStep('Set the "QA IST" branch time to "8:30"')), { action: 'branchTime', branch: 'QA IST', time: '08:30' });
      assert.equal(parseStep('Move the Employee to the "QA IST" branch').action, 'moveEmployee');
      assert.equal(parseStep('Set the "QA IST" branch time to "24:10"').ok, false);
      // icons, greyed-out controls, one row's value, waits in minutes (1-Dec-2026)
      assert.deepEqual((({ action, icon, within }) => ({ action, icon, within }))(parseStep('Click the "pencil" icon in the row with "Mshift"')), { action: 'clickIcon', icon: 'pencil', within: 'Mshift' });
      assert.equal(parseStep('Click the "Submit" button').action, 'click');
      assert.equal(parseStep('Check that the "Generate" button is disabled').enabled, false);
      assert.equal(parseStep('Check that "Cycle Length" is enabled').enabled, true);
      assert.equal(parseStep('Check that the row with "Hshift" does not show "06:00"').present, false);
      assert.equal(parseStep('Wait 10 minutes').seconds, 600);
      // long waits up to 4 hours (2-Dec-2026), exact branch-clock waits, rows, card numbers, sums and comparisons
      assert.equal(parseStep('Wait 90 minutes').seconds, 5400); assert.equal(parseStep('Wait 241 minutes').ok, false);
      assert.deepEqual((({ action, branch, time }) => ({ action, branch, time }))(parseStep('Wait until the "QA IST" branch time is "23:05"')), { action: 'waitBranchTime', branch: 'QA IST', time: '23:05' });
      assert.equal(parseStep('Check that "2" rows show "QA ISTVariable"').action, 'countRows');
      assert.deepEqual((({ action, why }) => ({ action, why }))(parseStep('This case needs the tester\'s yes: switches on night shifts')), { action: 'needsYes', why: 'switches on night shifts' });
      // general forms (2-Dec-2026): confirmations by role, conditions, named zones, lists, sums, profile menu, dates
      assert.equal(parseStep('Confirm the dialog').which, 'confirm');
      assert.equal(parseStep('Cancel the dialog').which, 'cancel');
      const iff = parseStep('If the last message contains "Success, saved", click the 2nd icon in the row with "QA X"');
      assert.equal(iff.action, 'conditional'); assert.equal(iff.cond.action, 'checkMessage'); assert.equal(iff.step.action, 'clickRowIcon');
      assert.equal(parseStep('If "Delete" is visible').ok, false, 'a condition needs a step after the comma');
      assert.equal(parseStep('Set the "QA UK" branch time zone to "Europe/London"').action, 'branchZone');
      assert.equal(parseStep('Record the options of the "Employee" field as "offered"').what, 'options');
      assert.equal(parseStep('Remember the sum of the "Hours" column of the rows with "QA" as "h"').action, 'rememberSum');
      // round 5: cells, calendar days, windows, width, drag, times, paging, branch date
      assert.equal(parseStep('Enter "02:00" in the row with "Human development" under "{today:timesheet}"').action, 'enterCell');
      assert.equal(parseStep('Check that the calendar day "{today:dd}" shows "Casual Leave"').action, 'checkDay');
      assert.equal(parseStep('Open a second window').which, 2);
      assert.equal(parseStep('Switch to the first window').which, 1);
      assert.equal(parseStep('Set the window width to "400"').width, 400);
      assert.equal(parseStep('Drag "QA A" to "Monday"').action, 'drag');
      assert.equal(parseStep('Go to the next page').dir, 'next');
      assert.equal(parseStep('Remember the "QA IST" branch date as "D"').action, 'branchDate');
      // round 6: page address, box after a label, rows on every page, downloads, bare offsets
      assert.equal(parseStep('Remember the page address as "url"').action, 'rememberUrl');
      assert.equal(parseStep('Open {url}', new Set(['url'])).action, 'open');
      assert.equal(parseStep('Enter "9876543210" in the box after "Country selector"').action, 'enterAfter');
      assert.equal(parseStep('Remember the number of rows with "Unapproved" on every page as "n"').action, 'rowsAllPages');
      assert.equal(parseStep('Download the file with the "Export" button').action, 'download');
      assert.equal(parseStep('Check that the downloaded file name contains ".csv"').name, true);
      assert.equal(require('../utils/branchTime').offsetOf('+07:00'), 420);
      assert.equal(require('../utils/branchTime').offsetOf('-08:00'), -480);
      assert.equal(require('../utils/caseSteps').fillPlaceholders('{today:dd}|{today:timesheet}|{D+1:text}', new Date(2026, 11, 2), '1', { d: '30/11/2026' }), '02|DEC 02 WED|Tue Dec 01 2026');
      assert.equal(parseStep('Open the profile menu').action, 'profileMenu');
      // round 7 (2-Dec-2026): week labels "29 Nov 2026 - 5 Dec 2026"; a {data:…} date with days and a format
      assert.equal(require('../utils/caseSteps').fillPlaceholders('{sunday-7:d mon yyyy} - {sunday-1:d mon yyyy}|{monday-14:timesheet}|{data:Day+3:dd}|{data:Day:d mon yyyy}|{data:Day (row)}|{data:Name}', new Date(2026, 11, 2), '1', {}, { day: '25/11/2026', 'day (row)': 'Wed Nov 25 2026', name: 'QA x' }),
        '29 Nov 2026 - 5 Dec 2026|NOV 23 MON|28|25 Nov 2026|Wed Nov 25 2026|QA x');
      assert.deepEqual(require('../utils/caseSteps').dataKeys('{data:Day:d mon yyyy} {data:Day-2} {data:Variable two-shift day (row)}'), ['Day', 'Variable two-shift day (row)']);
      assert.equal(parseStep('Click the "angle-left" icon').action, 'clickIcon');
      // round 8: a new employee made by a case — options parsed, unknown option refused, the tester's yes required first
      const ne = parseStep('Add a new employee as "J" with branch "{data:IST branch}", joining date "{today}" and shift type "Variable"');
      assert.deepEqual([ne.action, ne.name, ne.branch, ne.join, ne.shiftType], ['newEmployee', 'J', '{data:IST branch}', '{today}', 'Variable']);
      assert.equal(parseStep('Add a new employee as "J" with colour "red"').ok, false);
      const cs8 = require('../utils/caseSteps');
      assert.equal(cs8.readiness({ steps: '1. Sign in as Admin\n2. Add a new employee as "J"\n3. Check that "{J}" is visible', expected: 'x' }).ready, false);
      assert.equal(cs8.readiness({ steps: '1. This case needs the tester\'s yes: adds an employee\n2. Sign in as Admin\n3. Add a new employee as "J"\n4. Check that "{J email}" is visible', expected: 'x' }).ready, true);
      const wed = new Date(2026, 11, 2);
      assert.equal(require('../utils/caseSteps').fillPlaceholders('{saturday}|{today:weekday}|{month-start}|{last-month-end}|{today+1:dd mon yyyy}', wed), '05/12/2026|Wednesday|01/12/2026|30/11/2026|03 Dec 2026');
      assert.equal(parseStep('Remember the number in the "Remaining Leave" card as "left"').action, 'rememberCardNumber');
      assert.equal(parseStep('Calculate "3 - 0.33" as "after"').action, 'calculate');
      assert.equal(parseStep('Check that "4" is greater than "3"').op, 'is greater than');
      // "Finally:" — the put-back steps after it always run (also numbered, e.g. "9. Finally:")
      const { readiness } = require('../utils/caseSteps');
      const fin = readiness({ expected: 'x', steps: '1. Sign in as Admin\n2. Check that "A" is visible\nFinally:\n3. Click the "Update" button\n4. Finally' });
      assert.equal(fin.ready, true); assert.deepEqual(fin.steps.map((s) => s.action), ['signIn', 'checkText', 'finally', 'click', 'finally']);
      // switches by label, the nth of same-named fields, type-to-choose, remembered values, loaded data, upload, named sign-in
      const act = (l) => parseStep(l, new Set(['h'])).action;
      assert.equal(act('Tick the "Enable night shifts" box'), 'setToggle'); assert.equal(parseStep('Switch off the "X" switch').on, false);
      assert.equal(act('Check that the "Enable night shifts" switch is on'), 'checkToggle');
      assert.equal(parseStep('Pick the date "{today}" in the 2nd "Pick a Date" field').nth, 1);
      assert.equal(act('Search for "Neeraja ann" in the "Employee" field and choose it'), 'searchChoose');
      assert.equal(act('Remember the "Hours Worked" of the row with "Neeraja ann" as "h"'), 'remember');
      assert.equal(act('Check that the "Total Hours" of the row with "Neeraja ann" shows "{h}"'), 'checkCell');
      assert.equal(act('Check that the loaded "branches" data contains ""time_zone":"+07:00""'), 'checkData');
      assert.equal(act('Upload attendance for "Neeraja ann" with ID "772" on "{today}" from "09:00" to "17:00" in the "QA UK" branch'), 'uploadAttendance');
      assert.equal(parseStep('Sign in as "QA ISTVariable"').name, 'QA ISTVariable'); assert.equal(act('Sign in as Admin'), 'signIn');
      // steps built on the shift / leave page objects (1-Dec-2026)
      const t = parseStep('Pick the time "9:00" in the 2nd "Pick a Time" field'); assert.equal(t.action, 'pickTime'); assert.equal(t.time, '09:00'); assert.equal(t.nth, 1);
      assert.equal(parseStep('Allocate the "QA IST Morning" shift to "QA ISTVariable" on "{today+2}"').mustSucceed, true);
      assert.equal(parseStep('Try to allocate the "QA One Spot" shift to "QA ISTVariable" on "{today+2}"').mustSucceed, false);
      assert.equal(parseStep('Check that "QA ISTVariable" is not offered for the "QA IST Morning" shift on "{today+2}"').offered, false);
      assert.equal(act('Check that the last message contains "Allocation Added Successfully"'), 'checkMessage');
      assert.equal(parseStep('Show the "Unapproved" leaves in Leave Status').status, 'Unapproved'); assert.equal(parseStep('Show the leaves of every status in Leave Status').status, 'all');
      // a remembered value only counts after the step that remembers it
      const order = readiness({ expected: 'x', steps: '1. Check that the row with "A" shows "{h}"\n2. Remember the "B" field as "h"\n3. Check that the row with "C" shows "{h}"' });
      assert.deepEqual(order.problems.map((p) => p.step), [1]);
      const { fillPlaceholders } = require('../utils/caseSteps');
      assert.equal(fillPlaceholders('{today+6:text}|{today+6:dd-mm-yyyy}|{h}', new Date(2026, 11, 1), '1', { h: '8.5' }), 'Mon Dec 07 2026|07-12-2026|8.5');
      const zones = ['(UTC+05:30) Asia/Kolkata', '(UTC+07:00) Asia/Bangkok', '(UTC-08:00) America/Los_Angeles', '(UTC+00:00) Europe/London'];
      const now = new Date('2026-12-01T07:10:00Z');
      const bkk = pickZone(zones, '14:05', { now, fromOffset: 330 });
      assert.equal(bkk.option, '(UTC+07:00) Asia/Bangkok'); assert.equal(bkk.local, '14:10'); assert.equal(bkk.dayShift, 0);
      assert.equal(pickZone(zones, '10:00', { now }), null, 'no zone within 20 minutes must give none');
      assert.equal(pickZone(zones, '23:10', { now, fromOffset: 330 }).dayShift, -1, 'a zone in yesterday must be flagged (the runner refuses it)');
      assert.equal(restoreGoesBack(330, 420, now), false); assert.equal(restoreGoesBack(330, 840, new Date('2026-12-01T12:00:00Z')), true);
    });
    await check('step runner: a written case with runnable steps becomes Active on approval and joins the runs (never Production)', async () => {
      assert.equal((await call('POST', '/api/cases', { case_id: stepId, scenario: 'Validation: written case run by its steps', module: 'Leave', steps: goodSteps, expected: '"Leave submitted" is shown', suites: [sanityId] })).status, 200);
      const ap = (await call('GET', `/api/approvals?state=awaiting-approval&q=${stepId}`)).body.rows.find((r) => r.case_id === stepId);
      assert.deepEqual(ap.steps, { ready: true, problems: 0 }); assert.equal(ap.automated, true);
      assert.equal((await call('POST', '/api/approvals', { caseIds: [stepId], to: 'approve' })).status, 200);
      assert.equal((await call('GET', `/api/cases/${stepId}`)).body.state, 'active');
      const opt = (await call('GET', '/api/options')).body;
      const c = opt.cases.find((x) => x.id === stepId);
      assert.ok(c?.stepRunner, 'not in the run list'); assert.deepEqual(c.phases, ['sanity']); assert.equal(c.module, 'leave'); assert.equal(c.prodSafe, false);
      assert.ok(opt.needsDetails.some((x) => x.id === caseId), 'the written case whose steps cannot run is not pointed out');
    });
    // Tester, 1-Dec-2026: "US3 and US13 equally important, every case exists in both" — {data:…} per server
    // ("it doesn't need a UI" — the values live in one file, data/test-data.json, next to the database)
    await check('Test data: a case names its data as {data:…}; data/test-data.json holds each server\'s value; a run gets only its server\'s values', async () => {
      const id = 'VAL-DATA-01';
      assert.equal((await call('POST', '/api/cases', {
        case_id: id, scenario: 'Validation: test data per server', module: 'Leave',
        steps: '1. Sign in as "{data:Variable employee}"\n2. Check that "{data:IST branch}" is visible', expected: 'x', suites: [sanityId]
      })).status, 200);
      assert.equal((await call('GET', `/api/cases/${id}`)).body.autoRun.ready, true, 'a {data:…} step is not understood');
      assert.equal((await call('GET', '/api/test-data')).status, 404, 'the Test data page API should be gone');
      // per TESTER ("this is my data — it must not be used by other testers"): a run reads only the file of the
      // tester who started it; the two login names come from that tester's own Run-as logins
      const saved = process.env.TESTLAB_DB; process.env.TESTLAB_DB = path.join(dir, 'testlab.db');
      try {
        delete require.cache[require.resolve('../server/routes/testData')];
        const { testDataFor, fileOf } = require('../server/routes/testData');
        const me = { id: 1, name: 'Tester One' }; const other = { id: 2, name: 'Tester Two' };
        fs.mkdirSync(path.dirname(fileOf(me)), { recursive: true });
        // one column per server AND organisation: a tester's old and new tenant keep their own values
        fs.writeFileSync(fileOf(me), JSON.stringify({
          names: {
            'Variable employee': { note: 'Variable roster', 'US13 · oldorg': 'QA ISTVariable', 'US13 · neworg': 'QA Var New', 'US3 · forleave': 'US3QA One' },
            'IST branch': { 'US13 · oldorg': 'QA IST', 'US3 · forleave': '' }
          }
        }));
        const logins = [{ role: 'Admin (Owner)', name: 'Admin A', organisation: 'oldorg' }, { role: 'Employee', name: 'Emp A', organisation: 'oldorg' }];
        assert.deepEqual(testDataFor('us13', me, logins), { 'variable employee': 'QA ISTVariable', 'ist branch': 'QA IST', 'run-as employee name': 'Emp A', "admin's employee name": 'Admin A' });
        assert.deepEqual(testDataFor('us13', me, [{ role: 'Admin (Owner)', name: 'Admin N', organisation: 'NewOrg' }]), { 'variable employee': 'QA Var New', "admin's employee name": 'Admin N' }, 'the new tenant has its own values');
        assert.deepEqual(testDataFor('us3', me, [{ role: 'Admin (Owner)', name: 'H', organisation: 'forleave' }]), { 'variable employee': 'US3QA One', "admin's employee name": 'H' }, 'an empty value must not be passed');
        assert.deepEqual(testDataFor('us13', me, [{ role: 'Admin (Owner)', name: 'X', organisation: 'not read' }]), { "admin's employee name": 'X' }, 'no organisation known: no stored values');
        assert.deepEqual(testDataFor('us13', other, [{ role: 'Employee', name: 'Emp B', organisation: 'oldorg' }]), { 'run-as employee name': 'Emp B' }, 'another tester must not get these values');
        fs.writeFileSync(fileOf(me), '{ not json');
        assert.deepEqual(testDataFor('us3', me, [{ role: 'Admin (Owner)', name: 'H', organisation: 'forleave' }]), { "admin's employee name": 'H' }, 'an unreadable file must give no values, not an error');
      } finally { if (saved === undefined) delete process.env.TESTLAB_DB; else process.env.TESTLAB_DB = saved; fs.rmSync(path.join(dir, 'test-data'), { recursive: true, force: true }); }
      const { fillPlaceholders } = require('../utils/caseSteps');
      assert.equal(fillPlaceholders('{data:Variable employee}/{data:IST branch}', new Date(), '1', {}, { 'variable employee': 'US3QA One' }), 'US3QA One/{data:IST branch}');
    });
    // Tester, 1-Dec-2026: "create only what's missing, only when a test case needs it" (on-demand test data)
    await check('on-demand test data: a case\'s needs come in dependency order; the plan lists only what is missing (employees apart); run-data saves need a running run\'s key', async () => {
      const { resolutionOrder, planFor, requirementOf } = require('../config/testDataCatalog');
      assert.deepEqual(resolutionOrder(['Fixed employee ID']), ['IST branch', 'IST night working hours', 'Hours leave type (IST)', 'Days leave type (IST)', 'Advanced days leave type', 'Fixed employee', 'Fixed employee ID']);
      const empty = planFor(['Variable one-shift day (row)'], {});
      assert.deepEqual(empty.employees, ['Variable employee']); assert.ok(empty.create.some((c) => c.name === 'IST evening shift' && c.kind === 'shift'));
      assert.equal(planFor(['Fixed employee'], { 'fixed employee': 'a', 'ist branch': 'b', 'ist night working hours': 'c', 'hours leave type (ist)': 'd', 'days leave type (ist)': 'e', 'advanced days leave type': 'f' }).create.length, 0, 'everything mapped: nothing to create');
      assert.deepEqual(planFor(['Legacy employee'], {}).blocked, ['Legacy employee']);
      assert.equal(requirementOf('Some unknown name').kind, 'history', 'an unknown name must never be created');
      // the Runs page plan: a case without {data:…} creates nothing
      const plan = await call('POST', '/api/run-plan', { env: 'us13', caseIds: [caseId] });
      assert.equal(plan.status, 200, JSON.stringify(plan.body)); assert.deepEqual(plan.body.create, []);
      // saving found / created data and logins: only with the key of a run that is going
      assert.equal((await call('POST', '/api/run-data/mapping', { token: 'not-a-run', name: 'IST branch', value: 'QA IST' })).status, 403);
      assert.equal((await call('POST', '/api/run-data/login', { token: '', username: 'x', password: 'y' })).status, 403);
      // the in-browser part decides without the browser when it can: work a value out, stop on history,
      // never create an employee without the tester's confirmation
      const { resolveCaseData, DataIssue, zoneLabel } = require('../utils/testDataResolver');
      assert.equal(zoneLabel({ zone: { offset: '+07:00' } }), 'GMT+7'); assert.equal(zoneLabel({ zone: { offset: '-08:00' } }), 'GMT-8');
      const day = new Date(); day.setDate(day.getDate() + 3);
      const deps = ['ist branch', 'hours leave type (ist)', 'days leave type (ist)', 'variable employee', 'ist evening shift'];
      const data = Object.fromEntries(deps.map((k) => [k, 'X']));
      data['variable one-shift day'] = `${String(day.getDate()).padStart(2, '0')}/${String(day.getMonth() + 1).padStart(2, '0')}/${day.getFullYear()}`;
      await resolveCaseData(null, ['Variable one-shift day (row)'], data, { signInAdmin: async () => { }, checked: new Set(deps) });
      day.setHours(0, 0, 0, 0); assert.equal(data['variable one-shift day (row)'], day.toDateString());
      await assert.rejects(resolveCaseData(null, ['Legacy employee'], {}, { signInAdmin: async () => { }, checked: new Set() }), (e) => e instanceof DataIssue);
      const saved = process.env.TESTLAB_ALLOW_EMPLOYEES; delete process.env.TESTLAB_ALLOW_EMPLOYEES;
      try {
        const m = { 'ist branch': 'a', 'ist night working hours': 'b', 'hours leave type (ist)': 'c', 'days leave type (ist)': 'd', 'advanced days leave type': 'e' };
        await assert.rejects(resolveCaseData(null, ['Fixed employee'], m, { signInAdmin: async () => { }, checked: new Set(Object.keys(m)) }), /confirm "Create if needed"/);
      } finally { if (saved !== undefined) process.env.TESTLAB_ALLOW_EMPLOYEES = saved; }
    });
    // Tester's request, 1-Dec-2026: cases the step runner cannot do are "run by hand", not "needs details"
    await check('Run by hand: a written case leaves "needs details" and the runs, shows its reason, and can go back', async () => {
      assert.equal((await call('PUT', `/api/cases/${caseId}/run-mode`, { manual: true })).status, 400, 'no reason was accepted');
      const r = await call('PUT', `/api/cases/${caseId}/run-mode`, { manual: true, reason: 'needs a check-in at a set time of day' });
      assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.autoRun.manual, true);
      let opt = (await call('GET', '/api/options')).body;
      assert.ok(!opt.needsDetails.some((x) => x.id === caseId), 'still pointed out as needing details');
      assert.equal(opt.byHand.find((x) => x.id === caseId)?.reason, 'needs a check-in at a set time of day');
      assert.ok(!opt.cases.some((x) => x.id === caseId), 'a by-hand case is in the run list');
      assert.equal((await call('GET', `/api/cases/${caseId}`)).body.autoRun.reason, 'needs a check-in at a set time of day');
      assert.equal((await call('PUT', `/api/cases/${caseId}/run-mode`, { manual: false })).status, 200);
      opt = (await call('GET', '/api/options')).body;
      assert.ok(opt.needsDetails.some((x) => x.id === caseId), 'back to automatic: pointed out again');
    });
    await check('step runner: edited steps that no longer run → Needs maintenance; an Approved case whose steps are fixed → Active', async () => {
      const broke = await call('PUT', `/api/cases/${stepId}`, { steps: '1. Sign in as Employee\n2. Click Submit' });
      assert.equal(broke.body.stateChange, 'needs-maintenance');
      const tc = (await call('GET', `/api/cases/${stepId}`)).body;
      assert.equal(tc.state, 'needs-maintenance'); assert.match(tc.stateHistory[0].note, /step 2/);
      const fixed = await call('PUT', `/api/cases/${caseId}`, { steps: goodSteps, expected: '"Leave submitted" is shown' });
      assert.equal(fixed.body.stateChange, 'active');
      assert.equal((await call('GET', `/api/cases/${caseId}`)).body.state, 'active');
    });
    // Tester's report, 30-Nov-2026: runs started in VS Code never reached Failed cases
    await check('a run started outside Test Lab (VS Code, terminal) is picked up by itself: results stored, failures in Failed cases with their screenshot', async () => {
      const folder = 'us13_2026-11-30T09-00-00';
      const runPath = path.join(reportsDir, folder);
      fs.mkdirSync(path.join(runPath, 'artifacts', 'login-01'), { recursive: true });
      fs.writeFileSync(path.join(runPath, 'artifacts', 'login-01', 'test-failed-1.png'), Buffer.from(PNG('x').data.split(',')[1], 'base64'));
      fs.writeFileSync(path.join(runPath, 'summary.json'), JSON.stringify({
        environment: 'US13', build: 'not read', phase: 'Smoke', started: '2026-11-30T09:00:00.000Z',
        finished: '2026-11-30T09:00:30.000Z', overall: 'failed', tests: [
          {
            id: 'SMK-LGN-01', name: 'Admin signs in', status: 'Failed', expected: 'The dashboard is shown', actual: 'page.goto: Target page, context or browser has been closed',
            steps: ['Open /app/'], failureType: 'Needs review', durationSec: 6, screenshot: 'artifacts/login-01/test-failed-1.png', video: ''
          },
          { id: 'SMK-LGN-02', name: 'Employee signs in', status: 'Passed', durationSec: 4 },
        ]
      }));
      let review;
      for (let i = 0; i < 40 && !review; i++) {
        await new Promise((r) => setTimeout(r, 250));
        review = (await call('GET', '/api/failures')).body.find((f) => f.case_id === 'SMK-LGN-01' && f.run_id === folder);
      }
      assert.ok(review, 'the failure did not reach Failed cases');
      assert.equal(review.evidence.length, 1, 'the screenshot is not kept with the failure');
      const { DatabaseSync } = require('node:sqlite');
      const copy = new DatabaseSync(path.join(dir, 'testlab.db'), { readOnly: true });
      try { assert.equal(copy.prepare('SELECT COUNT(*) n FROM executions WHERE run_id = ?').get(folder).n, 2, 'both results stored'); } finally { copy.close(); }
    });
    // Tester's request, 1-Dec-2026: failures reach Failed cases while the run is still going, not only at its end
    await check('a run still going: each failure reaches Failed cases from live.json (with its screenshot); the final summary adds only what is new', async () => {
      const folder = 'us13_2026-12-01T08-00-00';
      const runPath = path.join(reportsDir, folder);
      fs.mkdirSync(path.join(runPath, 'artifacts', 'att-01'), { recursive: true });
      fs.writeFileSync(path.join(runPath, 'artifacts', 'att-01', 'test-failed-1.png'), Buffer.from(PNG('x').data.split(',')[1], 'base64'));
      const head = { environment: 'US13', build: 'not read', phase: 'Smoke', started: '2026-12-01T08:00:00.000Z', browser: 'Chromium', logins: [] };
      const first = {
        id: 'SMK-ATT-01', name: 'live failure', status: 'Failed', expected: 'Check In is shown', actual: 'Live: Check In was not found on the page',
        steps: ['Open Attendance'], failureType: 'Needs review', durationSec: 5, screenshot: 'artifacts/att-01/test-failed-1.png', video: ''
      };
      fs.writeFileSync(path.join(runPath, 'live.json'), JSON.stringify({ ...head, live: true, tests: [first, { id: 'SMK-ATT-02', name: 'ok', status: 'Passed', durationSec: 3 }] }));
      const lines = async () => (await call('GET', '/api/failures')).body.filter((f) => f.run_id === folder);
      let found = [];
      for (let i = 0; i < 40 && !found.length; i++) { await new Promise((r) => setTimeout(r, 250)); found = await lines(); }
      assert.equal(found.length, 1, 'the failure did not reach Failed cases while the run was going');
      assert.equal(found[0].case_id, 'SMK-ATT-01'); assert.equal(found[0].evidence.length, 1, 'its screenshot is not kept');
      assert.equal(fs.existsSync(path.join(runPath, 'summary.json')), false);
      // the run ends: its summary holds the same failure plus a new one → one more line, no duplicate
      const second = { ...first, id: 'SMK-ATT-03', actual: 'Final: a second failure', screenshot: '' };
      fs.writeFileSync(path.join(runPath, 'summary.json'), JSON.stringify({
        ...head, finished: '2026-12-01T08:05:00.000Z', overall: 'failed',
        tests: [first, { id: 'SMK-ATT-02', name: 'ok', status: 'Passed', durationSec: 3 }, second]
      }));
      for (let i = 0; i < 40 && found.length < 2; i++) { await new Promise((r) => setTimeout(r, 250)); found = await lines(); }
      assert.deepEqual(found.map((f) => f.case_id).sort(), ['SMK-ATT-01', 'SMK-ATT-03']);
      assert.equal(found.find((f) => f.case_id === 'SMK-ATT-01').occurrences, 1, 'the live failure was counted twice');
      const { DatabaseSync } = require('node:sqlite');
      const copy = new DatabaseSync(path.join(dir, 'testlab.db'), { readOnly: true });
      try { assert.equal(copy.prepare('SELECT COUNT(*) n FROM executions WHERE run_id = ?').get(folder).n, 3, 'each result stored once'); } finally { copy.close(); }
    });
    // Tester's rules, 1-Dec-2026: a reproduced failure describes the RERUN (its data, its actual result), keeping the
    // first run as history; a failure that was not reproduced is asked about (Dismiss / Keep), and "Keep" stops the question
    await check('Try to reproduce → reproduced: the line shows the rerun (actual, Ran as, one more time) and keeps the first run; not reproduced → Keep', async () => {
      const firstFolder = 'us13_2026-11-30T09-00-00';
      const first = (await call('GET', '/api/failures')).body.find((f) => f.case_id === 'SMK-LGN-01' && f.run_id === firstFolder);
      assert.ok(first, 'the failure from the outside run is not in Failed cases');
      const { DatabaseSync } = require('node:sqlite');
      const reproducing = (runId) => {      // what "↻ Try to reproduce" does once its rerun has started
        const db = new DatabaseSync(path.join(dir, 'testlab.db'));
        try { db.exec('PRAGMA busy_timeout = 5000'); db.prepare("UPDATE failure_reviews SET status = 'reproducing', repro_run_id = ?, repro_result = '' WHERE id = ?").run(runId, first.id); } finally { db.close(); }
      };
      const rerun = async (folder, status) => {
        reproducing(folder);
        fs.mkdirSync(path.join(reportsDir, folder), { recursive: true });
        fs.writeFileSync(path.join(reportsDir, folder, 'summary.json'), JSON.stringify({
          environment: 'US13', build: 'not read', phase: 'Smoke', started: '2026-11-30T11:00:00.000Z',
          finished: '2026-11-30T11:00:30.000Z', overall: status === 'Passed' ? 'passed' : 'failed', browser: 'Chromium',
          logins: [{ role: 'Admin', username: 'admin.other@validation.test', name: 'Other Admin', organisation: 'other-org', source: 'saved' }],
          tests: [{
            id: 'SMK-LGN-01', name: 'Admin signs in', status, durationSec: 6,
            ...(status === 'Failed' ? { expected: 'The dashboard is shown', actual: 'Rerun: the dashboard stayed blank', steps: ['Open /app/', 'Sign in'], failureType: 'Needs review', screenshot: '', video: '' } : {})
          }]
        }));
        let line;
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 250));
          line = (await call('GET', '/api/failures?status=all')).body.find((f) => f.id === first.id);
          if (line && line.status !== 'reproducing') break;
        }
        return line;
      };
      let line = await rerun('us13_2026-11-30T11-00-00', 'Failed');
      assert.equal(line.status, 'new'); assert.equal(line.repro_result, 'reproduced');
      assert.equal(line.actual, 'Rerun: the dashboard stayed blank', 'the line still shows the first run');
      assert.match(line.run_logins, /other-org/, 'Ran as is not the rerun\'s data'); assert.equal(line.browser, 'Chromium');
      assert.equal(line.occurrences, first.occurrences + 1); assert.equal(line.run_id, 'us13_2026-11-30T11-00-00');
      const earlier = JSON.parse(line.earlier_runs || '[]');
      assert.equal(earlier.length, 1); assert.equal(earlier[0].run_id, firstFolder); assert.equal(earlier[0].actual, first.actual);
      line = await rerun('us13_2026-11-30T11-10-00', 'Passed');
      assert.equal(line.repro_result, 'not reproduced'); assert.equal(line.actual, 'Rerun: the dashboard stayed blank', 'a passing rerun changed the line');
      const kept = await call('POST', '/api/failures/decide', { ids: [first.id], action: 'keep' });
      assert.equal(kept.status, 200, JSON.stringify(kept.body)); assert.equal(kept.body.results[0].action, 'kept');
      line = (await call('GET', '/api/failures')).body.find((f) => f.id === first.id);
      assert.ok(line, 'a kept line left Failed cases'); assert.equal(line.repro_result, 'not reproduced — kept');
    });
    await check('step runner: a written case\'s result is filed under its own suite; its failure reaches Failed cases with the tester\'s steps', async () => {
      const folder = 'us13_2026-11-30T10-00-00';
      fs.mkdirSync(path.join(reportsDir, folder), { recursive: true });
      fs.writeFileSync(path.join(reportsDir, folder, 'summary.json'), JSON.stringify({
        environment: 'US13', build: 'not read', phase: 'Smoke + Sanity', started: '2026-11-30T10:00:00.000Z',
        finished: '2026-11-30T10:00:30.000Z', overall: 'failed', tests: [
          {
            id: caseId, name: 'written case', status: 'Failed', expected: '"Leave submitted" is shown', actual: '"Leave submitted" was not found on the page',
            steps: ['Sign in as Employee', 'Click the "Submit" button', 'Check that "Leave submitted" is visible   ← failed here'],
            failureType: 'Application defect (to confirm): the check did not pass', durationSec: 9, screenshot: '', video: ''
          }]
      }));
      let review;
      for (let i = 0; i < 40 && !review; i++) {
        await new Promise((r) => setTimeout(r, 250));
        review = (await call('GET', '/api/failures')).body.find((f) => f.case_id === caseId && f.run_id === folder);
      }
      assert.ok(review, 'the failure did not reach Failed cases');
      assert.deepEqual(JSON.parse(review.steps), ['Sign in as Employee', 'Click the "Submit" button', 'Check that "Leave submitted" is visible   ← failed here']);
      const { DatabaseSync } = require('node:sqlite');
      const copy = new DatabaseSync(path.join(dir, 'testlab.db'), { readOnly: true });
      try {
        assert.equal(copy.prepare('SELECT s.kind FROM executions e JOIN suites s ON s.id = e.suite_id WHERE e.run_id = ? AND e.case_id = ?').get(folder, caseId)?.kind, 'Sanity');
      } finally { copy.close(); }
    });
    // Decision (tester, 27-Nov-2026): HRMNest Sanity's test cases are not wanted in Test Lab;
    // the Phase 2 catalog import was removed and undone on the real database.
    await check('no HRMNest Sanity catalog cases, results or state history', () => {
      const { DatabaseSync } = require('node:sqlite');
      const copy = new DatabaseSync(path.join(dir, 'testlab.db'), { readOnly: true });
      const count = (sql) => copy.prepare(sql).get().n;
      try {
        assert.equal(count("SELECT COUNT(*) AS n FROM imports WHERE name = 'hrmnest-sanity-catalog'"), 0, 'import recorded');
        assert.equal(count("SELECT COUNT(*) AS n FROM test_cases WHERE source LIKE 'HRMNest Sanity catalog%' OR source LIKE '%until the HRMNest Sanity import%'"), 0, 'Sanity cases');
        assert.equal(count("SELECT COUNT(*) AS n FROM executions WHERE run_id LIKE 'sanity:%'"), 0, 'Sanity results');
        assert.equal(count("SELECT COUNT(*) AS n FROM case_state_history WHERE source = 'hrmnest-sanity'"), 0, 'Sanity state history');
      } finally { copy.close(); }
    });
    // ---------- Test Lab Runner (2-Dec-2026): runs on the tester's own computer, results in the shared Test Lab ----------
    // The "computer" is a runner process on this machine with a stand-in for Playwright (scripts/fake-playwright.js):
    // no browser opens and HRMNest is never contacted. Its key and leftovers stay in the temporary folder.
    await runnerChecks({ call, base, dir, reportsDir });

    // ---------- Azure DevOps: against a FAKE ADO on this computer (scripts/fake-ado.js), never the real one ----------
    const fakeAdo = await startFakeAdo();
    const TOKEN = fakeAdo.token;
    const bugByTitle = async (title) => (await call('GET', `/api/bugs?view=all&q=${encodeURIComponent(title)}`)).body.find((b) => b.title === title);
    const copyDb = (sql, ...args) => {
      const { DatabaseSync } = require('node:sqlite');
      const copy = new DatabaseSync(path.join(dir, 'testlab.db'), { readOnly: true });
      try { return copy.prepare(sql).get(...args); } finally { copy.close(); }
    };
    try {
      await check('ADO: a guest cannot connect; a non-https address and a wrong token are refused; nothing is saved', async () => {
        const me = tester; tester = '';
        const guest = await call('POST', '/api/ado/connection', { projectUrl: fakeAdo.projectUrl, token: TOKEN });
        tester = me;
        assert.equal(guest.status, 403);
        const plain = await call('POST', '/api/ado/connection', { projectUrl: 'http://ado.example.com/Netstratum/HRMNest%20Project', token: TOKEN });
        assert.equal(plain.status, 400); assert.match(plain.body.error, /https/);
        const wrong = await call('POST', '/api/ado/connection', { projectUrl: fakeAdo.projectUrl, token: 'not-the-token' });
        assert.equal(wrong.status, 400, 'a refused token must not answer 401 (the page would sign out)'); assert.match(wrong.body.error, /refused the token/);
        assert.equal((await call('GET', '/api/ado/status')).body.connected, false);
        assert.equal(copyDb('SELECT COUNT(*) n FROM ado_connections').n, 0);
      });
      await check('ADO: connecting checks the token once (API version, who I am, Bug states, area paths); the token never comes back', async () => {
        const r = await call('POST', '/api/ado/connection', { projectUrl: `${fakeAdo.projectUrl}/_workitems/recentlyupdated/`, token: TOKEN });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal(r.body.connection.name, 'Validation Tester');
        assert.equal(r.body.connection.apiVersion, '7.0', 'did not step down from 7.1 to what the server speaks');
        assert.equal(r.body.connection.projectUrl, fakeAdo.projectUrl);
        assert.deepEqual(r.body.connection.warnings, [], 'Ready To Work and UAT exist in the fake ADO');
        assert.ok(r.body.areas.includes('HRMNest Project\\QA\\Test Lab'), JSON.stringify(r.body.areas));
        const status = (await call('GET', '/api/ado/status')).body;
        assert.equal(status.connected, true); assert.equal(status.areaPath, ''); assert.equal(status.pushedState, 'Ready To Work'); assert.equal(status.tag, 'test-lab');
        const seen = [r.body, (await call('GET', '/api/ado/connection')).body, status, (await call('GET', '/api/audit?limit=50')).body, (await call('GET', '/api/settings')).body];
        for (const body of seen) assert.ok(!JSON.stringify(body).includes(TOKEN), 'the token came back from the server');
      });
      await check('ADO: the token is stored encrypted', () => {
        assert.equal(copyDb("SELECT COUNT(*) n FROM ado_connections WHERE token_enc LIKE 'v1:%'").n, 1);
        assert.equal(copyDb('SELECT COUNT(*) n FROM ado_connections WHERE instr(token_enc, ?) > 0', TOKEN).n, 0, 'the token is readable in the database');
      });
      await check('ADO: pushing needs an area path; an area ADO does not have is refused', async () => {
        const bug = await bugByTitle(manualBug.title);
        const r = await call('POST', '/api/ado/push', { ids: [bug.id] });
        assert.equal(r.status, 400); assert.match(r.body.error, /area path/);
        assert.equal((await call('PUT', '/api/ado/connection/area', { areaPath: 'HRMNest Project\\Nowhere' })).status, 400);
        const ok = await call('PUT', '/api/ado/connection/area', { areaPath: 'HRMNest Project\\QA\\Test Lab' });
        assert.equal(ok.status, 200, JSON.stringify(ok.body));
        assert.equal(fakeAdo.state.items.size, 0, 'something was created in ADO');
      });
      await check('ADO: the push list skips bugs already in ADO and bugs already verified', async () => {
        assert.equal((await call('POST', '/api/bugs/import-csv', { csv: 'ID,Title,State\n990001,Validation CSV bug,Active' })).status, 200);
        const linked = await bugByTitle('Validation: linked bug');
        const v = await call('POST', `/api/bugs/${linked.id}/retests`, { environment: 'US13', result: 'Verified', actual_result: 'fixed', attachments: [PNG('fixed.png')] });
        assert.equal(v.status, 200, JSON.stringify(v.body));
        const csv = await bugByTitle('Validation CSV bug');
        const plan = (await call('POST', '/api/ado/push', { all: true, dryRun: true })).body;
        assert.ok(plan.push.some((b) => b.title === manualBug.title), 'a bug not yet in ADO is missing from "Push all"');
        assert.ok(!plan.push.some((b) => [linked.id, csv.id].includes(b.id)), 'a verified or ADO bug would be pushed');
        assert.match(plan.skip.find((b) => b.id === linked.id)?.why || '', /verified/);
        const chosen = (await call('POST', '/api/ado/push', { ids: [csv.id, linked.id], dryRun: true })).body;
        assert.deepEqual(chosen.push, []);
        assert.match(chosen.skip.find((b) => b.id === csv.id).why, /already in ADO as #990001/);
        assert.equal(fakeAdo.state.items.size, 0, 'a dry run created something in ADO');
      });
      let pushedId = 0;
      await check('ADO: Push creates the ADO bug: Ready To Work, tag test-lab, chosen area, nobody assigned, steps / expected / actual, proof attached', async () => {
        const bug = await bugByTitle(manualBug.title);
        const r = await call('POST', '/api/ado/push', { ids: [bug.id] });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        const line = r.body.results[0];
        assert.equal(line.ok, true, JSON.stringify(line));
        const item = fakeAdo.state.items.get(Number(line.adoId));
        assert.ok(item, 'not in ADO');
        const f = item.fields;
        assert.equal(f['System.State'], 'Ready To Work'); assert.equal(f['System.Tags'], 'test-lab');
        assert.equal(f['System.AreaPath'], 'HRMNest Project\\QA\\Test Lab'); assert.equal(f['System.AssignedTo'], undefined, 'assigned to someone');
        assert.equal(f['System.Title'], manualBug.title);
        assert.equal(f['Microsoft.VSTS.Common.Priority'], 2); assert.equal(f['Microsoft.VSTS.Common.Severity'], '2 - High');
        assert.match(f['Microsoft.VSTS.TCM.ReproSteps'], /1\. Open Leave<br>2\. Look at the balance/);
        // the team's bug report template (1-Dec-2026): its labels and order
        assert.match(f['Microsoft.VSTS.TCM.ReproSteps'], /Expected Result<\/b><\/div><div>Balance 4/);
        assert.match(f['Microsoft.VSTS.TCM.ReproSteps'], /Actual Result<\/b><\/div><div>Balance 5/);
        const order = ['Module:', 'Feature:', 'Steps to Reproduce', 'Expected Result', 'Actual Result', 'Severity:', 'Priority:', 'Environment:', 'Build:', 'Browser:', 'Reported By:', 'Reported Date:', 'Attachment/Link:', 'Remarks:']
          .map((label) => f['Microsoft.VSTS.TCM.ReproSteps'].indexOf(`<b>${label}`));
        assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])), `template order: ${order.join(', ')}`);
        assert.match(f['Microsoft.VSTS.TCM.ReproSteps'], /<b>Environment:<\/b> US13/);
        assert.match(f['Microsoft.VSTS.TCM.ReproSteps'], /Test Lab ref: TL-[0-9a-f]+-L\d+/);
        assert.match(f['Microsoft.VSTS.Build.FoundIn'], /^US13 \S+/);
        assert.equal(item.relations.filter((x) => x.rel === 'AttachedFile').length, 1, 'the proof is not attached');
        const saved = (await call('GET', `/api/bugs/${bug.id}`)).body;
        assert.equal(saved.ado_id, line.adoId); assert.equal(saved.ado_state, 'Ready To Work');
        assert.match(saved.ado_url, /_workitems\/edit\/\d+$/); assert.equal(saved.ado_pushed_by, tester);
        assert.equal(saved.pending, true, 'a pushed bug must stay in the retest queue');
        pushedId = bug.id;
      });
      await check('ADO: a bug is never pushed twice', async () => {
        const before = fakeAdo.state.items.size;
        const r = await call('POST', '/api/ado/push', { ids: [pushedId] });
        assert.equal(r.body.results[0].skipped, true); assert.equal(fakeAdo.state.items.size, before);
      });
      await check('ADO: when a new bug may only start in its first state, Test Lab creates it, then moves it to Ready To Work', async () => {
        const bug = (await call('GET', '/api/bugs?view=all')).body.find((b) => b.origin_case_id === caseId);
        fakeAdo.state.firstStateOnly = true;
        const line = (await call('POST', '/api/ado/push', { ids: [bug.id] })).body.results[0];
        fakeAdo.state.firstStateOnly = false;
        assert.equal(line.ok, true, JSON.stringify(line)); assert.equal(line.state, 'Ready To Work');
        const item = fakeAdo.state.items.get(Number(line.adoId));
        assert.equal(item.fields['System.State'], 'Ready To Work'); assert.equal(item.rev, 2);
        assert.equal((await call('GET', `/api/bugs/${bug.id}`)).body.ado_rev, 2);
        assert.doesNotMatch(item.fields['Microsoft.VSTS.TCM.ReproSteps'], /not sent to ado/i, 'Test Lab\'s own note went to ADO');
      });
      await check('ADO: when ADO\'s answer is lost, the next push links the bug it created instead of creating a second one', async () => {
        const added = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: lost answer', attachments: [PNG('lost.png')] });
        const before = fakeAdo.state.items.size;
        fakeAdo.state.loseNextCreateAnswer = true;
        const first = (await call('POST', '/api/ado/push', { ids: [added.body.id] })).body.results[0];
        assert.equal(first.ok, false); assert.match(first.error, /Could not reach ADO/);
        assert.equal(fakeAdo.state.items.size, before + 1);
        const second = (await call('POST', '/api/ado/push', { ids: [added.body.id] })).body.results[0];
        assert.equal(second.ok, true, JSON.stringify(second)); assert.match(second.notes.join(' '), /already created/);
        assert.equal(fakeAdo.state.items.size, before + 1, 'pushed twice');
      });
      await check('ADO: a proof file ADO refuses is noted, and the bug is still pushed', async () => {
        const added = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: big recording', attachments: [PNG('big.png')] });
        fakeAdo.state.maxAttachmentBytes = 10;
        const line = (await call('POST', '/api/ado/push', { ids: [added.body.id] })).body.results[0];
        fakeAdo.state.maxAttachmentBytes = Infinity;
        assert.equal(line.ok, true, JSON.stringify(line)); assert.match(line.notes.join(' '), /not accepted by ADO/);
        assert.match(fakeAdo.state.items.get(Number(line.adoId)).fields['Microsoft.VSTS.TCM.ReproSteps'], /not accepted by ADO/);
      });
      await check('ADO: Push all sends every bug not yet in ADO, except verified ones', async () => {
        for (const n of [1, 2]) assert.equal((await call('POST', '/api/bugs', { ...manualBug, title: `Validation: push all ${n}`, attachments: [PNG(`all${n}.png`)] })).status, 200);
        const plan = (await call('POST', '/api/ado/push', { all: true, dryRun: true })).body;
        assert.ok(plan.push.length >= 2, JSON.stringify(plan));
        const r = await call('POST', '/api/ado/push', { ids: plan.push.map((b) => b.id) });
        assert.ok(r.body.results.every((x) => x.ok), JSON.stringify(r.body.results.filter((x) => !x.ok)));
        assert.deepEqual((await call('POST', '/api/ado/push', { all: true, dryRun: true })).body.push, []);
        assert.equal((await call('POST', '/api/ado/push', { ids: [] })).status, 400, 'a push without a confirmed list');
      });
      // ---------- stage 2: sync from ADO (only MY pushed bugs, only while tagged test-lab) ----------
      const bugById = async (id) => (await call('GET', `/api/bugs/${id}`)).body;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const firstId = (await bugByTitle(manualBug.title))?.id;
      await check('ADO sync: Sync now brings in the developer\'s changes (state, assignee, fixed-in build) and keeps the state change in the bug\'s ADO history', async () => {
        const bug = await bugById(firstId);
        fakeAdo.state.devChange(bug.ado_id, { 'System.State': 'Active', 'System.AssignedTo': { displayName: 'Dev One', uniqueName: 'dev.one@example.test' }, 'Microsoft.VSTS.Build.IntegrationBuild': '3.7.19' });
        const r = await call('POST', '/api/ado/sync', {});
        assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(r.body.checked >= 1);
        const saved = await bugById(firstId);
        assert.equal(saved.ado_state, 'Active'); assert.equal(saved.assigned_to, 'Dev One'); assert.equal(saved.fixed_in_build, '3.7.19');
        assert.ok(saved.ado_rev > bug.ado_rev, 'the revision did not move');
        assert.equal(saved.adoHistory[0].from_state, 'Ready To Work'); assert.equal(saved.adoHistory[0].to_state, 'Active'); assert.equal(saved.adoHistory[0].changed_by, 'Dev One');
        assert.equal(saved.adoHistory.filter((h) => h.to_state === 'Active').length, 1, 'the same change was recorded twice');
        assert.equal(saved.adoHistory[saved.adoHistory.length - 1].source, 'push');
        assert.equal(saved.pending, true, 'a pushed bug that was never retested must stay in the retest queue');
        const status = (await call('GET', '/api/ado/status')).body;
        assert.ok(status.lastSyncAt, 'last sync time not shown'); assert.equal(status.syncEverySeconds, 2);
      });
      await check('ADO sync: an unchanged bug is left alone (no new revision, no history line)', async () => {
        const before = await bugById(firstId);
        const r = await call('POST', '/api/ado/sync', { ids: [firstId] });
        assert.equal(r.body.checked, 1); assert.equal(r.body.updated, 0);
        const after = await bugById(firstId);
        assert.equal(after.ado_rev, before.ado_rev); assert.equal(after.adoHistory.length, before.adoHistory.length);
      });
      await check('ADO sync runs by itself (every 2 s in this check, every 5 min by default) and takes the title from ADO', async () => {
        const bug = await bugById(firstId);
        fakeAdo.state.devChange(bug.ado_id, { 'System.Title': 'Validation: leave balance wrong (renamed in ADO)' });
        let saved = bug;
        for (let i = 0; i < 30 && !/renamed in ADO/.test(saved.title); i++) { await wait(500); saved = await bugById(firstId); }
        assert.match(saved.title, /renamed in ADO/, 'the automatic sync did not pick up the change');
      });
      await check('ADO sync: each tester syncs only the bugs they pushed', async () => {
        const me = tester;
        try {
          tester = (await call('POST', '/api/testers', { name: `Validation colleague ${Date.now()}` })).body.id;
          assert.equal((await call('POST', '/api/ado/connection', { projectUrl: fakeAdo.projectUrl, token: TOKEN })).status, 200);
          assert.equal((await call('PUT', '/api/ado/connection/area', { areaPath: 'HRMNest Project\\Mobile' })).status, 200);
          const added = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: colleague bug', attachments: [PNG('colleague.png')] });
          const pushed = (await call('POST', '/api/ado/push', { ids: [added.body.id] })).body.results[0];
          assert.equal(pushed.ok, true, JSON.stringify(pushed));
          const colleague = tester;
          tester = me;
          assert.equal((await call('POST', '/api/ado/sync', { ids: [added.body.id] })).body.checked, 0, 'my sync read a colleague\'s bug');
          tester = colleague;
          fakeAdo.state.devChange(pushed.adoId, { 'System.State': 'Resolved' });
          assert.equal((await call('POST', '/api/ado/sync', { ids: [added.body.id] })).body.checked, 1);
          assert.equal((await bugById(added.body.id)).ado_state, 'Resolved');
          assert.equal((await call('DELETE', '/api/ado/connection')).status, 200);
        } finally { tester = me; }
      });
      await check('ADO sync: a bug whose test-lab tag was removed is no longer followed; a deleted one is noted; nothing is deleted in Test Lab', async () => {
        const a = await bugByTitle('Validation: push all 1'); const b = await bugByTitle('Validation: push all 2');
        fakeAdo.state.devChange(a.ado_id, { 'System.Tags': 'other-tag', 'System.State': 'Closed' });
        fakeAdo.state.items.delete(Number(b.ado_id));
        const r = await call('POST', '/api/ado/sync', { ids: [a.id, b.id] });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        const sa = await bugById(a.id); const sb = await bugById(b.id);
        assert.match(sa.ado_sync_note, /tag was removed/); assert.equal(sa.ado_state, 'Ready To Work', 'a bug without the test-lab tag was still synced');
        assert.match(sb.ado_sync_note, /Not found in ADO/); assert.equal(sb.id, b.id, 'the bug is gone from Test Lab');
        fakeAdo.state.devChange(a.ado_id, { 'System.Tags': 'test-lab; other-tag' });
        await call('POST', '/api/ado/sync', { ids: [a.id] });
        const again = await bugById(a.id);
        assert.equal(again.ado_sync_note, ''); assert.equal(again.ado_state, 'Closed', 'not followed again after the tag came back');
      });
      await check('Verified tab: a pushed bug verified in Test Lab stays Verified whatever ADO does, until ADO puts it back to Ready To Work', async () => {
        const bug = await bugByTitle('Validation: lost answer');
        const v = await call('POST', `/api/bugs/${bug.id}/retests`, { environment: 'US13', result: 'Verified', actual_result: 'fixed now', attachments: [PNG('verified.png')] });
        assert.equal(v.status, 200, JSON.stringify(v.body));
        const inVerified = async () => (await call('GET', '/api/bugs?view=verified')).body.some((x) => x.id === bug.id);
        assert.equal(await inVerified(), true);
        await wait(1100);   // times are kept to the second: ADO's changes must come after the verification
        for (const s of ['UAT', 'Closed']) {
          fakeAdo.state.devChange(bug.ado_id, { 'System.State': s });
          await call('POST', '/api/ado/sync', { ids: [bug.id] });
          assert.equal(await inVerified(), true, `back in the retest queue after ADO moved it to ${s}`);
        }
        fakeAdo.state.devChange(bug.ado_id, { 'System.State': 'Ready To Work' }, 'Lead One');
        await call('POST', '/api/ado/sync', { ids: [bug.id] });
        const now = await bugById(bug.id);
        assert.equal(now.pending, true); assert.match(now.queue_reason, /Back in "Ready To Work" in ADO/);
        assert.equal(await inVerified(), false);
      });
      await check('bugs imported from an ADO CSV keep the earlier rule: a change in ADO brings a verified bug back', async () => {
        const csv = await bugByTitle('Validation CSV bug');
        const v = await call('POST', `/api/bugs/${csv.id}/retests`, {
          environment: 'US13', result: 'Verified', actual_result: 'fixed',
          new_case: { scenario: 'Validation CSV bug does not happen again', steps: '1. Open Leave', expected: 'No error', module: 'Leave' }, attachments: [PNG('csv.png')]
        });
        assert.equal(v.status, 200, JSON.stringify(v.body));
        assert.equal((await bugById(csv.id)).pending, false);
        await call('POST', '/api/bugs/import-csv', { csv: 'ID,Title,State,Rev\n990001,Validation CSV bug,Resolved,7' });
        const after = await bugById(csv.id);
        assert.equal(after.pending, true); assert.match(after.queue_reason, /Changed in ADO after verification/);
      });
      // ---------- verified in ADO (tester's rule, 30-Nov-2026): ADO is the source of truth ----------
      await check('Verified in ADO: a pushed bug a tester moves to UAT in ADO itself goes to the Verified tab, once, without writing to ADO; Ready To Work brings it back', async () => {
        const added = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: verified in ADO', attachments: [PNG('in-ado.png')] });
        assert.equal(added.status, 200, JSON.stringify(added.body));
        const line = (await call('POST', '/api/ado/push', { ids: [added.body.id] })).body.results[0];
        assert.equal(line.ok, true, JSON.stringify(line));
        const inVerified = async () => (await call('GET', '/api/bugs?view=verified')).body.some((x) => x.id === added.body.id);
        const inPending = async () => (await call('GET', '/api/bugs?view=pending')).body.some((x) => x.id === added.body.id);
        assert.equal(await inPending(), true); assert.equal(await inVerified(), false);
        await wait(1100);
        fakeAdo.state.devChange(line.adoId, { 'System.State': 'UAT' }, 'Lead One');
        const item = fakeAdo.state.items.get(Number(line.adoId));
        const revInAdo = item.rev; const commentsInAdo = (item.comments || []).length;
        await call('POST', '/api/ado/sync', { ids: [added.body.id] });   // the automatic sync may have done it already
        const saved = await bugById(added.body.id);
        assert.equal(saved.ado_state, 'UAT');
        assert.equal(saved.pending, false, saved.queue_reason); assert.match(saved.queue_reason, /Verified in ADO \("UAT"\)/);
        assert.equal(await inVerified(), true, 'not in the Verified tab'); assert.equal(await inPending(), false, 'still in Pending retests');
        assert.equal(saved.retests.length, 1); assert.equal(saved.retests[0].result, 'Verified');
        assert.match(saved.retests[0].actual_result, /Verified in ADO: moved to "UAT" by Lead One/); assert.match(saved.retests[0].ado_update, /verified in ADO/);
        assert.ok(copyDb("SELECT COUNT(*) n FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE s.kind = 'Regression' AND sc.added_from_bug_id = ?", added.body.id).n >= 1, 'its case did not join Regression');
        await wait(2500);   // the automatic sync runs again: nothing more is recorded, nothing is written to ADO
        assert.equal((await bugById(added.body.id)).retests.length, 1, 'recorded twice');
        assert.equal(item.rev, revInAdo, 'Test Lab changed the bug in ADO'); assert.equal((item.comments || []).length, commentsInAdo, 'Test Lab commented in ADO');
        fakeAdo.state.devChange(line.adoId, { 'System.State': 'Ready To Work' }, 'Lead One');
        await call('POST', '/api/ado/sync', { ids: [added.body.id] });
        const back = await bugById(added.body.id);
        assert.equal(back.pending, true); assert.match(back.queue_reason, /Back in "Ready To Work" in ADO/);
        assert.equal(await inVerified(), false);
      });
      await check('pushed bugs follow ADO: New, Active, Ready To Work, QA → Pending retests; UAT, Ready To Resolve, Closed, Verified → Verified; other states leave it', async () => {
        const added = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: every ADO state', attachments: [PNG('states.png')] });
        const line = (await call('POST', '/api/ado/push', { ids: [added.body.id] })).body.results[0];
        assert.equal(line.ok, true, JSON.stringify(line));
        const tabOf = async () => {
          await call('POST', '/api/ado/sync', { ids: [added.body.id] });
          const b = await bugById(added.body.id);
          const v = (await call('GET', '/api/bugs?view=verified')).body.some((x) => x.id === b.id);
          const p = (await call('GET', '/api/bugs?view=pending')).body.some((x) => x.id === b.id);
          assert.notEqual(v, p, `${b.ado_state}: in both tabs or in neither`);
          return v ? 'Verified' : 'Pending';
        };
        for (const [s, tab] of [['Active', 'Pending'], ['UAT', 'Verified'], ['QA', 'Pending'], ['Ready To Resolve', 'Verified'], ['New', 'Pending'],
        ['Closed', 'Verified'], ['Resolved', 'Verified'], ['Ready To Work', 'Pending'], ['Verified', 'Verified'], ['Active', 'Pending']]) {
          await wait(1100);   // times are kept to the second: each change comes after the last record
          fakeAdo.state.devChange(line.adoId, { 'System.State': s }, 'Lead One');
          assert.equal(await tabOf(), tab, `ADO state "${s}"`);
        }
        // each time ADO verified it (UAT, Ready To Resolve, Closed after QA/New, Verified): one record, never one for a state it stayed verified in
        assert.equal((await bugById(added.body.id)).retests.filter((r) => /Verified in ADO/.test(r.actual_result)).length, 4);
      });
      await check('automated retest (▶ Run on Bug Retesting): a failing run leaves the bug pending; a passing run verifies it; ADO waits for the tester\'s OK (Send to ADO), then moves to UAT', async () => {
        const added = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: retested by a run', attachments: [PNG('run.png')] });
        assert.equal(added.status, 200, JSON.stringify(added.body));
        const line = (await call('POST', '/api/ado/push', { ids: [added.body.id] })).body.results[0];
        assert.equal(line.ok, true, JSON.stringify(line));
        const [caseId] = (await bugById(added.body.id)).cases;
        assert.ok(caseId, 'the bug has no linked case');
        // a finished retest run, as Test Lab stores it: the bugs it retests first, then its results
        const finishedRun = async (folder, status) => {
          fs.mkdirSync(path.join(reportsDir, folder), { recursive: true });
          fs.writeFileSync(path.join(reportsDir, folder, 'retest-bugs.json'), JSON.stringify({ bugs: [added.body.id], testerId: tester, testerName: 'Validation', started: new Date().toISOString() }));
          fs.writeFileSync(path.join(reportsDir, folder, 'summary.json'), JSON.stringify({
            environment: 'US13', build: 'not read', phase: 'Retest bug', started: '2026-11-30T12:00:00.000Z',
            finished: '2026-11-30T12:00:20.000Z', overall: status === 'Passed' ? 'passed' : 'failed', tests: [{
              id: caseId, name: 'retest', status, durationSec: 5,
              ...(status === 'Failed' ? { expected: 'Balance 4', actual: 'Balance 5', steps: ['Open Leave'], failureType: 'Needs review', screenshot: '', video: '' } : {})
            }]
          }));
          for (let i = 0; i < 40; i++) {   // the run importer stores it within a second or two
            await wait(250);
            if (copyDb('SELECT COUNT(*) n FROM executions WHERE run_id = ?', folder).n) break;
          }
          await wait(500);
        };
        await finishedRun('us13_2026-11-30T12-00-00', 'Failed');
        let bug = await bugById(added.body.id);
        assert.equal(bug.pending, true, 'a failed retest run verified the bug'); assert.equal(bug.retests.length, 0);
        assert.equal(fakeAdo.state.items.get(Number(line.adoId)).fields['System.State'], 'Ready To Work');
        await finishedRun('us13_2026-11-30T12-05-00', 'Passed');
        bug = await bugById(added.body.id);
        assert.equal(bug.pending, false, bug.queue_reason);
        assert.ok((await call('GET', '/api/bugs?view=verified')).body.some((x) => x.id === bug.id), 'not in the Verified tab');
        assert.equal(bug.retests.length, 1); assert.equal(bug.retests[0].result, 'Verified'); assert.equal(bug.retests[0].tester_id, tester);
        assert.match(bug.retests[0].actual_result, /Automated retest passed/);
        // ADO is never changed by itself (1-Dec-2026): the retest waits for the tester's OK ("Send to ADO", after a window)
        assert.match(bug.retests[0].ado_update, /^not sent: automated retest — waiting for your OK/);
        assert.equal(fakeAdo.state.items.get(Number(line.adoId)).fields['System.State'], 'Ready To Work', 'an automated retest changed ADO without the tester\'s OK');
        const sent = await call('POST', `/api/bugs/${added.body.id}/retests/${bug.retests[0].id}/ado`, {});
        assert.equal(sent.status, 200, JSON.stringify(sent.body)); assert.equal(sent.body.sent, true, JSON.stringify(sent.body));
        bug = await bugById(added.body.id);
        assert.match(bug.retests[0].ado_update, /^sent: ADO #\d+ moved to UAT/);
        assert.equal(fakeAdo.state.items.get(Number(line.adoId)).fields['System.State'], 'UAT');
        assert.match((fakeAdo.state.items.get(Number(line.adoId)).comments || []).at(-1) || '', /Retest Verified/);
        // stored again (e.g. at the next start): nothing is recorded twice
        assert.equal((await bugById(added.body.id)).retests.length, 1);
      });
      await check('automated retest is decided once, on every linked case, in every browser: an old pass never verifies a reopened bug; a skipped case or another browser\'s failure keeps it pending', async () => {
        const added = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: retest run edge cases', attachments: [PNG('edge.png')] });
        assert.equal(added.status, 200, JSON.stringify(added.body));
        const id = added.body.id;
        const [caseId] = (await bugById(id)).cases;
        const other = copyDb('SELECT case_id FROM test_cases WHERE case_id != ? ORDER BY case_id LIMIT 1', caseId).case_id;
        const planFile = (folder) => path.join(reportsDir, folder, 'retest-bugs.json');
        const storeRun = async (folder, plan, tests) => {
          fs.mkdirSync(path.join(reportsDir, folder), { recursive: true });
          fs.writeFileSync(planFile(folder), JSON.stringify({ bugs: [id], testerId: tester, testerName: 'Validation', started: new Date().toISOString(), ...plan }));
          fs.writeFileSync(path.join(reportsDir, folder, 'summary.json'), JSON.stringify({
            environment: 'US13', build: 'not read', phase: 'Retest bug', started: new Date().toISOString(),
            finished: new Date().toISOString(), overall: 'passed', tests: tests.map(([cid, status]) => ({ id: cid, name: 'retest', status, durationSec: 5 }))
          }));
          for (let i = 0; i < 40 && !JSON.parse(fs.readFileSync(planFile(folder), 'utf8')).decided; i++) await wait(250);
          return JSON.parse(fs.readFileSync(planFile(folder), 'utf8'));
        };
        // 1. a linked case the run included was skipped: not verified
        let plan = await storeRun('us13_2026-12-01T09-00-00', { cases: { [id]: [caseId, other] } }, [[caseId, 'Passed'], [other, 'Skipped']]);
        assert.ok(plan.decided, 'the plan was not decided'); assert.match(plan.outcome[id], /not verified: .*did not pass/);
        assert.equal((await bugById(id)).pending, true, 'verified although a linked case was skipped');
        // 2. several browser types: Chromium failed, Firefox passed → not verified; the first run waits for the last
        plan = await storeRun('us13_2026-12-01T09-10-00', { cases: { [id]: [caseId] }, last: false }, [[caseId, 'Failed']]);
        assert.match(plan.outcome.all, /last browser/);
        assert.equal((await bugById(id)).retests.length, 0, 'the first browser decided alone');
        plan = await storeRun('us13_2026-12-01T09-12-00_firefox', { cases: { [id]: [caseId] }, earlierRuns: ['us13_2026-12-01T09-10-00'] }, [[caseId, 'Passed']]);
        assert.match(plan.outcome[id], /not verified/);
        assert.equal((await bugById(id)).pending, true, 'one browser\'s pass hid another browser\'s failure');
        // 3. verified by hand, a passing run while verified, then reopened by hand: storing that run again changes nothing
        assert.equal((await call('POST', `/api/bugs/${id}/retests`, { environment: 'US13', result: 'Verified', actual_result: 'validation: fixed' })).status, 200);
        const folder = 'us13_2026-12-01T09-20-00';
        plan = await storeRun(folder, { cases: { [id]: [caseId] } }, [[caseId, 'Passed']]);
        assert.equal(plan.outcome[id], 'already verified');
        const reopened = await call('POST', `/api/bugs/${id}/retests`, { environment: 'US13', result: 'Reopened', actual_result: 'validation: back again', attachments: [PNG('again.png')] });
        assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
        const before = (await bugById(id)).retests.length;
        // the next start (importer) stores every report folder again
        fs.writeFileSync(path.join(reportsDir, folder, 'summary.json'), fs.readFileSync(path.join(reportsDir, folder, 'summary.json')));
        await wait(2500);
        const after = await bugById(id);
        assert.equal(after.pending, true, 'an old passing run verified a reopened bug');
        assert.equal(after.retests.length, before, 'an old run added a retest');
      });
      await check('retest of a pushed bug with "Save in Test Lab only": ADO is not changed; Send to ADO sends it later', async () => {
        const added = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: retest kept for later', attachments: [PNG('later.png')] });
        assert.equal(added.status, 200, JSON.stringify(added.body));
        const line = (await call('POST', '/api/ado/push', { ids: [added.body.id] })).body.results[0];
        assert.equal(line.ok, true, JSON.stringify(line));
        const said = (fakeAdo.state.items.get(Number(line.adoId)).comments || []).length;
        const r = await call('POST', `/api/bugs/${added.body.id}/retests`, { environment: 'US13', result: 'Verified', actual_result: 'validation: later', sendAdo: false });
        assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.ado.sent, false); assert.equal(r.body.ado.later, true);
        const item = fakeAdo.state.items.get(Number(line.adoId));
        assert.equal(item.fields['System.State'], 'Ready To Work', 'ADO changed although the tester chose "later"');
        assert.equal((item.comments || []).length, said, 'a comment went to ADO');
        assert.match((await bugById(added.body.id)).retests[0].ado_update, /^not sent: kept in Test Lab/);
        const sent = await call('POST', `/api/bugs/${added.body.id}/retests/${r.body.id}/ado`, {});
        assert.equal(sent.body.sent, true, JSON.stringify(sent.body));
        assert.equal(fakeAdo.state.items.get(Number(line.adoId)).fields['System.State'], 'UAT');
      });
      // ---------- stage 3: retest results to ADO (pushed bugs only) ----------
      const retest = (bugId, result, extra = {}) => call('POST', `/api/bugs/${bugId}/retests`, { environment: 'US13', result, actual_result: `validation: ${result}`, ...extra });
      const comments = (adoId) => fakeAdo.state.items.get(Number(adoId)).comments || [];
      await check('ADO retest: Pass / Verified moves the ADO bug to UAT with the comment and the proof; the sync does not take it for someone else\'s change', async () => {
        const bug = await bugById(firstId);
        const filesBefore = fakeAdo.state.items.get(Number(bug.ado_id)).relations.length;
        const r = await retest(firstId, 'Verified', { remarks: 'checked twice', attachments: [PNG('fixed-proof.png')] });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal(r.body.ado.sent, true, JSON.stringify(r.body.ado)); assert.equal(r.body.ado.state, 'UAT');
        const item = fakeAdo.state.items.get(Number(bug.ado_id));
        assert.equal(item.fields['System.State'], 'UAT');
        const said = comments(bug.ado_id).at(-1) || '';
        assert.match(said, /Retest Verified/); assert.match(said, /checked twice/); assert.match(said, /fixed-proof\.png/);
        assert.equal(item.relations.length, filesBefore + 1, 'the proof is not attached in ADO');
        const saved = await bugById(firstId);
        assert.equal(saved.ado_state, 'UAT'); assert.equal(saved.ado_rev, item.rev);
        assert.equal(saved.adoHistory.filter((h) => h.to_state === 'UAT').length, 1);
        assert.match(saved.retests[0].ado_update, /^sent: ADO #\d+ moved to UAT/);
        assert.ok((await call('GET', '/api/bugs?view=verified')).body.some((x) => x.id === firstId), 'not in the Verified tab');
        assert.equal((await call('POST', '/api/ado/sync', { ids: [firstId] })).body.updated, 0, 'the sync took Test Lab\'s own change for someone else\'s');
      });
      let olderRetestId = 0;
      await check('ADO retest: Fail / Reopened moves it back to Ready To Work with comment and proof; Blocked and Unable to Test add only a comment', async () => {
        const bug = await bugByTitle('Validation: big recording');
        fakeAdo.state.devChange(bug.ado_id, { 'System.State': 'Resolved' });
        await call('POST', '/api/ado/sync', { ids: [bug.id] });
        const r = await retest(bug.id, 'Reopened', { attachments: [PNG('still-broken.png')] });
        assert.equal(r.body.ado.sent, true, JSON.stringify(r.body.ado)); assert.equal(r.body.ado.state, 'Ready To Work');
        assert.equal(fakeAdo.state.items.get(Number(bug.ado_id)).fields['System.State'], 'Ready To Work');
        assert.match(comments(bug.ado_id).at(-1), /Retest Reopened/);
        olderRetestId = r.body.id;
        for (const result of ['Blocked', 'Unable to Test']) {
          const c = comments(bug.ado_id).length;
          const x = await retest(bug.id, result);
          assert.equal(x.body.ado.sent, true, JSON.stringify(x.body.ado)); assert.match(x.body.ado.message, /stays Ready To Work/);
          assert.equal(fakeAdo.state.items.get(Number(bug.ado_id)).fields['System.State'], 'Ready To Work', `${result} changed the ADO state`);
          assert.equal(comments(bug.ado_id).length, c + 1); assert.match(comments(bug.ado_id).at(-1), new RegExp(`Retest ${result}`));
        }
      });
      await check('ADO retest: when ADO changed the bug after Test Lab last read it, nothing is overwritten; the retest is kept and "Send to ADO" sends it', async () => {
        // the colleague's bug: its own tester disconnected, so no automatic sync reads it in between
        const bug = await bugByTitle('Validation: colleague bug');
        fakeAdo.state.devChange(bug.ado_id, { 'System.State': 'Closed' }, 'Lead One');
        const r = await retest(bug.id, 'Verified', { attachments: [PNG('colleague-fixed.png')] });
        assert.equal(r.status, 200, 'the retest itself must be saved');
        assert.equal(r.body.ado.sent, false); assert.match(r.body.ado.message, /changed in ADO after Test Lab last read it/); assert.match(r.body.ado.message, /"Closed".*Lead One/);
        assert.equal(fakeAdo.state.items.get(Number(bug.ado_id)).fields['System.State'], 'Closed', 'ADO was overwritten');
        assert.equal(comments(bug.ado_id).length, 0, 'a comment went to ADO');
        assert.equal((await bugById(bug.id)).ado_state, 'Closed', 'Test Lab does not show the new ADO state');
        const again = await call('POST', `/api/bugs/${bug.id}/retests/${r.body.id}/ado`, {});
        assert.equal(again.status, 200, JSON.stringify(again.body)); assert.equal(again.body.sent, true, JSON.stringify(again.body));
        assert.equal(fakeAdo.state.items.get(Number(bug.ado_id)).fields['System.State'], 'UAT');
        assert.match((await bugById(bug.id)).retests[0].ado_update, /^sent:/);
        assert.equal((await call('POST', `/api/bugs/${bug.id}/retests/${r.body.id}/ado`, {})).status, 400, 'sent twice');
      });
      await check('ADO retest: only a bug\'s latest retest can be sent again (an older result never overwrites a newer one)', async () => {
        const bug = await bugByTitle('Validation: big recording');
        const r = await call('POST', `/api/bugs/${bug.id}/retests/${olderRetestId}/ado`, {});
        assert.equal(r.status, 400); assert.match(r.body.error, /latest retest/);
      });
      await check('ADO retest: when ADO\'s rules refuse the state change, the comment and proof still go and the tester is told', async () => {
        const bug = (await call('GET', '/api/bugs?view=all')).body.find((b) => b.origin_case_id === caseId);
        fakeAdo.state.refuseStates.add('UAT');
        try {
          const r = await retest(bug.id, 'Verified', { attachments: [PNG('rule.png')] });
          assert.equal(r.body.ado.sent, true, JSON.stringify(r.body.ado)); assert.equal(r.body.ado.state, 'Ready To Work');
          assert.match(r.body.ado.notes.join(' '), /did not allow moving it to "UAT"/);
          assert.match(comments(bug.ado_id).at(-1), /Retest Verified/);
        } finally { fakeAdo.state.refuseStates.delete('UAT'); }
      });
      await check('ADO retest: a bug that was not pushed from Test Lab (ADO CSV) is never written to ADO', async () => {
        const csv = await bugByTitle('Validation CSV bug');
        const r = await retest(csv.id, 'Blocked');
        assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.ado, null);
        assert.match((await bugById(csv.id)).retests[0].ado_update, /^prepared:/);
        assert.ok(!fakeAdo.state.requests.some((q) => q.method === 'PATCH' && q.path.endsWith('/990001')), 'Test Lab wrote to a CSV bug');
      });
      await check('ADO retest: a retest an older Test Lab saved as "prepared" after the push can still be sent; one recorded before the push cannot', async () => {
        const added = await call('POST', '/api/bugs', { ...manualBug, title: 'Validation: retested before push', attachments: [PNG('early.png')] });
        const early = await retest(added.body.id, 'Blocked');                 // not in ADO yet: only prepared
        assert.match((await bugById(added.body.id)).retests[0].ado_update, /^prepared:/);
        await wait(1100);                                                      // times are kept to the second
        assert.equal((await call('POST', '/api/ado/push', { ids: [added.body.id] })).body.results[0].ok, true);
        const refused = await call('POST', `/api/bugs/${added.body.id}/retests/${early.body.id}/ado`, {});
        assert.equal(refused.status, 400); assert.match(refused.body.error, /before the bug was pushed/);
        // what the stage 1 Test Lab did after a push: the retest was kept as "prepared", nothing sent
        await wait(1100);
        assert.equal((await call('DELETE', '/api/ado/connection')).status, 200);
        const later = await retest(added.body.id, 'Verified', { attachments: [PNG('old-lab.png')] });
        assert.equal(later.body.ado.sent, false);
        {
          const { DatabaseSync } = require('node:sqlite');
          const copy = new DatabaseSync(path.join(dir, 'testlab.db'));
          try { copy.exec('PRAGMA busy_timeout = 5000'); copy.prepare("UPDATE retests SET ado_update = 'prepared: Retest Verified (saved by an older Test Lab)' WHERE id = ?").run(later.body.id); } finally { copy.close(); }
        }
        assert.equal((await call('POST', '/api/ado/connection', { projectUrl: fakeAdo.projectUrl, token: TOKEN })).status, 200);
        const bug = await bugById(added.body.id);
        const sent = await call('POST', `/api/bugs/${added.body.id}/retests/${later.body.id}/ado`, {});
        assert.equal(sent.status, 200, JSON.stringify(sent.body)); assert.equal(sent.body.sent, true, JSON.stringify(sent.body));
        assert.equal(fakeAdo.state.items.get(Number(bug.ado_id)).fields['System.State'], 'UAT');
        assert.match(comments(bug.ado_id).at(-1), /Retest Verified/);
      });
      await check('ADO retest: not connected, or the bug no longer followed: the retest is saved, ADO is not changed, and the tester is told why', async () => {
        const gone = await bugByTitle('Validation: push all 2');            // deleted in ADO earlier
        const g = await retest(gone.id, 'Blocked');
        assert.equal(g.body.ado.sent, false); assert.match(g.body.ado.message, /no longer follows/);
        const bug = await bugByTitle('Validation: push all 1');
        assert.equal((await call('DELETE', '/api/ado/connection')).status, 200);
        const r = await retest(bug.id, 'Blocked');
        assert.equal(r.status, 200); assert.equal(r.body.ado.sent, false); assert.match(r.body.ado.message, /Connect your ADO/);
        assert.equal((await call('POST', '/api/ado/connection', { projectUrl: fakeAdo.projectUrl, token: TOKEN })).status, 200);
        const c = comments(bug.ado_id).length;
        const again = await call('POST', `/api/bugs/${bug.id}/retests/${r.body.id}/ado`, {});
        assert.equal(again.body.sent, true, JSON.stringify(again.body)); assert.equal(comments(bug.ado_id).length, c + 1);
      });
      await check('settings: the ADO sync interval must be 0–1440 minutes', async () => {
        assert.equal((await call('PUT', '/api/settings', { 'ado.sync.minutes': 'often' })).status, 400);
        assert.equal((await call('PUT', '/api/settings', { 'ado.sync.minutes': '5' })).status, 200);
      });

      await check('ADO: Disconnect removes the token; pushing then asks to connect', async () => {
        assert.equal((await call('DELETE', '/api/ado/connection')).status, 200);
        assert.equal((await call('GET', '/api/ado/status')).body.connected, false);
        assert.equal(copyDb('SELECT COUNT(*) n FROM ado_connections').n, 0);
        const r = await call('POST', '/api/ado/push', { ids: [pushedId] });
        assert.equal(r.status, 400); assert.match(r.body.error, /Connect your ADO/);
      });
    } finally { await fakeAdo.close(); }

    await check('a retest Verified without proof is saved (proof is optional to verify; tester\'s rule, 30-Nov-2026)', async () => {
      const bugId = (await call('GET', '/api/failures?status=all')).body.find((f) => f.case_id === caseId && f.bug_id).bug_id;
      const r = await call('POST', `/api/bugs/${bugId}/retests`, { environment: 'US13', result: 'Verified', actual_result: 'fixed, no proof attached' });
      assert.equal(r.status, 200, `Verified without proof was refused: ${JSON.stringify(r.body)}`);
      const saved = (await call('GET', `/api/bugs/${bugId}`)).body.retests.find((x) => x.actual_result === 'fixed, no proof attached');
      assert.equal(saved?.result, 'Verified'); assert.equal(saved.attachments.length, 0);
    });

    await check('the side panel shows Test Lab\'s own build: number = commits, the commit, the start time, no restart needed', async () => {
      const { execFileSync } = require('node:child_process');
      const r = await call('GET', '/api/build-info');
      assert.equal(r.status, 200);
      assert.equal(r.body.commit, execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim());
      assert.equal(r.body.number, Number(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()));
      assert.ok(r.body.startedAt); assert.equal(r.body.restartNeeded, false);
    });
    await check('Test Lab listens on this computer only (by default)', async () => {
      const info = await call('GET', '/api/server-info');
      assert.equal(info.body.host, '127.0.0.1'); assert.equal(info.body.shared, false);
      const outside = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
      for (const address of outside) {
        const reached = await fetch(`http://${address}:${port}/api/environments`, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
        assert.equal(reached, false, `reachable on ${address}`);
      }
    });
    await check('code changed (npm run dev watcher): with no run going, Test Lab stops cleanly so it can start again', async () => {
      const port2 = await freePort();
      const second = spawn(process.execPath, [path.join(ROOT, 'dashboard', 'server.js')], {
        cwd: ROOT, env: { ...process.env, TESTLAB_DB: path.join(dir, 'testlab.db'), TESTLAB_PORT: String(port2), TESTLAB_HOST: '', TESTLAB_REPORTS_DIR: reportsDir },
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
      const exited = new Promise((r) => second.once('exit', (code) => r(code)));
      try {
        let up = false;
        for (let i = 0; i < 60 && !up; i++) {
          up = await fetch(`http://127.0.0.1:${port2}/api/environments`).then(() => true, () => false);
          if (!up) await new Promise((r) => setTimeout(r, 500));
        }
        assert.ok(up, 'the second Test Lab did not start');
        const info = await fetch(`http://127.0.0.1:${port2}/api/build-info`, { headers: { 'X-Tester': String(tester) } }).then((r) => r.json());
        assert.equal(info.autoRestart, true); assert.equal(info.restartPending, null);
        // an open Runs screen (live run list) must not hold the restart up (server.close waits for open connections)
        const ctrl = new AbortController();
        const stream = await fetch(`http://127.0.0.1:${port2}/api/runs/stream`, { headers: { 'X-Tester': String(tester) }, signal: ctrl.signal });
        assert.equal(stream.status, 200);
        second.send({ type: 'restart' });
        const code = await Promise.race([exited, new Promise((r) => setTimeout(() => r('still running after 5 s'), 5_000))]);
        ctrl.abort();
        assert.equal(code, 0, `Test Lab did not stop for the restart (${code})`);
      } finally { if (second.exitCode === null) second.kill(); }
    });
  } finally {
    server.kill();
    await new Promise((r) => server.once('close', r));
    fs.rmSync(dir, { recursive: true, force: true });
    if (failures.length) console.log('\nServer output:\n' + serverLog.split('\n').slice(-15).join('\n'));
  }
}

// ---------- rules, in this process, on a NEW empty database ----------
// (new automated tests from the spec files, and bugs built from a failing run's recorded steps)
async function ruleChecks() {
  console.log('Rules (on a new, empty database)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'testlab-rules-'));
  process.env.TESTLAB_DB = path.join(dir, 'rules.db');
  const { get, all, db } = require('../server/db');
  const { registerAutomatedCases, recordFailure, decideBug } = require('../server/autobug');
  const { changeCaseStates, approveCases, findSimilarCases } = require('../server/workflow');
  const { storeFile, evidenceOf } = require('../server/evidence');
  const baselineId = require('../config/approval-baseline.json').caseIds[0];
  const fake = (id, tags = []) => ({ id, name: `Validation ${id}`, tags, file: 'validation.spec.js', phase: 'smoke', module: 'Validation' });
  const suiteOf = (kind) => get('SELECT id FROM suites WHERE kind = ?', kind).id;
  const listedIn = (id) => all('SELECT s.kind FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = ?', id).map((r) => r.kind);
  const state = (id) => get('SELECT state FROM test_cases WHERE case_id = ?', id)?.state;
  try {
    await check('the dashboard never uses the browser\'s own confirm / alert / prompt boxes (askConfirm / askText instead)', () => {
      const pub = path.join(ROOT, 'dashboard', 'public');
      const files = ['index.html', ...fs.readdirSync(path.join(pub, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`)];
      // split on \r?\n: on Windows git checks the files out with CRLF, and a "\r" left on a line stops the
      // comment strip below (// … $) from removing the comment (30-Nov-2026: core.js's comment was flagged)
      const found = files.flatMap((f) => fs.readFileSync(path.join(pub, f), 'utf8').split(/\r?\n/)
        .map((line, i) => (/(^|[^\w.$])(window\.)?(confirm|alert|prompt)\s*\(/.test(line.replace(/\/\/.*$/, '')) ? `${f}:${i + 1}: ${line.trim()}` : null)).filter(Boolean));
      assert.deepEqual(found, [], `native dialog(s) found:\n${found.join('\n')}`);
    });
    await check('an automated test that existed on 30-Nov starts Active; a NEW one starts Awaiting approval', () => {
      registerAutomatedCases([fake(baselineId), fake('E2E-VAL-901')]);
      assert.equal(state(baselineId), 'active');
      assert.equal(state('E2E-VAL-901'), 'awaiting-approval');
      assert.match(get("SELECT note FROM case_state_history WHERE case_id = 'E2E-VAL-901'").note, /New automated test/);
    });
    await check('shared case files: a pull that brings a spec and its newer case file keeps the file\'s version (start-up imports the files before it registers the tests)', () => {
      // 2-Dec-2026: LP-DEF-15 was "Run by hand" and approved here; the teammate's newer file made it automated and the
      // same pull brought its spec. Registering the spec first stamped the old copy Active "now", so the newer file lost.
      process.env.TESTLAB_CASES_DIR = path.join(dir, 'cases');
      fs.mkdirSync(process.env.TESTLAB_CASES_DIR, { recursive: true });
      const caseFiles = require('../server/caseFiles');
      const id = 'LP-VAL-950';
      db.prepare(`INSERT INTO test_cases (case_id, module, scenario, state, run_mode, manual_reason, updated_at)
                  VALUES (?, 'Validation', 'Validation shared case', 'approved', 'manual', 'Needs a new employee. Run by hand.', '2026-12-02 07:00:00')`).run(id);
      const file = path.join(process.env.TESTLAB_CASES_DIR, `${id}.json`);
      fs.writeFileSync(file, `${JSON.stringify({ case_id: id, module: 'Validation', scenario: 'Validation shared case', state: 'active', run_mode: '',
        manual_reason: '', suites: [], requested_suites: [], updated_at: '2026-12-02 11:11:28' }, null, 2)}\n`);
      // the start-up order of dashboard/server.js: case files, then the automated tests, then the export
      caseFiles.importCases();
      registerAutomatedCases([fake(id)]);
      caseFiles.exportCases();
      const row = get('SELECT state, run_mode, manual_reason FROM test_cases WHERE case_id = ?', id);
      assert.deepEqual({ ...row }, { state: 'active', run_mode: '', manual_reason: '' }, 'the newer case file lost to the older copy');
      assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).run_mode, '', 'the older copy was written back over the case file');
      // and dashboard/server.js really reads the case files before the import that registers the tests
      const src = fs.readFileSync(path.join(ROOT, 'dashboard', 'server.js'), 'utf8');
      assert.ok(src.indexOf('caseFiles.importCases()') > -1 && src.indexOf('caseFiles.importCases()') < src.indexOf('importAll('),
        'dashboard/server.js must call caseFiles.importCases() before importAll()');
      // requested testing types travel only while a case waits for approval: a leftover on an approved case differs
      // per Test Lab, and each one wrote its own, so the files showed as changed after every pull (LP-DEF-03 …)
      const e2e = suiteOf('E2E');
      db.prepare('UPDATE test_cases SET requested_suites = ? WHERE case_id = ?').run(String(e2e), id);
      db.prepare(`INSERT INTO test_cases (case_id, module, scenario, state, requested_suites) VALUES ('LP-VAL-951', 'Validation', 'Validation waiting case', 'awaiting-approval', ?)`).run(String(e2e));
      caseFiles.exportCases();
      const fileOfCase = (c) => JSON.parse(fs.readFileSync(path.join(process.env.TESTLAB_CASES_DIR, `${c}.json`), 'utf8'));
      assert.deepEqual(fileOfCase(id).requested_suites, [], 'an Active case shared its leftover requested testing type');
      assert.deepEqual(fileOfCase('LP-VAL-951').requested_suites, ['E2E'], 'a waiting case lost its requested testing type');
      delete process.env.TESTLAB_CASES_DIR;
    });
    await check('registering again changes nothing (no duplicates, no state change)', () => {
      registerAutomatedCases([fake(baselineId), fake('E2E-VAL-901')]);
      assert.equal(get("SELECT COUNT(*) n FROM test_cases WHERE case_id IN (?, 'E2E-VAL-901')", baselineId).n, 2);
      assert.equal(state('E2E-VAL-901'), 'awaiting-approval');
    });
    await check('a case Approved before its automated test existed becomes Active when the test appears', () => {
      db.prepare("INSERT INTO test_cases (case_id, scenario, state) VALUES ('E2E-VAL-902', 'Approved, test still to write', 'approved')").run();
      registerAutomatedCases([fake('E2E-VAL-902')]);
      assert.equal(state('E2E-VAL-902'), 'active');
      assert.match(get("SELECT note FROM case_state_history WHERE case_id = 'E2E-VAL-902' ORDER BY id DESC").note, /automated test was added/);
    });
    await check('a NEW automated test tagged @regression joins Regression only when approved', () => {
      registerAutomatedCases([fake('REG-VAL-903', ['regression', 'leave'])]);
      assert.equal(state('REG-VAL-903'), 'awaiting-approval');
      assert.deepEqual(listedIn('REG-VAL-903'), [], 'listed before approval');
      approveCases(['REG-VAL-903'], '', { name: 'validation' }, new Set(['REG-VAL-903']));
      assert.equal(state('REG-VAL-903'), 'active');
      assert.deepEqual(listedIn('REG-VAL-903'), ['Regression']);
    });
    await check('a NEW automated test without a type tag is in no suite; Approve needs the reviewer to choose one', () => {
      registerAutomatedCases([fake('E2E-VAL-904')]);
      assert.deepEqual(listedIn('E2E-VAL-904'), [], 'Test Lab guessed a suite');
      assert.throws(() => approveCases(['E2E-VAL-904'], '', { name: 'validation' }, new Set(['E2E-VAL-904'])), /no testing type/);
      assert.equal(state('E2E-VAL-904'), 'awaiting-approval', 'state changed although Approve was refused');
      approveCases(['E2E-VAL-904'], '', { name: 'validation' }, new Set(['E2E-VAL-904']), [suiteOf('E2E')]);
      assert.deepEqual(listedIn('E2E-VAL-904'), ['E2E']);
    });
    await check('Create bug is refused while the failure has no screenshot or recording', () => {
      changeCaseStates(['E2E-VAL-901'], 'active', '', { name: 'validation' }, new Set(['E2E-VAL-901']));
      const { reviewId } = recordFailure({
        caseId: 'E2E-VAL-901', environment: 'US13', build: '3.7.18', actual: '"Leave applied" was not found on the page',
        expected: '"Leave applied" is visible', steps: ['Open /app/leave', 'Click the "Apply" button', 'Check that "Leave applied" is visible   ← failed here'], source: 'automation', runId: 'validation'
      });
      const out = decideBug(reviewId, { id: null, name: 'validation' });
      assert.equal(out.action, 'needs-evidence'); assert.equal(out.bugId, undefined);
      assert.equal(get('SELECT COUNT(*) n FROM bugs').n, 0, 'a bug was created without evidence');
    });
    await check('Create bug on an automated failure uses the recorded steps, expected and actual result, and keeps the evidence', () => {
      const reviewId = get("SELECT id FROM failure_reviews WHERE case_id = 'E2E-VAL-901'").id;
      const shot = path.join(dir, 'shot.png'); fs.writeFileSync(shot, Buffer.from(PNG('x').data.split(',')[1], 'base64'));
      const video = path.join(dir, 'video.webm'); fs.writeFileSync(video, 'not a real video');
      storeFile('failure', reviewId, shot, 'E2E-VAL-901-test-failed-1.png'); storeFile('failure', reviewId, video, 'E2E-VAL-901-video.webm');
      const out = decideBug(reviewId, { id: null, name: 'validation' });
      assert.deepEqual(evidenceOf('bug', out.bugId).map((a) => a.kind).sort(), ['image', 'video']);
      assert.ok(fs.existsSync(path.join(dir, 'attachments')), 'evidence not stored next to the copy database');
      const bug = get('SELECT * FROM bugs WHERE id = ?', out.bugId);
      assert.equal(bug.expected_result, '"Leave applied" is visible');
      assert.equal(bug.actual_result, '"Leave applied" was not found on the page');
      assert.match(bug.repro_steps, /1\. Open \/app\/leave\n2\. Click the "Apply" button\n3\. Check that "Leave applied" is visible {3}← failed here/);
      assert.match(bug.repro_steps, /Server: US13 3\.7\.18/);
      assert.equal(all('SELECT * FROM bug_cases WHERE bug_id = ?', out.bugId).length, 1);
      assert.match(bug.title, /^\[Auto\] E2E-VAL-901 failed/);
    });
    await check('Create bug on a MANUAL failure is titled [Manual], not [Auto]', () => {
      const { reviewId } = recordFailure({
        caseId: 'E2E-VAL-902', environment: 'US13', build: '3.7.18', actual: 'A second request was created',
        expected: 'An error is shown', source: 'manual', userName: 'validation'
      });
      const shot = path.join(dir, 'manual.png'); fs.writeFileSync(shot, Buffer.from(PNG('x').data.split(',')[1], 'base64'));
      storeFile('failure', reviewId, shot, 'E2E-VAL-902-manual.png');
      const out = decideBug(reviewId, { id: null, name: 'validation' });
      assert.match(get('SELECT title FROM bugs WHERE id = ?', out.bugId).title, /^\[Manual\] E2E-VAL-902 failed/);
    });
    await check('similar test cases: the case about the same thing ranks above longer cases that only share some words', () => {
      const add = db.prepare("INSERT INTO test_cases (case_id, module, scenario, state) VALUES (?, 'Leave', ?, 'active')");
      add.run('SIM-VAL-1', 'Cancelling an approved full-day leave: balance returns, roster not restored');
      add.run('SIM-VAL-2', 'Cancelling an approved leave restores the balance');
      add.run('SIM-VAL-3', 'Leave balance goes down after the Admin approves the leave');
      const hits = findSimilarCases('Leave balance not reduced after Admin approves Casual Leave', 'Leave');
      assert.equal(hits[0]?.case_id, 'SIM-VAL-3', JSON.stringify(hits));
      assert.ok(hits.every((h) => h.score >= 0 && h.score <= 100), 'score outside 0–100 %');
    });
    await check('.env as it is now: a changed line counts at once and a deleted line stops counting, without a restart (made-up .env)', () => {
      const envFile = path.join(dir, 'made-up.env');
      const before = process.env.TESTLAB_ENV_FILE;
      fs.writeFileSync(envFile, 'VAL_KEEP=one\nVAL_REMOVE_ME=two\n');
      process.env.TESTLAB_ENV_FILE = envFile;
      try {
        const { freshDotEnv } = require('../server/routes/automation');
        freshDotEnv();
        assert.deepEqual([process.env.VAL_KEEP, process.env.VAL_REMOVE_ME], ['one', 'two']);
        fs.writeFileSync(envFile, 'VAL_KEEP=changed\n');
        freshDotEnv();
        assert.deepEqual([process.env.VAL_KEEP, process.env.VAL_REMOVE_ME], ['changed', undefined]);
      } finally {
        if (before === undefined) delete process.env.TESTLAB_ENV_FILE; else process.env.TESTLAB_ENV_FILE = before;
        delete process.env.VAL_KEEP;
      }
    });
    await check('a run whose Time Machine travel was not switched OFF gets a warning (log, run card, audit); a clean run does not', () => {
      const { warnAboutCleanup } = require('../server/routes/automation');
      const folder = path.join(dir, 'reports-cleanup', 'us3_2026-12-01T10-00-00');
      fs.mkdirSync(folder, { recursive: true });
      const head = '# Clean-up\n\n| When (UTC) | Run | What to check / undo |\n|---|---|---|\n';
      const row = (t) => `| 2026-12-01 10:00 | run | ${t} |\n`;
      const runOf = () => ({ runId: 'us3_2026-12-01T10-00-00', envName: 'US3', runDir: path.relative(ROOT, folder), log: [] });
      fs.writeFileSync(path.join(folder, 'cleanup.md'), head + row('Time Machine travel to Tue Dec 01 2026 started (all organisations on this server).'));
      let r = runOf(); warnAboutCleanup(r, { id: null, name: 'Validation' });
      assert.match(r.warning || '', /Time Machine may still be ON on US3/); assert.match(r.log.at(-1), /^⚠/);
      fs.appendFileSync(path.join(folder, 'cleanup.md'), row('Time Machine switched OFF (message "Sucess").'));
      r = runOf(); warnAboutCleanup(r, { id: null, name: 'Validation' });
      assert.equal(r.warning, undefined, 'warned although the travel was switched OFF');
      fs.appendFileSync(path.join(folder, 'cleanup.md'), row('FAILED to switch Time Machine OFF automatically (page closed) — switch it OFF by hand now.'));
      r = runOf(); warnAboutCleanup(r, { id: null, name: 'Validation' });
      assert.match(r.warning || '', /may still be ON/, 'a failed switch-OFF was not warned about');
    });
    await check('a run\'s own key (run-data saves) never reaches the pages: the run list and /api/status leave it out', () => {
      const { publicRun } = require('../server/routes/automation');
      const shown = publicRun({ runId: 'r1', status: 'running', runToken: 'secret-key', child: {}, log: ['x'], selected: [] });
      assert.equal('runToken' in shown, false, 'the run key is shown');
      assert.equal(JSON.stringify(shown).includes('secret-key'), false);
      assert.equal(shown.runId, 'r1');
    });
    await check('step runner language: every step form is understood; test data placeholders and dates', () => {
      const { readiness, fillPlaceholders, dateValue } = require('../utils/caseSteps');
      const all = readiness({
        expected: 'x', steps: ['Sign in as Admin', 'Open /app/leave/leavestatus', 'Open Leave → Apply Leave', 'Click the "Submit" button', 'Click "Casual Leave"',
          'Enter "QA {random}" in the "Reason" field', 'Choose "Casual Leave" in the "Leave Type" field', 'Pick the date "{workday+7}" in the "Start Date" field',
          'Check that "Leave submitted" is visible', 'Check that "Delete" is not visible', 'Check that the "Number of Leaves" field shows "1"',
          'Check that the page address contains "/leave"', 'Wait 3 seconds', 'Press Enter'].map((s, i) => `${i + 1}. ${s}`).join('\n')
      });
      assert.equal(all.ready, true, JSON.stringify(all.problems));
      const now = new Date(2026, 10, 27);   // Friday 27-Nov-2026
      assert.equal(fillPlaceholders('{today+3}', now), '30/11/2026');
      assert.equal(dateValue('{workday+1}', now).getDate(), 30, 'Saturday must move to Monday');
      assert.equal(fillPlaceholders('QA-{random}', now, '1234'), 'QA-1234');
      assert.equal(readiness({ steps: '1. Enter "{tomorrow}" in the "Date" field\n2. Check that "x" is visible', expected: 'x' }).problems[0].step, 1);
    });
    await check('every spec file and helper loads in Playwright (playwright test --list: no error, tests found) — nothing signs in', () => {
      const listed = require('child_process').spawnSync(process.execPath, [path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '--list', '--reporter=list'],
        { cwd: ROOT, encoding: 'utf8', timeout: 180_000, env: { ...process.env, RUN_DIR: path.join(dir, 'list-run') } });   // its report folder: in the temp folder, never reports/
      const out = `${listed.stdout || ''}${listed.stderr || ''}`;
      const total = Number((out.match(/Total: (\d+) tests? in \d+ files?/) || [])[1] || 0);
      assert.equal(listed.status, 0, out.split('\n').filter((l) => /Error/.test(l)).slice(0, 3).join(' | ') || `exit ${listed.status}`);
      assert.ok(total > 1000, `only ${total} tests listed: a spec or helper does not load`);
    });
    await check('HTML report: a typed password is masked in every step title (saved login\'s *_PASSWORD, or any password field)', () => {
      process.env.VAL_US13_ADMIN_PASSWORD = 'Made-up-pw-9182';      // set before the reporter is first loaded
      const { maskStep } = require('../reporters/summary-reporter');
      const fill = { title: 'Fill "Made-up-pw-9182"', subtitle: "locator('#user')", params: { value: 'Made-up-pw-9182' } };
      maskStep(fill);
      assert.equal(fill.title, 'Fill "•••"'); assert.equal(fill.params.value, '•••');
      const field = { title: 'Fill "not-in-env-123"', subtitle: "getByLabel('Password')", params: { value: 'not-in-env-123' } };
      maskStep(field);
      assert.equal(field.title, 'Fill "•••"', 'a value typed in a password field is shown');
      const plain = { title: 'Fill "QA Auto Branch"', subtitle: "getByLabel('Branch')", params: { value: 'QA Auto Branch' } };
      maskStep(plain);
      assert.equal(plain.title, 'Fill "QA Auto Branch"', 'an ordinary value was hidden');
      delete process.env.VAL_US13_ADMIN_PASSWORD;
    });
    await check('VS Code runs: a second run in the same VS Code process gets its own report folder; a Test Lab run keeps the folder Test Lab named', () => {
      const Reporter = require('../reporters/summary-reporter');
      const before = { RUN_DIR: process.env.RUN_DIR, TESTLAB_OWN_RUN_DIR: process.env.TESTLAB_OWN_RUN_DIR };
      const first = path.join(dir, 'reports', 'us13_2026-11-30T07-13-55');
      fs.mkdirSync(first, { recursive: true });
      fs.writeFileSync(path.join(first, 'summary.json'), '{"tests":[]}');      // the earlier VS Code run's summary
      const test = { title: 'SMK-LGN-01 Admin signs in @smoke', annotations: [], location: { file: 'login.spec.js' } };
      const result = { status: 'failed', errors: [{ message: 'page.goto: Target page, context or browser has been closed' }], attachments: [], annotations: [], duration: 1200, steps: [] };
      try {
        process.env.RUN_DIR = first; process.env.TESTLAB_OWN_RUN_DIR = first;   // the folder the config named in VS Code
        const vsCode = new Reporter(); vsCode.onBegin(); vsCode.onTestEnd(test, result); vsCode.onEnd({ status: 'failed' });
        assert.notEqual(path.resolve(vsCode.runDir), path.resolve(first), 'the second run wrote into the first run\'s folder');
        assert.equal(JSON.parse(fs.readFileSync(path.join(first, 'summary.json'), 'utf8')).tests.length, 0, 'the first run\'s summary was overwritten');
        const second = JSON.parse(fs.readFileSync(path.join(vsCode.runDir, 'summary.json'), 'utf8'));
        assert.equal(second.tests[0].id, 'SMK-LGN-01'); assert.equal(second.tests[0].status, 'Failed');
        process.env.TESTLAB_OWN_RUN_DIR = '';                                       // a folder Test Lab named
        const testLab = new Reporter(); testLab.onBegin();
        assert.equal(path.resolve(testLab.runDir), path.resolve(first), 'a Test Lab run was moved to another folder');
      } finally {
        for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      }
    });
    // ---------- speed plan, Phase 0 + 1 (2-Dec-2026) ----------
    await check('Run speed: Automatic = Smoke watch, Regression / E2E or over 50 cases background, others fast; Production always watch; speed-ups off = watch; an Admin\'s choice wins', () => {
      const { resolveSpeed } = require('../server/runSpeed');
      const r = (o) => resolveSpeed({ asked: 'auto', production: false, phases: ['sanity'], cases: 10, speedups: true, ...o });
      assert.equal(r({ phases: ['smoke'] }), 'watch');
      assert.equal(r({ phases: ['smoke', 'regression'] }), 'background');
      assert.equal(r({ phases: ['e2e'], cases: 3 }), 'background');
      assert.equal(r({ phases: ['sanity'], cases: 51 }), 'background');
      assert.equal(r({}), 'fast');
      assert.equal(r({ production: true, asked: 'background' }), 'watch');
      assert.equal(r({ speedups: false }), 'watch');
      assert.equal(r({ asked: 'fast', phases: ['smoke'] }), 'fast');
      const cfg = require('child_process').spawnSync(process.execPath, ['-e', `process.argv = ['node', 'playwright', 'test', '--grep', process.env.G]; const c = require(${JSON.stringify(path.join(ROOT, 'playwright.config.js'))}); console.log(JSON.stringify({ speed: process.env.RUN_SPEED, slowMo: c.use.launchOptions.slowMo, headless: c.use.headless, trace: c.use.trace }))`],
        { cwd: ROOT, encoding: 'utf8', env: { ...process.env, G: 'E2E-X-001', RUN_DIR: path.join(dir, 'cfg-run'), RUN_SPEED: 'background', RUN_SPEEDUPS: '', RUN_TRACE: '' } });
      const seen = JSON.parse(cfg.stdout.trim().split('\n').pop());
      assert.deepEqual(seen, { speed: 'background', slowMo: 0, headless: true, trace: 'off' }, 'background: no window, no pauses, no traces');
    });
    await check('Timing report: each test\'s time is split by what it was spent on and adds up to its duration; speed-up waits never become steps to reproduce', () => {
      const Reporter = require('../reporters/summary-reporter');
      const S = (category, title, duration, steps = [], error) => ({ category, title, duration, steps, error });
      const result = { status: 'failed', duration: 20_000, errors: [{ message: 'expect(locator).toBeVisible() failed' }], attachments: [], annotations: [], steps: [
        S('hook', 'Before Hooks', 3000, [S('fixture', 'browser', 2000), S('hook', 'beforeAll hook', 900, [S('test.step', 'Sign in as qaAdmin', 600), S('pw:api', 'Click', 100)])]),
        S('test.step', 'Sign in as admin', 4000, [S('pw:api', 'Navigate to "/app/dashboard"', 3000)]),
        S('pw:api', 'Wait for timeout', 1500), S('test.step', 'Wait for the app (at most 1.5 s)', 900),
        S('pw:api', 'Wait for load state "networkidle"', 2000), S('pw:api', 'Wait for', 3000, [], { message: 'locator.waitFor: Timeout 3000ms exceeded.' }),
        S('pw:api', 'Click getByRole(\'button\', { name: \'Save\' })', 300), S('expect', 'Expect "toBeVisible"', 400, [], { message: 'Timed out 400ms waiting for expect(locator).toBeVisible()' }),
      ] };
      const t = Reporter.timeBreakdown(result);
      assert.deepEqual(t, { hiddenTimeouts: 3, signIn: 4.6, appWaits: 0.9, setup: 0.3, fixedSleeps: 1.5, idleWaits: 2, checks: 0.4, actions: 0.3, browser: 2.1, other: 4.9 });
      assert.equal(Math.round(Object.values(t).reduce((a, b) => a + b, 0) * 10) / 10, 20, 'the parts add up to the test\'s time');
      const before = { RUN_DIR: process.env.RUN_DIR, TESTLAB_OWN_RUN_DIR: process.env.TESTLAB_OWN_RUN_DIR };
      try {
        process.env.RUN_DIR = path.join(dir, 'timing-run'); process.env.TESTLAB_OWN_RUN_DIR = '';
        const rep = new Reporter(); rep.onBegin();
        rep.onTestEnd({ title: 'E2E-ORGP-075 Holiday page @e2e', annotations: [], location: { file: 'holiday.spec.js' } }, result);
        rep.onEnd({ status: 'failed' });
        const s = JSON.parse(fs.readFileSync(path.join(process.env.RUN_DIR, 'summary.json'), 'utf8'));
        assert.ok(s.settings && s.timing && s.timing.totals.signIn === 4.6, 'summary.json has the run\'s settings and timing');
        assert.ok(!s.tests[0].steps.some((x) => /^Wait for the app/.test(x)), `a speed-up wait became a step to reproduce: ${s.tests[0].steps.join(' / ')}`);
        assert.ok(s.tests[0].steps.includes('Sign in as admin'), 'signing in is one step');
        assert.match(fs.readFileSync(path.join(process.env.RUN_DIR, 'summary.md'), 'utf8'), /## Where the time went/);
      } finally {
        for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      }
    });
    await check('Stop early: 3 failures in a row that could not reach HRMNest → the rest are not run (with the reason); one test looks again every 2 min; other failures never count', () => {
      const before = process.env.RUN_DIR;
      process.env.RUN_DIR = path.join(dir, 'health-run');
      try {
        const h = require('../utils/envHealth');
        for (let i = 0; i < 2; i++) h.recordResult({ status: 'failed', errorText: 'page.goto: net::ERR_CONNECTION_REFUSED at https://x' });
        assert.equal(h.skipReason(), null, 'down after only 2');
        h.recordResult({ status: 'failed', errorText: 'page.goto: Timeout 150000ms exceeded.' });
        assert.match(h.skipReason() || '', /^Not run – environment down: 3 tests in a row/);
        const later = Date.now() + h.RETRY_MS + 1000;
        assert.equal(h.skipReason(later), null, 'one test looks again after 2 min');
        assert.ok(h.skipReason(later + 10), 'the others keep waiting');
        h.recordResult({ status: 'passed' });
        assert.equal(h.skipReason(), null, 'a test that got through clears it');
        for (const e of ['expect(received).toBe(expected)', 'page.goto: net::ERR_ABORTED', 'locator.click: Timeout 20000ms exceeded', 'x', 'y']) h.recordResult({ status: 'failed', errorText: e });
        assert.equal(h.skipReason(), null, 'ordinary failures counted as HRMNest down');
      } finally { if (before === undefined) delete process.env.RUN_DIR; else process.env.RUN_DIR = before; }
    });
    await check('Speed-up waits in a real browser (no window), against a stand-in app on this computer — never HRMNest: return when the app is quiet, never later than the old wait; give up early; one-load sign-in; HRMNest down → not run', async () => {
      const pw = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
      const cfg = path.join(ROOT, 'scripts', 'speed-check', 'playwright.config.js');
      const port = await freePort();
      const run = (spec, extra = {}) => {
        const runDir = path.join(dir, `speed-${spec}`);
        const out = require('child_process').spawnSync(process.execPath, [pw, 'test', '-c', cfg], { cwd: ROOT, encoding: 'utf8', timeout: 240_000,
          env: { ...process.env, RUN_DIR: runDir, SELFCHECK_SPEC: spec, SELFCHECK_PORT: String(port), RUN_SPEEDUPS: '', RUN_TRACE: '', ...extra } });
        let summary = null; try { summary = JSON.parse(fs.readFileSync(path.join(runDir, 'summary.json'), 'utf8')); } catch { /* none */ }
        return { out: `${out.stdout || ''}${out.stderr || ''}`, status: out.status, summary };
      };
      const ok = run('settle.check.js');
      assert.equal(ok.status, 0, ok.out.split('\n').filter((l) => /✘|Error|expect/.test(l)).slice(0, 6).join(' | ') || `exit ${ok.status}`);
      assert.ok(ok.summary.timing.totals.appWaits > 0 && ok.summary.timing.totals.fixedSleeps > 0, 'the timing report sees speed-up waits and fixed sleeps');
      const closed = await freePort();
      const down = run('down.check.js', { SELFCHECK_URL: `http://127.0.0.1:${closed}` });
      assert.equal(down.summary.totals.skipped, 4, down.out.slice(-400));
      assert.match(down.summary.tests[0].failureType, /^Environment issue: Not run – environment down: HRMNest did not answer before the run started/);
      const mid = run('midrun.check.js', { SELFCHECK_CLOSED_PORT: String(closed) });
      assert.deepEqual([mid.summary.totals.failed, mid.summary.totals.skipped], [3, 3], mid.out.slice(-400));
    });
    // ---------- speed plan, Phase 2 (2-Dec-2026): lanes, shared Admin login, employee browsers ----------
    await check('Lanes: every spec file has a lane (config/lanes.json: parallel / employee / slow / alone); a per-test lane names a test of that file; in a file whose tests build on each other only "alone" (it then runs alone in its place)', () => {
      const L = require('../config/lanes');
      const missing = L.specFiles().filter((f) => !/^(manual|discovery|setup)\//.test(f) && !L.MAP[f]);
      assert.deepEqual(missing, [], 'spec files without a lane (they would run one at a time)');
      for (const [f, v] of Object.entries(L.MAP)) {
        assert.ok(fs.existsSync(path.join(ROOT, 'tests', f)), `${f} is in lanes.json but not in tests/`);
        assert.ok(L.LANES.includes(v.lane), `${f}: unknown lane "${v.lane}"`);
        const ids = new Set(L.idsIn(f));
        for (const [id, lane] of Object.entries(v.tests || {})) {
          assert.ok(L.LANES.includes(lane), `${f}: ${id} has unknown lane "${lane}"`);
          assert.ok(ids.has(id), `${f}: ${id} is not a test of this file`);
        }
        if (v.chain) assert.deepEqual(Object.entries(v.tests || {}).filter(([, l]) => l !== 'alone'), [], `${f}: its tests build on each other, so only "alone" cases (run in their place) may differ`);
        if (v.holdsEmployee !== undefined) assert.equal(typeof v.holdsEmployee, 'boolean', `${f}: holdsEmployee`);
      }
    });
    await check('Lanes in Playwright (4 browsers): each chosen case runs in its lane; "alone" cases only the chosen ones, after every other lane; without a case list no "alone" stage; speed-ups off = the old split', () => {
      const L = require('../config/lanes');
      const ix = L.laneIndex();
      const [team, teamIds] = Object.entries(ix.teams)[0] || ['', []];
      const pick = (g, n = 1) => (g === 'team' ? teamIds : ix[g]).slice(0, n);
      const chosen = [...pick('parallel'), ...pick('parallelChain'), ...pick('employee'), ...pick('slow'), ...pick('alone'), ...pick('team')];
      const notChosenAlone = ix.alone[1];
      const list = (extra, grep) => {
        const r = require('child_process').spawnSync(process.execPath, [path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '--list', ...(grep ? ['--grep', grep] : ['tests/e2e/03-org-holiday.spec.js'])],
          { cwd: ROOT, encoding: 'utf8', timeout: 180_000, env: { ...process.env, RUN_DIR: path.join(dir, 'lanes-list'), RUN_WORKERS: '4', RUN_LANES: '', RUN_SPEEDUPS: '', ...extra } });
        const out = `${r.stdout || ''}${r.stderr || ''}`;
        assert.equal(r.status, 0, out.split('\n').filter((l) => /Error/.test(l)).slice(0, 3).join(' | '));
        const where = {};
        for (const m of out.matchAll(/^\s+\[([\w-]+)\] › .* › ([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+) /gm)) where[m[2]] = m[1];
        return { out, where };
      };
      const { out, where } = list({}, chosen.join('|'));
      const expect = { parallel: 'parallel', parallelChain: 'parallel-chain', employee: 'employee', slow: 'one-at-a-time', alone: 'alone', team: `team-${team}` };
      for (const [g, project] of Object.entries(expect)) for (const id of pick(g)) assert.equal(where[id], project, `${id} (${g}) ran in ${where[id]}`);
      // Playwright lists the path with the computer's own separator (Windows: _stages\start.setup.js), as config/lanes.js allows
      if (pick('alone').length) assert.match(out, /\[start\] › _stages[\\/]start\.setup\.js/, 'the "alone" lane needs the start marker');
      if (notChosenAlone) assert.equal(where[notChosenAlone], undefined, `${notChosenAlone} ("alone", not chosen) would run`);
      const old = list({ RUN_SPEEDUPS: 'off' }, chosen.join('|'));
      assert.ok(!/\[start\]|\[employee\]|\[alone\]/.test(old.out), 'speed-ups off must use the old split');
      const noList = list({}, '');
      assert.ok(!/\[start\]|\[alone\]/.test(noList.out), 'a run without a case list must not have an "alone" stage');
    });
    await check('Lanes for real (4 browsers, stand-in cases, never HRMNest): side by side; an alone-in-place case overlaps nothing; a team keeps its file order; employee cases never share a login at once; "alone" only after everything else and only the chosen ones', async () => {
      const runDir = path.join(dir, 'lanes-run');
      fs.mkdirSync(runDir, { recursive: true });
      const log = path.join(runDir, 'log.txt');
      const port = await freePort();
      const ids = ['P-001', 'P-002', 'P-003', 'P-004', 'P-005', 'P-006', 'C-001', 'C-002', 'C-003', 'E-001', 'E-002', 'E-003', 'E-004', 'T-001', 'T-002', 'T-003', 'A-001', 'A-002'];
      const r = require('child_process').spawnSync(process.execPath, [path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '-c', path.join(ROOT, 'scripts', 'speed-check', 'lanes.config.js'), '--grep', ids.join('|')],
        { cwd: ROOT, encoding: 'utf8', timeout: 240_000, env: { ...process.env, RUN_DIR: runDir, RUN_WORKERS: '4', RUN_EMPLOYEE_WORKERS: '2', RUN_SPEEDUPS: '', RUN_SHARE_ADMIN: '', LANES_LOG: log, SELFCHECK_PORT: String(port),
          US13_EMPLOYEE_USER: 'e1', US13_EMPLOYEE_PASSWORD: 'made-up-pw', US13_EMPLOYEE_2_USER: 'e2', US13_EMPLOYEE_2_PASSWORD: 'made-up-pw' } });
      assert.equal(r.status, 0, `${r.stdout || ''}${r.stderr || ''}`.split('\n').filter((l) => /✘|Error|failed/.test(l)).slice(0, 4).join(' | '));
      const iv = {};
      for (const [kind, id, t, emp] of fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => l.split(' '))) { iv[id] = iv[id] || { emp }; iv[id][kind] = Number(t); }
      assert.deepEqual(Object.keys(iv).sort(), [...ids].sort(), 'cases that ran');
      const overlap = (a, b) => a.start < b.end && b.start < a.end;
      const others = (x) => Object.entries(iv).filter(([id]) => id !== x);
      for (const [id, v] of others('C-002')) assert.ok(!overlap(iv['C-002'], v), `C-002 (alone in its place) overlapped ${id}`);
      assert.ok(iv['T-001'].end <= iv['T-002'].start && iv['T-002'].end <= iv['T-003'].start, 'the team lost its file order');
      for (const a of ['A-001', 'A-002']) for (const [id, v] of others(a).filter(([x]) => !x.startsWith('A-'))) assert.ok(iv[a].start >= v.end, `${a} started before ${id} ended`);
      const emp = Object.entries(iv).filter(([id]) => id.startsWith('E-'));
      for (const [a, x] of emp) for (const [b, y] of emp) if (a < b && overlap(x, y)) assert.notEqual(x.emp, y.emp, `${a} and ${b} used employee login ${x.emp} at the same time`);
      const par = Object.entries(iv).filter(([id]) => id.startsWith('P-')).map(([, v]) => v);
      assert.ok(par.some((a, i) => par.some((b, j) => i !== j && overlap(a, b))), 'the parallel cases never ran side by side');
    });
    await check('Logins: with the Admin login shared every browser uses login 1 and never waits; employee logins only as many as employee browsers; login 2\'s name, ID and branch are its own', () => {
      const runDir = path.join(dir, 'pool-run');
      const script = `
        const assert = require('assert'); const fs = require('fs'); const path = require('path');
        const { loginIndex, releaseLogins } = require(${JSON.stringify(path.join(ROOT, 'utils', 'loginPool.js'))});
        assert.equal(loginIndex('US13', 'ADMIN'), 0); assert.equal(loginIndex('US13', 'QAADMIN'), 0);
        assert.ok(!fs.existsSync(path.join(process.env.RUN_DIR, '.logins', 'ADMIN-1.lock')), 'a shared Admin login was locked');
        const e = loginIndex('US13', 'EMPLOYEE'); assert.ok(e === 0 || e === 1, 'employee login ' + (e + 1) + ' of 2 allowed');
        releaseLogins();
        const p = require(${JSON.stringify(path.join(ROOT, 'utils', 'employeePool.js'))});
        require(${JSON.stringify(path.join(ROOT, 'utils', 'runState.js'))}).saveState('employee-facts', { 2: { ID: 'E-0002', BRANCH: 'Read branch', readAt: 'x' } });
        assert.equal(p.factOf(2, 'NAME'), 'Bala Two'); assert.equal(p.factOf(2, 'ID'), 'E-0002'); assert.equal(p.factOf(2, 'BRANCH'), 'QA Branch Two');
        assert.equal(p.factOf(3, 'ID'), '');
        console.log('ok');`;
      const fake = { ENV: 'us13', RUN_DIR: runDir, RUN_WORKERS: '4', RUN_SHARE_ADMIN: 'on', RUN_EMPLOYEE_WORKERS: '2', TEST_PARALLEL_INDEX: '3',
        TESTLAB_EMPLOYEE_POOL: JSON.stringify([{ index: 1, username: 'e1', name: 'Asha One' }, { index: 2, username: 'e2', name: 'Bala Two' }, { index: 3, username: 'e3', name: 'Chitra Three' }]),
        TESTLAB_TEST_DATA: JSON.stringify({ 'employee 2 branch': 'QA Branch Two' }) };
      for (const [k, n] of [['ADMIN', 1], ['ADMIN', 2], ['EMPLOYEE', 1], ['EMPLOYEE', 2], ['EMPLOYEE', 3]]) {
        const key = n === 1 ? `US13_${k}_` : `US13_${k}_${n}_`; fake[`${key}USER`] = `${k.toLowerCase()}${n}`; fake[`${key}PASSWORD`] = 'made-up-pw';
      }
      const r = require('child_process').spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', env: { PATH: process.env.PATH, ...fake } });
      assert.equal(r.status, 0, `${r.stdout}${r.stderr}`.split('\n').filter(Boolean).slice(-3).join(' | '));
    });
    await check('ADO sync never runs by itself on a database copy, unless a check asks for it', () => {
      const { syncIntervalSeconds } = require('../server/adoSync');
      const asked = process.env.TESTLAB_ADO_SYNC_SECONDS; delete process.env.TESTLAB_ADO_SYNC_SECONDS;
      try {
        assert.equal(syncIntervalSeconds(), 0, 'a copy (TESTLAB_DB) would sync by itself');
        process.env.TESTLAB_ADO_SYNC_SECONDS = '7';
        assert.equal(syncIntervalSeconds(), 7);
      } finally { if (asked === undefined) delete process.env.TESTLAB_ADO_SYNC_SECONDS; else process.env.TESTLAB_ADO_SYNC_SECONDS = asked; }
    });
  } finally {
    try { db.close(); } catch { /* already closed */ }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold the file a moment */ }
  }
}

(async () => {
  const before = fingerprint(REAL_DB);
  const attachBefore = fileCount(REAL_ATTACH);
  await ruleChecks();
  await apiChecks();
  await check('the real database was not touched', () => assert.equal(fingerprint(REAL_DB), before));
  await check('no evidence file was written into the real data/attachments folder', () => assert.equal(fileCount(REAL_ATTACH), attachBefore));
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
