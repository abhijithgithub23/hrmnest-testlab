// ------------------------------------------------------------------
// Page objects: Attendance (ATT-P-01/02/03).
//  • Web Check-In   /app/attendance/checkin  (employee): Check In / Check Out,
//    state text "Not Checked In" / "Currently Active", CHECK-IN / CHECK-OUT TIME,
//    "Today's Attendance History".
//  • Today's Attendance /app/attendance/today (admin): "Total Checked In : N",
//    table Employee ID · Employee Name · Check in · Check out · Hours.
//  • Attendance Status /app/attendance/status (admin): From* / To* / Employee /
//    Filter, Upload Attendance dialog (Branch*, Start Date*, End Date*,
//    file input, Upload File).
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { pickDate } = require('../utils/datePicker');
const { startToastLog, toastsSince } = require('../utils/toasts');
const { pause } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { isWriteRequest } = require('../utils/api');

/** Newest toast text, '' if none. */
async function toastText(page) {
  const t = page.locator('.rnc__notification-item, li[data-sonner-toast], [role="alert"], [class*="toast" i]').last();
  return (await t.count()) ? (await t.innerText().catch(() => '')).replace(/\s+/g, ' ').trim() : '';
}

/** Waits for a toast matching one of the patterns; returns its text or ''. */
async function waitForToast(page, pattern, timeout = 20_000) {
  const t = page.locator('.rnc__notification-item, li[data-sonner-toast], [role="alert"], [class*="toast" i]').filter({ hasText: pattern }).first();
  try { await t.waitFor({ timeout }); return (await t.innerText()).replace(/\s+/g, ' ').trim(); } catch { return ''; }
}

class CheckInPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.checkInButton = page.getByRole('button', { name: 'Check In', exact: true });
    this.checkOutButton = page.getByRole('button', { name: 'Check Out', exact: true });
  }

  async open() {
    await this.page.goto('/app/attendance/checkin', { waitUntil: 'domcontentloaded' });
    await expect(this.page.getByText(/TOTAL WORKING HOURS TODAY/i).first()).toBeVisible({ timeout: 120_000 });
    await pause(this.page, 2500);   // the state arrives after attendance_report
  }

  /** Clicks Check In / Check Out and records what the user saw (toasts) and what the server said. */
  async press(button) {
    const mark = await startToastLog(this.page);
    // Check In / Check Out: POST /v4/attendance on US13, /api/attendance on US3 3.10.x (utils/api.js)
    const response = this.page.waitForResponse((r) => r.request().method() === 'POST' && /\/(?:v4|api)\/attendance(\?|$)/.test(r.url()), { timeout: 30_000 }).catch(() => null);
    await button.click();
    const res = await response;
    let serverMessage = '';
    if (res) { try { const b = await res.json(); serverMessage = String(b.message || b.error || b.detail || JSON.stringify(b)).slice(0, 200); } catch { serverMessage = ''; } }
    const toasts = await toastsSince(this.page, mark, 10_000);
    await pause(this.page, 8000);               // re-check rule: look again after ≥ 8 s
    return { status: res ? res.status() : 0, serverMessage, toasts: toasts.join(' / '), state: await this.state() };
  }

  /** 'not-checked-in' | 'active' | 'other' */
  async state() {
    if (await this.page.getByText('Currently Active').count()) return 'active';
    if (await this.page.getByText('Not Checked In').count()) return 'not-checked-in';
    return 'other';
  }

  /** Text of the box under a heading such as "CHECK-IN TIME". */
  async boxValue(label) {
    return this.page.evaluate((l) => {
      const el = [...document.querySelectorAll('body *')].find((e) => e.children.length === 0 && e.textContent.trim().toUpperCase() === l);
      return el ? el.parentElement.innerText.replace(l, '').replace(/\s+/g, ' ').trim() : '';
    }, label.toUpperCase());
  }

  async historyText() {
    const i = await this.page.locator('body').innerText();
    const at = i.indexOf("Today's Attendance History");
    return at < 0 ? '' : i.slice(at, at + 600).replace(/\s+/g, ' ');
  }
}

class TodaysAttendancePage {
  constructor(page) { this.page = page; }

  async open() {
    await this.page.goto('/app/attendance/today', { waitUntil: 'domcontentloaded' });
    await expect(this.page.getByText(/Total Checked In/i).first()).toBeVisible({ timeout: 120_000 });
    await pause(this.page, 3000);
  }

  async totalCheckedIn() {
    const t = await this.page.getByText(/Total Checked In/i).first().innerText();
    return Number((t.match(/(\d+)/) || [0, -1])[1]);
  }

  /** Row cells of the named employee on any page of the table, or null. */
  async rowOf(name) {
    for (let guard = 0; guard < 20; guard++) {
      const row = this.page.locator('tbody tr').filter({ hasText: name }).first();
      if (await row.count()) return row.locator('td').allInnerTexts();
      const next = this.page.getByRole('button', { name: /next/i }).or(this.page.locator('button[aria-label*="next" i]')).first();
      if (!(await next.count()) || await next.isDisabled()) return null;
      await next.click(); await this.page.waitForTimeout(1200);
    }
    return null;
  }
}

