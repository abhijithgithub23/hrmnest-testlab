// ------------------------------------------------------------------
// E2E — Organization › General Info (E2E-ORG-006…023), approved 29-Nov-2026
// (E2E_Test_Cases_v0.1.md, part "Organization (part 1)"). Added, not yet run.
// Manual: B01_Organization_Setup.md, ORG-P-01.
//
// Every write here is organisation-wide → each such case starts with needsYes and puts the
// old values back in `finally`. QA Auto organisation ('qaAdmin'); cases 021–023 change the
// switches of your organisation (as the approved case says) and move a branch time zone.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, needsYes,
  startToasts, toastTexts, field, fill, clickAndRead, stamp, testFile, TINY_PNG,
} = require('../../utils/sanity');
const { envKey, employeeFact, needEmployee, orgName } = require('../../config/environments');
const { logCleanup, crossBranchMidnight } = require('../../utils/timeTravel');
const { CheckInPage } = require('../../pages/AttendancePages');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { GeneralInfoPage, BranchPage, JobTypePage } = require('../../pages/OrganizationSetupPages');
const { pause, appReady } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const GI_URL = '/app/organization/generalinfo';
const SWITCHES = {
  night: /Enable night shifts/i,
  early: /Don.t allow check-in earlier/i,
  auto: /Check out automatically at shift end/i,
};

// ---------------- helpers (only for this file) ----------------

/** Signs in and opens Organization › General Info; returns the main area. */
/** General Info page object with the exact /^\s*Update\s*$/i button used by these cases. */
const giPage = (page) => new GeneralInfoPage(page, { exactUpdate: true });

async function openGI(page, who = 'qaAdmin') {
  await signIn(page, who);
  const main = await giPage(page).open();
  await pause(page, 1500);
  return main;
}

/** Reloads General Info and returns the main area. */
async function reloadGI(page) {
  const main = await giPage(page).reload();
  await pause(page, 2000);
  return main;
}

/** Clicks Update and returns the toast text. */
async function update(main, waitMs = 20_000) {
  return clickAndRead(main, /^\s*Update\s*$/i, waitMs);
}

/** The switch that belongs to a label text (General Info main area). */
function switchOf(main, re) {
  return giPage(main.page()).switchFor(re);
}

async function isOn(sw) { return (await sw.getAttribute('aria-checked').catch(() => '')) === 'true' || (await sw.getAttribute('data-state').catch(() => '')) === 'checked'; }

/** Sets a switch to on/off (only clicks when needed). */
async function setSwitch(sw, on) { if ((await isOn(sw)) !== on) { await sw.click(); await sw.page().waitForTimeout(500); } }

/** Values of text fields (by label) — used to put them back afterwards. */
async function snapshot(main, labels) {
  const out = {};
  for (const l of labels) out[l.source] = await field(main, l).inputValue().catch(() => null);
  return out;
}

/** Puts the snapshot values back (and switches, when given) and clicks Update once. */
async function restore(page, snap, switches = {}) {
  const main = await reloadGI(page);
  for (const [src, v] of Object.entries(snap)) if (v !== null) await field(main, new RegExp(src, 'i')).fill(v).catch(() => {});
  for (const [src, on] of Object.entries(switches)) await setSwitch(switchOf(main, new RegExp(src, 'i')), on).catch(() => {});
  const msg = await update(main).catch(() => 'not saved');
  if (!/Success/i.test(msg)) logCleanup(`General Info restore may have failed ("${msg}") — check ${Object.keys(snap).concat(Object.keys(switches)).join(', ')}.`);
  return msg;
}

/** Open the profile of an employee by name (Employee Profile list). */
async function openEmployee(page, name) {
  const list = new EmployeeListPage(page);
  await list.open();
  await list.searchFor(name);
  await list.openProfile(name);
  await appReady(page, { idle: 60_000, extra: 2500 });   // was networkidle (60 s) + 2.5 s (speed plan, 2-Dec-2026)
}

/** Signs in with a login read from .env keys (test-only accounts). */
async function signInWith(page, user, pass) {
  if (page.url().startsWith('http')) { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies(); }
  const login = new LoginPage(page); await login.open(); await login.login(user, pass);
  await new DashboardPage(page).waitUntilLoaded();
}

