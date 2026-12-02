// ------------------------------------------------------------------
// Set-up run, not a test case (speed plan, Phase 3, user's choice 2-Dec-2026): "Prepare employee browsers" on the Runs
// page. Adds PREPARE_EMPLOYEES QA employees set up like the Run-as employee (utils/employeeClones.js), so employee
// cases can run on several browsers at once (one per employee login).
//
// Runs only when Test Lab starts it (PREPARE_EMPLOYEES set, after the tester confirmed that permanent QA employees may
// be created); its title has no case ID, so a case run never picks it up. Never on Production.
// ------------------------------------------------------------------
const { test, expected, actual, signIn } = require('../../utils/sanity');
const { readProfile, createClone } = require('../../utils/employeeClones');
const { needEmployee, env, orgName } = require('../../config/environments');
const { logCleanup } = require('../../utils/timeTravel');

const COUNT = Math.max(0, Math.min(5, Number(process.env.PREPARE_EMPLOYEES) || 0));

test('Prepare employee browsers: QA employees set up like the Run-as employee', async ({ page }) => {
  test.skip(!COUNT || process.env.TESTLAB_ALLOW_EMPLOYEES !== '1', 'Set-up run: only when started from Runs › "Prepare employee browsers" (PREPARE_EMPLOYEES).');
  test.skip(env.isProduction, 'Never on Production.');
  test.setTimeout((10 + COUNT * 6) * 60_000);
  const runAs = needEmployee('NAME', 'the employees are made like the Run-as employee');
  expected(`${COUNT} new QA employee(s) in ${orgName()}, each with the same job type, title, branch, designation, department, joining and confirmation dates, supervisor, work permit, shift type and working hour as ${runAs}, and its own temp-mail address for the welcome mail.`);
  await signIn(page, 'admin');
  const profile = await readProfile(page, runAs);
  test.info().annotations.push({ type: 'Run-as employee', description: Object.entries(profile).map(([k, v]) => `${k}: ${v || '—'}`).join(' · ') });
  const say = (type, description) => test.info().annotations.push({ type, description });
  const made = [];
  for (let n = 1; n <= COUNT; n++) {
    const c = await createClone(page, profile, n, { say });
    made.push(c);
    test.info().annotations.push({ type: 'Created data', description: `QA employee ${c.name} (${c.address}), like ${runAs}` });
    logCleanup(`QA employee created for the employee browsers (permanent): ${c.name}, ${c.address} — save its login from the welcome mail in My HRMNest logins, sign in once and complete the profile with the same Gender and Marital Status as ${runAs}.`);
  }
  actual(made.map((c) => `${c.name} <${c.address}>${c.notCopied.length ? ` (not copied: ${c.notCopied.join(', ')})` : ''}`).join(' · '));
});
