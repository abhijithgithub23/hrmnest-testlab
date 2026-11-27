// ------------------------------------------------------------------
// The shared test setup for the tests moved from HRMNest Sanity.
// A spec uses it with:   const { test, expect } = require('../../utils/fixtures');
// (Test Lab's own login / employee / sign-up specs keep using @playwright/test.)
//
// Every test that uses it gets, without asking:
//  - `page`, already signed in: as the Admin by default, or as another account with
//    test.use({ role: 'employee' }) (accounts: config/accountRoles.js). role: null = no login.
//    Each account signs in ONCE per run, in a separate process (utils/signInProcess.js),
//    so passwords never reach a trace or report. A missing or refused login skips the
//    tests of that account, with the reason. It is never tried twice.
//  - the write guard (utils/writeGuard.js): read-only unless the spec says
//    test.use({ writeMode: 'safe-writes' }). Writes also need the login's organisation to be
//    approved (Settings → Writes approved), otherwise the test is skipped.
//    Production is always read-only.
//  - `watch`, the page watcher (utils/pageWatch.js).
//  - `cleanup.add(label, undo)`: undo steps that run after the test, even when it fails.
//    Register the undo BEFORE creating the record. An undo that fails shows as "leftover".
//  - `asRole('manager')`: a second account in the same test (the Employee applies, the
//    Manager approves), and `signedOut()`: a browser with no login, for the login page.
//  - the build number, recorded in the report.
// ------------------------------------------------------------------
const fs = require('fs');
const { test: base, expect } = require('@playwright/test');
const { env, writesApprovedFor } = require('../config/environments');
const { roleByKey } = require('../config/accountRoles');
const { installWriteGuard } = require('./writeGuard');
const { PageWatch } = require('./pageWatch');
const { signInAccount } = require('./accountSessions');

// HRMNest keeps this item in the browser's storage while someone is signed in.
const SIGNED_IN_MARK = 'ncs_rlm';
// HRMNest signs a session out after about 30 idle minutes: a session not used for
// this long is signed in again (once) before it is used.
const FRESH_FOR_MS = 20 * 60_000;
const NO_LOGIN = { cookies: [], origins: [] };

const isSignedIn = (state) => !!state && state.origins.some((origin) => origin.localStorage.some((item) => item.name === SIGNED_IN_MARK));
const accountName = (role) => roleByKey(role)?.label || role;

/** Starts the write guard and the watcher on a page. Production is always read-only. */
async function watchPage(page, writeMode, allowDenied) {
  const watch = await PageWatch.attach(page);
  const mode = env.isProduction ? 'read-only' : writeMode;
  await installWriteGuard(page, mode,
    (request, why) => watch.blockedWrites.push(`${request.method()} ${new URL(request.url()).pathname} (${why})`),
    env.isProduction ? [] : allowDenied);
  return watch;
}

/** Skips the test when it would write where writes are not approved. */
function checkWritesAllowed(testInfo, writeMode, session, role) {
  if (writeMode !== 'safe-writes') return;
  if (env.isProduction) testInfo.skip(true, 'Production: tests that create, edit or delete records never run here.');
  if (!writesApprovedFor(session.tenant)) {
    testInfo.skip(true, `Writes are not approved for organisation "${session.tenant || 'unknown'}" on ${env.name} ` +
      `(the ${accountName(role)} login). Approved: ${process.env.WRITES_APPROVED || 'none'} (Settings → Writes approved).`);
  }
}

