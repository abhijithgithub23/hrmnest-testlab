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
const { pickZone, offsetOf, restoreGoesBack } = require('../../utils/branchTime');
const { logCleanup } = require('../../utils/timeTravel');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { startToastLog, toastsSince } = require('../../utils/toasts');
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

// ---------- clock cases without waiting for IST (tester, 1-Dec-2026) ----------
// Attendance follows the time zone of the employee's BRANCH. "Set the "QA IST" branch time to "08:30"" gives the
// branch the time zone where it is about 08:30 now; "Move the Employee to the "QA IST" branch" puts the Run-as
// Employee there. Both are undone at the end of the case (see restoreChanges), and every change is also written
// to the clean-up list (Obsidian/Automation/Runs/Cleanup_Pending.md) with the annotation "Clean-up".
const say = (type, description) => test.info().annotations.push({ type, description });

/** Opens a branch's edit form (Organization › Branch) and returns its dialog and Time Zone list. */
async function openBranchForm(page, branch) {
  await page.goto('/app/organization/branches', { waitUntil: 'domcontentloaded' });
  const row = page.locator('tbody tr').filter({ hasText: branch }).first();
  await expect(row, `The branch "${branch}"`).toBeVisible({ timeout: 120_000 });
  await row.click();
  const dlg = page.locator('[role=dialog]').last();
  const tz = dlg.locator('label').filter({ hasText: /Time Zone/i }).first().locator('xpath=following::*[@role="combobox"][1]');
  await expect(tz, 'The branch form\'s "Time Zone" list').toBeVisible({ timeout: 60_000 });
  return { dlg, tz };
}

/** Picks a Time Zone option and saves the branch. Returns the message shown. */
async function saveBranchZone(page, dlg, tz, option) {
  await tz.click();
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: option }).first().click();
  const mark = await startToastLog(page);
  await dlg.getByRole('button', { name: /^(Update|Save)$/i }).first().click();
  return (await toastsSince(page, mark, 60_000, /Success|error|fail/i)).join(' / ');
}

async function setBranchTime(page, s, changes) {
  await signIn(page, 'admin');
  const { dlg, tz } = await openBranchForm(page, s.branch);
  const original = (await tz.innerText()).trim();
  await tz.click();
  const options = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  await page.keyboard.press('Escape');
  const pick = pickZone(options, s.time, { fromOffset: offsetOf(original) });
  if (!pick) {
    failureType('Test-data issue', `no time zone has the time ${s.time} within 20 minutes right now — run the case again later`);
    throw new Error(`No time zone is at ${s.time} now (±20 min)`);
  }
  if (pick.dayShift < 0) {
    // going back into yesterday re-opens a closed day for everyone in the branch (tester's method, 23-Nov)
    failureType('Test-data issue', `${s.time} at "${s.branch}" is only reachable now by moving the branch back into yesterday (re-opens a closed day) — run the case again later the same day`);
    throw new Error(`${s.time} is not reachable now without moving "${s.branch}" back a day`);
  }
  const msg = await saveBranchZone(page, dlg, tz, pick.option);
  changes.push({ kind: 'zone', branch: s.branch, original, chosen: pick.option, offset: pick.offset });
  say('Branch time', `"${s.branch}": time zone ${original} → ${pick.option}; its local time was ${pick.local} (asked ${s.time})${pick.dayShift ? `, its date moved ${pick.dayShift > 0 ? 'forward' : 'back'} ${Math.abs(pick.dayShift)} day` : ''}. Message: "${msg || 'none'}".`);
  logCleanup(`Branch "${s.branch}" time zone set from "${original}" to "${pick.option}" for a clock case (local ${pick.local}). Restored at the end of the case when safe.`);
}

/** The Run-as Employee's name (Test Lab passes who the run signs in as, without passwords). */
function runAsEmployeeName() {
  let logins = []; try { logins = JSON.parse(process.env.TESTLAB_LOGINS || '[]'); } catch { /* none */ }
  return (logins.find((l) => /^Employee$/i.test(l.role))?.name || process.env[`${String(process.env.ENV || '').toUpperCase()}_EMPLOYEE_NAME`] || '').trim();
}

/** Opens the employee's Edit page (Active Employees › the card's pencil) and returns the form. */
async function openEmployeeEdit(page, name) {
  await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await new EmployeeListPage(page).searchFor(name);
  await page.waitForTimeout(1500);
  const card = page.locator('main').getByText(name, { exact: true }).first().locator('xpath=ancestor::div[3]');
  await card.locator('[class*="pencil" i], [aria-label*="edit" i], button:has(svg)').last().click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 });
  await expect(page.getByPlaceholder('Enter First Name')).toBeVisible({ timeout: 120_000 });
  await page.waitForTimeout(2500);
  return new AddEmployeePage(page);
}

