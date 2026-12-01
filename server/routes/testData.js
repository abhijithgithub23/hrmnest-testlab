// ------------------------------------------------------------------
// Test data per server (tester, 1-Dec-2026: "US3 and US13 equally important — every case exists in both";
// "it doesn't need a UI, it makes things complicated").
// A written case names its data with {data:Variable employee}. One plain file next to the database,
// data/test-data.json (never in git: the repository is public), holds each name's value on each server:
//
//   { "names": { "Variable employee": { "note": "a Variable-roster employee", "US13": "QA ISTVariable", "US3": "" }, … } }
//
// A run gets its server's values (TESTLAB_TEST_DATA). A name without a value on that server makes the case
// report a test-data issue instead of running with the wrong data. The file is read at every run.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

const SERVERS = ['US3', 'US13', 'PRODUCTION'];
const serverOf = (env) => (String(env || '').toLowerCase() === 'production' ? 'PRODUCTION' : String(env || '').toUpperCase());
const TEST_DATA_FILE = () => path.join(path.dirname(process.env.TESTLAB_DB || path.resolve(__dirname, '../../data/testlab.db')), 'test-data.json');

/** The whole file ({ names: { Name: { note, US3, US13, PRODUCTION } } }); empty when missing or unreadable. */
function readTestData() {
  try { return JSON.parse(fs.readFileSync(TEST_DATA_FILE(), 'utf8').replace(/^﻿/, '')); } catch { return { names: {} }; }
}

/** { 'variable employee': 'QA ISTVariable', … } for one server — what a run fills {data:…} with. */
function testDataFor(env) {
  const server = serverOf(env); const out = {};
  for (const [name, v] of Object.entries(readTestData().names || {})) {
    const value = v && typeof v === 'object' ? (v[server] ?? v[server.toLowerCase()]) : '';
    if (value !== undefined && value !== null && String(value).trim() !== '') out[name.trim().toLowerCase()] = String(value);
  }
  return out;
}

module.exports = { testDataFor, readTestData, TEST_DATA_FILE, SERVERS, serverOf };
