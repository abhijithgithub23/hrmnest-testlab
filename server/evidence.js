// ------------------------------------------------------------------
// Evidence for failures (tester's rule, 30-Nov-2026): "always failed test cases with a screenshot
// or recording, saved along with the bug report — it is mandatory".
//
//  - Automated failure: the screenshot and video Playwright takes of every failing test
//    (playwright.config.js: screenshot only-on-failure, video retain-on-failure) are copied into
//    Test Lab's attachments and linked to the execution and to the failure in "Failed cases".
//  - Manual Fail (Execute) and a retest marked Reopened: a screenshot or recording is required.
//  - Create bug: refused while a failure has no evidence; the evidence is linked to the bug.
// Traces are NOT attached: they can contain typed passwords.
//
// Files live in <folder of the database>/attachments, so a demo or validation copy of the
// database never writes into the real data/attachments folder.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { all, get, run } = require('./db');

const ROOT = path.resolve(__dirname, '..');
const ATTACH_DIR = process.env.TESTLAB_ATTACH_DIR
  || path.join(path.dirname(process.env.TESTLAB_DB || path.join(ROOT, 'data', 'testlab.db')), 'attachments');
const REPORTS_DIR = process.env.TESTLAB_REPORTS_DIR || path.join(ROOT, 'reports');   // the same folder as server/routes/automation.js
const EVIDENCE = /\.(png|jpe?g|gif|webp|webm|mp4)$/i;

const isEvidenceName = (name) => EVIDENCE.test(String(name || ''));
const kindOf = (name) => (/\.(webm|mp4)$/i.test(String(name || '')) ? 'video' : 'image');

/** Copies a file into the attachments folder and links it to an owner. Returns the attachment id (or null). */
function storeFile(ownerType, ownerId, sourcePath, originalName, userId = null) {
  if (!sourcePath || !fs.existsSync(sourcePath) || fs.statSync(sourcePath).isDirectory()) return null;
  fs.mkdirSync(ATTACH_DIR, { recursive: true });
  const safe = String(originalName || path.basename(sourcePath)).replace(/[^\w.-]/g, '_').slice(-80);
  const fileName = `${ownerType}-${ownerId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${safe}`;
  fs.copyFileSync(sourcePath, path.join(ATTACH_DIR, fileName));
  return run('INSERT INTO attachments (owner_type, owner_id, file_path, original_name, uploaded_by) VALUES (?, ?, ?, ?, ?)',
    ownerType, ownerId, fileName, safe, userId).lastInsertRowid;
}

/** Links already-stored attachments to another owner (no copy; skips files already linked there). */
function linkAttachments(attachmentIds, toType, toId) {
  let n = 0;
  for (const id of attachmentIds) {
    const a = get('SELECT * FROM attachments WHERE id = ?', id);
    if (!a || get('SELECT 1 FROM attachments WHERE owner_type = ? AND owner_id = ? AND file_path = ?', toType, toId, a.file_path)) continue;
    run('INSERT INTO attachments (owner_type, owner_id, file_path, original_name, uploaded_by) VALUES (?, ?, ?, ?, ?)', toType, toId, a.file_path, a.original_name, a.uploaded_by);
    n++;
  }
  return n;
}

/** Screenshots and recordings linked to an owner, newest first. */
function evidenceOf(ownerType, ownerId) {
  return all('SELECT id, original_name, uploaded_at FROM attachments WHERE owner_type = ? AND owner_id = ? ORDER BY id DESC', ownerType, ownerId)
    .filter((a) => isEvidenceName(a.original_name)).map((a) => ({ ...a, kind: kindOf(a.original_name) }));
}

/** The screenshot / video of one test in an automated run folder (summary.json), as absolute paths. */
function runFiles(runId, caseId) {
  // a run still going has only live.json (its results so far)
  const folder = path.join(REPORTS_DIR, String(runId || ''));
  const f = [path.join(folder, 'summary.json'), path.join(folder, 'live.json')].find((p) => fs.existsSync(p));
  if (!runId || !f) return [];
  let s; try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return []; }
  const t = (s.tests || []).find((x) => x.id === caseId && x.status === 'Failed');
  return t ? [t.screenshot, t.video].filter(Boolean).map((p) => path.join(REPORTS_DIR, runId, p)).filter((p) => fs.existsSync(p)) : [];
}

/** Stores an automated failure's screenshot and video for its execution and its review line. */
function saveRunEvidence(runId, caseId, executionId, reviewId) {
  const ids = runFiles(runId, caseId).map((p) => storeFile('execution', executionId, p, `${caseId}-${path.basename(p)}`)).filter(Boolean);
  if (reviewId) linkAttachments(ids, 'failure', reviewId);
  return ids.length;
}

/** A review line from before this rule: fetch its evidence from the run folder once, when it is still there. */
function ensureFailureEvidence(review) {
  if (evidenceOf('failure', review.id).length || review.source !== 'automation') return;
  const ids = runFiles(review.run_id, review.case_id).map((p) => storeFile('failure', review.id, p, `${review.case_id}-${path.basename(p)}`)).filter(Boolean);
  return ids.length;
}

module.exports = { ATTACH_DIR, isEvidenceName, storeFile, linkAttachments, evidenceOf, saveRunEvidence, ensureFailureEvidence };
