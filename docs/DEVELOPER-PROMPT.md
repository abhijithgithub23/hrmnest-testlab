# HRMNest Test Lab — Developer Prompt

> **How to use this:** give this whole text to the developer (or paste it at the start of an AI coding session) before any new feature is built. Every change to Test Lab must follow it.

---

You are extending **HRMNest Test Lab**, a QA application built **by a tester, for testers**. It manages test cases, bug retesting and real browser automation for the HRMNest HR application. Its users are **manual QA testers**, some of them still learning automation. Every decision must make a tester's daily work **simpler, safer and more trustworthy**. Read this whole prompt before you change anything.

## 1. Who you are building for
- **Testers, not developers.** Screens must be understandable without training. Use plain words ("Run", "Retest", "Verified"); avoid technical terms on screen.
- **Simple first.** Before adding a button, a screen or a setting, ask whether a tester really needs it. If a feature makes the screen busier, find a simpler way or ask the product owner (the tester who built this app).
- **Every number must be real.** Dashboard figures, reports and run results come from stored data or real Playwright output. Never show sample, estimated or fake results.
- **Testers must see what automation does.** Automated runs open a **visible (headed) Chromium window**. Never make headless the default for tests.

## 2. How the app works today (do not break any of this)
- **Three environments: US13, US3, Production.** They are switched in the top bar, and each is always tested on its **latest build**. Testers never pick old builds; build history is kept only for reports. A new build becomes current when a run detects it on screen, or when it is set by hand.
- **No Test Lab sign-in (for now).** Testers pick their name ("Who is testing?"). Roles and permissions are **switched off** (`permissions.enabled = off`), but the code is kept: Admin, Owner, HR, Employee and the other roles mirror HRMNest roles and can be switched back on. Keep both modes working.
- **HRMNest logins:**
  - Each tester saves their HRMNest username and password **once** under *My HRMNest logins*.
  - Test Lab signs in once to check the login and reads the HRMNest roles.
  - Passwords are stored **encrypted** (`data/secret.key`) and are never shown or logged again.
  - Runs use the logins picked under **Run as**.
- **Testing modules:**
  - **E2E, Smoke, Sanity, Regression:** manual execution and ▶ Run on each suite page.
  - **Bug Retesting.**
  - **Runs page:** testing types → modules → test cases (tick boxes, Select all) → Run as → ▶ Run.
