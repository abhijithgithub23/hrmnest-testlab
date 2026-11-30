// ------------------------------------------------------------------
// Validation for Test Lab changes:   npm run validate
// Run it after every change, before handing over.
//
// Safe by design:
//  - it works on a COPY of the database in a temporary folder and on its own port,
//    so the real data/testlab.db is never touched (checked at the end);
//  - it never starts a run against HRMNest and never signs in to HRMNest.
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

// ---------- the API, on a copy ----------
function freePort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
}

async function apiChecks() {
  console.log('API (on a copy of the database)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'testlab-validate-'));
  for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(REAL_DB + suffix)) fs.copyFileSync(REAL_DB + suffix, path.join(dir, 'testlab.db' + suffix));
  const port = await freePort();
  // TESTLAB_HOST is set empty on purpose: the default (this computer only) must hold
  const server = spawn(process.execPath, [path.join(ROOT, 'dashboard', 'server.js')], {
    cwd: ROOT, env: { ...process.env, TESTLAB_DB: path.join(dir, 'testlab.db'), TESTLAB_PORT: String(port), TESTLAB_HOST: '' }, stdio: ['ignore', 'pipe', 'pipe'],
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
      assert.equal(r.body.counts['awaiting-approval'], 0, 'cases waiting for approval right after start');
      assert.equal(r.body.counts.proposed, 0);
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
      assert.equal((await call('GET', '/api/approvals/count')).body.waiting, 1);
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
    await check('approvals: Send for approval again, then ✓ Approve → Approved (no automated test yet), all in the history', async () => {
      assert.equal((await call('POST', '/api/approvals', { caseIds: [caseId], to: 'awaiting-approval' })).status, 200);
      const r = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'approve', note: 'validation' });
      assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(r.body.byState, { approved: 1 });
      const c = await call('GET', `/api/cases/${caseId}`);
      assert.equal(c.body.state, 'approved');
      assert.deepEqual(c.body.stateHistory.map((h) => h.to_state), ['approved', 'awaiting-approval', 'proposed', 'awaiting-approval']);
      assert.equal((await call('GET', '/api/approvals/count')).body.waiting, 0);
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
    await check('a retest needs proof for Verified and for Reopened; Blocked does not', async () => {
      const bugId = (await call('GET', '/api/failures?status=all')).body.find((f) => f.case_id === caseId).bug_id;
      for (const result of ['Verified', 'Reopened']) {
        const r = await call('POST', `/api/bugs/${bugId}/retests`, { environment: 'US13', result, actual_result: 'validation' });
        assert.equal(r.status, 400, `${result} without proof was saved`); assert.match(r.body.error, /proof/);
      }
      assert.equal((await call('POST', `/api/bugs/${bugId}/retests`, { environment: 'US13', result: 'Reopened', actual_result: 'still there', attachments: [PNG('retest.png')] })).status, 200);
      assert.equal((await call('POST', `/api/bugs/${bugId}/retests`, { environment: 'US13', result: 'Blocked', actual_result: 'server down' })).status, 200);
      const bug = (await call('GET', `/api/bugs/${bugId}`)).body;
      assert.equal(bug.retests.find((x) => x.result === 'Reopened').attachments.length, 1);
    });
    const manualBug = { title: 'Validation: leave copy shows the wrong balance', module: 'Leave', repro_steps: '1. Open Leave\n2. Look at the balance',
      expected_result: 'Balance 4', actual_result: 'Balance 5', environment: 'US13', severity: 'High', priority: 'P1' };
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
    await check('Test Lab listens on this computer only (by default)', async () => {
      const info = await call('GET', '/api/server-info');
      assert.equal(info.body.host, '127.0.0.1'); assert.equal(info.body.shared, false);
      const outside = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
      for (const address of outside) {
        const reached = await fetch(`http://${address}:${port}/api/environments`, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
        assert.equal(reached, false, `reachable on ${address}`);
      }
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
  const { changeCaseStates, approveCases } = require('../server/workflow');
  const { storeFile, evidenceOf } = require('../server/evidence');
  const baselineId = require('../config/approval-baseline.json').caseIds[0];
  const fake = (id, tags = []) => ({ id, name: `Validation ${id}`, tags, file: 'validation.spec.js', phase: 'smoke', module: 'Validation' });
  const suiteOf = (kind) => get('SELECT id FROM suites WHERE kind = ?', kind).id;
  const listedIn = (id) => all('SELECT s.kind FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = ?', id).map((r) => r.kind);
  const state = (id) => get('SELECT state FROM test_cases WHERE case_id = ?', id)?.state;
  try {
    await check('an automated test that existed on 30-Nov starts Active; a NEW one starts Awaiting approval', () => {
      registerAutomatedCases([fake(baselineId), fake('E2E-VAL-901')]);
      assert.equal(state(baselineId), 'active');
      assert.equal(state('E2E-VAL-901'), 'awaiting-approval');
      assert.match(get("SELECT note FROM case_state_history WHERE case_id = 'E2E-VAL-901'").note, /New automated test/);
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
      const { reviewId } = recordFailure({ caseId: 'E2E-VAL-901', environment: 'US13', build: '3.7.18', actual: '"Leave applied" was not found on the page',
        expected: '"Leave applied" is visible', steps: ['Open /app/leave', 'Click the "Apply" button', 'Check that "Leave applied" is visible   ← failed here'], source: 'automation', runId: 'validation' });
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
