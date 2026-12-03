// ------------------------------------------------------------------
// Help — one place for all help text:
//   • Help page (#/help) with search
//   • "? Help" in the top bar → help for the screen you are on (drawer)
//   • a short first-time tour for each tester
// Keep the text short and in the words testers see on screen.
// ------------------------------------------------------------------
const HELP = [
  { id: 'start', screen: null, title: 'Getting started', body: `
    <ol>
      <li><b>Pick your name</b> on the start screen (or add yourself).</li>
      <li><b>Add your HRMNest logins</b> in <a href="#/logins">My HRMNest logins</a> — one per server (US13, US3, Production). Test Lab signs in once to check them and reads your HRMNest role. Passwords are stored encrypted.</li>
      <li><b>Choose the server</b> in the top bar: <b>US13</b>, <b>US3</b> or <b>Production</b>. Everything you see and run is for that server's <b>current build</b> (shown under its name).</li>
      <li><b>Run tests</b> in <a href="#/runs">Runs</a>, or record results by hand on the Smoke, Sanity, Regression and E2E pages.</li>
      <li><b>Look at failures</b> in <a href="#/failures">Failed cases</a> and decide: create a bug, try to reproduce, or dismiss.</li>
      <li><b>Retest fixed bugs</b> in <a href="#/retest">Bug Retesting</a>.</li>
      <li><b>Connect your ADO</b> in <a href="#/ado">Azure DevOps</a> to push your bugs to Azure DevOps.</li>
    </ol>
    <p class="muted">Production is protected: only read-only cases run there, and every run needs the run code.</p>` },

  { id: 'dashboard', screen: 'dashboard', title: 'Dashboard', body: `
    <p>A summary of the server chosen in the top bar, on its current build.</p>
    <ul>
      <li><b>Top boxes</b> — total test cases, and the latest result of each case on this build (Passed, Failed, Blocked, Not run). A case in two testing types is counted once.</li>
      <li><b>Pending retests / Verified bugs</b> — from Bug Retesting. Click to open.</li>
      <li><b>Testing type cards</b> — pass rate per testing type on this build.</li>
      <li><b>Time by module</b> — for each HRMNest module: the <b>estimated</b> time of a full run (per Smoke / Sanity / Regression) and the time <b>measured</b> on this build, with the slowest case. See <a href="#/help?topic=estimates">How estimates work</a>.</li>
      <li><b>Tester progress</b> and <b>Recent activity</b> — who did what.</li>
    </ul>` },

  { id: 'approvals', screen: 'approvals', title: 'Approvals — the life of a test case', body: `
    <p>Every test case has a state. <b>Only Active cases run in automated runs.</b></p>
    <p><b>Simple flow for a new test case</b> (existing cases are not affected: they stay Active):</p>
    <ol>
      <li>A new case (written in Test Lab, created from a bug, or a new automated test in the spec files) starts as <b>Awaiting approval</b>. The menu shows how many are waiting.
        The author chooses its <b>testing type</b> (Smoke, Sanity, Regression or E2E) — for an automated test, its tag (@smoke …). The case appears in that section <b>only after it is approved</b>; if it has no type yet, the reviewer chooses one when approving.</li>
      <li>A reviewer opens <b>Approvals</b>, clicks the case to read it, ticks it and presses <b>✓ Approve</b>: it becomes <b>Active</b> and runs. A case without an automated test yet becomes <b>Approved</b> and turns Active by itself when its test is added.</li>
      <li>Not right yet? <b>↩ Send back</b> with a reason: the case goes to <b>Proposed</b>, the author fixes it and presses <b>Send for approval</b>.</li>
    </ol>
    <p>All states:</p>
    <ol>
      <li><b>Proposed</b> — sent back to its author, or not yet sent for approval.</li>
      <li><b>Awaiting approval</b> — new, waiting for a reviewer.</li>
      <li><b>Approved</b> — approved, waiting for its automated test.</li>
      <li><b>Active</b> — in the automated runs. All cases that existed before Approvals came back start as Active.</li>
      <li><b>Needs maintenance</b> — HRMNest changed and the automated test must be fixed; it does not run until it is sent for approval again.</li>
      <li><b>Retired</b> — no longer used (feature gone, or covered by another case).</li>
    </ol>
    <ul>
      <li>Pick a state, tick cases, then press the change you want (for example <b>Approve and make Active</b>). Changes are all-or-nothing: if one ticked case cannot change, none do.</li>
      <li>Only cases with an automated test can become <b>Active</b>.</li>
      <li><b>Back to proposed</b>, <b>Flag for maintenance</b> and <b>Retire</b> need a reason. Every change keeps your name, the time and the reason — see <b>State history</b> in the case's details, or the <b>Approvals</b> report.</li>
      <li>To try cases that are not Active yet, tick <b>Include … not yet approved</b> on the Runs page (a verification run).</li>
    </ul>` },
  { id: 'runs', screen: 'runs', title: 'Runs — running automated tests', body: `
    <ol>
      <li><b>1 · Testing types</b> — tick Smoke, Sanity, Regression and/or E2E (several at once is fine).</li>
      <li><b>2 · Modules</b> — click a module to include / leave it out, or use <b>Select all</b> / <b>Unselect all</b>. Each chip shows its number of cases and the estimated time.</li>
      <li><b>3 · Test cases</b> — untick single cases, search by ID or name, or <b>Select all</b>.</li>
      <li><b>Run as</b> — pick which of your saved HRMNest logins to use (Admin and Employee).</li>
      <li><b>Browser type</b> (Test Lab Admins only) — tick <b>Chromium</b> (Playwright’s own, default), <b>Chrome</b> or <b>Edge</b> (the ones installed on the Test Lab computer) and/or <b>Firefox</b>. With several ticked, the same cases run in each browser <b>one after another</b> (never side by side — they would use the same logins and data), each as its own run labelled with the browser, so the time multiplies. A browser that is not installed is greyed out. Production always runs in Chromium.</li>
      <li><b>Speed</b>, <b>Browsers at the same time</b> and <b>Speed-ups</b> (Test Lab Admins choose; everyone else gets Automatic) — <b>Automatic</b> (default): Smoke runs at <b>Watch</b> (a window, a short pause between steps, so you can follow it), Regression, E2E or more than 50 cases run in the <b>Background</b> (no window, fastest), anything else runs <b>Fast</b> (a window, no pauses). An Admin can pick Watch, Fast or Background instead. <b>Speed-ups</b> (on by default): tests wait for HRMNest instead of fixed times, sign in with one page load, and stop early when HRMNest is down; switch them off only for a run to compare with (it then goes the old way). After a run, <b>⏱ Where the time went</b> shows what the time was spent on and compares it with another run. Browsers: 1–12 (never more than the computer's processor cores). Each browser needs its own Admin login (as many browsers as you have saved Admin logins <b>in the same organisation</b> as your Run-as Admin), unless <b>Share the Admin login between browsers</b> is on: then every browser uses the Run-as Admin. Switch it on only after you checked that one Admin login stays signed in in two browsers at once. With several browsers, each case runs in the lane of what it touches (an audit of every test, config/lanes.json): cases that only read or work on their own records run <b>side by side</b>; cases on the Run-as employee's data run on the <b>employee browsers</b>, one per employee login (<b>Employee cases at the same time</b>: 1 by default, more when you have saved more employee logins in the organisation with the same kind of test data; <b>Prepare employee browsers…</b> adds QA employees made like your Run-as employee — permanent — whose logins you then save from their welcome mails, completing each profile once with the same Gender and Marital Status); files that build on each other's results run in order on one browser each; slow cases run one at a time beside the others; cases that change what everyone sees (Time Machine, organisation settings, signing out a shared login …) run <b>alone at the end</b>, or alone in their place while the others wait when a later case needs them. The hint under ▶ Run shows how many cases go where. Production is always Watch · 1 browser.</li>
      <li>Press <b>▶ Run</b>. The button shows how many cases and the estimated time (it changes with speed and browsers). A <b>visible browser window</b> opens so you can watch: on <b>your own computer</b> when it is connected (see below), otherwise on the shared Test Lab's computer — only when you sit at it yourself.</li>
    </ol>
    <p><b>Your own computer (Test Lab Runner).</b> Everyone works in one shared Test Lab: the same cases, approvals, runs and bugs for every tester. The line above ▶ Run says where the browser opens. To run on your own computer: <b>Connect my computer</b> → <b>Get a code</b>, then in a terminal in your Test Lab folder (same code as the shared one: <span class="mono">git pull</span>) run the command shown, e.g. <span class="mono">npm run runner -- --hub http://…:4600 --code ABCD-EFGH-JK</span>. Keep that terminal open while you test; next time <span class="mono">npm run runner</span> is enough. The log, results, failures with their screenshots and the report come back to the shared Test Lab as the run goes. <b>Stop</b> stops it on your computer. <b>My computers</b> → <b>Disconnect</b> ends a computer's access at once. Temp-mail windows open on your computer too.</p>
    <ul>
      <li>Tests sign in once per role and reuse that session for later tests, instead of signing in every time.</li>
      <li>One run per server at a time; you can run US13 and US3 at the same time.</li>
      <li><b>Running now</b> shows progress; <b>Earlier runs</b> has every finished run with its full report (screenshots on failure).</li>
      <li>When a run finishes, its failures appear in <a href="#/failures">Failed cases</a> — no bug is created until you decide.</li>
      <li>Some cases <b>skip</b> on purpose — see <a href="#/help?topic=skips">Why did a case skip?</a></li>
    </ul>` },

  { id: 'suites', screen: 'suite', title: 'Testing types — Smoke, Sanity, Regression, E2E', body: `
    <ul>
      <li>Each testing type lists its test cases with module, priority and the latest result on this build. Filter by module or search.</li>
      <li><b>▶ Run</b> on automated cases starts them in <a href="#/runs">Runs</a>.</li>
      <li><b>Record a result by hand</b>: open a case → choose <b>Pass / Fail / Blocked / Not Run</b>. For Fail or Blocked, write the actual result (screenshots can be attached).</li>
      <li>A manual <b>Fail</b> goes to <a href="#/failures">Failed cases</a> first, like an automated one.</li>
      <li>The <b>Regression Suite</b> also grows by itself: cases are added when you create a bug from a failure, or when a retested bug is Verified (never duplicated).</li>
    </ul>` },

  { id: 'steprunner', screen: 'suite', title: 'Cases written in Test Lab run automatically too', body: `
    <p>A test case you write in Test Lab follows the <b>same flow</b> as one with its own automated test: once approved it is <b>Active</b>, it runs in Smoke / Sanity / Regression / E2E runs, and a failure comes to <a href="#/failures">Failed cases</a> with its screenshot, recording and the step that failed. The <b>step runner</b> does this by following the case's own steps — so they must be written in a fixed form, one per line, with the on-screen text in double quotes:</p>
    <pre class="mono" style="white-space:pre-wrap">Sign in as Employee
Open Leave → Apply Leave
Choose "Casual Leave" in the "Leave Type" field
Pick the date "{workday+7}" in the "Start Date" field
Pick the date "{workday+7}" in the "End Date" field
Enter "QA demo {random}" in the "Reason" field
Click the "Submit" button
Check that "Leave submitted" is visible</pre>
    <ul>
      <li>Other forms: <span class="mono">Open /app/leave/leavestatus</span> · <span class="mono">Click "Casual Leave"</span> · <span class="mono">Check that "Delete" is not visible</span> · <span class="mono">Check that the "Number of Leaves" field shows "1"</span> · <span class="mono">Check that the page address contains "/leave"</span> · <span class="mono">Wait 3 seconds</span> · <span class="mono">Press Enter</span>.</li>
      <li>Test data: <span class="mono">{today}</span>, <span class="mono">{today+7}</span>, <span class="mono">{workday+7}</span> (first Monday–Friday at least 7 days ahead), <span class="mono">{random}</span> (4 digits, for unique names); other date forms <span class="mono">{today+7:text}</span> (Mon Dec 07 2026, as Leave Status shows rows) and <span class="mono">{today+7:dd-mm-yyyy}</span>.</li>
      <li><b>One case, every server</b> (US3 and US13 are equally important — every case exists in both): write server-specific names as <span class="mono">{data:Variable employee}</span>, <span class="mono">{data:IST branch}</span>, … Each tester has their <b>own</b> values in their own file, <span class="mono">data/test-data/&lt;name&gt;-&lt;id&gt;.json</span> (US13 and US3 side by side; read at every run). A run uses only the file of the tester who starts it — nobody else's data is ever used. "Run-as employee name" and "Admin's employee name" come from your own saved logins. A name with no value makes the case report <b>Test-data issue</b> instead of running with the wrong data.</li>
      <li><b>More steps</b> (1-Dec-2026): <span class="mono">Sign in as "{data:Variable employee}"</span> (a saved login by its HRMNest name) · <span class="mono">Tick / Untick the "…" box</span>, <span class="mono">Switch on / off the "…" switch</span> and <span class="mono">Check that the "…" switch is on</span> · <span class="mono">Pick the date "{today}" in the 2nd "Pick a Date" field</span> · <span class="mono">Search for "{data:Run-as employee name}" in the "Employee" field and choose it</span> · <span class="mono">Click the "pencil" icon in the row with "…"</span> · <span class="mono">Check that the "Generate" button is disabled</span> · <span class="mono">Check that the row with "…" shows "…"</span> · <span class="mono">Remember the "Hours Worked" of the row with "…" as "hours"</span>, then <span class="mono">{hours}</span> in a later step · <span class="mono">Check that the loaded "branches" data contains "+05:30"</span> · <span class="mono">Upload attendance for "…" with ID "…" on "{today}" from "09:00" to "17:00" in the "…" branch</span> · <span class="mono">Wait 10 minutes</span>.</li>
      <li><b>Shifts and Leave Status</b> (built on the page objects that ran on US13): <span class="mono">Pick the time "09:00" in the 1st "Pick a Time" field</span> · <span class="mono">Allocate the "{data:IST morning shift}" shift to "{data:Variable employee}" on "{today+2}"</span> (must be saved; <span class="mono">Try to allocate …</span> only keeps the message for <span class="mono">Check that the last message contains "…"</span>) · <span class="mono">Check that "{data:Variable employee}" is offered / is not offered for the "…" shift on "…"</span> · <span class="mono">Show the "Unapproved" leaves in Leave Status</span> (removes the preset Pending chip). An allocation cannot be taken out again by a step: each one is listed on the clean-up list.</li>
      <li><b>Clock cases without waiting for IST</b>: <span class="mono">Set the "QA IST" branch time to "08:30"</span> gives the branch the time zone where it is 08:30 now (attendance follows the employee's branch); <span class="mono">Move the Employee to the "QA IST" branch</span> puts your Run-as Employee there. Both are put back at the end of the case (a zone that would jump back into a closed day stays and is listed on the clean-up list).</li>
      <li><b>Finally:</b> — the steps after this line always run at the end, also when a step failed, to put back what the case changed (check out, cancel the leave, untick the box).</li>
      <li>At least one <b>Check that …</b> step is needed — that is how the run tells a pass from a fail.</li>
      <li><b>What is missing is pointed out to you</b>: while you write the case (live), in the case details (<b>Automatic run</b>), in Approvals (<b>needs N fix(es)</b>) and on the Runs page. Until it is fixed the case is tested by hand (Execute), like before.</li>
      <li>An Approved case becomes Active by itself when its steps are fixed. An Active case whose edited steps can no longer run becomes <b>Needs maintenance</b> until it is fixed and approved again.</li>
      <li>Written cases never run on Production (their steps may change data).</li>
    </ul>` },

  { id: 'failures', screen: 'failures', title: 'Failed cases — you decide', body: `
    <p>Every failed test case (automated or manual) comes here first. <b>Nothing becomes a bug until you choose.</b> The red number in the menu shows how many are waiting.</p>
    <p>Runs started from VS Code or a terminal (<span class="mono">npm run smoke</span>) count too: their results and failures come in by themselves while the run goes on (each failure within a few seconds), and the rest when it ends.</p>
    <ul>
      <li><b>🐞 Create bug</b> — the bug goes to Bug Retesting. The failed case <b>stays in its own section</b> (e.g. Smoke) and is linked to the bug. The bug gets its own <b>regression case</b>: pick a similar case, or let Test Lab create one from the bug (it waits in Approvals, then runs in Regression), or decide later at Retest. If the case already has an open bug, that bug is used; a Verified bug is reopened. No duplicates.</li>
      <li><b>↻ Try to reproduce</b> — reruns that case on the same server with your saved logins. When it finishes the line shows <b>reproduced</b> or <b>not reproduced</b>. <b>Reproduced:</b> the line now shows the rerun — its actual result, who it ran as, one more time — and the first run is kept under <b>Earlier runs</b>; then Create bug or Dismiss. <b>Not reproduced:</b> a window asks at once — <b>Dismiss</b> (the ticked lines) or <b>Keep</b> (e.g. it fails only sometimes); kept lines stay here and are not asked about again. Cases with no automated test must be retested by hand.</li>
      <li><b>✕ Dismiss</b> — not a product bug (for example "server was down"). Your note is kept under <b>Decided</b>.</li>
    </ul>
    <p>If a case fails again before you decide, its line is updated ("2×") — it is never listed twice. Tick several lines (or <b>Select all</b>) to decide for all of them at once.</p>
    <p>Look at the <b>Failure type</b> before deciding — see <a href="#/help?topic=failtypes">What the failure types mean</a>.</p>` },

  { id: 'retest', screen: 'retest', title: 'Bug Retesting', body: `
    <ul>
      <li><b>Pending</b> — bugs waiting for a retest on this build (new fixes, reopened bugs, bugs not retested yet). <b>Verified</b> — bugs that passed their retest.</li>
      <li>Bugs marked <b>Auto</b> were created from Failed cases (IDs like <span class="cid">L12</span>); others come from ADO (CSV import) or were added by hand.</li>
      <li>Open a bug → <b>Retest</b> → choose <b>Verified / Reopened / Blocked / Unable to Test</b>. When Verified you choose the testing types (Regression, E2E) for its test case; if the bug has no test case, one can be created from it. A screenshot or recording is <b>required for Reopened</b> (the bug persists) and <b>optional for Verified</b>, Blocked and Unable to Test.</li>
      <li>Tick several bugs → <b>▶ Run selected</b> (runs their automated cases) or <b>Retest selected</b>.</li>
      <li>A bug <b>you pushed to ADO</b> stays in <b>Verified</b> after its retest passes, whatever ADO does with it later. It comes back to Pending only when ADO puts it back to <b>Ready To Work</b>. Other bugs (from the ADO CSV) come back when ADO reopens them or their fix changes.</li>
      <li><b>Sync from ADO:</b> your pushed bugs are read back from ADO every few minutes, when you press <b>↻ Sync now</b>, and when you open one of them: state, assigned to, title and fixed-in build come from ADO. Each state change is kept under <b>ADO history</b> in the bug. Only bugs with the tag <b>test-lab</b> that <b>you</b> pushed are synced; a colleague's bugs are synced by their own Test Lab. If someone removes the tag or deletes the bug in ADO, the bug shows <b>⚠ not followed</b> and why.</li>
      <li><b>⬆ Push to ADO</b> (in a bug), <b>⬆ Push selected to ADO</b> (tick bugs) or <b>⬆ Push all to ADO</b> sends bugs to ADO with your own connection (<a href="#/ado">Azure DevOps</a>). You see the list first; nothing goes to ADO without your click. Each bug starts in ADO as <b>Ready To Work</b> with the tag <b>test-lab</b>, assigned to nobody, with its steps, expected and actual result and its screenshots / recordings. Bugs already in ADO or already verified are not pushed.</li>
      <li>The <b>ADO state</b> column says <b>Not in ADO</b> for bugs you have not pushed yet.</li>
      <li><b>Retest of a bug you pushed:</b> when you save, the result goes to ADO with your actual result, remarks and proof. <b>Pass / Verified</b> moves the ADO bug to <b>UAT</b>, <b>Fail / Reopened</b> moves it back to <b>Ready To Work</b>, <b>Blocked</b> and <b>Unable to Test</b> only add the comment. When you press Save, a window asks first: <b>Send to ADO now</b>, or <b>Save in Test Lab only</b> (send it later with 🔗 Send to ADO, which asks again). An <b>automated retest</b> that passes verifies the bug in Test Lab but never changes ADO by itself: its retest waits with 🔗 Send to ADO.</li>
      <li>If someone changed the bug in ADO since Test Lab last read it, Test Lab does <b>not</b> overwrite it: your retest is saved, Test Lab shows the new ADO state, and you press <b>🔗 Send to ADO</b> in the retest history when you are sure. The same button sends a retest saved while you were not connected or ADO could not be reached. Only the latest retest of a bug can be sent.</li>
    </ul>` },

  { id: 'ado', screen: 'ado', title: 'Azure DevOps', body: `
    <p>Everything ADO is on this one page: <b>your own connection</b> at the top and, for whoever manages settings, the <b>team mapping</b> below it.</p>
    <ul>
      <li>Connect <b>your own</b> Azure DevOps account once: paste the project address and a <b>Personal access token</b>. Test Lab checks it once with ADO, stores it encrypted on this computer and never shows it again.</li>
      <li>Create the token in ADO: your profile picture or user-settings icon (top right) → <b>Personal access tokens</b> → <b>+ New Token</b> → Scopes <b>Custom defined</b> → <b>Work Items: Read &amp; write</b>. ADO shows it only once.</li>
      <li>Choose the <b>area path</b> your new bugs go to, then push bugs from <a href="#/retest">Bug Retesting</a>. They are created under your ADO name.</li>
      <li>Test Lab then reads your pushed bugs back from ADO every few minutes (an admin can change how often in the team mapping below), or when you press <b>↻ Sync now</b> on Bug Retesting. Sync only reads ADO; it never changes anything there.</li>
      <li>When the token expires or is revoked, Test Lab says so: create a new one and connect again. <b>Disconnect</b> removes the token from Test Lab; bugs you pushed stay linked.</li>
      <li><b>Team mapping</b> (only with the Settings privilege): the ADO state a pushed bug starts in, the state a passed retest moves it to, how often bugs sync, which ADO states mean "ready for retest", "verified" and "reopened", and the ADO fields used as Module and Build. It applies to every tester.</li>
    </ul>` },

  { id: 'reports', screen: 'reports', title: 'Reports', body: `
    <p>Reports by <b>build</b>, <b>module</b>, <b>suite</b>, <b>tester</b>, <b>bugs</b>, <b>Regression growth</b>, <b>result history</b> and <b>new test cases</b> — always from real recorded results. Export a report as <b>CSV</b> or <b>PDF</b>.</p>` },

  { id: 'logins', screen: 'logins', title: 'My HRMNest logins', body: `
    <ul>
      <li>Add your HRMNest username and password for each server. Test Lab signs in <b>once</b> to check them and reads your HRMNest role (Admin, Owner, HR, Employee).</li>
      <li>Passwords are stored encrypted on the Test Lab computer and are never shown again.</li>
      <li>Runs use <b>your</b> logins (choose them in <b>Run as</b> on the Runs page).</li>
      <li>Production logins need the Production run code.</li>
    </ul>` },

  { id: 'builds', screen: 'builds', title: 'Servers & builds', body: `
    <p>Each server always works on its <b>latest build</b>. A new build is detected by the first automated run on it, or set by hand. On a new build, run <b>Smoke</b> first, then Sanity, then Regression.</p>` },

  { id: 'settings', screen: 'settings', title: 'Settings & Audit', body: `
    <p>Testers and their privileges, whether Test Lab is shared on the network, and the audit log of who did what. The ADO mapping is on <a href="#/ado">Azure DevOps</a>.</p>` },

  { id: 'yes', screen: null, title: 'What "needs your yes" means', body: `
    <p>Some cases change more than one QA record, so they <b>only run with the tester's yes for that run</b>. Every run asks for the yes before it starts, from any page (Runs, the testing-type pages, bug retests, Try to reproduce). Without the yes they do not run, with the reason "Not run: needs your yes for this run …"; when the run ends, Test Lab shows the cases that did not run and offers to rerun them. Groups:</p>
    <ul>
      <li>creating new accounts or employees (welcome e-mails), terminating an employee;</li>
      <li>organisation-wide settings (always put back), attendance policies;</li>
      <li>moving a QA branch's time zone (midnight cases), Time Machine travel (US3, all organisations);</li>
      <li>Auto Allocate (rosters all staff), file downloads, security probes.</li>
    </ul>
    <p>A yes is given for <b>one run only</b> and never carries over. The tester who starts the run gives it, in the window Test Lab shows before the run starts.</p>` },

  { id: 'skips', screen: null, title: 'Why did a case skip?', body: `
    <ul>
      <li><b>Runs only with the tester's yes</b> — see <a href="#/help?topic=yes">What "needs your yes" means</a>.</li>
      <li><b>Test data: …</b> — a login or QA record the case needs is missing (the message says which).</li>
      <li><b>US3 only</b> — the feature is built on US3 only (e.g. the Advanced Leave Builder, Time Machine).</li>
      <li><b>Manual</b> — cannot be automated (e.g. needs a tablet with the Attendance App).</li>
      <li><b>Run when …</b> — the case needs a certain weekday, month end or time of day (midnight cases); the message says when.</li>
      <li>On <b>Production</b> only read-only cases run.</li>
    </ul>` },

  { id: 'failtypes', screen: null, title: 'What the failure types mean', body: `
    <ul>
      <li><b>Application defect (to confirm)</b> — HRMNest did not do what the test case expects. Re-check, then usually <b>Create bug</b>.</li>
      <li><b>Known defect</b> — a bug we already know is still there.</li>
      <li><b>Environment issue</b> — the server was slow, down (502 / 504) or the network dropped. Usually <b>Dismiss</b> or <b>Try to reproduce</b> later.</li>
      <li><b>Test-data issue</b> — a login or record was missing or already used. Fix the data, then reproduce.</li>
      <li><b>Automation script failure</b> — the test itself could not find something on the page (often after a screen change). Tell the automation owner; not an HRMNest bug.</li>
    </ul>` },

  { id: 'estimates', screen: null, title: 'How estimates work', body: `
    <ul>
      <li>A case that has run before is estimated with its usual (median) time.</li>
      <li>A case that never ran: a case written in Test Lab (runs from its steps) is estimated from its steps — about 4 seconds a step, plus any "Wait …" as written and 15 seconds to start; an automated test file case takes the average of its module (or its testing type).</li>
      <li>So the estimates grow as cases are added or automated, and get exact once the cases have run.</li>
      <li>Cases that skip (waiting for a yes or test data) finish in seconds, so real runs are often shorter; midnight and Time Machine cases can take up to an hour each.</li>
      <li><b>Measured</b> = the latest automated result of each case on the current build. Manual results have no duration.</li>
    </ul>` },

  { id: 'writing', screen: null, title: 'Writing clear test cases and bugs', body: `
    <p>Everything in Test Lab is written so that any tester can follow it without asking what it means. The full standard is in <span class="mono">docs/LANGUAGE-STANDARD.md</span>.</p>
    <p><b>A test case</b></p>
    <ul>
      <li><b>Title</b> (Test scenario): one line that says what is tested and what should happen, e.g. "Apply Leave refuses a start date in the past". Not "Verify leave", and not a paragraph.</li>
      <li><b>Preconditions</b>: who is signed in, on which server, and what data must exist before step 1. Write "None" when nothing is needed.</li>
      <li><b>Steps</b>: numbered, one action per line, with the on-screen text in double quotes: <span class="mono">2. Choose "Casual Leave" in the "Leave Type" field</span>.</li>
      <li><b>Expected result</b>: what the tester sees (the message in quotes, the value, the state). Write what happens, not what "should" happen, and never just "works as expected".</li><!-- language-ok: an example of what not to write -->
    </ul>
    <p>While you write a case, the form shows <b>Wording</b> suggestions under the steps. They are advice and never stop you saving.</p>
    <p><b>A bug</b>: a summary that says what is wrong and where ("Leave Balance shows 0 after an approved leave is cancelled"), numbered steps to reproduce, then the expected result and the actual result as separate fields, and a screenshot or recording as proof.</p>
    <p><b>Messages</b> say what happened, why, and what to do next. "Something went wrong", "not working" and "check properly" are never enough on their own.</p><!-- language-ok: examples of what not to write -->` },

  { id: 'glossary', screen: null, title: 'Words used in Test Lab', body: `
    <dl>
      <dt>Server</dt><dd>US13, US3 or Production: where HRMNest runs. (The bug report template calls it "Environment".)</dd>
      <dt>Build</dt><dd>The HRMNest version a server runs, e.g. 3.7.19. Every result and bug names its build.</dd>
      <dt>Current build</dt><dd>The latest build of a server; results are always shown for it.</dd>
      <dt>Testing type</dt><dd>Smoke, Sanity, Regression or E2E. Each has its own list of test cases.</dd>
      <dt>Smoke</dt><dd>Quick check that the build works at all (≈ 40 min).</dd>
      <dt>Sanity</dt><dd>Checks that the main features of every module still do what their test cases describe.</dd>
      <dt>Regression</dt><dd>Deeper checks and re-checks of earlier bugs, so nothing that worked breaks again.</dd>
      <dt>E2E</dt><dd>Whole business flows across modules.</dd>
      <dt>Module</dt><dd>An HRMNest area: Leave, Attendance, Employee …</dd>
      <dt>Run</dt><dd>Test cases that Test Lab performs automatically in a browser. <b>Run by hand</b> (Execute) means a tester performs the case and records the result.</dd>
      <dt>Pass / Fail / Blocked / Not Run</dt><dd>The result of a test case. <b>Blocked</b>: something outside the case stopped it from being finished; the reason is always written down.</dd>
      <dt>Skipped</dt><dd>A run left the case out on purpose, for a stated reason (for example, it needs your yes).</dd>
      <dt>Retest</dt><dd>Checking a bug again on a new build. Its result is Verified, Reopened, Blocked or Unable to Test.</dd>
      <dt>Failure type</dt><dd>Why a case failed: Application defect, Automation script failure, Environment issue, Test-data issue or Known defect.</dd>
      <dt>Proof</dt><dd>A screenshot or screen recording saved with a result or a bug.</dd>
      <dt>Login</dt><dd>An HRMNest username and password saved in My HRMNest logins. <b>Run as</b> picks which logins a run signs in with.</dd>
      <dt>Test data</dt><dd>Your own values for a server and organisation, used by <span class="mono">{data:…}</span> in steps.</dd>
      <dt>QA data</dt><dd>Test records whose names start with "QA" — the only data the tests create or change.</dd>
      <dt>Clean-up</dt><dd>Putting back what a test changed. Anything that could not be put back is listed under "Clean-up" in the run.</dd>
      <dt>ADO</dt><dd>Azure DevOps, where the team's bugs live. <b>Push</b> sends a bug there; <b>Sync</b> reads its state back.</dd>
    </dl>` },
];

