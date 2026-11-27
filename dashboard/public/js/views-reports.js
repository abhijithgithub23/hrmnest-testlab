// ------------------------------------------------------------------
// Reports — tables built on the server from real data; export to
// CSV (opens in Excel) and PDF.
// ------------------------------------------------------------------
TL.views.reports = async (root, kindParam) => {
  const list = await api('/api/reports-list');
  let kind = kindParam || list[0].kind;
  root.innerHTML = `
    <div class="page-head"><div><h1>Reports</h1><p>Generated from the stored results — never from samples.</p></div></div>
    <div class="panel stack">
      <div class="row"><div class="tabs" id="rTabs">${list.map((r) => `<button data-k="${r.kind}" class="${r.kind === kind ? 'on' : ''}">${esc(r.title.replace(/\s*\(.*\)$/, ''))}</button>`).join('')}</div>
        <span class="spacer"></span>
        ${can('reports.export') ? '<a class="btn btn-sm" id="xCsv">⬇ Excel (CSV)</a><a class="btn btn-sm" id="xPdf">⬇ PDF</a>' : ''}</div>
      <input type="search" id="rQ" placeholder="Filter rows…">
      <div id="rBody"></div>
    </div>`;
  let data = null;
  const draw = () => {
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
  await load();
};
