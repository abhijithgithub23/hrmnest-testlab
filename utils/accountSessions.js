// ------------------------------------------------------------------
// Signs a test account in for a run, by starting utils/signInProcess.js
// (a separate process, so the password never reaches a trace or report).
// Used by utils/fixtures.js, which keeps each session for the whole run.
// ------------------------------------------------------------------
const path = require('path');
const { spawn } = require('child_process');

const HELPER = path.join(__dirname, 'signInProcess.js');
const GIVE_UP_AFTER_MS = 3 * 60_000;

/** Resolves to { ok, state, tenant, user, build } or { ok: false, problem }. Never throws. */
function signInAccount(roleKey) {
  return new Promise((resolve) => {
    // The helper's error output is not kept: its answer (stdout) already says what went wrong.
    const child = spawn(process.execPath, [HELPER], { env: { ...process.env, SIGN_IN_ROLE: roleKey }, stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    const timer = setTimeout(() => child.kill(), GIVE_UP_AFTER_MS);
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(output.trim().split('\n').pop()));
      } catch {
        resolve({ ok: false, problem: `Signing in the ${roleKey} account gave no answer within ${GIVE_UP_AFTER_MS / 60_000} minutes.` });
      }
    });
  });
}

module.exports = { signInAccount };
