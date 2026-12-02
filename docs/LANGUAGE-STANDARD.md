# Test Lab language standard (2-Dec-2026)

Every word in Test Lab is written for a tester with basic QA knowledge: someone who knows what a test case, a
build and a bug are, but has not read the code. They should understand every screen, test case, bug report,
instruction and message without asking anyone what it means.

This standard applies to everything Test Lab shows or produces: screens, messages, Help, test cases, bug reports
(in Test Lab and pushed to Azure DevOps), run reports and Failed cases. It applies to US13, US3 and Production
alike. `docs/DEVELOPER-PROMPT.md` points here; every change follows it.

## 1. The ten rules

1. **Say exactly what happened.** Name the thing, the value and the cause: "ADO refused the token: it has expired",
   not "Something went wrong".
2. **Say what to do next** when the reader has to act: "Add an Admin login in My HRMNest logins, then run again."
3. **Short sentences, familiar words.** One idea per sentence. "Pick", "run", "save", "check" before "select",
   "execute", "persist", "validate".
4. **One word for one thing.** Use the words in the glossary (section 2) and only those.
5. **No vague words.** Never "something went wrong", "not working", "check properly", "works fine", "as expected",
   "an error occurred", "invalid input" or "etc." without the detail they leave out. `npm run language` finds them.
6. **Quote what is on the screen exactly**, in double quotes, with HRMNest's own spelling and capitals:
   `Click the "Leave Builder" button`, `the toast "Leave Applied Successfully"`. Quoted text is never reworded.
7. **No hidden jargon.** Code words (null, undefined, payload, endpoint, 500, ENOENT, stack trace, spec, locator)
   do not appear on their own. When a technical detail helps (an error code, an HTTP status), it comes *after* the
   plain sentence, in brackets: "HRMNest did not answer (HTTP 502)."
8. **Accurate before simple.** Never drop a fact to make a sentence shorter. If a rule has an exception, say it.
9. **Natural, not robotic.** Write as a careful colleague would say it. No "Kindly", "Please be informed",
   "Operation completed successfully", "Oops!", and no exclamation marks.
10. **Do not change meaning while rewording.** Rewording never changes what a test checks, an expected result,
    or what a button does.

## 2. Glossary: the words Test Lab uses

