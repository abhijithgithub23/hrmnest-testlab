// ------------------------------------------------------------------
// npm run validate only (speed plan, Phase 2, 2-Dec-2026): runs the real lanes (config/lanes.js playwrightProjects,
// utils/fixtures.js, utils/laneLocks.js, utils/loginPool.js) on stand-in cases (scripts/speed-check/lanes/) that only
// note when they start and end. Never HRMNest, never .env: config/environments.js is replaced below.
// ------------------------------------------------------------------
const path = require('path');
const P = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.SELFCHECK_PORT || 47811);
process.env.LANES_TESTS_DIR = path.join(__dirname, 'lanes');
process.env.LANES_MAP_FILE = path.join(__dirname, 'lanes', 'lanes.json');
const envFile = require.resolve(`${P}/config/environments.js`);
const Module = require('module');
const stand = new Module(envFile);
stand.filename = envFile; stand.loaded = true; stand.paths = Module._nodeModulePaths(path.dirname(envFile));
require.cache[envFile] = stand;
stand.exports = {
  envKey: 'us13', env: { name: 'Local', baseUrl: `http://127.0.0.1:${PORT}`, isProduction: false },
  hasAccount: () => true, employeeFact: () => '', orgName: () => '', needEmployee: () => '',
  accounts: { admin: { username: 'x', password: 'made-up' }, employee: { username: 'x', password: 'made-up' }, qaAdmin: { username: 'x', password: 'made-up' } },
};
const runDir = process.env.RUN_DIR;
module.exports = {
  testDir: path.join(__dirname, 'lanes'),
  workers: 4,
  timeout: 60_000,
  reporter: [['list']],
  // the stand-in app answers the preflight of utils/fixtures.js (the cases themselves never open a page)
  webServer: { command: `${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(__dirname, 'server.js'))}`, url: `http://127.0.0.1:${PORT}/health`, reuseExistingServer: true },
  projects: require(`${P}/config/lanes`).playwrightProjects({ runDir, employeeWorkers: 2 }),
};
