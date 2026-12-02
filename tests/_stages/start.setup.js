// ------------------------------------------------------------------
// The start of a run with several browsers (speed plan, Phase 2, 2-Dec-2026). Nothing is tested here: the lanes
// (playwright.config.js projects) wait for this, and its "teardown" is the "alone" lane, so the tests that change
// what everyone sees (config/lanes.js) run at the very end, with no other test running. Never a test case.
// ------------------------------------------------------------------
const { test } = require('@playwright/test');

test('run start (lanes)', async () => {});
