// ------------------------------------------------------------------
// Test Lab Runner: runs a tester's Test Lab runs on THEIR OWN computer (user's decision, 2-Dec-2026).
//
// Everyone works in ONE shared Test Lab (the same cases, approvals, runs and bugs for every tester). When a tester
// presses Run there, the run comes to this program on the tester's computer: Playwright runs here, with the browser
// on this screen, and everything goes back to the shared Test Lab (log, results as they come, summary, screenshots,
// recordings, report). Temp-mail windows open on this computer too.
//
//   First time:  npm run runner -- --hub http://<shared Test Lab address>:4600 --code ABCD-EFGH-JK
//                (the code: shared Test Lab › Runs › "Connect my computer"; it works once, for 10 minutes)
//   After that:  npm run runner            (keep it open while you test; Ctrl+C closes it)
//   Disconnect:  npm run runner -- --forget   (or Runs › Connect my computer › Remove, in the shared Test Lab)
//   Options:     --name "<computer name>"  (default: this computer's name)
//
// This folder must hold the same Test Lab code as the shared one (git pull), with npm install and the Playwright
// browsers done. The HRMNest logins come from the shared Test Lab (yours, chosen under Run as) inside the sealed job;
// they are given to Playwright only and never written to a file here. This computer's own .env is read like on the
// shared Test Lab (server addresses, …), but its logins are not used when your saved logins are.
// The computer's key (data/runner.json) is like a password: never share or copy that file.
// ------------------------------------------------------------------
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const rc = require('../server/runnerCrypto');
const { installedBrowsers } = require('../server/browsers');
const { onlyTesterLogins } = require('../server/runLogins');
const { writeSummaryFromLive } = require('../server/stoppedSummary');

const ROOT = path.resolve(__dirname, '..');
const CONFIG = process.env.TESTLAB_RUNNER_CONFIG || path.join(ROOT, 'data', 'runner.json');
const RUNS_DIR = process.env.TESTLAB_RUNNER_RUNS || path.join(ROOT, 'data', 'runner-runs');
const CHUNK = 4 * 1024 * 1024;
// npm run validate only: a stand-in for Playwright that never opens HRMNest (scripts/validate.js)
const PLAYWRIGHT = process.env.TESTLAB_RUNNER_PLAYWRIGHT || path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
// calls a run makes to Test Lab (utils/testDataResolver.js): sent on, sealed, to the shared Test Lab
const FORWARDABLE = new Set(['/api/run-data/mapping', '/api/run-data/login']);

const say = (text) => console.log(`[${new Date().toLocaleTimeString()}] ${text}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- options ----------
function option(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : '';
}

function readConfig() { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return null; } }
function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

function hubAddress(text) {
  let u;
  try { u = new URL(String(text || '').trim()); } catch { throw new Error(`"${text}" is not an address. Example: --hub http://192.168.1.20:4600`); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('The shared Test Lab address starts with http:// or https://');
  return u.origin;
}

function commitHere() {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
}

