# HRMNest automation — setup on your computer

This is the HRMNest test automation: **Playwright tests** (Smoke 46 · Sanity 181 · Regression 472 · E2E 1,154) and **Test Lab**, the web app that runs them and tracks results.

## 1. Install (once)
1. Install **Node.js 20 or newer** (LTS) from nodejs.org.
2. Install **VS Code** and its **Playwright Test for VSCode** extension (Microsoft).
3. Unzip this folder, for example to `Desktop\HRMNest`.
4. Open PowerShell in that folder and run:
   ```powershell
   npm install
   npx playwright install chromium
   ```
   (Optional, only if you want those browsers: `npx playwright install firefox` — Firefox also needs Microsoft's *Visual C++ Redistributable X64*.)

## 2. Your own settings (once)
1. Copy `.env.example` to a new file named **`.env`** in the same folder.
2. Fill in **your own HRMNest test logins** (US13 / US3).
   - HRMNest allows **one login in one browser at a time** — use your own test accounts, never a colleague's, or you sign each other out.
   - Leave lines empty if you don't have them; those tests are skipped, not failed.
3. Never share your `.env`.

## 3. Run tests
**VS Code:** open the folder → **Testing** panel (flask icon) → expand `tests` → ▶ on `smoke` (or any file / test). Tick **Show browser** under *Playwright* to watch.

**PowerShell:**
```powershell
$env:ENV='us13'; npx playwright test tests/smoke
```
- `us3` instead of `us13` for US3. One test: `npx playwright test --grep "SMK-ATT-01"`. One module: `--grep "@attendance"`.
- Reports: `reports\<server>_<date-time>\html`.

**Test Lab (optional):**
```powershell
node dashboard/server.js
```
then open http://localhost:4600 — pick your name, add your HRMNest logins under **My HRMNest logins**, then **Runs**.

## 4. Rules the tests follow (please keep them)
- Test data only (`QA-` names). No real or personal data.
- **Production:** read-only `@prod-safe` tests only, started from Test Lab with the run code, with the QA lead present.
- Cases that change organisation-wide settings, delete, download, use Time Machine or Auto Allocate run **only with a yes for that run** (`RUN_YES=<case IDs>`); otherwise they are skipped.
- Invalid-login tests use an unregistered e-mail — never a wrong password on a real account (lock-out).
- A failed test is not a bug until someone has checked it (re-run, screenshot, compare with the test case).

## 5. Where things are
| Folder | What |
|---|---|
| `tests/` | the test cases (smoke, sanity, regression, e2e) |
| `pages/` | page objects — how each HRMNest screen is used |
| `utils/` | shared helpers (sign-in, login pool, Time Machine, temp-mail …) |
| `config/` | servers and which tests run one at a time |
| `dashboard/`, `server/` | Test Lab |
| `playwright.config.js` | main settings (speed, browsers, reports) |
