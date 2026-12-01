// ------------------------------------------------------------------
// On-demand test data (tester, 1-Dec-2026): "create only what's missing, only when a test case needs it".
// A written case names its data as {data:Name}. This catalog says, for every Name, WHAT it must be — so a run
// can (1) find it in the tester's mapping for this server + organisation, (2) check it still exists in the
// tenant and matches, (3) reuse it, or (4) create only that item (and its missing dependencies), then save it.
//
// kinds
//   branch        a branch with a time zone                       creatable
//   workingHours  a working-hours entry (start–end)               creatable
//   shift         a shift definition (start–end, branch)          creatable
//   leaveType     a leave type (unit, amount, branch limits …)    creatable
//   employee      a QA employee with its own login                creatable — PERMANENT, only after the pre-run confirmation
//   rosterDay     a day on an employee's roster, counted from the run day (allocations)   creatable
//   field         a value read from another item (an employee's ID, a date as Leave Status shows it …)
//   read          a value read from the organisation (General Info minutes, Casual entitlement …) — never changed
//   login         comes from the tester's own Run-as logins (never stored)
//   history       past data that cannot be created now (an old employee, a past check-in …) — the case reports
//                 a test-data issue when the tester's mapping has no value
// Nothing in the organisation is ever edited: an item that exists but does not match is left alone and a new
// QA item is created next to it.
// ------------------------------------------------------------------

