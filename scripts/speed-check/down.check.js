// The server does not answer (SELFCHECK_URL points at a closed port): the preflight marks it down and every test
// is skipped at once as "Not run – environment down", instead of each one waiting minutes to fail.
const P = require('path').resolve(__dirname, '..', '..');
const { test } = require(`${P}/utils/fixtures`);
for (let i = 1; i <= 4; i++) {
  test(`SD-0${i} would open the app`, async ({ page }) => { await page.goto('/app/', { timeout: 120_000 }); });
}
