// ------------------------------------------------------------------
// Reports — tables built on the server from real data; export to
// CSV (opens in Excel) and PDF.
// The latest run on the chosen server is shown first, with its pass / fail counts, and the page reads itself
// again when a run starts, moves on or ends (tester, 3-Dec-2026: "after each run the report must be up to date").
// ------------------------------------------------------------------
TL.views.reports = async (root, kindParam) => {
  const list = await api('/api/reports-list');
  let kind = kindParam || list[0].kind;
  root.innerHTML = `
    <div class="page-head"><div><h1>Reports</h1><p>Generated from the stored results — never from samples. Up to date after every run: this page refreshes itself when a run moves on or ends.</p></div></div>
    <div class="panel stack" id="latestRuns"><p class="muted">Loading the latest runs…</p></div>
    <div class="panel stack">
      <div class="row"><div class="tabs" id="rTabs">${list.map((r) => `<button data-k="${r.kind}" class="${r.kind === kind ? 'on' : ''}">${esc(r.title.replace(/\s*\(.*\)$/, ''))}</button>`).join('')}</div>
        <span class="spacer"></span>
        ${can('reports.export') ? '<a class="btn btn-sm" id="xCsv">⬇ Excel (CSV)</a><a class="btn btn-sm" id="xPdf">⬇ PDF</a>' : ''}</div>
      <input type="search" id="rQ" placeholder="Filter rows…">
      <div id="rBody"></div>
    </div>`;
  let data = null;
  const draw = () => {
    if (!data || !$('#rBody')) return;
    const q = $('#rQ').value.toLowerCase();
    const rows = data.rows.filter((r) => !q || r.join(' ').toLowerCase().includes(q));
    $('#rBody').innerHTML = `<h2 style="margin-bottom:8px">${esc(data.title)}</h2>
      <div class="table-wrap"><table class="t"><thead><tr>${data.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i === 1 ? 'wrap' : ''}">${['Pass', 'Fail', 'Blocked', 'Not Run', 'Pending'].includes(c) ? badge(c) : esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${data.columns.length}" class="empty">No data yet.</td></tr>`}</tbody></table></div>
      <small class="muted">${rows.length} row(s) · generated ${fmtDate(data.generated)}</small>`;
  };
  const load = async () => {
    $('#rBody').innerHTML = '<p class="muted">Loading…</p>';
    data = await api(`/api/report/${kind}`);
    if ($('#xCsv')) { $('#xCsv').href = `/api/report/${kind}?format=csv`; $('#xPdf').href = `/api/report/${kind}?format=pdf`; }
    draw();
  };
  $$('#rTabs button').forEach((b) => b.addEventListener('click', () => { kind = b.dataset.k; $$('#rTabs button').forEach((x) => x.classList.toggle('on', x === b)); load(); }));
  $('#rQ').addEventListener('input', draw);
  await Promise.all([load(), loadLatestRuns()]);

  // Up to date after every run: the live run list (the same one the Runs page uses) says when a run starts, moves
  // on or ends; then the latest runs and the open report are read again (at most every 5 s). Closed when the page is left.
  TL.reportStream?.close();
  let lastSeen = ''; let pending = null;
  const stream = new EventSource('/api/runs/stream');
  TL.reportStream = stream;
  stream.onmessage = (e) => {
    if (!location.hash.startsWith('#/reports')) { stream.close(); return; }
    let runs = []; try { runs = JSON.parse(e.data); } catch { return; }
    const sig = runs.map((r) => `${r.id}:${r.status}:${r.progress?.done ?? ''}`).join('|');
    if (sig === lastSeen) return;
    const first = !lastSeen; lastSeen = sig;
    if (first || pending) return;
    pending = setTimeout(async () => {
      pending = null;
      if (!location.hash.startsWith('#/reports')) return;
      await loadLatestRuns();
      data = await api(`/api/report/${kind}`).catch(() => data); draw();
    }, 5000);
  };
};

/** The latest runs on the chosen server: what ran, when, as whom, and how many cases passed / failed / were not run. */
async function loadLatestRuns() {
  const box = $('#latestRuns'); if (!box) return;
  let runs = [];
  try { runs = await api(`/api/report-latest-runs?env=${encodeURIComponent(TL.env)}&limit=6`); } catch (err) { box.innerHTML = `<p class="muted">${esc(err.message)}</p>`; return; }
  if (!runs.length) { box.innerHTML = `<h2 style="margin:0">Latest run on ${esc(envName())}</h2><p class="muted">No run on ${esc(envName())} yet.</p>`; return; }
  const n = (v) => Number(v || 0);
  const r0 = runs[0];
  const counts = (r) => `<span class="status s-Pass">✔ ${n(r.pass)} passed</span> <span class="status s-Fail">✖ ${n(r.fail)} failed</span>${n(r.blocked) ? ` <span class="status s-Blocked">■ ${n(r.blocked)} blocked</span>` : ''} <span class="status s-NotRun">○ ${n(r.not_run)} not run</span>${n(r.recorded) ? ` <span class="tag">${n(r.recorded)} recorded</span>` : ''}`;
  const who = (r) => (r.logins || []).map((l) => `${esc(l.role)}: ${esc(l.name || '(name not read)')}${l.organisation && l.organisation !== 'not read' ? ` · ${esc(l.organisation)}` : ''}`).join(' · ');
  box.innerHTML = `
    <div class="row"><h2 style="margin:0">Latest run on ${esc(envName())}</h2><span class="spacer"></span><a class="btn btn-sm" href="#/runs">Runs</a> <a class="btn btn-sm" href="#/failures">Failed cases</a></div>
    <div class="latest-run">
      <div><b>${esc(r0.label || 'Run')}</b> <small class="muted">· started ${esc(fmtDate(r0.started))}${r0.build ? ` · build ${esc(r0.build)}` : ''} · ${r0.state === 'finished' ? `finished ${esc(fmtDate(r0.finished || r0.last_result))}` : 'still going, or stopped before the end — the numbers so far'}</small></div>
      <div class="latest-counts">${counts(r0)} <b style="margin-left:6px">${n(r0.total)} case(s)</b>${r0.passRate !== null ? ` <small class="muted">· ${r0.passRate}% of the cases that ran passed</small>` : ''}</div>
      ${who(r0) ? `<small class="muted">Ran as — ${who(r0)}</small>` : ''}
    </div>
    ${runs.length > 1 ? `<details><summary class="muted">Earlier runs on ${esc(envName())} (${runs.length - 1})</summary><div class="table-wrap"><table class="t"><thead><tr><th>Run</th><th>Started</th><th>Build</th><th>Cases</th><th>Passed</th><th>Failed</th><th>Not run</th><th>Ran as</th></tr></thead><tbody>
      ${runs.slice(1).map((r) => `<tr><td class="wrap">${esc(r.label || r.run_id)}<br><small class="mono muted">${esc(r.run_id)}</small></td><td>${esc(fmtDate(r.started))}</td><td class="mono">${esc(r.build || '')}</td><td>${n(r.total)}</td><td>${n(r.pass)}</td><td>${n(r.fail)}${n(r.blocked) ? ` (+${n(r.blocked)} blocked)` : ''}</td><td>${n(r.not_run)}</td><td class="wrap"><small>${who(r) || '—'}</small></td></tr>`).join('')}
    </tbody></table></div></details>` : ''}`;
}
