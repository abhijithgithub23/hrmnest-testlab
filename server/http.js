// ------------------------------------------------------------------
// Tiny web toolkit: routing with permission checks, JSON, cookies, files.
// Every API route declares the permission it needs; the check happens here,
// on the server, so hiding a button in the page is never the only protection.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { userFromToken, userFromTester, can } = require('./auth');
const { setting } = require('./db');

const routes = [];

/** route('GET', '/api/cases/:caseId', 'cases.view', handler) — permission null = public, 'signed-in' = any user */
function route(method, pattern, permission, handler) {
  const keys = [];
  const regex = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, regex, keys, permission, handler });
}

/** decodeURIComponent that never throws: null for a malformed value (e.g. "%E0"), which must not stop Test Lab. */
function safeDecode(text) {
  try { return decodeURIComponent(text); } catch { return null; }
}

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0])
    .map(([k, ...v]) => [k, safeDecode(v.join('=')) ?? v.join('=')]));   // another app's odd cookie on localhost: kept as it is
}

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

// 80 MB: screen recordings are evidence for failures (sent as base64, about 1/3 larger than the files)
function readBody(req, limitBytes = 80 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limitBytes) { reject(new HttpError(413, 'Upload too large (max 80 MB in total).')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { const text = Buffer.concat(chunks).toString('utf8'); resolve(text ? JSON.parse(text) : {}); } catch { reject(new HttpError(400, 'Invalid JSON.')); } });
  });
}

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webm': 'video/webm', '.zip': 'application/zip', '.md': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.csv': 'text/csv; charset=utf-8', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8' };

function sendFile(res, baseDir, relPath, extraHeaders = {}) {
  const full = path.normalize(path.join(baseDir, relPath));
  const base = path.normalize(baseDir);
  if (!full.startsWith(base.endsWith(path.sep) ? base : base + path.sep) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream', ...extraHeaders });
  fs.createReadStream(full).on('error', () => res.destroy()).pipe(res);
}

/** Finds the route, checks sign-in and permission, then runs the handler. Returns false if no API route matched. */
async function dispatch(req, res, url) {
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = url.pathname.match(r.regex);
    if (!m) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, safeDecode(m[i + 1])]));
    if (Object.values(params).some((v) => v === null)) return sendJson(res, 400, { error: 'This address is not valid.' }), true;
    const open = setting('access.mode') !== 'login';
    // open access: the tester picked in the page (header from api(); the tl_tester cookie for plain links and pictures)
    const user = open ? userFromTester(req.headers['x-tester'] || cookies(req).tl_tester, req.headers['x-env']) : userFromToken(cookies(req).tl_session);
    if (r.permission && !user) return sendJson(res, 401, { error: 'Please sign in.' }), true;
    if (r.permission && r.permission !== 'signed-in' && !can(user, r.permission)) {
      return sendJson(res, 403, { error: `You do not have permission for this (${r.permission}).` }), true;
    }
    try {
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
      await r.handler({ req, res, url, params, body, user, query: Object.fromEntries(url.searchParams) });
    } catch (err) {
      sendJson(res, err.status || 400, { error: err.message || 'Something went wrong.' });
    }
    return true;
  }
  return false;
}

module.exports = { route, dispatch, sendJson, sendFile, cookies, HttpError, safeDecode };
