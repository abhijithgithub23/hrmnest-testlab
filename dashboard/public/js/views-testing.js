// ------------------------------------------------------------------
// Testing screens: suites (E2E / Smoke / Sanity / Regression),
// Test Case Management, case details, execution, Build Management.
// ------------------------------------------------------------------
const SUITE_TEXT = {
  E2E: 'Complete business workflows across roles and modules.',
  Smoke: 'Critical paths that must work on every build.',
  Sanity: 'Changes and bug fixes in this build.',
  Regression: 'Full coverage — includes cases added automatically from bug retests.',
};

/** Actual result of the latest execution: what happened; a pass without notes matched the expected result. */
function actualCell(r) {
  if (r.actual) return esc(r.actual);
  if (r.status === 'Pass') return '<span class="muted">Same as the expected result</span>';
  return '<span class="muted">—</span>';
}

/** One table of cases with filters; used by the suite screens and Test Case Management. */
async function caseTable(root, { suite, title, intro }) {
  const st = { q: '', module: '', status: '', tester: '', priority: '' };
  const users = TL.users;
  const build = currentBuild();

  root.innerHTML = `
    <div class="page-head">
      <div><h1>${esc(title)}</h1><p>${esc(intro)} ${build ? `Status shown for <b>${esc(buildLabel(build))}</b>.` : ''}</p></div>
      <span class="spacer"></span>
      ${suite && can('runs.start') ? '<button class="btn btn-primary" id="runSuite">▶ Run</button>' : ''}
      ${can('cases.edit') ? `<button class="btn ${suite ? '' : 'btn-primary'}" id="newCase">+ New test case</button>` : ''}
      ${suite && can('suites.manage') ? '<button class="btn" id="addToSuite">+ Add existing cases</button>' : ''}
    </div>
    <div class="panel" id="suiteSummary"></div>
    <div class="panel stack">
      <div class="filters">
        <input type="search" id="fQ" placeholder="Search ID, scenario or feature…">
        <select id="fModule"><option value="">All modules</option></select>
        <select id="fStatus"><option value="">All statuses</option>${['Pass', 'Fail', 'Blocked', 'Not Run', 'Recorded'].map((s) => `<option>${s}</option>`).join('')}</select>
        <select id="fPriority"><option value="">All priorities</option>${['P0', 'P1', 'P2', 'P3'].map((s) => `<option>${s}</option>`).join('')}</select>
        ${suite ? `<select id="fTester">${options(users, 'id', (u) => u.name, '', 'All testers')}</select>` : ''}
        <span class="spacer"></span>
        ${suite && can('suites.manage') ? '<button class="btn btn-sm" id="assignSel" disabled>Assign selected…</button>' : ''}
      </div>
      <div class="table-wrap"><table class="t"><thead><tr>
        ${suite && can('suites.manage') ? '<th><input type="checkbox" id="selAll" aria-label="Select all"></th>' : ''}
        <th>Test Case ID</th><th>Scenario</th><th>Expected result</th><th>Actual result</th><th>Module</th><th>Priority</th><th>Type</th>${suite ? '<th>Tester</th>' : '<th>Suites</th>'}<th>Bugs</th><th>Status</th><th></th>
      </tr></thead><tbody id="caseRows"><tr><td colspan="12" class="empty">Loading…</td></tr></tbody></table></div>
      <small class="muted" id="caseCount"></small>
    </div>`;

  let rows = [];
  async function load() {
    const qs = new URLSearchParams({ ...(suite ? { suite: suite.id } : {}), ...(TL.buildId ? { build: TL.buildId } : {}) });
    rows = await api('/api/cases?' + qs);
    const modules = [...new Set(rows.map((r) => r.module).filter(Boolean))].sort();
    $('#fModule').innerHTML = '<option value="">All modules</option>' + modules.map((m) => `<option ${m === st.module ? 'selected' : ''}>${esc(m)}</option>`).join('');
    if (suite) {
      const s = { total: rows.length, Pass: 0, Fail: 0, Blocked: 0, 'Not Run': 0, Recorded: 0 };
      rows.forEach((r) => { s[r.status === 'Skipped' ? 'Not Run' : r.status] = (s[r.status] || 0) + 1; });
      // how the total splits (tester, 2-Dec-2026: "▶ Run … (1539 automated)" next to "E2E · 1739 cases" looked like a mismatch)
      const autoIds = new Set(runnable.map((c) => c.id));
      const nAuto = rows.filter((r) => autoIds.has(r.case_id)).length;
      const nHand = rows.filter((r) => !autoIds.has(r.case_id) && r.run_mode === 'manual').length;
      const nOther = rows.length - nAuto - nHand;
      const split = [`<span class="tag brand" title="Active cases with an automated test or steps that run automatically — what ▶ Run runs">${nAuto} automated</span>`,
        nHand ? `<span class="tag" title="Marked Run by hand: tested with Execute, never in a run">${nHand} run by hand</span>` : '',
        nOther ? `<span class="tag warn" title="Not automated yet, or not Active yet (Approvals)">${nOther} not automated yet</span>` : ''].join(' ');
      $('#suiteSummary').innerHTML = `<div class="row"><h2>${esc(suite.name)} · ${rows.length} cases</h2>${split}<span class="spacer"></span><small class="muted">${build ? esc(buildLabel(build)) : 'All builds'}</small></div><div style="margin-top:10px">${stackBar(s)}</div>`;
    } else {
      $('#suiteSummary').innerHTML = `<div class="row"><h2>${rows.length} test cases</h2><span class="spacer"></span>${TL.suites.map((s) => `<span class="tag brand">${esc(s.name)}: ${s.cases}</span>`).join('')}</div>`;
    }
    draw();
  }

  function draw() {
    const q = st.q.toLowerCase();
    const list = rows.filter((r) => (!q || `${r.case_id} ${r.scenario} ${r.feature}`.toLowerCase().includes(q)) && (!st.module || r.module === st.module)
      && (!st.status || r.status === st.status) && (!st.priority || r.priority === st.priority) && (!st.tester || String(r.tester || '') === String((users.find((u) => String(u.id) === st.tester) || {}).name)));
    $('#caseRows').innerHTML = list.slice(0, 500).map((r) => `
      <tr class="clickable" data-id="${esc(r.case_id)}">
        ${suite && can('suites.manage') ? `<td><input type="checkbox" class="sel" value="${esc(r.case_id)}" aria-label="Select ${esc(r.case_id)}"></td>` : ''}
        <td class="cid">${esc(r.case_id)} ${stateTag(r.state)}</td><td class="wrap">${esc(r.scenario)}</td>
        <td class="wrap"><div class="clamp" title="${esc(r.expected)}">${esc(r.expected) || '<span class="muted">—</span>'}</div></td>
        <td class="wrap"><div class="clamp${r.status === 'Fail' ? ' actual-fail' : ''}" title="${esc(r.actual)}">${actualCell(r)}</div></td>
        <td>${esc(r.module)}</td><td>${esc(r.priority)}</td><td>${esc(r.test_type)}</td>
        <td>${suite ? esc(r.tester || '—') : (r.suites || '').split(', ').filter(Boolean).map((s) => `<span class="tag brand">${esc(s)}</span>`).join('')}</td>
        <td>${(r.bugs || '').split(', ').filter(Boolean).map((b) => `<span class="tag warn">${esc(b)}</span>`).join('')}</td>
        <td>${badge(r.status)}</td>
        <td>${can('executions.record') ? '<button class="btn btn-sm exec">Execute</button>' : ''}</td>
      </tr>`).join('') || '<tr><td colspan="12" class="empty">No test cases match these filters.</td></tr>';
    $('#caseCount').textContent = `${list.length} shown${list.length > 500 ? ' (first 500 listed — narrow the filters)' : ''}`;
    updateRunBtn();
    $$('#caseRows tr.clickable').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('input')) return updateAssignBtn();
      if (e.target.closest('.exec')) return openExecute(tr.dataset.id, suite, load);
      openCase(tr.dataset.id, load, suite);
    }));
  }

  function updateAssignBtn() { const b = $('#assignSel'); if (b) b.disabled = !$$('.sel:checked').length; }

  $('#fQ').addEventListener('input', (e) => { st.q = e.target.value; draw(); });
  $('#fModule').addEventListener('change', (e) => { st.module = e.target.value; draw(); });
  $('#fStatus').addEventListener('change', (e) => { st.status = e.target.value; draw(); });
  $('#fPriority').addEventListener('change', (e) => { st.priority = e.target.value; draw(); });
  $('#fTester')?.addEventListener('change', (e) => { st.tester = e.target.value; draw(); });
  $('#selAll')?.addEventListener('change', (e) => { $$('.sel').forEach((c) => (c.checked = e.target.checked)); updateAssignBtn(); });
  $('#newCase')?.addEventListener('click', () => openCaseForm(null, suite, load));
  // ▶ Run: counts and runs the automated cases of the rows the filters show (module, search, status, priority,
  // tester) — not always the whole testing type (tester, 2-Dec-2026: the count did not follow the module filter).
  // Only Active cases run (Approvals); cases not yet approved run only from the Runs page, as a verification run.
  const phase = suite ? suite.kind.toLowerCase() : '';
  const runnable = suite
    ? (await automatedCases()).filter((c) => (c.phases || [c.phase]).includes(phase) && c.state === 'active' && (TL.env !== 'PRODUCTION' || c.prodSafe))
    : [];
  let runIds = null;                                   // null = no filter: the whole testing type
  // The Testers filter is NOT applied to runs (tester, 2-Dec-2026): assignment is about who executes a case by
  // hand; picking a tester with no assigned cases turned ▶ Run off. Module, search, status and priority still apply.
  function updateRunBtn() {
    const btn = $('#runSuite'); if (!btn) return;
    const filtered = !!(st.q || st.module || st.status || st.priority);
    const q = st.q.toLowerCase();
    const list = filtered ? rows.filter((r) => (!q || `${r.case_id} ${r.scenario} ${r.feature}`.toLowerCase().includes(q)) && (!st.module || r.module === st.module)
      && (!st.status || r.status === st.status) && (!st.priority || r.priority === st.priority)) : [];
    const shown = filtered ? new Set(list.map((r) => r.case_id)) : null;
    const chosen = shown ? runnable.filter((c) => shown.has(c.id)) : runnable;
    runIds = shown ? chosen.map((c) => c.id) : null;
    const n = chosen.length;
    const of = filtered ? list.length : rows.length;    // the cases in scope, automated or not — so the two numbers read together
    const what = st.module ? `${suite.name} · ${st.module}` : filtered ? `${suite.name} (filtered)` : suite.name;
    btn.textContent = n ? `▶ Run ${what} on ${envName()} (${n} of ${of} automated)` : `No automated ${what} cases yet`;
    btn.disabled = !n;
    btn.title = n ? `Starts a real run in a visible Chromium window${filtered ? ' — only the automated cases matching the module / search / status / priority filters' : ''}${st.tester ? ' (the Testers filter does not limit a run)' : ''}`
      : 'Automate approved cases and make them Active first — you can still execute cases by hand below';
  }
  $('#runSuite')?.addEventListener('click', () => startRun(runIds ? { phases: [phase], caseIds: runIds } : { phases: [phase] }));
  $('#addToSuite')?.addEventListener('click', () => openAddToSuite(suite, load));
  $('#assignSel')?.addEventListener('click', () => {
    const ids = $$('.sel:checked').map((c) => c.value);
    openModal(`Assign ${ids.length} case(s)`, `<label>Tester<select name="tester" required>${options(users, 'id', (u) => u.name, '', 'Choose…')}</select></label>`, {
      submitLabel: 'Assign', onSubmit: async (f) => { await api(`/api/suites/${suite.id}/assign`, { tester_id: Number(f.get('tester')), case_ids: ids }); toast('Assigned.'); load(); } });
  });
  await load();
}

