// ------------------------------------------------------------------
// Disposable e-mail inboxes for test employees, using temp-mail.org
// in a second tab of the same (visible) browser.
// Used ONLY for test accounts on test servers. The test reads only the
// HRMNest welcome mail and never clicks links in it.
// ------------------------------------------------------------------

/**
 * Opens temp-mail.org in a new tab and returns
 * { address, waitForMail(subjectPattern), dispose() }
 * @param {import('@playwright/test').BrowserContext} context
 */
async function createInbox(context, options = {}) {
  const tab = await context.newPage();
  await tab.goto('https://temp-mail.org/en/', { waitUntil: 'domcontentloaded' });

  // The address box shows "Loading…" until the inbox is ready
  const mailBox = tab.locator('#mail');
  let address = '';
  for (let i = 0; i < 30 && !/@/.test(address); i++) {
    await tab.waitForTimeout(1000);
    address = (await mailBox.inputValue().catch(() => '')) || '';
  }
  if (!/@/.test(address)) throw new Error('temp-mail.org did not give an address (page blocked or slow)');

  // temp-mail.org can hand back the same address as an earlier run (already used for an employee),
  // so ask for a brand-new one: "Delete" drops the current address and issues another.
  if (options.fresh !== false) {
    const old = address;
    await tab.getByText('Delete', { exact: true }).first().click().catch(() => {});
    for (let i = 0; i < 30 && (address === old || !/@/.test(address)); i++) {
      await tab.waitForTimeout(1000);
      address = (await mailBox.inputValue().catch(() => '')) || '';
    }
    if (address === old || !/@/.test(address)) throw new Error('temp-mail.org did not give a new address after Delete');
  }

  /**
   * Waits until a mail whose subject matches appears in the inbox list.
   * Returns { subject, from } without opening it: temp-mail.org blocks automated
   * browsers from opening mails (Cloudflare), and that block must not be bypassed.
   */
  async function waitForArrival(subjectPattern, timeoutMs = 180_000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const item = tab.locator('.inbox-dataList li').filter({ hasText: subjectPattern }).first();
      if (await item.count()) {
        const text = (await item.innerText()).replace(/\s+/g, ' ').trim();
        return { subject: (text.match(subjectPattern) || [text])[0], from: (text.match(/\S+@\S+/) || [''])[0] };
      }
      await tab.waitForTimeout(5000);
      await tab.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    }
    return null;
  }

  /** (Kept for reference — opening mails is blocked for automation.) Waits for a mail, opens it and returns its text. */
  async function waitForMail(subjectPattern, timeoutMs = 180_000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const item = tab.locator('.inbox-dataList li').filter({ hasText: subjectPattern }).first();
      if (await item.count()) {
        const subject = (await item.innerText()).replace(/\s+/g, ' ').trim();
        // Open the mail by its own address. (Clicking the list link triggers the site's
        // advertising script, which can open or close tabs.)
        const href = await item.locator('a.viewLink').first().getAttribute('href');
        await tab.goto(href, { waitUntil: 'domcontentloaded', referer: 'https://temp-mail.org/en/' });
        await tab.waitForTimeout(3000);
        if (!/\/view\//.test(tab.url())) {
          // Fallback: click the subject like a person; close any advert tab the click opens
          const closeAds = (p) => { if (p !== tab) p.close().catch(() => {}); };
          tab.context().on('page', closeAds);
          await tab.locator('.inbox-dataList li').filter({ hasText: subjectPattern }).first().locator('a.title-subject').click();
          await tab.waitForURL(/\/view\//, { timeout: 20_000 }).catch(() => {});
          tab.context().off('page', closeAds);
        }
        for (let i = 0; i < 15; i++) {
          const text = await tab.locator('body').innerText().catch(() => '');
          if (/Username\s*:/i.test(text) && /Password\s*:/i.test(text)) {
            return { subject, from: (subject.match(/\S+@\S+/) || ['HRMNest'])[0], text };
          }
          await tab.waitForTimeout(2000);
        }
        // Diagnostics for the report (no mail content is recorded)
        await tab.screenshot({ path: `${process.env.RUN_DIR || 'reports'}/tempmail-view.png`, fullPage: true }).catch(() => {});
        const frames = tab.frames().map((f) => f.url().split('?')[0]).join(' | ');
        throw new Error(`Welcome mail opened but its "Username/Password" text was not found. Frames: ${frames}. Screenshot: tempmail-view.png`);
      }
      await tab.waitForTimeout(5000);
      await tab.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    }
    return null;
  }

  /** Drops the current address and returns a new one (used when HRMNest says the e-mail already exists). */
  async function renew() {
    const old = address;
    await tab.getByText('Delete', { exact: true }).first().click().catch(() => {});
    for (let i = 0; i < 30 && (address === old || !/@/.test(address)); i++) {
      await tab.waitForTimeout(1000);
      address = (await mailBox.inputValue().catch(() => '')) || '';
    }
    if (address === old || !/@/.test(address)) throw new Error('temp-mail.org did not give a new address');
    inbox.address = address;
    return address;
  }

  const inbox = { address, renew, waitForArrival, waitForMail, dispose: () => tab.close().catch(() => {}) };
  return inbox;
}

/** Reads "Username : …" and "Password : …" from the HRMNest welcome mail. */
function readWelcomeCredentials(text) {
  const username = (text.match(/Username\s*:\s*(\S+)/i) || [])[1];
  const password = (text.match(/Password\s*:\s*(\S+)/i) || [])[1];
  return { username, password };
}

module.exports = { createInbox, readWelcomeCredentials };
