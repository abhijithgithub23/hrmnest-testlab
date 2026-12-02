// ------------------------------------------------------------------
// Lanes: which tests may run side by side (speed plan, Phase 2, 2-Dec-2026).
//
// Replaces the file-name word list of config/parallel.js, which sent ~70 % of the tests to one browser. Each spec
// file (and, where needed, a single test) is in the lane of what it really touches — config/lanes.json, from an
// audit of every spec file (its "touches" and "why" say what each file changes or reads):
//   parallel   reads, or its own uniquely named records only   → shares all browsers
//   employee   the Run-as employee's own data (leave, check-in …) → one browser per employee login
//   slow       waits 5 minutes or more for the server          → one browser of its own, beside the others
//   alone      changes what every other test could see (Time Machine, organisation-wide settings, sign-out of a
//              shared login …)                                 → at the very end, with nothing else running
// "chain": the file's tests build on each other, so they stay in order in one browser.
// A file not in lanes.json, or a test whose title has no case ID, runs one at a time (as before Phase 2).
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

// a check (npm run validate) may point these at its own stand-in tests and lane map
const TESTS_DIR = process.env.LANES_TESTS_DIR || path.resolve(__dirname, '..', 'tests');
const LANES = ['parallel', 'employee', 'slow', 'alone'];
let MAP = {};
try { MAP = JSON.parse(fs.readFileSync(process.env.LANES_MAP_FILE || path.join(__dirname, 'lanes.json'), 'utf8')); } catch { MAP = {}; }

