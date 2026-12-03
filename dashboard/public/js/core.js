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

/**
 * Open access: the chosen tester also travels as a same-site cookie, so plain links and pictures (run reports,
 * screenshots) count as that tester. Report files are refused to a visitor who picked no tester (audit 1-Dec-2026).
 */
function syncTesterCookie() {
  const id = localStorage.getItem('tl.tester');
  document.cookie = id ? `tl_tester=${encodeURIComponent(id)}; path=/; SameSite=Strict` : 'tl_tester=; path=/; Max-Age=0; SameSite=Strict';
}

/** Calls the server API. Throws an Error with the server's message on failure. */
async function api(path, body, method) {
  syncTesterCookie();
  // Open access: the chosen tester and environment travel with every request
  const who = { 'X-Tester': localStorage.getItem('tl.tester') || '', 'X-Env': TL.env };
  const opts = body !== undefined ? { method: method || 'POST', headers: { 'Content-Type': 'application/json', ...who }, body: JSON.stringify(body) } : { method: method || 'GET', headers: who };
  let res;
  try { res = await fetch(path, opts); } catch {
    // the browser could not reach Test Lab at all (stopped, restarting after a code change, or the network is down)
    throw new Error('Test Lab is not answering. It may be restarting after a change or may have stopped. Wait a few seconds and try again; if it keeps happening, check that Test Lab is still running.');
  }
  if (res.status === 401 && !path.startsWith('/api/login') && !path.startsWith('/api/setup')) { location.hash = ''; showAuth(); throw new Error('Please sign in.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || noReasonMessage(res.status));
  return data;
}

/** A failed request whose answer gave no reason: say what the status means in plain words (language standard). */
function noReasonMessage(status) {
  if (status === 404) return 'Test Lab could not find this. It may have been removed, or the page is out of date: reload the page. (HTTP 404)';
  if (status === 403) return 'You do not have permission for this. (HTTP 403)';
  if (status === 413) return 'Not saved: what you sent is too large. Attach fewer or smaller files. (HTTP 413)';
  if (status === 502 || status === 503 || status === 504) return `Test Lab did not answer in time. Wait a few seconds and try again. (HTTP ${status})`;
  if (status >= 500) return `Test Lab could not finish this because of a fault in Test Lab itself. Reload the page and check whether your change was saved. (HTTP ${status})`;
  return `Test Lab refused this request and gave no reason. Reload the page and try again. (HTTP ${status})`;
}

/** Escapes text for HTML. Use for every value that comes from data. */
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function can(permission) {
  return !!TL.me && (TL.me.permissions.includes('*') || TL.me.permissions.includes(permission));
}

/** Coloured status badge (Pass, Fail, Blocked, Not Run, Verified, Reopened, Unable to Test, Pending). */
function badge(status) {
  const cls = { 'Not Run': 'NotRun', 'Unable to Test': 'Unable' }[status] || status;
  return `<span class="status s-${esc(cls)}">${esc(status)}</span>`;
}

function fmtDate(s) {
  if (!s) return '—';
  // a date without a time (e.g. build release dates): no made-up time
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return new Date(`${s}T00:00:00`).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  const d = new Date(String(s).includes('T') ? s : String(s).replace(' ', 'T') + 'Z');
  return isNaN(d) ? esc(s) : d.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function buildLabel(b) { return b ? `${b.environment === 'PRODUCTION' ? 'Production' : b.environment} · ${b.build_number}` : 'No build yet'; }
/** The current (latest) build of the chosen environment. */
function currentBuild() { return TL.envs.find((e) => e.environment === TL.env)?.build || null; }
function envName(key = TL.env) { return key === 'PRODUCTION' ? 'Production' : key; }

function toast(message, isError = false) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${isError ? 'err' : ''}`; el.textContent = message;
  box.append(el); raiseToasts();
  setTimeout(() => { el.remove(); if (!box.children.length) try { box.hidePopover(); } catch { /* already hidden */ } }, isError ? 6000 : 3500);
}
/** An open modal <dialog> sits in the browser's top layer, above every z-index. The messages are a
 *  popover in that same layer; showing it again puts it last, i.e. above the dialog that opened since. */
function raiseToasts() {
  const box = $('#toasts');
  if (!box.children.length || typeof box.showPopover !== 'function') return;
  try { if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); } catch { /* older browser: falls back to z-index */ }
}

// ---------- confirmation (instead of the browser's confirm() / prompt()) ----------
/**
 * Asks the tester to confirm. Resolves true on the confirm button, false on Cancel or Escape.
 * message is plain text (escaped); use html for formatted text built with esc().
 */
function askConfirm({ title = 'Are you sure?', message = '', html = '', confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false } = {}) {
  return confirmDialog({ title, message, html, confirmLabel, cancelLabel, danger });
}
/** Asks for a line of text. Resolves the text ('' when left empty and not required), or null on Cancel or Escape. */
function askText({ title, message = '', label = '', placeholder = '', value = '', required = false, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false } = {}) {
  return confirmDialog({ title, message, confirmLabel, cancelLabel, danger, input: { label, placeholder, value, required } });
}
let finishConfirm = null;   // answers the question that is open, if any
function confirmDialog({ title, message, html, confirmLabel, cancelLabel, danger, input }) {
  const box = $('#confirmBox');
  finishConfirm?.(false);   // a second question replaces the first, which counts as cancelled
  $('#confirmBody').innerHTML = `
    <form id="confirmForm">
      <div class="m-head"><h2 id="confirmTitle">${esc(title)}</h2></div>
      <div class="m-body">
        ${message ? `<p class="confirm-msg">${esc(message)}</p>` : ''}${html || ''}
        ${input ? `<label>${esc(input.label)}${input.required ? '' : ' <small class="muted">(optional)</small>'}
          <textarea name="answer" rows="3" placeholder="${esc(input.placeholder)}" ${input.required ? 'required' : ''}>${esc(input.value)}</textarea></label>` : ''}
      </div>
      <div class="m-foot"><button type="button" class="btn btn-ghost" id="confirmCancel">${esc(cancelLabel)}</button>
        <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirmOk" value="ok">${esc(confirmLabel)}</button></div>
    </form>`;
  return new Promise((resolve) => {
    const form = $('#confirmForm');
    const finish = (ok) => {
      if (finishConfirm !== finish) return;   // already answered
      finishConfirm = null;
      const answer = input ? (ok ? form.answer.value.trim() : null) : ok;
      if (box.open) box.close();
      resolve(answer);
    };
    finishConfirm = finish;
    form.onsubmit = (e) => { e.preventDefault(); finish(true); };   // runs only after a required box is filled
    $('#confirmCancel').onclick = () => finish(false);
    box.oncancel = (e) => { e.preventDefault(); finish(false); };   // Escape
    // Escape answers the question only: it must not also close the side drawer behind it
    box.onkeydown = (e) => { if (e.key === 'Escape') e.stopPropagation(); };
    // Enter in the text box confirms; Shift+Enter makes a new line
    form.answer?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    if (!box.open) box.showModal();
    raiseToasts();
    (input ? form.answer : $('#confirmOk')).focus();
  });
}

// ---------- who a run signs in as (tester, 1-Dec-2026) ----------
// Testers may pick logins from any of their organisations; Test Lab only points out which organisation
// each login belongs to, so "Admin of one organisation + Employee of another" is never a surprise.
/** Tags for the logins a run used: role, name/username, organisation (or "from .env"). */
function loginTags(logins) {
  const list = Array.isArray(logins) ? logins : (() => { try { return JSON.parse(logins || '[]'); } catch { return []; } })();
  if (!list.length) return '';
  const orgs = [...new Set(list.filter((l) => l.organisation && !/^Second organisation/.test(l.role)).map((l) => l.organisation))];
  return `<div class="login-tags">${list.map((l) => `<span class="tag ${l.source === '.env' ? 'warn' : ''}" title="${esc(l.username)}">${esc(l.role)}: ${esc(l.name || l.username)}
      · ${l.organisation ? `org <b>${esc(l.organisation)}</b>` : 'from .env (organisation not known)'}</span>`).join('')}
    ${orgs.length > 1 ? `<span class="tag warn" title="The Admin and Employee cases work on different organisations' data">⚠ ${orgs.length} organisations</span>` : ''}</div>`;
}

/** Short, readable text for a saved login in a drop-down: "Haripriya M (Owner) — segij64202@…" (the organisation is the group's label). */
function loginOptionText(a) {
  const roles = String(a.hrm_role || '').split(',').map((r) => r.trim()).filter(Boolean);
  const main = ['Owner', 'Admin', 'HR', 'Employee'].find((r) => roles.includes(r)) || roles[0] || '';
  return `${a.display_name || a.username.split('@')[0]}${main ? ` (${main})` : ''} — ${a.username}`;
}
/** Login options grouped by organisation, plus "➕ add" entries for known accounts without a saved password. */
function loginOptions(list, selected, known = []) {
  const orgs = [...new Set(list.map((a) => a.tenant || ''))].sort();
  return orgs.map((org) => `<optgroup label="Organisation: ${esc(org || 'not read')}">${list.filter((a) => (a.tenant || '') === org).map((a) =>
    `<option value="${a.id}" data-org="${esc(org)}" ${String(a.id) === String(selected) ? 'selected' : ''}>${esc(loginOptionText(a))}</option>`).join('')}</optgroup>`).join('')
    + (known.length ? `<optgroup label="➕ Not saved yet — pick one to add its password">${known.map((k) =>
      `<option value="known:${esc(k.username)}" data-name="${esc(k.name || '')}">➕ ${esc(k.name || k.username.split('@')[0])} — ${esc(k.username)}${k.organisation ? ` · ${esc(k.organisation)}` : ''}</option>`).join('')}</optgroup>` : '')
    // last: add ANY login here (username + password), not only the known ones — last, so it is never picked by default
    + '<optgroup label="Another account"><option value="new:">➕ Add a new login (username + password)…</option></optgroup>';
}

/**
 * "Add this login" without leaving the page: the tester types only the password of a known account;
 * Test Lab checks it once with HRMNest and saves it encrypted. Resolves the saved account
 * ({ id, hrm_role, tenant, … }) or null when cancelled or refused.
 */
function addKnownLogin(env, username = '', name = '') {
  const ENV = String(env).toUpperCase();
  const isNew = !username;      // "➕ Add a new login…": the tester types the username too
  return new Promise((resolve) => {
    let done = false;
    const modal = openModal(isNew ? `Add a new ${envName(ENV)} login` : `Add ${name || username} on ${envName(ENV)}`, `
      ${isNew ? '<label>HRMNest username (e-mail)<input name="username" type="email" required autocomplete="off"></label>'
    : `<div class="field"><span>HRMNest username</span><b class="mono">${esc(username)}</b></div>`}
      <label>HRMNest password<input name="password" type="password" required autocomplete="new-password"></label>
      ${ENV === 'PRODUCTION' ? '<label>Production run code<input name="runCode" type="password" autocomplete="off"></label>' : ''}
      <p class="muted" style="font-size:12.5px;margin:0">Test Lab signs in once to check it (about 20 seconds; up to 3 minutes when HRMNest is slow) and saves it encrypted on this computer. It then reads the organisation and role and puts the login in the right list.</p>`, {
      submitLabel: 'Check and save',
      onSubmit: async (f) => {
        $('#modalSubmit').textContent = 'Checking with HRMNest…';
        try {
          const user = isNew ? String(f.get('username') || '').trim() : username;
          const r = await api(`/api/testers/${TL.me.id}/accounts`, { environment: ENV, username: user, password: f.get('password'), runCode: f.get('runCode') || undefined });
          const saved = ((await api('/api/testers')).find((t) => t.id === TL.me.id)?.accounts || []).find((a) => a.environment === ENV && a.username.toLowerCase() === user.toLowerCase());
          done = true; toast(r.message); resolve(saved || null);
        } finally { if ($('#modalSubmit')) $('#modalSubmit').textContent = 'Check and save'; }
      } });
    modal.addEventListener('close', () => { if (!done) resolve(null); }, { once: true });
    setTimeout(() => $(`#modalForm [name=${isNew ? 'username' : 'password'}]`)?.focus(), 50);
  });
}

