// ------------------------------------------------------------------
// Runs — a simple screen:
//   1. Start: tick E2E / Smoke / Sanity / Regression → ▶ Run on the server
//      chosen in the top bar (US13 / US3 / Production).
//   2. Running now: several runs can go at once on different servers,
//      each in its own visible Chromium window.
//   3. Earlier runs.
// ------------------------------------------------------------------
const RUN_TYPES = [['e2e', 'E2E'], ['smoke', 'Smoke'], ['sanity', 'Sanity'], ['regression', 'Regression']];
let runsTimer = null;

TL.views.runs = async (root) => {
  clearInterval(runsTimer);
  const cases = await automatedCases();
  const count = (p) => cases.filter((c) => c.phase === p && (TL.env !== 'PRODUCTION' || c.prodSafe)).length;
  const chosen = new Set(JSON.parse(localStorage.getItem('tl.runTypes') || '["smoke"]'));
  const allowed = cases.filter((c) => TL.env !== 'PRODUCTION' || c.prodSafe);
  const sel = { modules: new Set(), unticked: new Set(), q: '' };   // what is chosen below the types

  root.innerHTML = `
    <div class="page-head"><div><h1>Runs</h1><p>Pick the server in the top bar, then choose testing types, modules and test cases, and press Run. You can start another run on a different server while one is going.</p></div></div>
    <section class="panel stack">
      <div class="row"><h2>Start a run on ${TL.env === 'PRODUCTION' ? '🔒 ' : ''}${esc(envName())}</h2><span class="muted">· build ${esc(currentBuild()?.build_number || 'detected during the run')}</span></div>
      <div><h3>1 · Testing types</h3><div class="row" id="types">${RUN_TYPES.map(([k, l]) => `<label class="choice ${chosen.has(k) && count(k) ? 'on Pass' : ''}" style="${count(k) ? '' : 'opacity:.45;cursor:not-allowed'}">
          <input type="checkbox" value="${k}" ${chosen.has(k) && count(k) ? 'checked' : ''} ${count(k) ? '' : 'disabled'} style="width:auto;margin-right:6px">${l} <small class="muted">${count(k)}</small></label>`).join('')}</div></div>
      <div><h3>2 · Modules</h3><div class="row" id="modChips"></div></div>
      <div><div class="row"><h3 style="margin:0">3 · Test cases</h3><span class="spacer"></span><input type="search" id="caseQ" placeholder="Search ID or name…" style="width:220px;padding:6px 10px"><label class="row" style="display:flex;gap:6px"><input type="checkbox" id="allCases" style="width:auto"> Select all</label></div>
        <div class="table-wrap" style="max-height:330px;margin-top:8px"><table class="t"><tbody id="caseRows"></tbody></table></div></div>
      <div class="grid-2" id="runAs"></div>
      <div class="row"><button class="btn btn-primary" id="runGo" style="min-width:220px">▶ Run</button><small class="muted" id="runHint"></small></div>
    </section>
    <section class="panel"><h2 style="margin-bottom:10px">Running now and recent</h2><div id="runCards" class="history"><p class="muted">Nothing started yet in this session.</p></div></section>
    <details class="panel"><summary><b>Earlier runs</b></summary><div id="runHistory" class="history" style="margin-top:10px;max-height:360px;overflow:auto"></div></details>`;

  const picked = () => $$('#types input:checked').map((i) => i.value);
  const ofTypes = () => allowed.filter((c) => picked().includes(c.phase));
  const visible = () => ofTypes().filter((c) => sel.modules.has(c.module) && (!sel.q || `${c.id} ${c.name}`.toLowerCase().includes(sel.q)));
  const chosenCases = () => visible().filter((c) => !sel.unticked.has(c.id));
  const typeName = (p) => RUN_TYPES.find((x) => x[0] === p)?.[1] || p;

  const drawModules = () => {
    const mods = [...new Set(ofTypes().map((c) => c.module))].sort();
    if (!mods.some((m) => sel.modules.has(m))) mods.forEach((m) => sel.modules.add(m));   // default: all modules
    $('#modChips').innerHTML = mods.map((m) => `<button type="button" class="btn btn-sm ${sel.modules.has(m) ? 'btn-primary' : ''}" data-m="${esc(m)}">${esc(m.charAt(0).toUpperCase() + m.slice(1))} · ${ofTypes().filter((c) => c.module === m).length}</button>`).join('')
      || '<span class="muted">Tick a testing type with automated cases.</span>';
    $$('#modChips button').forEach((b) => b.addEventListener('click', () => { const m = b.dataset.m; sel.modules.has(m) ? sel.modules.delete(m) : sel.modules.add(m); drawModules(); drawCases(); }));
  };

  const drawCases = () => {
    const list = visible();
    $('#caseRows').innerHTML = list.map((c) => `<tr><td style="width:28px"><input type="checkbox" data-id="${c.id}" ${sel.unticked.has(c.id) ? '' : 'checked'} style="width:auto"></td>
        <td class="cid">${c.id}</td><td>${esc(c.name)}</td><td><span class="tag">${esc(typeName(c.phase))}</span><span class="tag">${esc(c.module)}</span>${c.tags.includes('negative') ? '<span class="tag warn">Negative</span>' : ''}</td></tr>`).join('')
      || '<tr><td class="empty">No cases for this choice.</td></tr>';
    $$('#caseRows input').forEach((b) => b.addEventListener('change', () => { b.checked ? sel.unticked.delete(b.dataset.id) : sel.unticked.add(b.dataset.id); updateHint(); }));
    $('#allCases').checked = list.length > 0 && list.every((c) => !sel.unticked.has(c.id));
    updateHint();
  };

  const updateHint = () => {
    const n = chosenCases().length;
    $('#runGo').disabled = !n;
    $('#runGo').textContent = n ? `▶ Run ${n} case(s)` : '▶ Run';
    const mods = [...new Set(chosenCases().map((c) => c.module))];
    $('#runHint').textContent = n ? `${picked().map(typeName).join(' + ')} · ${mods.join(', ')} · a Chromium window will open` : 'Tick at least one testing type, module and case';
    localStorage.setItem('tl.runTypes', JSON.stringify(picked()));
  };

  $$('#types input').forEach((i) => i.addEventListener('change', () => { i.closest('.choice').classList.toggle('on', i.checked); i.closest('.choice').classList.toggle('Pass', i.checked); sel.modules.clear(); drawModules(); drawCases(); }));
  $('#caseQ').addEventListener('input', (e) => { sel.q = e.target.value.trim().toLowerCase(); drawCases(); });
  $('#allCases').addEventListener('change', (e) => { visible().forEach((c) => (e.target.checked ? sel.unticked.delete(c.id) : sel.unticked.add(c.id))); drawCases(); });
  $('#runGo').addEventListener('click', () => {
    const ids = chosenCases().map((c) => c.id);
    const mods = [...new Set(chosenCases().map((c) => c.module))];
    startRun({ caseIds: ids, label: `${picked().map(typeName).join(' + ')} · ${mods.length > 2 ? mods.length + ' modules' : mods.join(', ')}` });
  });
  drawModules(); drawCases();
  // "Run as": pick from your saved HRMNest logins for this server (remembered for every Run button)
  const key = `tl.runAs.${TL.me.id}.${TL.env}`;
  const mine = ((await api('/api/testers')).find((t) => t.id === TL.me.id)?.accounts || []).filter((a) => a.environment === TL.env && a.check_status === 'ok');
  const saved = JSON.parse(localStorage.getItem(key) || '{}');
  const isAdmin = (a) => /\b(Admin|Owner)\b/.test(a.hrm_role);
  const opt = (list, sel) => list.map((a) => `<option value="${a.id}" ${String(a.id) === String(sel) ? 'selected' : ''}>${esc(a.username)} — ${esc(a.hrm_role)}</option>`).join('');
  $('#runAs').innerHTML = mine.length ? `
      <label>Run as — Admin cases<select id="asAdmin">${opt(mine.filter(isAdmin), saved.adminAccountId) || '<option value="">no Admin login saved</option>'}</select></label>
      <label>Run as — Employee cases<select id="asEmployee">${opt(mine.filter((a) => !isAdmin(a)), saved.employeeAccountId) || '<option value="">no Employee login saved</option>'}</select></label>`
    : `<p class="muted">No saved HRMNest login for ${esc(envName())}. <a href="#/logins">Add one once</a> — after that you just pick it here.</p>`;
  const remember = () => localStorage.setItem(key, JSON.stringify({ adminAccountId: Number($('#asAdmin')?.value) || undefined, employeeAccountId: Number($('#asEmployee')?.value) || undefined }));
  $('#asAdmin')?.addEventListener('change', remember); $('#asEmployee')?.addEventListener('change', remember);
  if (mine.length) remember();

  const drawCards = async () => {
    if (!$('#runCards')) return clearInterval(runsTimer);   // left the screen
    const list = await api('/api/runs').catch(() => []);
    if (!list.length) return;
    $('#runCards').innerHTML = list.map((r) => {
      const p = r.progress; const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      const running = r.status === 'running';
      const t = r.summary?.totals;
      return `<div class="h">
        <div class="row"><b>${r.env === 'production' ? '🔒 ' : ''}${esc(r.envName)}</b><span class="tag brand">${esc(r.label)}</span>
          ${running ? '<span class="tag"><span class="pulse"></span>running</span>' : `<span class="tag ${r.status === 'passed' ? 'brand' : 'warn'}">${esc(r.status)}</span>`}
          <span class="spacer"></span><small class="muted">${esc(r.startedBy || '')} · ${fmtDate(r.started)}</small>
          ${running ? `<button class="btn btn-sm" data-stop="${esc(r.runId)}">Stop</button>` : ''}</div>
        <div class="meter" style="margin:6px 0"><div style="width:${running ? pct : 100}%"></div></div>
        <small>${p.done} of ${p.total} done · ✓ ${p.passed} · ✕ ${p.failed}${p.current ? ` · now: <span class="cid">${esc(p.current)}</span>` : ''}</small>
        ${t ? `<small>Build <b class="mono">${esc(r.summary.build)}</b> — ${t.passed} passed, ${t.failed} failed, ${t.skipped} skipped · ${r.stored ?? 0} result(s) saved · <a href="/reports/${esc(r.runId)}/html/index.html" target="_blank">Full report ↗</a></small>` : ''}
        ${t && t.failed ? `<div class="history" style="margin-top:4px">${r.summary.tests.filter((x) => x.status === 'Failed').map((x) => `<small>✕ <span class="cid">${esc(x.id)}</span> ${esc(x.name)} — <span class="muted">${esc(x.failureType || '')}</span> ${x.screenshot ? `<a href="/reports/${esc(r.runId)}/${esc(x.screenshot)}" target="_blank">screenshot</a>` : ''}</small>`).join('')}</div>` : ''}
      </div>`;
    }).join('');
    $$('[data-stop]').forEach((b) => b.addEventListener('click', () => api('/api/stop', { runId: b.dataset.stop }).then(drawCards)));
  };
  await drawCards();
  runsTimer = setInterval(drawCards, 2000);

  const reports = await api('/api/reports');
  $('#runHistory').innerHTML = reports.slice(0, 40).map((r) => { const s = r.summary; return `<div class="h"><div class="row"><b>${esc(s?.environment || '?')}</b><span class="mono">${esc(s?.build || '')}</span><span class="tag">${esc(s?.phase || '')}</span><span class="spacer"></span>
    ${s ? `<span class="tag ${s.totals.failed ? 'warn' : 'brand'}">${s.totals.passed}✓ ${s.totals.failed}✕ ${s.totals.skipped}–</span>` : ''}</div>
    <small class="muted">${s ? fmtDate(s.started) : esc(r.id)} ${r.hasHtml ? `· <a href="/reports/${r.id}/html/index.html" target="_blank">report</a>` : ''}</small></div>`; }).join('') || '<p class="muted">No runs yet.</p>';
};
