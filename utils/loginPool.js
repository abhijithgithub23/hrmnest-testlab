// ------------------------------------------------------------------
// Login pool — "one HRMNest login in one browser at a time" (tester, 29-Nov-2026).
//
// With several browsers, each role (admin / employee / qaAdmin) can have several logins:
//   <ENV>_<ROLE>_USER / _PASSWORD      → login 1 (the one chosen in "Run as")
//   <ENV>_<ROLE>_2_USER / _2_PASSWORD  → login 2   … up to _6_
// (Test Lab fills these from the tester's saved HRMNest logins; .env may add more.)
//
// When a test needs a role, its browser borrows a FREE login of that role and keeps it until the
// test ends; then it is handed back. Two browsers never hold the same login at once. If every login
// of that role is busy, the browser waits until one is handed back (it never shares).
// Borrowing is done with lock files in <RUN_DIR>/.logins, so it works across browser processes.
// With one browser (RUN_WORKERS=1) there is nothing to share: login 1 is always used, no locks.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

// Speed plan, Phase 2 (2-Dec-2026):
//   • RUN_SHARE_ADMIN=on (Runs page, Test Lab Admin, after the tester checked it): every browser uses the Run-as Admin
//     login at the same time — HRMNest only checks a sign-in token's signature and expiry (hrmnest_auth.erl), and
//     Admin tests work on records of their own. Admin and QA Admin logins are then never borrowed or waited for.
//   • Employee logins: only the first RUN_EMPLOYEE_WORKERS of them take part (one per employee browser, 1 by default),
//     so a test's employee facts always belong to the login it signs in with (config/environments.js employeeFact).
const WORKERS = Math.min(16, Math.max(1, Number(process.env.RUN_WORKERS) || 1));
const SHARE_ADMIN = String(process.env.RUN_SHARE_ADMIN || '').toLowerCase() === 'on';
const EMPLOYEE_LOGINS = Math.max(1, Number(process.env.RUN_EMPLOYEE_WORKERS) || 1);
const SHARED_ROLES = new Set(['ADMIN', 'QAADMIN']);
const LOCK_DIR = path.resolve(__dirname, '..', process.env.RUN_DIR || 'reports/_local', '.logins');
const MAX_WAIT_MS = 30 * 60_000;           // a test holds a login for at most a few minutes
const held = new Map();                     // role → { index, file } held by THIS browser for the current test
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);   // sync wait (getters are sync)

/** Indexes (0 = login 1) of the logins this server has for a role. */
function loginsFor(envPrefix, role) {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const key = i === 0 ? `${envPrefix}_${role}_` : `${envPrefix}_${role}_${i + 1}_`;
    if (process.env[key + 'USER'] && process.env[key + 'PASSWORD']) out.push(i);
  }
  return out;
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** Index of the login this browser uses for the role (borrows one if needed). */
function loginIndex(envPrefix, role) {
  if (WORKERS <= 1) return 0;
  if (SHARE_ADMIN && SHARED_ROLES.has(role)) return 0;     // the Run-as Admin, in every browser at once
  if (held.has(role)) return held.get(role).index;
  const pool = role === 'EMPLOYEE' ? loginsFor(envPrefix, role).slice(0, EMPLOYEE_LOGINS) : loginsFor(envPrefix, role);
  if (!pool.length) return 0;               // no login at all: the test reports the missing login itself
  // only one login of this role → browsers take turns with it (they never share it)
  fs.mkdirSync(LOCK_DIR, { recursive: true });
  const start = Date.now();
  // start at a different login per browser, so they spread out instead of all trying login 1 first
  const offset = Number(process.env.TEST_PARALLEL_INDEX || 0) % pool.length;
  for (;;) {
    for (let k = 0; k < pool.length; k++) {
      const index = pool[(k + offset) % pool.length];
      const file = path.join(LOCK_DIR, `${role}-${index + 1}.lock`);
      try {
        fs.writeFileSync(file, String(process.pid), { flag: 'wx' });   // fails if another browser holds it
        held.set(role, { index, file });
        return index;
      } catch {
        // held by a browser that has crashed? then take it over
        try { const pid = Number(fs.readFileSync(file, 'utf8')); if (pid && !alive(pid)) fs.rmSync(file, { force: true }); } catch { /* gone already */ }
      }
    }
    if (Date.now() - start > MAX_WAIT_MS) throw new Error(`No free ${role} login after 30 min — every ${role} login is in use by another browser.`);
    sleep(3000);
  }
}

/** Hands back every login this browser borrowed (end of each test). */
function releaseLogins() {
  for (const { file } of held.values()) { try { fs.rmSync(file, { force: true }); } catch { /* ignore */ } }
  held.clear();
}
process.on('exit', releaseLogins);

module.exports = { loginIndex, releaseLogins, loginsFor };
