// ------------------------------------------------------------------
// Facts about the tester's OWN organisation, read from HRMNest during the run (tester, 2-Dec-2026: "you can fill my
// details, but what about the others? We need a general solution"). Nothing here is typed in per tester: every value
// is read, read-only, as the run's Admin sees it. Used by the test-data step of written cases
// (utils/testDataResolver.js, "read" values) and by spec files (e.g. the Run-as employee's branch / weekend day).
// Every reader returns '' when the organisation does not have the thing (the caller decides what that means).
// ------------------------------------------------------------------
const { EmployeeListPage } = require('../pages/EmployeeListPage');
const { appReady } = require('./settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const plainName = (s) => clean(s).toLowerCase().replace(/^(dr|mr|mrs|ms|miss)\.?\s+/, '');
async function settle(page, ms = 2500) { await appReady(page, { idle: 30_000, extra: ms }); }   // was networkidle (30 s) + ms (speed plan, 2-Dec-2026)

/** An employee's card on Active Employee: { id, name, designation, department, branch } ('' fields when not found). */
async function employeeCard(page, name) {
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor(name); await settle(page, 1500);
  const want = plainName(name);
  const cards = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('div').filter({ hasText: /Branch/ }).evaluateAll((els) => els
    .filter((el) => el.querySelectorAll('div').length < 40)            // the card itself, not the whole grid
    .map((el) => el.innerText));
  for (const text of cards) {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const at = lines.findIndex((l) => plainName(l) === want);
    if (at < 0) continue;
    const after = (label) => {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`^${escaped}\\s*\\*?\\s*:?\\s*(.*)$`, 'i');
      const i = lines.findIndex((line) => pattern.test(line));
      if (i < 0) return '';
      return (lines[i].match(pattern)[1] || lines[i + 1] || '').trim();
    };
    return { id: lines[0] !== lines[at] ? lines[0] : '', name: lines[at], designation: lines[at + 1] || '', department: after('department'), branch: after('branch') };
  }
  return { id: '', name: '', designation: '', department: '', branch: '' };
}

/** A day that is a weekend for this employee: their Weekend Holidays → that policy's Type ("All-Sunday" → Sunday). */
async function weekendDayOf(page, name) {
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor(name); await settle(page, 1500);
  const card = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('div').filter({ hasText: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).filter({ hasText: /Branch/ }).last();
  const pencil = card.locator('svg.lucide-pencil, svg[class*="pen" i]').first();
  if (!(await pencil.count())) return '';
  await (await pencil.evaluateHandle((s) => s.closest('button, a, [class*="cursor"]') || s)).asElement().click();
  await settle(page, 3000);
  const combo = page.locator('label').filter({ hasText: /Weekend Holidays/i }).first().locator('xpath=following::*[@role="combobox"][1]');
  const policies = clean(await combo.innerText().catch(() => '')).split(/\s*[,×x]\s*|\s{2,}/).map(clean).filter((p) => p && !/^select/i.test(p));
  await page.goBack().catch(() => {});                                  // nothing was changed or saved
  if (!policies.length) return '';
  await page.goto('/app/organization/weekendpolicy', { waitUntil: 'domcontentloaded' }); await settle(page);
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  for (const p of policies) {
    const row = rows.find((r) => clean(r[0]).toLowerCase() === p.toLowerCase());
    const type = row ? clean(row[1]) : '';                              // e.g. "All-Sunday" (every week)
    const day = DAYS.find((d) => new RegExp(`^All[-\\s]+${d}$`, 'i').test(type));
    if (day) return day;
  }
  return '';
}

/** Rows (cell texts) of an Organization list after its own search. */
async function listRows(page, url, search) {
  await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page);
  if (search) { const box = page.getByPlaceholder(/Search/i).first(); if (await box.count()) { await box.fill(search); await box.press('Enter'); await settle(page, 2000); } }
  return page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
}

/** A General Info number: the field's value, else the default it shows as its placeholder. */
async function generalInfoNumber(page, label) {
  await page.goto('/app/organization/generalinfo', { waitUntil: 'domcontentloaded' }); await settle(page);
  const box = page.getByLabel(label, { exact: false }).first();
  const v = clean(await box.inputValue().catch(() => '')); if (v) return v;
  return clean(await box.getAttribute('placeholder').catch(() => ''));
}