const helpFor = (screen) => HELP.find((h) => h.screen === screen) || HELP[0];

/** The full Help page with search; ?topic=<id> opens one topic. */
TL.views.help = async (root, _rest, params) => {
  const topic = params.get('topic');
  root.innerHTML = `
    <div class="page-head"><div><h1>Help</h1><p>How to use HRMNest Test Lab. Press <b>? Help</b> in the top bar on any screen for help about that screen.</p></div>
      <span class="spacer"></span><button class="btn" id="tourAgain">▶ Show the tour again</button></div>
    <input type="search" id="helpQ" placeholder="Search help… (e.g. reproduce, yes, skip, estimate)" style="max-width:420px;margin-bottom:12px">
    <div class="help-grid">
      <nav class="panel help-toc">${HELP.map((h) => `<a href="#/help?topic=${h.id}" class="${(topic || 'start') === h.id ? 'active' : ''}">${esc(h.title)}</a>`).join('')}</nav>
      <div id="helpBody" class="stack"></div>
    </div>`;
  const draw = (q) => {
    const list = q ? HELP.filter((h) => `${h.title} ${h.body}`.replace(/<[^>]+>/g, ' ').toLowerCase().includes(q)) : [HELP.find((h) => h.id === (topic || 'start')) || HELP[0]];
    $('#helpBody').innerHTML = list.map((h) => `<section class="panel help-text"><h2>${esc(h.title)}</h2>${h.body}</section>`).join('') || '<p class="muted">Nothing found. Try another word.</p>';
  };
  draw('');
  $('#helpQ').addEventListener('input', (e) => draw(e.target.value.trim().toLowerCase()));
  $('#tourAgain').addEventListener('click', () => startTour(true));
};

