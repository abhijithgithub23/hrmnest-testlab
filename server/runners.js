// ------------------------------------------------------------------
// Testers' computers (Test Lab Runner) — user's decision, 2-Dec-2026:
//   "Test cases must be shared, not different for different users" + the test browser opens on the
//   tester's OWN computer.
// One shared Test Lab holds every case, run, bug and login. Each tester starts Test Lab Runner on their own computer
// (npm run runner, scripts/runner.js) and connects it once with a one-time code from the Runs page. A run that tester
// starts is then sent to their computer: Playwright runs there, with a visible browser on their screen, and the
// runner sends the log, live.json, the summary and the report files back here, where they are stored exactly like
// a run on this computer (server/routes/automation.js).
//
// Dashboard (the tester who picked their name):
//   GET    /api/runners           my connected computers (+ whether this page is on the shared Test Lab's own computer)
//   POST   /api/runners/code      a one-time code (10 minutes) to connect a computer
//   DELETE /api/runners/:id       disconnect one of my computers (its key stops working at once)
// Test Lab Runner (every message sealed with the computer's own key, server/runnerCrypto.js):
//   POST /api/runner/pair         { name, platform, publicKey, proof } → { runnerId, hubPublicKey, hubProof }
//   POST /api/runner/poll         heartbeat; answers with new jobs and stops (waits up to 20 s for one)
//   POST /api/runner/log          log lines of a run
//   POST /api/runner/file         one report file (in parts of at most 4 MB)
//   POST /api/runner/finish       the run ended (after every file was sent)
//   POST /api/runner/forward      a run's call to Test Lab (test data found / created, a login it created)
//   POST /api/runner/temp-mail    a temp-mail window the computer opened (listed with the others)
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { route, sendJson, HttpError } = require('./http');
const { db, all, get, run } = require('./db');
const { audit } = require('./auth');
const { encrypt, decrypt } = require('./secrets');
const rc = require('./runnerCrypto');

db.exec(`
CREATE TABLE IF NOT EXISTS runners (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL, platform TEXT DEFAULT '', key_enc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT DEFAULT (datetime('now')),
  last_seen TEXT, code_commit TEXT DEFAULT '', browsers TEXT DEFAULT '["chromium"]', removed_at TEXT);
CREATE TABLE IF NOT EXISTS runner_codes (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_enc TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT DEFAULT (datetime('now')));
`);

const ROOT = path.resolve(__dirname, '..');
const REPORTS_DIR = () => process.env.TESTLAB_REPORTS_DIR || path.join(ROOT, 'reports');
const CODE_MINUTES = 10;
const POLL_HOLD_MS = Math.max(200, Number(process.env.TESTLAB_RUNNER_POLL_MS) || 20_000);
const ONLINE_MS = POLL_HOLD_MS + 25_000;          // a computer that has not asked for work for this long is offline
const LOST_MS = Math.max(ONLINE_MS, Number(process.env.TESTLAB_RUNNER_LOST_MS) || 120_000);   // a run whose computer is silent this long ends
const CHUNK_MAX = 4 * 1024 * 1024;
const RUN_ID = /^[A-Za-z0-9_+.-]{1,160}$/;
// report files the runner may never write: Test Lab's own notes in the run folder
const OWN_FILES = new Set(['retest-bugs.json', 'failures.json', 'runner.json', 'step-cases.json']);

// ---------- computers that are connected now (memory; last_seen is kept in the database) ----------
const live = new Map();     // runnerId → { lastPoll, waiter, queue: [messages], commit, browsers, ip }
const seenNonces = new Map();
setInterval(() => { const old = Date.now() - 2 * rc.MAX_SKEW_MS; for (const [n, t] of seenNonces) if (t < old) seenNonces.delete(n); }, 60_000).unref();

const stateOf = (id) => { if (!live.has(id)) live.set(id, { lastPoll: 0, waiter: null, queue: [] }); return live.get(id); };
const isOnline = (id) => Date.now() - (live.get(id)?.lastPoll || 0) < ONLINE_MS;

function keyOf(row) { return Buffer.from(decrypt(row.key_enc), 'hex'); }

/** The connected computer a run of this tester goes to: the one that asked for work most recently. */
function runnerFor(userId) {
  if (!userId) return null;
  const rows = all("SELECT id, name, platform, browsers, code_commit FROM runners WHERE user_id = ? AND status = 'active'", userId)
    .filter((r) => isOnline(r.id)).sort((a, b) => live.get(b.id).lastPoll - live.get(a.id).lastPoll);
  return rows[0] ? describe(rows[0]) : null;
}
/** One computer, if it is connected now and still active. */
function onlineRunner(id) {
  const row = get("SELECT id, name, platform, browsers, code_commit FROM runners WHERE id = ? AND status = 'active'", Number(id));
  return row && isOnline(row.id) ? describe(row) : null;
}
function describe(row) {
  const s = live.get(row.id) || {};
  let browsers = s.browsers;
  if (!browsers) try { browsers = JSON.parse(row.browsers || '["chromium"]'); } catch { browsers = ['chromium']; }
  return { id: row.id, name: row.name, platform: row.platform, browsers, commit: s.commit || row.code_commit || '' };
}

