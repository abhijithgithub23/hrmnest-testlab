// ------------------------------------------------------------------
// Bug Retesting: queue (next-build rule), bug details, retest with the
// automatic Regression update, CSV import from ADO, our own findings.
// ------------------------------------------------------------------
const RETEST_CHOICES = [['Verified', 'Pass / Verified'], ['Reopened', 'Fail / Reopened'], ['Blocked', 'Blocked'], ['Unable to Test', 'Unable to Test']];

/**
 * The data the bug(s) were found with, for the retest picker's "Same data" choice (tester, 1-Dec-2026).
 * Several bugs found with different data: the first one's, and the label says so.
 */
function foundWith(bugs) {
  const lists = bugs.map((b) => b.found_logins || '').filter(Boolean);
  if (!lists.length) return {};
  const same = lists.every((l) => l === lists[0]);
  const first = bugs.find((b) => b.found_logins);
  return { usedLogins: lists[0], usedEnv: String(first?.last_failed_env || '').toUpperCase(),
    usedLabel: bugs.length === 1 ? 'Same data as when the bug was found'
      : same ? 'Same data as when these bugs were found' : 'Same data as the first bug was found with (the bugs were found with different data — retest them one by one to use each one\'s own)' };
}

TL.views.retest = async (root, _rest, params) => {
  const st = { view: params.get('view') || 'pending', q: '', module: '', severity: '' };
  const ado = await api('/api/ado/status');
  root.innerHTML = `
    <div class="page-head"><div><h1>Bug Retesting</h1><p>Verified bugs leave the queue in later builds. A bug pushed to ADO follows its ADO state, whoever changes it: New, Active, Ready To Work or QA → Pending retests; UAT, Ready To Resolve, Closed or Verified → Verified. Other bugs come back when they are reopened or their fix changes in ADO. Their test cases stay in every suite.</p></div>
      <span class="spacer"></span>
      ${can('runs.start') ? '<button class="btn btn-primary" id="runPending">▶ Run</button>' : ''}
      ${can('ado.write') ? '<button class="btn" id="pushAll" title="Push every bug that is not in ADO yet (you see the list first)">⬆ Push all to ADO</button>' : ''}
      ${can('bugs.import') ? '<button class="btn" id="importCsv">Import ADO CSV</button><button class="btn" id="addBug">+ Add bug</button>' : ''}</div>
    ${adoBanner(ado)}
    <div class="panel stack">
      <div class="row"><div class="tabs" id="views">
        ${[['pending', 'Pending retests'], ['new', 'New (never retested)'], ['verified', 'Verified'], ['all', 'All bugs'], ['dismissed', 'Dismissed'], ['findings', 'Our findings (MON / US3 / PRD)']].map(([k, l]) => `<button data-v="${k}" class="${k === st.view ? 'on' : ''}">${l}</button>`).join('')}
      </div></div>
      <div class="filters" id="bugFilters">
        <input type="search" id="bQ" placeholder="Search bug ID or title…">
        <input id="bModule" placeholder="Module / area">
        <select id="bSev"><option value="">All severities</option>${['1 - Critical', '2 - High', '3 - Medium', '4 - Low', 'Critical', 'High', 'Medium', 'Low'].map((s) => `<option>${s}</option>`).join('')}</select>
      </div>
      <div id="bugList"></div>
    </div>`;

  async function load() {
    if (st.view === 'findings') return loadFindings();
    $('#bugFilters').classList.remove('hidden');
    const qs = new URLSearchParams({ view: st.view, ...(st.q ? { q: st.q } : {}), ...(st.module ? { module: st.module } : {}), ...(st.severity ? { severity: st.severity } : {}) });
    const bugs = await api('/api/bugs?' + qs);
    $('#bugList').innerHTML = `
      <div class="row" style="margin-bottom:8px">${bugs.length ? `<button class="btn btn-sm" id="selectAllBtn">☑ Select all ${bugs.length}</button>` : ''}
        ${bugs.length && can('bugs.import') ? (st.view === 'dismissed'
    ? `<button class="btn btn-sm" id="restoreAll" title="Puts every dismissed bug in this list back in Bug Retesting">↩ Restore all ${bugs.length}</button>`
    : `<button class="btn btn-sm" id="dismissAll" title="Removes every bug in this list from Bug Retesting. Nothing is deleted: they stay under Dismissed and can be restored">✕ Dismiss all ${bugs.length}</button>`) : ''}</div>
      <div class="row hidden" id="bulkBar" style="background:var(--brand-soft);border-radius:10px;padding:8px 12px;margin-bottom:8px">
        <b id="bulkCount"></b><span class="spacer"></span>
        ${can('runs.start') ? '<button class="btn btn-sm btn-primary" id="bulkRun">▶ Run selected</button>' : ''}
        ${can('retest.execute') ? '<button class="btn btn-sm" id="bulkRetest">Retest selected…</button>' : ''}
        ${can('ado.write') ? '<button class="btn btn-sm" id="bulkPush">⬆ Push selected to ADO</button>' : ''}
        ${can('bugs.import') ? (st.view === 'dismissed' ? '<button class="btn btn-sm" id="bulkRestore">↩ Restore selected</button>' : '<button class="btn btn-sm" id="bulkDismiss">✕ Dismiss selected</button>') : ''}
        <button class="btn btn-sm btn-ghost" id="bulkClear">Clear</button></div>
      <div class="table-wrap"><table class="t"><thead><tr><th><input type="checkbox" id="bugAll" style="width:auto" aria-label="Select all bugs"></th><th>Bug ID</th><th>Title</th><th>Module</th><th>Severity</th><th>Priority</th><th>Assigned to</th><th>ADO state</th><th>Build</th><th>Retest</th><th>Why</th></tr></thead><tbody>
      ${bugs.map((b) => `<tr class="clickable" data-id="${b.id}"><td><input type="checkbox" class="bugSel" value="${b.id}" style="width:auto" aria-label="Select bug ${esc(b.ado_id || b.id)}"></td><td class="cid">${esc(b.ado_id || 'L' + b.id)}</td><td class="wrap">${b.source === 'auto' ? `<span class="status s-Fail" title="Created automatically from a failed test case">Auto</span> ` : ''}${esc(b.title)}${b.source === 'auto' ? `<br><small class="muted">${esc(b.origin_case_id || '')} · failed ${b.occurrences || 1}× · last ${esc((b.last_failed_env || '').toUpperCase())} ${esc(b.last_failed_build || '')}${b.failure_type ? ' · ' + esc(b.failure_type) : ''}</small>` : ''}</td><td>${esc(b.module)}</td><td>${esc(b.severity)}</td><td>${esc(b.priority)}</td><td>${esc(b.assigned_to)}</td>
        <td>${b.ado_id ? `<span class="tag">${esc(b.ado_state || '—')}</span>${b.ado_sync_note ? `<br><small style="color:var(--fail)" title="${esc(b.ado_sync_note)}">⚠ not followed</small>` : ''}` : '<small class="muted">Not in ADO</small>'}</td><td class="mono">${esc(b.fixed_in_build || b.found_in_build || '')}</td>
        <td>${b.pending ? badge('Pending') : b.verified_in ? badge('Verified') : '—'}</td><td><small class="muted">${esc(b.queue_reason)}</small></td></tr>`).join('') || `<tr><td colspan="11" class="empty">${st.view === 'dismissed' ? 'No dismissed bugs.' : st.view === 'pending' ? 'Nothing waits for a retest. 🎉' : 'No bugs here yet. Import an ADO CSV or add a bug.'}</td></tr>`}
      </tbody></table></div><small class="muted">${bugs.length} bug(s)</small>`;
    $$('#bugList tr.clickable').forEach((tr) => tr.addEventListener('click', (e) => { if (e.target.closest('input')) return; TL.openBug(tr.dataset.id, load); }));

    // ---- several bugs at once ----
    const selected = () => bugs.filter((b) => $$('.bugSel:checked').some((c) => Number(c.value) === b.id));
    const refreshBar = () => {
      const n = selected().length; const all = n === bugs.length && n > 0;
      $('#bulkBar').classList.toggle('hidden', !n); $('#bulkCount').textContent = `${n} bug(s) selected`;
      $('#bugAll').checked = all;
      if ($('#selectAllBtn')) $('#selectAllBtn').textContent = all ? '☐ Unselect all' : `☑ Select all ${bugs.length}`;
    };
    $('#selectAllBtn')?.addEventListener('click', () => { const all = selected().length === bugs.length; $$('.bugSel').forEach((c) => (c.checked = !all)); refreshBar(); });
    $$('.bugSel').forEach((c) => c.addEventListener('change', refreshBar));
    $('#bugAll').addEventListener('change', (e) => { $$('.bugSel').forEach((c) => (c.checked = e.target.checked)); refreshBar(); });
    $('#bulkClear').addEventListener('click', () => { $$('.bugSel').forEach((c) => (c.checked = false)); $('#bugAll').checked = false; refreshBar(); });
    $('#bulkRun')?.addEventListener('click', async () => {
      const chosen = selected();
      const linked = new Set(chosen.flatMap((b) => b.cases));
      const auto = (await automatedCases()).filter((c) => linked.has(c.id)).map((c) => c.id);
      if (!auto.length) return toast(`None of the ${chosen.length} selected bug(s) has an automated test case yet — use "Retest selected" to record results by hand.`, true);
      // retestBugs: when the run is stored, a bug whose linked cases all passed is verified (and moves to UAT in ADO)
      startRun({ caseIds: auto, retestBugs: chosen.filter((b) => b.cases.some((c) => auto.includes(c))).map((b) => b.id),
        label: `Retest ${chosen.length} bug(s): ${chosen.slice(0, 3).map((b) => b.ado_id || b.id).join(', ')}${chosen.length > 3 ? '…' : ''}`,
        chooseLogins: true, chooseTitle: `Retest ${chosen.length} bug(s) on ${envName()}`, ...foundWith(chosen),
        chooseMessage: 'Choose the data for this retest: the same data the bug was found with, your current data, or other logins.' });
    });
    $('#bulkRetest')?.addEventListener('click', () => openBulkRetest(selected(), load, ado));
    $('#bulkPush')?.addEventListener('click', () => openPushToAdo({ ids: selected().map((b) => b.id) }, load));

    // ---- Dismiss / Restore (2-Dec-2026): a dismissed bug leaves Bug Retesting and its runs; nothing is deleted ----
    const dismiss = async (list) => {
      if (!list.length) return;
      const ok = await askConfirm({ title: `Dismiss ${list.length} bug(s)?`, confirmLabel: `Dismiss ${list.length}`, danger: true,
        message: `${list.length === bugs.length ? 'Every bug in this list' : 'The selected bugs'} will leave Bug Retesting and its retest runs. Nothing is deleted: retests, linked cases and ADO bugs stay, and the bugs are listed under "Dismissed", where they can be restored. A bug whose test case fails again comes back by itself.` });
      if (!ok) return;
      try { const r = await api('/api/bugs/dismiss', { ids: list.map((b) => b.id) }); toast(`${r.dismissed} bug(s) dismissed. They are under "Dismissed".`); load(); } catch (err) { toast(err.message, true); }
    };
    const restore = async (list) => {
      if (!list.length) return;
      try { const r = await api('/api/bugs/restore', { ids: list.map((b) => b.id) }); toast(`${r.restored} bug(s) restored to Bug Retesting.`); load(); } catch (err) { toast(err.message, true); }
    };
    $('#dismissAll')?.addEventListener('click', () => dismiss(bugs));
    $('#restoreAll')?.addEventListener('click', () => restore(bugs));
    $('#bulkDismiss')?.addEventListener('click', () => dismiss(selected()));
    $('#bulkRestore')?.addEventListener('click', () => restore(selected()));
  }

  async function loadFindings() {
    $('#bugFilters').classList.add('hidden');
    const rows = await api('/api/findings');
    $('#bugList').innerHTML = `<p class="muted" style="margin-bottom:8px">Our own defect candidates from the monitoring logs. They become ADO bugs only after your approval.</p>
      <div class="table-wrap"><table class="t"><thead><tr><th>ID</th><th>Env</th><th>Build</th><th>Module</th><th>Title</th><th>Classification</th><th>Severity</th><th>Status</th><th>ADO / case</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td class="cid">${esc(r.finding_id)}</td><td>${esc(r.environment)}</td><td class="mono">${esc(r.build)}</td><td>${esc(r.module)}</td><td class="wrap">${esc(r.title)}</td><td>${esc(r.classification)}</td><td>${esc(r.severity)}</td><td><span class="tag">${esc(r.status)}</span></td><td><small>${esc(r.ado_ref)}</small></td></tr>`).join('')}</tbody></table></div>`;
  }

  $$('#views button').forEach((b) => b.addEventListener('click', () => { st.view = b.dataset.v; $$('#views button').forEach((x) => x.classList.toggle('on', x === b)); load(); }));
  let t; const debounce = (fn) => { clearTimeout(t); t = setTimeout(fn, 250); };
  $('#bQ').addEventListener('input', (e) => { st.q = e.target.value.trim(); debounce(load); });
  $('#bModule').addEventListener('input', (e) => { st.module = e.target.value.trim(); debounce(load); });
  $('#bSev').addEventListener('change', (e) => { st.severity = e.target.value; load(); });
  $('#importCsv')?.addEventListener('click', () => openImportCsv(load));
  // ▶ Run: automated cases linked to the bugs waiting for a retest
  if ($('#runPending')) {
    const pending = await api('/api/bugs?view=pending');
    const linked = new Set(pending.flatMap((x) => x.cases));
    const auto = (await automatedCases()).filter((c) => linked.has(c.id)).map((c) => c.id);
    $('#runPending').textContent = auto.length ? `▶ Run retests on ${envName()} (${auto.length} automated)` : 'No automated retest cases yet';
    $('#runPending').disabled = !auto.length;
    $('#runPending').title = auto.length ? 'Runs the automated cases linked to bugs waiting for a retest' : 'Link automated test cases to pending bugs to run them here';
    $('#runPending').addEventListener('click', () => startRun({ caseIds: auto, label: 'Bug retests',
      retestBugs: pending.filter((x) => x.cases.some((c) => auto.includes(c))).map((x) => x.id),
      chooseLogins: true, chooseTitle: `Run bug retests on ${envName()}`, ...foundWith(pending.filter((x) => x.cases.some((c) => auto.includes(c)))),
      chooseMessage: 'Choose the data for these retests: the same data the bugs were found with, your current data, or other logins.' }));
  }
  $('#addBug')?.addEventListener('click', () => openBugForm(load));
  $('#pushAll')?.addEventListener('click', () => openPushToAdo({ all: true }, load));
  $('#syncNow')?.addEventListener('click', async (e) => {
    e.target.disabled = true; e.target.textContent = 'Syncing…';
    try {
      const r = await api('/api/ado/sync', {});
      const moved = r.changed.slice(0, 3).map((c) => `${c.label}: ${c.from || '—'} → ${c.to}`).join(' · ');
      toast(r.checked ? `Synced ${r.checked} bug(s) with ADO: ${r.updated} changed${moved ? ` (${moved}${r.changed.length > 3 ? ' …' : ''})` : ''}${r.notes.length ? `, ${r.notes.length} no longer followed` : ''}.` : 'None of your bugs is in ADO yet.');
    } catch (err) { toast(err.message, true); }
    route();
  });
  await load();
};

/** The ADO line on Bug Retesting: is MY ADO connected, and where do my bugs go? */
function adoBanner(ado) {
  if (ado.connected) {
    const every = ado.syncEverySeconds ? `every ${ado.syncEverySeconds >= 60 ? `${Math.round(ado.syncEverySeconds / 60)} min` : `${ado.syncEverySeconds} s`}` : 'only with Sync now';
    return `<div class="banner">🔗 <div style="flex:1"><b>ADO: connected as ${esc(ado.name || 'you')}.</b> ${ado.areaPath ? `Your new bugs go to <b>${esc(ado.areaPath)}</b>` : '<b>Choose the area path</b> for your bugs before you push'}
      (state ${esc(ado.pushedState)}, tag ${esc(ado.tag)}). <a href="#/ado">Azure DevOps</a>
      <br><small class="muted">Your pushed bugs sync from ADO ${every}. Last sync: ${ado.lastSyncAt ? `${fmtDate(ado.lastSyncAt)} (${esc(ado.lastSyncMessage)})` : 'not yet'}${!ado.lastSyncAt && ado.lastSyncMessage ? ` — ${esc(ado.lastSyncMessage)}` : ''}</small></div>
      ${can('bugs.import') ? '<button class="btn btn-sm" id="syncNow" title="Read the state, assignee and fixed-in build of your pushed bugs from ADO now">↻ Sync now</button>' : ''}</div>`;
  }
  return `<div class="banner warn">⏸ <div><b>ADO: ${ado.refused ? 'your token was refused' : 'not connected'}.</b> ${ado.refused ? `${esc(ado.message)} ` : ''}Connect your own ADO in
    <a href="#/ado">Azure DevOps</a> to push bugs (state ${esc(ado.pushedState)}, tag ${esc(ado.tag)}). Importing an ADO CSV still works.</div></div>`;
}

// ---------- push bugs to ADO ----------
// Tester's decisions, 30-Nov-2026: one bug, the selected bugs, or all at once — after one
// confirmation that lists them. Bugs already in ADO or already verified are not pushed.
async function openPushToAdo(choice, onDone) {
  const status = await api('/api/ado/status');
  if (!status.connected || !status.areaPath) {
    const what = !status.connected ? (status.refused ? 'ADO refused your token. Connect again' : 'Connect your own ADO first') : 'Choose the area path for your bugs first';
    return openModal('Push to ADO', `<div class="banner warn">⏸ <div>${what} in <a href="#/ado" onclick="document.getElementById('modal').close()">Azure DevOps</a>.</div></div>`, {});
  }
  const plan = await api('/api/ado/push', { ...choice, dryRun: true });
  const rows = (list, why) => list.map((b) => `<tr><td class="cid">${esc(b.label)}</td><td class="wrap">${esc(b.title)}</td>${why ? `<td><small class="muted">${esc(b.why)}</small></td>` : ''}</tr>`).join('');
  const submitLabel = `Push ${plan.push.length} bug(s) to ADO`;
  openModal(plan.push.length ? submitLabel : 'Nothing to push', `
    ${plan.push.length ? `<p>Each bug is created in ADO as <b>${esc(status.pushedState)}</b> with the tag <b>${esc(status.tag)}</b>, in <b>${esc(status.areaPath)}</b>, assigned to nobody, under your ADO name${status.name ? ` (${esc(status.name)})` : ''}.
      Steps, expected and actual result go with it, and its screenshots and recordings are attached.</p>
      <div class="table-wrap" style="max-height:260px"><table class="t"><tbody>${rows(plan.push)}</tbody></table></div>`
    : `<p class="muted">${plan.skip.length ? 'None of these bugs needs pushing.' : 'Every bug is in ADO already.'}</p>`}
    ${plan.skip.length ? `<details ${plan.push.length ? '' : 'open'}><summary class="muted">Not pushed (${plan.skip.length})</summary>
      <div class="table-wrap" style="max-height:200px"><table class="t"><tbody>${rows(plan.skip, true)}</tbody></table></div></details>` : ''}`, {
    wide: true, submitLabel,
    onSubmit: plan.push.length ? async () => {
      $('#modalSubmit').textContent = 'Pushing… (screenshots and recordings take a moment)';
      let r;
      try { r = await api('/api/ado/push', { ids: plan.push.map((b) => b.id) }); } catch (err) { $('#modalSubmit').textContent = submitLabel; throw err; }
      $('#modal').close();
      showPushResults(r.results);
      await onDone?.();
      return true;
    } : undefined });
}

/** One line per bug: the ADO bug it became, or why it was not pushed. */
function showPushResults(results) {
  const tried = results.filter((r) => !r.skipped);
  openModal(`Pushed ${tried.filter((r) => r.ok).length} of ${tried.length} bug(s) to ADO`, `<div class="history">${results.map((r) => `
    <div class="h"><div class="row">${r.ok ? '<span class="status s-Pass">In ADO</span>' : r.skipped ? '<span class="status s-NotRun">Not pushed</span>' : '<span class="status s-Fail">Failed</span>'}
      <span class="cid">${esc(r.label)}</span>${r.ok ? `→ <a href="${esc(r.url)}" target="_blank" rel="noopener">ADO #${esc(r.adoId)} ↗</a><span class="tag">${esc(r.state)}</span>` : ''}</div>
      <div><small>${esc(r.title)}</small></div>
      ${r.error ? `<div><small style="color:var(--fail)">${esc(r.error)}</small></div>` : ''}${r.why ? `<div><small class="muted">${esc(r.why)}</small></div>` : ''}
      ${(r.notes || []).map((n) => `<div><small class="muted">• ${esc(n)}</small></div>`).join('')}</div>`).join('')}</div>`, {});
}

