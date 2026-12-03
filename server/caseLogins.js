// ------------------------------------------------------------------
// Which Run-as logins (Admin, Employee) each automated case signs in with, read from its spec file.
//
// Tester's decision, 3-Dec-2026: a run starts when the tester has only ONE of the two logins saved; the cases that
// sign in with the missing one do not run (test-data issue), the others do, and Test Lab says beforehand about how
// many will not run. Read from the spec text, so it is an estimate: a case that signs in through a helper in another
// file is not counted, and a case that reads the Run-as employee's facts counts as Employee (with no Employee login
// they come only from .env). The QA organisation Admin (qaAdmin) is the Run-as Admin in a tester's run: Admin.
// ------------------------------------------------------------------

// signIn(page, 'employee') · accounts.employee · test.skip(!hasAccount('EMPLOYEE') …) · readWho() (qaAdmin or admin)
// · employeeFact( / needEmployee( (the Run-as employee's name, branch …: no Employee login, no facts)
const ROLE = /signIn\(\s*[\w.]+\s*,\s*'(admin|employee|qaAdmin)'|accounts\.(admin|employee|qaAdmin)\b|skip\(\s*!hasAccount\('(ADMIN|EMPLOYEE|QAADMIN)'\)|\breadWho\(\)|\b(employeeFact|needEmployee)\(/g;
const roleOf = (m) => (m[4] || /^employee$/i.test(m[1] || m[2] || m[3] || '') ? 'employee' : 'admin');
// a constant of the file set from the Run-as employee's facts, e.g. const NAME = employeeFact('NAME')
const FACT_VAR = /(?:const|let|var)\s+(\w+)\s*=\s*(?:employeeFact|needEmployee)\(/g;
// a helper defined in the file: function name(…) / const name = (…) => / const name = async x =>
const DEF = /(?:async\s+)?function\s+(\w+)\s*\(|(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/g;
const TEST = /test\(\s*'/g;
const HOOK = /test\.(?:beforeEach|beforeAll)\(/g;
const DESCRIBE = /test\.describe(?:\.\w+)*\(/g;

/** Returns (index of a test( in text) → ['admin'] / ['employee'] / ['admin', 'employee'] / []. */
function caseLoginReader(text) {
  const tests = [...text.matchAll(TEST)].map((m) => m.index);
  // a test's own text ends at the next test, hook or describe
  const ends = [...tests, ...[...text.matchAll(HOOK)].map((m) => m.index), ...[...text.matchAll(DESCRIBE)].map((m) => m.index)].sort((x, y) => x - y);
  const defStarts = [...text.matchAll(DEF)].map((m) => ({ name: m[1] || m[2], index: m.index }));
  // a helper's text ends where the next helper or test starts
  const bounds = [...tests, ...defStarts.map((d) => d.index)].sort((a, b) => a - b);
  const until = (from, max = 4000) => text.slice(from, Math.min(bounds.find((b) => b > from) ?? text.length, from + max));
  const defs = new Map(defStarts.map((d) => [d.name, until(d.index)]));
  const memo = new Map();
  const names = [...new Set([...text.matchAll(FACT_VAR)].map((m) => m[1]))];
  const factVars = names.length ? new RegExp(`\\b(?:${names.join('|')})\\b`) : null;
  const rolesIn = (s, seen = new Set()) => {
    const out = new Set([...s.matchAll(ROLE)].map(roleOf));
    if (factVars && factVars.test(s)) out.add('employee');
    for (const c of s.matchAll(/\b(\w+)\s*\(/g)) {
      const name = c[1];
      if (!defs.has(name) || seen.has(name)) continue;
      seen.add(name);
      if (!memo.has(name)) memo.set(name, rolesIn(defs.get(name), seen));
      for (const r of memo.get(name)) out.add(r);
    }
    return out;
  };
  // hooks: a top-level hook covers the whole file; one inside a describe covers the tests after it until that
  // describe closes (a "});" indented less than the hook)
  const hooks = [...text.matchAll(HOOK)].map((m) => {
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    const indent = m.index - lineStart;
    let end = text.length;
    if (indent > 0) {
      const close = new RegExp(`\\n[ \\t]{0,${indent - 1}}\\}\\);`, 'g'); close.lastIndex = m.index;
      const c = close.exec(text); if (c) end = c.index;
    }
    return { from: indent > 0 ? m.index : 0, end, roles: rolesIn(until(m.index, 1500)) };
  });
  return (index) => {
    const next = ends.find((t) => t > index) ?? text.length;
    const roles = rolesIn(text.slice(index, next));
    for (const h of hooks) if (index >= h.from && index < h.end) for (const r of h.roles) roles.add(r);
    return ['admin', 'employee'].filter((r) => roles.has(r));
  };
}

module.exports = { caseLoginReader };