TL.views.suite = async (root, kind) => {
  const suite = TL.suites.find((s) => s.kind === kind);
  if (!suite) throw new Error('This testing type does not exist. Pick Smoke, Sanity, Regression or E2E in the menu.');
  await caseTable(root, { suite, title: `${suite.name} ${kind === 'Regression' ? 'Suite' : 'Testing'}`, intro: SUITE_TEXT[kind] || '' });
};

TL.views.cases = async (root) => {
  await caseTable(root, { suite: null, title: 'Test Case Management', intro: 'Every test case once — the same case can belong to several suites without copies.' });
};

// ---------- case details ----------
// suite = the suite page the case was opened from (Execute then records the result in that suite)
async function openCase(caseId, onChange, suite = null) {
  const c = await api(`/api/cases/${encodeURIComponent(caseId)}`);
  const f = (label, value) => `<div class="field"><span>${label}</span><span class="pre">${esc(value) || '<span class="muted">—</span>'}</span></div>`;
  openDrawer(`
    <div class="d-head"><div><div class="cid">${esc(c.case_id)}</div><h2>${esc(c.scenario)}</h2></div><span class="spacer"></span>
      ${can('runs.start') && c.autoRun && (c.autoRun.hasSpec || c.autoRun.ready) && !['retired', 'deferred'].includes(c.state) ? `<button class="btn btn-primary btn-sm" id="dRunOne" title="Runs this case alone on ${esc(envName())} in a visible Chromium window">▶ Run this case</button>` : ''}
      ${can('executions.record') ? '<button class="btn btn-primary btn-sm" id="dExec">Execute</button>' : ''}
      ${can('cases.edit') ? '<button class="btn btn-sm" id="dEdit">Edit</button>' : ''}
      <button class="btn btn-ghost btn-sm" data-close-drawer>✕</button></div>
    <div class="d-body">
      <section class="stack">${f('State', c.stateLabel)}${f('Module', c.module)}${f('Feature', c.feature)}${f('Priority', c.priority)}${f('Test type', c.test_type)}${f('Preconditions', c.preconditions)}${f('Test steps', c.steps)}${f('Expected result', c.expected)}${f('Automation', c.automation_ref)}${f('Source', c.source)}</section>
      <section><h3>Automatic run</h3>${stepCheckHtml(c.autoRun)}${c.autoRun && !c.autoRun.hasSpec && !c.autoRun.ready && can('cases.edit')
        ? `<p class="row">${c.autoRun.manual ? '<button class="btn btn-sm" id="dAutoAgain">Try the automatic run again</button>'
          : '<button class="btn btn-sm" id="dFixSteps">Fix the steps</button><button class="btn btn-sm btn-ghost" id="dByHand">✍ Run by hand</button>'}</p>` : ''}
        ${c.autoRun?.suggestion && can('cases.edit') ? `<details class="step-help" ${c.autoRun.suggestion.ready ? 'open' : ''}><summary><b>Steps written by Test Lab</b> — ${c.autoRun.suggestion.ready ? 'every step converted: this version runs automatically' : `${c.autoRun.suggestion.converted} of ${c.autoRun.suggestion.total} steps converted; still to write: ${c.autoRun.suggestion.left.map((u) => `step ${u.step}`).join(', ')}`}</summary>
          <pre>${esc(c.autoRun.suggestion.steps)}</pre>
          ${c.autoRun.suggestion.left.length ? `<p class="muted">Not understood: ${c.autoRun.suggestion.left.map((u) => `<span class="mono">${esc(u.line)}</span>`).join(' · ')} — write these with the forms under "How to write steps".</p>` : ''}
          <p class="row"><button class="btn btn-sm ${c.autoRun.suggestion.ready ? 'btn-primary' : ''}" id="dUseSuggestion">Use these steps</button><small class="muted">The present steps stay in the case's history.</small></p></details>` : ''}</section>
      <section><h3>Suites</h3>${c.suites.map((s) => `<div class="row" style="margin-bottom:4px"><span class="tag brand">${esc(s.name)}</span><small class="muted">${esc(s.reason_added)} · ${fmtDate(s.added_at)}</small></div>`).join('')}
        ${String(c.requested_suites || '').split(',').map(Number).filter(Boolean).map((id) => TL.suites.find((s) => s.id === id)).filter(Boolean).map((s) => `<div class="row" style="margin-bottom:4px"><span class="tag">${esc(s.name)}</span><small class="muted">Testing type chosen by the author — added here when the case is approved</small></div>`).join('')}
        ${!c.suites.length && !c.requested_suites ? '<p class="muted">Not in any testing type yet.</p>' : ''}</section>
      <section><h3>Related bugs</h3>${c.bugs.map((b) => `<div class="row"><a href="#/retest" class="cid" data-bug="${b.id}">${esc(b.ado_id || 'L' + b.id)}</a><span>${esc(b.title)}</span><span class="tag">${esc(b.ado_state)}</span></div>`).join('') || '<p class="muted">None linked.</p>'}</section>
      <section><h3>Execution history (${c.executions.length})</h3><div class="history">${c.executions.map((e) => `
        <div class="h"><div class="row">${badge(e.status === 'Skipped' ? 'Not Run' : e.status)}<b>${esc(e.environment || '')} ${esc(e.build_number || '')}</b><span class="muted">${esc(e.suite || '')}</span><span class="spacer"></span><small class="muted">${fmtDate(e.created_at)}</small></div>
          <small class="muted">${esc(e.tester_label || '')}${e.source === 'automation' ? ' · automated' : e.source === 'import' ? ' · imported history' : ''}</small>
          ${e.actual_result ? `<div class="pre">${esc(e.actual_result)}</div>` : ''}${e.remarks ? `<small class="muted pre">${esc(e.remarks)}</small>` : ''}
          ${evidenceHtml(e.attachments)}
          ${(e.attachments || []).filter((a) => !isEvidenceFile(a.original_name)).map((a) => `<a href="/api/attachments/${a.id}" target="_blank">📎 ${esc(a.original_name)}</a>`).join(' ')}</div>`).join('') || '<p class="muted">No result recorded yet.</p>'}</div></section>
      ${c.versions.length ? `<section><h3>Edit history</h3>${c.versions.map((v) => `<small class="muted">Edited by ${esc(v.changed_by || '?')} · ${fmtDate(v.changed_at)}</small>`).join('<br>')}</section>` : ''}
      <section><h3>State history</h3>${(c.stateHistory || []).map((h) => `<small class="muted">${esc(CASE_STATE_LABELS[h.from_state] || h.from_state || 'New')} → <b>${esc(CASE_STATE_LABELS[h.to_state] || h.to_state)}</b> · ${esc(h.changed_by_name)} · ${fmtDate(h.created_at)}${h.note ? ` — ${esc(h.note)}` : ''}</small>`).join('<br>') || '<p class="muted">No state changes yet.</p>'}
        <p><a href="#/approvals?state=${esc(c.state || 'active')}">Change the state on the Approvals screen</a></p></section>
    </div>`);
  // ▶ Run this case (2-Dec-2026): the case alone, on the server in the top bar, with your saved logins; a case not
  // yet Active runs as a verification run; a case that needs your yes asks for it first
  $('#dRunOne')?.addEventListener('click', async () => {
    try {
      const meta = (await automatedCases()).find((x) => x.id === c.case_id) || { id: c.case_id };
      if (TL.env === 'PRODUCTION' && !meta.prodSafe) { toast('This case changes data, so it does not run on Production.', true); return; }
      // a third login (e.g. Supervisor): picked under Runs › Additional logins, else the saved login with that role
      const picked = JSON.parse(localStorage.getItem(`tl.runAs.${TL.me.id}.${TL.env}`) || '{}').extraLogins || {};
      const unpicked = (meta.extraLogins || []).filter((n) => !picked[n]);
      if (unpicked.length) {
        const defs = TL.extraLoginDefs || [];
        const go = await askConfirm({ title: 'This case signs in as a third person',
          message: `${c.case_id} signs in as the ${unpicked.map((n) => `${n} (HRMNest role ${(defs.find((d) => d.name === n) || {}).role || n})`).join(' and ')}. None is picked under Runs › Run as › Additional logins, so Test Lab takes your saved login with that role in this organisation — if there is none, the case stops as a test-data issue.`,
          confirmLabel: 'Run it', cancelLabel: 'Pick the login on the Runs page' });
        if (!go) { location.hash = '#/runs'; return; }
      }
      const yes = await askRunYes([meta], true);
      if (yes === null) return;
      await startRun({ caseIds: [c.case_id], includeUnapproved: c.state !== 'active', yes,
        label: `${c.case_id} (single case${c.state !== 'active' ? ', verification' : ''})` });
    } catch (e) { toast(e.message, true); }
  });
  $('#dExec')?.addEventListener('click', () => openExecute(c.case_id, suite, async () => { await onChange?.(); openCase(c.case_id, onChange, suite); }));
  $('#dEdit')?.addEventListener('click', () => openCaseForm(c, null, async () => { await onChange?.(); openCase(c.case_id, onChange, suite); }));
  $('#dFixSteps')?.addEventListener('click', () => openCaseForm(c, null, async () => { await onChange?.(); openCase(c.case_id, onChange, suite); }));
  // "Run by hand" on / off (1-Dec-2026): a case the step runner cannot do stops being pointed out as "needs details"
  const setRunMode = async (body) => {
    try { await api(`/api/cases/${encodeURIComponent(c.case_id)}/run-mode`, body, 'PUT'); TL.automated = null; await onChange?.(); openCase(c.case_id, onChange, suite); }
    catch (err) { toast(err.message, true); }
  };
  $('#dByHand')?.addEventListener('click', async () => {
    const reason = await askText({ title: `Run ${c.case_id} by hand`, message: 'It leaves the automatic runs and the "needs details" list, and is tested by hand (Execute in its suite).',
      label: 'Why can the step runner not do it?', placeholder: 'e.g. it needs a check-in at a set time of day', required: true, confirmLabel: 'Run by hand' });
    if (reason) await setRunMode({ manual: true, reason });
  });
  $('#dAutoAgain')?.addEventListener('click', () => setRunMode({ manual: false }));
  // the built-in converter's version of the steps (2-Dec-2026): saved like an edit (history kept); a partly converted
  // version is saved too, so the tester only writes the lines it did not understand
  $('#dUseSuggestion')?.addEventListener('click', async () => {
    try {
      const r = await api(`/api/cases/${encodeURIComponent(c.case_id)}`, { steps: c.autoRun.suggestion.steps }, 'PUT');
      toast(r.stateChange === 'active' ? 'Steps saved — the case is now Active and runs automatically.' : 'Steps saved. The previous version is kept in the edit history.');
      TL.automated = null; await onChange?.(); openCase(c.case_id, onChange, suite);
    } catch (e) { toast(e.message, true); }
  });
  $$('[data-bug]').forEach((a) => a.addEventListener('click', () => setTimeout(() => TL.openBug(a.dataset.bug), 300)));
}

// ---------- automatic run of a written case (step runner, 30-Nov-2026) ----------
// What the step runner says about a case's steps: ready, or exactly what the tester must fix.
const STEP_FORMS = [
  'Sign in as Admin   ·   Sign in as Employee',
  'Open /app/leave/applyleave   ·   Open Leave → Apply Leave',
  'Click the "Submit" button   (button, link, tab, option, checkbox — or just Click "Casual Leave")',
  'Enter "QA demo" in the "Reason" field',
  'Choose "Casual Leave" in the "Leave Type" field',
  'Pick the date "{workday+7}" in the "Start Date" field',
  'Check that "Leave submitted" is visible   ·   Check that "Delete" is not visible',
  'Check that the "Number of Leaves" field shows "1"   ·   Check that the page address contains "/leave"',
  'Wait 3 seconds   ·   Wait 10 minutes (at most 30)   ·   Press Enter',
  'Sign in as "{data:Variable employee}"   (one of your saved logins, by its HRMNest name)',
  'Pick the date "{today}" in the 2nd "Pick a Date" field   (the 2nd of two with the same name)',
  'Search for "{data:Run-as employee name}" in the "Employee" field and choose it   (lists you type into)',
  'Tick the "Enable night shifts" box   ·   Untick …   ·   Switch on / Switch off the "…" switch',
  'Check that the "Enable night shifts" switch is on   ·   Check that the "Generate" button is disabled',
  'Click the "pencil" icon in the row with "{data:IST morning shift}"   (icons with no text: pencil, trash-2, funnel …)',
  'Check that the row with "{data:IST morning shift}" shows "{data:IST morning shift start}"',
  'Remember the "Hours Worked" of the row with "{data:Run-as employee name}" as "hours"   →   Check that the "Total Hours" of the row with "{data:Run-as employee name}" shows "{hours}"',
  'Check that the loaded "branches" data contains "+05:30"   (what the page loaded from HRMNest)',
  'Set the "QA IST" branch time to "08:30"   ·   Move the Employee to the "QA IST" branch   (put back at the end)',
  'Upload attendance for "{data:Run-as employee name}" with ID "{data:Run-as employee ID}" on "{today}" from "09:00" to "17:00" in the "{data:Run-as employee branch}" branch',
  'Pick the time "09:00" in the 1st "Pick a Time" field   (hour / minute / am-pm lists, e.g. a shift\'s start)',
  'Allocate the "{data:IST morning shift}" shift to "{data:Variable employee}" on "{today+2}"   ·   Try to allocate … (keeps the message)   ·   Check that the last message contains "…"',
  'Check that "{data:Variable employee}" is offered for the "{data:IST morning shift}" shift on "{today+2}"   (or: is not offered)',
  'Show the "Unapproved" leaves in Leave Status   ·   Show the leaves of every status in Leave Status',
  'Finally:   (the steps after it always run, also after a failure — to put back what the case changed)',
];
function stepFormsHelp() {
  return `<details class="step-help"><summary class="muted">How to write steps that run automatically</summary>
    <p class="muted" style="margin:6px 0">One step per line, the on-screen text in double quotes. Test data: {today}, {today+7}, {workday+7}, {random}; dates in other forms: {today+7:text} (Mon Dec 07 2026), {today+7:dd-mm-yyyy}.</p>
    <pre>${STEP_FORMS.map(esc).join('\n')}</pre></details>`;
}
function stepCheckHtml(r) {
  if (!r) return '';
  if (r.hasSpec) return '<div class="step-check ok">🤖 Runs automatically — it has its own automated test.</div>';
  if (r.manual) return `<div class="step-check">✍ <b>Run by hand</b> — the step runner cannot do it${r.reason ? `: ${esc(r.reason)}` : ''}. It is not in automatic runs; test it with Execute.</div>`;
  const warn = (r.warnings || []).map((w) => `<li class="muted">⚠ ${esc(w)}</li>`).join('');
  if (r.ready) return `<div class="step-check ok">🤖 <b>Runs automatically</b> — the step runner can follow every step${(r.steps || []).length ? ` (${r.steps.length})` : ''}.${warn ? `<ul>${warn}</ul>` : ''}</div>`;
  return `<div class="step-check todo">✋ <b>Cannot run automatically yet</b> — ${r.problems.length} thing(s) to fix; until then it is tested by hand:
    <ul>${r.problems.map((p) => `<li>${p.step ? `<b>Step ${p.step}</b> <span class="mono">${esc(p.line || '')}</span> — ` : ''}${esc(p.message)}${p.hint ? `<br><small>Write it like: <span class="mono">${esc(p.hint)}</span></small>` : ''}</li>`).join('')}${warn}</ul></div>`;
}

// ---------- create / edit a case ----------
function openCaseForm(c, suite, onSaved) {
  const v = (k) => esc(c?.[k] || '');
  openModal(c ? `Edit ${c.case_id}` : 'New test case', `
    <div class="grid-2">
      <label>Test Case ID<input name="case_id" value="${v('case_id')}" ${c ? 'disabled' : 'required'} placeholder="e.g. SAN-LV-030"></label>
      <label>Priority<select name="priority">${['P0', 'P1', 'P2', 'P3'].map((p) => `<option ${p === (c?.priority || 'P1') ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label>Module<input name="module" value="${v('module')}"></label>
      <label>Feature<input name="feature" value="${v('feature')}"></label>
    </div>
    <label>Test scenario <small class="muted">(the title: what is tested and what should happen, in one line)</small><input name="scenario" value="${v('scenario')}" required placeholder="e.g. Apply Leave refuses a start date in the past"></label>
    <label>Preconditions<textarea name="preconditions" placeholder="Who is signed in, on which server, and what data must exist before step 1.&#10;e.g. Signed in as Employee on US13. The employee has at least 1 day of Casual Leave.">${v('preconditions')}</textarea></label>
    <label>Test steps<textarea name="steps" style="min-height:110px" placeholder="One action per numbered line, with the on-screen text in double quotes.&#10;1. Open Leave → Apply Leave&#10;2. Choose &quot;Casual Leave&quot; in the &quot;Leave Type&quot; field">${v('steps')}</textarea></label>
    <label>Expected result<textarea name="expected" placeholder="What the tester sees: the message, the value or the state.&#10;e.g. The message &quot;Leave Applied Successfully&quot; shows and the leave is listed in Leave Status as &quot;Pending&quot;.">${v('expected')}</textarea></label>
    <div id="stepCheck"></div><div id="wordingCheck"></div>${stepFormsHelp()}
    <label>Test type<input name="test_type" value="${v('test_type') || 'Positive'}" placeholder="Positive / Negative / Boundary…"></label>
    ${c ? '' : suite
    // created from a section (Smoke, Sanity …): it belongs to that section — no question asked
    ? `<input type="hidden" name="suites" value="${suite.id}"><p class="muted" style="margin:0">Testing type: <b>${esc(suite.kind || suite.name)}</b> — after approval the case appears in ${esc(suite.name)}.</p>`
    // created from Approvals / Test Case Management: the author must choose (nothing pre-ticked)
    : `<fieldset class="type-pick"><legend>Testing type <small class="muted">(required — the case appears there after approval)</small></legend>
      ${TL.suites.map((s) => `<label class="type-chip"><input type="checkbox" name="suites" value="${s.id}"> ${esc(s.kind || s.name)}</label>`).join('')}</fieldset>`}`, {
    wide: true, submitLabel: c ? 'Save changes' : 'Create test case',
    onSubmit: async (f) => {
      // the author chooses the testing type (Smoke / Sanity / Regression / E2E) — Test Lab never guesses it
      if (!c && !f.getAll('suites').length) throw new Error('Choose the testing type: Smoke, Sanity, Regression or E2E.');
      const body = Object.fromEntries(['case_id', 'priority', 'module', 'feature', 'scenario', 'preconditions', 'steps', 'expected', 'test_type'].map((k) => [k, f.get(k)]));
      if (c) {
        const r = await api(`/api/cases/${encodeURIComponent(c.case_id)}`, body, 'PUT');
        toast(r.stateChange === 'active' ? 'Saved. Its steps can now run automatically, so the case is Active and joins the automated runs.'
          : r.stateChange === 'needs-maintenance' ? 'Saved — but its steps can no longer run automatically, so it is now Needs maintenance. Fix the steps and send it for approval again.'
            : 'Saved. The previous version is kept in the edit history.', r.stateChange === 'needs-maintenance');
      }
      else {
        body.suites = f.getAll('suites').map(Number); await api('/api/cases', body);
        const types = body.suites.map((id) => TL.suites.find((s) => s.id === id)?.name).filter(Boolean).join(' and ');
        toast(`${body.case_id.toUpperCase()} created and sent for approval. It appears in ${types} once it is approved.`);
        refreshApprovalBadge();
      }
      await onSaved?.();
    } });
  // live: can these steps run automatically? (a case with its own automated test always can)
  const form = $('#stepCheck').closest('form');
  let timer;
  const check = async () => {
    if (c?.autoRun?.hasSpec) { $('#stepCheck').innerHTML = stepCheckHtml(c.autoRun); return; }
    const r = await api('/api/step-check', { steps: form.elements.steps.value, expected: form.elements.expected.value }).catch(() => null);
    if (r && $('#stepCheck')) $('#stepCheck').innerHTML = stepCheckHtml(r);
  };
  ['steps', 'expected'].forEach((n) => form.elements[n].addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(check, 400); }));
  check();
  // live: is the case written so any tester can follow it? (docs/LANGUAGE-STANDARD.md; advice only, never blocks saving)
  const wording = () => {
    if (!window.TLLanguage || !$('#wordingCheck')) return;
    const read = (n) => form.elements[n].value;
    $('#wordingCheck').innerHTML = wordingHtml(TLLanguage.checkCase({ scenario: read('scenario'), preconditions: read('preconditions'), steps: read('steps'), expected: read('expected') }));
  };
  let wordTimer;
  ['scenario', 'preconditions', 'steps', 'expected'].forEach((n) => form.elements[n].addEventListener('input', () => { clearTimeout(wordTimer); wordTimer = setTimeout(wording, 400); }));
  wording();
}

