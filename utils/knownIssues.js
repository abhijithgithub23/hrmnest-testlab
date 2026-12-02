// ------------------------------------------------------------------
// Product defects the suite already knows about (moved from HRMNest Sanity).
// A test that hits one is marked as an expected failure: the run summary lists it
// as "Known defect" instead of a new failure, and says so when the defect no longer
// shows up (it may be fixed: then remove the entry here). Reference the D-number
// (and ADO id) from the KB's defect list, or say it is not raised yet, with the date found.
//
// Call expectKnownIssue('name') right before the check that hits the defect, never at
// the start of a test, so a failure in the steps before it is still reported as a failure.
// ------------------------------------------------------------------
const { test } = require('@playwright/test');

const KNOWN_ISSUES = {
  calendarMissesHolidays: 'D-30: the Leave Calendar does not mark company holidays and weekends (rule N14)',
  duplicateHolidayAllowed:
    'NOT YET RAISED (found 14-Oct-2026, build 3.7.8): the same holiday date can be added twice for the same branch (rule N9; N208, 28-Oct-2026: it must be refused with "A holiday already exists on this date for this branch.")',
  duplicateLeaveCodeAllowed:
    'CANDIDATE, NOT YET RAISED (found 29-Oct-2026 on an earlier test organisation, build 3.7.11; REG-LP-005, rule N223 of 28-Oct-2026 applied to US13 by Adharsh 29-Oct-2026): a second leave type whose code is an existing code in lower case (PWWAL1 / pwwal1) is saved instead of refused with "A leave type with this code already exists." (an exact-case duplicate is not checked separately)',
  accrualNotCredited:
    'D-01 "Accrued leave never appears on the Leave Balance screen" (live KB; overlaps ADO 7468, 7903, 8874, 8912; ruling N141, 27-Oct-2026: a saved policy must reach Leave Balance immediately, the delay is a defect). Confirmed as a defect by Adharsh 26-Oct-2026 (seen 14-Oct on the Netstratum tenant and 15-Oct-2026 on an earlier test organisation, build 3.7.9): a new Advanced policy (yearly 12 on 1 Jan, prorated by effective months, in-audience by branch/designation/department, visible) is never credited to the employee, not even after an hour, so it never appears on Leave Balance. The team\'s own "PW Sanity Accrual test" policy shows the same on 26-Oct-2026 (build 3.7.10): neither policy is on the Leave Balance of dhanya mary, sudha metha or Meera k. On 27-Oct-2026 (build 3.7.11) a third one, "PW Sanity HR Chain" (100 a year, not prorated, branch Goa), was still not credited to sudha metha after 47 minutes; uncredited Advanced types are not offered on Apply Leave. The server saves every new Advanced policy with Opening Balance on and Max Balance 0 (Nishla to say whether that blocks crediting). The 2024 policy "US!3 Advance" (no accrual) is credited',
  managerCannotApprove:
    "CANDIDATE, NOT YET RAISED (found 15-Oct-2026 on an earlier test organisation, build 3.7.9): a Reporting Manager cannot approve a subordinate's leave: their Leave Status shows no row tagged \"Sub\" with Approve / Reject for it (ruling N131 of 20-Oct-2026: a supervisor sees own leaves plus subordinates' leaves tagged Sub with Approve / Reject; N1: a Reporting Manager approves their subordinates' leave)",
  exceedBalanceNotBlocked: "D-39: Exceed Leave Balance = Don't Allow is saved but not enforced; the balance goes negative (rule N8)",
  lopShowsApproved:
    'CANDIDATE, NOT YET RAISED (found 16-Oct-2026 on an earlier test organisation, build 3.7.9): marking an Unapproved day as Loss of Pay or Absconding answers "Leave Approved!" and lists the day with the status "Approved"; only the Loss of pay / Absconding filters and an LOP tag tell it apart. Decision of 21-Oct-2026 (Adharsh): treated as a defect, as the Basic Sanity workbook expects distinct statuses; the Regression workbook\'s "intended" ruling (N96, N109) is not followed',
  duplicateDesignationAllowed:
    'ADO 10528 "Duplicate Designation Creation Is Allowed": a second designation with the same name is saved (ruling N113, 20-Oct-2026: duplicate Designation / Department / Job Type names must show an error)',
  duplicateBranchAllowed:
    'NOT YET RAISED (Nishla raises it in ADO; ruling N112, 20-Oct-2026): a second branch with the same name is saved instead of refused with an error',
  visibleToEmployeeNotFlagged:
    'CANDIDATE, NOT YET RAISED (observed 20-Oct-2026 on US13 by the testers and by the suite): a blank Basic Leave Builder submit marks every mandatory field except "Visible to Employee" (SAN-LP-003 expects all nine)',
  attendanceSavedWithoutCheckOut:
    'CANDIDATE, NOT YET RAISED (found 21-Oct-2026 on an earlier test organisation, build 3.7.9): "Not a Leave" saves an attendance record with only a Check-in Time, although Check-out Time is marked required (SRS VAL-2; SAN-LV-018 expects both times to be required)',
  unapprovedTileNotRecordCount:
    'CANDIDATE, NOT YET RAISED (found 21-Oct-2026 on an earlier test organisation, build 3.7.9): the dashboard tile "Unapproved Leaves (This Year)" shows 1 while the Leave Status Unapproved filter lists 45 records this year, all for one employee; it seems to count employees, not records (ruling N124: the tile equals the Unapproved rows of the current year)',
  assetHistoryUndefinedHolder:
    'CANDIDATE, NOT YET RAISED (DB-01, observed 16-Oct-2026 by the testers and 21-Oct-2026 by the suite, build 3.7.10): Asset History shows "undefined" under Assigned To for every in-stock period instead of "In stock" or the vendor',
  timesheetPreviousWeekDead:
    'ADO 10639: on the timesheet page the "<" chevron next to the week does nothing (the previous week should open)',
  pastLeaveCannotBeCancelled:
    'CANDIDATE, NOT YET RAISED (KD-04 / OBS-12 watch item, seen by the testers on 20-Oct-2026 and by the suite on 21-Oct-2026, build 3.7.10): the admin review of an approved leave dated in the past offers only Close and View Calendar, no Cancel (ruling Q-17: the Admin can cancel it)',
  lopDeductsHalfDay:
    'CANDIDATE, NOT YET RAISED (found 27-Oct-2026 on an earlier test organisation, build 3.7.11; treated as a defect by Adharsh the same day): Loss of Pay / Absconding on a 1-day Unapproved record deducts 0.5 from the selected balance (sudha metha, PW Sanity Chain: three actions added 1.5 days in all); build 3.7.10 deducted the full day (SAN-LV-027 / G-02: the No of Leaves of the record)',
  hrReachesRolesAndPermissions:
    'D-31 = ADO 9954 "An HR user can open Roles and Permissions and can therefore change their own permissions" (ruling N15 / P10, 23-Sep-2026). Seen by the suite 27-Oct-2026 on an earlier test organisation, build 3.7.11: an account with only the Employee and HR roles (Arun Gopi) has Roles and Permissions in the menu and opens it; the HR role in that organisation has "View Roles" ticked, but rule N15 says the screen is for Admin only',
  timeMachineOpensByAddress:
    'Ruling N15 / P10 (23-Sep-2026: HR must reach neither Time Machine nor Roles and Permissions; raised with D-31 = ADO 9954, whose title names only Roles and Permissions). Seen by the suite 27-Oct-2026 on an earlier test organisation, build 3.7.11: /app/timemachine opens for the HR account (Arun Gopi) when typed in the address bar, although it is not in the HR menu and no Time Machine permission exists to grant; the Reporting Manager is denied',
  lopCannotBeReversed:
    'CANDIDATE, NOT YET RAISED (seen by the testers on 20-Oct-2026 and by the suite on 21-Oct-2026, build 3.7.10): the admin review of a Loss of Pay or Absconding record made from an Unapproved day offers no Cancel (rulings Q-05 / Q-06: the Admin reverses them with Cancel)',
  negativeThresholdAccepted:
    'CANDIDATE, NOT YET RAISED (found 21-Oct-2026 on an earlier test organisation, build 3.7.10): the Create Attendance Policy form accepts a negative Full-Day Threshold (-10) and opens the Preview (ruling G-15: invalid thresholds are refused at step 1)',
  duplicateUnapprovedRecords:
    'CANDIDATE, NOT YET RAISED (found 21-Oct-2026 on an earlier test organisation, build 3.7.10): the attendance run created two Unapproved records for the same employee and day (a non-QA employee, 24-Sep-2026), so the Unapproved list repeats the row (SAN-LV-016 expects each record once)',
  arabicDigitsInLeaveReport:
    'CANDIDATE, NOT YET RAISED (found 16-Oct-2026 on an earlier test organisation, build 3.7.9, Chrome en-US): the Leave Report\'s Workforce Availability date column header is printed in Arabic-Indic digits ("١٦-١٠-٢٠٢٦" for 16-10-2026)',
};

/** Marks the rest of the current test as hitting a known product defect (an expected failure). */
function expectKnownIssue(issue) {
  if (!KNOWN_ISSUES[issue]) throw new Error(`Unknown known issue "${issue}": add it to utils/knownIssues.js`);
  test.fail(true, KNOWN_ISSUES[issue]);
}

module.exports = { KNOWN_ISSUES, expectKnownIssue };
