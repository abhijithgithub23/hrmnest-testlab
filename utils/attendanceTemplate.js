// ------------------------------------------------------------------
// Attendance upload from the branch's OWN template (tester, 1-Dec-2026): "download the template, fill the time;
// otherwise the data must be validated against the real data — ID, name, time". The template HRMNest gives for a
// branch lists that branch's real employees; only the row of the case's employee is kept and only its date and
// check-in / check-out are filled. An ID or name that is not in the template is never uploaded.
// ------------------------------------------------------------------

/** One CSV line → cells (quotes and "" inside quotes are understood). */
function splitCsv(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}
const csvCell = (v) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
// an employee ID compared without its label and punctuation: the template writes "Id:578", the case "578"
const alnum = (x) => String(x || '').toLowerCase().replace(/^\s*(employee\s*)?id\s*[:#-]?\s*/, '').replace(/[^a-z0-9]/g, '');
const plainName = (x) => String(x || '').toLowerCase().replace(/^(dr|mr|mrs|ms|miss)\.?\s+/, '').replace(/\s+/g, ' ').trim();
const p2 = (n) => String(n).padStart(2, '0');

class TemplateIssue extends Error {}

/**
 * Fills the template for one employee. { date: Date, name, id, from: 'HH:MM', to: 'HH:MM' }.
 * Returns { csv, row: { name, id }, columns }. Throws TemplateIssue when the template has no such employee
 * (the real IDs / names it does have are in the message) or does not have the columns an upload needs.
 */
function fillAttendanceTemplate(text, { date, name, id, from, to }) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) throw new TemplateIssue('the downloaded template is empty');
  const headers = splitCsv(lines[0]).map((h) => h.trim());
  const col = (re) => headers.findIndex((h) => re.test(h));
  const c = {
    date: col(/date/i), name: col(/name/i), id: col(/(employee\s*)?(id|code)\b/i),
    in: col(/check[\s-]*in|in[\s-]*time/i), out: col(/check[\s-]*out|out[\s-]*time/i),
  };
  const missing = Object.entries(c).filter(([, i]) => i < 0).map(([k]) => k);
  if (missing.length) throw new TemplateIssue(`the template has no ${missing.join(' / ')} column (headers: ${headers.join(' | ')})`);
  const rows = lines.slice(1).map(splitCsv);
  if (!rows.length) throw new TemplateIssue('the template lists no employees for this branch');

  // the real employee: the case's ID AND name must be the same row of the template
  const byId = rows.filter((r) => alnum(r[c.id]) === alnum(id));
  const both = byId.filter((r) => plainName(r[c.name]) === plainName(name));
  if (!both.length) {
    const real = rows.slice(0, 12).map((r) => `${r[c.id]} ${r[c.name]}`.trim()).join('; ');
    if (byId.length) throw new TemplateIssue(`ID "${id}" belongs to "${byId[0][c.name]}" in this branch, not "${name}" — nothing uploaded`);
    const byName = rows.filter((r) => plainName(r[c.name]) === plainName(name));
    if (byName.length) throw new TemplateIssue(`"${name}" has ID "${byName[0][c.id]}" in this branch, not "${id}" — nothing uploaded`);
    throw new TemplateIssue(`no employee "${name}" (ID ${id}) in this branch's template — nothing uploaded. Employees there: ${real}`);
  }
  // several rows for this employee (one per day of the range): the one of this date when the template has dates
  const sameDay = (v) => { const m = String(v).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/); return m && +m[1] === date.getDate() && +m[2] === date.getMonth() + 1; };
  const row = [...(both.find((r) => sameDay(r[c.date])) || both[0])];

  // the template's own formats when it shows any: dd/mm/yy or dd/mm/yyyy; HH:MM or HH:MM:SS
  const sampleDate = rows.map((r) => r[c.date]).find((v) => /\d/.test(v || '')) || '';
  const year = /\/\d{4}$/.test(sampleDate) ? String(date.getFullYear()) : String(date.getFullYear()).slice(2);
  const sampleTime = rows.flatMap((r) => [r[c.in], r[c.out]]).find((v) => /\d:\d/.test(v || '')) || '';
  const time = (t) => { const [h, m] = t.split(':'); return /\d+:\d+:\d+/.test(sampleTime) || !sampleTime ? `${p2(h)}:${m}:00` : `${p2(h)}:${m}`; };
  row[c.date] = `${p2(date.getDate())}/${p2(date.getMonth() + 1)}/${year}`;
  row[c.in] = time(from);
  row[c.out] = time(to);
  return {
    csv: `${headers.map(csvCell).join(',')}\r\n${row.map(csvCell).join(',')}\r\n`,
    row: { name: row[c.name], id: row[c.id] },
    columns: headers,
  };
}

module.exports = { fillAttendanceTemplate, TemplateIssue, splitCsv };
