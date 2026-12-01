// ------------------------------------------------------------------
// Step runner language (tester's decision, 30-Nov-2026): a test case written in Test Lab runs
// automatically, like a case with its own Playwright spec, when its steps are written in this
// fixed form. Whatever the runner cannot follow is pointed out to the tester, step by step.
//
//   Sign in as Admin                       Sign in as Employee
//   Open /app/leave/applyleave             Open Leave → Apply Leave        (sidebar menu path)
//   Click the "Submit" button              Click "Casual Leave"            (button | link | tab | option | checkbox | text)
//   Enter "QA demo" in the "Reason" field
//   Choose "Casual Leave" in the "Leave Type" field
//   Pick the date "{workday+7}" in the "Start Date" field
//   Check that "Leave submitted" is visible           Check that "Delete" is not visible
//   Check that the "Number of Leaves" field shows "1"
//   Check that the page address contains "/leave/leavestatus"
//   Wait 3 seconds                         Press Enter | Escape | Tab
//
// Clock cases without waiting for IST (tester, 1-Dec-2026 — attendance follows the employee's branch time zone):
//   Set the "QA IST" branch time to "08:30"     (the branch gets the time zone where it is about 08:30 now)
//   Move the Employee to the "QA IST" branch    (your Run-as Employee; put back at the end of the case)
//   Wait 10 minutes                             (1–30; e.g. past a branch's midnight, or "read again after T + N")
//
// Controls without text, greyed-out controls and values in one row (1-Dec-2026):
//   Click the "pencil" icon                     Click the "trash" icon in the row with "QA Reg Shift"
//                                               (lucide icon names: pencil, trash-2, funnel, chevron-right, x, eye …)
//   Check that the "Generate" button is disabled   (or: is enabled)
//   Check that the row with "Hshift" shows "00:00" (or: does not show)
//
// Putting back what a case changed — the steps after a "Finally:" line ALWAYS run, also when a step failed:
//   …  Click the "Update" button          ← the case ticks a General Info box
//   Finally:
//   Open /app/organization/generalinfo   …   ← and here it is unticked again, whatever happened
//
// Test data placeholders: {today}, {today+N}, {today-N}, {workday+N} (first Monday–Friday at least
// N days ahead), {random} (4 digits, for unique names such as "QA-{random}").
//
// Pure JavaScript (no Playwright): used by Test Lab's server for the readiness check and by
// tests/manual/step-cases.spec.js to run the steps.
// ------------------------------------------------------------------

const ROLES = { admin: 'admin', employee: 'employee' };
const CLICK_ROLES = { button: 'button', link: 'link', tab: 'tab', option: 'option', checkbox: 'checkbox', 'menu item': 'menuitem', menu: 'menuitem', icon: 'button', text: 'text' };

