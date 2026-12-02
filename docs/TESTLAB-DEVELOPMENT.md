# HRMNest Test Lab — how it was built and how it works

*Written 2-Dec-2026. Covers the development from 27-Nov-2026 (Test Lab as received) to 2-Dec-2026.*
*For daily use see `README.md`; for the step language see `docs/step-language.md`; for the session-by-session log see `docs/HANDOVER.md`.*

---

## 1. What Test Lab is

Test Lab is the QA team's own web application for testing **HRMNest** (an HR management system: employees, leave,
attendance, shifts, timesheets, reports). It brings into one place what used to live in spreadsheets, notes and
separate scripts:

| Area | What it does |
|---|---|
| **Test cases** | Every case (E2E, Smoke, Sanity, Regression) with its module, feature, preconditions, steps and expected result. One case can be in several testing types without copies. |
| **Approvals** | A new or changed case waits for a tester's approval; only *Active* cases run. |
| **Automation** | Real, headed Playwright runs in Chromium against the HRMNest test servers (US13, US3) and, behind a run code, Production. |
| **Failed cases** | Every failure is shown to the tester first. Nothing becomes a bug until the tester chooses *Create bug*, *Try to reproduce* or *Dismiss*. |
| **Bug Retesting** | A retest queue that follows the next-build rule; retests never overwrite earlier ones; verified bugs move on in Azure DevOps (ADO). |
| **Reports** | Dashboard, per-build history, Excel (CSV) and PDF export. |
| **Access** | Testers, roles and permissions; every change is in the audit log. |

**Numbers on 2-Dec-2026:** 3,096 test cases — 2,875 run automatically, 137 by hand (61 Master + 76 leave-policy),
53 rota cases *Deferred*, 31 retired. Testing types: E2E 1,739 · Regression 1,130 · Sanity 181 · Smoke 46
(a case can be in more than one). 140 Playwright spec files.

---

## 2. Timeline

| Date | Milestone |
|---|---|
| **27-Nov** | Test Lab received (WeTransfer) and put into Git (`abhijithgithub23/hrmnest-testlab`). HRMNest Sanity (181 cases) merged in: approvals, test accounts per role ("Run as"), write guard, page watcher. |
| **30-Nov** | Repository becomes the team's working copy. ADO integration (connect, push, sync, retest → ADO state). Runs started outside Test Lab are picked up. The 654-case Master workbook imported. |
| **1-Dec** | One Azure DevOps page. Failed cases screen (decide first, then bug). Test data catalog and on-demand test data (reuse if it exists, else create only what is missing). Step language and step runner: cases written in plain sentences run without code. First screen map (read-only discovery run). |
| **2-Dec** | One shared Test Lab + **Test Lab Runner** on each tester's computer; run speed phases 0–3 (wait for the app, not the clock; lanes; parallel employee browsers); **shared case files** through GitHub; additional logins; temp-mail windows; approval chains; time-zone method for midnight cases; rota deferred; rounds 5–8 of case automation (Master manual cases 105 → 61); deep discovery passes; the HRMNest 3.7.19 layout changes; plain-language failure details. |

Three people work in the same repository: changes are pulled before every push (never forced), and conflicts are
shown to the tester rather than resolved silently.

---

## 3. Architecture

```
            Tester's browser (Test Lab web app, dashboard/public)
                         │  HTTPS/HTTP + session cookie
                         ▼
 ┌───────────────────────────────────────────────────────────────┐
 │ dashboard/server.js  (Node, no framework)                     │
 │   server/http.js     – tiny router, JSON helpers              │
 │   server/routes/*.js – one file per area (testing, approvals, │
 │                        automation, failures, bugs, ado, …)    │
 │   server/db.js       – SQLite (node:sqlite) data/testlab.db   │
 │   server/workflow.js – testing rules (states, retest queue)   │
 │   server/caseFiles.js– cases/<ID>.json  ⇄  GitHub             │
 └──────────────┬──────────────────────────────┬─────────────────┘
                │ starts                         │ REST
                ▼                                ▼
   Playwright (headed Chromium)            Azure DevOps (each tester's own token)
   tests/**/*.spec.js                       push bugs, sync state, retest → UAT / Ready To Work
   reporters/summary-reporter.js ──► live.json, results, evidence ──► Test Lab
                │
                ▼
   HRMNest test servers: US13 (us13.hrmnest.com), US3 (us3-test.hrmnest.com), Production (gated)
```

