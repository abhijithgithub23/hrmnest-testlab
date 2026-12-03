// ------------------------------------------------------------------
// Shared helpers for the SANITY suite (approved 28-Nov-2026,
// Obsidian/Automation/TestCases/Sanity/Sanity_Test_Cases_v0.1.md).
//
// Written to keep every sanity test short and readable:
//   signIn(page, 'admin' | 'employee' | 'qaAdmin')
//   openMenu(page, 'Organization', 'Branch')     – click the sidebar like a person
//   seeTexts(page, [...])                         – checks each text, records what's missing
//   needsYes('SAN-XXX-000')                       – the 14 "yes" cases run only when SANITY_YES
//                                                   lists the ID (or "all") for that run
//   manualOnly(reason)                            – the 3 manual cases (listed, never automated)
//   startToasts / toastTexts                      – catch short-lived messages
//   stamp()                                       – letters-only unique suffix for QA names
//
// Data rules: Organization / ATS / Employee writes use the QA Auto organisation (qaAdmin).
// Leave / Attendance / Shift / Timesheet use your organisation (the Run-as Admin + the Run-as employee).
// Never on Production unless the test title has @prod-safe (read-only).
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect } = require('./fixtures');
const { LoginPage } = require('../pages/LoginPage');
const { DashboardPage } = require('../pages/DashboardPage');
const { accounts, hasAccount } = require('../config/environments');
const { expected, actual, build, failureType } = require('./testCase');
const { startToastLog, toastsSince } = require('./toasts');
const { track, appReady, speedupsOn } = require('./settle');

const ROLE_ENV = { admin: 'ADMIN', employee: 'EMPLOYEE', qaAdmin: 'QAADMIN' };

// ---------- "Sign in once" (29-Nov-2026: speed-up) ----------
// The first test that needs a role signs in through the Login page and the session (HRMNest keeps it in the
// browser's localStorage) is saved in .auth/session-<env>-<role>.json (git-ignored, never printed).
// Later tests put that session back instead of signing in again — 20–40 s saved per test on a slow server.
// If HRMNest no longer accepts it (expired, signed out elsewhere) the test simply signs in again and saves the new one.
// REUSE_SESSIONS=off switches this off. The Login tests themselves never use it (they sign in on purpose).
const path = require('path');
const { envKey } = require('../config/environments');
const SESSION_DIR = path.resolve(__dirname, '..', '.auth');
const SESSION_MAX_AGE_MS = 45 * 60_000;
// one file per login (several browsers each have their own login of a role)
const sessionFile = (who) => path.join(SESSION_DIR, `session-${envKey}-${who}-${require('crypto').createHash('sha1').update(accounts[who].username).digest('hex').slice(0, 8)}.json`);

// Speed plan, Phase 1 (2-Dec-2026): the saved session is put back on a blank page at the HRMNest address (answered
// by Test Lab itself, nothing is sent to HRMNest), so the app loads once — on the Dashboard — instead of twice
// (/app/ first, then the Dashboard). RUN_SPEEDUPS=off: the old way.
const BLANK_PATH = '/app/__testlab_blank__';
const blankReady = new WeakSet();
async function openBlankOnAppAddress(page) {
  if (!blankReady.has(page)) {
    await page.route(`**${BLANK_PATH}`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Test Lab</title>' }));
    blankReady.add(page);
  }
  await page.goto(BLANK_PATH, { waitUntil: 'commit' });
}

async function reuseSession(page, who) {
  if (String(process.env.REUSE_SESSIONS).toLowerCase() === 'off') return false;
  let saved;
  try { saved = JSON.parse(fs.readFileSync(sessionFile(who), 'utf8')); } catch { return false; }
  if (!saved?.items || Date.now() - saved.savedAt > SESSION_MAX_AGE_MS || saved.username !== accounts[who].username) return false;
  if (speedupsOn()) await openBlankOnAppAddress(page);
  else await page.goto('/app/', { waitUntil: 'domcontentloaded' });
  await page.evaluate((items) => { localStorage.clear(); for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v); }, saved.items);
  await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
  // Either the Dashboard (session accepted) or the Login form (not accepted) appears
  const dash = new DashboardPage(page);
  const outcome = await Promise.race([
    dash.buildNumber.waitFor({ timeout: 120_000 }).then(() => 'dashboard'),
    page.getByPlaceholder('Username').waitFor({ timeout: 120_000 }).then(() => 'login'),
  ]).catch(() => 'unknown');
  return outcome === 'dashboard' && /\/app\/dashboard/.test(page.url());
}