| Use | Meaning | Do not use |
|---|---|---|
| **Test Lab** | This application | the tool, the system, the dashboard |
| **HRMNest** | The product being tested | the app, AUT, the application under test |
| **server** | US13, US3 or Production: where HRMNest runs. The bug report template keeps its field name "Environment". | environment, env, instance, tenant |
| **build** | The HRMNest version a server runs, e.g. 3.7.19. Quote it with every result and finding. | version, release (except in "release notes") |
| **current build** | The latest build of a server; results are shown for it | active build, live build |
| **organisation** | A company inside HRMNest (the QA organisation, Max) | tenant, org (in sentences), company |
| **test case** (short: **case**, once the reader knows it is a test case) | One check with an ID, title, preconditions, steps and expected result | test, TC, scenario (as a noun for the whole case) |
| **title** | The one-line name of a test case (the field is labelled "Test scenario") | description, name |
| **testing type** | Smoke, Sanity, Regression or E2E | suite, section, category, phase |
| **module** | An HRMNest area: Leave, Attendance, Employee … | component, feature (a feature is a part of a module) |
| **run** | Test cases that Test Lab runs automatically in a browser | execution, job, test run, launch |
| **run by hand** / **record a result** | A tester performs the case and records the result (button: Execute) | manual run, manual execution |
| **step runner** | The part of Test Lab that follows a written case's steps automatically | engine, interpreter, parser |
| **Pass / Fail / Blocked / Not Run** | The result of a test case | OK/NOK, success/failure, error |
| **Blocked** | The case could not be finished because something outside it stopped it; the reason is always given | stuck, pending |
| **Skipped** | A run left the case out on purpose; the reason is always given | ignored, not executed |
| **Verified / Reopened / Blocked / Unable to Test** | The result of a retest | fixed, closed, passed |
| **retest** | Checking a bug again on a new build | re-test, recheck, revalidation |
| **failure type** | Application defect, Automation script failure, Environment issue, Test-data issue or Known defect (fixed names) | root cause, category |
| **proof** | A screenshot or screen recording saved with a result or a bug (the bug template field is "Attachment/Link") | evidence, artefact, attachment (in sentences) |
| **login** | An HRMNest username and password saved in My HRMNest logins | account, credentials, user (for a login) |
| **Run as** | Which saved logins a run signs in with | impersonate, use account |
| **sign in / sign out** | What a person or a test does with a login (HRMNest's own "Login" button is quoted as it is) | log in, login (as a verb), authenticate |
| **test data** | The tester's own values for a server and organisation (`{data:…}`) | fixtures, seed data |
| **QA data** | Records whose names start with "QA" (or "US3-QA", "QA Auto"): the only data tests create or change | test records, dummy data |
| **clean-up** | Putting back what a test changed; what could not be put back is listed under "Clean-up" | teardown, rollback, revert |
| **Approvals** words | Proposed, Awaiting approval, Approved, Active, Needs maintenance, Deferred, Retired; actions Approve, Send back, Send for approval | |
| **Failed cases** words | Create bug, Try to reproduce, Dismiss | triage, discard |
| **Azure DevOps (ADO)** | Write "Azure DevOps (ADO)" the first time on a screen, then "ADO" | DevOps, AzDO, TFS |
| **push** / **sync** | Push: send a bug to ADO. Sync: read a pushed bug's state back from ADO | upload, export, import (for ADO bugs) |
| **run code** | The code every Production run needs | PIN, password (for the run code) |
| **Test Lab Runner** / **your computer** | The program that opens a tester's runs on their own computer | agent, worker, node |

**US13 and US3.** Both servers use the same words in Test Lab. When HRMNest itself labels something differently on
the two servers (for example "Designation" on US13 where the source says "Role"), quote the label of the server the
text is about, and when a case covers both, give both: `"Designation" (US13) / "Role" (US3)`.

## 3. Test cases

| Part | The standard | Example |
|---|---|---|
| **Title** | One line, about 15 words or fewer: the screen or feature, what is done, and the outcome. Starts with the subject, not with "Verify" or "Check". Details belong in Preconditions or Expected result. | ✔ `Apply Leave refuses a start date in the past` ✘ `Verify leave` ✘ a 600-character paragraph |
| **Preconditions** | Who is signed in (Admin / Employee), on which server, and what data must exist before step 1. Write "None" when nothing is needed. | `Signed in as Admin on US13. A Basic leave type "QA Casual {random}" with 10 leaves exists.` |
| **Steps** | Numbered `1.` `2.` `3.`, one action per line, the on-screen text in double quotes. Say where to click and what to type; never "fill the form" or "check properly". | `3. Choose "Casual Leave" in the "Leave Type" field` |
| **Expected result** | What the tester sees: the message (quoted), the value, the state. Specific for every step that matters. Write what happens, not what "should" happen. | ✔ `The toast "Leave Applied Successfully" shows and the leave is listed in Leave Status as "Pending".` ✘ `Leave should be applied properly.` |

**Steps that run automatically** keep the fixed forms of `docs/step-language.md`: those forms already follow this
standard (one action per line, numbered, screen text quoted). Rewording a step must never change its form.

**Existing cases are not reworded automatically.** A case's wording, and above all its expected result, changes
only with the reviewer's approval (CLAUDE.md rule 4). `npm run language -- --csv <file>` lists every case that
misses the standard, with what to improve, for the reviewer to work through.

## 4. Bug reports

Test Lab uses the team's bug report template (`server/bugReport.js`): Bug Summary, Steps to Reproduce, Expected
Result, Actual Result, Severity, Priority, Environment, Build, Browser, proof and remarks.

| Part | The standard |
|---|---|
| **Bug Summary (title)** | Says what is wrong with HRMNest, where: `Leave Balance shows 0 after an approved leave is cancelled`. Not "Leave issue", not "Bug in leave". A bug created from a failed case starts with the case's title; the tester sharpens it before pushing to ADO. |
| **Description** | One or two plain sentences: what was tested, on which server and build, and what went wrong. |
| **Steps to Reproduce** | Numbered, one action per line, starting from a stated precondition. Someone who has never seen the bug can follow them. |
| **Expected Result** | What HRMNest should show, from the test case's expected result or a confirmed rule. Never "works as expected". |
| **Actual Result** | What HRMNest showed, in plain words, with the exact message in quotes. A technical error (a timeout, an HTTP status) comes after the plain sentence. |
| **Proof** | A screenshot or screen recording is required for every bug. |

## 5. Screen text

- **Page titles and headings:** the name of the thing, in the glossary's words (`Failed cases`, `Bug Retesting`).
- **Buttons:** a verb, plus the object when it is not obvious: `Create bug`, `Save retest`, `Push selected to ADO`.
  The button that confirms a dialog repeats the action (`Delete role`), never just "OK" or "Yes".
- **Labels and placeholders:** the field name as a noun; a placeholder gives a real example (`e.g. SAN-LV-030`).
- **Tooltips:** one sentence that says what the button does or what the value means.
- **Confirmation dialogs:** the title asks the question (`Disconnect ADO?`); the text says what will happen and
  what stays: "Your token is removed from Test Lab. Bugs you already pushed stay linked to ADO."
- **Warnings:** what may happen, and what the tester can do about it.
- **Messages:**

| Kind | Pattern | Example |
|---|---|---|
| Success | What was done, and where to find it when that is not obvious | `Bug L12 added with 1 proof file. Test case REG-LV-031 created; it waits in Approvals.` |
| Failure / refused | What was not done, why, and what to do | `Not saved: a test case with ID SAN-LV-030 already exists. Choose another ID.` |
| Blocked | What could not go ahead and what is in the way | `The run did not start: no Admin login is saved for US3. Add one in My HRMNest logins.` |
| Error inside Test Lab | Say it is Test Lab's own fault, what to do, and the technical detail last | `Test Lab could not finish this because of a fault in Test Lab itself. Reload the page and check whether the change was saved. If it happens again, tell whoever maintains Test Lab. (Detail: TypeError …)` |
| Test data | Which value is missing or wrong, and where it is set | `No value for {data:Combo} on US3: add it to your test data, then rerun.` |

## 6. Run reports and Failed cases

Every report answers four questions:

1. **What was tested:** server, build, testing types, modules and the number of cases, and who the run signed in as.
2. **What passed and what failed:** counts, then each failed case with its ID and title.
3. **Why a case was blocked or skipped:** always the reason, in a sentence (`Skipped: needs your yes because it
   switches on Time Machine for the whole server`).
4. **What to do about a failure:** the expected result, the actual result in plain words, the step that failed,
   the proof, and the failure type. Raw Playwright errors (`locator.click: Timeout 15000ms exceeded`) are turned into
   a plain sentence by `utils/plainError.js` (`Could not click the "Save" button: it did not appear within 15
   seconds.`); the raw error stays available underneath as the technical detail.

## 7. How the standard is checked

- `npm run language`: screen, server and report text (must have no vague phrase) and a summary of the test cases.
  `-- --cases` lists every case with findings; `-- --csv <file>` writes them for the reviewer.
- `npm run validate`: includes the screen and server text check, so a vague phrase in new code fails validation.
- The case form shows **Wording** hints while a tester writes or edits a case (title, preconditions, numbered
  steps, expected result, vague words). They are advice and never block saving.
- The rules live in one file, `dashboard/public/js/language.js`, shared by all three.
- A string that must keep HRMNest's own vague wording (for example to detect HRMNest's "Something went wrong"
  toast) is written in double quotes inside the text, or the line carries the comment `language-ok`.
