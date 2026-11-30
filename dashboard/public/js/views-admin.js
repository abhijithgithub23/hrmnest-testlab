// ------------------------------------------------------------------
// Administration: testers & users, roles & permissions, settings & audit.
// (The server checks every permission again — the page only hides buttons.)
// ------------------------------------------------------------------
/** Testers & Users. embedded = shown as a section of Settings & Audit (not a page of its own). */
TL.views.users = async (root, { embedded = false } = {}) => {
  const [users, { roles }] = await Promise.all([api('/api/users'), api('/api/roles')]);
  const report = await api('/api/report/tester').catch(() => null);
  const progress = new Map((report?.rows || []).map((r) => [r[0], r]));
  root.innerHTML = `
    ${embedded
    ? `<div class="panel"><div class="panel-head"><div><h2>Testers & Users</h2><small class="muted">Tick <b>Test Lab Admin</b> in a tester's Edit form to share your run privileges (speed, windows, browsers).</small></div><span class="spacer"></span>
      <button class="btn btn-primary btn-sm" id="newUser">+ Add user</button></div>`
    : `<div class="page-head"><div><h1>Testers & Users</h1><p>Every tester has their own login. Passwords are stored only as secure hashes.</p></div><span class="spacer"></span>
      <button class="btn btn-primary" id="newUser">+ Add user</button></div>
    <div class="panel">`}<div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Username</th><th>E-mail</th><th>Role</th><th>Status</th><th>Assigned</th><th>Executions</th><th>Retests</th><th>Last sign-in</th><th></th></tr></thead><tbody>
      ${users.map((u) => { const p = progress.get(u.name) || []; return `<tr><td><b>${esc(u.name)}</b></td><td class="mono">${esc(u.username)}</td><td>${esc(u.email)}</td><td><span class="tag brand">${esc(u.role)}</span>${u.testlab_admin ? '<span class="tag warn" title="Can choose run speed, visible windows and parallel browsers">Test Lab Admin</span>' : ''}</td>
        <td>${u.status === 'active' ? badge('Pass').replace('Pass', 'Active') : badge('Not Run').replace('Not Run', 'Inactive')}</td><td>${p[2] ?? 0}</td><td>${p[3] ?? 0}</td><td>${p[7] ?? 0}</td><td><small>${fmtDate(u.last_login)}</small></td>
        <td><button class="btn btn-sm edit" data-id="${u.id}">Edit</button></td></tr>`; }).join('')}
    </tbody></table></div></div>`;

  const form = (u) => openModal(u ? `Edit ${u.name}` : 'Add user', `
    <div class="grid-2"><label>Full name<input name="name" value="${esc(u?.name || '')}" required></label><label>E-mail<input type="email" name="email" value="${esc(u?.email || '')}" required></label>
    <label>Username<input name="username" value="${esc(u?.username || '')}" ${u ? 'disabled' : 'required'} pattern="[A-Za-z0-9._-]{3,40}"></label>
    <label>Role<select name="role_id">${options(roles, 'id', (r) => r.name, u?.role_id || roles.find((r) => r.name === 'Employee')?.id)}</select></label>
    <label>${u ? 'New password (leave empty to keep)' : 'Password'}<input type="password" name="password" autocomplete="new-password" ${u ? '' : 'required'} minlength="8"></label>
    ${u ? `<label>Status<select name="status"><option value="active" ${u.status === 'active' ? 'selected' : ''}>Active</option><option value="inactive" ${u.status !== 'active' ? 'selected' : ''}>Inactive (cannot sign in)</option></select></label>` : ''}</div>
    <label class="row" style="display:flex;gap:8px;align-items:center;margin-top:8px;${TL.me.isAdmin ? 'cursor:pointer' : 'opacity:.6'}" title="${TL.me.isAdmin ? '' : 'Only a Test Lab Admin can change this'}">
      <input type="checkbox" name="testlab_admin" style="width:auto" ${u?.testlab_admin ? 'checked' : ''} ${TL.me.isAdmin ? '' : 'disabled'}>
      <span><b>Test Lab Admin</b> <small class="muted">— can choose Show browser windows, Speed and Browsers at the same time on the Runs page</small></span></label>
    <p class="muted">Password: 8+ characters with letters and numbers. Share it with the tester privately; they can change it after signing in.</p>`, {
    submitLabel: u ? 'Save' : 'Add user', onSubmit: async (f) => {
      const body = { name: f.get('name'), email: f.get('email'), role_id: Number(f.get('role_id')) };
      if (f.get('password')) body.password = f.get('password');
      if (TL.me.isAdmin) body.testlab_admin = f.get('testlab_admin') === 'on';   // only an Admin sends it (the server checks again)
      if (u) { body.status = f.get('status'); await api(`/api/users/${u.id}`, body, 'PUT'); } else { body.username = f.get('username'); await api('/api/users', body); }
      toast('Saved.'); TL.users = (await api('/api/users')).filter((x) => x.status === 'active');
      if (u?.id === TL.me.id) await refreshMe();   // my own Test Lab Admin may have changed
      route();
    } });
  $('#newUser').addEventListener('click', () => form(null));
  $$('.edit', root).forEach((b) => b.addEventListener('click', () => form(users.find((u) => String(u.id) === b.dataset.id))));
};