/** Wording hints for a test case (language standard): what to improve so any tester can follow it. */
function wordingHtml(found) {
  if (!found.length) return '<div class="step-check ok">✔ <b>Wording</b>: the title, preconditions, numbered steps and expected result are clear.</div>';
  const sorted = [...found].sort((a, b) => (a.level === b.level ? 0 : a.level === 'fix' ? -1 : 1));
  return `<div class="step-check wording">✎ <b>Wording</b>: ${found.length} suggestion(s) so any tester can follow this case. They do not stop you saving.
    <ul>${sorted.map((f) => `<li>${f.level === 'fix' ? '<b>Needed</b> · ' : ''}<b>${esc(TLLanguage.FIELD_LABEL[f.field] || f.field)}</b>: ${esc(f.message)}</li>`).join('')}</ul></div>`;
}

function openAddToSuite(suite, onDone) {
  openModal(`Add existing cases to ${suite.name}`, `
    <p class="muted">Search the case library and tick the cases to add. Cases are linked, never copied.</p>
    <input type="search" id="addQ" placeholder="Search ID or scenario (at least 2 characters)…">
    <div class="table-wrap" style="max-height:340px"><table class="t"><tbody id="addRows"><tr><td class="empty">Type to search.</td></tr></tbody></table></div>
    <label>Reason<input name="reason" value="Added to ${esc(suite.name)}" required></label>`, {
    wide: true, submitLabel: 'Add selected',
    onSubmit: async (f) => {
      const ids = $$('.addSel:checked').map((c) => c.value);
      if (!ids.length) throw new Error('Tick at least one case.');
      await api(`/api/suites/${suite.id}/cases`, { case_ids: ids, reason: f.get('reason') }); toast(`${ids.length} case(s) added.`); TL.suites = await api('/api/suites'); await onDone?.();
    } });
  let timer;
  $('#addQ').addEventListener('input', (e) => {
    clearTimeout(timer); const q = e.target.value.trim(); if (q.length < 2) return;
    timer = setTimeout(async () => {
      const rows = await api('/api/cases?q=' + encodeURIComponent(q));
      $('#addRows').innerHTML = rows.slice(0, 100).map((r) => `<tr><td><input type="checkbox" class="addSel" value="${esc(r.case_id)}" ${(r.suites || '').includes(suite.name) ? 'disabled checked' : ''}></td><td class="cid">${esc(r.case_id)}</td><td>${esc(r.scenario)}</td><td>${(r.suites || '').split(', ').filter(Boolean).map((s) => `<span class="tag">${esc(s)}</span>`).join('')}</td></tr>`).join('') || '<tr><td class="empty">No match.</td></tr>';
    }, 250);
  });
}

