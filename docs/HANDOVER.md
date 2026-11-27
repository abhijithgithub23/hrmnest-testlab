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

## Waiting for the user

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
