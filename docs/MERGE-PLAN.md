# Merging HRMNest Sanity into Test Lab

Test Lab is the main application. The features of **HRMNest Sanity** (the Playwright suite
in `~/Documents/hrmnest-sanity`) move into it, following Test Lab's architecture, screens
and rules (`docs/DEVELOPER-PROMPT.md`). HRMNest Sanity stays as it is, read-only, as the
reference and archive (its git history holds the earlier approvals).

## Decisions (27-Nov-2026)

| Question | Decision |
|---|---|
| Language | Plain JavaScript, no TypeScript: Sanity's tests are converted |
| Where | This new folder, `~/Documents/hrmnest-testlab`, with its own git; first commit = Test Lab as received |
| Case IDs in both apps (104, of which 12 differ) | For cases Sanity automates, Sanity's version becomes current; Test Lab's text is kept in the case's edit history; the 12 that differ were reviewed (below): Sanity keeps the ID, and Test Lab's 6 different checks move to new IDs |
| Who approves cases | Anyone, for now (the permission `cases.approve` is declared for later) |
| Run speed | Always headed; pauses (400 ms) only on Smoke; Sanity, Regression and E2E without pauses |
| Network | Test Lab opens only on this computer by default; Settings → "Share on the network" (after a restart) |
| Test account credentials | Configured in the frontend: My HRMNest logins → "Used in runs as" (encrypted); `.env` stays as a fallback |
| Record names | "PW …" for the tests on firescue (the permanent "PW Sanity …" records already exist there); "QA …" stays for Test Lab's own QA organisations |

## Phases (each one ends with the tester's OK)

| Phase | What | Status |
|---|---|---|
| 0. Set up | New folder, own git, baseline commit, starts on Linux | Done (commit 78a610c) |
| 1. Foundation | See below | Done (commit 56c8131, 27-Nov-2026) |
| 2. Catalog import | One-time import of Sanity's 429 cases (states, approvals history, last results) | **Undone (27-Nov-2026).** The tester does not want HRMNest Sanity's test cases in Test Lab: only the cases that came with Test Lab (wetransfer) stay. The import had run once on the real database; it was reversed and its code removed (see "Phase 2 undone" below) |
| 3. Tests, module by module | Smoke → Sanity → Regression → E2E, converted to JavaScript, run headed on firescue, report, OK | On hold: it would bring Sanity's cases back; waiting for the tester's decision |
| 4. Wrap-up | Useful tools (leftovers finder, explore, access map), docs, retire Sanity's tester UI | To do |

### Phase 1: what is in place

- **Database (additive):** `test_cases` gains `state` (Active for every existing case), `basis`,
  `known_defects`, `automation_coverage`, `automation_note`; `hrm_accounts` gains `test_role`;
  new append-only `case_state_history`; settings `writes.approved` and `network.share`.
- **Approvals screen** (`views-approvals.js`, `server/routes/approvals.js`): Proposed → Awaiting
  approval → Approved → Active, Needs maintenance, Retired; the same allowed changes as Sanity;
  a reason is required to send back, flag or retire; only cases with an automated test can become
  Active; all or nothing. New cases created in Test Lab start as Proposed. Report "Approvals".
- **Runs:** only Active cases run; "Include cases not yet approved" for a verification run.
  "Run as" covers every test account (`config/accountRoles.js`): Admin, Employee, Reporting
  Manager, HR, second organisation Owner / Employee / Employee 2, QA organisation Admin.
  Tests that write (`@writes`) are refused when the Run-as login's organisation is not approved.
- **My HRMNest logins:** a table of the test accounts on the chosen server, and "Used in runs as"
  per login.
- **Automated cases** are read from Playwright's own test list (loops, several IDs per test,
  `{ tag }` options); the old title reader stays as a fallback.
- **Run summary:** several IDs per test; known defects reported as "Known defect: …" (and a note
  when one no longer shows up); skip reasons; leftovers.
- **Playwright side (`utils/`):** `writeGuard.js`, `pageWatch.js`, `app.js`, `knownIssues.js`
  (22 entries, word for word), `testData.js`, `fixtures.js` (signed-in `page` per account,
  `asRole`, `signedOut`, `cleanup`, write approval check), `signInProcess.js` +
  `accountSessions.js` (sign-in in a separate process, so passwords never reach a trace),
  `caseIds.js`.
- **Config:** `baseURL` is the app address (`…/app/`); two parts per run: `smoke` (pauses) and
  `other` (no pauses); the Production filter (`@prod-safe` only) is kept in both.
- **Validation:** `npm run validate` (19 checks, on a database copy, never touches HRMNest).

### Phase 2 undone (27-Nov-2026)

Decision (tester, 27-Nov-2026): HRMNest Sanity's test cases are not wanted in Test Lab, in any suite.
Only the cases that came with Test Lab (the wetransfer, 881 cases) stay.

- The import had run once on the real database when Test Lab started (17:39). Nothing else had changed
  the database since, so the six tables it changed (`test_cases`, `test_case_versions`, `suite_cases`,
  `executions`, `imports`, `case_state_history`) were restored from the backup it made first
  (`data/backups/testlab-before-sanity-import-20261127120909.db`). The database with the import is kept as
  `data/backups/testlab-with-sanity-import-20261127123902.db`.
- Result: 881 cases (Smoke 46, Sanity 181, Regression 654, E2E 0), identical to the wetransfer original in
  cases, wording and suites, with its 348 results. The 104 shared IDs have Test Lab's wording again; the 6
  "moved" IDs (SAN-AT-015 …) are gone and their checks are back under their own IDs.
