// ------------------------------------------------------------------
// Shared helpers for every screen: talking to the server, safe HTML,
// status badges, modal / drawer / toast, permissions and the build picker.
// ------------------------------------------------------------------
const TL = {
  me: null,          // signed-in user { name, role, permissions }
  builds: [],        // all builds (newest first)
  suites: [],        // E2E, Smoke, Sanity, Regression
  users: [],         // active testers (for assignment and filters)
  env: localStorage.getItem('tl.env') || 'US13',   // environment chosen in the top bar
  envs: [],          // [{ environment, name, build }] — each environment's current (latest) build
  buildId: null,     // = current build of the chosen environment
  views: {},         // screen name → render function
};

/** Calls the server API. Throws an Error with the server's message on failure. */
async function api(path, body, method) {
  // Open access: the chosen tester and environment travel with every request
  const who = { 'X-Tester': localStorage.getItem('tl.tester') || '', 'X-Env': TL.env };
  const opts = body !== undefined ? { method: method || 'POST', headers: { 'Content-Type': 'application/json', ...who }, body: JSON.stringify(body) } : { method: method || 'GET', headers: who };
  const res = await fetch(path, opts);
  if (res.status === 401 && !path.startsWith('/api/login') && !path.startsWith('/api/setup')) { location.hash = ''; showAuth(); throw new Error('Please sign in.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** Escapes text for HTML. Use for every value that comes from data. */
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function can(permission) {
  return !!TL.me && (TL.me.permissions.includes('*') || TL.me.permissions.includes(permission));
}

/** Test case states (Approvals). Only Active cases run in automated runs. */
const CASE_STATE_LABELS = { proposed: 'Proposed', 'awaiting-approval': 'Awaiting approval', approved: 'Approved', active: 'Active', 'needs-maintenance': 'Needs maintenance', retired: 'Retired', 'not-in-list': 'Not in the case list' };

/** A small tag for a case that is not Active (Active needs no tag in lists). */
function stateTag(state) {
  if (!state || state === 'active') return '';
  const cls = state === 'awaiting-approval' ? 'warn' : state === 'approved' ? 'brand' : '';
  return `<span class="tag ${cls}" title="Case state (see Approvals)">${esc(CASE_STATE_LABELS[state] || state)}</span>`;
}

/** Coloured status badge (Pass, Fail, Blocked, Not Run, Verified, Reopened, Unable to Test, Pending). */
function badge(status) {
  const cls = { 'Not Run': 'NotRun', 'Unable to Test': 'Unable' }[status] || status;
  return `<span class="status s-${esc(cls)}">${esc(status)}</span>`;
}

function fmtDate(s) {
  if (!s) return '—';
  // a date without a time (e.g. HRMNest Sanity's approvals, build release dates): no made-up time
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return new Date(`${s}T00:00:00`).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  const d = new Date(String(s).includes('T') ? s : String(s).replace(' ', 'T') + 'Z');
  return isNaN(d) ? esc(s) : d.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function buildLabel(b) { return b ? `${b.environment === 'PRODUCTION' ? 'Production' : b.environment} · ${b.build_number}` : 'No build yet'; }
/** The current (latest) build of the chosen environment. */
function currentBuild() { return TL.envs.find((e) => e.environment === TL.env)?.build || null; }
function envName(key = TL.env) { return key === 'PRODUCTION' ? 'Production' : key; }

function toast(message, isError = false) {
  const el = document.createElement('div');
  el.className = `toast ${isError ? 'err' : ''}`; el.textContent = message;
  $('#toasts').append(el); setTimeout(() => el.remove(), isError ? 6000 : 3500);
}

// ---------- modal (forms) ----------
function openModal(title, bodyHtml, { submitLabel = 'Save', onSubmit, wide = false, danger = false } = {}) {
  const modal = $('#modal');
  modal.style.width = wide ? 'min(900px, 96vw)' : '';
  $('#modalBody').innerHTML = `
    <form id="modalForm">
      <div class="m-head"><h2>${esc(title)}</h2></div>
      <div class="m-body">${bodyHtml}<p class="form-error" id="modalError"></p></div>
      <div class="m-foot"><button type="button" class="btn btn-ghost" id="modalCancel">Cancel</button>
        ${onSubmit ? `<button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="modalSubmit">${esc(submitLabel)}</button>` : ''}</div>
    </form>`;
  $('#modalCancel').onclick = () => modal.close();
  $('#modalForm').onsubmit = async (e) => {
    e.preventDefault();
    if (!onSubmit) return modal.close();
    const btn = $('#modalSubmit'); btn.disabled = true;
    try { const keepOpen = await onSubmit(new FormData(e.target), e.target); if (!keepOpen) modal.close(); }
    catch (err) { $('#modalError').textContent = err.message; }
    finally { btn.disabled = false; }
  };
  modal.showModal();
  return modal;
}

// ---------- drawer (details) ----------
function openDrawer(html) {
  $('#drawerBody').innerHTML = html;
  $('#drawer').classList.add('open'); $('#drawerShade').classList.add('open');
  $('#drawer').setAttribute('aria-hidden', 'false');
  $$('[data-close-drawer]', $('#drawer')).forEach((b) => (b.onclick = closeDrawer));
}
function closeDrawer() { $('#drawer').classList.remove('open'); $('#drawerShade').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true'); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

/** Reads chosen files as [{name, data(base64)}] for screenshots / attachments. */
function readFiles(input) {
  return Promise.all([...(input?.files || [])].slice(0, 5).map((f) => new Promise((resolve, reject) => {
    if (f.size > 8 * 1024 * 1024) return reject(new Error(`${f.name} is larger than 8 MB.`));
    const r = new FileReader(); r.onload = () => resolve({ name: f.name, data: r.result }); r.onerror = reject; r.readAsDataURL(f);
  })));
}

/** Options for a <select> from rows. */
function options(rows, valueKey, labelFn, selected, emptyLabel) {
  return (emptyLabel !== undefined ? `<option value="">${esc(emptyLabel)}</option>` : '') +
    rows.map((r) => `<option value="${esc(r[valueKey])}" ${String(r[valueKey]) === String(selected) ? 'selected' : ''}>${esc(labelFn(r))}</option>`).join('');
}

/** Stacked pass / fail / blocked bar. */
function stackBar(s) {
  const total = s.total || 0; const pct = (n) => (total ? (n / total) * 100 : 0);
  return `<div class="bar" title="Pass ${s.Pass} · Fail ${s.Fail} · Blocked ${s.Blocked} · Not run ${s['Not Run']}">
    <span class="p" style="width:${pct(s.Pass)}%"></span><span class="f" style="width:${pct(s.Fail)}%"></span><span class="b" style="width:${pct(s.Blocked)}%"></span></div>
    <div class="legend"><span>✔ ${s.Pass} pass</span><span>✖ ${s.Fail} fail</span><span>■ ${s.Blocked} blocked</span><span>○ ${s['Not Run']} not run</span></div>`;
}

/** Automated cases (from the spec files, with their state), cached; fresh = ask the server again. */
async function automatedCases(fresh = false) {
  if (!TL.automated || fresh) {
    const options = await api('/api/options');
    TL.automated = options.cases;
    TL.accountRoles = options.accountRoles;     // the test accounts "Run as" can use
    TL.writesApproved = options.writesApproved; // organisations where tests may write
  }
  return TL.automated;
}

/**
 * Starts a real automated run on the environment chosen in the top bar.
 * what = { phases: ['smoke', ...] } or { caseIds: [...] }, label (optional),
 * includeUnapproved (a verification run: also cases not yet Active).
 * The "Run as" logins chosen on the Runs page are sent along.
 * Several runs can go at once on different environments.
 */
async function startRun(what) {
  const go = async (runCode) => {
    const runAs = JSON.parse(localStorage.getItem(`tl.runAs.${TL.me.id}.${TL.env}`) || '{}');   // saved "Run as" choice
    const r = await api('/api/run', { env: TL.env.toLowerCase(), ...what, ...runAs, runCode });
    toast(`▶ ${r.label} started on ${envName()} — ${r.cases.length} case(s). A Chromium window opens; follow it in Runs.`);
    if (!location.hash.startsWith('#/runs')) location.hash = '#/runs'; else route();
  };
  if (TL.env !== 'PRODUCTION') return go().catch((e) => toast(e.message, true));
  openModal('Run on Production', `<div class="banner warn">🔒 Only read-only cases safe for Production run on hrmnest.com.</div><label>Run code<input type="password" name="code" required autocomplete="off"></label>`, {
    submitLabel: 'Start Production run', danger: true, onSubmit: async (f) => go(f.get('code')) });
}

/** Reloads who I am and my permissions (they depend on the environment). */
async function refreshMe() {
  TL.me = await api('/api/me');
  $('#meName').textContent = TL.me.name;
  $('#meRole').textContent = TL.me.mode === 'open' ? (TL.me.hrmRole || `Employee · no HRMNest login on ${envName()}`) : TL.me.role;
  $('#meRole').classList.toggle('hidden', !!TL.me.permissionsOff);   // roles switched off for now
  $('#meRole').title = TL.me.mode === 'open' ? 'Your HRMNest role on this environment decides what you can do here' : '';
  $('#logoutBtn').textContent = TL.me.mode === 'open' ? 'Change tester' : 'Sign out';
}

/** Loads each environment's current build and draws the US13 / US3 / Production switch. */
async function refreshBuilds() {
  TL.envs = await api('/api/environments');
  if (!TL.envs.some((e) => e.environment === TL.env)) TL.env = 'US13';
  TL.buildId = currentBuild()?.id || null;
  $('#envSwitch').innerHTML = TL.envs.map((e) => `<button class="${e.environment === TL.env ? 'on' : ''} ${e.environment === 'PRODUCTION' ? 'prod' : ''}" data-env="${e.environment}" role="tab" aria-selected="${e.environment === TL.env}">
      <b>${e.environment === 'PRODUCTION' ? '🔒 ' : ''}${esc(e.name)}</b><small>${esc(e.build?.build_number || 'no build yet')}</small></button>`).join('');
  $$('#envSwitch button').forEach((b) => b.addEventListener('click', () => switchEnv(b.dataset.env)));
}

async function switchEnv(env) {
  TL.env = env; localStorage.setItem('tl.env', env);
  await refreshBuilds();
  await refreshMe();   // permissions follow the tester's HRMNest role on this environment
  toast(`Now testing on ${envName(env)} · build ${currentBuild()?.build_number || 'not known yet'}.`);
  route();
}
