// The server answers at the start (preflight passes), then stops answering: after 3 environment failures in a row
// the remaining tests are skipped at once.
const P = require('path').resolve(__dirname, '..', '..');
const { test } = require(`${P}/utils/fixtures`);
for (let i = 1; i <= 3; i++) {
  test(`SM-0${i} the server stopped answering`, async ({ page }) => { await page.goto(`http://127.0.0.1:${process.env.SELFCHECK_CLOSED_PORT || 47899}/app/`, { timeout: 10_000 }); });
}
for (let i = 4; i <= 6; i++) {
  test(`SM-0${i} would pass if it ran`, async ({ page }) => { await page.goto('/app/'); });
}
