// ------------------------------------------------------------------
// HRMNest Test Lab — server
// Start:  npm run dashboard   →  open http://localhost:4600
//
// Areas (each in its own file under server/routes):
//   access.js     sign-in, first Admin, users, roles & permissions, settings, audit
//   testing.js    test cases, suites, assignments, builds, manual execution
//   bugs.js       bugs (CSV import now, ADO later), retesting, Regression auto-update
//   insights.js   dashboard figures, reports, CSV / PDF export
//   automation.js real headed Playwright runs (the original Test Lab feature)
// Data lives in data/testlab.db. Existing report folders are kept and read.
// ------------------------------------------------------------------
const http = require('http');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });

require('../server/db');
require('../server/routes/access');
require('../server/routes/testing');
require('../server/routes/bugs');
require('../server/routes/insights');
require('../server/routes/testers');
require('../server/routes/failures');
const automation = require('../server/routes/automation');
require('../server/routes/approvals');   // test case lifecycle: Proposed → Awaiting approval → Approved → Active
const { dispatch, sendFile } = require('../server/http');
const { importAll } = require('../server/importer');

const PORT = Number(process.env.TESTLAB_PORT) || 4600;
const PUBLIC_DIR = path.join(__dirname, 'public');

// Bring in existing data once (cases, runs, builds, findings). Sources are only read.
try {
  const imported = importAll({ automated: automation.readAutomatedCases(), storeRunResults: automation.storeRunResults, listReports: automation.listReports });
  console.log('Import check:', JSON.stringify(imported));
} catch (err) {
  console.error('Import problem (the app still starts):', err.message);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  // Basic protection headers for every response
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (await dispatch(req, res, url)) return;
  if (url.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"error":"Not found"}'); }
  // Everything else is the single-page app (it shows the sign-in screen when needed)
  const file = url.pathname === '/' || !path.extname(url.pathname) ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  sendFile(res, PUBLIC_DIR, file);
});

server.listen(PORT, () => console.log(`HRMNest Test Lab: http://localhost:${PORT}`));