* **No external server framework or database server.** Node's built-in `node:sqlite` keeps everything in
  `data/testlab.db` (not in Git). `npm run validate` runs 129 checks on a *copy* of the database.
* **The web app** is plain JavaScript modules in `dashboard/public/js` (`views-*.js` per screen, `core.js` shared
  helpers, `main.js` the menu and router). A page change needs only a browser refresh.
* **`npm run dev`** (`scripts/dashboard-watch.js`) restarts Test Lab when server code, config or Git state changes,
  but never in the middle of a run: it waits for the run to finish.
* **Test Lab Runner** (`scripts/runner.js`) — one shared Test Lab, while each tester's runs open the browser on
  their **own** computer. Traffic between a computer and the shared Test Lab is encrypted with that computer's key
  (`server/runnerCrypto.js`).

### Data model (main tables)

| Table | Holds |
|---|---|
| `test_cases` | case_id, module, feature, scenario, preconditions, steps, expected, priority, test_type, state, run_mode (automatic / manual), manual_reason, automation_ref, updated_at |
| `suites`, `suite_cases` | the testing types and which cases are in each |
| `test_case_versions`, `case_state_history` | every earlier version and every state change of a case (never lost) |
| `executions` | one result per case per run (status, actual result, duration, build, server) |
| `failure_reviews` | the Failed cases screen: what failed, the run's own steps, expected/actual, failure type, how often, the decision |
| `bugs`, `bug_cases`, `retests` | bugs, their linked cases, and every retest |
| `builds`, `findings`, `attachments` | builds per server, findings logs, screenshots / recordings / files |
| `users`, `roles`, `role_permissions`, `sessions`, `audit_log` | access and the audit trail |
| `hrm_accounts`, `test_data`, `tester_orgs` | each tester's own HRMNest logins (encrypted), test data and organisations |
| `ado_connections`, `ado_state_history` | each tester's ADO connection and every ADO state seen |
| `runners`, `runner_codes` | connected tester computers |

---

## 4. Test cases: lifecycle, approval and sharing

### States
`Proposed → Awaiting approval → Approved → Active` (runs) · `Needs maintenance` · `Deferred` (kept, never run —
e.g. the 53 Rotation Patterns cases) · `Retired`. Every transition is recorded with who, when and why; *Deferred*
and *Retired* need a reason. Only **Active** cases run, except in a verification run where the tester ticks
"Include cases not yet approved".

