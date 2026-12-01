// ------------------------------------------------------------------
// The team's BUG REPORT TEMPLATE (tester, 1-Dec-2026), in one place: the bug page, "Copy bug report"
// and the bug pushed to ADO all use this order and these labels.
//
//   Bug ID · Module · Feature · Bug Summary · Steps to Reproduce · Expected Result · Actual Result ·
//   Severity · Priority · Environment · Build · Browser · Status · Reported By · Reported Date ·
//   Attachment/Link · Remarks
// ------------------------------------------------------------------
const { all } = require('./db');

/** "2026-12-01 09:15:00" (UTC) → "01-12-2026" */
function ddmmyyyy(value) {
  if (!value) return '';
  const s = String(value);
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
}

/**
 * The steps as one numbered list. A bug created from a failure keeps "Server … / Test case … / Preconditions … /
 * Steps to reproduce …" in repro_steps: the preconditions become the first step(s), then the steps.
 */
function stepsList(bug) {
  const text = String(bug.repro_steps || '').replace(/\r/g, '');
  const after = text.match(/Steps to reproduce[^\n]*:\n([\s\S]*)$/i);
  const pre = (text.match(/Preconditions:\n([\s\S]*?)(?:\n\n|$)/i) || [])[1] || '';
  const lines = (after ? after[1] : text).split('\n')
    .map((l) => l.trim().replace(/^\d+\s*[.)]\s*/, '').replace(/\s+← failed here$/, ' ← failed here'))
    .filter((l) => l && !/^(Server|Test case):/i.test(l));
  const preLines = pre.split('\n').map((l) => l.trim()).filter((l) => l && l !== '—');
  return [...preLines, ...lines].map((l, i) => `${i + 1}. ${l}`);
}

/** The template's fields for one bug, in order: [{ label, value }] (value '' → shown as "-"). */
function bugReportFields(bug) {
  let attachments = [];
  try { attachments = all("SELECT original_name FROM attachments WHERE owner_type = 'bug' AND owner_id = ?", bug.id).map((a) => a.original_name); } catch { /* none */ }
  const links = [...attachments, bug.ado_url || ''].filter(Boolean);
  return [
    { label: 'Bug ID', value: bug.ado_id || `L${bug.id}` },
    { label: 'Module', value: bug.module || '' },
    { label: 'Feature', value: bug.feature || '' },
    { label: 'Bug Summary', value: bug.title || '' },
    { label: 'Steps to Reproduce', value: stepsList(bug).join('\n'), block: true },
    { label: 'Expected Result', value: bug.expected_result || '' },
    { label: 'Actual Result', value: bug.actual_result || '' },
    { label: 'Severity', value: bug.severity || '' },
    { label: 'Priority', value: bug.priority || '' },
    { label: 'Environment', value: String(bug.last_failed_env || '').toUpperCase() },
    { label: 'Build', value: bug.found_in_build || '' },
    { label: 'Browser', value: bug.browser || '' },
    { label: 'Status', value: bug.ado_state || (bug.ado_id ? '' : 'New (not in ADO yet)') },
    { label: 'Reported By', value: bug.reported_by || '' },
    { label: 'Reported Date', value: ddmmyyyy(bug.created_at) },
    { label: 'Attachment/Link', value: links.join(', ') },
    { label: 'Remarks', value: bug.remarks || '' },
  ];
}

/** Plain text, exactly the template's layout (for "Copy bug report"). */
function bugReportText(bug) {
  return bugReportFields(bug).map((f) => (f.block ? `${f.label}:\n\n${f.value || '-'}\n` : `${f.label}: ${f.value || '-'}`)).join('\n');
}

module.exports = { bugReportFields, bugReportText, stepsList, ddmmyyyy };
