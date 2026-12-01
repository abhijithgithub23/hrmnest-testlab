// ------------------------------------------------------------------
// Azure DevOps (ADO): each tester's own connection, and talking to ADO.
// Tester's decisions, 30-Nov-2026:
//  - every tester connects their OWN ADO account from the dashboard (Azure DevOps page);
//    nothing is hard-coded and nothing is shared between testers;
//  - the connection is a Personal Access Token (Work Items: Read & write). It is stored
//    encrypted (server/secrets.js, like the HRMNest passwords), used only to call ADO,
//    and never sent back to the page or written to a log or the audit history;
//  - the tester chooses the area path new bugs go to;
//  - bugs Test Lab pushes carry the tag "test-lab" and start in "Ready To Work"
//    (server/adoPush.js). A retest that passes moves the bug to "UAT" (stage 3).
// Our ADO is a self-hosted Azure DevOps Server (https://ado.debugtrail.com/Netstratum/…):
// it accepts the token with Basic sign-in. Its REST API version is found when connecting.
// ------------------------------------------------------------------
const { get, run, setting } = require('./db');
const { encrypt, decrypt } = require('./secrets');

const ADO_TAG = 'test-lab';                       // the only tag Test Lab writes and looks for
const API_VERSIONS = ['7.1', '7.0', '6.0', '5.0']; // Azure DevOps Server 2022.1 … 2019
const FILLED_BY_TEST_LAB = ['System.Title', 'System.AreaPath', 'System.Tags', 'System.State', 'Microsoft.VSTS.TCM.ReproSteps',
  'System.Description', 'Microsoft.VSTS.Common.Priority', 'Microsoft.VSTS.Common.Severity'];

// ---- one-time additions (safe to repeat) ----
run(`CREATE TABLE IF NOT EXISTS ado_connections (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  project_url TEXT NOT NULL,                 -- e.g. https://ado.debugtrail.com/Netstratum/HRMNest%20Project
  token_enc TEXT NOT NULL,                   -- the Personal Access Token, encrypted; never sent to the page
  ado_user_id TEXT DEFAULT '', ado_user_name TEXT DEFAULT '',
  area_path TEXT DEFAULT '',                 -- where this tester's new bugs go
  api_version TEXT DEFAULT '',
  type_info TEXT DEFAULT '{}',               -- the Bug type as ADO describes it: states, fields, warnings
  check_status TEXT DEFAULT 'ok',            -- ok | refused (ADO refused the token on a later call)
  check_message TEXT DEFAULT '', checked_at TEXT,
  created_at TEXT DEFAULT (datetime('now')))`);
run("INSERT OR IGNORE INTO settings (key, value) VALUES ('ado.state.pushed', 'Ready To Work')");
run("INSERT OR IGNORE INTO settings (key, value) VALUES ('ado.state.verified', 'UAT')");
// Bugs raised in Test Lab and pushed to ADO (tester's rule, 30-Nov-2026): ADO is the source of truth, so the
// bug's ADO state decides its tab, whoever changed it (Test Lab or someone in ADO). server/workflow.js, retestDecision.
run("INSERT OR IGNORE INTO settings (key, value) VALUES ('ado.states.pushedPending', 'New, Active, Ready To Work, QA')");          // → Pending retests
run("INSERT OR IGNORE INTO settings (key, value) VALUES ('ado.states.pushedVerified', 'UAT, Ready To Resolve, Closed, Verified')");  // → Verified

/** A problem talking to ADO. definite = ADO answered (so we know whether something was saved there). */
class AdoError extends Error {
  constructor(message, { adoStatus = 0, definite = true, typeKey = '', field = '' } = {}) {
    super(message); Object.assign(this, { adoStatus, definite, typeKey, field });
  }
}

/**
 * Splits the project address the tester enters into collection URL and project name.
 * Accepts any page of the project too (…/HRMNest%20Project/_workitems/recentlyupdated/).
 */
