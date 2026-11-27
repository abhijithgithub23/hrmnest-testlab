// ------------------------------------------------------------------
// Writes summary.md and summary.json next to the HTML report after each run.
// One row per test: ID(s), name, result, expected, actual, duration,
// screenshot, error, and the failure type:
//   Application defect | Automation script failure | Environment issue | Test-data issue | Known defect
// A test can state its failure type itself (utils/testCase.js failureType);
// otherwise a first guess is made from the error text and marked "(to confirm)".
//
// Also recorded:
//  - a test that checks several cases ('SAN-MST-005 E2E-01-04 …') lists every ID in "ids";
//  - a known product defect (utils/knownIssues.js) counts as "Known defect", not as a new failure;
//    when it no longer shows up, the row says so (the defect may be fixed);
//  - why a test was skipped, and any record a test could not clean up ("leftover").
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { caseIdsInTitle, nameWithoutIds } = require('../utils/caseIds');

function guessFailureType(errorText) {
  const e = (errorText || '').toLowerCase();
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
      .filter((a) => a.type === type).map((a) => a.description).filter(Boolean))].join(' | ');
    const title = test.title;
    const ids = caseIdsInTitle(title);
    const error = result.errors.map((e) => (e.message || '').replace(/\u001b\[[0-9;]*m/g, '')).join('\n').slice(0, 1500);
    const shot = (result.attachments || []).find((a) => a.name === 'screenshot' && a.path);
    const status = result.status === 'passed' ? 'Passed' : result.status === 'skipped' ? 'Skipped' : 'Failed';
    // test.fail() = a known product defect: failing is the expected outcome
    const knownDefect = test.expectedStatus === 'failed' && result.status === 'failed';
    const defectNotSeen = test.expectedStatus === 'failed' && result.status === 'passed';
    const notes = [];
    if (defectNotSeen) notes.push(`Known defect did not show up (${note('fail')}). If it is fixed, remove it from utils/knownIssues.js.`);
    if (note('leftover')) notes.push(`Leftover: ${note('leftover')}`);
    this.rows.push({
      id: ids[0] || '',
      ids,
      name: nameWithoutIds(title),
      file: path.basename(test.location.file),
      status,
      knownDefect,
      expected: note('Expected'),
      actual: note('Actual') || (status === 'Failed' ? (error.split('\n')[0] || '') : status === 'Skipped' ? (note('skip') || note('fixme')) : ''),
      build: note('Build'),
      durationSec: Math.round(result.duration / 100) / 10,
      // stored relative to the run folder, e.g. "artifacts/<test>/test-failed-1.png"
      screenshot: shot ? path.relative(path.resolve(process.env.RUN_DIR || '.'), shot.path).replace(/\\/g, '/') : '',
      error,
      failureType: knownDefect ? `Known defect: ${note('fail')}` : status === 'Failed' ? (note('Failure type') || guessFailureType(error)) : '',
      skipReason: status === 'Skipped' ? (note('skip') || note('fixme')) : '',
      notes,
    });
  }

  onEnd(result) {
    const runDir = process.env.RUN_DIR || 'reports/latest';
    fs.mkdirSync(runDir, { recursive: true });
    const build = this.rows.map((r) => r.build).find(Boolean) || 'not read';
    const count = (s) => this.rows.filter((r) => r.status === s && !r.knownDefect).length;
    const summary = {
      environment: (process.env.ENV || 'us13').toUpperCase(),
      build,
      phase: process.env.PHASE || 'Smoke',
      module: process.env.MODULE || 'see rows',
      started: this.started.toISOString(),
      finished: new Date().toISOString(),
      overall: result.status,
      totals: { passed: count('Passed'), failed: count('Failed'), knownDefects: this.rows.filter((r) => r.knownDefect).length, skipped: count('Skipped') },
      tests: this.rows,
    };
    fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(summary, null, 2));

    const esc = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n/g, '<br>');
    const lines = [
      `# HRMNest automation run — ${summary.environment} — ${summary.phase}`,
      '',
      `| Environment | Build | Phase | Started | Finished | Passed | Failed | Known defects | Skipped |`,
      `|---|---|---|---|---|---|---|---|---|`,
      `| ${summary.environment} | ${build} | ${summary.phase} | ${summary.started} | ${summary.finished} | ${summary.totals.passed} | ${summary.totals.failed} | ${summary.totals.knownDefects} | ${summary.totals.skipped} |`,
      '',
      '| Test Case ID | Test Case Name | Result | Expected | Actual | Duration (s) | Failure type | Notes | Screenshot |',
      '|---|---|---|---|---|---|---|---|---|',
      ...this.rows.map((r) => `| ${r.ids.join(' ') || r.id} | ${esc(r.name)} | ${r.knownDefect ? 'Known defect' : r.status} | ${esc(r.expected)} | ${esc(r.actual)} | ${r.durationSec} | ${esc(r.failureType)} | ${esc(r.notes.join(' '))} | ${r.screenshot} |`),
      '',
      '## Error logs',
      '',
      ...this.rows.filter((r) => r.error).map((r) => `### ${r.ids.join(' ') || r.id} ${esc(r.name)}\n\n\`\`\`\n${r.error}\n\`\`\`\n`),
    ];
    fs.writeFileSync(path.join(runDir, 'summary.md'), lines.join('\n'));
  }
}

module.exports = SummaryReporter;
