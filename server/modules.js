// ------------------------------------------------------------------
// Module names exactly as HRMNest shows them in its sidebar (tester, 29-Nov-2026:
// "module names must match the real hrmnest names otherwise users get confused").
// The tests keep short tags (e.g. @org-workinghours); every screen shows these names.
// Sidebar seen on US13 3.7.18: Dashboard · Organization (General Info, Branch, Structure,
// Job Type, Designation, Department, Working hours, Shifts, Leave Policy, Weekend Policy,
// Attendance Policy, Holiday Policy, Roles and Permissions, Tags) · Employee Profile
// (Active Employee, Ex-Employee) · Leave · Attendance · ATS · Shifts · Timesheets · Reports.
// ------------------------------------------------------------------
const MODULE_NAMES = {
  login: 'Login',
  signup: 'Sign Up',
  navigation: 'All menu pages',
  dashboard: 'Dashboard',
  employee: 'Employee Profile',
  leave: 'Leave',
  attendance: 'Attendance',
  shift: 'Shifts',
  timesheets: 'Timesheets',
  reports: 'Reports',
  ats: 'ATS',
  billing: 'Billing',
  notifications: 'Notifications',
  'org-general': 'Organization › General Info',
  'org-branch': 'Organization › Branch',
  'org-structure': 'Organization › Structure',
  'org-masters': 'Organization › Job Type / Designation / Department',
  'org-workinghours': 'Organization › Working hours',
  'org-weekend-holiday': 'Organization › Weekend Policy / Holiday Policy',
  'org-attendance-policy': 'Organization › Attendance Policy',
  'org-leave-policy': 'Organization › Leave Policy',
  'org-roles-tags': 'Organization › Roles and Permissions / Tags',
  access: 'Access by role (all modules)',
  general: 'Across modules',
  // E2E areas (29-Nov)
  shell: 'Login, Sign Up, menus and top bar',
  settings: 'Settings (Integration, Time Machine)',
  assets: 'Asset Management',
  'org-shifts': 'Organization › Shifts',
  'org-tags': 'Organization › Tags',
  'org-roles': 'Organization › Roles and Permissions',
  flows: 'Business flows across modules',
};

/** Real HRMNest name for a test tag (falls back to the tag itself, capitalised). */
function moduleName(tag) {
  const t = String(tag || '').toLowerCase();
  // known tag → real name; anything else (e.g. a name that is already the HRMNest name) is shown as it is
  return MODULE_NAMES[t] || String(tag || '').trim() || 'Other';
}

module.exports = { MODULE_NAMES, moduleName };
