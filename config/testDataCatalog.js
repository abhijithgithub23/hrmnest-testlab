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
  // Levels of Approval switched ON = Supervisor + HR, both locked (KB: Leave Builder; Owner = HR = Admin for now) —
  // a leave goes Supervisor → HR (N57); HR's approval is final and can skip a pending supervisor (N56) (2-Dec-2026)
  // every branch: the applicant is the tester's own Run-as employee, whatever their branch
  'Two-level leave type': { kind: 'leaveType', qaName: 'QA Two Level All', unit: 'days', amount: 20, levels: true },
  // a Day-based leave type of the organisation (2-Dec-2026: never a fixed name): the tester's Test Data "Leave type",
  // else the first Days policy with leaves on Organization > Leave Policy; its "Total No Of Leaves"; the list's last type
  'Leave type': { kind: 'read', read: 'orgLeaveType' },
  'Leave type entitlement': { kind: 'read', read: 'orgLeaveTypeEntitlement' },
  'Last leave type': { kind: 'read', read: 'lastLeaveType' },

  // ---- QA employees (PERMANENT: created only after the tester confirms the run) ----
  'Fixed employee': { kind: 'employee', qaName: 'QA Fixed', role: 'Fixed', shiftType: 'Fixed', branch: 'IST branch', workingHours: 'IST night working hours',
    leaveTypes: ['Hours leave type (IST)', 'Days leave type (IST)', 'Advanced days leave type'] },
  'Variable employee': { kind: 'employee', qaName: 'QA Variable', role: 'Variable', shiftType: 'Variable', branch: 'IST branch',
    leaveTypes: ['Hours leave type (IST)', 'Days leave type (IST)'] },
  'PST employee': { kind: 'employee', qaName: 'QA PSTDay', role: 'PST', shiftType: 'Fixed', branch: 'PST branch', workingHours: 'PST day working hours' },
  'Night employee (BKK)': { kind: 'employee', qaName: 'QA NightBKK', role: 'Night', shiftType: 'Fixed', branch: 'BKK branch', workingHours: 'BKK night working hours' },
  'Hours-policy employee': { kind: 'employee', qaName: 'QA HoursPolicy', role: 'Hours-policy', shiftType: 'Fixed', branch: 'UK branch', workingHours: 'UK day working hours',
    leaveTypes: ['Hours leave type (weekly)', 'Days leave type'] },
  // approval chains (tester, 2-Dec-2026: "don't create — the tester will add the credentials"): the Supervisor is
  // one of the tester's own saved logins (My HRMNest logins) in the run's organisation — the one whose HRMNest role
  // is Reporting Manager / Supervisor, or the name written as "Supervisor" in the tester's test data. Never created.
  // The applicant is the Run-as Employee; their Supervisor in HRMNest must be that person (Supervisor = Reporting Manager, N1).
  'Supervisor': { kind: 'login', role: 'Reporting Manager' },
  // more people the tester adds once (Runs › Run as › Additional logins), never created by a case (2-Dec-2026).
  // pickOnly: not found by its role — only the login the tester picks.
  'Second organisation Admin': { kind: 'login', role: 'Admin of ANOTHER organisation on the same server', pickOnly: true },
  'Second employee': { kind: 'login', role: 'Employee (a second one, same organisation, not reporting to the Supervisor)', pickOnly: true },
  'No-hours employee': { kind: 'login', role: 'Employee with no own Working hour (same organisation)', pickOnly: true },
  'Fixed employee ID': { kind: 'field', of: 'Fixed employee', read: 'employeeId' },
  'Hours-policy employee first name': { kind: 'field', of: 'Hours-policy employee', read: 'firstName' },
  'Hours-policy employee day hours': { kind: 'field', of: 'UK day working hours', read: 'hoursDecimal' },
  'Hours-policy employee balance': { kind: 'field', of: 'Hours-policy employee', read: 'balance', leaveType: 'Hours leave type (weekly)' },
  'Hours-policy employee balance after one day': { kind: 'field', of: 'Hours-policy employee', read: 'balanceMinusDays', days: 1 },
  'Hours-policy employee 3-day hours': { kind: 'field', of: 'UK day working hours', read: 'hoursTimes', times: 3 },
  'Hours-policy employee balance after 3 days': { kind: 'field', of: 'Hours-policy employee', read: 'balanceMinusDays', days: 3 },
  'Hours-policy employee leave balance': { kind: 'field', of: 'Hours-policy employee', read: 'balance', leaveType: 'Leave type' },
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

  // ---- leave-policy test employees (HRMNest Leave Policy Test Cases v4, Test Data sheet; 2-Dec-2026) ----
  // PERMANENT QA employees with the FIXED joining / confirmation dates the leave cases' expected figures depend on.
  // In the Run-as Employee's branch, so the leave types a case creates (branch = {data:Run-as employee branch}) reach them.
  // Supervisor "Not Applicable": they are read on Leave Balance / the Leave Ledger by Admin, never signed in as.
  'Dana': { kind: 'employee', qaName: 'QA LP Dana', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', gender: 'Female', joinDate: '2026-08-05', confirmDate: '2027-02-05' },
  'Chris': { kind: 'employee', qaName: 'QA LP Chris', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', gender: 'Male', joinDate: '2026-09-01' },
  'Bella': { kind: 'employee', qaName: 'QA LP Bella', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', gender: 'Female', joinDate: '2026-09-15' },
  'Evan': { kind: 'employee', qaName: 'QA LP Evan', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', gender: 'Male', joinDate: '2026-01-01' },
  'Combo': { kind: 'employee', qaName: 'QA LP Combo', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-08-20', confirmDate: '2026-10-05' },
  'Lifecycle A': { kind: 'employee', qaName: 'QA LP LifecycleA', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-08-05', confirmDate: '2027-02-05' },
  'Long-server': { kind: 'employee', qaName: 'QA LP LongServer', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2016-11-01' },
  'Joiner 31-Jan': { kind: 'employee', qaName: 'QA LP Join0131', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-01-31' },
  'Joiner 15-Mar': { kind: 'employee', qaName: 'QA LP Join0315', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-03-15' },
  'Joiner 20-Jun': { kind: 'employee', qaName: 'QA LP Join0620', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-06-20' },
  'Joiner 20-Aug': { kind: 'employee', qaName: 'QA LP Join0820', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-08-20' },
  'Joiner 10-Oct': { kind: 'employee', qaName: 'QA LP Join1010', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-10-10' },
  'Joiner 14-Oct': { kind: 'employee', qaName: 'QA LP Join1014', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-10-14' },
  'Joiner 15-Oct': { kind: 'employee', qaName: 'QA LP Join1015', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-10-15' },

  // ---- hourly-leave test employees (same workbook, block "Hourly leave employees") ----
  // Their own Working hour decides the hours a leave day costs; the expected hours depend on it.
  'H-FIX8 working hours': { kind: 'workingHours', qaName: 'QA LP H-FIX8 0900-1700', start: '09:00', end: '17:00' },
  'H-FIX9 working hours': { kind: 'workingHours', qaName: 'QA LP H-FIX9 0900-1800', start: '09:00', end: '18:00' },
  'H-FIX37 working hours': { kind: 'workingHours', qaName: 'QA LP H-FIX37 0900-1630', start: '09:00', end: '16:30' },
  'H-PT working hours': { kind: 'workingHours', qaName: 'QA LP H-PT 0900-1300', start: '09:00', end: '13:00' },
  // joined 01-Jan-2026 (2-Dec-2026): a fixed joining date makes the n-th monthly credit predictable (LP-HAC-13)
  'H-FIX8': { kind: 'employee', qaName: 'QA LP HFIX8', role: 'Hourly', shiftType: 'Fixed', branch: 'Run-as employee branch', workingHours: 'H-FIX8 working hours', joinDate: '2026-01-01' },
  'H-FIX9': { kind: 'employee', qaName: 'QA LP HFIX9', role: 'Hourly', shiftType: 'Fixed', branch: 'Run-as employee branch', workingHours: 'H-FIX9 working hours' },
  'H-FIX37': { kind: 'employee', qaName: 'QA LP HFIX37', role: 'Hourly', shiftType: 'Fixed', branch: 'Run-as employee branch', workingHours: 'H-FIX37 working hours' },
  'H-PT': { kind: 'employee', qaName: 'QA LP HPT', role: 'Hourly', shiftType: 'Fixed', branch: 'Run-as employee branch', workingHours: 'H-PT working hours' },
  // day-cost cases LP-HDC-03 / -04 / -25: a Fixed employee with these exact working hours
  'H-FIX 0730-1515 working hours': { kind: 'workingHours', qaName: 'QA LP 0730-1515', start: '07:30', end: '15:15' },
  'H-FIX 2200-0600 working hours': { kind: 'workingHours', qaName: 'QA LP 2200-0600', start: '22:00', end: '06:00' },
  'H-FIX 0900-1620 working hours': { kind: 'workingHours', qaName: 'QA LP 0900-1620', start: '09:00', end: '16:20' },
  'H-FIX 0730-1515': { kind: 'employee', qaName: 'QA LP H0730', role: 'Hourly', shiftType: 'Fixed', branch: 'Run-as employee branch', workingHours: 'H-FIX 0730-1515 working hours' },
  'H-FIX 2200-0600': { kind: 'employee', qaName: 'QA LP H2200', role: 'Hourly', shiftType: 'Fixed', branch: 'Run-as employee branch', workingHours: 'H-FIX 2200-0600 working hours' },
  'H-FIX 0900-1620': { kind: 'employee', qaName: 'QA LP H0900', role: 'Hourly', shiftType: 'Fixed', branch: 'Run-as employee branch', workingHours: 'H-FIX 0900-1620 working hours' },

  // ---- leave cases, round 5 (tester, 2-Dec-2026: "if there is no proper test data you can create them in the
  // tenant … do not hard code anything") — QA branches, holiday branches and employees without a Working hour.
  // Holidays themselves are added and removed by each case's own steps (Organization › Holiday Policy).
  'Joiner 05-Jan': { kind: 'employee', qaName: 'QA LP Join0105', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-01-05' },
  // zone 'own' = the time zone of the tester's own branch, read in the run (2-Dec-2026: nothing fixed)
  'Holiday branch A': { kind: 'branch', qaName: 'QA LP Holidays A', zone: 'own' },
  'Holiday branch B': { kind: 'branch', qaName: 'QA LP Holidays B', zone: 'own' },
  'Empty branch': { kind: 'branch', qaName: 'QA LP Empty', zone: 'own' },   // never given an employee
  'No-default branch': { kind: 'branch', qaName: 'QA LP NoDefault', zone: 'own' },
  'H-BR working hours': { kind: 'workingHours', qaName: 'QA LP H-BR 0800-1630', start: '08:00', end: '16:30' },
  'H-BR branch': { kind: 'branch', qaName: 'QA LP H-BR Branch', zone: 'own', defaultWorkingHours: 'H-BR working hours' },
  'DH employee A': { kind: 'employee', qaName: 'QA LP DHA', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Holiday branch A', gender: 'Female', joinDate: '2026-01-01' },
  'DH employee B': { kind: 'employee', qaName: 'QA LP DHB', role: 'Leave joiner', shiftType: 'Fixed', branch: 'Holiday branch B', gender: 'Male', joinDate: '2026-01-01' },
  'H-BR': { kind: 'employee', qaName: 'QA LP HBR', role: 'Hourly', shiftType: 'Fixed', branch: 'H-BR branch' },              // no Working hour
  'H-NONE': { kind: 'employee', qaName: 'QA LP HNONE', role: 'Hourly', shiftType: 'Fixed', branch: 'No-default branch' },    // no Working hour
  'H-ORG': { kind: 'employee', qaName: 'QA LP HORG', role: 'Hourly', shiftType: 'Fixed', branch: 'No-default branch' },      // no Working hour
  // QA employees for the exit / disable cases — exit dates and Disable are only ever set on these, never on a real login
  'Leaver B': { kind: 'employee', qaName: 'QA LP LeaverB', role: 'Leaver', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-01-01' },
  'Leaver C': { kind: 'employee', qaName: 'QA LP LeaverC', role: 'Leaver', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-01-01' },
  'Leaver D': { kind: 'employee', qaName: 'QA LP LeaverD', role: 'Leaver', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-01-01' },
  'Mover': { kind: 'employee', qaName: 'QA LP Mover', role: 'Leaver', shiftType: 'Fixed', branch: 'Run-as employee branch', joinDate: '2026-01-01' },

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
  // the Run-as Employee login's own facts and other existing data, read from HRMNest in the run (2-Dec-2026)
  'Run-as employee ID': { kind: 'read', read: 'runAsEmployeeId' },
  'Run-as employee branch': { kind: 'read', read: 'runAsEmployeeBranch' },
  'Run-as employee weekend day': { kind: 'read', read: 'runAsEmployeeWeekendDay' },
  'Disabled QA employee': { kind: 'read', read: 'disabledQaEmployee' },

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
  'Variable auto-close Unapproved day (row)'];   // a QA employee on the Disabled tab (TC-RGN-029); employees are never disabled by a run
for (const n of HISTORY) if (!CATALOG[n]) CATALOG[n] = { kind: 'history' };

const byLower = new Map(Object.entries(CATALOG).map(([k, v]) => [k.toLowerCase(), { name: k, ...v }]));
/** The requirement of a data name (case-insensitive); unknown names are history (cannot be created). */
function requirementOf(name) { return byLower.get(String(name).trim().toLowerCase()) || { name, kind: 'history' }; }

/** The names an item depends on (must be resolved first). */
function dependenciesOf(req) {
  const d = [];
  if (req.branch) d.push(req.branch);
  if (req.workingHours) d.push(req.workingHours);
  if (req.defaultWorkingHours) d.push(req.defaultWorkingHours);
  for (const l of req.leaveTypes || []) d.push(l);
  if (req.supervisor) d.push(req.supervisor);   // the supervisor exists before the employee who reports to them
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