// ---------- execute a case (append-only result) ----------
async function openExecute(caseId, suite, onDone) {
  const c = await api(`/api/cases/${encodeURIComponent(caseId)}`);
  const build = currentBuild();
  openModal(`Execute ${c.case_id}`, `
    <div class="banner"><div><b>${esc(c.scenario)}</b><br><small>${esc(c.module)}${c.feature ? ' · ' + esc(c.feature) : ''}</small></div></div>
    <details open><summary><b>Steps and expected result</b></summary><div class="stack" style="margin-top:8px">
      ${c.preconditions ? `<div class="field"><span>Preconditions</span><span class="pre">${esc(c.preconditions)}</span></div>` : ''}
      <div class="field"><span>Steps</span><span class="pre">${esc(c.steps)}</span></div><div class="field"><span>Expected</span><span class="pre">${esc(c.expected)}</span></div></div></details>
    <div class="grid-2">
      <div class="field" style="grid-template-columns:1fr"><span>Server and build</span><b>${build ? esc(buildLabel(build)) : `<span style="color:var(--fail)">${esc(envName())} has no current build yet</span>`}</b></div>
      <label>Suite<select name="suite_id">${options(c.suites, 'id', (s) => s.name, (c.suites.some((s) => s.id === suite?.id) ? suite.id : null) ?? (c.suites.length === 1 ? c.suites[0].id : ''), '— none —')}</select></label>
    </div>
    <div><div class="muted" style="font-size:13px;margin-bottom:6px">Result</div><div class="choice-row" id="statusChoices">
      ${['Pass', 'Fail', 'Blocked', 'Not Run'].map((s) => `<button type="button" class="choice ${s.replace(' ', '')}" data-s="${s}">${s}</button>`).join('')}</div></div>
    <label>Actual result<textarea name="actual_result" placeholder="What actually happened (required for Fail and Blocked)"></textarea></label>
    <label>Remarks<input name="remarks"></label>
    <label>Proof: screenshot or screen recording <small class="muted">(required for Fail — it is saved with the bug)</small>
      <input type="file" name="files" id="execFiles" multiple accept="${EVIDENCE_ACCEPT},.pdf,.txt,.log,.zip"></label>`, {
    wide: true, submitLabel: 'Save result',
    onSubmit: async (f) => {
      const status = $('#statusChoices .on')?.dataset.s; if (!status) throw new Error('Choose a result.');
      if (status === 'Fail') requireEvidence($('#execFiles'), 'of the failure');
      const attachments = await readFiles($('#execFiles'));
      const saved = await api('/api/executions', { case_id: c.case_id, environment: TL.env, suite_id: Number(f.get('suite_id')) || null, status, actual_result: f.get('actual_result'), remarks: f.get('remarks'), attachments });
      // A Fail goes to "Failed cases" first: the tester decides there (Create bug / Try to reproduce / Dismiss)
      const failNote = saved?.review ? ` It is in Failed cases — choose Create bug, Try to reproduce or Dismiss there.` : '';
      toast(`${c.case_id}: ${status} recorded.${failNote}`); await onDone?.();
      if (saved?.review) refreshFailureBadge();
    } });
  $$('#statusChoices .choice').forEach((b) => b.addEventListener('click', () => { $$('#statusChoices .choice').forEach((x) => x.classList.remove('on')); b.classList.add('on'); }));
}

