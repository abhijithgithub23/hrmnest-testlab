// ------------------------------------------------------------------
// Test Case IDs in automated test titles. Used by the run summary
// (reporters/summary-reporter.js) and by the dashboard server.
//
// A title starts with the ID(s) of the case(s) it checks, then the name, then tags:
//   'SMK-LGN-01 Admin signs in with valid credentials @smoke @login @prod-safe'
//   'SAN-MST-005 E2E-01-04 Designation: add, find, edit, delete @sanity @organization @writes'
// (the second test checks two cases, so both IDs get its result).
//
// Accepted ID shapes: SMK-LGN-01, SMK-01, SAN-LV-002, SAN-US3-LP-01, REG-US3-ENT-02,
// E2E-01-04, SUITE-SWEEP, BUG-10528, TC-CHK-001.
// ------------------------------------------------------------------
const CASE_ID = /^(SMK|SAN|REG|E2E|SUITE|BUG|TC)(-[A-Z0-9]+)+$/;

// The suite a case ID belongs to, by its first part.
const SUITE_OF_PREFIX = { SMK: 'Smoke', SUITE: 'Smoke', SAN: 'Sanity', REG: 'Regression', E2E: 'E2E', BUG: 'Regression', TC: 'Regression' };

/** True for a well-formed Test Case ID. */
function isCaseId(text) {
  return CASE_ID.test(String(text || ''));
}

/** The IDs at the start of a test title, e.g. ['SAN-MST-005', 'E2E-01-04']. Empty when the title has none. */
function caseIdsInTitle(title) {
  const ids = [];
  for (const word of String(title || '').trim().split(/\s+/)) {
    if (!isCaseId(word)) break;
    ids.push(word);
  }
  return ids;
}

/** The readable name: the title without its leading IDs and without @tags. */
function nameWithoutIds(title) {
  const words = String(title || '').trim().split(/\s+/);
  while (words.length && isCaseId(words[0])) words.shift();
  return words.join(' ').replace(/(^|\s)@[\w-]+/g, ' ').replace(/^[\s—–-]+/, '').replace(/\s+/g, ' ').trim();
}

/** The suite (Smoke, Sanity, Regression, E2E) a case ID belongs to, or null. */
function suiteForId(id) {
  return SUITE_OF_PREFIX[String(id || '').split('-')[0]] || null;
}

module.exports = { isCaseId, caseIdsInTitle, nameWithoutIds, suiteForId };