function parseProjectUrl(input) {
  let u;
  try { u = new URL(String(input || '').trim()); } catch { throw new AdoError('Enter the ADO project address, e.g. https://ado.debugtrail.com/Netstratum/HRMNest%20Project'); }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  // the token must never travel unencrypted (plain http only to this computer, for the validation's fake ADO)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new AdoError('The ADO address must start with https://');
  const parts = u.pathname.split('/').filter(Boolean);
  const cut = parts.findIndex((p) => p.startsWith('_'));
  const segments = cut >= 0 ? parts.slice(0, cut) : parts;
  if (segments.length < 2) throw new AdoError('The address must name the collection and the project, e.g. https://ado.debugtrail.com/Netstratum/HRMNest%20Project');
  const project = decodeURIComponent(segments[segments.length - 1]);
  const collectionUrl = `${u.origin}/${segments.slice(0, -1).join('/')}`;
  return { collectionUrl, project, projectUrl: `${collectionUrl}/${encodeURIComponent(project)}` };
}

/**
 * One call to ADO. conn = { collectionUrl, projectUrl, token, apiVersion }.
 * scope 'project' (default) or 'collection'; version null = no api-version.
 * Errors come back in plain words; the token never appears in them.
 */
async function adoRequest(conn, method, apiPath, { scope = 'project', body, raw, contentType, query = {}, version, timeoutMs = 30000 } = {}) {
  const url = new URL((scope === 'collection' ? conn.collectionUrl : conn.projectUrl) + apiPath);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  if (version !== null) url.searchParams.set('api-version', version || conn.apiVersion);
  const headers = { Authorization: `Basic ${Buffer.from(`:${conn.token}`).toString('base64')}`, Accept: 'application/json' };
  let payload;
  if (raw) { payload = raw; headers['Content-Type'] = 'application/octet-stream'; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = contentType || 'application/json'; }

  let res;
  try {
    // redirect 'manual': a redirect means a sign-in page, and the token must not follow it anywhere
    res = await fetch(url, { method, headers, body: payload, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const why = err.name === 'TimeoutError' ? 'no answer in time' : (err.cause?.code || err.message);
    throw new AdoError(`Could not reach ADO (${why}). Are you on the office network or VPN?`, { definite: false });
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON: a sign-in or error page */ }
  const said = json?.message ? `: ${String(json.message).replace(/\s+/g, ' ').slice(0, 400)}` : '';
  const extra = { adoStatus: res.status, typeKey: json?.typeKey || '', field: json?.customProperties?.FieldReferenceName || '' };
  if (res.status === 401 || res.status === 203 || (res.status >= 300 && res.status < 400) || (res.ok && text && json === null)) {
    throw new AdoError('ADO refused the token: it may be wrong, expired or revoked. Create a new one in ADO and connect again.', { ...extra, adoStatus: 401 });
  }
  if (res.status === 403) throw new AdoError(`ADO does not allow this with your token${said}. The token needs the scope "Work Items: Read & write".`, extra);
  if (res.status === 404) throw new AdoError(`ADO could not find it${said}. Check the project address.`, extra);
  if (!res.ok) throw new AdoError(`ADO refused${said || ` (HTTP ${res.status})`}`, { ...extra, definite: res.status < 500 });
  return json;
}

const isVersionProblem = (err) => err.adoStatus === 400 && /VersionOutOfRange|out of range/i.test(`${err.message} ${err.typeKey}`);
const isPreviewProblem = (err) => err.adoStatus === 400 && /preview/i.test(`${err.message} ${err.typeKey}`);

/** GET that retries with "-preview" when ADO says this call is still a preview on this server. */
async function adoGet(conn, apiPath, opts = {}) {
  try { return await adoRequest(conn, 'GET', apiPath, opts); } catch (err) {
    if (!isPreviewProblem(err)) throw err;
    return adoRequest(conn, 'GET', apiPath, { ...opts, version: `${opts.version || conn.apiVersion}-preview` });
  }
}

/** The newest REST API version the server accepts (also proves the token and the project). */
async function detectVersion(conn) {
  for (const version of API_VERSIONS) {
    try {
      const p = await adoRequest(conn, 'GET', `/_apis/projects/${encodeURIComponent(conn.project)}`, { scope: 'collection', version });
      return { version, projectName: p.name || conn.project };
    } catch (err) { if (!isVersionProblem(err)) throw err; }
  }
  throw new AdoError('This ADO server is older than Test Lab supports (it needs Azure DevOps Server 2019 or newer).');
}

/** Whose token this is (shown as "Connected as …"). */
async function whoAmI(conn) {
  let data;
  try { data = await adoRequest(conn, 'GET', '/_apis/connectionData', { scope: 'collection', version: null }); } catch (err) {
    if (err.adoStatus === 401 || !err.definite) throw err;
    return { id: '', name: '' };            // the name is only for the screen; the connection still works
  }
  const u = data?.authenticatedUser || {};
  if (/anonymous/i.test(u.providerDisplayName || '')) throw new AdoError('ADO did not accept the token (it signed in nobody).', { adoStatus: 401 });
  return { id: u.id || '', name: u.customDisplayName || u.providerDisplayName || '' };
}

/** The Bug type: its states, its fields, and the allowed severities and priorities. */
async function readBugType(conn) {
  let states;
  try { states = (await adoGet(conn, '/_apis/wit/workitemtypes/Bug/states')).value.map((s) => s.name); } catch (err) {
    if (err.adoStatus !== 404) throw err;
    const t = await adoGet(conn, '/_apis/wit/workitemtypes/Bug');       // older servers: states inside the type
    states = (t.states || []).map((s) => s.name).concat(Object.keys(t.transitions || {})).filter((s, i, a) => s && a.indexOf(s) === i);
  }
  let fields = [];
  try { fields = (await adoGet(conn, '/_apis/wit/workitemtypes/Bug/fields', { query: { $expand: 'allowedValues' } })).value || []; } catch (err) {
    if (err.adoStatus === 401 || !err.definite) throw err;              // otherwise: fields unknown, Test Lab sends the common ones
  }
  const allowed = (ref) => (fields.find((f) => f.referenceName === ref)?.allowedValues || []).map(String);
  return {
    states,
    fieldRefs: fields.map((f) => f.referenceName),
    severities: allowed('Microsoft.VSTS.Common.Severity'),
    priorities: allowed('Microsoft.VSTS.Common.Priority'),
    // fields ADO always requires, that Test Lab does not fill and that have no default
    required: fields.filter((f) => f.alwaysRequired && f.defaultValue == null && !f.referenceName.startsWith('System.') && !FILLED_BY_TEST_LAB.includes(f.referenceName))
      .map((f) => f.name || f.referenceName),
  };
}

/** Every area path of the project, e.g. "HRMNest Project", "HRMNest Project\QA". */
async function listAreas(conn) {
  const root = await adoRequest(conn, 'GET', '/_apis/wit/classificationnodes/areas', { query: { $depth: '10' } });
  const out = [];
  const walk = (node, prefix) => { const p = prefix ? `${prefix}\\${node.name}` : node.name; out.push(p); (node.children || []).forEach((c) => walk(c, p)); };
  if (root?.name) walk(root, '');
  return out;
}

/** The ADO state with this name, spelled exactly as ADO spells it (or null when the Bug type has none). */
function findState(info, name) {
  return (info.states || []).find((s) => s.toLowerCase() === String(name || '').trim().toLowerCase()) || null;
}

/** What the tester should know about the connection (missing states, required fields). */
function warningsFor(info) {
  const out = [];
  for (const [key, what] of [['ado.state.pushed', 'a pushed bug starts in'], ['ado.state.verified', 'a bug moves to when its retest passes']]) {
    const name = setting(key);
    if (name && !findState(info, name)) out.push(`ADO bugs have no state "${name}" (the state ${what}). ADO's states are: ${info.states.join(', ')}. An admin can change it in Settings → Azure DevOps.`);
  }
  if (info.required.length) out.push(`ADO requires these fields on every bug, and Test Lab does not fill them yet: ${info.required.join(', ')}. Pushing may be refused.`);
  return out;
}

// ---------- the tester's connection ----------
const connectionRow = (userId) => (userId ? get('SELECT * FROM ado_connections WHERE user_id = ?', userId) : null) || null;
const typeInfo = (row) => { try { return JSON.parse(row?.type_info || '{}'); } catch { return {}; } };

/** What the page may see of a connection (never the token). */
function publicConnection(row) {
  if (!row) return null;
  const info = typeInfo(row);
  return { projectUrl: row.project_url, project: parseProjectUrl(row.project_url).project, name: row.ado_user_name, areaPath: row.area_path,
    apiVersion: row.api_version, status: row.check_status, message: row.check_message, checkedAt: row.checked_at,
    states: info.states || [], warnings: info.warnings || [] };
}

/** A ready-to-use client for a saved connection (decrypts the token in memory only). */
function clientFor(row) {
  return { ...parseProjectUrl(row.project_url), apiVersion: row.api_version, token: decrypt(row.token_enc) };
}

/** ADO refused the stored token on a later call: show it on the screens until the tester connects again. */
function markRefused(userId, message) {
  run("UPDATE ado_connections SET check_status = 'refused', check_message = ?, checked_at = datetime('now') WHERE user_id = ?", message, userId);
}

/**
 * Checks a token once with ADO and saves the connection (only when everything works).
 * Without a new token, the saved one is checked again ("Check again").
 * Returns { connection, areas }.
 */
async function connect(userId, { projectUrl, token }) {
  const target = parseProjectUrl(projectUrl);
  const existing = connectionRow(userId);
  let secret = String(token || '').trim();
  if (!secret && existing && existing.project_url === target.projectUrl) secret = decrypt(existing.token_enc);
  if (!secret) throw new AdoError('Paste your personal access token.');
  const conn = { ...target, token: secret, apiVersion: '' };
  try {
    conn.apiVersion = (await detectVersion(conn)).version;
    const me = await whoAmI(conn);
    const info = await readBugType(conn);
    const areas = await listAreas(conn);
    info.warnings = warningsFor(info);
    const area = existing?.area_path && areas.includes(existing.area_path) ? existing.area_path : '';
    run(`INSERT INTO ado_connections (user_id, project_url, token_enc, ado_user_id, ado_user_name, area_path, api_version, type_info, check_status, check_message, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ok', '', datetime('now'))
         ON CONFLICT(user_id) DO UPDATE SET project_url = excluded.project_url, token_enc = excluded.token_enc, ado_user_id = excluded.ado_user_id,
           ado_user_name = excluded.ado_user_name, area_path = excluded.area_path, api_version = excluded.api_version, type_info = excluded.type_info,
           check_status = 'ok', check_message = '', checked_at = excluded.checked_at`,
    userId, target.projectUrl, encrypt(secret), me.id, me.name, area, conn.apiVersion, JSON.stringify(info));
    return { connection: publicConnection(connectionRow(userId)), areas };
  } catch (err) {
    if (err.adoStatus === 401 && existing && !String(token || '').trim()) markRefused(userId, err.message);
    throw err;
  }
}

/** The area paths of the tester's project, read live from ADO. */
async function areasFor(userId) {
  const row = connectionRow(userId);
  if (!row) throw new AdoError('Connect your ADO first.');
  try { return await listAreas(clientFor(row)); } catch (err) { if (err.adoStatus === 401) markRefused(userId, err.message); throw err; }
}

/** Saves the area path for the tester's new bugs (it must exist in ADO). */
async function setArea(userId, areaPath) {
  const areas = await areasFor(userId);
  const chosen = areas.find((a) => a === String(areaPath || '').trim());
  if (!chosen) throw new AdoError(`"${areaPath}" is not an area path of this project in ADO.`);
  run('UPDATE ado_connections SET area_path = ? WHERE user_id = ?', chosen, userId);
  return chosen;
}

function disconnect(userId) { run('DELETE FROM ado_connections WHERE user_id = ?', userId); }

module.exports = { ADO_TAG, AdoError, parseProjectUrl, adoRequest, adoGet, connectionRow, typeInfo, publicConnection, clientFor, markRefused,
  findState, connect, areasFor, setArea, disconnect };