async function saveEmployeeBranch(page, form, branch) {
  await form.choose('Branch', branch);
  const mark = await startToastLog(page);
  await page.getByRole('button', { name: /^Update$/ }).last().click();
  return (await toastsSince(page, mark, 60_000, /Success|Successfully|Error|required/i)).join(' / ');
}

async function moveEmployee(page, s, changes) {
  const name = runAsEmployeeName();
  if (!name) {
    failureType('Test-data issue', 'the Run-as Employee\'s name is not known — check the login in My HRMNest logins (Check again)');
    throw new Error('The Run-as Employee has no name');
  }
  await signIn(page, 'admin');
  const form = await openEmployeeEdit(page, name);
  const original = (await (await form.dropdown('Branch')).innerText()).trim();
  if (original === s.branch) { say('Employee branch', `${name} is already in "${s.branch}".`); return; }
  const msg = await saveEmployeeBranch(page, form, s.branch);
  if (!/Success/i.test(msg)) {
    failureType('Test-data issue', `moving ${name} to "${s.branch}" was not saved: "${msg || 'no message'}"`);
    throw new Error(`Moving ${name} to "${s.branch}" was not saved`);
  }
  changes.push({ kind: 'employee', name, original, branch: s.branch });
  say('Employee branch', `${name}: branch "${original}" → "${s.branch}". Message: "${msg}".`);
  logCleanup(`Employee ${name} moved from branch "${original}" to "${s.branch}" for a clock case. Put back at the end of the case.`);
}