// ---------- bug details (also used by the top-bar Bug ID quick search) ----------
TL.openBug = async (id, onChange, { synced = false } = {}) => {
  let b;
  try { b = await api(`/api/bugs/${encodeURIComponent(id)}`); } catch (err) { return toast(`Bug ${id}: ${err.message}`, true); }
  // the team's bug report template (1-Dec-2026): the same order and labels as "Copy bug report" and ADO
  const rep = await api(`/api/bugs/${b.id}/report`).catch(() => null);
  const f = (label, value) => `<div class="field"><span>${label}</span><span class="pre">${esc(value) || '<span class="muted">—</span>'}</span></div>`;
  openDrawer(`
    <div class="d-head" data-bug="${b.id}"><div><div class="cid">Bug ${esc(b.ado_id || 'L' + b.id)}</div><h2>${esc(b.title)}</h2>
      <div class="row" style="margin-top:6px">${b.pending ? badge('Pending') : b.verified_in ? badge('Verified') : ''}<small class="muted">${esc(b.queue_reason)}</small></div></div><span class="spacer"></span>
      ${can('runs.start') ? '<button class="btn btn-sm hidden" id="runLinked">▶ Run</button>' : ''}
      ${can('ado.write') && !b.ado_id && !String(b.last_retest || '').startsWith('Verified') ? '<button class="btn btn-sm" id="pushOne">⬆ Push to ADO</button>' : ''}
      ${can('retest.execute') ? '<button class="btn btn-primary btn-sm" id="doRetest">Retest</button>' : ''}<button class="btn btn-ghost btn-sm" data-close-drawer>✕</button></div>
    <div class="d-body">
      ${rep ? `<section class="bug-report"><div class="row"><h3 style="margin:0">Bug report</h3><span class="spacer"></span>
          ${can('bugs.import') ? '<button class="btn btn-sm" id="editReport" title="Feature, Browser, Remarks">✎ Edit</button>' : ''}
          <button class="btn btn-sm" id="copyReport" title="Copies the report in the team template, ready to paste">📋 Copy bug report</button></div>
        <dl class="report-grid">${rep.fields.map((x) => `<dt>${esc(x.label)}</dt><dd class="${x.block ? 'pre' : ''}${x.label === 'Actual Result' ? ' actual' : ''}">${esc(x.value) || '<span class="muted">-</span>'}</dd>`).join('')}</dl></section>` : ''}
      <section class="stack"><h3 style="margin:0">ADO and data</h3>${f('Assigned to', b.assigned_to)}
        ${b.ado_url ? `<div class="field"><span>In ADO</span><span><a href="${esc(b.ado_url)}" target="_blank" rel="noopener">#${esc(b.ado_id)} ↗</a> · <span class="tag">${esc(b.ado_state || '—')}</span>${b.ado_pushed_at ? ` <small class="muted">pushed ${fmtDate(b.ado_pushed_at)}</small>` : ''}</span></div>`
    : b.ado_id ? f('ADO state', b.ado_state) : f('In ADO', 'Not yet')}
        ${b.ado_sync_note ? `<div class="banner warn">⚠ <div>${esc(b.ado_sync_note)}</div></div>` : ''}
        ${(b.adoHistory || []).length ? `<details><summary class="muted">ADO history (${b.adoHistory.length})</summary><div class="history" style="margin-top:6px">${b.adoHistory.map((h) => `
          <div class="row"><span class="tag">${esc(h.from_state || (h.source === 'push' ? 'pushed' : '—'))}</span>→<span class="tag">${esc(h.to_state)}</span>
            <small class="muted">${esc(h.changed_by || '')}${h.source === 'push' ? ' · from Test Lab' : ''} · ${fmtDate(h.changed_at || h.seen_at)}</small></div>`).join('')}</div></details>` : ''}${b.found_logins ? `<div class="field"><span>Found with</span><span>${loginTags(b.found_logins)}</span></div>` : ''}${f('Fixed in build', b.fixed_in_build)}${f('Last synced', b.last_synced ? fmtDate(b.last_synced) : '')}</section>
      ${b.description ? `<details><summary class="muted">Test Lab notes</summary><div class="pre" style="margin-top:6px">${esc(b.description)}</div></details>` : ''}
      ${rep ? '' : `<section><h3>Steps to reproduce</h3><div class="pre">${esc(b.repro_steps) || '<span class="muted">—</span>'}</div></section>`}
      ${b.source === 'auto' || (b.evidence || []).length ? `<section><h3>Evidence (${(b.evidence || []).length})</h3>${evidenceHtml(b.evidence) || '<p class="evidence-missing">No screenshot or recording saved with this bug.</p>'}</section>` : ''}
      <section><div class="row"><h3 style="margin:0">Related test cases</h3><span class="spacer"></span>${can('bugs.import') ? '<button class="btn btn-sm" id="linkCase">+ Link case</button>' : ''}</div>
        ${b.caseDetails.map((c, i) => `<details ${i === 0 ? 'open' : ''} style="margin-top:8px"><summary><span class="cid">${esc(c.case_id)}</span> ${esc(c.scenario)}
          <small class="muted">${esc(c.module || '')}${c.run_mode === 'manual' ? ' · by hand' : ' · automatic'}</small></summary><div style="margin-top:6px">${caseDetailsHtml(c)}</div></details>`).join('') || '<p class="muted">No linked case yet — press Retest and Test Lab creates one from this bug (or link an existing case).</p>'}</section>
      ${b.failure ? `<section><h3>The failure this bug came from</h3>
        <div class="plain-box"><div><b>What went wrong</b>${esc(plainFailure(b.failure.actual) || b.failure.actual || '—')}</div>
          <div><b>What this kind of failure means</b>${esc(failureHelp(b.failure.failure_type).what)}</div>
          <div><b>Where</b>${esc(b.failure.case_id)} on ${esc(String(b.failure.environment || '').toUpperCase())} ${esc(b.failure.build || '')}${b.failure.browser ? ` · ${esc(b.failure.browser)}` : ''} · failed ${b.failure.occurrences}× (last ${esc(fmtDate(b.failure.last_seen_at))})${b.failure.run_id ? ` · run <span class="mono">${esc(b.failure.run_id)}</span>` : ''}</div>
          ${b.failure.run_logins ? `<div><b>Ran as</b>${loginTags(b.failure.run_logins)}</div>` : ''}</div>
        <div class="exp-act" style="margin-top:10px"><div><h4>Expected</h4><div class="pre">${esc(b.failure.expected || '—')}</div></div><div class="act"><h4>Actual</h4><div class="pre">${esc(b.failure.actual || '—')}</div></div></div>
        <h4 style="margin:10px 0 4px">What the run did</h4>${runStepsHtml(b.failure.steps)}</section>` : ''}
      <section><h3>Retest history (${b.retests.length}) — never overwritten</h3><div class="history">${b.retests.map((r, i) => `
        <div class="h"><div class="row">${badge(r.result === 'Unable to Test' ? 'Unable to Test' : r.result)}<b>${esc(r.environment || '')} ${esc(r.build_number || '')}</b><span class="spacer"></span><small class="muted">${fmtDate(r.created_at)}</small></div>
          <small class="muted">${esc(r.tester || (r.result === 'Verified' && String(r.ado_update || '').includes('verified in ADO') ? 'Verified in ADO' : ''))} · cases ${esc(r.case_id || '—')} · ADO rev ${r.ado_rev_at_retest}</small>
          <div class="pre">${esc(r.actual_result)}</div>${r.remarks ? `<small class="muted pre">${esc(r.remarks)}</small>` : ''}
          ${r.run_logins ? `<div><small class="muted">Retested with:</small>${loginTags(r.run_logins)}</div>` : ''}
          ${evidenceHtml(r.attachments)}
          ${(r.attachments || []).filter((a) => !isEvidenceFile(a.original_name)).map((a) => `<a href="/api/attachments/${a.id}" target="_blank">📎 ${esc(a.original_name)}</a>`).join(' ')}
          ${retestAdoLine(r, i === 0, b)}</div>`).join('') || '<p class="muted">Not retested yet.</p>'}</div></section>
    </div>`);
  $('#doRetest')?.addEventListener('click', () => openRetest(b, async () => { await onChange?.(); TL.openBug(b.id, onChange); }));
  $('#pushOne')?.addEventListener('click', () => openPushToAdo({ ids: [b.id] }, async () => { await onChange?.(); TL.openBug(b.id, onChange); }));
  // 📋 the report in the team template, ready to paste (ADO, Teams, mail)
  $('#copyReport')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(rep.text); toast('Bug report copied — paste it anywhere.'); }
    catch { openModal('Bug report', `<textarea readonly style="min-height:360px;font-family:inherit">${esc(rep.text)}</textarea>`, {}); }
  });
  // ✎ the template fields a tester fills by hand (Feature, Browser, Remarks)
  $('#editReport')?.addEventListener('click', () => {
    const browsers = ['', 'Chromium', 'Chrome', 'Edge', 'Firefox', 'Safari'];
    openModal(`Bug ${b.ado_id || 'L' + b.id} — report details`, `
      <label>Feature<input name="feature" value="${esc(b.feature || '')}" placeholder="e.g. Employee Check-in"></label>
      <label>Browser<select name="browser">${browsers.map((x) => `<option value="${x}" ${x === (b.browser || '') ? 'selected' : ''}>${x || '—'}</option>`).join('')}</select></label>
      <label>Remarks<textarea name="remarks" placeholder="-">${esc(b.remarks || '')}</textarea></label>`, {
      submitLabel: 'Save', onSubmit: async (fd) => {
        await api(`/api/bugs/${b.id}/report`, { feature: fd.get('feature'), browser: fd.get('browser'), remarks: fd.get('remarks') }, 'PUT');
        toast('Saved.'); TL.openBug(b.id, onChange);
      } });
  });
  // "Send to ADO": the latest retest could not be sent (not connected, ADO unreachable, or ADO changed the bug meanwhile)
  $$('#drawer [data-send-ado]').forEach((btn) => btn.addEventListener('click', async () => {
    const rt = (b.retests || []).find((x) => String(x.id) === btn.dataset.sendAdo) || {};
    if (!await askAdoRetest({ bugs: [b], result: rt.result || '', files: (rt.attachments || []).length, targets: b.adoTargets || {}, withLater: false })) return;
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await api(`/api/bugs/${b.id}/retests/${btn.dataset.sendAdo}/ado`, {});
      toast(r.sent ? r.message : `ADO not updated: ${r.message}`, !r.sent);
    } catch (err) { toast(err.message, true); }
    await onChange?.();
    TL.openBug(b.id, onChange, { synced: true });
  }));
  // One of MY pushed bugs: read it from ADO now; when ADO changed it, show the new state (once)
  if (!synced && b.ado_id && b.ado_pushed_by && b.ado_pushed_by === TL.me.id && can('bugs.import')) {
    api('/api/ado/sync', { ids: [b.id] }).then(async (r) => {
      if (!(r.updated || r.notes.length) || $('#drawer .d-head')?.dataset.bug !== String(b.id) || !$('#drawer').classList.contains('open')) return;
      await TL.openBug(b.id, onChange, { synced: true });
      onChange?.();
    }).catch(() => { /* not connected or ADO unreachable: the banner on Bug Retesting says why */ });
  }
  // ▶ Run: the automated cases linked to this bug, on the chosen environment
  if ($('#runLinked')) {
    const auto = (await automatedCases()).filter((c) => b.cases.includes(c.id)).map((c) => c.id);
    if (auto.length) {
      $('#runLinked').classList.remove('hidden'); $('#runLinked').textContent = `▶ Run ${auto.length} linked automated case(s)`;
      $('#runLinked').addEventListener('click', () => startRun({ caseIds: auto, label: `Retest bug ${b.ado_id || b.id}`, retestBugs: [b.id],
        chooseLogins: true, chooseTitle: `Retest bug ${b.ado_id || 'L' + b.id} on ${envName()}`, ...foundWith([b]),
        chooseMessage: 'Choose the data for this retest: the same data the bug was found with, your current data, or other logins.' }));
    }
  }
  $('#linkCase')?.addEventListener('click', () => openModal(`Link a test case to bug ${b.ado_id || b.id}`, `<label>Test Case ID<input name="case_id" required placeholder="e.g. SAN-AT-002" list="caseIds"></label><p class="muted">The case must already exist (no duplicates are created).</p>`, {
    submitLabel: 'Link', onSubmit: async (fd) => { await api(`/api/bugs/${b.id}/cases`, { case_id: fd.get('case_id') }); toast('Linked.'); TL.openBug(b.id, onChange); } }));
};

/** What happened in ADO with one retest (pushed bugs: sent / not sent; other bugs: comment prepared only). */
function retestAdoLine(r, isLatest, bug) {
  const u = String(r.ado_update || '');
  // A pushed bug whose latest retest was saved by an older Test Lab (before retests went to ADO): it can still be sent.
  // A retest recorded before the bug was pushed is not sent (it belongs to the time before ADO knew the bug).
  if (u.startsWith('prepared: ') && bug?.ado_pushed_by && isLatest && can('ado.write') && String(r.created_at) >= String(bug.ado_pushed_at || '')) {
    return `<small style="color:var(--fail)">⚠ Not sent to ADO yet (saved before Test Lab sent retests to ADO).</small> <button class="btn btn-sm" data-send-ado="${r.id}">🔗 Send to ADO</button>`;
  }
  if (u.startsWith('sent: ')) return `<small style="color:var(--pass)">🔗 ADO: ${esc(u.slice(6))}</small>`;
  if (u.startsWith('not sent: ')) {
    const waiting = /waiting for your OK|send it to ADO later/.test(u);   // the tester's choice, not an error
    return `<small style="color:var(--${waiting ? 'ink-3' : 'fail'})">${waiting ? '⏸' : '⚠'} ADO not updated: ${esc(u.slice(10))}</small>${isLatest && can('ado.write') ? ` <button class="btn btn-sm" data-send-ado="${r.id}">🔗 Send to ADO</button>` : ''}`;
  }
  if (u.startsWith('prepared: ')) return `<small class="muted">ADO: prepared comment — not sent: ${esc(u.slice(10))}</small>`;
  return '';
}

/**
 * Every write to ADO is confirmed in a window first (tester's rule, 1-Dec-2026): a retest of a pushed bug,
 * "Send to ADO" later, an automated retest. Resolves 'send', 'later' (save in Test Lab only) or null (back).
 * withLater = false: only Send / Cancel (the retest is already saved).
 */
async function askAdoRetest({ bugs, result, files = 0, targets = {}, withLater = true }) {
  const to = result === 'Verified' ? `moves to <b>${esc(targets.Verified || 'UAT')}</b>` : result === 'Reopened' ? `moves back to <b>${esc(targets.Reopened || 'Ready To Work')}</b>`
    : 'gets a comment only (its state does not change)';
  const one = bugs.length === 1;
  const html = `<p style="margin:0 0 8px">${one ? `ADO <b>#${esc(bugs[0].ado_id)}</b>` : `<b>${bugs.length}</b> ADO bugs (${bugs.map((b) => '#' + esc(b.ado_id)).join(', ')})`} ${to},
    with your <b>${esc(result)}</b> result as a comment${files ? ` and ${files} proof file(s) attached` : ''}. ADO shows it under your ADO name.</p>
    ${withLater ? `<div class="data-choice">
      <label class="choice-line"><input type="radio" name="adoWhen" value="send" checked><span><b>Send to ADO now</b></span></label>
      <label class="choice-line"><input type="radio" name="adoWhen" value="later"><span><b>Save in Test Lab only</b> <small class="muted">— send it later with "Send to ADO" in the bug's retest history</small></span></label></div>` : ''}`;
  const ok = await confirmDialog({ title: one ? `Update ADO #${bugs[0].ado_id}?` : `Update ${bugs.length} ADO bugs?`, html,
    confirmLabel: withLater ? 'Save retest' : 'Send to ADO', cancelLabel: withLater ? 'Back' : 'Cancel' });
  if (!ok) return null;
  return withLater ? ($('#confirmForm input[name=adoWhen]:checked')?.value || 'send') : 'send';
}

