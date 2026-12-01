// ------------------------------------------------------------------
// Azure DevOps: each tester's own connection (Azure DevOps page, "My connection"), pushing bugs, and sync.
// The token is accepted once, checked with ADO, stored encrypted and never sent back
// (server/ado.js). Pushing is always the tester's click on one bug, the selected bugs
// or "Push all", after one confirmation (server/adoPush.js). Sync only reads ADO, for the
// bugs the tester pushed (server/adoSync.js). A retest goes to ADO with "Save retest"
// (server/routes/bugs.js); "Send to ADO" here retries one that could not be sent.
// ------------------------------------------------------------------
const { route, sendJson, HttpError } = require('../http');
const { get, setting } = require('../db');
const { audit } = require('../auth');
const ado = require('../ado');
const { planPush, pushBugs } = require('../adoPush');
const { syncUser, syncIntervalSeconds } = require('../adoSync');
const { sendRetestToAdo, isPushed } = require('../adoRetest');
const { lastRetest } = require('../workflow');

/** Runs an ADO step; ADO's problems come back as a plain 400 with the message (never a 401: that would sign the page out). */
async function adoStep(fn) {
  try { return await fn(); } catch (err) {
    if (err instanceof ado.AdoError) throw new HttpError(400, err.message);
    throw err;
  }
}

/** Only a tester who picked their name has an ADO connection. */
function testerOnly(user) {
  if (!user?.id) throw new HttpError(403, 'Pick your name first (Who is testing?).');
}

// The banner on Bug Retesting: is MY ADO connected, and where do my bugs go?
route('GET', '/api/ado/status', 'bugs.view', ({ res, user }) => {
  const c = ado.publicConnection(ado.connectionRow(user?.id));
  const row = ado.connectionRow(user?.id);
  sendJson(res, 200, { connected: !!c && c.status === 'ok', refused: c?.status === 'refused', name: c?.name || '', areaPath: c?.areaPath || '',
    projectUrl: c?.projectUrl || setting('ado.url'), message: c?.message || '', pushedState: setting('ado.state.pushed'), verifiedState: setting('ado.state.verified'), tag: ado.ADO_TAG,
    lastSyncAt: row?.last_sync_at || null, lastSyncMessage: row?.last_sync_message || '', syncEverySeconds: syncIntervalSeconds() });
});

/**
 * Sync from ADO now: { ids: [...] } for some bugs (e.g. the bug just opened), or nothing for all of MY pushed bugs.
 * Reads ADO only; nothing is written there.
 */
route('POST', '/api/ado/sync', 'bugs.import', async ({ res, body, user }) => {
  testerOnly(user);
  const ids = [].concat(body.ids || []).map(Number).filter(Boolean);
  const out = await adoStep(() => syncUser(user.id, { ids: ids.length ? ids : null }));
  if (out.updated || out.notes.length) audit(user, 'ado.sync', 'user', user.id, { checked: out.checked, updated: out.updated, changed: out.changed.map((c) => `${c.label}: ${c.from} → ${c.to}`), notes: out.notes.map((n) => `${n.label}: ${n.note}`) });
  sendJson(res, 200, out);
});

route('GET', '/api/ado/connection', 'signed-in', ({ res, user }) => {
  testerOnly(user);
  sendJson(res, 200, { connection: ado.publicConnection(ado.connectionRow(user.id)), defaultUrl: setting('ado.url'),
    pushedState: setting('ado.state.pushed'), verifiedState: setting('ado.state.verified'), tag: ado.ADO_TAG });
});

