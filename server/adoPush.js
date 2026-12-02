// ------------------------------------------------------------------
// Push Test Lab bugs to ADO (tester's decisions, 30-Nov-2026):
//  - the tester pushes one bug, the selected bugs, or all at once, after one confirmation;
//  - each becomes an ADO Bug in state "Ready To Work" (Settings: ado.state.pushed), with the
//    tag "test-lab", in the tester's chosen area path, assigned to nobody, created under the
//    tester's own ADO name (their token);
//  - title, steps to reproduce, expected and actual result, severity, priority, found-in build,
//    and the screenshots / recordings as attachments;
//  - the ADO ID is saved on the Test Lab bug, so a bug is never pushed twice. Bugs already
//    verified in Test Lab are not pushed (they would arrive in ADO as new work).
// Never twice, even when the answer from ADO is lost: before the create, the bug is marked
// "push started"; if it is still marked on the next push, Test Lab first looks in ADO for the
// bug it may have created (same title, tag test-lab, created by me, our hidden reference).
// ------------------------------------------------------------------
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { all, get, run, setting } = require('./db');
const { ADO_TAG, AdoError, adoRequest, connectionRow, typeInfo, clientFor, markRefused, findState } = require('./ado');
const { lastRetest } = require('./workflow');
const { ATTACH_DIR, evidenceOf } = require('./evidence');
const { recordAdoState } = require('./adoSync');

// ---- one-time additions (safe to repeat) ----
for (const sql of [
  "ALTER TABLE bugs ADD COLUMN ado_url TEXT DEFAULT ''",       // the bug's page in ADO
  'ALTER TABLE bugs ADD COLUMN ado_pushed_by INTEGER',          // the Test Lab tester who pushed it (stage 2 syncs only your own)
  'ALTER TABLE bugs ADD COLUMN ado_pushed_at TEXT',
  'ALTER TABLE bugs ADD COLUMN ado_push_started_at TEXT',       // set while a push is on its way; cleared when it is saved
]) { try { run(sql); } catch { /* column already there */ } }
// One id per Test Lab installation: local bug numbers (L12) repeat between testers' computers
run("INSERT OR IGNORE INTO settings (key, value) VALUES ('testlab.instance', ?)", crypto.randomBytes(4).toString('hex'));

// Fields Test Lab can leave empty when ADO refuses the value (State: created first, then moved)
const OPTIONAL = { 'System.State': 'State', 'Microsoft.VSTS.Build.FoundIn': 'Found In', 'Microsoft.VSTS.Common.Severity': 'Severity', 'Microsoft.VSTS.Common.Priority': 'Priority' };
const STANDARD_SEVERITIES = ['1 - Critical', '2 - High', '3 - Medium', '4 - Low'];

const html = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r?\n/g, '<br>');
const titleFor = (bug) => String(bug.title || '').trim().slice(0, 255);
const isVerified = (bug) => lastRetest(bug.id)?.result === 'Verified';
const label = (bug) => bug.ado_id || `L${bug.id}`;

/** Which bugs a push would send, and which it skips (with the reason). ids = [...] or everything = true. */
function planPush({ ids = [], everything = false }) {
  const bugs = everything
    ? all("SELECT * FROM bugs WHERE COALESCE(ado_id, '') = '' AND dismissed_at IS NULL ORDER BY id")   // "Push all": dismissed bugs left out
    : [...new Set(ids.map(Number))].map((id) => get('SELECT * FROM bugs WHERE id = ?', id)).filter(Boolean);
  const push = []; const skip = [];
  for (const b of bugs) {
    const row = { id: b.id, label: label(b), title: b.title };
    if (b.ado_id) skip.push({ ...row, why: `already in ADO as #${b.ado_id}` });
    else if (isVerified(b)) skip.push({ ...row, why: 'already verified in Test Lab' });
    else push.push(row);
  }
  return { push, skip };
}

/** ADO priority 1–4 from Test Lab's P0–P3. */
function priorityFor(p) {
  const m = String(p || '').trim().match(/^P([0-3])$/i);
  if (m) return Number(m[1]) + 1;
  return /^[1-4]$/.test(String(p || '').trim()) ? Number(p) : null;
}