/** Hands a message to a computer (its waiting poll answers at once; otherwise the next poll takes it). */
function send(runnerId, message) {
  const s = stateOf(runnerId);
  s.queue.push(message);
  if (s.waiter) s.waiter();
}

// ---------- dashboard: my computers ----------
const isLocalRequest = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req?.socket?.remoteAddress || '');

route('GET', '/api/runners', 'signed-in', ({ req, res, user }) => {
  const { buildInfo } = require('./buildInfo');
  const hubCommit = buildInfo().commit || '';
  const mine = user.id ? all("SELECT id, name, platform, created_at, last_seen, code_commit FROM runners WHERE user_id = ? AND status = 'active' ORDER BY id", user.id) : [];
  const busy = new Set(require('./routes/automation').runningRuns().filter((r) => r.runnerId).map((r) => r.runnerId));
  const runners = mine.map((r) => {
    const d = describe(r);
    return { id: r.id, name: r.name, platform: r.platform, connectedAt: r.created_at, lastSeen: live.get(r.id)?.lastPoll ? new Date(live.get(r.id).lastPoll).toISOString() : r.last_seen,
      online: isOnline(r.id), busy: busy.has(r.id), browsers: d.browsers, commit: d.commit, sameCode: !hubCommit || !d.commit || d.commit === hubCommit };
  });
  const using = runnerFor(user.id);
  sendJson(res, 200, { runners, using: using ? { id: using.id, name: using.name } : null, here: isLocalRequest(req), hubCommit,
    hubAddress: `http://${req.headers.host || `localhost:${process.env.TESTLAB_PORT || 4600}`}` });
});

route('POST', '/api/runners/code', 'runs.start', ({ req, res, user }) => {
  if (!user.id) throw new HttpError(401, 'Pick yourself as the tester first.');
  // one code at a time per tester: an earlier unused code stops working
  run("UPDATE runner_codes SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL", user.id);
  const code = rc.newCode();
  const expires = new Date(Date.now() + CODE_MINUTES * 60_000).toISOString();
  run('INSERT INTO runner_codes (user_id, code_enc, expires_at) VALUES (?, ?, ?)', user.id, encrypt(code), expires);
  audit(user, 'runner.code', 'user', user.id, { minutes: CODE_MINUTES });
  sendJson(res, 200, { code, expiresAt: expires, minutes: CODE_MINUTES, hubAddress: `http://${req.headers.host || `localhost:${process.env.TESTLAB_PORT || 4600}`}` });
});

route('DELETE', '/api/runners/:id', 'signed-in', ({ res, params, user }) => {
  const r = get("SELECT id, user_id, name FROM runners WHERE id = ? AND status = 'active'", Number(params.id));
  if (!r || r.user_id !== user.id) throw new HttpError(404, 'Not one of your connected computers.');
  if (require('./routes/automation').runningRuns().some((x) => x.runnerId === r.id)) throw new HttpError(409, 'A run is going on this computer: stop it first.');
  run("UPDATE runners SET status = 'removed', removed_at = datetime('now') WHERE id = ?", r.id);
  live.delete(r.id);
  audit(user, 'runner.remove', 'runner', r.id, { name: r.name });
  sendJson(res, 200, { ok: true });
});

