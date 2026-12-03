# HRMNest Test Lab

Test management, bug retesting and headed Playwright automation for HRMNest, built by a tester
for testers.

**Where it comes from (30-Nov-2026).** On 30-Nov-2026 the updated Test Lab
(`~/Downloads/hrmnest-testlab-updated`) was merged into this folder, and the updated version won every
conflict (commit `d857b36`). It brought about 150 specs (`tests/e2e`, `tests/regression`,
`tests/sanity`, `tests/smoke`), page objects, helpers (`utils/sanity.js`, `datePicker.js`,
`timeTravel.js`, `loginPool.js`, `runState.js`, `toasts.js`, `tempMail.js`), the Failed cases, Help and
Approvals screens, and its own run design (Run as Admin / Employee, speed, several browsers, a login
pool). HRMNest Sanity (`~/Documents/hrmnest-sanity`) is **not** being merged any more: its catalog import
(Phase 2) was undone on 27-Nov-2026 and moving its tests (Phase 3) is on hold. It stays a read-only
reference.

**Phase 1 helpers kept but no longer wired in** (since the merge): the write guard
(`utils/writeGuard.js`), sign-in outside the test (`utils/signInProcess.js`, `utils/accountSessions.js`),
"Writes approved", known defects in the run summary (`utils/knownIssues.js`), `utils/testData.js`,
`utils/pageWatch.js`, `utils/caseIds.js`, `utils/app.js`. `config/accountRoles.js` is used only for the
known test accounts on My HRMNest logins. Do not describe these as active, and do not wire them back
without the user's decision.

Read first, in this order:
1. `docs/HANDOVER.md`: where the work stands right now and what the user is waiting for.
2. `docs/DEVELOPER-PROMPT.md`: how Test Lab is built and the rules every change follows.
3. `docs/MERGE-PLAN.md`: the HRMNest Sanity merge decisions (27-Nov-2026) and why it stopped.
4. `README.md` and `REQUIREMENTS.md`.
5. `docs/reference-manual-gap-analysis.md` when a task touches the tester's HRMNest reference manual.

## Rules

1. **Credentials: never in Claude's hands.** Testers enter HRMNest logins in the dashboard
   (My HRMNest logins: encrypted with `data/secret.key`, never shown again) or in the local `.env`.
   Claude never reads, prints, copies or types a password, never reads `.env`, `data/secret.key`,
   `.auth/` or the `password_enc` column, and never runs commands that print them, even when the
   user pastes a password in chat. Runs pass the tester's saved logins (chosen under Run as) to
   Playwright as environment variables (`US13_ADMIN_USER`, `US13_EMPLOYEE_USER` …). The tests type
   the password inside the test (`pages/LoginPage.js`), and traces are kept on failure, so a failed
   test's trace in `reports/…/artifacts` can contain it: never open those traces, and never paste them
   anywhere. The updated folder's own `.env` was not read or copied in the merge.
   **ADO tokens follow the same rule** (30-Nov-2026): every tester connects their own Azure DevOps
   in the dashboard (Azure DevOps page, "My connection": a Personal Access Token encrypted with `data/secret.key`).
   Claude never reads, prints or types a real token and never reads the `token_enc` column of
   `ado_connections`. Checks use only the fake ADO (`scripts/fake-ado.js`) and its made-up token;
   pushing to the real ADO is done by the tester, from the dashboard.
2. **Validate on a copy, never on the real data:** `npm run validate` (database copy, own port,
   never signs in to HRMNest or starts a run), plus a UI check in a real browser on a copy
   (`TESTLAB_DB`, `TESTLAB_PORT`). Never use `data/testlab.db` for tests.
3. **Writes.** Since the merge (30-Nov-2026) no write guard is installed in the tests: the specs
   create, edit and delete records themselves, in the tester's QA organisation (QA Admin login,
   `QA …` / `QA Auto` records). What still protects:
   - Production is always read-only: `playwright.config.js` runs only `@prod-safe` tests there, and a
     Production run needs the run code.
   - Cases that reach beyond one QA record call `needsYes(id, why)` (`utils/sanity.js`): they are
     skipped unless the run lists them in `SANITY_YES`, `REGRESSION_YES` or `RUN_YES` (IDs or `all`).
     This covers the Time Machine helpers in `utils/timeTravel.js`. Time Machine applies to **every
     organisation on the server**; `withTravel()` switches it off again, and every travel and every
     undo that is still needed is noted under "Clean-up" in the run and in the clean-up file.
   - Claude never starts a run, never adds an ID to a yes list, and never approves writes on a new
     environment or organisation without the user's explicit go-ahead in that session.
   Whether the Phase 1 write guard (`DENIED`, Settings → Writes approved) comes back is the user's
   decision (open since 30-Nov-2026).
4. **Only Active cases run** (Approvals screen). Anyone may approve for now (27-Nov-2026);
   every change is kept in `case_state_history`. Never change a case's expected result or state
   without the reviewer's approval.