/** "? Help" in the top bar: help for the current screen in the side drawer. */
function openScreenHelp() {
  const screen = (location.hash.slice(2) || 'dashboard').split('?')[0].split('/')[0];
  const h = helpFor(screen === 'cases' ? 'suite' : screen);
  openDrawer(`<div class="d-head"><div><div class="cid">Help</div><h2>${esc(h.title)}</h2></div><span class="spacer"></span><button class="btn btn-sm" onclick="closeDrawer()">Close</button></div>
    <div class="help-text">${h.body}</div>
    <p style="margin-top:16px"><a class="btn btn-sm" href="#/help" onclick="closeDrawer()">All help topics →</a></p>`);
}

// ---------------- first-time tour (once per tester; "Show the tour again" on the Help page) ----------------
const TOUR = [
  { nav: null, title: 'Welcome to HRMNest Test Lab', text: 'A 1-minute tour of the main screens. You can open it again any time from Help.' },
  { el: '#envSwitch', title: 'Choose the server', text: 'US13, US3 or Production. Everything you see and run is for that server\'s current build.' },
  { nav: 'approvals', title: 'Approvals', text: 'The life of each test case: Proposed → Awaiting approval → Approved → Active. Only Active cases run automatically.' },
  { nav: 'runs', title: 'Runs', text: 'Pick testing types, modules and cases, then ▶ Run. A visible Chromium window opens; the button shows the estimated time.' },
  { nav: 'failures', title: 'Failed cases', text: 'Every failure comes here first. You decide: Create bug, Try to reproduce, or Dismiss. Nothing becomes a bug without you.' },
  { nav: 'retest', title: 'Bug Retesting', text: 'Retest fixed bugs on the current build: Verified, Reopened, Blocked or Unable to Test.' },
  { nav: 'logins', title: 'My HRMNest logins', text: 'Add your HRMNest username and password for each server — runs use your own logins.' },
  { nav: 'ado', title: 'Azure DevOps', text: 'Connect your own Azure DevOps account with a token, choose the area path, then push your bugs to ADO from Bug Retesting.' },
  { el: '#helpBtn', title: 'Help is always here', text: 'Press ? Help on any screen for help about that screen.' },
];

