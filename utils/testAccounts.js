// ------------------------------------------------------------------
// Saves test accounts created by automation:
//  - .auth/<env>-employee.json  → read by later modules (Leave, Attendance, Shifts)
//  - the tester's local accounts file in the Obsidian vault (one new row)
// Passwords are never printed or put in reports.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

const AUTH_DIR = path.resolve(__dirname, '../.auth');
const ACCOUNTS_FILE = 'C:\\Users\\Haripriya\\Desktop\\Obsidian\\Monitoring\\Test_Accounts_US3.md';

function saveEmployeeAccount(envKey, { name, employeeId, username, password, organisation }) {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.writeFileSync(path.join(AUTH_DIR, `${envKey}-employee.json`), JSON.stringify({ name, employeeId, username, password, organisation, created: new Date().toISOString() }, null, 2));

  if (fs.existsSync(ACCOUNTS_FILE)) {
    const row = `| AUTO-${envKey.toUpperCase()}-${employeeId} | ${envKey.toUpperCase()} | ${name} (employee created by SMK-EMP-01, ${new Date().toISOString().slice(0, 10)}, org ${organisation}) | ${username} | ${password} | Employee |`;
    const lines = fs.readFileSync(ACCOUNTS_FILE, 'utf8').split(/\r?\n/);
    let last = -1;
    lines.forEach((l, i) => { if (/^\|\s*(US1?3-A\d+|AUTO-)/.test(l)) last = i; });
    lines.splice(last >= 0 ? last + 1 : lines.length, 0, row);
    fs.writeFileSync(ACCOUNTS_FILE, lines.join('\n'));
  }
}

function readEmployeeAccount(envKey) {
  const file = path.join(AUTH_DIR, `${envKey}-employee.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

module.exports = { saveEmployeeAccount, readEmployeeAccount };