// ---------- Environments & Builds ----------
// Each environment is always tested on its latest build. Earlier builds are
// kept only as history (for reports); nobody needs to choose them.
TL.views.builds = async (root) => {
  await refreshBuilds();
  const builds = await api('/api/builds');
  root.innerHTML = `
    <div class="page-head"><div><h1>Servers & Builds</h1><p>Every server is tested on its <b>current (latest) build</b>. Automated runs update it automatically when they read a new build on screen; you can also set it here.</p></div></div>
    <div class="grid-3">${TL.envs.map((e) => `
      <section class="panel env-card-big" style="${e.environment === 'PRODUCTION' ? 'border-color:#f3c9c4' : ''}">
        <div class="row"><h2>${e.environment === 'PRODUCTION' ? '🔒 ' : ''}${esc(e.name)}</h2><span class="spacer"></span>${e.environment === TL.env ? '<span class="tag brand">selected</span>' : `<button class="btn btn-sm" data-use="${e.environment}">Test here</button>`}</div>
        <div class="muted">Current build</div>
        <div class="bn">${esc(e.build?.build_number || '—')}</div>
        <small class="muted">${e.build ? `${e.build.source === 'detected' ? 'Detected by an automated run' : e.build.source === 'history' ? 'From the build history' : 'Set manually'} · ${fmtDate(e.build.created_at)}` : 'No build known yet'}</small>
        ${e.build?.release_notes ? `<small class="pre">${esc(e.build.release_notes)}</small>` : ''}
        ${can('builds.manage') ? `<button class="btn btn-sm" data-set="${e.environment}">Set new current build…</button>` : ''}
        ${e.build ? `<button class="btn btn-sm btn-ghost" data-sum="${e.build.id}">What needs testing on this build</button>` : ''}
      </section>`).join('')}</div>
    <details class="panel"><summary><b>Build history</b> <small class="muted">(kept for reports — ${builds.length} builds)</small></summary>
      <div class="table-wrap" style="margin-top:10px"><table class="t"><thead><tr><th>Environment</th><th>Build</th><th>Pass</th><th>Fail</th><th>Blocked</th><th>Retests</th><th>Source</th><th>Became current</th></tr></thead>
      <tbody>${builds.map((b) => `<tr><td>${esc(envName(b.environment))}</td><td class="mono">${esc(b.build_number)}</td><td>${b.results.Pass || 0}</td><td>${b.results.Fail || 0}</td><td>${b.results.Blocked || 0}</td><td>${b.retests}</td><td><span class="tag">${esc(b.source)}</span></td><td><small>${fmtDate(b.created_at)}</small></td></tr>`).join('')}</tbody></table></div></details>`;
  $$('[data-use]', root).forEach((b) => b.addEventListener('click', () => switchEnv(b.dataset.use)));
  $$('[data-sum]', root).forEach((b) => b.addEventListener('click', () => openBuild(Number(b.dataset.sum))));
  $$('[data-set]', root).forEach((b) => b.addEventListener('click', () => openModal(`New current build for ${envName(b.dataset.set)}`, `
    <label>Build number<input name="build_number" required placeholder="e.g. 3.7.19 (20261128)"></label>
    <label>Release notes<textarea name="release_notes" placeholder="Fixes, new features, known issues…"></textarea></label>
    <p class="muted">The previous build's results stay in the history. Bugs verified earlier will not be retested again unless they change in ADO.</p>`, {
    submitLabel: 'Set as current build', onSubmit: async (f) => {
      await api(`/api/environments/${b.dataset.set}/build`, Object.fromEntries(f)); toast(`${envName(b.dataset.set)} is now on build ${f.get('build_number')}.`); await refreshBuilds(); route();
    } })));
};

