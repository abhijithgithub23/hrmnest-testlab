// ------------------------------------------------------------------
// Dashboard — every number comes from /api/dashboard (real data).
// ------------------------------------------------------------------
TL.views.dashboard = async (root) => {
  const d = await api(`/api/dashboard?env=${encodeURIComponent(TL.env)}`);
  const kpi = (value, label, cls = '', href = '') => `<${href ? `a href="${href}"` : 'div'} class="kpi ${cls}" style="text-decoration:none;color:inherit"><div class="v">${value}</div><div class="l">${label}</div></${href ? 'a' : 'div'}>`;
  const suiteIcon = { E2E: '⇄', Smoke: '◎', Sanity: '✓', Regression: '↻' };

  root.innerHTML = `
    <div class="page-head">
      <div><h1>Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${esc(TL.me.name.split(' ')[0])}</h1>
      <p>${d.build ? `<b>${esc(envName())}</b> is on build <b class="mono">${esc(d.build.build_number)}</b>. Figures show the latest result of each test case on this build.` : `<b>${esc(envName())}</b> has no current build yet — set it in Environments & Builds, or run an automated smoke test to detect it.`}</p></div>
    </div>

    <div class="kpis">
      ${kpi(d.totalCases, 'Total test cases', 'brand', '#/cases')}
      ${kpi(d.totals.Pass || 0, 'Passed (this build)', 'pass')}
      ${kpi(d.totals.Fail || 0, 'Failed (this build)', 'fail')}
      ${kpi(d.totals.Blocked || 0, 'Blocked (this build)', 'block')}
      ${kpi(d.totals['Not Run'] || 0, 'Not run (this build)', 'notrun')}
      ${d.totals.Recorded ? kpi(d.totals.Recorded, 'Recorded – awaiting ruling', 'notrun') : ''}
      ${kpi(d.pendingRetests, 'Pending retests', 'info', '#/retest')}
      ${kpi(d.verifiedBugs, 'Verified bugs', 'pass', '#/retest?view=verified')}
      ${kpi(d.regression.coveragePct + '%', `Regression coverage (${d.regression.cases} cases)`, 'brand', '#/suite/Regression')}
    </div>

    <div class="grid-2" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">
      ${d.suites.map((s) => `
        <a class="panel suite-card" href="#/suite/${esc(s.kind)}">
          <div class="row"><h2>${suiteIcon[s.kind] || '•'} ${esc(s.name)}</h2><span class="spacer"></span><span class="muted" title="▶ Run runs the automated ones; the others are run by hand or not automated yet">${s.stats.total} cases${s.stats.automated !== undefined ? ` · ${s.stats.automated} automated` : ''}</span></div>
          <div class="big">${s.stats.total ? Math.round(((s.stats.Pass) / s.stats.total) * 100) : 0}% <small class="muted" style="font-weight:400">passed in this build</small></div>
          ${stackBar(s.stats)}
        </a>`).join('')}
    </div>

    ${moduleTimesPanel(d)}

    <div class="grid-3">
      <section class="panel">
        <div class="panel-head"><h2>Environments</h2><span class="spacer"></span><a href="#/builds" class="btn btn-sm">Manage</a></div>
        ${d.currentBuilds.length ? d.currentBuilds.map((b) => `<div class="row" style="padding:6px 0;border-bottom:1px solid #eef1f0"><b>${esc(b.environment)}</b><span class="mono">${esc(b.build_number)}</span><span class="spacer"></span><small class="muted">${esc(b.release_date || b.created_at?.slice(0, 10) || '')}</small></div>`).join('') : '<p class="muted">No builds yet.</p>'}
      </section>
      <section class="panel">
        <div class="panel-head"><h2>Tester progress</h2><small class="muted">this build</small></div>
        ${d.testers.length ? d.testers.map((t) => `
          <div class="progress-line" style="margin-bottom:8px">
            <div><b>${esc(t.name)}</b><br><small class="muted">${t.executed} executed · ${t.passed} passed · ${t.retests} retests · ${t.assigned} assigned</small></div>
            <div class="meter" title="${t.executed} of ${t.assigned || t.executed} assigned"><div style="width:${t.assigned ? Math.min(100, Math.round((t.executed / t.assigned) * 100)) : (t.executed ? 100 : 0)}%"></div></div>
          </div>`).join('') : '<p class="muted">No testers yet.</p>'}
      </section>
      <section class="panel">
        <div class="panel-head"><h2>Recent activity</h2></div>
        ${d.activity.length ? `<ul class="activity">${d.activity.map((a) => `<li><div><b>${esc(a.user_name)}</b> ${esc(describeAction(a))}<br><small class="muted">${fmtDate(a.at)}</small></div></li>`).join('')}</ul>` : '<p class="muted">Nothing yet.</p>'}
      </section>
    </div>`;
};

