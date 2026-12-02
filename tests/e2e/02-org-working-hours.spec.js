// ------------------------------------------------------------------
// E2E — Organization › Working hours (E2E-ORG-069…077), approved 29-Nov-2026
// (E2E_Test_Cases_v0.1.md, part "Organization (part 1)"). Added, not yet run.
// Manual: B01_Organization_Setup.md, ORG-P-07 (list, M1 Add, M2 Edit, M3 Delete).
//
// Writes only in the QA Auto organisation ('qaAdmin'), "QA Auto WH … <stamp>". The expected-hours
// case (076) uses your organisation with the Run-as employee and a branch time-zone move (needs the tester's yes).
// Times are picked with the hour / minute / am-pm scroller (typed text is ignored).
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, fieldLabels,
  needsYes, startToasts, toastTexts, field, fill, clickAndRead, dialog, stamp, testFile,
} = require('../../utils/sanity');
const { readState, saveState } = require('../../utils/runState');
const { envKey, needEmployee, orgName } = require('../../config/environments');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { AttendanceStatusPage } = require('../../pages/AttendancePages');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { WorkingHoursPage } = require('../../pages/OrganizationPolicyPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'e2e-org-wh';

// ---------------- helpers (only for this file) ----------------

async function openWH(page, who = 'qaAdmin') {
  await signIn(page, who);
  const wh = new WorkingHoursPage(page);
  await wh.open();
  await expect(wh.addButton).toBeVisible({ timeout: 120_000 });
  await pause(page, 1500);
}

async function openAdd(page) {
  await new WorkingHoursPage(page).addButton.click();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800);
  return d;
}

/** Picks "HH:MM" (24 h) in the n-th "Pick a Time" scroller of the dialog. */
async function pickTime(d, n, hhmm) {
  await new WorkingHoursPage(d.page()).pickTime(d, n, hhmm);
}

/** Adds a working hour; returns { name, msg, row }. */
async function addWH(page, name, start, end) {
  const d = await openAdd(page);
  await fill(d, /^Name/i, name);
  await pickTime(d, 0, start); await pickTime(d, 1, end);
  const msg = await clickAndRead(d, /^(Submit|Add|Save)$/i, 30_000);
  await pause(page, 2000);
  const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
  if (row) test.info().annotations.push({ type: 'Created data', description: `Working hour ${name} ${start}–${end}` });
  else await new WorkingHoursPage(page).cancelButton(d).click().catch(() => {});
  return { name, msg, row };
}

async function rowAction(page, name, kind) {
  return new WorkingHoursPage(page).rowAction(name, kind);
}

/** "QA Auto WH 9-5" 09:00–17:00 (from E2E-ORG-071 or new). */
async function wh95(page) {
  const { nine } = readState(S);
  if (nine && (await tableRows(page)).some((r) => r.includes(nine))) return nine;
  const r = await addWH(page, `QA Auto WH 9-5 ${stamp()}`, '09:00', '17:00');
  expect(r.row, 'QA Auto WH 9-5 created').not.toBe('');
  saveState(S, { nine: r.name });
  return r.name;
}

