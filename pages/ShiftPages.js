// ------------------------------------------------------------------
// Page objects: Shifts (ORG-P-08, SHF-P-02/03/04/05) — read on US13 3.7.18, 28-Nov-2026.
//  • Shift list  /app/organization/shiftpolicy : Create Shift → "Add Shift" drawer
//    Shift Code*, Shift Name*, Start Date*, Non-Expiring (#nonexpiring), End Date*,
//    Start/End Time* (readonly input; lists hour 12,01–11 · minute 00–59 · am/pm),
//    Break Duration (2 selects), Compensation* (combobox), Branch (combobox),
//    Add Spots → one block per weekday: icon 1 = copy to days (ticks + Apply),
//    icon 2 = add a row (Department*, Designation*, Spots*). Cancel / Add.
//  • Allocation  /app/shifts/allocation : Allocate / Auto Allocate, list with
//    Shift Name · Date of Allocation · Allocated Duration · Total Spots ·
//    Employees Allocated · Spots Filled · Assigned.
//  • Manual Allocation /app/shifts/allocation/manual : Shift*, Start*, End*, Filter
//    → demand rows (Department · Designation · Total Spots …) with "Add Staff"
//    → drawer "Add/Remove Staff": "Assign Staff" (+ icon) → Select Employee → Done
//    → Allocate. Dates allowed only up to ~6 weeks ahead.
//  • Shift Calendar /app/shifts/calendar : Admin = week grid (‹ range ›, Sunday first),
//    rows per employee; Employee = month calendar (Today / Back / Next).
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { pickDate, MONTHS } = require('../utils/datePicker');
const { startToastLog, toastsSince } = require('../utils/toasts');
const { pause } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { isWriteRequest } = require('../utils/api');   // US13 /v4/…, US3 /api/…; reads sent as POST are not writes (3-Dec-2026)

class ShiftListPage {
  constructor(page) {
    this.page = page;
    this.createButton = page.getByRole('button', { name: 'Create Shift', exact: true })
      .filter({ hasText: /^\s*Create Shift\s*$/ }).last();
    this.drawer = page.locator('[role="dialog"]').filter({ hasText: 'Add Shift' }).last();
  }

  async open() {
    await this.page.goto('/app/organization/shiftpolicy', { waitUntil: 'domcontentloaded' });
    await expect(this.createButton).toBeVisible({ timeout: 120_000 });
    await pause(this.page, 2500);
  }