- `server/importSanity.js` and its call in `importAll` are removed, so it cannot run again;
  `npm run validate` checks that no Sanity catalog cases, results or state history are in the database.
- Kept from Phase 2: the small UI changes (edit history "was: …", unknown states by name, dates without a time).

The rest of this section describes the import as it was built (commit f08dedb), for the record.

### Phase 2: the cases whose IDs exist in both apps but differ (reviewed 27-Nov-2026)

All 104 shared IDs came into Test Lab from "Basic Sanity v2026-11-02"; none of the 12 below had
results, edits, bugs or assignments in Test Lab. **Decision (tester, 27-Nov-2026):** HRMNest Sanity
keeps every ID. Where the wording differs but the check is the same, Sanity's version simply becomes
current. Where Test Lab's case is a different check, it keeps its text and moves to the next number
neither app uses, so both checks stay current.

| ID | Test Lab | HRMNest Sanity | Outcome |
|---|---|---|---|
| SAN-AP-006 | Create a policy on a free branch and complete the wizard | Create a policy effective from tomorrow; it becomes active … | Same check: Sanity's version |
| SAN-AP-007 | Half% greater than Full%; >100; negative; decimal | Invalid thresholds are not saved | Same check: Sanity's version |
| SAN-AT-010 | Sort and pagination | Date filter, pagination and page size return each record … | Test Lab's moves to **SAN-AT-015** |
| SAN-AT-011 | Upload Attendance UI and template | Uploaded attendance appears on Attendance Status and … | Test Lab's moves to **SAN-AT-016** |
| SAN-ATS-007 | Add applicant with resume | Add applicant from a résumé | Same check: Sanity's version |
| SAN-DASH-008 | Unapproved Leaves count matches Leave Unapproved filter | Unapproved Leaves widget counts all Unapproved records | Same check: Sanity's version |
| SAN-LV-016 | Unapproved review offers four actions | Admin views all Unapproved records | Test Lab's moves to **SAN-LV-033** |
| SAN-NTF-003 | Leave apply/approve creates a notification | Leave and Work From Home notifications reach every Admin … | Test Lab's moves to **SAN-NTF-004** |
| SAN-RP-003 | Create a custom role | Custom role without 'View All Employees' limits the user … | Test Lab's moves to **SAN-RP-007** |
| SAN-RP-005 | Tags page loads | Tags page opens; required fields; valid tag saves | Same check: Sanity's version |
| SAN-WH-003 | End earlier than Start | Working hours with End not later than Start are not saved | Same check: Sanity's version |
| SAN-WK-005 | Policy assignable to employee | Assigned weekend policy prevents an Unapproved record … | Test Lab's moves to **SAN-WK-012** |

The 9 shared IDs that Sanity has not automated (Approved there, not Active) also take Sanity's
version: its approval belongs to its wording. Five of them are in the table; the other four are the
same check in fuller words (SAN-AT-013, SAN-AUTH-008, SAN-EMP-014, SAN-RPT-004).

### Phase 2: what the import does (`server/importSanity.js`)

Runs once when Test Lab starts (recorded in `imports` as `hrmnest-sanity-catalog`) and first saves a
copy of the database in `data/backups/`. It only reads `~/Documents/hrmnest-sanity` (`SANITY_DIR`),
using Sanity's own YAML reader, so Test Lab needs no new package.

- **Cases:** 325 added, 104 replaced (Test Lab's version saved in the edit history, shown in the
  case as "was: …"), 6 moved (above). Fields: title → scenario; "Environment: …" and test data in the
  preconditions; basis + assumption + source → "Expected result from"; known defects; Sanity's spec
  and tag → Automation ("not yet moved to Test Lab", updated in Phase 3); coverage; automation note
  and "Blocked: …". Sanity's one-line description (a restatement of the title) and `oracle` (the same
  as basis) are not carried over; they stay in Sanity's catalog.
- **Suites:** smoke → Smoke, basic → Sanity, regression → Regression, e2e → E2E, suite → Smoke.
- **States:** Sanity's state (Active 278, Approved 131, Retired 20) with its approvals as the state
  history (857 changes, by date and name; Sanity's old test numbers 1.4 … are found through
  `legacyId`). Two general entries ("Initial catalog", "Workbook sync 2026-10-20") name no cases and
  are not applied. Each case gets one "HRMNest Sanity import" row saying what happened.
- **Last results:** 402 results (one per Sanity test and case) as executions on US13, on the builds
  Test Lab already had (3.7.9, 3.7.10, 3.7.11, 3.7.18); no build is added, the current build stays.
  Known defects are stored as Test Lab's run summary does: Fail + "Known defect: …".
- **Checked:** `npm run validate` (5 checks on a copy) and in a browser on a copy.

## Known gaps and notes

- The KB (Nishla's Obsidian vault) is on a Windows path in Sanity's CLAUDE.md and is not
  reachable from this Linux machine yet. The HRMNest client source looks to be here
  (`~/HRMNest/HRMNest-Client-V2`, where a Vite dev server runs; not opened yet).
- Test Lab's own login tests type passwords inside the test, so a failed test's trace (in
  `reports/…/artifacts`) can contain it. The moved tests sign in outside the test instead.
  Fixing Test Lab's own tests needs the tester's OK.
- Test Lab's navigation smoke test waits for "networkidle", which never comes on HRMNest (it polls);
  each page then waits for its timeout. Not changed without the tester's OK.
- `utils/testAccounts.js` (Test Lab) saves the password of each employee it creates in plain text
  in `.auth/` and, on Windows, in the vault's accounts file. Unchanged.