TL.views.roles = async (root) => {
  const { roles, permissions } = await api('/api/roles');
  let selected = roles.find((r) => r.name === 'Employee') || roles[0];
  const draw = () => {
    root.innerHTML = `
      <div class="page-head"><div><h1>Roles & Permissions</h1><p>The same roles as HRMNest (Admin, Owner, HR, Employee, and any others your organisation uses). A tester gets the roles they hold in HRMNest on the selected server. Admin and Owner can do everything; tick what the other roles may do here.</p></div><span class="spacer"></span>
        <button class="btn btn-primary" id="newRole">+ New role</button></div>
      <div class="grid-2" style="grid-template-columns:280px 1fr">
        <div class="panel stack">${roles.map((r) => `<button class="btn ${r.id === selected.id ? 'btn-primary' : ''}" style="justify-content:space-between" data-role="${r.id}">${esc(r.name)} <small>${r.users} user(s)</small></button>`).join('')}</div>
        <div class="panel stack">
          <div class="row"><h2>${esc(selected.name)}</h2>${selected.is_system ? '<span class="tag">system role</span>' : ''}<span class="spacer"></span>
            ${!selected.is_system ? '<button class="btn btn-sm" id="delRole">Delete role</button>' : ''}</div>
          ${['Admin', 'Owner'].includes(selected.name) ? `<div class="banner">${esc(selected.name)} always has every permission, as in HRMNest.</div>` : ''}
          <div class="perm-list">${permissions.map((p) => `<label><input type="checkbox" value="${p.key}" ${selected.permissions.includes(p.key) ? 'checked' : ''} ${['Admin', 'Owner'].includes(selected.name) ? 'disabled' : ''}><span><b>${esc(p.label)}</b></span></label>`).join('')}</div>
          ${!['Admin', 'Owner'].includes(selected.name) ? '<div class="row"><span class="spacer"></span><button class="btn btn-primary" id="savePerms">Save permissions</button></div>' : ''}
        </div>
      </div>`;
    $$('[data-role]', root).forEach((b) => b.addEventListener('click', () => { selected = roles.find((r) => String(r.id) === b.dataset.role); draw(); }));
    $('#savePerms')?.addEventListener('click', async () => {
      const perms = $$('.perm-list input:checked', root).map((c) => c.value);
      try { await api(`/api/roles/${selected.id}/permissions`, { permissions: perms }, 'PUT'); selected.permissions = perms; toast(`Permissions saved for ${selected.name}. They apply at the user's next action.`); } catch (e) { toast(e.message, true); }
    });
    $('#delRole')?.addEventListener('click', () => openModal(`Delete role ${selected.name}?`, '<p>This removes the role. It is only possible when no user has this role.</p>', {
      submitLabel: 'Delete role', danger: true, onSubmit: async () => { await api(`/api/roles/${selected.id}`, undefined, 'DELETE'); toast('Role deleted.'); route(); } }));
    $('#newRole').addEventListener('click', () => openModal('New role', `<label>Role name<input name="name" required placeholder="e.g. Reporting Manager"></label><label>Description<input name="description"></label>
      <p class="muted">The new role starts with no permissions; tick them on the next screen.</p>`, {
      submitLabel: 'Create role', onSubmit: async (f) => { await api('/api/roles', Object.fromEntries(f)); toast('Role created.'); route(); } }));
  };
  draw();
};

