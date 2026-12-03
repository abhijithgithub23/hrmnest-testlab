// ------------------------------------------------------------------
// More employee browsers (speed plan, Phase 3, user's choice 2-Dec-2026).
//
// With one Run-as employee, every case on that employee's data waits for the one before it. Employee logins 2, 3 …
// let them run side by side (Runs › "Employee cases at the same time"), but only when those employees are set up like
// the Run-as employee: the same job type, branch, designation, department, joining and confirmation dates, supervisor,
// shift type and working hour — these decide which leave policies, holidays, weekends and shifts apply to them.
//
//   readProfile(page, name)        opens the employee's edit page (card pencil) and READS those fields; never saves
//   createClone(page, profile, …)  adds one QA employee with the same fields, its own temp-mail address (the welcome
//                                  mail arrives in a temp-mail window on the tester's screen; the test never opens it)
//
// The tester then saves each login (password from the welcome mail) in My HRMNest logins and signs in once as each
// to complete the profile with the same Gender and Marital Status as the Run-as employee (leave policies use them;
// they are on the Personal tab, which an Add Employee form does not have). Employees cannot be deleted in HRMNest.
// ------------------------------------------------------------------
const { AddEmployeePage } = require('../pages/AddEmployeePage');
const { EmployeeListPage } = require('../pages/EmployeeListPage');
const { openMenu } = require('./sanity');
const { pause } = require('./settle');
const { createInbox } = require('./tempMail');
const { inActiveList } = require('./employeeAdded');
const { startToastLog, toastsSince } = require('./toasts');

const LIST = '/app/employeeprofile/activeemployee';
const DROPDOWNS = ['Job Type', 'Title', 'Branch', 'Designation', 'Department', 'Supervisor', 'Shift Type', 'Working hour', 'Work Permit'];
const DATES = ['Date of Join', 'Confirmation Date'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const letters = () => [...Date.now().toString().slice(-6)].map((x) => 'abcdefghij'[Number(x)]).join('');
const pad = (n) => String(n).padStart(2, '0');

/** "15/01/2025", "2025-01-15", "Jan 15, 2025", "15 Jan 2025" → "2025-01-15" ('' when not a date). */
function isoOf(text) {
  const s = String(text || '').trim();
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = s.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/); if (m && MONTHS.includes(m[1].toLowerCase())) return `${m[3]}-${pad(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${pad(m[2])}`;
  m = s.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})/); if (m && MONTHS.includes(m[2].toLowerCase())) return `${m[3]}-${pad(MONTHS.indexOf(m[2].toLowerCase()) + 1)}-${pad(m[1])}`;
  return '';
}

async function openList(page) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await page.getByText('Active Employees').first().waitFor({ timeout: 120_000 });
  await pause(page, 2500);
}

/** The employee's own fields as the edit page shows them (read only: the page is left without saving). */
async function readProfile(page, name) {
  await openList(page);
  const list = new EmployeeListPage(page);
  await list.searchFor(name); await pause(page, 1500);
  // the profile: the card's pencil (3.7.19: the name opens nothing; EmployeeListPage.openProfile tries both)
  await list.openProfile(name).catch(async () => {
    const card = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().locator('xpath=ancestor::div[3]');
    await card.locator('[class*="pencil" i], [aria-label*="edit" i], button:has(svg)').last().click();
  });
  await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
  await page.getByPlaceholder('Enter First Name').waitFor({ timeout: 120_000 });
  await pause(page, 2500);
  const form = new AddEmployeePage(page);
  const profile = { name };
  for (const label of DROPDOWNS) {
    profile[label] = (await (await form.dropdown(label)).innerText().catch(() => '')).trim().replace(/^Select$/i, '');
  }
  for (const label of DATES) {
    const control = await form.controlUnder(label, 'button, input').catch(() => null);
    const text = control ? ((await control.inputValue().catch(() => '')) || (await control.innerText().catch(() => ''))) : '';
    profile[label] = isoOf(text);
  }
  await page.goto(LIST, { waitUntil: 'domcontentloaded' });     // leave without saving anything
  return profile;
}

/**
 * Adds QA employee number n, set up like `profile`. Returns { name, address, copied: [labels], notCopied: [labels] }.
 * A field that cannot be set to the same value is left as the form's first option and listed in notCopied.
 */
async function createClone(page, profile, n, { say = () => {} } = {}) {
  const mailContext = await page.context().browser().newContext();
  let address;
  try { address = (await createInbox(mailContext)).address; } finally { await mailContext.close().catch(() => {}); }
  const first = `QAEmp${n}`; const last = `Auto ${letters()}`;
  const name = `${first} ${last}`;
  const copied = []; const notCopied = [];
  const form = new AddEmployeePage(page); await form.open();
  const same = async (label, fallbackFirst = true) => {
    const value = profile[label];
    if (value) {
      const ok = await form.choose(label, value).then(() => true, () => false);
      if (ok) { copied.push(label); return; }
    }
    notCopied.push(label);
    if (fallbackFirst) await form.chooseFirst(label).catch(() => {});
  };
  await same('Job Type');
  await form.acceptAutoGeneratedId().catch(() => {});
  await same('Title');
  await form.firstName.fill(first); await form.lastName.fill(last); await form.workEmail.fill(address);
  await same('Branch'); await same('Designation'); await same('Department');
  for (const label of DATES) {
    if (profile[label] && await form.pickExactDate(label, profile[label]).then(() => true, () => false)) copied.push(label);
    else {
      notCopied.push(label);
      if (label === 'Date of Join') await form.pickDate(label, { day: new Date().getDate() }).catch(() => {});
      else await form.pickDate(label, { monthsAhead: 3, day: 15 }).catch(() => {});
    }
  }
  if (profile.Supervisor && !/not applicable/i.test(profile.Supervisor)) await same('Supervisor', false);
  else { await form.tickSupervisorNotApplicable().catch(() => {}); copied.push('Supervisor'); }
  await same('Work Permit', false);
  await same('Shift Type', false);
  await same('Working hour', false);
  const mark = await startToastLog(page);
  await form.save();
  const msg = (await toastsSince(page, mark, 60_000, /Success|error|exists|limit/i)).join(' / ');
  // the proof is the Active Employees list: a missed message must not count as "not added"
  if (!/Success/i.test(msg) && (/exists|limit|error/i.test(msg) || !(await inActiveList(page, name)))) {
    throw new Error(`QA employee "${name}" was not added: "${msg || 'no message'}" and not on the Active Employees list`);
  }
  say('Created QA employee', `${name} (${address}) — like ${profile.name}; copied ${copied.join(', ') || 'nothing'}${notCopied.length ? `; NOT copied (form's first option or empty): ${notCopied.join(', ')}` : ''}`);
  return { name, address, copied, notCopied };
}

module.exports = { readProfile, createClone, isoOf };
