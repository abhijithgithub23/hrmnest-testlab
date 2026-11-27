// ------------------------------------------------------------------
// Administration: testers & users, roles & permissions, settings & audit.
// (The server checks every permission again — the page only hides buttons.)
// ------------------------------------------------------------------
TL.views.users = async (root) => {
  const [users, { roles }] = await Promise.all([api('/api/users'), api('/api/roles')]);
  const report = await api('/api/report/tester').catch(() => null);
  const progress = new Map((report?.rows || []).map((r) => [r[0], r]));
  root.innerHTML = `
    <div class="page-head"><div><h1>Testers & Users</h1><p>Every tester has their own login. Passwords are stored only as secure hashes.</p></div><span class="spacer"></span>
      <button class="btn btn-primary" id="newUser">+ Add user</button></div>
    <div class="panel"><div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Username</th><th>E-mail</th><th>Role</th><th>Status</th><th>Assigned</th><th>Executions</th><th>Retests</th><th>Last sign-in</th><th></th></tr></thead><tbody>
      ${users.map((u) => { const p = progress.get(u.name) || []; return `<tr><td><b>${esc(u.name)}</b></td><td class="mono">${esc(u.username)}</td><td>${esc(u.email)}</td><td><span class="tag brand">${esc(u.role)}</span></td>
        <td>${u.status === 'active' ? badge('Pass').replace('Pass', 'Active') : badge('Not Run').replace('Not Run', 'Inactive')}</td><td>${p[2] ?? 0}</td><td>${p[3] ?? 0}</td><td>${p[7] ?? 0}</td><td><small>${fmtDate(u.last_login)}</small></td>
        <td><button class="btn btn-sm edit" data-id="${u.id}">Edit</button></td></tr>`; }).join('')}
    </tbody></table></div></div>`;

  const form = (u) => openModal(u ? `Edit ${u.name}` : 'Add user', `
    <div class="grid-2"><label>Full name<input name="name" value="${esc(u?.name || '')}" required></label><label>E-mail<input type="email" name="email" value="${esc(u?.email || '')}" required></label>
    <label>Username<input name="username" value="${esc(u?.username || '')}" ${u ? 'disabled' : 'required'} pattern="[A-Za-z0-9._-]{3,40}"></label>
    <label>Role<select name="role_id">${options(roles, 'id', (r) => r.name, u?.role_id || roles.find((r) => r.name === 'Employee')?.id)}</select></label>
    <label>${u ? 'New password (leave empty to keep)' : 'Password'}<input type="password" name="password" autocomplete="new-password" ${u ? '' : 'required'} minlength="8"></label>
    ${u ? `<label>Status<select name="status"><option value="active" ${u.status === 'active' ? 'selected' : ''}>Active</option><option value="inactive" ${u.status !== 'active' ? 'selected' : ''}>Inactive (cannot sign in)</option></select></label>` : ''}</div>
    <p class="muted">Password: 8+ characters with letters and numbers. Share it with the tester privately; they can change it after signing in.</p>`, {
    submitLabel: u ? 'Save' : 'Add user', onSubmit: async (f) => {
      const body = { name: f.get('name'), email: f.get('email'), role_id: Number(f.get('role_id')) };
      if (f.get('password')) body.password = f.get('password');
      if (u) { body.status = f.get('status'); await api(`/api/users/${u.id}`, body, 'PUT'); } else { body.username = f.get('username'); await api('/api/users', body); }
      toast('Saved.'); TL.users = (await api('/api/users')).filter((x) => x.status === 'active'); route();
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
// Also where the test accounts are set up: each saved login can be marked
// "Used in runs as" Admin, Employee, Reporting Manager, HR, second organisation …
// (config/accountRoles.js); the Runs page then picks it by itself.
TL.views.logins = async (root) => {
  const testers = await api('/api/testers');
  await automatedCases();   // loads the list of test accounts
  const roles = TL.accountRoles || [];
  const me = testers.find((t) => t.id === TL.me.id) || { accounts: [] };
  const here = me.accounts.filter((a) => a.environment === TL.env && a.check_status === 'ok');
  const isAdmin = (a) => /\b(Admin|Owner)\b/.test(a.hrm_role);
  // The login each account uses on this server: the marked one; for Admin / Employee the first fitting one, as the Runs page does
  const loginFor = (key) => here.find((a) => a.test_role === key)
    || (key === 'admin' ? here.find((a) => isAdmin(a) && !a.test_role) : key === 'employee' ? here.find((a) => !isAdmin(a) && !a.test_role) : null);
  const roleOptions = (current, empty) => `<option value="">${empty}</option>` + roles.map((r) => `<option value="${r.key}" ${r.key === current ? 'selected' : ''}>${esc(r.label)}</option>`).join('');

  root.innerHTML = `
    <div class="page-head"><div><h1>My HRMNest logins</h1><p>Add the HRMNest username and password you use on each server — once. Test Lab signs in once to check it, then you just pick it under <b>Run as</b> on the Runs page.</p></div></div>
    <section class="panel stack">
      <div class="row"><h2>Test accounts on ${esc(envName())}</h2><span class="spacer"></span><small class="muted">Switch the server in the top bar to see the others.</small></div>
      <p class="muted" style="font-size:12.5px">Automated runs sign in as these accounts. Tests that need an account you have not set are skipped, with the reason in the report.</p>
      <div class="table-wrap"><table class="t"><thead><tr><th>Account</th><th>What it is for</th><th>Login</th><th>Organisation</th><th></th></tr></thead><tbody>
      ${roles.map((r) => { const a = loginFor(r.key); return `<tr><td><b>${esc(r.label)}</b></td><td><small class="muted">${esc(r.hint)}</small></td>
        <td>${a ? `<span class="mono">${esc(a.username)}</span>${a.test_role === r.key ? '' : ' <small class="muted">(picked by default)</small>'}` : '<span class="muted">not set</span>'}</td>
        <td>${a?.tenant ? esc(a.tenant) : '—'}</td>
        <td>${a ? '' : `<button type="button" class="btn btn-sm" data-set-role="${r.key}">Add…</button>`}</td></tr>`; }).join('')}
      </tbody></table></div>
    </section>
    <div class="grid-2">
      <form class="panel stack" id="addLogin">
        <h2>Add a login</h2>
        <label>Server<select name="environment">${['US13', 'US3', 'PRODUCTION'].map((e) => `<option value="${e}" ${e === TL.env ? 'selected' : ''}>${envName(e)}</option>`).join('')}</select></label>
        <label>HRMNest username (e-mail)<input name="username" required autocomplete="off"></label>
        <label>HRMNest password<input name="password" type="password" required autocomplete="new-password"></label>
        <label>Used in runs as <small class="muted">(optional)</small><select name="test_role">${roleOptions('', '— decide later —')}</select></label>
        <label id="codeRow" class="hidden">Production run code<input name="runCode" type="password" autocomplete="off"></label>
        <p class="muted" style="font-size:12.5px">The password is stored encrypted on this computer and never shown again. Test Lab signs in to HRMNest only once to check it.</p>
        <p class="form-error" id="loginErr"></p>
        <button class="btn btn-primary" id="addBtn">Check and save</button>
      </form>
      <section class="panel stack">
        <h2>Saved logins</h2>
        ${me.accounts.length ? me.accounts.map((a) => `
          <div class="h" style="border:1px solid var(--line);border-radius:11px;padding:10px 12px">
            <div class="row"><b>${esc(envName(a.environment))}</b><span class="mono">${esc(a.username)}</span><span class="spacer"></span><button class="btn btn-sm btn-ghost" data-del="${a.id}">Remove</button></div>
            <div class="row" style="margin-top:4px">${String(a.hrm_role || '').split(',').filter(Boolean).map((r) => `<span class="tag brand">${esc(r.trim())}</span>`).join('')}${a.tenant ? `<small class="muted">organisation ${esc(a.tenant)}</small>` : ''}</div>
            <label class="row" style="display:flex;gap:8px;margin-top:6px"><small class="muted">Used in runs as</small><select data-test-role="${a.id}" style="width:auto;padding:4px 8px">${roleOptions(a.test_role, '— not set —')}</select></label>
            <small class="muted">Checked ${fmtDate(a.checked_at)}</small></div>`).join('') : '<p class="muted">No logins yet. Add one for the server you test on.</p>'}
      </section>
    </div>
    <details class="panel"><summary><b>All testers</b> <small class="muted">(${testers.length})</small></summary>
      <div class="table-wrap" style="margin-top:10px"><table class="t"><thead><tr><th>Tester</th><th>Server</th><th>HRMNest username</th><th>HRMNest roles</th></tr></thead><tbody>
      ${testers.flatMap((t) => (t.accounts.length ? t.accounts : [{ environment: '—', username: '—', hrm_role: '' }]).map((a) => `<tr><td>${esc(t.name)}</td><td>${esc(a.environment === '—' ? '—' : envName(a.environment))}</td><td class="mono">${esc(a.username)}</td><td>${esc(a.hrm_role || '—')}</td></tr>`)).join('')}
      </tbody></table></div></details>`;

  const envSel = $('[name=environment]', root);
  const showCode = () => $('#codeRow').classList.toggle('hidden', envSel.value !== 'PRODUCTION');
  envSel.addEventListener('change', showCode); showCode();
  $('#addLogin').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#loginErr').textContent = '';
    const btn = $('#addBtn'); btn.disabled = true; btn.textContent = 'Checking with HRMNest… (about 20 seconds)';
    try {
      const r = await api(`/api/testers/${TL.me.id}/accounts`, Object.fromEntries(new FormData(e.target)));
      toast(r.message); await refreshMe(); route();
    } catch (err) { $('#loginErr').textContent = err.message; }
    finally { btn.disabled = false; btn.textContent = 'Check and save'; }
  });
  $$('[data-del]', root).forEach((b) => b.addEventListener('click', async () => {
    await api(`/api/testers/${TL.me.id}/accounts/${b.dataset.del}`, undefined, 'DELETE'); toast('Login removed.'); await refreshMe(); route();
  }));
  // Change which account a saved login plays (no password needed)
  $$('[data-test-role]', root).forEach((s) => s.addEventListener('change', async () => {
    try {
      await api(`/api/testers/${TL.me.id}/accounts/${s.dataset.testRole}`, { test_role: s.value }, 'PUT');
      toast(s.value ? `Runs now use this login as ${roles.find((r) => r.key === s.value)?.label}.` : 'This login is no longer marked for an account.');
      route();
    } catch (err) { toast(err.message, true); }
  }));
  // "Add…" in the accounts table: fill the form for that account
  $$('[data-set-role]', root).forEach((b) => b.addEventListener('click', () => {
    $('[name=test_role]', root).value = b.dataset.setRole;
    $('[name=environment]', root).value = TL.env; showCode();
    $('[name=username]', root).focus();
  }));
};

TL.views.settings = async (root) => {
  const settings = can('settings.manage') ? await api('/api/settings') : null;
  const audit = can('audit.view') ? await api('/api/audit?limit=300') : [];
  const server = await api('/api/server-info').catch(() => null);
  const labels = { 'ado.url': 'ADO project URL', 'ado.states.readyForRetest': 'ADO states meaning "ready for retest"', 'ado.states.verified': 'ADO states meaning "verified / closed"', 'ado.states.reopened': 'ADO states meaning "reopened / active"', 'ado.field.module': 'ADO field used as Module', 'ado.field.build': 'ADO field used as Build' };
  root.innerHTML = `
    <div class="page-head"><div><h1>Settings & Audit</h1><p>Safety of automated runs, ADO mapping used by the retest queue, and the history of important changes.</p></div></div>
    ${settings ? `<form class="panel stack" id="safetyForm"><h2>Automated runs: safety</h2>
      <label>Organisations approved for writes
        <input name="writes.approved" value="${esc(settings['writes.approved'] || '')}" placeholder="e.g. US13/firescue, US13/max">
        <small class="muted">Tests that create, edit and delete their own "PW …" records run only when the login's organisation is listed here, as ENV/organisation. Add one only with the approver's go-ahead. Production never allows writes.</small></label>
      <label>Share Test Lab on the network
        <select name="network.share"><option value="off" ${settings['network.share'] !== 'on' ? 'selected' : ''}>Off — only this computer can open Test Lab</option><option value="on" ${settings['network.share'] === 'on' ? 'selected' : ''}>On — other computers on the network can open it</option></select>
        <small class="muted">${server ? `Now: ${server.shared ? `<b>shared on the network</b> (${esc(server.host)})` : '<b>this computer only</b>'}. ` : ''}A change takes effect when Test Lab is restarted. When shared, anyone who can open Test Lab can start runs with the saved HRMNest logins.</small></label>
      <div class="row"><span class="spacer"></span><button class="btn btn-primary">Save safety settings</button></div></form>` : ''}
    ${settings ? `<form class="panel stack" id="settingsForm"><h2>Azure DevOps mapping</h2>
      <div class="banner warn">⏸ ADO access is pending your decision. These values are used now for CSV imports and later for the live sync. Separate several states with commas.</div>
      ${Object.entries(labels).map(([k, l]) => `<label>${l}<input name="${k}" value="${esc(settings[k] || '')}"></label>`).join('')}
      <div class="row"><span class="spacer"></span><button class="btn btn-primary">Save settings</button></div></form>` : ''}
    ${can('audit.view') ? `<div class="panel"><div class="panel-head"><h2>Audit history</h2><small class="muted">latest ${audit.length}</small></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Object</th><th>Details</th></tr></thead><tbody>
      ${audit.map((a) => `<tr><td><small>${fmtDate(a.at)}</small></td><td>${esc(a.user_name)}</td><td class="mono">${esc(a.action)}</td><td>${esc(a.object_type)} ${esc(a.object_id)}</td><td class="wrap"><small class="mono">${esc((a.details || '').slice(0, 220))}</small></td></tr>`).join('')}
      </tbody></table></div></div>` : ''}`;
  $('#settingsForm')?.addEventListener('submit', async (e) => { e.preventDefault(); try { await api('/api/settings', Object.fromEntries(new FormData(e.target)), 'PUT'); toast('Settings saved.'); } catch (err) { toast(err.message, true); } });
  $('#safetyForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const values = Object.fromEntries(new FormData(e.target));
      await api('/api/settings', values, 'PUT');
      TL.automated = null;   // the Runs page reads the new write approvals
      toast(values['network.share'] === (server?.shared ? 'on' : 'off') ? 'Safety settings saved.' : 'Saved. Restart Test Lab for the network setting to take effect.');
    } catch (err) { toast(err.message, true); }
  });
};