/** Items are QA-named; a creation adds a short unique suffix only when the plain name is already taken. */
const CATALOG = {
  // ---- branches ----
  'IST branch': { kind: 'branch', qaName: 'QA IST', zone: { offset: '+05:30', label: /UTC\+05:30/ } },
  'UK branch': { kind: 'branch', qaName: 'QA UK', zone: { named: 'Europe/London', label: /London/ } },
  'PST branch': { kind: 'branch', qaName: 'QA PST', zone: { offset: '-08:00', label: /UTC-08:00/ } },
  'BKK branch': { kind: 'branch', qaName: 'QA BKK', zone: { offset: '+07:00', label: /UTC\+07:00/ } },
  'BKK branch zone label': { kind: 'field', of: 'BKK branch', read: 'zoneLabel' },
  'IST employees search': { kind: 'field', of: 'IST branch', read: 'name' },

  // ---- working hours ----
  'IST night working hours': { kind: 'workingHours', qaName: 'QA IST Night 2300-0100', start: '23:00', end: '01:00' },
  'IST night working hours search': { kind: 'field', of: 'IST night working hours', read: 'namePrefix', words: 3 },
  'UK day working hours': { kind: 'workingHours', qaName: 'QA UK Day 1430-1450', start: '14:30', end: '14:50' },
  'UK night working hours': { kind: 'workingHours', qaName: 'QA UK Night 22-06', start: '22:00', end: '06:00' },
  'UK evening working hours': { kind: 'workingHours', qaName: 'QA UK Eve 0020-0040', start: '00:20', end: '00:40' },
  'UK late working hours': { kind: 'workingHours', qaName: 'QA UK Late', start: '20:00', end: '22:00' },
  'UK working hours search': { kind: 'field', of: 'UK day working hours', read: 'namePrefix', words: 2 },
  'PST day working hours': { kind: 'workingHours', qaName: 'QA PST Day 2230-2315', start: '22:30', end: '23:15' },
  'PST day working hours search': { kind: 'field', of: 'PST day working hours', read: 'namePrefix', words: 3 },
  'BKK night working hours': { kind: 'workingHours', qaName: 'QA BKK Night 2350-0020', start: '23:50', end: '00:20' },
  'BKK night working hours search': { kind: 'field', of: 'BKK night working hours', read: 'namePrefix', words: 3 },
  'Fixed employee working hours start': { kind: 'field', of: 'IST night working hours', read: 'start' },
  'Fixed employee 15-minute window start': { kind: 'field', of: 'IST night working hours', read: 'startMinus15' },

  // ---- shifts ----
  'IST morning shift': { kind: 'shift', qaName: 'QA IST Morning', start: '09:00', end: '11:00', branch: 'IST branch' },
  'IST morning shift start': { kind: 'field', of: 'IST morning shift', read: 'start' },
  'IST evening shift': { kind: 'shift', qaName: 'QA IST Evening', start: '18:00', end: '20:00', branch: 'IST branch' },
  'IST night shift': { kind: 'shift', qaName: 'QA IST Night Shift', start: '23:00', end: '01:00', branch: 'IST branch' },
  'UK early shift': { kind: 'shift', qaName: 'QA UK Early', start: '06:00', end: '08:00', branch: 'UK branch' },

  // ---- leave types (amounts the cases' expected results are written for) ----
  'Hours leave type (IST)': { kind: 'leaveType', qaName: 'QA IST Hours', unit: 'hours', amount: 40, branch: 'IST branch' },
  'Hours leave type (IST, past days)': { kind: 'leaveType', qaName: 'QA IST Hours Past', unit: 'hours', amount: 40, branch: 'IST branch', pastDays: true },
  'Days leave type (IST)': { kind: 'leaveType', qaName: 'QA IST Days 5', unit: 'days', amount: 5, branch: 'IST branch' },
  'Hours leave type (weekly)': { kind: 'leaveType', qaName: 'QA Hours Weeks', unit: 'hours', weeksOfContract: true },
  'Days leave type': { kind: 'leaveType', qaName: 'QA Days 5', unit: 'days', amount: 5 },
  'Days leave type (3)': { kind: 'leaveType', qaName: 'QA Reg Days 3', unit: 'days', amount: 3, branch: 'IST branch' },
  'Advanced days leave type': { kind: 'leaveType', qaName: 'QA Reg Adv Days', unit: 'days', amount: 6, advanced: true },
  'Overnight control leave type': { kind: 'leaveType', qaName: 'QA IST Overnight Ctrl', unit: 'days', amount: 1, branch: 'IST branch' },
  // HRMNest adds "Casual Leave" (CL1, 12 a year) and "Sick Leave" to every NEW organisation (add_default_leaves,
  // hrmnest_api_organization.erl, branch origin/QA), so it is the default when the tester has no value; an
  // organisation may have renamed, removed or let it expire (one year after the organisation was created)
  'Casual leave type': { kind: 'read', read: 'casualLeaveType', hrmnestDefault: 'Casual Leave',
    note: 'a days leave type the Run-as employee can apply for' },
  'Casual leave entitlement': { kind: 'read', read: 'casualLeaveEntitlement' },

  // ---- QA employees (PERMANENT: created only after the tester confirms the run) ----
  'Fixed employee': { kind: 'employee', qaName: 'QA Fixed', role: 'Fixed', shiftType: 'Fixed', branch: 'IST branch', workingHours: 'IST night working hours',
    leaveTypes: ['Hours leave type (IST)', 'Days leave type (IST)', 'Advanced days leave type'] },
  'Variable employee': { kind: 'employee', qaName: 'QA Variable', role: 'Variable', shiftType: 'Variable', branch: 'IST branch',
    leaveTypes: ['Hours leave type (IST)', 'Days leave type (IST)'] },
  'PST employee': { kind: 'employee', qaName: 'QA PSTDay', role: 'PST', shiftType: 'Fixed', branch: 'PST branch', workingHours: 'PST day working hours' },
  'Night employee (BKK)': { kind: 'employee', qaName: 'QA NightBKK', role: 'Night', shiftType: 'Fixed', branch: 'BKK branch', workingHours: 'BKK night working hours' },
  'Hours-policy employee': { kind: 'employee', qaName: 'QA HoursPolicy', role: 'Hours-policy', shiftType: 'Fixed', branch: 'UK branch', workingHours: 'UK day working hours',
    leaveTypes: ['Hours leave type (weekly)', 'Days leave type'] },
  'Fixed employee ID': { kind: 'field', of: 'Fixed employee', read: 'employeeId' },
  'Hours-policy employee first name': { kind: 'field', of: 'Hours-policy employee', read: 'firstName' },
  'Hours-policy employee day hours': { kind: 'field', of: 'UK day working hours', read: 'hoursDecimal' },
  'Hours-policy employee balance': { kind: 'field', of: 'Hours-policy employee', read: 'balance', leaveType: 'Hours leave type (weekly)' },
  'Hours-policy employee balance after one day': { kind: 'field', of: 'Hours-policy employee', read: 'balanceMinusDays', days: 1 },
  'Hours-policy employee 3-day hours': { kind: 'field', of: 'UK day working hours', read: 'hoursTimes', times: 3 },
  'Hours-policy employee balance after 3 days': { kind: 'field', of: 'Hours-policy employee', read: 'balanceMinusDays', days: 3 },
  'Hours-policy employee casual balance': { kind: 'field', of: 'Hours-policy employee', read: 'balance', leaveType: 'Casual leave type' },
  'Hours-policy employee days-type balance': { kind: 'field', of: 'Hours-policy employee', read: 'balance', leaveType: 'Days leave type' },
  'Hours-policy employee total days balance': { kind: 'field', of: 'Hours-policy employee', read: 'totalDaysBalance' },
  'Run-as employee weekly-hours balance': { kind: 'history' },
  'Run-as employee day hours': { kind: 'history' },

  // ---- roster days of the Variable employee (allocations, counted from the run day) ----
  'Variable one-shift day': { kind: 'rosterDay', employee: 'Variable employee', daysAhead: 6, shifts: ['IST evening shift'] },
  'Variable one-shift day (row)': { kind: 'field', of: 'Variable one-shift day', read: 'dateText' },
  'Variable two-shift day': { kind: 'rosterDay', employee: 'Variable employee', daysAhead: 8, shifts: ['IST morning shift', 'IST night shift'] },
  'Variable two-shift day (row)': { kind: 'field', of: 'Variable two-shift day', read: 'dateText' },
  'Variable overnight day': { kind: 'rosterDay', employee: 'Variable employee', daysAhead: 10, shifts: ['IST night shift'] },
  'Variable day after overnight': { kind: 'rosterDay', employee: 'Variable employee', daysAhead: 11, shifts: ['IST morning shift'] },
  'Variable off day': { kind: 'rosterDay', employee: 'Variable employee', daysAhead: 7, shifts: [] },
  'Variable unrostered day': { kind: 'rosterDay', employee: 'Variable employee', daysAhead: 12, shifts: [], unrostered: true },
  'Variable unrostered day (row)': { kind: 'field', of: 'Variable unrostered day', read: 'dateText' },
  'Variable day past roster': { kind: 'rosterDay', employee: 'Variable employee', daysAhead: 26, shifts: [], unrostered: true },
  'Fixed employee allocated day': { kind: 'rosterDay', employee: 'Fixed employee', daysAhead: 9, shifts: ['IST morning shift'] },
  'Hours-policy employee allocated day': { kind: 'rosterDay', employee: 'Hours-policy employee', daysAhead: 9, shifts: ['IST morning shift'] },

  // ---- read from the organisation (never changed) ----
  'Org early check-in minutes': { kind: 'read', read: 'generalInfoEarlyMinutes' },
  'Org check-out grace minutes': { kind: 'read', read: 'generalInfoGraceMinutes' },
  'Max contract hours': { kind: 'read', read: 'maxContractHours' },
  'Above max contract hours': { kind: 'field', of: 'Max contract hours', read: 'plusOne' },
  'Project ID prefix': { kind: 'read', read: 'projectIdPrefix' },
  "Admin's branch": { kind: 'read', read: 'adminBranch' },
  "Admin's branch offset": { kind: 'field', of: "Admin's branch", read: 'zoneOffset' },
  "Admin's branch zone label": { kind: 'field', of: "Admin's branch", read: 'zoneLabel' },
  "Admin's branch zone (form)": { kind: 'field', of: "Admin's branch", read: 'zoneOption' },
  "Admin's employee ID": { kind: 'read', read: 'adminEmployeeId' },

  // ---- the organisation's own QA data, for the coded specs (utils/orgData.js, 1-Dec-2026) ----
  // Found in the tester's test data for the run's organisation (or the spec's old .env key); never created here.
  'QA branch': { kind: 'read', read: 'qaBranch', note: 'the QA branch where your QA employees work' },
  'QA job type': { kind: 'read', read: 'qaJobType', note: 'job type new QA employees are added with' },
  'QA designation': { kind: 'read', read: 'qaDesignation', note: 'designation new QA employees are added with' },
  'QA department': { kind: 'read', read: 'qaDepartment', note: 'department new QA employees are added with' },
  'QA shift': { kind: 'read', read: 'qaShift', note: 'QA day shift, 09:00–18:00, non-expiring, with open spots; the Run-as employee can be allocated to it' },
  'QA night shift': { kind: 'read', read: 'qaNightShift', note: 'QA night shift, 22:00–06:00' },
  'QA Auto employee': { kind: 'read', read: 'qaAutoEmployee', note: 'the name of the QA employee whose login is E2E_QA_AUTO_EMPLOYEE_USER' },

  // facts about the Run-as Employee (config/environments.js employeeFact); the name comes from the chosen login
  'Run-as employee branch': { kind: 'read', read: 'runAsBranch', note: "the Run-as employee's branch" },
  'Run-as employee department': { kind: 'read', read: 'runAsDepartment', note: "the Run-as employee's department" },
  'Run-as employee designation': { kind: 'read', read: 'runAsDesignation', note: "the Run-as employee's designation" },
  'Run-as employee gender': { kind: 'read', read: 'runAsGender', note: "the Run-as employee's gender" },
  'Run-as employee ID': { kind: 'read', read: 'runAsId', note: "the Run-as employee's Employee ID" },
  'Run-as employee job type': { kind: 'read', read: 'runAsJobType', note: "the Run-as employee's job type" },

  // ---- from the tester's own Run-as logins ----
  'Run-as employee name': { kind: 'login', role: 'Employee' },
  "Admin's employee name": { kind: 'login', role: 'Admin' },
};

