// ------------------------------------------------------------------
// Waiting for the app instead of the clock (speed plan, Phase 1, 2-Dec-2026).
//
// The tests used to sleep a fixed time after most actions (page.waitForTimeout, 2,106 places) and to wait for
// Playwright's "networkidle" (up to 60 s) after opening a page. These helpers wait for what those sleeps stood
// for — the app finishing its requests — and never longer than the old wait:
//
//   settle(page, { max })             until the page has had no request open for QUIET_MS (counted from the call),
//                                     at most `max` ms. Requests open longer than LONG_REQUEST_MS (polls, uploads)
//                                     and WebSocket / event-stream connections do not count.
//   pause(page, ms)                   the stand-in for `page.waitForTimeout(ms)`: settle(page, { max: ms }), so it
//                                     returns once the app is quiet and never later than the old sleep. Sleeps up
//                                     to QUIET_MS stay plain sleeps.
//   appReady(page, { idle, extra })   the stand-in for "networkidle (idle ms) + a fixed sleep (extra ms)"
//   waitOrGiveUp(locator, timeout)    the stand-in for `locator.waitFor({ timeout }).catch(() => {})`: also gives
//                                     up when the app has loaded (sidebar shown) and stayed quiet for GIVE_UP_QUIET_MS
//                                     without the element, instead of waiting the full timeout (up to 2 min).
//
// QUIET_MS (800 ms) is longer than the app's longest debounce (500 ms, HRMNest client origin/QA), so a search
// typed just before still starts its request inside the window.
//
// RUN_SPEEDUPS=off (Runs page › Speed-ups off, for a before/after comparison) → every helper does exactly
// what the code did before: the same fixed sleeps and networkidle waits.
// ------------------------------------------------------------------
const { test } = require('@playwright/test');

const SPEEDUPS = () => String(process.env.RUN_SPEEDUPS || 'on').toLowerCase() !== 'off';
const QUIET_MS = 800;
const LONG_REQUEST_MS = 30_000;
const GIVE_UP_QUIET_MS = 5_000;
const NOT_COUNTED = new Set(['websocket', 'eventsource', 'media']);
const trackers = new WeakMap();
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/** The Page behind a Page, Frame or Locator (null when it has none). */
function pageOf(x) {
  if (!x) return null;
  if (typeof x.on === 'function' && typeof x.mainFrame === 'function') return x;   // a Page
  try { return typeof x.page === 'function' ? x.page() : null; } catch { return null; }
}

/** Starts counting a page's open requests (the page fixture and signIn call it as soon as the page exists). */
function track(page) {
  page = pageOf(page);
  if (!page) return null;
  let t = trackers.get(page);
  if (t) return t;
  t = { open: new Map(), last: Date.now() };
  const start = (req) => { if (NOT_COUNTED.has(req.resourceType())) return; t.open.set(req, Date.now()); t.last = Date.now(); };
  const end = (req) => { if (t.open.delete(req)) t.last = Date.now(); };
  page.on('request', start);
  page.on('requestfinished', end);
  page.on('requestfailed', end);
  trackers.set(page, t);
  return t;
}

function busy(t, now = Date.now()) {
  for (const since of t.open.values()) if (now - since < LONG_REQUEST_MS) return true;
  return false;
}

/** A step in the report ("Wait for the app …"), so the timing report and the HTML report can tell these waits apart. */
async function stepped(title, fn) {
  try { test.info(); } catch { return fn(); }          // outside a test (nothing to report to)
  return test.step(title, fn, { box: true });
}

/** Waits until no request has been open for `quiet` ms (counted from now at the earliest); at most `max` ms. */
async function settle(page, { max = 15_000, quiet = QUIET_MS } = {}) {
  const p = pageOf(page);
  if (!p) return nap(Math.min(max, quiet));
  const t = track(p);
  return stepped(`Wait for the app (at most ${fmt(max)})`, async () => {
    const begin = Date.now();
    let quietSince = begin;
    for (;;) {
      const now = Date.now();
      if (busy(t, now)) quietSince = now;
      else quietSince = Math.max(quietSince, t.last);
      if (now - quietSince >= quiet) return true;
      if (now - begin >= max) return false;
      if (p.isClosed()) return false;
      await nap(Math.min(100, Math.max(10, max - (now - begin))));
    }
  });
}

/** Stand-in for page.waitForTimeout(ms): returns once the app is quiet, never later than ms. */
async function pause(page, ms) {
  const p = pageOf(page);
  if (!SPEEDUPS() || ms <= QUIET_MS || !p) return (p || page).waitForTimeout(ms);
  return settle(p, { max: ms });
}

/** Stand-in for "waitForLoadState('networkidle', { timeout: idle }) then waitForTimeout(extra)". */
async function appReady(page, { idle = 60_000, extra = 0 } = {}) {
  const p = pageOf(page) || page;
  if (!SPEEDUPS()) {
    await p.waitForLoadState('networkidle', { timeout: idle }).catch(() => {});
    if (extra) await p.waitForTimeout(extra);
    return;
  }
  await p.waitForLoadState('domcontentloaded').catch(() => {});
  await settle(p, { max: idle + extra });
}

/**
 * Stand-in for `locator.waitFor({ timeout }).catch(() => {})`: true when the element showed, false otherwise.
 * Gives up early once the app is on screen (its sidebar) and has had no request open for GIVE_UP_QUIET_MS:
 * nothing is coming any more. On the login page (no sidebar) it waits the full time, as before.
 */
async function waitOrGiveUp(locator, timeout = 120_000) {
  if (!SPEEDUPS()) return locator.waitFor({ timeout }).then(() => true, () => false);
  const page = pageOf(locator);
  if (!page) return locator.waitFor({ timeout }).then(() => true, () => false);
  const t = track(page);
  return stepped(`Wait for the element, or give up when the page has loaded (at most ${fmt(timeout)})`, async () => {
    const begin = Date.now();
    const shell = page.locator('aside, nav').first();
    while (Date.now() - begin < timeout) {
      if (await locator.isVisible().catch(() => false)) return true;
      if (page.isClosed()) return false;
      const now = Date.now();
      const quietFor = busy(t, now) ? 0 : now - Math.max(t.last, begin);
      if (quietFor >= GIVE_UP_QUIET_MS && await shell.isVisible().catch(() => false)) return false;
      await nap(250);
    }
    return locator.isVisible().catch(() => false);
  });
}

function fmt(ms) { return ms >= 1000 ? `${Math.round(ms / 100) / 10} s` : `${ms} ms`; }

module.exports = { settle, pause, appReady, waitOrGiveUp, track, speedupsOn: SPEEDUPS, QUIET_MS };
