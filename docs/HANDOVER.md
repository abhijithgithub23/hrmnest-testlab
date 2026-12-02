# Handover (27-Nov-2026)

For the next Claude session in this folder. It condenses the session that set up this project
(run from `~/Documents/hrmnest-sanity`). Read `CLAUDE.md`, `docs/DEVELOPER-PROMPT.md` and
`docs/MERGE-PLAN.md` too; this page holds what they do not: where things stand right now and
what the user is waiting for.

## What happened in that session

1. The user explained HRMNest Sanity (TypeScript Playwright suite + tester UI on port 4310) and how it works.
2. The user received **Test Lab** by wetransfer (`~/Documents/hrmnest-sanity/wetransfer_hrmnest_2026-11-27_1019/HRMNest`)
   and decided: **Test Lab is the main app; merge Sanity's features into it, following Test Lab's
   architecture and UI.** They gave the developer prompt now saved in `docs/DEVELOPER-PROMPT.md`.
3. A plan was proposed and approved, with these decisions: JavaScript only; this new folder with its own git;
   anyone may approve cases for now; always headed, pauses only on Smoke; localhost by default with a
   setting to share; **test-account credentials configurable in the frontend** (the user's own request);
   on shared case IDs Sanity's version wins for automated cases (Test Lab text kept in history).
4. **Phase 0** done and committed (`78a610c`, Test Lab as received). **Phase 1** (foundation) done,
   **not committed**: the user was asked to review it (`git diff`) and say whether to commit.

## Where things stand (updated 27-Nov-2026, second session)

- **Phase 1** committed by the user as `56c8131`.
- **The 12 differing IDs** were reviewed: Sanity keeps every ID; Test Lab's 6 different checks move to
  new IDs (table and outcome in `docs/MERGE-PLAN.md`).
- **Phase 2 undone (27-Nov-2026, third session).** The user does not want HRMNest Sanity's test cases
  in Test Lab, in any suite: only the 881 cases that came with Test Lab stay. The import (commit f08dedb)
  had run once on the real database; it was reversed from its own backup and `server/importSanity.js`
  removed. Details in `docs/MERGE-PLAN.md` ("Phase 2 undone"). `npm run validate` 20/20.
- Small UI changes with it: the case's edit history shows "Import" and the earlier scenario ("was: …");
  a state the drawer does not know (Sanity's v1 "extended") shows by name, not as "New"; dates without
  a time (Sanity's approvals, build release dates) show without a made-up time.
- **Still not verified (from Phase 1):** a successful sign-in through `utils/signInProcess.js` and a full
  fixture-based test on firescue. It needs the firescue logins, which only the user can enter
  (My HRMNest logins → "Used in runs as").

## Merge of the updated Test Lab (30-Nov-2026)

The user's request: bring the updated Test Lab (`~/Downloads/hrmnest-testlab-updated/HRMNest`, no git)
into this folder; **the updated version wins every conflict.**

- How: branch `testlab-updated-2026-11-30` = the updated folder on top of "Test Lab as received"
  (`f1be31b`), runtime files left out (`.env`, `data/`, `node_modules/`, `reports/`, `test-results/`,
  `.cache/`). Merged into `main` with "updated wins" (`git merge -X theirs`), left uncommitted for review.
- What came in: 155 new files (about 150 specs in `tests/e2e`, `tests/regression`, `tests/sanity`,
  `tests/smoke`; page objects; `utils/` helpers incl. `timeTravel`, `loginPool`, `sanity`, `datePicker`;
  Failed cases, Help and Approvals screens; `server/autobug.js`, `server/modules.js`, `config/parallel.js`),
  and the updated version of every file both sides had changed. Playwright lists 1,853 tests in 134 files.
- The updated version already carries the Approvals of Phase 1 ("brought back from the earlier Test Lab").
  It has its own run design (Run as Admin / Employee, speed, several browsers, a login pool). Where Phase 1
  had changed the same files, the updated file was taken whole: a line-by-line mix did not run (a label
  declared twice in `core.js`, two `projects` in `playwright.config.js` that dropped the Production
  `@prod-safe` filter).
- Kept from this folder on top: Test Lab opens on this computer only unless Settings → "Who can open Test
  Lab" is on (or `TESTLAB_HOST`); dates without a time show without a made-up time; the case-state tag in
  case lists; `CLAUDE.md`, `docs/`, `scripts/validate.js` (adapted: 14 checks, all pass).
- **No longer wired in (files kept, unused):** the write guard (`utils/writeGuard.js`), sign-in outside the
  test (`utils/signInProcess.js`, `utils/accountSessions.js`), Run as for every account role
  (`config/accountRoles.js`, "Used in runs as"), "Writes approved", known defects in the run summary
  (`utils/knownIssues.js`), `utils/fixtures.js` of Phase 1 (replaced by the updated one), `utils/caseIds.js`,
  `utils/pageWatch.js`, `utils/testData.js`, `utils/app.js`. The database columns they added stay.
- Checked: `node --check` on every file, every relative `require` resolves, `npm run validate` 14/14,
  `playwright test --list`, and a browser check on a database copy (Runs, Approvals, Settings, E2E suite,
  Failed cases, Help: no page errors). Backup of the real database before the restart:
  `data/backups/testlab-before-merge-updated-20261130124720.db`.

## ADO integration (30-Nov-2026)

The user's decisions (word for word in `docs/DEVELOPER-PROMPT.md`, section 2, "ADO"):
- every tester connects **their own** ADO from the dashboard (token + area path); nothing shared or hard-coded;
- a pushed bug starts in **Ready To Work**, tag **test-lab**, no assignee; push one, selected or all;
- only `test-lab` bugs sync, and each tester syncs **only the bugs they pushed**;
- retest Verified → ADO **UAT**; the bug stays in Verified until ADO puts it back to **Ready To Work**;
  Reopened → ADO Ready To Work with comment and proof; Blocked / Unable to Test → comment only.

ADO is a self-hosted Azure DevOps Server (`https://ado.debugtrail.com/Netstratum/HRMNest%20Project`).
It can be reached from this computer (curl and Node) and accepts Basic sign-in, so a Personal Access
Token works: a request without credentials gets a 401 offering Bearer, Basic and NTLM.

- **Stage 1 (connect + push): built** on branch `ado-sync-stage1` (worktree `.worktrees/ado-stage1`,
  kept apart because another session was committing to `main`). Files: `server/ado.js`,
  `server/adoPush.js`, `server/routes/ado.js`, `scripts/fake-ado.js`, screens in `views-admin.js`
  (My ADO connection) and `views-bugs.js`. `npm run validate` 47/47 (12 ADO checks on the fake ADO);
  browser check on a database copy against the fake ADO.
- **Not verified against the real ADO** (needs the user's own token, entered by them in the dashboard):
  the API version it speaks, whether a new bug may start directly in Ready To Work (Test Lab falls back to
  "create, then move"), the area path list, attachment size limits, and that UAT exists as a state.
  Plan: the user connects, pushes one bug titled "Test Lab connection check – please ignore" to the area
  they choose, checks it in ADO, and closes it there themselves (Test Lab never deletes in ADO).
- Stage 1 was committed and merged into `main` (`1633932`).
- **Stage 2 (sync from ADO): built** on branch `ado-sync-stage2` (same worktree). `server/adoSync.js`:
  reads back only the bugs the tester pushed (`bugs.ado_pushed_by`), only while tagged `test-lab`
  (otherwise `bugs.ado_sync_note` says why); state, assigned to, title, fixed-in build; every state change
  in `ado_state_history`; every 5 min (Settings `ado.sync.minutes`), Sync now, and on opening a bug.
  A database copy never syncs by itself (`TESTLAB_DB` set) unless `TESTLAB_ADO_SYNC_SECONDS` is set;
  `npm run validate` sets it to 2 s and first removes every `ado_connections` row from its copy, so a
  real token can never be in a check. **The Verified-tab rule moved into stage 2** (sync is what would
  break it): `retestDecision` in `server/workflow.js` keeps a pushed, verified bug in Verified until
  `ado_state_history` shows ADO put it back to Ready To Work after the verification. `npm run validate`
  56/56; browser check on a copy against the fake ADO (Sync now, sync on opening, Verified tab, not followed).
- Stage 2 was committed and merged into `main` (`512c10c`).
- **Stage 3 (retest results to ADO): built** on branch `ado-sync-stage3` (same worktree). `server/adoRetest.js`,
  called by "Save retest" (`POST /api/bugs/:id/retests`, now async) for bugs pushed from Test Lab only:
  Verified → `ado.state.verified` (UAT), Reopened → `ado.state.pushed` (Ready To Work), Blocked / Unable to
  Test → comment only; System.History comment + the retest's proof as attachments; `test /rev` so it never
  overwrites a change made in ADO meanwhile (then it re-reads the bug with `refreshBug` in `adoSync.js` and
  the retest shows "not sent" with the new ADO state). Outcome in `retests.ado_update` ("sent: …" /
  "not sent: …"); "Send to ADO" (`POST /api/bugs/:id/retests/:retestId/ado`, latest retest only) retries.
  An ADO rule refusing the state change → the comment and proof still go, with a note. CSV bugs keep
  "prepared: …" and are never written to. `npm run validate` 63/63; browser check on a copy against the fake ADO.
- Stage 3 was committed and merged into `main` (`458da15`).
- **Real ADO, 30-Nov-2026 (user):** connect and push worked (bug #11712 in ADO). Its Verified retest did not
  reach ADO because the user's Test Lab had been started at 15:49, with stage 1 code only, which keeps
  retests as "prepared". Fix (branch `ado-fix-send-prepared`): the latest retest of a pushed bug that is
  still "prepared" and was recorded after the push shows **Send to ADO**; one recorded before the push is
  refused. After a restart the user presses Send to ADO on #11712. `npm run validate` 64/64.
- After this fix was merged, the worktree `.worktrees/ado-stage1` and the branches `ado-sync-stage1/2/3`
  and `ado-fix-send-prepared` were removed. **The user's instruction (30-Nov-2026): make changes directly
  in `main` from now on** (no worktrees or side branches).
- **Still not verified against the real ADO**: sync, and retests to ADO (stages 2–3); needs the user's token, entered by them.
  In particular: the HTTP status ADO Server returns when the revision check fails (Test Lab accepts 409/412
  and the TF26071 / TF401289 messages), and whether moving to UAT needs extra fields in the HRMNest process.

## Runs started outside Test Lab (30-Nov-2026)

The user's report: 7 smoke login cases failed on purpose in a run from **VS Code**, and none reached Failed
cases. Cause: Test Lab stored only the runs it started itself (and every report folder once, at start-up),
and VS Code keeps one Playwright process, so the `RUN_DIR` the config set on its first run was reused: every
VS Code run wrote into the same folder (`reports/us13_2026-11-30T07-13-55`). Not caused by the ADO work.
- `server/routes/automation.js` `startOutsideRunImport()`: every 10 s, a new or changed `summary.json` in
  `reports/` (not one of Test Lab's own runs) is stored like a Test Lab run: results, Failed cases, evidence.
- `playwright.config.js` no longer reuses a `RUN_DIR` it set itself (`TESTLAB_OWN_RUN_DIR`); the summary
  reporter starts a new folder in `onBegin` if this run's folder already holds an earlier run's summary.
- `npm run validate` uses its own reports folder (`TESTLAB_REPORTS_DIR`) and compares the approval queue with
  what the real data holds at the start (the user's bug created `BUG-L1`, waiting for approval). 66/66.
- Checked on a database copy against the real `reports/`: after a restart the 7 failures appear, with evidence.

## One Azure DevOps page (1-Dec-2026)

The user asked why ADO lived in two places (My ADO connection, and the Azure DevOps mapping in
Settings & Audit). Both are now on one side-panel page, **Azure DevOps** (`#/ado`, `TL.views.ado` in
`views-admin.js`): "My connection" (each tester, open access) at the top, "Team mapping" (`settings.manage`
only, same `/api/settings`, still audited) below. The menu item shows for a tester who picked their name or
anyone with `settings.manage`. Settings & Audit no longer has the ADO form. Server messages, Help, the tour,
README and DEVELOPER-PROMPT say "Azure DevOps" instead of "My ADO connection".

## One shared Test Lab + Test Lab Runner (2-Dec-2026)

The user's report: Nishla imported the leave cases (LP-…, 1,703 cases in their Test Lab) and pushed, but others
still saw 1,154. Cause: cases live in each computer's own `data/testlab.db` (not in git); a push carries only code.
The user's decision: **test cases must be shared, the same for every tester**, and the test browser opens on the
**tester's own computer**. Host: "do what's best" (not decided; see below).

- **Built:** one shared Test Lab (the hub) holds all data; `npm run runner` on each tester's computer
  (`scripts/runner.js`) pairs once with a one-time code (Runs › Connect my computer; X25519 + HMAC proofs, the code
  never travels) and then takes that tester's runs: Playwright runs there, the log, `live.json` (with a failure's
  screenshot first), the summary and every report file go back in sealed 4 MB parts (`server/runners.js`,
  `server/runnerCrypto.js`, AES-256-GCM, replay-checked). The hub stores them with the existing code. Stop, the
  next browser type, a computer that goes silent (run ends after 2 min, results stored when it comes back), a hub
  restart during a run (`runner.json` in the run folder) are handled. Temp-mail windows open on the tester's
  computer (`server/tempMailWindows.js`); run-data calls go through the sealed channel (`/api/runner/forward`).
- Without a connected computer, a run starts only for a request from the hub's own computer (127.0.0.1); from
  another computer it is refused with "Connect my computer".
- `npm run cases:merge -- <their testlab.db> [--apply]` (`scripts/merge-cases.js`): new case IDs only, with
  suites, edit and state history; backup first; IDs that differ are listed, never changed. Checked on copies only.
- Checks: `npm run validate` 117/117 (6 new runner checks with a stand-in for Playwright, `scripts/fake-playwright.js`;
  HRMNest never contacted). UI check in headless Chromium on a database copy: Runs line, code dialog, a computer
  connecting live, run card "💻 <computer>"; no page errors.
- **Not verified yet:** a real run from a second computer over the network (needs the user).
- **Stop on Windows (tester's report, 2-Dec-2026):** Windows has no real signals, so Stop ends Playwright before its
  reporters write `summary.json`; the stopped run never ended (validate's Stop check failed on Windows). Now a run
  without a summary gets one made from `live.json` (`server/stoppedSummary.js`: `overall: interrupted`, `endedEarly`),
  by the runner before sending and by `run.finish()` for runs on the hub's own computer. `scripts/fake-playwright.js`
  ends at once on Stop on Windows, or with "hardstop" in the label, so `npm run validate` checks that path everywhere.
  Not done: a gentler stop (a STOP file a fixture checks between tests) — the test that is running is still cut off.

**Waiting for the user (shared Test Lab):**
1. Choose the host computer (recommended: an always-on machine; otherwise the one whose database has the most
   cases, Nishla's). On it: Settings → Share on the network → on, restart.
2. Bring the other databases' cases in: `npm run cases:merge -- <copy of their data/testlab.db>`, then `--apply`.
3. Every tester on the shared Test Lab: add themselves, re-enter **My HRMNest logins** and **Azure DevOps** there
   (logins and ADO tokens are encrypted with each Test Lab's own `data/secret.key`; they cannot be copied over).
4. **Security decision:** access is "open" (anyone who can reach the address picks any tester's name). On a shared
   network that lets anyone start runs, connect a computer under another tester's name and so receive that tester's
   HRMNest logins in a job. Switching to the Test Lab sign-in (`access.mode = login`, "kept for later") is the
   user's decision; until then share the address only inside the team's network.

## Language standard (2-Dec-2026)

The user asked for one human-friendly language standard across Test Lab (bug reports, test cases, screen text,
run reports, US3 and US13 alike). Done in this session, uncommitted:
- `docs/LANGUAGE-STANDARD.md`: ten rules, the glossary (server, build, testing type, test case, run, proof, login …),
  and the standard per area. Help has a new topic "Writing clear test cases and bugs" and a longer glossary.
- `dashboard/public/js/language.js`: the rules as checks, shared by the case form (live **Wording** hints, advice
  only), `npm run language` (`scripts/check-language.js`) and `npm run validate` (runs `--code-only` first: a vague
  phrase in screen or server text fails validation; `language-ok` on a line opts out for HRMNest's own wording).
- Unexpected server faults are no longer shown raw (`messageFor` in `server/http.js`); the page explains a request
  with no reason or no answer (`core.js`); failed tests get a plain "Actual result" from `utils/plainError.js`
  (timeouts, network, a value that differed, a covered button …); unclassified failures say what to do.
- "Create bug": no vague fill-ins ("works as described …", "(not recorded)"); the description says what was tested,
  where, and what went wrong. The `[Auto]` / `[Manual]` title stays (tester's decision, 30-Nov-2026).
- Wording: "server" instead of "environment" (page "Servers & Builds"), "testing type" instead of "suite",
  "proof" instead of "evidence" on screen.
- **Not done, waiting for the user:** rewording the existing cases. `npm run language` found 759 of 3,096 cases
  with something to look at (572 titles written as paragraphs, mostly the LP leave cases; 12 cases without steps or
  expected result). Rule 4 needs the reviewer for that. The 3,656 `expected()` / `actual()` texts in the specs are not
  reworded either. The "Regression Suite" menu label (the others say "… Testing") was left as it is.

## Run speed, Phases 0 + 1 (2-Dec-2026)

The user asked for much shorter runs (all testing types). Plan approved with six decisions (yes to all): fast by
default, background for big runs, one Admin login may be shared by several browsers (after the user's own check),
traces off by default, per-browser QA data, API shortcuts for preconditions case by case. Order: Phase 0 (measure) +
Phase 1 (stop waiting for nothing) now; Phase 2 (parallel by what a test touches, data per browser), 3 and 4 later.
Done in this session (a second session did the language standard at the same time), uncommitted:
- **Phase 0, measuring:** `reporters/summary-reporter.js` splits each test's time (signing in, page loads, fixed
  sleeps, networkidle, hidden timeouts, waiting for the app, set-up hooks …) into `summary.json` / `summary.md`, with
  the run's settings (speed, browsers, speed-ups, traces). Runs › **⏱ Where the time went** (`/api/run-timing`) shows it
  per module and slowest case, and compares two runs: time per kind, the same cases' time, and every case whose result
  differs. Speed-ups **off** (Runs, Test Lab Admin) runs the old way, for the baseline.
- **Phase 1:** `utils/settle.js`: `pause(page, ms)` replaced 1,623 fixed sleeps (1–10 s, not in loops: returns when the
  app has had no request open for 0.8 s, never later than before), `appReady()` the networkidle waits (openMenu was
  networkidle 60 s + 1.5 s), `waitOrGiveUp()` 62 swallowed 30–120 s waits (gives up once the sidebar shows and nothing
  loads for 5 s). `signIn()` puts a saved session back on a blank page at the app address (one app load, not two) and
  is one "Sign in as …" step. `utils/envHealth.js` + `utils/fixtures.js`: preflight, and after 3 environment failures
  in a row the rest are "Not run – environment down" (one test looks again every 2 min). QA masters checked once per
  run. Speed: `server/runSpeed.js` (Automatic: Smoke watch, Regression / E2E or > 50 cases background, others fast).
  Traces only for "Try to reproduce". Checks: `npm run validate` (121), incl. `scripts/speed-check/` (a stand-in app,
  never HRMNest). **Not measured on HRMNest yet:** the user runs the baseline (Speed-ups off) and the same cases with
  speed-ups, then compares them in ⏱; any case whose result changed must be looked at before Phase 2.
- Not done in Phase 1 (needs test rewrites, Phase 2): a second signed-in tab per role instead of signing in again when a
  test switches user (now one app load per switch instead of two).

## Run speed, Phase 2: lanes (2-Dec-2026)

The user said "start phase 2". With several browsers, each case now runs in the lane of what it touches instead of the
file-name word list (config/parallel.js, still used with Speed-ups off):
- `config/lanes.json`: an audit of all 136 spec files (seven reviewers, one rubric) — lane per file and per case, with
  "touches" / "why". Lanes: parallel (side by side), employee (one browser per employee login), slow / not audited /
  written cases (one at a time), alone (at the end, nothing else running). "chain" files keep their order; a chain
  file's alone cases run alone **in their place** (`utils/laneLocks.js`: the others wait). Teams ("group": files that
  share run state — e2e-lp, e2e-leave, e2e-ats, e2e-ts-week, e2e-org-jobtype, sanity-ts) run in file order on one browser
  each; "mutex" (qa-employee-ids: files that create QA employees with the next proposed ID) never run at the same time.
- `config/lanes.js` builds the Playwright projects (playwright.config.js); the "alone" stage is a run-last (teardown)
  project limited to the run's chosen IDs (Playwright runs a teardown project in full), so only Test Lab runs (with
  `--grep` IDs) have it. The lanes of a run are written to `<run>/lanes-of-run.json` (too long for an environment
  variable on Windows). Cases of the employee lane, team cases on the employee and written cases keep an employee login
  for their whole run (`utils/fixtures.js` `_lanes`).
- Runs page (Test Lab Admin): browsers 1–12 (never more than the computer's cores), **Share the Admin login between
  browsers** (off by default — on only after the user's check that one Admin login stays signed in in two browsers),
  **Employee cases at the same time** (1 by default; employee login 2, 3 … then use their own name / ID / branch:
  `utils/employeePool.js`, read once per run from Active Employee unless "employee <n> ID / branch" is in test data).
  The hint shows how many cases go side by side / on the employee browser / one at a time / alone at the end.
- Checks: `npm run validate` 127, incl. a real 4-browser run of the lanes on stand-in cases (`scripts/speed-check/lanes`).
- **Typical run without yes (spec cases):** 507 side by side, 431 employee lane, ~320 in seven teams, 36 slow, 96 alone at
  the end, 23 alone in place. **With one employee login, the 815 cases on the Run-as employee's data still run one after
  another** — more employee logins with the same kind of test data are the next big step (decision 5). The ~500 written
  cases (shared LP cases, step runner) are not audited: one at a time, sharing the employee login.
- Order issues the audit found that are older than the lanes (same order as before, not changed): sanity SAN-AUTH-009
  before SAN-AT-004 / SAN-RBA-004 (all need a yes); 06-leave-actions runs before 06-leave-review's E2E-LV-035;
  02-org-designation-department reads what 02-org-job-type creates but comes first; SAN-AT-005 / E2E-LV-034 leave an
  approved leave today that turns off the Run-as employee's Check In for the day.

## Run speed, Phase 3: more employee browsers (2-Dec-2026)

Phase 3 as first planned was checked against the code and mostly dropped: the long server waits (Advanced policy
10–35 min) are in the slow lane, off the critical path (~1 h in a normal run); midnight cases only run with a yes; only
51 cases apply a leave purely as set-up (~20 min per full run, with request-recording code and 23 helpers changed); a
"second tab per role" would show stale data unless it reloads, which costs the same app load as signing in again; the
≥ 10 s sleeps are what the cases test (62 s check-in sessions, bells within a minute, "wait ≥ 10 s"). The user chose
(question, 2-Dec-2026) the real bottleneck instead: the single Run-as employee (≈ 815 employee cases + ≈ 500 written
cases queue on it).
- Runs › **Prepare employee browsers…** (Test Lab Admin, never Production): a set-up run (`tests/setup/employee-clones.spec.js`,
  no case ID, skipped unless `PREPARE_EMPLOYEES`) reads the Run-as employee's edit page **without saving** (job type,
  title, branch, designation, department, joining / confirmation date, supervisor, work permit, shift type, working hour —
  `utils/employeeClones.js`) and adds 1–5 QA employees "QAEmp<n> Auto …" with the same values and their own temp-mail
  address. Permanent (HRMNest cannot delete employees); the report lists any field it could not copy.
- The tester then saves each login from its welcome mail, signs in once and completes the profile with the same Gender
  and Marital Status (Personal tab; leave policies use them), and raises **Employee cases at the same time**.
- **Not tried against HRMNest yet** (Claude does not start runs): reading the edit page and the date format there are
  new; the first real run's report shows what was copied.

## Waiting for the user

0. **The merge (30-Nov-2026):** review and commit it (`git commit`), then restart Test Lab (the running one
   still has the old code). `CLAUDE.md` rules 1 and 3 describe the write guard, "Writes approved" and
   sign-in outside the test, which the merged app no longer uses, and the updated tests drive Time Machine
   (after a "yes" prompt), which rule 3 blocks: the rules need the user's decision.

1. **Phase 3 is on hold:** converting Sanity's tests would bring its cases back. What, if anything, of
   HRMNest Sanity should still come into Test Lab is the user's decision.
2. Optional fixes offered, not done without their OK: Test Lab's own login tests type passwords inside
   the test (they can reach failed-test traces in `reports/`); its navigation test waits for `networkidle`
   (never comes on HRMNest).
3. Decisions from the manual gap analysis (`docs/reference-manual-gap-analysis.md`, section 8), none
   acted on:
   - Write guard: add the ATS shortlist and approve calls to `DENIED`; block the GETs that write
     (`configs/generate|verify/mails`, the Auto Allocate preview `GET /v4/auto_allocation`); add Rotation
     Generate.
   - HRMNest Sanity's "permanent paused" PW Sanity Job: the server sets it back to Active within minutes,
     because its closing date is ahead.

## Next phases

- **Phase 3 (on hold, see above):** convert Sanity's tests (`src/`, `tests/` in the Sanity repo, ~10k lines of TypeScript)
  to plain JavaScript, module by module (Smoke → Sanity → Regression → E2E), titles in Test Lab's
  convention plus `@writes` and `@needs-<account>` tags, using `utils/fixtures.js`. Run each module headed
  on firescue, report, wait for the user's OK. Sanity's helpers (`src/ui.ts`, page objects) move with the
  first module that needs them. When a case's test moves, update its `automation_ref` (now "HRMNest
  Sanity: … not yet moved to Test Lab").
- **Phase 4:** useful tools (leftovers finder, explore, access map), docs, retire Sanity's tester UI.

## Things to know

- **Credentials:** never read `.env`, `data/secret.key`, `.auth/` or `hrm_accounts.password_enc`; never
  type a password. The moved tests sign in in a separate process (`utils/signInProcess.js`) because
  Playwright traces record typed values.
- **Never use the real `data/testlab.db` for checks:** copy it (`TESTLAB_DB`, `TESTLAB_PORT`). Check
  servers must be stopped afterwards (find them with `ss -ltnp`; `pkill -f <text>` can kill your own shell).
- Test Lab's database came with Haripriya's saved logins: US13 organisation **revathy** and two US3
  organisations, not firescue. Sanity's writes are approved only on firescue and Max.
- The KB (Nishla's Obsidian vault) is on a Windows path in Sanity's CLAUDE.md and is not reachable
  from this Linux machine.
- The original wetransfer folder and Sanity's tester UI (port 4310) were left untouched.
- **HRMNest Reference Manual** (a tester's PDF, client confidential, `~/Downloads/HRMNest_Complete_Application_Reference_Manual.pdf`):
  a gap analysis against the code is in `docs/reference-manual-gap-analysis.md` (27-Nov-2026). The manual
  describes US3 3.10.4, while Test Lab runs on US13 3.7.18. Do not take expected results from it; its
  summary says why.
- The HRMNest source is at `~/HRMNest/HRMNest-Client-V2` and `~/HRMNest/hrmnest`. US13's client is branch
  `origin/QA`, US3's is `origin/QA-TEMP`. Read them only; never read the server's `config/`.
- Memory from that session lives under the hrmnest-sanity project, not this one; this page replaces it.
