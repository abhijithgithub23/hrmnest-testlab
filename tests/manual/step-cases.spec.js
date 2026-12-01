// ------------------------------------------------------------------
// STEP RUNNER — runs test cases written in Test Lab from their own steps (tester's decision, 30-Nov-2026).
// Test Lab writes the cases of a run to a file (STEP_CASES_FILE) and starts Playwright as for any run;
// each case becomes one test here. The step language is in utils/caseSteps.js. Each step is a
// test.step with the tester's own words, so a failure shows exactly which step failed (and the
// screenshot and video are kept, as for every automated case).
// Without STEP_CASES_FILE (a run started in VS Code) this file has no tests.
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect } = require('../../utils/fixtures');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { accounts, hasAccount } = require('../../config/environments');
const { pickDate } = require('../../utils/datePicker');
const { readiness, fillPlaceholders, dateValue } = require('../../utils/caseSteps');
const { expected, actual, build, failureType } = require('../../utils/testCase');

const file = process.env.STEP_CASES_FILE;
const cases = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];

const exactText = (t) => new RegExp(`^\\s*${String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');

/** The first of several ways to find something that is actually on the page. */
async function firstThere(candidates, what) {
  for (const loc of candidates) {
    if (await loc.count().catch(() => 0)) {
      const visible = loc.filter({ visible: true }).first();
      if (await visible.count().catch(() => 0)) return visible;
    }
  }
  failureType('Automation script failure (to confirm)', `${what} was not found on the page — the step may need the exact text shown on screen, or the page changed`);
  throw new Error(`${what} was not found on the page`);
}

/** A field by the name the tester sees: its label, placeholder, accessible name, or the input that follows that text. */
function fieldCandidates(page, name) {
  const n = String(name);
  return [
    page.getByLabel(n, { exact: true }),
    page.getByPlaceholder(n, { exact: true }),
    page.getByRole('combobox', { name: n, exact: true }),
    page.getByRole('textbox', { name: n, exact: true }),
    page.getByLabel(n),
    page.getByPlaceholder(n),
    // the field right after the visible text, e.g. "Start Date" above a "Pick a Date" button
    page.locator(`xpath=//*[normalize-space(text())=${JSON.stringify(n)}]/following::*[self::input or self::textarea or self::select or @role="combobox" or self::button][1]`),
  ];
}

async function signIn(page, role) {
  if (!hasAccount(role.toUpperCase())) {
    failureType('Test-data issue', `no ${role} login is saved for this server (My HRMNest logins)`);
    throw new Error(`No ${role} login for this server`);
  }
  // a second "Sign in as …" in the same case (e.g. Employee applies, Admin checks): drop the first session,
  // or the login page would go straight to the signed-in Dashboard (as utils/sanity.js signIn does)
  if (page.url().startsWith('http') && await page.evaluate(() => !!localStorage.getItem('api-key')).catch(() => false)) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(accounts[role].username, accounts[role].password);
  const dash = new DashboardPage(page);
  await dash.waitUntilLoaded();
  const b = await dash.readBuildNumber().catch(() => '');
  if (b) build(b);
}

/** Runs one parsed step. */
async function runStep(page, s, random) {
  const v = (x) => fillPlaceholders(x, new Date(), random);   // one {random} per case, so a name typed twice matches
  switch (s.action) {
    case 'signIn': return signIn(page, s.role);
    case 'open': return page.goto(s.url, { waitUntil: 'domcontentloaded' });
    case 'openMenu':
      for (const item of s.menu) {
        const el = await firstThere([page.getByRole('link', { name: exactText(item) }), page.getByRole('button', { name: exactText(item) }), page.getByText(exactText(item))], `The menu item "${item}"`);
        await el.click();
      }
      return page.waitForLoadState('domcontentloaded');
    case 'click': {
      const t = v(s.text);
      const byRole = s.role && s.role !== 'text' ? [page.getByRole(s.role, { name: exactText(t) }), page.getByRole(s.role, { name: t })] : [];
      const el = await firstThere([...byRole, page.getByRole('button', { name: exactText(t) }), page.getByRole('link', { name: exactText(t) }),
        page.locator('[cmdk-item], [role="option"], [role="tab"], [role="menuitem"]').filter({ hasText: exactText(t) }), page.getByText(exactText(t)), page.getByText(t)],
      `"${t}"${s.role && s.role !== 'text' ? ` (${s.role})` : ''}`);
      return el.click();
    }
    case 'enter': {
      const el = await firstThere(fieldCandidates(page, s.field), `The "${s.field}" field`);
      await el.fill('');
      return el.fill(v(s.value));
    }
    case 'choose': {
      const el = await firstThere(fieldCandidates(page, s.field), `The "${s.field}" field`);
      const value = v(s.value);
      if (await el.evaluate((e) => e.tagName === 'SELECT').catch(() => false)) return el.selectOption({ label: value });
      await el.click();
      const option = await firstThere([page.locator('[cmdk-item], [role="option"], li[role="menuitem"]').filter({ hasText: exactText(value) }), page.getByText(exactText(value))], `The option "${value}" in "${s.field}"`);
      return option.click();
    }
    case 'pickDate': {
      const date = dateValue(s.value);
      if (!date) throw new Error(`"${s.value}" is not a date (use {workday+7} or dd/mm/yyyy)`);
      const opener = await firstThere(fieldCandidates(page, s.field), `The "${s.field}" field`);
      return pickDate(page, opener, date);
    }
    case 'checkText': {
      const loc = page.getByText(v(s.text)).first();
      return s.visible ? expect(loc).toBeVisible({ timeout: 20_000 }) : expect(loc).toBeHidden({ timeout: 20_000 });
    }
    case 'checkValue': {
      const el = await firstThere(fieldCandidates(page, s.field), `The "${s.field}" field`);
      return expect(el).toHaveValue(new RegExp(String(v(s.value)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    case 'checkUrl': return expect(page).toHaveURL(new RegExp(String(v(s.text)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    case 'wait': return page.waitForTimeout(s.seconds * 1000);
    case 'press': return page.keyboard.press(s.key);
    default: throw new Error(`Unknown step: ${s.line}`);
  }
}

test.describe('Test cases written in Test Lab (step runner)', () => {
  for (const c of cases) {
    // the tags tell the report which testing type the result belongs to; the case ID comes from the "Case ID" note
    test(`${c.id} ${c.scenario} @${c.phase} @steps`, async ({ page }) => {
      test.info().annotations.push({ type: 'Case ID', description: c.id });
      expected(c.expected || '');
      const r = readiness(c);
      if (!r.ready) {
        failureType('Test-data issue', `the case's steps cannot run automatically: ${r.problems.map((p) => (p.step ? `step ${p.step}: ` : '') + p.message).join(' ')}`);
        throw new Error('The steps need details before they can run automatically (see the case in Test Lab).');
      }
      const random = String(Math.floor(1000 + Math.random() * 9000));
      for (const s of r.steps) {
        await test.step(s.line, async () => {
          try { await runStep(page, s, random); } catch (err) {
            // a check that did not pass = what the tester expected did not happen
            if (/^check/.test(s.action) && !test.info().annotations.some((a) => a.type === 'Failure type')) {
              failureType('Application defect (to confirm)', `the check "${s.line}" did not pass`);
            }
            throw err;
          }
        });
      }
      actual(`All ${r.steps.length} steps done; every check passed.`);
    });
  }
});