test.describe('E2E › Organization › Working hours', () => {

  test('E2E-ORG-069 Working hours list layout and 24-hour display @e2e @org-workinghours @prod-safe', async ({ page }) => {
    expected('Title Working hours with ⓘ; search; Add Working hour; columns Name, Start Time, End Time (24-hour, e.g. 09:00 / 17:00, overnight 22:00 / 10:00), No Of Employees; pencil / trash; pager; no "undefined:undefined" on new records (OI-136 for old ones).');
    // 1. Open
    await openWH(page);
    const heads = await tableHeaders(page);
    const wh = new WorkingHoursPage(page);
    // 2. Times
    const rows = await wh.rowCells();
    const notH24 = rows.filter((c) => c[1] && !(/^([01]\d|2[0-3]):[0-5]\d$/.test(c[1]) && /^([01]\d|2[0-3]):[0-5]\d$/.test(c[2])));
    const undef = rows.filter((c) => /undefined/.test(c.join(' ')));
    // 3. Search
    const box = wh.searchBox;
    await box.fill('QA Auto'); await box.press('Enter'); await pause(page, 3000);
    const qa = await tableRows(page);
    const body = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    const lastCell = wh.lastCell(wh.rows.first());
    const icons = await lastCell.locator('button, svg').count();
    actual(`Headers ${heads.join(' | ')}; rows ${rows.length}; not 24-hour: ${notH24.map((c) => `${c[0]} ${c[1]}/${c[2]}`).join(', ') || 'none'}; undefined: ${undef.map((c) => c[0]).join(', ') || 'none'} (OI-136 for old records); search "QA Auto" ${qa.length}; icons ${icons}; pager ${(body.match(/\d+ to \d+ of \d+/) || ['none'])[0]}.`);
    for (const c of [/Name/, /Start Time/, /End Time/, /No Of Employees/]) expect(heads.join(' | ')).toMatch(c);
    expect(notH24.filter((c) => !/undefined/.test(c.join(' ')))).toEqual([]);
    expect(undef.filter((c) => /^QA Auto/.test(c[0]))).toEqual([]);
    expect(qa.every((r) => /QA Auto/i.test(r) || /No (data|record|rows)/i.test(r))).toBe(true);
    expect(icons).toBeGreaterThanOrEqual(2);
  });

  test('E2E-ORG-070 Add Working Hour form and the time scroller @e2e @org-workinghours @prod-safe', async ({ page }) => {
    expected('Dialog Add Working Hour: Close (X), Name* ("Name"), Start Time*, End Time* ("Pick a Time", clock icon), Cancel, Submit; scroller opens at the current time with hours 12, 01–11, minutes 00–59, am / pm; typed text ignored; picking hour 09 resets minutes to 50 (ORG-BR-086); minutes picked after the hour stick; Cancel / Close save nothing.');
    await openWH(page);
    const rowsBefore = (await tableRows(page)).length;
    // 1–2. Form
    const wh = new WorkingHoursPage(page);
    let d = await openAdd(page);
    const labels = await fieldLabels(d);
    const title = (await d.innerText()).includes('Add Working Hour');
    const pickPh = await wh.timeInputs(d).count();
    const namePh = await wh.namePlaceholder(d).count();
    const footer = [await wh.cancelButton(d).count(), await wh.submitButton(d).count()];
    // 3. Scroller columns
    await wh.timeInputs(d).first().click();
    const lists = wh.scroller(d);
    const hours = await lists.nth(0).locator('li').allInnerTexts();
    const minutes = await lists.nth(1).locator('li').allInnerTexts();
    const ampm = await lists.nth(2).locator('li').allInnerTexts();
    const initial = await wh.timeInputs(d).first().inputValue().catch(() => '');
    // 4. Typing ignored
    await wh.timeInputs(d).first().pressSequentially('0900').catch(() => {});
    const typed = await wh.timeInputs(d).first().inputValue().catch(() => '');
    // 5. Hour 09 → minutes
    await lists.nth(0).locator('li', { hasText: /^09$/ }).first().click();
    const afterHour = await wh.timeInputs(d).first().inputValue().catch(() => '');
    // 6. Minutes 00, am
    await lists.nth(1).locator('li', { hasText: /^00$/ }).first().click();
    await lists.nth(2).locator('li', { hasText: /^am$/i }).first().click();
    const afterMin = await wh.timeInputs(d).first().inputValue().catch(() => '');
    // 7. Cancel; reopen, Close
    await wh.closeScroller(d);
    await wh.cancelButton(d).click();
    d = await openAdd(page);
    await fill(d, /^Name/i, `QA Auto WH Discard ${stamp()}`);
    await wh.closeButton(d).click().catch(() => page.keyboard.press('Escape'));
    await pause(page, 1500);
    const rowsAfter = (await tableRows(page)).length;
    actual(`Title ${title}; labels ${labels.join(' | ')}; "Pick a Time" ×${pickPh}, "Name" ×${namePh}; footer ${footer}; hours ${hours.join(',')}; minutes ${minutes.length} (${minutes[0]}–${minutes[minutes.length - 1]}); ${ampm.join('/')}; initial "${initial}"; typed → "${typed}"; after hour 09 "${afterHour}"; after 00 am "${afterMin}"; rows ${rowsBefore} → ${rowsAfter}.`);
    expect(title).toBe(true);
    for (const l of [/Name/, /Start Time/, /End Time/]) expect(labels.join(' | ')).toMatch(l);
    expect(pickPh).toBe(2);
    expect(footer).toEqual([1, 1]);
    expect(hours.map((h) => h.trim())).toEqual(['12', '01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11']);
    expect(minutes.length).toBe(60);
    expect(ampm.map((x) => x.trim().toLowerCase())).toEqual(['am', 'pm']);
    expect(typed).not.toMatch(/0900$/);
    expect(afterHour).toMatch(/09:50/);
    expect(afterMin).toMatch(/09:00/);
    expect(rowsAfter).toBe(rowsBefore);
  });

  test('E2E-ORG-071 Add a day working hour and see it on the employee form @e2e @org-workinghours', async ({ page }) => {
    expected('"Success — Working Hour Added Successfully"; row 09:00 / 17:00, 0 employees; offered on Add Employee as "<name> (09:00 AM to 05:00 PM)".');
    await openWH(page);
    // 1–2. Add
    const r = await addWH(page, `QA Auto WH 9-5 ${stamp()}`, '09:00', '17:00');
    if (r.row) saveState(S, { nine: r.name });
    // 3. Add Employee › Working hour
    const form = new AddEmployeePage(page); await form.open();
    const opts = await form.options('Working hour').catch(() => []);
    const opt = opts.find((o) => o.includes(r.name)) || '';
    actual(`"${r.msg}"; row "${r.row}"; option "${opt || 'not offered'}".`);
    expect(r.msg).toMatch(/Working Hour Added Successfully/i);
    expect(r.row).toMatch(/09:00.*17:00.*\b0\s*$/);
    expect(opt).toBe(`${r.name} (09:00 AM to 05:00 PM)`);
  });

  test('E2E-ORG-072 Overnight working hour accepted @e2e @org-workinghours', async ({ page }) => {
    expected('"QA Auto WH Night" 10:00 pm → 10:00 am: "Working Hour Added Successfully", row 22:00 / 10:00 (ORG-BR-030). US3 3.10.0 refused it ("Start time cannot exceed End time"); on US13 the result is recorded only.');
    await openWH(page);
    const r = await addWH(page, `QA Auto WH Night ${stamp()}`, '22:00', '10:00');
    if (r.row) saveState(S, { night: r.name });
    actual(`${envKey}: "${r.msg}"; row "${r.row || 'not saved'}".`);
    if (envKey === 'us13') return;                     // US13: record actual only
    if (/cannot exceed/i.test(r.msg)) failureType('Known defect', 'overnight working hour refused (seen on US3 3.10.0)');
    expect(r.msg).toMatch(/Working Hour Added Successfully/i);
    expect(r.row).toMatch(/22:00.*10:00/);
  });

  test('E2E-ORG-073 Equal start and end times refused @e2e @org-workinghours @negative', async ({ page }) => {
    expected('Start = End 09:00 am: toast "Error — Start time cannot exceed End time" (no request; build 3.10.1 "Start time and End time cannot be the same" — which appears is recorded); modal stays open; nothing created (ORG-BR-030).');
    await openWH(page);
    const posts = []; page.on('request', (q) => { if (q.method() === 'POST' && /working/i.test(q.url())) posts.push(q.url()); });
    const name = `QA Auto WH Equal ${stamp()}`;
    const d = await openAdd(page);
    await fill(d, /^Name/i, name);
    await pickTime(d, 0, '09:00'); await pickTime(d, 1, '09:00');
    const msg = await clickAndRead(d, /^Submit$/i, 10_000);
    const open = await d.isVisible();
    await new WorkingHoursPage(page).cancelButton(d).click().catch(() => {});
    const saved = (await tableRows(page)).some((r) => r.includes(name));
    actual(`"${msg || 'none'}"; modal open ${open}; POSTs ${posts.length}; saved ${saved}.`);
    expect(msg).toMatch(/Start time cannot exceed End time|Start time and End time cannot be the same/i);
    expect(open).toBe(true);
    expect(posts.length).toBe(0);
    expect(saved).toBe(false);
  });

  test('E2E-ORG-074 Name required, minimum and maximum length @e2e @org-workinghours @negative', async ({ page }) => {
    expected('Empty Name: "This field is required"; "8h": "Error — Failed to add Working Hour" (exact minimum OI-135); "QA1" and 50 characters saved; 51st not accepted.');
    await openWH(page);
    const wh = new WorkingHoursPage(page);
    // 1. Empty
    let d = await openAdd(page);
    await pickTime(d, 0, '09:00'); await pickTime(d, 1, '17:00');
    const empty = await clickAndRead(d, /^Submit$/i, 5_000);
    const req = await wh.requiredMessages(d).count();
    await wh.cancelButton(d).click();
    // 2. Two characters
    const two = await addWH(page, '8h', '09:00', '17:00');
    // 3. Three characters (letters + digit as in the case)
    const three = await addWH(page, 'QA1', '09:00', '17:00');
    // 4. 50 / 51 characters
    const fifty = `QA Auto WH ${stamp()} ${'x'.repeat(50)}`.slice(0, 50);
    d = await openAdd(page);
    const nameField = field(d, /^Name/i);
    await nameField.pressSequentially(`${fifty}y`);
    const len = (await nameField.inputValue()).length;
    await wh.cancelButton(d).click();
    const fiftyR = await addWH(page, fifty, '09:00', '17:00');
    actual(`Empty: "${empty || 'none'}", required ×${req}; "8h": "${two.msg}", saved ${!!two.row}; "QA1": "${three.msg}", saved ${!!three.row}; 51 typed → ${len}; 50 chars: "${fiftyR.msg}".`);
    expect(req).toBeGreaterThan(0);
    expect(two.msg).toMatch(/Failed to add Working Hour/i);
    expect(three.msg).toMatch(/Working Hour Added Successfully/i);
    expect(len).toBe(50);
    expect(fiftyR.msg).toMatch(/Working Hour Added Successfully/i);
  });

  test('E2E-ORG-075 Edit Working Hour: prefilled, Submit, Cancel @e2e @org-workinghours', async ({ page }) => {
    expected('Pencil opens Edit prefilled (Name, Start, End), Cancel / Submit; End 06:00 pm → "Success — Working Hour Updated Successfully", list shows 18:00 after returning; Cancel keeps the old name; equal times on Edit refused as on Add (Unverified — recorded).');
    await openWH(page);
    const name = await wh95(page);
    const wh = new WorkingHoursPage(page);
    // 1–2. Pencil, prefill
    await (await rowAction(page, name, 'edit')).click();
    let d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 }); await pause(page, 1000);
    const pre = { name: await field(d, /^Name/i).inputValue(), start: await wh.timeInputs(d).nth(0).inputValue().catch(() => ''), end: await wh.timeInputs(d).nth(1).inputValue().catch(() => '') };
    const footer = [await wh.cancelButton(d).count(), await wh.submitButton(d).count()];
    // 3. End 06:00 pm
    await pickTime(d, 1, '18:00');
    const msg = await clickAndRead(d, /^Submit$/i);
    // 4. Return to the list
    await wh.open(); await pause(page, 2500);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    // 5. Name change + Cancel
    await (await rowAction(page, name, 'edit')).click();
    d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
    await fill(d, /^Name/i, `${name} cancelled`);
    // equal times on Edit (recorded)
    await pickTime(d, 0, '09:00'); await pickTime(d, 1, '09:00');
    const equal = await clickAndRead(d, /^Submit$/i, 8_000);
    await wh.cancelButton(d).click().catch(() => {});
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const kept = (await tableRows(page)).some((r) => r.includes(name) && !r.includes('cancelled'));
    actual(`Prefill ${JSON.stringify(pre)}; footer ${footer}; "${msg}"; row "${row}"; equal times on Edit: "${equal || 'none'}" (Unverified); old name kept ${kept}.`);
    expect(pre.name).toBe(name);
    expect(pre.start).toMatch(/09:00/);
    expect(footer).toEqual([1, 1]);
    expect(msg).toMatch(/Working Hour Updated Successfully/i);
    expect(row).toMatch(/18:00/);
    expect(kept).toBe(true);
  });

  test('E2E-ORG-076 Working hour is the expected-hours base; edit re-bases cutoffs from next midnight @e2e @org-workinghours', async ({ page }) => {
    needsYes('E2E-ORG-076', `branch time-zone move (midnight) ×2; attendance upload and working-hour edit in ${orgName()}`);
    const wh = process.env.E2E_LRN_WORKING_HOUR;
    test.skip(!wh, 'Test data: needs QA WH "QA Auto WH LRN 2h" 12:00–14:00 assigned only to the Run-as employee (E2E_LRN_WORKING_HOUR), Attendance Policy 100 / 50.');
    const branch = needEmployee('BRANCH', 'branch time-zone move'); const name = needEmployee('NAME', 'attendance upload row'); const id = needEmployee('ID', 'attendance upload row');
    expected('Day 1 (WH 12:00–14:00, worked 1 h 10 m): Full ≥ 2 h, Half ≥ 1 h → Half Day (ORG-BR-031, ORG-BR-058). After editing the WH to 12:00–16:00, cutoffs Full ≥ 4 h / Half ≥ 2 h from the next midnight → day 2 (2 h 10 m) Half Day (ORG-BR-032).');
    const localDay = (moved) => { const t = new Date(Date.now() + moved.offset * 60_000); return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()); };
    const upload = (worked) => async (moved) => {
      const day = localDay(moved);
      const dd = [day.getDate(), day.getMonth() + 1, day.getFullYear() % 100].map((n) => String(n).padStart(2, '0')).join('/');
      const file = testFile(`qa-auto-lrn-${worked}.csv`, `Date,Employee Name,Employee ID,Check-In,Check-Out\r\n${dd},${name},${id},12:00:00,${worked}:00\r\n`);
      const st = new AttendanceStatusPage(page); await st.open();
      await st.upload({ date: day, branch, file });
      logCleanup(`E2E-ORG-076 uploaded attendance 12:00–${worked} for ${name} on ${day.toDateString()} (${orgName()}).`);
    };
    const verdict = (dayRef) => async () => {
      const st = new AttendanceStatusPage(page); await st.open(); await st.filter(dayRef.day, name).catch(() => {});
      const t = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
      return /Half Day|Full Day|Absent|Present/i.test(t) ? t : null;
    };
    const day1 = {}; const day2 = {};
    // 1–2. Day 1: 1 h 10 m, midnight evaluation
    const r1 = await crossBranchMidnight(page, {
      branch, signInAdmin: () => signIn(page, 'admin'),
      before: async (moved) => { day1.day = localDay(moved); await upload('13:10')(moved); },
      check: verdict(day1),
    });
    // 3. Edit WH to 12:00–16:00 on the same (new) day, day 2 2 h 10 m, midnight
    await openWH(page, 'admin');
    await (await rowAction(page, wh, 'edit')).click();
    const d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
    await pickTime(d, 1, '16:00');
    const edit = await clickAndRead(d, /^Submit$/i);
    logCleanup(`E2E-ORG-076 changed working hour "${wh}" (${orgName()}) to 12:00–16:00 — set it back to 12:00–14:00 if needed.`);
    const r2 = await crossBranchMidnight(page, {
      branch, signInAdmin: () => signIn(page, 'admin'),
      before: async (moved) => { day2.day = localDay(moved); await upload('14:10')(moved); },
      check: verdict(day2),
    });
    const v1 = (String(r1.result).match(/Half Day|Full Day|Absent|Present/i) || ['none'])[0];
    const v2 = (String(r2.result).match(/Half Day|Full Day|Absent|Present/i) || ['none'])[0];
    actual(`Day 1 ${day1.day?.toDateString()}: ${v1}. WH edit "${edit}". Day 2 ${day2.day?.toDateString()}: ${v2}.`);
    expect(v1).toMatch(/Half Day/i);
    expect(edit).toMatch(/Working Hour Updated Successfully/i);
    expect(v2).toMatch(/Half Day/i);
  });

  test('E2E-ORG-077 Delete Working Hour: unused deleted, in use refused @e2e @org-workinghours @negative', async ({ page }) => {
    needsYes('E2E-ORG-077', 'delete');
    expected('Unused "QA Auto WH Del" removed from the list and the employee picker (confirmation recorded); a WH with an employee refused, nothing deleted (build 3.10.1: "Working hours with employees cannot be deleted" without a request; reference build OI-134 — recorded).');
    await openWH(page);
    // 1. Unused
    const del = await addWH(page, `QA Auto WH Del ${stamp()}`, '08:00', '16:00');
    expect(del.row).not.toBe('');
    let mark = await startToasts(page);
    await (await rowAction(page, del.name, 'delete')).click();
    await pause(page, 1200);
    const wh = new WorkingHoursPage(page);
    const confirm = (await page.locator('[role=alertdialog], [role=dialog]').last().innerText().catch(() => 'none')).replace(/\s+/g, ' ');
    await wh.confirmButton(/^(Yes|Delete|Confirm|OK)$/i).click().catch(() => {});
    const msg1 = await toastTexts(page, mark, 20_000);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const gone = !(await tableRows(page)).some((r) => r.includes(del.name));
    const form = new AddEmployeePage(page); await form.open();
    const inPicker = (await form.options('Working hour').catch(() => [])).some((o) => o.includes(del.name));
    // 2. In use
    await openWH(page);
    const used = wh.rows.filter({ hasText: /QA Auto WH/ }).filter({ hasText: /\b[1-9]\d*\s*$/ }).first();
    test.skip(!(await used.count()), 'Test data: no QA Auto working hour with an employee in QA Auto.');
    const usedName = (await used.locator('td').first().innerText()).trim();
    const reqs = []; page.on('request', (q) => { if (q.method() === 'DELETE') reqs.push(q.url()); });
    mark = await startToasts(page);
    await (await rowAction(page, usedName, 'delete')).click();
    await wh.confirmButton(/^(Yes|Delete|Confirm|OK)$/i).click().catch(() => {});
    const msg2 = await toastTexts(page, mark, 20_000);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const stays = (await tableRows(page)).some((r) => r.includes(usedName));
    actual(`Unused: confirmation "${confirm.slice(0, 200)}", "${msg1 || 'none'}", gone ${gone}, in picker ${inPicker}. In use "${usedName}": "${msg2 || 'none'}", DELETE requests ${reqs.length}, still listed ${stays} (OI-134).`);
    expect(gone).toBe(true);
    expect(inPicker).toBe(false);
    expect(stays).toBe(true);
    expect(msg2).toMatch(/cannot be deleted|employee|in use|cannot/i);
  });
});