/** The ADO outcome of a saved retest, for the "Retest saved" window. */
function retestAdoResult(ado) {
  if (ado.sent) return `<div class="banner">🔗 <div><b>ADO updated.</b> ${esc(ado.message)}${ado.notes.length ? `<br><small>${esc(ado.notes.join(' '))}</small>` : ''}</div></div>`;
  if (ado.later) return `<div class="banner">⏸ <div><b>ADO not changed — as you chose.</b> ${esc(ado.message)}</div></div>`;
  return `<div class="banner warn">⚠ <div><b>ADO not updated.</b> ${esc(ado.message)}<br><small>The retest is saved in Test Lab. Press "Send to ADO" in the bug's retest history when you are ready.</small></div></div>`;
}

// ---------- retest ----------
// Verified → the bug moves to the Verified tab, and its test cases (an existing one,
// or one created here from the bug) are added to the Regression and/or E2E suite.
// A bug pushed from Test Lab: the result also goes to ADO (Verified → UAT, Reopened → Ready To Work,
// others → comment), with the comment and the proof (server/adoRetest.js).
function openRetest(b, onDone) {
  const build = currentBuild();
  // the case the bug was found with stays in its own section; the bug needs its own REGRESSION case
  // (tester's rule, 1-Dec-2026) — when it has none yet, "create one from this bug" is ticked
  const original = String(b.origin_case_id || '').toUpperCase();
  const hasCases = b.cases.some((c) => String(c).toUpperCase() !== original);
  openModal(`Retest bug ${b.ado_id || 'L' + b.id}`, `
    <div class="banner"><div><b>${esc(b.title)}</b><br><small>${esc(b.module)} · ADO state ${esc(b.ado_state || '—')}</small></div></div>
    ${b.adoTargets ? `<div class="banner">🔗 <div><b>ADO #${esc(b.ado_id)}</b> is now <b>${esc(b.ado_state || '—')}</b>. When you save, your result goes to ADO with your actual result and proof:
      <b>Pass / Verified</b> → ${esc(b.adoTargets.Verified)}, <b>Fail / Reopened</b> → ${esc(b.adoTargets.Reopened)}, <b>Blocked</b> or <b>Unable to Test</b> → comment only.</div></div>` : ''}
    <details><summary><b>Original description and reproduction steps</b></summary><div class="pre" style="margin-top:8px">${esc(b.description)}\n\n${esc(b.repro_steps)}${b.expected_result ? `\n\nExpected result:\n${esc(b.expected_result)}` : ''}${b.actual_result ? `\n\nActual result:\n${esc(b.actual_result)}` : ''}</div></details>
    <div class="field"><span>Retesting on</span><b>${build ? esc(buildLabel(build)) : `<span style="color:var(--fail)">${esc(envName())} has no current build yet</span>`}</b></div>
    <div><div class="muted" style="font-size:13px;margin-bottom:6px">Retest result</div><div class="choice-row" id="rtChoices">
      ${RETEST_CHOICES.map(([v, l]) => `<button type="button" class="choice ${v.split(' ')[0]}" data-r="${v}">${l}</button>`).join('')}</div></div>
    <label>Actual result<textarea name="actual_result" required placeholder="What you observed on this build"></textarea></label>

    <section class="panel stack" style="box-shadow:none;background:#fafcfb">
      <b>Regression test case for this bug</b>
      ${b.cases.length ? `<small class="muted">Already linked: ${b.cases.map((c) => `<span class="cid">${esc(c)}</span>${String(c).toUpperCase() === original ? ' <i>(found with — stays in its own section)</i>' : ''}`).join(', ')}</small>` : ''}
      ${hasCases ? '' : `<small class="muted">This bug has no regression case yet. Create one from the bug below (it waits in Approvals, then runs in Regression), or enter an existing case ID.</small>`}
      <label>Other existing test case IDs <small class="muted">(optional, comma-separated)</small><input name="case_ids" placeholder="e.g. SAN-AT-002"></label>
      <label class="row" style="display:flex;gap:8px"><input type="checkbox" id="mkCase" ${hasCases ? '' : 'checked'} style="width:auto"> Create a test case from this bug</label>
      <div id="newCaseBox" class="stack ${hasCases ? 'hidden' : ''}">
        <label>Scenario<input name="nc_scenario" value="${esc('Bug ' + (b.ado_id || b.id) + ' does not happen again: ' + b.title)}"></label>
        <label>Steps<textarea name="nc_steps">${esc(b.repro_steps || '')}</textarea></label>
        <label>Expected result<textarea name="nc_expected">${esc('The problem described in bug ' + (b.ado_id || b.id) + ' no longer happens.')}</textarea></label>
        <div class="grid-2"><label>Module<input name="nc_module" value="${esc(b.module || '')}"></label>
          <label>Priority<select name="nc_priority">${['P0', 'P1', 'P2'].map((p) => `<option ${p === 'P1' ? 'selected' : ''}>${p}</option>`).join('')}</select></label></div>
      </div>
      <div><span class="muted" style="font-size:13px">When <b>Verified</b>, add the test case(s) to:</span>
        <div class="row" style="margin-top:4px"><label class="row" style="display:flex;gap:6px"><input type="checkbox" name="suite" value="Regression" checked style="width:auto"> Regression Suite</label>
        <label class="row" style="display:flex;gap:6px"><input type="checkbox" name="suite" value="E2E" style="width:auto"> E2E</label></div></div>
    </section>

    <label>Remarks<input name="remarks"></label>
    <label>Proof: screenshot or screen recording <small class="muted">(required for Fail / Reopened; optional for Pass / Verified)</small>
      <input type="file" id="rtFiles" multiple accept="${EVIDENCE_ACCEPT},.pdf,.txt,.log,.zip"></label>`, {
    wide: true, submitLabel: 'Save retest',
    onSubmit: async (f) => {
      const result = $('#rtChoices .on')?.dataset.r; if (!result) throw new Error('Choose a retest result.');
      // proof is required when the bug persists; optional when it is verified (tester's rule, 30-Nov-2026)
      if (result === 'Reopened') requireEvidence($('#rtFiles'), `for "${result}"`);
      // a bug pushed to ADO: ask before ADO is changed (send now, or keep it in Test Lab and send later)
      let sendAdo;
      if (b.adoTargets && can('ado.write')) {
        const when = await askAdoRetest({ bugs: [b], result, files: $('#rtFiles').files.length, targets: b.adoTargets });
        if (!when) return true;                    // Back: the retest form stays open, nothing saved
        sendAdo = when === 'send';
      }
      const attachments = await readFiles($('#rtFiles'));
      const newCase = $('#mkCase').checked ? { scenario: f.get('nc_scenario'), steps: f.get('nc_steps'), expected: f.get('nc_expected'), module: f.get('nc_module'), priority: f.get('nc_priority') } : null;
      const r = await api(`/api/bugs/${b.id}/retests`, { environment: TL.env, result, case_ids: f.get('case_ids').split(',').map((s) => s.trim()).filter(Boolean),
        new_case: newCase, suites: f.getAll('suite'), actual_result: f.get('actual_result'), remarks: f.get('remarks'), attachments, sendAdo });
      $('#modal').close();
      openModal('Retest saved', `
        <p>${badge(result)} recorded for bug <b>${esc(b.ado_id || 'L' + b.id)}</b> on ${esc(buildLabel(build))}. ${result === 'Verified' ? 'It is now in the <b>Verified</b> tab.' : 'It stays in the retest queue.'}</p>
        <h3>Test cases and testing types</h3>${r.regression.map((o) => `<div class="row"><span class="cid">${esc(o.caseId)}</span><span>${esc(o.action)}</span></div>`).join('')}
        ${r.ado ? retestAdoResult(r.ado) : `<h3>Comment prepared for ADO (not sent)</h3><textarea readonly style="min-height:90px">${esc(r.adoComment)}</textarea>`}`, {});
      await onDone?.();
      return true;
    } });
  $$('#rtChoices .choice').forEach((x) => x.addEventListener('click', () => { $$('#rtChoices .choice').forEach((y) => y.classList.remove('on')); x.classList.add('on'); }));
  $('#mkCase').addEventListener('change', (e) => $('#newCaseBox').classList.toggle('hidden', !e.target.checked));
}
// ---------- retest several bugs at once ----------
// One form; the same result, actual result and suites are recorded for each selected bug
// (each still gets its own history entry). Bugs without a test case get one created from the bug.
function openBulkRetest(bugs, onDone, ado = {}) {
  const build = currentBuild();
  const inAdo = bugs.filter((b) => b.ado_id && b.ado_pushed_by).length;
  openModal(`Retest ${bugs.length} bug(s)`, `
    <div class="field"><span>Retesting on</span><b>${build ? esc(buildLabel(build)) : `<span style="color:var(--fail)">${esc(envName())} has no current build yet</span>`}</b></div>
    ${inAdo ? `<div class="banner">🔗 <div>${inAdo} of these bugs were pushed to ADO: your result goes there too, with your actual result and proof —
      <b>Pass / Verified</b> → ${esc(ado.verifiedState || 'UAT')}, <b>Fail / Reopened</b> → ${esc(ado.pushedState || 'Ready To Work')}, other results → comment only.</div></div>` : ''}
    <div class="table-wrap" style="max-height:170px"><table class="t"><tbody>${bugs.map((b) => `<tr><td class="cid">${esc(b.ado_id || 'L' + b.id)}</td><td>${esc(b.title)}</td><td><small class="muted">${b.cases.length ? esc(b.cases.join(', ')) : 'no test case yet'}</small></td></tr>`).join('')}</tbody></table></div>
    <div><div class="muted" style="font-size:13px;margin-bottom:6px">Result for all selected bugs</div><div class="choice-row" id="bkChoices">
      ${RETEST_CHOICES.map(([v, l]) => `<button type="button" class="choice ${v.split(' ')[0]}" data-r="${v}">${l}</button>`).join('')}</div></div>
    <label>Actual result<textarea name="actual_result" required placeholder="What you observed (recorded for each bug)"></textarea></label>
    <label class="row" style="display:flex;gap:8px"><input type="checkbox" id="bkMake" checked style="width:auto"> Create a test case from each bug that has none</label>
    <div><span class="muted" style="font-size:13px">When <b>Verified</b>, add the test cases to:</span>
      <div class="row" style="margin-top:4px"><label class="row" style="display:flex;gap:6px"><input type="checkbox" name="suite" value="Regression" checked style="width:auto"> Regression Suite</label>
      <label class="row" style="display:flex;gap:6px"><input type="checkbox" name="suite" value="E2E" style="width:auto"> E2E</label></div></div>
    <label>Remarks<input name="remarks"></label>
    <label>Proof: screenshot or screen recording <small class="muted">(required for Fail / Reopened; optional for Pass / Verified; saved with each bug)</small>
      <input type="file" id="bkFiles" multiple accept="${EVIDENCE_ACCEPT}"></label>
    <p class="muted" style="font-size:12.5px">Tip: if the bugs had different outcomes, retest them one by one instead — each with its own proof.</p>`, {
    wide: true, submitLabel: `Save retest for ${bugs.length} bug(s)`,
    onSubmit: async (f) => {
      const result = $('#bkChoices .on')?.dataset.r; if (!result) throw new Error('Choose a retest result.');
      if (result === 'Reopened') requireEvidence($('#bkFiles'), `for "${result}"`);
      // bugs pushed to ADO: ask before ADO is changed (send now, or keep the results in Test Lab and send later)
      const pushed = bugs.filter((b) => b.ado_id && b.ado_pushed_by);
      let sendAdo;
      if (pushed.length && can('ado.write')) {
        const when = await askAdoRetest({ bugs: pushed, result, files: $('#bkFiles').files.length,
          targets: { Verified: ado.verifiedState || 'UAT', Reopened: ado.pushedState || 'Ready To Work' } });
        if (!when) return true;                    // Back: the form stays open, nothing saved
        sendAdo = when === 'send';
      }
      const attachments = await readFiles($('#bkFiles'));
      const lines = [];
      for (const b of bugs) {
        const newCase = $('#bkMake').checked && !b.cases.length
          ? { scenario: `Bug ${b.ado_id || b.id} does not happen again: ${b.title}`, steps: '', expected: `The problem described in bug ${b.ado_id || b.id} no longer happens.`, module: b.module } : null;
        try {
          const r = await api(`/api/bugs/${b.id}/retests`, { environment: TL.env, result, case_ids: [], new_case: newCase, suites: f.getAll('suite'), actual_result: f.get('actual_result'), remarks: f.get('remarks'), attachments, sendAdo });
          lines.push(`<div class="row">${badge(result)}<span class="cid">${esc(b.ado_id || 'L' + b.id)}</span><small>${esc(r.regression.map((o) => `${o.caseId}: ${o.action}`).join(' · '))}</small></div>
            ${r.ado ? `<div><small style="color:var(--${r.ado.sent ? 'pass' : r.ado.later ? 'ink-3' : 'fail'})">${r.ado.sent ? '🔗 ADO' : r.ado.later ? '⏸ ADO not changed' : '⚠ ADO not updated'}: ${esc(r.ado.message)}</small></div>` : ''}`);
        } catch (err) {
          lines.push(`<div class="row"><span class="status s-Fail">Not saved</span><span class="cid">${esc(b.ado_id || 'L' + b.id)}</span><small>${esc(err.message)}</small></div>`);
        }
      }
      $('#modal').close();
      openModal(`Retest saved for ${bugs.length} bug(s)`, `<div class="history">${lines.join('')}</div>`, {});
      await onDone?.();
      return true;
    } });
  $$('#bkChoices .choice').forEach((x) => x.addEventListener('click', () => { $$('#bkChoices .choice').forEach((y) => y.classList.remove('on')); x.classList.add('on'); }));
}

