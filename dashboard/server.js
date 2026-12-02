// ------------------------------------------------------------------
// HRMNest Test Lab — server
// Start:  npm run dev   →  open http://localhost:4600
//         (it restarts by itself when the code changes: scripts/dashboard-watch.js)
//
// Areas (each in its own file under server/routes):
//   access.js     sign-in, first Admin, users, roles & permissions, settings, audit
//   testing.js    test cases, suites, assignments, builds, manual execution
//   bugs.js       bugs (CSV import, + Add bug), retesting, Regression auto-update
//   ado.js        each tester's own ADO connection, pushing bugs to ADO
//   insights.js   dashboard figures, reports, CSV / PDF export
//   automation.js real headed Playwright runs (the original Test Lab feature)
// Data lives in data/testlab.db. Existing report folders are kept and read.
//
// Who can open it: only this computer by default. To share it on the network, set
// Settings → "Share on the network" to on and restart (or TESTLAB_HOST=0.0.0.0 in .env).
// Anyone who can open Test Lab can start runs with the saved HRMNest logins.
// ------------------------------------------------------------------
const http = require('http');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const { setting } = require('../server/db');
require('../server/routes/access');
require('../server/routes/testing');
require('../server/routes/bugs');
require('../server/routes/insights');
require('../server/routes/testers');
require('../server/routes/failures');
require('../server/routes/ado');         // each tester's own ADO connection; pushing bugs to ADO
const automation = require('../server/routes/automation');
// test data per tester + organisation ({data:…}) lives in data/test-data/ — on-demand: runs find or create it (server/routes/runData.js)
require('../server/routes/runData');
require('../server/routes/tempMail');    // temp-mail windows for sign-up / Add Employee, kept open for the tester
require('../server/routes/approvals');   // test case lifecycle: Proposed → Awaiting approval → Approved → Active
require('../server/runners');            // testers' computers (Test Lab Runner): runs open their browser on the tester's own screen
const { dispatch, sendFile, safeDecode } = require('../server/http');
const { importAll } = require('../server/importer');
const { markRestartPending } = require('../server/buildInfo');

const PORT = Number(process.env.TESTLAB_PORT) || 4600;
const HOST = process.env.TESTLAB_HOST || (setting('network.share') === 'on' ? '0.0.0.0' : '127.0.0.1');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Shared case files in GitHub (cases/<ID>.json) come in FIRST (2-Dec-2026). The import below registers the automated
// tests, and a spec that arrived with the same pull moves its approved case to Active, which stamps the case with the
// time of this start. Done before the case files, that stamp made this Test Lab's older copy look newer than the file,
// so the teammate's change was skipped and the old copy written back over it (LP-DEF-15 and 16 more cases).
const caseFiles = require('../server/caseFiles');
let sharedCases = null;
try { sharedCases = caseFiles.importCases(); } catch (err) { console.error('Shared case files: not read:', err.message); }

// Bring in existing data once (cases, runs, builds, findings). Sources are only read.
try {
  const imported = importAll({ automated: automation.readAutomatedCases(), storeRunResults: automation.storeRunResults, listReports: automation.listReports });
  console.log('Import check:', JSON.stringify(imported));
} catch (err) {
  console.error('Import problem (the app still starts):', err.message);
}
// shared case files: write this Test Lab's cases (read above), then every minute (2-Dec-2026)
caseFiles.startCaseFiles(console.log, { imported: sharedCases });

const server = http.createServer(async (req, res) => {
  // One request must never stop Test Lab (audit 1-Dec-2026: "/x%ZZ.js" did): any error becomes an answer
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    // Basic protection headers for every response
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    if (await dispatch(req, res, url)) return;
    if (url.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'Test Lab has no such address. The page may be out of date after an update: reload it. (HTTP 404)' })); }
    // Everything else is the single-page app (it shows the sign-in screen when needed)
    const file = url.pathname === '/' || !path.extname(url.pathname) ? 'index.html' : safeDecode(url.pathname.slice(1));
    if (file === null) { res.writeHead(400); return res.end('This address is not valid.'); }
    sendFile(res, PUBLIC_DIR, file);
  } catch (err) {
    console.error(`Request ${req.method} ${String(req.url).slice(0, 200)} failed:`, err.message);
    if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"error":"Something went wrong."}'); } else res.destroy();
  }
});

// A mistake in background work (a timer, a run that ends, an import) is written to the console instead of
// stopping Test Lab with runs going (audit 1-Dec-2026).
process.on('unhandledRejection', (err) => console.error('Background error (Test Lab keeps running):', err?.stack || err));

server.listen(PORT, HOST, () => {
  process.env.TESTLAB_BOUND_HOST = HOST;     // shown in Settings
  process.env.TESTLAB_BOUND_PORT = String(PORT);
  const where = HOST === '127.0.0.1' ? 'this computer only' : `shared on the network (${HOST})`;
  console.log(`HRMNest Test Lab: http://localhost:${PORT}  (${where})`);
  // runs started in VS Code or a terminal: their results and failures come in by themselves
  console.log(`Runs started outside Test Lab: picked up every ${automation.startOutsideRunImport()} s`);
  // read testers' pushed bugs back from ADO every few minutes (off on a database copy)
  const every = require('../server/adoSync').startAutoSync();
  console.log(`ADO sync: ${every ? `every ${every >= 60 ? `${every / 60} min` : `${every} s`}` : 'off (database copy, or Settings → 0 minutes)'}`);
});

// Started by npm run dev (scripts/dashboard-watch.js): the code changed, so restart, but never
// in the middle of a run. Runs in progress finish first (looked at every 5 s), then Test Lab stops
// and the watcher starts it again with the new code.
let restartAsked = false;
function restartWhenIdle() {
  if (restartAsked) return;
  restartAsked = true;
  let told = false;
  const tryNow = () => {
    const busy = automation.runningRuns();
    if (busy.length) {
      const where = [...new Set(busy.map((r) => r.envName || r.env))].join(', ');
      if (!told) console.log(`Code changed: Test Lab restarts when the run on ${where} finishes.`);
      told = true;
      markRestartPending(where);
      return setTimeout(tryNow, 5000);
    }
    automation.closeRunStreams();             // open Runs screens: they reconnect to the new Test Lab by themselves
    server.close(() => process.exit(0));      // lets requests in progress finish
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  tryNow();
}
if (process.send) process.on('message', (msg) => { if (msg?.type === 'restart') restartWhenIdle(); });