/** Connect (or check again): { projectUrl, token }. Without a token the saved one is checked again. */
route('POST', '/api/ado/connection', 'signed-in', async ({ res, body, user }) => {
  testerOnly(user);
  const renewing = !String(body.token || '').trim();
  try {
    const out = await adoStep(() => ado.connect(user.id, body));
    audit(user, renewing ? 'ado.check-again' : 'ado.connect', 'user', user.id, { project: out.connection.projectUrl, adoUser: out.connection.name, apiVersion: out.connection.apiVersion, warnings: out.connection.warnings.length });
    sendJson(res, 200, out);
  } catch (err) {
    audit(user, renewing ? 'ado.check-again' : 'ado.connect', 'user', user.id, { project: String(body.projectUrl || ''), ok: false, message: err.message });
    throw err;
  }
});

route('GET', '/api/ado/areas', 'signed-in', async ({ res, user }) => {
  testerOnly(user);
  sendJson(res, 200, { areas: await adoStep(() => ado.areasFor(user.id)) });
});

route('PUT', '/api/ado/connection/area', 'signed-in', async ({ res, body, user }) => {
  testerOnly(user);
  const areaPath = await adoStep(() => ado.setArea(user.id, body.areaPath));
  audit(user, 'ado.area', 'user', user.id, { areaPath });
  sendJson(res, 200, { areaPath });
});

route('DELETE', '/api/ado/connection', 'signed-in', ({ res, user }) => {
  testerOnly(user);
  ado.disconnect(user.id);
  audit(user, 'ado.disconnect', 'user', user.id);
  sendJson(res, 200, { ok: true });
});

/**
 * "Send to ADO" on a retest that could not be sent (not connected, ADO unreachable, or ADO changed the
 * bug meanwhile). Only the bug's LATEST retest: an older result must never overwrite a newer one in ADO.
 */
route('POST', '/api/bugs/:id/retests/:retestId/ado', 'ado.write', async ({ res, params, user }) => {
  testerOnly(user);
  const bug = get('SELECT * FROM bugs WHERE id = ?', params.id);
  if (!bug) throw new HttpError(404, 'Bug not found.');
  if (!isPushed(bug)) throw new HttpError(400, 'Only bugs pushed from Test Lab send their retests to ADO.');
  const latest = lastRetest(bug.id);
  if (!latest || latest.id !== Number(params.retestId)) throw new HttpError(400, 'Only the latest retest of a bug can be sent to ADO.');
  if (String(latest.ado_update || '').startsWith('sent:')) throw new HttpError(400, 'This retest is already in ADO.');
  // "prepared" = saved without sending (an older Test Lab, or before the push). Before the push: never sent.
  if (String(latest.ado_update || '').startsWith('prepared:') && bug.ado_pushed_at && String(latest.created_at) < String(bug.ado_pushed_at)) {
    throw new HttpError(400, 'This retest was recorded before the bug was pushed to ADO, so it is not sent. Record a new retest to update ADO.');
  }
  const out = await sendRetestToAdo(user, bug.id, latest.id);
  audit(user, out.sent ? 'ado.retest' : 'ado.retest-not-sent', 'bug', bug.id, { ado_id: bug.ado_id, result: latest.result, state: out.state || '', message: out.message, resend: true });
  sendJson(res, 200, out);
});

/**
 * Push bugs to ADO: { ids: [...] } or { all: true }; dryRun = only the list for the confirmation.
 * The real push takes the ids the tester confirmed (never "all" without seeing the list).
 */
route('POST', '/api/ado/push', 'ado.write', async ({ res, body, user }) => {
  testerOnly(user);
  const ids = [].concat(body.ids || []).map(Number).filter(Boolean);
  if (body.dryRun) return sendJson(res, 200, planPush({ ids, everything: !!body.all }));
  if (!ids.length) throw new HttpError(400, 'Choose at least one bug to push.');
  const results = await adoStep(() => pushBugs(user, ids));
  for (const r of results.filter((x) => !x.skipped)) {
    audit(user, r.ok ? 'ado.push' : 'ado.push-failed', 'bug', r.id, r.ok ? { ado_id: r.adoId, state: r.state, notes: r.notes } : { error: r.error });
  }
  sendJson(res, 200, { results });
});

module.exports = {};
