// ------------------------------------------------------------------
// Approvals — the life of a test case (brought back from the earlier Test Lab, 30-Nov-2026):
//   Proposed → Awaiting approval → Approved → Active
//   (and Needs maintenance, Retired)
// Only Active cases run in automated runs. Pick a state, tick cases and
// choose what happens to them. Your name, the time and the reason are kept.
// ------------------------------------------------------------------
const STATE_ORDER = ['awaiting-approval', 'proposed', 'approved', 'active', 'needs-maintenance', 'retired'];
const STATE_HELP = {
  'awaiting-approval': 'Ready for a reviewer: read the case and its last result, then approve it.',
  proposed: 'Written, not yet checked. Send it for approval when it is ready.',
  approved: 'Approved, but not yet in the automated runs. Make it Active to add it.',
  active: 'In the automated runs. Flag it for maintenance when it fails because the app changed (not because of a bug).',
  'needs-maintenance': 'Does not run until its automated test is fixed and sent for approval again.',
  retired: 'No longer used: the feature is gone or another case covers it.',
};

/** The button text for a change, e.g. Awaiting approval → Active = "Approve and make Active". */
function stateActionLabel(from, to) {
  if (from === 'awaiting-approval' && to === 'active') return 'Approve and make Active';
  if (from === 'needs-maintenance' && to === 'awaiting-approval') return 'Send for approval again';
  if (from === 'retired' && to === 'proposed') return 'Bring back as proposed';
  return { 'awaiting-approval': 'Send for approval', approved: 'Approve', active: 'Make Active', proposed: 'Back to proposed', 'needs-maintenance': 'Flag for maintenance', retired: 'Retire' }[to] || to;
}

TL.views.approvals = async (root, _rest, params) => {
  const st = { state: STATE_ORDER.includes(params.get('state')) ? params.get('state') : 'awaiting-approval', q: '', module: '' };
  let data = null;

  root.innerHTML = `
    <div class="page-head"><div><h1>Approvals</h1><p>Only <b>Active</b> cases run in automated runs. Tick cases and choose what happens to them: your name, the time and the reason are kept in each case's history.</p></div></div>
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
        <th>Test Case ID</th><th>Scenario</th><th>Module</th><th>Suites</th><th>Automated</th><th>Last result</th><th>Last change</th>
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
        <td><input type="checkbox" class="apSel" value="${esc(r.case_id)}" data-auto="${r.automated ? 1 : 0}" aria-label="Select ${esc(r.case_id)}"></td>
        <td class="cid">${esc(r.case_id)}</td><td class="wrap">${esc(r.scenario)}</td><td>${esc(r.module)}</td>
        <td>${(r.suites || '').split(', ').filter(Boolean).map((s) => `<span class="tag brand">${esc(s)}</span>`).join('')}</td>
        <td>${r.automated ? '✓ yes' : '<span class="muted">no</span>'}</td>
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

  // The changes allowed from this state, as buttons; they act on the ticked cases
  function drawActions() {
    const ids = selected();
    const allAutomated = $$('.apSel:checked').every((c) => c.dataset.auto === '1');
    $('#apActions').innerHTML = (data.transitions[st.state] || []).map((to) => {
      const blocked = to === 'active' && ids.length && !allAutomated;
      return `<button type="button" class="btn btn-sm ${to === 'approved' || to === 'active' ? 'btn-primary' : ''}" data-to="${to}" ${!ids.length || blocked ? 'disabled' : ''}
        title="${blocked ? 'Only cases with an automated test can become Active' : ''}">${esc(stateActionLabel(st.state, to))}${ids.length ? ` (${ids.length})` : ''}</button>`;
    }).join('');
    $$('#apActions button').forEach((b) => b.addEventListener('click', () => confirmChange(b.dataset.to, selected())));
  }

  function confirmChange(to, ids) {
    const needsReason = data.needsReason.includes(to);
    openModal(`${stateActionLabel(st.state, to)}: ${ids.length} case(s)`, `
      <p>${ids.slice(0, 12).map((id) => `<span class="cid">${esc(id)}</span>`).join(' ')}${ids.length > 12 ? ` …and ${ids.length - 12} more` : ''}</p>
      <p class="muted">${esc(data.labels[st.state])} → <b>${esc(data.labels[to])}</b>. Recorded as <b>${esc(TL.me.name)}</b>, now.</p>
      <label>Reason${needsReason ? '' : ' <small class="muted">(optional)</small>'}<textarea name="note" ${needsReason ? 'required' : ''} placeholder="${needsReason ? 'Why? (kept in the history)' : 'e.g. verified on build 3.7.18'}"></textarea></label>`, {
      submitLabel: stateActionLabel(st.state, to), danger: to === 'retired',
      onSubmit: async (f) => {
        const r = await api('/api/approvals', { caseIds: ids, to, note: f.get('note') });
        toast(`${r.changed} case(s) are now ${r.label}.`);
        TL.automated = null;   // the Runs page and the suite Run buttons read the new states
        await load();
      },
    });
  }

  let timer;
  $('#apQ').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { st.q = e.target.value.trim(); load(); }, 250); });
  $('#apModule').addEventListener('change', (e) => { st.module = e.target.value; load(); });
  $('#apAll').addEventListener('change', (e) => { $$('.apSel').forEach((c) => (c.checked = e.target.checked)); drawActions(); });
  await load();
};