/** "E2E-ORGP-075 Holiday page …" → "E2E-ORGP-075" (a case ID is the title's first word: letters / digits and dashes). */
const ID_AT_START = /^([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)\s/;
const idOf = (title) => (String(title).match(ID_AT_START) || [])[1] || '';

/** Every spec file under tests/ (relative, forward slashes). */
function specFiles(dir = TESTS_DIR) {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.spec.js')) out.push(path.relative(dir, p).replace(/\\/g, '/')); } };
  walk(dir);
  return out.sort();
}

/** The case IDs written in a spec file's test titles: test('E2E-XXX-001 …'). Titles built at run time are not seen. */
function idsIn(file, dir = TESTS_DIR) {
  const src = fs.readFileSync(path.join(dir, file), 'utf8');
  const out = [];
  for (const m of src.matchAll(/\btest(?:\.only|\.fixme|\.skip)?\(\s*(['"`])([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)\s/g)) out.push(m[2]);
  return out;
}

/** Case IDs that run only with the tester's yes for the run: needsYes('ID', …) in a spec. */
function needsYesIds(dir = TESTS_DIR) {
  const out = new Set();
  for (const file of specFiles(dir)) {
    for (const m of fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/needsYes\(\s*['"`]([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)['"`]/g)) out.add(m[1]);
  }
  return out;
}
/** Would this case run in this run? (a needsYes case without the tester's yes is skipped at once) — as utils/sanity.js needsYes */
function yesGiven(id, env = process.env) {
  const yes = [env.SANITY_YES, env.REGRESSION_YES, env.RUN_YES].filter(Boolean).join(',').split(',').map((s) => s.trim().toUpperCase());
  return yes.includes('ALL') || yes.includes(String(id).toUpperCase());
}

/** The lane of one test: its own entry, else its file's, else "one" (one at a time). */
function laneOf(file, id) {
  const f = MAP[String(file).replace(/\\/g, '/').replace(/^tests\//, '')];
  if (!f) return 'one';
  if (id && f.tests && f.tests[id] && LANES.includes(f.tests[id])) return f.tests[id];
  return LANES.includes(f.lane) ? f.lane : 'one';
}
const chainOf = (file) => !!MAP[String(file).replace(/\\/g, '/').replace(/^tests\//, '')]?.chain;

/**
 * Case IDs per lane, for playwright.config.js:
 *   parallel        side by side, any order                      parallelChain  side by side, each file in order
 *   employee        on the employee browsers, each file in order slow / one     one at a time, beside the others
 *   alone           at the very end, alone (cases that can move there)
 *   inPlace         "alone" cases that must stay in their place (a chain or group file): everyone else waits (utils/laneLocks.js)
 *   teams           { name: [IDs] } files that build on each other's results ("group" in lanes.json): one browser, in file order
 *   holdEmployee    cases that keep an employee login for their whole run (they change or read that employee's data)
 * An ID found in two files gets the stricter lane in both.
 */
function laneIndex(dir = TESTS_DIR) {
  const out = { parallel: [], parallelChain: [], employee: [], slow: [], alone: [], one: [], inPlace: [], teams: {}, holdEmployee: [] };
  const seen = new Set();
  for (const file of specFiles(dir)) {
    const f = MAP[file] || {};
    for (const id of idsIn(file, dir)) {
      if (seen.has(id)) continue;                 // case IDs are unique (npm run validate checks it)
      seen.add(id);
      const lane = laneOf(file, id);
      // an "alone" case stays in its place when later cases need what it did: in a team, or in a chain file that is not
      // alone as a whole; everyone else waits while it runs. Any other alone case moves to the end.
      const inPlace = lane === 'alone' && (!!f.group || (!!f.chain && f.lane !== 'alone'));
      if (inPlace) out.inPlace.push(id);
      // "mutex": files that must not run at the same time as each other (e.g. they create QA employees with the next
      // proposed employee ID), but need no order: one browser, like a team; their alone cases still move to the end
      const team = f.group || (f.mutex && !(lane === 'alone' && !inPlace) ? f.mutex : '');
      if (team) (out.teams[team] = out.teams[team] || []).push(id);
      else if (inPlace) out[f.lane === 'parallel' ? (f.chain ? 'parallelChain' : 'parallel') : f.lane === 'employee' ? 'employee' : 'one'].push(id);
      else if (lane === 'parallel') out[f.chain ? 'parallelChain' : 'parallel'].push(id);
      else out[lane].push(id);
      if (lane === 'employee' || (lane === 'slow' && f.holdsEmployee) || (inPlace && f.lane === 'employee')) out.holdEmployee.push(id);
    }
  }
  return out;
}

/** A RegExp matching exactly these case IDs in a test title (never matches anything when the list is empty). */
function idRegExp(ids) {
  if (!ids.length) return /$^/;
  return new RegExp(`(^|\\s)(${[...ids].sort().map((i) => i.replace(/[-]/g, '\\-')).join('|')})(\\s|$)`);
}

/** The case IDs a run was started with: Test Lab passes "--grep ID|ID|…". null when the run named no IDs. */
function selectedIds(grep) {
  if (!grep) return null;
  const parts = String(grep).split('|').map((s) => s.trim()).filter(Boolean);
  return parts.length && parts.every((p) => /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/.test(p)) ? new Set(parts) : null;
}

/**
 * The Playwright projects (lanes) of a run with several browsers — playwright.config.js. Kept here so that npm run validate
 * can run the same lanes against a stand-in app (scripts/speed-check, LANES_MAP_FILE / LANES_TESTS_DIR).
 */
function playwrightProjects({ runDir, employeeWorkers = 1, argv = process.argv } = {}) {
  const lanes = module.exports;
  const file = path.resolve(runDir, 'lanes-of-run.json');
  // the main process works the lanes out once and keeps them in the run's folder (an environment variable would be
  // too long on Windows); its browsers (worker processes) read the same file, so every process sees the same projects
  if (!process.env.TEST_WORKER_INDEX || !fs.existsSync(file)) {
    const grepAt2 = argv.findIndex((a) => a === '--grep' || a === '-g');
    const selected = lanes.selectedIds(grepAt2 >= 0 ? argv[grepAt2 + 1] : '');
    const ix = lanes.laneIndex();
    const chosen = (ids) => (selected ? ids.filter((id) => selected.has(id)) : ids);
    // "alone" at the end needs the run's case list (a run-last project runs in full): without one, one at a time
    const alone = selected ? chosen(ix.alone) : [];
    const yesIds = lanes.needsYesIds();
    const out = {
      parallel: ix.parallel, parallelChain: ix.parallelChain, employee: ix.employee, teams: ix.teams, alone,
      staged: !!selected,
      // alone-in-place cases that will really run (a case waiting for the tester's yes is skipped at once)
      inPlace: chosen(ix.inPlace).filter((id) => !yesIds.has(id) || lanes.yesGiven(id)),
      holdEmployee: ix.holdEmployee,
    };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(out));
  }
  const g = JSON.parse(fs.readFileSync(file, 'utf8'));
  process.env.RUN_LANES_FILE = file;                 // utils/fixtures.js: alone-in-place and employee logins
  const re = lanes.idRegExp;
  const staged = g.staged && g.alone.length > 0;
  const after = staged ? { dependencies: ['start'] } : {};
  const teamIds = Object.values(g.teams).flat();
  return [
    ...(staged ? [{ name: 'start', testMatch: /_stages[\\/]start\.setup\.js$/, teardown: 'alone' }] : []),
    { name: 'parallel', grep: re(g.parallel), fullyParallel: true, ...after },
    { name: 'parallel-chain', grep: re(g.parallelChain), ...after },
    { name: 'employee', grep: re(g.employee), workers: employeeWorkers, ...after },
    // files that build on each other's results: one browser each team, in file order
    ...Object.entries(g.teams).map(([name, ids]) => ({ name: `team-${name}`, grep: re(ids), workers: 1, ...after })),
    { name: 'one-at-a-time', grepInvert: re([...g.parallel, ...g.parallelChain, ...g.employee, ...teamIds, ...(staged ? g.alone : [])]), workers: 1, ...after },
    ...(staged ? [{ name: 'alone', grep: re(g.alone), workers: 1 }] : []),
  ];
}

module.exports = { LANES, MAP, idOf, specFiles, idsIn, laneOf, chainOf, laneIndex, idRegExp, selectedIds, needsYesIds, yesGiven, playwrightProjects };