/** Undoes the case's branch changes, newest first. A zone that would jump back into a closed day stays, listed for the tester. */
async function restoreChanges(page, changes) {
  if (!changes.length) return;
  await signIn(page, 'admin').catch(() => {});
  for (const c of [...changes].reverse()) {
    try {
      if (c.kind === 'employee') {
        const msg = await saveEmployeeBranch(page, await openEmployeeEdit(page, c.name), c.original);
        say('Restored', `${c.name} back to branch "${c.original}" ("${msg || 'no message'}").`);
        logCleanup(`Employee ${c.name} put back in branch "${c.original}" ("${msg || 'no message'}").`);
      } else if (restoreGoesBack(offsetOf(c.original), c.offset)) {
        say('Not restored', `"${c.branch}" stays at ${c.chosen}: going back to ${c.original} now would re-open a closed day. See the clean-up list.`);
        logCleanup(`NOT restored: branch "${c.branch}" is still at "${c.chosen}". Put it back to "${c.original}" once that zone has reached the same date.`);
      } else {
        const { dlg, tz } = await openBranchForm(page, c.branch);
        const msg = await saveBranchZone(page, dlg, tz, c.original);
        say('Restored', `"${c.branch}" back to ${c.original} ("${msg || 'no message'}").`);
        logCleanup(`Branch "${c.branch}" time zone put back to "${c.original}".`);
      }
    } catch (err) {
      say('Not restored', `${c.kind === 'employee' ? `${c.name}'s branch` : `"${c.branch}" time zone`}: ${err.message.split('\n')[0]}`);
      logCleanup(`COULD NOT put back automatically: ${c.kind === 'employee' ? `employee ${c.name} → branch "${c.original}"` : `branch "${c.branch}" → time zone "${c.original}"`}. Please do it by hand.`);
    }
  }
}

/** The table row (or list item / card) that shows this text. */
async function rowOrCard(page, text) {
  const rows = page.locator('tr, [role="row"], li').filter({ hasText: text });
  if (await rows.filter({ visible: true }).count().catch(() => 0)) return rows.filter({ visible: true }).first();
  const label = await firstThere([page.getByText(exactText(text)), page.getByText(text)], `A row or card with "${text}"`);
  return label.locator('xpath=ancestor::div[3]');
}

/** Runs one parsed step. */
async function runStep(page, s, random, changes = []) {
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
      // a confirmation on top often repeats the action's text ("Approve" → "Approve"): look in the topmost open
      // window first, then the page (as the working scripts do with .last())
      const scopes = [];
      const top = page.locator('[role="alertdialog"], [role="dialog"]').filter({ visible: true }).last();
      if (await top.count().catch(() => 0)) scopes.push(top);
      scopes.push(page);
      const candidates = scopes.flatMap((sc) => [
        ...(s.role && s.role !== 'text' ? [sc.getByRole(s.role, { name: exactText(t) }), sc.getByRole(s.role, { name: t })] : []),
        sc.getByRole('button', { name: exactText(t) }), sc.getByRole('link', { name: exactText(t) }),
        sc.locator('[cmdk-item], [role="option"], [role="tab"], [role="menuitem"]').filter({ hasText: exactText(t) }), sc.getByText(exactText(t)),
        ...(sc === page ? [page.getByText(t)] : [])]);
      const el = await firstThere(candidates, `"${t}"${s.role && s.role !== 'text' ? ` (${s.role})` : ''}`);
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
    case 'clickIcon': {
      // an icon with no text: the lucide icon class (e.g. lucide-pencil), else its tooltip / accessible name
      const scope = s.within ? await rowOrCard(page, v(s.within)) : page;
      const icon = String(s.icon).toLowerCase().replace(/\s+/g, '-');
      const el = await firstThere([scope.locator(`svg[class*="lucide-${icon}" i]`), scope.locator(`[aria-label*="${s.icon}" i], [title*="${s.icon}" i]`),
        scope.getByRole('button', { name: exactText(s.icon) }), scope.locator(`[class*="${icon}" i]`)], `The "${s.icon}" icon${s.within ? ` in the row with "${s.within}"` : ''}`);
      return el.click();
    }
    case 'checkEnabled': {
      const t = v(s.text);
      const el = await firstThere([...(s.kind && s.kind !== 'field' ? [page.getByRole(s.kind, { name: exactText(t) })] : []), page.getByRole('button', { name: exactText(t) }),
        ...fieldCandidates(page, t), page.getByRole('button', { name: t })], `"${t}"`);
      return s.enabled ? expect(el).toBeEnabled({ timeout: 20_000 }) : expect(el).toBeDisabled({ timeout: 20_000 });
    }
    case 'checkRow': {
      const row = await rowOrCard(page, v(s.row));
      return s.present ? expect(row).toContainText(v(s.text), { timeout: 20_000 }) : expect(row).not.toContainText(v(s.text), { timeout: 20_000 });
    }
    case 'branchTime': return setBranchTime(page, s, changes);
    case 'moveEmployee': return moveEmployee(page, s, changes);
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
      const changes = [];          // branch time zones and employee moves made by this case — undone at the end
      // a clock case signs in several times and saves twice more to put things back: more time than the usual 5 min
      // and long waits ("Wait 10 minutes") are added on top
      const waited = r.steps.filter((s) => s.action === 'wait').reduce((t, s) => t + s.seconds * 1000, 0);
      const clock = r.steps.some((s) => ['branchTime', 'moveEmployee'].includes(s.action));
      if (clock || waited > 60_000) test.setTimeout((clock ? 15 : 5) * 60_000 + waited);
      // "Finally:" — the steps after it put back what the case changed; they ALWAYS run (1-Dec-2026)
      const cut = r.steps.findIndex((s) => s.action === 'finally');
      const main = cut < 0 ? r.steps : r.steps.slice(0, cut);
      const putBack = cut < 0 ? [] : r.steps.slice(cut + 1);
      let mainError = null;
      try {
        for (const s of main) {
          await test.step(s.line, async () => {
            try { await runStep(page, s, random, changes); } catch (err) {
              // a check that did not pass = what the tester expected did not happen
              if (/^check/.test(s.action) && !test.info().annotations.some((a) => a.type === 'Failure type')) {
                failureType('Application defect (to confirm)', `the check "${s.line}" did not pass`);
              }
              throw err;
            }
          });
        }
      } catch (err) { mainError = err; } finally {
        // every put-back step is tried, even when one of them fails; a failed one goes on the clean-up list
        let putBackError = null;
        for (const s of putBack) {
          await test.step(`Finally: ${s.line}`, async () => {
            try { await runStep(page, s, random, changes); } catch (err) {
              putBackError = putBackError || err;
              say('Not put back', `${s.line}: ${String(err.message).split('\n')[0]}`);
              logCleanup(`${c.id}: the put-back step "${s.line}" failed — please check and do it by hand.`);
            }
          });
        }
        if (changes.length) await test.step('Put back the branch time zones and the employee\'s branch', () => restoreChanges(page, changes));
        if (mainError) throw mainError;
        if (putBackError) {
          failureType('Test-data issue', 'the case passed, but putting back what it changed did not fully work — see the clean-up list');
          throw putBackError;
        }
      }
      actual(`All ${main.length} steps done; every check passed${putBack.length ? `; ${putBack.length} put-back step(s) done` : ''}.`);
    });
  }
});
