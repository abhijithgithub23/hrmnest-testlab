// ------------------------------------------------------------------
// Temp-mail windows for sign-up and Add Employee (tester, 2-Dec-2026):
//   "open temp-mail, copy the e-mail and use it — then DON'T close it, because I find the password manually;
//    if you need another e-mail, refresh — don't press Delete".
// The computer that RUNS the test opens temp-mail.org in a NORMAL browser window (Chrome or Edge, its own fresh
// profile): the shared Test Lab for a run on its own computer (server/routes/tempMail.js), Test Lab Runner for a run
// on the tester's computer (scripts/runner.js), so the window is always on the tester's screen.
//  • the window stays open after the run, for the tester to open the welcome mail and note the password —
//    a mail cannot be opened inside the run's automated browser (temp-mail.org blocks it);
//  • another address = another window (a fresh profile gets a new address); nothing is ever deleted, so every
//    earlier inbox stays where it is.
// Only the ADDRESS is read, and (on request) the SUBJECTS of the inbox list. No mail is ever opened, no password
// read, and nothing is clicked in the window after the address is read. No database here.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(path.dirname(process.env.TESTLAB_DB || path.join(ROOT, 'data', 'testlab.db')), 'temp-mail');
const LIST = path.join(DIR, 'windows.json');
const windows = [];      // { address, port, pid, profile, openedAt, runId, caseId, tester, computer? }
try { windows.push(...JSON.parse(fs.readFileSync(LIST, 'utf8'))); } catch { /* none yet */ }
const save = () => { try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(LIST, JSON.stringify(windows, null, 2)); } catch { /* best effort */ } };

class MailError extends Error { constructor(status, message) { super(message); this.status = status; } }

/** Chrome or Edge on this computer (TESTLAB_MAIL_BROWSER overrides). */
function browserPath() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [process.env.TESTLAB_MAIL_BROWSER,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    local && path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
  return candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || '';
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer(); s.unref(); s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** Reads the temp-mail page of a window through the browser's local debugging port (this computer only). */
async function withPage(port, fn) {
  const { chromium } = require('@playwright/test');
  let browser = null;
  for (let i = 0; i < 30 && !browser; i++) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
    if (!browser) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!browser) throw new Error('The temp-mail window did not open (no browser answered).');
  try {
    const pages = browser.contexts().flatMap((c) => c.pages());
    const page = pages.find((p) => /temp-mail\.org/.test(p.url())) || pages[0];
    if (!page) throw new Error('The temp-mail window has no page.');
    return await fn(page);
  } finally {
    // only lets go of the window: a browser connected to this way is NOT closed by this (it stays open for the tester)
    await browser.close().catch(() => {});
  }
}

/** Opens a new temp-mail window and returns its address (a new window = a new address; nothing is deleted). */
async function openWindow({ runId = '', caseId = '', tester = '' } = {}) {
  const exe = browserPath();
  if (!exe) throw new MailError(500, 'No Chrome or Edge found on this computer for the temp-mail window (set TESTLAB_MAIL_BROWSER).');
  const port = await freePort();
  const profile = path.join(DIR, `profile-${Date.now()}`);
  fs.mkdirSync(profile, { recursive: true });
  const child = spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1',
    '--no-first-run', '--no-default-browser-check', '--new-window', 'https://temp-mail.org/en/'], { detached: true, stdio: 'ignore' });
  child.unref();
  const address = await withPage(port, async (page) => {
    let a = '';
    for (let i = 0; i < 45 && !/@/.test(a); i++) {
      await page.waitForTimeout(1000);
      a = (await page.locator('#mail').inputValue().catch(() => '')) || '';
    }
    return a;
  });
  if (!/@/.test(address)) throw new MailError(502, 'temp-mail.org gave no address in 45 s (slow or blocked) — the window is left open.');
  const used = windows.some((w) => w.address.toLowerCase() === address.toLowerCase());
  windows.push({ address, port, pid: child.pid, profile, openedAt: new Date().toISOString(), runId, caseId, tester, reused: used });
  save();
  return { address, reused: used };
}

/**
 * A new window for a run: an address temp-mail.org gave out before (it recycles them) is not used again —
 * another window is opened (at most three in all).
 */
async function openFreshWindow(info) {
  let r = await openWindow(info);
  for (let i = 0; i < 2 && r.reused; i++) r = await openWindow(info);
  return r;
}

/** The inbox LIST of the window with this address (subject and sender); no mail is opened. */
async function subjectsOf(address) {
  const w = [...windows].reverse().find((x) => x.port && x.address.toLowerCase() === String(address || '').toLowerCase());
  if (!w) throw new MailError(404, 'No temp-mail window with that address.');
  return withPage(w.port, async (page) => page.locator('.inbox-dataList li').allInnerTexts()
    .then((t) => t.map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && !/^sender\s*subject/i.test(x)).slice(0, 20))).catch(() => []);
}

/** A window a tester's computer opened (Test Lab Runner): listed here too, so the tester sees every address. */
function noteRemoteWindow({ address, runId, caseId, tester, computer }) {
  windows.push({ address: String(address || '').slice(0, 200), openedAt: new Date().toISOString(), runId, caseId: String(caseId || '').slice(0, 40), tester, computer: String(computer || '').slice(0, 80) });
  save();
}

/** The windows opened (newest first), without ports, processes or profiles. */
function listWindows() {
  return windows.slice(-50).reverse().map(({ address, openedAt, runId, caseId, tester, computer }) => ({ address, openedAt, runId, caseId, tester, computer: computer || '' }));
}

module.exports = { openWindow, openFreshWindow, subjectsOf, noteRemoteWindow, listWindows, browserPath, MailError };
