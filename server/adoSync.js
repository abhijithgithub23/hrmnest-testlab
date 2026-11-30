// ------------------------------------------------------------------
// Sync from ADO (stage 2; tester's decisions, 30-Nov-2026):
//  - each tester syncs ONLY the bugs they pushed themselves (so two testers never retest
//    the same bug), and only while the bug carries the tag "test-lab" in ADO;
//  - ADO decides the bug's state, assignee, title and fixed-in build; Test Lab keeps its
//    own retest history and evidence;
//  - every state change Test Lab sees is kept in ado_state_history (append-only). The
//    retest queue uses it: a verified bug comes back only when ADO puts it back to
//    "Ready To Work" after the verification (server/workflow.js, retestDecision);
//  - it runs by itself every few minutes (Settings: ado.sync.minutes), on "Sync now",
//    and when a tester opens one of their pushed bugs. Nothing is ever written to ADO here.
// A database copy (TESTLAB_DB) never syncs by itself, unless TESTLAB_ADO_SYNC_SECONDS is set.
// ------------------------------------------------------------------
const { all, get, run, setting } = require('./db');
const { ADO_TAG, AdoError, adoRequest, connectionRow, typeInfo, clientFor, markRefused } = require('./ado');

// ---- one-time additions (safe to repeat) ----
run(`CREATE TABLE IF NOT EXISTS ado_state_history (     -- append-only: every ADO state Test Lab saw for a bug it pushed
  id INTEGER PRIMARY KEY, bug_id INTEGER NOT NULL, ado_id TEXT, from_state TEXT DEFAULT '', to_state TEXT NOT NULL,
  ado_rev INTEGER, changed_by TEXT DEFAULT '', changed_at TEXT, source TEXT DEFAULT 'sync',   -- push | sync | test-lab (a retest)
  seen_at TEXT DEFAULT (datetime('now')))`);
run('CREATE INDEX IF NOT EXISTS ix_ado_state_history_bug ON ado_state_history(bug_id)');
for (const sql of [
  "ALTER TABLE bugs ADD COLUMN ado_sync_note TEXT DEFAULT ''",          // why Test Lab no longer follows the bug (tag removed, deleted …)
  'ALTER TABLE ado_connections ADD COLUMN last_sync_at TEXT',
  "ALTER TABLE ado_connections ADD COLUMN last_sync_message TEXT DEFAULT ''",
]) { try { run(sql); } catch { /* column already there */ } }
run("INSERT OR IGNORE INTO settings (key, value) VALUES ('ado.sync.minutes', '5')");

const BATCH = 200;   // ADO returns at most 200 work items per call

/** The name in an ADO identity field ({ displayName } in REST 5+, "Name <DOMAIN\user>" in older answers). */
function identityName(v) {
  if (!v) return '';
  if (typeof v === 'object') return v.displayName || v.uniqueName || '';
  return String(v).replace(/\s*<[^>]*>\s*$/, '').trim();
}

