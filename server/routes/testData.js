// ------------------------------------------------------------------
// Test data PER TESTER (tester, 1-Dec-2026: "US3 and US13 equally important — every case exists in both";
// "no UI"; "this is my data — it must not be used by other testers").
// A written case names its data with {data:Variable employee}. Each tester has their OWN file next to the
// database, data/test-data/<name>-<id>.json (never in git: the repository is public), with one value per
// server — the employees, branches and policies of that tester's own organisations:
//
//   { "names": { "Variable employee": { "note": "…", "US13": "QA ISTVariable", "US3": "" }, … } }
//
// A run reads ONLY the file of the tester who started it, so one tester's data never reaches another tester's
// run. Two names come from the tester's own saved logins instead of a file: "Run-as employee name" and
// "Admin's employee name". A name without a value makes the case report a test-data issue. Read at every run.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

const serverOf = (env) => (String(env || '').toLowerCase() === 'production' ? 'PRODUCTION' : String(env || '').toUpperCase());
const DATA_DIR = () => path.join(path.dirname(process.env.TESTLAB_DB || path.resolve(__dirname, '../../data/testlab.db')), 'test-data');
const slug = (s) => String(s || 'tester').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tester';
/** The tester's own file, e.g. data/test-data/haripriya-1.json. */
const fileOf = (user) => path.join(DATA_DIR(), `${slug(user && user.name)}-${user && user.id}.json`);

/** The tester's whole file ({ names: { Name: { note, US13, US3 } } }); empty when missing or unreadable. */
function readTestData(user) {
  if (!user || !user.id) return { names: {} };
  try { return JSON.parse(fs.readFileSync(fileOf(user), 'utf8').replace(/^﻿/, '')); } catch { return { names: {} }; }
}

/**
 * { 'variable employee': 'QA ISTVariable', … } for one tester and server — what the run fills {data:…} with.
 * runLogins (who the run signs in as) give "Run-as employee name" and "Admin's employee name".
 */
function testDataFor(env, user, runLogins = []) {
  const server = serverOf(env); const out = {};
  for (const [name, v] of Object.entries(readTestData(user).names || {})) {
    const value = v && typeof v === 'object' ? (v[server] ?? v[server.toLowerCase()]) : undefined;
    if (value !== undefined && value !== null && String(value).trim() !== '') out[name.trim().toLowerCase()] = String(value);
  }
  const nameOf = (re) => (runLogins.find((l) => re.test(l.role || '') && l.name) || {}).name;
  const emp = nameOf(/^Employee$/i); const admin = nameOf(/Admin/i);
  if (emp) out['run-as employee name'] = emp;
  if (admin) out["admin's employee name"] = admin;
  return out;
}

module.exports = { testDataFor, readTestData, fileOf, DATA_DIR, serverOf };
