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
| Case IDs in both apps (104, of which 12 differ) | For cases Sanity automates, Sanity's version becomes current; Test Lab's text is kept in the case's edit history; the 12 that differ are listed for review (below) |
| Who approves cases | Anyone, for now (the permission `cases.approve` is declared for later) |
| Run speed | Always headed; pauses (400 ms) only on Smoke; Sanity, Regression and E2E without pauses |
| Network | Test Lab opens only on this computer by default; Settings → "Share on the network" (after a restart) |
| Test account credentials | Configured in the frontend: My HRMNest logins → "Used in runs as" (encrypted); `.env` stays as a fallback |
| Record names | "PW …" for the tests on firescue (the permanent "PW Sanity …" records already exist there); "QA …" stays for Test Lab's own QA organisations |

## Phases (each one ends with the tester's OK)

| Phase | What | Status |
|---|---|---|
| 0. Set up | New folder, own git, baseline commit, starts on Linux | Done (commit 78a610c) |
| 1. Foundation | See below | Done, waiting for review |
| 2. Catalog import | One-time import of Sanity's 429 cases (states, approvals history, last results) | To do |
| 3. Tests, module by module | Smoke → Sanity → Regression → E2E, converted to JavaScript, run headed on firescue, report, OK | To do |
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

### Phase 2: the cases whose IDs exist in both apps but differ (to review)

| ID | Test Lab | HRMNest Sanity |
|---|---|---|
| SAN-AP-006 | Create a policy on a free branch and complete the wizard | Create a policy effective from tomorrow; it becomes active … |
| SAN-AP-007 | Half% greater than Full%; >100; negative; decimal | Invalid thresholds are not saved |
| SAN-AT-010 | Sort and pagination | Date filter, pagination and page size return each record … |
| SAN-AT-011 | Upload Attendance UI and template | Uploaded attendance appears on Attendance Status and … |
| SAN-ATS-007 | Add applicant with resume | Add applicant from a résumé |
| SAN-DASH-008 | Unapproved Leaves count matches Leave Unapproved filter | Unapproved Leaves widget counts all Unapproved records |
| SAN-LV-016 | Unapproved review offers four actions | Admin views all Unapproved records |
| SAN-NTF-003 | Leave apply/approve creates a notification | Leave and Work From Home notifications reach every Admin … |
| SAN-RP-003 | Create a custom role | Custom role without 'View All Employees' limits the user … |
| SAN-RP-005 | Tags page loads | Tags page opens; required fields; valid tag saves |
| SAN-WH-003 | End earlier than Start | Working hours with End not later than Start are not saved |
| SAN-WK-005 | Policy assignable to employee | Assigned weekend policy prevents an Unapproved record … |

## Known gaps and notes

- The KB (Nishla's Obsidian vault) and the HRMNest client source are on Windows paths in
  Sanity's CLAUDE.md; they are not reachable from this Linux machine yet.
- Test Lab's own login tests type passwords inside the test, so a failed test's trace (in
  `reports/…/artifacts`) can contain it. The moved tests sign in outside the test instead.
  Fixing Test Lab's own tests needs the tester's OK.
- Test Lab's navigation smoke test waits for "networkidle", which never comes on HRMNest (it polls);
  each page then waits for its timeout. Not changed without the tester's OK.
- `utils/testAccounts.js` (Test Lab) saves the password of each employee it creates in plain text
  in `.auth/` and, on Windows, in the vault's accounts file. Unchanged.
