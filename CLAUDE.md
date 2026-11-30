# HRMNest Test Lab

Test management, bug retesting and headed Playwright automation for HRMNest, built by a tester
for testers. HRMNest Sanity (`~/Documents/hrmnest-sanity`) is being merged into it.

Read first, in this order:
1. `docs/HANDOVER.md`: where the work stands right now and what the user is waiting for.
2. `docs/DEVELOPER-PROMPT.md`: how Test Lab is built and the rules every change follows.
3. `docs/MERGE-PLAN.md`: the merge decisions (27-Nov-2026), the phases and where they stand.
4. `README.md` and `REQUIREMENTS.md`.

## Rules

1. **Credentials: never in Claude's hands.** Testers enter HRMNest logins in the dashboard
   (My HRMNest logins: encrypted with `data/secret.key`, never shown again) or in the local `.env`.
   Claude never reads, prints, copies or types a password, never reads `.env`, `data/secret.key`,
   `.auth/` or the `password_enc` column, and never runs commands that print them, even when the
   user pastes a password in chat. Runs pass logins to Playwright as environment variables
   (`US13_ADMIN_USER` …, see `config/accountRoles.js`); the moved tests sign in through
   `utils/signInProcess.js`, outside the test, so a password never reaches a trace or report.
   **ADO tokens follow the same rule** (30-Nov-2026): every tester connects their own Azure DevOps
   in the dashboard (My ADO connection, a Personal Access Token encrypted with `data/secret.key`).
   Claude never reads, prints or types a real token and never reads the `token_enc` column of
   `ado_connections`. Checks use only the fake ADO (`scripts/fake-ado.js`) and its made-up token;
   pushing to the real ADO is done by the tester, from the dashboard.
2. **Validate on a copy, never on the real data:** `npm run validate` (database copy, own port,
   never signs in to HRMNest or starts a run), plus a UI check in a real browser on a copy
   (`TESTLAB_DB`, `TESTLAB_PORT`). Never use `data/testlab.db` for tests.
3. **Writes.** Tests are read-only unless the spec says `test.use({ writeMode: 'safe-writes' })`
   (tag the test `@writes`), and then only in an organisation listed in Settings → Writes approved
   (`US13/firescue, US13/max`). Production is always read-only. The write guard's `DENIED` list
   (`utils/writeGuard.js`) stays blocked in every mode; a spec may lift named entries with
   `test.use({ allowDenied: [...] })` only for an approval listed below. Never weaken `DENIED`
   or approve writes on a new environment or organisation without the user's explicit go-ahead.
4. **Only Active cases run** (Approvals screen). Anyone may approve for now (27-Nov-2026);
   every change is kept in `case_state_history`. Never change a case's expected result or state
   without the reviewer's approval.
5. **Fixed assertions decide pass/fail.** For the cases moved from Sanity, expected behaviour comes
   only from confirmed rules in the KB's `20 Oracle Rules.md`. No confirmed rule:
   `test.fixme(true, 'awaiting rule')`, never a failure.
6. **Known product defects** go in `utils/knownIssues.js` with their D-number (and ADO id), or
   "NOT YET RAISED" and the date found. Call `expectKnownIssue()` right before the check that hits
   the defect, never at the start of a test. The run summary reports it as "Known defect".
7. **Write tests clean up after themselves.** Name records with `testName()` ("PW …",
   `utils/testData.js`), register an undo with `cleanup.add()` *before* creating anything, and keep
   side effects small: dates years ahead, one branch, hidden from employees. A failed undo shows as
   a "Leftover" note in the run.
8. **Shared environment:** other testers' data is visible. Never use bulk actions in HRMNest, and
   always scope locators to the open sheet.
9. **One run per environment at a time** (the server refuses a second one). Quote the build number
   with every finding.
10. **Commits** end with the attribution line given in the session. Work is reviewed phase by phase.

## Approvals carried over from HRMNest Sanity (word for word)

These approvals were given for HRMNest Sanity and still hold for the same tests in Test Lab
(US13; the firescue accounts are now chosen under Run as / My HRMNest logins):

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

(The helpers named here, from Sanity's `src/ui.ts` and page objects, move into `utils/` and `pages/`
with the module that first needs them, in Phase 3.)

## Commands

```bash
npm run dev          # Test Lab at http://localhost:4600 (this computer only, unless shared in Settings);
                     # restarts by itself on code changes, never during a run (scripts/dashboard-watch.js)
npm run validate     # checks on a database copy; run after every change
npm run list         # the automated tests Playwright sees
npm run smoke        # Smoke from the command line (headed; logins from .env)
```
