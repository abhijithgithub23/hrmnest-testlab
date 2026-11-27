// ------------------------------------------------------------------
// The write guard (moved from HRMNest Sanity): it sits between the browser and
// HRMNest and stops calls a test is not allowed to make.
//
//   read-only    the default: only reads reach HRMNest.
//   safe-writes  a test may create, edit and delete its OWN "PW …" records,
//                but everything in DENIED stays blocked.
//
// Production is always read-only, whatever the test asks for (utils/fixtures.js).
// A blocked call is stopped in the browser and listed in the test's problems.
// ------------------------------------------------------------------
const { env } = require('../config/environments');

const APP_HOST = new URL(env.baseUrl).host;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// POSTs that change no HRMNest data (many screens read through POST: filters, reports).
// Each was checked in the HRMNest client source (src/services/apiServices/apis/api.ts).
// When a read-only run warns "Blocked: POST … (read-only mode)", look the call up there and add
// it here ONLY if it is a pure query, with the client's function name in a comment.
const READ_POSTS = [
  // Login token refresh (Keycloak refresh_token grant), sent on every page load.
  /\/protocol\/openid-connect\/token$/,
  // List queries: filter_Employee, filter_Weekend_Policy, filter_Holiday_Policy, filter_assets, filter_LeavePolicy.
  /^\/v4\/organization\/[^/]+\/filter\/(employee|weekend_policy|holiday_policy|assets|leave_policy)$/,
  // get_EmployeeLeaves / filter_LeaveStatus: leave application list.
  /^\/v4\/organization\/[^/]+\/leave\/admin\/filter\/leave_application$/,
  // get_calendar: shift calendar for a date range. (Auto-allocating is POST /v4/auto_allocation and stays blocked.)
  /^\/v4\/calendar\/allocation$/,
  // Report queries: employee, asset, attendance/<type> and leave/<type> reports.
  /^\/v4\/organization\/[^/]+\/(employee|asset|attendance\/\w+|leave\/\w+)\/reports$/,
  // checkAttendanceStatus: reads today's check-in state. (Checking in is POST /v4/attendance and stays blocked.)
  /^\/v4\/remote_status\/attendance_report$/,
];

// Blocked even in safe-writes mode: they act on the whole shared organisation, cost money, or cannot
// be undone. A spec may lift named entries with test.use({ allowDenied: ['checkIn'] }), ONLY with the
// approval recorded in CLAUDE.md. `pattern` blocks every write method on the path; `post` blocks POST
// only, for a path whose other methods may edit an existing record.
const DENIED = {
  timeMachine: { pattern: /\/v4\/configs$/, why: 'Time Machine moves the clock for the whole tenant' },
  autoAllocate: { pattern: /\/auto_allocation$/, why: 'Auto Allocate rosters real staff' },
  checkIn: { pattern: /^\/v4\/attendance$/, why: 'Web check-in creates a real attendance record' },
  addEmployee: {
    pattern: /\/organization\/[^/]+\/(selfonboard\/)?employee$/,
    // Build 3.7.10 saves Add Employee / Complete Profile here (seen 26-Oct-2026 on firescue).
    post: /^\/v4\/tenant\/[^/]+\/employee_profile$/,
    why: 'A new employee costs a licence and gets an invite',
  },
  onboardApplicant: { pattern: /\/ats\/onboard\/applicants$/, why: 'Onboarding an applicant creates an employee' },
  terminateEmployee: { pattern: /\/employee\/[^/]+\/termination$/, why: 'Terminating an employee' },
  billing: { pattern: /\/billing\//, why: 'Billing' },
  roles: { pattern: /\/tenant\/([^/]+\/)?roles(\/|$)/, why: 'Role changes apply to every user' },
  generalInfo: { pattern: /^\/v4\/organization(\/[^/]+)?$/, why: 'Company record (General Info)' },
  announcement: { pattern: /\/announcement$/, why: 'Announcements go to every user' },
  logout: { pattern: /\/protocol\/openid-connect\/logout$/, why: 'Logout would end the shared session' },
};

/** Why a call is denied (whatever the mode), or undefined. `allowed` = DENIED names this spec may use. */
function deniedReason(method, path, allowed = []) {
  if (SAFE_METHODS.has(method)) return undefined;
  const hit = Object.entries(DENIED).find(([name, rule]) =>
    !allowed.includes(name) && (rule.pattern.test(path) || (method === 'POST' && rule.post && rule.post.test(path))));
  return hit ? hit[1].why : undefined;
}

/** Why a call is stopped in this mode, or undefined when it may go through. */
function blockReason(mode, method, path, allowed = []) {
  const denied = deniedReason(method, path, allowed);
  if (denied) return denied;
  if (mode === 'safe-writes' || SAFE_METHODS.has(method) || READ_POSTS.some((pattern) => pattern.test(path))) return undefined;
  return 'read-only mode';
}

/**
 * Stops the calls to HRMNest that the mode does not allow, and reports each one.
 * onBlocked(request, why) is called for every stopped call.
 */
async function installWriteGuard(page, mode, onBlocked, allowed = []) {
  await page.route((url) => url.host === APP_HOST, async (route) => {
    const request = route.request();
    const why = blockReason(mode, request.method(), new URL(request.url()).pathname, allowed);
    if (!why) return route.continue();
    onBlocked(request, why);
    return route.abort('blockedbyclient');
  });
}

module.exports = { installWriteGuard, deniedReason, blockReason, DENIED_ACTIONS: Object.keys(DENIED) };
