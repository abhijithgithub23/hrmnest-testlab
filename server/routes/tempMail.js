// ------------------------------------------------------------------
// Temp-mail windows for sign-up and Add Employee (tester, 2-Dec-2026). The windows themselves:
// server/tempMailWindows.js. A run on the shared Test Lab's own computer asks here; a run on a tester's computer
// asks Test Lab Runner there (scripts/runner.js), which opens the window on that computer and tells Test Lab.
//   POST /api/temp-mail          { token, caseId } → { address, window }   (only with the key of a run that is going)
//   POST /api/temp-mail/subjects { token, address } → { subjects: [...] }  (inbox list only, mails stay unopened)
//   GET  /api/temp-mail          → the windows opened (address, when, run, case, computer) — for the tester
// ------------------------------------------------------------------
const { route, sendJson, HttpError } = require('../http');
const { audit } = require('../auth');
const mail = require('../tempMailWindows');

function runOf(body) {
  const { runByToken } = require('./automation');
  const run = runByToken(String(body.token || ''));
  if (!run) throw new HttpError(403, 'Not a run that is going now.');
  return run;
}

/** MailError → HttpError with the same status and message. */
const asHttp = (err) => (err instanceof mail.MailError ? new HttpError(err.status, err.message) : err);

route('POST', '/api/temp-mail', null, async ({ res, body }) => {
  const run = runOf(body);
  const r = await mail.openFreshWindow({ runId: run.runId, caseId: String(body.caseId || '').slice(0, 40), tester: run.userName }).catch((e) => { throw asHttp(e); });
  audit({ id: run.userId, name: run.userName }, 'temp-mail.window', 'run', run.runId, { address: r.address, caseId: body.caseId || '' });
  sendJson(res, 200, { address: r.address, window: mail.listWindows().length });
});

route('POST', '/api/temp-mail/subjects', null, async ({ res, body }) => {
  runOf(body);
  const subjects = await mail.subjectsOf(body.address).catch((e) => { throw asHttp(e); });
  sendJson(res, 200, { subjects });
});

route('GET', '/api/temp-mail', 'runs.start', ({ res }) => sendJson(res, 200, mail.listWindows()));

module.exports = { openWindow: mail.openWindow, browserPath: mail.browserPath };