async function openBuild(id) {
  const s = await api(`/api/builds/${id}/summary`);
  openDrawer(`
    <div class="d-head"><div><small class="muted">${esc(envName(s.build.environment))} · current build</small><h2 class="mono">${esc(s.build.build_number)}</h2></div><span class="spacer"></span><button class="btn btn-ghost btn-sm" data-close-drawer>✕</button></div>
    <div class="d-body">
      <div class="field"><span>Previous build</span><span class="mono">${esc(s.previous ? s.previous.build_number : '—')}</span></div>
      <section><h3>Bugs needing retest (${s.retestQueue.length})</h3>${s.retestQueue.map((b) => `<div class="row"><span class="cid">${esc(b.ado_id || 'L' + b.id)}</span><span>${esc(b.title)}</span><small class="muted">${esc(b.reason)}</small></div>`).join('') || '<p class="muted">None — no needless retests.</p>'}</section>
      <section><h3>New bugs since the previous build (${s.newBugs.length})</h3>${s.newBugs.slice(0, 30).map((b) => `<div class="row"><span class="cid">${esc(b.ado_id || 'L' + b.id)}</span><span>${esc(b.title)}</span></div>`).join('') || '<p class="muted">None.</p>'}</section>
      <section><h3>New test cases since the previous build (${s.newCases.length})</h3>${s.newCases.slice(0, 30).map((c) => `<div class="row"><span class="cid">${esc(c.case_id)}</span><span>${esc(c.scenario)}</span></div>`).join('') || '<p class="muted">None.</p>'}${s.newCases.length > 30 ? `<small class="muted">…and ${s.newCases.length - 30} more</small>` : ''}</section>
      <section><h3>Regression ready to execute</h3><p>${s.regressionCases} cases. <a href="#/suite/Regression">Open the Regression Suite</a> · <a href="#/suite/Sanity">Sanity</a> · <a href="#/runs">Automation Runs</a></p></section>
    </div>`);
}

