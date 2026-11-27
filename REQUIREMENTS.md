# HRMNest – Modular QA Automation Framework: master instructions (tester, 27-Nov-2026)

## 1. Stack
JavaScript (no TypeScript) · Playwright · Node.js · Playwright APIRequestContext for API calls · Playwright HTML Reporter · a separate HTML/CSS/JS dashboard on a Node.js backend.

## 2. Environments
- US3, US13 and Production, configured in one place and selected at runtime.
- URLs and credentials come from environment variables, never hard-coded.
- The same approved test cases run everywhere, with no duplicated scripts.
- **US13 first**, then US3 after validation.
- Production: approved non-destructive tests only, with explicit confirmation for every run.

## 3. Browser (very important)
- Chromium, **headed** (`headless: false`), visible window, slowMo where useful, sensible window size.
- Screenshots on failure, execution logs.
- Headless is never the default.
- The dashboard's **Run** opens a real visible Chromium window. No fake animations.

## 4. Phase order
1. **Smoke**
2. **Sanity:** changes and bug fixes.
3. **Regression:** positive, negative, boundary, validation, permission, integration and earlier bug scenarios.
4. **E2E:** onboarding, profile completion, shift assignment, check-in/out, leave apply/approve, attendance ↔ leave, other HR workflows.

A phase starts only after the previous one is approved.

## 5. Per module: 8 steps
1. Analyse the module (knowledge base + live UI).
2. Prepare the test cases.
3. Present them in a table: **Test Case ID · Scenario · Preconditions · Test Steps · Expected Result · Priority · Test Category**.
4. **Wait for approval.**
5. Automate the approved cases only.
6. Run them in visible Chromium.
7. Validate the results and write the report.
8. **Wait for explicit confirmation** before the next module or phase.

## 6. UI vs API
- **UI:** login, navigation, forms, clicks, dropdowns, workflows, UI validation, E2E.
- **API:** test-data creation and preparation, reading records, checking backend responses, safe clean-up of automation-created data.
- API never replaces UI testing.
- Inspect the real network requests first. Never invent endpoints or payloads.

## 7. Dashboard
- Choose the environment (US3 / US13 / Production), the phase (Smoke / Sanity / Regression / E2E) and the modules.
- See the approved test cases.
- Start runs, watch progress and see the real results.
- See screenshots and error logs, and open earlier reports.
- Production needs explicit confirmation.
- Results are never faked.

## 8. Reports
Each report shows:
- environment, build version, module and phase;
- per test case: ID, name, Pass / Fail / Skip, expected result, actual result, duration;
- screenshots and error logs.

Each failure is classified as one of:
- **application defect**
- **automation script failure**
- **environment issue**
- **test-data issue**

## 9. Code quality
- Readable JavaScript for a manual QA engineer learning automation.
- Descriptive test names, meaningful variable names, comments on important steps.
- Steps mirror the manual test cases.
- Reusable page objects and helpers, but no heavy abstractions and no logic hidden in generic utilities.

## 10. Production safety
- Nothing destructive, no bulk creation, no deletes, no changes to real employee data.
- Dedicated test accounts only.
- Prefer read-only checks.
- Explicit confirmation before every run.
- Unsafe scenarios are skipped.

## 11. Implementation
Build incrementally: the core framework first, then one approved module at a time. Keep earlier approved cases and working automation intact.

## 12. Current task
**Authentication / Login – Smoke**, on US13. Test cases first, then wait for approval. No code until the tester approves.

## Decisions (27-Nov-2026)
- Automation signs in on US13 with **US13-A6** (believed Admin; confirm the role after the first sign-in). The password goes only into `.env`.
- Invalid-login checks use an **unregistered test email**, never a wrong password on a real account (lock-out risk).
- Forgot Password and Sign Up: check that they are present and that navigation works. Never submit them, because that would send security emails.
- Earlier requirements still stand: temp-mail addresses for new test employees (passwords saved in the local accounts file only); our existing test-case workbooks are the source, and new cases are added as needed.
