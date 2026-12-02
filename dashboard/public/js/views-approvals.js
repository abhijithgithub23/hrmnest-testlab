// ------------------------------------------------------------------
// Approvals — the life of a test case (brought back from the earlier Test Lab, 30-Nov-2026):
//   Proposed → Awaiting approval → Approved → Active
//   (and Needs maintenance, Retired)
// Only Active cases run in automated runs. Pick a state, tick cases and
// choose what happens to them. Your name, the time and the reason are kept.
//
// Approval flow for NEW test cases (30-Nov-2026). Existing cases stay Active and are not touched.
//   New case (written here, from a bug, or a new automated test) → Awaiting approval
//   → ✓ Approve → Active (runs) — or Approved when it has no automated test yet (Active once the test is added)
//   → ↩ Send back (reason) → Proposed → the author fixes it → Send for approval again
// ------------------------------------------------------------------
const STATE_ORDER = ['awaiting-approval', 'proposed', 'approved', 'active', 'needs-maintenance', 'deferred', 'retired'];
const STATE_HELP = {
  'awaiting-approval': 'New test cases waiting for a reviewer. Click a case to read it, then tick it and press ✓ Approve, or ↩ Send back with a reason.',
  proposed: 'Sent back to its author (or not yet sent). Fix the case, then tick it and press Send for approval.',
  approved: 'Approved, but it has no automated test yet. It becomes Active by itself as soon as its automated test is added.',
  active: 'In the automated runs. Flag it for maintenance when it fails because the app changed (not because of a bug).',
  'needs-maintenance': 'Does not run until its automated test is fixed and sent for approval again.',
  deferred: 'On hold by the tester\'s decision (for example rota testing, 2-Dec-2026). It does not run until it is made Active again.',
  retired: 'No longer used: the feature is gone or another case covers it.',
};

/** The button text for a change, e.g. Awaiting approval → Proposed = "↩ Send back". */
function stateActionLabel(from, to) {
  if (to === 'approve') return '✓ Approve';
  if (from === 'awaiting-approval' && to === 'proposed') return '↩ Send back';
  if (from === 'awaiting-approval' && to === 'active') return 'Approve and make Active';
  if (from === 'needs-maintenance' && to === 'awaiting-approval') return 'Send for approval again';
  if (from === 'retired' && to === 'proposed') return 'Bring back as proposed';
  if (from === 'deferred' && to === 'active') return 'Bring back (make Active)';
  return { 'awaiting-approval': 'Send for approval', approved: 'Approve', active: 'Make Active', proposed: 'Back to proposed', 'needs-maintenance': 'Flag for maintenance', deferred: 'Defer', retired: 'Retire' }[to] || to;
}

