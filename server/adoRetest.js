// ------------------------------------------------------------------
// Retest results to ADO (stage 3; tester's decisions, 30-Nov-2026), for bugs pushed from
// Test Lab only (tag test-lab). Bugs imported from an ADO CSV are never written to.
//   Pass / Verified   → the ADO bug moves to "UAT"            (Settings: ado.state.verified)
//   Fail / Reopened   → the ADO bug moves back to "Ready To Work" (Settings: ado.state.pushed)
//   Blocked, Unable to Test → only the comment
// Every update adds the retest as a comment (who, server, build, actual result, remarks) and
// attaches the retest's screenshots / recordings. It is written with the retesting tester's own
// connection, as part of their "Save retest" click.
// Never overwrites someone else's change: the update says which ADO revision it expects. When ADO
// changed the bug after Test Lab last read it, nothing is written; Test Lab reads the bug again,
// shows its new state, and the tester can press "Send to ADO" to send the retest anyway.
// The outcome is kept on the retest (retests.ado_update: "sent: …" or "not sent: …").
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { get, run, setting } = require('./db');
const { adoRequest, connectionRow, typeInfo, clientFor, markRefused, findState } = require('./ado');
const { recordAdoState, refreshBug } = require('./adoSync');
const { ATTACH_DIR, evidenceOf } = require('./evidence');

const html = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r?\n/g, '<br>');

/** True for a bug Test Lab pushed to ADO (the only bugs a retest writes to). */
const isPushed = (bug) => !!(bug?.ado_id && bug.ado_pushed_by);

/** The ADO state a retest result moves the bug to (setting name), or null for "comment only". */
function targetFor(result) {
  if (result === 'Verified') return setting('ado.state.verified');
  if (result === 'Reopened') return setting('ado.state.pushed');
  return null;
}

/** ADO refused the update because the bug changed after the revision Test Lab expected. */
const isRevisionConflict = (err) => [409, 412].includes(err.adoStatus) || /TF26071|TF401289|revision .* differs|changed by someone else/i.test(err.message);
/** ADO's rules do not allow this state change (e.g. a field it requires for UAT). */
const isStateRefused = (err) => err.adoStatus === 400 && /TF401320/.test(err.message) && (err.field === 'System.State' || /field State\b/i.test(err.message));

function commentHtml(retest, user, proofNames) {
  return [
    `<div><b>Retest ${html(retest.result)}</b> in HRMNest Test Lab by ${html(user.name)} on ${html(retest.environment || '')} build ${html(retest.build_number || '?')}.</div>`,
    `<div><b>Actual result:</b> ${html(retest.actual_result)}</div>`,
    retest.remarks ? `<div><b>Remarks:</b> ${html(retest.remarks)}</div>` : '',
    proofNames.length ? `<div><b>Proof attached:</b> ${html(proofNames.join(', '))}</div>` : '',
  ].join('');
}

/**
 * Sends one retest to ADO. Returns null for a bug not pushed from Test Lab, otherwise
 * { sent, state?, message, notes } — and keeps the outcome on the retest.
 */