/** ADO severity ("2 - High") from Test Lab's severity ("High"), using the values this ADO allows. */
function severityFor(sev, allowed) {
  const list = allowed?.length ? allowed : STANDARD_SEVERITIES;
  const s = String(sev || '').trim();
  if (!s) return null;
  if (list.includes(s)) return s;
  const word = (s.match(/critical|high|medium|low/i) || [])[0];
  return word ? list.find((v) => new RegExp(`\\b${word}\\b`, 'i').test(v)) || null : null;
}

/**
 * The text of the ADO bug, in the team's bug report template (tester, 1-Dec-2026; server/bugReport.js):
 * Module, Feature, Steps to Reproduce, Expected / Actual Result, Severity, Priority, Environment, Build,
 * Browser, Reported By / Date, Attachment/Link, Remarks — then notes and our hidden reference.
 * Bug ID, Bug Summary and Status are ADO's own (its ID, the Title, the State).
 */
function reproHtml(bug, user, ref, notes) {
  const { bugReportFields } = require('./bugReport');
  const fields = bugReportFields({ ...bug, reported_by: bug.reported_by || user.name });
  const value = (label) => fields.find((x) => x.label === label)?.value || '';
  const line = (label) => `<div><b>${label}:</b> ${html(value(label) || '-')}</div>`;
  const part = (title, text) => (String(text || '').trim() ? `<div><b>${title}</b></div><div>${html(String(text).trim())}</div><br>` : '');
  return [
    line('Module'), line('Feature'), '<br>',
    part('Steps to Reproduce', value('Steps to Reproduce')),
    part('Expected Result', value('Expected Result')),
    part('Actual Result', value('Actual Result')),
    line('Severity'), line('Priority'), line('Environment'), line('Build'), line('Browser'),
    line('Reported By'), line('Reported Date'), line('Attachment/Link'), line('Remarks'), '<br>',
    notes.length ? part('Notes', notes.join('\n')) : '',
    `<div style="color:#888;font-size:11px">Raised from HRMNest Test Lab by ${html(user.name)} · Test Lab ref: ${html(ref)}</div>`,
  ].join('');
}

/** The ADO fields of a new bug. */
function fieldsFor(bug, info, row, user, ref, notes) {
  const known = info.fieldRefs || [];
  const has = (ref2) => !known.length || known.includes(ref2);   // field list unknown (older server): send the common ones
  const f = { 'System.Title': titleFor(bug), 'System.AreaPath': row.area_path, 'System.Tags': ADO_TAG };
  f[has('Microsoft.VSTS.TCM.ReproSteps') ? 'Microsoft.VSTS.TCM.ReproSteps' : 'System.Description'] = reproHtml(bug, user, ref, notes);
  const priority = priorityFor(bug.priority);
  if (priority && has('Microsoft.VSTS.Common.Priority')) f['Microsoft.VSTS.Common.Priority'] = priority;
  const severity = severityFor(bug.severity, info.severities);
  if (severity && has('Microsoft.VSTS.Common.Severity')) f['Microsoft.VSTS.Common.Severity'] = severity;
  const buildField = setting('ado.field.build');
  const found = [String(bug.last_failed_env || '').toUpperCase(), bug.found_in_build].filter(Boolean).join(' ');
  if (buildField && bug.found_in_build && has(buildField)) f[buildField] = found;
  const state = findState(info, setting('ado.state.pushed'));
  if (state) f['System.State'] = state;
  return f;
}

const patchOps = (fields, relations = []) => [
  ...Object.entries(fields).map(([ref, value]) => ({ op: 'add', path: `/fields/${ref}`, value })),
  ...relations.map((value) => ({ op: 'add', path: '/relations/-', value })),
];

/** True when ADO refused the bug because of the value of this field (rule error TF401320). */
function refusedField(err, ref) {
  if (err.adoStatus !== 400 || !/TF401320/.test(err.message)) return false;
  return err.field === ref || new RegExp(`field ${OPTIONAL[ref]}\\b`, 'i').test(err.message);
}

/**
 * Creates the bug. When ADO refuses one of the optional values (e.g. a new bug may only start in
 * the first state, or a build name it does not know), that value is left out and the create retried.
 * Returns { item, dropped: [[ref, value]] }.
 */