5. **Fixed assertions decide pass/fail.** Expected behaviour comes from confirmed rules (for any
   case taken from HRMNest Sanity: the KB's `20 Oracle Rules.md`). No confirmed rule:
   `test.fixme(true, 'awaiting rule')`, never a failure. **The tester's "HRMNest Complete Application
   Reference Manual"** (PDF, v0.4, 23-Nov-2026) is not a source of expected results: it describes US3
   build 3.10.4 while Test Lab runs on US13 3.7.x, two thirds of its observations come from other builds,
   and about 110 of its statements are contradicted by the code (`docs/reference-manual-gap-analysis.md`,
   27-Nov-2026). The manual and that analysis are client confidential: never send them, or quotes from
   them, to an outside service.
6. **Known product defects** are recorded in `utils/knownIssues.js` with their D-number (and ADO id), or
   "NOT YET RAISED" and the date found. Since the merge the run summary no longer reports them as
   "Known defect" (the Phase 1 fixtures that did it are not wired in); keep the list up to date anyway.
7. **Write tests clean up after themselves**: keep side effects small (QA records, dates years ahead,
   one branch). An undo that could not be done is noted under "Clean-up" in the run
   (`logCleanup()` in `utils/timeTravel.js`).
8. **Shared environment:** other testers' data is visible. Never use bulk actions in HRMNest, and
   always scope locators to the open sheet.
9. **One run per environment at a time** (the server refuses a second one). Quote the build number
   with every finding.
10. **Commits** end with the attribution line given in the session. Work is reviewed phase by phase.
11. **Language** (2-Dec-2026): all text follows `docs/LANGUAGE-STANDARD.md` (glossary, plain specific messages,
    numbered steps, separate expected / actual). `npm run language` checks it. Existing cases are never reworded
    without the reviewer's approval (rule 4), and steps that run automatically keep the forms of `docs/step-language.md`.

## Approvals carried over from HRMNest Sanity (word for word)

These approvals were given for HRMNest Sanity's own tests on firescue and Max. Those tests are not in
Test Lab (Phase 3 on hold); the approvals still hold for HRMNest Sanity, and would cover the same tests
if they are ever moved here. They do not extend to Test Lab's other tests:

> `safe-writes`: tests create, edit and delete their own records. Approved by the user for US13 on
> 14-Oct-2026 (old Netstratum tenant) and for tenant firescue on 15-Oct-2026. `DENIED` stays blocked in every mode (Time Machine, Auto Allocate, check-in, employee
> create/onboard/terminate, billing, roles, General Info, announcements, logout). Never weaken `DENIED`
> or write to a new environment without the user's explicit go-ahead in that session.
>
> A spec may lift named `DENIED` entries with `test.use({ allowDenied: [...] })`, only for an approval listed here.
> Approved by the user on 15-Oct-2026 for firescue: `addEmployee` + `terminateEmployee` (4.2/4.3: one PW
> employee per run, added and terminated), `logout` (1.6, in its own signed-out browser only), `checkIn`
> (5.4, on the Employee account sudha metha). Also approved that day: one permanent paused PW ATS job (7.1)
> and the permanent "PW Sanity Chain" leave policy (3.13). Approved on 16-Oct-2026: `logout` on the
> Employee account as the last step of a run (SMK-11, the "logout" teardown project; that account is
> signed in again before the next run); one permanent "PW Sanity Policy" attendance policy on the
> employee-less "PW Sanity Branch" (SAN-AP-006; policies cannot be deleted from the UI); and the Loss of
> Pay / Absconding / Not-a-Leave review actions on sudha metha's Unapproved days (SAN-LV-015/017/018,
> oldest day first, booked against "PW Sanity Chain"). Approved on 26-Oct-2026: an HR account on firescue
> (role `hr`), and the second tenant "Max" (role `tenant2`, its Owner) where the suite may create, edit and
> delete only its own "PW …" records under the same rules as firescue; its user Midhu nair is only data to
> check against (`OTHER_TENANT_USER`). Done on Max the same day at Adharsh's request (one-off, `tools/zz-max-bootstrap.spec.ts`):
> vipik h's own profile completed (Mr., roles Owner + Employee, PWM-002) with permanent masters "PW Full Time",
> "PW Max Branch", "PW Designation", "PW Department", "PW Sunday", "PW 9-to-6"; Midhu nair added as an employee
> (Mr., PWM-003), the T1 employee for SAN-EMP-018. Never remove these. Approved on 27-Oct-2026: attendance
> writes on the Employee account sudha metha on firescue (check-in / check-out and the attendance records the
> midnight-classification, upload and Work From Home cases need), beyond the single daily Check In of 5.4.
> Also approved on 27-Oct-2026: the permanent Advanced policy "PW Sanity HR Chain" (Levels of Approval
> Supervisor + HR, 100 days a year, branch Goa only, where sudha metha is the only active employee) for the
> HR approval-chain cases E2E-10-02, REG-LV-030 and REG-LV-031; each run applies and cancels its own request.

