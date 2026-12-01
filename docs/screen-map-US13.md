# Screen map — US13 (build 3.7.19, 1-Dec-2026)

Read on US13 in the browser (Admin view), read only: forms were opened and closed without saving.
These are the names the step runner can use. "1st icon / 2nd icon" = the unnamed icons at the end of a row.

## How lists work (every Organization list, Projects, Shift Allocation, Holidays, Working hours, Branch, Weekend Policy)
- Search box: placeholder **Search by Name and Press Enter** → `Enter "X" in the "Search by Name and Press Enter" field` + `Press Enter`.
- The last cell of each row has two unnamed icons: **1st = Edit, 2nd = Delete** → `Click the 1st icon in the row with "X"`.
  (Roles and Permissions has one icon.) The delete confirmation text is not read yet (no delete was opened).

## Organization
- **Shifts** (`/app/organization/shiftpolicy`): button **Create Shift** → dialog **Add Shift**: Shift Code, Shift Name, Start Date, Non-Expiring (tick box), End Date, Pick a Time, Break Duration = two selects (Hours "0 hr…", Minutes "0 min…"), Select Compensation, Branch, **Add Spots**, Cancel, Add.
  - After **Add Spots** each weekday (Monday … Sunday) has two unnamed icons: **1st = copy to other days** (tick boxes Tuesday … Saturday + **Apply**), **2nd = add a spot row** (Select Department, Select Designation, Spots).
    → `Click the 2nd icon next to "Monday"`, then `Choose … in the "Select Department" field`, `Enter "2" in the "Spots" field`.
- **Attendance Policy**: button **Add Attendance Policy**; edit = `Click the 1st icon in the row with "X"` → **Edit Attendance Policy**: Enter Policy Name, date button, Branch, **Full- Day Threshold**, **Half- Day Threshold** (note the space after "Full-"), Cancel, Next.
- **Leave Policy**: button **Leave Builder** → **Add Leave Policy** (Basic): Bulk / Individual switch, Leave Name, No of Leaves, Select Expiry Date, Leave Code, Visible to Employee Yes/No, Allow Half Day, Remote Attendance, Gender, Marital Status, Branch, Job Type, Designation, Department, Role, Cancel, Add.
  - Link **Advanced Leave Builder** (top right of the Basic form) → tabs **Basic Information · Levels of Approval · Entitlement · Applicable to · Restrictions** (clickable texts, not tab roles).
    - Basic Information: Leave Name, Leave Code, Type (Paid), Employee Visibility (No), Balance Based on: Fixed Entitlement, Unit: Days / Hours, Description, Validity From / To.
    - Entitlement: **Count** (twice — use "the 2nd "Count" field"), Unit, Accrual (tick box), Yearly / Day / Month lists, No.of Leaves, Current Accrual, Reset (tick box + list), Carry Forward, Percentage, Max Limit, Opening Balance, Prorate Accrual, Deductible Holidays.
    - Applicable to: Gender, Marital Status, Branch, Job Type, Designation, Department, Role.
    - Restrictions: Count as leave / Don't count, Allow / Don't Allow, Half Day, Past Days, Future Days, Enable File Upload, Assign another employee in absence, Maximum / Minimum leave per application, Maximum consecutive days, Minimum gap, Maximum applications in a period, Date Type, Leave Type, **Submit**.
  - Edit = 1st icon → **Edit Leave Policy - <name>** (hours policy: Fixed Entitlement / Days / Hours / Fixed hours / Weeks x weekly contract hours, Working days per week).
- **Weekend Policy**: **Add Weekend Policy**. **Holiday Policy**: **Add Holiday**. **Working hours**: **Add Working hour**. **Branch**: **Add Branch**. **Roles and Permissions**: **Add Role**, **View Permissions** per row.

## Shifts
- **Rotation patterns do not exist on US13** (`/app/shifts/rotation` goes to Allocation; no menu item). Rotation cases are US3 only.
- Allocation: **Allocate**, **Auto Allocate**; rows have 1st / 2nd icons.
- Shift Calendar (Admin): **Switch to User View**; the week arrows are not named (not mapped yet).

## Attendance
- Attendance Status: **Upload Attendance**, From = 1st "Pick a Date", To = 2nd "Pick a Date", Employee (list with a search box), **Filter**.
  - **Filter loads `attendance_report`** for the chosen days (start_date / end_date): per row `status`, `hours` (seconds), `check_in`, `check_out`, `auto_checkout`, `attendance_policy`, `attendance_list` (the pairs), `shift_time`, `employee_name`, `employee_id`, `branch.time_zone*`.
    → `Check that the loaded "attendance_report" data for "QA PSTDay" has "auto_checkout" "true"`.
  - Today's Attendance loads only today's open rows (`status=updating`); CheckIn loads the signed-in user's own row.

## Reports › Attendance Report
- Three cards with an unnamed ↗ icon each: Daily → `/app/reports/attendancereport/dailyattendance` (**Pick a date**, Filter); Monthly → `/monthlyattendance` (**Select Month** list January…December, Filter, Download As CSV); Summary → `/attendancesummary` (**Pick a date**, Filter, Download As CSV).
  → open the detail page directly: `Open /app/reports/attendancereport/monthlyattendance`.
- Monthly columns: Employee ID | Employee Name | Total Working Days | Hours Worked | No. of Days on Leave. Summary: … | No. of Days Present | No. of Holidays | No. of Days Absent | % of Present Days | Total Working Hours.

## Employee
- Edit employee (pencil on the employee card) → `/app/employeeprofile/activeemployee/editemployee/<id>`: Title, First / Middle / Last Name, Work Email (locked), Branch, Designation, Department, Roles, Weekend Holidays, Tags, **Supervisor**, Not Applicable, Subordinates, **Working hour**, **Shift Type**, Work Permit, Cancel, Update. (Contact Number and Contract Hours are not on this part of the form.)

## Profile menu
- The last header button → My Profile, **View Profile**, **Language** › English · Português · Español · Bahasa Melayu · العربية, Log out.
  → `Switch the language to "Español"` … `Finally:` `Switch the language to "English"`.

## Timesheets
- Projects: button **Project** (not "+ Project"); project names are buttons; rows have 1st / 2nd icons.
- Admin `/app/timesheets/timesheets` opened Active Employee in this session — the timesheet grid is not mapped yet.
