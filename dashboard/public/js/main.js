// ------------------------------------------------------------------
// Start-up: pick the tester (open access) or sign in (login mode),
// the menu (shown by permission) and routing.
// ------------------------------------------------------------------
const MENU = [
  { group: 'Overview', items: [{ id: 'dashboard', label: 'Dashboard', icon: '◧', perm: 'dashboard.view' }] },
  { group: 'Testing', items: [
    { id: 'suite/E2E', label: 'E2E Testing', icon: '⇄', perm: 'cases.view' },
    { id: 'suite/Smoke', label: 'Smoke Testing', icon: '◎', perm: 'cases.view' },
    { id: 'suite/Sanity', label: 'Sanity Testing', icon: '✓', perm: 'cases.view' },
    { id: 'suite/Regression', label: 'Regression Suite', icon: '↻', perm: 'cases.view' },
    { id: 'approvals', label: 'Approvals', icon: '☑', perm: 'cases.view' },   // test case lifecycle: only Active cases run
    { id: 'failures', label: 'Failed cases', icon: '⚠', perm: 'bugs.view' },
    { id: 'retest', label: 'Bug Retesting', icon: '🐞', perm: 'bugs.view' },
    { id: 'runs', label: 'Runs', icon: '▶', perm: 'runs.start' },
    { id: 'testdata', label: 'Test data', icon: '🧩', perm: 'cases.view' },   // one value per server: the same case runs on US3 and US13
  ] },
  { group: 'Reports', items: [{ id: 'reports', label: 'Reports', icon: '▤', perm: 'reports.view' }] },
  { group: 'Help', items: [{ id: 'help', label: 'Help', icon: '?', perm: 'dashboard.view' }] },
  { group: 'Settings', items: [
    { id: 'logins', label: 'My HRMNest logins', icon: '🔐', perm: 'open' },
    { id: 'ado', label: 'My ADO connection', icon: '🔗', perm: 'open' },       // each tester's own Azure DevOps token
    { id: 'users', label: 'Testers & Users', icon: '👥', perm: 'users.manage', loginModeOnly: true },
    { id: 'roles', label: 'Roles & Permissions', icon: '🔑', perm: 'roles.manage', hideWhenPermissionsOff: true },
    { id: 'settings', label: 'Settings & Audit', icon: '⚙', perm: 'settings.manage', alt: 'audit.view' },
  ] },
];

function showAuth(needsSetup) {
  $('#app').classList.add('hidden'); $('#authScreen').classList.remove('hidden');
  $('#pickTester').classList.add('hidden');
  $('#loginForm').classList.toggle('hidden', !!needsSetup); $('#setupForm').classList.toggle('hidden', !needsSetup);
}

/** Open access: "Who is testing?" — pick your name or add yourself. */
async function showTesterPicker() {
  $('#app').classList.add('hidden'); $('#authScreen').classList.remove('hidden');
  $('#loginForm').classList.add('hidden'); $('#setupForm').classList.add('hidden'); $('#pickTester').classList.remove('hidden');
  const testers = await api('/api/testers');
  $('#testerList').innerHTML = testers.map((t) => `<button class="btn" style="justify-content:space-between" data-id="${t.id}"><span>👤 ${esc(t.name)}</span>
      <small class="muted">${t.accounts.length ? t.accounts.map((a) => envName(a.environment)).filter((v, i, s) => s.indexOf(v) === i).join(' · ') : 'no HRMNest login yet'}</small></button>`).join('') || '<p class="muted">No testers yet — add yourself below.</p>';
  $$('#testerList button').forEach((b) => b.addEventListener('click', async () => { localStorage.setItem('tl.tester', b.dataset.id); await startApp(); }));
}

function renderNav() {
  const active = (location.hash.slice(2) || 'dashboard').split('?')[0];
  $('#nav').innerHTML = MENU.map((g) => {
    const items = g.items.filter((i) => (i.perm === 'open' ? TL.me.mode === 'open' && TL.me.id : can(i.perm) || (i.alt && can(i.alt))) && !(i.loginModeOnly && TL.me.mode === 'open') &&   /* open mode: Testers & Users is a section of Settings & Audit */ !(i.hideWhenPermissionsOff && TL.me.permissionsOff));
    if (!items.length) return '';
    return `<div class="group"><div class="group-title">${g.group}</div>${items.map((i) => `<a href="#/${i.id}" class="${active === i.id ? 'active' : ''}"><span aria-hidden="true">${i.icon}</span>${i.label}</a>`).join('')}</div>`;
  }).join('');
}

