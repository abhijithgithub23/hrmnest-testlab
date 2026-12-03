// ------------------------------------------------------------------
// Runs — a simple screen:
//   1. Start: tick E2E / Smoke / Sanity / Regression → ▶ Run on the server
//      chosen in the top bar (US13 / US3 / Production).
//   2. Running now: several runs can go at once on different servers,
//      each in its own visible Chromium window.
//   3. Earlier runs.
// ------------------------------------------------------------------
const RUN_TYPES = [['e2e', 'E2E'], ['smoke', 'Smoke'], ['sanity', 'Sanity'], ['regression', 'Regression']];
let runsStream = null;   // live run list from the server (server-sent events), open while this screen is shown
const closeRunsStream = () => { runsStream?.close(); runsStream = null; };

TL.views.runs = async (root) => {
  closeRunsStream();
  const cases = await automatedCases();
  const estimates = await api('/api/estimates').catch(() => ({}));       // seconds per case (median of past runs, or module average)
  const estOf = (list) => list.reduce((a, c) => a + (estimates[c.id] || 0), 0);
  // Module names exactly as HRMNest shows them (the server sends moduleName with each case)
  const NAMES = Object.fromEntries(cases.map((c) => [c.module, c.moduleName || c.module]));
  const nameOf = (m) => NAMES[m] || m;
  const chosen = new Set(JSON.parse(localStorage.getItem('tl.runTypes') || '["smoke"]'));
  const sel = { modules: new Set(), modulesAll: true, unticked: new Set(), q: '', verify: false };   // what is chosen below the types
  // Approvals: only Active cases run; a verification run (tick below) also takes cases not yet approved (never Retired)
  const allowedHere = (c) => TL.env !== 'PRODUCTION' || c.prodSafe;
  const inScope = (c) => allowedHere(c) && (sel.verify ? !['retired', 'deferred'].includes(c.state) : c.state === 'active');
  const notYetActive = cases.filter((c) => allowedHere(c) && c.state !== 'active' && !['retired', 'deferred'].includes(c.state)).length;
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
      <div><div class="row"><h3 style="margin:0">2 · Modules</h3><span class="spacer"></span><button type="button" class="btn btn-sm" id="modsAll">Select all</button><button type="button" class="btn btn-sm" id="modsNone">Unselect all</button></div><div class="row" id="modChips" style="margin-top:8px"></div></div>
      <div><div class="row"><h3 style="margin:0">3 · Test cases</h3><span class="spacer"></span><input type="search" id="caseQ" placeholder="Search ID or name…" style="width:220px;padding:6px 10px"><label class="row" style="display:flex;gap:6px"><input type="checkbox" id="allCases" style="width:auto"> Select all</label></div>
        <div class="table-wrap" style="max-height:330px;margin-top:8px"><table class="t"><tbody id="caseRows"></tbody></table></div></div>
      <div class="grid-2" id="runAs"></div>
      ${TL.me.isAdmin && TL.env !== 'PRODUCTION' ? `<div class="row" id="spTypes" title="Test Lab Admin only"><b>Browser type</b> <small class="muted">· Admin · several run one after another</small></div>
      <div class="grid-2" id="runSpeed" title="Test Lab Admin only">
        <label>Speed <small class="muted">· Admin</small><select id="spSpeed">
          <option value="auto">Automatic — Smoke: Watch · Regression, E2E or over 50 cases: Background · others: Fast</option>
          <option value="watch">Watch — a window, short pause between steps</option>
          <option value="fast">Fast — a window, no pauses</option>
          <option value="background">Background — no window (fastest)</option></select></label>
        <label>Browsers at the same time <small class="muted">· Admin</small><select id="spWorkers">
          ${[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => `<option value="${n}">${n}${n === 1 ? ' — one at a time' : ''}</option>`).join('')}</select></label>
      </div>
      <div class="grid-2" title="Test Lab Admin only">
        <label class="row" style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="spShareAdmin" role="switch" style="width:auto">
          <b>Share the Admin login between browsers</b> <small class="muted">— switch on only after you checked that one Admin login stays signed in in two browsers at once</small></label>
        <label>Employee cases at the same time <small class="muted">· Admin · one browser per employee login</small><select id="spEmployeeWorkers">
          ${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}">${n}${n === 1 ? ' — the Run-as employee only' : ' employee logins'}</option>`).join('')}</select>
          <button type="button" class="btn btn-sm" id="prepEmployees" style="margin-top:6px" title="Adds QA employees made like your Run-as employee, for more employee browsers">Prepare employee browsers…</button></label>
      </div>
      <div class="row" title="Test Lab Admin only">
        <label class="row" style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="spSpeedups" role="switch" style="width:auto">
          <b>Speed-ups</b> <small class="muted" id="spSpeedupsNote"></small></label></div>` : ''}
      <div class="row" id="runWhere" style="font-size:13px"></div>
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
    if (sel.modulesAll) { mods.forEach((m) => sel.modules.add(m)); sel.modulesAll = false; }   // default: all modules (after a change of testing types)
    $('#modsAll').disabled = !mods.length || mods.every((m) => sel.modules.has(m));
    $('#modsNone').disabled = !mods.some((m) => sel.modules.has(m));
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
    // "Run by hand" cases of these types: never in a run — listed so they are tested by hand (1-Dec-2026)
    const byHand = TL.env === 'PRODUCTION' ? [] : (TL.byHand || []).filter((c) => c.phases.some((p) => picked().includes(p)));
    if (byHand.length) $('#needsDetails').innerHTML += `<details class="banner" style="margin-top:10px"><summary>✍ <b>${byHand.length} test case(s)</b> in these testing types are <b>run by hand</b> (the step runner cannot do them). They are not in this run: test them by hand with Execute on their testing type's page (Smoke, Sanity, Regression or E2E).</summary>
      <div style="max-height:180px;overflow:auto;margin-top:6px">${byHand.slice(0, 500).map((c) => `<div class="row"><a href="javascript:void 0" class="cid" data-open="${esc(c.id)}">${esc(c.id)}</a><span>${esc(c.name)}</span><small class="muted">${esc(c.reason)}</small></div>`).join('')}</div></details>`;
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
    // Phase 2 lanes (config/lanes.js): how the chosen cases will share the browsers
    const laneCount = (...l) => chosenCases().filter((c) => l.includes(laneOfCase(c))).length;
    const lanesText = sp.workers > 1 && sp.speedups !== false
      ? ` · ${laneCount('parallel')} side by side, ${laneCount('employee')} on the employee browser${sp.employeeWorkers > 1 ? 's' : ''}, ${laneCount('slow', 'one')} one at a time${laneCount('alone') ? `, ${laneCount('alone')} alone at the end` : ''}`
      : '';
    const solo = sp.speedups === false ? chosenCases().filter((c) => c.oneAtATime).length : 0;
    const NAMES_B = { chromium: 'Chromium', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' };
    const kinds = sp.browsers.map((b) => NAMES_B[b] || b);
    const speed = resolveRunSpeed(sp, chosenCases());          // Automatic decided here, as the server will
    const how = (speed === 'background' ? `runs in the background (no window)${sp.workers > 1 ? ` on ${sp.workers} browsers` : ''}`
      : `${sp.workers > 1 ? `${sp.workers} ${kinds[0]} windows will open` : `a ${kinds[0]} window will open`}${speed === 'fast' ? ' · fast' : ' · watch speed (short pauses)'}`)
      + (sp.speed === 'auto' && TL.env !== 'PRODUCTION' ? ' (automatic)' : '') + (sp.speedups === false ? ' · speed-ups OFF (the old way, to compare)' : '')
      + (kinds.length > 1 ? ` · in ${kinds.join(', then ')} (one after another)` : '');
    $('#runHint').textContent = n ? `${picked().map(typeName).join(' + ')} · ${mods.join(', ')} · estimated ≈ ${fmtDur(est)} (cases waiting for a yes or test data skip in seconds)`
      + `${sp.workers > 1 && solo ? ` · ${solo} case(s) that would clash run one at a time` : ''}${lanesText} · ${how}` : 'Tick at least one testing type, module and case';
    localStorage.setItem('tl.runTypes', JSON.stringify(picked()));
  };

  if ($('#runSpeed')) {   // Admin: speed + browsers, remembered per Admin
    // Speed (speed plan, 2-Dec-2026): Automatic by default; Speed-ups off only for a before / after comparison run
    const cur = runSpeed();
    $('#spSpeed').value = cur.speed;
    $('#spWorkers').value = String(cur.workers);
    $('#spSpeedups').checked = cur.speedups !== false;
    $('#spShareAdmin').checked = cur.shareAdmin === true;
    $('#spEmployeeWorkers').value = String(cur.employeeWorkers || 1);
    const syncSpeedups = () => {
      $('#spSpeedupsNote').textContent = $('#spSpeedups').checked
        ? '— on: tests wait for the app instead of fixed times, sign in with one page load, stop early when HRMNest is down; no traces'
        : '— OFF: this run goes the old way (fixed waits, traces), only to compare its time with a run with speed-ups';
    };
    const save = () => {
      syncSpeedups();
      let browsers = $$('#spTypes input:checked').map((i) => i.value);
      if (!browsers.length) { browsers = ['chromium']; const c = $('#spTypes input[value="chromium"]'); if (c) c.checked = true; }   // at least one
      try { localStorage.setItem(`tl.runSpeed.${TL.me.id}`, JSON.stringify({ v: 2, speed: $('#spSpeed').value, workers: Number($('#spWorkers').value), browsers, speedups: $('#spSpeedups').checked,
        shareAdmin: $('#spShareAdmin').checked, employeeWorkers: Number($('#spEmployeeWorkers').value) })); } catch { /* storage blocked */ }
      updateHint();
    };
    // Browser type tick boxes (Chromium / Chrome / Edge / Firefox); one not installed is shown greyed out
    const types = await api('/api/browsers').catch(() => [{ key: 'chromium', name: 'Chromium', installed: true }]);
    $('#spTypes').insertAdjacentHTML('beforeend', types.map((b) => `<label class="choice ${b.installed && cur.browsers.includes(b.key) ? 'on Pass' : ''}" style="${b.installed ? '' : 'opacity:.45;cursor:not-allowed'}" title="${b.installed ? (b.key === 'chromium' ? 'Playwright’s own Chromium (default)' : `The ${b.name} installed on this computer`) : `${b.name} is not installed for testing yet`}">
      <input type="checkbox" value="${b.key}" style="width:auto;margin-right:6px" ${b.installed && cur.browsers.includes(b.key) ? 'checked' : ''} ${b.installed ? '' : 'disabled'}>${esc(b.name)}${b.installed ? '' : ' <small class="muted">not installed</small>'}</label>`).join(''));
    $$('#spTypes input').forEach((i) => i.addEventListener('change', () => { i.closest('.choice').classList.toggle('on', i.checked); i.closest('.choice').classList.toggle('Pass', i.checked); save(); }));
    if (cur.browsers.some((b) => !types.find((t) => t.key === b)?.installed)) save();   // drop a remembered type that is no longer installed
    syncSpeedups();
    $('#spSpeedups').addEventListener('change', save); $('#spSpeed').addEventListener('change', save); $('#spWorkers').addEventListener('change', save);
    $('#spEmployeeWorkers').addEventListener('change', save);
    // Phase 3 (2-Dec-2026): more employee browsers need more employees set up like the Run-as employee
    $('#prepEmployees').addEventListener('click', () => {
      const runAs = $('#asEmployee')?.selectedOptions?.[0]?.textContent?.split('—')[0].trim() || 'your Run-as employee';
      openModal('Prepare employee browsers', `
        <p style="margin-top:0">Employee cases run one at a time because they all use <b>${esc(runAs)}</b>. With more employees set up the same way, they run side by side: one browser per employee login.</p>
        <label>How many new QA employees<select name="n">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === 2 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <p>A set-up run on ${esc(envName())} reads ${esc(runAs)}'s job type, title, branch, designation, department, joining and confirmation dates, supervisor, work permit, shift type and working hour (it changes nothing there), then adds each new employee with the same values and its own temp-mail address. The run's report lists anything it could not copy.</p>
        <div class="banner warn"><span>⚠ These employees are <b>permanent</b>: HRMNest cannot delete employees.</span></div>
        <p><b>Afterwards, for each new employee:</b> open its welcome mail in the temp-mail window, save the login in <a href="#/logins">My HRMNest logins</a>, sign in once and complete the profile with the same <b>Gender</b> and <b>Marital Status</b> as ${esc(runAs)} (leave policies use them). Then choose <b>Employee cases at the same time</b>.</p>`, {
        submitLabel: 'Create and run', danger: true,
        onSubmit: async (f) => { await startRun({ prepareEmployees: Number(f.get('n')), label: 'Prepare employee browsers' }); },
      });
    });
    $('#spShareAdmin').addEventListener('change', () => { save(); $('#asAdmin')?.dispatchEvent(new Event('change')); });   // the browser limit below changes with it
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
    sel.modules.clear(); sel.modulesAll = true; drawModules(); drawCases();
  });
  $$('#types input').forEach((i) => i.addEventListener('change', () => { i.closest('.choice').classList.toggle('on', i.checked); i.closest('.choice').classList.toggle('Pass', i.checked); sel.modules.clear(); sel.modulesAll = true; drawModules(); drawCases(); }));
  // 2 · Modules: Select all / Unselect all (3-Dec-2026)
  $('#modsAll').addEventListener('click', () => { sel.modules.clear(); sel.modulesAll = true; drawModules(); drawCases(); });
  $('#modsNone').addEventListener('click', () => { sel.modules.clear(); drawModules(); drawCases(); });
  $('#caseQ').addEventListener('input', (e) => { sel.q = e.target.value.trim().toLowerCase(); drawCases(); });
  $('#allCases').addEventListener('change', (e) => { visible().forEach((c) => (e.target.checked ? sel.unticked.delete(c.id) : sel.unticked.add(c.id))); drawCases(); });
  $('#runGo').addEventListener('click', async () => {
    const ids = chosenCases().map((c) => c.id);
    const mods = [...new Set(chosenCases().map((c) => nameOf(c.module)))];
    // a case that signs in as a third person (e.g. Supervisor) whose login is neither picked nor found: say so first
    const missing = missingExtra(chosenCases());
    if (missing.length) {
      const go = await askConfirm({ title: 'Additional login needed',
        message: `${missing.map((m) => `${m.cases.join(', ')} sign${m.cases.length === 1 ? 's' : ''} in as the ${m.name} (HRMNest role ${m.role}). No such login is picked under "Additional logins", and none of your saved logins in this organisation has that role.`).join('\n\n')}\n\nWithout it ${missing.length === 1 && missing[0].cases.length === 1 ? 'that case stops' : 'those cases stop'} as a test-data issue.`,
        confirmLabel: 'Run anyway', cancelLabel: 'Pick the login first' });
      if (!go) { const box = $('#extraLogins'); if (box) { box.open = true; box.scrollIntoView({ behavior: 'smooth', block: 'center' }); } return; }
    }
    // cases that need the tester's yes are asked about first; without it they are skipped, never half-run (2-Dec-2026)
    const yes = await askRunYes(chosenCases(), chosenCases().every((c) => c.needsYes));
    if (yes === null) return;
    startRun({ caseIds: ids, includeUnapproved: sel.verify, yes, label: `${picked().map(typeName).join(' + ')} · ${mods.length > 2 ? mods.length + ' modules' : mods.join(', ')}${sel.verify ? ' (verification)' : ''}` });
  });
  drawModules(); drawCases();
  // where the run opens its browser: the tester's own computer (Test Lab Runner) or this one (2-Dec-2026)
  const drawWhere = async () => {
    const box = $('#runWhere'); if (!box) return;
    const w = await api('/api/runners').catch(() => null);
    if (!w || !$('#runWhere')) return;
    const using = w.using && w.runners.find((r) => r.id === w.using.id);
    box.innerHTML = using
      ? `💻 The browser opens on <b>your computer: ${esc(using.name)}</b> <span class="tag brand">Test Lab Runner connected</span>${using.sameCode ? '' : ` <span class="tag warn" title="This computer has code ${esc(using.commit)}, the shared Test Lab ${esc(w.hubCommit)}">other Test Lab code there: run git pull</span>`} <button type="button" class="btn btn-sm" id="connectPc">My computers</button>`
      : w.here
        ? `🖥 The browser opens on <b>this computer</b> (the shared Test Lab's own). <button type="button" class="btn btn-sm" id="connectPc">Connect my computer</button>`
        : `<span style="color:var(--fail)">⚠ Your computer is not connected, so a run cannot open its browser on your screen.</span> <button type="button" class="btn btn-sm btn-primary" id="connectPc">Connect my computer</button>`;
    $('#runGo').disabled = !using && !w.here;
    $('#connectPc')?.addEventListener('click', () => openConnectComputer(w, drawWhere));
  };
  drawWhere();
  // a computer connecting or going offline shows here without reloading the page
  const whereTimer = setInterval(() => { if (!$('#runWhere')) return clearInterval(whereTimer); drawWhere(); }, 15_000);
  // "Run as": pick from your saved HRMNest logins for this server (remembered for every Run button)
  const key = `tl.runAs.${TL.me.id}.${TL.env}`;
  // Any saved login, from any organisation, grouped by organisation; known accounts without a saved password are
  // listed with ➕: picking one asks for its password right here, checks it, and selects it (tester, 1-Dec-2026)
  const isAdmin = (a) => /\b(Admin|Owner)\b/.test(a.hrm_role || '');
  let mine = [];
  const drawRunAs = async () => {
    mine = ((await api('/api/testers')).find((t) => t.id === TL.me.id)?.accounts || []).filter((a) => a.environment === TL.env && a.check_status === 'ok');
    const known = (await api('/api/known-accounts').catch(() => ({ accounts: [] }))).accounts.filter((k) => k.environment === TL.env);
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    const admins = mine.filter(isAdmin); const others = mine.filter((a) => !isAdmin(a));
    $('#runAs').innerHTML = `
      <label>Admin cases run as<select id="asAdmin">${admins.length ? '' : '<option value="">— no Admin login yet: add one at the bottom of this list —</option>'}${loginOptions(admins, saved.adminAccountId, known)}</select></label>
      <label>Employee cases run as<select id="asEmployee">${others.length ? '' : '<option value="">— no Employee login yet: add one at the bottom of this list —</option>'}${loginOptions(others, saved.employeeAccountId, known)}</select></label>
      <p class="muted" id="orgNote" style="grid-column:1/-1;margin:0;font-size:12.5px"></p>
      <p class="muted" style="grid-column:1/-1;margin:0;font-size:12.5px">➕ To use another account, open a list:${known.length ? ` pick one of the ${known.length} known ${esc(envName())} account(s) and type its password, or` : ''} pick <b>Add a new login</b> and type its username and password. For many at once: <a href="#/logins">paste their welcome e-mails</a>.</p>
      ${extraLoginsHtml(saved)}`;
    // additional logins (2-Dec-2026): a third person some cases sign in as, e.g. the Supervisor of an approval chain
    $$('#extraLogins select').forEach((s) => s.addEventListener('change', async (e) => {
      const v = e.target.value;
      if (v.startsWith('known:') || v.startsWith('new:')) {
        const name = e.target.selectedOptions[0]?.dataset.name || '';
        e.target.value = '';
        const added = await addKnownLogin(TL.env, v.startsWith('known:') ? v.slice(6) : '', name);
        if (!added) return;
        const stored = JSON.parse(localStorage.getItem(key) || '{}');
        localStorage.setItem(key, JSON.stringify({ ...stored, extraLogins: { ...(stored.extraLogins || {}), [e.target.dataset.extra]: added.id } }));
        return drawRunAs();
      }
      remember();
    }));
    updateExtraNeed();
    const prev = { asAdmin: $('#asAdmin')?.value, asEmployee: $('#asEmployee')?.value };
    for (const id of ['asAdmin', 'asEmployee']) {
      $(`#${id}`)?.addEventListener('change', async (e) => {
        const v = e.target.value;
        if (!v.startsWith('known:') && !v.startsWith('new:')) { prev[id] = v; return remember(); }
        // ➕ a known account (type its password) or a new one (type username + password): checked, then selected
        const name = e.target.selectedOptions[0]?.dataset.name || '';    // read before the list goes back
        e.target.value = prev[id] || '';
        const added = await addKnownLogin(TL.env, v.startsWith('known:') ? v.slice(6) : '', name);
        if (!added) return;
        const asAdminRole = isAdmin(added);
        const stored = JSON.parse(localStorage.getItem(key) || '{}');
        localStorage.setItem(key, JSON.stringify({ ...stored, [asAdminRole ? 'adminAccountId' : 'employeeAccountId']: added.id }));
        if ((id === 'asAdmin') !== asAdminRole) toast(`${added.display_name || added.username} is ${asAdminRole ? 'an Admin' : 'not an Admin'} in HRMNest, so it is now selected under ${asAdminRole ? 'Admin' : 'Employee'} cases.`);
        await drawRunAs();
      });
    }
    if (mine.length) remember();
  };
  // Admin and Employee cases build on each other's data: say so when the two logins are in different organisations
  const orgOf = (id) => mine.find((a) => String(a.id) === String(id))?.tenant || '';
  const showOrgs = () => {
    if (!$('#orgNote')) return;
    const a = $('#asAdmin')?.value; const e = $('#asEmployee')?.value;
    $('#orgNote').innerHTML = !a || !e ? '' : orgOf(a) === orgOf(e)
      ? `✓ Both logins are in organisation <b>${esc(orgOf(a) || 'not read')}</b>.`
      : `<span style="color:var(--fail)">⚠ The Admin is in organisation <b>${esc(orgOf(a) || 'not read')}</b> and the Employee in <b>${esc(orgOf(e) || 'not read')}</b>: cases where the Admin works on the Employee's data (approvals, leave balance) will not see each other.${!orgOf(a) || !orgOf(e) ? ' "Not read": remove that login under My HRMNest logins and add it again, so Test Lab reads its name and organisation.' : ''}</span>`;
  };
  const remember = () => {
    const extraLogins = Object.fromEntries($$('#extraLogins select').map((s) => [s.dataset.extra, Number(s.value) || undefined]).filter(([, v]) => v));
    localStorage.setItem(key, JSON.stringify({ adminAccountId: Number($('#asAdmin')?.value) || undefined, employeeAccountId: Number($('#asEmployee')?.value) || undefined, extraLogins }));
    showOrgs(); updateExtraNeed();
  };
  // ---- Additional logins (optional): one list per extra role the test data knows (e.g. Supervisor) ----
  const extraDefs = () => TL.extraLoginDefs || [];
  const roleRe = (role) => new RegExp(/reporting\s*manager/i.test(role) ? 'reporting\\s*manager|supervisor' : role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  // the saved login a run takes by itself when none is picked: same organisation as the Run-as Admin, HRMNest role matches
  const autoLogin = (d) => { if (d.pickOnly) return null; const org = orgOf($('#asAdmin')?.value); return mine.find((a) => (a.tenant || '') === org && roleRe(d.role).test(a.hrm_role || '')); };
  function extraLoginsHtml(saved) {
    if (!extraDefs().length) return '';
    return `<details id="extraLogins" class="step-help" style="grid-column:1/-1"><summary><b>➕ Additional logins</b> <small class="muted">(optional — for cases that sign in as a third person)</small> <small id="extraNeed"></small></summary>
      <div class="grid-2" style="margin-top:8px">${extraDefs().map((d) => `<label>${esc(d.name)} <small class="muted">· ${d.pickOnly ? esc(d.role) : `HRMNest role ${esc(d.role)}`}</small>
        <select data-extra="${esc(d.name)}"><option value="">— the saved login with this role (if any) —</option>${loginOptions(mine, saved.extraLogins?.[d.name], [])}</select></label>`).join('')}</div>
      <p class="muted" style="margin:6px 0 0;font-size:12.5px">Example: an approval chain — the Employee applies, the <b>Supervisor</b> approves, then the Admin. Pick your saved login of that person (same organisation as the Run-as logins). Left empty, Test Lab takes your saved login whose HRMNest role matches. Test Lab never creates these people.</p></details>`;
  }
  // which chosen cases need an additional login that is neither picked nor found by its role
  const missingExtra = (cases) => {
    const picked = JSON.parse(localStorage.getItem(key) || '{}').extraLogins || {};
    const out = [];
    for (const d of extraDefs()) {
      const need = cases.filter((c) => (c.extraLogins || []).includes(d.name));
      if (need.length && !picked[d.name] && !autoLogin(d)) out.push({ name: d.name, role: d.role, cases: need.map((c) => c.id) });
    }
    return out;
  };
  function updateExtraNeed() {
    const box = $('#extraLogins'); if (!box) return;
    const needs = extraDefs().map((d) => ({ d, cases: chosenCases().filter((c) => (c.extraLogins || []).includes(d.name)) })).filter((x) => x.cases.length);
    const missing = missingExtra(chosenCases());
    $('#extraNeed').innerHTML = !needs.length ? '' : missing.length
      ? `<span style="color:var(--fail)">⚠ ${missing.map((m) => `${m.cases.slice(0, 4).join(', ')}${m.cases.length > 4 ? ' …' : ''} need${m.cases.length === 1 ? 's' : ''} a <b>${esc(m.name)}</b> login — pick it here`).join('; ')}</span>`
      : `✓ ${needs.map((x) => `${x.cases.length} chosen case(s) use the ${esc(x.d.name)} login`).join('; ')}`;
    if (missing.length) box.open = true;
  }
  new MutationObserver(() => updateExtraNeed()).observe($('#caseRows'), { childList: true, subtree: true, attributes: true });
  await drawRunAs();

  // HRMNest allows one login in one browser at a time → at most one browser per saved Admin login on this server
  // Only Admin logins of the SAME organisation as the "Run as" Admin count (tests build on each other's data)
  if ($('#spWorkers')) {
    $('#spWorkers').closest('label').insertAdjacentHTML('beforeend', '<small class="muted" id="spWorkersNote"></small>');
    const capBrowsers = () => {
      const chosen = mine.find((a) => String(a.id) === String($('#asAdmin')?.value)) || mine.find(isAdmin);
      const org = chosen?.tenant || '';
      const sameOrg = mine.filter((a) => isAdmin(a) && (a.tenant || '') === org).length;
      const employees = mine.filter((a) => !isAdmin(a) && (a.tenant || '') === org).length;
      // Phase 2: with the Admin login shared, the number of Admin logins no longer limits the browsers
      const shared = $('#spShareAdmin')?.checked;
      const admins = shared ? 12 : Math.max(1, sameOrg);
      $$('#spWorkers option').forEach((o) => { o.disabled = Number(o.value) > admins; });
      if (Number($('#spWorkers').value) > admins) { $('#spWorkers').value = String(admins); $('#spWorkers').dispatchEvent(new Event('change')); }
      $$('#spEmployeeWorkers option').forEach((o) => { o.disabled = Number(o.value) > Math.max(1, employees); });
      if (Number($('#spEmployeeWorkers').value) > Math.max(1, employees)) { $('#spEmployeeWorkers').value = String(Math.max(1, employees)); $('#spEmployeeWorkers').dispatchEvent(new Event('change')); }
      $('#spWorkersNote').innerHTML = shared
        ? `Every browser uses the Run-as Admin login. Employee logins saved in organisation <b>${esc(org || '—')}</b>: <b>${employees}</b> (one per employee browser). <a href="#/logins">Add logins</a>`
        : `One HRMNest login per browser, all in the same organisation: <b>${sameOrg}</b> Admin login(s) saved in organisation <b>${esc(org || '—')}</b>, so up to <b>${admins}</b>. <a href="#/logins">Add logins</a>`;
    };
    capBrowsers();
    $('#asAdmin')?.addEventListener('change', capBrowsers);
  }

  const drawCards = (list) => {
    if (!$('#runCards')) return closeRunsStream();   // left the screen
    if (!list.length) return;
    $('#runCards').innerHTML = list.map((r) => {
      const p = r.progress; const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      const running = r.status === 'running';
      const t = r.summary?.totals;
      return `<div class="h">
        <div class="row"><b>${r.env === 'production' ? '🔒 ' : ''}${esc(r.envName)}</b><span class="tag brand">${esc(r.label)}</span>
          ${running ? '<span class="tag"><span class="pulse"></span>running</span>' : `<span class="tag ${r.status === 'passed' ? 'brand' : 'warn'}">${esc(r.status)}</span>`}
          <span class="spacer"></span><small class="muted">${esc(r.startedBy || '')}${r.runnerId ? ` · 💻 ${esc(r.computer)}` : ''} · ${fmtDate(r.started)}</small>
          ${running ? `<button class="btn btn-sm" data-stop="${esc(r.runId)}">Stop</button>` : (!r.closed ? '<span class="tag"><span class="pulse"></span>closing…</span>' : '')}</div>
        ${r.warning ? `<div class="banner warn" style="margin:6px 0">⚠ ${esc(r.warning)}</div>` : ''}
        ${r.logins?.length ? `<div><small class="muted">Signed in as:</small>${loginTags(r.logins)}</div>` : ''}
        <div class="meter" style="margin:6px 0"><div style="width:${running ? pct : 100}%"></div></div>
        <small>${p.done} of ${p.total} done · ✓ ${p.passed} · ✕ ${p.failed}${p.current ? ` · now: <span class="cid">${esc(p.current)}</span>` : ''}</small>
        ${t ? `<small>Build <b class="mono">${esc(r.summary.build)}</b> — ${t.passed} passed, ${t.failed} failed, ${t.skipped} skipped · ${r.stored ?? 0} result(s) saved · <a href="/reports/${esc(r.runId)}/html/index.html" target="_blank">Full report ↗</a> · <a href="javascript:void 0" data-timing="${esc(r.runId)}">⏱ Where the time went</a></small>` : ''}
        ${t && t.failed ? `<div class="history" style="margin-top:4px">${r.summary.tests.filter((x) => x.status === 'Failed').map((x) => `<small>✕ <span class="cid">${esc(x.id)}</span> ${esc(x.name)} — <span class="muted">${esc(x.failureType || '')}</span> ${x.screenshot ? `<a href="/reports/${esc(r.runId)}/${esc(x.screenshot)}" target="_blank">screenshot</a>` : ''}</small>`).join('')}</div>` : ''}
      </div>`;
    }).join('');
    $$('[data-stop]').forEach((b) => b.addEventListener('click', () => api('/api/stop', { runId: b.dataset.stop }).catch((e) => toast(e.message, true))));
    $$('#runCards [data-timing]').forEach((a) => a.addEventListener('click', () => openRunTiming(a.dataset.timing)));
  };
  // The server sends the run list when the connection opens and whenever a run starts, moves on or ends: no
  // asking every few seconds, nothing at all while nothing runs. EventSource reconnects by itself (e.g. a restart).
  runsStream = new EventSource('/api/runs/stream');
  runsStream.onmessage = (e) => { try { drawCards(JSON.parse(e.data)); } catch { /* a broken message: the next one follows */ } };
  window.addEventListener('hashchange', closeRunsStream, { once: true });   // another screen (Runs again opens a new one)

  const reports = await api('/api/reports');
  $('#runHistory').innerHTML = reports.slice(0, 40).map((r) => { const s = r.summary; return `<div class="h"><div class="row"><b>${esc(s?.environment || '?')}</b><span class="mono">${esc(s?.build || '')}</span><span class="tag">${esc(s?.phase || '')}</span><span class="spacer"></span>
    ${s?.totals ? `<span class="tag ${s.totals.failed ? 'warn' : 'brand'}">${s.totals.passed ?? 0}✓ ${s.totals.failed ?? 0}✕ ${s.totals.skipped ?? 0}–</span>` : ''}</div>
    <small class="muted">${s ? fmtDate(s.started) : esc(r.id)} ${r.hasHtml ? `· <a href="/reports/${r.id}/html/index.html" target="_blank">report</a>` : ''}${s ? ` · <a href="javascript:void 0" data-timing="${esc(r.id)}">⏱ time</a>` : ''}</small></div>`; }).join('') || '<p class="muted">No runs yet.</p>';
  $$('#runHistory [data-timing]').forEach((a) => a.addEventListener('click', () => openRunTiming(a.dataset.timing)));
};