// ---------- pairing (once) ----------
async function pair(hub, code, name) {
  const kp = rc.newKeyPair();
  const res = await fetch(`${hub}/api/runner/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, platform: process.platform, publicKey: kp.publicKey, proof: rc.runnerProof(code, kp.publicKey) }),
    signal: AbortSignal.timeout(30_000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `The shared Test Lab answered ${res.status}.`);
  // the answer must prove it knows the code: otherwise it is not the shared Test Lab the code came from
  if (!rc.sameText(body.hubProof || '', rc.hubProof(code, body.hubPublicKey, kp.publicKey))) throw new Error('The answer did not come from the Test Lab that gave this code. Nothing was saved.');
  const key = rc.sharedKey(kp.privateKey, body.hubPublicKey, code);
  const cfg = { hub, runnerId: body.runnerId, key: key.toString('hex'), name, tester: body.tester, connectedAt: new Date().toISOString() };
  writeConfig(cfg);
  return cfg;
}

// ---------- sealed calls to the shared Test Lab ----------
let cfg = null; let KEY = null;
class Disconnected extends Error {}

async function call(urlPath, data, { timeoutMs = 60_000 } = {}) {
  const n = rc.newNonce();
  const box = rc.seal(KEY, `${cfg.runnerId}|${urlPath}`, data, n);
  const res = await fetch(cfg.hub + urlPath, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ r: cfg.runnerId, box }), signal: AbortSignal.timeout(timeoutMs) });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && body.disconnected) throw new Disconnected(body.error);
  if (!res.ok) throw Object.assign(new Error(body.error || `The shared Test Lab answered ${res.status}.`), { status: res.status });
  return rc.open(KEY, `answer|${urlPath}|${n}`, body.box).data;
}

// ---------- jobs ----------
const jobs = new Map();       // runId → { child, token, lines, queue, uploaded: Map(path → size), stopTimer }
const byToken = new Map();    // run key → job
let proxyUrl = '';

function walk(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [path.relative(base, full).replace(/\\/g, '/')];
  });
}

/** Sends one file of the run folder, in parts of at most 4 MB. */
async function sendFile(runId, dir, rel) {
  const bytes = fs.readFileSync(path.join(dir, rel));
  let offset = 0;
  do {
    const part = bytes.subarray(offset, offset + CHUNK);
    await call('/api/runner/file', { runId, path: rel, offset, data: part.toString('base64'), last: offset + part.length >= bytes.length }, { timeoutMs: 120_000 });
    offset += part.length;
  } while (offset < bytes.length);
}

const SKIP = (rel) => rel === 'step-cases.json' || rel === '.job.json' || rel.endsWith('.part');

/** Results so far (live.json): its screenshots and recordings first, so a failure reaches Failed cases with its proof. */
async function sendLive(job) {
  const file = path.join(job.dir, 'live.json');
  let stat; try { stat = fs.statSync(file); } catch { return; }
  if (job.liveAt === stat.mtimeMs) return;
  job.liveAt = stat.mtimeMs;
  let live = {}; try { live = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return; }   // half written: next time
  for (const t of live.tests || []) {
    for (const rel of [t.screenshot, t.video].filter(Boolean)) {
      if (job.uploaded.has(rel) || !fs.existsSync(path.join(job.dir, rel))) continue;
      await sendFile(job.runId, job.dir, rel); job.uploaded.set(rel, true);
    }
  }
  await sendFile(job.runId, job.dir, 'live.json');
}

/** Everything the run left, then "finished". Returns true when the shared Test Lab has it all. */
async function sendAll(runId, dir, code, note, sent = new Map()) {
  for (const rel of walk(dir)) if (!SKIP(rel) && rel !== 'summary.json' && !sent.has(rel)) await sendFile(runId, dir, rel);
  if (fs.existsSync(path.join(dir, 'summary.json'))) await sendFile(runId, dir, 'summary.json');   // last: it means "complete"
  await call('/api/runner/finish', { runId, code, note });
  return true;
}

/** Queues work of one job so its calls never overlap (log, live results, files). */
const enqueue = (job, fn) => (job.queue = job.queue.then(fn).catch((err) => say(`  ${job.runId}: ${err.message}`)));

function flushLog(job) {
  if (!job.lines.length) return;
  const lines = job.lines.splice(0);
  enqueue(job, () => call('/api/runner/log', { runId: job.runId, lines }));
}

function startJob(m) {
  if (jobs.has(m.runId)) return;
  const dir = path.join(RUNS_DIR, m.runId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.job.json'), JSON.stringify({ runId: m.runId, label: m.label, started: new Date().toISOString() }));
  // this computer's own settings (.env read again for every run, like on the shared Test Lab) under what Test Lab decided
  // TESTLAB_ENV_FILE: npm run validate gives a made-up .env (like the shared Test Lab's own check server)
  let dot = {}; try { dot = require('dotenv').parse(fs.readFileSync(process.env.TESTLAB_ENV_FILE || path.join(ROOT, '.env'))); } catch { /* no .env here */ }
  const env = { ...process.env, ...dot };
  // the tester's saved logins only: this computer's .env logins for that server are blanked (server/runLogins.js)
  const given = Object.fromEntries(Object.entries(m.env || {}).filter(([k, v]) => v && /_(USER|PASSWORD)$/.test(k)));
  onlyTesterLogins(env, m.envKey, given);
  Object.assign(env, m.env || {}, { RUN_DIR: path.relative(ROOT, dir), TESTLAB_API: proxyUrl, FORCE_COLOR: '0' });
  delete env.TESTLAB_OWN_RUN_DIR;
  if (m.stepCases) {
    const f = path.join(dir, 'step-cases.json');
    fs.writeFileSync(f, JSON.stringify(m.stepCases, null, 2));
    env.STEP_CASES_FILE = f;
  }
  const job = { runId: m.runId, dir, token: env.TESTLAB_RUN_TOKEN || '', lines: [], queue: Promise.resolve(), uploaded: new Map(), started: new Date().toISOString() };
  jobs.set(m.runId, job);
  if (job.token) byToken.set(job.token, job);
  say(`▶ ${m.label || m.runId}: starting here (the browser opens on this computer).`);
  job.child = spawn(process.execPath, [PLAYWRIGHT, ...(m.args || [])], { cwd: ROOT, env });
  const take = (chunk) => {
    const text = chunk.toString();
    process.stdout.write(text.replace(/(password["'=:\s]+)[^\s"',}]+/gi, '$1***'));
    job.lines.push(...text.split(/\r?\n/).filter((l) => l.trim()));
  };
  job.child.stdout.on('data', take); job.child.stderr.on('data', take);
  job.logTimer = setInterval(() => flushLog(job), 1000);
  job.liveTimer = setInterval(() => enqueue(job, () => sendLive(job)), 3000);
  job.child.on('error', (err) => job.lines.push(`Playwright could not start on this computer: ${err.message}`));
  job.child.on('close', async (code) => {
    clearInterval(job.logTimer); clearInterval(job.liveTimer); clearTimeout(job.stopTimer);
    flushLog(job);
    byToken.delete(job.token);
    try { fs.writeFileSync(path.join(dir, '.job.json'), JSON.stringify({ runId: m.runId, label: m.label, code, ended: new Date().toISOString() })); } catch { /* kept below */ }
    say(`■ ${m.label || m.runId}: ended (${code === 0 ? 'passed' : 'with failures or stopped'}). Sending the results …`);
    await job.queue.catch(() => {});
    // stopped on Windows (no real signals: Playwright ends before its summary) or ended by an error: the summary is
    // made from the results so far (live.json), so the run still ends in Test Lab with what it did
    if (writeSummaryFromLive(dir, job.stopping ? 'Stopped from Test Lab: the summary was made from the results so far.' : `Playwright ended (code ${code}) without writing its summary: the summary was made from the results so far.`,
      { environment: m.envKey, phase: m.label, started: job.started })) say(`  ${m.label || m.runId}: no summary from Playwright — made one from the results so far.`);
    try {
      await sendAll(m.runId, dir, code, '', job.uploaded);   // screenshots / recordings sent during the run are not sent twice
      fs.rmSync(dir, { recursive: true, force: true });   // the shared Test Lab has it all (traces included)
      say(`✓ ${m.label || m.runId}: results are in the shared Test Lab.`);
    } catch (err) {
      say(`✕ ${m.label || m.runId}: could not send everything (${err.message}). Kept in ${path.relative(ROOT, dir)}; sent again when the runner next starts.`);
    }
    jobs.delete(m.runId);
  });
}

function stopJob(runId) {
  const job = jobs.get(runId);
  if (!job?.child || job.stopping) return;
  job.stopping = true;
  say(`■ ${runId}: stopped from Test Lab — closing the tests …`);
  // like Ctrl+C: Playwright still writes the summary; after 30 s it is ended for good
  try { job.child.kill('SIGINT'); } catch { /* gone */ }
  job.stopTimer = setTimeout(() => {
    job.lines.push('Playwright did not stop within 30 s: ended for good.');
    try { job.child.kill('SIGTERM'); } catch { /* gone */ }
    setTimeout(() => { try { job.child.kill('SIGKILL'); } catch { /* gone */ } }, 15_000).unref();
  }, 30_000);
}

/** Runs this computer kept from before (Test Lab could not be reached, or the runner was closed): sent now. */
async function sendLeftovers() {
  if (!fs.existsSync(RUNS_DIR)) return;
  for (const d of fs.readdirSync(RUNS_DIR, { withFileTypes: true })) {
    if (!d.isDirectory() || jobs.has(d.name)) continue;
    const dir = path.join(RUNS_DIR, d.name);
    let info = {}; try { info = JSON.parse(fs.readFileSync(path.join(dir, '.job.json'), 'utf8')); } catch { /* unknown */ }
    writeSummaryFromLive(dir, 'This computer was closed during the run: the summary was made from the results so far.', { phase: info.label, started: info.started });
    try {
      await sendAll(d.name, dir, info.code ?? null, info.code === undefined ? 'This computer was closed during the run; it sent what it had when it came back.' : '');
      fs.rmSync(dir, { recursive: true, force: true });
      say(`✓ Sent the results of an earlier run: ${info.label || d.name}.`);
    } catch (err) {
      if (err instanceof Disconnected) throw err;
      if (err.status === 403) { say(`  ${d.name}: the shared Test Lab does not expect this run from this computer; kept in ${path.relative(ROOT, dir)}.`); continue; }
      say(`  ${d.name}: not sent yet (${err.message}).`);
    }
  }
}

// ---------- this computer's Test Lab address for the run (temp-mail windows here, the rest sent on, sealed) ----------
function startProxy() {
  const mail = require('../server/tempMailWindows');
  const server = http.createServer((req, res) => {
    const reply = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1_000_000) req.destroy(); });
    req.on('end', async () => {
      let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { return reply(400, { error: 'Invalid JSON.' }); }
      const job = req.method === 'POST' ? byToken.get(String(body.token || '')) : null;
      if (!job) return reply(403, { error: 'Not a run that is going now.' });
      const url = new URL(req.url, 'http://localhost').pathname;
      try {
        if (url === '/api/temp-mail') {
          const caseId = String(body.caseId || '').slice(0, 40);
          const r = await mail.openFreshWindow({ runId: job.runId, caseId, tester: cfg.tester || '' });
          await call('/api/runner/temp-mail', { runId: job.runId, address: r.address, caseId }).catch(() => {});   // listed in Test Lab too
          return reply(200, { address: r.address });
        }
        if (url === '/api/temp-mail/subjects') return reply(200, { subjects: await mail.subjectsOf(body.address) });
        if (FORWARDABLE.has(url)) {
          const { token, ...rest } = body;
          const r = await call('/api/runner/forward', { runId: job.runId, path: url, body: rest });
          return reply(r.status, r.body);
        }
        return reply(404, { error: 'Not found' });
      } catch (err) { return reply(err.status || 500, { error: err.message }); }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
}

// ---------- main ----------
let closing = false;
async function main() {
  if (process.argv.includes('--forget')) {
    if (fs.existsSync(CONFIG)) fs.rmSync(CONFIG);
    console.log('This computer is no longer connected to Test Lab (its key is deleted here). Remove it in Test Lab too: Runs › Connect my computer.');
    return;
  }
  const code = option('code');
  if (code) {
    const hub = hubAddress(option('hub') || readConfig()?.hub || '');
    const name = (option('name') || os.hostname()).slice(0, 80);
    cfg = await pair(hub, code, name);
    console.log(`Connected: this computer ("${cfg.name}") now runs ${cfg.tester || 'your'} Test Lab runs. Keep this window open while you test.`);
  } else {
    cfg = readConfig();
    if (!cfg?.key) {
      console.log('This computer is not connected to the shared Test Lab yet.\n'
        + '  1. Open the shared Test Lab › Runs › "Connect my computer" and take the code.\n'
        + '  2. Run:  npm run runner -- --hub http://<shared Test Lab address>:4600 --code <the code>');
      process.exitCode = 1;
      return;
    }
  }
  KEY = Buffer.from(cfg.key, 'hex');
  proxyUrl = await startProxy();
  const commit = commitHere();
  const browsers = installedBrowsers();
  say(`Test Lab Runner for ${cfg.tester || 'you'} on "${cfg.name}" → ${cfg.hub}. Waiting for runs (Ctrl+C closes it).`);
  let failures = 0; let warnedCode = '';
  let leftoversAt = 0;
  while (!closing) {
    try {
      const r = await call('/api/runner/poll', { commit, browsers, running: [...jobs.keys()] });
      if (failures) say('Connected to the shared Test Lab again.');
      failures = 0;
      if (r.hubCommit && commit && r.hubCommit !== commit && warnedCode !== r.hubCommit) {
        warnedCode = r.hubCommit;
        say(`⚠ The shared Test Lab runs code ${r.hubCommit}; this folder has ${commit}. Run "git pull" here so the tests match the cases.`);
      }
      for (const m of r.messages || []) {
        if (m.type === 'run') startJob(m);
        else if (m.type === 'stop') stopJob(m.runId);
      }
      if (Date.now() - leftoversAt > 60_000) { leftoversAt = Date.now(); await sendLeftovers(); }
    } catch (err) {
      if (err instanceof Disconnected) {
        say(`${err.message}`);
        if (fs.existsSync(CONFIG)) fs.unlinkSync(CONFIG);      // its key no longer works: connecting again needs a new code
        for (const job of jobs.values()) stopJob(job.runId);
        process.exitCode = 1;
        break;
      }
      failures += 1;
      if (failures === 1 || failures % 10 === 0) say(`Cannot reach the shared Test Lab at ${cfg.hub} (${err.cause?.code || err.message}). Trying again …`);
      await sleep(Math.min(30_000, 1000 * 2 ** Math.min(failures, 5)));
    }
  }
  // closed or disconnected: once the runs going here have ended and sent what they could, the runner ends
  while (jobs.size) await sleep(500);
  process.exit(process.exitCode || 0);
}

process.on('SIGINT', () => {
  if (closing) process.exit(1);   // a second Ctrl+C: now
  closing = true;
  if (!jobs.size) process.exit(0);
  say('Closing: the runs going here stop and send what they have (Ctrl+C again to quit at once) …');
  for (const job of jobs.values()) stopJob(job.runId);
  const wait = setInterval(() => { if (!jobs.size) { clearInterval(wait); process.exit(0); } }, 500);
  setTimeout(() => process.exit(0), 120_000).unref();
});

main().catch((err) => { console.error(err.message); process.exitCode = 1; });