/** "UTC+05:30" style offset of a zone label, in minutes; null if none. */
function offsetOf(label) {
  const m = String(label).match(/(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?/i);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : null;
}

/**
 * Moves a branch (Admin of its organisation signed in) to a time zone whose local time now is
 * between fromMin and toMin (minutes of the day). Logged for clean-up. Returns { original, chosen, offset, local }.
 */
async function moveBranchToLocal(page, branch, fromMin, toMin) {
  const br = new BranchPage(page);
  await br.navigate();
  await br.row(branch).click();
  const dlg = br.dialog;
  const tz = br.timeZoneCombo;
  const original = (await tz.innerText()).trim();
  await tz.click();
  const options = (await br.popupOptions.allInnerTexts()).map((t) => t.trim());
  const now = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  const pick = options.map((o) => { const off = offsetOf(o); return off === null ? null : { o, off, local: ((now + off) % 1440 + 1440) % 1440 }; })
    .filter((x) => x && x.local >= fromMin && x.local <= toMin).sort((a, b) => a.local - b.local)[0];
  test.skip(!pick, `No time zone has a local time between ${fromMin} and ${toMin} min of the day right now; try again later.`);
  await br.option(pick.o).click();
  const msg = await clickAndRead(dlg, /^(Update|Save)$/i);
  logCleanup(`Branch "${branch}" time zone moved from "${original}" to "${pick.o}" ("${msg}"). Restore to "${original}" once its date has caught up.`);
  return { original, chosen: pick.o, offset: pick.off, local: pick.local };
}

const NAME = /Company Name/i; const ADDR = /Company Address/i; const WEB = /Company Website/i; const COUNTRY = /^Country/i;

test.describe('E2E › Organization › General Info', () => {

  test('E2E-ORG-006 Page layout, element inventory and defaults @e2e @org-general @prod-safe', async ({ page }) => {
    expected('Logo zone with "Recommended Size: 1200x300px" and "Accepted formats: PNG, JPEG, SVG (Max 5MB)"; Company Name*, Domain Name* (disabled), Address*, Website*, Country* (193); Contract Hours*, Maximum Contract Hours ("Enter Maximum Contract Hours"); Working Age Min/Max; Enable Attendance App; switches E15–E17 and minutes (240 / 120 placeholders) where present; one Update button; no Passcode while the switch is off.');
    // 1–2. Open and check each block
    const main = await openGI(page);
    const gi = giPage(page);
    await seeTexts(main, ['Recommended Size: 1200x300px', 'Accepted formats: PNG, JPEG, SVG (Max 5MB)', NAME, /Domain Name/i, ADDR, WEB, /Country/i, /Contract Hours/i, /Working Age/i, /Minimum Age/i, /Maximum Age/i, /Enable Attendance App/i]);
    const maxPh = await gi.maxContractPlaceholder.count();
    // 3. Domain Name cannot be typed into
    const domain = field(main, /Domain Name/i);
    const domainDisabled = (await domain.isDisabled().catch(() => false)) || (await domain.getAttribute('readonly').catch(() => null)) !== null;
    // 4. Country options
    await field(main, COUNTRY).click().catch(() => {});
    await pause(page, 1000);
    const countries = await gi.popupOptions.count();
    await page.keyboard.press('Escape');
    const updates = await gi.updateButtons.count();
    const appOn = await isOn(switchOf(main, /Enable Attendance App/i));
    const passcode = await gi.passcodeText.count();
    const shiftBlock = await gi.text(SWITCHES.night).count();
    const ph = shiftBlock ? `${await gi.placeholder('240').count()}/${await gi.placeholder('120').count()}` : 'not present';
    actual(`Max Contract placeholder ×${maxPh}; Domain disabled ${domainDisabled}; ${countries} countries; Update buttons ${updates}; Attendance App on ${appOn}, Passcode ×${passcode}; shift switches ×${shiftBlock}, grace/early placeholders ${ph}.`);
    expect(maxPh).toBeGreaterThan(0);
    expect(domainDisabled).toBe(true);
    expect(countries).toBe(193);
    expect(updates).toBe(1);
    if (!appOn) expect(passcode, 'no Passcode while the Attendance App is off').toBe(0);
    if (shiftBlock) await seeTexts(main, [SWITCHES.early, SWITCHES.auto, /Check-out grace/i, /Early check-in/i]);
  });

  test('E2E-ORG-007 Update company profile (happy path) and persistence @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-007', 'organisation-wide setting (old values restored after)');
    expected('"Success — Successfully updated"; after reload Company Name, Address, Website and Country kept; Domain Name unchanged.');
    let main = await openGI(page);
    const snap = await snapshot(main, [NAME, ADDR, WEB]);
    const domain = await field(main, /Domain Name/i).inputValue().catch(() => '');
    try {
      // 1. Change four values; 2. Update
      await fill(main, NAME, 'QA Auto Org E2E'); await fill(main, ADDR, 'QA Auto Street 1'); await fill(main, WEB, 'qa-auto.test');
      await field(main, COUNTRY).click(); await giPage(page).option(/^\s*India\s*$/).click();
      const msg = await update(main);
      // 3. Reload
      main = await reloadGI(page);
      const after = await snapshot(main, [NAME, ADDR, WEB]);
      const country = (await field(main, COUNTRY).innerText().catch(() => '')) || await field(main, COUNTRY).inputValue().catch(() => '');
      const domainAfter = await field(main, /Domain Name/i).inputValue().catch(() => '');
      actual(`"${msg}"; after reload ${JSON.stringify(after)}, Country "${country}", Domain "${domainAfter}" (was "${domain}").`);
      expect(msg).toMatch(/Successfully updated/i);
      expect(Object.values(after)).toEqual(['QA Auto Org E2E', 'QA Auto Street 1', 'qa-auto.test']);
      expect(country).toMatch(/India/);
      expect(domainAfter).toBe(domain);
    } finally { await restore(page, snap); }
  });

  test('E2E-ORG-008 Company Name empty is refused @e2e @org-general @negative', async ({ page }) => {
    needsYes('E2E-ORG-008', 'organisation-wide setting (nothing should save; restored if it does)');
    expected('Company Name outlined red with "This field is required"; nothing sent; old name kept after reload.');
    let main = await openGI(page);
    const snap = await snapshot(main, [NAME]);
    try {
      // 1. Clear; 2. Update
      await field(main, NAME).fill('');
      const msg = await update(main, 10_000);
      const inline = await giPage(page).requiredMessages.count();
      // 3. Reload
      main = await reloadGI(page);
      const after = await field(main, NAME).inputValue();
      actual(`Message "${msg || 'none'}"; inline required ×${inline}; after reload "${after}" (was "${snap[NAME.source]}").`);
      expect(inline).toBeGreaterThan(0);
      expect(msg).not.toMatch(/Success/i);
      expect(after).toBe(snap[NAME.source]);
    } finally { const m = await reloadGI(page); if ((await field(m, NAME).inputValue()) !== snap[NAME.source]) await restore(page, snap); }
  });

  test('E2E-ORG-009 Address / Website / Country empty block every save, even the Attendance App switch @e2e @org-general @negative', async ({ page }) => {
    needsYes('E2E-ORG-009', 'organisation-wide setting');
    expected('Each empty required field shows "This field is required" and nothing is saved; with Address empty even the Attendance App switch is not saved (ORG-BR-010).');
    let main = await openGI(page);
    const snap = await snapshot(main, [ADDR, WEB]);
    const appWas = await isOn(switchOf(main, /Enable Attendance App/i));
    const results = [];
    try {
      // 1–3. Clear one field at a time
      for (const lab of [ADDR, WEB, COUNTRY]) {
        main = await reloadGI(page);
        if (lab === COUNTRY) {
          const box = field(main, COUNTRY); await box.click().catch(() => {});
          await page.keyboard.press('Backspace').catch(() => {}); await page.keyboard.press('Escape');
          await giPage(page).clearIcon.click().catch(() => {});
        } else await field(main, lab).fill('');
        const msg = await update(main, 10_000);
        results.push({ f: lab.source, msg, inline: await giPage(page).requiredMessages.count() });
      }
      // 4. Address empty + toggle the Attendance App switch
      main = await reloadGI(page);
      await field(main, ADDR).fill('');
      await switchOf(main, /Enable Attendance App/i).click();
      const msg4 = await update(main, 10_000);
      main = await reloadGI(page);
      const appNow = await isOn(switchOf(main, /Enable Attendance App/i));
      actual(`${results.map((r) => `${r.f}: "${r.msg || 'none'}", inline ×${r.inline}`).join('; ')}; switch with empty Address: "${msg4 || 'none'}", switch after reload ${appNow} (was ${appWas}).`);
      for (const r of results) { expect(r.msg, `${r.f} not saved`).not.toMatch(/Success/i); expect(r.inline, `${r.f} required`).toBeGreaterThan(0); }
      expect(msg4).not.toMatch(/Success/i);
      expect(appNow).toBe(appWas);
    } finally { await restore(page, snap, { 'Enable Attendance App': appWas }); }
  });

  test('E2E-ORG-010 Text length limits on Company Name and Company Website @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-010', 'organisation-wide setting');
    expected('50 characters accepted and saved with "Successfully updated"; the 51st cannot be typed or the save is refused — for Company Name and Company Website.');
    let main = await openGI(page);
    const snap = await snapshot(main, [NAME, WEB]);
    const out = [];
    try {
      for (const lab of [NAME, WEB]) {
        const fifty = `QA Auto ${'x'.repeat(42)}`;            // 50 characters
        main = await reloadGI(page);
        await field(main, lab).fill(fifty);
        const msg50 = await update(main);
        main = await reloadGI(page);
        const kept = await field(main, lab).inputValue();
        await field(main, lab).fill(''); await field(main, lab).pressSequentially(`${fifty}y`);
        const typed = await field(main, lab).inputValue();
        const msg51 = typed.length > 50 ? await update(main, 10_000) : 'not typed';
        main = await reloadGI(page);
        const stored = await field(main, lab).inputValue();
        out.push({ f: lab.source, msg50, kept: kept.length, typed: typed.length, msg51, stored: stored.length });
      }
      actual(out.map((o) => `${o.f}: 50 → "${o.msg50}", kept ${o.kept}; 51 typed ${o.typed} → "${o.msg51}", stored ${o.stored}`).join('; '));
      for (const o of out) { expect(o.msg50).toMatch(/Successfully updated/i); expect(o.kept).toBe(50); expect(o.stored).toBeLessThanOrEqual(50); }
    } finally { await restore(page, snap); }
  });

  test('E2E-ORG-011 Company Website is not validated as a URL @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-011', 'organisation-wide setting');
    expected('"QA Auto not a url" saved as entered with "Successfully updated"; no format error (ORG-BR-008).');
    let main = await openGI(page);
    const snap = await snapshot(main, [WEB]);
    try {
      await fill(main, WEB, 'QA Auto not a url');
      const msg = await update(main);
      main = await reloadGI(page);
      const after = await field(main, WEB).inputValue();
      actual(`"${msg || 'none'}"; after reload "${after}".`);
      expect(msg).toMatch(/Successfully updated/i);
      expect(after).toBe('QA Auto not a url');
    } finally { await restore(page, snap); }
  });

  test('E2E-ORG-012 Company Logo upload, formats, size and sidebar display @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-012', 'organisation-wide branding (logo replaced; old logo cannot be put back automatically)');
    expected('PNG, JPEG and SVG upload, file shown with its size, logo in the sidebar header; a new image replaces the old; over 5 MB and GIF refused (message recorded).');
    const main = await openGI(page);
    const input = giPage(page).logoInput;
    const results = [];
    const tryFile = async (name, content, save) => {
      const mark = await startToasts(page);
      await input.setInputFiles(testFile(name, content));
      await pause(page, 2000);
      let msg = await toastTexts(page, mark, 5_000);
      if (save) msg = `${msg} ${await update(main)}`.trim();
      const zone = (await main.innerText()).replace(/\s+/g, ' ');
      results.push({ name, msg, sizeShown: /\d+(\.\d+)?\s*(KB|MB|B)\b/i.test(zone) });
    };
    // 1. PNG; 3. JPEG, SVG
    await tryFile('QA_Auto_logo.png', TINY_PNG, true);
    const sidebarImg = await page.locator('nav img, aside img').count();
    await tryFile('QA_Auto_logo.jpg', Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AH//Z', 'base64'), true);
    await tryFile('QA_Auto_logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300"><text y="150">QA Auto</text></svg>', true);
    // 4. 6 MB PNG and a GIF (not saved)
    await tryFile('QA_Auto_big.png', Buffer.concat([TINY_PNG, Buffer.alloc(6 * 1024 * 1024)]), false);
    await tryFile('QA_Auto_logo.gif', Buffer.from('R0lGODlhAQABAAAAACw=', 'base64'), false);
    logCleanup('E2E-ORG-012 replaced the QA Auto organisation logo with a QA test image.');
    actual(`${results.map((r) => `${r.name}: "${r.msg || 'none'}", size shown ${r.sizeShown}`).join('; ')}; sidebar images ×${sidebarImg}.`);
    for (const r of results.slice(0, 3)) expect(r.msg, `${r.name} uploads`).toMatch(/Success/i);
    expect(sidebarImg).toBeGreaterThan(0);
    for (const r of results.slice(3)) expect(r.msg, `${r.name} refused`).not.toMatch(/Success/i);
  });

  test('E2E-ORG-013 Contract Hours accepts positive weekly numbers only @e2e @org-general @negative', async ({ page }) => {
    needsYes('E2E-ORG-013', 'organisation-wide setting');
    expected('40 saved ("Successfully updated"), no unit shown (hours per week, ORG-BR-001); "abc", -5 and 0 refused (ORG-BR-002, intended — 0 was accepted on US3 3.9.4, OI-102); empty shows "This field is required" and no success.');
    let main = await openGI(page);
    const CH = /^Contract Hours/i;
    const snap = await snapshot(main, [CH]);
    const res = {};
    try {
      for (const v of ['40', 'abc', '-5', '0', '']) {
        main = await reloadGI(page);
        const f = field(main, CH);
        await f.fill(''); if (v) await f.pressSequentially(v).catch(() => {});
        const shown = await f.inputValue();
        const msg = await update(main, 10_000);
        const inline = await giPage(page).requiredMessages.count();
        main = await reloadGI(page);
        res[v || 'empty'] = { shown, msg, inline, stored: await field(main, CH).inputValue() };
      }
      const unit = /hours?\s*\/\s*week|per week|hrs\/wk/i.test((await main.innerText()));
      actual(`${Object.entries(res).map(([k, r]) => `${k}: field "${r.shown}", "${r.msg || 'none'}", required ×${r.inline}, stored "${r.stored}"`).join('; ')}; unit shown ${unit}.`);
      expect(res['40'].msg).toMatch(/Successfully updated/i);
      expect(unit).toBe(false);
      for (const k of ['abc', '-5']) expect(res[k].stored, `${k} not stored`).not.toBe(k);
      if (res['0'].stored === '0') failureType('Known defect', 'OI-102: Contract Hours 0 accepted (seen on US3 3.9.4)');
      expect(res['0'].stored, '0 refused').not.toBe('0');
      expect(res.empty.msg).not.toMatch(/Success/i);
      expect(res.empty.inline).toBeGreaterThan(0);
    } finally { await restore(page, snap); }
  });

  test('E2E-ORG-014 Contract Hours is a default, not a limit, for employees and shift allocation @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-014', 'shift allocation (Manual Allocation for the QA employee only, never Auto Allocate); employee contract hours change');
    const emp = process.env.E2E_SHIFT_EMPLOYEE; const shift = process.env.E2E_SHIFT_NAME;
    test.skip(!emp || !shift, 'Test data: needs QA employee "QA Auto Shift One" with Shift Preferences (E2E_SHIFT_EMPLOYEE) and a QA shift (E2E_SHIFT_NAME).');
    expected('Employee contract hours 75 saved against an org value of 70; weekly allocation above the org Contract Hours allowed (follows the employee Shift Preferences maximum, ORG-BR-006); week counted Sunday–Saturday (ORG-BR-007).');
    let main = await openGI(page);
    const CH = /^Contract Hours/i;
    const snap = await snapshot(main, [CH]);
    try {
      await fill(main, CH, '70'); const org = await update(main);
      // 1. Employee contract hours 75
      await openEmployee(page, emp);
      await page.getByText(/Shift Preferences/i).first().click().catch(() => {});
      await pause(page, 2000);
      const m = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
      await fill(m, /^Contract Hours/i, '75').catch(() => fill(m, /Contract Hours/i, '75'));
      const empMsg = await clickAndRead(m, /^(Save|Update)$/i);
      // 2–3. Manual allocation for one week and the weekly total
      const { AllocationPage, ShiftCalendarPage } = require('../../pages/ShiftPages');
      const alloc = new AllocationPage(page);
      await alloc.openManual();
      const days = [];
      const sunday = new Date(); sunday.setDate(sunday.getDate() + (7 - sunday.getDay()));
      for (let i = 0; i < 7; i++) {
        const d = new Date(sunday); d.setDate(sunday.getDate() + i);
        await alloc.filter(shift, d);
        days.push(await alloc.allocate(emp).catch((e) => `failed: ${String(e.message).split('\n')[0]}`));
      }
      logCleanup(`E2E-ORG-014 allocated shift "${shift}" to ${emp} for the week starting ${sunday.toDateString()} — remove if not wanted.`);
      const week = await new ShiftCalendarPage(page).adminWeekOf(emp, sunday).catch(() => 'not read');
      actual(`Org Contract Hours 70: "${org}". Employee 75: "${empMsg}". Allocation: ${days.join(' | ')}. Week view: ${String(JSON.stringify(week)).slice(0, 300)}.`);
      expect(empMsg).toMatch(/Success/i);
      expect(days.filter((x) => /^failed/.test(String(x))).length, 'allocation above org hours allowed').toBe(0);
    } finally { await signIn(page, 'qaAdmin'); await giPage(page).navigate(); await restore(page, snap); }
  });

  test('E2E-ORG-015 Maximum Contract Hours caps the employee Shift Preferences maximum @e2e @org-general @negative', async ({ page }) => {
    needsYes('E2E-ORG-015', 'organisation-wide setting');
    const emp = process.env.E2E_SHIFT_EMPLOYEE;
    test.skip(!emp, 'Test data: needs QA employee "QA Auto Shift One" (E2E_SHIFT_EMPLOYEE).');
    expected('Org Maximum Contract Hours 40 "Successfully updated"; employee max 45 → "Error — Maximum contract hours cannot exceed organization maximum contract hours", not saved (ORG-BR-005); 40 saved.');
    let main = await openGI(page);
    const MAX = /Maximum Contract Hours/i;
    const snap = await snapshot(main, [MAX]);
    try {
      // 1. Org max 40
      await fill(main, MAX, '40'); const org = await update(main);
      // 2–3. Employee Shift Preferences 45, then 40
      await openEmployee(page, emp);
      await page.getByText(/Shift Preferences/i).first().click().catch(() => {});
      await pause(page, 2000);
      const m = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
      await fill(m, MAX, '45'); const m45 = await clickAndRead(m, /^(Save|Update)$/i);
      await fill(m, MAX, '40'); const m40 = await clickAndRead(m, /^(Save|Update)$/i);
      actual(`Org 40: "${org}". Employee 45: "${m45}". Employee 40: "${m40}".`);
      expect(org).toMatch(/Successfully updated/i);
      expect(m45).toMatch(/Maximum contract hours cannot exceed organization maximum contract hours/i);
      expect(m40).toMatch(/Success/i);
    } finally { await signIn(page, 'qaAdmin'); await giPage(page).navigate(); await restore(page, snap); }
  });

  test('E2E-ORG-016 Working Age minimum and maximum enforced on the employee Date of Birth @e2e @org-general @negative', async ({ page }) => {
    needsYes('E2E-ORG-016', 'organisation-wide setting; QA employee date of birth change');
    const emp = process.env.E2E_AGE_EMPLOYEE;
    test.skip(!emp, 'Test data: needs QA employee "QA Auto Age One" (E2E_AGE_EMPLOYEE).');
    expected('Add Employee has no DOB field; DOB for age 45 → "Error — Employee age is above the maximum allowed age 40"; age 19 → "Error — Employee age is below the minimum allowed age 20"; age 30 saved (ORG-BR-003; enforcement open OI-103 on the reference build).');
    let main = await openGI(page);
    const MIN = /Minimum Age/i; const MAXA = /Maximum Age/i;
    const snap = await snapshot(main, [MIN, MAXA]);
    const { pickDate } = require('../../utils/datePicker');
    try {
      // 1. Min 20, Max 40
      await fill(main, MIN, '20'); await fill(main, MAXA, '40'); const org = await update(main);
      // 2. Add Employee has no DOB
      const { AddEmployeePage } = require('../../pages/AddEmployeePage');
      await new AddEmployeePage(page).open();
      const dobOnAdd = await page.getByText(/Date of Birth/i).count();
      // 3–5. Personal tab DOB for ages 45, 19, 30
      const res = {};
      for (const age of [45, 19, 30]) {
        await openEmployee(page, emp);
        await page.getByText(/^Personal$/i).first().click().catch(() => {});
        await pause(page, 1500);
        const dob = new Date(); dob.setFullYear(dob.getFullYear() - age); dob.setDate(dob.getDate() - 10);
        const opener = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/Date of Birth/i).first().locator('xpath=following::*[self::button or self::input][1]');
        await pickDate(page, opener, dob);
        await page.keyboard.press('Escape').catch(() => {});
        res[age] = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Save|Update)$/i);
      }
      actual(`Org min/max: "${org}". DOB on Add Employee ×${dobOnAdd}. Age 45: "${res[45]}"; 19: "${res[19]}"; 30: "${res[30]}".`);
      expect(dobOnAdd).toBe(0);
      expect(res[45]).toMatch(/Employee age is above the maximum allowed age 40/i);
      expect(res[19]).toMatch(/Employee age is below the minimum allowed age 20/i);
      expect(res[30]).toMatch(/Success/i);
    } finally { await signIn(page, 'qaAdmin'); await giPage(page).navigate(); await restore(page, snap); }
  });

  test('E2E-ORG-017 Minimum Age empty applies 18; Maximum Age can be cleared @e2e @org-general @negative', async ({ page }) => {
    needsYes('E2E-ORG-017', 'organisation-wide setting; QA employee date of birth change');
    const emp = process.env.E2E_AGE_EMPLOYEE;
    test.skip(!emp, 'Test data: needs QA employee "QA Auto Age One" (E2E_AGE_EMPLOYEE).');
    expected('Min/Max cleared and saved; DOB for age 17 → "Error — Employee age is below the minimum allowed age 18" (ORG-BR-004); age 60 saved (no maximum).');
    let main = await openGI(page);
    const MIN = /Minimum Age/i; const MAXA = /Maximum Age/i;
    const snap = await snapshot(main, [MIN, MAXA]);
    const { pickDate } = require('../../utils/datePicker');
    try {
      await field(main, MIN).fill(''); await field(main, MAXA).fill(''); const org = await update(main);
      const res = {};
      for (const age of [17, 60]) {
        await openEmployee(page, emp);
        await page.getByText(/^Personal$/i).first().click().catch(() => {});
        await pause(page, 1500);
        const dob = new Date(); dob.setFullYear(dob.getFullYear() - age); dob.setDate(dob.getDate() - 10);
        await pickDate(page, page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/Date of Birth/i).first().locator('xpath=following::*[self::button or self::input][1]'), dob);
        await page.keyboard.press('Escape').catch(() => {});
        res[age] = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Save|Update)$/i);
      }
      actual(`Cleared: "${org}". Age 17: "${res[17]}"; age 60: "${res[60]}".`);
      expect(org).toMatch(/Successfully updated/i);
      expect(res[17]).toMatch(/Employee age is below the minimum allowed age 18/i);
      expect(res[60]).toMatch(/Success/i);
    } finally { await signIn(page, 'qaAdmin'); await giPage(page).navigate(); await restore(page, snap); }
  });

  test('E2E-ORG-018 Enable Attendance App shows a locked 4-character Passcode @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-018', 'organisation-wide setting');
    expected('Switch on → Passcode appears, generated, 4 characters, cannot be edited; Update "Successfully updated", same Passcode after reload; switch off → Passcode disappears. Regeneration on re-enable recorded (OI-104).');
    let main = await openGI(page);
    const was = await isOn(switchOf(main, /Enable Attendance App/i));
    try {
      if (was) { await setSwitch(switchOf(main, /Enable Attendance App/i), false); await update(main); main = await reloadGI(page); }
      // 1. On
      await setSwitch(switchOf(main, /Enable Attendance App/i), true);
      const pc = field(main, /Passcode/i);
      await expect(pc).toBeVisible({ timeout: 15_000 });
      const code = await pc.inputValue();
      // 2. Try to type
      await pc.fill('zzzz', { timeout: 3000 }).catch(() => {});
      const afterType = await pc.inputValue();
      // 3. Update + reload
      const msg = await update(main);
      main = await reloadGI(page);
      const onAfter = await isOn(switchOf(main, /Enable Attendance App/i));
      const codeAfter = await field(main, /Passcode/i).inputValue().catch(() => '');
      // 4. Off + reload
      await setSwitch(switchOf(main, /Enable Attendance App/i), false);
      const msgOff = await update(main);
      main = await reloadGI(page);
      const pcOff = await giPage(page).passcodeText.count();
      // OI-104: turn on again and record the code
      await setSwitch(switchOf(main, /Enable Attendance App/i), true);
      const regen = await field(main, /Passcode/i).inputValue().catch(() => '');
      actual(`Passcode "${code}" (typing → "${afterType}"); "${msg}"; after reload on ${onAfter}, "${codeAfter}"; off: "${msgOff}", Passcode ×${pcOff}; re-enable shows "${regen}" (OI-104, not saved).`);
      expect(code).toMatch(/^[A-Za-z0-9]{4}$/);
      expect(afterType).toBe(code);
      expect(msg).toMatch(/Successfully updated/i);
      expect(onAfter).toBe(true);
      expect(codeAfter).toBe(code);
      expect(pcOff).toBe(0);
    } finally { await restore(page, {}, { 'Enable Attendance App': was }); }
  });

  test('E2E-ORG-019 Attendance App switch does not enable web Check-In; Remote does @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-019', 'organisation-wide setting; employee login; job type Remote change');
    const user = process.env.E2E_REMOTE_EMPLOYEE_USER; const pass = process.env.E2E_REMOTE_EMPLOYEE_PASSWORD; const jt = process.env.E2E_REMOTE_JOBTYPE;
    test.skip(!user || !pass || !jt, 'Test data: needs QA employee "QA Auto Remote One" login (E2E_REMOTE_EMPLOYEE_USER / _PASSWORD) on job type "QA Auto JT Remote" with Remote off (E2E_REMOTE_JOBTYPE).');
    expected('With the Attendance App on, Check In stays disabled (ORG-BR-009); after the job type Remote is turned on, Check In is enabled (ORG-BR-025).');
    let main = await openGI(page);
    const was = await isOn(switchOf(main, /Enable Attendance App/i));
    const setRemote = async (on) => {
      await signIn(page, 'qaAdmin');
      const jtPage = new JobTypePage(page);
      await jtPage.navigate('/app/organization/jobtypes');
      const row = jtPage.row(jt);
      await jtPage.editIconOf(row).click()
        .catch(() => jtPage.firstButtonOf(row).click());
      const sw = jtPage.remoteSwitch;
      await setSwitch(sw, on);
      return clickAndRead(jtPage.dialog, /^Update$/i);
    };
    try {
      // 1. Attendance App on
      await setSwitch(switchOf(main, /Enable Attendance App/i), true); const msg = await update(main);
      // 2. Employee Check-In
      await signInWith(page, user, pass);
      const ci = new CheckInPage(page); await ci.open();
      const before = await ci.checkInButton.isEnabled().catch(() => 'not read');
      // 3. Remote on
      const remote = await setRemote(true);
      // 4. Employee refreshes Check-In
      await signInWith(page, user, pass); await ci.open();
      const after = await ci.checkInButton.isEnabled().catch(() => 'not read');
      actual(`Attendance App on: "${msg}". Check In enabled before Remote: ${before}. Remote on: "${remote}". After: ${after}.`);
      expect(before).toBe(false);
      expect(after).toBe(true);
    } finally {
      await setRemote(false).catch(() => logCleanup(`Job type "${jt}": switch Remote off again.`));
      await giPage(page).navigate();
      await restore(page, {}, { 'Enable Attendance App': was });
    }
  });

  test('E2E-ORG-020 Shift and check-in settings: toggle, enter minutes, save, persist @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-020', 'organisation-wide setting');
    expected('Each of the three switches changes state; "Successfully updated"; after reload switches on and minutes 60 / 30 kept; switching off is kept too. Default state recorded (OI-179). (US13: only where present.)');
    let main = await openGI(page);
    test.skip(!(await giPage(page).text(SWITCHES.night).count()),`Shift and check-in settings not present on ${envKey} (US3 feature; US13 only where present).`);
    const GRACE = /Check-out grace/i; const EARLY = /Early check-in/i;
    const snap = await snapshot(main, [GRACE, EARLY]);
    const def = {};
    for (const [k, re] of Object.entries(SWITCHES)) def[k] = await isOn(switchOf(main, re));
    try {
      // 1–4. On + minutes
      for (const re of Object.values(SWITCHES)) await setSwitch(switchOf(main, re), true);
      await fill(main, GRACE, '60'); await fill(main, EARLY, '30');
      const on = await update(main);
      main = await reloadGI(page);
      const keptOn = await Promise.all(Object.values(SWITCHES).map((re) => isOn(switchOf(main, re))));
      const mins = [await field(main, GRACE).inputValue(), await field(main, EARLY).inputValue()];
      // 6. Off
      for (const re of Object.values(SWITCHES)) await setSwitch(switchOf(main, re), false);
      const off = await update(main);
      main = await reloadGI(page);
      const keptOff = await Promise.all(Object.values(SWITCHES).map((re) => isOn(switchOf(main, re))));
      actual(`Defaults ${JSON.stringify(def)} (OI-179). On: "${on}", after reload ${keptOn}, minutes ${mins.join(' / ')}. Off: "${off}", after reload ${keptOff}.`);
      expect(on).toMatch(/Successfully updated/i);
      expect(keptOn).toEqual([true, true, true]);
      expect(mins).toEqual(['60', '30']);
      expect(keptOff).toEqual([false, false, false]);
    } finally {
      const sw = {}; for (const [k, re] of Object.entries(SWITCHES)) sw[re.source] = def[k];
      await restore(page, snap, sw);
    }
  });

  test('E2E-ORG-021 Night shifts on: overnight shift counted on its start date @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-021', `branch time-zone move (midnight); organisation-wide setting in ${orgName()}`);
    test.skip(envKey !== 'us3', 'US3 only: shift and check-in settings (OI-180).');
    const branch = employeeFact('BRANCH'); const nightReady = process.env.E2E_NIGHT_SHIFT_NAME;
    test.skip(!branch || !nightReady, 'Test data: needs the Run-as employee allocated a QA overnight shift 22:00–06:00 (E2E_NIGHT_SHIFT_NAME) and their branch ("Run-as employee branch" / <ENV>_EMPLOYEE_BRANCH).');
    expected('Worked hours counted on the shift start date; the next date shows no separate partial day (intended; effect Unverified OI-180).');
    const name = needEmployee('NAME', 'read on the Attendance Status page');
    let main = await openGI(page, 'admin');
    const wasNight = await isOn(switchOf(main, SWITCHES.night));
    try {
      await setSwitch(switchOf(main, SWITCHES.night), true); await update(main);
      // 1–2. Check in late on the closing day, cross midnight, check out after midnight
      const { moved, result } = await crossBranchMidnight(page, {
        branch, signInAdmin: () => signIn(page, 'admin'),
        before: async () => { await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open(); await ci.press(ci.checkInButton); },
        check: async () => { await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open(); await ci.press(ci.checkOutButton).catch(() => {}); return ci.historyText(); },
        minutes: 10,
      });
      // 3. Attendance for both dates
      const { AttendanceStatusPage } = require('../../pages/AttendancePages');
      await signIn(page, 'admin');
      const st = new AttendanceStatusPage(page); await st.open();
      const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
      actual(`Moved ${moved.original} → ${moved.chosen}. Employee history: ${String(result).slice(0, 300)}. Status page (${name}): ${text.slice(0, 400)}.`);
      expect(text).toContain(name);
    } finally {
      await openGI(page, 'admin').then(() => restore(page, {}, { [SWITCHES.night.source]: wasNight })).catch(() => logCleanup(`${orgName()}: put "Enable night shifts" back to ${wasNight}.`));
    }
  });

  test('E2E-ORG-022 Early check-in window blocks too-early web Check-In @e2e @org-general @negative', async ({ page }) => {
    needsYes('E2E-ORG-022', `organisation-wide setting in ${orgName()}; branch time-zone move to bring 10:00 near`);
    test.skip(envKey !== 'us3', 'US3 only: shift and check-in settings (OI-180).');
    const shift = process.env.E2E_EARLY_SHIFT_NAME; const branch = employeeFact('BRANCH');
    test.skip(!shift || !branch, 'Test data: needs the Run-as employee (Remote job type) with a QA shift starting 10:00 (E2E_EARLY_SHIFT_NAME) and their branch ("Run-as employee branch" / <ENV>_EMPLOYEE_BRANCH).');
    expected('Check In more than 30 min before the 10:00 shift (≈09:00) refused; within 30 min (≈09:40) accepted, with Early check-in 30 min (intended; effect Unverified OI-180).');
    const { restoreBranchZone } = require('../../utils/timeTravel');
    let main = await openGI(page, 'admin');
    const EARLY = /Early check-in/i;
    const snap = await snapshot(main, [EARLY]);
    const wasEarly = await isOn(switchOf(main, SWITCHES.early));
    let moved = null;
    try {
      await setSwitch(switchOf(main, SWITCHES.early), true); await fill(main, EARLY, '30'); const set = await update(main);
      // 1. Branch local time ≈ 09:00 (08:40–09:20), employee tries Check In
      moved = await moveBranchToLocal(page, branch, 8 * 60 + 40, 9 * 60 + 20);
      await signIn(page, 'employee');
      const ci = new CheckInPage(page); await ci.open();
      const early = await ci.press(ci.checkInButton);
      // 2. Branch local time ≈ 09:40 (09:35–09:55), try again
      await signIn(page, 'admin');
      const moved2 = await moveBranchToLocal(page, branch, 9 * 60 + 35, 9 * 60 + 55);
      await signIn(page, 'employee'); await ci.open();
      const ok = await ci.press(ci.checkInButton);
      actual(`Setting: "${set}". At ${moved.chosen} (local ${Math.floor(moved.local / 60)}:${String(moved.local % 60).padStart(2, '0')}): ${JSON.stringify(early)}. At ${moved2.chosen} (local ${Math.floor(moved2.local / 60)}:${String(moved2.local % 60).padStart(2, '0')}): ${JSON.stringify(ok)}.`);
      expect(early.state, 'too-early Check In refused').not.toBe('active');
      expect(ok.state, 'Check In inside the window accepted').toBe('active');
      logCleanup(`E2E-ORG-022: ${employeeFact('NAME') || 'the Run-as employee'} checked in on ${shift}; check out / clean the record if needed.`);
    } finally {
      await signIn(page, 'admin').catch(() => {});
      if (moved) await restoreBranchZone(page, branch, moved).catch(() => logCleanup(`Restore "${branch}" to "${moved.original}".`));
      await giPage(page).navigate().catch(() => {});
      await restore(page, snap, { [SWITCHES.early.source]: wasEarly }).catch(() => logCleanup(`${orgName()}: restore the early check-in switch and minutes.`));
    }
  });

  test('E2E-ORG-023 Automatic check-out after the grace period, marked for HR @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORG-023', `branch time-zone move; organisation-wide setting in ${orgName()}`);
    test.skip(envKey !== 'us3', 'US3 only: shift and check-in settings (OI-180).');
    const shift = process.env.E2E_EVENING_SHIFT_NAME; const branch = employeeFact('BRANCH');
    test.skip(!shift || !branch, 'Test data: needs the Run-as employee checked in on a QA shift ending 18:00 (E2E_EVENING_SHIFT_NAME) and their branch ("Run-as employee branch" / <ENV>_EMPLOYEE_BRANCH).');
    expected('At 19:00 branch time (grace 60 min) the open check-in is closed automatically at shift end and marked for HR; before 19:00 it stays open (intended; effect Unverified OI-180).');
    const { restoreBranchZone, waitUntil } = require('../../utils/timeTravel');
    let main = await openGI(page, 'admin');
    const GRACE = /Check-out grace/i;
    const snap = await snapshot(main, [GRACE]);
    const wasAuto = await isOn(switchOf(main, SWITCHES.auto));
    let moved = null;
    try {
      await setSwitch(switchOf(main, SWITCHES.auto), true); await fill(main, GRACE, '60'); const set = await update(main);
      // 1. Employee checked in, branch at ≈18:40 — still open before 19:00
      moved = await moveBranchToLocal(page, branch, 18 * 60 + 30, 18 * 60 + 50);
      await signIn(page, 'employee');
      const ci = new CheckInPage(page); await ci.open();
      if ((await ci.state()) !== 'active') await ci.press(ci.checkInButton);
      const before = await ci.state();
      // 2. Branch at ≈19:10 and wait for the automatic check-out
      await signIn(page, 'admin');
      const moved2 = await moveBranchToLocal(page, branch, 19 * 60 + 5, 19 * 60 + 25);
      await signIn(page, 'employee');
      const closed = await waitUntil(page, async () => { await ci.open(); return (await ci.state()) !== 'active' ? await ci.historyText() : null; }, { minutes: 15, everySec: 60, label: 'automatic check-out' });
      // 3. Admin attendance record
      const { AttendanceStatusPage } = require('../../pages/AttendancePages');
      await signIn(page, 'admin');
      const st = new AttendanceStatusPage(page); await st.open();
      const rec = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
      const hrMark = /HR|auto/i.test(rec);
      actual(`Setting: "${set}". Before 19:00 (${moved.chosen}): ${before}. After 19:00 (${moved2.chosen}): ${closed ? `closed — ${String(closed).slice(0, 200)}` : 'still open'}. Admin record marked for HR: ${hrMark}.`);
      expect(before).toBe('active');
      expect(closed, 'open check-in closed automatically').toBeTruthy();
      expect(hrMark).toBe(true);
    } finally {
      await signIn(page, 'admin').catch(() => {});
      if (moved) await restoreBranchZone(page, branch, moved).catch(() => logCleanup(`Restore "${branch}" to "${moved.original}".`));
      await giPage(page).navigate().catch(() => {});
      await restore(page, snap, { [SWITCHES.auto.source]: wasAuto }).catch(() => logCleanup(`${orgName()}: restore the automatic check-out switch and grace minutes.`));
    }
  });
});