/** Past data: cannot be created now. Any name not listed above is treated the same way (safe default). */
const HISTORY = ['Legacy employee', 'Legacy working hours', 'Legacy working hours start', 'Legacy working hours end', 'Rotation pattern',
  'Attendance policy', 'Attendance policy type', 'Attendance policy 1st date', 'Attendance policy 2nd date',
  "Admin's past attendance day", "Admin's past check-in time", 'Hours-policy employee past attendance day', 'Hours-policy employee past check-in time',
  'Hours-policy employee hours-leave row', 'Hours-policy employee hours-leave amount', 'Hours-policy employee days-leave row',
  'Overnight missing-punch day (row)', 'Variable overnight auto-close day (row)', 'Variable overnight auto-close next day (row)',
  'Variable auto-close Unapproved day (row)',
  'Disabled QA employee'];   // a QA employee on the Disabled tab (TC-RGN-029); employees are never disabled by a run
for (const n of HISTORY) if (!CATALOG[n]) CATALOG[n] = { kind: 'history' };

const byLower = new Map(Object.entries(CATALOG).map(([k, v]) => [k.toLowerCase(), { name: k, ...v }]));
/** The requirement of a data name (case-insensitive); unknown names are history (cannot be created). */
function requirementOf(name) { return byLower.get(String(name).trim().toLowerCase()) || { name, kind: 'history' }; }