/**
 * ⏱ Where the time went (speed plan, Phase 0, 2-Dec-2026): one run's time per kind of work, per module, its slowest
 * cases — and, compared with another run (e.g. the same cases with Speed-ups off), the change in time and every case
 * whose result is different (the speed-ups must not change any result).
 */
const TIME_ORDER = ['hiddenTimeouts', 'fixedSleeps', 'idleWaits', 'signIn', 'pageLoads', 'appWaits', 'setup', 'elementWaits', 'checks', 'actions', 'browser', 'other'];
const TIME_COLORS = { hiddenTimeouts: '#c0392b', fixedSleeps: '#e67e22', idleWaits: '#d35400', signIn: '#2e6fb7', pageLoads: '#16a3a3', appWaits: '#27ae60',
  setup: '#8e44ad', elementWaits: '#5d6d7e', checks: '#0f6e5e', actions: '#138a75', browser: '#95a5a6', other: '#cfd8dc' };
async function openRunTiming(runId, compareId = '') {
  let d;
  try { d = await api(`/api/run-timing?run=${encodeURIComponent(runId)}${compareId ? `&compare=${encodeURIComponent(compareId)}` : ''}`); } catch (e) { return toast(e.message, true); }
  const reports = await api('/api/reports').catch(() => []);
  const { run, compare, differences: diff } = d;
  const L = run.labels || {};
  const dur = (s) => fmtDur(Math.round(s || 0));
  const pct = (v, of) => (of ? `${Math.round((v / of) * 100)}%` : '');
  const how = (r) => (r.settings ? `speed ${r.settings.speed} · ${r.settings.browsers} browser(s) · speed-ups ${r.settings.speedups} · traces ${r.settings.trace}` : 'run before 2-Dec-2026 (speed, speed-ups not recorded)');
  const bar = (r) => `<div style="display:flex;height:14px;border-radius:7px;overflow:hidden;background:#eef1f3;margin:6px 0">${TIME_ORDER.filter((k) => r.buckets[k])
    .map((k) => `<div title="${esc(L[k] || k)}: ${dur(r.buckets[k])}" style="width:${(r.buckets[k] / Math.max(1, r.testSec)) * 100}%;background:${TIME_COLORS[k]}"></div>`).join('')}</div>`;
  const head = (r, label) => `<div><b>${esc(label)}</b> · ${esc(r.environment || '')} build <span class="mono">${esc(r.build || '?')}</span> · ${esc(r.phase || '')} · ${r.started ? fmtDate(r.started) : ''}
      <div class="muted" style="font-size:12.5px">Took <b>${dur(r.wallSec)}</b> from start to end · the ${r.tests} test(s) added up to ${dur(r.testSec)} · ${esc(how(r))}</div>${r.hasTiming ? bar(r) : ''}</div>`;
  const others = reports.filter((x) => x.id !== runId && x.summary && String(x.summary.environment || '').toUpperCase() === String(run.environment || '').toUpperCase());
  const rows = TIME_ORDER.filter((k) => run.buckets[k] || compare?.buckets?.[k]);
  const change = (a, b) => { if (!b) return ''; const c = Math.round(((a - b) / b) * 100); return `<span style="color:${c <= 0 ? 'var(--pass)' : 'var(--fail)'}">${c > 0 ? '+' : ''}${c}%</span>`; };
  const body = `
    ${head(run, 'This run')}
    ${compare ? head(compare, 'Compared with') : ''}
    ${!run.hasTiming ? '<p class="banner">This run is from before the timing report (2-Dec-2026): only its total time is known. Runs from now on show what the time was spent on.</p>' : `
    <table class="t" style="margin-top:8px"><thead><tr><th>Spent on</th><th>This run</th><th></th>${compare ? '<th>Compared run</th><th></th><th>Change</th>' : ''}</tr></thead><tbody>
      ${rows.map((k) => `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${TIME_COLORS[k]};margin-right:6px"></span>${esc(L[k] || k)}</td>
        <td>${dur(run.buckets[k])}</td><td class="muted">${pct(run.buckets[k] || 0, run.testSec)}</td>
        ${compare ? `<td>${dur(compare.buckets[k])}</td><td class="muted">${pct(compare.buckets[k] || 0, compare.testSec)}</td><td>${change(run.buckets[k] || 0, compare.buckets[k] || 0)}</td>` : ''}</tr>`).join('')}
    </tbody></table>`}
    ${diff ? `<h3>Before / after</h3>
      <p style="margin:0 0 6px">${diff.sameCases} case(s) in both runs: <b>${dur(diff.sameCasesSec.run)}</b> here, ${dur(diff.sameCasesSec.compare)} there${diff.sameCasesSec.compare ? ` (${change(diff.sameCasesSec.run, diff.sameCasesSec.compare)})` : ''}.
        ${diff.onlyInRun || diff.onlyInCompare ? `<span class="muted">${diff.onlyInRun} case(s) only in this run, ${diff.onlyInCompare} only in the other.</span>` : ''}</p>
      ${diff.changed.length ? `<div class="banner warn">⚠ ${diff.changed.length} case(s) have a different result. Speed-ups must not change a result: look at each one before relying on the faster run.</div>
        <table class="t"><tbody>${diff.changed.map((c) => `<tr><td class="cid">${esc(c.id)}</td><td>${esc(c.name || '')}</td><td>${esc(c.run)} here</td><td class="muted">${esc(c.compare)} there</td></tr>`).join('')}</tbody></table>`
        : diff.sameCases ? '<p>✓ Every case in both runs has the same result.</p>' : ''}` : ''}
    ${run.hasTiming && run.byModule.length ? `<h3>By module</h3><table class="t"><thead><tr><th>Module</th><th>Tests</th><th>Time</th><th>Biggest part</th></tr></thead><tbody>
      ${run.byModule.slice(0, 15).map((m) => { const top = Object.entries(m.buckets).sort((a, b) => b[1] - a[1])[0]; return `<tr><td>${esc(m.module)}</td><td>${m.tests}</td><td>${dur(m.sec)}</td><td class="muted">${top ? `${esc(L[top[0]] || top[0])} (${pct(top[1], m.sec)})` : ''}</td></tr>`; }).join('')}
    </tbody></table>` : ''}
    ${run.slowest.length ? `<h3>Slowest cases</h3><table class="t"><tbody>${run.slowest.map((t) => { const top = Object.entries(t.timing || {}).sort((a, b) => b[1] - a[1])[0];
      return `<tr><td class="cid">${esc(t.id || '')}</td><td>${esc(t.name || '')}</td><td>${dur(t.sec)}</td><td class="muted">${top ? `${esc(L[top[0]] || top[0])} ${dur(top[1])}` : ''}</td></tr>`; }).join('')}</tbody></table>` : ''}
    <label style="margin-top:12px">Compare with another run on ${esc(run.environment || 'this server')}<select id="timingCompare"><option value="">— none —</option>
      ${others.slice(0, 60).map((x) => `<option value="${esc(x.id)}" ${x.id === compareId ? 'selected' : ''}>${esc(fmtDate(x.summary.started))} · ${esc(x.summary.phase || '')} · ${x.summary.tests?.length ?? '?'} case(s)${x.summary.settings ? ` · speed-ups ${esc(x.summary.settings.speedups)}` : ''}</option>`).join('')}</select></label>`;
  openModal('⏱ Where the time went', body, { wide: true });
  $('#timingCompare')?.addEventListener('change', (e) => openRunTiming(runId, e.target.value));
}