class AttendanceStatusPage {
  constructor(page) {
    this.page = page;
    this.uploadButton = page.getByRole('button', { name: 'Upload Attendance' });
    this.filterButton = page.getByRole('button', { name: 'Filter', exact: true });
  }

  async open() {
    await this.page.goto('/app/attendance/status', { waitUntil: 'domcontentloaded' });
    await expect(this.uploadButton).toBeVisible({ timeout: 120_000 });
    await pause(this.page, 1500);
  }

  /** From = To = date, Employee = name, then Filter. Returns the matching rows' texts. */
  async filter(date, name) {
    const pickers = this.page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(this.page, pickers.nth(0), date);
    await pickDate(this.page, pickers.nth(1), date);
    if (name) {
      await this.page.getByRole('combobox').first().click();
      await this.page.locator('[cmdk-item]').filter({ hasText: name }).first().click();
    }
    await this.filterButton.click();
    await pause(this.page, 3000);
    return this.page.locator('tbody tr').filter({ hasText: name || '' }).evaluateAll((rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  }

  /**
   * Upload Attendance › dates and branch › the branch's template (tester, 1-Dec-2026: "download the template, fill the
   * time; the data must be the real employee's ID and name"). Returns { file, name, text } and closes the dialog.
   */
  async downloadTemplate({ date, branch }) {
    await this.uploadButton.click();
    const dialog = this.page.locator('[role="dialog"]').filter({ hasText: 'Upload Attendance' }).last();
    await expect(dialog.getByText('Branch*')).toBeVisible({ timeout: 120_000 });
    await pickDate(this.page, dialog.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0), date);
    await pickDate(this.page, dialog.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), date);
    await dialog.getByRole('combobox').first().click();
    await this.page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${branch}\\s*$`) }).first().click();
    const link = dialog.getByText(/Download.*Template|Template/i).first();
    await expect(link).toBeVisible({ timeout: 30_000 });
    const [dl] = await Promise.all([this.page.waitForEvent('download', { timeout: 60_000 }), link.click()]);
    const path = await dl.path();
    const text = require('fs').readFileSync(path).toString('utf8').replace(/^﻿/, '');
    await this.closeDialog();
    return { file: path, name: dl.suggestedFilename(), text };
  }

  /** Opens Upload Attendance, sets dates first, then branch (OI-628), attaches the file.
   *  The app uploads as soon as the file is chosen ("Upload File" opens the file chooser
   *  and is disabled afterwards). Returns the messages shown. */
  async upload({ date, branch, file }) {
    await startToastLog(this.page);
    await this.uploadButton.click();
    const dialog = this.page.locator('[role="dialog"]').filter({ hasText: 'Upload Attendance' }).last();
    await expect(dialog.getByText('Branch*')).toBeVisible({ timeout: 120_000 });
    const pickers = dialog.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(this.page, pickers.nth(0), date);
    await pickDate(this.page, dialog.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), date);
    await dialog.getByRole('combobox').first().click();
    await this.page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${branch}\\s*$`) }).first().click();
    const mark = Date.now();
    // The file goes to POST …/upload (US13 /v4/upload, US3 /api/upload) as soon as it is chosen; US13 can take minutes to answer.
    // Writes only: on US3 the attendance status read is a POST too (remote_status/attendance_report, utils/api.js)
    const response = this.page.waitForResponse((r) => isWriteRequest(r.request()) && /(upload|attendance)/i.test(r.url()), { timeout: 240_000 }).catch(() => null);
    await dialog.locator('input[type=file]').setInputFiles(file);
    const uploadButton = dialog.getByRole('button', { name: 'Upload File' });
    await pause(this.page, 1500);
    if (await uploadButton.isEnabled().catch(() => false)) await uploadButton.click();   // older builds: explicit click
    const res = await response;
    const toasts = await toastsSince(this.page, mark, 30_000, /upload|error|column|employee|check/i);
    await pause(this.page, 1500);
    const inDialog = (await dialog.isVisible().catch(() => false)) ? (await dialog.innerText().catch(() => '')) : '';
    const rowError = (inDialog.match(/(Employee ID is wrong|CheckOut is Less than CheckIn|Column not contain[^\n]*|[^\n]*error[^\n]*)/i) || [''])[0];
    return {
      toast: toasts.join(' / '),
      rowError,
      status: res ? res.status() : 0,
      api: res ? `${res.request().method()} ${new URL(res.url()).pathname.replace(/[0-9a-f-]{36}/g, '<id>')} → ${res.status()}` : 'no upload request seen',
      dialogOpen: await dialog.isVisible().catch(() => false),
    };
  }

  async closeDialog() {
    const close = this.page.locator('[role="dialog"]').getByRole('button', { name: 'Close' }).first();
    if (await close.count() && await close.isVisible()) await close.click();
    await this.page.keyboard.press('Escape').catch(() => {});
  }
}

module.exports = { CheckInPage, TodaysAttendancePage, AttendanceStatusPage, toastText, waitForToast };


