// ------------------------------------------------------------------
// Since the speed plan's Phase 2 (2-Dec-2026) runs use lanes by what each test touches (config/lanes.js). This old
// split by file-name words is used only with the speed-ups off (a run the old way, to compare before / after).
//
// Which spec files must run ONE AT A TIME when several browsers are used.
// Shared by playwright.config.js (to split the run) and Test Lab (to estimate the time).
//
// These tests would clash if two ran together: the same employee checking in / applying leave,
// the branch clock moved for midnight, organisation-wide settings, sign-in/out, long business flows.
// Everything else is safe to run side by side.
// Matched only on the part of the path after "tests/", so folder names above it never count.
// ------------------------------------------------------------------
// general: REG-GEN-012 travels with Time Machine; step-cases: written cases can move a branch clock (audit 1-Dec-2026)
const ONE_AT_A_TIME_WORDS = 'general|step-cases|attendance|leave|shift|timesheet|flows|midnight|org-general|general-info|org-attendance-policy|attendance-policy|org-weekend|weekend|holiday|working-hours|workinghours|settings|login|shell|signup|navigation|employee-ex-lifecycle|separation|access|roles';

// only spec files (helpers such as 10-flows-helpers.js are not tests)
const ONE_AT_A_TIME = new RegExp(`tests[\\\\/].*(${ONE_AT_A_TIME_WORDS}).*\\.spec\\.js$`, 'i');

/** file = path relative to the project, e.g. "tests/e2e/03-attendance.spec.js" */
const runsOneAtATime = (file) => ONE_AT_A_TIME.test(String(file).replace(/\\/g, '/'));

module.exports = { ONE_AT_A_TIME, runsOneAtATime };