// ---------- import CSV / add bug ----------
function openImportCsv(onDone) {
  openModal('Import bugs from an ADO CSV export', `
    <p>In ADO, run a Bugs query and use <b>Export to CSV</b>. Recommended columns: <span class="mono">ID, Title, State, Area Path, Severity, Priority, Assigned To, Description, Repro Steps, Found In, Integration Build, Rev, Changed Date</span>.</p>
    <p class="muted">Re-importing updates bugs by their ID — no duplicates. A real change raises the revision, so a verified bug returns to the retest queue when its fix changes.</p>
    <label>CSV file<input type="file" id="csvFile" accept=".csv,text/csv" required></label>`, {
    submitLabel: 'Import', onSubmit: async () => {
      const file = $('#csvFile').files[0]; if (!file) throw new Error('Choose a CSV file.');
      const r = await api('/api/bugs/import-csv', { csv: await file.text() });
      toast(`Imported: ${r.added} new, ${r.updated} updated, ${r.unchanged} unchanged.`); await onDone?.();
    } });
}

// ---------- + Add bug (entered by hand) ----------
// Same standard as a bug from Failed cases (tester, 30-Nov-2026): steps, expected, actual and PROOF are
// required; server and build are the current ones; and every bug gets its regression test case —
// link a similar existing case, or Test Lab creates one (Regression, through Approvals).
function openBugForm(onDone) {
  const build = currentBuild();
  openModal('Add bug', `
    <p class="muted" style="margin:0;font-size:12.5px">In the team's bug report template. Environment, Build, Status, Reported By and Reported Date are filled in by Test Lab.</p>
    <div class="field"><span>Environment · Build</span><b>${build ? esc(buildLabel(build)) : `<span style="color:var(--fail)">${esc(envName())} has no current build yet</span>`}</b></div>
    <div class="grid-2"><label>Module *<input name="module" required placeholder="e.g. Attendance"></label>
      <label>Feature<input name="feature" placeholder="e.g. Employee Check-in"></label></div>
    <label>Bug Summary *<input name="title" required placeholder="e.g. Early check-in is not blocked for fixed shift employees."></label>
    <label>Steps to Reproduce *<textarea name="repro_steps" required style="min-height:100px" placeholder="1. Login as Admin.&#10;2. Enable Block Early Check-in.&#10;3. …"></textarea></label>
    <div class="grid-2"><label>Expected Result *<textarea name="expected_result" required placeholder="The employee should not be allowed to check in before the permitted time."></textarea></label>
      <label>Actual Result *<textarea name="actual_result" required placeholder="The employee can check in before the permitted time."></textarea></label></div>
    <div class="grid-2">
      <label>Severity<select name="severity">${['Critical', 'High', 'Medium', 'Low'].map((s) => `<option ${s === 'Medium' ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <label>Priority<select name="priority">${['P0', 'P1', 'P2', 'P3'].map((p) => `<option ${p === 'P1' ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label>Browser<select name="browser">${['Chrome', 'Edge', 'Firefox', 'Safari', 'Chromium'].map((x) => `<option>${x}</option>`).join('')}</select></label>
      <label>Assigned to<input name="assigned_to"></label></div>
    <label>Attachment: screenshot or screen recording * <small class="muted">(required — saved with the bug)</small><input type="file" id="bugFiles" multiple accept="${EVIDENCE_ACCEPT}"></label>
    <label>Remarks <small class="muted">(optional)</small><textarea name="remarks" placeholder="-"></textarea></label>
    <label>Notes for Test Lab <small class="muted">(optional, not part of the report)</small><textarea name="description"></textarea></label>
    <section class="panel stack" style="box-shadow:none;background:#fafcfb">
      <b>Regression test case for this bug</b>
      <small class="muted">So the fix is checked on every build. Link a case that already covers it, or let Test Lab create one.</small>
      <div id="similarBox"><small class="muted">Type the title and module to see similar test cases…</small></div>
      <label class="row" style="display:flex;gap:8px"><input type="radio" name="case_choice" value="new" checked style="width:auto"> Create a new test case from this bug <small class="muted">(Regression · waits in Approvals)</small></label>
    </section>
    <details><summary class="muted">The bug is also in ADO</summary><div class="grid-2" style="margin-top:8px"><label>ADO ID<input name="ado_id" placeholder="e.g. 11353"></label><label>ADO state<input name="ado_state" placeholder="e.g. Active"></label></div></details>`, {
    wide: true, submitLabel: 'Add bug',
    onSubmit: async (f) => {
      requireEvidence($('#bugFiles'), 'of the bug');
      const choice = f.get('case_choice') || 'new';
      const body = { ...Object.fromEntries([...f].filter(([k]) => k !== 'case_choice')), environment: TL.env, attachments: await readFiles($('#bugFiles')),
        link_case_id: choice === 'new' ? '' : choice };
      const r = await api('/api/bugs', body);
      toast(`Bug L${r.id} added with ${r.proof} proof file(s). Test case ${r.caseId}: ${r.caseAction}.`);
      refreshApprovalBadge();
      await onDone?.();
    } });
  // similar existing cases, as the tester types (link one instead of creating a duplicate)
  let timer;
  const look = () => { clearTimeout(timer); timer = setTimeout(async () => {
    const title = $('#modal [name=title]').value.trim(); const module = $('#modal [name=module]').value.trim();
    if (title.length < 6) return;
    const rows = await api(`/api/similar-cases?${new URLSearchParams({ title, module })}`).catch(() => []);
    $('#similarBox').innerHTML = rows.length
      ? `<small class="muted">Similar test cases — pick one to link instead of creating a new case:</small>${rows.map((r) => `
        <label class="row" style="display:flex;gap:8px;align-items:flex-start;margin-top:4px"><input type="radio" name="case_choice" value="${esc(r.case_id)}" style="width:auto;margin-top:3px">
          <span><span class="cid">${esc(r.case_id)}</span> ${esc(r.scenario)} <small class="muted">· ${esc(r.module || '')} · ${r.score}% match${r.state !== 'active' ? ` · ${esc(CASE_STATE_LABELS[r.state] || r.state)}` : ''}</small></span></label>`).join('')}`
      : '<small class="muted">No similar test case found — a new one will be created.</small>';
  }, 350); };
  $('#modal [name=title]').addEventListener('input', look);
  $('#modal [name=module]').addEventListener('input', look);
}
