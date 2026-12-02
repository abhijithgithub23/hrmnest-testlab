// ------------------------------------------------------------------
// Disposable e-mail inboxes (temp-mail.org) for sign-up and Add Employee — test accounts on test servers only.
//
// Tester, 2-Dec-2026: "open temp-mail, copy the e-mail and use it; DON'T close it — I find the password manually;
// if you need another e-mail, refresh — don't press Delete."
//  • In a Test Lab run, Test Lab itself opens each address in its own NORMAL browser window (server/routes/tempMail.js).
//    The window stays open after the run, so the tester can open the welcome mail there (temp-mail.org does not let
//    an automated browser open mails). The run only uses the address and reads the inbox's subject list.
//  • Another address = another window; Delete is never pressed, so every earlier inbox stays available.
//  • Outside Test Lab (a terminal run) the inbox is a tab of the run's browser; a new address comes from a fresh
//    browser context (no Delete either).
// The run never opens a mail and never reads a password.
// ------------------------------------------------------------------

const viaTestLab = () => !!(process.env.TESTLAB_API && process.env.TESTLAB_RUN_TOKEN);

function currentCaseId() {
  try { const t = require('@playwright/test').test.info(); return (t.title.match(/^[A-Z0-9]+-[A-Z0-9]+-\d+/) || [''])[0]; } catch { return ''; }
}

async function callTestLab(path, body) {
  const res = await fetch(`${process.env.TESTLAB_API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: process.env.TESTLAB_RUN_TOKEN, ...body }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Test Lab temp-mail: ${data.error || res.status}`);
  return data;
}

/** A tab with temp-mail.org in a browser context; resolves its address. */
async function openTab(context) {
  const tab = await context.newPage();
  await tab.goto('https://temp-mail.org/en/', { waitUntil: 'domcontentloaded' });
  let address = '';
  for (let i = 0; i < 45 && !/@/.test(address); i++) {   // the box shows "Loading…" until the inbox is ready
    await tab.waitForTimeout(1000);
    address = (await tab.locator('#mail').inputValue().catch(() => '')) || '';
  }
  if (!/@/.test(address)) throw new Error('temp-mail.org did not give an address (page blocked or slow)');
  return { tab, address };
}

/**
 * Returns { address, renew(), waitForArrival(subjectPattern), dispose() }.
 * `context` is used only outside Test Lab (a terminal run).
 * @param {import('@playwright/test').BrowserContext} context
 */
async function createInbox(context) {
  const caseId = currentCaseId();
  if (viaTestLab()) {
    const inbox = {
      address: (await callTestLab('/api/temp-mail', { caseId })).address,
      /** Another address: another window (the earlier one stays open with its inbox). */
      async renew() { inbox.address = (await callTestLab('/api/temp-mail', { caseId })).address; return inbox.address; },
      /** Waits until a mail whose subject matches is in the inbox LIST (the mail itself is never opened). */
      async waitForArrival(subjectPattern, timeoutMs = 180_000) {
        const until = Date.now() + timeoutMs;
        while (Date.now() < until) {
          const { subjects = [] } = await callTestLab('/api/temp-mail/subjects', { address: inbox.address }).catch(() => ({}));
          const hit = subjects.find((s) => subjectPattern.test(s));
          if (hit) return { subject: (hit.match(subjectPattern) || [hit])[0], from: (hit.match(/\S+@\S+/) || [''])[0] };
          await new Promise((r) => setTimeout(r, 10_000));
        }
        return null;
      },
      dispose: async () => {},   // the window stays open for the tester
    };
    return inbox;
  }
  // terminal run: tabs in this run's browser; a new address = a fresh context (no Delete)
  let { tab, address } = await openTab(context);
  const inbox = {
    address,
    async renew() {
      const fresh = await context.browser().newContext();
      ({ tab, address } = await openTab(fresh));
      inbox.address = address;
      return address;
    },
    async waitForArrival(subjectPattern, timeoutMs = 180_000) {
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const item = tab.locator('.inbox-dataList li').filter({ hasText: subjectPattern }).first();
        if (await item.count()) {
          const text = (await item.innerText()).replace(/\s+/g, ' ').trim();
          return { subject: (text.match(subjectPattern) || [text])[0], from: (text.match(/\S+@\S+/) || [''])[0] };
        }
        await tab.waitForTimeout(10_000);
        await tab.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      }
      return null;
    },
    dispose: async () => {},     // never closed by the test
  };
  return inbox;
}

module.exports = { createInbox };