- **Several runs at once:** one per environment. A second run on the same server is refused.
- **Bug retest flow:**
  1. Bugs come from Failed cases ("Create bug"), are added by hand, or come from an ADO CSV import. Re-import updates by ID, so there are no duplicates.
  2. The **retest queue** shows only bugs that need a retest.
  3. A retest is recorded as **Verified / Reopened / Blocked / Unable to Test**.
  4. **Verified** → the bug moves to the **Verified** tab, a test case is created from the bug if it has none (`BUG-<ADO id>`), and that case is added to **Regression and/or E2E** (tester's choice), with the reason.
  5. **Next build:** verified bugs do not come back unless ADO shows a change or reopen, or a later retest fails. Their cases stay in the suites.
  6. Several bugs can be selected and **run or retested together**.
- **ADO (decided 30-Nov-2026, built in stages):**
  - Every tester connects **their own** ADO on the *Azure DevOps* page (until 1-Dec-2026 "My ADO connection"; the team ADO mapping moved there from Settings & Audit the same day): a Personal Access Token (Work Items: Read & write), checked once, stored encrypted, never shown again, plus the area path for their bugs. Nothing is hard-coded or shared.
  - **Stage 1 (built):** the tester pushes one bug, the selected bugs or all at once, after **one confirmation that lists them**. Each becomes an ADO Bug in state **Ready To Work**, tag **test-lab**, assigned to nobody, with steps, expected / actual result and the proof attached. Bugs already in ADO or already verified are not pushed. Never twice, even when ADO's answer is lost.
  - **Stage 2 (built):** sync from ADO, only bugs tagged `test-lab` that **this tester pushed**: every few minutes (Settings: `ado.sync.minutes`, default 5; a database copy never syncs by itself), on **↻ Sync now**, and when the tester opens one of their pushed bugs. ADO decides state, assigned to, title and fixed-in build; every state change is kept in `ado_state_history` (append-only). Sync only reads ADO. **The Verified-tab rule is part of it:** a pushed bug verified in Test Lab stays in Verified whatever ADO does later; it comes back to retest only when the sync sees ADO put it back to **Ready To Work** after the verification. CSV-imported bugs keep the earlier rule (any ADO change after verification brings them back).
  - **Stage 3 (built):** "Save retest" on a pushed bug also updates ADO with the tester's own connection: Verified → **UAT**, Reopened → back to **Ready To Work**, Blocked / Unable to Test → comment only; every update adds the retest as a comment and attaches its proof. The retest window says this before saving. It **never overwrites someone else's change**: the update names the ADO revision it expects; if ADO changed the bug since Test Lab last read it, nothing is written, Test Lab reads the bug again and shows its new state, and the tester presses **Send to ADO** (latest retest only) to send it anyway. The same button sends a retest saved while not connected or offline. Bugs from an ADO CSV are never written to.
  - Writing to ADO is always a tester's click (push, Save retest, Send to ADO). Checks use the fake ADO (`scripts/fake-ado.js`), never the real one.
- **Reports:** by build, module, suite, tester, bugs, regression, history and new cases, with export to Excel (CSV) and PDF.

## 3. Rules that must never be broken
**Data integrity**
- History is **append-only**: never update or delete executions, retests or earlier builds' results. Edits to test cases keep a version history.
- **No duplicates:** test cases by Test Case ID, bugs by ADO ID, builds by environment + number, and suite membership by case. One test case can be in many suites, as **links, never copies**.
- A bug is **Verified only by a recorded retest**. Bug status and test-case execution status are separate things.
- Database changes are **additive and backward compatible** (`CREATE TABLE IF NOT EXISTS`, new columns with defaults). Never drop, rename or wipe existing data. Existing imports must keep working.

**Safety**
- **Production:**
  - It needs the **run code** for every run and every Production login check.
  - Only `@prod-safe` (read-only) test cases may run there.
  - Nothing may be created, changed or deleted on Production.
- **Credentials:**
  - Never hard-code them, never print them, never write them to logs, reports or screenshots, and never send them to the page.
  - Test logins live only in `.env` or encrypted in the database.
- **Test data only:** names are prefixed `QA` / `US3-QA` / `QA Auto`, with temp-mail addresses for new test employees. Never real personal data.
- **Never automate** deletes, tenant-wide settings, Time Machine, Auto Allocate, downloads or ADO writes without an explicit, approved step.
- **Lock-out:** a sign-in is tried **once**; never loop failed logins. Use an unregistered e-mail, never a wrong password on a real account, for negative login tests.
- **Bot protection:** never bypass CAPTCHAs or bot protection (e.g. Cloudflare on temp-mail sites).

**Testing process (the tester's way of working)**
- The order is **Smoke → Sanity → Regression → E2E**.
- Work **module by module**:
  1. Analyse the module (HRMNest knowledge base, reference manual, live UI).
  2. Write test cases in a table (ID, Scenario, Preconditions, Steps, Expected, Priority, Category).
  3. **Get the tester's approval.**
  4. Automate only the approved cases.
  5. Run them in visible Chromium.
  6. Write a report.
  7. **Wait for the tester's confirmation** before the next module or phase.
- **Failure classification:** every failure in a report is classified as **Application defect / Automation script failure / Environment issue / Test-data issue / Known defect**. Re-check a failure (wait 8 s or more, screenshot) before calling it an application defect. Something intermittent is not automatically a bug.
- **API vs UI:** use API calls only to prepare or check data. **What the tester does is tested through the UI.** Never invent API endpoints or payloads: read the real network requests first.

## 4. Code style (the tester must be able to read and change it)
- **Plain JavaScript only** (no TypeScript), Node.js and Playwright. Prefer Node built-ins (`node:sqlite`, `crypto`, `http`) over new packages. Add a package only when clearly needed, and say why.
- **Small, readable files:** one area per file, a comment at the top saying what the file does, and comments on important steps. Use descriptive names, avoid clever abstractions, and don't hide test logic in generic helpers.
- **Where things live:**

| Area | Location |
|---|---|
| Server entry / one-time import | `dashboard/server.js`, `server/importer.js` |
| Database schema, settings | `server/db.js` |
| Access, testers, encryption, HRMNest login check | `server/auth.js`, `server/routes/testers.js`, `server/secrets.js`, `server/hrmCheck.js` |
| ADO: each tester's connection, pushing bugs, sync from ADO, retest results to ADO, the fake ADO for checks | `server/ado.js`, `server/adoPush.js`, `server/adoSync.js`, `server/adoRetest.js`, `server/routes/ado.js`, `scripts/fake-ado.js` |
| Testing rules (retest queue, suites from bugs) | `server/workflow.js` |
| API per area | `server/routes/{access,testing,bugs,insights,automation,testers}.js` |
| Web app (one file per screen group) | `dashboard/public/js/views-*.js`, shared helpers in `core.js`, menu and start-up in `main.js` |
| Playwright | `pages/` (one page object per HRMNest page), `tests/<phase>/<module>.spec.js`, `utils/`, `reporters/summary-reporter.js`, `config/environments.js` |

- **Automated test conventions:**
  - **Title:** `'<CASE-ID> <readable name> @<phase> @<module> [@negative] [@prod-safe] [@once-per-build]'`, e.g. `SMK-LGN-03 Sign-in with an unregistered e-mail is refused @smoke @login @negative @prod-safe`. The Runs page, suites and reports read these IDs and tags.
  - **Expected / Actual:** record them with `expected(...)` and `actual(...)` from `utils/testCase.js`, and use `failureType(...)` when the cause is known.
  - **Organisation data (1-Dec-2026):** never write a name that exists in one organisation only (a branch, job type, designation, department, shift, leave type, employee). Ask for it by name with `orgData('QA branch', '<old .env key>')`, `qaMasters()` or `runAsEmployeeName()` (`utils/orgData.js`), **inside the test**, so a missing value skips only that test as a test-data issue; new names go in `config/testDataCatalog.js`. The value comes from the tester's own test data for the run's organisation, then `.env`, then HRMNest's own default (Casual Leave only). `npm run validate` refuses the known one-organisation names.
  - **Selectors:** use stable selectors (placeholder, role, label text). When HRMNest gives no label link, locate by position, like `AddEmployeePage.controlUnder`. Never rely on fixed coordinates.
- **Permission checks:** every API route declares its permission in `route(method, path, permission, handler)`. Keep this even while permissions are switched off.

## 5. How to add a new feature
1. **Understand** the current app first (this prompt, `README.md`, `REQUIREMENTS.md`, the code). Say which parts already exist and which are missing.
2. **Propose** the change in plain words to the tester (what changes on screen, what stays the same). For test cases, present them for approval first.
3. **Build** it in the existing style: reuse current screens, helpers and tables, and keep the UI simple.
4. **Validate before handing over:**
   - **API checks** against a **copy** of the database (`TESTLAB_DB` / `TESTLAB_PORT` let you run a copy on another port). Never use the real `data/testlab.db` for tests.
   - **UI check** in a real browser.
   - **Re-run the existing validation scripts**, so that nothing that worked before breaks.
5. **Report honestly** what was done, what was checked, and what is not done or not verified.

## 6. Definition of done (check every item)
- [ ] A tester can use the feature without explanation, and the screen is not more crowded than before.
- [ ] Existing features, data, test cases, run history and reports still work, with no regressions.
- [ ] No duplicates; history is append-only; old builds are untouched.
- [ ] Works on US13 and US3; Production is protected by the run code, and only read-only cases run there.
- [ ] No credential appears in code, logs, reports, screenshots or API responses.
- [ ] Automated runs are headed (visible) and still run in parallel across environments.
- [ ] Results shown are real (from the database or Playwright output).
- [ ] Code is plain, commented JavaScript in the right folder; tests follow the ID and tag convention.
- [ ] Validated on a database copy, plus a UI check; results reported to the tester.

**When in doubt, choose the option that is simpler for the tester, safer for the data and honest about results, and ask the tester before changing how testing works.**
