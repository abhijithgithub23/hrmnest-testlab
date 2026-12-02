// ------------------------------------------------------------------
// Built-in step converter (tester's decision, 2-Dec-2026: "a test case added → approval → its section and Runs →
// it runs automatically", with BUILT-IN RULES ONLY — no external service).
// Turns free-text steps as testers usually write them ("Navigate to Leave > Apply Leave", "Click on Submit",
// "Enter QA demo in Reason field", "Verify 'Leave submitted' message is displayed") into the step runner's language
// (utils/caseSteps.js). A line already in that language is kept as it is. Lines it cannot understand are reported,
// never guessed: the case is changed only when EVERY line converts and the result passes the readiness check.
// Pure JavaScript — used by the server when a case is approved, and by validate.
// ------------------------------------------------------------------
const { parseStep, stepLines, readiness } = require('./caseSteps');

const clean = (s) => String(s || '').replace(/[“”„]/g, '"').replace(/[‘’`´]/g, "'").replace(/\s+/g, ' ').trim();
// a label as written: without surrounding quotes, articles and trailing kind words
const label = (s) => clean(s).replace(/^(?:the|a|an)\s+/i, '').replace(/^["']|["']$/g, '')
  .replace(/\s+(?:button|btn|link|tab|icon|option|menu item|menu|field|text ?box|textbox|input|box|area|dropdown|drop-down|drop down|list|combo ?box|combobox|check ?box|checkbox|toggle|switch|page|screen|section)$/i, '')
  .replace(/^["']|["']$/g, '').trim();
const q = (s) => `"${String(s).replace(/"/g, "'")}"`;

