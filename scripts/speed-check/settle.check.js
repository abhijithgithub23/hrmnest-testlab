// Speed-ups ON: each helper returns as soon as the app is quiet, never later than the old wait.
const P = require('path').resolve(__dirname, '..', '..');
const { test, expect } = require(`${P}/utils/fixtures`);
const { pause, appReady, waitOrGiveUp } = require(`${P}/utils/settle`);
const { openBlankOnAppAddress } = require(`${P}/utils/sanity`);
const timed = async (fn) => { const s = Date.now(); const v = await fn(); return { ms: Date.now() - s, v }; };

test.beforeEach(async ({ page }) => { await page.goto('/app/'); await page.locator('#ready').waitFor(); });

test('SC-01 pause waits for the request a click starts, then returns', async ({ page }) => {
  await page.click('#slow');
  const { ms } = await timed(() => pause(page, 6000));
  expect(await page.locator('#done').isVisible(), 'the data was there when pause returned').toBe(true);
  console.log(`SC-01 pause(6000) after a 1.2 s request: ${ms} ms`);
  expect(ms).toBeGreaterThan(1900); expect(ms).toBeLessThan(3500);
});

test('SC-02 pause with nothing going on returns after the quiet window', async ({ page }) => {
  const { ms } = await timed(() => pause(page, 4000));
  console.log(`SC-02 pause(4000), idle page: ${ms} ms`);
  expect(ms).toBeGreaterThan(750); expect(ms).toBeLessThan(1500);
});

test('SC-03 a debounced search (500 ms) still finishes before pause returns', async ({ page }) => {
  await page.fill('#search', 'abc');
  const { ms } = await timed(() => pause(page, 5000));
  expect(await page.locator('#result').isVisible(), 'the search result was there when pause returned').toBe(true);
  console.log(`SC-03 pause(5000) after typing (500 ms debounce + 0.7 s request): ${ms} ms`);
  expect(ms).toBeLessThan(3500);
});

test('SC-04 an app that never goes quiet: pause never waits longer than the old sleep', async ({ page }) => {
  await page.click('#poll');
  const { ms } = await timed(() => pause(page, 2500));
  console.log(`SC-04 pause(2500) while polling every 300 ms: ${ms} ms`);
  expect(ms).toBeGreaterThan(2400); expect(ms).toBeLessThan(3000);
});

test('SC-05 a short sleep stays a plain sleep', async ({ page }) => {
  const { ms } = await timed(() => pause(page, 500));
  expect(ms).toBeGreaterThan(480); expect(ms).toBeLessThan(900);
});

test('SC-06 waitOrGiveUp: element never comes, app loaded and quiet → gives up after about 5 s, not 60 s', async ({ page }) => {
  const { ms, v } = await timed(() => waitOrGiveUp(page.locator('#never'), 60_000));
  console.log(`SC-06 waitOrGiveUp(missing, 60 s) on a loaded page: ${ms} ms`);
  expect(v).toBe(false); expect(ms).toBeGreaterThan(4800); expect(ms).toBeLessThan(8000);
});

test('SC-07 waitOrGiveUp: element present → returns at once', async ({ page }) => {
  const { ms, v } = await timed(() => waitOrGiveUp(page.locator('#ready'), 60_000));
  expect(v).toBe(true); expect(ms).toBeLessThan(800);
});

test('SC-08 waitOrGiveUp: no sidebar (e.g. the Login page) → waits the full time, as before', async ({ page }) => {
  await page.goto('/plain');
  const { ms, v } = await timed(() => waitOrGiveUp(page.locator('#never'), 7000));
  console.log(`SC-08 waitOrGiveUp(missing, 7 s) without a sidebar: ${ms} ms`);
  expect(v).toBe(false); expect(ms).toBeGreaterThan(6900); expect(ms).toBeLessThan(9000);
});

test('SC-09 appReady (was networkidle 60 s + 1.5 s) after opening a page', async ({ page }) => {
  await page.goto('/app/dashboard');
  const { ms } = await timed(() => appReady(page, { idle: 60_000, extra: 1500 }));
  console.log(`SC-09 appReady after a page load: ${ms} ms`);
  expect(ms).toBeLessThan(2000);
});

test('SC-10 one-load sign-in: the blank page at the app address never reaches the server', async ({ page, request }) => {
  const before = (await (await request.get('/hits')).json())['/app/__testlab_blank__'] || 0;
  await openBlankOnAppAddress(page);
  expect(new URL(page.url()).pathname).toBe('/app/__testlab_blank__');
  await page.evaluate(() => localStorage.setItem('api-key', 'made-up'));
  await page.goto('/app/dashboard');
  await expect(page.getByText(/Build Number/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('api-key')), 'the session survived on the same address').toBe('made-up');
  const after = (await (await request.get('/hits')).json())['/app/__testlab_blank__'] || 0;
  expect(after - before, 'the blank page was answered by Test Lab, not the server').toBe(0);
});

test('SC-12 a page in a browser window of its own (a second user) is followed from its first request', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL });
  try {
    const other = await ctx.newPage();
    await other.goto('/app/?autoslow=1');                  // starts a 1.5 s request while the page loads
    const { ms } = await timed(() => pause(other, 6000));
    expect(await other.locator('#done').isVisible(), 'the data was there when pause returned').toBe(true);
    expect(ms).toBeLessThan(4000);
    const tab = await ctx.newPage();                       // a second tab next to it
    await tab.goto('/app/?autoslow=1');
    await pause(tab, 6000);
    expect(await tab.locator('#done').isVisible(), 'the second tab was followed too').toBe(true);
  } finally { await ctx.close(); }
});

test('SC-11 a fixed sleep and a networkidle wait still show in the timing report', async ({ page }) => {
  await page.waitForTimeout(1200);
  await page.waitForLoadState('networkidle');
  await page.locator('#never').waitFor({ timeout: 1000 }).catch(() => {});   // a hidden timeout
});
