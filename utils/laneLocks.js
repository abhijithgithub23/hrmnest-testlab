// ------------------------------------------------------------------
// "Everyone else waits" for a case that must run alone in its place (speed plan, Phase 2, 2-Dec-2026).
//
// Most "alone" cases run at the very end of a run (playwright.config.js, the "alone" lane). Some cannot move: they
// sit in a file whose tests build on each other (config/lanes.json "chain" / "group"), and a later test needs what
// they did. Such a case runs in its place, but alone: no new test starts, it waits until every running test has
// finished, runs, and then all go on. Every other test of the run holds a "shared" ticket while it runs.
// Lock files in <RUN_DIR>/.lanes, so it works across browser processes; a crashed browser's files are ignored.
// Nothing of this happens in a run that has no such case (playwright.config.js puts the list in RUN_LANES).
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

const DIR = () => path.resolve(process.env.RUN_DIR || 'reports/_local', '.lanes');
const ALONE = () => path.join(DIR(), 'alone.lock');
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const mine = new Set();

/** Is a case running alone, or waiting to? (a lock left by a crashed browser is removed) */
function aloneActive() {
  let pid;
  try { pid = Number(fs.readFileSync(ALONE(), 'utf8')); } catch { return false; }
  if (pid && !alive(pid)) { try { fs.rmSync(ALONE(), { force: true }); } catch { /* gone */ } return false; }
  return true;
}
function sharedTickets() {
  let names = [];
  try { names = fs.readdirSync(DIR()).filter((n) => n.startsWith('shared.')); } catch { return 0; }
  return names.filter((n) => {
    const pid = Number(n.split('.')[1]);
    if (pid && !alive(pid)) { try { fs.rmSync(path.join(DIR(), n), { force: true }); } catch { /* gone */ } return false; }
    return true;
  }).length;
}

/** A normal test: waits while a case runs alone (or waits to), then holds a shared ticket. Returns release(). */
async function shared(id, { onWait } = {}) {
  fs.mkdirSync(DIR(), { recursive: true });
  for (let waited = false; ;) {
    while (aloneActive()) { if (!waited) { waited = true; onWait?.(); } await nap(1000); }
    const file = path.join(DIR(), `shared.${process.pid}.${Date.now()}.${String(id).replace(/[^\w-]/g, '')}`);
    fs.writeFileSync(file, new Date().toISOString()); mine.add(file);
    if (!aloneActive()) return () => { try { fs.rmSync(file, { force: true }); } catch { /* gone */ } mine.delete(file); };
    try { fs.rmSync(file, { force: true }); } catch { /* gone */ } mine.delete(file);   // an alone case asked first: step back
  }
}

/** A case that runs alone in its place. Returns release(). */
async function exclusive(id, { onWait } = {}) {
  fs.mkdirSync(DIR(), { recursive: true });
  for (;;) {                                       // one alone case at a time: the lock file is created by one browser only
    try { fs.writeFileSync(ALONE(), String(process.pid), { flag: 'wx' }); mine.add(ALONE()); break; } catch { /* taken */ }
    aloneActive();                                 // clears a crashed browser's lock
    await nap(1000);
  }
  let waited = false;
  while (sharedTickets()) { if (!waited) { waited = true; onWait?.(); } await nap(1000); }
  return () => { try { fs.rmSync(ALONE(), { force: true }); } catch { /* gone */ } mine.delete(ALONE()); };
}

process.on('exit', () => { for (const f of mine) { try { fs.rmSync(f, { force: true }); } catch { /* ignore */ } } });

module.exports = { shared, exclusive };
