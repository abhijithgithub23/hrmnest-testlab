// ------------------------------------------------------------------
// HRMNest Test Lab — page logic
// Talks only to the local backend (dashboard/server.js).
// Everything shown about a run comes from the real Playwright output.
// ------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const HOSTS = { us13: 'us13.hrmnest.com', us3: 'us3-test.hrmnest.com', production: 'hrmnest.com' };
const PHASE_HINT = { smoke: 'Critical paths', sanity: 'Changes & fixes', regression: 'Full coverage', e2e: 'Business flows' };

const state = {
  environments: [], phases: [], cases: [],
  env: 'us13', phase: 'smoke', modules: new Set(), unticked: new Set(), search: '',
  run: null, logFrom: 0, polling: null, live: [],
};

async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

const prettyModule = (m) => m.charAt(0).toUpperCase() + m.slice(1);
const envName = () => state.environments.find((e) => e.key === state.env)?.name || '';

// ================= 1. Servers =================
function renderEnvironments() {
  $('envCards').innerHTML = state.environments.map((e) => {
    const cls = e.key === 'production' ? 'prod' : e.key === 'us3' ? 'us3' : 'us13';
    const lock = e.needsConfirmation ? '<svg class="lock" viewBox="0 0 24 24"><path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2"/><rect x="4.5" y="10" width="15" height="11" rx="2.5" fill="currentColor"/></svg>' : '';
    const build = e.lastBuild ? `Last seen build <b>${esc(e.lastBuild.build)}</b>` : 'No run yet';
    const note = e.key === 'production' ? (e.ready ? 'Read-only cases · run code needed' : 'Accounts not set in .env yet') : build;
    return `<button class="env-card ${cls} ${state.env === e.key ? 'selected' : ''}" data-env="${e.key}">
        <span class="tick"></span>
        <div class="env-name">${lock}${esc(e.name)}</div>
        <div class="env-host">${HOSTS[e.key] || ''}</div>
        <div class="env-build">${note}</div>
      </button>`;
  }).join('');
  document.querySelectorAll('.env-card').forEach((card) => card.addEventListener('click', () => {
    state.env = card.dataset.env; state.modules.clear(); state.unticked.clear(); render();
  }));
}

// ================= 2. Phases =================
function renderPhases() {
  $('phaseTabs').innerHTML = state.phases.map((p) => {
    const count = state.cases.filter((c) => c.phase === p.key).length;
    return `<button class="${state.phase === p.key ? 'active' : ''}" data-phase="${p.key}" ${count ? '' : 'disabled'} title="${count ? '' : 'No approved cases yet'}">
      ${esc(p.name)}<small>${count ? `${count} cases` : PHASE_HINT[p.key]}</small></button>`;
  }).join('');
  document.querySelectorAll('#phaseTabs button').forEach((b) => b.addEventListener('click', () => {
    state.phase = b.dataset.phase; state.modules.clear(); state.unticked.clear(); render();
  }));
}

// ================= 3. Modules and cases =================
function phaseCases() {
  return state.cases.filter((c) => c.phase === state.phase && (state.env !== 'production' || c.prodSafe));
}

function renderModules() {
  const cases = phaseCases();
  const modules = [...new Set(cases.map((c) => c.module))];
  if (!state.modules.size) modules.forEach((m) => state.modules.add(m));
  $('emptyPhase').classList.toggle('hidden', modules.length > 0);
  $('moduleChips').innerHTML = modules.map((m) => `<button class="chip ${state.modules.has(m) ? 'on' : ''}" data-module="${m}">
      ${esc(prettyModule(m))}<span class="count">${cases.filter((c) => c.module === m).length}</span></button>`).join('');
  document.querySelectorAll('.chip').forEach((chip) => chip.addEventListener('click', () => {
    const m = chip.dataset.module;
    state.modules.has(m) ? state.modules.delete(m) : state.modules.add(m);
    renderModules(); renderCases();
  }));
}

function visibleCases() {
  const q = state.search.toLowerCase();
  return phaseCases().filter((c) => state.modules.has(c.module) && (!q || `${c.id} ${c.name}`.toLowerCase().includes(q)));
}

function selectedCases() { return visibleCases().filter((c) => !state.unticked.has(c.id)); }

function renderCases() {
  const list = visibleCases();
  $('caseList').innerHTML = list.map((c) => {
    const on = !state.unticked.has(c.id);
    const tags = [c.tags.includes('negative') ? '<span class="tag neg">Negative</span>' : '<span class="tag">Positive</span>',
      c.prodSafe ? '<span class="tag safe">Prod-safe</span>' : ''].join('');
    return `<label class="case ${on ? '' : 'off'}">
        <input type="checkbox" data-id="${c.id}" ${on ? 'checked' : ''}>
        <span class="cid">${c.id}</span><span class="cname">${esc(c.name)}</span><span class="tags">${tags}</span>
      </label>`;
  }).join('');
  document.querySelectorAll('#caseList input').forEach((box) => box.addEventListener('change', () => {
    box.checked ? state.unticked.delete(box.dataset.id) : state.unticked.add(box.dataset.id);
    box.closest('.case').classList.toggle('off', !box.checked);
    renderRunSummary();
  }));
  $('selectAll').checked = list.every((c) => !state.unticked.has(c.id));
  renderRunSummary();
}

