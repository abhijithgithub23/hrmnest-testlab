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

class SummaryReporter {
  constructor() { this.rows = []; this.started = new Date(); }

  onTestEnd(test, result) {
    // Annotations can appear on both the test and the result: keep each text once
    const note = (type) => [...new Set(test.annotations.concat(result.annotations || [])
      .filter((a) => a.type === type).map((a) => a.description))].join(' | ');
    const title = test.title;
    const id = (title.match(/SMK-[A-Z]+-\d+|SAN-[A-Z]+-\d+|REG-[A-Z]+-\d+|E2E-[A-Z]+-\d+/) || [''])[0];
    const error = result.errors.map((e) => (e.message || '').replace(/\u001b\[[0-9;]*m/g, '')).join('\n').slice(0, 1500);
    const shot = (result.attachments || []).find((a) => a.name === 'screenshot' && a.path);
    const status = result.status === 'passed' ? 'Passed' : result.status === 'skipped' ? 'Skipped' : 'Failed';
    this.rows.push({
      id,
      name: title.replace(id, '').replace(/@\S+/g, '').replace(/^[\s—–-]+/, '').trim(),
      file: path.basename(test.location.file),
      status,
      expected: note('Expected'),
      actual: note('Actual') || (status === 'Failed' ? (error.split('\n')[0] || '') : ''),
      build: note('Build'),
      durationSec: Math.round(result.duration / 100) / 10,
      // stored relative to the run folder, e.g. "artifacts/<test>/test-failed-1.png"
      screenshot: shot ? path.relative(path.resolve(process.env.RUN_DIR || '.'), shot.path).replace(/\\/g, '/') : '',
      error,
      failureType: status === 'Failed' ? (note('Failure type') || guessFailureType(error)) : '',
    });
  }

  onEnd(result) {
    const runDir = process.env.RUN_DIR || 'reports/latest';
    fs.mkdirSync(runDir, { recursive: true });
    const build = this.rows.map((r) => r.build).find(Boolean) || 'not read';
    const count = (s) => this.rows.filter((r) => r.status === s).length;
    const summary = {
      environment: (process.env.ENV || 'us13').toUpperCase(),
      build,
      phase: process.env.PHASE || 'Smoke',
      module: process.env.MODULE || 'see rows',
      started: this.started.toISOString(),
      finished: new Date().toISOString(),
      overall: result.status,
      totals: { passed: count('Passed'), failed: count('Failed'), skipped: count('Skipped') },
      tests: this.rows,
    };
    fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(summary, null, 2));

    const esc = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n/g, '<br>');
    const lines = [
      `# HRMNest automation run — ${summary.environment} — ${summary.phase}`,
      '',
      `| Environment | Build | Phase | Started | Finished | Passed | Failed | Skipped |`,
      `|---|---|---|---|---|---|---|---|`,
      `| ${summary.environment} | ${build} | ${summary.phase} | ${summary.started} | ${summary.finished} | ${summary.totals.passed} | ${summary.totals.failed} | ${summary.totals.skipped} |`,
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
