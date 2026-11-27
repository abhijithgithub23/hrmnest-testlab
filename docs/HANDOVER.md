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

## Where things stand

- Phase 1 changes: 20 modified files, 16 new ones (see `git status`). What they do: `docs/MERGE-PLAN.md`, "Phase 1".
- Checked: `npm run validate` 19/19 (database copy); UI check of Approvals, Runs, My HRMNest logins,
  Settings, case drawer (copy, made-up logins, no page errors); 4 of Test Lab's own Smoke tests
  (SMK-LGN-03/04/06/07, no login needed) passed headed on US13 with the new config; a synthetic run
  through the reporter and `storeRunResults` (several IDs per test, known defect, skip reason, leftover).
- **Not verified:** a successful sign-in through `utils/signInProcess.js` and a full fixture-based test
  on firescue. It needs the firescue logins, which only the user can enter (My HRMNest logins →
  "Used in runs as"). Only an unregistered address was tried (answered "no organisation found", no password leaked).

## Waiting for the user

1. **OK to commit Phase 1?** (Commit only when they say so; end the message with the attribution line.)
2. **Review the 12 case IDs that differ** between the two apps (table in `docs/MERGE-PLAN.md`) before Phase 2.
3. Optional fixes offered, not done without their OK: Test Lab's own login tests type passwords inside
   the test (they can reach failed-test traces in `reports/`); its navigation test waits for `networkidle`
   (never comes on HRMNest).

## Next phases

- **Phase 2:** one-time import of Sanity's catalog (`~/Documents/hrmnest-sanity/catalog/sanity-catalog.yaml`,
  429 cases, `status:` field = lifecycle state, 43 `approvals:` entries, last results in
  `catalog-state.json`) through `server/importer.js`, recorded in the `imports` table. Tier → suite:
  smoke → Smoke, basic → Sanity, regression → Regression, e2e → E2E, suite (SUITE-*) → Smoke.
  Test on a database copy first.
- **Phase 3:** convert Sanity's tests (`src/`, `tests/` in the Sanity repo, ~10k lines of TypeScript)
  to plain JavaScript, module by module (Smoke → Sanity → Regression → E2E), titles in Test Lab's
  convention plus `@writes` and `@needs-<account>` tags, using `utils/fixtures.js`. Run each module headed
  on firescue, report, wait for the user's OK. Sanity's helpers (`src/ui.ts`, page objects) move with the
  first module that needs them.
- **Phase 4:** useful tools (leftovers finder, explore, access map), docs, retire Sanity's tester UI.

## Things to know

- **Credentials:** never read `.env`, `data/secret.key`, `.auth/` or `hrm_accounts.password_enc`; never
  type a password. The moved tests sign in in a separate process (`utils/signInProcess.js`) because
  Playwright traces record typed values.
- **Never use the real `data/testlab.db` for checks:** copy it (`TESTLAB_DB`, `TESTLAB_PORT`). Check
  servers must be stopped afterwards (find them with `ss -ltnp`; `pkill -f <text>` can kill your own shell).
- Test Lab's database came with Haripriya's saved logins: US13 organisation **revathy** and two US3
  organisations, not firescue. Sanity's writes are approved only on firescue and Max.
- The KB (Nishla's Obsidian vault) and the HRMNest client source are on Windows paths in Sanity's
  CLAUDE.md and are not reachable from this Linux machine.
- The original wetransfer folder and Sanity's tester UI (port 4310) were left untouched.
- Memory from that session lives under the hrmnest-sanity project, not this one; this page replaces it.