/**
 * "Connect my computer" (2-Dec-2026): the tester's computers that run their runs (Test Lab Runner), a one-time code
 * to connect another, and Disconnect. after() redraws the caller once a computer connected or was disconnected.
 */
async function openConnectComputer(w, after) {
  const list = (rs) => rs.map((r) => `<div class="h"><div class="row"><b>💻 ${esc(r.name)}</b>
      <span class="tag ${r.online ? 'brand' : ''}">${r.online ? (r.busy ? 'running a test' : 'connected') : 'offline'}</span>
      ${r.sameCode ? '' : `<span class="tag warn" title="Code ${esc(r.commit)} there, ${esc(w.hubCommit)} here">other code: git pull there</span>`}
      <span class="spacer"></span><button type="button" class="btn btn-sm" data-pc-off="${r.id}" data-name="${esc(r.name)}">Disconnect</button></div>
      <small class="muted">${esc(r.platform || '')} · connected ${fmtDate(r.connectedAt)} · last seen ${fmtDate(r.lastSeen)}</small></div>`).join('')
    || '<p class="muted">No computer connected yet.</p>';
  openModal('Connect my computer', `
    <p style="margin-top:0">Your runs open their browser on <b>your own computer</b> when <b>Test Lab Runner</b> runs there. Results, failures, screenshots and reports come back here, where every tester sees the same cases and runs.</p>
    <h3>Your computers</h3><div class="history" id="pcList">${list(w.runners)}</div>
    <h3>Connect a computer</h3>
    <p class="muted" style="margin:0 0 8px">On that computer: the Test Lab folder with the same code as here (<code>git pull</code>; the first time also <code>npm install</code> and <code>npx playwright install</code>).</p>
    <button type="button" class="btn btn-primary" id="pcCode">Get a code</button><div id="pcCodeBox" style="margin-top:10px"></div>`, {});
  const bindOff = () => $$('#pcList [data-pc-off]').forEach((b) => b.addEventListener('click', async () => {
    const ok = await askConfirm({ title: `Disconnect ${b.dataset.name}?`, message: 'Its key stops working at once: runs no longer go to that computer. To use it again, connect it again with a new code.', confirmLabel: 'Disconnect', danger: true });
    if (!ok) return;
    try {
      await api(`/api/runners/${b.dataset.pcOff}`, {}, 'DELETE');
      toast(`${b.dataset.name} disconnected.`);
      const now = await api('/api/runners'); $('#pcList').innerHTML = list(now.runners); bindOff(); after?.();
    } catch (e) { toast(e.message, true); }
  }));
  bindOff();
  $('#pcCode').addEventListener('click', async () => {
    let c;
    try { c = await api('/api/runners/code', {}); } catch (e) { return toast(e.message, true); }
    const cmd = `npm run runner -- --hub ${c.hubAddress} --code ${c.code}`;
    $('#pcCodeBox').innerHTML = `<p style="margin:0 0 6px">In a terminal, in that computer's Test Lab folder, run (works once, for ${c.minutes} minutes):</p>
      <div class="row"><code class="mono" style="padding:6px 10px;border:1px solid var(--line);border-radius:6px;user-select:all">${esc(cmd)}</code><button type="button" class="btn btn-sm" id="pcCopy">Copy</button></div>
      <p class="muted" style="margin:6px 0 0" id="pcWait"><span class="pulse"></span> Waiting for the computer to connect … Keep that terminal open while you test; later, <code>npm run runner</code> is enough.</p>`;
    $('#pcCopy').addEventListener('click', () => navigator.clipboard?.writeText(cmd).then(() => toast('Copied.')).catch(() => toast('Select the line and copy it.', true)));
    const before = new Set(w.runners.map((r) => r.id));
    const until = Date.now() + c.minutes * 60_000;
    const look = setInterval(async () => {
      if (!$('#pcWait') || Date.now() > until) return clearInterval(look);
      const now = await api('/api/runners').catch(() => null);
      const fresh = now?.runners.find((r) => !before.has(r.id));
      if (!fresh) return;
      clearInterval(look);
      $('#pcList').innerHTML = list(now.runners); bindOff();
      $('#pcWait').innerHTML = `✓ <b>${esc(fresh.name)}</b> is connected. Your runs now open their browser there.`;
      toast(`${fresh.name} connected: your runs open there.`);
      after?.();
    }, 3000);
  });
}