/** The step forms, in the order they are tried. Each returns an action or null. */
const FORMS = [
  [/^sign in as (?:the |an? )?(admin|employee)\b\.?$/i, (m) => ({ action: 'signIn', role: ROLES[m[1].toLowerCase()] })],
  // the steps after this line always run at the end of the case — also when a step failed — to put back what it changed
  [/^(?:finally|at the end|always at the end|clean[- ]?up|put back)\s*:?$/i, () => ({ action: 'finally' })],
  // before "Open …", which would otherwise not match these anyway
  [/^set (?:the\s+)?"([^"]+)"\s+branch(?:'s)?\s+(?:time|clock)\s+to\s+"(\d{1,2}):(\d{2})"\.?$/i,
    (m) => (Number(m[2]) < 24 && Number(m[3]) < 60 ? { action: 'branchTime', branch: m[1], time: `${m[2].padStart(2, '0')}:${m[3]}` } : null)],
  [/^move (?:the\s+)?employee\s+to\s+(?:the\s+)?"([^"]+)"\s+branch\.?$/i, (m) => ({ action: 'moveEmployee', branch: m[1] })],
  [/^(?:open|go to)\s+(?:the\s+)?(.+?)\.?$/i, (m) => {
    const target = m[1].trim().replace(/^"|"$/g, '');
    if (/^(\/|https?:\/\/)/i.test(target)) return { action: 'open', url: target };
    const menu = target.replace(/\s+(page|screen|menu)$/i, '').split(/\s*(?:→|->|>|›|»)\s*/).map((s) => s.trim().replace(/^"|"$/g, '')).filter(Boolean);
    return menu.length ? { action: 'openMenu', menu } : null;
  }],
  // an icon with no text (lucide icon name, e.g. "pencil", "trash", "funnel", "chevron-right"), optionally in one row or card
  [/^click (?:on )?(?:the )?"([^"]+)"\s+icon(?:\s+(?:in|on) the (?:row|card|line) with\s+"([^"]+)")?\.?$/i,
    (m) => ({ action: 'clickIcon', icon: m[1], within: m[2] || '' })],
  [/^click (?:on )?(?:the )?"([^"]+)"(?:\s+(button|link|tab|menu item|menu|option|checkbox|icon|text))?\.?$/i,
    (m) => ({ action: 'click', text: m[1], role: CLICK_ROLES[(m[2] || '').toLowerCase()] || '' })],
  [/^(?:enter|type|fill in)\s+"([^"]*)"\s+(?:in|into)\s+(?:the\s+)?"([^"]+)"(?:\s+(?:field|box|input))?\.?$/i,
    (m) => ({ action: 'enter', value: m[1], field: m[2] })],
  [/^(?:choose|select)\s+"([^"]+)"\s+(?:in|from)\s+(?:the\s+)?"([^"]+)"(?:\s+(?:field|list|dropdown|drop-down|box))?\.?$/i,
    (m) => ({ action: 'choose', value: m[1], field: m[2] })],
  [/^pick (?:the )?date\s+"([^"]+)"\s+in\s+(?:the\s+)?"([^"]+)"(?:\s+(?:field|box))?\.?$/i,
    (m) => ({ action: 'pickDate', value: m[1], field: m[2] })],
  [/^check that\s+"([^"]+)"\s+(is visible|is shown|appears|is displayed|is not visible|is not shown|does not appear|is not displayed)\.?$/i,
    (m) => ({ action: 'checkText', text: m[1], visible: !/not/i.test(m[2]) })],
  [/^check that (?:the\s+)?"([^"]+)"\s+(?:field\s+)?(?:shows|has the value|has)\s+"([^"]*)"\.?$/i,
    (m) => ({ action: 'checkValue', field: m[1], value: m[2] })],
  [/^check that the page address contains\s+"([^"]+)"\.?$/i, (m) => ({ action: 'checkUrl', text: m[1] })],
  // a greyed-out control, e.g. Check that the "Generate" button is disabled
  [/^check that (?:the\s+)?"([^"]+)"(?:\s+(button|field|tab|option|checkbox|link))?\s+is\s+(disabled|greyed out|not enabled|enabled|not disabled)\.?$/i,
    (m) => ({ action: 'checkEnabled', text: m[1], kind: (m[2] || '').toLowerCase(), enabled: /^(enabled|not disabled)$/i.test(m[3]) })],
  // a value in one row of a table (or one card), e.g. Check that the row with "Hshift" shows "00:00"
  [/^check that the (?:row|card|line) with\s+"([^"]+)"\s+(shows|has|contains|does not show|does not have|does not contain)\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'checkRow', row: m[1], text: m[3], present: !/not/i.test(m[2]) })],
  [/^wait\s+(\d+)\s+seconds?\.?$/i, (m) => (Number(m[1]) <= 60 ? { action: 'wait', seconds: Number(m[1]) } : null)],
  // minutes for "read again after N minutes" and a branch's midnight (at most 30)
  [/^wait\s+(\d+)\s+minutes?\.?$/i, (m) => (Number(m[1]) >= 1 && Number(m[1]) <= 30 ? { action: 'wait', seconds: Number(m[1]) * 60 } : null)],
  [/^press\s+(?:the\s+)?(enter|escape|esc|tab)(?:\s+key)?\.?$/i, (m) => ({ action: 'press', key: { esc: 'Escape' }[m[1].toLowerCase()] || m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() })],
];

/** What to write instead, by the first word of a step the runner did not understand. */
const HINTS = {
  sign: 'Sign in as Admin   (or: Sign in as Employee)',
  log: 'Sign in as Admin   (or: Sign in as Employee)',
  login: 'Sign in as Admin   (or: Sign in as Employee)',
  open: 'Open /app/leave/applyleave   or   Open Leave → Apply Leave',
  go: 'Open /app/leave/applyleave   or   Open Leave → Apply Leave',
  navigate: 'Open /app/leave/applyleave   or   Open Leave → Apply Leave',
  click: 'Click the "Submit" button   (the text on screen in quotes)',
  press: 'Click the "Submit" button   (or: Press Enter)',
  tap: 'Click the "Submit" button',
  enter: 'Enter "QA demo" in the "Reason" field',
  type: 'Enter "QA demo" in the "Reason" field',
  fill: 'Enter "QA demo" in the "Reason" field',
  choose: 'Choose "Casual Leave" in the "Leave Type" field',
  select: 'Choose "Casual Leave" in the "Leave Type" field',
  pick: 'Pick the date "{workday+7}" in the "Start Date" field',
  check: 'Check that "Leave submitted" is visible',
  verify: 'Check that "Leave submitted" is visible',
  look: 'Check that "Leave submitted" is visible',
  see: 'Check that "Leave submitted" is visible',
  wait: 'Wait 3 seconds   (or: Wait 10 minutes, at most 30)',
  set: 'Set the "QA IST" branch time to "08:30"',
  move: 'Move the Employee to the "QA IST" branch',
};
const DEFAULT_HINT = 'one of: Sign in as Admin · Open … · Click the "…" button · Enter "…" in the "…" field · Choose "…" in the "…" field · Pick the date "…" in the "…" field · Check that "…" is visible';

