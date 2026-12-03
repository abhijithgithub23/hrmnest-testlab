// ------------------------------------------------------------------
// Toast logger. HRMNest toasts (sonner) disappear after a few seconds, so a
// check that looks "later" can miss them. startToastLog() installs a small
// observer in the page that remembers every toast text shown; toastsSince()
// returns the texts that appeared after a given mark.
// ------------------------------------------------------------------
async function startToastLog(page) {
  await page.evaluate(() => {
    if (window.__qaToasts) return;
    window.__qaToasts = [];
    // element → its last text: a toast that is still on screen and gets a NEW text is a new message
    // (US13 1-Dec-2026: a second attendance-policy error replaced the first one's text in the same toast)
    const seen = new WeakMap();
    const grab = () => document.querySelectorAll('.rnc__notification-item, li[data-sonner-toast], [role="alert"], [role="status"], [class*="toast" i]').forEach((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      if (!text || seen.get(el) === text) return;
      seen.set(el, text);
      window.__qaToasts.push({ at: Date.now(), text });
    });
    new MutationObserver(grab).observe(document.body, { childList: true, subtree: true, characterData: true });
    grab();
  });
  return Date.now();
}

/** Texts of toasts that appeared since `mark` (from startToastLog / Date.now()). Waits up to `waitMs` for at least one. */
async function toastsSince(page, mark, waitMs = 10_000, pattern = null) {
  const end = Date.now() + waitMs;
  let list = [];
  do {
    list = await page.evaluate((m) => (window.__qaToasts || []).filter((t) => t.at >= m).map((t) => t.text), mark).catch(() => []);
    if (list.length && (!pattern || list.some((t) => pattern.test(t)))) break;
    await page.waitForTimeout(300);
  } while (Date.now() < end);
  return [...new Set(list)];
}

/**
 * Checks that a message matching `expectedRe` appeared since `mark` (startToastLog before the action).
 * Replaces "expect(page.getByText(/message/)).toBeVisible()", which (3-Dec-2026, SMK-LGN-03) missed toasts that
 * had already gone and reported a wrong or missing message as "locator not found" → "Automation script failure".
 * Here the result says what the app showed:
 *   - the expected message, also when it is the inline text of a form (`inline: true` looks at the page too) → returns it;
 *   - another message → fails as "Application defect (to confirm)" naming the message shown;
 *   - no message at all within waitMs → fails as "Application defect (to confirm): no message".
 * `what` names the message in the result, e.g. 'the refusal message "Login Failed"'.
 */
async function expectMessage(page, mark, expectedRe, { waitMs = 20_000, what = `a message matching ${expectedRe}`, inline = false } = {}) {
  const { expect } = require('@playwright/test');
  const { failureType } = require('./testCase');
  const end = Date.now() + waitMs;
  let shown = [];
  do {
    shown = await toastsSince(page, mark, 500);
    const hit = shown.find((t) => expectedRe.test(t));
    if (hit) return hit;
    if (inline) {
      const onPage = page.getByText(expectedRe).first();
      if (await onPage.isVisible().catch(() => false)) return (await onPage.innerText().catch(() => '')).trim();
    }
    await page.waitForTimeout(300);
  } while (Date.now() < end);
  const seen = shown.join(' / ');
  failureType('Application defect (to confirm)', seen
    ? `expected ${what}; HRMNest showed "${seen}" instead`
    : `expected ${what}; HRMNest showed no message within ${Math.round(waitMs / 1000)} s`);
  expect(seen, `Message: expected ${what}`).toMatch(expectedRe);
  return seen;
}

module.exports = { startToastLog, toastsSince, expectMessage };