function renderRunSummary() {
  const n = selectedCases().length;
  const mods = [...state.modules].map(prettyModule).join(', ') || 'no modules';
  const phase = state.phases.find((p) => p.key === state.phase)?.name || '';
  $('runSummary').innerHTML = n
    ? `Ready to run <b>${n}</b> ${phase} test case${n === 1 ? '' : 's'} on <b>${esc(envName())}</b> · ${esc(mods)}.<br><span style="color:var(--ink-3);font-size:13px">A Chromium window will open so you can watch every step.</span>`
    : 'Choose at least one test case to run.';
  const btn = $('runBtn');
  btn.classList.toggle('prod', state.env === 'production');
  btn.querySelector('span').textContent = state.env === 'production' ? 'Start Production run…' : 'Start run';
  btn.disabled = !n || state.run?.status === 'running';
}

function render() { renderEnvironments(); renderPhases(); renderModules(); renderCases(); }

// ================= Running =================
async function startRun(runCode) {
  const caseIds = selectedCases().map((c) => c.id);
  try {
    const run = await api('/api/run', { env: state.env, phase: state.phase, modules: [...state.modules], caseIds, runCode });
    state.run = { id: run.runId, total: run.cases.length, status: 'running', order: run.cases };
    state.logFrom = 0; state.live = [];
    $('log').textContent = ''; $('liveList').innerHTML = '';
    $('results').innerHTML = '<p class="empty">Running… results appear when the run finishes.</p>';
    $('htmlReportLink').classList.add('hidden');
    setMessage(`Run started. Watch the Chromium window — ${run.cases.length} case(s) will run one after another.`);
    $('stopBtn').disabled = false;
    updateLive('running');
    clearInterval(state.polling); state.polling = setInterval(poll, 1200);
    return true;
  } catch (err) { setMessage(err.message, true); return false; }
}

function setMessage(text, isError = false) { $('runMessage').textContent = text; $('runMessage').classList.toggle('error', isError); }

// Playwright list-reporter lines look like:  "  ok 3 tests\smoke\login.spec.js:52:3 › … › SMK-LGN-03 … (7.2s)"
function parseLine(line) {
  const m = line.match(/^\s*(ok|x|✓|✘|-)\s+\d+\s+.*?((?:SMK|SAN|REG|E2E)-[A-Z]+-\d+)\s+(.*?)(?:\s+@\S+)*\s*(?:\((\d+(?:\.\d+)?m?s)\))?\s*$/);
  if (!m) return null;
  const status = m[1] === 'ok' || m[1] === '✓' ? 'pass' : m[1] === '-' ? 'skip' : 'fail';
  return { status, id: m[2], name: m[3].replace(/@\S+/g, '').trim(), time: m[4] || '' };
}

async function poll() {
  let s;
  try { s = await api(`/api/status?from=${state.logFrom}`); } catch { return; }
  if (s.status === 'idle') return;
  if (s.log.length) {
    $('log').textContent += s.log.join('\n') + '\n';
    for (const line of s.log) {
      const item = parseLine(line);
      if (item && !state.live.some((x) => x.id === item.id)) {
        state.live.push(item);
        $('liveList').insertAdjacentHTML('beforeend', `<li><span class="ico ${item.status}">${item.status === 'pass' ? '✓' : item.status === 'fail' ? '✕' : '–'}</span><b class="cid">${item.id}</b><span>${esc(item.name)}</span><span class="t">${item.time}</span></li>`);
      }
    }
    $('liveList').scrollTop = $('liveList').scrollHeight;
  }
  state.logFrom = s.logLength;
  if (state.run) state.run.status = s.status;
  updateLive(s.status);
  if (s.status !== 'running') {
    clearInterval(state.polling);
    $('stopBtn').disabled = true;
    if (s.summary) showResults(s.summary, s.runId);
    setMessage(s.status === 'passed' ? 'Run finished — everything passed.' : `Run ${s.status}.`);
    loadHistory(); renderRunSummary();
  }
}

function updateLive(status) {
  const total = state.run?.total || 0;
  const done = state.live.length;
  const count = (st) => state.live.filter((x) => x.status === st).length;
  $('cntPassed').textContent = count('pass');
  $('cntFailed').textContent = count('fail');
  $('cntSkipped').textContent = count('skip');
  $('cntLeft').textContent = Math.max(0, total - done);
  $('meterFill').style.width = (total ? Math.round((done / total) * 100) : 0) + '%';
  const badge = $('runState');
  const map = { running: ['badge-run', 'Running'], passed: ['badge-pass', 'Passed'] };
  const [cls, label] = map[status] || (status === 'idle' ? ['badge-idle', 'Idle'] : ['badge-fail', status.charAt(0).toUpperCase() + status.slice(1)]);
  badge.className = `badge ${cls}`; badge.textContent = label;
  const next = state.run?.order?.[done];
  const nextCase = state.cases.find((c) => c.id === next);
  $('nowRunning').innerHTML = status === 'running' && nextCase ? `<span class="pulse"></span>Now running <b>${nextCase.id}</b> — ${esc(nextCase.name)}` : '';
  $('runBtn').disabled = status === 'running';
}

