// ------------------------------------------------------------------
// Test data PER TESTER (tester, 1-Dec-2026: "US3 and US13 equally important — every case exists in both";
// "no UI"; "this is my data — it must not be used by other testers").
// A written case names its data with {data:Variable employee}. Each tester has their OWN file next to the
// database, data/test-data/<name>-<id>.json (never in git: the repository is public), with one value per
// server AND organisation ("US13 · <organisation>", "US3 · <organisation>": a tester may have an old and a new tenant) —
// the employees, branches and policies of that organisation. The run's organisation is its Run-as Admin's:
//
//   { "names": { "Variable employee": { "note": "…", "US13 · <old organisation>": "QA Variable", "US3 · <new organisation>": "" }, … } }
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
 * { 'variable employee': 'QA Variable', … } for one tester and server — what the run fills {data:…} with.
 * runLogins (who the run signs in as) give "Run-as employee name" and "Admin's employee name".
 */
/** The organisation a run works in: its Run-as Admin's (else any Run-as login's) organisation, '' when unknown. */
function organisationOf(runLogins = []) {
  const known = (l) => l && l.organisation && !/^not read$/i.test(l.organisation);
  return String((runLogins.find((l) => /Admin/i.test(l.role || '') && known(l)) || runLogins.find(known) || {}).organisation || '').trim().toLowerCase();
}
/** The column of a server + organisation in the tester's file, e.g. "US3 · <organisation>" (old and new tenants side by side). */
const columnOf = (env, organisation) => `${serverOf(env)} · ${String(organisation || '').trim().toLowerCase()}`;

function testDataFor(env, user, runLogins = [], extra = {}) {
  const out = {};
  const org = organisationOf(runLogins);
  if (org) {
    const want = columnOf(env, org).toLowerCase();
    for (const [name, v] of Object.entries(readTestData(user).names || {})) {
      if (!v || typeof v !== 'object') continue;
      const key = Object.keys(v).find((k) => k.trim().toLowerCase().replace(/\s*·\s*/, ' · ') === want);
      const value = key ? v[key] : undefined;
      if (value !== undefined && value !== null && String(value).trim() !== '') out[name.trim().toLowerCase()] = String(value);
    }
  }
  const nameOf = (re) => (runLogins.find((l) => re.test(l.role || '') && l.name) || {}).name;
  const emp = nameOf(/^Employee$/i); const admin = nameOf(/Admin/i);
  if (emp) out['run-as employee name'] = emp;
  if (admin) out["admin's employee name"] = admin;
  // the Supervisor (approval chains, 2-Dec-2026): the tester's own saved login in this organisation whose HRMNest
  // role is Reporting Manager / Supervisor — unless the tester wrote a "Supervisor" name in their test data
  if (!out.supervisor && user?.id && org) {
    try {
      const { all } = require('../db');
      const server = serverOf(env).toUpperCase();
      const sup = all('SELECT display_name, hrm_role, tenant FROM hrm_accounts WHERE user_id = ? AND environment = ? AND check_status = \'ok\'', user.id, server)
        .find((a) => String(a.tenant || '').toLowerCase() === String(org).toLowerCase() && /reporting\s*manager|supervisor/i.test(a.hrm_role || '') && a.display_name);
      if (sup) out.supervisor = sup.display_name;
    } catch { /* no login list here (e.g. a check without a database) */ }
  }
  // additional logins the tester picked for this run (Runs › Run as › Additional logins): { "Supervisor": "<HRMNest name>" }
  for (const [name, who] of Object.entries(extra || {})) if (who) out[String(name).trim().toLowerCase()] = String(who);
  return out;
}

/**
 * Saves one value a run found or created (on-demand test data) into the tester's own file, in the column of
 * the run's server + organisation. Written by Test Lab's server only (one process, so writes do not collide).
 */
function writeMapping(user, env, organisation, name, value, note = '') {
  if (!user || !user.id || !String(organisation || '').trim()) throw new Error('No tester or organisation for this value');
  const file = fileOf(user);
  const data = readTestData(user);
  data.names = data.names || {};
  if (!data.about) data.about = 'Your own test data, used only by runs you start. One column per server AND organisation; runs add values here by themselves (on-demand test data).';
  const key = Object.keys(data.names).find((k) => k.toLowerCase() === String(name).trim().toLowerCase()) || String(name).trim();
  const row = data.names[key] = data.names[key] || {};
  if (note && !row.note) row.note = note;
  row[columnOf(env, organisation)] = String(value);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { testDataFor, readTestData, writeMapping, fileOf, DATA_DIR, serverOf, columnOf, organisationOf };
