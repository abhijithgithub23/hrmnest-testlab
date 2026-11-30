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
    const seen = new WeakSet();
    const grab = () => document.querySelectorAll('.rnc__notification-item, li[data-sonner-toast], [role="alert"], [role="status"], [class*="toast" i]').forEach((el) => {
      const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
      if (!text || seen.has(el)) return;
      seen.add(el);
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

module.exports = { startToastLog, toastsSince };

