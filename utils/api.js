// ------------------------------------------------------------------
// HRMNest API addresses on both builds (3-Dec-2026).
//   US13 3.7.x  (client branch QA):       https://<host>/v4/<call>   (some calls /v4/telco/<telco>/<call>)
//   US3 3.10.x  (client branch QA-TEMP):  https://<host>/api/<call>  (no version, no telco: "the versioned
//                                          /api/v4 and /api/v1 paths are gone", api.service.ts)
// Most call names after the prefix are the same on both (organization/<id>/branch, attendance, upload, shift,
// allocation, organization/<id>/employee?…). Renamed on US3: employee writes and reads (addEmployee, addEmployeeProfile,
// updateEmployee/<id>, POST getEmployee, add/update/deleteEmployeeDoc, POST getEmployeeDocs, addEmployeeNote/<id>,
// POST getEmployeeNotes/<id>) and reports (reports/employee, reports/attendance/<type>, reports/leave/<type>, reports/asset).
// Sign-in differs: US13 asks GET /v4/login?user=… (which organisation) and keeps a token in localStorage
// ('api-key'); US3 posts to /api/auth/login and keeps the session in a cookie (no token in localStorage).
// A script that matched only "/v4/" waited its full timeout on US3, and a page.route() that blocked a save
// did not block it there. Match API addresses with these helpers, never with a bare /\/v4\//.
// ------------------------------------------------------------------

// "/v4/" or "/api/" (not the "/v2/api/download/" file address)
const API = String.raw`(?<!\/v2)\/(?:v4|api)\/`;

/** RegExp for an API call: apiRe(String.raw`.*employee`, 'i') matches /v4/…employee and /api/…employee. */
function apiRe(tail = '', flags = '') { return new RegExp(API + tail, flags); }

/** Any API call (both builds). */
const ANY_API = apiRe();

/** The sign-in calls: US13 /v4/login…, US3 /api/auth/… */
const LOGIN_CALL = /\/v4\/login|(?<!\/v2)\/api\/auth\//i;

/** True for an API call that is not part of signing in. */
function isDataCall(url) { return ANY_API.test(url) && !LOGIN_CALL.test(url); }

/** "https://host/v4/" or "https://host/api/" taken from an API address the app called, '' if not one. */
function apiBaseOf(url) {
  const m = String(url || '').match(/^(https?:\/\/[^/]+)\/(v4|api)\//);
  return m && !/\/v2\/api\//.test(url) ? `${m[1]}/${m[2]}/` : '';
}

/** Organisation id (uuid) in an API address (…/organization/<uuid>/…), '' if none. */
function orgIdOf(url) {
  const m = String(url || '').match(apiRe(String.raw`(?:telco\/[^/]+\/)?organization\/([0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{24}|\d+)\/`, 'i'));
  return m ? m[1] : '';
}

/**
 * Watches the app's own API calls and remembers the API base and the organisation id, so a read-only API check
 * can be sent the same way the app sends it on either build. Call before the page loads its data.
 * get(path) sends GET <base><path> with the app's token on US13 (localStorage 'api-key') or, on US3, with the
 * session cookie the browser context already holds.
 */
function watchApi(page) {
  const seen = { base: '', orgId: '' };
  page.on('request', (r) => {
    const u = r.url();
    if (!seen.base) seen.base = apiBaseOf(u);
    if (!seen.orgId) seen.orgId = orgIdOf(u);
  });
  seen.get = async (path) => {
    if (!seen.base) throw new Error('No HRMNest API call seen yet, so the API address is not known (open a page that loads data first)');
    const token = await page.evaluate(() => localStorage.getItem('api-key')).catch(() => null);
    return page.request.get(seen.base + String(path).replace(/^\//, ''), token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  };
  return seen;
}

// Calls that only read but are sent as POST: on US3 3.10.x getEmployee, getEmployeeDocs, getDependents/<id>, getTags …,
// reports/…, remote_status/attendance_report; on both builds …/filter/… and attendance/leave_count.
const READ_BY_POST = /\/get[A-Z]\w*|\/reports\/|\/remote_status\/|\/filter\/|\/leave_count\b/;

/** True for a request that changes data in HRMNest (POST / PUT / PATCH / DELETE to the API, not a sign-in call or a read-by-POST). */
function isWriteRequest(request) {
  const url = request.url();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()) || !ANY_API.test(url) || LOGIN_CALL.test(url)) return false;
  let path = url; try { path = new URL(url).pathname; } catch { /* keep the whole address */ }
  return !READ_BY_POST.test(path);
}

/**
 * Read-only safety: counts and blocks (aborts) every write the page sends from here on, on both builds.
 * `only` (optional RegExp on the address) limits it, e.g. /employee|separation|terminat/i. Returns the list of
 * blocked addresses, so a case can check that nothing was sent. (Before 3-Dec-2026 the blockers matched /v4/ only
 * and let every write through on US3.)
 */
async function blockWrites(page, only = null) {
  const sent = [];
  await page.route(ANY_API, (route) => {
    const req = route.request();
    if (isWriteRequest(req) && (!only || only.test(req.url()))) { sent.push(req.url()); return route.abort(); }
    return route.continue();
  });
  return sent;
}

/** Counts (does not block) the writes the page sends from here on; `only` as for blockWrites. */
function countWrites(page, only = null) {
  const sent = [];
  page.on('request', (r) => { if (isWriteRequest(r) && (!only || only.test(r.url()))) sent.push(r.url()); });
  return sent;
}

/**
 * Drops the current HRMNest session before signing in as someone else (or again). US13 keeps it in localStorage
 * ('api-key'), US3 3.10.x in a cookie: checking only 'api-key' left the US3 session in place, so the Login page went
 * straight to the signed-in Dashboard and the second sign-in waited for a Login form that never came (3-Dec-2026).
 */
async function dropSession(page) {
  if (!page.url().startsWith('http')) return;                  // not on the app yet: nothing to drop
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* storage blocked */ } }).catch(() => {});
  await page.context().clearCookies();
}

module.exports = { dropSession, API, apiRe, ANY_API, LOGIN_CALL, READ_BY_POST, isDataCall, isWriteRequest, blockWrites, countWrites, apiBaseOf, orgIdOf, watchApi };
