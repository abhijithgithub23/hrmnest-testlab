// ------------------------------------------------------------------
// The page watcher (moved from HRMNest Sanity). While a test uses a page it
// collects what went wrong: JavaScript errors, failed HRMNest calls (4xx/5xx),
// red error messages (toasts) and calls stopped by the write guard.
//
//   await watch.settle()               wait until HRMNest has stopped loading
//                                      (never wait for "networkidle": the app polls)
//   await watch.expectToast('Saved')   toasts vanish in seconds and reuse one element,
//                                      so every one is recorded as it appears
//   expect(await watch.problems()).toEqual([])   nothing went wrong on the page
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { env } = require('../config/environments');

const APP_HOST = new URL(env.baseUrl).host;

// Runs inside the browser: records every toast as it appears. Every toast shares one
// element id, so the library can reuse an element with new text: track the text per element.
function recordToasts() {
  const toasts = [];
  const lastText = new WeakMap();
  window.__hrmToasts = toasts;
  new MutationObserver(() => {
    document.querySelectorAll('[class*="notification-item--"]').forEach((el) => {
      const text = el.innerText.replace(/\s+/g, ' ').trim();
      if (!text || lastText.get(el) === text) return;
      lastText.set(el, text);
      toasts.push({ type: (el.className.match(/notification-item--(\w+)/) || [])[1] || 'unknown', text });
    });
  }).observe(document, { childList: true, subtree: true, characterData: true });
}

/** True for the app's own data calls (not pictures, scripts or other sites). */
function isApiCall(request) {
  const type = request.resourceType();
  return (type === 'xhr' || type === 'fetch') && new URL(request.url()).host === APP_HOST;
}

class PageWatch {
  constructor(page) {
    this.page = page;
    this.pageErrors = [];
    this.consoleErrors = [];
    this.apiFailures = [];        // { status, method, path }
    this.blockedWrites = [];      // filled by the write guard
    this.inflight = new Set();
    this.lastActivity = Date.now();

    page.on('pageerror', (error) => this.pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') this.consoleErrors.push(message.text().slice(0, 300));
    });
    page.on('request', (request) => {
      if (!isApiCall(request)) return;
      this.inflight.add(request);
      this.lastActivity = Date.now();
    });
    const finish = (request) => {
      if (this.inflight.delete(request)) this.lastActivity = Date.now();
    };
    page.on('requestfinished', finish);
    page.on('requestfailed', finish);
    page.on('response', (response) => {
      const request = response.request();
      if (isApiCall(request) && response.status() >= 400) {
        this.apiFailures.push({ status: response.status(), method: request.method(), path: new URL(request.url()).pathname });
      }
    });
  }

  /** Starts watching a page (call before the page opens anything). */
  static async attach(page) {
    await page.addInitScript(recordToasts);
    return new PageWatch(page);
  }

  /**
   * Waits until no HRMNest call has been in flight for `quietMs`.
   * The app polls continuously, so Playwright's "networkidle" never settles.
   */
  async settle(quietMs = 1_000, maxMs = 20_000) {
    const deadline = Date.now() + maxMs;
    while (Date.now() < deadline) {
      if (this.inflight.size === 0 && Date.now() - this.lastActivity >= quietMs) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  /** Every toast shown since the page last loaded: [{ type, text }]. */
  toasts() {
    return this.page.evaluate(() => window.__hrmToasts || []);
  }

  /** The red (error) toasts shown since the page last loaded. */
  async dangerToasts() {
    return (await this.toasts()).filter((toast) => toast.type === 'danger').map((toast) => toast.text);
  }

  /** Waits for a toast containing `expected`. Approve / Reject can take up to 20 seconds. */
  async expectToast(expected, timeout = 30_000) {
    await expect
      .poll(async () => (await this.toasts()).map((toast) => toast.text), { message: `Expected a message containing ${expected}`, timeout })
      .toContainEqual(typeof expected === 'string' ? expect.stringContaining(expected) : expect.stringMatching(expected));
  }

  /** JavaScript errors, failed HRMNest calls (other than 401/403), red error messages and blocked calls. */
  async problems() {
    return [
      ...this.pageErrors.map((message) => `JavaScript error: ${message}`),
      ...this.apiFailures
        .filter((failure) => failure.status !== 401 && failure.status !== 403)
        .map((failure) => `API ${failure.status}: ${failure.method} ${failure.path}`),
      ...(await this.dangerToasts()).map((text) => `Error message shown: ${text}`),
      ...this.blockedWrites.map((write) => `Blocked: ${write}`),
    ];
  }
}

module.exports = { PageWatch };