async function saveSession(page, who) {
  try {
    const items = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
    if (!items['api-key']) return;
    fs.mkdirSync(SESSION_DIR, { recursive: true });
    const tmp = `${sessionFile(who)}.${process.pid}.tmp`;            // several browsers may save at once
    fs.writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), username: accounts[who].username, items }));
    fs.renameSync(tmp, sessionFile(who));
  } catch { /* reuse is only a speed-up */ }
}

/** Signs in (or puts back a saved session) and waits for the Dashboard. Skips (test data) when the login is missing. */
async function signIn(page, who = 'admin') {
  test.skip(!hasAccount(ROLE_ENV[who]), `Test-data issue: no ${who} login in .env for this server.`);
  track(page);                                  // count its requests from now (utils/settle.js)
  // one step in the report ("Sign in as admin"): the timing report counts it as signing in, and a bug's steps to
  // reproduce show one line instead of the typing on the Login page
  return test.step(`Sign in as ${who}`, () => signInSteps(page, who), { box: true });
}

async function signInSteps(page, who) {
  // Switching user inside one test (e.g. employee applies, Admin approves): drop the old session first
  if (page.url().startsWith('http') && await page.evaluate(() => !!localStorage.getItem('api-key')).catch(() => false)) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.context().clearCookies();
  }
  const dash = new DashboardPage(page);
  if (await reuseSession(page, who).catch(() => false)) {
    page._tlSignedInAs = who;                 // Time Machine signs in as this account again to switch OFF (utils/timeTravel.js)
    build(await dash.readBuildNumber().catch(() => 'not read'));
    return dash;
  }
  // Normal sign-in through the visible Login page
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* not on the app yet */ } }).catch(() => {});
  const login = new LoginPage(page);
  await login.open();
  await login.login(accounts[who].username, accounts[who].password);
  await dash.waitUntilLoaded();
  await saveSession(page, who);
  page._tlSignedInAs = who;
  build(await dash.readBuildNumber().catch(() => 'not read'));
  return dash;
}

/** Opens a page from the sidebar: group button (if any) then the item link. Falls back to an address. */
async function openMenu(page, group, item, fallbackUrl) {
  const nav = page.locator('nav, aside').first();
  const link = () => nav.getByRole('link', { name: new RegExp(`^\\s*${item}\\s*$`, 'i') }).first();
  if (!(await link().isVisible().catch(() => false)) && group) {
    await nav.getByRole('button', { name: new RegExp(`^\\s*${group}\\s*$`, 'i') }).first().click().catch(() => {});
    // the group opens: wait for the item itself (at most 3 s) instead of a fixed 0.6 s
    if (speedupsOn()) await link().waitFor({ timeout: 3000 }).catch(() => {});
    else await page.waitForTimeout(600);
  }
  if (await link().isVisible().catch(() => false)) await link().click();
  else if (fallbackUrl) await page.goto(fallbackUrl, { waitUntil: 'domcontentloaded' });
  else throw new Error(`Menu item "${group} › ${item}" not found in the sidebar`);
  // was: networkidle (up to 60 s; it may never come while the app polls) + 1.5 s
  await appReady(page, { idle: 60_000, extra: 1500 });
}

/** Checks each text is on the page; returns the missing ones (and records them). */
async function seeTexts(page, texts, { soft = false } = {}) {
  const missing = [];
  for (const t of texts) {
    // the first VISIBLE match (2-Dec-2026: "Roles" matched the collapsed sidebar's "Roles and Permissions" first)
    const loc = (typeof t === 'string' ? page.getByText(t, { exact: false }) : page.getByText(t)).filter({ visible: true }).first();
    const ok = await loc.isVisible({ timeout: 0 }).catch(() => false) || await loc.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
    if (!ok) missing.push(String(t));
  }
  if (!soft) expect(missing, 'texts not found on the page').toEqual([]);
  return missing;
}

/** Column headers of the first table on the page. */
async function tableHeaders(page) {
  return page.locator('thead th, [role=columnheader]').evaluateAll((h) => h.map((x) => x.innerText.trim()).filter(Boolean));
}