/**
 * Lets the tester choose the logins (the data) for a rerun: Admin and Employee from ANY of their saved
 * logins on that server, grouped and tagged by organisation. Resolves { adminAccountId, employeeAccountId },
 * {} when they have no saved login there (the run uses .env), or null on Cancel.
 */
async function chooseLogins({ env = TL.env, title, message = '', confirmLabel = 'Run now', usedLogins = [], usedLabel = 'Same data as the failed run', usedEnv = '' } = {}) {
  const ENV = String(env).toUpperCase();
  let mine = ((await api('/api/testers')).find((t) => t.id === TL.me.id)?.accounts || []).filter((a) => a.environment === ENV && a.check_status === 'ok');
  const known = (await api('/api/known-accounts').catch(() => ({ accounts: [] }))).accounts.filter((k) => k.environment === ENV);
  const remembered = JSON.parse(localStorage.getItem(`tl.runAs.${TL.me.id}.${ENV}`) || '{}');
  const isAdmin = (a) => /\b(Admin|Owner)\b/.test(a.hrm_role || '');
  const usedList = (() => { if (Array.isArray(usedLogins)) return usedLogins; try { return JSON.parse(usedLogins || '[]'); } catch { return []; } })();
  // the tester CHOOSES the data (tester, 1-Dec-2026): the same data as the failure / the bug, their current
  // Run-as data, or any other logins. "Same data" works when its Admin and Employee logins are still saved.
  const usedId = (role) => mine.find((a) => usedList.some((l) => l.role.startsWith(role) && l.username.toLowerCase() === a.username.toLowerCase()))?.id;
  const same = { admin: usedId('Admin'), employee: usedId('Employee') };
  const sameNeeded = usedList.filter((l) => /^(Admin|Employee)/.test(l.role));
  // found on another server: its logins belong to that server — say so instead of "not saved"
  const otherServer = usedEnv && String(usedEnv).toUpperCase() !== ENV ? String(usedEnv).toUpperCase() : '';
  const sameUsable = !otherServer && sameNeeded.length > 0 && sameNeeded.every((l) => usedId(l.role.startsWith('Admin') ? 'Admin' : 'Employee'));
  const missing = sameNeeded.filter((l) => !usedId(l.role.startsWith('Admin') ? 'Admin' : 'Employee'));
  const cur = { admin: remembered.adminAccountId, employee: remembered.employeeAccountId };
  const nameOf = (id) => { const a = mine.find((x) => String(x.id) === String(id)); return a ? `${a.display_name || a.username} · org ${a.tenant || 'not read'}` : '—'; };
  const def = sameUsable ? same : cur;
  const fill = (sel) => {
    const admins = mine.filter(isAdmin); const others = mine.filter((a) => !isAdmin(a));
    $('#clAdmin').innerHTML = (admins.length ? '' : '<option value="">— no Admin login saved yet —</option>') + loginOptions(admins, sel.admin, known);
    $('#clEmployee').innerHTML = (others.length ? '' : '<option value="">— no Employee login saved yet —</option>') + loginOptions(others, sel.employee, known);
  };
  const choices = usedList.length ? `<div class="data-choice">
      <label class="choice-line"><input type="radio" name="clData" value="same" ${sameUsable ? 'checked' : 'disabled'}>
        <span><b>${esc(usedLabel)}</b>${loginTags(usedList)}${sameUsable ? ''
    : otherServer ? `<small style="color:var(--fail)">Found on ${esc(envName(otherServer))}, and this retest runs on ${esc(envName(ENV))}. To retest with the same data, switch the top bar to ${esc(envName(otherServer))} and run it again.</small>`
      : `<small style="color:var(--fail)">Not available: ${missing.map((l) => `${esc(l.role)} ${esc(l.username)} ${l.source === '.env' ? 'came from .env (not a saved login)' : 'is not saved'}`).join('; ') || 'no Admin / Employee login recorded'}. Add it with ➕ below to use the same data.</small>`}</span></label>
      <label class="choice-line"><input type="radio" name="clData" value="current" ${sameUsable ? '' : 'checked'}>
        <span><b>My current data</b> <small class="muted">(Run as on the Runs page)</small><br><small>Admin: ${esc(nameOf(cur.admin))} · Employee: ${esc(nameOf(cur.employee))}</small></span></label>
      <label class="choice-line"><input type="radio" name="clData" value="other"><span><b>Other logins</b> <small class="muted">— pick them below (any organisation, or ➕ add one)</small></span></label>
    </div>` : '';
  const html = `${choices}
    ${mine.length || known.length ? `<div class="grid-2" style="margin-top:10px">
      <label>Admin cases as<select id="clAdmin"></select></label>
      <label>Employee cases as<select id="clEmployee"></select></label></div>
      <p class="muted" id="clOrgNote" style="margin:6px 0 0;font-size:12.5px"></p>
      ${known.length ? '<p class="muted" style="margin:4px 0 0;font-size:12.5px">➕ Accounts not saved yet are at the bottom of each list: pick one and type its password to use it.</p>' : ''}`
    : `<p class="muted">No ${esc(envName(ENV))} login — the run uses the logins in .env. <a href="#/logins">Add logins</a></p>`}
    <p class="muted" style="font-size:12.5px;margin:8px 0 0">Failed because of the data? Pick other logins here. Test data in <span class="mono">.env</span> (e.g. <span class="mono">E2E_…</span>, <span class="mono">${esc(ENV)}_EMPLOYEE_NAME</span>) is read again at every run: change it, <b>save the file</b>, then rerun.</p>`;
  const answer = confirmDialog({ title, message, html, confirmLabel, cancelLabel: 'Cancel' });
  const note = () => {
    const a = $('#clAdmin')?.selectedOptions[0]; const e = $('#clEmployee')?.selectedOptions[0];
    if (!$('#clOrgNote') || !a?.value || !e?.value) return;
    $('#clOrgNote').innerHTML = a.dataset.org === e.dataset.org ? `✓ Both in organisation <b>${esc(a.dataset.org || 'not read')}</b>.`
      : `<span style="color:var(--fail)">⚠ Admin in <b>${esc(a.dataset.org)}</b>, Employee in <b>${esc(e.dataset.org)}</b> — cases where the Admin works on the Employee's data will not see each other.</span>`;
  };
  if ($('#clAdmin')) {
    let current = { admin: def.admin, employee: def.employee };
    fill(current);
    // the three choices set the two lists; changing a list by hand means "Other logins"
    const radio = (v) => { const r = document.querySelector(`#confirmForm input[name=clData][value=${v}]`); if (r && !r.disabled) r.checked = true; };
    document.querySelectorAll('#confirmForm input[name=clData]').forEach((r) => r.addEventListener('change', () => {
      if (r.value === 'same') { current = { ...same }; fill(current); note(); }
      if (r.value === 'current') { current = { ...cur }; fill(current); note(); }
    }));
    for (const [id, role] of [['#clAdmin', 'admin'], ['#clEmployee', 'employee']]) {
      $(id).addEventListener('change', async (e) => {
        const v = e.target.value;
        if (!v.startsWith('known:') && !v.startsWith('new:')) { current[role] = v; radio('other'); return note(); }
        // ➕ a known account (password only) or a new one (username + password), in a small window on top
        const name = e.target.selectedOptions[0]?.dataset.name || '';    // read before the list goes back
        e.target.value = current[role] || '';
        const added = await addKnownLogin(ENV, v.startsWith('known:') ? v.slice(6) : '', name);
        if (!added) return;
        mine = ((await api('/api/testers')).find((t) => t.id === TL.me.id)?.accounts || []).filter((a) => a.environment === ENV && a.check_status === 'ok');
        current = { ...current, [isAdmin(added) ? 'admin' : 'employee']: added.id };
        // the added login may be one the "same data" choice was missing
        same.admin = usedId('Admin'); same.employee = usedId('Employee');
        const r = document.querySelector('#confirmForm input[name=clData][value=same]');
        if (r && !otherServer && sameNeeded.length && sameNeeded.every((l) => usedId(l.role.startsWith('Admin') ? 'Admin' : 'Employee'))) r.disabled = false;
        fill(current); radio('other'); note();
      });
    }
    note();
  }
  if (!await answer) return null;
  const pick = (id) => { const v = $(id)?.value || ''; return /^\d+$/.test(v) ? Number(v) : undefined; };
  return mine.length ? { adminAccountId: pick('#clAdmin'), employeeAccountId: pick('#clEmployee') } : {};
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
    // long forms: the message is scrolled into view and also shown as a toast, so it is never missed
    catch (err) { $('#modalError').textContent = err.message; $('#modalError').scrollIntoView({ block: 'nearest' }); toast(err.message, true); }
    finally { btn.disabled = false; }
  };
  modal.showModal();
  raiseToasts();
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
    if (f.size > 50 * 1024 * 1024) return reject(new Error(`${f.name} is larger than 50 MB.`));
    const r = new FileReader(); r.onload = () => resolve({ name: f.name, data: r.result }); r.onerror = reject; r.readAsDataURL(f);
  })));
}