/** "today", "tomorrow", "today + 3", "3 days from today", "next Monday", "dd/mm/yyyy" → a date placeholder or the date. */
function dateWord(raw) {
  const s = clean(raw).replace(/^["']|["']$/g, '').toLowerCase();
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s) || /^\{[^}]+\}$/.test(s)) return raw.replace(/^["']|["']$/g, '');
  if (/^today$/.test(s)) return '{today}';
  if (/^tomorrow$/.test(s)) return '{today+1}';
  if (/^yesterday$/.test(s)) return '{today-1}';
  let m = s.match(/^(today|current date)\s*([+-])\s*(\d+)\s*(?:days?)?$/); if (m) return `{today${m[2]}${m[3]}}`;
  m = s.match(/^(\d+)\s*days?\s*(from today|from now|later|ahead|after today)$/); if (m) return `{today+${m[1]}}`;
  m = s.match(/^(\d+)\s*days?\s*(ago|before today|back)$/); if (m) return `{today-${m[1]}}`;
  m = s.match(/^(?:next|coming|upcoming)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/); if (m) return `{${m[1]}}`;
  m = s.match(/^(?:a|any|next)?\s*(?:future\s+)?(?:working|week)\s*day(?:\s*\+\s*(\d+))?$/); if (m) return `{workday+${m[1] || 1}}`;
  return null;
}

/** One free-text line → a step in the runner's language, or null. */
function convertLine(raw) {
  let line = clean(raw).replace(/[.;:]+$/, '');
  if (!line) return null;
  if (parseStep(line).ok) return line.charAt(0).toUpperCase() + line.slice(1);
  const cap = line.charAt(0).toUpperCase() + line.slice(1);
  if (parseStep(cap).ok) return cap;
  let m;

  // sign in (Owner = HR = Admin, tester 19-Nov)
  if ((m = line.match(/^(?:log ?in|login|sign ?in|signin)\s*(?:to (?:the )?(?:app|application|hrmnest|portal)\s*)?(?:as|with)?\s*(?:an?\s+|the\s+)?(admin(?:istrator)?|hr|owner|employee|staff|user)\b/i))) {
    return `Sign in as ${/employee|staff|user/i.test(m[1]) ? 'Employee' : 'Admin'}`;
  }
  if ((m = line.match(/^(admin(?:istrator)?|hr|owner|employee)\s+(?:logs?|signs?)\s+in\b/i))) return `Sign in as ${/employee/i.test(m[1]) ? 'Employee' : 'Admin'}`;

  // press a key
  if ((m = line.match(/^(?:press|hit)\s+(?:the\s+)?(enter|escape|esc|tab)(?:\s+key)?$/i))) return `Press ${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase().replace(/^esc$/, 'scape')}`;

  // wait
  if ((m = line.match(/^wait\s+(?:for\s+)?(\d+)\s*(s|secs?|seconds?|m|mins?|minutes?)\b/i))) return `Wait ${m[1]} ${/^m/i.test(m[2]) ? 'minutes' : 'seconds'}`;

  // navigate: "Navigate to Leave > Apply Leave", "Go to Organization › Branches page", "Open /app/leave/applyleave"
  if ((m = line.match(/^(?:navigate|go|open|visit|move|click(?: on)?|select)\s+(?:to\s+)?(?:the\s+)?(.+?)$/i))) {
    const target = m[1].replace(/\s+(?:page|screen|module|menu|section)$/i, '').trim();
    if (/^\/app\//.test(target)) return `Open ${target}`;
    const parts = target.split(/\s*(?:>|›|→|»|->|=>|\/)\s*/).map(label).filter(Boolean);
    if (parts.length >= 2 && /^(navigate|go|open|visit|move|click|select)/i.test(line)) return `Open ${parts.join(' → ')}`;
    if (/^(navigate|go|visit|move)/i.test(line) && parts.length === 1) return `Open ${parts[0]}`;
  }

  // dates: "Select start date as tomorrow", "Pick 'From' date today+2", "Enter End Date: 3 days from today"
  if ((m = line.match(/^(?:select|choose|pick|enter|set|give)\s+(?:the\s+)?["']?([\w ]*?date)["']?\s*(?:as|=|to|:|with)?\s+(.+)$/i)) && dateWord(m[2])) {
    return `Pick the date ${q(dateWord(m[2]))} in the ${q(label(m[1]))} field`;
  }
  if ((m = line.match(/^(?:select|choose|pick)\s+(.+?)\s+(?:in|as|for)\s+(?:the\s+)?["']?([\w ]*date)["']?(?:\s+field)?$/i)) && dateWord(m[1])) {
    return `Pick the date ${q(dateWord(m[1]))} in the ${q(label(m[2]))} field`;
  }

  // tick / untick, switch on / off
  if ((m = line.match(/^(tick|check|select|mark)\s+(?:the\s+)?(.+?)\s+(?:check ?box|box)$/i))) return `Tick the ${q(label(m[2]))} box`;
  if ((m = line.match(/^(untick|uncheck|unselect|clear|unmark)\s+(?:the\s+)?(.+?)(?:\s+(?:check ?box|box))?$/i))) return `Untick the ${q(label(m[2]))} box`;
  if ((m = line.match(/^(?:turn|switch|toggle)\s+(on|off)\s+(?:the\s+)?(.+?)$/i)) || (m = line.match(/^(?:turn|switch|toggle)\s+(?:the\s+)?(.+?)\s+(on|off)$/i))) {
    const on = /on/i.test(m[1]) && m[1].length <= 3 ? m[1] : m[2]; const what = on === m[1] ? m[2] : m[1];
    return `Switch ${on.toLowerCase()} the ${q(label(what))} switch`;
  }
  if ((m = line.match(/^(enable|disable)\s+(?:the\s+)?(.+?)\s+(?:toggle|switch)$/i))) return `Switch ${/^en/i.test(m[1]) ? 'on' : 'off'} the ${q(label(m[2]))} switch`;

  // choose from a list: "Select Casual Leave from Leave Type dropdown", "Choose 'Paid' in Compensation", "Select Leave Type as Casual Leave"
  if ((m = line.match(/^(?:select|choose|pick)\s+(.+?)\s+(?:from|in|under)\s+(?:the\s+)?(.+?)$/i)) && !/^(?:the\s+)?(?:date)/i.test(m[1])) {
    return `Choose ${q(label(m[1]))} in the ${q(label(m[2]))} field`;
  }
  if ((m = line.match(/^(?:select|choose|set)\s+(?:the\s+)?(.+?)\s+(?:as|=|to|:)\s+(.+)$/i))) return `Choose ${q(label(m[2]))} in the ${q(label(m[1]))} field`;

  // type into a field: "Enter QA demo in Reason field", "Type 'abc' into the Name box", "Enter Reason as QA demo", "Fill Name: X"
  if ((m = line.match(/^(?:enter|type|input|fill(?: in)?|provide|give|write|key in)\s+(.+?)\s+(?:in|into|on|for)\s+(?:the\s+)?(.+?)$/i))) {
    const d = /date/i.test(m[2]) ? dateWord(m[1]) : null;
    return d ? `Pick the date ${q(d)} in the ${q(label(m[2]))} field` : `Enter ${q(label(m[1]))} in the ${q(label(m[2]))} field`;
  }
  if ((m = line.match(/^(?:enter|type|fill(?: in)?|set|give|provide)\s+(?:the\s+)?(.+?)\s*(?:as|=|:|with)\s+(.+)$/i))) {
    const d = /date/i.test(m[1]) ? dateWord(m[2]) : null;
    return d ? `Pick the date ${q(d)} in the ${q(label(m[1]))} field` : `Enter ${q(label(m[2]))} in the ${q(label(m[1]))} field`;
  }
  if ((m = line.match(/^(?:clear)\s+(?:the\s+)?(.+?)\s+field$/i))) return `Enter "" in the ${q(label(m[1]))} field`;

  // checks: "Verify 'Leave submitted' is displayed", "Check that the Submit button is disabled", "Ensure error message X appears"
  const verb = /^(?:verify|check|ensure|confirm|validate|observe|assert|see|make sure|expect)\s+(?:that\s+|whether\s+|if\s+)?/i;
  if (verb.test(line)) {
    const rest = line.replace(verb, '').trim();
    if ((m = rest.match(/^(?:the\s+)?(.+?)\s+(?:button\s+)?(?:is|are|stays|remains|should be)\s+(disabled|enabled|greyed out|grayed out|inactive|active)$/i)) && !/message|toast/i.test(m[1])) {
      return `Check that the ${q(label(m[1]))} button is ${/^(enabled|active)$/i.test(m[2]) ? 'enabled' : 'disabled'}`;
    }
    if ((m = rest.match(/^(?:the\s+)?(?:success|error|warning|validation|confirmation)?\s*(?:message|toast|notification|alert|pop-?up)\s+["']?(.+?)["']?\s+(?:is\s+)?(?:displayed|shown|appears|visible|pops up|is seen)$/i))
      || (m = rest.match(/^["'](.+?)["']\s+(?:success |error |warning )?(?:message|toast|notification|alert)\s+(?:is\s+)?(?:displayed|shown|appears|visible)$/i))) {
      return `Check that the last message contains ${q(label(m[1]))}`;
    }
    if ((m = rest.match(/^(?:the\s+)?(.+?)\s+(?:is|are|should be|gets|get)\s+(not\s+)?(?:displayed|visible|shown|present|listed|seen|available)(?:\s+(?:on|in)\s+.+)?$/i))
      || (m = rest.match(/^(?:the\s+)?(.+?)\s+(does not|doesn't|do not|don't)?\s*(?:appears?|shows?)(?:\s+(?:on|in)\s+.+)?$/i))) {
      // only a screen label (quoted, or starting with a capital / digit): "the leave is displayed" is too vague to check
      if (!/^["']|^[A-Z0-9]/.test(m[1].replace(/^the\s+/i, ''))) return null;
      const not = !!m[2];
      return `Check that ${q(label(m[1]))} is ${not ? 'not ' : ''}visible`;
    }
    if ((m = rest.match(/^["']([^"']+)["']/))) return `Check that ${q(m[1])} is visible`;
  }
  if ((m = line.match(/^(?:the\s+)?(.+?)\s+(?:should be|is)\s+(not\s+)?(?:displayed|visible|shown|listed)$/i)) && /^["']|^[A-Z0-9]/.test(m[1])
    && !/^(?:click|tap|press|enter|type|select|choose|open|go|navigate)\b/i.test(m[1])) return `Check that ${q(label(m[1]))} is ${m[2] ? 'not ' : ''}visible`;

  // click: "Click on Submit button", "Click 'Apply'", "Tap Save", "Press the Update button"
  if ((m = line.match(/^(?:click|tap|press|hit|select)\s+(?:on\s+)?(?:the\s+)?(.+?)$/i))) {
    const kind = (m[1].match(/\s+(button|btn|link|tab|icon|option)$/i) || [])[1];
    const what = label(m[1]);
    if (!what) return null;
    if (/^(icon)$/i.test(kind || '')) return `Click the ${q(what.toLowerCase().replace(/\s+/g, '-'))} icon`;
    return /^(button|btn)$/i.test(kind || '') ? `Click the ${q(what)} button` : `Click ${q(what)}`;
  }
  return null;
}

/** A free-text step line may hold several actions: "Enter X in Y and click Submit", "Open A; select B". */
function splitActions(line) {
  const parts = clean(line).split(/\s*;\s*|\s*,?\s+(?:and then|then|and)\s+(?=(?:click|tap|press|enter|type|select|choose|pick|tick|untick|check|uncheck|verify|ensure|open|go|navigate|wait|fill|switch|turn|sign|log)\b)/i);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Checks from the expected result when the steps have none: its quoted texts and "… message" phrases. */
function checksFromExpected(expected) {
  const out = [];
  const text = clean(expected);
  for (const m of text.matchAll(/(?:message|toast|notification|alert)\s*[:\-–]?\s*"([^"]{2,80})"/gi)) out.push(`Check that the last message contains ${q(m[1])}`);
  if (!out.length) for (const m of text.matchAll(/"([^"]{2,80})"/g)) out.push(`Check that ${q(m[1])} is visible`);
  return [...new Set(out)].slice(0, 3);
}

/**
 * Converts a case's steps. Returns { steps, ready, converted, total, unconverted: [{ step, line }], problems }.
 * `steps` is the new text (numbered) when every line converted, else ''.
 */
function convertCase(tc = {}) {
  const lines = stepLines(tc.steps);
  const out = []; const unconverted = [];
  let role = '';
  lines.forEach((l, i) => {
    if (/^finally:?$/i.test(l.trim())) { out.push('Finally:'); return; }
    // "Admin: open Leave Status" / "Employee - apply leave": who does it (Owner = HR = Admin), then the action
    const who = l.match(/^(admin(?:istrator)?|hr|owner|employee)\s*[:›\-–]\s*(.+)$/i);
    if (who) {
      const want = /employee/i.test(who[1]) ? 'Employee' : 'Admin';
      if (want !== role) { out.push(`Sign in as ${want}`); role = want; }
      l = who[2];
    }
    for (const part of splitActions(l)) {
      // a line that is only a button's name: "Save", "Submit."
      if (/^(save|submit|update|apply|cancel|close|confirm|ok|yes|no|next|back|filter|search|add|create|delete|remove|approve|reject|allocate|upload|download|generate)\.?$/i.test(part.trim())) {
        out.push(`Click the "${part.trim().replace(/\.$/, '').replace(/^./, (c) => c.toUpperCase())}" button`); continue;
      }
      const c0 = convertLine(part);
      if (c0 && /^Sign in as (Admin|Employee)$/.test(c0)) role = c0.split(' ').pop();
      if (c0) out.push(c0); else unconverted.push({ step: i + 1, line: part });
    }
  });
  // no check written in the steps: the expected result's quoted texts become checks
  if (!out.some((s) => /^check that/i.test(s) || /^record /i.test(s))) out.push(...checksFromExpected(tc.expected));
  // no sign-in: the case starts signed in as Admin (Owner = HR = Admin), unless it is about the login / sign-up page
  if (out.length && !out.some((s) => /^sign in as/i.test(s)) && !/log ?in|sign ?(in|up)|password/i.test(`${tc.scenario || ''} ${tc.steps || ''}`)) out.unshift('Sign in as Admin');
  const text = out.map((s, i) => (s === 'Finally:' ? s : `${out.slice(0, i + 1).filter((x) => x !== 'Finally:').length}. ${s}`)).join('\n');
  const r = readiness({ ...tc, steps: text });
  const ok = !unconverted.length && r.ready;
  return { steps: ok ? text : '', suggestion: text, ready: ok, converted: lines.length - new Set(unconverted.map((u) => u.step)).size, total: lines.length, unconverted, problems: r.problems };
}

module.exports = { convertCase, convertLine, dateWord, splitActions };