/** Splits a case's steps into lines: "1. …", "2) …", "- …", "• …" or one per line. */
function stepLines(text) {
  return String(text || '').replace(/\r/g, '').split('\n')
    .map((l) => l.trim().replace(/^(?:step\s*)?\d+\s*[.):-]\s*/i, '').replace(/^[-•*]\s+/, '').trim())
    .filter(Boolean);
}

const PLACEHOLDER = /\{([^}]*)\}/g;
const KNOWN_PLACEHOLDER = /^(today|workday)(?:\s*([+-])\s*(\d+))?$|^random$/i;

/** Problems with {…} test data placeholders in one step ('' when fine). */
function placeholderProblem(line) {
  const bad = [...line.matchAll(PLACEHOLDER)].map((m) => m[1]).filter((p) => !KNOWN_PLACEHOLDER.test(p.trim()));
  return bad.length ? `Unknown test data {${bad.join('}, {')}}: use {today}, {today+7}, {workday+7} or {random}.` : '';
}

/** One step → { line, ok, action?, problem?, hint? } */
function parseStep(line) {
  for (const [re, make] of FORMS) {
    const m = line.match(re);
    if (!m) continue;
    const action = make(m);
    if (!action) break;
    const problem = placeholderProblem(line);
    return problem ? { line, ok: false, problem } : { line, ok: true, ...action };
  }
  const first = (line.toLowerCase().match(/^[a-z]+/) || [''])[0];
  const hint = HINTS[first] || DEFAULT_HINT;
  // the most common slip: the on-screen text without quotes
  const unquoted = /^(click|enter|type|choose|select|check)\b/i.test(line) && !line.includes('"');
  return { line, ok: false, hint,
    problem: unquoted ? 'Put the text you see on screen in double quotes.' : 'The automatic run cannot follow this step as written.' };
}

/**
 * Can this case run automatically? Everything missing is listed for the tester.
 * Returns { ready, steps: [parsed], problems: [{ step?, line?, message, hint? }], warnings: [...] }.
 */
function readiness(tc = {}) {
  const lines = stepLines(tc.steps);
  const steps = lines.map(parseStep);
  const problems = [];
  const warnings = [];
  if (!lines.length) problems.push({ message: 'Write the test steps, one per line.', hint: 'Sign in as Employee\nOpen Leave → Apply Leave\nClick the "Submit" button\nCheck that "Leave submitted" is visible' });
  steps.forEach((s, i) => { if (!s.ok) problems.push({ step: i + 1, line: s.line, message: s.problem, hint: s.hint }); });
  if (lines.length && !steps.some((s) => s.ok && /^check/.test(s.action))) {
    const quoted = (String(tc.expected || '').match(/"([^"]+)"/) || [])[1];
    problems.push({ message: 'No check step: the automatic run could not tell a pass from a fail. Add at least one check from the expected result.',
      hint: `Check that "${quoted || 'the text you expect'}" is visible` });
  }
  if (!String(tc.expected || '').trim()) problems.push({ message: 'Write the expected result.' });
  const firstAction = steps.find((s) => s.ok);
  if (firstAction && firstAction.action !== 'signIn' && !steps.some((s) => s.ok && s.action === 'signIn')) {
    warnings.push('No "Sign in as Admin / Employee" step: the run starts signed out (fine only for the Login or Sign Up page).');
  }
  if (steps.some((s) => s.ok && ['enter', 'choose', 'pickDate'].includes(s.action) && !/\{random\}/i.test(s.value || '') && /^(name|employee name|title|policy name|shift name)$/i.test(s.field || ''))) {
    warnings.push('A name is entered without {random}: a second run may clash with the first (e.g. "QA-Policy-{random}").');
  }
  return { ready: problems.length === 0, steps, problems, warnings };
}

// ---------- test data placeholders (used when the steps run) ----------
const pad = (n) => String(n).padStart(2, '0');
function dateFor(token, now = new Date()) {
  const m = String(token).trim().match(/^(today|workday)(?:\s*([+-])\s*(\d+))?$/i);
  if (!m) return null;
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + (m[2] === '-' ? -1 : 1) * Number(m[3] || 0));
  if (/workday/i.test(m[1])) while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d;
}
/** Fills {today+7}, {workday+7} (as dd/mm/yyyy) and {random} in a value. */
function fillPlaceholders(text, now = new Date(), random = String(Math.floor(1000 + Math.random() * 9000))) {
  return String(text).replace(PLACEHOLDER, (all, p) => {
    if (/^random$/i.test(p.trim())) return random;
    const d = dateFor(p, now);
    return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : all;
  });
}
/** A date step's value → Date: "{workday+7}" or "dd/mm/yyyy". */
function dateValue(value, now = new Date()) {
  const p = String(value).trim().match(/^\{([^}]+)\}$/);
  if (p) return dateFor(p[1], now);
  const m = String(value).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
}

module.exports = { readiness, parseStep, stepLines, fillPlaceholders, dateValue, DEFAULT_HINT };
