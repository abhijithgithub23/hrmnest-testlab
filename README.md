# HRMNest Test Lab

Test management, bug retesting and UI automation for HRMNest, in one application:
- **Test management:** E2E, Smoke, Sanity and Regression suites. One case can belong to several suites without copies. Manual execution with screenshots.
- **Bug Retesting:** a retest queue that follows the next-build rule, with the **automatic Regression Suite update**.
- **Builds:** build management with history per build.
- **Access:** testers & users, plus roles & permissions in the HRMNest style (Admin, Employee, custom roles).
- **Dashboard and Reports:** Excel (CSV) and PDF export.
- **Automation Runs:** real headed Playwright runs on US13 / US3 / Production. Production is gated by a run code.

HRMNest Sanity is being merged in (plan and decisions: `docs/MERGE-PLAN.md`). Added so far:
**Approvals** (only Active cases run), test accounts for every role under **Run as**, the write
guard and page watcher for the moved tests, and Test Lab opening only on this computer by default.

## Start

```bash
npm install            # once
npm run dev            # then open http://localhost:4600 (this computer only)
npm run validate       # after every change: checks on a copy of the database
npm run language       # language standard (docs/LANGUAGE-STANDARD.md): vague text, cases that miss it
```

`npm run dev` restarts Test Lab by itself when its code changes (`server/`, `config/`,
`dashboard/server.js`, `package.json`, a new commit or pull). A run in progress is never cut short:
the restart waits for it, and the side panel says so. Page changes (`dashboard/public`) need only a
browser refresh. `npm run dashboard:once` starts Test Lab without watching.

### One shared Test Lab, runs on each tester's computer (2-Dec-2026)

Test cases, approvals, runs and bugs live in **one** database, so they are the same for every tester. One computer
runs the shared Test Lab (Settings → "Share on the network" on, then restart); everyone opens its address in their
browser. A run opens its browser on the tester's **own** computer through **Test Lab Runner**:

```bash
# on each tester's computer, in its Test Lab folder (same code as the shared one: git pull, npm install)
npm run runner -- --hub http://<shared Test Lab address>:4600 --code <code from Runs › Connect my computer>
npm run runner         # every later time; keep it open while testing
```

Everything between a tester's computer and the shared Test Lab is encrypted with that computer's own key
(`server/runnerCrypto.js`); the key is in the computer's `data/runner.json`. Without a connected computer, a run
starts only for a tester sitting at the shared Test Lab's own computer.

Cases that are only in a tester's own, earlier database are brought into the shared one with
`npm run cases:merge -- <their testlab.db>` (shows what would come in) and then `--apply` (new case IDs only,
with a backup first; a case ID both have is never changed, only listed).

The first start shows **Who is testing?**: pick your name or add yourself, then add your HRMNest logins under **My HRMNest logins** and mark which test account each one plays ("Used in runs as").

## Where things are

| Folder | Content |
|---|---|
| `dashboard/server.js` | Server entry. Also runs the one-time import of existing data |
| `server/db.js` | SQLite schema (Node's built-in sqlite; data in `data/testlab.db`) |
| `server/auth.js` | Passwords (scrypt), sessions, permissions, audit log |
| `server/workflow.js` | **Testing rules**: retest queue (next build), automatic Regression update, test case lifecycle (Proposed → Active) |
| `server/routes/*.js` | API per area: access, testing, bugs, insights (dashboard/reports), automation, approvals |
| `server/importer.js` | One-time import: 46 Smoke + 181 Sanity + 654 master cases, run history, builds, findings (sources only read) |
| `dashboard/public/` | The web app (sign-in, screens in `js/views-*.js`) |
| `pages/`, `tests/`, `utils/`, `reporters/` | Playwright automation (page objects, specs, helpers, run summary) |
| `config/accountRoles.js` | The test accounts a run can use (Admin, Employee, Reporting Manager, HR, second organisation, QA organisation) |
| `utils/fixtures.js` | Shared setup for the tests moved from HRMNest Sanity: signed-in page per account, write guard, page watcher, cleanup |
| `scripts/validate.js` | `npm run validate`: rule and API checks on a copy of the database |
| `server/runners.js`, `scripts/runner.js` | Testers' computers (Test Lab Runner): pairing, sealed jobs, logs and report files back |
| `scripts/merge-cases.js` | `npm run cases:merge`: bring another Test Lab database's new cases into the shared one |
| `docs/` | Developer prompt, merge plan |
| `reports/` | One folder per automated run (kept forever) |

## Rules built in

- **Nothing is overwritten:** executions and retests are append-only, and test-case edits keep a version history.
- **No duplicates:**
  - test cases by Test Case ID;
  - bugs by ADO ID (re-import updates);
  - builds by environment + number;
  - suite membership by case.
- **A bug is Verified only through a recorded retest.**
- **Retest queue:**
  - A bug leaves the queue once Verified.
  - It returns when ADO shows a change (new revision or reopened state) or a later retest fails.
  - Its cases stay in every suite.
- **Permissions** are checked on the server for every API call. The page also hides what a role cannot use.
- **ADO:** every tester connects their own Azure DevOps on the **Azure DevOps** page (a Personal Access Token with Work Items: Read & write, stored encrypted, and the area path for their bugs). In Bug Retesting, **⬆ Push to ADO** (one bug), **⬆ Push selected to ADO** or **⬆ Push all to ADO** creates the bugs in ADO as *Ready To Work* with the tag `test-lab`, assigned to nobody, with their proof attached, after one confirmation. The same page holds the team ADO mapping (states and fields used for every tester), for whoever manages settings. Your pushed bugs sync back from ADO every few minutes, on **↻ Sync now** and when you open one (state, assigned to, title, fixed-in build, plus an ADO history). A pushed bug verified in Test Lab stays in **Verified** until ADO puts it back to *Ready To Work*. Saving a retest of a pushed bug updates ADO too, with the comment and proof: Pass / Verified → *UAT*, Fail / Reopened → *Ready To Work*, Blocked / Unable to Test → comment only. If someone changed the bug in ADO meanwhile, Test Lab does not overwrite it and offers **Send to ADO** instead. Importing a CSV exported from ADO still works (those bugs are never written to).

- **Approvals:** a case moves Proposed → Awaiting approval → Approved → Active (or Needs maintenance, Retired). Only Active cases run; each change keeps who, when and why.

## Automation

- `npm run smoke`, `npm run smoke:login`, … still work from the command line (logins from `.env`).
- Runs started in the dashboard use the logins picked under **Run as** (saved encrypted in My HRMNest logins).
- Smoke tests pause 400 ms between steps so they can be followed; the other types run without pauses. Always in a visible window.
- Tests that create, edit or delete records (`@writes`) run only in organisations listed in Settings → Writes approved.
- Production needs the run code and runs only `@prod-safe` cases.
