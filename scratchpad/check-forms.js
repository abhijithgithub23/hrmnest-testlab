const { parseStep } = require('/home/abhijith-a/Documents/hrmnest-testlab/utils/caseSteps');
const lines = [
  'Switch the language to "Español"',
  'Switch the language to "العربية"',
  'Check that "Remaining Leave" is not visible',
  'Record the number in the "Remaining Leave" card as "remaining"',
  'Check that the "Shift Type" field shows "Fixed"',
  'Record whether the name "QANE" is visible as "qane on calendar"',
  'Check that the calendar day "{data:Variable one-shift day:dd}" does not show "QANE"',
  'Record the options of the "Shift" field as "offered shifts"',
  'Open a second window',
  'Switch to the second window',
  'Sign in as "{data:Second organisation Admin}"',
  'Check that the downloaded file contains "Employee ID"',
  'Record whether the "Check In" button is enabled as "check-in allowed"',
  'Wait until the "{data:PST branch}" branch time is "23:59"',
  'Set the "{data:PST branch}" branch time to "22:30"',
  'Remember the "{data:PST branch}" branch date as "D"',
  'Check that the loaded "organization" data contains "block_early"',
];
for (const line of lines) { const s = parseStep(line); console.log(s.ok ? 'OK  ' + s.action : 'FAIL', '|', line.slice(0, 95)); if (!s.ok) console.log('     ', String(s.problem).slice(0, 110)); }