  /** Every row of the list (all pages), as text. */
  async allRows() {
    const out = [];
    for (let p = 1; p <= 20; p++) {
      out.push(...await this.page.locator('tbody tr').evaluateAll((rows) => rows.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim()).join(' | '))));
      const next = this.page.getByText(String(p + 1), { exact: true }).last();
      const info = await this.page.getByText(/\d+ to \d+ of \d+/).first().innerText().catch(() => '');
      const m = info.match(/(\d+) to (\d+) of (\d+)/);
      if (!m || Number(m[2]) >= Number(m[3]) || !(await next.count())) break;
      await next.click(); await this.page.waitForTimeout(1500);
    }
    return out;
  }

  async openDrawer() {
    await this.createButton.click();
    await expect(this.drawer.getByPlaceholder('Shift Code')).toBeVisible({ timeout: 120_000 });
  }

  /** Picks a time in one of the two "Pick a Time" inputs (index 0 = start, 1 = end). "09:00" 24-hour. */
  async pickTime(index, hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    const hour12 = String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0');
    await this.drawer.getByPlaceholder('Pick a Time').nth(index).click();   // pickers closed: 0 = start, 1 = end
    await this.page.waitForTimeout(500);
    const lists = this.drawer.locator('ul:visible');
    await lists.nth(0).locator('li', { hasText: new RegExp(`^${hour12}$`) }).first().click();
    await lists.nth(1).locator('li', { hasText: new RegExp(`^${String(m).padStart(2, '0')}$`) }).first().click();
    await lists.nth(2).locator('li', { hasText: h < 12 ? /^am$/i : /^pm$/i }).first().click();
    await this.drawer.getByText('Shift Name*').click();     // close the picker
    await this.page.waitForTimeout(300);
  }

  async chooseInPopup(text) {
    const exact = new RegExp(`^\\s*${text}\\s*$`, 'i');
    const item = this.page.locator('[cmdk-item], [role="option"]').filter({ hasText: exact }).first();
    if (await item.count()) return item.click();
    return this.page.locator('[data-radix-popper-content-wrapper]').last().getByText(text, { exact: true }).first().click();
  }

  /**
   * Fills the Add Shift drawer. data = { code, name, start: Date, end?: Date, nonExpiring, startTime, endTime,
   * breakHours, compensation, branch, spots: { department, designation, count, days: ['Monday', …] } }
   */
  async fill(data) {
    const d = this.drawer;
    if (data.code !== undefined) await d.getByPlaceholder('Shift Code').fill(data.code);
    if (data.name !== undefined) await d.getByPlaceholder('Shift Name').fill(data.name);
    if (data.start) await pickDate(this.page, d.getByRole('button', { name: /^Start Date$|\d{2}\/\d{2}\/\d{4}/ }).first(), data.start);
    if (data.nonExpiring) await d.locator('#nonexpiring').click();
    if (data.end) await pickDate(this.page, d.getByRole('button', { name: /^End Date$/ }).first(), data.end);
    if (data.startTime) await this.pickTime(0, data.startTime);
    if (data.endTime) await this.pickTime(1, data.endTime);
    if (data.breakHours !== undefined) await d.locator('select').nth(0).selectOption({ label: `${data.breakHours} hr` });
    if (data.compensation) { await d.getByRole('combobox').filter({ hasText: /Compensation|Paid|Unpaid/ }).first().click(); await this.chooseInPopup(data.compensation); }
    if (data.branch) { await d.getByRole('combobox').filter({ hasText: /^Select$|QA|Branch/ }).last().click(); await this.chooseInPopup(data.branch); }
    if (data.spots) await this.addSpots(data.spots);
  }

  async addSpots({ department, designation, count = 1, days = ['Monday'] }) {
    const d = this.drawer;
    await d.getByRole('button', { name: /Add Spots/i }).click();
    const first = days[0];
    const icons = d.getByText(first, { exact: true }).first().locator('xpath=following-sibling::div/span');
    await icons.nth(1).click();                                    // add a row for the first day
    await this.page.waitForTimeout(800);
    const block = d.getByText(first, { exact: true }).first().locator('xpath=ancestor::div[2]');
    await block.getByRole('combobox').nth(0).click(); await this.chooseInPopup(department);
    await block.getByRole('combobox').nth(1).click(); await this.chooseInPopup(designation);
    await block.getByPlaceholder('Spots').fill(String(count));
    if (days.length > 1) {                                         // copy to the other days
      await icons.nth(0).click(); await this.page.waitForTimeout(600);
      for (const day of days.slice(1)) await block.getByText(day, { exact: true }).locator('xpath=following-sibling::button[@role="checkbox"]').click();
      await block.getByRole('button', { name: 'Apply' }).click();
      await this.page.waitForTimeout(600);
    }
  }

  /** Clicks Add; returns { toasts, status, drawerOpen }. */
  async add() {
    const mark = await startToastLog(this.page);
    const response = this.page.waitForResponse((r) => isWriteRequest(r.request()) && /shift/i.test(r.url()), { timeout: 120_000 }).catch(() => null);
    await this.drawer.getByRole('button', { name: 'Add', exact: true }).click();
    const res = await Promise.race([response, this.page.waitForTimeout(8000).then(() => null)]);
    const toasts = await toastsSince(this.page, mark, 12_000);
    let body = '';
    if (res) { try { body = JSON.stringify(await res.json()).slice(0, 200); } catch { body = ''; } }
    await pause(this.page, 1500);
    return { toasts: toasts.join(' / '), status: res ? res.status() : 0, body, drawerOpen: await this.drawer.isVisible().catch(() => false) };
  }

  /** Number of drawer fields shown in red. */
  async redFields() {
    return this.drawer.locator('input, button, select').evaluateAll((els) => els.filter((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor)).length);
  }

  async close() {
    const c = this.drawer.getByRole('button', { name: 'Cancel' });
    if (await c.isVisible().catch(() => false)) await c.click();
  }
}

