# HRMNest Test Lab

Test management, bug retesting and UI automation for HRMNest, in one application:
- **Test management:** E2E, Smoke, Sanity and Regression suites. One case can belong to several suites without copies. Manual execution with screenshots.
- **Bug Retesting:** a retest queue that follows the next-build rule, with the **automatic Regression Suite update**.
- **Builds:** build management with history per build.
- **Access:** testers & users, plus roles & permissions in the HRMNest style (Admin, Employee, custom roles).
- **Dashboard and Reports:** Excel (CSV) and PDF export.
- **Automation Runs:** real headed Playwright runs on US13 / US3 / Production. Production is gated by a run code.

## Start

```powershell
npm run dashboard      # then open http://localhost:4600
```

The first start shows **Create the first Admin**. The Admin then adds testers (Testers & Users) and adjusts roles (Roles & Permissions).

## Where things are

| Folder | Content |
|---|---|
| `dashboard/server.js` | Server entry. Also runs the one-time import of existing data |
| `server/db.js` | SQLite schema (Node's built-in sqlite; data in `data/testlab.db`) |
| `server/auth.js` | Passwords (scrypt), sessions, permissions, audit log |
| `server/workflow.js` | **Testing rules**: retest queue (next build), automatic Regression update |
| `server/routes/*.js` | API per area: access, testing, bugs, insights (dashboard/reports), automation |
| `server/importer.js` | One-time import: 46 Smoke + 181 Sanity + 654 master cases, run history, builds, findings (sources only read) |
| `dashboard/public/` | The web app (sign-in, screens in `js/views-*.js`) |
| `pages/`, `tests/`, `utils/`, `reporters/` | Playwright automation (page objects, specs, helpers, run summary) |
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
- **ADO:** not connected yet (decision pending). Import a CSV exported from ADO in Bug Retesting. Retest comments are prepared for ADO but never sent automatically.

## Automation (unchanged)

- `npm run smoke`, `npm run smoke:login`, … still work from the command line.
- Test logins live only in `.env`.
- Production needs the run code and runs only `@prod-safe` cases.