### From a new case to an automatic run
1. A tester adds a case (or another tester's case arrives through GitHub, see below).
2. It waits on **Approvals**.
3. On approval, the **built-in converter** (`utils/autoSteps.js`) rewrites plain lines into the step language
   ("Login as Admin", "Navigate to A > B", "Click on X button", "Enter X in Y", "Verify … is displayed" …). It converts
   a case fully or not at all — vague lines are never guessed — and keeps the old version.
4. The case lands in its testing type and on **Runs**; *▶ Run this case* runs it at once.

### Shared case files (2-Dec)
Every Test Lab has its own database, but the **cases** travel through GitHub as one small file per case,
`cases/<CASE-ID>.json` (`server/caseFiles.js`):
* on start (and after every pull, because the watcher restarts Test Lab) cases this Test Lab does not have are
  added; a case changed on both sides keeps the **newer** change (`updated_at`), the older stays in its history;
* changed cases are written back every minute; the tester commits and pushes them with the code.

Runs, results, logins, test data and bugs are never shared this way — only the cases.

### Case rewrites in bulk
`scripts/apply-case-rewrites.js <file.json>` shows what would change; `--apply` first backs up the database
(`data/backups/…`), then rewrites only cases whose steps are still exactly as when the rewrite was written, keeps
each previous version and writes the audit log. Rounds 1–8 of the Master cases were applied this way.

---

## 5. Automation

### 5.1 Spec files (code)
`tests/smoke`, `tests/sanity`, `tests/regression`, `tests/e2e` (≈ 120 files): classic Playwright tests with page
objects in `pages/` and helpers in `utils/`. The test title starts with the case ID, so the result attaches to the
case. Reporters (`reporters/summary-reporter.js`) write `live.json` while the run goes, with each test's expected,
actual, steps, screenshot, recording and failure type.

### 5.2 The step language (no code)
Most Master cases are not code: their **steps are plain sentences** that `tests/manual/step-cases.spec.js` runs.
`utils/caseSteps.js` holds ~77 sentence forms (`FORMS`), checks every case for readiness (every line understood,
every `{placeholder}` known, at least one check) and fills placeholders at run time. Examples:

```
Sign in as Admin
Open /app/shifts/history
Check that "{sunday-7:d mon yyyy} - {sunday-1:d mon yyyy}" is visible
Click the "angle-left" icon
Allocate the "QA SA051 {random}" shift to "{data:Variable employee}" on "{today+35}"
Click the 1st icon in the row with "QA SA051 {random}"
If "{data:Fixed employee}" is not visible, choose "{data:Fixed employee}" in the "Select Employee" field
Add a new employee as "J" with branch "{data:IST branch}", joining date "{today}"
Record the last message as "Edit message"
Finally:
Click the last icon in the row with "QA SA051 {random}"
```

* **Placeholders:** dates (`{today+7}`, `{monday-14:timesheet}`, `{data:Variable two-shift day:d mon yyyy}`),
  `{random}`, the tester's own data `{data:Name}`, and values remembered by earlier steps (`{J}`, `{J email}`).
* **Checks and records:** a *Check* passes or fails; a *Record* writes a value for a ruling (the case ends
  "Recorded – awaiting ruling").
* **Finally:** clean-up steps that run even when the case fails (delete the test shift, put a branch's time zone back).
* **The tester's yes:** `This case needs the tester's yes: …` stops the case unless the run was started with a yes
  (Run asks). It is required before steps that cannot be undone — e.g. *Add a new employee*.

### 5.3 Test data — never hard-coded
Rule (tester, 2-Dec): *"the app is for any tenant, any tester — remove hard-coded values."*
* `config/testDataCatalog.js` names what cases need by **role**, not by value: branches (IST, UK, PST, BKK with
  their time zones), working hours, shifts, leave types, employees (Fixed, Variable, PST, Night BKK, Hours-policy),
  roster days, fields read from the app, logins.
* Before a case runs, `utils/testDataResolver.js` finds each item in the tester's organisation, reuses it when it
  matches, and creates only what is missing (QA names, e.g. "QA IST Morning"). Employees are created only after the
  tester confirms. The mapping is saved per tester, server and organisation.
* Steps use `{data:IST branch}`; spec files use the tester's own data (`utils/tenantData.js`).
* **Logins:** each tester saves their own HRMNest logins (*My HRMNest logins*, encrypted) and marks which role each
  plays. **Additional logins** (Supervisor, Second organisation Admin, Second employee, No-hours employee) are picked
  on Runs when a case needs a third person — never created by Test Lab.
* **Credentials are never in the automation author's hands**: passwords live only in the tester's saved logins.

### 5.4 Temp-mail windows
A new employee needs a fresh e-mail. `server/routes/tempMail.js` opens a normal browser window on temp-mail, reads
the address, and **leaves the window open** so the tester can read the welcome e-mail and the password. The window is
never closed or emptied by the automation. The proof that an employee was added is the **Active Employees list**, not
only the success message (`utils/employeeAdded.js`).

### 5.5 Midnight and time-zone cases
Day-close and "Unapproved" cases need a branch's midnight. Instead of waiting for midnight in India, a QA branch is
moved to a time zone where it is about 23:45 now, the branch's date is remembered (`Remember the "X" branch date as
"D"`), and the case waits until 00:05 there. Zones are only moved forward; branches with a fixed offset are not moved.

### 5.6 Screen maps (discovery runs)
`tests/discovery/screen-map.spec.js` signs in with the tester's Admin login and records every screen's controls,
tables, forms (opened and closed **unsaved**) and the data each screen loads — read only. Deep passes (`only=deep`,
`deep2`, `deep3`, `dom`, `dom2`) record every clickable element, open only Edit/view forms, and dump the page
structure. The maps (`docs/screen-map-*.md`, names masked) are how plain-sentence steps learn the exact names on
screen.

### 5.7 Run speed (Abhijith, 2-Dec)
* Wait for the app, not the clock (`utils/settle.js`).
* **Lanes** (`config/lanes.js`): cases run side by side by what they touch; "alone" cases run after everything else;
  teams keep their file order.
* A shared Admin sign-in and several employee browsers.
* Speed is *Automatic* unless an Admin picks one.

---

## 6. Failures, bugs and retesting

```
run fails ─► Failed cases (failure_reviews) ─► tester decides
                 │                ├─ 🐞 Create bug ─► Bug Retesting (+ its regression case)
                 │                ├─ ↻ Try to reproduce ─► rerun on the same server ─► reproduced / not reproduced
                 │                └─ ✕ Dismiss (with a note)
                 └─ screenshot / recording required before Create bug
Bug Retesting ─► next-build rule ─► Retest (automatic or by hand) ─► Verified / Reopened ─► ADO state
```

**Failure types** (set by the run, confirmed by the tester): *Automation script failure* (the script could not do a
step — the app may be fine), *Application defect*, *Environment issue*, *Test-data issue*, *Known defect*.

**Full details (2-Dec):** every failure has an **ⓘ Details** view:
* the failure in plain words, what that type of failure means and what to do next;
* expected and actual result side by side;
* every step the run did, with the one it stopped on;
* the screenshot and recording, the run (server, build, browser, who it ran as, earlier runs);
* the whole test case (module, feature, priority, preconditions, numbered steps, expected result, latest results).

The bug view shows each linked test case in full and the failure the bug came from, step by step.

**ADO:** each tester connects their own ADO. Bugs are pushed only on the tester's choice (one, selected or all, after
one confirmation), synced on a schedule, and a retest moves the ADO state (Verified → UAT, Reopened → Ready To Work).

---

## 7. Rules built into the code

| Rule | Where |
|---|---|
| Credentials never typed, printed or read by the automation author; passwords only in the tester's saved logins | `CLAUDE.md` rule 1, `server/secrets.js` |
| No fixed tenant values: roles, not names; the tester's own data | `config/testDataCatalog.js`, `utils/tenantData.js` |
| Never change existing (non-QA) organisation data; QA items carry "QA" names | resolver, write guard (`utils/writeGuard.js`) |
| Employees are permanent: created only after the tester's yes | `needsYes`, readiness check for *Add a new employee* |
| Deletes, tenant-wide settings, Auto Allocate, Time Machine, Production writes: ask first | step gates, Production run code |
| Temp-mail window kept open; never deleted | `server/routes/tempMail.js`, `utils/tempMail.js` |
| Rota cases deferred (not on US13) | case state *Deferred* |
| Plain, specific language on every screen and message | `docs/LANGUAGE-STANDARD.md`, `npm run language` |
| Pull before push, never force-push | team practice |

---

## 8. HRMNest 3.7.19 (US13, 1-Dec build) — what changed for the scripts

Found from the Sanity run of 2-Dec and the DOM passes:

| Change in the app | Effect | Fix |
|---|---|---|
| No `<main>` (and no `<header>`) element any more; the page content is `div.flex-1.min-h-full.overflow-hidden` | ~540 selectors that read "the page content" through `main` failed | Every selector now accepts `:is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))` — works on old and new builds |
| Clicking an employee card opens nothing; the profile opens with the card's pencil (the last icon at the top of the card) | Tests that opened a profile by its name | `EmployeeListPage.openProfile()` tries the name, then the pencil; the step runner finds the pencil by its place |
| Card icons are plain pictures without a name | `Click the "pencil" icon in the card with …` | found by place in the card |
| Add Employee moved to `/app/employeeprofile/activeemployee/addemployee` | the old address gives 404 | open through the **Add Employee** button |
| "+ Add New" in a list is a button | tests looked for a list item | found as either |
| Add Job Type needs a Description (multi-line box) | Add stayed disabled | filled |
| Quick Links card shows only a count, links behind ↗ | "saved" checks looked for the name on the card | the list behind ↗, else the count |
| Week arrows are Font Awesome icons (`angle-left/right`, `chevron-left/right`) | | `Click the "angle-left" icon` |
| Clicking the day already chosen in a date picker **clears** it | Apply Leave lost its Start Date and locked End Date | `utils/datePicker.js` leaves a box alone when it already shows that day |
| Apply Leave fills "Number of Leaves" a moment after the dates | read too early → empty | wait (≤ 15 s) for the number |
| Leave Balance columns are "Total Leave", "Leaves Applied", "Leave Balance"; the balance on Apply Leave is the "Remaining Leave" box | arithmetic and over-balance checks read nothing | columns found by any part of the name; the box's value read |
| Leave Balance › View Leave window lists Start / End / Status only (no Leave Type column) | rows of the page behind were counted | only the window's rows |
| Leave Status filter is a funnel picture; Leave Calendar month arrows are unnamed icons after the month label | | found by their place |
| Visible-text checks matched hidden sidebar items first ("Roles and Permissions" for "Roles") | false "not found" | first *visible* match |

---

## 9. Working on Test Lab

```powershell
npm install                 # once
npm run dev                 # Test Lab on http://localhost:4600, restarts itself on code changes
npm run validate            # after every change — 129 checks on a copy of the database
npm run language            # the language standard
npm run runner -- --hub http://<shared address>:4600 --code <code>   # connect a tester's computer
```

* Commit messages say what changed and why, in plain words; they end with the co-author line used in this repo.
* Always `git pull --no-rebase` before `git push`; resolve conflicts by looking at both sides (a tester's newer case
  file wins over an older local one).
* A change to how a case runs is tested with a real run on US13 before it is called done.

### Where things are

| Path | Content |
|---|---|
| `dashboard/server.js`, `server/` | server, database, rules, ADO, runners, case files |
| `server/routes/` | API per area |
| `dashboard/public/js/` | the web app's screens |
| `tests/` | spec files; `tests/manual/step-cases.spec.js` runs the step language; `tests/discovery/` the screen maps |
| `pages/` | page objects (Add Employee, Employee list, Leave, Shifts, …) |
| `utils/` | step language, test data resolver, temp-mail, settle/waits, toasts, branch time |
| `config/` | servers, account roles, test data catalog, lanes |
| `cases/` | the shared case files |
| `scripts/` | validate, case rewrites, runner, watcher, merge |
| `docs/` | step language, screen maps, handover, language standard, this file |

---

## 10. Still open

* **61 Master cases by hand**, mostly for good reasons: one organisation's past data (17), several midnights or more
  than 4 hours of waiting, 2027 dates / Time Machine, Auto Allocate (touches every employee), rota parts, and 7 that
  wait for rulings (E2E-LV-054, TC-PRM-024 "which box is Shifts?", TC-RRP-022, TC-RAP-007).
* **76 leave-policy cases by hand** (rounds continue with the leave team).
* New automated cases from rounds 6–8 have not all had a first real run; their first runs confirm a few labels
  (Edit Employee "Personal" tab, "Work Email").
* The 3.7.19 fixes cover the failures seen so far; other E2E files may meet further layout changes on their first run.