// ---------- Test Lab Runner: pairing ----------
route('POST', '/api/runner/pair', null, ({ res, body }) => {
  const name = String(body.name || '').trim().slice(0, 80) || 'Tester computer';
  const publicKey = String(body.publicKey || '');
  if (!publicKey || !body.proof) throw new HttpError(400, 'Not a Test Lab Runner pairing request.');
  // the code never travels: find the live code this proof was made with
  const codes = all("SELECT id, user_id, code_enc FROM runner_codes WHERE used_at IS NULL AND datetime(expires_at) > datetime('now')");
  let match = null;
  for (const c of codes) {
    let code; try { code = decrypt(c.code_enc); } catch { continue; }
    if (rc.sameText(rc.runnerProof(code, publicKey), body.proof)) { match = { ...c, code }; break; }
  }
  if (!match) throw new HttpError(403, 'This code is wrong, already used or more than 10 minutes old. Take a new one on the Runs page (Connect my computer).');
  run("UPDATE runner_codes SET used_at = datetime('now') WHERE id = ?", match.id);
  const hub = rc.newKeyPair();
  let key;
  try { key = rc.sharedKey(hub.privateKey, publicKey, match.code); } catch { throw new HttpError(400, 'The computer\'s key could not be read.'); }
  // the same computer connected again (same tester, same name, not connected now): the new key replaces the old one
  for (const old of all("SELECT id FROM runners WHERE user_id = ? AND name = ? AND status = 'active'", match.user_id, name)) {
    if (!isOnline(old.id)) { run("UPDATE runners SET status = 'replaced', removed_at = datetime('now') WHERE id = ?", old.id); live.delete(old.id); }
  }
  const id = run('INSERT INTO runners (user_id, name, platform, key_enc) VALUES (?, ?, ?, ?)', match.user_id, name, String(body.platform || '').slice(0, 40), encrypt(key.toString('hex'))).lastInsertRowid;
  const tester = get('SELECT id, name FROM users WHERE id = ?', match.user_id);
  audit(tester, 'runner.connect', 'runner', id, { name, platform: String(body.platform || '').slice(0, 40) });
  sendJson(res, 200, { runnerId: Number(id), tester: tester?.name || '', hubPublicKey: hub.publicKey, hubProof: rc.hubProof(match.code, hub.publicKey, publicKey) });
});

// ---------- Test Lab Runner: sealed calls ----------
/** route() for a sealed call: opens the message, checks the computer, seals the answer. */
function sealedRoute(urlPath, handler) {
  route('POST', urlPath, null, async ({ req, res, body }) => {
    const row = get("SELECT * FROM runners WHERE id = ? AND status = 'active'", Number(body.r));
    if (!row) return sendJson(res, 401, { error: 'This computer is not connected to Test Lab any more. Connect it again (npm run runner -- --code …).', disconnected: true });
    const key = keyOf(row);
    let msg;
    try { msg = rc.open(key, `${row.id}|${urlPath}`, body.box); } catch (err) { return sendJson(res, 401, { error: `Message refused: ${err.message}` }); }
    if (seenNonces.has(msg.n)) return sendJson(res, 401, { error: 'Message refused: sent before.' });
    seenNonces.set(msg.n, Date.now());
    const tester = get("SELECT id, name, status FROM users WHERE id = ?", row.user_id);
    if (!tester || tester.status !== 'active') return sendJson(res, 403, { error: 'The tester of this computer is not active in Test Lab.' });
    const result = await handler({ runner: row, tester, data: msg.data || {}, req });
    sendJson(res, 200, { box: rc.seal(key, `answer|${urlPath}|${msg.n}`, result ?? {}) });
  });
}

sealedRoute('/api/runner/poll', async ({ runner, data, req }) => {
  const s = stateOf(runner.id);
  const wasOffline = !isOnline(runner.id);
  s.lastPoll = Date.now(); s.commit = String(data.commit || '').slice(0, 40);
  s.browsers = Array.isArray(data.browsers) ? data.browsers.filter((b) => /^[a-z]+$/.test(b)).slice(0, 8) : s.browsers;
  s.ip = req.socket.remoteAddress;
  if (wasOffline || Date.now() - (s.savedAt || 0) > 60_000) {
    s.savedAt = Date.now();
    run("UPDATE runners SET last_seen = datetime('now'), code_commit = ?, browsers = ? WHERE id = ?", s.commit, JSON.stringify(s.browsers || ['chromium']), runner.id);
  }
  if (!s.queue.length && !data.noWait) {
    await new Promise((resolve) => {
      const t = setTimeout(done, POLL_HOLD_MS);
      function done() { clearTimeout(t); if (s.waiter === done) s.waiter = null; resolve(); }
      if (s.waiter) s.waiter();          // an older poll of the same computer answers empty
      s.waiter = done;
    });
    s.lastPoll = Date.now();
  }
  const messages = s.queue.splice(0);
  return { messages, hubCommit: require('./buildInfo').buildInfo().commit || '' };
});

/** The run this computer runs (memory), or null when Test Lab restarted since. */
function ownRun(runner, runId) {
  const r = require('./routes/automation').remoteRun(String(runId || ''));
  return r && r.runnerId === runner.id ? r : null;
}
/** The run's folder here, when this computer was given that run (runner.json in it — survives a restart). */
function ownFolder(runner, runId) {
  if (!RUN_ID.test(String(runId || ''))) throw new HttpError(400, 'Not a run.');
  const dir = path.join(REPORTS_DIR(), String(runId));
  try {
    const marker = JSON.parse(fs.readFileSync(path.join(dir, 'runner.json'), 'utf8'));
    if (marker.runnerId === runner.id) return { dir, marker };
  } catch { /* none */ }
  throw new HttpError(403, 'This run was not given to this computer.');
}

