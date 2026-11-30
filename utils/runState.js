// ------------------------------------------------------------------
// Facts shared between test cases of one run (e.g. the check-in time read by
// ATT-01 and used by ATT-03). Playwright restarts the worker after a failure,
// which wipes normal variables, so they are kept in a small JSON file inside
// the run folder (RUN_DIR is unique per run).
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

function file(name) {
  const dir = path.resolve(process.env.RUN_DIR || 'test-results', 'state');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${name}.json`);
}

function readState(name) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return {}; }
}

function saveState(name, values) {
  const next = { ...readState(name), ...values };
  fs.writeFileSync(file(name), JSON.stringify(next, null, 2));
  return next;
}

module.exports = { readState, saveState };
