// ------------------------------------------------------------------
// Writes summary.md and summary.json next to the HTML report after each run.
// One row per test case: ID, name, result, expected, actual, duration,
// screenshot, error, and the failure type:
//   Application defect | Automation script failure | Environment issue | Test-data issue | Known defect
// A test can state its failure type itself (utils/testCase.js failureType);
// otherwise a first guess is made from the error text and marked "(to confirm)".
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

function guessFailureType(errorText) {
  const e = (errorText || '').toLowerCase();
  if (/getbyplaceholder\('username'\)[\s\S]*timeout|page\.goto: timeout/.test(e)) return 'Environment issue (to confirm): the HRMNest page did not load in time';
  if (/net::|econn|timed out waiting for .*navigation|50[0-9] |gateway|err_/.test(e)) return 'Environment issue (to confirm)';
  if (/missing .* in \.env|test data|no such employee/.test(e)) return 'Test-data issue (to confirm)';
  if (/locator|waiting for get|strict mode violation|resolved to \d+ elements/.test(e)) return 'Automation script failure (to confirm)';
  if (/expect\(/.test(e)) return 'Application defect (to confirm)';
  return 'Needs review';
}

// ---------- readable reproduction steps for a failed test (30-Nov-2026) ----------
// Built from the actions Playwright recorded while the test ran (not from the code), so
// "Create bug" on Failed cases gets real steps, the expected result and the actual result.
// Login fixtures are left out (they become the precondition "Signed in …"); typed values in
// password-like fields, values equal to a secret in .env, and e-mail addresses are masked.
const SECRET_VALUES = Object.entries(process.env)
  .filter(([k, v]) => /PASS|SECRET|TOKEN|API_?KEY|OTP/i.test(k) && v && String(v).length >= 4).map(([, v]) => String(v));
const SENSITIVE_FIELD = /pass|pwd|secret|token|otp|\bpin\b|cvv|card|ssn|aadhaar/i;
const ACTIONS = /^(Navigate|Go to|Click|Double click|Fill|Type|Press|Press sequentially|Select option|Check|Uncheck|Set input files|Hover|Tap|Clear|Drag)/i;

function maskEmails(s) { return String(s).replace(/[\w.+-]+@([\w-]+\.[\w.-]+)/g, '•••@$1'); }
function maskValue(value, locator) {
  const v = String(value ?? '');
  if (SENSITIVE_FIELD.test(locator || '') || SECRET_VALUES.some((s) => v.includes(s))) return '•••';
  return maskEmails(v);
}
/**
 * Passwords never reach the HTML report (audit 1-Dec-2026). Playwright names a fill step `Fill "<the value>"`, and
 * the HTML report keeps every step of every test, passed ones too, so each sign-in put the password in the report
 * in plain text. Reporters share Playwright's step objects and the HTML report writes them only at the end, so each
 * step is masked here as it starts: any secret value from the environment (every saved login's *_PASSWORD), and the
 * value typed into a password-like field. Traces of failed tests still hold the typed value (CLAUDE.md, rule 1).
 */
const hideSecrets = (text) => SECRET_VALUES.reduce((t, secret) => t.split(secret).join('•••'), String(text));
function maskStep(step) {
  if (!step) return;
  const field = `${step.subtitle || ''} ${step.params?.locator || ''} ${step.params?.selector || ''}`;
  const typed = /^(Fill|Type|Insert|Press sequentially)\b/i.test(step.title || '') && SENSITIVE_FIELD.test(field);
  if (typeof step.title === 'string') {
    step.title = hideSecrets(step.title);
    if (typed) step.title = step.title.replace(/"[\s\S]*"/, '"•••"');
  }
  if (typeof step.subtitle === 'string') step.subtitle = hideSecrets(step.subtitle);
  if (step.params && typeof step.params === 'object') {
    for (const k of Object.keys(step.params)) if (typeof step.params[k] === 'string') step.params[k] = hideSecrets(step.params[k]);
    if (typed && 'value' in step.params) step.params.value = '•••';
    if (typed && 'text' in step.params) step.params.text = '•••';
  }
}

/** getByRole('button', { name: 'Save' }) → the "Save" button; getByLabel('Email') → the "Email" field … */
function describeLocator(loc) {
  const l = String(loc || '').trim();
  if (!l) return '';
  let m = l.match(/^getByRole\('([^']+)'/);
  if (m) {
    const name = (l.match(/name:\s*'((?:\\'|[^'])*)'/) || [])[1];
    const rest = l.replace(/^getByRole\([^)]*\)/, '');      // e.g. .first(), .locator(…)
    return `${name ? `the "${name.replace(/\\'/g, "'")}" ${m[1]}` : `the ${m[1]}`}${rest ? ` (${rest.slice(0, 60)})` : ''}`;
  }
  m = l.match(/^getBy(Label|Placeholder)\('((?:\\'|[^'])*)'/);
  if (m) return `the "${m[2].replace(/\\'/g, "'")}" field`;
  m = l.match(/^getBy(Text|Title|AltText)\('((?:\\'|[^'])*)'/);
  if (m) return `"${m[2].replace(/\\'/g, "'")}"`;
  m = l.match(/^getByTestId\('([^']+)'/);
  if (m) return `the element "${m[1]}"`;
  return l.length > 90 ? `${l.slice(0, 90)}…` : l;
}
const MATCHERS = {
  toBeVisible: 'is visible', toBeHidden: 'is not shown', toBeEnabled: 'is enabled', toBeDisabled: 'is disabled',
  toBeChecked: 'is ticked', toBeEditable: 'is editable', toBeEmpty: 'is empty', toBeAttached: 'is on the page',
  toHaveText: 'shows the text', toContainText: 'contains the text', toHaveValue: 'has the value', toHaveCount: 'has the count',
  toHaveURL: 'the page address is', toHaveTitle: 'the page title is', toHaveAttribute: 'has the attribute', toHaveClass: 'has the class',
};
function shortValue(v) {
  if (v === undefined || v === null || typeof v === 'object') return '';
  const s = maskEmails(String(v));
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
}
function stepText(s) {
  const p = s.params || {};
  const target = describeLocator(p.locator || s.subtitle);
  if (s.category === 'expect') {
    const matcher = (s.title.match(/Expect "(\w+)"/) || [])[1] || '';
    const negated = /\.not\b|"not\./.test(s.title);
    const what = MATCHERS[matcher] || matcher.replace(/^to/, '').replace(/([A-Z])/g, ' $1').toLowerCase().trim();
    const exp = shortValue(p.expected);
    return `Check that ${target || 'the page'} ${negated ? 'NOT ' : ''}${what}${exp ? ` "${exp}"` : ''}`;
  }
  if (s.category === 'test.step') return s.title;
  if (/^(Navigate|Go to)/i.test(s.title)) return `Open ${String(p.url || s.title.replace(/^(Navigate to|Go to)\s*/i, '')).replace(/^"|"$/g, '').replace(/^https?:\/\/[^/]+/, '') || 'the page'}`;
  if (/^(Fill|Type|Press sequentially)/i.test(s.title)) return `Enter "${maskValue(p.value ?? (s.title.match(/"(.*)"/) || [])[1], p.locator)}" in ${target || 'the field'}`;
  if (/^Select option/i.test(s.title)) {
    const chosen = (Array.isArray(p.options) ? p.options : []).map((o) => o.valueOrLabel ?? o.label ?? o.value ?? (o.index !== undefined ? `option ${o.index + 1}` : '')).filter(Boolean).join(', ');
    return `Choose ${chosen ? `"${shortValue(chosen)}"` : 'an option'} in ${target || 'the list'}`;
  }
  if (/^Set input files/i.test(s.title)) return `Upload a file in ${target || 'the upload field'}`;
  if (/^Press/i.test(s.title)) return `Press ${shortValue(p.key) || s.title.replace(/^Press\s*/i, '').replace(/"/g, '')}${target ? ` in ${target}` : ''}`;
  return `${s.title.replace(/"[^"]*"/g, '').trim()} ${target}`.trim();
}
/** The test's own actions and checks, in order; login fixtures are skipped. Marks the step that failed. */
function reproSteps(result, { stepRunner = false } = {}) {
  const out = [];
  // a case run by the step runner: its steps are the tester's own lines (one test.step each), nothing inside them
  if (stepRunner) {
    for (const s of result.steps || []) if (s.category === 'test.step') out.push(s.title + (s.error ? '   ← failed here' : ''));
    return out;
  }
  const walk = (steps, inFixture) => {
    for (const s of steps || []) {
      const fixture = inFixture || s.category === 'fixture';
      if (!fixture && (s.category === 'expect' || s.category === 'test.step' || (s.category === 'pw:api' && ACTIONS.test(s.title)))) {
        out.push(stepText(s) + (s.error ? '   ← failed here' : ''));
        // a step-runner "Sign in as …" step stays one line (its typing of the login is not a reproduction step)
        if (s.category === 'test.step' && !/^sign in as /i.test(s.title)) walk(s.steps, fixture);
        continue;
      }
      if (s.category === 'hook' || s.category === 'test.step') walk(s.steps, fixture);
    }
  };
  walk(result.steps, false);
  // keep it readable: the first steps and the last ones (where it failed)
  return out.length > 40 ? [...out.slice(0, 10), `… ${out.length - 35} more steps …`, ...out.slice(-25)] : out;
}
/** Expected and actual result read from the failing check and the error (when the test did not state them). */
function failureDetails(result, error) {
  let failed = null;
  const find = (steps) => { for (const s of steps || []) { if (s.error && s.category !== 'hook' && s.category !== 'fixture') failed = s; find(s.steps); } };
  find(result.steps);
  const expected = failed && failed.category === 'expect' ? stepText(failed).replace(/^Check that /, '').replace(/\s+← failed here$/, '') : '';
  const lines = String(error || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const pick = (re) => (lines.find((l) => re.test(l)) || '').replace(re, '').trim();
  const received = pick(/^Received(?: string| value| array)?:\s*/i);
  const notFound = lines.some((l) => /element\(s\) not found/i.test(l));
  const locator = pick(/^Locator:\s*/i);
  const actual = notFound ? `${describeLocator(locator) || 'The element'} was not found on the page`
    : received ? `It was "${maskEmails(received.replace(/^"([\s\S]*)"$/, '$1'))}"`
      : maskEmails(lines[0] || '').replace(/^Error:\s*/, '');
  return { expected: expected ? `${expected.charAt(0).toUpperCase()}${expected.slice(1)}` : '', actual: actual.slice(0, 500) };
}

class SummaryReporter {
  constructor() { this.rows = []; this.started = new Date(); this.runDir = process.env.RUN_DIR || 'reports/latest'; }

  /**
   * The folder this run's summary goes to. Test Lab's runs: the folder Test Lab named. A run started in VS Code:
   * VS Code keeps one Playwright process for many runs, so when its folder already holds an earlier run's
   * summary, this run gets a new folder of its own (Test Lab then picks up both runs, see server/routes/automation.js).
   */
  onBegin() {
    this.rows = []; this.started = new Date();
    this.runDir = process.env.RUN_DIR || 'reports/latest';
    const namedHere = !!process.env.RUN_DIR && process.env.RUN_DIR === process.env.TESTLAB_OWN_RUN_DIR;
    if (namedHere && fs.existsSync(path.join(this.runDir, 'summary.json'))) {
      const envPart = path.basename(this.runDir).split('_')[0] || 'run';
      this.runDir = path.join(path.dirname(this.runDir), `${envPart}_${this.started.toISOString().replace(/[:.]/g, '-').slice(0, 19)}`);
    }
  }

  onStepBegin(test, result, step) { maskStep(step); }
  onStepEnd(test, result, step) {
    maskStep(step);
    if (step?.error?.message) step.error.message = hideSecrets(step.error.message);
  }

  onTestEnd(test, result) {
    // Annotations can appear on both the test and the result: keep each text once
    const note = (type) => [...new Set(test.annotations.concat(result.annotations || [])
      .filter((a) => a.type === type).map((a) => a.description))].join(' | ');
    const title = test.title;
    // a case run by the step runner (tests/manual/step-cases.spec.js) names its ID in a "Case ID" note
    const id = note('Case ID') || (title.match(/SMK-[A-Z]+-\d+|SAN-[A-Z]+-\d+|REG-[A-Z]+-\d+|E2E-[A-Z]+-\d+|LP-[A-Z]+-\d+/) || [''])[0];
    // secrets from .env and e-mail addresses are masked in the stored error too
    const error = maskEmails(SECRET_VALUES.reduce((t, s) => t.split(s).join('•••'),
      result.errors.map((e) => (e.message || '').replace(/\u001b\[[0-9;]*m/g, '')).join('\n'))).slice(0, 1500);
    const shot = (result.attachments || []).find((a) => a.name === 'screenshot' && a.path);
    const video = (result.attachments || []).find((a) => a.name === 'video' && a.path);   // recording of the failing test
    // a case with Record steps whose checks all passed: "Recorded" — values written down for a ruling, not judged (1-Dec-2026)
    const status = result.status === 'passed' ? (note('Recorded') ? 'Recorded' : 'Passed') : result.status === 'skipped' ? 'Skipped' : 'Failed';
    const failed = status === 'Failed' ? failureDetails(result, error) : null;
    this.rows.push({
      id,
      name: title.replace(id, '').replace(/@\S+/g, '').replace(/^[\s—–-]+/, '').trim(),
      file: path.basename(test.location.file),
      status,
      expected: note('Expected') || failed?.expected || '',
      actual: note('Actual') || failed?.actual || (status === 'Failed' ? (error.split('\n')[0] || '') : ''),
      steps: failed ? reproSteps(result, { stepRunner: !!note('Case ID') }) : [],          // reproduction steps (failed tests only)
      build: note('Build'),
      durationSec: Math.round(result.duration / 100) / 10,
      // stored relative to the run folder, e.g. "artifacts/<test>/test-failed-1.png"
      // relative to this run's summary folder (it can differ from the artifacts folder for a VS Code run)
      screenshot: shot ? path.relative(path.resolve(this.runDir), shot.path).replace(/\\/g, '/') : '',
      video: video && status === 'Failed' ? path.relative(path.resolve(this.runDir), video.path).replace(/\\/g, '/') : '',
      error,
      failureType: status === 'Failed' ? (note('Failure type') || guessFailureType(error)) : '',
    });
    this.writeLive();
  }

  /** The run so far, rewritten after each test (live.json): Test Lab files each failure while the run is still
   *  going (tester's request, 1-Dec-2026). summary.json still marks the end of the run. */
  header() {
    return {
      environment: (process.env.ENV || 'us13').toUpperCase(),
      // the browser of the run (bug report template "Browser")
      browser: ({ chromium: 'Chromium', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' })[process.env.RUN_BROWSER || 'chromium'] || process.env.RUN_BROWSER,
      // who the run signed in as, per role, with the organisation (Test Lab runs; usernames only, never a password)
      logins: (() => { try { return JSON.parse(process.env.TESTLAB_LOGINS || '[]'); } catch { return []; } })(),
      build: this.rows.map((r) => r.build).find(Boolean) || 'not read',
      phase: process.env.PHASE || 'Smoke',
      module: process.env.MODULE || 'see rows',
      started: this.started.toISOString(),
    };
  }

  writeLive() {
    try {
      fs.mkdirSync(this.runDir, { recursive: true });
      const file = path.join(this.runDir, 'live.json');
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ ...this.header(), live: true, updated: new Date().toISOString(), tests: this.rows }));
      fs.renameSync(tmp, file);
    } catch { /* live results are only a convenience: summary.json at the end has everything */ }
  }

  onEnd(result) {
    const runDir = this.runDir;
    fs.mkdirSync(runDir, { recursive: true });
    const count = (s) => this.rows.filter((r) => r.status === s).length;
    const summary = {
      ...this.header(),
      finished: new Date().toISOString(),
      overall: result.status,
      totals: { passed: count('Passed'), failed: count('Failed'), skipped: count('Skipped'), recorded: count('Recorded') },
      tests: this.rows,
    };
    fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(summary, null, 2));

    const esc = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n/g, '<br>');
    const lines = [
      `# HRMNest automation run — ${summary.environment} — ${summary.phase}`,
      '',
      `| Environment | Build | Phase | Started | Finished | Passed | Failed | Skipped | Recorded |`,
      `|---|---|---|---|---|---|---|---|---|`,
      `| ${summary.environment} | ${summary.build} | ${summary.phase} | ${summary.started} | ${summary.finished} | ${summary.totals.passed} | ${summary.totals.failed} | ${summary.totals.skipped} | ${summary.totals.recorded} |`,
      '',
      '| Test Case ID | Test Case Name | Result | Expected | Actual | Duration (s) | Failure type | Screenshot |',
      '|---|---|---|---|---|---|---|---|',
      ...this.rows.map((r) => `| ${r.id} | ${esc(r.name)} | ${r.status} | ${esc(r.expected)} | ${esc(r.actual)} | ${r.durationSec} | ${esc(r.failureType)} | ${r.screenshot} |`),
      '',
      '## Error logs',
      '',
      ...this.rows.filter((r) => r.error).map((r) => `### ${r.id} ${esc(r.name)}\n\n\`\`\`\n${r.error}\n\`\`\`\n`),
    ];
    fs.writeFileSync(path.join(runDir, 'summary.md'), lines.join('\n'));
  }
}

module.exports = SummaryReporter;
module.exports.maskStep = maskStep;   // for npm run validate
