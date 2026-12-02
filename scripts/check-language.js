// ------------------------------------------------------------------
// Language check:   npm run language            (summary)
//                   npm run language -- --cases  (also every test case that misses the standard)
//                   npm run language -- --csv <file>  (every finding as a CSV, for the reviewer)
//                   --code-only                (only the screen and server text; npm run validate runs this first)
//
// Checks Test Lab's text against docs/LANGUAGE-STANDARD.md with the rules in dashboard/public/js/language.js:
//   1. Screen and server text (dashboard/public, server/, reporters/, the step runner): no vague phrase such as
//      "Something went wrong" or "not working". Any finding here is an error (npm run validate runs this part).
//   2. Test cases (the shared case files in cases/): titles, preconditions, numbered steps, expected results.
//      Findings are a list for the reviewer only: this script never changes a case. A case's wording, and
//      above all its expected result, changes only with the reviewer's approval (CLAUDE.md rule 4), and steps
//      that run automatically keep their fixed form (docs/step-language.md).
// Reads only code and cases/; never the database, .env or any secret.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { vaguePhrases, checkCase, FIELD_LABEL } = require('../dashboard/public/js/language');

const ROOT = path.resolve(__dirname, '..');

// Files whose text testers read: screens, server messages, run summaries, the step runner's messages
const CODE_FILES = () => [
  ...list('dashboard/public/js', '.js').filter((f) => !f.endsWith('language.js')),   // language.js holds the phrases it looks for
  'dashboard/public/index.html',
  ...list('server', '.js'), ...list('server/routes', '.js'),
  ...list('reporters', '.js'),
  'tests/manual/step-cases.spec.js',
  'utils/plainError.js',
].filter((f) => fs.existsSync(path.join(ROOT, f)));

function list(dir, ext) {
  const full = path.join(ROOT, dir);
  return fs.existsSync(full) ? fs.readdirSync(full).filter((f) => f.endsWith(ext)).map((f) => `${dir}/${f}`) : [];
}

/**
 * Text pieces of one source line that a tester can read: string literals and HTML text. Comments are left out,
 * and so are regular expressions (they describe what HRMNest shows, they are not shown). A line can opt out with
 * "language-ok" in a comment, for a literal that matches HRMNest's own wording.
 */
function textPieces(line) {
  if (/language-ok/.test(line)) return [];
  const t = line.trim();
  if (/^(\/\/|\*|\/\*)/.test(t) || /^<!--/.test(t)) return [];
  const code = line.replace(/\s\/\/\s.*$/, '');                   // a comment at the end of the line
  const pieces = [];
  for (const m of code.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) pieces.push(m[1] ?? m[2] ?? m[3]);
  for (const m of code.matchAll(/>([^<>]{4,})</g)) pieces.push(m[1]);
  return pieces;
}

/** Vague phrases in screen and server text: [{ file, line, phrase, why }]. */
function checkCode() {
  const found = [];
  for (const file of CODE_FILES()) {
    fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').forEach((line, i) => {
      for (const piece of textPieces(line)) {
        for (const v of vaguePhrases(piece, { strongOnly: true })) found.push({ file, line: i + 1, phrase: v.phrase, why: `${v.why} ${v.instead}` });
      }
    });
  }
  return found;
}

/** Every case file checked: [{ id, state, automated, findings: [...] }] (only cases with findings). */
function checkCases(dir = path.join(ROOT, 'cases')) {
  if (!fs.existsSync(dir)) return { total: 0, cases: [] };
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const cases = [];
  for (const f of files) {
    let c;
    try { c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { cases.push({ id: f, findings: [{ field: 'file', level: 'fix', message: 'The case file is not valid JSON.' }] }); continue; }
    const findings = checkCase(c);
    if (findings.length) cases.push({ id: c.case_id, state: c.state, automated: !!c.automation_ref, module: c.module || '', findings });
  }
  return { total: files.length, cases };
}

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

function main() {
  const args = process.argv.slice(2);
  const code = checkCode();
  console.log(`Screen and server text: ${code.length ? `${code.length} vague phrase(s) to fix` : 'no vague phrases'}`);
  for (const c of code) console.log(`  ${c.file}:${c.line}  "${c.phrase}" — ${c.why}`);
  // npm run validate: only the screen and server text (the cases are a list for the reviewer, not a pass/fail)
  if (args.includes('--code-only')) { if (code.length) console.log('Fix these (docs/LANGUAGE-STANDARD.md), or add "language-ok" to a line that matches HRMNest\'s own wording.'); process.exitCode = code.length ? 1 : 0; return; }

  const { total, cases } = checkCases();
  const byMessage = new Map();
  for (const c of cases) for (const f of c.findings) {
    const key = `${f.level === 'fix' ? 'Must fix' : 'Consider'} · ${FIELD_LABEL[f.field] || f.field} · ${f.message}`;
    byMessage.set(key, (byMessage.get(key) || 0) + 1);
  }
  console.log(`\nTest cases: ${total} checked, ${cases.length} with something to look at (never changed by this check)`);
  for (const [k, n] of [...byMessage].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${k}`);

  if (args.includes('--cases')) {
    for (const c of cases) {
      console.log(`\n${c.id} (${c.state || 'no state'}${c.automated ? ', automated' : ''})`);
      for (const f of c.findings) console.log(`  ${f.level === 'fix' ? 'Must fix' : 'Consider'} · ${FIELD_LABEL[f.field] || f.field}: ${f.message}`);
    }
  }
  const csvAt = args.indexOf('--csv');
  if (csvAt >= 0) {
    const out = args[csvAt + 1];
    if (!out) { console.error('Give a file name after --csv, e.g. npm run language -- --csv language.csv'); process.exit(2); }
    const rows = [['Test Case ID', 'Module', 'State', 'Automated', 'Level', 'Field', 'What to improve']];
    for (const c of cases) for (const f of c.findings) rows.push([c.id, c.module, c.state, c.automated ? 'yes' : 'no', f.level === 'fix' ? 'Must fix' : 'Consider', FIELD_LABEL[f.field] || f.field, f.message]);
    fs.writeFileSync(out, `${rows.map((r) => r.map(csvCell).join(',')).join('\n')}\n`);
    console.log(`\nWritten: ${out} (${rows.length - 1} finding(s))`);
  }
  process.exitCode = code.length ? 1 : 0;
}

if (require.main === module) main();
module.exports = { checkCode, checkCases, textPieces };