function startTour(force = false) {
  const key = `tl.tourDone.${TL.me?.id || 'anon'}`;
  try { if (!force && localStorage.getItem(key)) return; } catch { /* storage blocked: show it */ }
  let i = 0;
  const shade = document.createElement('div'); shade.className = 'tour-shade';
  const card = document.createElement('div'); card.className = 'tour-card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-live', 'polite');
  document.body.append(shade, card);
  const clear = () => $$('.tour-focus').forEach((e) => e.classList.remove('tour-focus'));
  const end = () => { clear(); shade.remove(); card.remove(); try { localStorage.setItem(key, '1'); } catch { /* ignore */ } };
  const show = () => {
    clear();
    const s = TOUR[i];
    const target = s.nav ? document.querySelector(`#nav a[href="#/${s.nav}"]`) : s.el ? document.querySelector(s.el) : null;
    if (target) { target.classList.add('tour-focus'); target.scrollIntoView({ block: 'nearest' }); }
    const r = target?.getBoundingClientRect();
    card.style.top = r ? `${Math.min(window.innerHeight - 220, Math.max(16, r.bottom + 10))}px` : '30%';
    card.style.left = r ? `${Math.min(window.innerWidth - 360, Math.max(16, r.left))}px` : 'calc(50% - 170px)';
    card.innerHTML = `<small class="muted">${i + 1} of ${TOUR.length}</small><h3 style="margin:4px 0 6px">${esc(s.title)}</h3><p style="margin:0 0 12px">${esc(s.text)}</p>
      <div class="row"><button class="btn btn-sm btn-ghost" data-t="skip">Skip tour</button><span class="spacer"></span>
      ${i ? '<button class="btn btn-sm" data-t="back">Back</button>' : ''}<button class="btn btn-sm btn-primary" data-t="next">${i === TOUR.length - 1 ? 'Done' : 'Next'}</button></div>`;
    card.querySelector('[data-t="skip"]').onclick = end;
    card.querySelector('[data-t="next"]').onclick = () => { if (i === TOUR.length - 1) end(); else { i++; show(); } };
    const back = card.querySelector('[data-t="back"]'); if (back) back.onclick = () => { i--; show(); };
  };
  show();
}
