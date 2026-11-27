// ------------------------------------------------------------------
// The state of the HRMNest application shell (moved from HRMNest Sanity):
// is the app loaded, is the login form showing, or the error page? Who is
// signed in, and which build is it? Used by utils/fixtures.js and the tests.
// ------------------------------------------------------------------
const { env } = require('../config/environments');

// The sidebar footer prints the build; it only renders once the user and permissions have loaded.
const appReady = (page) => page.getByText(/Build Number/).first();
const loginForm = (page) => page.locator('input[type="password"]');

// The route error element replaces the whole layout (no sidebar) on a 404 or a render crash.
const NOT_FOUND_TEXT = "Oops, it looks like the page you're looking for doesn't exist";
const errorPage = (page) => page.getByText(NOT_FOUND_TEXT);

/** Waits until the app shell, the login form or the error page is on screen: 'app' | 'login' | 'error'. */
async function waitForAppOrLogin(page, timeout = 45_000) {
  await appReady(page).or(loginForm(page)).or(errorPage(page)).first().waitFor({ state: 'attached', timeout });
  if ((await loginForm(page).count()) > 0) return 'login';
  return (await errorPage(page).count()) > 0 ? 'error' : 'app';
}

/** The signed-in user's name and e-mail as the header shows them (name above e-mail). */
async function signedInUser(page) {
  const emailLine = page.locator('xpath=//p[contains(., "@")]').first();
  const name = (await emailLine.locator('xpath=preceding-sibling::p[1]').innerText()).trim();
  const words = name.split(/\s+/);
  return { name, first: words[0], last: words[words.length - 1] || '', email: (await emailLine.innerText()).trim() };
}

/**
 * Matches a person's name in employee pickers, which show "First Middle Last", sometimes with a
 * double space or no space before the surname.
 */
const personPattern = (person) => new RegExp(`^${person.first}\\b.*${person.last}$`);

/**
 * Opens a screen inside the running app, as clicking a link would, without reloading it: the router
 * follows the address bar on "popstate". Much faster than page.goto, which restarts the whole app.
 */
async function openInApp(page, path) {
  await page.evaluate((target) => {
    history.pushState(null, '', target);
    dispatchEvent(new PopStateEvent('popstate'));
  }, new URL(path, env.appUrl).pathname);
}

/** The build shown bottom-left, e.g. "3.7.18(20261125)". */
async function readBuildNumber(page) {
  const text = await appReady(page).textContent();
  return (/Build Number\s*:\s*(\S+)/.exec(text || '') || [])[1] || 'unknown';
}

module.exports = { NOT_FOUND_TEXT, waitForAppOrLogin, signedInUser, personPattern, openInApp, readBuildNumber };