async function createBug(conn, fields, relations) {
  const dropped = [];
  for (;;) {
    try {
      const item = await adoRequest(conn, 'POST', '/_apis/wit/workitems/$Bug', { body: patchOps(fields, relations), contentType: 'application/json-patch+json', timeoutMs: 60000 });
      return { item, dropped };
    } catch (err) {
      const ref = Object.keys(OPTIONAL).find((r) => r in fields && refusedField(err, r));
      if (!ref) throw err;
      dropped.push([ref, fields[ref]]); delete fields[ref];
    }
  }
}

/** An ADO bug an earlier, interrupted push of this Test Lab bug already created (or null). */
async function findEarlierPush(conn, title, ref, textField) {
  const query = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.WorkItemType] = 'Bug'
    AND [System.Tags] CONTAINS '${ADO_TAG}' AND [System.Title] = '${title.replace(/'/g, "''")}' AND [System.CreatedBy] = @me`;
  const found = await adoRequest(conn, 'POST', '/_apis/wit/wiql', { body: { query } });
  const ids = (found?.workItems || []).map((w) => w.id).slice(-50);
  if (!ids.length) return null;
  const items = (await adoRequest(conn, 'GET', '/_apis/wit/workitems', { query: { ids: ids.join(','), fields: `System.Id,System.Rev,System.State,System.ChangedDate,${textField}` } })).value || [];
  return items.find((i) => String(i.fields?.[textField] || '').includes(ref)) || null;
}

/** Saves the link Test Lab bug → ADO bug. */
function saveLink(conn, bug, item, userId, byName = '') {
  const other = get('SELECT id FROM bugs WHERE ado_id = ? AND id <> ?', String(item.id), bug.id);
  if (other) throw new AdoError(`Created in ADO as #${item.id}, but Test Lab already has another bug with that ADO ID (L${other.id}). Remove the duplicate in Test Lab, then push again.`);
  const url = item._links?.html?.href || `${conn.projectUrl}/_workitems/edit/${item.id}`;
  run(`UPDATE bugs SET ado_id = ?, ado_rev = ?, ado_state = ?, ado_url = ?, ado_changed_at = ?, ado_pushed_by = ?, ado_pushed_at = datetime('now'),
         ado_push_started_at = NULL, last_synced = datetime('now') WHERE id = ?`,
  String(item.id), Number(item.rev) || 1, item.fields?.['System.State'] || '', url, item.fields?.['System.ChangedDate'] || null, userId, bug.id);
  // the first line of the bug's ADO history (stage 2 adds every change the sync sees)
  recordAdoState(bug.id, item.id, '', item.fields?.['System.State'] || '', { rev: Number(item.rev) || 1, by: byName, at: item.fields?.['System.ChangedDate'] || null, source: 'push' });
  return { adoId: String(item.id), url, state: item.fields?.['System.State'] || '' };
}

