// ------------------------------------------------------------------
// Names for the records the HRMNest Sanity tests create (moved from Sanity).
// Everything those tests create starts with "PW", so it is easy to spot and clean up
// on the shared organisation (firescue, where the permanent "PW Sanity …" records
// already live). Test Lab's own tests keep their "QA" prefix.
// ------------------------------------------------------------------
const stamp = new Date().toISOString().replace(/\D/g, '').slice(4, 12); // MMDDHHmm
const runTag = `${stamp}${Math.random().toString(36).slice(2, 4)}`;

/** A unique, recognisable record name, e.g. "PW Designation 10141530x7". */
const testName = (what) => `PW ${what} ${runTag}`;

/**
 * A compact unique name, e.g. "PW10141530x7", for screens whose server rejects longer names
 * (Asset Category answers "limit_failed" for 22 characters although the form allows 50).
 */
const shortTestName = () => `PW${runTag}`;

/** A short unique code for fields with length limits. */
const testCode = () => `PW${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

/**
 * An existing user of the second organisation ("Max"), for the cross-organisation e-mail checks
 * (SAN-EMP-018). Only the address is used, as data to check against: the suite never signs in
 * as this user (Adharsh, 26-Oct-2026).
 */
const OTHER_TENANT_USER = { name: 'Midhu nair', email: 'disaj51934@buloan.com' };

module.exports = { testName, shortTestName, testCode, OTHER_TENANT_USER };