/** Body rows of the visible table, as text. */
async function tableRows(page) {
  return page.locator('tbody tr').evaluateAll((rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
}

/** Labels of form fields inside a container (dialog / drawer / page). */
async function fieldLabels(container) {
  return container.locator('label').evaluateAll((l) => [...new Set(l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean))]);
}

/** Fields marked red (validation) inside a container. */
async function redFields(container) {
  return container.locator('input, button, select, textarea').evaluateAll((els) =>
    els.filter((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor)).length);
}

/** The 14 cases that need the tester's yes for the run: SANITY_YES="SAN-AP-006,SAN-AP-008" or "all". */
function needsYes(id, why) {
  // Yes lists for the run: SANITY_YES, REGRESSION_YES or RUN_YES (comma-separated IDs, or "all")
  const yes = [process.env.SANITY_YES, process.env.REGRESSION_YES, process.env.RUN_YES].filter(Boolean).join(',')
    .split(',').map((s) => s.trim().toUpperCase());
  const varName = id.startsWith('REG-') ? 'REGRESSION_YES' : 'SANITY_YES';
  // the reason a tester reads (Reports, the "did not run" window): what is missing and what to do (3-Dec-2026)
  test.skip(!(yes.includes('ALL') || yes.includes(id)), `Not run: needs your yes for this run — ${why}. Test Lab asks before each run: answer Yes to run it (${varName}=${id}).`);
}

/** The 3 manual cases: listed for the record, never automated. */
function manualOnly(reason) {
  test.skip(true, `Manual: ${reason}`);
}

async function startToasts(page) { return startToastLog(page); }
async function toastTexts(page, mark, waitMs = 12_000, pattern = null) { return (await toastsSince(page, mark, waitMs, pattern)).join(' / '); }

// ---------------- generic form helpers (fields found by their label) ----------------

/** The input / textarea / dropdown that belongs to a label inside a container (dialog, drawer or page). */
function field(container, label) {
  const re = label instanceof RegExp ? label : new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\*?\\s*$`, 'i');
  const byLabel = container.getByLabel(re).first();
  const nearLabel = container.locator('label').filter({ hasText: re }).first()
    .locator('xpath=ancestor::div[1]/descendant::*[self::input or self::textarea or @role="combobox"][1] | ancestor::div[2]/descendant::*[self::input or self::textarea or @role="combobox"][1]').first();
  const byPlaceholder = container.getByPlaceholder(re).first();
  return byLabel.or(byPlaceholder).or(nearLabel).first();
}

/** Types into the field under a label. */
async function fill(container, label, value) {
  const f = field(container, label);
  await f.fill('');
  await f.fill(String(value));
}

/** Opens the dropdown under a label and picks an option (exact text), or the first real option when option is omitted. */
async function choose(container, label, option) {
  const page = container.page ? container.page() : container;
  await field(container, label).click();
  await page.waitForTimeout(500);
  const items = page.locator('[cmdk-item], [role=option]');
  const item = option
    ? items.filter({ hasText: new RegExp(`^\\s*${String(option).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') }).first()
    : items.filter({ hasNotText: /Add New/i }).first();
  const text = (await item.innerText()).trim();
  await item.click();
  await page.keyboard.press('Escape').catch(() => {});
  return text;
}

/** Clicks a button (Add / Save / Update / Submit …) and returns the toast text shown afterwards. */
async function clickAndRead(container, name = /^(Add|Save|Update|Submit|Create)$/i, waitMs = 60_000) {
  const page = container.page ? container.page() : container;
  const mark = await startToastLog(page);
  await container.getByRole('button', { name }).last().click();
  return (await toastsSince(page, mark, waitMs, /Success|Successfully|Error|exists|required|invalid|fail/i)).join(' / ');
}

/** The open dialog / drawer (last one). */
function dialog(page) {
  return page.locator('[role=dialog]').last();
}

/** Letters-only unique suffix (some HRMNest fields refuse digits). */
function stamp() {
  return [...Date.now().toString().slice(-7)].map((d) => 'ABCDEFGHIJ'[Number(d)]).join('');
}

/** Writes a small file into the test's output folder and returns its path. */
function testFile(name, content) {
  const file = test.info().outputPath(name);
  fs.writeFileSync(file, content);
  return file;
}

/** A tiny valid PDF for upload cases. */
const TINY_PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
/** A 1×1 PNG. */
const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

module.exports = {
  test, expect, expected, actual, failureType,
  signIn, openMenu, seeTexts, tableHeaders, tableRows, fieldLabels, redFields,
  needsYes, manualOnly, startToasts, toastTexts, stamp, testFile, TINY_PDF, TINY_PNG,
  field, fill, choose, clickAndRead, dialog,
  openBlankOnAppAddress,                     // for npm run validate (the one-load sign-in)
};