/** Pushes one bug. Returns { adoId, url, state, notes }. */
async function pushOne(conn, info, row, user, bugId) {
  const bug = get('SELECT * FROM bugs WHERE id = ?', bugId);
  const ref = `TL-${setting('testlab.instance')}-L${bug.id}`;
  const textField = (info.fieldRefs || []).length && !info.fieldRefs.includes('Microsoft.VSTS.TCM.ReproSteps') ? 'System.Description' : 'Microsoft.VSTS.TCM.ReproSteps';

  // 1. an earlier push of this bug did not finish: it may already be in ADO
  if (bug.ado_push_started_at) {
    const earlier = await findEarlierPush(conn, titleFor(bug), ref, textField);
    if (earlier) return { ...saveLink(conn, bug, earlier, user.id, row.ado_user_name), notes: ['an earlier push had already created it in ADO: linked, not created again'] };
  }
  run("UPDATE bugs SET ado_push_started_at = datetime('now') WHERE id = ?", bug.id);
  const nothingCreated = () => run('UPDATE bugs SET ado_push_started_at = NULL WHERE id = ?', bug.id);

  // 2. screenshots and recordings (oldest first); one that ADO refuses is noted, the bug still goes
  const notes = []; const relations = [];
  try {
    for (const a of evidenceOf('bug', bug.id).reverse()) {
      const file = get('SELECT file_path FROM attachments WHERE id = ?', a.id);
      const full = path.join(ATTACH_DIR, file.file_path);
      if (!fs.existsSync(full)) { notes.push(`${a.original_name}: the file is missing in Test Lab, not attached.`); continue; }
      try {
        const up = await adoRequest(conn, 'POST', '/_apis/wit/attachments', { query: { fileName: a.original_name }, raw: fs.readFileSync(full), timeoutMs: 180000 });
        relations.push({ rel: 'AttachedFile', url: up.url, attributes: { comment: 'Proof from HRMNest Test Lab' } });
      } catch (err) {
        if (err.adoStatus === 401 || !err.definite) throw err;
        notes.push(`${a.original_name} (${(fs.statSync(full).size / 1048576).toFixed(1)} MB) was not accepted by ADO and stays in Test Lab: ${err.message}`);
      }
    }
  } catch (err) { nothingCreated(); throw err; }

  // 3. the bug itself
  const fields = fieldsFor(bug, info, row, user, ref, notes);
  const wantedState = fields['System.State'];
  let created;
  try { created = await createBug(conn, fields, relations); } catch (err) {
    if (err.definite) nothingCreated();     // ADO answered "no": nothing was created
    throw err;                              // no answer: keep the mark, the next push looks in ADO first
  }
  const result = saveLink(conn, bug, created.item, user.id, row.ado_user_name);
  const out = { ...result, notes: [...notes] };
  for (const [ref2, value] of created.dropped) if (ref2 !== 'System.State') out.notes.push(`ADO did not accept ${OPTIONAL[ref2]} "${value}", so it was left empty.`);

  // 4. ADO only lets a new bug start in its first state: move it to Ready To Work now
  if (wantedState && created.dropped.some(([ref2]) => ref2 === 'System.State')) {
    try {
      const moved = await adoRequest(conn, 'PATCH', `/_apis/wit/workitems/${created.item.id}`, { body: patchOps({ 'System.State': wantedState }), contentType: 'application/json-patch+json' });
      const movedState = moved.fields?.['System.State'] || wantedState;
      // "AND ado_rev < ?": the automatic sync may already have read this revision
      const saved = run("UPDATE bugs SET ado_rev = ?, ado_state = ?, ado_changed_at = ?, last_synced = datetime('now') WHERE id = ? AND COALESCE(ado_rev, 0) < ?",
        Number(moved.rev) || 0, movedState, moved.fields?.['System.ChangedDate'] || null, bug.id, Number(moved.rev) || 0);
      if (saved.changes) recordAdoState(bug.id, created.item.id, result.state, movedState, { rev: Number(moved.rev) || 0, by: row.ado_user_name, at: moved.fields?.['System.ChangedDate'] || null, source: 'push' });
      out.state = movedState;
    } catch (err) {
      out.notes.push(`Created in state "${result.state}", but ADO did not allow moving it to "${wantedState}": ${err.message}`);
    }
  }
  return out;
}

/**
 * Pushes the chosen bugs with the tester's own connection, one after the other.
 * Returns one line per bug: { id, label, title, ok, skipped?, adoId?, url?, state?, notes?, error? }.
 */
async function pushBugs(user, ids) {
  const row = connectionRow(user.id);
  if (!row) throw new AdoError('Connect your ADO first (Azure DevOps in the side panel).');
  if (row.check_status !== 'ok') throw new AdoError('ADO refused your token last time. Connect again in Azure DevOps (side panel).');
  if (!row.area_path) throw new AdoError('Choose the area path for new bugs in Azure DevOps (side panel) first.');
  const conn = clientFor(row); const info = typeInfo(row);
  const plan = planPush({ ids });
  const results = plan.skip.map((s) => ({ ...s, ok: false, skipped: true }));
  let stop = '';
  for (const item of plan.push) {
    if (stop) { results.push({ ...item, ok: false, error: `Not tried: ${stop}` }); continue; }
    try {
      results.push({ ...item, ok: true, ...(await pushOne(conn, info, row, user, item.id)) });
    } catch (err) {
      results.push({ ...item, ok: false, error: err.message });
      if (err.adoStatus === 401) { markRefused(user.id, err.message); stop = 'ADO refused the token.'; }
      else if (!err.definite) stop = 'ADO could not be reached.';
    }
  }
  return results;
}

module.exports = { planPush, pushBugs, priorityFor, severityFor };
