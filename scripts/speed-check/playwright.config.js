// ------------------------------------------------------------------
// npm run validate only (speed plan, 2-Dec-2026): checks the speed-up helpers (utils/settle.js, utils/envHealth.js,
// the one-load sign-in, the timing report) in a real browser, without a window, against a stand-in app on this
// computer (server.js). It never contacts HRMNest and never loads .env: config/environments.js is replaced below.
//   SELFCHECK_SPEC  settle.check.js (default) · down.check.js (nothing answers) · midrun.check.js (stops answering)
//   SELFCHECK_URL   the address the "app" is at (down.check.js: a closed port)
// ------------------------------------------------------------------
const path = require('path');
const P = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.SELFCHECK_PORT || 47811);
const URL_ = process.env.SELFCHECK_URL || `http://127.0.0.1:${PORT}`;
// the project's config/environments.js would load .env: a stand-in takes its place (in the main process and in workers)
const envFile = require.resolve(`${P}/config/environments.js`);
const Module = require('module');
const stand = new Module(envFile);
stand.filename = envFile; stand.loaded = true; stand.paths = Module._nodeModulePaths(path.dirname(envFile));
require.cache[envFile] = stand;
stand.exports = {
  envKey: 'us13', env: { name: 'Local', baseUrl: URL_, isProduction: false },
  hasAccount: () => true, employeeFact: () => '', orgName: () => '', needEmployee: () => '',
  accounts: { admin: { username: 'selfcheck-admin', password: 'made-up' }, employee: { username: 'selfcheck-employee', password: 'made-up' }, qaAdmin: { username: 'selfcheck-qa', password: 'made-up' } },
};
module.exports = {
  testDir: __dirname,
  testMatch: process.env.SELFCHECK_SPEC || 'settle.check.js',
  workers: 1,
  timeout: 90_000,
  reporter: [['list'], [`${P}/reporters/summary-reporter.js`]],
  use: { baseURL: URL_, headless: true },
  webServer: { command: `${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(__dirname, 'server.js'))}`, url: `http://127.0.0.1:${PORT}/health`, reuseExistingServer: true },
};