TL.views.approvals = async (root, _rest, params) => {
  const st = { state: STATE_ORDER.includes(params.get('state')) ? params.get('state') : 'awaiting-approval', q: '', module: '' };
  let data = null;

  root.innerHTML = `
    <div class="page-head"><div><h1>Approvals</h1><p>Only <b>Active</b> cases run in automated runs. Tick cases and choose what happens to them: your name, the time and the reason are kept in each case's history.</p></div>
      <span class="spacer"></span>
      ${can('cases.edit') ? '<button class="btn btn-primary" id="apNewCase" title="Add a case of any testing type — you choose the type">+ New test case</button>' : ''}</div>
    <div class="panel stack" aria-label="How a new test case is approved">
      <h2 style="margin:0">How a new test case is approved</h2>
      <div class="row" style="flex-wrap:wrap;gap:6px;align-items:center">
        <span class="tag">① New test case + its testing type</span><span aria-hidden="true">→</span>
        <span class="tag warn">② Awaiting approval</span><span aria-hidden="true">→</span>
        <span class="tag brand">③ ✓ Approve</span><span aria-hidden="true">→</span>
        <span class="tag ok">④ Listed under Smoke / Sanity / Regression / E2E, and Active</span>
      </div>
      <small class="muted">The author chooses the testing type when creating the case; the case appears in that section only after it is approved.
        Not right yet? <b>↩ Send back</b> with a reason: the author fixes it and presses <b>Send for approval</b> again.
        A case approved before its automated test exists waits as <b>Approved</b> and becomes Active by itself when the test is added.
        Existing test cases are not affected: they stay Active.</small>
    </div>
    <div class="panel stack">
      <div class="row" id="stateChips"></div>
      <small class="muted" id="stateHelp"></small>
    </div>
    <div class="panel stack">
      <div class="filters">
        <input type="search" id="apQ" placeholder="Search ID or scenario…">
        <select id="apModule"><option value="">All modules</option></select>
        <span class="spacer"></span>
        <span id="apActions" class="row"></span>
      </div>
      <div class="table-wrap"><table class="t"><thead><tr>
        <th><input type="checkbox" id="apAll" aria-label="Select all shown"></th>
        <th>Test Case ID</th><th>Scenario</th><th>Module</th><th>Testing type</th><th>Automated</th><th>Last result</th><th>Last change</th>
      </tr></thead><tbody id="apRows"><tr><td colspan="8" class="empty">Loading…</td></tr></tbody></table></div>
      <small class="muted" id="apCount"></small>
    </div>`;

  const selected = () => $$('.apSel:checked').map((c) => c.value);

  async function load() {
    const qs = new URLSearchParams({ state: st.state, ...(st.q ? { q: st.q } : {}), ...(st.module ? { module: st.module } : {}) });
    data = await api('/api/approvals?' + qs);
    $('#stateChips').innerHTML = STATE_ORDER.map((s) => `<button type="button" class="btn btn-sm ${s === st.state ? 'btn-primary' : ''}" data-state="${s}">${esc(data.labels[s])} · ${data.counts[s] || 0}</button>`).join('');
    $$('#stateChips button').forEach((b) => b.addEventListener('click', () => { st.state = b.dataset.state; st.module = ''; load(); }));
    $('#stateHelp').textContent = STATE_HELP[st.state] || '';
    $('#apModule').innerHTML = '<option value="">All modules</option>' + data.modules.map((m) => `<option ${m === st.module ? 'selected' : ''}>${esc(m)}</option>`).join('');
    draw();
  }

  function draw() {
    const rows = data.rows;
    $('#apRows').innerHTML = rows.slice(0, 500).map((r) => `
      <tr class="clickable" data-id="${esc(r.case_id)}">
        <td><input type="checkbox" class="apSel" value="${esc(r.case_id)}" data-auto="${r.automated ? 1 : 0}" data-typed="${r.suites || r.requested ? 1 : 0}" aria-label="Select ${esc(r.case_id)}"></td>
        <td class="cid">${esc(r.case_id)}</td><td class="wrap">${esc(r.scenario)}</td><td>${esc(r.module)}</td>
        <td>${(r.suites || '').split(', ').filter(Boolean).map((s) => `<span class="tag brand">${esc(s)}</span>`).join('')}
          ${(r.requested || '').split(', ').filter(Boolean).map((s) => `<span class="tag" title="Chosen by the author: the case is added here when it is approved">${esc(s)} · after approval</span>`).join('')}
          ${!r.suites && !r.requested ? '<span class="tag warn" title="Choose it when you approve">not chosen</span>' : ''}</td>
        <td>${r.steps // a case written in Test Lab: the step runner runs it, or says what is missing
    ? (r.steps.ready ? '<span title="Its steps run automatically (step runner)">✓ from its steps</span>'
      : `<span class="tag warn" title="Open the case to see what to fix in its steps">needs ${r.steps.problems} fix(es)</span>`)
    : r.automated ? '✓ yes' : '<span class="muted">no</span>'}</td>
        <td>${badge(r.status === 'Skipped' ? 'Not Run' : r.status)}</td>
        <td><small class="muted">${r.last_change_at ? `${esc(r.last_change_by)} · ${fmtDate(r.last_change_at)}` : '—'}</small></td>
      </tr>`).join('') || `<tr><td colspan="8" class="empty">No ${esc(data.labels[st.state].toLowerCase())} cases${st.q || st.module ? ' match these filters' : ''}.</td></tr>`;
    // the server sends at most 2000 rows: without filters, the true total is the state's count
    const total = st.q || st.module ? rows.length : Math.max(rows.length, data.counts[st.state] || 0);
    $('#apCount').textContent = `${total} case(s)${total > 500 ? ' — the first 500 are listed, narrow the filters' : ''}`;
    $('#apAll').checked = false;
    $$('#apRows tr.clickable').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('input')) return drawActions();
      openCase(tr.dataset.id, load);
    }));
    drawActions();
  }

  // The changes allowed from this state, as buttons; they act on the ticked cases.
  // Awaiting approval keeps it simple: ✓ Approve or ↩ Send back (Retire stays available).
  function actionsFor(state) {
    if (state === 'awaiting-approval') return ['approve', 'proposed', 'retired'];
    return data.transitions[state] || [];
  }
  function drawActions() {
    const ids = selected();
    const allAutomated = $$('.apSel:checked').every((c) => c.dataset.auto === '1');
    $('#apActions').innerHTML = actionsFor(st.state).map((to) => {
      const blocked = to === 'active' && ids.length && !allAutomated;
      return `<button type="button" class="btn btn-sm ${to === 'approve' || to === 'approved' || to === 'active' ? 'btn-primary' : ''}" data-to="${to}" ${!ids.length || blocked ? 'disabled' : ''}
        title="${blocked ? 'Only cases with an automated test can become Active' : ''}">${esc(stateActionLabel(st.state, to))}${ids.length ? ` (${ids.length})` : ''}</button>`;
    }).join('');
    $$('#apActions button').forEach((b) => b.addEventListener('click', () => confirmChange(b.dataset.to, selected())));
  }

  function confirmChange(to, ids) {
    const needsReason = data.needsReason.includes(to);
    const auto = new Set($$('.apSel:checked').filter((c) => c.dataset.auto === '1').map((c) => c.value));
    const withTest = ids.filter((id) => auto.has(id)).length;
    const target = to === 'approve'
      ? [withTest ? `<b>Active</b> (${withTest} with an automated test: they now run)` : '',
        ids.length - withTest ? `<b>Approved</b> (${ids.length - withTest} without an automated test yet: Active once it is added)` : ''].filter(Boolean).join(' and ')
      : `<b>${esc(data.labels[to])}</b>`;
    // Approve adds each case under its testing type; a case without one needs the reviewer's choice
    const untyped = to === 'approve' ? $$('.apSel:checked').filter((c) => c.dataset.typed !== '1').map((c) => c.value) : [];
    openModal(`${stateActionLabel(st.state, to)}: ${ids.length} case(s)`, `
      <p>${ids.slice(0, 12).map((id) => `<span class="cid">${esc(id)}</span>`).join(' ')}${ids.length > 12 ? ` …and ${ids.length - 12} more` : ''}</p>
      <p class="muted">${esc(data.labels[st.state])} → ${target}. Recorded as <b>${esc(TL.me.name)}</b>, now.</p>
      ${to === 'approve' ? `<p class="muted">Each case is added under its testing type (Smoke, Sanity, Regression or E2E) when you approve.</p>` : ''}
      ${untyped.length ? `<fieldset class="type-pick"><legend>Testing type for ${untyped.map(esc).join(', ')} <small class="muted">(not chosen yet — required)</small></legend>
        ${TL.suites.map((s) => `<label class="type-chip"><input type="checkbox" name="suiteIds" value="${s.id}"> ${esc(s.kind || s.name)}</label>`).join('')}</fieldset>` : ''}
      <label>Reason${needsReason ? '' : ' <small class="muted">(optional)</small>'}<textarea name="note" ${needsReason ? 'required' : ''} placeholder="${needsReason ? 'Why? (kept in the history and shown to the author)' : 'e.g. verified on build 3.7.18'}"></textarea></label>`, {
      submitLabel: stateActionLabel(st.state, to), danger: to === 'retired',
      onSubmit: async (f) => {
        const suiteIds = f.getAll('suiteIds').map(Number);
        if (untyped.length && !suiteIds.length) throw new Error('Choose the testing type: Smoke, Sanity, Regression or E2E.');
        const r = await api('/api/approvals', { caseIds: ids, to, note: f.get('note'), suiteIds });
        // built-in converter (2-Dec-2026): free-text steps rewritten so the case runs automatically
        const conv = (r.converted || []).length ? ` Steps written for automatic runs: ${r.converted.join(', ')}.` : '';
        const left = (r.notConverted || []).length ? ` Still to write by hand (open the case to see which steps): ${r.notConverted.map((n) => n.caseId).join(', ')}.` : '';
        toast(`${r.changed} case(s) are now ${r.label}${to === 'approve' ? ' and listed under their testing type' : ''}.${conv}${left}`);
        TL.automated = null;   // the Runs page and the suite Run buttons read the new states
        if (to === 'approve') TL.suites = await api('/api/suites');   // suite counts in the menu pages
        refreshApprovalBadge();
        await load();
      },
    });
  }

  let timer;
  $('#apQ').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { st.q = e.target.value.trim(); load(); }, 250); });
  $('#apModule').addEventListener('change', (e) => { st.module = e.target.value; load(); });
  $('#apAll').addEventListener('change', (e) => { $$('.apSel').forEach((c) => (c.checked = e.target.checked)); drawActions(); });
  // common "+ New test case": no section, so the author chooses the testing type (required)
  $('#apNewCase')?.addEventListener('click', () => openCaseForm(null, null, async () => { st.state = 'awaiting-approval'; await load(); }));
  await load();
};

/** Menu counter: new test cases waiting for approval. */
async function refreshApprovalBadge() {
  try {
    const { waiting } = await api('/api/approvals/count');
    const link = document.querySelector('#nav a[href="#/approvals"]');
    if (link) {
      let badge = link.querySelector('.count-badge');
      if (!badge) { badge = document.createElement('span'); badge.className = 'count-badge'; badge.title = 'New test cases waiting for approval'; link.appendChild(badge); }
      badge.textContent = waiting || ''; badge.style.display = waiting ? '' : 'none';
    }
  } catch { /* not signed in yet, or no permission */ }
}
setInterval(refreshApprovalBadge, 20000);