/** 3725 → "1h 02m", 245 → "4m 05s", 38 → "38s" */
function fmtDur(sec) {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const s = sec % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : m ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

/**
 * "Time by module" — per module: ESTIMATED time for a full run of all its automated cases (per testing type),
 * and the time MEASURED on this build (latest automated result of each case).
 */
function moduleTimesPanel(d) {
  const measured = new Map((d.moduleTimes || []).map((r) => [r.module, r]));
  const est = d.moduleEstimates || [];
  const names = [...new Set([...est.map((e) => e.module), ...measured.keys()])];
  const rows = names.map((n) => ({ module: n, est: est.find((e) => e.module === n) || { sec: 0, cases: 0, measured: 0, phases: {} }, got: measured.get(n) }))
    .sort((a, b) => b.est.sec - a.est.sec);
  if (!rows.length) return `<section class="panel"><div class="panel-head"><h2>Time by module</h2></div><p class="muted">No automated test cases yet.</p></section>`;
  const phases = ['Smoke', 'Sanity', 'Regression', 'E2E'].filter((p) => est.some((e) => e.phases[p]));
  const estTotal = rows.reduce((a, r) => a + r.est.sec, 0);
  const gotTotal = rows.reduce((a, r) => a + (r.got?.total || 0), 0);
  const phaseTotal = (p) => est.reduce((a, e) => a + (e.phases[p]?.sec || 0), 0);
  const max = Math.max(1, ...rows.map((r) => r.est.sec));
  const estCell = (p) => (p ? `≈ ${fmtDur(p.sec)} <small class="muted">(${p.cases})</small>` : '<span class="muted">—</span>');
  return `
    <section class="panel">
      <div class="panel-head"><h2>Time by module</h2>
        <small class="muted">estimated full run · measured on ${d.build ? `build ${esc(d.build.build_number)}` : 'this build'}</small><span class="spacer"></span>
        <span class="pill" title="All automated cases, one after another">Estimated full run <b>≈ ${fmtDur(estTotal)}</b></span>
        <span class="pill" title="Latest automated result of each case on this build">Measured <b>${fmtDur(gotTotal)}</b></span></div>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">${phases.map((p) => `<span class="pill">${p} <b>≈ ${fmtDur(phaseTotal(p))}</b></span>`).join('')}</div>
      <div class="table-wrap"><table class="t">
        <thead><tr><th>Module</th>${phases.map((p) => `<th>${p} (est.)</th>`).join('')}<th>Estimated total</th><th>Measured (this build)</th><th>Avg / case</th><th>Slowest case</th><th>Last run</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td><b>${esc(r.module)}</b><div class="meter" style="margin-top:4px;height:6px" title="${Math.round((r.est.sec / estTotal) * 100)}% of the estimated full run"><div style="width:${Math.round((r.est.sec / max) * 100)}%"></div></div></td>
          ${phases.map((p) => `<td>${estCell(r.est.phases[p])}</td>`).join('')}
          <td><b>≈ ${fmtDur(r.est.sec)}</b><br><small class="muted">${r.est.cases} cases · ${r.est.measured} timed before</small></td>
          <td>${r.got ? `<b>${fmtDur(r.got.total)}</b><br><small class="muted">${r.got.cases} of ${r.est.cases} cases run</small>` : '<span class="muted">not run yet</span>'}</td>
          <td>${r.got ? fmtDur(r.got.avg) : '<span class="muted">—</span>'}</td>
          <td>${r.got?.slowest ? `<span class="cid">${esc(r.got.slowest.id)}</span> <small class="muted">${fmtDur(r.got.slowest.sec)}</small>` : '<span class="muted">—</span>'}</td>
          <td><small class="muted">${r.got ? esc(fmtDate(r.got.lastRun)) : '—'}</small></td></tr>`).join('')}</tbody>
      </table></div>
      <p class="muted" style="margin:8px 0 0"><small><b>Estimated</b> = for each case, its usual (median) time from past automated runs; a case never run takes the average of its module (or its testing type).
        Cases behind a yes or waiting for test data finish in seconds when skipped, and midnight / Time Machine cases can take up to an hour each when they really run.
        <b>Measured</b> = latest automated result of each case on this build (manual results have no duration).</small></p>
    </section>`;
}

function describeAction(a) {
  const map = { 'execution.record': `recorded a result for ${a.object_id}`, 'retest.record': `retested bug #${a.object_id}`, 'case.create': `created ${a.object_id}`, 'case.update': `edited ${a.object_id}`,
    'build.create': 'added a build', 'user.create': 'added a user', 'user.update': 'updated a user', 'role.permissions': 'changed role permissions', 'role.create': 'created a role',
    'bugs.import': 'imported bugs', 'run.start': `started automation run ${a.object_id}`, 'suite.add': 'added cases to a suite', 'suite.assign': 'assigned test cases', 'setup.first-admin': 'set up Test Lab' };
  return map[a.action] || a.action;
}