/** The time-zone code HRMNest shows next to times for a branch (e.g. "CET", "IST"), from the branch data a page loads. */
async function zoneCodeOf(page, branchName) {
  const got = page.waitForResponse((r) => /\/(?:v4|api)\/organization\/[^/]+\/branch(\?|$)/.test(r.url()) && r.request().method() === 'GET', { timeout: 60_000 }).catch(() => null);
  await page.goto('/app/attendance/status', { waitUntil: 'domcontentloaded' });
  const res = await got; if (!res) return '';
  let body = null; try { body = await res.json(); } catch { return ''; }
  const list = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : [];
  const b = list.find((x) => clean(x.name).toLowerCase() === clean(branchName).toLowerCase());
  return b ? clean(b.time_zone_code) : '';
}

/** The facts the catalog's "read" values name (config/testDataCatalog.js read: '…'). data = the case's values so far. */
/**
 * The organisation's own Day-based leave type (2-Dec-2026: never a fixed name): the tester's Test Data "Leave type" (or
 * the one the spec files found this run), else the first enabled policy on Organization > Leave Policy whose "Total No
 * Of Leaves" is a plain number above 0. Returns { name, total }.
 */
async function orgLeaveTypeRow(page) {
  const { fromTestData, fromRun } = require('./tenantData');
  const want = fromTestData('Leave type') || fromRun('Leave type');
  const url = '/app/organization/leavepolicy';
  const rows = (await listRows(page, url, want || undefined)).filter((r) => r[0] && !/No data/i.test(r[0]) && !r.some((c) => /^(disabled|inactive)$/i.test(c)));
  const num = (r) => { const m = String(r[2] || '').trim().match(/^(\d+(\.\d+)?)$/); return m ? Number(m[1]) : 0; };
  const row = want ? rows.find((r) => clean(r[0]).toLowerCase() === clean(want).toLowerCase()) : rows.find((r) => num(r) > 0);
  return row ? { name: clean(row[0]), total: String(num(row) || (String(row[2] || '').match(/\d+(\.\d+)?/) || [''])[0]) } : { name: '', total: '' };
}
/** The last leave type of Organization > Leave Policy (last page): one beyond the first page of any list. */
async function lastLeaveTypeOf(page) {
  await listRows(page, '/app/organization/leavepolicy');
  for (let i = 0; i < 30; i++) {
    const next = page.getByRole('button', { name: /next/i }).last();
    if (!(await next.count()) || !(await next.isEnabled().catch(() => false))) break;
    await next.click(); await settle(page, 1500);
  }
  const names = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => (r.querySelector('td')?.innerText || '').trim()).filter((t) => t && !/No data/i.test(t)));
  return names.length ? clean(names[names.length - 1]) : '';
}

const READERS = {
  async adminEmployeeId(page, data) { return (await employeeCard(page, data["admin's employee name"])).id.replace(/^id\s*:?\s*/i, ''); },
  async adminBranch(page, data) { return (await employeeCard(page, data["admin's employee name"])).branch; },
  async runAsEmployeeId(page, data) { return (await employeeCard(page, data['run-as employee name'])).id.replace(/^id\s*:?\s*/i, ''); },
  async runAsEmployeeBranch(page, data) { return (await employeeCard(page, data['run-as employee name'])).branch; },
  async runAsEmployeeWeekendDay(page, data) { return weekendDayOf(page, data['run-as employee name']); },
  async orgLeaveType(page) { return (await orgLeaveTypeRow(page)).name; },
  async orgLeaveTypeEntitlement(page) { return (await orgLeaveTypeRow(page)).total; },
  async lastLeaveType(page) { return lastLeaveTypeOf(page); },
  async generalInfoEarlyMinutes(page) { return generalInfoNumber(page, 'Early check-in before shift start (minutes)'); },
  async generalInfoGraceMinutes(page) { return generalInfoNumber(page, 'Check-out grace after shift end (minutes)'); },
  async maxContractHours(page) { return generalInfoNumber(page, 'Maximum Contract Hours'); },
  async projectIdPrefix(page) { const r = (await listRows(page, '/app/timesheets/projects'))[0]; return r ? (String(r[0]).match(/^[A-Za-z]+/) || [''])[0] : ''; },
  async disabledQaEmployee(page) {
    const list = new EmployeeListPage(page); await list.open();
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Disabled', { exact: true }).first().click(); await settle(page, 2000);
    const names = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).split('\n').map(clean).filter((l) => /^QA\s/i.test(l));
    return names[0] || '';
  },
};

module.exports = { READERS, employeeCard, weekendDayOf, zoneCodeOf, listRows, generalInfoNumber };