// ---------- evidence: screenshots and screen recordings (mandatory for failures, 30-Nov-2026) ----------
const EVIDENCE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,video/webm,video/mp4,.png,.jpg,.jpeg,.gif,.webp,.webm,.mp4';
const isEvidenceFile = (name) => /\.(png|jpe?g|gif|webp|webm|mp4)$/i.test(String(name || ''));
/** Throws when none of the chosen files is a screenshot or recording. */
function requireEvidence(input, what) {
  if (![...(input?.files || [])].some((f) => isEvidenceFile(f.name))) throw new Error(`Attach a screenshot or a screen recording as proof ${what} (PNG, JPG, GIF, WEBP, WEBM or MP4).`);
}
/** Screenshots shown as pictures, recordings as playable videos; click a picture to open it full size. */
function evidenceHtml(list) {
  const items = (list || []).filter((a) => isEvidenceFile(a.original_name));
  if (!items.length) return '';
  return `<div class="evidence">${items.map((a) => (/\.(webm|mp4)$/i.test(a.original_name)
    ? `<figure><video src="/api/attachments/${a.id}" controls preload="metadata"></video><figcaption>🎥 ${esc(a.original_name)}</figcaption></figure>`
    : `<figure><a href="/api/attachments/${a.id}" target="_blank" title="Open full size"><img src="/api/attachments/${a.id}" alt="Screenshot ${esc(a.original_name)}" loading="lazy"></a><figcaption>📷 ${esc(a.original_name)}</figcaption></figure>`)).join('')}</div>`;
}

