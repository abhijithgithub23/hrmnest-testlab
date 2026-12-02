// ------------------------------------------------------------------
// HRMNest date picker (react-day-picker): month + year drop-downs and
// day buttons labelled like "Wednesday, December 9th, 2026".
// pickDate(page, openerLocator, date) opens the calendar and clicks the day.
// ------------------------------------------------------------------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd']; const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** "December 9th, 2026" — the part of the day button's label we match on. */
function dayLabel(date) {
  return `${MONTHS[date.getMonth()]} ${ordinal(date.getDate())}, ${date.getFullYear()}`;
}

async function pickDate(page, opener, date) {
  // the box already shows this day (dd/mm/yyyy): leave it — on 3.7.19 clicking the chosen day again CLEARS it, which
  // emptied Apply Leave's Start Date and locked End Date (SAN-LV-005, 2-Dec-2026)
  const pad = (n) => String(n).padStart(2, '0');
  const shown = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
  if ((await opener.innerText().catch(() => '')).includes(shown)) return;
  await opener.click();
  const calendar = page.locator('[role="dialog"]').last();
  await calendar.waitFor();
  const selects = calendar.locator('select');
  if (await selects.count() >= 2) {
    await selects.nth(0).selectOption(String(date.getMonth()));   // month (0 = January)
    await selects.nth(1).selectOption(String(date.getFullYear()));
  }
  await calendar.locator(`button[aria-label*="${dayLabel(date)}"]`).first().click();
}

/**
 * Can this day be picked? Opens the calendar, goes to the month, reads the day button's disabled state and
 * closes the calendar again by clicking the opener (Escape could close the whole form around it).
 */
async function dateDisabled(page, opener, date) {
  await opener.click();
  const calendar = page.locator('[role="dialog"]').last();
  await calendar.waitFor();
  const selects = calendar.locator('select');
  if (await selects.count() >= 2) {
    await selects.nth(0).selectOption(String(date.getMonth()));
    await selects.nth(1).selectOption(String(date.getFullYear()));
  }
  const day = calendar.locator(`button[aria-label*="${dayLabel(date)}"]`).first();
  await day.waitFor({ timeout: 10_000 });
  const disabled = await day.isDisabled();
  await opener.click({ force: true }).catch(() => {});
  return disabled;
}

/** Date helpers for test data */
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); x.setHours(0, 0, 0, 0); return x; };
const isWeekday = (d) => d.getDay() >= 1 && d.getDay() <= 5;
/** How HRMNest lists dates in Leave Status, e.g. "Wed Dec 09 2026" */
const listFormat = (d) => d.toDateString();

module.exports = { pickDate, dateDisabled, dayLabel, addDays, isWeekday, listFormat, MONTHS };