/** The names an item depends on (must be resolved first). */
function dependenciesOf(req) {
  const d = [];
  if (req.branch) d.push(req.branch);
  if (req.workingHours) d.push(req.workingHours);
  for (const l of req.leaveTypes || []) d.push(l);
  if (req.employee) d.push(req.employee);
  for (const s of req.shifts || []) d.push(s);
  if (req.of) d.push(req.of);
  if (req.leaveType) d.push(req.leaveType);
  return d;
}

/** All names needed to resolve `names`, dependencies first (each once). */
function resolutionOrder(names) {
  const out = []; const seen = new Set();
  const visit = (n, depth = 0) => {
    const req = requirementOf(n); const key = req.name.toLowerCase();
    if (seen.has(key) || depth > 20) return;
    seen.add(key);
    for (const d of dependenciesOf(req)) visit(d, depth + 1);
    out.push(req.name);
  };
  for (const n of names) visit(n);
  return out;
}

const CREATABLE = new Set(['branch', 'workingHours', 'shift', 'leaveType', 'employee', 'rosterDay']);
/**
 * What a run may have to create for these names, given the tester's current mapping (lower-case name → value):
 * { create: [{ name, kind }], employees: [names], blocked: [history names without a value] }. Used for the
 * pre-run confirmation ("This run may create 1 QA employee …") — the run itself still checks the tenant.
 */
function planFor(names, mapping = {}) {
  const has = (n) => Object.prototype.hasOwnProperty.call(mapping, n.toLowerCase()) && String(mapping[n.toLowerCase()]).trim() !== '';
  const create = []; const blocked = [];
  for (const n of resolutionOrder(names)) {
    const req = requirementOf(n);
    if (req.kind === 'login' || has(n)) continue;
    if (CREATABLE.has(req.kind)) create.push({ name: req.name, kind: req.kind });
    else if (req.kind === 'history') blocked.push(req.name);
  }
  return { create, employees: create.filter((c) => c.kind === 'employee').map((c) => c.name), blocked };
}

module.exports = { CATALOG, requirementOf, dependenciesOf, resolutionOrder, planFor, CREATABLE };