function showResults(summary, runId) {
  const pill = (st) => `<span class="pill ${st === 'Passed' ? 'pass' : st === 'Failed' ? 'fail' : 'skip'}">${st}</span>`;
  const shot = (t) => t.screenshot ? `<div class="row"><span>Screenshot</span><a href="/reports/${runId}/${t.screenshot}" target="_blank"><img src="/reports/${runId}/${t.screenshot}" alt="Screenshot of ${t.id}"></a></div>` : '';
  $('results').innerHTML = `
    <div class="result-meta">
      <span class="meta">Server <b>${esc(summary.environment)}</b></span>
      <span class="meta">Build <b>${esc(summary.build)}</b></span>
      <span class="meta">Type <b>${esc(summary.phase)}</b></span>
      <span class="meta">Passed <b>${summary.totals.passed}</b> · Failed <b>${summary.totals.failed}</b> · Skipped <b>${summary.totals.skipped}</b></span>
    </div>
    ${summary.tests.map((t) => `
      <details class="result" ${t.status === 'Failed' ? 'open' : ''}>
        <summary>${pill(t.status)}<span class="rid">${t.id}</span><span class="rname">${esc(t.name)}</span><span class="rtime">${t.durationSec}s</span></summary>
        <div class="body">
          <div class="row"><span>Expected</span><span>${esc(t.expected)}</span></div>
          <div class="row"><span>Actual</span><span>${esc(t.actual)}</span></div>
          ${t.failureType ? `<div class="row"><span>Failure type</span><span><span class="ftype">${esc(t.failureType)}</span></span></div>` : ''}
          ${t.error ? `<div class="row"><span>Error log</span><pre>${esc(t.error)}</pre></div>` : ''}
          ${shot(t)}
        </div>
      </details>`).join('')}`;
  const link = $('htmlReportLink');
  link.href = `/reports/${runId}/html/index.html`; link.classList.remove('hidden');
}

async function loadHistory() {
  const reports = await api('/api/reports');
  $('history').innerHTML = reports.map((r) => {
    const s = r.summary;
    const when = s ? new Date(s.started).toLocaleString() : r.id;
    const bar = !s ? 'none' : s.totals.failed ? 'fail' : '';
    const totals = s ? `${s.totals.passed} passed · ${s.totals.failed} failed · ${s.totals.skipped} skipped` : 'no summary';
    return `<div class="hist">
        <span class="bar ${bar}"></span>
        <div><div class="h1">${esc(s?.environment || '?')} · ${esc(s?.phase || '')} · build ${esc(s?.build || '?')}</div><div class="h2">${esc(when)} · ${totals}</div></div>
        <div class="links">${r.hasHtml ? `<a class="link" target="_blank" href="/reports/${r.id}/html/index.html">Report</a>` : ''}${s ? `<a class="link" target="_blank" href="/reports/${r.id}/summary.md">Summary</a>` : ''}</div>
      </div>`;
  }).join('') || '<p class="empty">No runs yet.</p>';
}

// ================= Buttons =================
$('runBtn').addEventListener('click', () => {
  if (state.env !== 'production') return startRun();
  $('prodCount').textContent = selectedCases().length;
  $('prodCode').value = ''; $('prodError').classList.add('hidden');
  $('prodDialog').showModal(); $('prodCode').focus();
});
$('prodCancel').addEventListener('click', () => $('prodDialog').close());
$('prodOk').addEventListener('click', async () => {
  const ok = await startRun($('prodCode').value);
  if (ok) $('prodDialog').close();
  else { $('prodError').textContent = $('runMessage').textContent; $('prodError').classList.remove('hidden'); }
});
$('prodCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('prodOk').click(); });
$('stopBtn').addEventListener('click', () => api('/api/stop', {}));
$('selectAll').addEventListener('change', (e) => {
  visibleCases().forEach((c) => (e.target.checked ? state.unticked.delete(c.id) : state.unticked.add(c.id)));
  renderCases();
});
$('caseSearch').addEventListener('input', (e) => { state.search = e.target.value; renderCases(); });

// ================= Start =================
(async () => {
  try {
    const options = await api('/api/options');
    Object.assign(state, { environments: options.environments, phases: options.phases, cases: options.cases });
    $('connection').textContent = 'Backend connected'; $('connection').classList.add('ok');
    render(); loadHistory();
    const s = await api('/api/status');
    if (s.status === 'running') { state.run = { total: s.selected.length, order: s.selected, status: 'running' }; state.polling = setInterval(poll, 1200); }
  } catch {
    $('connection').textContent = 'Backend not running — npm run dashboard'; $('connection').classList.add('bad');
  }
})();