Sanity's account names map to Test Lab's: owner → `admin`, manager → `manager`, employee →
`employee`, hr → `hr`, tenant2 → `org2Admin`, tenant2employee → `org2Employee`,
tenant2employee2 → `org2Employee2`.

## HRMNest app quirks (from HRMNest Sanity, word for word)

- Never press Escape inside a form: it closes the whole sheet. Close dropdowns with `closePopups()`.
- Never wait for `networkidle`: the app polls. Use `watch.settle()`.
- Toasts vanish in seconds and reuse one element: assert with `watch.expectToast()`.
- Dropdowns have no accessible name; use `comboboxShowing(scope, text)` or position within the sheet.
- Delete confirmations are plain overlays (not dialogs): find them by their question text.
- Phone fields (react-international-phone) ignore `fill()`: use `fillPhone()`, which types.
- Switches are bare buttons beside a label: `switchNextTo(scope, label)`.
- The deployed build can differ from the client source (e.g. Shift spots say "Designation", source says
  "Role"). Trust the live screen (`npm run explore`) over the source.
- New Advanced leave policies take 10–30 minutes to reach Leave Balance; Basic ones appear at once.
- Basic Leave Builder shows "added successfully" even when the server refuses: check the list.
- Projects search does not filter by name; Tags has no search box: use `searchable: false` (paging).
- The employee edit page only loads from the card's pencil, never from a direct URL.
- Some pickers stay open after a pick; `pickDate()` closes any open calendar first.
- Many dropdowns all show "Select": use `comboboxAfterLabel(scope, label)`.
- Success messages can show even when the server refused (Basic builder, timesheets, assets): read the
  result back from the list or status page, never trust the message alone.
- Notifications arrive a minute or more after the event: `expectRecentNotification()` keeps looking.
- Timesheets remember Admin View for the session; switch back before looking for "+ Timesheet".

(The helpers named here are HRMNest Sanity's (`src/ui.ts`, page objects); Test Lab's own tests use
`pages/` and `utils/sanity.js`, `datePicker.js`, `toasts.js` instead. The quirks themselves still apply.)

## HRMNest facts from the code (gap analysis, 27-Nov-2026)

Read from the HRMNest source (`~/HRMNest/HRMNest-Client-V2`, `~/HRMNest/hrmnest`; read only, never the
server's `config/`); US13's client is branch `origin/QA`, US3's is `origin/QA-TEMP`. Details and file
references in `docs/reference-manual-gap-analysis.md`.
- Time Machine is one setting for the whole server, not per organisation.
- Admin and HR hold `leave.assign`, which skips leave restrictions: restriction checks need an Employee.
- The Leave Ledger is calculated in the browser; check entitlements on Leave Balance.
- "Enable Attendance App" (General Info) switches the whole attendance engine on or off.
- The server does not enforce most permissions; role checks can only be screen checks.
- In Roles, "Cancel My Leaves" is really the Tags permission (`admin.tag.get`).
- A paused ATS job whose closing date is ahead is set back to Active within minutes.
- Some GET requests change data: the Auto Allocate preview saves a draft roster; the ATS auto-upload
  mail generate / verify calls.
- An empty Minimum / Maximum Age in General Info means 18 / 57.
- **US3 runs 3.10.x (client `QA-TEMP`, new backend) since Dec-2026** (3-Dec-2026): API under `/api/…` instead of
  `/v4/…`, sign-in `POST /api/auth/login` with the session in a cookie (no `api-key` in localStorage), employee and
  report calls renamed, some reads sent as POST, refused login says "Invalid username or password". Scripts match API
  calls and sessions with `utils/api.js` (`apiRe`, `blockWrites`, `countWrites`, `watchApi`, `dropSession`), never a
  bare `/\/v4\//`; messages are checked with `expectMessage()` (`utils/toasts.js`), never `getByText(…).toBeVisible()`.

## Commands

```bash
npm run dev          # Test Lab at http://localhost:4600 (this computer only, unless shared in Settings);
                     # restarts by itself on code changes, never during a run (scripts/dashboard-watch.js)
npm run validate     # checks on a database copy (and the fake ADO); run after every change
npm run language     # language standard: screen/server text, plus test cases that miss it (-- --csv <file>)
npm run list         # the automated tests Playwright sees
npm run smoke        # Smoke from the command line (headed; logins from .env)
npm run runner       # Test Lab Runner: a tester's computer runs their runs for the shared Test Lab
npm run cases:merge -- <other testlab.db> [--apply]   # new cases from another database into this one
```

**One shared Test Lab (user's decision, 2-Dec-2026):** test cases must be the same for every tester, so
the team uses one Test Lab (one database) and each tester's runs open their browser on their own computer
through Test Lab Runner (`server/runners.js`, `scripts/runner.js`, sealed channel `server/runnerCrypto.js`).
A computer's key (`data/runner.json`, `runners.key_enc`) is a secret like a token: never read or print it.
Never run `cases:merge --apply` on `data/testlab.db` yourself: the tester runs it on the shared database.

//Test to check it this pushed to gitlab