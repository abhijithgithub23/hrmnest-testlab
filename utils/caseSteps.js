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
//   Check that the row with "{data:IST morning shift}" shows "{data:IST morning shift start}" (or: does not show)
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

// "the 2nd "Pick a Date" field": which of several controls with the same name (0-based; 0 when not said)
const ORD = '(?:(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\\s+)?';
const ORDINALS = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, fifth: 4, '5th': 4 };
const nth = (word) => ORDINALS[String(word || '').toLowerCase()] || 0;
const re = (source) => new RegExp(source, 'i');

/** The step forms, in the order they are tried. Each returns an action or null. */
const FORMS = [
  // ---- round 5 (2-Dec-2026): table cells, calendar days, a second window, window width, drag, times, paging ----
  // a box inside a table cell: the row with a text, the column whose header contains a text (e.g. a timesheet day)
  [/^enter\s+"([^"]*)"\s+in the row with\s+"([^"]+)"\s+under\s+"([^"]+)"\.?$/i, (m) => ({ action: 'enterCell', value: m[1], row: m[2], column: m[3] })],
  // a calendar day cell (Leave Calendar, Shift Calendar month view): the cell whose day button reads e.g. "02"
  [/^check that the calendar day\s+"([^"]+)"\s+(shows|does not show)\s+"([^"]+)"\.?$/i, (m) => ({ action: 'checkDay', day: m[1], text: m[3], present: !/not/i.test(m[2]) })],
  [/^record the calendar day\s+"([^"]+)"\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'record', what: 'day', day: m[1], name: m[2] })],
  // two people at the same time: a second window has its own sign-in
  [/^open a second window\.?$/i, () => ({ action: 'window', open: true, which: 2 })],
  [/^switch to the (first|second|1st|2nd) window\.?$/i, (m) => ({ action: 'window', which: /^(first|1st)$/i.test(m[1]) ? 1 : 2 })],
  [/^set the window width to\s+"(\d{3,4})"\.?$/i, (m) => ({ action: 'width', width: Number(m[1]) })],
  [/^drag\s+"([^"]+)"\s+(?:to|onto)\s+"([^"]+)"\.?$/i, (m) => ({ action: 'drag', from: m[1], to: m[2] })],
  // times hh:mm(:ss) added / subtracted, the result as hh:mm:ss
  [/^calculate the time\s+"([^"]+)"\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'calculate', time: true, expr: m[1], name: m[2] })],
  [/^go to the (next|previous) page\.?$/i, (m) => ({ action: 'page', dir: m[1].toLowerCase() })],
  // ---- round 6 (2-Dec-2026): page address, a box after a label, rows on every page, downloads ----
  [/^remember the page address as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'rememberUrl', name: m[1] })],
  [/^enter\s+"([^"]*)"\s+in the (?:box|field) (?:after|next to|beside)\s+"([^"]+)"\.?$/i, (m) => ({ action: 'enterAfter', value: m[1], label: m[2] })],
  [/^remember the number of rows (?:with|showing)\s+"([^"]+)"\s+on (?:every|all) pages?\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'rowsAllPages', text: m[1], name: m[2] })],
  [/^download the file (?:with|from) the\s+"([^"]+)"\s+button\.?$/i, (m) => ({ action: 'download', button: m[1] })],
  [/^check that the downloaded file (name )?(contains|does not contain)\s+"([^"]+)"\.?$/i, (m) => ({ action: 'checkDownload', name: !!m[1], text: m[3], present: !/not/i.test(m[2]) })],
  // ---- general forms that need no exact label (2-Dec-2026, "automate the remaining cases") ----
  // the open confirmation's own button, whatever it is called (Yes / Remove / Delete / Confirm / OK …), or its way out
  [/^confirm the (?:open\s+)?(?:dialog|confirmation|pop-?up)\.?$/i, () => ({ action: 'dialogButton', which: 'confirm' })],
  [/^cancel the (?:open\s+)?(?:dialog|confirmation|pop-?up)\.?$/i, () => ({ action: 'dialogButton', which: 'cancel' })],
  // a step that runs only when a condition holds, e.g.
  //   If the last message contains "Success", click the 2nd icon in the row with "QA Dup {random}"
  [/^if\s+(.+)$/i, (m, known) => conditional(m[1], known)],
  // a branch on a NAMED time zone (the zone itself is the point, e.g. Europe/London, Fiji); put back at the end
  [/^set (?:the\s+)?"([^"]+)"\s+branch(?:'s)?\s+time\s*zone\s+to\s+"([^"]+)"\.?$/i, (m) => ({ action: 'branchZone', branch: m[1], zone: m[2] })],
  // every option a list offers (results that are a whole list, e.g. who is offered for a shift)
  [/^record the options of (?:the\s+)?"([^"]+)"\s+(?:field|list)\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'record', what: 'options', field: m[1], name: m[2] })],
  [/^remember the options of (?:the\s+)?"([^"]+)"\s+(?:field|list)\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'remember', what: 'options', field: m[1], name: m[2] })],
  // the sum of a table column (all rows, or the rows that show a text)
  [/^remember the sum of (?:the\s+)?"([^"]+)"\s+column(?:\s+(?:of|in) the rows? with\s+"([^"]+)")?\s+as\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'rememberSum', column: m[1], rows: m[2] || '', name: m[3] })],
  // the menu behind the signed-in user's name (top right): My Profile, Language, Log out …
  [/^open the (?:profile|user|account) menu\.?$/i, () => ({ action: 'profileMenu' })],
  [/^sign in as (?:the |an? )?(admin|employee)\b\.?$/i, (m) => ({ action: 'signIn', role: ROLES[m[1].toLowerCase()] })],
  // one of the tester's saved logins by its HRMNest name, e.g. Sign in as "{data:Variable employee}" (My HRMNest logins)
  [/^sign in as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'signInNamed', name: m[1] })],
  // the steps after this line always run at the end of the case — also when a step failed — to put back what it changed
  [/^(?:finally|at the end|always at the end|clean[- ]?up|put back)\s*:?$/i, () => ({ action: 'finally' })],
  // before "Open …", which would otherwise not match these anyway
  [/^set (?:the\s+)?"([^"]+)"\s+branch(?:'s)?\s+(?:time|clock)\s+to\s+"(\d{1,2}):(\d{2})"\.?$/i,
    (m) => (Number(m[2]) < 24 && Number(m[3]) < 60 ? { action: 'branchTime', branch: m[1], time: `${m[2].padStart(2, '0')}:${m[3]}` } : null)],
  [/^move (?:the\s+)?employee\s+to\s+(?:the\s+)?"([^"]+)"\s+branch\.?$/i, (m) => ({ action: 'moveEmployee', branch: m[1] })],
  // a NEW employee made by the case (2-Dec-2026: the 10 "new joiner / empty gender / duplicate e-mail" cases). Needs the
  // tester's yes in the same case. Remembers {N} = the full name ("QAJoiner Auto xyz") and {N email}; without a work
  // e-mail a fresh temp-mail inbox is used (its window stays open for the tester). Options, any order:
  //   Add a new employee as "J" with branch "{data:IST branch}", joining date "{today}", working hour "…",
  //   shift type "Variable", confirmation date "…", supervisor "…", work e-mail "{x}", title "Mr."
  // With a given work e-mail (duplicate e-mail cases) a refusal is not an error: check the last message after it.
  [/^add a new employee as\s+"([A-Za-z][\w-]*)"(?:\s+with\s+(.+?))?\.?$/i, (m) => {
    const KEYS = { branch: 'branch', 'joining date': 'join', 'date of join': 'join', 'confirmation date': 'confirm', 'working hour': 'workingHour',
      'working hours': 'workingHour', 'shift type': 'shiftType', supervisor: 'supervisor', 'work e-mail': 'workEmail', 'work email': 'workEmail', title: 'title', 'first name': 'first' };
    const o = { action: 'newEmployee', name: m[1] };
    let rest = String(m[2] || '').trim();
    while (rest) {
      const p = rest.match(/^(?:and\s+)?([a-z][a-z -]*?)\s+"([^"]*)"\s*(?:,\s*|\s+(?=and\s)|$)/i);
      if (!p || !KEYS[p[1].toLowerCase()]) return null;
      o[KEYS[p[1].toLowerCase()]] = p[2]; rest = rest.slice(p[0].length).trim();
    }
    return o;
  }],
  [/^(?:open|go to)\s+(?:the\s+)?(.+?)\.?$/i, (m) => {
    const target = m[1].trim().replace(/^"|"$/g, '');
    if (/^(\/|https?:\/\/|\{[^}]+\})/i.test(target)) return { action: 'open', url: target };   // also a remembered address {url}
    const menu = target.replace(/\s+(page|screen|menu)$/i, '').split(/\s*(?:→|->|>|›|»)\s*/).map((s) => s.trim().replace(/^"|"$/g, '')).filter(Boolean);
    return menu.length ? { action: 'openMenu', menu } : null;
  }],
  // an icon with no text (lucide icon name, e.g. "pencil", "trash", "funnel", "chevron-right"), optionally in one row or card
  [/^click (?:on )?(?:the )?"([^"]+)"\s+icon(?:\s+(?:in|on) the (?:row|card|line) with\s+"([^"]+)")?\.?$/i,
    (m) => ({ action: 'clickIcon', icon: m[1], within: m[2] || '' })],
  // the unnamed action icons at the end of a row (screen map, US13 1-Dec-2026: Leave Policy = 1st edit, 2nd delete;
  // Attendance Policy = edit): Click the 1st icon in the row with "PW Sanity Policy"   (or: the last icon)
  [/^click (?:on )?(?:the )?(?:(first|second|third|1st|2nd|3rd|last)\s+)?icon\s+(?:in|on) the (?:row|line) with\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'clickRowIcon', nth: /last/i.test(m[1] || '') ? -1 : nth(m[1]), row: m[2] })],
  // the unnamed icons next to a heading or label (screen map: Create Shift › Add Spots — next to "Monday" the 1st icon
  // opens "copy to days", the 2nd adds a spot row): Click the 2nd icon next to "Monday"
  [/^click (?:on )?(?:the )?(?:(first|second|third|1st|2nd|3rd|last)\s+)?icon\s+next to\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'clickIconNear', nth: /last/i.test(m[1] || '') ? -1 : nth(m[1]), text: m[2] })],
  // two controls with the same name (e.g. two "Pick a Date" buttons): "the 2nd "Pick a Date" field" — by order on screen
  [re(`^click (?:on )?(?:the )?${ORD}"([^"]+)"(?:\\s+(button|link|tab|menu item|menu|option|checkbox|icon|text))?\\.?$`),
    (m) => ({ action: 'click', nth: nth(m[1]), text: m[2], role: CLICK_ROLES[(m[3] || '').toLowerCase()] || '' })],
  [re(`^(?:enter|type|fill in)\\s+"([^"]*)"\\s+(?:in|into)\\s+(?:the\\s+)?${ORD}"([^"]+)"(?:\\s+(?:field|box|input))?\\.?$`),
    (m) => ({ action: 'enter', value: m[1], nth: nth(m[2]), field: m[3] })],
  // a list you type into to find the option (e.g. the Employee picker): the text is typed, then the option chosen
  [re(`^search (?:for\\s+)?"([^"]+)"\\s+in\\s+(?:the\\s+)?${ORD}"([^"]+)"(?:\\s+(?:field|list|dropdown|box))?(?:\\s+and choose it)?\\.?$`),
    (m) => ({ action: 'searchChoose', value: m[1], nth: nth(m[2]), field: m[3] })],
  [re(`^(?:choose|select)\\s+"([^"]+)"\\s+(?:in|from)\\s+(?:the\\s+)?${ORD}"([^"]+)"(?:\\s+(?:field|list|dropdown|drop-down|box))?\\.?$`),
    (m) => ({ action: 'choose', value: m[1], nth: nth(m[2]), field: m[3] })],
  // a greyed-out (disabled) day in a date picker, e.g. End before Start (TC-TSR-030):
  //   Check that the date "{today+30}" cannot be picked in the "Start Date" field   (or: can be picked)
  [re(`^check that the date\\s+"([^"]+)"\\s+(cannot|can not|can)\\s+be picked\\s+in\\s+(?:the\\s+)?${ORD}"([^"]+)"(?:\\s+(?:field|box|button))?\\.?$`),
    (m) => ({ action: 'checkDatePickable', value: m[1], pickable: !/not/i.test(m[2]), nth: nth(m[3]), field: m[4] })],
  // any value will do (every tester's organisation has its own masters): the first real option, never "Add New";
  // the chosen text is kept as {field name} for later steps, e.g. Choose any option in the "Job Type" field → {Job Type}
  [re(`^(?:choose|select)\\s+(?:any|the first)\\s+option\\s+(?:in|from)\\s+(?:the\\s+)?${ORD}"([^"]+)"(?:\\s+(?:field|list|dropdown|drop-down|box))?\\.?$`),
    (m) => ({ action: 'chooseAny', nth: nth(m[1]), field: m[2] })],
  [re(`^pick (?:the )?date\\s+"([^"]+)"\\s+in\\s+(?:the\\s+)?${ORD}"([^"]+)"(?:\\s+(?:field|box|button))?\\.?$`),
    (m) => ({ action: 'pickDate', value: m[1], nth: nth(m[2]), field: m[3] })],
  // a switch or tick box, found by its label (as the page objects do); clicked only when it is not already so
  [/^(tick|untick|switch on|switch off|turn on|turn off)\s+(?:the\s+)?"([^"]+)"(?:\s+(?:box|checkbox|tick box|switch|toggle))?\.?$/i,
    (m) => ({ action: 'setToggle', label: m[2], on: /^(tick|switch on|turn on)$/i.test(m[1]) })],
  [/^check that (?:the\s+)?"([^"]+)"\s+(?:box|checkbox|tick box|switch|toggle)\s+is\s+(on|off|ticked|unticked|checked|unchecked)\.?$/i,
    (m) => ({ action: 'checkToggle', label: m[1], on: /^(on|ticked|checked)$/i.test(m[2]) })],
  // ---- steps built on the page objects that already worked on US13 (pages/ShiftPages.js), 1-Dec-2026 ----
  // a time in a "Pick a Time" field (hour / minute / am-pm lists), e.g. a shift's start and end
  [re(`^pick (?:the )?time\\s+"(\\d{1,2}):(\\d{2})"\\s+in\\s+(?:the\\s+)?${ORD}"([^"]+)"(?:\\s+field)?\\.?$`),
    (m) => (Number(m[1]) < 24 && Number(m[2]) < 60 ? { action: 'pickTime', time: `${m[1].padStart(2, '0')}:${m[2]}`, nth: nth(m[3]), field: m[4] } : null)],
  // Shifts › Allocation › Allocate (manual): shift, one date, Add Staff → the employee → Done → Allocate.
  // "Allocate …" must succeed; "Try to allocate …" only keeps the message (for a case that expects a refusal).
  [/^(try to )?allocate (?:the\s+)?"([^"]+)"\s+shift\s+to\s+"([^"]+)"\s+on\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'allocate', shift: m[2], employee: m[3], date: m[4], mustSucceed: !m[1] })],
  [/^check that\s+"([^"]+)"\s+is\s+(offered|not offered)\s+for (?:the\s+)?"([^"]+)"\s+shift\s+on\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'checkOffered', employee: m[1], offered: !/not/i.test(m[2]), shift: m[3], date: m[4] })],
  // Create Shift › Add Spots (screen map, US13 1-Dec-2026): a spot row on one weekday — the organisation's first
  // department and designation unless named — optionally copied to other days ("every day" = all six others):
  //   Add "1" spot on "Monday"      Add "2" spots on "Monday" for "IT" / "Designer" and copy them to every day
  [/^add\s+"(\d+)"\s+spots?\s+on\s+"([A-Za-z]+)"(?:\s+for\s+"([^"]+)"\s*\/\s*"([^"]+)")?(?:\s+and copy (?:them|it) to\s+(?:"([^"]+)"|(every day|all days)))?\.?$/i,
    (m) => ({ action: 'addSpots', count: Number(m[1]), day: m[2], department: m[3] || '', designation: m[4] || '', copyTo: m[6] ? 'all' : (m[5] || '') })],
  // RECORD (1-Dec-2026): for results that are "undefined: record actual; ruling needed" — the value is written down,
  // never judged. A case with Record steps and no failed check ends as "Recorded – awaiting ruling" (not Passed);
  // after the ruling the Record step is replaced by a Check. The value can also be used later as {name}.
  // the name in quotes is free text (e.g. "1 h shift, 2 h break") — it labels the recorded value
  [/^record the last message as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'record', what: 'message', name: m[1] })],
  [/^record (?:the\s+)?"([^"]+)"\s+(?:of|in) the (?:row|card|line) with\s+"([^"]+)"\s+as\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'record', what: 'cell', column: m[1], row: m[2], name: m[3] })],
  [/^record the (?:row|card|line) with\s+"([^"]+)"\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'record', what: 'row', row: m[1], name: m[2] })],
  [/^record (?:the\s+)?"([^"]+)"\s+(?:field|value)\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'record', what: 'field', field: m[1], name: m[2] })],
  [/^record (?:the\s+)?(?:loaded\s+)?"([^"]+)"\s+data\s+for\s+"([^"]+)"\s+field\s+"([\w.]+)"\s+as\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'record', what: 'data', source: m[1], who: m[2], field: m[3], name: m[4] })],
  [/^record whether\s+(the name\s+|the exact text\s+)?"([^"]+)"\s+is (?:visible|shown)\s+as\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'record', what: 'visible', text: m[2], exact: !!m[1], name: m[3] })],
  [/^record whether (?:the\s+)?"([^"]+)"(?:\s+(?:button|field|box|switch))?\s+is (?:enabled|disabled|on|off|ticked)\s+as\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'record', what: 'state', text: m[1], name: m[2] })],
  [/^check that the last message (contains|does not contain)\s+"([^"]+)"\.?$/i, (m) => ({ action: 'checkMessage', text: m[2], present: !/not/i.test(m[1]) })],
  // Leave › Leave Status (Admin View): the preset "Pending" chip is removed and another status chosen
  [/^show (?:the\s+)?(?:"([^"]+)"|leaves of every status|all statuses)(?:\s+leaves)?\s+in\s+(?:the\s+)?leave status\.?$/i,
    (m) => ({ action: 'leaveStatusFilter', status: m[1] || 'all' })],
  // a value kept for later steps: {name} in any later step is replaced by it (e.g. hours on two report pages)
  [/^remember (?:the\s+)?"([^"]+)"\s+(?:of|in) the (?:row|card|line) with\s+"([^"]+)"\s+as\s+"([A-Za-z][\w-]*)"\.?$/i,
    (m) => ({ action: 'remember', column: m[1], row: m[2], name: m[3] })],
  [/^remember (?:the\s+)?"([^"]+)"\s+(?:field|value)\s+as\s+"([A-Za-z][\w-]*)"\.?$/i,
    (m) => ({ action: 'remember', field: m[1], name: m[2] })],
  [/^check that (?:the\s+)?"([^"]+)"\s+(?:of|in) the (?:row|card|line) with\s+"([^"]+)"\s+(shows|does not show)\s+"([^"]*)"\.?$/i,
    (m) => ({ action: 'checkCell', column: m[1], row: m[2], text: m[4], present: !/not/i.test(m[3]) })],
  // what the page loaded from HRMNest (read-only — no extra call is made), e.g. a branch's stored time zone
  [/^check that the (?:loaded\s+)?"([^"]+)"\s+data\s+(contains|does not contain)\s+"(.+)"\.?$/i,
    (m) => ({ action: 'checkData', source: m[1], text: m[3], present: !/not/i.test(m[2]) })],
  // the signed-in user's language (screen map: profile menu › Language › English | Português | Español | Bahasa Melayu | العربية)
  [/^(?:switch|change|set) the language to\s+"([^"]+)"\.?$/i, (m) => ({ action: 'setLanguage', language: m[1] })],
  // one field of the loaded data for one employee (screen map: Attendance Status › Filter loads "attendance_report" with
  // status, hours (seconds), auto_checkout, check_in, check_out, attendance_list …):
  // Check that the loaded "attendance_report" data for "{data:PST employee}" has "auto_checkout" "true"
  [/^check that the (?:loaded\s+)?"([^"]+)"\s+data\s+for\s+"([^"]+)"\s+(has|does not have)\s+"([\w.]+)"\s+"([^"]*)"\.?$/i,
    (m) => ({ action: 'checkDataField', source: m[1], who: m[2], field: m[4], value: m[5], present: !/not/i.test(m[3]) })],
  // a one-row attendance file is made and uploaded (Attendance Status › Upload Attendance)
  [/^upload attendance for\s+"([^"]+)"\s+with ID\s+"([^"]+)"\s+on\s+"([^"]+)"\s+from\s+"(\d{1,2}:\d{2})"\s+to\s+"(\d{1,2}:\d{2})"\s+in the\s+"([^"]+)"\s+branch\.?$/i,
    (m) => ({ action: 'uploadAttendance', employee: m[1], id: m[2], date: m[3], from: m[4], to: m[5], branch: m[6] })],
  // "the name "X"": the WHOLE text of an element must be X — "QA Night" does not match "QA Night3" (1-Dec-2026)
  [/^check that\s+(the name\s+|the exact text\s+)?"([^"]+)"\s+(is visible|is shown|appears|is displayed|is not visible|is not shown|does not appear|is not displayed)\.?$/i,
    (m) => ({ action: 'checkText', text: m[2], exact: !!m[1], visible: !/not/i.test(m[3]) })],
  [re(`^check that (?:the\\s+)?${ORD}"([^"]+)"\\s+(?:field\\s+)?(?:shows|has the value|has)\\s+"([^"]*)"\\.?$`),
    (m) => ({ action: 'checkValue', nth: nth(m[1]), field: m[2], value: m[3] })],
  [/^check that the page address contains\s+"([^"]+)"\.?$/i, (m) => ({ action: 'checkUrl', text: m[1] })],
  // a greyed-out control, e.g. Check that the "Generate" button is disabled
  [/^check that (?:the\s+)?"([^"]+)"(?:\s+(button|field|tab|option|checkbox|link))?\s+is\s+(disabled|greyed out|not enabled|enabled|not disabled)\.?$/i,
    (m) => ({ action: 'checkEnabled', text: m[1], kind: (m[2] || '').toLowerCase(), enabled: /^(enabled|not disabled)$/i.test(m[3]) })],
  // a value in one row of a table (or one card), e.g. Check that the row with "{data:IST morning shift}" shows "{data:IST morning shift start}"
  [/^check that the (?:row|card|line) with\s+"([^"]+)"\s+(shows|has|contains|does not show|does not have|does not contain)\s+"([^"]+)"\.?$/i,
    (m) => ({ action: 'checkRow', row: m[1], text: m[3], present: !/not/i.test(m[2]) })],
  [/^wait\s+(\d+)\s+seconds?\.?$/i, (m) => (Number(m[1]) <= 60 ? { action: 'wait', seconds: Number(m[1]) } : null)],
  // minutes for "read again after N minutes", a branch's midnight, an auto check-out (at most 240 = 4 hours; the case's
  // time limit grows with it — 2-Dec-2026, long-wait cases)
  [/^wait\s+(\d+)\s+minutes?\.?$/i, (m) => (Number(m[1]) >= 1 && Number(m[1]) <= 240 ? { action: 'wait', seconds: Number(m[1]) * 60 } : null)],
  // the branch's OWN current date (after its clock was moved it may be today or tomorrow), kept as a date that later
  // steps can use: {D}, {D+1}, {D-1}, {D:text}, {D+1:dd mon yyyy} … (2-Dec-2026, midnight cases by time zone)
  [/^remember the\s+"([^"]+)"\s+branch(?:'s)?\s+date\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'branchDate', branch: m[1], name: m[2] })],
  // exactly to the minute on a branch's own clock (after "Set the … branch time"), at most 4 hours ahead:
  //   Wait until the "QA IST" branch time is "23:05"
  [/^wait until (?:the\s+)?"([^"]+)"\s+branch(?:'s)?\s+(?:time|clock)\s+is\s+"(\d{1,2}):(\d{2})"\.?$/i,
    (m) => (Number(m[2]) < 24 && Number(m[3]) < 60 ? { action: 'waitBranchTime', branch: m[1], time: `${m[2].padStart(2, '0')}:${m[3]}` } : null)],
  // rows and numbers (2-Dec-2026): counting rows, a number on a card, simple sums, comparing two values
  [/^check that\s+"([^"]+)"\s+rows?\s+(?:show|shows|contain|contains|with)\s+"([^"]+)"\.?$/i, (m) => ({ action: 'countRows', count: m[1], text: m[2] })],
  [/^remember the number of rows (?:with|showing|that show)\s+"([^"]+)"\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'rememberRows', text: m[1], name: m[2] })],
  [/^remember the number (?:in|on) (?:the\s+)?"([^"]+)"\s+card\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'rememberCardNumber', card: m[1], name: m[2] })],
  [/^calculate\s+"([^"]+)"\s+as\s+"([^"]+)"\.?$/i, (m) => ({ action: 'calculate', expr: m[1], name: m[2] })],
  [/^check that\s+"([^"]*)"\s+(equals|is equal to|does not equal|is greater than|is less than|is at least|is at most)\s+"([^"]*)"\.?$/i,
    (m) => ({ action: 'compare', left: m[1], op: m[2].toLowerCase(), right: m[3] })],
  // a case that changes an organisation-wide setting or a non-QA employee runs only with the tester's yes for that
  // run (2-Dec-2026); without it the case is skipped, never half-run:
  //   This case needs the tester's yes: it switches on night shifts for the whole organisation
  [/^this case needs the tester(?:'|’)?s yes(?:\s*[:\-–—]\s*(.+?))?\.?$/i, (m) => ({ action: 'needsYes', why: (m[1] || 'organisation-wide change').trim() })],
  [/^press\s+(?:the\s+)?(enter|escape|esc|tab)(?:\s+key)?\.?$/i, (m) => ({ action: 'press', key: { esc: 'Escape' }[m[1].toLowerCase()] || m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() })],
];

/** "If <condition>, <step>": the condition is any check step without its "Check that" (or a whole check step). */
function conditional(rest, known = new Set()) {
  // split at the first comma outside quotes
  let q = false; let cut = -1;
  for (let i = 0; i < rest.length; i++) { if (rest[i] === '"') q = !q; else if (rest[i] === ',' && !q) { cut = i; break; } }
  if (cut < 0) return null;
  const condText = rest.slice(0, cut).trim();
  const stepText = rest.slice(cut + 1).trim().replace(/^then\s+/i, '');
  const condLine = /^check that\b/i.test(condText) ? condText : `Check that ${condText}`;
  const cond = parseStep(condLine, known);
  const step = parseStep(stepText.charAt(0).toUpperCase() + stepText.slice(1), known);
  if (!cond.ok || !(/^check/.test(cond.action) || ['compare', 'countRows'].includes(cond.action)) || !step.ok || step.action === 'conditional' || step.action === 'finally') return null;
  return { action: 'conditional', cond, step };
}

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
// {today+7} → dd/mm/yyyy; with a format: {today+7:text} → "Mon Dec 07 2026" (as Leave Status lists rows),
// {today+7:dd-mm-yyyy}, {today+7:yyyy-mm-dd}, {today+7:dd/mm/yy}
const DATE_FORMATS = ['dd/mm/yyyy', 'dd-mm-yyyy', 'yyyy-mm-dd', 'dd/mm/yy', 'text', 'weekday', 'dd mon yyyy', 'd mon yyyy', 'd mon', 'mon yyyy', 'month yyyy', 'day', 'month', 'dd', 'timesheet'];
// date bases (2-Dec-2026): today, workday, a weekday name (the first such day AFTER today, e.g. {saturday},
// {saturday+7}), month-start / month-end / last-month-start / last-month-end / next-month-start (this run's month)
const DATE_BASES = 'today|workday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|month-start|month-end|last-month-start|last-month-end|next-month-start';
// {data:Variable employee} — the server's own test data (data/test-data.json: one value per server), so the same case
// runs on US3 and US13 (tester, 1-Dec-2026: "US3 and US13 equally important, every case exists in both")
// A {data:…} DATE may carry days and a format too (2-Dec-2026, admin Shift Calendar / Shift History week labels):
// {data:Variable two-shift day:d mon yyyy}, {data:Variable two-shift day-3:dd}
const DATA_PLACEHOLDER = new RegExp(`^data:\\s*([^{}]+?)(?:\\s*([+-])\\s*(\\d+))?(?::\\s*(${DATE_FORMATS.join('|').replace(/\//g, '\\/')}))?\\s*$`, 'i');
const KNOWN_PLACEHOLDER = new RegExp(`^(${DATE_BASES})(?:\\s*([+-])\\s*(\\d+))?(?::\\s*(${DATE_FORMATS.join('|').replace(/\//g, '\\/')}))?$|^random$`, 'i');

/** Problems with {…} test data placeholders in one step ('' when fine). `known` = values remembered by earlier steps. */
function placeholderProblem(line, known = new Set()) {
  // a remembered date may carry days and a format too: {D+1}, {D:text}
  const asDate = (p) => p.trim().toLowerCase().replace(/(?:\s*[+-]\s*\d+)?(?::\s*.+)?$/, '');
  const bad = [...line.matchAll(PLACEHOLDER)].map((m) => m[1]).filter((p) => !KNOWN_PLACEHOLDER.test(p.trim()) && !DATA_PLACEHOLDER.test(p) && !known.has(p.trim().toLowerCase())
    && !known.has(p.trim().toLowerCase().replace(/:(lower|upper)$/, '')) && !known.has(asDate(p)));
  return bad.length ? `Unknown test data {${bad.join('}, {')}}: use {today}, {today+7}, {workday+7}, {today+7:text}, {random}, {data:Name} (data/test-data.json), or a value remembered in an earlier step.` : '';
}

/** The {data:…} names a case's steps use (for data/test-data.json and the run's check). */
function dataKeys(text) {
  return [...new Set([...String(text || '').matchAll(PLACEHOLDER)].map((m) => (m[1].match(DATA_PLACEHOLDER) || [])[1]).filter(Boolean).map((k) => k.trim()))];
}

/** One step → { line, ok, action?, problem?, hint? } */
function parseStep(line, known = new Set()) {
  for (const [re, make] of FORMS) {
    const m = line.match(re);
    if (!m) continue;
    const action = make(m, known);
    if (!action) break;
    const problem = placeholderProblem(line, known);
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
  // a value remembered by a step ("Remember … as "hours"") may be used as {hours} in the steps after it
  const known = new Set();
  const steps = lines.map((line) => { const s = parseStep(line, known);
    if (s.ok && ['remember', 'record', 'rememberRows', 'rememberCardNumber', 'calculate', 'rememberSum', 'branchDate', 'rememberUrl', 'rowsAllPages'].includes(s.action)) known.add(s.name.toLowerCase());
    if (s.ok && s.action === 'chooseAny') known.add(s.field.toLowerCase());
    if (s.ok && s.action === 'newEmployee') { known.add(s.name.toLowerCase()); known.add(`${s.name.toLowerCase()} email`); }
    return s; });
  const problems = [];
  const warnings = [];
  // a new employee is permanent: the case must ask the tester first (2-Dec-2026)
  const firstNew = steps.findIndex((s) => s.ok && s.action === 'newEmployee');
  if (firstNew >= 0 && !steps.slice(0, firstNew).some((s) => s.ok && s.action === 'needsYes')) {
    problems.push({ step: firstNew + 1, line: steps[firstNew].line, message: 'A new employee cannot be removed again: put "This case needs the tester\'s yes: …" before this step.' });
  }
  if (!lines.length) problems.push({ message: 'Write the test steps, one per line.', hint: 'Sign in as Employee\nOpen Leave → Apply Leave\nClick the "Submit" button\nCheck that "Leave submitted" is visible' });
  steps.forEach((s, i) => { if (!s.ok) problems.push({ step: i + 1, line: s.line, message: s.problem, hint: s.hint }); });
  // a Record step also counts: its case ends "Recorded – awaiting ruling" (results with no pass/fail yet)
  if (lines.length && !steps.some((s) => s.ok && (/^check/.test(s.action) || ['record', 'compare', 'countRows'].includes(s.action)))) {
    const quoted = (String(tc.expected || '').match(/"([^"]+)"/) || [])[1];
    problems.push({ message: 'No check step: the automatic run could not tell a pass from a fail. Add at least one check from the expected result.',
      hint: `Check that "${quoted || 'the text you expect'}" is visible` });
  }
  if (!String(tc.expected || '').trim()) problems.push({ message: 'Write the expected result.' });
  const firstAction = steps.find((s) => s.ok);
  if (firstAction && !['signIn', 'signInNamed'].includes(firstAction.action) && !steps.some((s) => s.ok && ['signIn', 'signInNamed'].includes(s.action))) {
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
  const m = String(token).trim().replace(/\s*:.*$/, '').match(new RegExp(`^(${DATE_BASES})(?:\\s*([+-])\\s*(\\d+))?$`, 'i'));
  if (!m) return null;
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  const base = m[1].toLowerCase();
  const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  if (WEEKDAYS.includes(base)) { do d.setDate(d.getDate() + 1); while (d.getDay() !== WEEKDAYS.indexOf(base)); }
  else if (base === 'month-start') d.setDate(1);
  else if (base === 'month-end') d.setMonth(d.getMonth() + 1, 0);
  else if (base === 'last-month-start') d.setMonth(d.getMonth() - 1, 1);
  else if (base === 'last-month-end') d.setDate(0);
  else if (base === 'next-month-start') d.setMonth(d.getMonth() + 1, 1);
  d.setDate(d.getDate() + (m[2] === '-' ? -1 : 1) * Number(m[3] || 0));
  if (/workday/i.test(m[1])) while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d;
}
/** A date in one of DATE_FORMATS. */
function formatDate(d, format = 'dd/mm/yyyy') {
  const dd = pad(d.getDate()); const mm = pad(d.getMonth() + 1); const yyyy = d.getFullYear();
  switch (String(format).toLowerCase()) {
    case 'text': return d.toDateString();                         // "Mon Dec 07 2026"
    case 'dd-mm-yyyy': return `${dd}-${mm}-${yyyy}`;
    case 'yyyy-mm-dd': return `${yyyy}-${mm}-${dd}`;
    case 'dd/mm/yy': return `${dd}/${mm}/${String(yyyy).slice(2)}`;
    case 'weekday': return d.toLocaleDateString('en-GB', { weekday: 'long' });                          // "Saturday"
    case 'dd mon yyyy': return `${dd} ${d.toLocaleDateString('en-GB', { month: 'short' })} ${yyyy}`;   // "03 Dec 2026"
    case 'd mon yyyy': return `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })} ${yyyy}`;   // "3 Dec 2026" (Shift Calendar / Shift History week)
    case 'd mon': return `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}`;         // "3 Dec"
    case 'mon yyyy': return `${d.toLocaleDateString('en-GB', { month: 'short' })} ${yyyy}`;             // "Dec 2026"
    case 'month yyyy': return `${d.toLocaleDateString('en-GB', { month: 'long' })} ${yyyy}`;            // "December 2026"
    case 'day': return String(d.getDate());                                                              // "2" (Day lists)
    case 'month': return d.toLocaleDateString('en-GB', { month: 'long' });                               // "December" (Month lists)
    case 'dd': return dd;                                                                                // "02" (calendar day buttons)
    case 'timesheet': return `${d.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase()} ${dd} ${d.toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase()}`;   // "DEC 02 WED"
    default: return `${dd}/${mm}/${yyyy}`;
  }
}
/** Fills {today+7}, {workday+7} (dd/mm/yyyy, or the format after ":"), {random} and remembered values {name} in a value. */
// `data` = the run's server values from data/test-data.json, by lower-case name; a name without a value stays as
// {data:…} (the runner then reports a test-data issue instead of typing the placeholder)
function fillPlaceholders(text, now = new Date(), random = String(Math.floor(1000 + Math.random() * 9000)), vars = {}, data = {}) {
  return String(text).replace(PLACEHOLDER, (all, p) => {
    const key = p.trim();
    if (/^random$/i.test(key)) return random;
    const dm = key.match(DATA_PLACEHOLDER); const dk = dm && dm[1];
    if (dk) {
      const val = Object.prototype.hasOwnProperty.call(data, dk.trim().toLowerCase()) && data[dk.trim().toLowerCase()] !== '' ? data[dk.trim().toLowerCase()] : null;
      if (val == null) return all;
      if (!dm[2] && !dm[4]) return val;
      const m2 = String(val).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (!m2) return all;                       // days / a format on a value that is not a date: left unfilled (the run says so)
      const base = new Date(Number(m2[3]), Number(m2[2]) - 1, Number(m2[1]));
      base.setDate(base.getDate() + (dm[2] === '-' ? -1 : 1) * Number(dm[3] || 0));
      return formatDate(base, dm[4]);
    }
    if (Object.prototype.hasOwnProperty.call(vars, key.toLowerCase())) return vars[key.toLowerCase()];
    // a remembered value in lower / upper case, e.g. {code:lower} (a shift code that differs only in case)
    const cased = key.match(/^(.+?):(lower|upper)$/i);
    if (cased && Object.prototype.hasOwnProperty.call(vars, cased[1].trim().toLowerCase())) {
      const val = String(vars[cased[1].trim().toLowerCase()]);
      return /^lower$/i.test(cased[2]) ? val.toLowerCase() : val.toUpperCase();
    }
    // a remembered date (dd/mm/yyyy) with days and / or a format: {D+1}, {D:text}, {D-1:dd mon yyyy}
    const rd = key.match(/^(.+?)(?:\s*([+-])\s*(\d+))?(?::\s*(.+))?$/);
    if (rd && Object.prototype.hasOwnProperty.call(vars, rd[1].trim().toLowerCase())) {
      const m2 = String(vars[rd[1].trim().toLowerCase()]).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m2) {
        const base = new Date(Number(m2[3]), Number(m2[2]) - 1, Number(m2[1]));
        base.setDate(base.getDate() + (rd[2] === '-' ? -1 : 1) * Number(rd[3] || 0));
        return formatDate(base, rd[4]);
      }
    }
    const d = dateFor(key, now);
    return d ? formatDate(d, (key.match(/:\s*(.+)$/) || [])[1]) : all;
  });
}
/** A date step's value → Date: "{workday+7}" or "dd/mm/yyyy". */
function dateValue(value, now = new Date()) {
  const p = String(value).trim().match(/^\{([^}]+)\}$/);
  if (p) return dateFor(p[1], now);
  const m = String(value).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
}

module.exports = { readiness, parseStep, stepLines, fillPlaceholders, dateValue, dataKeys, DEFAULT_HINT };