sealedRoute('/api/runner/log', ({ runner, data }) => {
  const r = ownRun(runner, data.runId);
  if (r) r.addLog([].concat(data.lines || []).map((l) => String(l).slice(0, 2000)).slice(0, 2000).join('\n'));
  return { known: !!r, stop: r ? r.status === 'stopped' : false };
});

sealedRoute('/api/runner/file', ({ runner, data }) => {
  const { dir } = ownFolder(runner, data.runId);
  const rel = String(data.path || '').replace(/\\/g, '/');
  if (!rel || rel.startsWith('/') || rel.split('/').some((p) => !p || p === '..' || p === '.') || rel.length > 400) throw new HttpError(400, 'Not a report file name.');
  if (OWN_FILES.has(rel)) return { skipped: true };
  const bytes = Buffer.from(String(data.data || ''), 'base64');
  if (bytes.length > CHUNK_MAX) throw new HttpError(413, 'A part may be at most 4 MB.');
  const target = path.join(dir, rel);
  if (!target.startsWith(dir + path.sep)) throw new HttpError(400, 'Not a report file name.');
  const part = `${target}.part`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const offset = Number(data.offset) || 0;
  if (offset === 0) fs.writeFileSync(part, bytes);
  else {
    const size = fs.existsSync(part) ? fs.statSync(part).size : -1;
    if (size !== offset) throw new HttpError(409, `Part out of order (have ${size} bytes, got offset ${offset}).`);
    fs.appendFileSync(part, bytes);
  }
  // the whole file arrives first under .part, then takes its name: Test Lab never reads half a summary
  if (data.last) fs.renameSync(part, target);
  return { ok: true };
});

sealedRoute('/api/runner/finish', ({ runner, data }) => {
  const { marker } = ownFolder(runner, data.runId);
  const code = data.code === null || data.code === undefined ? null : Number(data.code);
  const r = ownRun(runner, data.runId);
  if (r && !r.closed) r.finish(code, data.note ? String(data.note).slice(0, 300) : '');
  else {
    // Test Lab restarted during the run (or the run was given up as lost): its results are stored now
    const auto = require('./routes/automation');
    try { auto.storeRunResults(String(data.runId), marker.userName || 'a tester'); } catch (err) { console.error(`Run ${data.runId} from ${runner.name}: results not stored:`, err.message); }
    if (r) { r.log.push(`${runner.name} sent the rest of this run: results stored.`); auto.notifyRuns(); }
  }
  return { ok: true };
});

// a run's own calls to Test Lab (utils/testDataResolver.js), sent through the sealed channel
const FORWARDABLE = new Set(['/api/run-data/mapping', '/api/run-data/login']);
sealedRoute('/api/runner/forward', async ({ runner, data }) => {
  const r = ownRun(runner, data.runId);
  if (!r) throw new HttpError(403, 'Not a run that is going now.');
  if (!FORWARDABLE.has(data.path)) throw new HttpError(400, 'Not a call a run may make.');
  const port = Number(process.env.TESTLAB_BOUND_PORT || process.env.TESTLAB_PORT) || 4600;
  const answer = await fetch(`http://127.0.0.1:${port}${data.path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...(data.body || {}), token: r.runToken }) });
  return { status: answer.status, body: await answer.json().catch(() => ({})) };
});

sealedRoute('/api/runner/temp-mail', ({ runner, tester, data }) => {
  const r = ownRun(runner, data.runId);
  if (!r) throw new HttpError(403, 'Not a run that is going now.');
  require('./tempMailWindows').noteRemoteWindow({ address: data.address, runId: r.runId, caseId: data.caseId, tester: tester.name, computer: runner.name });
  audit({ id: tester.id, name: tester.name }, 'temp-mail.window', 'run', r.runId, { address: String(data.address || '').slice(0, 200), caseId: data.caseId || '', computer: runner.name });
  return { ok: true };
});

// ---------- runs on a computer that went silent ----------
setInterval(() => {
  const auto = require('./routes/automation');
  for (const r of auto.runningRuns()) {
    if (!r.runnerId || r.closed) continue;
    const last = live.get(r.runnerId)?.lastPoll || 0;
    if (Date.now() - Math.max(last, r.startedMs || 0) > LOST_MS) {
      r.finish(null, `${r.computer} stopped answering for ${Math.round(LOST_MS / 60000) || 1} min (switched off, asleep or Test Lab Runner closed). The run is marked as ended; if the computer comes back, it sends what it has.`);
    }
  }
}, Math.min(15_000, LOST_MS / 2)).unref();

module.exports = { runnerFor, onlineRunner, send, isLocalRequest, OWN_FILES };