/** Keeps one ADO state change in the bug's history (also used by the push). */
function recordAdoState(bugId, adoId, from, to, { rev = null, by = '', at = null, source = 'sync' } = {}) {
  run('INSERT INTO ado_state_history (bug_id, ado_id, from_state, to_state, ado_rev, changed_by, changed_at, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    bugId, String(adoId), from || '', to, rev, by || '', at, source);
}

/** The fields Test Lab reads back (only fields this ADO has: an unknown field fails the whole call). */
function syncFields(info) {
  const fields = ['System.Id', 'System.Rev', 'System.State', 'System.Title', 'System.Tags', 'System.AssignedTo', 'System.ChangedDate', 'System.ChangedBy'];
  if ((info.fieldRefs || []).includes('Microsoft.VSTS.Build.IntegrationBuild')) fields.push('Microsoft.VSTS.Build.IntegrationBuild');
  return fields;
}

function setNote(bug, note) {
  run("UPDATE bugs SET ado_sync_note = ?, last_synced = datetime('now') WHERE id = ?", note, bug.id);
}

/** Applies what ADO says about one bug. Returns 'changed' | 'same' | 'note'. */
function applyItem(bug, item, out) {
  if (!item) {
    setNote(bug, 'Not found in ADO: deleted, moved to another project, or your token can no longer see it.');
    out.notes.push({ id: bug.id, label: bug.ado_id, note: 'not found in ADO' });
    return 'note';
  }
  const f = item.fields || {};
  const tags = String(f['System.Tags'] || '').split(';').map((t) => t.trim().toLowerCase());
  if (!tags.includes(ADO_TAG)) {
    setNote(bug, `The "${ADO_TAG}" tag was removed in ADO, so Test Lab no longer follows this bug. Add the tag again in ADO to follow it.`);
    out.notes.push({ id: bug.id, label: bug.ado_id, note: `"${ADO_TAG}" tag removed` });
    return 'note';
  }
  const rev = Number(item.rev ?? f['System.Rev']) || 0;
  if (rev <= (Number(bug.ado_rev) || 0)) {
    run("UPDATE bugs SET ado_sync_note = '', last_synced = datetime('now') WHERE id = ?", bug.id);
    return 'same';
  }
  const state = f['System.State'] || bug.ado_state || '';
  const fixedIn = f['Microsoft.VSTS.Build.IntegrationBuild'];
  // "AND ado_rev < ?": two syncs at the same moment never apply (or record) the same change twice
  const res = run(`UPDATE bugs SET ado_state = ?, ado_rev = ?, ado_changed_at = ?, assigned_to = ?, title = ?, fixed_in_build = COALESCE(?, fixed_in_build),
                     ado_sync_note = '', last_synced = datetime('now') WHERE id = ? AND COALESCE(ado_rev, 0) < ?`,
  state, rev, f['System.ChangedDate'] || null, identityName(f['System.AssignedTo']), String(f['System.Title'] || bug.title).slice(0, 255),
  fixedIn ? String(fixedIn) : null, bug.id, rev);
  if (!res.changes) return 'same';
  if (state !== (bug.ado_state || '')) {
    const by = identityName(f['System.ChangedBy']);
    recordAdoState(bug.id, bug.ado_id, bug.ado_state, state, { rev, by, at: f['System.ChangedDate'] || null });
    out.changed.push({ id: bug.id, label: bug.ado_id, title: bug.title, from: bug.ado_state || '', to: state, by });
  }
  out.updated++;
  return 'changed';
}

/**
 * Reads the tester's pushed bugs back from ADO (all of them, or only `ids`).
 * Returns { checked, updated, changed: [{ id, label, from, to, by }], notes: [{ id, label, note }] }.
 */
async function doSync(userId, ids) {
  const row = connectionRow(userId);
  if (!row) throw new AdoError('Connect your ADO first (My ADO connection).');
  if (row.check_status !== 'ok') throw new AdoError('ADO refused your token last time. Connect again in My ADO connection.');
  const conn = clientFor(row);
  const fields = syncFields(typeInfo(row)).join(',');
  const wanted = ids ? new Set(ids.map(Number)) : null;
  const bugs = all("SELECT * FROM bugs WHERE ado_pushed_by = ? AND COALESCE(ado_id, '') <> '' ORDER BY id", userId).filter((b) => !wanted || wanted.has(b.id));
  const out = { checked: 0, updated: 0, changed: [], notes: [] };
  try {
    for (let i = 0; i < bugs.length; i += BATCH) {
      const batch = bugs.slice(i, i + BATCH);
      // errorPolicy Omit: a deleted bug comes back empty instead of failing the whole batch
      const r = await adoRequest(conn, 'GET', '/_apis/wit/workitems', { query: { ids: batch.map((b) => b.ado_id).join(','), fields, errorPolicy: 'Omit' } });
      const byId = new Map((r?.value || []).filter(Boolean).map((it) => [String(it.id), it]));
      // read the row again: a push or another sync may have changed it while ADO was answering
      for (const b of batch) { out.checked++; applyItem(get('SELECT * FROM bugs WHERE id = ?', b.id), byId.get(String(b.ado_id)), out); }
    }
  } catch (err) {
    if (err.adoStatus === 401) markRefused(userId, err.message);
    run('UPDATE ado_connections SET last_sync_message = ? WHERE user_id = ?', `Sync failed: ${err.message}`, userId);
    throw err;
  }
  const message = `${out.checked} checked, ${out.updated} updated${out.notes.length ? `, ${out.notes.length} no longer followed` : ''}`;
  run("UPDATE ado_connections SET last_sync_at = datetime('now'), last_sync_message = ? WHERE user_id = ?", message, userId);
  return out;
}

/**
 * Reads one bug again from ADO with the given connection, whoever pushed it (stage 3: a retest
 * found that ADO changed the bug since the last sync). Returns { state, by } or null when it is gone.
 */
async function refreshBug(conn, info, bug) {
  const r = await adoRequest(conn, 'GET', '/_apis/wit/workitems', { query: { ids: String(bug.ado_id), fields: syncFields(info).join(','), errorPolicy: 'Omit' } });
  const item = (r?.value || []).find(Boolean) || null;
  applyItem(get('SELECT * FROM bugs WHERE id = ?', bug.id), item, { checked: 1, updated: 0, changed: [], notes: [] });
  return item ? { state: item.fields?.['System.State'] || '', by: identityName(item.fields?.['System.ChangedBy']) } : null;
}

// One sync per tester at a time: a "Sync now" during the automatic sync waits for it, then runs.
const queue = new Map();
function syncUser(userId, { ids = null } = {}) {
  const before = queue.get(userId) || Promise.resolve();
  const mine = before.catch(() => {}).then(() => doSync(userId, ids));
  queue.set(userId, mine);
  mine.catch(() => {}).finally(() => { if (queue.get(userId) === mine) queue.delete(userId); });
  return mine;
}

/** Seconds between automatic syncs; 0 = off. A database copy never syncs by itself unless asked to. */
function syncIntervalSeconds() {
  if (process.env.TESTLAB_ADO_SYNC_SECONDS) return Math.max(0, Number(process.env.TESTLAB_ADO_SYNC_SECONDS) || 0);
  if (process.env.TESTLAB_DB) return 0;
  return Math.max(0, Number(setting('ado.sync.minutes')) || 0) * 60;
}

/** Starts the automatic sync (dashboard/server.js). The interval is read again each time, so a change in Settings needs no restart. */
function startAutoSync() {
  let lastRun = 0; let running = false;
  const tick = async () => {
    const every = syncIntervalSeconds();
    if (!every || running || Date.now() - lastRun < every * 1000) return;
    running = true; lastRun = Date.now();
    try {
      for (const c of all("SELECT user_id FROM ado_connections WHERE check_status = 'ok'")) {
        await syncUser(c.user_id).catch(() => { /* the reason is kept in last_sync_message and shown on Bug Retesting */ });
      }
    } finally { running = false; }
  };
  const step = process.env.TESTLAB_ADO_SYNC_SECONDS ? Math.max(1, Number(process.env.TESTLAB_ADO_SYNC_SECONDS) || 1) * 1000 : 30000;
  setInterval(tick, step).unref();
  return syncIntervalSeconds();
}

module.exports = { syncUser, refreshBug, recordAdoState, startAutoSync, syncIntervalSeconds, identityName };