async function route() {
  if (!TL.me) return;
  const [name, ...rest] = (location.hash.slice(2) || 'dashboard').split('?')[0].split('/');
  renderNav();
  $('#sidebar').classList.remove('open');
  closeDrawer();
  const view = TL.views[name] || TL.views.dashboard;
  refreshFailureBadge();                                   // menu counter of failed cases waiting for a decision
  refreshApprovalBadge();                                  // menu counter of new test cases waiting for approval
  TL.automated = null;                                     // which cases run automatically changes with approvals and edited steps
  $('#view').innerHTML = '<p class="muted">Loading…</p>';
  try { await view($('#view'), rest.join('/'), new URLSearchParams(location.hash.split('?')[1] || '')); }
  catch (err) { $('#view').innerHTML = `<div class="banner warn">⚠ ${esc(err.message)}</div>`; }
  $('#view').focus({ preventScroll: true });
}

async function startApp() {
  await refreshMe();
  if (TL.me.mode === 'open' && !TL.me.id) { localStorage.removeItem('tl.tester'); return showTesterPicker(); }
  $('#authScreen').classList.add('hidden'); $('#app').classList.remove('hidden');
  const [suites, users] = await Promise.all([can('cases.view') ? api('/api/suites') : [], api('/api/users').catch(() => [])]);
  TL.suites = suites; TL.users = users.filter((u) => !u.status || u.status === 'active');
  await refreshBuilds();
  route();
  refreshBuildInfo(); setInterval(refreshBuildInfo, 60_000);   // Test Lab's own build, bottom of the side panel
  setTimeout(() => startTour(), 800);                     // first visit of this tester only
}

/** Test Lab's own build number (side panel), and a "restart" note when newer code was committed after it started. */
async function refreshBuildInfo() {
  let b;
  try { b = await api('/api/build-info'); } catch { return; }
  // the build number only (tester's choice); the note appears only when newer code waits for a restart
  $('#buildInfo').innerHTML = `<div><b>Build ${esc(b.number ?? b.version)}</b></div>
    ${b.restartPending ? `<div class="restart">⟳ New code is ready. Test Lab restarts by itself when the run on ${esc(b.restartPending)} finishes.</div>`
      : b.restartNeeded ? `<div class="restart">⟳ Build ${esc(b.newerBuild.number ?? '?')} is ready. Restart Test Lab to use it.</div>` : ''}`;
}

// ---------- events ----------
window.addEventListener('hashchange', route);
$('#menuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
$('#drawerShade').addEventListener('click', closeDrawer);
$('#helpBtn').addEventListener('click', openScreenHelp);   // help for the screen you are on
$('#logoutBtn').addEventListener('click', async () => {
  if (TL.me?.mode === 'open') { localStorage.removeItem('tl.tester'); TL.me = null; location.hash = ''; return showTesterPicker(); }
  await api('/api/logout', {}); TL.me = null; location.hash = ''; showAuth(false);
});
$('#bugSearch').addEventListener('submit', (e) => { e.preventDefault(); const id = $('#bugSearchInput').value.trim(); if (id) { location.hash = '#/retest'; setTimeout(() => TL.openBug(id), 300); } });

$('#newTesterForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#newTesterError').textContent = '';
  try {
    const r = await api('/api/testers', Object.fromEntries(new FormData(e.target)));
    localStorage.setItem('tl.tester', r.id); e.target.reset();
    location.hash = '#/logins';   // first thing to do: add your HRMNest logins
    await startApp();
  } catch (err) { $('#newTesterError').textContent = err.message; }
});
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#loginError').textContent = '';
  const f = new FormData(e.target);
  try { await api('/api/login', { username: f.get('username'), password: f.get('password') }); e.target.reset(); await startApp(); }
  catch (err) { $('#loginError').textContent = err.message; }
});
$('#setupForm').addEventListener('submit', async (e) => {
  e.preventDefault(); $('#setupError').textContent = '';
  try { await api('/api/setup', Object.fromEntries(new FormData(e.target))); e.target.reset(); await startApp(); }
  catch (err) { $('#setupError').textContent = err.message; }
});

(async () => {
  try { await startApp(); }
  catch { const s = await api('/api/setup-status').catch(() => ({ needsSetup: false })); showAuth(s.needsSetup); }
})();
