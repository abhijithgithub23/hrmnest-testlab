# Step language (Test Lab step runner) — 2-Dec-2026

A case runs automatically when every step line is one of these forms. One step per line, numbered `1.`, `2.` …
A line `Finally:` starts the put-back steps: they **always** run at the end, also after a failure.
Text in quotes is matched against the screen. Placeholders are filled when the case runs.

## Placeholders
| Placeholder | Value |
|---|---|
| `{today}` `{today+7}` `{today-3}` | a date, dd/mm/yyyy (for date pickers) |
| `{workday+7}` | the first Monday–Friday at least 7 days ahead |
| `{today+7:text}` | "Mon Dec 07 2026" (as Leave Status lists dates); other formats `:dd-mm-yyyy` … |
| `{random}` | 4 digits, the same in the whole case (unique QA names: `QA Shift {random}`) |
| `{data:Name}` | the tester's own test data for this server + organisation (see test-data catalog) — found, read or created before the case |
| `{name}` | a value remembered / recorded / counted / calculated by an earlier step |
| `{name:lower}` `{name:upper}` | a remembered value in lower / upper case |
| `{saturday}` `{monday+7}` | the first Saturday / Monday AFTER today (+N days) — for weekend and weekday cases |
| `{month-start}` `{month-end}` `{last-month-start}` `{last-month-end}` `{next-month-start}` | this run's month boundaries |
| `{today:weekday}` | "Wednesday" (e.g. a weekend policy's Day list); other formats: `:dd mon yyyy` "03 Dec 2026", `:d mon yyyy` "3 Dec 2026", `:d mon` "3 Dec", `:mon yyyy` "Dec 2026", `:month yyyy` "December 2026" |
| `{data:Name:d mon yyyy}` `{data:Name+3:dd}` | a test-data DATE (dd/mm/yyyy) with days and / or a format, like `{today+3:dd}` |
| `{sunday-7:d mon yyyy} - {sunday-1:d mon yyyy}` | this week's label on Shift History and the admin Shift Calendar (Sunday – Saturday, "29 Nov 2026 - 5 Dec 2026"); `{monday-7:timesheet}` = this week's Monday column of a timesheet ("NOV 30 MON") |

## A new employee made by the case (2-Dec-2026)
- `Add a new employee as "J" with branch "{data:IST branch}", joining date "{today}", working hour "…", shift type "Variable"`
  — Employee › Add Employee. Other options: `confirmation date`, `supervisor`, `title`, `first name`, `work e-mail`.
  Later steps use `{J}` (the full name, e.g. "QAJ Auto bcd") and `{J email}`. Without a work e-mail a fresh temp-mail inbox
  is used and its window stays open (the tester opens the welcome mail there). The proof of "added" is the Active
  Employees list. A person cannot be removed again, so the case must say `This case needs the tester's yes: …` first
  (the case is not ready without it). With a given `work e-mail` (duplicate e-mail cases) a refusal is not an error: check
  the last message after it. Gender and Marital Status are not on the Add form: set them with Edit Employee
  (`Choose "Female" in the "Gender" field` after `If "Gender" is not visible, click the "Personal" text`).

## Controls found by the deep discovery passes (US13 3.7.19, 2-Dec-2026)
- **Week arrows** (Shift History, admin Shift Calendar): `Click the "angle-left" icon` / `Click the "angle-right" icon`
  (Font Awesome icons; any icon class works in `Click the "…" icon`). **+ Timesheet** form: `"chevron-left"` / `"chevron-right"`.
- **Allocation › a row**: the 1st icon = Edit (opens the Manual Allocation page of that allocation), the last = delete.
  On the Edit page: `Click the "Add Staff" button` → dialog "Add/Remove Staff" (field "Select Employee", an `"x"` icon
  next to each assigned person, buttons Done / Cancel) → `Click the "Done" button` → `Click the "Allocate" button` saves.
- **Organization › Shifts › a row**: the 1st icon = Edit Shift (switch "Enable/Disable Shift"), the 2nd = delete.
- **Attendance Policy › a row**: one icon = Edit (switch "Enable", then Next › Preview › "Save Policy"); there is no delete.
- **Roles and Permissions › Add Role**: 21 tick boxes named by the text beside them (Shift Policy, Holiday Policy,
  Department, Leave, Projects, Widget, Leave Policy, Designation, General Info, Timesheets, Reports, Dashboard, Branches,
  Attendance, Job Types, Weekend Policy, Employee Profile, Billing Info, Structure, Roles, Branchwise Permissions) — no "Shifts".
- **Timesheets › Projects › a project**: tabs are text (`Click the "Members" text`); the "Members" button opens
  "Add Member" (fields "Member Name", "Member Role": Project Lead / Employee).
- **Leave Report › Workforce Availability**: today's list of staff with "Available" / on leave — no filters, no counts.
- **Admin Shift Calendar**: one line per employee; each day shows "Off Duty" or "<shift> hh:mm AM - hh:mm PM".

## General forms (no exact label needed — 2-Dec-2026)
- `Confirm the dialog` · `Cancel the dialog` — the open confirmation's own button, whatever it is called
  (Yes / Remove / Delete / Confirm / OK; No / Cancel). Use these after a delete icon instead of guessing "Yes".
- `If <check without "Check that">, <step>` — the step runs only when the condition holds, e.g.
  `If the last message contains "Success", click the 2nd icon in the row with "QA Dup {random}"` ·
  `If "{n}" is greater than "0", confirm the dialog`
- `Set the "{data:UK branch}" branch time zone to "Europe/London"` — a NAMED zone (put back at the end; refused
  when it would take the branch back into a closed day)
- `Record the options of the "Employee" field as "offered"` · `Remember the options of … as "x"` — a whole list
- `Remember the sum of the "Hours" column as "h"` · `… column of the rows with "{data:PST employee}" as "h"` (h:mm counts as hours)
- `Open the profile menu` — the menu behind the signed-in user's name (then e.g. `Click "My Profile"`)
- `Enter "02:00" in the row with "<project / task>" under "{D:timesheet}"` — a box in a table cell (timesheet day
  columns read "DEC 02 WED" = `{date:timesheet}`)
- `Check that the calendar day "{D:dd}" shows "Casual Leave"` · `… does not show …` · `Record the calendar day "{D:dd}" as "x"`
  (Leave Calendar / Shift Calendar month view; `:dd` = "02")
- `Open a second window` (its own sign-in: two people at the same time) · `Switch to the first window` · `Switch to the second window`
- `Set the window width to "400"` (phone width) · `Drag "QA Shift {random}" to "Monday"` · `Go to the next page` · `Go to the previous page`
- `Calculate the time "{out} - {in}" as "worked"` — hh:mm / hh:mm:ss with + and −, result hh:mm:ss
- `Remember the page address as "url"` · `Open {url}` (e.g. an employee's View / Edit page opened by the Admin)
- `Enter "9876543210" in the box after "Country selector"` — an unnamed box right after a text or labelled control
- `Remember the number of rows with "Unapproved" on every page as "n"` — counts through the list's pager
- `Download the file with the "Export" button` · `Check that the downloaded file contains "Employee ID"` · `… file name contains ".csv"`
- **Fixed-offset branches** (a bare "+07:00" / "-08:00" saved by old builds): do NOT move them — use
  `Wait until the "<branch>" branch time is "23:35"` alone (it reads the branch's own offset); a case that is more than
  4 hours away from that time stops as "run later", so start it in its window.

## Signing in and moving around
- `Sign in as Admin` · `Sign in as Employee` (the tester's Run-as logins)
- `Sign in as "QA ISTVariable"` (one of the tester's saved logins, by its HRMNest name)
- `Open /app/leave/applyleave` · `Open Leave → Apply Leave` (sidebar path)
- `This case needs the tester's yes: it switches on night shifts for the whole organisation` (first step of a case that
  changes an organisation-wide setting or a non-QA employee: the case is skipped unless the run carries the tester's yes)
- `Switch the language to "Español"` (profile menu › Language; put back with `Finally:` `Switch the language to "English"`)

## Clicking and typing
- `Click the "Submit" button` · `Click "Casual Leave"` · `Click the "Entitlement" text` · `Click the 2nd "Pick a Date" button`
  (the open window / dialog is searched first; partial text matches are tried after exact ones)
- `Click the "pencil" icon` · `Click the "trash-2" icon in the row with "QA X"` (lucide icon names)
- `Click the 1st icon in the row with "QA X"` · `Click the last icon in the row with "QA X"` (unnamed row icons: on US13
  lists the **1st = Edit, 2nd = Delete**)
- `Click the 2nd icon next to "Monday"` (unnamed icons beside a heading)
- `Enter "QA demo" in the "Reason" field` · `Enter "" in the "Name" field` (clear) · `Enter "x" in the 2nd "Count" field`
- `Choose "Casual Leave" in the "Leave Type" field` · `Choose any option in the "Job Type" field` (first real option → `{Job Type}`)
- `Search for "QA PSTDay" in the "Employee" field and choose it`
- `Pick the date "{workday+7}" in the "Start Date" field` · `Pick the time "09:00" in the 1st "Pick a Time" field`
- `Tick the "Non-Expiring" box` · `Untick …` · `Switch on the "Enable" switch` · `Switch off …`
- `Press Enter` · `Press Escape` · `Wait 3 seconds` (≤ 60) · `Wait 10 minutes` (≤ 240)

## Checks (pass / fail)
- `Check that "Leave submitted" is visible` · `… is not visible`
- `Check that the name "QA ISTNightFix" is not visible` (whole text only — not "QA ISTNightFix3")
- `Check that the "Number of Leaves" field shows "1"` · `Check that the 2nd "Count" field shows "0"`
- `Check that the page address contains "/leave/leavestatus"`
- `Check that the "Generate" button is disabled` · `… is enabled`
- `Check that the "Non-Expiring" box is on` · `… is off`
- `Check that the row with "Hshift" shows "00:00"` · `… does not show …`
- `Check that "Spots" of the row with "QA X" shows "2"` (a column of one row)
- `Check that the last message contains "Shift Added Successfully"` · `… does not contain "Success"` (toasts after the last action)
- `Check that the loaded "branches" data contains "Europe/London"` (data the page loaded)
- `Check that the loaded "attendance_report" data for "QA PSTDay" has "auto_checkout" "true"` (one field of one employee's
  loaded data; Attendance Status › dates › Employee › Filter loads attendance_report: status, hours (seconds), check_in,
  check_out, auto_checkout, attendance_list, shift_time, branch.time_zone_code …)
- `Check that the date "{today+30}" cannot be picked in the "Start Date" field` · `… can be picked …`
- `Check that "2" rows show "QA ISTVariable"`
- `Check that "{a}" equals "{b}"` · `does not equal` · `is greater than` · `is less than` · `is at least` · `is at most`

## Remembering, counting, calculating
- `Remember "Spots" of the row with "QA X" as "spots"` · `Remember the "Shift Code" field as "code"`
- `Remember the number of rows with "Unapproved" as "n"`
- `Remember the number in the "Remaining Leave" card as "left"`
- `Calculate "{left} - 0.33" as "expected"` (numbers, + − × ÷, brackets; 2 decimals)

## Record (no pass / fail yet — result waits for a ruling)
- `Record the last message as "duplicate code result"`
- `Record "Spots" of the row with "QA X" as "spots"` · `Record the row with "QA X" as "row"` · `Record the "Name" field as "name"`
- `Record the loaded "attendance_report" data for "QA PSTDay" field "hours" as "closed hours"`
- `Record whether "(+1)" is visible as "plus one"` · `Record whether the name "QA X" is visible as "listed"`
- `Record whether the "Check In" button is enabled as "check-in allowed"`
A case with Record steps and no failed check ends **"Recorded – awaiting ruling"**.

## Clock (attendance follows the employee's BRANCH time zone — no waiting for IST)
- `Set the "QA IST" branch time to "08:30"` (the branch gets the zone where it is ≈08:30 now, ±20 min; put back at the end)
- `Move the Employee to the "QA IST" branch` (the Run-as employee; put back at the end)
- `Wait until the "QA IST" branch time is "23:05"` (exact to the minute, ≤ 4 h; use after Set the … branch time)
- `Remember the "{data:IST branch}" branch date as "D"` — the branch's OWN date now (today or tomorrow after its clock
  moved); later steps use `{D}`, `{D+1}`, `{D-1}`, `{D:text}`, `{D+1:dd mon yyyy}` …

**Midnight / day close without waiting for IST (tester, 2-Dec-2026):** any case that needs a branch's midnight (day
close, Unapproved creation, next-day read) moves that QA branch to a zone where it is just before midnight NOW:
`Set the "{data:IST branch}" branch time to "23:45"` → actions → `Wait until the "{data:IST branch}" branch time is
"00:05"` (+ a few minutes for the close job) → reads. Zones only move FORWARD (a closed day is never re-opened), so one
branch gives one midnight per case; a second midnight uses another QA branch. The zone is put back at the end.

## Page-object steps
- `Allocate the "QA IST Morning" shift to "QA ISTVariable" on "{today+3}"` · `Try to allocate …` (keeps the refusal message)
- `Check that "QA ISTFixed" is offered for the "QA IST Morning" shift on "{today+3}"` · `… is not offered …`
- `Add "1" spot on "Monday"` · `Add "2" spots on "Monday" for "IT" / "Designer" and copy them to every day` (Create Shift form)
- `Show the "Unapproved" leaves in Leave Status` · `Show the leaves of every status in Leave Status`
- `Upload attendance for "{data:Run-as employee name}" with ID "{data:Run-as employee ID}" on "{today}" from "09:00" to "17:00" in the "{data:IST branch}" branch`
  (downloads that branch's template, fills only the times of the real employee row; a wrong ID / name is never uploaded)
