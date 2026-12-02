// ------------------------------------------------------------------
// Test Lab's language standard (docs/LANGUAGE-STANDARD.md) as checks. One file, used in three places:
//   • the case form in the browser: live wording hints while a tester writes or edits a test case;
//   • `npm run language` (scripts/check-language.js): every test case, plus the text on screens and in server messages;
//   • `npm run validate`: screen and server text must not contain the vague phrases below.
// The checks only point things out. They never change a case: a case's expected result changes only with the
// reviewer's approval (CLAUDE.md rule 4).
// Text in double quotes is what HRMNest itself shows ("Something went wrong" in a toast is an exact observation),
// so quoted text is never flagged.
// ------------------------------------------------------------------
(function (root) {
  /** Removes quoted text ("…", “…”, '…' around words) so HRMNest's own messages are not judged. */
  function unquote(text) {
    return String(text || '')
      .replace(/"[^"\n]*"|“[^”\n]*”/g, '""')
      .replace(/(^|[\s(:])'[^'\n]+'(?=[\s.,;:)!?]|$)/g, '$1\'\'');
  }

  // Vague phrases. "fix": never acceptable in Test Lab text. "consider": usually vague, sometimes fine.
  const VAGUE = [
    { re: /\bsomething (went|has gone|is) wrong\b/i, level: 'fix', why: '"Something went wrong" does not say what failed.', instead: 'Name what failed and why, e.g. "ADO refused the token (401: not signed in)."' },
    { re: /\b(an? )?(unknown |unexpected )?error (has )?occurred\b/i, level: 'fix', why: '"An error occurred" does not say what failed.', instead: 'Name what failed and why.' },
    { re: /\b(check|verify|test|validate)s? (it |this |that )?properly\b/i, level: 'fix', why: '"Check properly" does not say what to check.', instead: 'Name what to check and the value or message to expect.' },
    { re: /\b(is |are )?not working\b|\bdo(es)?n'?t work\b|\bdo(es)? not work\b/i, level: 'fix', why: '"Not working" does not say what happens instead.', instead: 'Describe what happens, e.g. "Save stays disabled after all fields are filled."' },
    { re: /\bworks? (fine|well|correctly|properly)\b|\bworking (fine|correctly|properly)\b|\bshould work\b/i, level: 'fix', why: '"Works fine" or "should work" does not say what the tester sees.', instead: 'Describe the result: the message, the value or the state.' },
    { re: /\bas expected\b/i, level: 'fix', why: '"As expected" does not say what was expected.', instead: 'Write the expected result itself.' },
    { re: /\boops\b/i, level: 'fix', why: '"Oops" is not a message.', instead: 'Say what happened and what to do next.' },
    { re: /\binvalid (input|data|value)\b/i, level: 'fix', why: '"Invalid input" does not say which field or what is allowed.', instead: 'Name the field and what it accepts, e.g. "Leave Code: letters and numbers only."' },
    { re: /\btry again later\b/i, level: 'consider', why: '"Try again later" alone does not say why or when.', instead: 'Say why it failed and what to do, e.g. "HRMNest did not answer within 3 minutes; try again in a few minutes."' },
    { re: /\betc\b\.?|\band so on\b/i, level: 'consider', why: '"etc." leaves the reader guessing what else is meant.', instead: 'List every item, or write "for example" before the list.' },
    { re: /\b(properly|correctly|appropriately|accordingly|appropriate)\b/i, level: 'consider', why: 'Words like "correctly" or "appropriate" do not say what counts as correct.', instead: 'Give the value, message or state that counts as correct.' },
  ];

  /** Vague phrases in one piece of text: [{ level, why, instead, phrase }]. Quoted text is skipped. */
  function vaguePhrases(text, { strongOnly = false } = {}) {
    const plain = unquote(text);
    const out = [];
    for (const v of VAGUE) {
      if (strongOnly && v.level !== 'fix') continue;
      const m = plain.match(v.re);
      // a weaker match inside a phrase already reported ("properly" in "check properly") is not reported twice
      if (m && !out.some((o) => o.phrase.toLowerCase().includes(m[0].toLowerCase()))) out.push({ level: v.level, why: v.why, instead: v.instead, phrase: m[0] });
    }
    return out;
  }

  const words = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;
  const lines = (t) => String(t || '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const NUMBERED = /^\d+\s*[.)]/;

  /**
   * Checks one test case against the standard. c = { scenario, preconditions, steps, expected }.
   * Returns [{ field, level: 'fix' | 'consider', message }] — 'fix' = the standard is not met, 'consider' = probably unclear.
   */
  function checkCase(c) {
    const out = [];
    const add = (field, level, message) => out.push({ field, level, message });
    const title = String(c.scenario || '').trim();
    if (!title) add('scenario', 'fix', 'The test case has no title. Say what is tested and what should happen, e.g. "Apply Leave refuses a start date in the past".');
    else if (words(title) < 3) add('scenario', 'consider', 'The title is very short. Say what is tested and what should happen, e.g. "Apply Leave refuses a start date in the past".');
    else if (title.length > 160) add('scenario', 'consider', 'The title is a paragraph. Keep it to one line (about 15 words) and move the details to Preconditions or Expected result.');

    if (!String(c.preconditions || '').trim()) add('preconditions', 'consider', 'Preconditions are empty. Say who is signed in, on which server, and what data must exist (or write "None").');

    const steps = lines(c.steps);
    if (!steps.length) add('steps', 'fix', 'There are no steps. Write numbered steps: 1., 2., 3. …');
    else {
      const unnumbered = steps.filter((l) => !NUMBERED.test(l) && !/^finally:?$/i.test(l) && !/^[-•·…]/.test(l));
      if (unnumbered.length === steps.length) add('steps', 'fix', 'The steps are not numbered. Put each step on its own line: 1., 2., 3. …');
      else if (steps.length === 1 && (/;|\bthen\b/i.test(steps[0]) || /[.!?]\s+\S/.test(steps[0].replace(NUMBERED, '')))) {
        add('steps', 'consider', 'Several actions are written as one step. Put each action on its own numbered line.');
      }
    }

    const expected = String(c.expected || '').trim();
    if (!expected) add('expected', 'fix', 'There is no expected result. Say what the tester should see: the message, the value or the state.');
    else {
      if (words(expected) < 3) add('expected', 'consider', 'The expected result is very short. Say what the tester sees: the message, the value or the state.');
      if (/\bshould\b/i.test(unquote(expected))) add('expected', 'consider', 'Write what happens ("The leave is saved and listed as Pending"), not what should happen.');
    }

    for (const field of ['scenario', 'preconditions', 'steps', 'expected']) {
      for (const v of vaguePhrases(c[field])) add(field, v.level, `${v.why} ${v.instead}`);
    }
    return out;
  }

  // Field names as the case form shows them
  const FIELD_LABEL = { scenario: 'Test scenario', preconditions: 'Preconditions', steps: 'Test steps', expected: 'Expected result' };

  const api = { VAGUE, unquote, vaguePhrases, checkCase, FIELD_LABEL };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TLLanguage = api;
}(typeof window !== 'undefined' ? window : globalThis));
