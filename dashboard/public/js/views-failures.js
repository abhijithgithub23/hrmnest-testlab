// ------------------------------------------------------------------
// Failed cases — every failure is shown to the tester first. Nothing becomes a bug
// until the tester chooses:
//   🐞 Create bug        → bug in Bug Retesting + case in the Regression suite (no duplicates)
//   ↻ Try to reproduce   → reruns the case on the same server; "reproduced" / "not reproduced" comes back here.
//                          Reproduced: the line now shows the rerun (actual result, Ran as, +1 time); the earlier
//                          run is kept under "Earlier runs". Not reproduced: a window asks Dismiss or Keep (1-Dec-2026).
//   ✕ Dismiss            → not a product bug (e.g. server down), with an optional note
// ------------------------------------------------------------------
/** The earlier runs of a reproduced failure (newest first): what happened and who the run signed in as. */
function earlierRunsHtml(r) {
  let runs = []; try { runs = JSON.parse(r.earlier_runs || '[]'); } catch { /* none */ }
  if (!runs.length) return '';
  return `<details style="margin-top:4px"><summary><small class="muted">Earlier run${runs.length > 1 ? `s (${runs.length})` : ''}</small></summary>
    ${runs.map((e) => `<div style="margin:4px 0 0 10px"><small class="muted">${esc(fmtDate(e.at))}${e.build ? ` · build ${esc(e.build)}` : ''}${e.run_id ? ` · run ${esc(e.run_id)}` : ''}</small><br>
      <small>${esc(String(e.actual || '').slice(0, 220))}</small>${e.run_logins ? `<div><small class="muted">Ran as:</small>${loginTags(e.run_logins)}</div>` : ''}</div>`).join('')}</details>`;
}
TL.views.failures = async (root, _rest, params) => {
  const view = params.get('view') || 'open';
  const rows = await api(`/api/failures?status=${view === 'open' ? 'open' : 'all'}`);
  const list = view === 'open' ? rows : rows.filter((r) => !['new', 'reproducing'].includes(r.status));
  const tabs = [['open', 'Waiting for you'], ['decided', 'Decided']];
  const state = (r) => r.status === 'reproducing' ? '<span class="status s-Blocked">Reproducing…</span>'
    : r.status === 'bug' ? `<span class="status s-Fail">Bug L${r.bug_id}</span>`
    : r.status === 'dismissed' ? `<span class="status s-NotRun" title="${esc(r.decision_note || '')}">Dismissed</span>`
    : r.repro_result ? `<span class="status ${r.repro_result === 'reproduced' ? 's-Fail' : 's-Pass'}">${esc(r.repro_result)}</span>` : '<span class="status s-Fail">Failed</span>';

  root.innerHTML = `
    <div class="page-head"><div><h1>Failed cases</h1>
      <p>Every failed test case comes here first — as soon as it fails, while the run is still going. Nothing becomes a bug until you choose: <b>Create bug</b> (bug in Bug Retesting; the case stays in its own section, and the bug gets its own regression case),
      <b>Try to reproduce</b> (reruns the case on the same server) or <b>Dismiss</b> (not a product bug).</p></div></div>
    <div class="row" style="margin-bottom:10px">${tabs.map(([k, l]) => `<a class="btn btn-sm ${view === k ? 'btn-primary' : ''}" href="#/failures?view=${k}">${l}${k === 'open' ? ` · ${rows.length && view === 'open' ? rows.length : ''}` : ''}</a>`).join('')}</div>
    ${view === 'open' ? `<div class="row" id="failBar" style="margin-bottom:8px">
      <label class="row" style="display:flex;gap:6px"><input type="checkbox" id="failAll" style="width:auto"> Select all</label><span class="spacer"></span>
      <span class="muted" id="failCount">0 selected</span>
      <button class="btn btn-sm btn-primary" data-act="bug" disabled>🐞 Create bug</button>
      <button class="btn btn-sm" data-act="reproduce" disabled>↻ Try to reproduce</button>
      <button class="btn btn-sm" data-act="dismiss" disabled>✕ Dismiss</button></div>` : ''}
    <div class="panel" style="padding:0"><div class="table-wrap"><table class="t">
      <thead><tr>${view === 'open' ? '<th></th>' : ''}<th>Case</th><th>Scenario</th><th>Server · build</th><th>What happened</th><th>Proof</th><th>Failure type</th><th>Times</th><th>Status</th>${view === 'open' ? '<th></th>' : '<th>Decided</th>'}</tr></thead>
      <tbody>${list.map((r) => `<tr>
        ${view === 'open' ? `<td><input type="checkbox" class="failSel" value="${r.id}" style="width:auto" ${r.status === 'reproducing' ? 'disabled' : ''}></td>` : ''}
        <td><a href="#" class="cid" data-details="${r.id}" title="Full details of this failure and its test case">${esc(r.case_id)}</a></td>
        <td class="wrap">${esc(r.scenario || '')}<br><small class="muted">${esc(r.module || '')}${r.source === 'manual' ? ' · manual' : ''}</small></td>
        <td><b>${esc(String(r.environment || '').toUpperCase())}</b><br><small class="mono">${esc(r.build || '')}</small></td>
        <td class="wrap">${plainFailure(r.actual) ? `<div>${esc(plainFailure(r.actual))}</div><small class="muted">${esc((r.actual || '').slice(0, 140))}</small>` : `<small>${esc((r.actual || '').slice(0, 220))}</small>`}
          <div><button class="btn btn-sm btn-ghost" data-details="${r.id}" style="padding:2px 8px;margin-top:4px">ⓘ Details</button></div>
          ${r.run_logins ? `<div style="margin-top:4px"><small class="muted">Ran as:</small>${loginTags(r.run_logins)}</div>` : ''}
          ${r.repro_result === 'reproduced' ? '<div><small class="muted">↻ Shows the rerun that reproduced it.</small></div>' : ''}${earlierRunsHtml(r)}</td>
        <td style="white-space:nowrap">${(r.evidence || []).map((a) => `<a href="/api/attachments/${a.id}" target="_blank" title="${esc(a.original_name)}">${a.kind === 'video' ? '🎥' : '📷'}</a>`).join(' ')
          || '<span class="evidence-missing" title="A screenshot or recording is required before Create bug">No proof</span>'}
          ${view === 'open' ? `<button class="btn btn-sm btn-ghost" data-proof="${r.id}" title="Add a screenshot or screen recording">📎</button>` : ''}</td>
        <td><small>${esc(r.failure_type || '')}</small></td>
        <td>${r.occurrences}×<br><small class="muted">${esc(fmtDate(r.last_seen_at))}</small></td>
        <td>${state(r)}</td>
        ${view === 'open' ? `<td style="white-space:nowrap">${r.status === 'reproducing' ? '<small class="muted">rerun going</small>' : `
          <button class="btn btn-sm btn-primary" data-one="bug" data-id="${r.id}" title="Create the bug in Bug Retesting">🐞</button>
          <button class="btn btn-sm" data-one="reproduce" data-id="${r.id}" title="Rerun this case on ${esc(String(r.environment).toUpperCase())}">↻</button>
          <button class="btn btn-sm" data-one="dismiss" data-id="${r.id}" title="Not a product bug">✕</button>`}</td>`
          : `<td><small>${esc(r.decided_by || '')}<br>${esc(fmtDate(r.decided_at))}${r.decision_note ? `<br><i>${esc(r.decision_note)}</i>` : ''}</small></td>`}
      </tr>`).join('') || `<tr><td colspan="10" class="empty">${view === 'open' ? 'No failed cases waiting for you. 🎉' : 'Nothing decided yet.'}</td></tr>`}</tbody>
    </table></div></div>
    <input type="file" id="proofFile" multiple accept="${EVIDENCE_ACCEPT}" class="hidden">`;

  // 📎 Add a screenshot / recording to a failure (mandatory before Create bug)
  let proofFor = null;
  $$('[data-proof]').forEach((b) => b.addEventListener('click', () => { proofFor = Number(b.dataset.proof); $('#proofFile').value = ''; $('#proofFile').click(); }));
  $('#proofFile').addEventListener('change', async () => {
    try {
      requireEvidence($('#proofFile'), 'of the failure');
      const r = await api(`/api/failures/${proofFor}/evidence`, { attachments: await readFiles($('#proofFile')) });
      toast(`${r.added} file(s) saved as proof.`);
      await TL.views.failures(root, _rest, params);
    } catch (err) { toast(err.message, true); }
  });

  const selected = () => $$('.failSel:checked').map((b) => Number(b.value));
  const refreshBar = () => {
    const n = selected().length;
    if ($('#failCount')) $('#failCount').textContent = `${n} selected`;
    $$('#failBar button').forEach((b) => (b.disabled = !n));
  };
  $$('.failSel').forEach((b) => b.addEventListener('change', refreshBar));
  $('#failAll')?.addEventListener('change', (e) => { $$('.failSel:not(:disabled)').forEach((b) => (b.checked = e.target.checked)); refreshBar(); });

  async function decide(ids, action) {
    let note = '';
    if (action === 'dismiss') {
      note = await askText({ title: `Dismiss ${ids.length === 1 ? 'this failure' : ids.length + ' failures'}`, label: 'Why is it not a product bug?',
        placeholder: 'e.g. server was down', confirmLabel: 'Dismiss' });
      if (note === null) return;
    }
    // Create bug: the failed case stays in its own section (e.g. Smoke); the bug gets its own REGRESSION case —
    // a similar existing case, or one created from the bug (tester's rule, 1-Dec-2026)
    let regression = {};
    if (action === 'bug' && ids.length === 1) {
      const r = list.find((x) => x.id === ids[0]);
      const similar = await api(`/api/failures/${ids[0]}/similar`).catch(() => []);
      const best = similar[0] && similar[0].score >= 60 ? `case:${similar[0].case_id}` : 'new';
      const opt = (value, html) => `<label class="choice-line"><input type="radio" name="regChoice" value="${esc(value)}" ${value === best ? 'checked' : ''}><span>${html}</span></label>`;
      const answer = confirmDialog({ title: 'Create a bug', confirmLabel: 'Create bug', cancelLabel: 'Cancel', html: `
        <p style="margin:0 0 8px"><span class="cid">${esc(r?.case_id || '')}</span> stays in its own section and is linked to the bug. Choose the bug's <b>regression case</b> — the case that runs in Regression to guard the fix:</p>
        <div class="data-choice">
          ${similar.map((c) => opt(`case:${c.case_id}`, `<b class="cid">${esc(c.case_id)}</b> ${esc(c.scenario)} <small class="muted">${esc(c.module || '')} · ${c.score}% similar${c.state !== 'active' ? ` · ${esc(CASE_STATE_LABELS[c.state] || c.state)}` : ''}</small>`)).join('')}
          ${opt('new', '<b>Create a new test case from the bug</b> <small class="muted">— testing type Regression; it waits in Approvals, then runs in Regression</small>')}
          ${opt('later', '<b>Decide later</b> <small class="muted">— choose it when you retest the bug</small>')}
        </div>` });
      if (!await answer) return;
      regression = { [ids[0]]: document.querySelector('#confirmForm input[name=regChoice]:checked')?.value || 'later' };
    } else if (action === 'bug' && !await askConfirm({ title: `Create ${ids.length} bugs`,
      message: `Create ${ids.length} bugs in Bug Retesting? Each failed case stays in its own section and is linked to its bug. Choose each bug's regression case when you retest it (or create the bugs one at a time to choose now).`,
      confirmLabel: 'Create bugs' })) return;
    // Try to reproduce: the tester sees which logins (and organisations) the failed run used, and may rerun
    // with other data — other saved logins, or test data changed in .env (read again at every run)
    let logins = null;
    if (action === 'reproduce') {
      const chosen = list.filter((r) => ids.includes(r.id));
      const envs = [...new Set(chosen.map((r) => String(r.environment || '').toUpperCase()))];
      const usedLogins = (() => { try { return JSON.parse(chosen.find((r) => r.run_logins)?.run_logins || '[]'); } catch { return []; } })();
      const dataHint = chosen.some((r) => /test-data|data issue/i.test(r.failure_type || ''));
      if (envs.length === 1) {
        logins = await chooseLogins({ env: envs[0], title: `Rerun ${ids.length} failed case(s) on ${envName(envs[0])}`, usedLogins, usedLabel: 'Same data as the failed run', usedEnv: envs[0],
          message: `${dataHint ? 'The failure type points to the test data. ' : ''}A Chromium window opens on ${envName(envs[0])}. Rerun with the same logins, or pick others.`, confirmLabel: 'Rerun now' });
        if (logins === null) return;
      } else if (!await askConfirm({ title: 'Rerun failed cases',
        message: `Rerun ${ids.length} failed case(s) on ${envs.join(' and ')}? Each server uses your saved "Run as" logins. To pick other logins, rerun one server at a time.`, confirmLabel: 'Rerun now' })) return;
      // the tester's yes for the cases that need it (3-Dec-2026: asked here, never skipped without asking)
      const caseIds = new Set(chosen.map((r) => String(r.case_id).toUpperCase()));
      const yes = await askRunYes((await automatedCases().catch(() => [])).filter((c) => caseIds.has(String(c.id).toUpperCase())));
      if (yes === null) return;
      logins = { ...(logins || JSON.parse(localStorage.getItem(`tl.runAs.${TL.me.id}.${TL.env}`) || '{}')), yes };
    }
    try {
      const body = { ids, action, note, regression };
      if (action === 'reproduce') Object.assign(body, logins || JSON.parse(localStorage.getItem(`tl.runAs.${TL.me.id}.${TL.env}`) || '{}'));
      const { results } = await api('/api/failures/decide', body);
      const by = (a) => results.filter((r) => r.action === a).length;
      const msg = action === 'bug' ? `${by('created')} bug(s) created, ${by('updated') + by('reopened') + by('already')} existing bug(s) used — see Bug Retesting.${results.filter((r) => r.regressionCase).map((r) => ` Regression case: ${r.regression}.`).join('')}${by('needs-evidence') ? ` ${by('needs-evidence')} not created: no screenshot or recording yet — add one with 📎 (${results.filter((r) => r.action === 'needs-evidence').map((r) => r.caseId).join(', ')}).` : ''}`
        : action === 'reproduce' ? `${by('reproducing')} case(s) rerunning${by('manual') ? `; ${by('manual')} not automated — retest by hand` : ''}${by('error') ? `; ${by('error')} could not start: ${results.find((r) => r.action === 'error').why}` : ''}. The result appears here when the run finishes.`
        : `${results.length} dismissed.`;
      toast(msg, by('error') > 0 || by('needs-evidence') > 0);
      await refreshFailureBadge();
      await TL.views.failures(root, _rest, params);
    } catch (err) { toast(err.message, true); }
  }
  $$('[data-details]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); openFailureDetails(Number(b.dataset.details), (act) => decide([Number(b.dataset.details)], act)); }));
  $$('#failBar button').forEach((b) => b.addEventListener('click', () => decide(selected(), b.dataset.act)));
  $$('[data-one]').forEach((b) => b.addEventListener('click', () => decide([Number(b.dataset.id)], b.dataset.one)));

  // While a reproduce rerun is going, refresh by itself
  if (list.some((r) => r.status === 'reproducing')) setTimeout(() => { if (location.hash.startsWith('#/failures')) TL.views.failures(root, _rest, params); }, 15000);

  // Not reproduced (the rerun passed): ask at once — Dismiss or Keep — so invalid failures do not pile up
  // (tester's rule, 1-Dec-2026). Kept lines stay here and are not asked about again.
  const notRepro = view === 'open' ? list.filter((r) => r.status === 'new' && r.repro_result === 'not reproduced') : [];
  if (notRepro.length && !TL.askingNotRepro) {
    TL.askingNotRepro = true;
    try {
      const ok = await confirmDialog({ title: `${notRepro.length === 1 ? 'Not reproduced' : `${notRepro.length} failures not reproduced`}`,
        confirmLabel: 'Dismiss ticked', cancelLabel: 'Keep all', html: `
        <p style="margin:0 0 8px">The rerun <b>passed</b>, so ${notRepro.length === 1 ? 'this failure was' : 'these failures were'} not reproduced. Dismiss ${notRepro.length === 1 ? 'it' : 'them'} (not a product bug), or keep ${notRepro.length === 1 ? 'it' : 'them'} here — e.g. when it fails only sometimes. Untick a line to keep it.</p>
        <div class="data-choice">${notRepro.map((r) => `<label class="choice-line"><input type="checkbox" name="nrDismiss" value="${r.id}" checked><span><b class="cid">${esc(r.case_id)}</b> ${esc(r.scenario || '')}
          <small class="muted">${esc(String(r.environment || '').toUpperCase())} · failed ${r.occurrences}× · ${esc((r.actual || '').slice(0, 90))}</small></span></label>`).join('')}</div>
        <label>Note for the dismissed lines<input name="nrNote" value="Not reproduced: the rerun passed."></label>` });
      const ticked = ok ? $$('#confirmForm input[name=nrDismiss]:checked').map((b) => Number(b.value)) : [];
      const note = ok ? ($('#confirmForm input[name=nrNote]')?.value.trim() || 'Not reproduced: the rerun passed.') : '';
      const kept = notRepro.map((r) => r.id).filter((id) => !ticked.includes(id));
      if (ticked.length) await api('/api/failures/decide', { ids: ticked, action: 'dismiss', note });
      if (kept.length) await api('/api/failures/decide', { ids: kept, action: 'keep' });
      toast(`${ticked.length ? `${ticked.length} dismissed` : ''}${ticked.length && kept.length ? ', ' : ''}${kept.length ? `${kept.length} kept in Failed cases` : ''}.`);
      await refreshFailureBadge();
    } catch (err) { toast(err.message, true); }
    TL.askingNotRepro = false;
    if (location.hash.startsWith('#/failures')) await TL.views.failures(root, _rest, params);
  }
};

/**
 * One failure in full (tester, 2-Dec-2026: "I need full details about the test case … the current description is not
 * enough or user friendly"): what went wrong in plain words, what the failure type means and what to do, where the run
 * stopped, expected vs actual, the screenshot / recording, the run, and the whole test case.
 */
async function openFailureDetails(id, decide) {
  let r;
  try { r = await api(`/api/failures/${id}/full`); } catch (err) { return toast(err.message, true); }
  const help = failureHelp(r.failure_type);
  const plain = plainFailure(r.actual);
  const open = ['new', 'reproducing'].includes(r.status);
  const f = (label, value) => `<div class="field"><span>${label}</span><span>${value || '<span class="muted">—</span>'}</span></div>`;
  openDrawer(`
    <div class="d-head"><div><div class="cid">${esc(r.case_id)} · failed ${r.occurrences}×</div><h2>${esc(r.scenario || r.case_id)}</h2>
      <div class="row" style="margin-top:6px"><span class="status s-Fail">Failed</span><span class="tag">${esc(String(r.failure_type || '').split(':')[0])}</span>
        <small class="muted">${esc(String(r.environment || '').toUpperCase())} ${esc(r.build || '')} · ${esc(fmtDate(r.last_seen_at))}</small></div></div><span class="spacer"></span>
      ${open && r.status !== 'reproducing' ? `<button class="btn btn-sm btn-primary" data-act="bug">🐞 Create bug</button><button class="btn btn-sm" data-act="reproduce">↻ Reproduce</button><button class="btn btn-sm" data-act="dismiss">✕ Dismiss</button>` : ''}
      <button class="btn btn-ghost btn-sm" data-close-drawer>✕</button></div>
    <div class="d-body">
      <section class="plain-box"><div><b>What went wrong</b>${esc(plain || r.actual || 'No message was recorded.')}</div>
        <div><b>What this kind of failure means</b>${esc(help.what)}</div>
        <div><b>What to do next</b>${esc(help.next)}</div>
        ${r.bug ? `<div><b>Bug</b>This failure became bug <a href="#" id="openItsBug">${esc(r.bug.ado_id ? `#${r.bug.ado_id}` : `L${r.bug.id}`)}</a> — ${esc(r.bug.title)}</div>` : ''}
        ${r.status === 'dismissed' ? `<div><b>Dismissed</b>${esc(r.decided_by || '')} · ${esc(fmtDate(r.decided_at))}${r.decision_note ? ` — ${esc(r.decision_note)}` : ''}</div>` : ''}</section>
      <section><h3>Expected and actual (this run)</h3><div class="exp-act">
        <div><h4>Expected</h4><div class="pre">${esc(r.expected || r.case?.expected || '—')}</div></div>
        <div class="act"><h4>Actual</h4><div class="pre">${esc(r.actual || '—')}</div></div></div></section>
      <section><h3>What the run did</h3>${runStepsHtml(r.steps)}</section>
      <section><h3>Screenshot and recording (${(r.evidence || []).length})</h3>${evidenceHtml(r.evidence) || '<p class="evidence-missing">No screenshot or recording yet — add one with 📎 on the list before Create bug.</p>'}</section>
      <section class="stack"><h3 style="margin:0">The run</h3>
        ${f('Server · build', `${esc(String(r.environment || '').toUpperCase())} · ${esc(r.build || '—')}`)}
        ${f('Browser', esc(r.browser || ''))}
        ${f('Run', `<span class="mono">${esc(r.run_id || '—')}</span>`)}
        ${f('Ran as', r.run_logins ? loginTags(r.run_logins) : '')}
        ${f('First and last seen', `${esc(fmtDate(r.created_at))} → ${esc(fmtDate(r.last_seen_at))} (${r.occurrences}×)`)}
        ${r.repro_result ? f('Rerun', esc(r.repro_result)) : ''}${earlierRunsHtml(r)}</section>
      <section><h3>The test case ${esc(r.case_id)}</h3>${caseDetailsHtml(r.case)}</section>
      <details><summary class="muted">Technical message (for the script author)</summary><div class="pre mono" style="margin-top:6px;font-size:12px">${esc(r.actual || '')}\n\nFailure type: ${esc(r.failure_type || '')}</div></details>
    </div>`);
  $$('#drawer [data-act]').forEach((b) => b.addEventListener('click', () => { closeDrawer(); decide(b.dataset.act); }));
  $('#openItsBug')?.addEventListener('click', (e) => { e.preventDefault(); TL.openBug(r.bug.id); });
}

/**
 * Skipped cases ask the tester for help (tester, 3-Dec-2026: "if skipped, seek the help from the tester"). When a run
 * the tester started has ended, its not-run cases are shown once, grouped by why they did not run, with what the
 * tester can do — and "Rerun the skipped cases" (which asks for the yes where a case needs it).
 */
const SKIP_GROUPS = [
  { key: 'yes', re: /tester'?s yes|needs your yes/i, title: 'Need your yes', help: 'They change something for the whole organisation or create data that stays. Rerun them and answer Yes.' },
  { key: 'data', re: /login|run as|test data|test-data|no value for|organisation|not saved|additional login/i, title: 'Missing a login or test data', help: 'Pick the logins under <a href="#/runs">Runs › Run as</a> (and Additional logins), or add them under <a href="#/logins">My HRMNest logins</a>; then rerun.' },
  { key: 'server', re: /\b(US3|US13|Production) only\b|not on (US3|US13)|only on (US3|US13)/i, title: 'Not for this server', help: 'Nothing to do here: they run on the other server.' },
  { key: 'chain', re: /earlier test|chain|run was stopped|stopped before/i, title: 'Did not run because an earlier case failed or the run was stopped', help: 'Look at the failed case first (Failed cases); then rerun them.' },
];
async function checkSkippedRuns() {
  if (!TL.me?.id) return;
  let runs = []; try { runs = await api('/api/runs'); } catch { return; }
  const key = (id) => `tl.skipAsked.${TL.me.id}.${id}`;
  const mine = runs.filter((r) => r.userId === TL.me.id && r.status !== 'running' && r.finished && Date.now() - Date.parse(r.finished) < 2 * 3600_000);
  for (const r of mine) {
    try { if (localStorage.getItem(key(r.runId))) continue; localStorage.setItem(key(r.runId), '1'); } catch { continue; }
    let rows = []; try { rows = await api(`/api/report-run-cases?run=${encodeURIComponent(r.runId)}&status=Not%20Run`); } catch { continue; }
    if (!rows.length || $('#confirmBox')?.open || $('#modal')?.open) continue;
    const groups = SKIP_GROUPS.map((g) => ({ ...g, rows: [] })); const other = { key: 'other', title: 'Other reasons', help: 'The reason is shown with each case.', rows: [] };
    for (const c of rows) (groups.find((g) => g.re.test(c.actual_result || '')) || other).rows.push(c);
    const shown = [...groups, other].filter((g) => g.rows.length);
    const rerunIds = shown.filter((g) => g.key !== 'server').flatMap((g) => g.rows.map((c) => c.case_id));
    const sameServer = String(r.env || '').toUpperCase() === String(TL.env || '').toUpperCase();
    const ok = await confirmDialog({ title: `${rows.length} case(s) did not run — ${r.label || r.runId}`,
      confirmLabel: rerunIds.length && sameServer ? `Rerun the ${rerunIds.length} skipped case(s)` : 'OK', cancelLabel: 'Not now',
      html: `<p style="margin:0 0 8px">Your run on ${esc(String(r.envName || r.env || '').toUpperCase())} has ended. These cases were <b>not run</b>; here is why, and what you can do.</p>
        ${shown.map((g) => `<div style="margin:8px 0"><b>${esc(g.title)} (${g.rows.length})</b><br><small class="muted">${g.help}</small>
          <ul style="margin:4px 0 0 18px;padding:0">${g.rows.slice(0, 8).map((c) => `<li><span class="cid">${esc(c.case_id)}</span> ${esc(c.scenario || '')}${c.actual_result && g.key === 'other' ? ` — <small>${esc(c.actual_result)}</small>` : ''}</li>`).join('')}${g.rows.length > 8 ? `<li class="muted">… and ${g.rows.length - 8} more</li>` : ''}</ul></div>`).join('')}
        ${!sameServer ? `<p class="muted">To rerun them, switch the top bar to ${esc(String(r.env || '').toUpperCase())} and use Reports › Latest run.</p>` : ''}
        <p class="muted" style="margin:8px 0 0">The full list stays in <a href="#/reports">Reports</a> › Latest run › "not run / skipped".</p>` });
    if (ok && rerunIds.length && sameServer) await startRun({ caseIds: rerunIds, includeUnapproved: true, label: `Rerun ${rerunIds.length} skipped case(s)` });
    break;   // one window at a time; the next run is asked on the next check
  }
}
setInterval(checkSkippedRuns, 15_000);

/** Menu counter + a message when new failures arrive (checked every 20 s). */
let lastFailureCount = null;
async function refreshFailureBadge() {
  try {
    const { open } = await api('/api/failures/count');
    const link = document.querySelector('#nav a[href="#/failures"]');
    if (link) {
      let badge = link.querySelector('.count-badge');
      if (!badge) { badge = document.createElement('span'); badge.className = 'count-badge'; link.appendChild(badge); }
      badge.textContent = open || ''; badge.style.display = open ? '' : 'none';
    }
    const changed = lastFailureCount !== null && open !== lastFailureCount;
    if (lastFailureCount !== null && open > lastFailureCount) {
      toast(`⚠ ${open - lastFailureCount} new failed test case(s) — open "Failed cases" to create a bug, reproduce or dismiss.`, true);
    }
    lastFailureCount = open;
    // Failures arrive while a run is still going (tester's request, 1-Dec-2026): an open Failed cases page shows
    // them at once — unless the tester is busy there (lines ticked, or a window open)
    const busy = $$('.failSel:checked').length || $('#modal')?.open || $('#confirmBox')?.open;
    if (changed && location.hash.startsWith('#/failures') && !busy) route();
  } catch { /* not signed in yet */ }
}
setInterval(refreshFailureBadge, 5000);
