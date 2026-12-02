// ------------------------------------------------------------------
// Was the employee really added? (tester, 2-Dec-2026: "check the add employee functionality using the HRMNest success
// message OR whether it is really added in the Active employee list — you failed the test cases after adding the
// employee"). A run on 1-Dec failed SMK-EMP-01 although HRMNest had shown "Employee Added Successfully": the
// script's check of the message broke, not the app.
// So the proof is the Active Employees list: the employee is searched there in a separate tab of the same sign-in
// (the test's own page stays where it is). The success message is recorded too:
//   in the list  + message  → added
//   in the list, no message → added (note: the message was not caught)
//   not in the list         → fails, as an application defect when HRMNest said "Added Successfully"
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { failureType } = require('./testCase');
const { waitOrGiveUp } = require('./settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const SUCCESS = /Employee Added Successfully/i;

/** Is an employee with this name (or e-mail) on the Active Employees list? Polls for a while (US13 can be slow). */
async function inActiveList(page, who, timeoutMs = 90_000) {
  const { EmployeeListPage } = require('../pages/EmployeeListPage');
  const tab = await page.context().newPage();
  try {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      await tab.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' }).catch(() => {});
      await waitOrGiveUp(tab.getByText('Active Employees').first(), 60_000);
      await new EmployeeListPage(tab).searchFor(who).catch(() => {});
      await tab.waitForTimeout(2500);
      if (await tab.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(who, { exact: false }).first().isVisible().catch(() => false)) return true;
      await tab.waitForTimeout(5000);
    }
    return false;
  } finally { await tab.close().catch(() => {}); }
}

/**
 * Checks that an employee was added. `message` = the messages caught after Add; `name` (or `email`) = how the
 * employee is found on the Active list. Without a name, only the message can be checked.
 * Returns { byMessage, inList }.
 */
async function expectEmployeeAdded(page, { message = '', name = '', email = '' } = {}) {
  let byMessage = SUCCESS.test(String(message || ''));
  if (!byMessage) byMessage = await page.getByText(SUCCESS).first().isVisible({ timeout: 20_000 }).catch(() => false);
  const who = String(name || email || '').trim();
  if (!who) {
    expect(String(message || (byMessage ? 'Employee Added Successfully' : '')), 'the "Employee Added Successfully" message').toMatch(SUCCESS);
    return { byMessage, inList: null };
  }
  const inList = await inActiveList(page, who);
  const info = (t) => { try { require('@playwright/test').test.info().annotations.push({ type: 'Note', description: t }); } catch { /* outside a test */ } };
  if (inList && !byMessage) info(`"${who}" is on the Active Employees list, so it was added — the success message was not caught (message seen: "${message || 'none'}").`);
  if (!inList) {
    failureType(byMessage ? 'Application defect (to confirm)' : 'Application defect (to confirm)',
      byMessage ? `HRMNest said "Employee Added Successfully" but "${who}" is not on the Active Employees list` : `"${who}" was not added: not on the Active Employees list (message: "${message || 'none'}")`);
  }
  expect(inList, `"${who}" on the Active Employees list after Add`).toBe(true);
  return { byMessage, inList };
}

module.exports = { expectEmployeeAdded, inActiveList };
