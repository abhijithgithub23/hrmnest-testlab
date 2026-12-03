// ------------------------------------------------------------------
// Checks a tester's HRMNest login once and reads their HRMNest role,
// so Test Lab can give them the same permissions:
//   "Switch to Admin View" + Organization menu visible → Admin
//   otherwise → Employee
// One sign-in attempt only (never retried, to avoid HRMNest lock-outs).
// Runs in the background (headless) — it is a check, not a test.
// ------------------------------------------------------------------
const { chromium } = require('@playwright/test');

const HOSTS = { US13: 'https://us13.hrmnest.com', US3: 'https://us3-test.hrmnest.com', PRODUCTION: 'https://hrmnest.com' };

async function checkHrmLogin(environment, username, password) {
  const base = HOSTS[environment];
  if (!base) return { ok: false, message: 'Unknown server: choose US13, US3 or Production.' };
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let tenant = '';
    let userRecord = null;        // /v4/tenant/<org>/user   → { roles: [role ids], owner: true/false, firstname, lastname }
    let roleList = [];            // /v4/tenant/<org>/roles  → [{ uuid, name }]
    page.on('response', async (r) => {
      const u = r.url();
      try {
        // the organisation: from the sign-in answer, else (US3 3.10.5, 3-Dec-2026: the answer no longer gave it) from
        // the pages HRMNest loads next — /v4/tenant/<org>/… and /v4/organization?name=<org>
        const t = u.match(/\/v4\/tenant\/([^/?]+)\//); if (t && !tenant && t[1] !== 'not_found') tenant = decodeURIComponent(t[1]);
        if (/\/v4\/organization\?/.test(u) && !tenant) { const n = new URL(u).searchParams.get('name'); if (n) tenant = n; }
        if (u.includes('/v4/login') && u.includes('user=')) tenant = (await r.json()).tenant || tenant;
        else if (/\/v4\/tenant\/[^/]+\/user(\?|$)/.test(u)) userRecord = (await r.json()).data?.[0] || userRecord;
        else if (/\/v4\/tenant\/[^/]+\/roles(\?|$)/.test(u)) roleList = (await r.json()).data || roleList;
      } catch { /* not JSON */ }
    });
    // HRMNest's first page load can take minutes on a slow day (its main script is ~10 MB): wait as long as
    // the tests do (pages/LoginPage.js, 150 s). The tester's report (30-Nov-2026): the check gave up after
    // 30 s ("locator.fill: Timeout"). When the form never comes, nothing was typed: no sign-in was tried.
    const loadFailed = (why) => ({ ok: false, message: `HRMNest's login page did not load (${why}) — the server is slow or down. No sign-in was tried, so nothing can lock; try again later. Nothing was saved.` });
    try { await page.goto(base + '/app/', { waitUntil: 'domcontentloaded', timeout: 150_000 }); } catch { return loadFailed('no answer in 2.5 minutes'); }
    try { await page.getByPlaceholder('Username').waitFor({ state: 'visible', timeout: 150_000 }); } catch { return loadFailed('the login form did not appear in 2.5 minutes'); }
    await page.getByPlaceholder('Username').fill(username);
    await page.getByPlaceholder('Password').fill(password);
    await page.getByRole('button', { name: 'Login' }).click();
    const outcome = await Promise.race([
      page.waitForURL(/\/app\/(dashboard|completeprofile)/, { timeout: 40_000 }).then(() => 'in'),
      page.getByText(/Invalid User Credentials|Login Failed/i).first().waitFor({ timeout: 40_000 }).then(() => 'refused'),
    ]).catch(() => 'timeout');
    if (tenant === 'not_found') return { ok: false, message: 'HRMNest does not know this account on this server (no organisation found).' };
    if (outcome === 'refused') return { ok: false, message: 'HRMNest refused the username or password.' };
    if (outcome === 'timeout') return { ok: false, message: 'HRMNest did not answer in time (server slow or down). Try again later.' };
    await page.getByText(/Build Number|Complete your profile/i).first().waitFor({ timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(2000); // let the user and role lists arrive

    // The exact HRMNest roles: role ids from the user record, named via the organisation's role list
    roleList = roleList.filter((r) => !/^[a-z]+(_[a-z]+)+$/.test(r.name || ''));   // hide internal roles such as "self_onboard"
    const byId = new Map(roleList.map((r) => [r.uuid, r.name]));
    const roles = [...new Set((userRecord?.roles || []).map((id) => byId.get(id)).filter(Boolean))];
    if (userRecord?.owner && !roles.includes('Owner')) roles.push('Owner');
    if (!roles.length) {
      // Fallback when the lists were not seen: judge by the screen
      const isAdmin = (await page.getByRole('button', { name: 'Switch to Admin View' }).count()) > 0 || page.url().includes('completeprofile');
      roles.push(isAdmin ? 'Admin' : 'Employee');
    }
    const order = ['Owner', 'Admin', 'HR', 'Employee'];
    roles.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
    const name = [userRecord?.firstname, userRecord?.lastname].filter(Boolean).join(' ');
    return { ok: true, role: roles.join(', '), roles, allRoles: roleList.map((r) => r.name), tenant, name,
      message: `Signed in${name ? ' as ' + name : ''} — HRMNest roles: ${roles.join(', ')}${tenant ? ' (organisation ' + tenant + ')' : ''}.` };
  } catch (err) {
    return { ok: false, message: `Check failed: ${err.message.split('\n')[0]}` };
  } finally {
    await browser.close();
  }
}

module.exports = { checkHrmLogin, HOSTS };