const test = base.extend({
  // ---------- options a spec can set with test.use({ … }) ----------
  writeMode: ['read-only', { option: true }],     // 'read-only' | 'safe-writes'
  allowDenied: [[], { option: true }],            // DENIED actions this spec may use (approval recorded in CLAUDE.md)
  role: ['admin', { option: true }],              // the account `page` is signed in as; null = no login

  // HRMNest's own time zone and language, and no service workers
  // (a service worker could send calls the write guard cannot see).
  timezoneId: ['Asia/Kolkata', { option: true }],
  locale: ['en-IN', { option: true }],
  serviceWorkers: ['block', { option: true }],

  // ---------- the accounts: signed in once per run, kept fresh ----------
  accountSessions: [async ({}, use) => {
    const sessions = new Map();   // account → { ok, state, tenant, user, build, usedAt } or { ok: false, problem }
    const signIn = async (role) => {
      const session = await signInAccount(role);
      session.usedAt = Date.now();
      sessions.set(role, session);
      return session;
    };
    await use({
      /** The account's session: signed in on first use, and again (once) after a long idle time. */
      async get(role) {
        const known = sessions.get(role);
        if (!known) return signIn(role);
        if (!known.ok) return known;                                      // refused or missing: never tried twice
        if (Date.now() - known.usedAt > FRESH_FOR_MS) return signIn(role);
        return known;
      },
      /** Keeps the newest session after a test (the app renews its sign-in while it runs). */
      keep(role, state) {
        const known = sessions.get(role);
        if (known?.ok && isSignedIn(state)) Object.assign(known, { state, usedAt: Date.now() });
      },
    });
  }, { scope: 'worker' }],

  // The signed-in session of `page` (replaces the config's storageState).
  storageState: async ({ role, writeMode, accountSessions }, use, testInfo) => {
    if (!role) return use(NO_LOGIN);
    const session = await accountSessions.get(role);
    if (!session.ok) testInfo.skip(true, session.problem);
    checkWritesAllowed(testInfo, writeMode, session, role);
    if (session.build) testInfo.annotations.push({ type: 'Build', description: session.build });
    await use(session.state);
  },

  // Every test: the write guard and the watcher on `page`; afterwards the renewed session is kept.
  watch: [async ({ page, writeMode, allowDenied, role, accountSessions }, use) => {
    const watch = await watchPage(page, writeMode, allowDenied);
    await use(watch);
    if (role) accountSessions.keep(role, await page.context().storageState().catch(() => null));
  }, { auto: true }],

  // A second account in the same test, e.g. const manager = await asRole('manager').
  // Same write mode as the test; its own write guard and watcher.
  asRole: async ({ browser, writeMode, allowDenied, accountSessions }, use, testInfo) => {
    const opened = [];
    await use(async (role) => {
      const session = await accountSessions.get(role);
      if (!session.ok) testInfo.skip(true, session.problem);
      checkWritesAllowed(testInfo, writeMode, session, role);
      // Contexts made in a test take the config's options (address, time zone, timeouts)
      const context = await browser.newContext({ storageState: session.state });
      opened.push({ role, context });
      const page = await context.newPage();
      return { page, watch: await watchPage(page, writeMode, allowDenied) };
    });
    for (const { role, context } of opened) {
      accountSessions.keep(role, await context.storageState().catch(() => null));
      await context.close();
    }
  },

  // A browser with no login, for the login form itself. Logging out here never touches the saved sessions.
  signedOut: async ({ browser, writeMode, allowDenied }, use) => {
    const contexts = [];
    await use(async () => {
      const context = await browser.newContext({ storageState: NO_LOGIN });
      contexts.push(context);
      const page = await context.newPage();
      return { page, watch: await watchPage(page, writeMode, allowDenied) };
    });
    for (const context of contexts) await context.close();
  },

  // Undo steps: run after the test, newest first, even when the test failed.
  // Depends on `page` and `asRole` so their pages are still open while the undo steps run.
  cleanup: async ({ page, asRole: _keepRolePagesOpen }, use, testInfo) => {
    const steps = [];
    await use({ add: (label, undo) => steps.push({ label, undo }) });

    // Undo steps navigate away, so save the failed page first (Playwright's own screenshot comes later)
    if (testInfo.status !== testInfo.expectedStatus && steps.length > 0) {
      try {
        fs.writeFileSync(testInfo.outputPath('failure.aria.yml'), await page.locator('body').ariaSnapshot());
        await page.screenshot({ path: testInfo.outputPath('failure.png'), fullPage: true });
      } catch {
        // The page may already be gone; the trace still has it.
      }
    }

    for (const { label, undo } of steps.reverse()) {
      try {
        await undo();
      } catch (error) {
        testInfo.annotations.push({ type: 'leftover', description: `${label}: ${String(error.message).split('\n')[0]}` });
      }
    }
  },
});

module.exports = { test, expect };