// ---------- My HRMNest logins (open access) ----------
/** Saved logins grouped by server, then organisation (tester, 30-Nov-2026: "see whether the users are from the same tenant"). */
function savedByOrg(accounts, current = {}) {
  const groups = new Map();
  for (const a of accounts) {
    const key = `${a.environment}|${a.tenant || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => {
    const [env, org] = key.split('|');
    const admins = list.filter((a) => /\b(Owner|Admin)\b/.test(a.hrm_role || '')).length;
    // the organisation every run on this server uses (tester, 30-Nov-2026): one per server
    const cur = current[env] || {};
    const isCurrent = cur.tenant === org && (cur.chosen || (cur.options || []).length === 1);
    return `<div class="org-group ${isCurrent ? 'org-current' : ''}"><div class="row"><b>${esc(envName(env))}</b><span class="tag brand">organisation ${esc(org || 'not read')}</span>
        <small class="muted">${list.length} login(s) · ${admins} Admin/Owner · ${list.length - admins} other</small><span class="spacer"></span>
        ${isCurrent ? `<span class="tag ok" title="Every ${esc(envName(env))} run and retest signs in with this organisation's logins">★ Used for all ${esc(envName(env))} runs</span>`
    : `<button type="button" class="btn btn-sm" data-org="${esc(env)}|${esc(org)}">Use for all ${esc(envName(env))} runs</button>`}</div>
      ${list.map((a) => `<div class="row org-login"><span class="mono">${esc(a.username)}</span>${a.display_name ? `<small class="muted">${esc(a.display_name)}</small>` : ''}
        ${String(a.hrm_role || '').split(',').filter(Boolean).map((r) => `<span class="tag">${esc(r.trim())}</span>`).join('')}
        <span class="spacer"></span><small class="muted">checked ${fmtDate(a.checked_at)}</small><button class="btn btn-sm btn-ghost" data-del="${a.id}">Remove</button></div>`).join('')}</div>`;
  }).join('');
}

TL.views.logins = async (root) => {
  const testers = await api('/api/testers');
  const me = testers.find((t) => t.id === TL.me.id) || { accounts: [] };
  const current = await api('/api/current-org').catch(() => ({}));
  // a server whose saved logins are in several organisations, none chosen: runs there are refused until one is picked
  const undecided = Object.entries(current).filter(([, c]) => !c.tenant && c.options.length > 1).map(([e]) => envName(e));
  root.innerHTML = `
    <div class="page-head"><div><h1>My HRMNest logins</h1><p>Add the HRMNest username and password you use on each server — once. Test Lab signs in once to check it, then you just pick it under <b>Run as</b> on the Runs page.</p></div></div>
    <div class="grid-2">
      <form class="panel stack" id="addLogin">
        <h2>Add a login</h2>
        <label>Server<select name="environment">${['US13', 'US3', 'PRODUCTION'].map((e) => `<option value="${e}" ${e === TL.env ? 'selected' : ''}>${envName(e)}</option>`).join('')}</select></label>
        <label>HRMNest username (e-mail)<input name="username" required autocomplete="off"></label>
        <label>HRMNest password<input name="password" type="password" required autocomplete="new-password"></label>
        <label id="codeRow" class="hidden">Production run code<input name="runCode" type="password" autocomplete="off"></label>
        <p class="muted" style="font-size:12.5px">The password is stored encrypted on this computer and never shown again. Test Lab signs in to HRMNest only once to check it.</p>
        <p class="form-error" id="loginErr"></p>
        <button class="btn btn-primary" id="addBtn">Check and save</button>
      </form>
      <section class="panel stack">
        <h2>Saved logins <small class="muted">by server and organisation</small></h2>
        <p class="muted" style="margin:0;font-size:12.5px">Every run and retest on a server signs in with the logins of <b>one organisation</b> — the one marked ★. With logins in several organisations, press <b>Use for all runs</b> on the one you test in.</p>
        ${undecided.length ? `<div class="banner warn">⚠ Choose the organisation for ${esc(undecided.join(' and '))}: your logins there are in several organisations, so runs there wait until you pick one.</div>` : ''}
        ${me.accounts.length ? savedByOrg(me.accounts, current) : '<p class="muted">No logins yet. Add one for the server you test on.</p>'}
      </section>
    </div>
    <section class="panel stack">
      <h2 style="margin:0">Import several logins at once</h2>
      <p class="muted" style="margin:0">Each login is checked <b>once</b> with HRMNest and saved encrypted — the same as adding it by hand. Passwords stay on this computer; this page shows usernames, results and the <b>organisation</b> each login belongs to. US13 and US3 only (Production by hand, with the run code).</p>
      <div class="grid-2">
        <div class="stack"><b>Paste HRMNest welcome e-mails</b>
          <textarea id="mailText" style="min-height:130px" placeholder="Dear …,&#10;URL : https://us3-test.hrmnest.com/app&#10;Username : …&#10;Password : …&#10;&#10;(paste as many e-mails as you like)" autocomplete="off" spellcheck="false"></textarea>
          <small class="muted">The server comes from each e-mail's URL. The pasted text is not stored; the box is cleared when you press Save all.</small>
          <div><button type="button" class="btn btn-primary" id="importMails">⬇ Save all</button></div></div>
        <div class="stack"><b>…or take them from .env</b>
          <small class="muted">The logins runs already use: <span class="mono">US3_ADMIN_USER</span> + <span class="mono">US3_ADMIN_PASSWORD</span>, <span class="mono">US3_EMPLOYEE_…</span>, <span class="mono">US13_…</span>, extra ones <span class="mono">_2_</span>…<span class="mono">_6_</span>.</small>
          <div><button type="button" class="btn" id="importEnv">⬇ Import from .env</button></div></div>
      </div>
      <div id="importBox"></div></section>
    <section class="panel stack" id="knownBox"></section>
    <details class="panel"><summary><b>All testers</b> <small class="muted">(${testers.length})</small></summary>
      <div class="table-wrap" style="margin-top:10px"><table class="t"><thead><tr><th>Tester</th><th>Server</th><th>Organisation</th><th>HRMNest username</th><th>HRMNest roles</th></tr></thead><tbody>
      ${testers.flatMap((t) => (t.accounts.length ? t.accounts : [{ environment: '—', username: '—', hrm_role: '' }]).map((a) => `<tr><td>${esc(t.name)}</td><td>${esc(a.environment === '—' ? '—' : envName(a.environment))}</td><td>${esc(a.tenant || '—')}</td><td class="mono">${esc(a.username)}</td><td>${esc(a.hrm_role || '—')}</td></tr>`)).join('')}
      </tbody></table></div></details>`;

  const envSel = $('[name=environment]', root);
  const showCode = () => $('#codeRow').classList.toggle('hidden', envSel.value !== 'PRODUCTION');
  envSel.addEventListener('change', showCode); showCode();
  $('#addLogin').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#loginErr').textContent = '';
    const btn = $('#addBtn'); btn.disabled = true; btn.textContent = 'Checking with HRMNest… (20 s, up to 3 min when HRMNest is slow)';
    try {
      const r = await api(`/api/testers/${TL.me.id}/accounts`, Object.fromEntries(new FormData(e.target)));
      toast(r.message); await refreshMe(); route();
    } catch (err) { $('#loginErr').textContent = err.message; }
    finally { btn.disabled = false; btn.textContent = 'Check and save'; }
  });
  $$('[data-org]', root).forEach((b) => b.addEventListener('click', async () => {
    const [environment, tenant] = b.dataset.org.split('|');
    try { await api('/api/current-org', { environment, tenant }, 'PUT'); toast(`Every ${envName(environment)} run and retest now uses organisation ${tenant}.`); route(); }
    catch (err) { toast(err.message, true); }
  }));
  $$('[data-del]', root).forEach((b) => b.addEventListener('click', async () => {
    await api(`/api/testers/${TL.me.id}/accounts/${b.dataset.del}`, undefined, 'DELETE'); toast('Login removed.'); await refreshMe(); route();
  }));

  // ---- known test accounts not saved yet: "Add" fills in the server and username, the tester types only the password ----
  const drawKnown = async () => {
    const k = await api('/api/known-accounts').catch(() => ({ accounts: [] }));
    const byEnv = ['US13', 'US3', 'PRODUCTION'].map((e) => [e, k.accounts.filter((a) => a.environment === e)]);
    $('#knownBox').innerHTML = `
      <h2>Known test accounts you have not saved yet <small class="muted">(${k.accounts.length})</small></h2>
      <p class="muted" style="margin:0">Usernames only — press <b>Add</b>, then type the password above. Test Lab signs in once to check each login; logins in the <b>same organisation</b> work together in a run.</p>
      ${byEnv.map(([e, list]) => `<div><h3 style="margin:8px 0 4px">${esc(envName(e))} <small class="muted">· ${list.length}</small></h3>
        ${list.length ? `<div class="table-wrap"><table class="t"><tbody>${list.map((a) => `<tr>
          <td>${esc(a.name || '—')}</td><td class="mono">${esc(a.username)}</td><td><small class="muted">${esc([a.organisation && `organisation ${a.organisation}`, a.note].filter(Boolean).join(' · '))}</small></td>
          <td style="white-space:nowrap;text-align:right"><button type="button" class="btn btn-sm btn-primary" data-pick="${esc(e)}|${esc(a.username)}">Add</button>
            ${/^saved by /.test(a.note) ? '' : `<button type="button" class="btn btn-sm btn-ghost" title="Remove from the known list" data-forget="${esc(e)}|${esc(a.username)}">✕</button>`}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="muted" style="margin:0">${e === 'PRODUCTION' ? 'None — only your own Production login, saved with the Production run code.' : 'All saved.'}</p>`}</div>`).join('')}
      <details><summary class="muted">+ Add a username to this list</summary>
        <form class="row" id="knownForm" style="margin-top:8px;flex-wrap:wrap">
          <select name="environment">${['US13', 'US3', 'PRODUCTION'].map((e) => `<option value="${e}">${envName(e)}</option>`).join('')}</select>
          <input name="username" placeholder="HRMNest username (e-mail)" required style="flex:1;min-width:220px">
          <input name="name" placeholder="Name (optional)" style="width:160px">
          <button class="btn btn-sm">Add to list</button></form>
        <small class="muted">Usernames only — never a password. The list stays on this computer (not in git).</small></details>`;
    $$('[data-pick]').forEach((b) => b.addEventListener('click', () => {
      const [env, username] = b.dataset.pick.split('|');
      const form = $('#addLogin'); form.elements.environment.value = env; showCode();
      form.elements.username.value = username; form.elements.password.value = '';
      form.scrollIntoView({ block: 'center' }); form.elements.password.focus();
      toast(`${username} on ${envName(env)} — type its password, then Check and save.`);
    }));
    $$('[data-forget]').forEach((b) => b.addEventListener('click', async () => {
      const [environment, username] = b.dataset.forget.split('|');
      await api(`/api/known-accounts?${new URLSearchParams({ environment, username })}`, undefined, 'DELETE'); toast('Removed from the known list.'); drawKnown();
    }));
    $('#knownForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('/api/known-accounts', Object.fromEntries(new FormData(e.target))); toast('Added to the known list.'); drawKnown(); } catch (err) { toast(err.message, true); }
    });
  };
  drawKnown();

  // ---- import from .env: Test Lab reads it on this click, checks each login once; progress by username ----
  const ICON = { waiting: '⏳', checking: '🔄', saved: '✅', 'already saved': '✔', 'not saved': '❌', 'server down': '⚠', skipped: '⏭' };
  let polling = null;
  const drawImport = (job) => {
    if (!job || job.status === 'none') { $('#importBox').innerHTML = ''; return; }
    const n = (s) => job.items.filter((x) => x.status === s).length;
    $('#importBox').innerHTML = job.items.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Result</th><th>Server</th><th>Username</th><th>Organisation</th><th>From</th><th>Details</th></tr></thead><tbody>${job.items.map((x) => `<tr>
        <td>${ICON[x.status] || ''} <b>${esc(x.status)}</b></td><td>${esc(x.environment === '—' ? '—' : envName(x.environment))}</td><td class="mono">${esc(x.username)}</td>
        <td>${x.organisation ? `<span class="tag brand">${esc(x.organisation)}</span>` : '<span class="muted">—</span>'}</td>
        <td><small class="muted">${esc([x.from, x.role].filter(Boolean).join(' · '))}</small></td><td><small>${esc(x.message)}</small></td></tr>`).join('')}</tbody></table></div>
      <p class="muted" style="margin:6px 0 0">${job.status === 'running' ? 'Checking one login at a time (20 s each, longer when HRMNest is slow)…' : `Done: ${n('saved')} saved, ${n('already saved')} already saved, ${n('not saved') + n('server down') + n('skipped')} not saved.`}</p>`
      : '<p class="muted">No US13 or US3 login pairs were found in .env.</p>';
  };
  const poll = async () => {
    const job = await api(`/api/testers/${TL.me.id}/import-env`).catch(() => null);
    if (!$('#importBox')) { clearInterval(polling); return; }      // the tester left the page
    drawImport(job);
    // when an import THIS page was following finishes with new logins, show them (once: the reloaded page only shows the result)
    if (job?.status !== 'running') {
      const wasFollowing = polling !== null;
      clearInterval(polling); polling = null;
      if (wasFollowing && job?.items?.some((x) => x.status === 'saved')) { await refreshMe(); route(); }
    }
  };
  $('#importEnv').addEventListener('click', async () => {
    try { drawImport(await api(`/api/testers/${TL.me.id}/import-env`, {})); clearInterval(polling); polling = setInterval(poll, 3000); }
    catch (err) { toast(err.message, true); }
  });
  $('#importMails').addEventListener('click', async () => {
    const text = $('#mailText').value;
    if (!text.trim()) { toast('Paste the welcome e-mails first.', true); return; }
    try {
      const job = await api(`/api/testers/${TL.me.id}/import-mails`, { text });
      $('#mailText').value = '';                                    // the pasted passwords do not stay on the page
      drawImport(job); clearInterval(polling); polling = setInterval(poll, 3000);
    } catch (err) { toast(err.message, true); }
  });
  poll();
};

// ---------- My ADO connection (each tester's own; tester's decisions, 30-Nov-2026) ----------
// A Personal Access Token, checked once with ADO, stored encrypted, never shown again.
// The tester also chooses the area path their new bugs go to.
TL.views.ado = async (root) => {
  const d = await api('/api/ado/connection');
  const c = d.connection;
  root.innerHTML = `
    <div class="page-head"><div><h1>My ADO connection</h1><p>Connect your own Azure DevOps account once. Test Lab then pushes your bugs to ADO under your name: state <b>${esc(d.pushedState)}</b>, tag <b>${esc(d.tag)}</b>, not assigned to anyone.</p></div></div>
    <div class="grid-2">
      ${c ? `<section class="panel stack">
        <h2>${c.status === 'ok' ? '🔗 Connected' : '⚠ ADO refused your token'}</h2>
        ${c.status !== 'ok' ? `<div class="banner warn">${esc(c.message)} Paste a new token to connect again.</div>` : ''}
        <div class="field"><span>ADO user</span><b>${esc(c.name || '—')}</b></div>
        <div class="field"><span>Project</span><a href="${esc(c.projectUrl)}" target="_blank" rel="noopener">${esc(c.project)} ↗</a></div>
        <div class="field"><span>Last checked</span><span>${fmtDate(c.checkedAt)}</span></div>
        <label>Area path for your new bugs<select id="adoArea"><option value="">Loading the area paths from ADO…</option></select></label>
        <small class="muted" id="areaNote">${c.areaPath ? '' : 'Choose where your bugs go in ADO before you push any.'}</small>
        ${c.warnings.map((w) => `<div class="banner warn">⚠ ${esc(w)}</div>`).join('')}
        <div class="row"><button class="btn btn-primary" id="saveArea">Save area path</button><span class="spacer"></span>
          <button class="btn" id="recheck">Check again</button><button class="btn btn-ghost" id="disconnect">Disconnect</button></div>
      </section>` : ''}
      <form class="panel stack" id="adoForm">
        <h2>${c ? 'Use a new token' : 'Connect'}</h2>
        <label>ADO project address<input name="projectUrl" required value="${esc(c?.projectUrl || d.defaultUrl)}"></label>
        <label>Personal access token<input name="token" type="password" required autocomplete="off"></label>
        <details><summary class="muted">How do I create a token?</summary><ol class="muted" style="font-size:13px;margin:6px 0 0 18px">
          <li>Open <a href="${esc(c?.projectUrl || d.defaultUrl)}" target="_blank" rel="noopener">ADO</a> and click your profile picture or the user-settings icon at the top right.</li>
          <li>Choose <b>Personal access tokens</b> (on some versions under <b>Security</b>), then <b>+ New Token</b>.</li>
          <li>Name it <b>Test Lab</b> and pick an expiry date. Under <b>Scopes</b> choose <b>Custom defined</b> → <b>Work Items: Read &amp; write</b>, nothing else.</li>
          <li>Create it, copy the token and paste it here. ADO shows it only once.</li></ol></details>
        <p class="muted" style="font-size:12.5px">The token is checked once with ADO, stored encrypted on this computer and never shown again. Every tester connects their own.</p>
        <p class="form-error" id="adoErr"></p>
        <button class="btn btn-primary" id="adoBtn">Check and save</button>
      </form>
    </div>`;

  // area paths, read live from ADO
  if (c) {
    const sel = $('#adoArea');
    api('/api/ado/areas').then((r) => {
      sel.innerHTML = `<option value="">— choose —</option>${r.areas.map((a) => `<option ${a === c.areaPath ? 'selected' : ''}>${esc(a)}</option>`).join('')}`;
    }).catch((err) => {
      sel.innerHTML = c.areaPath ? `<option selected>${esc(c.areaPath)}</option>` : '<option value="">—</option>';
      $('#areaNote').textContent = `Could not load the area paths from ADO: ${err.message}`;
    });
    $('#saveArea').addEventListener('click', async () => {
      if (!sel.value) return toast('Choose an area path.', true);
      try { await api('/api/ado/connection/area', { areaPath: sel.value }, 'PUT'); toast(`Your new bugs go to ${sel.value}.`); route(); } catch (err) { toast(err.message, true); }
    });
    $('#recheck').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Checking with ADO…';
      try { await api('/api/ado/connection', { projectUrl: c.projectUrl }); toast('ADO accepted your token.'); } catch (err) { toast(err.message, true); }
      route();
    });
    $('#disconnect').addEventListener('click', () => openModal('Disconnect ADO?', '<p>Your token is removed from Test Lab. Bugs you already pushed stay linked to ADO.</p>', {
      submitLabel: 'Disconnect', danger: true, onSubmit: async () => { await api('/api/ado/connection', undefined, 'DELETE'); toast('ADO disconnected.'); route(); } }));
  }
  $('#adoForm').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#adoErr').textContent = '';
    const btn = $('#adoBtn'); btn.disabled = true; btn.textContent = 'Checking with ADO…';
    try {
      const r = await api('/api/ado/connection', Object.fromEntries(new FormData(e.target)));
      toast(`Connected as ${r.connection.name || 'you'}. Now choose the area path for your bugs.`); route();
    } catch (err) { $('#adoErr').textContent = err.message; }
    finally { btn.disabled = false; btn.textContent = 'Check and save'; }
  });
};

TL.views.settings = async (root) => {
  const settings = can('settings.manage') ? await api('/api/settings') : null;
  const audit = can('audit.view') ? await api('/api/audit?limit=300') : [];
  const server = await api('/api/server-info').catch(() => null);
  const labels = { 'ado.url': 'ADO project address (filled in when a tester connects)', 'ado.state.pushed': 'ADO state of a bug pushed from Test Lab', 'ado.state.verified': 'ADO state when a retest passes (Verified)', 'ado.sync.minutes': 'Sync testers\' pushed bugs from ADO every … minutes (0 = only with "Sync now")', 'ado.states.readyForRetest': 'ADO states meaning "ready for retest"', 'ado.states.verified': 'ADO states meaning "verified / closed"', 'ado.states.reopened': 'ADO states meaning "reopened / active"', 'ado.field.module': 'ADO field used as Module', 'ado.field.build': 'ADO field used as Build' };
  const showUsers = can('users.manage') && (TL.me.mode !== 'open' || TL.me.isAdmin);
  root.innerHTML = `
    <div class="page-head"><div><h1>Settings & Audit</h1><p>Testers and their privileges, ADO mapping used by the retest queue, and the history of important changes.</p></div></div>
    ${showUsers ? '<div id="settingsUsers"></div>' : ''}
    ${settings ? `<form class="panel stack" id="networkForm"><h2>Who can open Test Lab</h2>
      <label>Share Test Lab on the network
        <select name="network.share"><option value="off" ${settings['network.share'] !== 'on' ? 'selected' : ''}>Off — only this computer can open Test Lab</option><option value="on" ${settings['network.share'] === 'on' ? 'selected' : ''}>On — other computers on the network can open it</option></select>
        <small class="muted">${server ? `Now: ${server.shared ? `<b>shared on the network</b> (${esc(server.host)})` : '<b>this computer only</b>'}. ` : ''}A change takes effect when Test Lab is restarted. When shared, anyone who can open Test Lab can start runs with the saved HRMNest logins.</small></label>
      <div class="row"><span class="spacer"></span><button class="btn btn-primary">Save</button></div></form>` : ''}
    ${settings ? `<form class="panel stack" id="settingsForm"><h2>Azure DevOps mapping</h2>
      <div class="banner">🔗 <div>Every tester connects their own ADO in <a href="#/ado">My ADO connection</a>. These values decide how bugs are pushed to ADO and read back. Separate several states with commas.</div></div>
      ${Object.entries(labels).map(([k, l]) => `<label>${l}<input name="${k}" value="${esc(settings[k] || '')}"></label>`).join('')}
      <div class="row"><span class="spacer"></span><button class="btn btn-primary">Save settings</button></div></form>` : ''}
    ${can('audit.view') ? `<div class="panel"><div class="panel-head"><h2>Audit history</h2><small class="muted">latest ${audit.length}</small></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Object</th><th>Details</th></tr></thead><tbody>
      ${audit.map((a) => `<tr><td><small>${fmtDate(a.at)}</small></td><td>${esc(a.user_name)}</td><td class="mono">${esc(a.action)}</td><td>${esc(a.object_type)} ${esc(a.object_id)}</td><td class="wrap"><small class="mono">${esc((a.details || '').slice(0, 220))}</small></td></tr>`).join('')}
      </tbody></table></div></div>` : ''}`;
  if (showUsers) await TL.views.users($('#settingsUsers'), { embedded: true });
  $('#settingsForm')?.addEventListener('submit', async (e) => { e.preventDefault(); try { await api('/api/settings', Object.fromEntries(new FormData(e.target)), 'PUT'); toast('Settings saved.'); } catch (err) { toast(err.message, true); } });
  $('#networkForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const values = Object.fromEntries(new FormData(e.target));
      await api('/api/settings', values, 'PUT');
      toast(values['network.share'] === (server?.shared ? 'on' : 'off') ? 'Saved.' : 'Saved. Restart Test Lab for the network setting to take effect.');
    } catch (err) { toast(err.message, true); }
  });
};