class AllocationPage {
  constructor(page) { this.page = page; }

  async openList() {
    await this.page.goto('/app/shifts/allocation', { waitUntil: 'domcontentloaded' });
    await expect(this.page.getByRole('button', { name: 'Allocate', exact: true })).toBeVisible({ timeout: 120_000 });
    await pause(this.page, 2500);
  }

  /** List rows containing all texts (first page only, newest first). */
  async listRows(...texts) {
    let r = this.page.locator('tbody tr');
    for (const t of texts) r = r.filter({ hasText: t });
    return r.evaluateAll((rows) => rows.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
  }

  async openManual() {
    await this.page.goto('/app/shifts/allocation/manual', { waitUntil: 'domcontentloaded' });
    await expect(this.page.getByText('Manual Allocation').first()).toBeVisible({ timeout: 120_000 });
    await pause(this.page, 2000);
  }

  /** Shift + one date + Filter. */
  async filter(shiftName, date) {
    await this.page.getByRole('combobox').first().click();
    await this.page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${shiftName}\\s*$`) }).first().click();
    const pickers = () => this.page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(this.page, pickers().nth(0), date);
    await pickDate(this.page, pickers().nth(1), date);
    await this.page.getByRole('button', { name: 'Filter', exact: true }).click();
    await pause(this.page, 4000);
  }

  /** Opens Add Staff on the first demand row and returns the employee names offered. Leaves the list open. */
  async offeredEmployees() {
    await this.page.getByRole('button', { name: /Add Staff/i }).first().click();
    const panel = this.page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
    await expect(panel).toBeVisible({ timeout: 120_000 });
    await panel.getByText(/Assign Staff/i).first().locator('xpath=following-sibling::div').click();
    await pause(this.page, 1200);
    await panel.getByRole('combobox').last().click();
    await pause(this.page, 1200);
    return this.page.locator('[cmdk-item]').allInnerTexts();
  }

  /** Add Staff → pick employee → Done → Allocate. Returns { toasts, status, body }. */
  async allocate(employeeName) {
    const offered = await this.offeredEmployees();
    const panel = this.page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
    const item = this.page.locator('[cmdk-item]').filter({ hasText: employeeName }).first();
    if (!(await item.isVisible().catch(() => false))) { await panel.getByRole('combobox').last().click(); await pause(this.page, 1200); }
    await item.click();
    await this.page.waitForTimeout(600);
    await panel.getByRole('button', { name: 'Done' }).click();
    await pause(this.page, 1000);
    const mark = await startToastLog(this.page);
    const response = this.page.waitForResponse((r) => isWriteRequest(r.request()) && /alloc|shift/i.test(r.url()), { timeout: 120_000 }).catch(() => null);
    await this.page.getByRole('button', { name: 'Allocate', exact: true }).click();
    const res = await Promise.race([response, this.page.waitForTimeout(60_000).then(() => null)]);
    const toasts = await toastsSince(this.page, mark, 15_000);
    let body = '';
    if (res) { try { body = JSON.stringify(await res.json()).slice(0, 200); } catch { body = ''; } }
    return { offered, toasts: toasts.join(' / '), status: res ? res.status() : 0, body };
  }
}

/** Auto Allocation panel (opened by "Auto Allocate" on the Allocation list; inline panel, not a dialog).
 *  Start Date*, End Date*, Duration, Auto Allocate → Auto Allocation Summary → Confirm. Allows dates far ahead. */
class AutoAllocationPanel {
  constructor(page) {
    this.page = page;
    this.panel = page.getByText('Auto Allocation', { exact: true }).last()
      .locator('xpath=ancestor::*[.//button[normalize-space()="Auto Allocate"] and .//input[@placeholder="Enter Duration"]][1]');
  }

  async open() {
    await this.page.getByRole('button', { name: 'Auto Allocate' }).first().click();
    await this.panel.waitFor({ timeout: 120_000 });
  }

  /** Sets the dates and presses Auto Allocate; returns the summary text shown (nothing saved yet). */
  async preview(start, end) {
    await pickDate(this.page, this.panel.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0), start);
    await pickDate(this.page, this.panel.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), end);
    this.duration = await this.panel.getByPlaceholder('Enter Duration').inputValue().catch(() => '');
    this.mark = await startToastLog(this.page);
    await this.panel.getByRole('button', { name: 'Auto Allocate', exact: true }).click();
    const summary = this.page.getByText(/Auto Allocation Summary/i).first();
    const ok = await summary.waitFor({ timeout: 180_000 }).then(() => true).catch(() => false);
    const toasts = (await toastsSince(this.page, this.mark, ok ? 1000 : 10_000)).join(' / ');
    if (!ok) return { shown: false, text: '', toasts };
    const box = summary.locator('xpath=ancestor::*[.//button[normalize-space()="Confirm"]][1]');
    const text = (await box.innerText().catch(() => '')).replace(/\n+/g, ' | ');
    return { shown: true, text, toasts };
  }

  /** Confirms the summary; returns toast texts and server status. */
  async confirm() {
    const mark = await startToastLog(this.page);
    const response = this.page.waitForResponse((r) => isWriteRequest(r.request()) && /alloc|shift/i.test(r.url()), { timeout: 240_000 }).catch(() => null);
    await this.page.getByRole('button', { name: 'Confirm', exact: true }).click();
    const res = await response;
    const toasts = (await toastsSince(this.page, mark, 20_000, /alloc|success|error/i)).join(' / ');
    return { toasts, status: res ? res.status() : 0 };
  }
}

class ShiftCalendarPage {
  constructor(page) { this.page = page; }

  async open() {
    await this.page.goto('/app/shifts/calendar', { waitUntil: 'domcontentloaded' });
    await expect(this.page.getByText('Shift Calendar').first()).toBeVisible({ timeout: 120_000 });
    await pause(this.page, 4000);
  }

  /** Admin week grid: moves forward until the range shows `date`, returns the employee's 7 cells (Sunday first). */
  async adminWeekOf(employeeName, date) {
    const range = this.page.getByText(/\d{1,2} \w{3} \d{4} - \d{1,2} \w{3} \d{4}/).first();
    await range.waitFor({ timeout: 120_000 });
    for (let i = 0; i < 30; i++) {
      await range.waitFor({ timeout: 120_000 });
      const [a, b] = (await range.innerText()).split(' - ').map((s) => new Date(s));
      if (date >= a && date <= new Date(b.getTime() + 86_399_000)) break;
      await range.locator(date < a ? 'xpath=preceding-sibling::div[1]' : 'xpath=following-sibling::div[1]').click();
      await this.page.waitForTimeout(2500);
    }
    const name = this.page.locator(`[title="${employeeName}"]`).first();
    if (!(await name.count())) return null;
    const cells = name.locator('xpath=../../following-sibling::div[position()<=7]');
    return cells.evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
  }

  /** Employee month calendar: moves to the month of `date`, returns the text of events in that day's week row
   *  that sit under the day's column. */
  async employeeDay(date) {
    const title = `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
    for (let i = 0; i < 12; i++) {
      if (await this.page.getByText(title, { exact: true }).count()) break;
      await this.page.getByRole('button', { name: 'Next', exact: true }).click();
      await this.page.waitForTimeout(2500);
    }
    return this.page.evaluate((day) => {
      const dd = String(day).padStart(2, '0');
      const cells = [...document.querySelectorAll('.rbc-date-cell:not(.rbc-off-range)')].filter((c) => c.innerText.trim() === dd || c.innerText.trim() === String(day));
      if (!cells.length) return null;
      const cell = cells[0]; const box = cell.getBoundingClientRect();
      const row = cell.closest('.rbc-month-row');
      return [...row.querySelectorAll('.rbc-event, .rbc-event-content')].filter((e) => {
        const r = e.getBoundingClientRect(); const mid = r.left + Math.min(r.width, box.width) / 2;
        return mid >= box.left && mid <= box.right;
      }).map((e) => e.innerText.replace(/\s+/g, ' ').trim());
    }, date.getDate());
  }
}

module.exports = { ShiftListPage, AllocationPage, AutoAllocationPanel, ShiftCalendarPage };



