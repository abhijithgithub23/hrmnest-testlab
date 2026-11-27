// ------------------------------------------------------------------
// Runs — a simple screen:
//   1. Start: tick E2E / Smoke / Sanity / Regression → ▶ Run on the server
//      chosen in the top bar (US13 / US3 / Production).
//   2. Running now: several runs can go at once on different servers,
//      each in its own visible Chromium window.
//   3. Earlier runs.
// Only Active cases are offered (see Approvals); "Include cases not yet approved"
// makes a verification run. "Run as" picks one of your saved logins for each
// test account (Admin, Employee, Reporting Manager, HR, second organisation …).
// ------------------------------------------------------------------
const RUN_TYPES = [['e2e', 'E2E'], ['smoke', 'Smoke'], ['sanity', 'Sanity'], ['regression', 'Regression']];
const MAIN_ACCOUNTS = ['admin', 'employee'];   // always shown under "Run as"; the others are under "More accounts"
let runsTimer = null;

TL.views.runs = async (root) => {
  clearInterval(runsTimer);
  const cases = await automatedCases(true);   // fresh: states change on the Approvals screen
  const sel = { modules: new Set(), unticked: new Set(), q: '', verify: false };   // what is chosen below the types
  const allowedHere = (c) => TL.env !== 'PRODUCTION' || c.prodSafe;
  const inScope = (c) => allowedHere(c) && (sel.verify ? c.state !== 'retired' : c.state === 'active');
  const count = (p) => cases.filter((c) => c.phase === p && inScope(c)).length;
  const chosen = new Set(JSON.parse(localStorage.getItem('tl.runTypes') || '["smoke"]'));
  const notYetActive = cases.filter((c) => allowedHere(c) && c.state !== 'active' && c.state !== 'retired').length;

  root.innerHTML = `
    <div class="page-head"><div><h1>Runs</h1><p>Pick the server in the top bar, then choose testing types, modules and test cases, and press Run. You can start another run on a different server while one is going.</p></div></div>
    <section class="panel stack">
      <div class="row"><h2>Start a run on ${TL.env === 'PRODUCTION' ? '🔒 ' : ''}${esc(envName())}</h2><span class="muted">· build ${esc(currentBuild()?.build_number || 'detected during the run')}</span></div>
      <div><h3>1 · Testing types</h3><div class="row" id="types"></div></div>
      <div><h3>2 · Modules</h3><div class="row" id="modChips"></div></div>
      <div><div class="row"><h3 style="margin:0">3 · Test cases</h3><span class="spacer"></span>
          ${notYetActive ? `<label class="row" style="display:flex;gap:6px" title="Also runs cases that are not Active yet, to check them before approval. Their results are recorded like any other."><input type="checkbox" id="verify" style="width:auto"> Include ${notYetActive} case(s) not yet approved</label>` : ''}
          <input type="search" id="caseQ" placeholder="Search ID or name…" style="width:220px;padding:6px 10px"><label class="row" style="display:flex;gap:6px"><input type="checkbox" id="allCases" style="width:auto"> Select all</label></div>
        <div class="table-wrap" style="max-height:330px;margin-top:8px"><table class="t"><tbody id="caseRows"></tbody></table></div></div>
      <div><h3>4 · Run as</h3><div class="grid-2" id="runAs"></div>
        <details id="moreAccounts" style="margin-top:8px"><summary>More accounts <small class="muted">(Reporting Manager, HR, second organisation, QA organisation)</small></summary><div class="grid-2" id="runAsMore" style="margin-top:8px"></div></details></div>
      <div class="row"><button class="btn btn-primary" id="runGo" style="min-width:220px">▶ Run</button><small class="muted" id="runHint"></small></div>
      <div id="runWarn" class="stack" style="gap:4px"></div>
    </section>
    <section class="panel"><h2 style="margin-bottom:10px">Running now and recent</h2><div id="runCards" class="history"><p class="muted">Nothing started yet in this session.</p></div></section>
    <details class="panel"><summary><b>Earlier runs</b></summary><div id="runHistory" class="history" style="margin-top:10px;max-height:360px;overflow:auto"></div></details>`;

  const picked = () => $$('#types input:checked').map((i) => i.value);
  const ofTypes = () => cases.filter((c) => inScope(c) && picked().includes(c.phase));
  const visible = () => ofTypes().filter((c) => sel.modules.has(c.module) && (!sel.q || `${c.ids.join(' ')} ${c.name}`.toLowerCase().includes(sel.q)));
  const chosenCases = () => visible().filter((c) => !sel.unticked.has(c.id));
  const typeName = (p) => RUN_TYPES.find((x) => x[0] === p)?.[1] || p;

  const drawTypes = () => {
    const ticked = new Set(picked().length ? picked() : chosen);
    $('#types').innerHTML = RUN_TYPES.map(([k, l]) => `<label class="choice ${ticked.has(k) && count(k) ? 'on Pass' : ''}" style="${count(k) ? '' : 'opacity:.45;cursor:not-allowed'}">
        <input type="checkbox" value="${k}" ${ticked.has(k) && count(k) ? 'checked' : ''} ${count(k) ? '' : 'disabled'} style="width:auto;margin-right:6px">${l} <small class="muted">${count(k)}</small></label>`).join('');
    $$('#types input').forEach((i) => i.addEventListener('change', () => { i.closest('.choice').classList.toggle('on', i.checked); i.closest('.choice').classList.toggle('Pass', i.checked); sel.modules.clear(); drawModules(); drawCases(); }));
  };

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
        <td class="cid">${c.ids.map(esc).join('<br>')}</td><td>${esc(c.name)}</td><td><span class="tag">${esc(typeName(c.phase))}</span><span class="tag">${esc(c.module)}</span>${c.tags.includes('negative') ? '<span class="tag warn">Negative</span>' : ''}${c.writes ? '<span class="tag warn" title="Creates, edits and deletes its own PW records">Writes</span>' : ''}${stateTag(c.state)}</td></tr>`).join('')
      || '<tr><td class="empty">No cases for this choice.</td></tr>';
    $$('#caseRows input').forEach((b) => b.addEventListener('change', () => { b.checked ? sel.unticked.delete(b.dataset.id) : sel.unticked.add(b.dataset.id); updateHint(); }));
    $('#allCases').checked = list.length > 0 && list.every((c) => !sel.unticked.has(c.id));
    updateHint();
  };

  // ---------- Run as: one saved login per test account ----------
  const runAsKey = `tl.runAs.${TL.me.id}.${TL.env}`;
  const mine = ((await api('/api/testers')).find((t) => t.id === TL.me.id)?.accounts || []).filter((a) => a.environment === TL.env && a.check_status === 'ok');
  const saved = JSON.parse(localStorage.getItem(runAsKey) || '{}');
  const savedChoice = { ...(saved.runAs || {}) };
  if (saved.adminAccountId && !('admin' in savedChoice)) savedChoice.admin = saved.adminAccountId;
  if (saved.employeeAccountId && !('employee' in savedChoice)) savedChoice.employee = saved.employeeAccountId;
  const isAdmin = (a) => /\b(Admin|Owner)\b/.test(a.hrm_role);
  const free = (a, key) => !a.test_role || a.test_role === key;
  // The login marked "Used in runs as" this account; for Admin and Employee also the first fitting login, as before
  const defaultFor = (key) => mine.find((a) => a.test_role === key)
    || (key === 'admin' ? mine.find((a) => isAdmin(a) && free(a, 'admin')) : key === 'employee' ? mine.find((a) => !isAdmin(a) && free(a, 'employee')) : null);
  const choiceFor = (key) => {
    if (savedChoice[key] === '') return '';                                               // "not used" chosen earlier
    if (mine.some((a) => String(a.id) === String(savedChoice[key]))) return String(savedChoice[key]);
    return String(defaultFor(key)?.id || '');
  };
  const loginsFor = (key) => (key === 'admin' ? mine.filter((a) => isAdmin(a) || a.test_role === 'admin')
    : key === 'employee' ? mine.filter((a) => !isAdmin(a) || a.test_role === 'employee') : mine);
  const accountSelect = (role) => {
    const current = choiceFor(role.key);
    const list = loginsFor(role.key);
    const opts = (MAIN_ACCOUNTS.includes(role.key) ? '' : '<option value="">— not used —</option>')
      + list.map((a) => `<option value="${a.id}" ${String(a.id) === current ? 'selected' : ''}>${esc(a.username)} — ${esc(a.hrm_role)}${a.tenant ? ' · ' + esc(a.tenant) : ''}</option>`).join('');
    return `<label title="${esc(role.hint)}">Run as — ${esc(role.label)}<select data-role="${role.key}">${opts || `<option value="">no ${esc(role.label)} login saved</option>`}</select></label>`;
  };
  const roles = TL.accountRoles || [];
  if (mine.length) {
    $('#runAs').innerHTML = roles.filter((r) => MAIN_ACCOUNTS.includes(r.key)).map(accountSelect).join('');
    $('#runAsMore').innerHTML = roles.filter((r) => !MAIN_ACCOUNTS.includes(r.key)).map(accountSelect).join('')
      + '<p class="muted" style="grid-column:1/-1">Mark a login once under <a href="#/logins">My HRMNest logins → Used in runs as</a> and it is picked here by itself.</p>';
  } else {
    $('#runAs').innerHTML = `<p class="muted">No saved HRMNest login for ${esc(envName())}. <a href="#/logins">Add one once</a> — after that you just pick it here.</p>`;
    $('#moreAccounts').classList.add('hidden');
  }
  const runAsNow = () => Object.fromEntries($$('#runAs select, #runAsMore select').map((s) => [s.dataset.role, s.value ? Number(s.value) : '']));
  const remember = () => {
    const runAs = runAsNow();
    localStorage.setItem(runAsKey, JSON.stringify({ adminAccountId: runAs.admin || undefined, employeeAccountId: runAs.employee || undefined, runAs }));
  };
  $$('#runAs select, #runAsMore select').forEach((s) => s.addEventListener('change', () => { remember(); updateHint(); }));
  if (mine.length) remember();

  // ---------- what the chosen cases need ----------
  function updateHint() {
    const list = chosenCases();
    const n = list.length;
    $('#runGo').disabled = !n;
    $('#runGo').textContent = n ? `▶ Run ${n} case(s)` : '▶ Run';
    const mods = [...new Set(list.map((c) => c.module))];
    $('#runHint').textContent = n ? `${picked().map(typeName).join(' + ')} · ${mods.join(', ')} · a Chromium window will open` : 'Tick at least one testing type, module and case';
    localStorage.setItem('tl.runTypes', JSON.stringify(picked()));

    const warnings = [];
    const runAs = runAsNow();
    const label = (key) => roles.find((r) => r.key === key)?.label || key;
    // Accounts the chosen cases need besides the Admin
    const missing = [...new Set(list.flatMap((c) => c.needs || []))].filter((key) => !runAs[key]);
    if (missing.length) {
      warnings.push(`⚠ ${list.filter((c) => (c.needs || []).some((k) => missing.includes(k))).length} case(s) need a login for: <b>${missing.map((k) => esc(label(k))).join(', ')}</b>. Pick it under Run as, or those cases are skipped.`);
      if (missing.some((k) => !MAIN_ACCOUNTS.includes(k))) $('#moreAccounts').open = true;
    }
    // Cases that create, edit and delete records run only in approved organisations
    const writing = list.filter((c) => c.writes);
    if (writing.length) {
      const adminLogin = mine.find((a) => a.id === runAs.admin);
      const approved = String(TL.writesApproved || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      const ok = adminLogin?.tenant && approved.includes(`${TL.env}/${adminLogin.tenant}`.toLowerCase());
      warnings.push(ok
        ? `✎ ${writing.length} case(s) create, edit and delete their own "PW …" records in organisation <b>${esc(adminLogin.tenant)}</b> (approved for writes).`
        : `⚠ ${writing.length} case(s) create, edit and delete records. They run only in an organisation approved for writes (${esc(TL.writesApproved || 'none')}, see Settings)${adminLogin?.tenant ? `; your Admin login is in <b>${esc(adminLogin.tenant)}</b>` : ''}.`);
    }
    if (sel.verify && list.some((c) => c.state !== 'active')) warnings.push(`☑ Verification run: ${list.filter((c) => c.state !== 'active').length} case(s) are not Active yet.`);
    $('#runWarn').innerHTML = warnings.map((w) => `<small>${w}</small>`).join('');
  }

  $('#verify')?.addEventListener('change', (e) => { sel.verify = e.target.checked; sel.modules.clear(); drawTypes(); drawModules(); drawCases(); });
  $('#caseQ').addEventListener('input', (e) => { sel.q = e.target.value.trim().toLowerCase(); drawCases(); });
  $('#allCases').addEventListener('change', (e) => { visible().forEach((c) => (e.target.checked ? sel.unticked.delete(c.id) : sel.unticked.add(c.id))); drawCases(); });
  $('#runGo').addEventListener('click', () => {
    const ids = chosenCases().map((c) => c.id);
    const mods = [...new Set(chosenCases().map((c) => c.module))];
    startRun({ caseIds: ids, includeUnapproved: sel.verify, label: `${picked().map(typeName).join(' + ')} · ${mods.length > 2 ? mods.length + ' modules' : mods.join(', ')}${sel.verify ? ' (verification)' : ''}` });
  });
  drawTypes(); drawModules(); drawCases();

  const drawCards = async () => {
    if (!$('#runCards')) return clearInterval(runsTimer);   // left the screen
    const list = await api('/api/runs').catch(() => []);
    if (!list.length) return;
    $('#runCards').innerHTML = list.map((r) => {
      const p = r.progress; const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      const running = r.status === 'running';
      const t = r.summary?.totals;
      const problems = r.summary ? r.summary.tests.filter((x) => x.status === 'Failed' || (x.notes || []).length) : [];
      return `<div class="h">
        <div class="row"><b>${r.env === 'production' ? '🔒 ' : ''}${esc(r.envName)}</b><span class="tag brand">${esc(r.label)}</span>
          ${running ? '<span class="tag"><span class="pulse"></span>running</span>' : `<span class="tag ${r.status === 'passed' ? 'brand' : 'warn'}">${esc(r.status)}</span>`}
          <span class="spacer"></span><small class="muted">${esc(r.startedBy || '')} · ${fmtDate(r.started)}</small>
          ${running ? `<button class="btn btn-sm" data-stop="${esc(r.runId)}">Stop</button>` : ''}</div>
        <div class="meter" style="margin:6px 0"><div style="width:${running ? pct : 100}%"></div></div>
        <small>${p.done} of ${p.total} done · ✓ ${p.passed} · ✕ ${p.failed}${p.current ? ` · now: <span class="cid">${esc(p.current)}</span>` : ''}</small>
        ${t ? `<small>Build <b class="mono">${esc(r.summary.build)}</b> — ${t.passed} passed, ${t.failed} failed${t.knownDefects ? `, ${t.knownDefects} known defect(s)` : ''}, ${t.skipped} skipped · ${r.stored ?? 0} result(s) saved · <a href="/reports/${esc(r.runId)}/html/index.html" target="_blank">Full report ↗</a></small>` : ''}
        ${problems.length ? `<div class="history" style="margin-top:4px">${problems.map((x) => `<small>${x.knownDefect ? '◐' : x.status === 'Failed' ? '✕' : '!'} <span class="cid">${esc((x.ids || [x.id]).join(' '))}</span> ${esc(x.name)} — <span class="muted">${esc([x.failureType, ...(x.notes || [])].filter(Boolean).join(' · '))}</span> ${x.screenshot ? `<a href="/reports/${esc(r.runId)}/${esc(x.screenshot)}" target="_blank">screenshot</a>` : ''}</small>`).join('')}</div>` : ''}
      </div>`;
    }).join('');
    $$('[data-stop]').forEach((b) => b.addEventListener('click', () => api('/api/stop', { runId: b.dataset.stop }).then(drawCards)));
  };
  await drawCards();
  runsTimer = setInterval(drawCards, 2000);

  const reports = await api('/api/reports');
  $('#runHistory').innerHTML = reports.slice(0, 40).map((r) => { const s = r.summary; return `<div class="h"><div class="row"><b>${esc(s?.environment || '?')}</b><span class="mono">${esc(s?.build || '')}</span><span class="tag">${esc(s?.phase || '')}</span><span class="spacer"></span>
    ${s ? `<span class="tag ${s.totals.failed ? 'warn' : 'brand'}">${s.totals.passed}✓ ${s.totals.failed}✕ ${s.totals.knownDefects ? s.totals.knownDefects + '◐ ' : ''}${s.totals.skipped}–</span>` : ''}</div>
    <small class="muted">${s ? fmtDate(s.started) : esc(r.id)} ${r.hasHtml ? `· <a href="/reports/${r.id}/html/index.html" target="_blank">report</a>` : ''}</small></div>`; }).join('') || '<p class="muted">No runs yet.</p>';
};