async function sendRetestToAdo(user, bugId, retestId) {
  const bug = get('SELECT * FROM bugs WHERE id = ?', bugId);
  if (!isPushed(bug)) return null;
  const retest = get('SELECT r.*, b.build_number FROM retests r LEFT JOIN builds b ON b.id = r.build_id WHERE r.id = ?', retestId);
  const notSent = (message) => { run('UPDATE retests SET ado_update = ? WHERE id = ?', `not sent: ${message}`, retestId); return { sent: false, message, notes: [] }; };

  if (bug.ado_sync_note) return notSent(`Test Lab no longer follows this bug in ADO. ${bug.ado_sync_note}`);
  const row = connectionRow(user.id);
  if (!row) return notSent('Connect your ADO (Azure DevOps in the side panel), then press "Send to ADO" on this retest.');
  if (row.check_status !== 'ok') return notSent('ADO refused your token last time. Connect again in Azure DevOps (side panel), then press "Send to ADO".');
  const conn = clientFor(row); const info = typeInfo(row);
  const wanted = targetFor(retest.result);
  const target = wanted ? findState(info, wanted) : null;
  const notes = [];
  if (wanted && !target) notes.push(`ADO bugs have no state "${wanted}", so only the comment was added.`);

  try {
    // the retest's proof: screenshots and recordings (one ADO refuses is noted, the rest still goes)
    const relations = []; const proofNames = [];
    for (const a of evidenceOf('retest', retestId).reverse()) {
      const file = get('SELECT file_path FROM attachments WHERE id = ?', a.id);
      const full = path.join(ATTACH_DIR, file.file_path);
      if (!fs.existsSync(full)) { notes.push(`${a.original_name}: the file is missing in Test Lab, not attached.`); continue; }
      try {
        const up = await adoRequest(conn, 'POST', '/_apis/wit/attachments', { query: { fileName: a.original_name }, raw: fs.readFileSync(full), timeoutMs: 180000 });
        relations.push({ op: 'add', path: '/relations/-', value: { rel: 'AttachedFile', url: up.url, attributes: { comment: `Retest ${retest.result} proof from HRMNest Test Lab` } } });
        proofNames.push(a.original_name);
      } catch (err) {
        if (err.adoStatus === 401 || !err.definite) throw err;
        notes.push(`${a.original_name} was not accepted by ADO and stays in Test Lab: ${err.message}`);
      }
    }
    const moveTo = target && target !== bug.ado_state ? target : null;
    const update = (withState) => adoRequest(conn, 'PATCH', `/_apis/wit/workitems/${bug.ado_id}`, {
      contentType: 'application/json-patch+json',
      body: [
        { op: 'test', path: '/rev', value: Number(bug.ado_rev) || 0 },          // only if nobody changed it since Test Lab read it
        ...(withState ? [{ op: 'add', path: '/fields/System.State', value: moveTo }] : []),
        { op: 'add', path: '/fields/System.History', value: commentHtml(retest, user, proofNames) },
        ...relations,
      ],
    });
    let item;
    try { item = await update(!!moveTo); } catch (err) {
      if (!moveTo || !isStateRefused(err)) throw err;
      notes.push(`ADO did not allow moving it to "${moveTo}" (${err.message}), so only the comment was added.`);
      item = await update(false);
    }

    // keep Test Lab in step, so the sync does not take this for someone else's change
    const state = item.fields?.['System.State'] || bug.ado_state;
    const rev = Number(item.rev) || 0;
    const saved = run("UPDATE bugs SET ado_rev = ?, ado_state = ?, ado_changed_at = ?, last_synced = datetime('now') WHERE id = ? AND COALESCE(ado_rev, 0) < ?",
      rev, state, item.fields?.['System.ChangedDate'] || null, bug.id, rev);
    if (saved.changes && state !== bug.ado_state) recordAdoState(bug.id, bug.ado_id, bug.ado_state, state, { rev, by: row.ado_user_name, at: item.fields?.['System.ChangedDate'] || null, source: 'test-lab' });
    const message = `ADO #${bug.ado_id} ${state !== bug.ado_state ? `moved to ${state}` : `stays ${state}`}; comment added${proofNames.length ? ` with ${proofNames.length} proof file(s)` : ''}.`;
    run('UPDATE retests SET ado_update = ? WHERE id = ?', `sent: ${message}${notes.length ? ` ${notes.join(' ')}` : ''}`, retestId);
    return { sent: true, state, message, notes };
  } catch (err) {
    if (isRevisionConflict(err)) {
      // someone changed the bug in ADO after Test Lab last read it: show the change, never overwrite it
      let now = '';
      try { const fresh = await refreshBug(conn, info, bug); if (fresh) now = ` It is now "${fresh.state}"${fresh.by ? ` (last changed by ${fresh.by})` : ''}.`; } catch { /* shown on the next sync */ }
      return notSent(`ADO #${bug.ado_id} was changed in ADO after Test Lab last read it, so Test Lab did not overwrite it.${now} Check it, then press "Send to ADO" to send your retest anyway.`);
    }
    if (err.adoStatus === 401) markRefused(user.id, err.message);
    return notSent(err.message);
  }
}

module.exports = { sendRetestToAdo, isPushed, targetFor };
