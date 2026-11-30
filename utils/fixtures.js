// ------------------------------------------------------------------
// Shared test setup for every spec: import { test, expect } from here
// instead of '@playwright/test'.
//
// App-file cache: HRMNest's script and style files (/app/assets/…) are large
// (~10 MB) and have a version code in their name, so a file never changes.
// The first test downloads each file once and keeps it in .cache/assets;
// every later test and run loads it from disk. This only speeds up loading —
// every action and check still goes to the real HRMNest server.
// ------------------------------------------------------------------
const base = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.resolve(__dirname, '../.cache/assets');
fs.mkdirSync(CACHE_DIR, { recursive: true });

const { releaseLogins } = require('./loginPool');

const test = base.test.extend({
  // With several browsers: hand back the HRMNest logins this browser borrowed, after every test
  // (one HRMNest login may be in only one browser at a time — utils/loginPool.js)
  _loginPool: [async ({}, use) => { await use(); releaseLogins(); }, { auto: true }],
  page: async ({ page }, use) => {
    await page.route(/\/app\/assets\/[^?]+\.(js|css|woff2?|png|svg|jpg)(\?.*)?$/, async (route) => {
      const url = new URL(route.request().url());
      const file = path.join(CACHE_DIR, url.host + '_' + path.basename(url.pathname));
      if (fs.existsSync(file)) {
        const type = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' }[path.extname(file)] || 'application/octet-stream';
        return route.fulfill({ status: 200, body: fs.readFileSync(file), headers: { 'content-type': type } });
      }
      try {
        const response = await route.fetch({ timeout: 600_000 });
        if (response.ok()) fs.writeFileSync(file, await response.body());
        return route.fulfill({ response });
      } catch { return route.continue(); }
    });
    await use(page);
  },
});

module.exports = { test, expect: base.expect };
