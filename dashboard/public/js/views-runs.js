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
  const estimates = await api('/api/estimates').catch(() => ({}));       // seconds per case (median of past runs, or module average)
  const estOf = (list) => list.reduce((a, c) => a + (estimates[c.id] || 0), 0);
  // Module names exactly as HRMNest shows them (the server sends moduleName with each case)
  const NAMES = Object.fromEntries(cases.map((c) => [c.module, c.moduleName || c.module]));
  const nameOf = (m) => NAMES[m] || m;
  const chosen = new Set(JSON.parse(localStorage.getItem('tl.runTypes') || '["smoke"]'));
  const sel = { modules: new Set(), unticked: new Set(), q: '', verify: false };   // what is chosen below the types
  // Approvals: only Active cases run; a verification run (tick below) also takes cases not yet approved (never Retired)
  const allowedHere = (c) => TL.env !== 'PRODUCTION' || c.prodSafe;
  const inScope = (c) => allowedHere(c) && (sel.verify ? c.state !== 'retired' : c.state === 'active');
  const notYetActive = cases.filter((c) => allowedHere(c) && c.state !== 'active' && c.state !== 'retired').length;
  // a case written in Test Lab can be in several testing types (c.phases); a spec case has one (c.phase)
  const isType = (c, p) => (c.phases || [c.phase]).includes(p);
  const count = (p) => cases.filter((c) => isType(c, p) && inScope(c)).length;
  const allowedNow = () => cases.filter(inScope);

  root.innerHTML = `
    <div class="page-head"><div><h1>Runs</h1><p>Pick the server in the top bar, then choose testing types, modules and test cases, and press Run. You can start another run on a different server while one is going.</p></div></div>
    <section class="panel stack">
      <div class="row"><h2>Start a run on ${TL.env === 'PRODUCTION' ? '🔒 ' : ''}${esc(envName())}</h2><span class="muted">· build ${esc(currentBuild()?.build_number || 'detected during the run')}</span></div>
      <div><div class="row"><h3 style="margin:0">1 · Testing types</h3><span class="spacer"></span>
          ${notYetActive ? `<label class="row" style="display:flex;gap:6px" title="Also runs cases that are not Active yet (Approvals), to check them before approval. Their results are recorded like any other."><input type="checkbox" id="verify" style="width:auto"> Include ${notYetActive} case(s) not yet approved <small class="muted">(verification run)</small></label>` : ''}</div>
        <div class="row" id="types" style="margin-top:8px">${RUN_TYPES.map(([k, l]) => `<label class="choice ${chosen.has(k) && count(k) ? 'on Pass' : ''}" style="${count(k) ? '' : 'opacity:.45;cursor:not-allowed'}">
          <input type="checkbox" value="${k}" ${chosen.has(k) && count(k) ? 'checked' : ''} ${count(k) ? '' : 'disabled'} style="width:auto;margin-right:6px">${l} <small class="muted" data-count="${k}">${count(k)}</small></label>`).join('')}</div>
        <div id="needsDetails"></div></div>
      <div><h3>2 · Modules</h3><div class="row" id="modChips"></div></div>
      <div><div class="row"><h3 style="margin:0">3 · Test cases</h3><span class="spacer"></span><input type="search" id="caseQ" placeholder="Search ID or name…" style="width:220px;padding:6px 10px"><label class="row" style="display:flex;gap:6px"><input type="checkbox" id="allCases" style="width:auto"> Select all</label></div>
        <div class="table-wrap" style="max-height:330px;margin-top:8px"><table class="t"><tbody id="caseRows"></tbody></table></div></div>
      <div class="grid-2" id="runAs"></div>
      ${TL.me.isAdmin && TL.env !== 'PRODUCTION' ? `<div class="row" id="spTypes" title="Test Lab Admin only"><b>Browser type</b> <small class="muted">· Admin · several run one after another</small></div>
      <div class="row" title="Test Lab Admin only">
        <label class="row" style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="spVisible" role="switch" style="width:auto">
          <b>Show browser windows</b> <small class="muted" id="spVisibleNote"></small></label></div>
      <div class="grid-2" id="runSpeed" title="Test Lab Admin only">
        <label>Speed <small class="muted">· Admin</small><select id="spSpeed">
          <option value="watch">Watch — short pause between steps</option>
          <option value="fast">Fast — no pauses</option></select></label>
        <label>Browsers at the same time <small class="muted">· Admin</small><select id="spWorkers">
          ${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}">${n}${n === 1 ? ' — one at a time' : ''}</option>`).join('')}</select></label>
      </div>` : ''}
      <div class="row"><button class="btn btn-primary" id="runGo" style="min-width:220px">▶ Run</button><small class="muted" id="runHint"></small></div>
    </section>
    <section class="panel"><h2 style="margin-bottom:10px">Running now and recent</h2><div id="runCards" class="history"><p class="muted">Nothing started yet in this session.</p></div></section>
    <details class="panel"><summary><b>Earlier runs</b></summary><div id="runHistory" class="history" style="margin-top:10px;max-height:360px;overflow:auto"></div></details>`;

  const picked = () => $$('#types input:checked').map((i) => i.value);
  const ofTypes = () => allowedNow().filter((c) => picked().some((p) => isType(c, p)));
  const visible = () => ofTypes().filter((c) => sel.modules.has(c.module) && (!sel.q || `${c.id} ${c.name}`.toLowerCase().includes(sel.q)));
  const chosenCases = () => visible().filter((c) => !sel.unticked.has(c.id));
  const typeName = (p) => RUN_TYPES.find((x) => x[0] === p)?.[1] || p;

  const drawModules = () => {
    const mods = [...new Set(ofTypes().map((c) => c.module))].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    if (!mods.some((m) => sel.modules.has(m))) mods.forEach((m) => sel.modules.add(m));   // default: all modules
    $('#modChips').innerHTML = mods.map((m) => `<button type="button" class="btn btn-sm ${sel.modules.has(m) ? 'btn-primary' : ''}" data-m="${esc(m)}" title="Estimated time for all its cases">${esc(nameOf(m))} · ${ofTypes().filter((c) => c.module === m).length} <small style="opacity:.75">≈ ${fmtDur(estOf(ofTypes().filter((c) => c.module === m)))}</small></button>`).join('')
      || '<span class="muted">Tick a testing type with automated cases.</span>';
    $$('#modChips button').forEach((b) => b.addEventListener('click', () => { const m = b.dataset.m; sel.modules.has(m) ? sel.modules.delete(m) : sel.modules.add(m); drawModules(); drawCases(); }));
  };

  const drawCases = () => {
    const list = visible();
    $('#caseRows').innerHTML = list.map((c) => `<tr><td style="width:28px"><input type="checkbox" data-id="${c.id}" ${sel.unticked.has(c.id) ? '' : 'checked'} style="width:auto"></td>
        <td class="cid">${c.id}</td><td>${esc(c.name)}</td><td><span class="tag">${esc(typeName(c.phase))}</span><span class="tag">${esc(nameOf(c.module))}</span>${c.stepRunner ? '<span class="tag" title="Written in Test Lab; runs from its own steps (step runner)">from its steps</span>' : ''}${c.tags.includes('negative') ? '<span class="tag warn">Negative</span>' : ''}${c.state && c.state !== 'active' ? `<span class="tag warn" title="Not Active yet — runs only in a verification run">${esc(c.stateLabel || c.state)}</span>` : ''}</td></tr>`).join('')
      || '<tr><td class="empty">No cases for this choice.</td></tr>';
    $$('#caseRows input').forEach((b) => b.addEventListener('change', () => { b.checked ? sel.unticked.delete(b.dataset.id) : sel.unticked.add(b.dataset.id); updateHint(); }));
    $('#allCases').checked = list.length > 0 && list.every((c) => !sel.unticked.has(c.id));
    // written cases of these types whose steps cannot run yet: pointed out, so the tester can fix them (never on Production)
    const waiting = TL.env === 'PRODUCTION' ? [] : (TL.needsDetails || []).filter((c) => c.phases.some((p) => picked().includes(p)));
    $('#needsDetails').innerHTML = waiting.length ? `<details class="banner warn" style="margin-top:10px"><summary>✋ <b>${waiting.length} written test case(s)</b> in these testing types cannot run automatically yet — their steps need details. They are not in this run; open one to see what to fix.</summary>
      <div style="max-height:180px;overflow:auto;margin-top:6px">${waiting.slice(0, 200).map((c) => `<div class="row"><a href="javascript:void 0" class="cid" data-open="${esc(c.id)}">${esc(c.id)}</a><span>${esc(c.name)}</span><small class="muted">${c.problems} fix(es)</small></div>`).join('')}</div></details>` : '';
    $$('#needsDetails [data-open]').forEach((a) => a.addEventListener('click', () => openCase(a.dataset.open, () => {})));
    updateHint();
  };

  const updateHint = () => {
    const n = chosenCases().length;
    $('#runGo').disabled = !n;
    const sp = runSpeed();
    const est = speedEstimate(chosenCases(), estimates, sp);
    $('#runGo').textContent = n ? `▶ Run ${n} case(s) · ≈ ${fmtDur(est)}` : '▶ Run';
    const mods = [...new Set(chosenCases().map((c) => nameOf(c.module)))];
    const solo = chosenCases().filter((c) => c.oneAtATime).length;
    const NAMES_B = { chromium: 'Chromium', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' };
    const kinds = sp.browsers.map((b) => NAMES_B[b] || b);
    const how = (sp.speed === 'background' ? 'runs in the background (no window)'
      : `${sp.workers > 1 ? `${sp.workers} ${kinds[0]} windows will open` : `a ${kinds[0]} window will open`}${sp.speed === 'fast' ? ' · fast' : ''}`)
      + (kinds.length > 1 ? ` · in ${kinds.join(', then ')} (one after another)` : '');
    $('#runHint').textContent = n ? `${picked().map(typeName).join(' + ')} · ${mods.join(', ')} · estimated ≈ ${fmtDur(est)} (cases waiting for a yes or test data skip in seconds)`
      + `${sp.workers > 1 && solo ? ` · ${solo} case(s) that would clash run one at a time` : ''} · ${how}` : 'Tick at least one testing type, module and case';
    localStorage.setItem('tl.runTypes', JSON.stringify(picked()));
  };

  if ($('#runSpeed')) {   // Admin: speed + browsers, remembered per Admin
    // "Show browser windows" off = background (no window; pauses make no sense then, so Speed is greyed out)
    const cur = runSpeed();
    $('#spVisible').checked = cur.speed !== 'background';
    $('#spSpeed').value = cur.speed === 'background' ? 'fast' : cur.speed;
    $('#spWorkers').value = String(cur.workers);
    const syncVisible = () => {
      const on = $('#spVisible').checked;
      $('#spSpeed').disabled = !on;
      $('#spVisibleNote').textContent = on ? '— you can watch the tests' : '— runs in the background, no window (fastest)';
    };
    const save = () => {
      syncVisible();
      const speed = $('#spVisible').checked ? $('#spSpeed').value : 'background';
      let browsers = $$('#spTypes input:checked').map((i) => i.value);
      if (!browsers.length) { browsers = ['chromium']; const c = $('#spTypes input[value="chromium"]'); if (c) c.checked = true; }   // at least one
      try { localStorage.setItem(`tl.runSpeed.${TL.me.id}`, JSON.stringify({ speed, workers: Number($('#spWorkers').value), browsers })); } catch { /* storage blocked */ }
      updateHint();
    };
    // Browser type tick boxes (Chromium / Chrome / Edge / Firefox); one not installed is shown greyed out
    const types = await api('/api/browsers').catch(() => [{ key: 'chromium', name: 'Chromium', installed: true }]);
    $('#spTypes').insertAdjacentHTML('beforeend', types.map((b) => `<label class="choice ${b.installed && cur.browsers.includes(b.key) ? 'on Pass' : ''}" style="${b.installed ? '' : 'opacity:.45;cursor:not-allowed'}" title="${b.installed ? (b.key === 'chromium' ? 'Playwright’s own Chromium (default)' : `The ${b.name} installed on this computer`) : `${b.name} is not installed for testing yet`}">
      <input type="checkbox" value="${b.key}" style="width:auto;margin-right:6px" ${b.installed && cur.browsers.includes(b.key) ? 'checked' : ''} ${b.installed ? '' : 'disabled'}>${esc(b.name)}${b.installed ? '' : ' <small class="muted">not installed</small>'}</label>`).join(''));
    $$('#spTypes input').forEach((i) => i.addEventListener('change', () => { i.closest('.choice').classList.toggle('on', i.checked); i.closest('.choice').classList.toggle('Pass', i.checked); save(); }));
    if (cur.browsers.some((b) => !types.find((t) => t.key === b)?.installed)) save();   // drop a remembered type that is no longer installed
    syncVisible();
    $('#spVisible').addEventListener('change', save); $('#spSpeed').addEventListener('change', save); $('#spWorkers').addEventListener('change', save);
  }
  // Verification run (Approvals): also offer cases not yet Active — update the type counts and redraw
  $('#verify')?.addEventListener('change', (e) => {
    sel.verify = e.target.checked;
    $$('#types input').forEach((i) => {
      const n = count(i.value); const label = i.closest('.choice');
      label.querySelector('[data-count]').textContent = n;
      i.disabled = !n; label.style.cssText = n ? '' : 'opacity:.45;cursor:not-allowed';
      if (!n && i.checked) { i.checked = false; label.classList.remove('on', 'Pass'); }
    });
    sel.modules.clear(); drawModules(); drawCases();
  });
  $$('#types input').forEach((i) => i.addEventListener('change', () => { i.closest('.choice').classList.toggle('on', i.checked); i.closest('.choice').classList.toggle('Pass', i.checked); sel.modules.clear(); drawModules(); drawCases(); }));
  $('#caseQ').addEventListener('input', (e) => { sel.q = e.target.value.trim().toLowerCase(); drawCases(); });
  $('#allCases').addEventListener('change', (e) => { visible().forEach((c) => (e.target.checked ? sel.unticked.delete(c.id) : sel.unticked.add(c.id))); drawCases(); });
  $('#runGo').addEventListener('click', () => {
    const ids = chosenCases().map((c) => c.id);
    const mods = [...new Set(chosenCases().map((c) => nameOf(c.module)))];
    startRun({ caseIds: ids, includeUnapproved: sel.verify, label: `${picked().map(typeName).join(' + ')} · ${mods.length > 2 ? mods.length + ' modules' : mods.join(', ')}${sel.verify ? ' (verification)' : ''}` });
  });
  drawModules(); drawCases();
  // "Run as": pick from your saved HRMNest logins for this server (remembered for every Run button)
  const key = `tl.runAs.${TL.me.id}.${TL.env}`;
  // the organisation every run on this server uses (My HRMNest logins → "Use for all runs"); only its logins are offered
  const orgInfo = (await api('/api/current-org').catch(() => ({})))[TL.env] || { tenant: '', options: [] };
  const allMine = ((await api('/api/testers')).find((t) => t.id === TL.me.id)?.accounts || []).filter((a) => a.environment === TL.env && a.check_status === 'ok');
  const mine = orgInfo.tenant || orgInfo.options.length <= 1 ? allMine.filter((a) => !orgInfo.tenant || (a.tenant || '') === orgInfo.tenant) : allMine;
  const saved = JSON.parse(localStorage.getItem(key) || '{}');
  const isAdmin = (a) => /\b(Admin|Owner)\b/.test(a.hrm_role);
  // grouped by organisation, so the tester sees which Admin and Employee belong together (30-Nov-2026)
  const opt = (list, sel) => {
    const orgs = [...new Set(list.map((a) => a.tenant || ''))].sort();
    return orgs.map((org) => `<optgroup label="organisation ${esc(org || 'not read')}">${list.filter((a) => (a.tenant || '') === org).map((a) =>
      `<option value="${a.id}" ${String(a.id) === String(sel) ? 'selected' : ''}>${esc(a.display_name || a.username)} — ${esc(a.username)} — ${esc(a.hrm_role)}</option>`).join('')}</optgroup>`).join('');
  };
  const orgLine = orgInfo.options.length ? `<div class="row" style="grid-column:1/-1;margin:0">
      ${orgInfo.tenant ? `<span>Every ${esc(envName())} run and retest uses organisation</span> <span class="tag ok">★ ${esc(orgInfo.tenant)}</span>`
    : `<span class="banner warn" style="margin:0">⚠ Your ${esc(envName())} logins are in ${orgInfo.options.length} organisations — choose the one to test in:</span>`}
      ${orgInfo.options.length > 1 ? `<select id="orgPick" style="width:auto">${orgInfo.tenant ? '' : '<option value="">choose…</option>'}${orgInfo.options.map((o) => `<option ${o === orgInfo.tenant ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : ''}</div>` : '';
  $('#runAs').innerHTML = orgLine + (mine.length ? `
      <label>Run as — Admin cases<select id="asAdmin">${opt(mine.filter(isAdmin), saved.adminAccountId) || '<option value="">no Admin login saved</option>'}</select></label>
      <label>Run as — Employee cases<select id="asEmployee">${opt(mine.filter((a) => !isAdmin(a)), saved.employeeAccountId) || '<option value="">no Employee login saved</option>'}</select></label>
      <p class="muted" id="orgNote" style="grid-column:1/-1;margin:0;font-size:12.5px"></p>`
    : `<p class="muted">No saved HRMNest login for ${esc(envName())}. <a href="#/logins">Add one once</a> — after that you just pick it here.</p>`);
  $('#orgPick')?.addEventListener('change', async (e) => {
    if (!e.target.value) return;
    try { await api('/api/current-org', { environment: TL.env, tenant: e.target.value }, 'PUT'); toast(`Every ${envName()} run and retest now uses organisation ${e.target.value}.`); route(); }
    catch (err) { toast(err.message, true); }
  });
  // Admin and Employee cases build on each other's data: say so when the two logins are in different organisations
  const orgOf = (id) => mine.find((a) => String(a.id) === String(id))?.tenant || '';
  const showOrgs = () => {
    if (!$('#orgNote')) return;
    const a = $('#asAdmin')?.value; const e = $('#asEmployee')?.value;
    $('#orgNote').innerHTML = !a || !e ? '' : orgOf(a) === orgOf(e)
      ? `✓ Both logins are in organisation <b>${esc(orgOf(a) || 'not read')}</b>.`
      : `<span style="color:var(--fail)">⚠ The Admin is in organisation <b>${esc(orgOf(a) || 'not read')}</b> and the Employee in <b>${esc(orgOf(e) || 'not read')}</b>: cases where the Admin acts on the Employee's data (approvals, leave balance) will not see each other. Pick two logins of the same organisation.</span>`;
  };
  const remember = () => { localStorage.setItem(key, JSON.stringify({ adminAccountId: Number($('#asAdmin')?.value) || undefined, employeeAccountId: Number($('#asEmployee')?.value) || undefined })); showOrgs(); };
  $('#asAdmin')?.addEventListener('change', remember); $('#asEmployee')?.addEventListener('change', remember);
  if (mine.length) remember();

  // HRMNest allows one login in one browser at a time → at most one browser per saved Admin login on this server
  // Only Admin logins of the SAME organisation as the "Run as" Admin count (tests build on each other's data)
  if ($('#spWorkers')) {
    $('#spWorkers').closest('label').insertAdjacentHTML('beforeend', '<small class="muted" id="spWorkersNote"></small>');
    const capBrowsers = () => {
      const chosen = mine.find((a) => String(a.id) === String($('#asAdmin')?.value)) || mine.find(isAdmin);
      const org = chosen?.tenant || '';
      const sameOrg = mine.filter((a) => isAdmin(a) && (a.tenant || '') === org).length;
      const admins = Math.max(1, sameOrg);
      $$('#spWorkers option').forEach((o) => { o.disabled = Number(o.value) > admins; });
      if (Number($('#spWorkers').value) > admins) { $('#spWorkers').value = String(admins); $('#spWorkers').dispatchEvent(new Event('change')); }
      $('#spWorkersNote').innerHTML = `One HRMNest login per browser, all in the same organisation: <b>${sameOrg}</b> Admin login(s) saved in organisation <b>${esc(org || '—')}</b>, so up to <b>${admins}</b>. <a href="#/logins">Add logins</a>`;
    };
    capBrowsers();
    $('#asAdmin')?.addEventListener('change', capBrowsers);
  }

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
          <span class="tag" title="The organisation this run signed in to">organisation ${esc(r.org || '.env logins')}</span>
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