// ---------- failures in plain words (tester, 2-Dec-2026: "the description is not enough or user friendly") ----------
/** "getByText(/Quick Links/i).first().locator('xpath=…')" → '"Quick Links"': what a person would call the thing. */
function plainThing(loc) {
  const s = String(loc || '');
  if (/^\s*locator\('(:is\()?main/.test(s) && !/getBy|hasText/.test(s)) return 'the page content';
  const role = (s.match(/getByRole\('(\w+)'/) || [])[1];
  const names = [...s.matchAll(/(?:name:\s*|hasText:\s*|getByText\(|getByPlaceholder\(|getByLabel\()\s*(?:\/(?:\^\\s\*)?((?:[^/\\]|\\.)+?)(?:\\s\*\$)?\/[a-z]*|'([^']+)'|"([^"]+)")/g)]
    .map((m) => (m[1] || m[2] || m[3] || '').replace(/\\[sdwb][*+?]?/g, ' ').replace(/\\/g, '').replace(/[\^$?*+()]/g, '').replace(/\|/g, ' / ')
      .replace(/\s+/g, ' ').trim()).filter(Boolean);
  const kind = /getByPlaceholder/.test(s) ? 'box' : /cmdk-item|role=option|'option'/.test(s) ? 'list option' : role === 'link' ? 'link' : role === 'tab' ? 'tab'
    : role === 'menuitem' ? 'menu item' : role === 'checkbox' ? 'tick box' : role === 'switch' ? 'switch' : /locator\('button'\)|getByRole\('button'|button/.test(s) ? 'button' : '';
  // getByText("Area")….locator('button') = a button somewhere INSIDE the area named by the text
  const inside = /getByText\(/.test(s) && /\.locator\('(button|input|[^x'][^']*)'\)/.test(s.slice(s.indexOf('getByText(') + 10));
  if (names.length && inside) return `a ${kind || 'control'} in the "${names[0]}" area`;
  if (names.length) return `the ${names.map((n) => `"${n}"`).join(' › ')}${kind ? ` ${kind}` : ''}`;
  if (/^"[^"]+"$/.test(s.trim())) return s.trim();
  return kind ? `a ${kind} the script looks for` : 'an element the script looks for';
}
/** A run's technical failure text, as one or two sentences a tester can read. '' when it is already plain. */
function plainFailure(text) {
  const t = String(text || '');
  let m = t.match(/Could not (click|read|fill|choose|find|check|open|hover|type in|press)\s+(.+?):\s*it did not appear within (\d+) seconds/i);
  if (m) return `The test wanted to ${m[1].toLowerCase()} ${plainThing(m[2])}, but it did not appear on the page within ${m[3]} seconds.`;
  if (/texts not found on the page/i.test(t)) {
    // the received list is printed one item per "+   "…"," line
    const words = [...t.matchAll(/^\+\s+"(.+?)",?\s*$/gm)].map((x) => x[1]);
    return `These words were expected on the page but were not found: ${words.length ? words.map((w) => `"${w}"`).join(', ') : '(see the technical message)'}.`;
  }
  m = t.match(/(?:^|\s)(.+?) was not found on the page/);
  if (m) return `The test could not find ${m[1].replace(/^(The|A)\s/, (x) => x.toLowerCase())} on the page.`;
  m = t.match(/Timeout (\d+)ms exceeded[\s\S]*?waiting for (.+)/);
  if (m) return `The test waited ${Math.round(Number(m[1]) / 1000)} seconds for ${plainThing(m[2])}, but it never appeared.`;
  m = t.match(/Expected(?: value)?:\s*(.+)\s*Received(?: value)?:\s*(.+)/);
  if (m) return `The test expected ${m[1].trim()} but found ${m[2].trim()}.`;
  if (/net::ERR|ECONNREFUSED|ENOTFOUND|5\d\d\b.*(Bad Gateway|Service Unavailable)/i.test(t)) return 'The HRMNest server did not answer (network or server problem).';
  return '';
}
/** What a failure type means and what to do next. */
const FAILURE_TYPE_HELP = [
  [/automation script/i, 'The test script could not do one of its steps — usually a button, field or text it looks for is named or placed differently in this build. The application itself may be fine.',
    'Look at the screenshot. If the page is correct, it is a script fix (not a bug): Dismiss it with a note. If the page is wrong, Create bug.'],
  [/application defect/i, 'The application did something different from the expected result.',
    'Compare Expected and Actual below with the screenshot. If HRMNest is wrong, Create bug; if the case\'s expectation is outdated, Dismiss and update the case.'],
  [/environment/i, 'The server, network or browser did not answer in time — not a result about the feature.', 'Try to reproduce later; Dismiss if the rerun passes.'],
  [/test-data/i, 'The data the case needs (a login, employee, branch, leave type …) is missing or different for this tester or organisation.', 'Check My HRMNest logins and the test data, then Try to reproduce.'],
  [/known defect/i, 'A defect that is already known is still there.', 'Link it to the existing bug instead of creating a new one.'],
];
function failureHelp(type) {
  const h = FAILURE_TYPE_HELP.find(([re]) => re.test(String(type || '')));
  return h ? { what: h[1], next: h[2] } : { what: 'The case did not pass.', next: 'Look at the screenshot and the steps below.' };
}
/** A test case in full: module, feature, priority, preconditions, numbered steps, expected result, latest results. */
function caseDetailsHtml(c) {
  if (!c) return '<p class="muted">This test case is no longer in Test Lab.</p>';
  const f = (label, value, pre) => `<div class="field"><span>${label}</span><span class="${pre ? 'pre' : ''}">${value ? esc(value) : '<span class="muted">—</span>'}</span></div>`;
  const steps = String(c.steps || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return `<div class="case-full">
    ${f('Module › Feature', [c.module, c.feature].filter(Boolean).join(' › '))}
    ${f('Priority · Type', [c.priority, c.test_type].filter(Boolean).join(' · '))}
    ${f('State', `${CASE_STATE_LABELS?.[c.state] || c.state || ''}${c.run_mode === 'manual' ? ' · run by hand' : ' · runs automatically'}${(c.suites || []).length ? ` · in ${c.suites.join(', ')}` : ''}`)}
    ${c.run_mode === 'manual' && c.manual_reason ? f('Why by hand', c.manual_reason, true) : ''}
    ${f('Preconditions / test data', c.preconditions, true)}
    <div class="field"><span>Steps (${steps.length})</span><span>${steps.length ? `<ol class="case-steps">${steps.map((l) => (/^Finally:?$/i.test(l) ? '</ol><b>Finally (clean-up):</b><ol class="case-steps">' : `<li>${esc(l.replace(/^\d+[.)]\s*/, ''))}</li>`)).join('')}</ol>` : '<span class="muted">—</span>'}</span></div>
    ${f('Expected result', c.expected, true)}
    ${(c.lastResults || []).length ? `<div class="field"><span>Latest results</span><span>${c.lastResults.map((r) => `${badge(r.status)} <small class="muted">${esc(String(r.environment || '').toUpperCase())} ${esc(r.build_number || '')} · ${esc(fmtDate(r.created_at))}</small>`).join('<br>')}</span></div>` : ''}
  </div>`;
}
/** A run's own steps (what the script did), the failed one marked, in plain words where possible. */
function runStepsHtml(stepsJson) {
  let steps = []; try { steps = JSON.parse(stepsJson || '[]'); } catch { steps = String(stepsJson || '').split('\n').filter(Boolean); }
  if (!steps.length) return '<p class="muted">The run did not record its steps.</p>';
  const plain = (s) => String(s).replace(/(Click|Enter "[^"]*" in|Read|Press [\w ]+ in|Check that|Choose "[^"]*" in)\s+((?:getBy|locator)\S.*?)(?=$|\s+←)/, (all, verb, loc) => `${verb} ${plainThing(loc)}`);
  return `<ol class="run-steps">${steps.map((s) => { const failed = /←\s*failed here/.test(s);
    return `<li class="${failed ? 'failed' : ''}">${esc(plain(s.replace(/\s*←\s*failed here/, '')))}${failed ? ' <b class="failed-mark">← stopped here</b>' : ''}</li>`; }).join('')}</ol>`;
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

/** Automated cases (from the spec files), cached. */
/** Test case lifecycle states (Approvals) as people read them. */
const CASE_STATE_LABELS = { proposed: 'Proposed', 'awaiting-approval': 'Awaiting approval', approved: 'Approved', active: 'Active', 'needs-maintenance': 'Needs maintenance', deferred: 'Deferred', retired: 'Retired' };

/** A small tag for a case that is not Active (Active needs no tag in lists). */
function stateTag(state) {
  if (!state || state === 'active') return '';
  const cls = state === 'awaiting-approval' ? 'warn' : state === 'approved' ? 'brand' : '';
  return `<span class="tag ${cls}" title="Case state (see Approvals)">${esc(CASE_STATE_LABELS[state] || state)}</span>`;
}

// cases that can run automatically: their own spec, or (written in Test Lab) steps the step runner can follow.
// TL.needsDetails = written cases whose steps still need fixing (pointed out on the Runs page).
async function automatedCases() {
  if (!TL.automated) { const o = await api('/api/options'); TL.automated = o.cases; TL.needsDetails = o.needsDetails || []; TL.byHand = o.byHand || []; TL.extraLoginDefs = o.extraLogins || []; }
  return TL.automated;
}

/**
 * Cases that run only with the tester's yes for this run (organisation-wide settings, permanent data …, 2-Dec-2026):
 * asks once, listing each case and why. Returns the IDs given a yes ([] = run without them), or null = do not run.
 * `alone` = these are the only cases of the run, so "no" means not running at all.
 */
async function askRunYes(cases, alone = false) {
  const need = cases.filter((c) => c.needsYes);
  if (!need.length) return [];
  const list = need.slice(0, 12).map((c) => `• ${c.id}: ${c.yesWhy || 'needs your yes'}`).join('\n') + (need.length > 12 ? `\n… and ${need.length - 12} more` : '');
  const ok = await askConfirm({ title: `${need.length} case(s) need your yes for this run`,
    message: `These cases change something for the whole organisation or create data that stays. They put back what they can at the end.\n\n${list}\n\nWithout your yes they are not run: they show as "not run — needs your yes" in the results and in Reports.`,
    confirmLabel: alone ? 'Yes, run it' : 'Yes, run them too', cancelLabel: alone ? 'Not now' : 'Run without them' });
  if (ok) return need.map((c) => c.id);
  return alone ? null : [];
}

/**
 * Starts a real automated run on the environment chosen in the top bar.
 * what = { phases: ['smoke', ...] } or { caseIds: [...] }, label (optional).
 * Several runs can go at once on different environments.
 */
/** Speed and parallel browsers chosen on the Runs page — only a Test Lab Admin has them; Production is always watch · 1. */
function runSpeed() {
  if (TL.env === 'PRODUCTION') return { speed: 'watch', workers: 1, browsers: ['chromium'], speedups: true, shareAdmin: false, employeeWorkers: 1 };
  if (!TL.me?.isAdmin) return { speed: 'auto', workers: 1, browsers: ['chromium'], speedups: true, shareAdmin: false, employeeWorkers: 1 };
  let s = {}; try { s = JSON.parse(localStorage.getItem(`tl.runSpeed.${TL.me.id}`) || '{}'); } catch { /* storage blocked */ }
  const browsers = (Array.isArray(s.browsers) ? s.browsers : []).filter((b) => ['chromium', 'chrome', 'edge', 'firefox'].includes(b));
  // a speed saved before 2-Dec-2026 (v < 2) was the old default "watch" in most cases: start again from Automatic
  const speed = s.v >= 2 && ['auto', 'watch', 'fast', 'background'].includes(s.speed) ? s.speed : 'auto';
  return { speed, workers: Math.min(12, Math.max(1, Number(s.workers) || 1)), browsers: browsers.length ? browsers : ['chromium'], speedups: s.speedups !== false,
    // Phase 2 (2-Dec-2026): every browser on the Run-as Admin login (after the tester's check), employee cases on several logins
    shareAdmin: s.shareAdmin === true, employeeWorkers: Math.min(6, Math.max(1, Number(s.employeeWorkers) || 1)) };
}

/** The lane a case runs in with several browsers (config/lanes.js): parallel, employee, slow, alone, or one (one at a time). */
const laneOfCase = (c) => c.lane || (c.oneAtATime ? 'one' : (c.stepRunner ? 'one' : 'parallel'));

/**
 * The speed a run will use (the same rule as server/routes/automation.js resolveSpeed; speed plan, 2-Dec-2026):
 * Automatic = Smoke only → watch · Regression or E2E, or more than 50 cases → background · anything else → fast.
 */
function resolveRunSpeed(sp, list) {
  if (TL.env === 'PRODUCTION') return 'watch';
  if (['watch', 'fast', 'background'].includes(sp.speed)) return sp.speed;
  if (sp.speedups === false) return 'watch';
  const phases = [...new Set(list.map((c) => c.phase))];
  if (phases.length && phases.every((p) => p === 'smoke')) return 'watch';
  if (phases.some((p) => p === 'regression' || p === 'e2e') || list.length > 50) return 'background';
  return 'fast';
}

/** Estimated seconds with this speed and number of browsers.
 *  Parallel-safe cases share the browsers; one-at-a-time cases run on one browser beside them. */
function speedEstimate(list, estimates, { speed, workers, browsers = ['chromium'], speedups = true, employeeWorkers = 1 }) {
  const factor = resolveRunSpeed({ speed, speedups }, list) === 'watch' ? 1 : 0.8;   // no 0.4 s pause between actions
  const sum = (l) => l.reduce((a, c) => a + (estimates[c.id] || 0), 0) * factor;
  let one;                                               // time for ONE browser type
  if (workers <= 1) one = sum(list);
  else if (speedups !== false) {
    // Phase 2 lanes: side by side on the free browsers, employee cases on their own browsers, slow / not yet sorted
    // cases on one browser, all three at the same time; then the "alone" cases, with nothing else running
    const of = (...lanes) => list.filter((c) => lanes.includes(laneOfCase(c)));
    const P = sum(of('parallel')); const E = sum(of('employee')); const O = sum(of('slow', 'one')); const A = sum(of('alone'));
    const ew = Math.max(1, Math.min(employeeWorkers, workers));
    const free = Math.max(1, workers - (E ? ew : 0) - (O ? 1 : 0));
    one = Math.max(P / free, E / ew, O) + A;
  } else {
    const solo = sum(list.filter((c) => c.oneAtATime));
    const shared = sum(list.filter((c) => !c.oneAtATime));
    one = workers === 2 ? Math.max(solo, shared)         // one browser each group, side by side
      : Math.max(solo, shared / (workers - 1));          // one browser for the solo group, the rest share
  }
  return one * Math.max(1, browsers.length);             // browser types run one after another
}

async function startRun(what) {
  // a retest can be run with other data: the tester picks the logins first (what.chooseLogins)
  let picked = null;
  if (what.chooseLogins) {
    picked = await chooseLogins({ title: what.chooseTitle || 'Run with which logins?', message: what.chooseMessage || '', confirmLabel: 'Run now',
      usedLogins: what.usedLogins || [], usedLabel: what.usedLabel || 'Same data as when the bug was found', usedEnv: what.usedEnv || '' });
    if (picked === null) return;
  }
  const { chooseLogins: _c, chooseTitle: _t, chooseMessage: _m, usedLogins: _u, usedLabel: _l, usedEnv: _e, ...body } = what;
  const go = async (runCode) => {
    const runAs = picked || JSON.parse(localStorage.getItem(`tl.runAs.${TL.me.id}.${TL.env}`) || '{}');   // picked now, or the saved "Run as" choice
    // The tester's yes, asked from ANY page (tester, 3-Dec-2026: "if a case needs the tester's yes, ask via the UI — don't
    // skip it silently"): the Smoke / Sanity / Regression / E2E pages, bug retests … ask here for the cases of the run that
    // need it. The Runs page and "Run this case" ask themselves and pass body.yes, so they are not asked twice.
    if (body.yes === undefined && !body.prepareEmployees) {
      const all = await automatedCases().catch(() => []);
      const ids = Array.isArray(body.caseIds) && body.caseIds.length ? new Set(body.caseIds.map((x) => String(x).toUpperCase())) : null;
      const phases = [].concat(body.phases || []);
      const inRun = all.filter((c) => (ids ? ids.has(String(c.id).toUpperCase()) : phases.length && (c.phases || [c.phase]).some((p) => phases.includes(p)))
        && (body.includeUnapproved ? !['retired', 'deferred'].includes(c.state) : !c.state || c.state === 'active'));
      const yes = await askRunYes(inRun, inRun.length > 0 && inRun.every((c) => c.needsYes));
      if (yes === null) return;
      body.yes = yes;
    }
    // Run as from ANY page (tester, 3-Dec-2026: a Smoke run started from the Smoke page used an Admin whose organisation
    // was not known, beside an Employee of "forleave"): say it before the run, not after 46 failures
    if (TL.env !== 'PRODUCTION' && !what.prepareEmployees && runAs.adminAccountId && runAs.employeeAccountId) {
      const accs = ((await api('/api/testers').catch(() => [])).find((t) => t.id === TL.me.id)?.accounts || []);
      const a = accs.find((x) => x.id === Number(runAs.adminAccountId)); const e = accs.find((x) => x.id === Number(runAs.employeeAccountId));
      const label = (x) => `${x?.display_name || x?.username || '?'} (organisation ${x?.tenant || 'not known'})`;
      if (a && e && (!a.tenant || !e.tenant || a.tenant !== e.tenant)) {
        const ok = await askConfirm({ title: 'Run as: check the two logins',
          message: `This run signs in as Admin ${label(a)} and Employee ${label(e)}. ${!a.tenant || !e.tenant
            ? 'An organisation was not read when the login was checked (US3 3.10.5 changed the sign-in): remove that login under My HRMNest logins and add it again, so Test Lab reads its name and organisation. '
            : ''}Cases where the Admin works on the Employee's data (attendance, leave, approvals) need both in the SAME organisation and will fail otherwise. Change them under Runs › Run as, or run anyway.`,
          confirmLabel: 'Run anyway', cancelLabel: 'Change Run as' });
        if (!ok) { location.hash = '#/runs'; return; }
      }
    }
    // Only ONE of the two Run-as logins saved (tester, 3-Dec-2026: "if either login is there, start the run"): the run
    // starts, and the cases that sign in with the missing one do not run (test-data issue). Say how many, first.
    // No saved login at all: the run uses .env, so nothing is said here.
    if (!what.prepareEmployees && !body.discovery) {
      const saved = ((await api('/api/testers').catch(() => [])).find((t) => t.id === TL.me.id)?.accounts || [])
        .filter((a) => a.environment === TL.env && a.check_status === 'ok');
      const isAdmin = (a) => /\b(Admin|Owner)\b/.test(a.hrm_role || '');
      const missing = !saved.length ? '' : !saved.some(isAdmin) ? 'Admin' : !saved.some((a) => !isAdmin(a)) ? 'Employee' : '';
      if (missing) {
        const all = await automatedCases().catch(() => []);
        const ids = Array.isArray(body.caseIds) && body.caseIds.length ? new Set(body.caseIds.map((x) => String(x).toUpperCase())) : null;
        const phases = [].concat(body.phases || []);
        const inRun = all.filter((c) => (ids ? ids.has(String(c.id).toUpperCase()) : phases.length && (c.phases || [c.phase]).some((p) => phases.includes(p)))
          && (body.includeUnapproved ? !['retired', 'deferred'].includes(c.state) : !c.state || c.state === 'active')
          && (TL.env !== 'PRODUCTION' || c.prodSafe));
        const without = inRun.filter((c) => (c.signsInAs || []).includes(missing.toLowerCase())).length;
        if (without) {
          const every = without >= inRun.length;
          const ok = await askConfirm({ title: `No ${missing} login for ${envName()}`,
            message: `You have no ${missing} login saved for ${envName()}. ${every ? `All ${inRun.length}` : `About ${without} of the ${inRun.length}`} case(s) in this run sign in as the ${missing}: they will not run, and each is reported as a test-data issue. ${every ? '' : 'The other cases run. '}\n\nTo run them too, add an ${missing} login in My HRMNest logins.`,
            confirmLabel: every ? 'Run anyway' : 'Run the other cases', cancelLabel: 'Add a login' });
          if (!ok) { location.hash = '#/logins'; return; }
        }
      }
    }
    // On-demand test data (1-Dec-2026): a run creates only what its cases need. QA employees are permanent
    // (HRMNest cannot delete them), so the tester is asked once before such a run.
    let allowEmployees = false;
    if (TL.env !== 'PRODUCTION' && Array.isArray(body.caseIds) && body.caseIds.length) {
      const plan = await api('/api/run-plan', { env: TL.env.toLowerCase(), caseIds: body.caseIds, ...runAs }).catch(() => null);
      if (plan?.employees?.length) {
        const ok = await askConfirm({ title: 'This run may create QA employees',
          message: `To run these cases, Test Lab may need to create ${plan.employees.length} QA employee(s) in your organisation ${plan.organisation || ''} on ${envName()}: ${plan.employees.map((e) => e.name).join(', ')}. Employees cannot be deleted in HRMNest. Each gets its own new e-mail address, and its login is saved for you. Anything else a case needs (a branch, a leave type, a shift) is created only if it is missing.`,
          confirmLabel: 'Create if needed and run', cancelLabel: 'Not now' });
        if (!ok) return;
        allowEmployees = true;
      }
    }
    const r = await api('/api/run', { env: TL.env.toLowerCase(), ...body, ...runAs, ...runSpeed(), runCode, allowEmployees });
    const where = r.onTesterComputer ? `your computer (${r.computer})` : 'this computer';
    toast(`▶ ${r.label} started on ${envName()}${r.cases.length ? ` — ${r.cases.length} case(s)` : ''}. ${r.speed === 'background' ? `It runs in the background on ${where}, with no browser window` : `A browser opens on ${where}${r.speed === 'watch' ? ', with a short pause between steps' : ''}`}; follow it in Runs.`
      + (r.workersAsked > r.workers ? ` Using ${r.workers} browser(s), not ${r.workersAsked}: one saved Admin login per browser.` : ''));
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
